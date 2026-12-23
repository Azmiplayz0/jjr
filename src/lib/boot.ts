import { S, patch, type SysKey, type SysState } from "@/lib/store";
import { getEngine } from "@/lib/holo/engine";
import { initHandLandmarker, landmarkerDelegate } from "@/lib/vision/hands";
import { checkAi, greeting, loadHistory } from "@/lib/jarvis/brain";
import { voiceSupport, speak, getVoices, stopListening } from "@/lib/voice";
import { refreshAll } from "@/lib/api";
import { gestures } from "@/lib/vision/controller";
import { endSecureLine } from "@/lib/webrtc";

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

export const BOOT_LABELS: Record<SysKey, string> = {
  neural: "NEURAL SYSTEM",
  ai: "AI CONNECTION",
  vision: "VISION SYSTEM",
  hands: "HAND TRACKING",
  holo: "HOLOGRAPHIC ENGINE",
  voice: "VOICE INTERFACE",
  diag: "SYSTEM DIAGNOSTICS",
};

function setSys(key: SysKey, state: SysState, detail = "") {
  patch({ systems: { ...S().systems, [key]: { state, detail } } });
}

async function step(key: SysKey, fn: () => Promise<{ state: SysState; detail: string }>) {
  setSys(key, "init");
  const t0 = Date.now();
  let r: { state: SysState; detail: string };
  try {
    r = await fn();
  } catch (e) {
    r = { state: "offline", detail: e instanceof Error ? e.message : String(e) };
  }
  const dt = Date.now() - t0;
  if (dt < 380) await wait(380 - dt);
  setSys(key, r.state, r.detail);
  return r.state;
}

export async function runBoot() {
  patch({
    phase: "booting",
    systems: {
      neural: { state: "pending", detail: "" }, ai: { state: "pending", detail: "" }, vision: { state: "pending", detail: "" },
      hands: { state: "pending", detail: "" }, holo: { state: "pending", detail: "" }, voice: { state: "pending", detail: "" },
      diag: { state: "pending", detail: "" },
    },
  });
  await wait(700);
  const results: SysState[] = [];

  results.push(
    await step("neural", async () => {
      const r = await fetch("/api/health", { cache: "no-store" });
      return r.ok ? { state: "online", detail: "CORE + MEMORY STORE ONLINE" } : { state: "degraded", detail: "MEMORY STORE UNREACHABLE" };
    }),
  );
  results.push(
    await step("ai", async () => {
      const j = await checkAi();
      return j.configured ? { state: "online", detail: `MODEL ${j.model}` } : { state: "degraded", detail: `NOT CONFIGURED · MISSING ${j.missing.join(", ")}` };
    }),
  );
  results.push(
    await step("vision", async () => {
      if (!navigator.mediaDevices?.getUserMedia) return { state: "offline", detail: "CAMERA API UNSUPPORTED (HTTPS/LOCALHOST REQUIRED)" };
      const devs = await navigator.mediaDevices.enumerateDevices().catch(() => []);
      const cams = devs.filter((d) => d.kind === "videoinput").length;
      return cams ? { state: "online", detail: `${cams} CAMERA(S) DETECTED · PERMISSION ON DEMAND` } : { state: "degraded", detail: "NO CAMERA DETECTED" };
    }),
  );
  results.push(
    await step("hands", async () => {
      await initHandLandmarker();
      return { state: "online", detail: `MEDIAPIPE LANDMARKER · ${landmarkerDelegate}` };
    }),
  );
  results.push(
    await step("holo", async () => {
      if (!getEngine()) return { state: "offline", detail: "WEBGL UNAVAILABLE" };
      return { state: "online", detail: "THREE.JS · GLB/GLTF LOADERS READY" };
    }),
  );
  results.push(
    await step("voice", async () => {
      const sup = voiceSupport();
      patch({ voice: { ...S().voice, supported: sup.recognition } });
      if (sup.synthesis) getVoices();
      if (sup.recognition && sup.synthesis) return { state: "online", detail: "RECOGNITION + SYNTHESIS READY" };
      if (sup.synthesis) return { state: "degraded", detail: "SPEECH RECOGNITION UNSUPPORTED (USE CHROME/EDGE)" };
      return { state: "offline", detail: "NO SPEECH APIS" };
    }),
  );
  results.push(
    await step("diag", async () => {
      const r = await fetch("/api/system", { cache: "no-store" });
      if (!r.ok) return { state: "degraded", detail: "SERVER TELEMETRY UNAVAILABLE" };
      patch({ sys: await r.json() });
      return { state: "online", detail: "TELEMETRY LINK ESTABLISHED" };
    }),
  );

  void refreshAll();
  void loadHistory();
  await wait(500);
  const bad = results.filter((r) => r !== "online").length;
  const line = bad === 0 ? "ALL SYSTEMS ONLINE." : `${results.length - bad} OF ${results.length} SYSTEMS ONLINE · ${bad} DEGRADED OR OFFLINE.`;
  patch({ bootLog: [{ key: "final", text: line, state: bad ? "degraded" : "online" }, { key: "greet", text: `${greeting().toUpperCase()}, SIR.`, state: "online" }] });
  speak(bad === 0 ? `All systems online. ${greeting()}, sir.` : `${results.length - bad} of ${results.length} systems online. ${bad} degraded. ${greeting()}, sir.`);
  await wait(2600);
  patch({ phase: "online" });
}

export async function runShutdown() {
  patch({ phase: "shutdown", bootLog: [], confirm: null });
  const lines = ["SAVING SESSION STATE", "RELEASING CAMERA", "DISABLING MICROPHONE", "CLOSING SECURE LINES", "HOLOGRAPHIC ENGINE: STANDBY", "J.A.R.V.I.S. OFFLINE"];
  speak("Shutting down. Goodnight, sir.");
  for (const l of lines) {
    patch({ bootLog: [...S().bootLog, { key: l, text: l, state: "online" }] });
    if (l.includes("CAMERA")) gestures.disable();
    if (l.includes("MICROPHONE")) stopListening();
    if (l.includes("SECURE")) await endSecureLine().catch(() => {});
    await wait(550);
  }
  await wait(900);
  getEngine()?.list().forEach((m) => getEngine()?.remove(m.id));
  patch({ phase: "off", bootLog: [], call: { status: "idle", via: null, peer: "", detail: "" } });
}
