/* eslint-disable @typescript-eslint/no-explicit-any */
import { getEngine, type DisplayMode, type HNode } from "@/lib/holo/engine";
import { S, patch, notify, logCommand, MODES, type Layout, type SystemMode } from "@/lib/store";
import { gestures } from "@/lib/vision/controller";
import { startListening, setVoiceMode, stopSpeaking } from "@/lib/voice";
import { create, findContact, jget, jsend, refresh, remove, update } from "@/lib/api";
import { endSecureLine } from "@/lib/webrtc";

export interface Action {
  desc: string;
  params: Record<string, unknown>;
  required?: string[];
  run: (a: any) => Promise<any> | any;
}

const str = (d: string, extra: Record<string, unknown> = {}) => ({ type: "string", description: d, ...extra });
const num = (d: string) => ({ type: "number", description: d });
const bool = (d: string) => ({ type: "boolean", description: d });

const SHORTCUTS: Record<string, string> = {
  gmail: "https://mail.google.com",
  email: "https://mail.google.com",
  calendar: "https://calendar.google.com",
  maps: "https://maps.google.com",
  youtube: "https://www.youtube.com",
  github: "https://github.com",
  drive: "https://drive.google.com",
  docs: "https://docs.google.com",
  meet: "https://meet.google.com",
  whatsapp: "https://web.whatsapp.com",
  spotify: "https://open.spotify.com",
  google: "https://www.google.com",
};
export const SHORTCUT_NAMES = Object.keys(SHORTCUTS);

function needEngine() {
  const e = getEngine();
  if (!e) throw new Error("Holographic engine is not available (WebGL unsupported or not initialised).");
  return e;
}

function targetModel(name?: string) {
  const e = needEngine();
  if (name) {
    const m = e.find(name);
    if (!m) throw new Error(`No loaded model matches "${name}". Loaded: ${e.list().map((x) => x.name).join(", ") || "none"}`);
    return m;
  }
  const id = e.getSelected() ?? e.list().slice(-1)[0]?.id;
  const m = e.list().find((x) => x.id === id);
  if (!m) throw new Error("No model is loaded in the workspace.");
  return m;
}

function flatten(n: HNode, depth: number, max: number, out: string[], pad = "") {
  if (out.length > 60) return;
  out.push(`${pad}${n.name} [${n.type}${n.tris ? `, ${Math.round(n.tris)} tris` : ""}]`);
  if (depth < max) n.children.slice(0, 12).forEach((c) => flatten(c, depth + 1, max, out, pad + "  "));
}

export function fmtBytes(n: number) {
  if (n > 1e9) return `${(n / 1e9).toFixed(1)} GB`;
  if (n > 1e6) return `${(n / 1e6).toFixed(0)} MB`;
  return `${(n / 1e3).toFixed(0)} KB`;
}

export async function loadModelFromServer(row: { id: number; name: string; ext: string }) {
  const e = needEngine();
  const res = await fetch(`/api/models/${row.id}`);
  if (!res.ok) throw new Error(`Model file unavailable (${res.status}).`);
  return e.loadBuffer(await res.arrayBuffer(), row.name, row.ext, row.id);
}

export async function importModelFile(file: File) {
  const e = needEngine();
  const ext = (file.name.split(".").pop() || "").toLowerCase();
  if (ext !== "glb" && ext !== "gltf") {
    throw new Error(`.${ext} is not supported. Loaders are implemented for GLB and GLTF only.`);
  }
  patch({ task: `IMPORTING ${file.name.toUpperCase()}` });
  try {
    const buf = await file.arrayBuffer();
    let dbId: number | undefined;
    try {
      const form = new FormData();
      form.append("file", file);
      const r = await fetch("/api/models", { method: "POST", body: form });
      const j = await r.json();
      if (r.ok) dbId = j.item.id;
      else notify(`Model not persisted: ${j.error}`, "warn");
    } catch {
      notify("Model loaded but could not be saved to the server.", "warn");
    }
    const info = await e.loadBuffer(buf.slice(0), file.name.replace(/\.[^.]+$/, ""), ext, dbId);
    patch({ uploadPulse: false });
    notify(`Model imported: ${info.name}`, "ok");
    return info;
  } finally {
    patch({ task: "IDLE" });
  }
}

