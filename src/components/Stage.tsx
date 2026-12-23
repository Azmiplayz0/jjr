"use client";
import { useEffect, useRef } from "react";
import { HoloEngine, setEngine } from "@/lib/holo/engine";
import { patch, notify, useJarvis } from "@/lib/store";
import { setVideoEl } from "@/lib/vision/hands";
import { gestures } from "@/lib/vision/controller";

export default function Stage() {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const overlayRef = useRef<HTMLCanvasElement>(null);
  const videoRef = useRef<HTMLVideoElement>(null);
  const mode = useJarvis((s) => s.mode);
  const ghost = useJarvis((s) => s.cameraGhost);
  const camera = useJarvis((s) => s.camera);

  useEffect(() => {
    const canvas = canvasRef.current!;
    let engine: HoloEngine | null = null;
    try {
      engine = new HoloEngine(canvas, {
        models: (models) => patch({ models }),
        select: (id, part) => patch({ selectedModel: id, selectedPart: part }),
        fps: (fps) => patch({ engineFps: fps }),
      });
      setEngine(engine);
      patch({ models: [] });
    } catch (e) {
      notify(`Holographic engine failed: ${String(e)}`, "alert");
    }
    setVideoEl(videoRef.current);
    gestures.setOverlay(overlayRef.current);
    return () => {
      setEngine(null);
      engine?.dispose();
      setVideoEl(null);
      gestures.setOverlay(null);
    };
  }, []);

  const scanner = mode === "scanner";
  const videoOpacity = camera !== "on" ? 0 : scanner ? 0.9 : ghost ? 0.28 : 0;

  return (
    <div className="absolute inset-0 overflow-hidden bg-black">
      <video
        ref={videoRef}
        playsInline
        muted
        className="absolute inset-0 h-full w-full object-cover transition-opacity duration-500"
        style={{ opacity: videoOpacity, transform: "scaleX(-1)", filter: "saturate(0.4) contrast(1.1) hue-rotate(160deg)" }}
      />
      <canvas
        ref={canvasRef}
        className="absolute inset-0 h-full w-full transition-opacity duration-500"
        style={{ opacity: scanner ? 0.18 : 1, touchAction: "none" }}
      />
      <canvas ref={overlayRef} className="pointer-events-none absolute inset-0 h-full w-full" />
    </div>
  );
}
