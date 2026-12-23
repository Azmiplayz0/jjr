import { S, patch, notify, type VoiceMode } from "@/lib/store";

/* eslint-disable @typescript-eslint/no-explicit-any */
type Handler = (text: string, source: "voice") => void;

let rec: any = null;
let handler: Handler | null = null;
let wantListening = false;
let restartTimer: ReturnType<typeof setTimeout> | null = null;
let awakeUntil = 0;
let speakEndedAt = 0;

let audioCtx: AudioContext | null = null;
let analyser: AnalyserNode | null = null;
let micStream: MediaStream | null = null;
let levelTimer: ReturnType<typeof setInterval> | null = null;

export function setUtteranceHandler(h: Handler) {
  handler = h;
}

export function voiceSupport() {
  const w = window as any;
  return {
    recognition: !!(w.SpeechRecognition || w.webkitSpeechRecognition),
    synthesis: "speechSynthesis" in window,
  };
}

// ---------- mic level ----------
async function startMeter() {
  if (analyser) return true;
  if (!navigator.mediaDevices?.getUserMedia) {
    patch({ voice: { ...S().voice, mic: "unavailable" } });
    return false;
  }
  try {
    micStream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } });
    patch({ voice: { ...S().voice, mic: "granted" } });
    audioCtx = new (window.AudioContext || (window as any).webkitAudioContext)();
    const src = audioCtx.createMediaStreamSource(micStream);
    analyser = audioCtx.createAnalyser();
    analyser.fftSize = 512;
    src.connect(analyser);
    const buf = new Uint8Array(analyser.fftSize);
    levelTimer = setInterval(() => {
      if (!analyser) return;
      analyser.getByteTimeDomainData(buf);
      let sum = 0;
      for (let i = 0; i < buf.length; i++) {
        const v = (buf[i] - 128) / 128;
        sum += v * v;
      }
      const level = Math.min(1, Math.sqrt(sum / buf.length) * 4);
      const cur = S().voice.level;
      if (Math.abs(cur - level) > 0.02) patch({ voice: { ...S().voice, level } });
    }, 70);
    return true;
  } catch (e) {
    const name = (e as DOMException)?.name;
    patch({ voice: { ...S().voice, mic: name === "NotAllowedError" ? "denied" : "unavailable", error: `Microphone: ${name}` } });
    return false;
  }
}

function stopMeter() {
  if (levelTimer) clearInterval(levelTimer);
  levelTimer = null;
  micStream?.getTracks().forEach((t) => t.stop());
  micStream = null;
  audioCtx?.close().catch(() => {});
  audioCtx = null;
  analyser = null;
  patch({ voice: { ...S().voice, level: 0 } });
}

// ---------- TTS ----------
export function getVoices(): SpeechSynthesisVoice[] {
  return "speechSynthesis" in window ? window.speechSynthesis.getVoices() : [];
}

function pickVoice(): SpeechSynthesisVoice | null {
  const voices = getVoices();
  if (!voices.length) return null;
  const uri = S().voice.voiceURI;
  const chosen = voices.find((v) => v.voiceURI === uri);
  if (chosen) return chosen;
  return (
    voices.find((v) => /en-GB/i.test(v.lang) && /male|daniel|george|ryan|arthur/i.test(v.name)) ||
    voices.find((v) => /en-GB/i.test(v.lang)) ||
    voices.find((v) => /^en/i.test(v.lang)) ||
    voices[0]
  );
}

