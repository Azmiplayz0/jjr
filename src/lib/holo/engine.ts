import * as THREE from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";

export type DisplayMode = "normal" | "hologram" | "wireframe" | "schematic" | "scanner";

export interface HNode {
  uuid: string;
  name: string;
  type: string;
  tris: number;
  children: HNode[];
}

export interface ModelStats {
  meshes: number;
  materials: number;
  textures: number;
  vertices: number;
  triangles: number;
  nodes: number;
  animations: number;
  size: [number, number, number];
  min: [number, number, number];
  max: [number, number, number];
  materialNames: string[];
  textureList: { name: string; width: number; height: number }[];
  hierarchy: HNode;
}

export interface ModelInfo {
  id: string;
  dbId?: number;
  name: string;
  display: DisplayMode;
  scale: number;
  spin: boolean;
  stats: ModelStats;
}

export interface PartInfo {
  uuid: string;
  name: string;
  type: string;
  vertices: number;
  triangles: number;
  material: string;
  size: [number, number, number];
  hasUV: boolean;
  hasNormals: boolean;
}

export interface EngineEvents {
  models?: (models: ModelInfo[]) => void;
  select?: (id: string | null, part: PartInfo | null) => void;
  fps?: (fps: number) => void;
}

interface Item {
  id: string;
  dbId?: number;
  name: string;
  root: THREE.Group;
  model: THREE.Object3D;
  frame: THREE.LineSegments;
  mixer?: THREE.AnimationMixer;
  orig: Map<THREE.Mesh, THREE.Material | THREE.Material[]>;
  edges: THREE.LineSegments[];
  display: DisplayMode;
  spin: boolean;
  unit: number; // original units per scene unit
  target: { pos: THREE.Vector3; quat: THREE.Quaternion; scale: number };
  stats: ModelStats;
}

const CYAN = new THREE.Color(0x19e6ff);

const VERT = /* glsl */ `
varying vec3 vN; varying vec3 vView; varying vec3 vW;
void main(){
  vec4 wp = modelMatrix * vec4(position, 1.0);
  vW = wp.xyz;
  vN = normalize(normalMatrix * normal);
  vec4 mv = viewMatrix * wp;
  vView = -mv.xyz;
  gl_Position = projectionMatrix * mv;
}`;

const FRAG = /* glsl */ `
uniform float uTime; uniform float uScan; uniform float uMode; uniform vec3 uColor;
varying vec3 vN; varying vec3 vView; varying vec3 vW;
void main(){
  vec3 n = normalize(vN); vec3 v = normalize(vView);
  float f = pow(1.0 - abs(dot(n, v)), 2.0);
  float lines = smoothstep(0.6, 1.0, 0.5 + 0.5 * sin(vW.y * 55.0 - uTime * 3.0));
  vec3 col = uColor; float a;
  if (uMode < 0.5) {
    a = 0.10 + f * 0.75 + lines * 0.2;
    col = mix(uColor, vec3(0.85, 1.0, 1.0), f * 0.6);
  } else if (uMode < 1.5) {
    a = 0.08 + f * 0.30;
    col = mix(vec3(0.0, 0.30, 0.55), uColor, f);
  } else {
    float d = abs(vW.y - uScan);
    float band = smoothstep(0.45, 0.0, d);
    a = 0.10 + f * 0.5 + band * 0.85;
    col = mix(uColor, vec3(1.0, 0.55, 0.15), band);
    if (vW.y > uScan) a *= 0.3; else a += lines * 0.12;
  }
  gl_FragColor = vec4(col, a);
}`;

function makeLabelSprite() {
  const canvas = document.createElement("canvas");
  canvas.width = 256;
  canvas.height = 64;
  const tex = new THREE.CanvasTexture(canvas);
  const mat = new THREE.SpriteMaterial({ map: tex, transparent: true, depthTest: false, depthWrite: false });
  const sprite = new THREE.Sprite(mat);
  sprite.scale.set(1.1, 0.275, 1);
  sprite.renderOrder = 10;
  let last = "";
  return {
    sprite,
    set(text: string) {
      if (text === last) return;
      last = text;
      const g = canvas.getContext("2d")!;
      g.clearRect(0, 0, 256, 64);
      g.fillStyle = "rgba(0,20,30,0.7)";
      g.fillRect(0, 8, 256, 48);
      g.strokeStyle = "#19e6ff";
      g.strokeRect(1, 9, 254, 46);
      g.fillStyle = "#e8ffff";
      g.font = "bold 28px Consolas, monospace";
      g.textAlign = "center";
      g.textBaseline = "middle";
      g.fillText(text, 128, 33);
      tex.needsUpdate = true;
    },
    dispose() {
      tex.dispose();
      mat.dispose();
    },
  };
}

