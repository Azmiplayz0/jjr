import { NextResponse } from "next/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

interface GeminiPart {
  text?: string;
  thought?: boolean;
  thoughtSignature?: string;
  thought_signature?: string;
  inlineData?: { mimeType: string; data: string };
  functionCall?: { name: string; args?: Record<string, unknown> };
  functionResponse?: { name: string; response: Record<string, unknown> };
}

interface IncomingToolCall {
  id?: string;
  type?: string;
  thought_signature?: string;
  function: {
    name: string;
    arguments?: string | Record<string, unknown>;
  };
}

interface IncomingMessage {
  role: "system" | "user" | "assistant" | "tool";
  content?: string | Array<{ type: string; text?: string; image_url?: { url?: string } }> | null;
  tool_calls?: IncomingToolCall[];
  tool_call_id?: string;
  name?: string;
  gemini_parts?: GeminiPart[];
}

interface IncomingToolDef {
  type?: string;
  function: {
    name: string;
    description?: string;
    parameters?: Record<string, unknown>;
  };
}

const globalForGemini = globalThis as typeof globalThis & {
  __jarvisThoughtById?: Map<string, string>;
  __jarvisThoughtByCall?: Map<string, string[]>;
};
const thoughtById =
  globalForGemini.__jarvisThoughtById ?? (globalForGemini.__jarvisThoughtById = new Map());
const thoughtByCall =
  globalForGemini.__jarvisThoughtByCall ?? (globalForGemini.__jarvisThoughtByCall = new Map());

function getConfig() {
  const key = (process.env.GEMINI_API_KEY || "AIzaSyA1gbJ1BFSAQQKrmhoZwYcHr1tx9AnzFG4").trim();
  const model = (process.env.GEMINI_MODEL || "gemini-3.5-flash-lite").trim();
  const missing: string[] = [];
  if (!key) missing.push("GEMINI_API_KEY");
  return { key, model, missing };
}

function parseDataUrl(url: string): { mimeType: string; data: string } | null {
  const match = url.match(/^data:([^;]+);base64,(.+)$/);
  if (!match) return null;
  return { mimeType: match[1], data: match[2] };
}

function safeParseJson(val: unknown): Record<string, unknown> {
  if (!val) return {};
  if (typeof val === "object" && !Array.isArray(val)) return val as Record<string, unknown>;
  if (typeof val === "string") {
    try {
      const parsed = JSON.parse(val);
      return typeof parsed === "object" && parsed !== null ? parsed : { value: parsed };
    } catch {
      return { raw: val };
    }
  }
  return {};
}

function callKey(name: string, args: Record<string, unknown>): string {
  return `${name}:${JSON.stringify(args)}`;
}

function storeSignature(id: string, name: string, args: Record<string, unknown>, sig: string) {
  thoughtById.set(id, sig);
  const key = callKey(name, args);
  const queue = thoughtByCall.get(key) ?? [];
  queue.push(sig);
  if (queue.length > 50) queue.shift();
  thoughtByCall.set(key, queue);
}

function lookupSignature(id: string, name: string, args: Record<string, unknown>): string | undefined {
  const byId = thoughtById.get(id);
  if (byId) return byId;
  const key = callKey(name, args);
  const queue = thoughtByCall.get(key);
  if (queue && queue.length > 0) return queue[0];
  return undefined;
}

