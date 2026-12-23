import { create } from "zustand";
import type { DisplayMode, ModelInfo, PartInfo } from "@/lib/holo/engine";

export type SystemMode =
  | "helmet"
  | "hologram"
  | "analysis"
  | "scanner"
  | "diagnostics"
  | "communication"
  | "assistant"
  | "command"
  | "workshop";

export const MODES: { id: SystemMode; label: string; code: string }[] = [
  { id: "helmet", label: "HELMET", code: "HLM" },
  { id: "hologram", label: "HOLOGRAM", code: "HOL" },
  { id: "analysis", label: "ANALYSIS", code: "ANL" },
  { id: "scanner", label: "SCANNER", code: "SCN" },
  { id: "diagnostics", label: "DIAGNOSTICS", code: "DGN" },
  { id: "communication", label: "COMMS", code: "COM" },
  { id: "assistant", label: "ASSISTANT", code: "AST" },
  { id: "command", label: "COMMAND", code: "CMD" },
  { id: "workshop", label: "WORKSHOP", code: "WSP" },
];

export type Layout = "immersive" | "desktop" | "compact";
export type SysState = "pending" | "init" | "online" | "degraded" | "offline";
export type SysKey = "neural" | "ai" | "vision" | "hands" | "holo" | "voice" | "diag";

export interface ChatMessage {
  id: string;
  role: "user" | "assistant" | "system";
  content: string;
  ts: number;
  source?: "voice" | "text" | "gesture" | "system";
  image?: string;
}

export interface Notice {
  id: string;
  text: string;
  level: "info" | "warn" | "alert" | "ok";
  ts: number;
}

export type VoiceMode = "off" | "wake" | "continuous" | "once";

export interface Contact {
  id: number;
  name: string;
  relation: string;
  phone: string;
  email: string;
  notes: string;
}
export interface NoteItem { id: number; title: string; body: string; createdAt: string }
export interface TaskItem { id: number; title: string; done: boolean }
export interface ReminderItem { id: number; title: string; dueAt: string; fired: boolean }

export type PendingConfirm =
  | { kind: "call"; name: string; phone: string }
  | { kind: "shutdown" }
  | null;

export interface CallState {
  status: "idle" | "handoff" | "waiting" | "incoming" | "calling" | "connecting" | "connected" | "ended" | "failed";
  via: "tel" | "webrtc" | null;
  peer: string;
  detail: string;
  room?: string;
  startedAt?: number;
}

export interface SysSnapshot {
  scope?: string;
  cpu?: { usagePct: number | null; cores: number; model: string; load1: number };
  memory?: { total: number; free: number };
  disk?: { total: number; free: number } | null;
  platform?: string;
  hostname?: string;
  uptimeSec?: number;
  process?: { rss: number; heapUsed: number; uptimeSec: number; node: string };
  error?: string;
}

export interface HandStatus {
  hands: number;
  left: string;
  right: string;
  armed: boolean;
  paused: boolean;
  interaction: "MOVE" | "ROTATE";
  fps: number;
  feedback: string;
}

interface State {
  phase: "off" | "booting" | "online" | "shutdown";
  bootLog: { key: string; text: string; state: SysState }[];
  systems: Record<SysKey, { state: SysState; detail: string }>;
  layout: Layout;
  mode: SystemMode;
  cameraGhost: boolean;

  ai: { configured: boolean; missing: string[]; model: string | null; latencyMs: number | null; lastError: string | null };
  messages: ChatMessage[];
  busy: boolean;
  task: string;
  commandLog: { text: string; ts: number; ok: boolean }[];
  notices: Notice[];
  attachments: { name: string; kind: "text" | "image"; data: string }[];

  voice: {
    mode: VoiceMode;
    supported: boolean;
    listening: boolean;
    awake: boolean;
    speaking: boolean;
    level: number;
    interim: string;
    mic: "unknown" | "granted" | "denied" | "unavailable";
    speakReplies: boolean;
    voiceURI: string;
    rate: number;
    pitch: number;
    volume: number;
    wakePhrase: string;
    error: string;
  };

