import { getEngine } from "@/lib/holo/engine";
import { S, patch, notify, logCommand, MODES, type SystemMode } from "@/lib/store";
import { analyze, detectHands, getVideoEl, initHandLandmarker, startCamera, stopCamera, CONNECTIONS, type HandState } from "./hands";

type Pt = { x: number; y: number };
type Grab = { id: string; g: NonNullable<ReturnType<NonNullable<ReturnType<typeof getEngine>>["grabStart"]>>; lastRoll: number; last: Pt };

const SIDE_COLOR = { Left: "#19e6ff", Right: "#ffb347" } as const;
const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));

class GestureController {
  private running = false;
  private raf = 0;
  private lastVideoTime = -1;
  private lastDetect = 0;
  private overlay: HTMLCanvasElement | null = null;
  private prevPinch: Record<string, boolean> = {};
  private pinchFrames: Record<string, number> = {};
  private smooth: Record<string, Pt> = {};
  private lastSeen = 0;
  private openSince = 0;
  private fistSince = 0;
  private peaceSince = 0;
  private lastToggle = 0;
  private lastModeSwitch = 0;
  private lastSwipe = 0;
  private grab: Grab | null = null;
  private scale: { id: string; base: number; baseScale: number } | null = null;
  private point: { id: string | null; since: number } = { id: null, since: 0 };
  private swipeHist: { t: number; x: number; y: number }[] = [];
  private lastStatus = 0;
  private fpsCount = 0;
  private fpsT = 0;
  private fb = { text: "", until: 0 };
  private calib: { phase: "open" | "pinch" | null; samples: number[]; until: number } = { phase: null, samples: [], until: 0 };
  private lastStates: HandState[] = [];

  setOverlay(c: HTMLCanvasElement | null) {
    this.overlay = c;
  }

  isRunning() {
    return this.running;
  }

  async enable(): Promise<{ ok: boolean; message: string }> {
    if (this.running) return { ok: true, message: "Hand tracking already active." };
    patch({ handsEnabled: true });
    const camOk = await startCamera();
    if (!camOk) {
      patch({ handsEnabled: false });
      const cam = S().camera;
      return {
        ok: false,
        message:
          cam === "denied"
            ? "Camera permission was denied. Allow camera access in the browser's site settings."
            : cam === "unavailable"
              ? "No camera available on this device or the browser does not support camera access."
              : "Camera could not be started.",
      };
    }
    try {
      await initHandLandmarker();
    } catch (e) {
      patch({ handsEnabled: false, handsReady: false });
      return { ok: false, message: `Hand tracking model failed to load: ${String(e)}` };
    }
    patch({ handsReady: true });
    this.running = true;
    this.lastVideoTime = -1;
    this.loop();
    return { ok: true, message: "Hand tracking online." };
  }

  disable() {
    this.running = false;
    cancelAnimationFrame(this.raf);
    this.releaseAll();
    stopCamera();
    patch({
      handsEnabled: false,
      hand: { ...S().hand, hands: 0, left: "—", right: "—", armed: false, fps: 0, feedback: "" },
    });
    this.clearOverlay();
  }

  setInteraction(mode: "MOVE" | "ROTATE") {
    patch({ hand: { ...S().hand, interaction: mode } });
  }

  setPaused(p: boolean) {
    patch({ hand: { ...S().hand, paused: p } });
    if (p) this.releaseAll();
  }

  private feedback(text: string, ms = 1600) {
    this.fb = { text, until: performance.now() + ms };
    patch({ hand: { ...S().hand, feedback: text } });
  }

  // ---------- calibration ----------
  calibrate(): Promise<{ ok: boolean; message: string }> {
    return new Promise((resolve) => {
      if (!this.running) return resolve({ ok: false, message: "Hand tracking is not active." });
      patch({ calibration: { active: true, step: "HOLD ONE HAND OPEN AND RELAXED…" } });
      this.calib = { phase: "open", samples: [], until: performance.now() + 3000 };
      let openMed = 1;
      const poll = setInterval(() => {
        const now = performance.now();
        if (!this.calib.phase || now < this.calib.until) return;
        const sorted = [...this.calib.samples].sort((a, b) => a - b);
        if (sorted.length < 10) {
          clearInterval(poll);
          this.calib.phase = null;
          patch({ calibration: { active: false, step: "" } });
          return resolve({ ok: false, message: "Calibration failed — hand not visible long enough." });
        }
        const med = sorted[Math.floor(sorted.length / 2)];
        if (this.calib.phase === "open") {
          openMed = med;
          this.calib = { phase: "pinch", samples: [], until: now + 3000 };
          patch({ calibration: { active: true, step: "NOW PINCH THUMB AND INDEX TOGETHER AND HOLD…" } });
        } else {
          clearInterval(poll);
          this.calib.phase = null;
          const pinchMed = med;
          const start = clamp(pinchMed + 0.3 * (openMed - pinchMed), 0.15, 0.6);
          const end = clamp(pinchMed + 0.55 * (openMed - pinchMed), start + 0.08, 0.8);
          patch({
            gesture: { ...S().gesture, pinchStart: start, pinchEnd: end, calibrated: true },
            calibration: { active: false, step: "" },
          });
          notify(`Calibration complete. Pinch threshold ${start.toFixed(2)}/${end.toFixed(2)}`, "ok");
          resolve({ ok: true, message: `Calibration complete. Pinch engage ${start.toFixed(2)}, release ${end.toFixed(2)}.` });
        }
      }, 200);
    });
  }

