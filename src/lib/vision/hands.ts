import type { HandLandmarker } from "@mediapipe/tasks-vision";
import { patch, S, notify } from "@/lib/store";

export type LM = { x: number; y: number; z: number };

export interface HandState {
  side: "Left" | "Right"; // the user's actual hand
  lm: LM[]; // x already mirrored for screen space
  palm: { x: number; y: number };
  tip: { x: number; y: number };
  pinchPt: { x: number; y: number };
  size: number;
  pinchRatio: number;
  pinching: boolean;
  ext: [boolean, boolean, boolean, boolean, boolean];
  gesture: "open" | "fist" | "point" | "peace" | "pinch" | "other";
  roll: number;
  facing: "PALM" | "BACK";
}

export const CONNECTIONS: [number, number][] = [
  [0, 1], [1, 2], [2, 3], [3, 4], [0, 5], [5, 6], [6, 7], [7, 8], [5, 9], [9, 10], [10, 11], [11, 12],
  [9, 13], [13, 14], [14, 15], [15, 16], [13, 17], [17, 18], [18, 19], [19, 20], [0, 17],
];

// ---------- camera ----------
let video: HTMLVideoElement | null = null;
let stream: MediaStream | null = null;

export const setVideoEl = (v: HTMLVideoElement | null) => {
  video = v;
  if (v && stream) {
    v.srcObject = stream;
  }
};
export const getVideoEl = () => video;

export async function startCamera(): Promise<boolean> {
  if (stream) return true;
  if (!navigator.mediaDevices?.getUserMedia) {
    patch({ camera: "unavailable" });
    return false;
  }
  patch({ camera: "requesting" });
  try {
    stream = await navigator.mediaDevices.getUserMedia({
      video: { width: { ideal: 640 }, height: { ideal: 480 }, frameRate: { ideal: 30 }, facingMode: "user" },
      audio: false,
    });
    if (video) {
      video.srcObject = stream;
      await video.play().catch(() => {});
    }
    stream.getVideoTracks()[0].addEventListener("ended", () => {
      stream = null;
      patch({ camera: "off" });
    });
    patch({ camera: "on" });
    return true;
  } catch (e) {
    const name = (e as DOMException)?.name;
    patch({ camera: name === "NotAllowedError" || name === "SecurityError" ? "denied" : name === "NotFoundError" ? "unavailable" : "error" });
    notify(`Camera unavailable: ${name || String(e)}`, "warn");
    return false;
  }
}

export function stopCamera() {
  stream?.getTracks().forEach((t) => t.stop());
  stream = null;
  if (video) video.srcObject = null;
  patch({ camera: "off" });
}

// ---------- landmarker ----------
let landmarker: HandLandmarker | null = null;
let loading: Promise<HandLandmarker> | null = null;
export let landmarkerDelegate = "";

export function initHandLandmarker(): Promise<HandLandmarker> {
  if (landmarker) return Promise.resolve(landmarker);
  if (loading) return loading;
  loading = (async () => {
    const { FilesetResolver, HandLandmarker } = await import("@mediapipe/tasks-vision");
    const fileset = await FilesetResolver.forVisionTasks("/mediapipe/wasm");
    const make = (delegate: "GPU" | "CPU") =>
      HandLandmarker.createFromOptions(fileset, {
        baseOptions: { modelAssetPath: "/mediapipe/models/hand_landmarker.task", delegate },
        runningMode: "VIDEO",
        numHands: 2,
        minHandDetectionConfidence: 0.6,
        minHandPresenceConfidence: 0.6,
        minTrackingConfidence: 0.5,
      });
    try {
      landmarker = await make("GPU");
      landmarkerDelegate = "GPU";
    } catch {
      landmarker = await make("CPU");
      landmarkerDelegate = "CPU";
    }
    return landmarker;
  })();
  loading.catch(() => {
    loading = null;
  });
  return loading;
}

export function detectHands(v: HTMLVideoElement, ts: number) {
  if (!landmarker) return null;
  return landmarker.detectForVideo(v, ts);
}

// ---------- analysis ----------
const d2 = (a: LM, b: LM) => Math.hypot(a.x - b.x, a.y - b.y);
const d3 = (a: LM, b: LM) => Math.hypot(a.x - b.x, a.y - b.y, (a.z - b.z) * 0.5);

export function analyze(
  rawLm: { x: number; y: number; z: number }[],
  label: string,
  wasPinching: boolean,
): HandState {
  const lm: LM[] = rawLm.map((p) => ({ x: 1 - p.x, y: p.y, z: p.z }));
  // MediaPipe assumes mirrored input; our frames are raw, so labels are swapped.
  const side: "Left" | "Right" = label === "Left" ? "Right" : "Left";
  const size = Math.max(0.01, d2(lm[0], lm[9]));
  const pinchRatio = d3(lm[4], lm[8]) / size;
  const { pinchStart, pinchEnd } = S().gesture;
  const indexReach = d2(lm[8], lm[0]) / size;
  const pinching = (wasPinching ? pinchRatio < pinchEnd : pinchRatio < pinchStart) && indexReach > 1.05;

  const fingerExt = (tip: number, pip: number) => d2(lm[tip], lm[0]) > d2(lm[pip], lm[0]) * 1.08;
  const thumbExt = d2(lm[4], lm[17]) > d2(lm[3], lm[17]) * 1.05;
  const ext: HandState["ext"] = [thumbExt, fingerExt(8, 6), fingerExt(12, 10), fingerExt(16, 14), fingerExt(20, 18)];
  const four = ext.slice(1);
  let gesture: HandState["gesture"] = "other";
  if (pinching) gesture = "pinch";
  else if (four.every(Boolean)) gesture = "open";
  else if (!four.some(Boolean)) gesture = "fist";
  else if (ext[1] && !ext[2] && !ext[3] && !ext[4]) gesture = "point";
  else if (ext[1] && ext[2] && !ext[3] && !ext[4]) gesture = "peace";

  const palmIdx = [0, 5, 9, 13, 17];
  const palm = {
    x: palmIdx.reduce((s, i) => s + lm[i].x, 0) / 5,
    y: palmIdx.reduce((s, i) => s + lm[i].y, 0) / 5,
  };
  // cross product of wrist→index MCP and wrist→pinky MCP (using raw, unmirrored image coordinates)
  const ax = rawLm[5].x - rawLm[0].x, ay = rawLm[5].y - rawLm[0].y;
  const bx = rawLm[17].x - rawLm[0].x, by = rawLm[17].y - rawLm[0].y;
  const cross = ax * by - ay * bx;
  const userRight = side === "Right";
  const facing = (userRight ? cross < 0 : cross > 0) ? "PALM" : "BACK";
  const roll = Math.atan2(lm[9].x - lm[0].x, -(lm[9].y - lm[0].y));

  return {
    side,
    lm,
    palm,
    tip: { x: lm[8].x, y: lm[8].y },
    pinchPt: { x: (lm[4].x + lm[8].x) / 2, y: (lm[4].y + lm[8].y) / 2 },
    size,
    pinchRatio,
    pinching,
    ext,
    gesture,
    roll,
    facing,
  };
}
