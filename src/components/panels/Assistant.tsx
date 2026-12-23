"use client";
import { useEffect, useState } from "react";
import { useJarvis, patch, notify } from "@/lib/store";
import { Panel, Btn } from "@/components/ui";
import Chat, { attachFile } from "@/components/Chat";
import { create, remove, update, refreshAll } from "@/lib/api";
import { execute, safeCalc, SHORTCUT_NAMES } from "@/lib/jarvis/actions";

const TOOLS = ["notes", "tasks", "reminders", "calc", "search", "weather", "files", "shortcuts"] as const;

function Notes() {
  const notes = useJarvis((s) => s.notes);
  const [t, setT] = useState("");
  return (
    <div>
      <div className="mb-2 flex gap-1.5">
        <input className="in" value={t} onChange={(e) => setT(e.target.value)} placeholder="New note…" onKeyDown={async (e) => { if (e.key === "Enter" && t.trim()) { await create("notes", { body: t }); setT(""); } }} />
        <Btn onClick={async () => { if (t.trim()) { await create("notes", { body: t }); setT(""); } }}>SAVE</Btn>
      </div>
      {notes.map((n) => (
        <div key={n.id} className="mb-1 flex gap-2 border-l-2 border-[#19e6ff] bg-[rgba(25,230,255,0.04)] px-2 py-1 text-[12px]">
          <div className="flex-1 whitespace-pre-wrap">{n.title && <b>{n.title}: </b>}{n.body}<div className="mono text-[9px] text-[rgba(160,230,245,0.4)]">{new Date(n.createdAt).toLocaleString()}</div></div>
          <button className="text-[#ff4a3d]" onClick={() => remove("notes", n.id)}>✕</button>
        </div>
      ))}
      {!notes.length && <div className="mono text-[11px] text-[rgba(160,230,245,0.45)]">NO NOTES</div>}
    </div>
  );
}

function Tasks() {
  const tasks = useJarvis((s) => s.tasks);
  const [t, setT] = useState("");
  return (
    <div>
      <div className="mb-2 flex gap-1.5">
        <input className="in" value={t} onChange={(e) => setT(e.target.value)} placeholder="New task…" onKeyDown={async (e) => { if (e.key === "Enter" && t.trim()) { await create("tasks", { title: t }); setT(""); } }} />
        <Btn onClick={async () => { if (t.trim()) { await create("tasks", { title: t }); setT(""); } }}>ADD</Btn>
      </div>
      {tasks.map((k) => (
        <div key={k.id} className="flex items-center gap-2 py-[3px] text-[12.5px]">
          <input type="checkbox" checked={k.done} onChange={() => update("tasks", { id: k.id, done: !k.done })} className="accent-[#19e6ff]" />
          <span className={`flex-1 ${k.done ? "text-[rgba(160,230,245,0.4)] line-through" : ""}`}>{k.title}</span>
          <button className="text-[#ff4a3d]" onClick={() => remove("tasks", k.id)}>✕</button>
        </div>
      ))}
      {!tasks.length && <div className="mono text-[11px] text-[rgba(160,230,245,0.45)]">NO TASKS</div>}
    </div>
  );
}

