"use client";
import { useEffect, useState } from "react";
import { useJarvis } from "@/lib/store";
import { Panel, Row, RingGauge, Btn } from "@/components/ui";
import { fmtBytes } from "@/lib/jarvis/actions";
import { checkAi } from "@/lib/jarvis/brain";

export default function Diagnostics() {
  const s = useJarvis();
  const sys = s.sys;
  const cpu = sys.cpu?.usagePct ?? null;
  const mem = sys.memory ? (1 - sys.memory.free / sys.memory.total) * 100 : null;
  const disk = sys.disk ? (1 - sys.disk.free / sys.disk.total) * 100 : null;
  const bat = s.battery.supported ? Math.round((s.battery.level ?? 0) * 100) : null;
  const [heap, setHeap] = useState<string>("UNAVAILABLE (non-Chromium browser)");
  useEffect(() => {
    const t = setInterval(() => {
      const pm = (performance as unknown as { memory?: { usedJSHeapSize: number; jsHeapSizeLimit: number } }).memory;
      if (pm) setHeap(`${fmtBytes(pm.usedJSHeapSize)} / ${fmtBytes(pm.jsHeapSizeLimit)}`);
    }, 1500);
    return () => clearInterval(t);
  }, []);
  const camTone = s.camera === "on" ? "good" : s.camera === "denied" || s.camera === "error" ? "bad" : undefined;
  const micTone = s.voice.mic === "granted" ? "good" : s.voice.mic === "denied" ? "bad" : undefined;

  return (
    <Panel title="DIAGNOSTICS · SYSTEM TELEMETRY" className="pointer-events-auto mx-auto w-full max-w-[1000px]" bodyClass="max-h-[68vh] overflow-y-auto">
      <div className="mb-3 flex flex-wrap justify-around gap-3">
        <RingGauge value={cpu} label="CPU" sub={sys.cpu ? `${sys.cpu.cores} CORES` : "UNAVAILABLE"} />
        <RingGauge value={mem} label="RAM" sub={sys.memory ? `${fmtBytes(sys.memory.total - sys.memory.free)} / ${fmtBytes(sys.memory.total)}` : "UNAVAILABLE"} />
        <RingGauge value={disk} label="STORAGE" sub={sys.disk ? `${fmtBytes(sys.disk.total - sys.disk.free)} / ${fmtBytes(sys.disk.total)}` : "UNAVAILABLE"} />
        <RingGauge value={bat} label="BATTERY" sub={s.battery.supported ? (s.battery.charging ? "CHARGING" : "ON BATTERY") : "NOT EXPOSED BY BROWSER"} />
      </div>
      <div className="mono mb-2 border border-[rgba(255,154,60,0.35)] px-2 py-1 text-[10px] text-[#ff9a3c]">
        NOTE · CPU, RAM and STORAGE are read from the machine running the JARVIS server ({sys.hostname ?? "unknown"}). When the server runs on your laptop these are your laptop&apos;s
        values. Battery comes from the browser Battery API (unsupported in Firefox/Safari). Nothing here is estimated or simulated.
      </div>
      <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
        <div>
          <div className="hud-label mb-1 !text-[#19e6ff]">HOST</div>
          <Row k="PLATFORM" v={sys.platform ?? "UNAVAILABLE"} />
          <Row k="CPU MODEL" v={sys.cpu?.model?.slice(0, 26) ?? "UNAVAILABLE"} />
          <Row k="LOAD AVG (1m)" v={sys.cpu ? sys.cpu.load1.toFixed(2) : "UNAVAILABLE"} />
          <Row k="HOST UPTIME" v={sys.uptimeSec ? `${(sys.uptimeSec / 3600).toFixed(1)} h` : "UNAVAILABLE"} />
          <Row k="SERVER PROC RSS" v={sys.process ? fmtBytes(sys.process.rss) : "UNAVAILABLE"} />
          <Row k="NODE" v={sys.process?.node ?? "UNAVAILABLE"} />
          {sys.error && <div className="mono text-[10px] text-[#ff4a3d]">{sys.error}</div>}
        </div>
        <div>
          <div className="hud-label mb-1 !text-[#19e6ff]">CONNECTIVITY &amp; DEVICES</div>
          <Row k="NETWORK" v={s.network.online ? "ONLINE" : "OFFLINE"} tone={s.network.online ? "good" : "bad"} />
          <Row k="LINK TYPE" v={s.network.type?.toUpperCase() ?? "UNAVAILABLE"} />
          <Row k="DOWNLINK" v={s.network.downlink ? `${s.network.downlink} Mb/s` : "UNAVAILABLE"} />
          <Row k="RTT" v={s.network.rtt !== undefined ? `${s.network.rtt} ms` : "UNAVAILABLE"} />
          <Row k="CAMERA" v={s.camera.toUpperCase()} tone={camTone} />
          <Row k="MICROPHONE" v={s.voice.mic.toUpperCase()} tone={micTone} />
          <Row k="SPEECH RECOG." v={s.voice.supported ? "SUPPORTED" : "UNSUPPORTED"} />
        </div>
        <div>
          <div className="hud-label mb-1 !text-[#19e6ff]">APPLICATION</div>
          <Row k="RENDER FPS" v={s.engineFps} tone={s.engineFps && s.engineFps < 20 ? "warn" : undefined} />
          <Row k="HAND TRACK FPS" v={s.handsEnabled ? s.hand.fps : "OFF"} />
          <Row k="JS HEAP" v={heap} />
          <Row k="MODELS LOADED" v={s.models.length} />
          <Row k="AI LINK" v={s.ai.configured ? "CONFIGURED" : "NOT CONFIGURED"} tone={s.ai.configured ? "good" : "warn"} />
          <Row k="AI MODEL" v={s.ai.model ?? "—"} />
          <Row k="AI LAST LATENCY" v={s.ai.latencyMs ? `${s.ai.latencyMs} ms` : "—"} />
          {!s.ai.configured && <div className="mono mt-1 text-[10px] text-[#ff9a3c]">Missing env: {s.ai.missing.join(", ")}</div>}
          {s.ai.lastError && <div className="mono mt-1 text-[10px] text-[#ff4a3d]">{s.ai.lastError.slice(0, 160)}</div>}
          <Btn className="mt-2" onClick={() => void checkAi()}>RE-CHECK AI CONFIG</Btn>
        </div>
      </div>
    </Panel>
  );
}