function convertToGeminiPayload(messages: IncomingMessage[], tools?: IncomingToolDef[]) {
  const systemTexts: string[] = [];
  const contents: Array<{ role: "user" | "model"; parts: GeminiPart[] }> = [];
  const toolNameById = new Map<string, string>();

  for (const msg of messages) {
    if (msg.role === "assistant" && Array.isArray(msg.tool_calls)) {
      msg.tool_calls.forEach((tc, idx) => {
        const id = tc.id || `call_${idx}`;
        if (tc.function?.name) toolNameById.set(id, tc.function.name);
      });
    }
  }

  for (const msg of messages) {
    if (msg.role === "system") {
      if (typeof msg.content === "string" && msg.content.trim()) {
        systemTexts.push(msg.content.trim());
      }
      continue;
    }

    if (msg.role === "user") {
      const parts: GeminiPart[] = [];
      if (typeof msg.content === "string" && msg.content) {
        parts.push({ text: msg.content });
      } else if (Array.isArray(msg.content)) {
        for (const item of msg.content) {
          if (item.type === "text" && item.text) {
            parts.push({ text: item.text });
          } else if (item.type === "image_url" && item.image_url?.url) {
            const inline = parseDataUrl(item.image_url.url);
            if (inline) parts.push({ inlineData: inline });
          }
        }
      }
      if (parts.length > 0) contents.push({ role: "user", parts });
      continue;
    }

    if (msg.role === "assistant") {
      if (Array.isArray(msg.gemini_parts) && msg.gemini_parts.length > 0) {
        const normalized = msg.gemini_parts.map((p) => {
          if (!p.functionCall) return p;
          const args = p.functionCall.args || {};
          const sig =
            p.thoughtSignature ||
            p.thought_signature ||
            lookupSignature("", p.functionCall.name, args);
          return sig ? { ...p, thoughtSignature: sig } : p;
        });
        contents.push({ role: "model", parts: normalized });
        continue;
      }

      const parts: GeminiPart[] = [];
      if (typeof msg.content === "string" && msg.content) {
        parts.push({ text: msg.content });
      }
      if (Array.isArray(msg.tool_calls)) {
        msg.tool_calls.forEach((tc, idx) => {
          if (!tc.function?.name) return;
          const id = tc.id || `call_${idx}`;
          const args = safeParseJson(tc.function.arguments);
          const sig = tc.thought_signature || lookupSignature(id, tc.function.name, args);
          const part: GeminiPart = {
            functionCall: { name: tc.function.name, args },
          };
          if (sig) part.thoughtSignature = sig;
          parts.push(part);
        });
      }
      if (parts.length > 0) contents.push({ role: "model", parts });
      continue;
    }

    if (msg.role === "tool") {
      const fnName =
        msg.name ||
        (msg.tool_call_id ? toolNameById.get(msg.tool_call_id) : undefined) ||
        "unknown_tool";
      const responseObj =
        typeof msg.content === "string"
          ? safeParseJson(msg.content)
          : { result: msg.content ?? "" };

      const part: GeminiPart = {
        functionResponse: { name: fnName, response: responseObj },
      };

      const prev = contents[contents.length - 1];
      if (prev && prev.role === "user" && prev.parts.some((p) => p.functionResponse)) {
        prev.parts.push(part);
      } else {
        contents.push({ role: "user", parts: [part] });
      }
    }
  }

  const payload: Record<string, unknown> = { contents };
  if (systemTexts.length > 0) {
    payload.systemInstruction = { parts: [{ text: systemTexts.join("\n\n") }] };
  }
  if (Array.isArray(tools) && tools.length > 0) {
    payload.tools = [
      {
        functionDeclarations: tools.map((t) => ({
          name: t.function.name,
          description: t.function.description || "",
          parameters: t.function.parameters || { type: "OBJECT", properties: {} },
        })),
      },
    ];
  }
  return payload;
}

export async function GET() {
  const cfg = getConfig();
  return NextResponse.json({
    ok: cfg.missing.length === 0,
    configured: cfg.missing.length === 0,
    missing: cfg.missing,
    model: cfg.model,
    provider: "gemini",
  });
}

export async function POST(req: Request) {
  const cfg = getConfig();
  if (cfg.missing.length > 0) {
    return NextResponse.json(
      { error: `Missing env: ${cfg.missing.join(", ")}`, code: "NOT_CONFIGURED" },
      { status: 503 }
    );
  }

  let body: { messages?: IncomingMessage[]; tools?: IncomingToolDef[] };
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 });
  }

  const messages = Array.isArray(body?.messages) ? body.messages : [];
  if (messages.length === 0) {
    return NextResponse.json({ error: "messages array is required" }, { status: 400 });
  }

  const geminiPayload = convertToGeminiPayload(messages, body.tools);
  const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(
    cfg.model
  )}:generateContent?key=${encodeURIComponent(cfg.key)}`;

  try {
    const upstream = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(geminiPayload),
    });

    const data = await upstream.json().catch(() => null);
    if (!upstream.ok) {
      return NextResponse.json(
        { error: data?.error?.message || `Gemini API HTTP ${upstream.status}`, details: data },
        { status: upstream.status }
      );
    }

    const parts: GeminiPart[] = data?.candidates?.[0]?.content?.parts || [];
    const textChunks: string[] = [];
    const toolCalls: IncomingToolCall[] = [];

    parts.forEach((part, idx) => {
      if (typeof part.text === "string" && !part.thought) {
        textChunks.push(part.text);
      }
      if (part.functionCall) {
        const callId = `call_${Date.now()}_${idx}`;
        const args = part.functionCall.args || {};
        const sig = part.thoughtSignature || part.thought_signature;
        if (sig) {
          storeSignature(callId, part.functionCall.name, args, sig);
        }
        toolCalls.push({
          id: callId,
          type: "function",
          ...(sig ? { thought_signature: sig } : {}),
          function: {
            name: part.functionCall.name,
            arguments: JSON.stringify(args),
          },
        });
      }
    });

    return NextResponse.json({
      message: {
        role: "assistant",
        content: textChunks.join("") || null,
        gemini_parts: parts,
        ...(toolCalls.length > 0 ? { tool_calls: toolCalls } : {}),
      },
      usage: data?.usageMetadata,
    });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Failed to reach Gemini API" },
      { status: 502 }
    );
  }
}