  // ---------- loop ----------
  private loop = () => {
    if (!this.running) return;
    this.raf = requestAnimationFrame(this.loop);
    const v = getVideoEl();
    if (!v || v.readyState < 2 || document.hidden) return;
    const now = performance.now();
    if (now - this.lastDetect < 28) return; // ≈30 fps cap
    if (v.currentTime === this.lastVideoTime) return;
    this.lastVideoTime = v.currentTime;
    this.lastDetect = now;
    let res;
    try {
      res = detectHands(v, now);
    } catch {
      return;
    }
    if (!res) return;
    this.fpsCount++;
    if (now - this.fpsT > 1000) {
      patch({ hand: { ...S().hand, fps: Math.round((this.fpsCount * 1000) / (now - this.fpsT)) } });
      this.fpsCount = 0;
      this.fpsT = now;
    }
    const states: HandState[] = res.landmarks.map((lm, i) => {
      const label = res.handednesses[i]?.[0]?.categoryName ?? "Right";
      const st = analyze(lm, label, !!this.prevPinch[label]);
      this.prevPinch[label] = st.pinching;
      return st;
    });
    // de-duplicate if both flagged as same side
    if (states.length === 2 && states[0].side === states[1].side) {
      states[1].side = states[0].side === "Left" ? "Right" : "Left";
    }
    this.lastStates = states;
    this.process(states, now);
    this.draw(states, now);
  };

  private toNdc(p: Pt, key: string, alpha = 0.55): Pt {
    const gain = S().gesture.sensitivity;
    const raw = { x: clamp((p.x - 0.5) * gain * 2, -1, 1), y: clamp(-(p.y - 0.5) * gain * 2, -1, 1) };
    const prev = this.smooth[key];
    const out = prev ? { x: prev.x + (raw.x - prev.x) * alpha, y: prev.y + (raw.y - prev.y) * alpha } : raw;
    this.smooth[key] = out;
    return out;
  }

  private releaseAll() {
    this.grab = null;
    this.scale = null;
    this.point = { id: null, since: 0 };
    getEngine()?.hover(null);
  }

