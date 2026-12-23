"use client";
import { useEffect } from "react";
import { useJarvis, patch, notify, S } from "@/lib/store";
import Stage from "@/components/Stage";
import Boot from "@/components/Boot";
import { TopBar, LeftHud, RightHud, BottomBar, HelmetOverlay } from "@/components/Hud";
import { ConfirmModal, CallOverlay, CalibrationBanner } from "@/components/Overlays";
import { HoloToolbar, Analysis, Workshop } from "@/components/panels/Models";
import Diagnostics from "@/components/panels/Diagnostics";
import Comms from "@/components/panels/Comms";
import Assistant from "@/components/panels/Assistant";
import Command from "@/components/panels/Command";
import Scanner from "@/components/panels/Scanner";
import { setUtteranceHandler, speak, stopSpeaking } from "@/lib/voice";
import { handleInput } from "@/lib/jarvis/brain";
import { importModelFile } from "@/lib/jarvis/actions";
import { attachFile } from "@/components/Chat";
import { update } from "@/lib/api";

export default function JarvisApp() {
  const phase = useJarvis((s) => s.phase);
  const mode = useJarvis((s) => s.mode);
  const layoutSetting = useJarvis((s) => s.layout);
  const layout = mode === "helmet" ? "immersive" : layoutSetting;
  const online = phase === "online";

  // global wiring
  useEffect(() => {
    setUtteranceHandler((t) => void handleInput(t, "voice"));
    const onNet = () => {
      const c = (navigator as unknown as { connection?: { effectiveType?: string; downlink?: number; rtt?: number } }).connection;
      patch({ network: { online: navigator.onLine, type: c?.effectiveType, downlink: c?.downlink, rtt: c?.rtt } });
    };
    onNet();
    window.addEventListener("online", onNet);
    window.addEventListener("offline", onNet);
    const conn = (navigator as unknown as { connection?: EventTarget }).connection;
    conn?.addEventListener?.("change", onNet);

    const nav = navigator as unknown as { getBattery?: () => Promise<{ level: number; charging: boolean; addEventListener: (e: string, f: () => void) => void }> };
    nav.getBattery?.().then((b) => {
      const upd = () => patch({ battery: { supported: true, level: b.level, charging: b.charging } });
      upd();
      b.addEventListener("levelchange", upd);
      b.addEventListener("chargingchange", upd);
    }).catch(() => {});

    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") stopSpeaking();
    };
    const onDragOver = (e: DragEvent) => e.preventDefault();
    const onDrop = async (e: DragEvent) => {
      e.preventDefault();
      for (const f of Array.from(e.dataTransfer?.files ?? [])) {
        if (/\.(glb|gltf)$/i.test(f.name)) {
          try {
            await importModelFile(f);
            patch({ mode: S().mode === "workshop" ? "workshop" : "hologram" });
          } catch (er) {
            notify(er instanceof Error ? er.message : String(er), "warn");
          }
        } else await attachFile(f);
      }
    };
    window.addEventListener("keydown", onKey);
    window.addEventListener("dragover", onDragOver);
    window.addEventListener("drop", onDrop);
    return () => {
      window.removeEventListener("online", onNet);
      window.removeEventListener("offline", onNet);
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("dragover", onDragOver);
      window.removeEventListener("drop", onDrop);
    };
  }, []);

  // telemetry polling
  useEffect(() => {
    if (!online) return;
    let stop = false;
    const tick = async () => {
      try {
        const r = await fetch("/api/system", { cache: "no-store" });
        if (r.ok && !stop) patch({ sys: await r.json() });
      } catch {
        if (!stop) patch({ sys: { error: "Telemetry endpoint unreachable" } });
      }
    };
    const t = setInterval(tick, mode === "diagnostics" ? 2500 : 6000);
    void tick();
    return () => {
      stop = true;
      clearInterval(t);
    };
  }, [online, mode]);

  // reminder scheduler
  useEffect(() => {
    if (!online) return;
    const t = setInterval(() => {
      const now = Date.now();
      for (const r of S().reminders) {
        if (!r.fired && new Date(r.dueAt).getTime() <= now) {
          void update("reminders", { id: r.id, fired: true });
          notify(`REMINDER: ${r.title}`, "alert");
          speak(`Sir, a reminder: ${r.title}`);
        }
      }
    }, 8000);
    return () => clearInterval(t);
  }, [online]);

  const centerPanel = () => {
    switch (mode) {
      case "diagnostics": return <Diagnostics />;
      case "communication": return <Comms />;
      case "assistant": return <Assistant />;
      case "command": return <Command />;
      case "scanner": return <Scanner />;
      default: return null;
    }
  };
  const isOverlayMode = ["diagnostics", "communication", "assistant", "command", "scanner"].includes(mode);
  const showToolbar = ["hologram", "analysis", "workshop"].includes(mode);

  return (
    <div className="fixed inset-0 overflow-hidden bg-black text-[#d8fbff]">
      <Stage />
      <input
        id="jarvis-model-input"
        type="file"
        accept=".glb,.gltf,model/gltf-binary,model/gltf+json"
        multiple
        hidden
        onChange={async (e) => {
          for (const f of Array.from(e.target.files ?? [])) {
            try {
              await importModelFile(f);
              if (!["workshop", "hologram", "analysis"].includes(S().mode)) patch({ mode: "hologram" });
            } catch (er) {
              notify(er instanceof Error ? er.message : String(er), "warn");
            }
          }
          e.target.value = "";
        }}
      />
      {online && (
        <>
          <div className="vignette" />
          <div className="sweep-line" />
          {(layout === "immersive" || mode === "helmet") && <HelmetOverlay />}
          <div className="pointer-events-none absolute inset-0 flex flex-col fade-up">
            <TopBar layout={layout} />
            <div className="relative flex min-h-0 flex-1 gap-3 px-3 py-2">
              {layout === "desktop" && (
                <div className="pointer-events-auto hidden w-[262px] flex-none lg:flex">
                  <LeftHud />
                </div>
              )}
              <div className="pointer-events-none relative min-w-0 flex-1">
                {isOverlayMode && (
                  <div className={`absolute inset-0 overflow-y-auto ${mode === "scanner" ? "" : "bg-[rgba(0,8,12,0.55)]"} p-1`}>{centerPanel()}</div>
                )}
                {mode === "analysis" && <Analysis />}
                {mode === "workshop" && <Workshop />}
                {showToolbar && <HoloToolbar />}
                {layout === "immersive" && (
                  <>
                    <div className="pointer-events-none absolute bottom-0 left-0"><LeftHud mini /></div>
                    <div className="pointer-events-none absolute bottom-0 right-0"><RightHud mini /></div>
                  </>
                )}
              </div>
              {layout !== "immersive" && mode !== "assistant" && (
                <div className={`pointer-events-auto hidden flex-none md:flex ${layout === "compact" ? "w-[280px]" : "w-[330px]"}`}>
                  <RightHud />
                </div>
              )}
            </div>
            <BottomBar compact={layout === "compact"} />
          </div>
          <CalibrationBanner />
          <CallOverlay />
          <ConfirmModal />
        </>
      )}
      <Boot />
    </div>
  );
}
