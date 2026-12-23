"use client";
import type { ReactNode, ButtonHTMLAttributes } from "react";

export function Panel({
  title,
  right,
  children,
  className = "",
  bodyClass = "",
  alert = false,
}: {
  title?: string;
  right?: ReactNode;
  children: ReactNode;
  className?: string;
  bodyClass?: string;
  alert?: boolean;
}) {
  return (
    <section className={`hud-panel ${alert ? "alert" : ""} ${className}`}>
      {title && (
        <header className="hud-title">
          <span>{title}</span>
          {right}
        </header>
      )}
      <div className={`hud-body ${bodyClass}`}>{children}</div>
    </section>
  );
}

export function Btn({ on, tone, className = "", ...p }: ButtonHTMLAttributes<HTMLButtonElement> & { on?: boolean; tone?: "amber" | "red" }) {
  return <button {...p} className={`btn-hud ${on ? "on" : ""} ${tone ?? ""} ${className}`} />;
}

export function Led({ s }: { s: "ok" | "good" | "warn" | "bad" | "off" }) {
  return <span className={`led ${s === "off" ? "" : s}`} />;
}

export function Row({ k, v, tone }: { k: string; v: ReactNode; tone?: "warn" | "bad" | "good" }) {
  const color = tone === "bad" ? "text-[#ff4a3d]" : tone === "warn" ? "text-[#ff9a3c]" : tone === "good" ? "text-[#3dffb0]" : "";
  return (
    <div className="flex items-baseline justify-between gap-3 py-[2px]">
      <span className="hud-label">{k}</span>
      <span className={`hud-val text-right ${color}`}>{v}</span>
    </div>
  );
}

export function Bar({ value, tone }: { value: number | null; tone?: "warn" | "bad" }) {
  const v = value === null ? 0 : Math.max(0, Math.min(100, value));
  const color = tone === "bad" || v > 90 ? "#ff4a3d" : tone === "warn" || v > 75 ? "#ff9a3c" : "#19e6ff";
  return (
    <div className="h-[5px] w-full bg-[rgba(25,230,255,0.1)]">
      <div className="h-full transition-all duration-500" style={{ width: `${v}%`, background: color, boxShadow: `0 0 6px ${color}` }} />
    </div>
  );
}

export function RingGauge({ value, label, sub, size = 92 }: { value: number | null; label: string; sub?: string; size?: number }) {
  const r = size / 2 - 7;
  const c = 2 * Math.PI * r;
  const v = value === null ? 0 : Math.max(0, Math.min(100, value));
  const color = v > 90 ? "#ff4a3d" : v > 75 ? "#ff9a3c" : "#19e6ff";
  return (
    <div className="relative flex flex-col items-center" style={{ width: size }}>
      <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`}>
        <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke="rgba(25,230,255,0.12)" strokeWidth="5" />
        <circle
          cx={size / 2}
          cy={size / 2}
          r={r}
          fill="none"
          stroke={value === null ? "#35505a" : color}
          strokeWidth="5"
          strokeDasharray={`${(c * v) / 100} ${c}`}
          transform={`rotate(-90 ${size / 2} ${size / 2})`}
          style={{ transition: "stroke-dasharray .6s", filter: `drop-shadow(0 0 4px ${color})` }}
        />
        <circle cx={size / 2} cy={size / 2} r={r - 9} fill="none" stroke="rgba(25,230,255,0.25)" strokeDasharray="2 4" className="spin-slow" style={{ transformOrigin: "center" }} />
      </svg>
      <div className="absolute left-0 right-0 top-0 flex items-center justify-center mono text-[15px]" style={{ height: size }}>
        {value === null ? "N/A" : `${Math.round(v)}%`}
      </div>
      <div className="hud-label mt-1">{label}</div>
      {sub && <div className="mono text-[9px] text-[rgba(160,230,245,0.55)]">{sub}</div>}
    </div>
  );
}

export const fmtTime = (ts: number) => new Date(ts).toLocaleTimeString([], { hour12: false });