  private process(states: HandState[], now: number) {
    const eng = getEngine();
    const hs = S().hand;

    // status (throttled)
    if (now - this.lastStatus > 120) {
      this.lastStatus = now;
      const find = (s: "Left" | "Right") => {
        const h = states.find((x) => x.side === s);
        return h ? `${h.gesture.toUpperCase()} · ${h.facing}` : "—";
      };
      const fbText = now < this.fb.until ? this.fb.text : "";
      patch({ hand: { ...S().hand, hands: states.length, left: find("Left"), right: find("Right"), feedback: fbText } });
    }

    if (!states.length) {
      this.releaseAll();
      this.smooth = {};
      this.pinchFrames = {};
      if (hs.armed && now - this.lastSeen > 2500) {
        patch({ hand: { ...S().hand, armed: false } });
      }
      this.openSince = 0;
      return;
    }
    this.lastSeen = now;

    // calibration capture
    if (this.calib.phase) {
      const h = states[0];
      if (this.calib.phase === "open" && h.gesture !== "fist") this.calib.samples.push(h.pinchRatio);
      if (this.calib.phase === "pinch" && h.pinchRatio < 0.7) this.calib.samples.push(h.pinchRatio);
      return;
    }

    // closed fist (held) toggles pause
    const fist = states.some((h) => h.gesture === "fist");
    if (fist) {
      if (!this.fistSince) this.fistSince = now;
      if (now - this.fistSince > 900 && now - this.lastToggle > 1600) {
        this.lastToggle = now;
        const p = !S().hand.paused;
        this.setPaused(p);
        this.feedback(p ? "GESTURE INPUT PAUSED" : "GESTURE INPUT RESUMED", 2000);
        logCommand(p ? "Gesture: fist → pause" : "Gesture: fist → resume");
      }
    } else this.fistSince = 0;
    if (S().hand.paused) return;

    // arming with open palm
    const open = states.some((h) => h.gesture === "open");
    if (!S().hand.armed) {
      if (open) {
        if (!this.openSince) this.openSince = now;
        if (now - this.openSince > 500) {
          patch({ hand: { ...S().hand, armed: true } });
          this.feedback("INTERACTION ACTIVE");
          logCommand("Gesture: open palm → interaction active");
        }
      } else this.openSince = 0;
      return;
    }
    if (!eng) return;

    // pinch debounce (accidental activation prevention): 3 consecutive frames
    for (const h of states) this.pinchFrames[h.side] = h.pinching ? (this.pinchFrames[h.side] ?? 0) + 1 : 0;
    const pinchers = states.filter((h) => h.pinching && (this.pinchFrames[h.side] ?? 0) >= 3);

    if (pinchers.length === 2) {
      this.grab = null;
      const a = pinchers[0].pinchPt, b = pinchers[1].pinchPt;
      const dist = Math.hypot(a.x - b.x, a.y - b.y);
      if (!this.scale) {
        const mid = this.toNdc({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }, "mid");
        const id = eng.getSelected() ?? eng.pick(mid.x, mid.y);
        if (id && dist > 0.02) {
          eng.select(id);
          this.scale = { id, base: dist, baseScale: eng.getScale(id) };
          this.feedback("TWO-HAND SCALE");
        }
      } else {
        const ratio = Math.pow(dist / this.scale.base, 1 + (S().gesture.sensitivity - 1.4) * 0.3);
        eng.setScale(this.scale.baseScale * ratio, this.scale.id);
      }
      return;
    }
    this.scale = null;

    if (pinchers.length === 1) {
      const h = pinchers[0];
      const p = this.toNdc(h.pinchPt, h.side);
      if (!this.grab) {
        const id = eng.pick(p.x, p.y) ?? eng.getSelected();
        if (id) {
          eng.select(id);
          const g = eng.grabStart(id, p.x, p.y);
          if (g) {
            this.grab = { id, g, lastRoll: h.roll, last: p };
            this.feedback("OBJECT GRABBED");
          }
        } else this.feedback("NO OBJECT IN RANGE");
      } else {
        const interaction = S().hand.interaction;
        let dRoll = h.roll - this.grab.lastRoll;
        if (dRoll > Math.PI) dRoll -= 2 * Math.PI;
        if (dRoll < -Math.PI) dRoll += 2 * Math.PI;
        this.grab.lastRoll = h.roll;
        const sens = S().gesture.sensitivity / 1.4;
        if (interaction === "MOVE") {
          eng.grabMove(this.grab.g, p.x, p.y);
          if (Math.abs(dRoll) > 0.012) eng.rotateBy((dRoll * 180) / Math.PI * 1.4 * sens, 0, 0, this.grab.id);
        } else {
          const dx = p.x - this.grab.last.x;
          const dy = p.y - this.grab.last.y;
          eng.rotateBy(dx * 220 * sens, -dy * 220 * sens, 0, this.grab.id);
        }
        this.grab.last = p;
      }
      return;
    }
    if (this.grab) {
      this.grab = null;
      this.feedback("OBJECT RELEASED");
    }

    // pointing → hover + dwell select
    const pointer = states.find((h) => h.gesture === "point");
    if (pointer) {
      const p = this.toNdc(pointer.tip, "tip", 0.6);
      const id = eng.pick(p.x, p.y);
      eng.hover(id);
      if (id !== this.point.id) this.point = { id, since: now };
      else if (id && now - this.point.since > 700 && eng.getSelected() !== id) {
        eng.select(id);
        this.feedback("OBJECT SELECTED");
        logCommand("Gesture: point → select object");
      }
    } else {
      if (this.point.id) eng.hover(null);
      this.point = { id: null, since: 0 };
    }

    // two-finger gesture → switch interaction mode
    const peace = states.some((h) => h.gesture === "peace");
    if (peace) {
      if (!this.peaceSince) this.peaceSince = now;
      if (now - this.peaceSince > 600 && now - this.lastModeSwitch > 1500) {
        this.lastModeSwitch = now;
        const next = S().hand.interaction === "MOVE" ? "ROTATE" : "MOVE";
        this.setInteraction(next);
        this.feedback(`INTERACTION MODE: ${next}`, 2000);
        logCommand(`Gesture: two-finger → ${next}`);
      }
    } else this.peaceSince = 0;

    // swipe (open palm) → change panels
    const o = states.find((h) => h.gesture === "open");
    if (o && S().gesture.swipeNav) {
      this.swipeHist.push({ t: now, x: o.palm.x, y: o.palm.y });
      this.swipeHist = this.swipeHist.filter((s) => now - s.t < 350);
      const first = this.swipeHist[0];
      const dx = o.palm.x - first.x;
      const dy = o.palm.y - first.y;
      if (now - first.t > 120 && Math.abs(dx) > 0.3 && Math.abs(dy) < 0.15 && now - this.lastSwipe > 1400) {
        this.lastSwipe = now;
        this.swipeHist = [];
        const idx = MODES.findIndex((m) => m.id === S().mode);
        const n = MODES[(idx + (dx > 0 ? 1 : -1) + MODES.length) % MODES.length];
        patch({ mode: n.id as SystemMode });
        this.feedback(`SWIPE ${dx > 0 ? "→" : "←"} ${n.label}`);
        logCommand(`Gesture: swipe → ${n.label}`);
      }
    } else this.swipeHist = [];
  }

