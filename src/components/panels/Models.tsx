"use client";
import { useEffect, useState } from "react";
import { useJarvis, patch, notify, type DisplayMode } from "@/lib/store";
import { Panel, Btn, Row } from "@/components/ui";
import { getEngine, type HNode } from "@/lib/holo/engine";
import { execute, fmtBytes, loadModelFromServer } from "@/lib/jarvis/actions";
import { handleInput } from "@/lib/jarvis/brain";
import { jget, jsend } from "@/lib/api";

const DISPLAYS: DisplayMode[] = ["normal", "hologram", "wireframe", "schematic", "scanner"];
const VIEWS = ["front", "right", "top", "iso", "reset"] as const;

export function HoloToolbar() {
  const models = useJarvis((s) => s.models);
  const sel = useJarvis((s) => s.selectedModel);
  const cur = models.find((m) => m.id === sel) ?? models[models.length - 1];
  return (
    <div className="pointer-events-none absolute bottom-1 left-1/2 flex -translate-x-1/2 flex-col items-center gap-1.5">
      {models.length === 0 && (
        <div className="hud-panel pointer-events-auto px-4 py-2 text-center">
          <div className="hud-label">HOLOGRAPHIC WORKSPACE IDLE</div>
          <div className="mt-1 text-[12px]">No model loaded. Import a GLB/GLTF in the workshop, or say “JARVIS, load my latest model”.</div>
          <div className="mt-2 flex justify-center gap-2">
            <Btn onClick={() => patch({ mode: "workshop" })}>OPEN WORKSHOP</Btn>
            <Btn tone="amber" onClick={() => document.getElementById("jarvis-model-input")?.click()}>⇪ UPLOAD MODEL</Btn>
          </div>
        </div>
      )}
      {models.length > 0 && (
        <div className="hud-panel pointer-events-auto flex flex-wrap items-center justify-center gap-1.5 px-2 py-1.5">
          {DISPLAYS.map((d) => (
            <Btn key={d} on={cur?.display === d} onClick={() => void execute("set_display_mode", { mode: d, name: cur?.name })}>
              {d}
            </Btn>
          ))}
          <span className="mx-1 h-4 w-px bg-[rgba(25,230,255,0.3)]" />
          {VIEWS.map((v) => (
            <Btn key={v} onClick={() => getEngine()?.cameraView(v)}>
              {v}
            </Btn>
          ))}
          <Btn onClick={() => getEngine()?.zoomBy(0.8)}>＋</Btn>
          <Btn onClick={() => getEngine()?.zoomBy(1.25)}>－</Btn>
          <Btn on={cur?.spin} onClick={() => getEngine()?.setSpin(!cur?.spin, cur?.id)}>SPIN</Btn>
          <Btn onClick={() => getEngine()?.resetItem(cur?.id)}>RESET</Btn>
        </div>
      )}
    </div>
  );
}

function Tree({ node, depth, onPick, sel }: { node: HNode; depth: number; onPick: (n: HNode) => void; sel?: string }) {
  const [open, setOpen] = useState(depth < 1);
  return (
    <div>
      <div
        className={`tree-row mono flex items-center gap-1 truncate py-[1px] text-[10.5px] ${sel === node.uuid ? "bg-[rgba(255,154,60,0.2)] text-[#ffb347]" : ""}`}
        style={{ paddingLeft: depth * 10 }}
        onClick={() => {
          if (node.children.length) setOpen(!open);
          if (node.tris > 0) onPick(node);
        }}
      >
        <span className="w-3 text-[#19e6ff]">{node.children.length ? (open ? "▾" : "▸") : node.tris ? "◆" : "·"}</span>
        <span className="truncate">{node.name}</span>
        {node.tris > 0 && <span className="ml-auto pl-2 text-[9px] text-[rgba(160,230,245,0.5)]">{Math.round(node.tris)}△</span>}
      </div>
      {open && node.children.slice(0, 60).map((c) => <Tree key={c.uuid} node={c} depth={depth + 1} onPick={onPick} sel={sel} />)}
    </div>
  );
}

