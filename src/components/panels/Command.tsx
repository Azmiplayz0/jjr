"use client";
import { useEffect, useState } from "react";
import { useJarvis, patch } from "@/lib/store";
import { Panel, Btn, Row } from "@/components/ui";
import { getVoices, speak, setVoiceMode } from "@/lib/voice";
import { gestures } from "@/lib/vision/controller";
import { execute } from "@/lib/jarvis/actions";
import { handleInput } from "@/lib/jarvis/brain";

const GESTURES: [string, string, string][] = [
  ["OPEN PALM (hold 0.5s)", "Arms gesture interaction", "Required before other gestures act"],
  ["PINCH (thumb + index)", "Grab object under the cursor", "Needs 3 stable frames"],
  ["PINCH + MOVE", "Move object in 3D", "MOVE mode"],
  ["PINCH + ROTATE WRIST", "Rotate object about vertical axis", "MOVE mode"],
  ["PINCH + MOVE", "Rotate object (yaw/pitch)", "ROTATE mode"],
  ["TWO-HAND PINCH + SPREAD", "Scale object up / down", "Apart = bigger"],
  ["INDEX POINT (hold 0.7s)", "Point & select object", "Dwell ring fills"],
  ["TWO FINGERS (hold 0.6s)", "Toggle MOVE ↔ ROTATE", "1.5 s cooldown"],
  ["OPEN-HAND SWIPE ←/→", "Previous / next system panel", "Toggleable"],
  ["CLOSED FIST (hold 0.9s)", "Pause / resume gesture input", "Safety stop"],
];

const QUICK = [
  "Activate hand tracking",
  "Load my latest 3D project",
  "Make it holographic",
  "Rotate it 90 degrees",
  "Show me the wireframe",
  "Analyse this model",
  "Open diagnostics",
  "Open my contacts",
  "Switch to immersive mode",
  "What's the weather in London",
  "What time is it",
];

