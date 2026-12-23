"use client";
import { useJarvis, type SysKey, type SysState } from "@/lib/store";
import { BOOT_LABELS, runBoot } from "@/lib/boot";

const STATE_TEXT: Record<SysState, string> = {
  pending: "STANDBY",
  init: "INITIALIZING",
  online: "ONLINE",
  degraded: "DEGRADED",
  offline: "OFFLINE",
};
const STATE_COLOR: Record<SysState, string> = {
  pending: "text-[rgba(160,230,245,0.3)]",
  init: "text-[#ff9a3c] blink",
  online: "text-[#19e6ff]",
  degraded: "text-[#ff9a3c]",
  offline: "text-[#ff4a3d]",
};

function Reactor({ fast }: { fast?: boolean }) {
  return (
    <svg viewBox="0 0 200 200" className="h-44 w-44">
      <g style={{ transformOrigin: "100px 100px" }} className={fast ? "spin-med" : "spin-slow"}>
        <circle cx="100" cy="100" r="92" fill="none" stroke="#19e6ff" strokeWidth="1" strokeDasharray="3 6" />
        {Array.from({ length: 36 }).map((_, i) => (
          <line key={i} x1="100" y1="6" x2="100" y2={i % 3 === 0 ? 18 : 12} stroke="#19e6ff" strokeWidth="1" transform={`rotate(${i * 10} 100 100)`} />
        ))}
      </g>
      <g style={{ transformOrigin: "100px 100px" }} className="spin-rev">
        <circle cx="100" cy="100" r="72" fill="none" stroke="#19e6ff" strokeWidth="2" strokeDasharray="60 20 10 20" opacity="0.8" />
        <circle cx="100" cy="100" r="60" fill="none" stroke="#ff9a3c" strokeWidth="1" strokeDasharray="2 8" />
      </g>
      <circle cx="100" cy="100" r="40" fill="none" stroke="#19e6ff" strokeWidth="1.5" />
      <circle cx="100" cy="100" r="22" fill="rgba(25,230,255,0.15)" stroke="#9ff6ff" strokeWidth="2" className="flicker" />
      <circle cx="100" cy="100" r="8" fill="#e8ffff" className="flicker" />
    </svg>
  );
}

export default function Boot() {
  const phase = useJarvis((s) => s.phase);
  const systems = useJarvis((s) => s.systems);
  const log = useJarvis((s) => s.bootLog);
  if (phase === "online") return null;

  return (
    <div className="fixed inset-0 z-50 flex flex-col items-center justify-center bg-black scanlines">
      <div className="sweep-line" />
      {phase === "off" && (
        <div className="fade-up flex flex-col items-center gap-6">
          <Reactor />
          <div className="text-center">
            <div className="glow-text text-4xl font-light tracking-[0.5em] text-[#19e6ff]">J.A.R.V.I.S.</div>
            <div className="hud-label mt-2 tracking-[0.35em]">JUST A RATHER VERY INTELLIGENT SYSTEM · MARK 85</div>
          </div>
          <button className="btn-hud px-8 py-3 text-sm" onClick={() => runBoot()}>
            ▶ Initialize
          </button>
          <p className="max-w-md text-center text-[11px] leading-relaxed text-[rgba(160,230,245,0.45)]">
            Initialization is user-triggered so the browser permits audio output. Camera, microphone and calling permissions are requested
            only when you activate those modules.
          </p>
        </div>
      )}

      {phase === "booting" && (
        <div className="fade-up flex w-full max-w-xl flex-col items-center gap-5 px-6">
          <Reactor fast />
          <div className="glow-text text-xl tracking-[0.4em] text-[#19e6ff]">J.A.R.V.I.S. INITIALIZATION</div>
          <div className="w-full space-y-[5px] mono text-[12px]">
            {(Object.keys(BOOT_LABELS) as SysKey[]).map((k) => (
              <div key={k} className="flex items-baseline justify-between gap-4 border-b border-[rgba(25,230,255,0.1)] pb-[3px]">
                <span className="tracking-[0.15em] text-[#d8fbff]">{BOOT_LABELS[k]}:</span>
                <span className={`text-right ${STATE_COLOR[systems[k].state]}`}>
                  {STATE_TEXT[systems[k].state]}
                  {systems[k].detail && systems[k].state !== "init" && systems[k].state !== "pending" && (
                    <span className="ml-2 text-[10px] text-[rgba(160,230,245,0.5)]">· {systems[k].detail}</span>
                  )}
                </span>
              </div>
            ))}
          </div>
          <div className="min-h-[68px] text-center">
            {log.map((l) => (
              <div key={l.key} className={`fade-up glow-text text-lg tracking-[0.35em] ${l.state === "degraded" ? "text-[#ff9a3c]" : "text-[#19e6ff]"}`}>
                {l.text}
              </div>
            ))}
          </div>
        </div>
      )}

      {phase === "shutdown" && (
        <div className="fade-up flex flex-col items-center gap-5">
          <Reactor />
          <div className="mono space-y-1 text-center text-sm tracking-[0.25em] text-[#19e6ff]">
            {log.map((l) => (
              <div key={l.key} className="fade-up">
                {l.text}
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