export function Inspector({ className = "" }: { className?: string }) {
  const models = useJarvis((s) => s.models);
  const sel = useJarvis((s) => s.selectedModel);
  const part = useJarvis((s) => s.selectedPart);
  const m = models.find((x) => x.id === sel);
  const f = (n: number) => (n >= 100 ? n.toFixed(1) : n.toFixed(3));
  if (!m)
    return (
      <Panel title="MODEL INSPECTOR" className={className}>
        <div className="mono text-[11px] text-[rgba(160,230,245,0.5)]">Select a model (click it, point at it, or pinch it) to inspect.</div>
      </Panel>
    );
  const s = m.stats;
  return (
    <Panel title={`INSPECTOR · ${m.name.slice(0, 20).toUpperCase()}`} className={className} bodyClass="max-h-[62vh] overflow-y-auto">
      <Row k="DIMENSIONS" v={`${f(s.size[0])} × ${f(s.size[1])} × ${f(s.size[2])}`} />
      <Row k="BBOX MIN" v={s.min.map(f).join(", ")} />
      <Row k="BBOX MAX" v={s.max.map(f).join(", ")} />
      <Row k="MESHES" v={s.meshes} />
      <Row k="MATERIALS" v={s.materials} />
      <Row k="TEXTURES" v={s.textures} />
      <Row k="VERTICES" v={s.vertices.toLocaleString()} />
      <Row k="TRIANGLES" v={s.triangles.toLocaleString()} />
      <Row k="SCENE NODES" v={s.nodes} />
      <Row k="ANIMATIONS" v={s.animations} />
      <Row k="SCALE" v={`${m.scale.toFixed(2)}×`} />
      {s.textureList.length > 0 && (
        <div className="mt-1">
          <div className="hud-label mb-0.5">TEXTURES</div>
          {s.textureList.slice(0, 6).map((t, i) => (
            <div key={i} className="mono truncate text-[10px]">{t.name} · {t.width}×{t.height}</div>
          ))}
        </div>
      )}
      {part && (
        <div className="mt-2 border border-[rgba(255,154,60,0.5)] bg-[rgba(255,154,60,0.06)] p-2">
          <div className="hud-label !text-[#ff9a3c]">SELECTED COMPONENT</div>
          <Row k="NAME" v={part.name.slice(0, 26)} />
          <Row k="VERTS / TRIS" v={`${part.vertices.toLocaleString()} / ${Math.round(part.triangles).toLocaleString()}`} />
          <Row k="MATERIAL" v={String(part.material).slice(0, 24)} />
          <Row k="SIZE" v={part.size.map(f).join(" × ")} />
          <Row k="UV / NORMALS" v={`${part.hasUV ? "YES" : "NO"} / ${part.hasNormals ? "YES" : "NO"}`} />
        </div>
      )}
      <div className="hud-label mb-0.5 mt-2">SCENE HIERARCHY</div>
      <div className="max-h-48 overflow-y-auto border border-[rgba(25,230,255,0.15)] p-1">
        <Tree node={s.hierarchy} depth={0} sel={part?.uuid} onPick={(n) => getEngine()?.selectPart(n.uuid)} />
      </div>
    </Panel>
  );
}

export function Analysis() {
  const sel = useJarvis((s) => s.selectedModel);
  return (
    <div className="pointer-events-none absolute right-0 top-0 flex w-[330px] flex-col gap-2">
      <Inspector className="pointer-events-auto" />
      <Panel title="JARVIS ANALYSIS" className="pointer-events-auto">
        <div className="flex flex-wrap gap-1.5">
          <Btn disabled={!sel} onClick={() => void handleInput("Analyse the loaded model: summarise its structure, complexity and what it appears to be, using the inspection data.", "text")}>
            ◈ ANALYSE STRUCTURE
          </Btn>
          <Btn disabled={!sel} onClick={() => void handleInput("Look at the current workspace view of the model and describe what is visible.", "text")}>
            ◉ VISUAL ANALYSIS
          </Btn>
        </div>
        <div className="mono mt-2 text-[10px] leading-snug text-[rgba(160,230,245,0.5)]">
          Visual analysis sends a capture of the workspace to the AI core and needs a vision-capable model. Attach documents in the ASSISTANT panel for document analysis.
        </div>
      </Panel>
    </div>
  );
}

interface LibRow { id: number; name: string; ext: string; size: number; createdAt: string }

