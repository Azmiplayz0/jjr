"use client";
import { useEffect, useState } from "react";
import { useJarvis, patch, notify, MODES, type Layout, type SysKey } from "@/lib/store";
import { Panel, Btn, Led, Row, Bar, fmtTime } from "@/components/ui";
import Chat from "@/components/Chat";
import { gestures } from "@/lib/vision/controller";
import { setVoiceMode, stopSpeaking, startListening, stopListening } from "@/lib/voice";
import { execute } from "@/lib/jarvis/actions";
import { BOOT_LABELS } from "@/lib/boot";

function Clock() {
  const [now, setNow] = useState<Date | null>(null);
  useEffect(() => {
    setNow(new Date());
    const t = setInterval(() => setNow(new Date()), 1000);
    return () => clearInterval(t);
  }, []);
  if (!now) return null;
  return (
    <div className="text-right leading-tight">
      <div className="mono glow-text text-[17px] tracking-widest text-[#e8ffff]">{now.toLocaleTimeString([], { hour12: false })}</div>
      <div className="hud-label">{now.toLocaleDateString(undefined, { weekday: "short", day: "2-digit", month: "short", year: "numeric" })}</div>
    </div>
  );
}

export function TopBar({ layout }: { layout: Layout }) {
  const mode = useJarvis((s) => s.mode);
  const ghost = useJarvis((s) => s.cameraGhost);
  return (
    <div className="pointer-events-none flex items-center gap-3 px-3 pt-2">
      <div className="pointer-events-auto flex items-center gap-2">
        <svg viewBox="0 0 40 40" className="h-8 w-8 spin-slow">
          <circle cx="20" cy="20" r="17" fill="none" stroke="#19e6ff" strokeWidth="1.5" strokeDasharray="4 3" />
          <circle cx="20" cy="20" r="9" fill="none" stroke="#9ff6ff" strokeWidth="1.5" />
          <circle cx="20" cy="20" r="3" fill="#e8ffff" />
        </svg>
        <div className="leading-tight">
          <div className="glow-text text-[15px] tracking-[0.4em] text-[#19e6ff]">J.A.R.V.I.S.</div>
          <div className="hud-label">MARK 85 · {MODES.find((m) => m.id === mode)?.label} MODE</div>
        </div>
      </div>
      <div className="pointer-events-auto mx-auto flex flex-wrap justify-center gap-[3px]">
        {MODES.map((m) => (
          <button key={m.id} onClick={() => patch({ mode: m.id })} className={`btn-hud ${mode === m.id ? "on" : ""}`} style={{ padding: layout === "compact" ? "4px 6px" : "4px 9px", fontSize: 10 }} title={`${m.label} mode`}>
            {layout === "compact" ? m.code : m.label}
          </button>
        ))}
      </div>
      <div className="pointer-events-auto flex items-center gap-1.5">
        {(["immersive", "desktop", "compact"] as Layout[]).map((l) => (
          <Btn key={l} on={layout === l && mode !== "helmet"} onClick={() => patch({ layout: l, mode: mode === "helmet" ? "hologram" : mode })} title={`${l} layout`}>
            {l === "immersive" ? "◎" : l === "desktop" ? "▭" : "▫"}
          </Btn>
        ))}
        <Btn on={ghost} onClick={() => void execute("set_camera_overlay", { enabled: !ghost })} title="Camera overlay">
          CAM
        </Btn>
        <Btn tone="red" onClick={() => patch({ confirm: { kind: "shutdown" } })} title="Shut down JARVIS">
          ⏻
        </Btn>
        <Clock />
      </div>
    </div>
  );
}

function SystemMini() {
  const sys = useJarvis((s) => s.sys);
  const bat = useJarvis((s) => s.battery);
  const net = useJarvis((s) => s.network);
  const fps = useJarvis((s) => s.engineFps);
  const cpu = sys.cpu?.usagePct ?? null;
  const mem = sys.memory ? (1 - sys.memory.free / sys.memory.total) * 100 : null;
  return (
    <div className="space-y-1.5">
      <div>
        <Row k="CPU (HOST)" v={cpu === null ? "N/A" : `${cpu.toFixed(0)}%`} />
        <Bar value={cpu} />
      </div>
      <div>
        <Row k="RAM (HOST)" v={mem === null ? "N/A" : `${mem.toFixed(0)}%`} />
        <Bar value={mem} />
      </div>
      <Row k="BATTERY" v={bat.supported ? `${Math.round((bat.level ?? 0) * 100)}%${bat.charging ? " ⚡" : ""}` : "N/A"} />
      <Row k="NETWORK" v={net.online ? `ONLINE${net.type ? " · " + net.type.toUpperCase() : ""}` : "OFFLINE"} tone={net.online ? undefined : "bad"} />
      <Row k="RENDER" v={`${fps} FPS`} tone={fps && fps < 20 ? "warn" : undefined} />
    </div>
  );
}

