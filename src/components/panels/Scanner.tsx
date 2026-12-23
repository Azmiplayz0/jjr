"use client";
import { useEffect, useRef, useState } from "react";
import { useJarvis, patch, notify } from "@/lib/store";
import { Panel, Btn } from "@/components/ui";
import { getVideoEl, startCamera } from "@/lib/vision/hands";
import { initObjectDetector, detectObjects, captureFrame } from "@/lib/vision/objects";
import { handleInput } from "@/lib/jarvis/brain";

interface Det {
  label: string;
  score: number;
}

export default function Scanner() {
  const camera = useJarvis((s) => s.camera);
  const [local, setLocal] = useState(false);
  const [status, setStatus] = useState("");
  const [dets, setDets] = useState<Det[]>([]);
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    if (!local || camera !== "on") return;
    let stop = false;
    let raf = 0;
    let last = 0;
    let lastT = -1;
    (async () => {
      try {
        setStatus("LOADING DETECTION MODEL…");
        await initObjectDetector();
        setStatus("SCANNING");
      } catch (e) {
        setStatus(`DETECTOR FAILED: ${String(e)}`);
        setLocal(false);
        return;
      }
      const loop = () => {
        if (stop) return;
        raf = requestAnimationFrame(loop);
        const v = getVideoEl();
        const c = canvasRef.current;
        if (!v || !c || v.readyState < 2 || v.currentTime === lastT) return;
        const now = performance.now();
        if (now - last < 120) return;
        last = now;
        lastT = v.currentTime;
        const found = detectObjects(v, now);
        const w = c.clientWidth, h = c.clientHeight;
        if (c.width !== w) c.width = w;
        if (c.height !== h) c.height = h;
        const g = c.getContext("2d")!;
        g.clearRect(0, 0, w, h);
        // map video coords to screen with object-fit: cover + horizontal mirror
        const k = Math.max(w / v.videoWidth, h / v.videoHeight);
        const ox = (w - v.videoWidth * k) / 2;
        const oy = (h - v.videoHeight * k) / 2;
        const out: Det[] = [];
        for (const d of found) {
          const b = d.boundingBox;
          const cat = d.categories[0];
          if (!b || !cat) continue;
          const x = w - (ox + (b.originX + b.width) * k);
          const y = oy + b.originY * k;
          const bw = b.width * k, bh = b.height * k;
          g.strokeStyle = "#19e6ff";
          g.lineWidth = 1.5;
          const L = Math.min(18, bw / 3, bh / 3);
          g.beginPath();
          for (const [cx, cy, dx, dy] of [[x, y, 1, 1], [x + bw, y, -1, 1], [x, y + bh, 1, -1], [x + bw, y + bh, -1, -1]] as const) {
            g.moveTo(cx + dx * L, cy);
            g.lineTo(cx, cy);
            g.lineTo(cx, cy + dy * L);
          }
          g.stroke();
          g.fillStyle = "rgba(0,20,28,0.8)";
          g.fillRect(x, y - 16, 120, 15);
          g.fillStyle = "#e8ffff";
          g.font = "11px Consolas, monospace";
          g.fillText(`${cat.categoryName.toUpperCase()} ${(cat.score * 100).toFixed(0)}%`, x + 3, y - 4);
          out.push({ label: cat.categoryName, score: cat.score });
        }
        setDets(out);
      };
      loop();
    })();
    return () => {
      stop = true;
      cancelAnimationFrame(raf);
      canvasRef.current?.getContext("2d")?.clearRect(0, 0, 4000, 4000);
    };
  }, [local, camera]);

  const identify = () => {
    const v = getVideoEl();
    const img = v ? captureFrame(v) : null;
    if (!img) return notify("No camera frame available. Start the camera first.", "warn");
    patch({ attachments: [{ name: "camera-frame.jpg", kind: "image", data: img }] });
    void handleInput("Identify and describe what the camera sees in this frame.", "text");
  };

  return (
    <>
      <canvas ref={canvasRef} className="pointer-events-none fixed inset-0 h-full w-full" />
      <Panel title="SCANNER · LIVE CAMERA RECOGNITION" className="pointer-events-auto mx-auto w-full max-w-[420px]">
        <div className="flex flex-wrap gap-1.5">
          {camera !== "on" ? (
            <Btn tone="amber" disabled={camera === "requesting"} onClick={() => void startCamera()}>▶ START CAMERA</Btn>
          ) : (
            <>
              <Btn on={local} onClick={() => setLocal(!local)}>LOCAL OBJECT DETECTION: {local ? "ON" : "OFF"}</Btn>
              <Btn onClick={identify}>◉ ASK JARVIS TO IDENTIFY</Btn>
            </>
          )}
        </div>
        <div className="mono mt-2 text-[10.5px] text-[rgba(160,230,245,0.6)]">
          {camera === "denied" && <span className="text-[#ff4a3d]">Camera permission denied — allow it in your browser site settings. </span>}
          {camera === "unavailable" && <span className="text-[#ff4a3d]">No camera available. </span>}
          CAMERA: {camera.toUpperCase()} {status && `· ${status}`}
        </div>
        {dets.length > 0 && (
          <div className="mt-2 space-y-[2px]">
            {dets.map((d, i) => (
              <div key={i} className="mono flex justify-between text-[11px]"><span>{d.label.toUpperCase()}</span><span>{(d.score * 100).toFixed(0)}%</span></div>
            ))}
          </div>
        )}
        <div className="mono mt-2 text-[9.5px] leading-snug text-[rgba(160,230,245,0.4)]">
          Local detection: MediaPipe EfficientDet-Lite0 (80 COCO classes), runs entirely in-browser. “Ask JARVIS” sends one captured frame to the AI core and needs a vision-capable model.
        </div>
      </Panel>
    </>
  );
}