export function Workshop() {
  const models = useJarvis((s) => s.models);
  const sel = useJarvis((s) => s.selectedModel);
  const pulse = useJarvis((s) => s.uploadPulse);
  const [lib, setLib] = useState<LibRow[]>([]);
  const [busy, setBusy] = useState(false);
  const load = async () => {
    try {
      setLib((await jget<{ items: LibRow[] }>("/api/models")).items);
    } catch {
      setLib([]);
    }
  };
  useEffect(() => {
    void load();
  }, [models.length]);

  return (
    <>
      <div className="pointer-events-none absolute left-0 top-0 flex w-[310px] flex-col gap-2">
        <Panel
          title="MODEL IMPORT"
          className="pointer-events-auto"
          right={
            <Btn tone="amber" className={pulse ? "pulse" : ""} onClick={() => document.getElementById("jarvis-model-input")?.click()}>
              ⇪ UPLOAD
            </Btn>
          }
        >
          <div className="mono text-[10px] text-[rgba(160,230,245,0.55)]">
            Supports GLB and self-contained GLTF. Drag &amp; drop a file anywhere on the screen, or use UPLOAD. Models are saved to your library.
          </div>
        </Panel>
        <Panel title={`LOADED IN SCENE · ${models.length}`} className="pointer-events-auto" bodyClass="max-h-[34vh] overflow-y-auto">
          {models.length === 0 && <div className="mono text-[11px] text-[rgba(160,230,245,0.45)]">EMPTY</div>}
          {models.map((m) => (
            <div key={m.id} className={`mb-1.5 border p-1.5 ${m.id === sel ? "border-[#ff9a3c] bg-[rgba(255,154,60,0.07)]" : "border-[rgba(25,230,255,0.2)]"}`}>
              <div className="flex items-center justify-between gap-2">
                <button className="truncate text-left text-[12px] hover:text-[#19e6ff]" onClick={() => getEngine()?.select(m.id)}>
                  {m.name}
                </button>
                <button className="text-[#ff4a3d]" title="Remove" onClick={() => getEngine()?.remove(m.id)}>✕</button>
              </div>
              <div className="mono text-[9.5px] text-[rgba(160,230,245,0.55)]">{m.stats.meshes} meshes · {m.stats.triangles.toLocaleString()} △ · {m.scale.toFixed(2)}×</div>
              <div className="mt-1 flex flex-wrap gap-1">
                {DISPLAYS.map((d) => (
                  <button key={d} onClick={() => getEngine()?.setDisplay(d, m.id)} className={`btn-hud ${m.display === d ? "on" : ""}`} style={{ padding: "2px 5px", fontSize: 9 }}>
                    {d.slice(0, 4)}
                  </button>
                ))}
              </div>
            </div>
          ))}
        </Panel>
        <Panel title={`LIBRARY · ${lib.length}`} className="pointer-events-auto" bodyClass="max-h-[24vh] overflow-y-auto">
          {lib.length === 0 && <div className="mono text-[11px] text-[rgba(160,230,245,0.45)]">NO SAVED MODELS</div>}
          {lib.map((r) => (
            <div key={r.id} className="flex items-center gap-2 py-[2px]">
              <span className="flex-1 truncate text-[12px]">{r.name}</span>
              <span className="mono text-[9px] text-[rgba(160,230,245,0.5)]">{r.ext.toUpperCase()} · {fmtBytes(r.size)}</span>
              <button
                className="btn-hud"
                style={{ padding: "1px 6px" }}
                disabled={busy}
                onClick={async () => {
                  setBusy(true);
                  try {
                    await loadModelFromServer(r);
                  } catch (e) {
                    notify(String(e instanceof Error ? e.message : e), "warn");
                  }
                  setBusy(false);
                }}
              >
                LOAD
              </button>
              <button
                className="text-[#ff4a3d]"
                title="Delete from library"
                onClick={async () => {
                  await jsend(`/api/models/${r.id}`, "DELETE");
                  void load();
                }}
              >
                ✕
              </button>
            </div>
          ))}
        </Panel>
      </div>
      <div className="pointer-events-none absolute right-0 top-0 w-[330px]">
        <Inspector className="pointer-events-auto" />
      </div>
    </>
  );
}
