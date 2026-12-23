"use client";
import { useEffect, useState } from "react";
import { useJarvis, patch, notify, type Contact } from "@/lib/store";
import { Panel, Btn, Row, Led } from "@/components/ui";
import { create, remove, update, refresh } from "@/lib/api";
import { openSecureLine, endSecureLine } from "@/lib/webrtc";

const blank = { name: "", relation: "", phone: "", email: "", notes: "" };

function Duration({ since }: { since?: number }) {
  const [, tick] = useState(0);
  useEffect(() => {
    const t = setInterval(() => tick((x) => x + 1), 1000);
    return () => clearInterval(t);
  }, []);
  if (!since) return null;
  const sec = Math.floor((Date.now() - since) / 1000);
  return <span>{String(Math.floor(sec / 60)).padStart(2, "0")}:{String(sec % 60).padStart(2, "0")}</span>;
}

export default function Comms() {
  const contacts = useJarvis((s) => s.contacts);
  const call = useJarvis((s) => s.call);
  const [q, setQ] = useState("");
  const [selId, setSelId] = useState<number | null>(null);
  const [form, setForm] = useState<(typeof blank & { id?: number }) | null>(null);
  const [room, setRoom] = useState("");
  const [err, setErr] = useState("");

  useEffect(() => {
    void refresh("contacts");
  }, []);

  const list = contacts.filter((c) => `${c.name} ${c.relation} ${c.phone} ${c.email}`.toLowerCase().includes(q.toLowerCase()));
  const sel = contacts.find((c) => c.id === selId) ?? null;
  const active = !["idle", "ended", "failed"].includes(call.status);

  const save = async () => {
    if (!form || !form.name.trim()) return setErr("Name is required.");
    if (form.phone && !/^[+\d][\d\s()-]{4,}$/.test(form.phone)) return setErr("Phone format looks invalid (use e.g. +14155550123).");
    try {
      if (form.id) await update("contacts", form);
      else await create("contacts", form);
      setForm(null);
      setErr("");
    } catch (e) {
      setErr(String(e));
    }
  };

  const callable = (c: Contact) => {
    if (!c.phone) return notify(`${c.name} has no phone number on file.`, "warn");
    patch({ confirm: { kind: "call", name: c.name, phone: c.phone } });
  };

  return (
    <div className="pointer-events-auto mx-auto grid w-full max-w-[1100px] grid-cols-1 gap-2 md:grid-cols-[300px_1fr_300px]">
      <Panel title={`CONTACTS · ${contacts.length}`} right={<Btn onClick={() => setForm({ ...blank })}>＋ ADD</Btn>} bodyClass="max-h-[66vh] overflow-y-auto">
        <input className="in mb-2" placeholder="Search contacts…" value={q} onChange={(e) => setQ(e.target.value)} />
        {list.length === 0 && <div className="mono text-[11px] text-[rgba(160,230,245,0.45)]">{contacts.length ? "NO MATCHES" : "NO CONTACTS — ADD ONE"}</div>}
        {list.map((c) => (
          <button key={c.id} onClick={() => { setSelId(c.id); setForm(null); }} className={`tree-row mb-[2px] block w-full border px-2 py-1 text-left ${c.id === selId ? "border-[#19e6ff] bg-[rgba(25,230,255,0.1)]" : "border-transparent"}`}>
            <div className="text-[13px]">{c.name}</div>
            <div className="mono text-[10px] text-[rgba(160,230,245,0.55)]">{c.relation || "—"} · {c.phone || "no number"}</div>
          </button>
        ))}
      </Panel>

      <Panel title={form ? (form.id ? "EDIT CONTACT" : "NEW CONTACT") : "CONTACT DETAIL"} bodyClass="min-h-[260px]">
        {form ? (
          <div className="space-y-2">
            {(["name", "relation", "phone", "email", "notes"] as const).map((k) => (
              <label key={k} className="block">
                <span className="hud-label">{k}{k === "relation" ? " (e.g. father, friend — lets JARVIS resolve “call Faizan’s father”)" : ""}</span>
                <input className="in" value={form[k]} onChange={(e) => setForm({ ...form, [k]: e.target.value })} />
              </label>
            ))}
            {err && <div className="mono text-[11px] text-[#ff4a3d]">{err}</div>}
            <div className="flex gap-2">
              <Btn on onClick={() => void save()}>SAVE</Btn>
              <Btn onClick={() => { setForm(null); setErr(""); }}>CANCEL</Btn>
            </div>
          </div>
        ) : sel ? (
          <div>
            <div className="glow-text text-2xl text-[#19e6ff]">{sel.name}</div>
            <div className="hud-label mb-3">{sel.relation || "NO RELATION SET"}</div>
            <Row k="PHONE" v={sel.phone || "—"} />
            <Row k="EMAIL" v={sel.email || "—"} />
            <Row k="NOTES" v={sel.notes || "—"} />
            <div className="mt-4 flex flex-wrap gap-2">
              <Btn tone="amber" onClick={() => callable(sel)}>☎ CALL (CONFIRM)</Btn>
              <Btn onClick={() => setForm({ ...sel })}>EDIT</Btn>
              <Btn tone="red" onClick={() => { void remove("contacts", sel.id); setSelId(null); }}>DELETE</Btn>
            </div>
            <p className="mono mt-3 text-[10px] leading-snug text-[rgba(160,230,245,0.5)]">
              Standard calls are handed to your device&apos;s dialer (tel: link — Skype, Teams, Phone Link, or your phone). Nothing is dialled until you confirm.
            </p>
          </div>
        ) : (
          <div className="mono text-[11px] text-[rgba(160,230,245,0.45)]">Select a contact, or say “JARVIS, call Yahya”.</div>
        )}
      </Panel>

      <div className="flex flex-col gap-2">
        <Panel title="CALL STATUS" alert={call.status === "incoming"}>
          <div className="mb-1 flex items-center gap-2">
            <Led s={call.status === "connected" ? "good" : call.status === "incoming" ? "bad" : active ? "warn" : "off"} />
            <span className="mono glow-text text-[14px] tracking-widest">{call.status.toUpperCase()}</span>
          </div>
          {call.peer && <Row k="PEER" v={call.peer} />}
          {call.via && <Row k="VIA" v={call.via === "tel" ? "DEVICE DIALER (tel:)" : "WEBRTC SECURE LINE"} />}
          {call.status === "connected" && <Row k="DURATION" v={<Duration since={call.startedAt} />} />}
          <div className="mono mt-1 text-[10.5px] text-[rgba(160,230,245,0.7)]">{call.detail || "No call in progress."}</div>
          {(active || call.status === "handoff") && (
            <Btn tone="red" className="mt-2" onClick={() => (call.via === "webrtc" ? void endSecureLine() : patch({ call: { ...call, status: "ended", detail: "Marked ended. Hang up on the device that placed the call — browsers cannot hang up tel: calls." } }))}>
              ✕ END CALL
            </Btn>
          )}
        </Panel>
        <Panel title="SECURE LINE · WEBRTC">
          <div className="mono mb-2 text-[10px] leading-snug text-[rgba(160,230,245,0.55)]">
            Browser-to-browser voice. Both parties open JARVIS and enter the same room code. The second to join places the call; the first receives an accept/reject prompt.
          </div>
          <input className="in mb-2" placeholder="ROOM CODE (e.g. STARK85)" value={room} onChange={(e) => setRoom(e.target.value.toUpperCase())} maxLength={12} />
          <Btn
            disabled={active || room.length < 4}
            onClick={async () => {
              const r = await openSecureLine(room);
              if (!r.ok) notify(r.message, "warn");
            }}
          >
            ☎ JOIN / CALL
          </Btn>
          <div className="mono mt-2 text-[9.5px] text-[rgba(160,230,245,0.4)]">Requests microphone permission when the call starts. Uses a public STUN server; strict networks may need TURN.</div>
        </Panel>
      </div>
    </div>
  );
}