export const ACTIONS: Record<string, Action> = {
  set_system_mode: {
    desc: "Switch the JARVIS system mode / active workspace panel.",
    params: { mode: str("Target mode", { enum: MODES.map((m) => m.id) }) },
    required: ["mode"],
    run: ({ mode }: { mode: SystemMode }) => {
      if (!MODES.some((m) => m.id === mode)) throw new Error(`Unknown mode ${mode}`);
      patch({ mode });
      return { message: `${MODES.find((m) => m.id === mode)!.label} mode engaged.` };
    },
  },
  set_layout: {
    desc: "Switch interface layout: immersive (full helmet HUD), desktop (standard) or compact.",
    params: { layout: str("Layout", { enum: ["immersive", "desktop", "compact"] }) },
    required: ["layout"],
    run: ({ layout }: { layout: Layout }) => {
      patch({ layout });
      return { message: `${layout} layout engaged.` };
    },
  },
  set_camera_overlay: {
    desc: "Show or hide the ghosted camera feed behind the hologram (requires camera to be on).",
    params: { enabled: bool("Show camera feed") },
    required: ["enabled"],
    run: ({ enabled }: { enabled: boolean }) => {
      patch({ cameraGhost: enabled });
      return { message: enabled ? (S().camera === "on" ? "Camera overlay on." : "Camera overlay enabled, but the camera is off — activate hand tracking first.") : "Camera overlay off." };
    },
  },
  set_hand_tracking: {
    desc: "Activate or deactivate webcam hand tracking and gesture control.",
    params: { enabled: bool("true to activate") },
    required: ["enabled"],
    run: async ({ enabled }: { enabled: boolean }) => {
      if (enabled) {
        const r = await gestures.enable();
        if (!r.ok) throw new Error(r.message);
        return { message: "Hand tracking online. Show an open palm to arm gesture interaction." };
      }
      gestures.disable();
      return { message: "Hand tracking disabled and camera released." };
    },
  },
  calibrate_gestures: {
    desc: "Run the gesture calibration routine (hand must be visible to the camera).",
    params: {},
    run: async () => {
      const r = await gestures.calibrate();
      if (!r.ok) throw new Error(r.message);
      return r;
    },
  },
  set_gesture_sensitivity: {
    desc: "Set gesture sensitivity between 0.8 (low) and 2.5 (high).",
    params: { value: num("Sensitivity 0.8–2.5") },
    required: ["value"],
    run: ({ value }: { value: number }) => {
      const v = Math.min(2.5, Math.max(0.8, Number(value)));
      patch({ gesture: { ...S().gesture, sensitivity: v } });
      return { message: `Gesture sensitivity set to ${v.toFixed(1)}.` };
    },
  },
  set_interaction_mode: {
    desc: "Set gesture interaction mode: MOVE (drag object, wrist rotates) or ROTATE (drag rotates).",
    params: { mode: str("Mode", { enum: ["MOVE", "ROTATE"] }) },
    required: ["mode"],
    run: ({ mode }: { mode: "MOVE" | "ROTATE" }) => {
      gestures.setInteraction(mode);
      return { message: `Gesture interaction mode: ${mode}.` };
    },
  },
  set_voice_mode: {
    desc: "Control the microphone/voice interface: off, wake (Hey JARVIS wake phrase) or continuous conversation.",
    params: { mode: str("Voice mode", { enum: ["off", "wake", "continuous"] }) },
    required: ["mode"],
    run: async ({ mode }: { mode: "off" | "wake" | "continuous" }) => {
      const r = await setVoiceMode(mode);
      if (!r.ok) throw new Error(r.message);
      return r;
    },
  },
  stop_speaking: {
    desc: "Interrupt JARVIS speech immediately.",
    params: {},
    run: () => {
      stopSpeaking();
      return { message: "Speech interrupted." };
    },
  },
  list_models: {
    desc: "List 3D models currently loaded in the workspace and models saved in the library.",
    params: {},
    run: async () => {
      const e = getEngine();
      const loaded = e?.list().map((m) => ({ name: m.name, display: m.display, selected: m.id === e.getSelected() })) ?? [];
      const lib = await jget<{ items: { id: number; name: string; ext: string; size: number; createdAt: string }[] }>("/api/models").catch(() => ({ items: [] }));
      return { loaded, library: lib.items.map((m) => ({ name: m.name, format: m.ext, size: fmtBytes(m.size), added: m.createdAt })), message: `${loaded.length} loaded, ${lib.items.length} in library.` };
    },
  },
  load_model: {
    desc: "Load a saved 3D model from the library into the workspace. Use which='latest' for the most recent upload, or give a (partial) name. If nothing is saved the user must upload a GLB/GLTF.",
    params: { name: str("Partial model name, or 'latest'") },
    run: async ({ name }: { name?: string }) => {
      const lib = await jget<{ items: { id: number; name: string; ext: string }[] }>("/api/models");
      if (!lib.items.length) {
        patch({ uploadPulse: true, mode: "workshop" });
        (document.getElementById("jarvis-model-input") as HTMLInputElement | null)?.click();
        throw new Error("The model library is empty. I opened the workshop — use the highlighted UPLOAD button to import a GLB or GLTF file.");
      }
      const q = (name || "latest").toLowerCase().replace(/\b(the|my|model|project|3d|glb|gltf)\b/g, "").trim();
      const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, "");
      let row = !q || q === "latest" || q === "last" || q === "newest" ? lib.items[0] : lib.items.find((m) => norm(m.name).includes(norm(q)));
      if (!row) throw new Error(`No saved model matches "${name}". Available: ${lib.items.map((m) => m.name).join(", ")}`);
      const e = needEngine();
      const existing = e.list().find((m) => m.dbId === row!.id);
      if (existing) {
        e.select(existing.id);
        return { message: `${existing.name} is already loaded; selected it.` };
      }
      patch({ task: `LOADING ${row.name.toUpperCase()}` });
      try {
        const info = await loadModelFromServer(row);
        if (S().mode === "helmet" || S().mode === "assistant" || S().mode === "command" || S().mode === "diagnostics" || S().mode === "communication" || S().mode === "scanner") patch({ mode: "hologram" });
        return { message: `${info.name} loaded: ${info.stats.meshes} meshes, ${info.stats.triangles.toLocaleString()} triangles.` };
      } finally {
        patch({ task: "IDLE" });
      }
    },
  },
  open_model_upload: {
    desc: "Prompt the user to upload a GLB/GLTF file from their computer (opens the workshop and the file picker).",
    params: {},
    run: () => {
      patch({ uploadPulse: true, mode: "workshop" });
      (document.getElementById("jarvis-model-input") as HTMLInputElement | null)?.click();
      return { message: "Upload dialog requested. If your browser blocked it, press the highlighted UPLOAD button." };
    },
  },
  remove_model: {
    desc: "Remove a model from the workspace (default: the selected model).",
    params: { name: str("Model name; omit for the selected model") },
    run: ({ name }: { name?: string }) => {
      const m = targetModel(name);
      needEngine().remove(m.id);
      return { message: `${m.name} removed from the workspace.` };
    },
  },
  select_model: {
    desc: "Select a loaded model by name so later commands apply to it.",
    params: { name: str("Model name") },
    required: ["name"],
    run: ({ name }: { name: string }) => {
      const m = targetModel(name);
      needEngine().select(m.id);
      return { message: `${m.name} selected.` };
    },
  },
  set_display_mode: {
    desc: "Set the display mode of the 3D models: normal (original materials), hologram, wireframe, schematic, scanner.",
    params: { mode: str("Display mode", { enum: ["normal", "hologram", "wireframe", "schematic", "scanner"] }), name: str("Optional model name; omit for all models") },
    required: ["mode"],
    run: ({ mode, name }: { mode: DisplayMode; name?: string }) => {
      const e = needEngine();
      if (!e.list().length) throw new Error("No model is loaded.");
      const m = name ? targetModel(name) : null;
      e.setDisplay(mode, m?.id);
      return { message: `${mode} visualisation applied${m ? ` to ${m.name}` : ""}.` };
    },
  },
  transform_model: {
    desc: "Transform the selected (or named) model: rotate by degrees (yaw=turn left/right, pitch=tilt up/down, roll), scale by a factor (e.g. 1.5 or 0.5), move by scene units (x right, y up, z toward viewer), reset, or toggle continuous spin.",
    params: {
      operation: str("Operation", { enum: ["rotate", "scale", "move", "reset", "spin"] }),
      yaw: num("Degrees about vertical axis; positive turns the front to the right"),
      pitch: num("Degrees about horizontal axis; positive tips the front downward"),
      roll: num("Degrees about the front-back axis"),
      factor: num("Scale multiplier"),
      x: num("Move right (+) / left (−)"),
      y: num("Move up (+) / down (−)"),
      z: num("Move toward (+) / away (−) the viewer"),
      spin: bool("For operation=spin: on or off"),
      name: str("Optional model name"),
    },
    required: ["operation"],
    run: (a: any) => {
      const e = needEngine();
      const m = targetModel(a.name);
      const id = m.id;
      switch (a.operation) {
        case "rotate":
          e.rotateBy(Number(a.yaw ?? 0), Number(a.pitch ?? 0), Number(a.roll ?? 0), id);
          return { message: `${m.name} rotated (yaw ${a.yaw ?? 0}°, pitch ${a.pitch ?? 0}°, roll ${a.roll ?? 0}°).` };
        case "scale": {
          const f = Number(a.factor ?? 1);
          e.scaleBy(f, id);
          return { message: `${m.name} scaled by ${f}× (now ${e.getScale(id).toFixed(2)}×).` };
        }
        case "move":
          e.moveBy(Number(a.x ?? 0), Number(a.y ?? 0), Number(a.z ?? 0), id);
          return { message: `${m.name} repositioned.` };
        case "reset":
          e.resetItem(id);
          return { message: `${m.name} transform reset.` };
        case "spin":
          e.setSpin(a.spin !== false, id);
          return { message: `${m.name} continuous rotation ${a.spin !== false ? "on" : "off"}.` };
      }
      throw new Error(`Unknown operation ${a.operation}`);
    },
  },
  camera_view: {
    desc: "Move the viewing camera to inspect the model from another angle, or zoom in/out.",
    params: { view: str("Preset view", { enum: ["front", "back", "left", "right", "top", "iso", "reset"] }), zoom: num("Zoom factor: <1 zooms in, >1 zooms out") },
    run: ({ view, zoom }: { view?: any; zoom?: number }) => {
      const e = needEngine();
      if (view) e.cameraView(view);
      if (zoom) e.zoomBy(Number(zoom));
      return { message: `${view ? `${view} view` : ""}${view && zoom ? " and " : ""}${zoom ? `zoom ×${zoom}` : ""} applied.` };
    },
  },
  inspect_model: {
    desc: "Return technical statistics for a model: dimensions, mesh/material/texture counts, vertices, triangles, bounding box, hierarchy.",
    params: { name: str("Optional model name") },
    run: ({ name }: { name?: string }) => {
      const m = targetModel(name);
      const s = m.stats;
      const h: string[] = [];
      flatten(s.hierarchy, 0, 3, h);
      patch({ mode: S().mode === "analysis" || S().mode === "workshop" ? S().mode : "analysis" });
      return {
        name: m.name,
        dimensions: s.size.map((v) => +v.toFixed(3)),
        boundingBox: { min: s.min.map((v) => +v.toFixed(3)), max: s.max.map((v) => +v.toFixed(3)) },
        meshes: s.meshes,
        materials: s.materials,
        materialNames: s.materialNames.slice(0, 15),
        textures: s.textures,
        textureList: s.textureList.slice(0, 10),
        vertices: s.vertices,
        triangles: s.triangles,
        nodes: s.nodes,
        animations: s.animations,
        hierarchy: h,
        selectedPart: S().selectedPart,
        message: `${m.name}: ${s.meshes} meshes, ${s.triangles.toLocaleString()} triangles.`,
      };
    },
  },
  analyze_model_visually: {
    desc: "Capture the current 3D workspace view so you (the AI) can visually examine and describe the model. The image is attached to the conversation.",
    params: {},
    run: () => {
      const e = needEngine();
      const img = e.screenshot();
      if (!img) throw new Error("Could not capture the workspace.");
      return { message: "Workspace capture attached; describe what you see.", __image: img };
    },
  },
  select_part: {
    desc: "Select a component (mesh) of the selected model by (partial) name for inspection.",
    params: { name: str("Part name") },
    required: ["name"],
    run: ({ name }: { name: string }) => {
      const e = needEngine();
      const m = targetModel();
      e.select(m.id);
      let found: HNode | null = null;
      const walk = (n: HNode) => {
        if (!found && n.tris > 0 && n.name.toLowerCase().includes(String(name).toLowerCase())) found = n;
        n.children.forEach(walk);
      };
      walk(m.stats.hierarchy);
      if (!found) throw new Error(`No mesh named "${name}" in ${m.name}.`);
      e.selectPart((found as HNode).uuid);
      return { message: `Component ${(found as HNode).name} selected.`, part: S().selectedPart };
    },
  },
  open_tool: {
    desc: "Open an assistant tool panel: notes, tasks, reminders, calc, search, weather, files, shortcuts.",
    params: { tool: str("Tool", { enum: ["notes", "tasks", "reminders", "calc", "search", "weather", "files", "shortcuts"] }) },
    required: ["tool"],
    run: ({ tool }: { tool: any }) => {
      patch({ tool, mode: "assistant" });
      return { message: `${tool} panel open.` };
    },
  },
  search_contacts: {
    desc: "Search the contact list by name or relationship (e.g. 'father').",
    params: { query: str("Search text") },
    required: ["query"],
    run: async ({ query }: { query: string }) => {
      await refresh("contacts");
      const q = String(query).toLowerCase();
      const hits = S().contacts.filter((c) => `${c.name} ${c.relation} ${c.phone} ${c.email}`.toLowerCase().includes(q));
      patch({ mode: "communication" });
      return { contacts: hits.map((c) => ({ name: c.name, relation: c.relation, phone: c.phone || "(none)", email: c.email })), message: `${hits.length} contact(s) found.` };
    },
  },
  add_contact: {
    desc: "Add a contact to the address book.",
    params: { name: str("Name"), phone: str("Phone number in international format"), relation: str("Relation e.g. father"), email: str("Email") },
    required: ["name"],
    run: async (a: any) => {
      await create("contacts", { name: a.name, phone: a.phone ?? "", relation: a.relation ?? "", email: a.email ?? "" });
      return { message: `Contact ${a.name} saved.` };
    },
  },
  call_contact: {
    desc: "Place a phone call to a contact or number. This NEVER dials by itself: it raises an on-screen confirmation that the user must approve. After calling this tool, tell the user that confirmation is pending; do not say the call is connected.",
    params: { name: str("Contact name or relation (e.g. 'Yahya', \"Faizan's father\")"), number: str("Raw phone number if no contact") },
    run: async ({ name, number }: { name?: string; number?: string }) => {
      await refresh("contacts");
      let label = "";
      let phone = "";
      if (name) {
        const c = findContact(name);
        if (c) {
          label = c.name;
          phone = c.phone;
          if (!phone) throw new Error(`${c.name} has no phone number on file. Add one in the communications module.`);
        } else if (/^[+\d][\d\s()-]{5,}$/.test(name)) {
          label = name;
          phone = name;
        } else throw new Error(`No contact matches "${name}". Contacts: ${S().contacts.map((c) => c.name).join(", ") || "none"}`);
      } else if (number) {
        label = number;
        phone = number;
      } else throw new Error("Specify who to call.");
      patch({ confirm: { kind: "call", name: label, phone }, mode: "communication" });
      return { message: `Awaiting your confirmation to call ${label} (${phone}). Nothing has been dialled.`, pending_confirmation: true };
    },
  },
  end_call: {
    desc: "End the current call.",
    params: {},
    run: async () => {
      const c = S().call;
      if (c.status === "idle" || c.status === "ended") return { message: "There is no active call." };
      if (c.via === "webrtc") {
        await endSecureLine();
        return { message: "Secure-line call ended." };
      }
      patch({ call: { ...c, status: "ended", detail: "Marked ended. The browser handed this call to your device dialer and cannot hang it up — end it on the phone/softphone." } });
      return { message: "Call marked as ended. Note: calls handed to the device dialer must be hung up on the device itself." };
    },
  },
  add_note: {
    desc: "Save a note.",
    params: { body: str("Note text"), title: str("Optional title") },
    required: ["body"],
    run: async ({ body, title }: { body: string; title?: string }) => {
      await create("notes", { title: title ?? "", body });
      return { message: "Note saved." };
    },
  },
  list_notes: {
    desc: "List saved notes.",
    params: {},
    run: async () => {
      await refresh("notes");
      return { notes: S().notes.slice(0, 15).map((n) => ({ title: n.title, body: n.body })), message: `${S().notes.length} note(s).` };
    },
  },
  add_task: {
    desc: "Add a task to the to-do list.",
    params: { title: str("Task") },
    required: ["title"],
    run: async ({ title }: { title: string }) => {
      await create("tasks", { title });
      return { message: `Task added: ${title}.` };
    },
  },
  list_tasks: {
    desc: "List tasks.",
    params: {},
    run: async () => {
      await refresh("tasks");
      return { tasks: S().tasks.map((t) => ({ title: t.title, done: t.done })), message: `${S().tasks.filter((t) => !t.done).length} open task(s).` };
    },
  },
  complete_task: {
    desc: "Mark a task complete by (partial) title.",
    params: { title: str("Task title") },
    required: ["title"],
    run: async ({ title }: { title: string }) => {
      await refresh("tasks");
      const t = S().tasks.find((x) => !x.done && x.title.toLowerCase().includes(String(title).toLowerCase()));
      if (!t) throw new Error(`No open task matches "${title}".`);
      await update("tasks", { id: t.id, done: true });
      return { message: `Task completed: ${t.title}.` };
    },
  },
  add_reminder: {
    desc: "Create a reminder. Provide either in_minutes or an ISO 8601 local datetime in 'at'.",
    params: { title: str("What to remind"), in_minutes: num("Minutes from now"), at: str("ISO 8601 datetime") },
    required: ["title"],
    run: async ({ title, in_minutes, at }: { title: string; in_minutes?: number; at?: string }) => {
      let due: Date;
      if (in_minutes !== undefined) due = new Date(Date.now() + Number(in_minutes) * 60000);
      else if (at) due = new Date(at);
      else throw new Error("Specify in_minutes or at.");
      if (isNaN(due.getTime())) throw new Error("Invalid time.");
      await create("reminders", { title, dueAt: due.toISOString() });
      return { message: `Reminder set for ${due.toLocaleString()}: ${title}.` };
    },
  },
  list_reminders: {
    desc: "List reminders and upcoming schedule.",
    params: {},
    run: async () => {
      await refresh("reminders");
      return { reminders: S().reminders.map((r) => ({ title: r.title, due: new Date(r.dueAt).toLocaleString(), done: r.fired })), message: `${S().reminders.filter((r) => !r.fired).length} pending reminder(s).` };
    },
  },
  calculate: {
    desc: "Evaluate a mathematical expression. Supports + - * / % ^ ( ) sqrt sin cos tan log ln abs pi e.",
    params: { expression: str("Expression") },
    required: ["expression"],
    run: ({ expression }: { expression: string }) => {
      const v = safeCalc(expression);
      patch({ toolOutput: { title: "CALCULATION", body: `${expression} = ${v}` } });
      return { result: v, message: `${expression} = ${v}` };
    },
  },
  web_search: {
    desc: "Search the web (DuckDuckGo instant answers + Wikipedia) and return result snippets.",
    params: { query: str("Query") },
    required: ["query"],
    run: async ({ query }: { query: string }) => {
      patch({ task: "WEB SEARCH" });
      try {
        const r = await jget<{ results: { title: string; snippet: string; url: string }[]; sources: string[] }>(`/api/search?q=${encodeURIComponent(query)}`);
        patch({ toolOutput: { title: `SEARCH: ${query}`, body: r.results.map((x) => `${x.title}\n${x.snippet}\n${x.url}`).join("\n\n") } });
        return { ...r, message: `${r.results.length} result(s).` };
      } finally {
        patch({ task: "IDLE" });
      }
    },
  },
  get_weather: {
    desc: "Current weather and 3-day forecast for a city (or the device location if no city is given and permission is granted).",
    params: { city: str("City name") },
    run: async ({ city }: { city?: string }) => {
      let q = city ? `city=${encodeURIComponent(city)}` : "";
      if (!city) {
        const pos = await new Promise<GeolocationPosition>((res, rej) => {
          if (!navigator.geolocation) return rej(new Error("Geolocation unsupported; name a city instead."));
          navigator.geolocation.getCurrentPosition(res, () => rej(new Error("Location permission unavailable; name a city instead.")), { timeout: 8000 });
        });
        q = `lat=${pos.coords.latitude}&lon=${pos.coords.longitude}`;
      }
      const w = await jget<any>(`/api/weather?${q}`);
      patch({ toolOutput: { title: `WEATHER · ${w.place}`, body: `${w.temperatureC}°C (feels ${w.feelsLikeC}°C), ${w.condition}\nHumidity ${w.humidity}% · Wind ${w.windKmh} km/h\n\n${w.forecast.map((f: any) => `${f.date}: ${f.minC}–${f.maxC}°C, rain ${f.rainPct}%`).join("\n")}` } });
      return { ...w, message: `${w.place}: ${w.temperatureC}°C, ${w.condition}.` };
    },
  },
  get_time: {
    desc: "Current local date and time.",
    params: {},
    run: () => {
      const d = new Date();
      return { iso: d.toISOString(), local: d.toLocaleString(), timezone: Intl.DateTimeFormat().resolvedOptions().timeZone, message: `It is ${d.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })} on ${d.toLocaleDateString(undefined, { weekday: "long", month: "long", day: "numeric" })}.` };
    },
  },
  get_diagnostics: {
    desc: "Report real system diagnostics: CPU, RAM, storage (of the JARVIS host), battery, network, camera, microphone, AI link, render performance.",
    params: {},
    run: async () => {
      const t0 = performance.now();
      const sys = await jget<any>("/api/system").catch((e) => ({ error: String(e) }));
      patch({ sys, mode: "diagnostics" });
      const s = S();
      const mem = sys.memory ? { usedPct: +((1 - sys.memory.free / sys.memory.total) * 100).toFixed(1), total: fmtBytes(sys.memory.total) } : "unavailable";
      return {
        scope: "CPU/RAM/disk describe the machine running the JARVIS server",
        cpu: sys.cpu ? { usagePct: sys.cpu.usagePct, cores: sys.cpu.cores } : "unavailable",
        memory: mem,
        disk: sys.disk ? { usedPct: +((1 - sys.disk.free / sys.disk.total) * 100).toFixed(1), total: fmtBytes(sys.disk.total) } : "unavailable",
        battery: s.battery.supported ? { pct: Math.round((s.battery.level ?? 0) * 100), charging: s.battery.charging } : "unavailable (Battery API unsupported by this browser)",
        network: s.network,
        camera: s.camera,
        microphone: s.voice.mic,
        ai: s.ai.configured ? `configured (${s.ai.model})` : `not configured (missing ${s.ai.missing.join(", ")})`,
        renderFps: s.engineFps,
        handTrackingFps: s.hand.fps,
        serverLatencyMs: Math.round(performance.now() - t0),
        message: "Diagnostics compiled.",
      };
    },
  },
  open_shortcut: {
    desc: `Open an application shortcut in a new tab. Known: ${SHORTCUT_NAMES.join(", ")}.`,
    params: { name: str("Shortcut name") },
    required: ["name"],
    run: ({ name }: { name: string }) => {
      const key = SHORTCUT_NAMES.find((k) => String(name).toLowerCase().includes(k));
      if (!key) throw new Error(`Unknown shortcut "${name}". Known: ${SHORTCUT_NAMES.join(", ")}`);
      const w = window.open(SHORTCUTS[key], "_blank", "noopener");
      if (!w) throw new Error("The browser blocked the new tab. Allow pop-ups for this site, or use the SHORTCUTS panel.");
      return { message: `${key} opened.` };
    },
  },
  shutdown_system: {
    desc: "Begin the JARVIS shutdown sequence (asks the user to confirm on screen).",
    params: {},
    run: () => {
      patch({ confirm: { kind: "shutdown" } });
      return { message: "Awaiting confirmation to shut down.", pending_confirmation: true };
    },
  },
};