export class HoloEngine {
  readonly canvas: HTMLCanvasElement;
  private renderer: THREE.WebGLRenderer;
  private scene = new THREE.Scene();
  private camera: THREE.PerspectiveCamera;
  private controls: OrbitControls;
  private clock = new THREE.Clock();
  private items = new Map<string, Item>();
  private order: string[] = [];
  private selectedId: string | null = null;
  private selectedPart: THREE.Mesh | null = null;
  private partBox: THREE.BoxHelper | null = null;
  private hoverId: string | null = null;
  private raycaster = new THREE.Raycaster();
  private raf = 0;
  private disposed = false;
  private events: EngineEvents = {};
  private uniforms = { uTime: { value: 0 }, uScan: { value: 0 }, uColor: { value: CYAN.clone() } };
  private mats: Record<"hologram" | "schematic" | "scanner", THREE.ShaderMaterial>;
  private wireMat = new THREE.MeshBasicMaterial({ color: 0x19e6ff, wireframe: true, transparent: true, opacity: 0.7 });
  private skinFallback = new THREE.MeshBasicMaterial({ color: 0x19e6ff, transparent: true, opacity: 0.35, blending: THREE.AdditiveBlending, depthWrite: false });
  private edgeMat = new THREE.LineBasicMaterial({ color: 0xcffaff, transparent: true, opacity: 0.85 });
  private rings: THREE.Object3D[] = [];
  private decor = new THREE.Group();
  private reactor = new THREE.Group();
  private scanPlane: THREE.Mesh;
  private aabb = new THREE.Box3();
  private aabbHelper: THREE.Box3Helper;
  private labels: ReturnType<typeof makeLabelSprite>[] = [];
  private frameCount = 0;
  private fpsAcc = 0;
  private fpsFrames = 0;
  private resizeObs: ResizeObserver;
  private downPos: { x: number; y: number } | null = null;
  private loader = new GLTFLoader();
  private nextId = 1;
  private visible = true;
  private lastSig = "";

