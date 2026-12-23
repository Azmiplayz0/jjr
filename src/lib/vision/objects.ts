import type { ObjectDetector, Detection } from "@mediapipe/tasks-vision";

let detector: ObjectDetector | null = null;
let loading: Promise<ObjectDetector> | null = null;

export function initObjectDetector(): Promise<ObjectDetector> {
  if (detector) return Promise.resolve(detector);
  if (loading) return loading;
  loading = (async () => {
    const { FilesetResolver, ObjectDetector } = await import("@mediapipe/tasks-vision");
    const fileset = await FilesetResolver.forVisionTasks("/mediapipe/wasm");
    const make = (delegate: "GPU" | "CPU") =>
      ObjectDetector.createFromOptions(fileset, {
        baseOptions: { modelAssetPath: "/mediapipe/models/efficientdet_lite0.tflite", delegate },
        runningMode: "VIDEO",
        scoreThreshold: 0.45,
        maxResults: 8,
      });
    try {
      detector = await make("GPU");
    } catch {
      detector = await make("CPU");
    }
    return detector;
  })();
  loading.catch(() => {
    loading = null;
  });
  return loading;
}

export function detectObjects(v: HTMLVideoElement, ts: number): Detection[] {
  return detector ? detector.detectForVideo(v, ts).detections : [];
}

export function captureFrame(v: HTMLVideoElement, maxDim = 768): string | null {
  if (!v.videoWidth) return null;
  const k = Math.min(1, maxDim / Math.max(v.videoWidth, v.videoHeight));
  const c = document.createElement("canvas");
  c.width = Math.round(v.videoWidth * k);
  c.height = Math.round(v.videoHeight * k);
  c.getContext("2d")!.drawImage(v, 0, 0, c.width, c.height);
  return c.toDataURL("image/jpeg", 0.8);
}
