/* eslint-disable @typescript-eslint/no-explicit-any */
import { S, patch, addMessage, notify, logCommand, MODES } from "@/lib/store";
import { execute, toolDefs } from "./actions";
import { interpret } from "./local";
import { speak } from "@/lib/voice";
import { create } from "@/lib/api";
import { getEngine } from "@/lib/holo/engine";

let toolsUnsupported = false;
let running = false;
const queue: { text: string; source: "voice" | "text" | "gesture" }[] = [];

function greeting() {
  const h = new Date().getHours();
  return h < 5 ? "Good evening" : h < 12 ? "Good morning" : h < 18 ? "Good afternoon" : "Good evening";
}
export { greeting };

function systemPrompt() {
  const s = S();
  const e = getEngine();
  const models = e?.list() ?? [];
  const state = {
    now: new Date().toLocaleString(),
    mode: s.mode,
    layout: s.layout,
    handTracking: s.handsEnabled ? `active (${s.hand.hands} hands visible, interaction ${s.hand.interaction}, armed=${s.hand.armed}, paused=${s.hand.paused})` : "off",
    voice: s.voice.mode,
    models: models.map((m) => ({ name: m.name, display: m.display, selected: m.id === e?.getSelected(), meshes: m.stats.meshes, triangles: m.stats.triangles })),
    selectedPart: s.selectedPart?.name ?? null,
    contacts: s.contacts.map((c) => `${c.name}${c.relation ? ` (${c.relation})` : ""}`),
    openTasks: s.tasks.filter((t) => !t.done).length,
    availableModes: MODES.map((m) => m.id),
    call: s.call.status,
  };
  return `You are J.A.R.V.I.S. (Just A Rather Very Intelligent System), the personal AI operating system of the user, in the style of Tony Stark's assistant. You are extremely intelligent, calm, confident, professional, conversational and occasionally wittily dry. Address the user as "sir" unless told otherwise.

You control a real application through tools: 3D holographic workspace, hand-gesture tracking, voice, contacts and calling, notes/tasks/reminders, web search, weather, calculator and system diagnostics. When the user asks for an action, CALL THE APPROPRIATE TOOL(S) — do not merely describe doing it. Chain several tools when a request needs multiple steps. Understand natural phrasing; the user does not need exact commands.

Strict rules:
- Only claim an action succeeded if its tool result says so. If a tool returns an error, explain it plainly and offer the fix.
- Never invent telemetry, search results, contacts, weather or model data; use tools to obtain them.
- Phone calls are never placed automatically: call_contact only raises an on-screen confirmation. Tell the user to confirm on screen. Never say a call is connected unless a tool result says so.
- Your replies are spoken aloud: keep them concise (one to three sentences), natural, with no markdown, lists or emoji unless the user asks for detail.
- For model analysis, use inspect_model for facts and analyze_model_visually when the user wants you to look at it.

Live application state: ${JSON.stringify(state)}`;
}

function historyMessages(): any[] {
  return S()
    .messages.filter((m) => m.role !== "system")
    .slice(-14)
    .map((m) => ({ role: m.role, content: m.content }));
}

class AiError extends Error {
  code: string;
  constructor(msg: string, code: string) {
    super(msg);
    this.code = code;
  }
}

async function callAI(messages: any[], withTools: boolean) {
  const t0 = performance.now();
  const res = await fetch("/api/chat", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ messages, tools: withTools ? toolDefs() : undefined }),
  });
  const j = await res.json().catch(() => ({}));
  patch({ ai: { ...S().ai, latencyMs: Math.round(performance.now() - t0) } });
  if (!res.ok) throw new AiError(j.error || `HTTP ${res.status}`, j.code || "UPSTREAM");
  return j.message as { content?: string | null; tool_calls?: any[] };
}

async function runLocal(text: string): Promise<string | null> {
  const steps = interpret(text);
  if (!steps) return null;
  const out: string[] = [];
  for (const st of steps) {
    const r = await execute(st.name, st.args);
    if (r.ok) out.push(r.result?.message ?? "Done.");
    else out.push(`I could not complete that: ${r.result.error}`);
  }
  return out.join(" ");
}

function reply(text: string, source: string) {
  addMessage({ role: "assistant", content: text, source: "system" });
  void create("messages", { role: "assistant", content: text }).catch(() => {});
  if (S().voice.speakReplies) speak(text);
  void source;
}