  constructor(canvas: HTMLCanvasElement, events: EngineEvents = {}) {
    this.canvas = canvas;
    this.events = events;
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: false, alpha: true, powerPreference: "default" });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.5));
    this.renderer.setClearColor(0x000000, 0);
    this.camera = new THREE.PerspectiveCamera(50, 1, 0.1, 100);
    this.camera.position.set(0, 3.4, 8.2);
    this.controls = new OrbitControls(this.camera, canvas);
    this.controls.target.set(0, 1.7, 0);
    this.controls.enableDamping = true;
    this.controls.dampingFactor = 0.08;
    this.controls.minDistance = 2;
    this.controls.maxDistance = 22;
    this.controls.maxPolarAngle = Math.PI * 0.62;
    this.controls.update();

    this.mats = {
      hologram: this.shader(0),
      schematic: this.shader(1),
      scanner: this.shader(2),
    };

    this.scene.add(new THREE.AmbientLight(0xaaddff, 0.9));
    const dl = new THREE.DirectionalLight(0xffffff, 1.6);
    dl.position.set(4, 8, 5);
    this.scene.add(dl);
    this.scene.add(new THREE.HemisphereLight(0x66ccff, 0x001018, 0.6));

    this.buildDecor();

    this.scanPlane = new THREE.Mesh(
      new THREE.RingGeometry(2.6, 3.0, 64),
      new THREE.MeshBasicMaterial({ color: 0xff8a2a, transparent: true, opacity: 0.55, side: THREE.DoubleSide, blending: THREE.AdditiveBlending, depthWrite: false }),
    );
    this.scanPlane.rotation.x = -Math.PI / 2;
    this.scanPlane.visible = false;
    this.scene.add(this.scanPlane);

    this.aabbHelper = new THREE.Box3Helper(this.aabb, new THREE.Color(0xff9a3c));
    this.aabbHelper.visible = false;
    this.scene.add(this.aabbHelper);
    for (let i = 0; i < 3; i++) {
      const l = makeLabelSprite();
      l.sprite.visible = false;
      this.labels.push(l);
      this.scene.add(l.sprite);
    }

    this.resizeObs = new ResizeObserver(() => this.resize());
    this.resizeObs.observe(canvas.parentElement ?? canvas);
    this.resize();

    canvas.addEventListener("pointerdown", this.onDown);
    canvas.addEventListener("pointerup", this.onUp);
    canvas.addEventListener("pointermove", this.onMove);
    document.addEventListener("visibilitychange", this.onVis);

    this.clock.start();
    this.loop();
  }

  setEvents(e: EngineEvents) {
    this.events = e;
  }

  private shader(mode: number) {
    return new THREE.ShaderMaterial({
      uniforms: { ...this.uniforms, uMode: { value: mode } },
      vertexShader: VERT,
      fragmentShader: FRAG,
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
    });
  }

  private buildDecor() {
    const cyan = (o = 0.5) => new THREE.LineBasicMaterial({ color: 0x19e6ff, transparent: true, opacity: o });
    const grid = new THREE.GridHelper(40, 80, 0x19e6ff, 0x0a4a5a);
    (grid.material as THREE.Material).transparent = true;
    (grid.material as THREE.Material).opacity = 0.22;
    this.decor.add(grid);

    const ringSpec: [number, number, number, number][] = [
      [2.0, 2.05, 0.8, 0.9],
      [2.6, 2.63, -0.5, 0.6],
      [3.4, 3.46, 0.3, 0.45],
      [4.6, 4.62, -0.15, 0.3],
    ];
    for (const [ri, ro, speed, op] of ringSpec) {
      const m = new THREE.Mesh(
        new THREE.RingGeometry(ri, ro, 96),
        new THREE.MeshBasicMaterial({ color: 0x19e6ff, transparent: true, opacity: op, side: THREE.DoubleSide, blending: THREE.AdditiveBlending, depthWrite: false }),
      );
      m.rotation.x = -Math.PI / 2;
      m.position.y = 0.01;
      m.userData.speed = speed;
      this.rings.push(m);
      this.decor.add(m);
    }
    // tick-mark ring
    const ticks: number[] = [];
    for (let i = 0; i < 120; i++) {
      const a = (i / 120) * Math.PI * 2;
      const r0 = 3.9;
      const r1 = i % 5 === 0 ? 4.25 : 4.1;
      ticks.push(Math.cos(a) * r0, 0, Math.sin(a) * r0, Math.cos(a) * r1, 0, Math.sin(a) * r1);
    }
    const tg = new THREE.BufferGeometry();
    tg.setAttribute("position", new THREE.Float32BufferAttribute(ticks, 3));
    const tickRing = new THREE.LineSegments(tg, cyan(0.7));
    tickRing.position.y = 0.012;
    tickRing.userData.speed = 0.25;
    this.rings.push(tickRing);
    this.decor.add(tickRing);

    // projector beam
    const beam = new THREE.Mesh(
      new THREE.CylinderGeometry(2.1, 2.1, 4.2, 48, 1, true),
      new THREE.ShaderMaterial({
        transparent: true,
        depthWrite: false,
        side: THREE.DoubleSide,
        blending: THREE.AdditiveBlending,
        vertexShader: "varying float vY; void main(){ vY = position.y; gl_Position = projectionMatrix*modelViewMatrix*vec4(position,1.0);} ",
        fragmentShader: "varying float vY; void main(){ float t = 1.0 - (vY + 2.1)/4.2; gl_FragColor = vec4(0.1,0.85,1.0, 0.16*t*t); }",
      }),
    );
    beam.position.y = 2.1;
    this.decor.add(beam);

    // arc-reactor style idle hologram
    const ico = new THREE.Mesh(new THREE.IcosahedronGeometry(0.9, 1), new THREE.MeshBasicMaterial({ color: 0x19e6ff, wireframe: true, transparent: true, opacity: 0.6 }));
    const tor = new THREE.Mesh(new THREE.TorusGeometry(1.3, 0.04, 8, 64), new THREE.MeshBasicMaterial({ color: 0x66f0ff, transparent: true, opacity: 0.8 }));
    const tor2 = new THREE.Mesh(new THREE.TorusGeometry(1.7, 0.02, 8, 64), new THREE.MeshBasicMaterial({ color: 0xff8a2a, transparent: true, opacity: 0.7 }));
    tor2.rotation.x = Math.PI / 2.4;
    this.reactor.add(ico, tor, tor2);
    this.reactor.position.y = 1.9;
    this.decor.add(this.reactor);

    // particles
    const pts: number[] = [];
    for (let i = 0; i < 260; i++) {
      const r = 4 + Math.random() * 10;
      const th = Math.random() * Math.PI * 2;
      pts.push(Math.cos(th) * r, Math.random() * 8, Math.sin(th) * r);
    }
    const pg = new THREE.BufferGeometry();
    pg.setAttribute("position", new THREE.Float32BufferAttribute(pts, 3));
    const points = new THREE.Points(pg, new THREE.PointsMaterial({ color: 0x66e8ff, size: 0.05, transparent: true, opacity: 0.7, blending: THREE.AdditiveBlending, depthWrite: false }));
    points.userData.speed = 0.02;
    this.rings.push(points);
    this.decor.add(points);
    this.scene.add(this.decor);
  }

  private resize() {
    const parent = this.canvas.parentElement ?? this.canvas;
    const w = Math.max(1, parent.clientWidth);
    const h = Math.max(1, parent.clientHeight);
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
  }

  private onVis = () => {
    this.visible = !document.hidden;
  };

  private ndcFromEvent(e: PointerEvent) {
    const r = this.canvas.getBoundingClientRect();
    return { x: ((e.clientX - r.left) / r.width) * 2 - 1, y: -(((e.clientY - r.top) / r.height) * 2 - 1) };
  }

  private onDown = (e: PointerEvent) => {
    this.downPos = { x: e.clientX, y: e.clientY };
  };

  private onUp = (e: PointerEvent) => {
    if (!this.downPos) return;
    const moved = Math.hypot(e.clientX - this.downPos.x, e.clientY - this.downPos.y);
    this.downPos = null;
    if (moved > 5) return;
    const n = this.ndcFromEvent(e);
    const hit = this.pickDetailed(n.x, n.y);
    if (hit) {
      this.select(hit.id, hit.mesh);
    } else {
      this.select(null);
    }
  };

  private onMove = (e: PointerEvent) => {
    if (e.buttons) return;
    const n = this.ndcFromEvent(e);
    this.hover(this.pick(n.x, n.y));
  };

  private pickDetailed(nx: number, ny: number): { id: string; mesh: THREE.Mesh } | null {
    this.raycaster.setFromCamera(new THREE.Vector2(nx, ny), this.camera);
    const roots = [...this.items.values()].map((i) => i.model);
    const hits = this.raycaster.intersectObjects(roots, true);
    for (const h of hits) {
      if (!(h.object as THREE.Mesh).isMesh) continue;
      if (h.object.userData.isEdge) continue;
      for (const it of this.items.values()) {
        let o: THREE.Object3D | null = h.object;
        while (o) {
          if (o === it.model) return { id: it.id, mesh: h.object as THREE.Mesh };
          o = o.parent;
        }
      }
    }
    return null;
  }

  pick(nx: number, ny: number): string | null {
    const d = this.pickDetailed(nx, ny);
    if (d) return d.id;
    // generous fallback: nearest item whose screen-space centre is within radius (helps hand cursors)
    let best: string | null = null;
    let bestD = 0.22;
    const v = new THREE.Vector3();
    for (const it of this.items.values()) {
      v.copy(it.root.position).project(this.camera);
      const dd = Math.hypot(v.x - nx, v.y - ny);
      if (dd < bestD) {
        bestD = dd;
        best = it.id;
      }
    }
    return best;
  }

  hover(id: string | null) {
    if (id === this.hoverId) return;
    this.hoverId = id;
    this.refreshFrames();
  }

  private refreshFrames() {
    for (const it of this.items.values()) {
      const sel = it.id === this.selectedId;
      const hov = it.id === this.hoverId;
      it.frame.visible = sel || hov;
      (it.frame.material as THREE.LineBasicMaterial).color.set(sel ? 0xff9a3c : 0xcffaff);
      (it.frame.material as THREE.LineBasicMaterial).opacity = sel ? 0.9 : 0.45;
    }
  }

  // ---------- selection ----------
  select(id: string | null, part?: THREE.Mesh | null) {
    this.selectedId = id && this.items.has(id) ? id : null;
    this.setPart(this.selectedId ? part ?? null : null);
    this.refreshFrames();
    this.aabbHelper.visible = !!this.selectedId;
    this.labels.forEach((l) => (l.sprite.visible = !!this.selectedId));
    this.events.select?.(this.selectedId, this.selectedPart ? this.partInfo(this.selectedPart) : null);
    this.emitModels();
  }

  selectPart(uuid: string) {
    const it = this.selectedId ? this.items.get(this.selectedId) : null;
    if (!it) return false;
    const o = it.model.getObjectByProperty("uuid", uuid);
    if (!o) return false;
    if ((o as THREE.Mesh).isMesh) {
      this.setPart(o as THREE.Mesh);
      this.events.select?.(this.selectedId, this.partInfo(o as THREE.Mesh));
    } else {
      // group: box around everything in it
      this.setPart(null);
      this.events.select?.(this.selectedId, null);
    }
    return true;
  }

  private setPart(mesh: THREE.Mesh | null) {
    if (this.partBox) {
      this.scene.remove(this.partBox);
      this.partBox.geometry.dispose();
      (this.partBox.material as THREE.Material).dispose();
      this.partBox = null;
    }
    this.selectedPart = mesh;
    if (mesh) {
      this.partBox = new THREE.BoxHelper(mesh, 0xffffff);
      this.scene.add(this.partBox);
    }
  }

  private partInfo(m: THREE.Mesh): PartInfo {
    const geo = m.geometry as THREE.BufferGeometry;
    const mat = Array.isArray(m.material) ? m.material[0] : m.material;
    const b = new THREE.Box3().setFromObject(m);
    const s = new THREE.Vector3();
    b.getSize(s);
    const it = this.selectedId ? this.items.get(this.selectedId) : null;
    const k = it ? it.unit / it.root.scale.x : 1;
    const orig = it?.orig.get(m);
    const origMat = orig ? (Array.isArray(orig) ? orig[0] : orig) : mat;
    return {
      uuid: m.uuid,
      name: m.name || "(unnamed mesh)",
      type: m.type,
      vertices: geo.attributes.position?.count ?? 0,
      triangles: geo.index ? geo.index.count / 3 : (geo.attributes.position?.count ?? 0) / 3,
      material: origMat?.name || origMat?.type || "unknown",
      size: [s.x * k, s.y * k, s.z * k],
      hasUV: !!geo.attributes.uv,
      hasNormals: !!geo.attributes.normal,
    };
  }

  getSelected() {
    return this.selectedId;
  }

  // ---------- model IO ----------
  async loadBuffer(buf: ArrayBuffer, name: string, ext: string, dbId?: number): Promise<ModelInfo> {
    if (ext === "gltf") {
      // parse as text for JSON glTF
      const text = new TextDecoder().decode(buf);
      return this.parse(text, name, dbId);
    }
    return this.parse(buf, name, dbId);
  }

  private parse(data: ArrayBuffer | string, name: string, dbId?: number): Promise<ModelInfo> {
    return new Promise((resolve, reject) => {
      this.loader.parse(
        data,
        "",
        (gltf) => {
          try {
            resolve(this.addModel(gltf.scene, gltf.animations, name, dbId));
          } catch (e) {
            reject(e);
          }
        },
        (err) => reject(new Error(err instanceof Error ? err.message : "Failed to parse model (GLTF with external files is unsupported; use GLB or embedded GLTF).")),
      );
    });
  }

  private addModel(scene: THREE.Group, anims: THREE.AnimationClip[], name: string, dbId?: number): ModelInfo {
    const id = `m${this.nextId++}`;
    const model = scene;
    // stats on the raw model
    const box = new THREE.Box3().setFromObject(model);
    const size = new THREE.Vector3();
    box.getSize(size);
    const maxDim = Math.max(size.x, size.y, size.z) || 1;
    const stats = this.computeStats(model, box, size, anims.length);
    const center = new THREE.Vector3();
    box.getCenter(center);
    const k = 2.2 / maxDim;
    const inner = new THREE.Group();
    model.position.sub(center);
    inner.add(model);
    inner.scale.setScalar(k);
    const root = new THREE.Group();
    root.add(inner);

    const sz = size.clone().multiplyScalar(k);
    const frame = new THREE.LineSegments(
      new THREE.EdgesGeometry(new THREE.BoxGeometry(sz.x, sz.y, sz.z)),
      new THREE.LineBasicMaterial({ color: 0xff9a3c, transparent: true, opacity: 0.9 }),
    );
    frame.visible = false;
    root.add(frame);

    const orig = new Map<THREE.Mesh, THREE.Material | THREE.Material[]>();
    model.traverse((o) => {
      const m = o as THREE.Mesh;
      if (m.isMesh) orig.set(m, m.material);
    });

    // position: lay out next to existing models
    const slot = this.order.length;
    const x = slot === 0 ? 0 : (slot % 2 ? 1 : -1) * Math.ceil(slot / 2) * 3.0;
    const y = 1.2 + (sz.y / 2);
    root.position.set(x, y, 0);
    this.scene.add(root);

    let mixer: THREE.AnimationMixer | undefined;
    if (anims.length) {
      mixer = new THREE.AnimationMixer(model);
      mixer.clipAction(anims[0]).play();
    }
    const item: Item = {
      id,
      dbId,
      name,
      root,
      model: inner,
      frame,
      mixer,
      orig,
      edges: [],
      display: "normal",
      spin: false,
      unit: maxDim / 2.2,
      target: { pos: root.position.clone(), quat: root.quaternion.clone(), scale: 1 },
      stats,
    };
    this.items.set(id, item);
    this.order.push(id);
    this.applyDisplay(item, "normal");
    this.reactor.visible = false;
    this.select(id);
    return this.info(item);
  }

  private computeStats(model: THREE.Object3D, box: THREE.Box3, size: THREE.Vector3, animations: number): ModelStats {
    let meshes = 0, vertices = 0, triangles = 0, nodes = 0;
    const mats = new Set<THREE.Material>();
    const texs = new Map<THREE.Texture, string>();
    const build = (o: THREE.Object3D): HNode => {
      nodes++;
      let tris = 0;
      const m = o as THREE.Mesh;
      if (m.isMesh) {
        meshes++;
        const g = m.geometry as THREE.BufferGeometry;
        const v = g.attributes.position?.count ?? 0;
        const t = g.index ? g.index.count / 3 : v / 3;
        vertices += v;
        triangles += t;
        tris = t;
        for (const mt of Array.isArray(m.material) ? m.material : [m.material]) {
          mats.add(mt);
          for (const key of Object.keys(mt)) {
            const val = (mt as unknown as Record<string, unknown>)[key];
            if (val && (val as THREE.Texture).isTexture) texs.set(val as THREE.Texture, `${mt.name || mt.type}.${key}`);
          }
        }
      }
      return { uuid: o.uuid, name: o.name || o.type, type: o.type, tris, children: o.children.map(build) };
    };
    const hierarchy = build(model);
    return {
      meshes,
      materials: mats.size,
      textures: texs.size,
      vertices,
      triangles: Math.round(triangles),
      nodes,
      animations,
      size: [size.x, size.y, size.z],
      min: [box.min.x, box.min.y, box.min.z],
      max: [box.max.x, box.max.y, box.max.z],
      materialNames: [...mats].map((m) => m.name || m.type).slice(0, 40),
      textureList: [...texs].slice(0, 40).map(([t, n]) => {
        const img = t.image as { width?: number; height?: number } | undefined;
        return { name: t.name || n, width: img?.width ?? 0, height: img?.height ?? 0 };
      }),
      hierarchy,
    };
  }

  private info(it: Item): ModelInfo {
    return { id: it.id, dbId: it.dbId, name: it.name, display: it.display, scale: it.target.scale, spin: it.spin, stats: it.stats };
  }

  list(): ModelInfo[] {
    return this.order.map((id) => this.info(this.items.get(id)!));
  }

  private emitModels() {
    this.events.models?.(this.list());
  }

  find(query: string): ModelInfo | null {
    const q = query.toLowerCase();
    const it = [...this.items.values()].find((i) => i.name.toLowerCase().includes(q) || i.id === q);
    return it ? this.info(it) : null;
  }

  remove(id: string) {
    const it = this.items.get(id);
    if (!it) return false;
    if (this.selectedId === id) this.select(null);
    this.scene.remove(it.root);
    it.mixer?.stopAllAction();
    it.root.traverse((o) => {
      const m = o as THREE.Mesh;
      if (m.geometry) m.geometry.dispose();
      const mats = m.material ? (Array.isArray(m.material) ? m.material : [m.material]) : [];
      for (const mt of mats) this.disposeMaterial(mt);
    });
    for (const [, orig] of it.orig) for (const mt of Array.isArray(orig) ? orig : [orig]) this.disposeMaterial(mt);
    this.items.delete(id);
    this.order = this.order.filter((x) => x !== id);
    if (!this.items.size) this.reactor.visible = true;
    this.refreshFrames();
    this.emitModels();
    return true;
  }

  private disposeMaterial(mt: THREE.Material) {
    if (mt === this.wireMat || mt === this.skinFallback || mt === this.edgeMat) return;
    if ((mt as THREE.ShaderMaterial).isShaderMaterial && Object.values(this.mats).includes(mt as THREE.ShaderMaterial)) return;
    for (const key of Object.keys(mt)) {
      const v = (mt as unknown as Record<string, unknown>)[key];
      if (v && (v as THREE.Texture).isTexture) (v as THREE.Texture).dispose();
    }
    mt.dispose();
  }

  // ---------- display modes ----------
  setDisplay(mode: DisplayMode, id?: string) {
    if (id) {
      const it = this.items.get(id);
      if (it) this.applyDisplay(it, mode);
    } else {
      for (const it of this.items.values()) this.applyDisplay(it, mode);
    }
    this.scanPlane.visible = [...this.items.values()].some((i) => i.display === "scanner");
    this.emitModels();
  }

  private applyDisplay(it: Item, mode: DisplayMode) {
    it.display = mode;
    it.model.traverse((o) => {
      const m = o as THREE.Mesh;
      if (!m.isMesh || m.userData.isEdge) return;
      const skinned = (m as THREE.SkinnedMesh).isSkinnedMesh;
      switch (mode) {
        case "normal":
          m.material = it.orig.get(m) ?? m.material;
          break;
        case "wireframe":
          m.material = this.wireMat;
          break;
        case "hologram":
          m.material = skinned ? this.skinFallback : this.mats.hologram;
          break;
        case "schematic":
          m.material = skinned ? this.skinFallback : this.mats.schematic;
          break;
        case "scanner":
          m.material = skinned ? this.skinFallback : this.mats.scanner;
          break;
      }
      m.renderOrder = mode === "normal" ? 0 : 1;
    });
    if (mode === "schematic" && !it.edges.length) {
      it.model.traverse((o) => {
        const m = o as THREE.Mesh;
        if (!m.isMesh || m.userData.isEdge || (m as THREE.SkinnedMesh).isSkinnedMesh) return;
        const ls = new THREE.LineSegments(new THREE.EdgesGeometry(m.geometry, 28), this.edgeMat);
        ls.userData.isEdge = true;
        ls.raycast = () => {};
        m.add(ls);
        it.edges.push(ls);
      });
    }
    for (const e of it.edges) e.visible = mode === "schematic";
  }

  // ---------- transforms ----------
  private tgt(id?: string) {
    const key = id ?? this.selectedId;
    return key ? this.items.get(key) ?? null : null;
  }

  rotateBy(yawDeg: number, pitchDeg: number, rollDeg: number, id?: string) {
    const it = this.tgt(id);
    if (!it) return false;
    const q = new THREE.Quaternion().setFromEuler(
      new THREE.Euler(THREE.MathUtils.degToRad(pitchDeg), THREE.MathUtils.degToRad(yawDeg), THREE.MathUtils.degToRad(rollDeg), "YXZ"),
    );
    it.target.quat.premultiply(q);
    return true;
  }

  scaleBy(factor: number, id?: string) {
    const it = this.tgt(id);
    if (!it) return false;
    it.target.scale = THREE.MathUtils.clamp(it.target.scale * factor, 0.15, 5);
    this.emitModels();
    return true;
  }

  setScale(s: number, id?: string) {
    const it = this.tgt(id);
    if (!it) return false;
    it.target.scale = THREE.MathUtils.clamp(s, 0.15, 5);
    return true;
  }

  getScale(id?: string) {
    return this.tgt(id)?.target.scale ?? 1;
  }

  moveBy(dx: number, dy: number, dz: number, id?: string) {
    const it = this.tgt(id);
    if (!it) return false;
    it.target.pos.add(new THREE.Vector3(dx, dy, dz));
    this.clampPos(it.target.pos);
    return true;
  }

  private clampPos(p: THREE.Vector3) {
    p.x = THREE.MathUtils.clamp(p.x, -9, 9);
    p.y = THREE.MathUtils.clamp(p.y, 0.4, 7);
    p.z = THREE.MathUtils.clamp(p.z, -7, 6);
  }

  resetItem(id?: string) {
    const it = this.tgt(id);
    if (!it) return false;
    it.target.quat.identity();
    it.target.scale = 1;
    it.target.pos.set(it.target.pos.x, it.root.position.y, 0);
    it.target.pos.y = 1.2 + (it.stats.size[1] / it.unit) / 2;
    it.target.pos.z = 0;
    return true;
  }

  setSpin(on: boolean, id?: string) {
    const it = this.tgt(id);
    if (!it) return false;
    it.spin = on;
    this.emitModels();
    return true;
  }

  // gesture helpers
  private planePoint(nx: number, ny: number, through: THREE.Vector3) {
    this.raycaster.setFromCamera(new THREE.Vector2(nx, ny), this.camera);
    const normal = this.camera.getWorldDirection(new THREE.Vector3());
    const plane = new THREE.Plane().setFromNormalAndCoplanarPoint(normal, through);
    const out = new THREE.Vector3();
    return this.raycaster.ray.intersectPlane(plane, out) ? out : null;
  }

  grabStart(id: string, nx: number, ny: number) {
    const it = this.items.get(id);
    if (!it) return null;
    const p = this.planePoint(nx, ny, it.target.pos);
    if (!p) return null;
    return { id, offset: it.target.pos.clone().sub(p) };
  }

  grabMove(g: { id: string; offset: THREE.Vector3 }, nx: number, ny: number) {
    const it = this.items.get(g.id);
    if (!it) return;
    const p = this.planePoint(nx, ny, it.target.pos);
    if (!p) return;
    it.target.pos.copy(p.add(g.offset));
    this.clampPos(it.target.pos);
  }

  // ---------- camera ----------
  cameraView(view: "front" | "back" | "left" | "right" | "top" | "iso" | "reset") {
    const t = new THREE.Vector3(0, 1.7, 0);
    const sel = this.tgt();
    if (sel) t.copy(sel.root.position);
    const d = 8;
    const pos: Record<string, [number, number, number]> = {
      front: [0, t.y, d], back: [0, t.y, -d], left: [-d, t.y, 0], right: [d, t.y, 0],
      top: [0, t.y + d, 0.01], iso: [d * 0.7, t.y + d * 0.55, d * 0.7], reset: [0, 3.4, 8.2],
    };
    const p = pos[view];
    this.camera.position.set(t.x + p[0], p[1], t.z + p[2]);
    this.controls.target.copy(view === "reset" ? new THREE.Vector3(0, 1.7, 0) : t);
    this.controls.update();
  }

  zoomBy(factor: number) {
    const dir = this.camera.position.clone().sub(this.controls.target);
    const len = THREE.MathUtils.clamp(dir.length() * factor, 2, 22);
    dir.setLength(len);
    this.camera.position.copy(this.controls.target).add(dir);
    this.controls.update();
  }

  screenshot(maxDim = 768): string | null {
    try {
      this.renderOnce();
      const src = this.canvas;
      const k = Math.min(1, maxDim / Math.max(src.width, src.height));
      const c = document.createElement("canvas");
      c.width = Math.round(src.width * k);
      c.height = Math.round(src.height * k);
      const g = c.getContext("2d")!;
      g.fillStyle = "#02080c";
      g.fillRect(0, 0, c.width, c.height);
      g.drawImage(src, 0, 0, c.width, c.height);
      return c.toDataURL("image/jpeg", 0.75);
    } catch {
      return null;
    }
  }

  // ---------- loop ----------
  private renderOnce() {
    this.renderer.render(this.scene, this.camera);
  }

  private labelDim(i: number, text: string, pos: THREE.Vector3) {
    this.labels[i].set(text);
    this.labels[i].sprite.position.copy(pos);
  }

  private loop = () => {
    if (this.disposed) return;
    this.raf = requestAnimationFrame(this.loop);
    if (!this.visible) return;
    const dt = Math.min(this.clock.getDelta(), 0.1);
    const t = this.clock.elapsedTime;
    this.frameCount++;
    this.uniforms.uTime.value = t;
    this.uniforms.uScan.value = 0.3 + ((t * 0.9) % 4.2);
    this.scanPlane.position.y = this.uniforms.uScan.value;
    for (const r of this.rings) r.rotation.y += dt * (r.userData.speed ?? 0.3);
    if (this.reactor.visible) {
      this.reactor.rotation.y += dt * 0.7;
      this.reactor.rotation.x = Math.sin(t * 0.5) * 0.2;
      this.reactor.position.y = 1.9 + Math.sin(t * 1.2) * 0.08;
    }
    const k = 1 - Math.exp(-dt * 10);
    for (const it of this.items.values()) {
      if (it.spin) it.target.quat.premultiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), dt * 0.9));
      it.root.position.lerp(it.target.pos, k);
      it.root.quaternion.slerp(it.target.quat, k);
      const s = it.root.scale.x + (it.target.scale - it.root.scale.x) * k;
      it.root.scale.setScalar(s);
      it.mixer?.update(dt);
    }
    const sel = this.selectedId ? this.items.get(this.selectedId) : null;
    if (sel && this.frameCount % 3 === 0) {
      this.aabb.setFromObject(sel.model);
      const c = this.aabb.getCenter(new THREE.Vector3());
      const s = this.aabb.getSize(new THREE.Vector3());
      const kk = sel.unit / sel.root.scale.x;
      const ls = sel.stats.size;
      const f = (n: number) => (n >= 100 ? n.toFixed(0) : n >= 10 ? n.toFixed(1) : n.toFixed(2));
      const sc = sel.root.scale.x / 1;
      void kk;
      this.labelDim(0, `W ${f(ls[0] * sc)}`, new THREE.Vector3(c.x, this.aabb.min.y - 0.2, this.aabb.max.z + 0.1));
      this.labelDim(1, `H ${f(ls[1] * sc)}`, new THREE.Vector3(this.aabb.max.x + 0.7, c.y, c.z));
      this.labelDim(2, `D ${f(ls[2] * sc)}`, new THREE.Vector3(this.aabb.min.x - 0.7, this.aabb.min.y - 0.2, c.z));
      void s;
    }
    if (this.partBox) this.partBox.update();
    if (this.frameCount % 12 === 0) {
      const sig = this.order.map((id) => {
        const i = this.items.get(id)!;
        return `${id}:${i.target.scale.toFixed(2)}:${i.spin}:${i.display}`;
      }).join("|");
      if (sig !== this.lastSig) {
        this.lastSig = sig;
        this.emitModels();
      }
    }
    this.controls.update();
    this.renderer.render(this.scene, this.camera);

    this.fpsAcc += dt;
    this.fpsFrames++;
    if (this.fpsAcc >= 1) {
      this.events.fps?.(Math.round(this.fpsFrames / this.fpsAcc));
      this.fpsAcc = 0;
      this.fpsFrames = 0;
    }
  };

  dispose() {
    this.disposed = true;
    cancelAnimationFrame(this.raf);
    this.resizeObs.disconnect();
    this.canvas.removeEventListener("pointerdown", this.onDown);
    this.canvas.removeEventListener("pointerup", this.onUp);
    this.canvas.removeEventListener("pointermove", this.onMove);
    document.removeEventListener("visibilitychange", this.onVis);
    for (const id of [...this.items.keys()]) this.remove(id);
    this.labels.forEach((l) => l.dispose());
    this.scene.traverse((o) => {
      const m = o as THREE.Mesh;
      if (m.geometry) m.geometry.dispose();
      const mats = m.material ? (Array.isArray(m.material) ? m.material : [m.material]) : [];
      mats.forEach((x) => x.dispose());
    });
    Object.values(this.mats).forEach((m) => m.dispose());
    this.wireMat.dispose();
    this.skinFallback.dispose();
    this.edgeMat.dispose();
    this.controls.dispose();
    this.renderer.dispose();
  }
}

let engine: HoloEngine | null = null;
export const getEngine = () => engine;
export const setEngine = (e: HoloEngine | null) => {
  engine = e;
};