  // ---------- overlay ----------
  private clearOverlay() {
    const c = this.overlay;
    if (c) c.getContext("2d")?.clearRect(0, 0, c.width, c.height);
  }

  private draw(states: HandState[], now: number) {
    const c = this.overlay;
    if (!c) return;
    const w = c.clientWidth, h = c.clientHeight;
    if (c.width !== w || c.height !== h) {
      c.width = w;
      c.height = h;
    }
    const g = c.getContext("2d");
    if (!g) return;
    g.clearRect(0, 0, w, h);
    const gain = S().gesture.sensitivity;
    const map = (p: Pt) => ({ x: (0.5 + (p.x - 0.5) * gain) * w, y: (0.5 + (p.y - 0.5) * gain) * h });
    const armed = S().hand.armed;
    const paused = S().hand.paused;
    for (const hd of states) {
      const col = paused ? "#ff4a3d" : SIDE_COLOR[hd.side];
      g.strokeStyle = col;
      g.fillStyle = col;
      g.globalAlpha = armed ? 0.85 : 0.45;
      g.lineWidth = 1.5;
      g.beginPath();
      for (const [a, b] of CONNECTIONS) {
        const pa = map(hd.lm[a]), pb = map(hd.lm[b]);
        g.moveTo(pa.x, pa.y);
        g.lineTo(pb.x, pb.y);
      }
      g.stroke();
      for (let i = 0; i < 21; i++) {
        const p = map(hd.lm[i]);
        g.beginPath();
        g.arc(p.x, p.y, i === 4 || i === 8 ? 4 : 2.2, 0, Math.PI * 2);
        g.fill();
      }
      g.globalAlpha = 1;
      const wr = map(hd.lm[0]);
      g.font = "11px Consolas, monospace";
      g.fillText(`${hd.side.toUpperCase()} · ${hd.gesture.toUpperCase()} · ${hd.facing}`, wr.x - 40, wr.y + 20);
      // reticle at pinch point / tip
      const rp = map(hd.gesture === "point" ? hd.tip : hd.pinchPt);
      if (hd.pinching || hd.gesture === "point") {
        const r = hd.pinching ? 14 : 18;
        g.lineWidth = 2;
        g.beginPath();
        g.arc(rp.x, rp.y, r, 0, Math.PI * 2);
        g.stroke();
        g.beginPath();
        g.moveTo(rp.x - r - 6, rp.y); g.lineTo(rp.x - r + 4, rp.y);
        g.moveTo(rp.x + r + 6, rp.y); g.lineTo(rp.x + r - 4, rp.y);
        g.moveTo(rp.x, rp.y - r - 6); g.lineTo(rp.x, rp.y - r + 4);
        g.moveTo(rp.x, rp.y + r + 6); g.lineTo(rp.x, rp.y + r - 4);
        g.stroke();
        if (hd.gesture === "point" && this.point.id) {
          const prog = clamp((now - this.point.since) / 700, 0, 1);
          g.strokeStyle = "#ffffff";
          g.lineWidth = 3;
          g.beginPath();
          g.arc(rp.x, rp.y, r + 8, -Math.PI / 2, -Math.PI / 2 + prog * Math.PI * 2);
          g.stroke();
        }
      }
    }
    if (states.length === 2 && states.every((s) => s.pinching)) {
      const a = map(states[0].pinchPt), b = map(states[1].pinchPt);
      g.strokeStyle = "#ffffff";
      g.setLineDash([6, 6]);
      g.beginPath();
      g.moveTo(a.x, a.y);
      g.lineTo(b.x, b.y);
      g.stroke();
      g.setLineDash([]);
    }
  }
}

export const gestures = new GestureController();