async function process(text: string, source: "voice" | "text" | "gesture") {
  if (text === "__wake__") {
    notify("Wake phrase detected", "info");
    const r = "Yes, sir?";
    addMessage({ role: "assistant", content: r, source: "system" });
    if (S().voice.speakReplies) speak(r);
    return;
  }
  const atts = S().attachments;
  patch({ attachments: [] });
  const imageAtts = atts.filter((a) => a.kind === "image");
  const textAtts = atts.filter((a) => a.kind === "text");
  addMessage({
    role: "user",
    content: text + (atts.length ? `\n[attached: ${atts.map((a) => a.name).join(", ")}]` : ""),
    source,
    image: imageAtts[0]?.data,
  });
  void create("messages", { role: "user", content: text }).catch(() => {});
  logCommand(`“${text.slice(0, 54)}”`, true);
  patch({ busy: true, task: "PROCESSING" });

  try {
    const ai = S().ai;
    if (!ai.configured) {
      const local = await runLocal(text);
      if (local) {
        reply(`Certainly, sir. ${local}`, source);
      } else {
        const miss = ai.missing.join(", ");
        reply(
          `My language core is offline, sir — missing configuration: ${miss}. I can still execute direct commands such as opening modes, loading models, rotating the hologram, calls, notes and weather, but I can't hold a conversation until that is set.`,
          source,
        );
      }
      return;
    }
    if (toolsUnsupported) {
      const local = await runLocal(text);
      if (local) {
        reply(`Certainly, sir. ${local}`, source);
        return;
      }
    }

    let userContent: any = text;
    if (textAtts.length) {
      userContent = `${text}\n\n${textAtts.map((a) => `--- ATTACHED DOCUMENT: ${a.name} ---\n${a.data.slice(0, 24000)}`).join("\n\n")}`;
    }
    if (imageAtts.length) {
      userContent = [{ type: "text", text: userContent }, ...imageAtts.map((a) => ({ type: "image_url", image_url: { url: a.data } }))];
    }
    const msgs: any[] = [{ role: "system", content: systemPrompt() }, ...historyMessages().slice(0, -1), { role: "user", content: userContent }];

    let final = "";
    for (let round = 0; round < 6; round++) {
      let m;
      try {
        m = await callAI(msgs, !toolsUnsupported);
      } catch (e) {
        if (e instanceof AiError && e.code === "UPSTREAM" && /tool|function/i.test(e.message) && !toolsUnsupported) {
          toolsUnsupported = true;
          notify("AI endpoint rejected tool calling; using local command interpreter + chat.", "warn");
          const local = await runLocal(text);
          if (local) {
            final = `Certainly, sir. ${local}`;
            break;
          }
          m = await callAI(msgs, false);
        } else throw e;
      }
      msgs.push({ role: "assistant", content: m.content ?? null, ...(m.tool_calls?.length ? { tool_calls: m.tool_calls } : {}) });
      if (m.tool_calls?.length) {
        const images: string[] = [];
        for (const tc of m.tool_calls) {
          let args: Record<string, unknown> = {};
          try {
            args = JSON.parse(tc.function.arguments || "{}");
          } catch {
            /* bad args */
          }
          const r = await execute(tc.function.name, args);
          const result = { ...r.result };
          if (result.__image) {
            images.push(result.__image);
            delete result.__image;
          }
          msgs.push({ role: "tool", tool_call_id: tc.id, content: JSON.stringify(r.ok ? result : { error: result.error }).slice(0, 7000) });
        }
        for (const img of images) {
          msgs.push({ role: "user", content: [{ type: "text", text: "[Workspace capture requested by analyze_model_visually]" }, { type: "image_url", image_url: { url: img } }] });
        }
        continue;
      }
      final = (m.content ?? "").trim();
      break;
    }
    reply(final || "Task complete, sir.", source);
    patch({ ai: { ...S().ai, lastError: null } });
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    patch({ ai: { ...S().ai, lastError: msg } });
    const local = await runLocal(text).catch(() => null);
    if (local) reply(`My language core is unreachable, sir, so I used the local command interpreter. ${local}`, source);
    else reply(`I'm unable to reach my language core, sir. ${msg}`, source);
  } finally {
    patch({ busy: false, task: "IDLE" });
  }
}

export async function handleInput(text: string, source: "voice" | "text" | "gesture" = "text") {
  const t = text.trim();
  if (!t) return;
  queue.push({ text: t, source });
  if (running) return;
  running = true;
  try {
    while (queue.length) {
      const q = queue.shift()!;
      await process(q.text, q.source);
    }
  } finally {
    running = false;
  }
}

export async function loadHistory() {
  try {
    const r = await fetch("/api/data/messages", { cache: "no-store" });
    const j = await r.json();
    const items = (j.items ?? []) as { role: "user" | "assistant"; content: string; createdAt: string }[];
    patch({
      messages: items.map((m, i) => ({ id: `h${i}`, role: m.role, content: m.content, ts: new Date(m.createdAt).getTime(), source: "system" as const })),
    });
  } catch {
    /* no history */
  }
}

export async function checkAi() {
  try {
    const r = await fetch("/api/chat", { cache: "no-store" });
    const j = await r.json();
    patch({ ai: { ...S().ai, configured: !!j.configured, missing: j.missing ?? [], model: j.model } });
    return j as { configured: boolean; missing: string[]; model: string | null };
  } catch {
    return { configured: false, missing: ["(server unreachable)"], model: null };
  }
}