  camera: "off" | "requesting" | "on" | "denied" | "unavailable" | "error";
  handsEnabled: boolean;
  handsReady: boolean;
  hand: HandStatus;
  gesture: { sensitivity: number; pinchStart: number; pinchEnd: number; calibrated: boolean; swipeNav: boolean };
  calibration: { active: boolean; step: string };

  models: ModelInfo[];
  selectedModel: string | null;
  selectedPart: PartInfo | null;
  engineFps: number;
  uploadPulse: boolean;

  sys: SysSnapshot;
  battery: { supported: boolean; level?: number; charging?: boolean };
  network: { online: boolean; type?: string; downlink?: number; rtt?: number };

  contacts: Contact[];
  notes: NoteItem[];
  tasks: TaskItem[];
  reminders: ReminderItem[];
  tool: "notes" | "tasks" | "reminders" | "calc" | "search" | "weather" | "files" | "shortcuts";
  toolOutput: { title: string; body: string } | null;

  call: CallState;
  confirm: PendingConfirm;
  patch: (p: Partial<State>) => void;
}

const sysInit = (): State["systems"] => ({
  neural: { state: "pending", detail: "" },
  ai: { state: "pending", detail: "" },
  vision: { state: "pending", detail: "" },
  hands: { state: "pending", detail: "" },
  holo: { state: "pending", detail: "" },
  voice: { state: "pending", detail: "" },
  diag: { state: "pending", detail: "" },
});

export const useJarvis = create<State>((set) => ({
  phase: "off",
  bootLog: [],
  systems: sysInit(),
  layout: "desktop",
  mode: "hologram",
  cameraGhost: false,

  ai: { configured: false, missing: [], model: null, latencyMs: null, lastError: null },
  messages: [],
  busy: false,
  task: "IDLE",
  commandLog: [],
  notices: [],
  attachments: [],

  voice: {
    mode: "off",
    supported: false,
    listening: false,
    awake: false,
    speaking: false,
    level: 0,
    interim: "",
    mic: "unknown",
    speakReplies: true,
    voiceURI: "",
    rate: 1,
    pitch: 0.9,
    volume: 1,
    wakePhrase: "hey jarvis",
    error: "",
  },

  camera: "off",
  handsEnabled: false,
  handsReady: false,
  hand: { hands: 0, left: "—", right: "—", armed: false, paused: false, interaction: "MOVE", fps: 0, feedback: "" },
  gesture: { sensitivity: 1.4, pinchStart: 0.32, pinchEnd: 0.5, calibrated: false, swipeNav: true },
  calibration: { active: false, step: "" },

  models: [],
  selectedModel: null,
  selectedPart: null,
  engineFps: 0,
  uploadPulse: false,

  sys: {},
  battery: { supported: false },
  network: { online: true },

  contacts: [],
  notes: [],
  tasks: [],
  reminders: [],
  tool: "notes",
  toolOutput: null,

  call: { status: "idle", via: null, peer: "", detail: "" },
  confirm: null,
  patch: (p) => set(p),
}));

export const S = () => useJarvis.getState();
export const patch = (p: Partial<State>) => useJarvis.setState(p);

let uid = 0;
export const newId = () => `${Date.now().toString(36)}${(uid++).toString(36)}`;

export function addMessage(m: Omit<ChatMessage, "id" | "ts"> & { ts?: number }) {
  const msg: ChatMessage = { id: newId(), ts: Date.now(), ...m };
  useJarvis.setState((s) => ({ messages: [...s.messages, msg].slice(-80) }));
  return msg;
}

export function notify(text: string, level: Notice["level"] = "info") {
  const n: Notice = { id: newId(), text, level, ts: Date.now() };
  useJarvis.setState((s) => ({ notices: [n, ...s.notices].slice(0, 8) }));
}

export function logCommand(text: string, ok = true) {
  useJarvis.setState((s) => ({ commandLog: [{ text, ts: Date.now(), ok }, ...s.commandLog].slice(0, 12) }));
}

export type { DisplayMode, ModelInfo, PartInfo };