export function LeftHud({ mini }: { mini?: boolean }) {
  const s = useJarvis();
  const state = s.voice.speaking ? "SPEAKING" : s.busy ? "PROCESSING" : s.voice.awake ? "AWAKE · LISTENING" : s.voice.listening ? "LISTENING" : "STANDBY";
  const modules: { k: string; on: "ok" | "warn" | "bad" | "off"; t: string }[] = [
    { k: "AI CORE", on: s.ai.configured ? (s.ai.lastError ? "warn" : "ok") : "warn", t: s.ai.configured ? "LINKED" : "NO CONFIG" },
    { k: "HAND TRACKING", on: s.handsEnabled ? "ok" : "off", t: s.handsEnabled ? `${s.hand.hands} HAND${s.hand.hands === 1 ? "" : "S"}` : "OFF" },
    { k: "CAMERA", on: s.camera === "on" ? "ok" : s.camera === "denied" || s.camera === "error" ? "bad" : "off", t: s.camera.toUpperCase() },
    { k: "VOICE", on: s.voice.listening ? "ok" : s.voice.error ? "warn" : "off", t: s.voice.mode.toUpperCase() },
    { k: "HOLO ENGINE", on: s.systems.holo.state === "online" ? "ok" : "bad", t: `${s.models.length} MODEL${s.models.length === 1 ? "" : "S"}` },
  ];
  if (mini) {
    return (
      <div className="hud-panel w-[210px]">
        <div className="hud-body">
          <div className="mb-1 flex items-center gap-2">
            <span className={`led ${s.busy ? "warn" : "ok"}`} />
            <span className="mono text-[11px]">{state}</span>
          </div>
          <SystemMini />
        </div>
      </div>
    );
  }
  return (
    <div className="flex min-h-0 w-full flex-col gap-2 overflow-y-auto">
      <Panel title="JARVIS STATUS">
        <div className="flex items-center gap-3">
          <svg viewBox="0 0 60 60" className="h-14 w-14 flex-none">
            <circle cx="30" cy="30" r="27" fill="none" stroke="#19e6ff" strokeWidth="1" strokeDasharray="3 4" className={s.busy ? "spin-med" : "spin-slow"} style={{ transformOrigin: "30px 30px" }} />
            <circle cx="30" cy="30" r="18" fill="none" stroke="#19e6ff" strokeWidth="2" strokeDasharray="30 10" className="spin-rev" style={{ transformOrigin: "30px 30px" }} />
            <circle cx="30" cy="30" r={6 + s.voice.level * 8} fill={s.voice.speaking ? "#ff9a3c" : "#9ff6ff"} opacity="0.85" />
          </svg>
          <div className="min-w-0">
            <div className="mono glow-text text-[13px] tracking-widest">{state}</div>
            <div className="hud-label truncate">{s.ai.model ? `MODEL ${s.ai.model}` : "NO MODEL CONFIGURED"}</div>
            <div className="hud-label">TASK · {s.task}</div>
          </div>
        </div>
      </Panel>
      <Panel title="SYSTEM">
        <SystemMini />
      </Panel>
      <Panel title="ACTIVE MODULES">
        <div className="space-y-[3px]">
          {modules.map((m) => (
            <div key={m.k} className="flex items-center gap-2">
              <Led s={m.on} />
              <span className="hud-label flex-1">{m.k}</span>
              <span className="mono text-[10.5px]">{m.t}</span>
            </div>
          ))}
        </div>
      </Panel>
      <Panel title="NOTIFICATIONS" bodyClass="max-h-[130px] overflow-y-auto">
        {s.notices.length === 0 && <div className="mono text-[10.5px] text-[rgba(160,230,245,0.4)]">NO ALERTS</div>}
        {s.notices.map((n) => (
          <div key={n.id} className="flex gap-2 py-[2px] text-[11px] leading-tight">
            <Led s={n.level === "alert" ? "bad" : n.level === "warn" ? "warn" : n.level === "ok" ? "good" : "ok"} />
            <span className="flex-1">{n.text}</span>
            <span className="mono text-[9px] text-[rgba(160,230,245,0.4)]">{fmtTime(n.ts).slice(0, 5)}</span>
          </div>
        ))}
      </Panel>
      <Panel title="RECENT COMMANDS" bodyClass="max-h-[150px] overflow-y-auto">
        {s.commandLog.length === 0 && <div className="mono text-[10.5px] text-[rgba(160,230,245,0.4)]">NO COMMANDS YET</div>}
        {s.commandLog.map((c, i) => (
          <div key={i} className={`mono truncate py-[1px] text-[10.5px] ${c.ok ? "" : "text-[#ff9a3c]"}`}>
            <span className="text-[rgba(160,230,245,0.4)]">{fmtTime(c.ts)}</span> {c.text}
          </div>
        ))}
      </Panel>
    </div>
  );
}