export function speak(text: string) {
  if (!("speechSynthesis" in window)) return;
  const clean = text
    .replace(/```[\s\S]*?```/g, " code block omitted ")
    .replace(/[*_`#>]/g, "")
    .replace(/https?:\/\/\S+/g, "link")
    .trim();
  if (!clean) return;
  window.speechSynthesis.cancel();
  const chunks = clean.match(/[^.!?\n]+[.!?]*/g) ?? [clean];
  const v = S().voice;
  const voice = pickVoice();
  chunks.forEach((c, i) => {
    const u = new SpeechSynthesisUtterance(c.trim());
    if (voice) u.voice = voice;
    u.rate = v.rate;
    u.pitch = v.pitch;
    u.volume = v.volume;
    if (i === 0) u.onstart = () => patch({ voice: { ...S().voice, speaking: true } });
    if (i === chunks.length - 1) {
      const done = () => {
        speakEndedAt = Date.now();
        patch({ voice: { ...S().voice, speaking: false } });
      };
      u.onend = done;
      u.onerror = done;
    }
    window.speechSynthesis.speak(u);
  });
}

export function stopSpeaking() {
  if ("speechSynthesis" in window) window.speechSynthesis.cancel();
  speakEndedAt = Date.now();
  if (S().voice.speaking) patch({ voice: { ...S().voice, speaking: false } });
}

// ---------- recognition ----------
const WAKE = /\b(?:hey|hi|okay|ok|hello)?\s*(?:jarvis|jarvas|jarvus|jarvice)\b[,.!:]?\s*/i;

function onResult(ev: any) {
  const v = S().voice;
  let interim = "";
  for (let i = ev.resultIndex; i < ev.results.length; i++) {
    const r = ev.results[i];
    const text: string = r[0].transcript;
    if (!r.isFinal) {
      interim += text;
      continue;
    }
    handleFinal(text.trim());
  }
  if (interim) {
    // barge-in: interrupt speech when the user says stop / the wake word
    if (v.speaking && /\b(stop|quiet|enough|jarvis)\b/i.test(interim)) stopSpeaking();
    patch({ voice: { ...S().voice, interim } });
  }
}

function handleFinal(text: string) {
  if (!text) return;
  const v = S().voice;
  patch({ voice: { ...v, interim: "" } });
  if (/^\s*(jarvis[, ]*)?(stop|quiet|be quiet|enough|shut up)\s*[.!]?$/i.test(text) && (v.speaking || Date.now() - speakEndedAt < 1500)) {
    stopSpeaking();
    return;
  }
  // ignore echo of own speech
  if (v.speaking || Date.now() - speakEndedAt < 700) {
    if (!(v.mode === "wake" && WAKE.test(text))) return;
    stopSpeaking();
  }
  const now = Date.now();
  if (v.mode === "wake") {
    const m = text.match(WAKE);
    if (m) {
      const rest = text.replace(WAKE, "").trim();
      if (rest.length > 1) {
        deliver(rest);
      } else {
        awakeUntil = now + 8000;
        patch({ voice: { ...S().voice, awake: true } });
        setTimeout(() => {
          if (Date.now() >= awakeUntil) patch({ voice: { ...S().voice, awake: false } });
        }, 8200);
        deliver("(wake)");
      }
    } else if (now < awakeUntil) {
      awakeUntil = 0;
      patch({ voice: { ...S().voice, awake: false } });
      deliver(text);
    }
    return;
  }
  // continuous / once
  const rest = text.replace(WAKE, "").trim() || text;
  deliver(rest);
  if (v.mode === "once") stopListening();
}

function deliver(text: string) {
  if (text === "(wake)") {
    handler?.("__wake__", "voice");
    return;
  }
  handler?.(text, "voice");
}

function createRecognizer() {
  const w = window as any;
  const Ctor = w.SpeechRecognition || w.webkitSpeechRecognition;
  if (!Ctor) return null;
  const r = new Ctor();
  r.continuous = true;
  r.interimResults = true;
  r.lang = "en-US";
  r.onresult = onResult;
  r.onstart = () => patch({ voice: { ...S().voice, listening: true, error: "" } });
  r.onerror = (e: any) => {
    const err = e.error as string;
    if (err === "no-speech" || err === "aborted") return;
    if (err === "not-allowed" || err === "service-not-allowed") {
      wantListening = false;
      patch({ voice: { ...S().voice, mic: "denied", mode: "off", listening: false, error: "Microphone/speech permission denied." } });
      notify("Speech recognition permission denied.", "warn");
    } else if (err === "network") {
      patch({ voice: { ...S().voice, error: "Speech recognition network error (browser speech service unreachable)." } });
    } else {
      patch({ voice: { ...S().voice, error: `Speech recognition error: ${err}` } });
    }
  };
  r.onend = () => {
    patch({ voice: { ...S().voice, listening: false } });
    if (wantListening) {
      if (restartTimer) clearTimeout(restartTimer);
      restartTimer = setTimeout(() => {
        try {
          rec?.start();
        } catch {
          /* already started */
        }
      }, 350);
    }
  };
  return r;
}

export async function startListening(mode: Exclude<VoiceMode, "off"> = "wake"): Promise<{ ok: boolean; message: string }> {
  const sup = voiceSupport();
  if (!sup.recognition) {
    patch({ voice: { ...S().voice, supported: false, error: "Speech recognition is not supported in this browser. Use Chrome or Edge." } });
    return { ok: false, message: "Speech recognition is not supported in this browser. Chrome or Edge is required." };
  }
  patch({ voice: { ...S().voice, mode, supported: true } });
  await startMeter();
  if (S().voice.mic === "denied") {
    patch({ voice: { ...S().voice, mode: "off" } });
    return { ok: false, message: "Microphone permission denied." };
  }
  wantListening = true;
  if (!rec) rec = createRecognizer();
  try {
    rec.start();
  } catch {
    /* already running */
  }
  return { ok: true, message: `Voice interface listening (${mode === "wake" ? "wake phrase: Hey JARVIS" : mode}).` };
}

export function stopListening() {
  wantListening = false;
  if (restartTimer) clearTimeout(restartTimer);
  try {
    rec?.stop();
  } catch {
    /* noop */
  }
  stopMeter();
  patch({ voice: { ...S().voice, mode: "off", listening: false, interim: "", awake: false } });
}

export function setVoiceMode(mode: VoiceMode) {
  if (mode === "off") {
    stopListening();
    return Promise.resolve({ ok: true, message: "Voice interface disabled." });
  }
  return startListening(mode);
}
