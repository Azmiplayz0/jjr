"use client";
import { useJarvis, patch, notify } from "@/lib/store";
import { Btn } from "@/components/ui";
import { runShutdown } from "@/lib/boot";
import { acceptIncoming, rejectIncoming, endSecureLine } from "@/lib/webrtc";
import { speak } from "@/lib/voice";

export function performCall(name: string, phone: string) {
  const num = phone.replace(/[^\d+]/g, "");
  patch({
    confirm: null,
    call: {
      status: "handoff",
      via: "tel",
      peer: name,
      detail: `Handed ${num} to your device's dialer (tel: link). The browser cannot observe whether the call connects — check your dialer app. If nothing opened, no handler for tel: links is installed.`,
      startedAt: undefined,
    },
  });
  const a = document.createElement("a");
  a.href = `tel:${num}`;
  document.body.appendChild(a);
  a.click();
  a.remove();
}

export function ConfirmModal() {
  const c = useJarvis((s) => s.confirm);
  if (!c) return null;
  return (
    <div className="pointer-events-auto fixed inset-0 z-40 flex items-center justify-center bg-black/60">
      <div className="hud-panel alert fade-up w-[420px] p-5">
        <div className="hud-label !text-[#ff9a3c]">AUTHORISATION REQUIRED</div>
        {c.kind === "call" ? (
          <>
            <div className="glow-text my-3 text-xl text-[#e8ffff]">Place a call to {c.name}?</div>
            <div className="mono text-[13px] text-[#19e6ff]">{c.phone}</div>
            <p className="mono mt-3 text-[10.5px] leading-snug text-[rgba(160,230,245,0.6)]">
              This hands the number to your device&apos;s calling app. JARVIS will not dial without this confirmation.
            </p>
            <div className="mt-4 flex gap-2">
              <Btn tone="amber" onClick={() => performCall(c.name, c.phone)}>☎ CONFIRM CALL</Btn>
              <Btn onClick={() => { patch({ confirm: null }); speak("Call cancelled."); }}>CANCEL</Btn>
            </div>
          </>
        ) : (
          <>
            <div className="glow-text my-3 text-xl text-[#e8ffff]">Shut down J.A.R.V.I.S.?</div>
            <p className="mono text-[10.5px] text-[rgba(160,230,245,0.6)]">Camera, microphone and active calls will be released.</p>
            <div className="mt-4 flex gap-2">
              <Btn tone="red" onClick={() => void runShutdown()}>⏻ SHUT DOWN</Btn>
              <Btn onClick={() => patch({ confirm: null })}>CANCEL</Btn>
            </div>
          </>
        )}
      </div>
    </div>
  );
}

export function CallOverlay() {
  const call = useJarvis((s) => s.call);
  if (call.status === "incoming") {
    return (
      <div className="pointer-events-auto fixed inset-0 z-40 flex items-center justify-center bg-black/60">
        <div className="hud-panel alert fade-up w-[380px] p-5 text-center">
          <div className="hud-label !text-[#ff4a3d] blink">INCOMING SECURE-LINE CALL</div>
          <div className="glow-text my-3 text-2xl">{call.peer}</div>
          <div className="flex justify-center gap-3">
            <Btn on onClick={async () => { const r = await acceptIncoming(); if (!r.ok) notify(r.message, "warn"); }}>ACCEPT</Btn>
            <Btn tone="red" onClick={() => void rejectIncoming()}>REJECT</Btn>
          </div>
        </div>
      </div>
    );
  }
  if (call.status === "connected" || call.status === "calling" || call.status === "connecting") {
    return (
      <div className="pointer-events-auto fixed bottom-24 left-1/2 z-30 -translate-x-1/2">
        <div className="hud-panel flex items-center gap-3 px-4 py-2">
          <span className="led good" />
          <span className="mono text-[12px] tracking-widest">{call.status.toUpperCase()} · {call.peer}</span>
          <Btn tone="red" onClick={() => void endSecureLine()}>END</Btn>
        </div>
      </div>
    );
  }
  return null;
}

export function CalibrationBanner() {
  const c = useJarvis((s) => s.calibration);
  if (!c.active) return null;
  return (
    <div className="pointer-events-none fixed left-1/2 top-24 z-30 -translate-x-1/2">
      <div className="hud-panel px-6 py-3 text-center">
        <div className="hud-label">GESTURE CALIBRATION</div>
        <div className="mono glow-text blink mt-1 text-sm tracking-widest text-[#ff9a3c]">{c.step}</div>
      </div>
    </div>
  );
}