function Reminders() {
  const rs = useJarvis((s) => s.reminders);
  const [title, setTitle] = useState("");
  const [at, setAt] = useState("");
  const now = new Date();
  const days = new Date(now.getFullYear(), now.getMonth() + 1, 0).getDate();
  const first = new Date(now.getFullYear(), now.getMonth(), 1).getDay();
  const marked = new Set(rs.filter((r) => { const d = new Date(r.dueAt); return d.getMonth() === now.getMonth() && d.getFullYear() === now.getFullYear(); }).map((r) => new Date(r.dueAt).getDate()));
  return (
    <div>
      <div className="mb-2">
        <div className="hud-label mb-1">{now.toLocaleDateString(undefined, { month: "long", year: "numeric" }).toUpperCase()} · SCHEDULE</div>
        <div className="mono grid grid-cols-7 gap-[2px] text-center text-[10px]">
          {["S", "M", "T", "W", "T", "F", "S"].map((d, i) => <div key={i} className="text-[rgba(160,230,245,0.45)]">{d}</div>)}
          {Array.from({ length: first }).map((_, i) => <div key={`b${i}`} />)}
          {Array.from({ length: days }).map((_, i) => (
            <div key={i} className={`py-[2px] ${i + 1 === now.getDate() ? "border border-[#19e6ff]" : ""} ${marked.has(i + 1) ? "bg-[rgba(255,154,60,0.35)] text-white" : ""}`}>{i + 1}</div>
          ))}
        </div>
        <div className="mono mt-1 text-[9.5px] text-[rgba(160,230,245,0.45)]">External calendar sync (Google/Outlook) is not configured; this is JARVIS&apos;s local schedule.</div>
      </div>
      <div className="mb-2 flex flex-wrap gap-1.5">
        <input className="in flex-1" value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Remind me to…" />
        <input className="in w-[180px]" type="datetime-local" value={at} onChange={(e) => setAt(e.target.value)} />
        <Btn onClick={async () => { if (!title.trim() || !at) return notify("Enter a title and time.", "warn"); await create("reminders", { title, dueAt: new Date(at).toISOString() }); setTitle(""); setAt(""); }}>SET</Btn>
      </div>
      {rs.map((r) => (
        <div key={r.id} className="flex items-center gap-2 py-[2px] text-[12px]">
          <span className={`mono text-[10px] ${r.fired ? "text-[rgba(160,230,245,0.35)]" : "text-[#ff9a3c]"}`}>{new Date(r.dueAt).toLocaleString([], { dateStyle: "short", timeStyle: "short" })}</span>
          <span className={`flex-1 ${r.fired ? "line-through opacity-50" : ""}`}>{r.title}</span>
          <button className="text-[#ff4a3d]" onClick={() => remove("reminders", r.id)}>✕</button>
        </div>
      ))}
      {!rs.length && <div className="mono text-[11px] text-[rgba(160,230,245,0.45)]">NO REMINDERS</div>}
    </div>
  );
}

function Calc() {
  const [e, setE] = useState("");
  const [hist, setHist] = useState<string[]>([]);
  const go = () => {
    try {
      const v = safeCalc(e);
      setHist([`${e} = ${v}`, ...hist].slice(0, 8));
      setE(String(v));
    } catch (er) {
      notify(er instanceof Error ? er.message : String(er), "warn");
    }
  };
  return (
    <div>
      <div className="flex gap-1.5"><input className="in" value={e} onChange={(x) => setE(x.target.value)} placeholder="e.g. (12.5*8)+sqrt(144)" onKeyDown={(x) => x.key === "Enter" && go()} /><Btn onClick={go}>＝</Btn></div>
      <div className="mono mt-2 space-y-1 text-[12px]">{hist.map((h, i) => <div key={i}>{h}</div>)}</div>
    </div>
  );
}

function QueryTool({ kind }: { kind: "search" | "weather" }) {
  const out = useJarvis((s) => s.toolOutput);
  const [q, setQ] = useState("");
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
  const go = async () => {
    setBusy(true);
    setErr("");
    const r = kind === "search" ? await execute("web_search", { query: q }) : await execute("get_weather", q ? { city: q } : {});
    if (!r.ok) setErr(r.result.error);
    setBusy(false);
  };
  return (
    <div>
      <div className="flex gap-1.5">
        <input className="in" value={q} onChange={(e) => setQ(e.target.value)} placeholder={kind === "search" ? "Search the web…" : "City (blank = use device location)"} onKeyDown={(e) => e.key === "Enter" && go()} />
        <Btn disabled={busy} onClick={go}>{busy ? "…" : "GO"}</Btn>
      </div>
      {err && <div className="mono mt-2 text-[11px] text-[#ff4a3d]">{err}</div>}
      {out && (out.title.startsWith(kind === "search" ? "SEARCH" : "WEATHER")) && (
        <div className="mt-2">
          <div className="hud-label">{out.title}</div>
          <pre className="mono mt-1 max-h-[34vh] overflow-y-auto whitespace-pre-wrap text-[11px] leading-snug">{out.body}</pre>
        </div>
      )}
    </div>
  );
}