export function safeCalc(expr: string): number {
  let e = String(expr).toLowerCase().replace(/×/g, "*").replace(/÷/g, "/").replace(/\^/g, "**").replace(/,/g, "");
  e = e.replace(/\bpi\b/g, "Math.PI").replace(/\be\b/g, "Math.E");
  e = e.replace(/\b(sqrt|sin|cos|tan|abs|log|ln)\b/g, (m) => (m === "ln" ? "Math.log" : m === "log" ? "Math.log10" : `Math.${m}`));
  const stripped = e.replace(/Math\.(PI|E|sqrt|sin|cos|tan|abs|log10|log)/g, "");
  if (!/^[0-9+\-*/().%\s]*$/.test(stripped)) throw new Error("Expression contains unsupported characters.");
  const v = Function(`"use strict"; return (${e});`)();
  if (typeof v !== "number" || !isFinite(v)) throw new Error("Result is not a finite number.");
  return +v.toPrecision(12);
}

export function toolDefs() {
  return Object.entries(ACTIONS).map(([name, a]) => ({
    type: "function",
    function: {
      name,
      description: a.desc,
      parameters: { type: "object", properties: a.params, required: a.required ?? [] },
    },
  }));
}

export async function execute(name: string, args: Record<string, unknown>): Promise<{ ok: boolean; result: any }> {
  const a = ACTIONS[name];
  if (!a) return { ok: false, result: { error: `Unknown tool ${name}` } };
  patch({ task: name.replace(/_/g, " ").toUpperCase() });
  try {
    const r = await a.run(args);
    logCommand(`${name}${Object.keys(args).length ? " " + JSON.stringify(args).slice(0, 60) : ""}`, true);
    return { ok: true, result: r };
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    logCommand(`${name} ✗ ${msg.slice(0, 50)}`, false);
    return { ok: false, result: { error: msg } };
  } finally {
    patch({ task: "IDLE" });
  }
}

export { startListening, jsend, remove };
