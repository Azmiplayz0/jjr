import { SHORTCUT_NAMES } from "./actions";

export interface Step {
  name: string;
  args: Record<string, unknown>;
}

const MODE_WORDS: [RegExp, string][] = [
  [/\b(helmet)\b/, "helmet"],
  [/\b(workshop)\b/, "workshop"],
  [/\b(analysis)\b/, "analysis"],
  [/\b(command (?:mode|center|centre))\b/, "command"],
  [/\b(assistant|conversation)\b/, "assistant"],
  [/\b(contacts?|communications?|comms)\b/, "communication"],
  [/\b(scanner|camera scan)\b/, "scanner"],
  [/\b(hologram|holographic) (?:mode|workspace)\b|\bworkspace\b/, "hologram"],
];

/**
 * Deterministic command interpreter used when the AI core is offline/unreachable.
 * Every match maps to a real action in actions.ts; it never fabricates results.
 */
export function interpret(raw: string): Step[] | null {
  let t = raw.toLowerCase().trim().replace(/[?!.]+$/g, "");
  t = t.replace(/^(?:hey |ok |okay )?jarvis[, ]*/, "").replace(/^(?:please|could you|can you|would you|i want you to)\s+/, "").replace(/\s+please$/, "");
  const m = (re: RegExp) => t.match(re);
  let x: RegExpMatchArray | null;

  if (/^(stop|quiet|enough|be quiet)( talking| speaking)?$/.test(t)) return [{ name: "stop_speaking", args: {} }];

  const on = /\b(activate|enable|start|turn on|engage|switch on|open)\b/.test(t);
  const off = /\b(deactivate|disable|stop|turn off|disengage|switch off|close)\b/.test(t);
  if (/\b(hand|gesture)s?( tracking| control| input)?\b/.test(t) && (on || off)) {
    return [{ name: "set_hand_tracking", args: { enabled: !off } }];
  }
  if (/calibrat/.test(t)) return [{ name: "calibrate_gestures", args: {} }];
  if (/\b(microphone|voice|listening|wake word)\b/.test(t) && (on || off)) {
    return [{ name: "set_voice_mode", args: { mode: off && !/start|enable|activate|turn on|engage/.test(t) ? "off" : /continuous|conversation/.test(t) ? "continuous" : "wake" } }];
  }
  if (/immersive|full[- ]?screen helmet/.test(t)) return [{ name: "set_layout", args: { layout: "immersive" } }];
  if (/\bcompact\b/.test(t)) return [{ name: "set_layout", args: { layout: "compact" } }];
  if (/\b(standard|desktop)\b/.test(t) && /(mode|layout|view|switch)/.test(t)) return [{ name: "set_layout", args: { layout: "desktop" } }];

  if (/shut ?down|power down|power off/.test(t)) return [{ name: "shutdown_system", args: {} }];

  // calls
  if ((x = m(/^(?:call|phone|ring|dial)\s+(.+)$/))) return [{ name: "call_contact", args: { name: x[1].replace(/^my\s+/, "") } }];
  if (/\b(end|hang ?up|terminate|disconnect)\b.*\b(call|line|phone)\b|^hang up$/.test(t)) return [{ name: "end_call", args: {} }];

  // model control
  if (/(make|turn|switch|set|show|render|display).*\b(holographic|hologram)\b(?! mode| workspace)/.test(t) && !/mode|workspace/.test(t)) return [{ name: "set_display_mode", args: { mode: "hologram" } }];
  if ((x = m(/\b(wireframe|schematic|normal|original|holographic|hologram|scanner|scan)\b.*\b(visuali[sz]ation|view|mode|materials?|display)\b|\b(make|switch|show|render|display)\b.*\b(wireframe|schematic|normal|original)\b/))) {
    const w = (t.match(/wireframe|schematic|normal|original|holo\w*|scan\w*/) ?? [""])[0];
    const mode = w.startsWith("wire") ? "wireframe" : w.startsWith("schem") ? "schematic" : w.startsWith("scan") ? "scanner" : w.startsWith("holo") ? "hologram" : "normal";
    if (!(mode === "scanner" && /scanner mode|open|camera/.test(t))) return [{ name: "set_display_mode", args: { mode } }];
  }
  if ((x = m(/\b(load|open|bring up|import|show|pull up)\s+(?:me\s+)?(?:my\s+|the\s+)?(.*?)\s*(?:3d\s*)?(?:model|project|glb|gltf|design)\b/))) {
    const name = x[2].replace(/\b(latest|last|newest|recent)\b/g, "").trim();
    return [{ name: "load_model", args: { name: name || "latest" } }];
  }
  if (/\b(upload|import)\b/.test(t) && /(model|glb|gltf|file)/.test(t)) return [{ name: "open_model_upload", args: {} }];
  if (/\b(remove|delete|unload|dismiss)\b.*\b(model|hologram|object)\b/.test(t)) return [{ name: "remove_model", args: {} }];
  if (/\bstop (rotating|spinning)\b/.test(t)) return [{ name: "transform_model", args: { operation: "spin", spin: false } }];
  if ((x = m(/\brotate\b.*?(-?\d+(?:\.\d+)?)\s*(?:degrees?|°|deg)?/))) {
    const deg = Number(x[1]);
    const dir = /\bleft\b/.test(t) ? -1 : 1;
    if (/\b(up|upward)\b/.test(t)) return [{ name: "transform_model", args: { operation: "rotate", pitch: -deg } }];
    if (/\b(down|downward)\b/.test(t)) return [{ name: "transform_model", args: { operation: "rotate", pitch: deg } }];
    return [{ name: "transform_model", args: { operation: "rotate", yaw: deg * dir } }];
  }
  if (/\b(rotate|spin)\b.*\b(hologram|model|it|object)\b|^(rotate|spin)$/.test(t)) return [{ name: "transform_model", args: { operation: "spin", spin: true } }];
  if (/\bzoom (in|closer)\b/.test(t)) return [{ name: "camera_view", args: { zoom: 0.7 } }];
  if (/\bzoom (out|back)\b/.test(t)) return [{ name: "camera_view", args: { zoom: 1.4 } }];
  if ((x = m(/\b(front|back|left|right|top|isometric|iso)\s+view\b/))) return [{ name: "camera_view", args: { view: x[1] === "isometric" ? "iso" : x[1] } }];
  if (/\breset\b.*\b(view|camera)\b/.test(t)) return [{ name: "camera_view", args: { view: "reset" } }];
  if (/\breset\b.*\b(model|hologram|object|it)\b/.test(t)) return [{ name: "transform_model", args: { operation: "reset" } }];
  if ((x = m(/\bscale\b.*?(\d+(?:\.\d+)?)\s*(%|x|times)?/))) {
    const n = Number(x[1]);
    return [{ name: "transform_model", args: { operation: "scale", factor: x[2] === "%" ? n / 100 : n } }];
  }
  if (/\b(bigger|larger|enlarge|expand|scale up)\b/.test(t)) return [{ name: "transform_model", args: { operation: "scale", factor: 1.3 } }];
  if (/\b(smaller|shrink|reduce|scale down)\b/.test(t)) return [{ name: "transform_model", args: { operation: "scale", factor: 0.75 } }];
  if (/\b(analy[sz]e|inspect|describe|examine|scan)\b.*\b(model|hologram|object|design|this|it)\b/.test(t)) return [{ name: "inspect_model", args: {} }];

  // assistant
  if ((x = m(/^(?:take a note|add (?:a )?note|make a note|note)(?: that| to| down)?[: ]+(.+)$/))) return [{ name: "add_note", args: { body: x[1] } }];
  if ((x = m(/^(?:add (?:a )?task|add to my (?:to-?do|tasks?)(?: list)?|new task|todo)[: ]*(.+)$/))) return [{ name: "add_task", args: { title: x[1] } }];
  if ((x = m(/remind me (?:to |about )?(.+?)\s+in\s+(\d+)\s*(second|sec|minute|min|hour|hr)s?/))) {
    const n = Number(x[2]);
    const mins = /^(second|sec)/.test(x[3]) ? n / 60 : /^(hour|hr)/.test(x[3]) ? n * 60 : n;
    return [{ name: "add_reminder", args: { title: x[1], in_minutes: mins } }];
  }
  if ((x = m(/weather(?:\s+(?:in|for|at))?\s*(.*)$/))) return [{ name: "get_weather", args: x[1] ? { city: x[1] } : {} }];
  if ((x = m(/^(?:search(?: the web)?(?: for)?|google|look up|find out about)\s+(.+)$/))) return [{ name: "web_search", args: { query: x[1] } }];
  if ((x = m(/^(?:calculate|compute|what(?:'s| is)|how much is)\s+([\d\s+\-*/().^%x×÷]+)$/))) {
    return [{ name: "calculate", args: { expression: x[1].replace(/x/g, "*") } }];
  }
  if (/\b(what(?:'s| is) the time|current time|what time|the date|today'?s date)\b/.test(t)) return [{ name: "get_time", args: {} }];
  if (/\b(diagnostics?|system (?:status|health)|how(?:'s| is) the system)\b/.test(t)) return [{ name: "get_diagnostics", args: {} }];
  if ((x = m(/^open\s+(?:my\s+)?(notes|tasks|reminders|calculator|shortcuts)$/))) return [{ name: "open_tool", args: { tool: x[1] === "calculator" ? "calc" : x[1] } }];
  if ((x = m(new RegExp(`^(?:open|launch|go to)\\s+(${SHORTCUT_NAMES.join("|")})$`)))) return [{ name: "open_shortcut", args: { name: x[1] } }];

  if (/\b(open|show|switch to|go to|bring up|engage|activate|enter)\b/.test(t) || /\bmode\b/.test(t)) {
    for (const [re, mode] of MODE_WORDS) if (re.test(t)) return [{ name: "set_system_mode", args: { mode } }];
  }
  return null;
}