export function RightHud({ mini }: { mini?: boolean }) {
  const s = useJarvis();
  const sel = s.models.find((m) => m.id === s.selectedModel);
  if (mini) {
    return (
      <div className="hud-panel w-[320px]">
        <div className="hud-body max-h-[190px]">
          <Chat mini className="max-h-[170px]" />
        </div>
      </div>
    );
  }
  return (
    <div className="flex min-h-0 w-full flex-col gap-2">
      <Panel title="CONVERSATION" className="flex min-h-0 flex-1 flex-col" bodyClass="flex min-h-0 flex-1 flex-col">
        <Chat className="min-h-0 flex-1" />
      </Panel>
      <Panel title="PROCESSING">
        <Row k="STATE" v={s.busy ? "WORKING" : "IDLE"} tone={s.busy ? "warn" : undefined} />
        <Row k="ACTIVE TASK" v={s.task} />
        <Row k="AI LATENCY" v={s.ai.latencyMs ? `${s.ai.latencyMs} ms` : "—"} />
        <Row k="TRANSCRIPTION" v={s.voice.interim ? "RECEIVING" : s.voice.listening ? "LISTENING" : "OFF"} />
        {s.ai.lastError && <div className="mono mt-1 text-[10px] text-[#ff9a3c]">{s.ai.lastError.slice(0, 140)}</div>}
        {!s.ai.configured && <div className="mono mt-1 text-[10px] text-[#ff9a3c]">AI OFFLINE · MISSING {s.ai.missing.join(", ")}</div>}
      </Panel>
      <Panel title="ACTIVE OBJECT">
        {sel ? (
          <>
            <Row k="MODEL" v={sel.name.slice(0, 22)} />
            <Row k="DISPLAY" v={sel.display.toUpperCase()} />
            <Row k="SCALE" v={`${sel.scale.toFixed(2)}×`} />
            <Row k="TRIS" v={sel.stats.triangles.toLocaleString()} />
            {s.selectedPart && <Row k="PART" v={s.selectedPart.name.slice(0, 22)} />}
          </>
        ) : (
          <div className="mono text-[10.5px] text-[rgba(160,230,245,0.4)]">NO OBJECT SELECTED</div>
        )}
      </Panel>
    </div>
  );
}