/* eslint-disable @typescript-eslint/no-explicit-any */
function Files() {
  const [entries, setEntries] = useState<{ name: string; handle: any }[]>([]);
  const [dir, setDir] = useState("");
  const supported = typeof window !== "undefined" && "showDirectoryPicker" in window;
  return (
    <div>
      <div className="mono mb-2 text-[10px] text-[rgba(160,230,245,0.55)]">JARVIS can only see a folder you explicitly grant. Click a text/image file to attach it for analysis.</div>
      {!supported ? (
        <div className="mono text-[11px] text-[#ff9a3c]">Folder access (File System Access API) is unsupported in this browser — use the ⎘ attach button in the chat instead.</div>
      ) : (
        <Btn onClick={async () => {
          try {
            const h = await (window as any).showDirectoryPicker();
            const list: { name: string; handle: any }[] = [];
            for await (const [name, handle] of h.entries()) if (handle.kind === "file") list.push({ name, handle });
            setDir(h.name);
            setEntries(list.sort((a, b) => a.name.localeCompare(b.name)));
          } catch { /* cancelled */ }
        }}>📁 GRANT FOLDER ACCESS</Btn>
      )}
      {dir && <div className="hud-label mt-2">/{dir} · {entries.length} FILES</div>}
      <div className="mt-1 max-h-[32vh] overflow-y-auto">
        {entries.map((e) => (
          <button key={e.name} className="tree-row mono block w-full truncate px-1 py-[1px] text-left text-[11px]" onClick={async () => { try { await attachFile(await e.handle.getFile()); } catch (er) { notify(String(er), "warn"); } }}>
            ▸ {e.name}
          </button>
        ))}
      </div>
    </div>
  );
}

function Shortcuts() {
  return (
    <div className="flex flex-wrap gap-1.5">
      {SHORTCUT_NAMES.map((n) => <Btn key={n} onClick={async () => { const r = await execute("open_shortcut", { name: n }); if (!r.ok) notify(r.result.error, "warn"); }}>{n}</Btn>)}
    </div>
  );
}

export default function Assistant() {
  const tool = useJarvis((s) => s.tool);
  useEffect(() => {
    void refreshAll();
  }, []);
  return (
    <div className="pointer-events-auto mx-auto grid h-full max-h-[74vh] w-full max-w-[1150px] grid-cols-1 gap-2 md:grid-cols-[1.1fr_1fr]">
      <Panel title="JARVIS · CONVERSATION" className="flex min-h-0 flex-col" bodyClass="flex min-h-0 flex-1 flex-col">
        <Chat className="min-h-0 flex-1" />
      </Panel>
      <Panel title="PERSONAL ASSISTANT" className="flex min-h-0 flex-col" bodyClass="flex min-h-0 flex-1 flex-col">
        <div className="mb-2 flex flex-wrap gap-1">
          {TOOLS.map((t) => <Btn key={t} on={tool === t} onClick={() => patch({ tool: t })}>{t}</Btn>)}
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto pr-1">
          {tool === "notes" && <Notes />}
          {tool === "tasks" && <Tasks />}
          {tool === "reminders" && <Reminders />}
          {tool === "calc" && <Calc />}
          {tool === "search" && <QueryTool kind="search" />}
          {tool === "weather" && <QueryTool kind="weather" />}
          {tool === "files" && <Files />}
          {tool === "shortcuts" && <Shortcuts />}
        </div>
      </Panel>
    </div>
  );
}