export default function Command() {
  const s = useJarvis();
  const v = s.voice;
  const [voices, setVoices] = useState<SpeechSynthesisVoice[]>([]);
  useEffect(() => {
    const load = () => setVoices(getVoices().filter((x) => /^en/i.test(x.lang)));
    load();
    window.speechSynthesis?.addEventListener?.("voiceschanged", load);
    return () => window.speechSynthesis?.removeEventListener?.("voiceschanged", load);
  }, []);
  const setV = (p: Partial<typeof v>) => patch({ voice: { ...useJarvis.getState().voice, ...p } });

  return (
    <div className="pointer-events-auto mx-auto grid w-full max-w-[1150px] grid-cols-1 gap-2 md:grid-cols-3">
      <Panel title="GESTURE COMMAND MAP" className="md:col-span-1" bodyClass="max-h-[68vh] overflow-y-auto">
        {GESTURES.map((g, i) => (
          <div key={i} className="border-b border-[rgba(25,230,255,0.1)] py-[3px]">
            <div className="mono text-[10.5px] text-[#19e6ff]">{g[0]}</div>
            <div className="text-[11.5px]">{g[1]} <span className="text-[10px] text-[rgba(160,230,245,0.45)]">· {g[2]}</span></div>
          </div>
        ))}
      </Panel>

      <div className="flex flex-col gap-2">
        <Panel title="LIVE HAND STATUS">
          <Row k="TRACKING" v={s.handsEnabled ? "ACTIVE" : "OFF"} tone={s.handsEnabled ? "good" : undefined} />
          <Row k="LEFT HAND" v={s.hand.left} />
          <Row k="RIGHT HAND" v={s.hand.right} />
          <Row k="INTERACTION" v={!s.handsEnabled ? "—" : s.hand.paused ? "PAUSED" : s.hand.armed ? `ARMED · ${s.hand.interaction}` : "SHOW OPEN PALM"} />
          <Row k="PINCH THRESHOLD" v={`${s.gesture.pinchStart.toFixed(2)} / ${s.gesture.pinchEnd.toFixed(2)}${s.gesture.calibrated ? " (CAL)" : " (DEFAULT)"}`} />
          <div className="mt-2 flex flex-wrap items-center gap-1.5">
            <Btn on={s.handsEnabled} onClick={() => void execute("set_hand_tracking", { enabled: !s.handsEnabled })}>{s.handsEnabled ? "DISABLE" : "ENABLE"} HANDS</Btn>
            <Btn disabled={!s.handsEnabled || s.calibration.active} onClick={() => void execute("calibrate_gestures", {})}>CALIBRATE</Btn>
            <Btn on={s.gesture.swipeNav} onClick={() => patch({ gesture: { ...s.gesture, swipeNav: !s.gesture.swipeNav } })}>SWIPE NAV</Btn>
            <Btn onClick={() => gestures.setInteraction(s.hand.interaction === "MOVE" ? "ROTATE" : "MOVE")}>MODE: {s.hand.interaction}</Btn>
          </div>
          {s.calibration.active && <div className="mono blink mt-2 text-[12px] text-[#ff9a3c]">{s.calibration.step}</div>}
          <label className="mt-2 block">
            <span className="hud-label">SENSITIVITY · {s.gesture.sensitivity.toFixed(1)}</span>
            <input type="range" min="0.8" max="2.5" step="0.1" value={s.gesture.sensitivity} onChange={(e) => patch({ gesture: { ...s.gesture, sensitivity: Number(e.target.value) } })} className="w-full accent-[#19e6ff]" />
          </label>
          <div className="mono mt-1 text-[10px] text-[rgba(160,230,245,0.5)]">Camera permission: {s.camera.toUpperCase()}. Video is processed locally in your browser and never uploaded.</div>
        </Panel>
        <Panel title="QUICK COMMANDS">
          <div className="flex flex-wrap gap-1">
            {QUICK.map((q) => (
              <button key={q} className="btn-hud" style={{ textTransform: "none", letterSpacing: "0.04em" }} onClick={() => void handleInput(q, "text")}>{q}</button>
            ))}
          </div>
        </Panel>
      </div>

      <Panel title="VOICE INTERFACE" bodyClass="max-h-[68vh] overflow-y-auto">
        <Row k="RECOGNITION" v={v.supported || typeof window === "undefined" ? "SUPPORTED" : "CHECK BROWSER (CHROME/EDGE)"} />
        <Row k="MIC PERMISSION" v={v.mic.toUpperCase()} tone={v.mic === "granted" ? "good" : v.mic === "denied" ? "bad" : undefined} />
        <Row k="MODE" v={v.mode.toUpperCase()} />
        <Row k="WAKE PHRASE" v={`“${v.wakePhrase}”`} />
        <div className="mt-2 flex flex-wrap gap-1.5">
          <Btn on={v.mode === "wake"} onClick={() => void setVoiceMode("wake")}>WAKE WORD</Btn>
          <Btn on={v.mode === "continuous"} onClick={() => void setVoiceMode("continuous")}>CONTINUOUS</Btn>
          <Btn on={v.mode === "off"} onClick={() => void setVoiceMode("off")}>OFF</Btn>
        </div>
        {v.error && <div className="mono mt-2 text-[10.5px] text-[#ff9a3c]">{v.error}</div>}
        <div className="hud-label mb-1 mt-3 !text-[#19e6ff]">SPEECH SYNTHESIS</div>
        <label className="block">
          <span className="hud-label">VOICE</span>
          <select className="in" value={v.voiceURI} onChange={(e) => setV({ voiceURI: e.target.value })}>
            <option value="">Auto (prefers British English)</option>
            {voices.map((x) => <option key={x.voiceURI} value={x.voiceURI}>{x.name} ({x.lang})</option>)}
          </select>
        </label>
        {(["rate", "pitch", "volume"] as const).map((k) => (
          <label key={k} className="mt-1 block">
            <span className="hud-label">{k} · {v[k].toFixed(2)}</span>
            <input type="range" min={k === "volume" ? 0 : 0.5} max={k === "volume" ? 1 : 2} step="0.05" value={v[k]} onChange={(e) => setV({ [k]: Number(e.target.value) })} className="w-full accent-[#19e6ff]" />
          </label>
        ))}
        <div className="mt-2 flex gap-1.5">
          <Btn on={v.speakReplies} onClick={() => setV({ speakReplies: !v.speakReplies })}>SPOKEN REPLIES: {v.speakReplies ? "ON" : "OFF"}</Btn>
          <Btn onClick={() => speak("At your service, sir. All voice parameters are nominal.")}>TEST</Btn>
        </div>
        <div className="mono mt-2 text-[10px] leading-snug text-[rgba(160,230,245,0.5)]">
          Speech is interruptible: say “stop” or press ■ STOP. Chrome/Edge recognition streams audio to the browser vendor&apos;s speech service.
        </div>
      </Panel>
    </div>
  );
}