export function BottomBar({ compact }: { compact?: boolean }) {
  const s = useJarvis();
  const v = s.voice;
  const nextVoice = v.mode === "off" ? "wake" : v.mode === "wake" ? "continuous" : "off";
  const camTone = s.camera === "on" ? "ok" : s.camera === "denied" || s.camera === "error" ? "bad" : "off";
  const micTone = v.mic === "granted" ? "ok" : v.mic === "denied" ? "bad" : "off";
  return (
    <div className="pointer-events-none px-3 pb-2">
      {s.hand.feedback && (
        <div className="mono glow-text mb-1 text-center text-sm tracking-[0.3em] text-[#e8ffff] fade-up">▸ {s.hand.feedback} ◂</div>
      )}
      <div className="hud-panel pointer-events-auto flex flex-wrap items-center gap-x-4 gap-y-1.5 px-3 py-1.5">
        <div className="flex items-center gap-1.5">
          <Btn
            on={v.mode !== "off"}
            onClick={async () => {
              const r = await setVoiceMode(nextVoice);
              if (!r.ok) notify(r.message, "warn");
            }}
            title="Cycle voice interface: off → wake phrase → continuous"
          >
            ◉ VOICE: {v.mode === "wake" ? "WAKE" : v.mode.toUpperCase()}
          </Btn>
          {!compact && <Btn onClick={() => (v.speaking ? stopSpeaking() : v.mode === "once" ? stopListening() : void startListening("once"))} title="Push to talk / stop speech">{v.speaking ? "■ STOP" : "TALK"}</Btn>}
          <div className="flex h-5 items-end gap-[2px]" title="Microphone level">
            {Array.from({ length: 10 }).map((_, i) => (
              <span key={i} className="w-[3px] transition-all" style={{ height: `${3 + (v.level * 17 * ((i % 5) + 2)) / 6}px`, background: v.level * 10 > i ? "#19e6ff" : "rgba(25,230,255,0.15)" }} />
            ))}
          </div>
        </div>
        <div className="flex items-center gap-1.5">
          <Btn
            on={s.handsEnabled}
            onClick={() => void execute("set_hand_tracking", { enabled: !s.handsEnabled }).then((r) => !r.ok && notify(r.result.error, "warn"))}
          >
            ✋ HANDS: {s.handsEnabled ? "ON" : "OFF"}
          </Btn>
          {s.handsEnabled && !compact && (
            <>
              <Btn on={s.hand.interaction === "ROTATE"} onClick={() => gestures.setInteraction(s.hand.interaction === "MOVE" ? "ROTATE" : "MOVE")} title="Two-finger gesture also toggles this">
                {s.hand.interaction}
              </Btn>
              <Btn on={s.hand.paused} tone={s.hand.paused ? "red" : undefined} onClick={() => gestures.setPaused(!s.hand.paused)} title="Closed fist (hold) also pauses">
                {s.hand.paused ? "▶ RESUME" : "❚❚ PAUSE"}
              </Btn>
              <Btn onClick={() => void execute("calibrate_gestures", {})} disabled={s.calibration.active}>CALIBRATE</Btn>
              <label className="flex items-center gap-1 text-[9px] tracking-[0.2em] text-[rgba(160,230,245,0.6)]">
                SENS
                <input type="range" min="0.8" max="2.5" step="0.1" value={s.gesture.sensitivity} onChange={(e) => patch({ gesture: { ...s.gesture, sensitivity: Number(e.target.value) } })} className="w-16 accent-[#19e6ff]" />
              </label>
            </>
          )}
        </div>
        <div className="ml-auto flex flex-wrap items-center gap-x-4 gap-y-1 mono text-[10.5px]">
          <span className="flex items-center gap-1.5"><Led s={camTone} /> CAM {s.camera.toUpperCase()}</span>
          <span className="flex items-center gap-1.5"><Led s={micTone} /> MIC {v.mic.toUpperCase()}</span>
          <span className="flex items-center gap-1.5">
            <Led s={s.handsEnabled ? (s.hand.armed ? "good" : "ok") : "off"} /> GESTURE {!s.handsEnabled ? "OFF" : s.hand.paused ? "PAUSED" : s.hand.armed ? "ARMED" : "SHOW OPEN PALM"}
          </span>
          <span className="flex items-center gap-1.5"><Led s={s.ai.configured ? (s.ai.lastError ? "warn" : "good") : "warn"} /> AI {s.ai.configured ? "LINKED" : "NOT CONFIGURED"}</span>
          {s.handsEnabled && <span>{s.hand.fps} TRK-FPS</span>}
        </div>
      </div>
    </div>
  );
}

export function HelmetOverlay() {
  const sys = useJarvis((s) => s.systems);
  const keys = Object.keys(sys) as SysKey[];
  return (
    <div className="pointer-events-none absolute inset-0">
      <div className="helmet-frame" />
      <svg className="absolute inset-0 h-full w-full" viewBox="0 0 1000 600" preserveAspectRatio="none">
        <g fill="none" stroke="#19e6ff" strokeOpacity="0.5" strokeWidth="1.2" vectorEffect="non-scaling-stroke">
          <path d="M40 120 Q 40 40 130 30 L 330 30" />
          <path d="M960 120 Q 960 40 870 30 L 670 30" />
          <path d="M40 480 Q 40 560 130 570 L 330 570" />
          <path d="M960 480 Q 960 560 870 570 L 670 570" />
        </g>
      </svg>
      <div className="absolute left-1/2 top-[92px] flex -translate-x-1/2 gap-3 mono text-[9px] tracking-[0.2em] text-[rgba(160,230,245,0.6)]">
        {keys.map((k) => (
          <span key={k} className="flex items-center gap-1">
            <Led s={sys[k].state === "online" ? "ok" : sys[k].state === "degraded" ? "warn" : "bad"} />
            {BOOT_LABELS[k].split(" ")[0]}
          </span>
        ))}
      </div>
      <svg viewBox="0 0 200 200" className="absolute left-1/2 top-1/2 h-[360px] w-[360px] -translate-x-1/2 -translate-y-1/2 opacity-30">
        <g style={{ transformOrigin: "100px 100px" }} className="spin-slow">
          <circle cx="100" cy="100" r="96" fill="none" stroke="#19e6ff" strokeWidth="0.6" strokeDasharray="2 5" />
        </g>
        <path d="M100 0 V14 M100 186 V200 M0 100 H14 M186 100 H200" stroke="#19e6ff" strokeWidth="1" />
        <path d="M70 70 L62 70 L62 78 M130 70 L138 70 L138 78 M70 130 L62 130 L62 122 M130 130 L138 130 L138 122" stroke="#19e6ff" strokeWidth="1" fill="none" />
      </svg>
    </div>
  );
}
