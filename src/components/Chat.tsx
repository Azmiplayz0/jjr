"use client";
import { useEffect, useRef, useState } from "react";
import { useJarvis, patch, notify } from "@/lib/store";
import { handleInput } from "@/lib/jarvis/brain";
import { startListening, stopListening, stopSpeaking } from "@/lib/voice";
import { Btn, fmtTime } from "@/components/ui";

export async function attachFile(file: File) {
  if (file.type.startsWith("image/")) {
    const data = await new Promise<string>((res, rej) => {
      const r = new FileReader();
      r.onload = () => res(String(r.result));
      r.onerror = () => rej(r.error);
      r.readAsDataURL(file);
    });
    patch({ attachments: [...useJarvis.getState().attachments, { name: file.name, kind: "image", data }] });
  } else if (/^(text\/|application\/(json|xml|javascript))/.test(file.type) || /\.(md|txt|csv|json|log|js|ts|py|html|css|xml|yml|yaml)$/i.test(file.name)) {
    const data = await file.text();
    patch({ attachments: [...useJarvis.getState().attachments, { name: file.name, kind: "text", data }] });
  } else {
    notify(`Cannot analyse ${file.name}: only text documents and images are supported.`, "warn");
    return;
  }
  notify(`Attached ${file.name} to the next message`, "ok");
}

export default function Chat({ mini = false, className = "" }: { mini?: boolean; className?: string }) {
  const messages = useJarvis((s) => s.messages);
  const busy = useJarvis((s) => s.busy);
  const interim = useJarvis((s) => s.voice.interim);
  const voice = useJarvis((s) => s.voice);
  const atts = useJarvis((s) => s.attachments);
  const [text, setText] = useState("");
  const endRef = useRef<HTMLDivElement>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    endRef.current?.scrollIntoView({ block: "end" });
  }, [messages.length, interim, busy]);

  const send = () => {
    if (!text.trim()) return;
    stopSpeaking();
    void handleInput(text, "text");
    setText("");
  };
  const shown = mini ? messages.slice(-2) : messages;

  return (
    <div className={`flex min-h-0 flex-col ${className}`}>
      <div className="min-h-0 flex-1 space-y-2 overflow-y-auto pr-1">
        {shown.length === 0 && (
          <div className="mono text-[11px] text-[rgba(160,230,245,0.45)]">
            Awaiting input. Speak, type, or say “Hey JARVIS”.
          </div>
        )}
        {shown.map((m) => (
          <div key={m.id} className={`px-2 py-1.5 text-[12.5px] leading-snug ${m.role === "user" ? "chat-bubble-user" : "chat-bubble-ai"}`}>
            <div className="mb-0.5 flex items-center justify-between text-[9px] tracking-[0.2em] text-[rgba(160,230,245,0.5)]">
              <span>{m.role === "user" ? `YOU${m.source === "voice" ? " · VOICE" : ""}` : "J.A.R.V.I.S."}</span>
              <span className="mono">{fmtTime(m.ts)}</span>
            </div>
            {m.image && <img src={m.image} alt="attachment" className="mb-1 max-h-24 border border-[rgba(25,230,255,0.3)]" />}
            <div className="whitespace-pre-wrap break-words">{m.content}</div>
          </div>
        ))}
        {interim && (
          <div className="mono px-2 text-[11.5px] italic text-[#ff9a3c]">
            ◉ {interim}
          </div>
        )}
        {busy && <div className="mono blink px-2 text-[11px] text-[#19e6ff]">▮ PROCESSING…</div>}
        <div ref={endRef} />
      </div>
      {!mini && (
        <div className="mt-2 space-y-1.5">
          {atts.length > 0 && (
            <div className="flex flex-wrap gap-1">
              {atts.map((a, i) => (
                <span key={i} className="mono border border-[rgba(255,154,60,0.5)] px-1.5 text-[10px] text-[#ff9a3c]">
                  ⎘ {a.name}{" "}
                  <button onClick={() => patch({ attachments: atts.filter((_, j) => j !== i) })} className="ml-1 opacity-70 hover:opacity-100">
                    ✕
                  </button>
                </span>
              ))}
            </div>
          )}
          <div className="flex gap-1.5">
            <input
              className="in"
              placeholder="Command JARVIS…"
              value={text}
              onChange={(e) => setText(e.target.value)}
              onKeyDown={(e) => e.key === "Enter" && send()}
            />
            <input
              ref={fileRef}
              type="file"
              hidden
              multiple
              accept="image/*,.txt,.md,.csv,.json,.log,.js,.ts,.py,.html,.css,.xml,.yml,.yaml,text/*"
              onChange={async (e) => {
                for (const f of Array.from(e.target.files ?? [])) await attachFile(f);
                e.target.value = "";
              }}
            />
            <Btn title="Attach a document or image for analysis" onClick={() => fileRef.current?.click()}>
              ⎘
            </Btn>
            <Btn
              title="Push to talk"
              on={voice.listening && voice.mode === "once"}
              onClick={() => (voice.mode === "once" ? stopListening() : voice.mode === "off" ? void startListening("once") : notify("Voice interface is already listening.", "info"))}
            >
              ◉
            </Btn>
            <Btn onClick={send}>▶</Btn>
          </div>
        </div>
      )}
    </div>
  );
}
