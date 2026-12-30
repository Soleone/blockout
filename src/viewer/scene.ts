import { recordWalk, type Playthrough, type WalkFrame } from "./playthrough.ts";
import { addSwitches, boxesGeometry } from "@/area/switches.ts";
import { clipsOf, LIFT_PLATFORM } from "@/area/mechanism.ts";
import { movingPieces, playSwitches } from "@/area/moving.ts";
import { rules } from "@/area/wiring.ts";
import { openAtStop } from "@/area/routeState.ts";
import { connectionOverlay } from "@/area/connections.ts";
import * as THREE from "three";
import type { AreaNote, NoteCamera } from "@/annotations/types.ts";
import { activeBoxes, locateOnRoute } from "@/area/checks.ts";
import { MATERIAL_TINT, LIT_COLORS } from "@/area/palette.ts";
import { slotFill } from "@/story/palette.ts";
import { expandArea } from "@/area/expand.ts";
import { DEFAULT_PLAYER } from "@/area/types.ts";
import type {
  Area,
  Bounds,
  ExpandedBox,
  Interactive,
  PlayerSpec,
  Stop,
  Vec3,
} from "@/area/types.ts";
import { practiceWalk, stepWalker, usableFrom, type Walker } from "@/area/walker.ts";
import {
  advanceTour,
  MAX_ORBIT_DIST,
  MIN_ORBIT_DIST,
  clampWalkPitch,
  lookWalkDelta,
  moveOrbitTarget,
  moveWalkPosition,
  panOrbitTarget,
  scrubRoutePos,
  zoomOrbitDist,
} from "./cameraMath.ts";
import { findNearby, type Nearby } from "./nearby.ts";

type ViewerMode = "above" | "walk";

export interface SpotPick {
  point: Vec3;
  pieceId?: string;
  camera: NoteCamera;
  beforeImage: string;
}

export interface ViewerState {
  mode: ViewerMode;
  lit: boolean;
  secrets: boolean;
  selectedStop: number;
  progress: number;
  playing: boolean;
  /** Walking with the player's body instead of flying the camera. */
  onFoot: boolean;
}

interface OrbitParams {
  yaw?: number;
  pitch?: number;
  dist?: number;
  target?: Vec3;
}

interface PeerMarker {
  id: string;
  name: string;
  color: string;
  eye: Vec3;
  target: Vec3;
}

interface PingMarker {
  id: string;
  point: Vec3;
  author: string;
  color: string;
}

export interface AreaViewer {
  getCurrentCamera: () => NoteCamera;
  highlight: (id?: string) => void;
  setMode: (mode: ViewerMode) => void;
  setConnections: (visible: boolean) => void;
  focusExit: (id: string) => void;
  setLit: (lit: boolean) => void;
  setSecrets: (secrets: boolean) => void;
  setProgress: (t: number) => void;
  toggleTour: (speed: number) => void;
  inspectWalk: (frame: WalkFrame) => void;
  walkFreely: (player: PlayerSpec, path?: Vec3[]) => void;
  selectStop: (index: number, look?: Vec3) => void;
  selectStopById: (id: string) => void;
  setOrbit: (orbit: OrbitParams) => void;
  resetOrbit: () => void;
  setHidePins: (hide: boolean) => void;
  setNotes: (notes: AreaNote[], selectedNoteId: string | null) => void;
  setDraftPoint: (point: Vec3 | null) => void;
  setPeers: (peers: PeerMarker[]) => void;
  addPing: (ping: PingMarker) => void;
  applyCamera: (cam: NoteCamera, options?: { smooth?: boolean }) => void;
  repaint: () => void;
  dispose: () => void;
}

interface ViewerCallbacks {
  canvas?: HTMLCanvasElement;
  onPiece?: (id: string | undefined, point: Vec3, bounds?: Bounds) => void;
  eyeHeight?: number;
  initialStop?: number;
  onWalk?: (run: Playthrough) => void;
  onStateChange?: (state: ViewerState) => void;
  onPickSpot?: (pick: SpotPick) => void;
  onClickDraft?: () => void;
  onPing?: (point: Vec3, altKey: boolean) => boolean;
  onStop?: (stop: Stop) => void;
  onSelectNote?: (noteId: string) => void;
  /** Stops and notes around the camera in Walk it and Explore. */
  onNearby?: (nearby: Nearby[]) => void;
}

interface IndexedStop {
  stop: Stop;
  routeDist: number | null;
}

function v3(p: Vec3): THREE.Vector3 {
  return new THREE.Vector3(p[0], p[1], p[2]);
}

function round(n: number, digits = 2): number {
  const f = 10 ** digits;
  return Math.round(n * f) / f;
}

function readCssColor(value: string, host: HTMLElement = document.body): THREE.Color {
  const probe = document.createElement("span");
  probe.style.color = value;
  host.append(probe);
  const raw = getComputedStyle(probe).color;
  probe.remove();
  // Resolve modern CSS colors (including OKLCH) to sRGB before handing them to Three.
  const ctx = document.createElement("canvas").getContext("2d")!;
  ctx.fillStyle = raw;
  ctx.fillRect(0, 0, 1, 1);
  const [r, g, b] = ctx.getImageData(0, 0, 1, 1).data;
  return new THREE.Color().setRGB(r / 255, g / 255, b / 255, THREE.SRGBColorSpace);
}

export function createAreaViewer(
  container: HTMLElement,
  area: Area,
  callbacks: ViewerCallbacks = {},
): AreaViewer {
  const eyeHeight = callbacks.eyeHeight ?? DEFAULT_PLAYER.eyeHeight;
  const expanded = expandArea(area);

  const renderer = new THREE.WebGLRenderer({
    canvas: callbacks.canvas,
    antialias: true,
    preserveDrawingBuffer: true,
  });
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.18;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFShadowMap;
  container.append(renderer.domElement);
  const rendererSize = new THREE.Vector2();

  const scene = new THREE.Scene();
  const updateSwitches = addSwitches(THREE, scene, area.interactives, rules);
  const clips = clipsOf(area);
  const moving = movingPieces(clips);
  let play = playSwitches(rules, moving, area.interactives, LIFT_PLATFORM);
  const connections = new THREE.Group();
  scene.add(connections);
  const overlay = connectionOverlay(area);
  const exitLabels = overlay.exits.map((exit) => {
    const [x, y, z] = exit.at;
    const [nx, nz] = exit.out;
    const color =
      exit.status === "Conflicting" ? "#fb7185" : exit.status === "Mapped" ? "#6ee7b7" : "#fbbf24";
    const half = exit.width / 2;
    const a = new THREE.Vector3(x - nz * half, y, z + nx * half);
    const b = new THREE.Vector3(x + nz * half, y, z - nx * half);
    const up = new THREE.Vector3(0, exit.height, 0);
    const start = new THREE.Vector3(x, y + 0.2, z);
    const end = start.clone().add(new THREE.Vector3(nx, 0, nz).multiplyScalar(0.8));
    const markers = [
      a,
      b,
      b.clone().add(up),
      a.clone().add(up),
      a,
      start,
      end,
      end.clone().add(new THREE.Vector3(-nx + nz, 0, -nz - nx).multiplyScalar(0.22)),
      end,
      end.clone().add(new THREE.Vector3(-nx - nz, 0, -nz + nx).multiplyScalar(0.22)),
    ];
    connections.add(
      new THREE.Line(
        new THREE.BufferGeometry().setFromPoints(markers),
        new THREE.LineBasicMaterial({ color, depthTest: false, toneMapped: false }),
      ),
    );
    const el = document.createElement("span");
    el.className = "ld-badge ld-exit-badge";
    el.textContent = exit.id + " · " + exit.status;
    container.append(el);
    return { el, exit };
  });
  for (const guide of overlay.guides) {
    const volume = new THREE.Mesh(
      new THREE.BoxGeometry(...guide.size),
      new THREE.MeshBasicMaterial({
        color: "#94a3b8",
        transparent: true,
        opacity: 0.075,
        depthWrite: false,
      }),
    );
    volume.position.set(...guide.at);
    volume.rotation.y = -guide.yaw;
    connections.add(volume);
  }
  const camera = new THREE.PerspectiveCamera(45, 1, 0.08, 300);

  let seed = 7;
  const rnd = () => {
    seed = (seed * 16807) % 2147483647;
    return seed / 2147483647;
  };
  const jitter = (amt: number) => (rnd() - 0.5) * amt;

  const inkLine = new THREE.LineBasicMaterial({ toneMapped: false, transparent: true });
  const secretLine = new THREE.LineBasicMaterial({
    toneMapped: false,
    depthTest: false,
    transparent: true,
  });
  const MATERIAL_DEPTH_BASE: Record<string, number> = {
    floor: 24,
    stone: 16,
    step: 12,
    wood: 8,
    iron: 4,
    bone: 4,
    silver: 4,
    chest: 4,
    secret: 4,
  };

  const makePlainMat = (offsetUnits: number) =>
    new THREE.MeshBasicMaterial({
      vertexColors: true,
      toneMapped: false,
      polygonOffset: true,
      polygonOffsetFactor: 1,
      polygonOffsetUnits: offsetUnits,
    });

  const makeLitMat = (mat: string, offsetUnits: number) =>
    new THREE.MeshStandardMaterial({
      color: LIT_COLORS[mat] ?? "#7d817c",
      roughness: mat === "silver" ? 0.3 : 0.95,
      polygonOffset: true,
      polygonOffsetFactor: 1,
      polygonOffsetUnits: offsetUnits,
    });

  const pencil = (geom: THREE.BufferGeometry, mat: THREE.Material, mesh: THREE.Mesh) => {
    const pos = new THREE.EdgesGeometry(geom, 20).attributes.position;
    const pts: number[] = [];
    for (let i = 0; i < pos.count; i += 2) {
      const a = new THREE.Vector3().fromBufferAttribute(pos, i);
      const b = new THREE.Vector3().fromBufferAttribute(pos, i + 1);
      const d = b.clone().sub(a);
      const len = d.length();
      if (len < 1e-5) continue;
      d.normalize();
      const passes = len > 1 ? 2 : 1;
      for (let r = 0; r < passes; r++) {
        const over = Math.min(0.35, len * 0.03);
        const q = Math.min(0.07, len * 0.02);
        pts.push(
          a.x - d.x * over * rnd() + jitter(q),
          a.y - d.y * over * rnd() + jitter(q),
          a.z - d.z * over * rnd() + jitter(q),
          b.x + d.x * over * rnd() + jitter(q),
          b.y + d.y * over * rnd() + jitter(q),
          b.z + d.z * over * rnd() + jitter(q),
        );
      }
    }
    const lines = new THREE.LineSegments(
      new THREE.BufferGeometry().setAttribute("position", new THREE.Float32BufferAttribute(pts, 3)),
      mat,
    );
    lines.position.copy(mesh.position);
    lines.rotation.copy(mesh.rotation);
    return lines;
  };

  const shapes: {
    group: THREE.Group;
    mesh: THREE.Mesh;
    materialKey: string;
    plainMat: THREE.MeshBasicMaterial;
    litMat: THREE.MeshStandardMaterial;
  }[] = [];
  let highlighted: string | undefined;
  const nearObjects: THREE.Object3D[] = [];
  const xrayObjects: THREE.Object3D[] = [];
  const statefulObjects: { pieceId: string; state: "closed" | "open"; obj: THREE.Object3D }[] = [];

  const addShape = (
    geom: THREE.BufferGeometry,
    pos: Vec3,
    materialKey: string,
    tag?: string,
    state?: "closed" | "open",
    pieceId?: string,
  ) => {
    const offsetUnits = (MATERIAL_DEPTH_BASE[materialKey] ?? 12) + (shapes.length % 4);
    const plainMat = makePlainMat(offsetUnits);
    const mesh = new THREE.Mesh(geom, plainMat);
    mesh.position.set(pos[0], pos[1], pos[2]);
    if (pieceId) mesh.userData.pieceId = pieceId;
    geom.setAttribute(
      "color",
      new THREE.BufferAttribute(new Float32Array(geom.attributes.position.count * 3), 3),
    );
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    const edges = pencil(geom, inkLine, mesh);
    const group = new THREE.Group();
    group.add(mesh, edges);
    scene.add(group);
    shapes.push({
      group,
      mesh,
      materialKey,
      plainMat,
      litMat: makeLitMat(materialKey, offsetUnits),
    });

    if (tag === "near") nearObjects.push(group);
    if (tag === "hidden" || tag === "secret") {
      const xr = pencil(geom, secretLine, mesh);
      scene.add(xr);
      xrayObjects.push(xr);
    }
    if (state && pieceId) {
      statefulObjects.push({ pieceId, state, obj: group });
    }
    return group;
  };

  const addExpandedBox = (box: ExpandedBox) => {
    const [x0, x1, y0, y1, z0, z1] = box.bounds;
    const geom = boxesGeometry(THREE, box.look ?? [box.bounds], box.bounds);
    const group = addShape(
      geom,
      [(x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2],
      box.material,
      box.tag,
      box.state,
      box.pieceId,
    );
    group.children[0].userData.bounds = box.bounds;
  };

  for (const box of expanded.boxes) {
    addExpandedBox(box);
  }

  const liftObjects = clips.flatMap(({ id, center }) => {
    if (!area.interactives.some((i) => i.id === id)) return [];
    // A hair above the landing, so the two don't flicker.
    const at: Vec3 = [center[0], center[1] + 0.01, center[2]];
    const platform = addShape(new THREE.BoxGeometry(...LIFT_PLATFORM), at, "step");
    return [{ id, obj: platform }];
  });

  for (const prop of expanded.props) {
    if (prop.shape === "bell") {
      const profile = [
        [0, 2.6],
        [0.5, 2.5],
        [0.95, 1.9],
        [1.1, 1],
        [1.5, 0.2],
        [1.6, 0],
      ].map(([x, y]) => new THREE.Vector2(x, y));
      addShape(
        new THREE.LatheGeometry(profile, 14),
        prop.at,
        prop.material,
        prop.tag,
        undefined,
        prop.pieceId,
      );
    }
  }

  // Ladders
  for (const lad of expanded.ladders) {
    const pts: number[] = [];
    const hw = lad.width / 2;
    const alongX = lad.facing === "north" || lad.facing === "south";
    if (alongX) {
      for (const x of [lad.at[0] - hw, lad.at[0] + hw]) {
        pts.push(x, lad.y[0], lad.at[1], x, lad.y[1], lad.at[1]);
      }
      for (let y = lad.y[0] + 0.4; y < lad.y[1] - 0.1; y += 0.45) {
        pts.push(lad.at[0] - hw, y, lad.at[1], lad.at[0] + hw, y, lad.at[1]);
      }
    } else {
      for (const z of [lad.at[1] - hw, lad.at[1] + hw]) {
        pts.push(lad.at[0], lad.y[0], z, lad.at[0], lad.y[1], z);
      }
      for (let y = lad.y[0] + 0.4; y < lad.y[1] - 0.1; y += 0.45) {
        pts.push(lad.at[0], y, lad.at[1] - hw, lad.at[0], y, lad.at[1] + hw);
      }
    }
    const lineMat = lad.tag === "hidden" || lad.tag === "secret" ? secretLine : inkLine;
    const segs = new THREE.LineSegments(
      new THREE.BufferGeometry().setAttribute("position", new THREE.Float32BufferAttribute(pts, 3)),
      lineMat,
    );
    segs.userData.pieceId = lad.pieceId;
    scene.add(segs);
    if (lad.tag === "hidden" || lad.tag === "secret") xrayObjects.push(segs);
  }

  // Subtle floor ripple lines if there is a floor slab at y=0
  const floorBox = expanded.boxes.find((b) => b.material === "floor");
  if (floorBox) {
    const [fx0, fx1, , fy1, fz0, fz1] = floorBox.bounds;
    const wPts: number[] = [];
    const spanX = fx1 - fx0 - 2;
    const spanZ = fz1 - fz0 - 2;
    const cx = (fx0 + fx1) / 2;
    const cz = (fz0 + fz1) / 2;
    for (let i = 0; i < 140; i++) {
      const x = cx + jitter(spanX);
      const z = cz + jitter(spanZ);
      const len = 0.5 + rnd() * 2;
      wPts.push(x - len / 2, fy1 + 0.02, z, x + len / 2, fy1 + 0.02, z);
    }
    scene.add(
      new THREE.LineSegments(
        new THREE.BufferGeometry().setAttribute(
          "position",
          new THREE.Float32BufferAttribute(wPts, 3),
        ),
        inkLine,
      ),
    );
  }

  // Routes
  const routeLines: { kind: "main" | "side"; line: THREE.Line }[] = [];
  for (const route of area.routes) {
    const pts = route.points.map((p) => new THREE.Vector3(p[0], p[1] + 0.12, p[2]));
    const mat = new THREE.LineDashedMaterial({
      toneMapped: false,
      dashSize: 0.8,
      gapSize: route.kind === "main" ? 0.35 : 0.7,
      depthTest: false,
      transparent: true,
    });
    const line = new THREE.Line(new THREE.BufferGeometry().setFromPoints(pts), mat);
    line.computeLineDistances();
    scene.add(line);
    routeLines.push({ kind: route.kind, line });
  }

  // Lighting
  const bounds = new THREE.Box3();
  for (const { mesh } of shapes) bounds.expandByObject(mesh);
  const center = bounds.getCenter(new THREE.Vector3());
  const radius = Math.max(5, bounds.getSize(new THREE.Vector3()).length() / 2);
  const sun = new THREE.DirectionalLight("#c9e2ff", 2.6);
  sun.target.position.copy(center);
  sun.position.copy(center).addScaledVector(new THREE.Vector3(0.65, 1, 0.48), radius * 1.5);
  scene.add(sun.target);
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  Object.assign(sun.shadow.camera, {
    left: -radius,
    right: radius,
    top: radius,
    bottom: -radius,
    far: radius * 4,
  });
  sun.shadow.bias = -0.0006;
  sun.shadow.normalBias = 0.05;
  scene.add(sun);
  scene.add(new THREE.HemisphereLight("#b7d5ff", "#947663", 1.45));

  const emitters: THREE.Mesh[] = [];
  for (const light of area.lights) {
    const pt = new THREE.PointLight(light.color ?? "#ff9a45", 22, light.range ?? 14, 1.5);
    pt.position.set(light.at[0], light.at[1], light.at[2]);
    const flame = new THREE.Mesh(
      new THREE.SphereGeometry(0.16, 8, 6),
      new THREE.MeshBasicMaterial({ color: light.color ?? "#ffd08a", toneMapped: false }),
    );
    flame.position.copy(pt.position);
    emitters.push(flame);
    scene.add(pt, flame);
  }

  // Main route interpolation
  const mainRoute = area.routes.find((r) => r.kind === "main") ?? area.routes[0];
  const mainPts = (mainRoute?.points ?? [[0, 0, 0]]).map(v3);
  const acc: number[] = [0];
  for (let i = 1; i < mainPts.length; i++) {
    acc.push(acc[i - 1] + mainPts[i].distanceTo(mainPts[i - 1]));
  }
  const totalLen = Math.max(0.01, acc[acc.length - 1]);

  const spotOnMain = (s: number): THREE.Vector3 => {
    const clamped = Math.max(0, Math.min(totalLen, s));
    let i = 1;
    while (i < acc.length - 1 && acc[i] < clamped) i++;
    const span = Math.max(1e-5, acc[i] - acc[i - 1]);
    return mainPts[i - 1].clone().lerp(mainPts[i], (clamped - acc[i - 1]) / span);
  };

  // Map each stop to its distance along main route (if it belongs to main)
  const indexedStops: IndexedStop[] = area.stops.map((stop) => {
    const loc =
      mainRoute && (!stop.route || stop.route === mainRoute.id)
        ? locateOnRoute(mainRoute, stop.at, area.interactives, expanded)
        : null;
    return { stop, routeDist: loc?.rawDist ?? null };
  });

  // Pins for stops and interactive badges
  const pinEls: HTMLButtonElement[] = indexedStops.map((entry, idx) => {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = `ld-pin${entry.stop.kind === "secret" ? " ld-pin-secret" : entry.stop.kind === "shortcut" ? " ld-pin-cut" : ""}`;
    btn.textContent = String(idx + 1);
    btn.title = entry.stop.name;
    btn.addEventListener("click", () =>
      callbacks.onStop ? callbacks.onStop(entry.stop) : selectStop(idx),
    );
    container.append(btn);
    return btn;
  });

  const interactiveEls: { inter: Interactive; el: HTMLDivElement }[] = area.interactives.map(
    (inter) => {
      const el = document.createElement("div");
      el.className = `ld-badge${inter.tag === "secret" ? " ld-badge-secret" : ""}`;
      el.textContent = inter.label;
      el.title = inter.action;
      container.append(el);
      return { inter, el };
    },
  );

  // Camera & viewer state
  let mode: ViewerMode = "above";
  let isLit = true;
  let showSecrets = true;
  let hidePins = false;
  let selectedStop =
    callbacks.initialStop !== undefined &&
    callbacks.initialStop >= 0 &&
    callbacks.initialStop < indexedStops.length
      ? callbacks.initialStop
      : 0;
  let routePos = indexedStops[selectedStop]?.routeDist ?? 0;
  let offRouteStop: Stop | null =
    indexedStops[selectedStop]?.routeDist === null ? indexedStops[selectedStop].stop : null;
  let yaw = area.overview?.yaw ?? 0.62;
  let pitch = area.overview?.pitch ?? 0.62;
  let dist = area.overview?.dist ?? radius * 3;
  let targetVec = area.overview ? v3(area.overview.target) : center.clone();
  let captured: NoteCamera | null = null;
  let lookYaw = 0;
  let lookPitch = 0;
  let walkFreePos: THREE.Vector3 | null = null;
  let freeYaw = 0;
  let freePitch = 0;
  let onFoot: { player: PlayerSpec; body: Walker; opened: Set<string>; frame: number } | null =
    null;
  let recording: ReturnType<typeof recordWalk> | undefined;
  let inspectedDoors: Set<string> | undefined;
  const sampleWalk = (event?: string, cut = false, used?: string) => {
    if (onFoot)
      recording?.sample(
        performance.now(),
        onFoot.body.feet,
        freeYaw,
        freePitch,
        onFoot.opened,
        event,
        cut,
        used,
      );
  };
  let practice = practiceWalk();
  const practiceHint = document.createElement("div");
  practiceHint.className = "ld-foot-hint ld-practice";
  practiceHint.setAttribute("role", "status");
  let footNote = "";
  const footKeys = new Set<string>();
  let releasedForNote = false;
  const footHint = document.createElement("div");
  footHint.className = "ld-foot-hint";
  const crosshair = document.createElement("div");
  crosshair.className = "ld-crosshair";
  let drag: [number, number] | null = null;
  let tapStart: { moved: number; button: number } | null = null;
  const activePointers = new Set<number>();
  const raycaster = new THREE.Raycaster();

  let notesList: AreaNote[] = [];
  let selectedNoteId: string | null = null;
  let draftPoint: Vec3 | null = null;
  let notePinEls: { note: AreaNote; el: HTMLButtonElement }[] = [];
  const draftPinEl = document.createElement("button");
  draftPinEl.type = "button";
  draftPinEl.className = "ld-note-pin ld-note-pin-draft";
  draftPinEl.textContent = "+";
  draftPinEl.title = "Draft note";
  draftPinEl.style.display = "none";
  draftPinEl.addEventListener("click", (ev) => {
    ev.stopPropagation();
    callbacks.onClickDraft?.();
  });
  container.append(draftPinEl);

  let nearbyKey: string | undefined;
  const updateNearby = (): Nearby[] => {
    const { x, y, z } = camera.position;
    const nearby =
      mode === "walk" && !hidePins && callbacks.onNearby
        ? findNearby(
            [x, y, z],
            eyeHeight,
            area.stops.filter((stop) => showSecrets || stop.kind !== "secret"),
            notesList,
          )
        : [];
    const key = JSON.stringify(nearby);
    if (key !== nearbyKey) {
      nearbyKey = key;
      callbacks.onNearby?.(nearby);
    }
    return nearby;
  };

  let tourFrame: number | null = null;
  const notify = () => {
    callbacks.onStateChange?.({
      mode,
      lit: isLit,
      secrets: showSecrets,
      selectedStop,
      playing: tourFrame !== null,
      onFoot: onFoot !== null,
      progress: routePos / totalLen,
    });
  };

  const getEye = (): THREE.Vector3 => {
    if (captured) return v3(captured.position);
    if (offRouteStop) return v3(offRouteStop.at).add(new THREE.Vector3(0, eyeHeight, 0));
    return spotOnMain(routePos).add(new THREE.Vector3(0, eyeHeight, 0));
  };

  const getGaze = (eye: THREE.Vector3): THREE.Vector3 => {
    if (captured) return v3(captured.lookAt);
    if (offRouteStop) return v3(offRouteStop.look);
    let aim = spotOnMain(routePos + 4).add(new THREE.Vector3(0, eyeHeight - 0.2, 0));
    if (aim.distanceTo(eye) < 0.8 && area.stops[0]) aim = v3(area.stops[0].look);
    for (const entry of indexedStops) {
      if (entry.routeDist === null) continue;
      const w = Math.max(0, 1 - Math.abs(routePos - entry.routeDist) / 4);
      if (w > 0) aim.lerp(v3(entry.stop.look), w * w * (3 - 2 * w));
    }
    return aim;
  };

  const openedPieces = (): Set<string> => {
    if (onFoot) return onFoot.opened;
    if (inspectedDoors) return inspectedDoors;
    if (offRouteStop) return openAtStop(area, offRouteStop);
    const open = new Set(mainRoute?.opened);
    for (const inter of area.interactives) {
      if (inter.atStop) {
        const stopEntry = indexedStops.find((s) => s.stop.id === inter.atStop);
        if (
          stopEntry?.routeDist !== null &&
          stopEntry &&
          !offRouteStop &&
          routePos >= stopEntry.routeDist - 0.1
        ) {
          rules.use(inter, open);
        }
      }
    }
    return open;
  };

  const getRailLook = () => {
    const eye = getEye();
    const dir = getGaze(eye).sub(eye).normalize();
    const basePitch = Math.asin(Math.max(-1, Math.min(1, dir.y)));
    return {
      eye,
      yaw: Math.atan2(dir.x, dir.z) + lookYaw,
      pitch: clampWalkPitch(basePitch + lookPitch),
      basePitch,
    };
  };

  const detachWalk = () => {
    if (walkFreePos) return;
    const rail = getRailLook();
    captured = null;
    walkFreePos = rail.eye.clone();
    freeYaw = rail.yaw;
    freePitch = rail.pitch;
  };

  const updateNearestStop = () => {
    let nearest = 0;
    indexedStops.forEach((entry, idx) => {
      if (
        entry.routeDist !== null &&
        entry.routeDist <= routePos + 0.5 &&
        entry.routeDist >= (indexedStops[nearest]?.routeDist ?? 0)
      )
        nearest = idx;
    });
    selectedStop = nearest;
  };

  const peerGroup = new THREE.Group();
  scene.add(peerGroup);
  const pingGroup = new THREE.Group();
  scene.add(pingGroup);

  type ActivePing = {
    group: THREE.Group;
    ring: THREE.Mesh;
    ringMat: THREE.MeshBasicMaterial;
    dotMat: THREE.MeshBasicMaterial;
    beamMat: THREE.MeshBasicMaterial;
    point: THREE.Vector3;
    el: HTMLDivElement;
    startedAt: number;
  };
  const activePings: ActivePing[] = [];

  let lastDraw = 0;
  const draw = () => {
    const w = container.clientWidth;
    const h = container.clientHeight;
    if (!w || !h) return;

    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    renderer.getSize(rendererSize);
    if (
      rendererSize.x !== w ||
      rendererSize.y !== h ||
      renderer.getPixelRatio() !== dpr ||
      renderer.domElement.clientWidth !== w ||
      renderer.domElement.clientHeight !== h
    ) {
      // Sync logical size before pixel ratio so a reused canvas doesn't multiply its old buffer by dpr.
      renderer.setSize(w, h);
      renderer.setPixelRatio(dpr);
    }
    camera.aspect = w / h;
    const eyeMode = mode === "walk";

    const opened = openedPieces();
    updateSwitches(opened);
    const now = performance.now();
    if (tourFrame !== null) moving.step(opened, (now - lastDraw) / 1000);
    else if (!onFoot) moving.step(opened);
    lastDraw = now;
    for (const st of statefulObjects) {
      // The closed piece travels, and the open one takes over once it is there.
      const travels = moving.isMoving(st.pieceId);
      if (st.state === "closed") moving.place(st.pieceId, st.obj);
      st.obj.visible = (st.state === "open") === (opened.has(st.pieceId) && !travels);
    }
    for (const { id, obj } of liftObjects) moving.place(id, obj);

    for (const obj of nearObjects)
      obj.visible = eyeMode || (!!highlighted && obj.children[0].userData.pieceId === highlighted);
    for (const rl of routeLines) {
      rl.line.visible = !eyeMode && (rl.kind === "main" || showSecrets);
    }
    for (const xr of xrayObjects) xr.visible = showSecrets && !eyeMode;

    if (eyeMode) {
      camera.near = 0.1;
      camera.fov = w < h ? 86 : 70;
      let eye: THREE.Vector3;
      let y: number;
      let p: number;
      if (walkFreePos) {
        eye = walkFreePos;
        y = freeYaw;
        p = freePitch;
      } else {
        const rail = getRailLook();
        eye = rail.eye;
        y = rail.yaw;
        p = rail.pitch;
      }
      camera.position.copy(eye);
      camera.lookAt(
        eye.x + Math.sin(y) * Math.cos(p),
        eye.y + Math.sin(p),
        eye.z + Math.cos(y) * Math.cos(p),
      );
    } else {
      camera.fov = 38;
      const d = dist * Math.max(1.23, (1.32 * h) / w);
      camera.near = Math.max(0.25, Math.min(1, d * 0.01));
      camera.position.set(
        targetVec.x + Math.sin(yaw) * Math.cos(pitch) * d,
        targetVec.y + Math.sin(pitch) * d,
        targetVec.z + Math.cos(yaw) * Math.cos(pitch) * d,
      );
      camera.lookAt(targetVec);
    }

    camera.updateProjectionMatrix();
    for (const marker of peerGroup.children) {
      // Hide peer markers near our own lens (e.g. shared start pose or follow mode) so they don't fill the screen.
      marker.visible = marker.position.distanceToSquared(camera.position) > 2.25;
    }
    renderer.render(scene, camera);

    for (const { el, exit } of exitLabels) {
      const projected = v3(exit.at)
        .add(new THREE.Vector3(0, exit.height, 0))
        .project(camera);
      const visible =
        connections.visible &&
        projected.z > -1 &&
        projected.z < 1 &&
        Math.abs(projected.x) <= 1 &&
        Math.abs(projected.y) <= 1;
      el.style.display = visible ? "" : "none";
      if (visible) {
        const x = Math.max(0, Math.min(((projected.x + 1) / 2) * w, w - el.offsetWidth - 18));
        const y = Math.max(12, Math.min(((1 - projected.y) / 2) * h, h - el.offsetHeight + 6));
        el.style.transform = `translate(${x}px, ${y}px)`;
      }
    }

    const nearbyStops = new Set(
      updateNearby().flatMap((item) => (item.kind === "stop" ? [item.id] : [])),
    );

    // Project stop pins (walking shows only the ones nearby)
    indexedStops.forEach((entry, idx) => {
      const projected = v3(entry.stop.at)
        .add(new THREE.Vector3(0, 1, 0))
        .project(camera);
      const visible =
        projected.z >= -1 &&
        projected.z < 1 &&
        (eyeMode
          ? nearbyStops.has(entry.stop.id)
          : !hidePins && (showSecrets || entry.stop.kind !== "secret"));
      const pin = pinEls[idx];
      pin.style.display = visible ? "" : "none";
      pin.classList.toggle("ld-pin-on", idx === selectedStop);
      if (visible) {
        pin.style.transform = `translate(${((projected.x + 1) / 2) * w}px, ${((1 - projected.y) / 2) * h}px)`;
      }
    });

    // Project interactive badges
    for (const { inter, el } of interactiveEls) {
      const projected = v3(inter.at)
        .add(new THREE.Vector3(0, 1.3, 0))
        .project(camera);
      const visible =
        !hidePins && !eyeMode && projected.z < 1 && (showSecrets || inter.tag !== "secret");
      el.style.display = visible ? "" : "none";
      if (visible) {
        el.style.transform = `translate(${((projected.x + 1) / 2) * w}px, ${((1 - projected.y) / 2) * h}px)`;
      }
    }

    // Project note pins (shown in both above and walk modes, always at their 3D point)
    for (const { note, el } of notePinEls) {
      const projected = v3(note.point).project(camera);
      const visible = !hidePins && projected.z >= -1 && projected.z < 1;
      el.style.display = visible ? "" : "none";
      el.classList.toggle("ld-note-pin-on", note.id === selectedNoteId);
      if (visible) {
        el.style.transform = `translate(${((projected.x + 1) / 2) * w}px, ${((1 - projected.y) / 2) * h}px)`;
      }
    }

    // Project draft pin
    if (draftPoint) {
      const projected = v3(draftPoint).project(camera);
      const visible = projected.z >= -1 && projected.z < 1;
      draftPinEl.style.display = visible ? "" : "none";
      if (visible) {
        draftPinEl.style.transform = `translate(${((projected.x + 1) / 2) * w}px, ${((1 - projected.y) / 2) * h}px)`;
      }
    } else {
      draftPinEl.style.display = "none";
    }

    // Project active multiplayer ping labels
    for (const ping of activePings) {
      const projected = ping.point
        .clone()
        .add(new THREE.Vector3(0, 0.7, 0))
        .project(camera);
      const visible = projected.z >= -1 && projected.z < 1;
      ping.el.style.display = visible ? "" : "none";
      if (visible) {
        ping.el.style.transform = `translate(-50%, 0) translate(${((projected.x + 1) / 2) * w}px, ${((1 - projected.y) / 2) * h}px)`;
      }
    }
  };

  const repaint = () => {
    const bg = readCssColor("var(--background, #dfe1dc)", container);
    const ink = readCssColor("var(--foreground, #1b2226)", container);
    const wayColor = readCssColor(slotFill("accent"), container);
    const secretColor = readCssColor(slotFill("secret"), container);
    const dark = bg.r * 0.299 + bg.g * 0.587 + bg.b * 0.114 < 0.35;

    scene.background = isLit ? new THREE.Color("#253344") : bg;
    scene.fog = isLit
      ? new THREE.Fog(
          "#36495f",
          mode === "above" ? dist : 6,
          mode === "above" ? dist + radius * 4 : Math.max(45, radius * 1.9),
        )
      : null;

    inkLine.color = isLit ? new THREE.Color("#0c1013") : ink;
    inkLine.opacity = isLit ? 0.16 : dark ? 0.52 : 0.7;
    for (const emitter of emitters) emitter.visible = isLit;
    secretLine.color = secretColor;
    for (const rl of routeLines) {
      (rl.line.material as THREE.LineDashedMaterial).color =
        rl.kind === "main" ? wayColor : secretColor;
    }

    const shadeTarget = new THREE.Color(dark ? "#080b12" : "#33424a");
    const paper = dark ? bg.clone().lerp(new THREE.Color("#a2b3cb"), 0.19) : bg;
    const highlightTarget = new THREE.Color("#ffffff");
    for (const s of shapes) {
      s.mesh.material = isLit ? s.litMat : s.plainMat;
      const colorAttr = s.mesh.geometry.attributes.color;
      const normAttr = s.mesh.geometry.attributes.normal;
      for (let i = 0; i < colorAttr.count; i++) {
        const shade =
          (normAttr.getY(i) > 0.5 ? 0 : Math.abs(normAttr.getX(i)) > 0.5 ? 0.13 : 0.24) +
          (normAttr.getY(i) < -0.5 ? 0.12 : 0) +
          (MATERIAL_TINT[s.materialKey] ?? 0) * 0.8 +
          (s.materialKey === "floor" ? 0.09 : 0);
        const c = paper
          .clone()
          .lerp(shadeTarget, Math.max(0, Math.min(1, shade * (dark ? 2.6 : 1.4))));
        if (shade <= 0) c.lerp(highlightTarget, dark ? 0.09 : 0.5);
        colorAttr.setXYZ(i, c.r, c.g, c.b);
      }
      colorAttr.needsUpdate = true;
    }

    scene.traverse((o) => {
      if ((o as THREE.Light).isLight) o.visible = isLit;
    });
    draw();
  };

  const pauseTour = () => {
    if (tourFrame === null) return;
    cancelAnimationFrame(tourFrame);
    tourFrame = null;
    notify();
  };

  const trail = new THREE.Group();
  scene.add(trail);
  const clearTrail = () => {
    for (const mark of trail.children)
      if (mark instanceof THREE.Mesh) {
        mark.geometry.dispose();
        mark.material.dispose();
      }
    trail.clear();
  };

  const leaveFoot = () => {
    inspectedDoors = undefined;
    if (!onFoot) return;
    if (recording) {
      sampleWalk("Finish");
      callbacks.onWalk?.(recording.run);
      recording = undefined;
    }
    cancelAnimationFrame(onFoot.frame);
    clearTrail();
    onFoot = null;
    walkFreePos = null;
    footKeys.clear();
    footHint.remove();
    practiceHint.remove();
    crosshair.remove();
    if (document.pointerLockElement === container) document.exitPointerLock();
  };

  /** Stand somewhere, a step above it so the body never starts inside a stair. */
  const standAt = ([x, y, z]: Vec3): Walker => ({
    feet: [x, y + (onFoot?.player.maxStep ?? 0), z],
    rise: 0,
    grounded: false,
  });

  const footSolids = () => [
    ...activeBoxes(expanded, moving.settled(onFoot!.opened)).map((b) => b.bounds),
    ...play.platforms(),
  ];

  const inReach = () => {
    const { x, y, z } = walkFreePos!;
    const facing: Vec3 = [
      Math.sin(freeYaw) * Math.cos(freePitch),
      Math.sin(freePitch),
      Math.cos(freeYaw) * Math.cos(freePitch),
    ];
    const { body, opened } = onFoot!;
    return usableFrom(body.feet, [x, y, z], facing, play.usable(opened), footSolids());
  };

  const pullInReach = () => {
    const found = inReach();
    if (!onFoot || !found) return;
    const { inter } = found;
    if (inter.kind === "lift") practice.interrupt();
    footNote = play.use(inter, onFoot.opened);
    sampleWalk(inter.label, inter.kind === "lift", inter.id);
  };

  const lowest = Math.min(...expanded.boxes.map((b) => b.bounds[2]));
  const returnToStart = (note: string) => {
    if (!onFoot || !mainRoute) return;
    clearTrail();
    practice.interrupt();
    onFoot.body = standAt(mainRoute.points[0]);
    sampleWalk("Restart", true);
    footNote = note;
  };

  const captureMouse = () => {
    // Refused when the page is embedded or was just released. Dragging still looks around.
    void container.requestPointerLock()?.catch(() => {});
  };

  const walkFreely = (player: PlayerSpec, path?: Vec3[]) => {
    if (onFoot && !path) {
      setMode("walk");
      return;
    }
    pauseTour();
    const selected =
      inspectedDoors && walkFreePos && !path
        ? { eye: walkFreePos.clone(), yaw: freeYaw, pitch: freePitch, opened: inspectedDoors }
        : undefined;
    smoothCameraGoal = null;
    walkFreePos = null;
    captured = null;
    leaveFoot();
    const { eye, yaw: startYaw, pitch: startPitch } = selected ?? getRailLook();
    freeYaw = startYaw;
    freePitch = startPitch;
    onFoot = {
      player,
      opened: path ? new Set() : (selected?.opened ?? openedPieces()),
      body: { feet: [0, 0, 0], rise: 0, grounded: false },
      frame: 0,
    };
    onFoot.body = selected
      ? { feet: [eye.x, eye.y - eyeHeight, eye.z], rise: 0, grounded: false }
      : standAt([eye.x, eye.y - eyeHeight, eye.z]);
    walkFreePos = eye.clone();
    play = playSwitches(rules, moving, area.interactives, LIFT_PLATFORM);
    moving.step(onFoot.opened);
    footNote = "";
    if (path) {
      const [start, next] = path;
      onFoot.body = { feet: [...start], rise: 0, grounded: true };
      walkFreePos.set(start[0], start[1] + player.eyeHeight, start[2]);
      freeYaw = Math.atan2(next[0] - start[0], next[2] - start[2]);
      freePitch = -0.65;
      for (let i = 1; i < path.length; i++) {
        const a = v3(path[i - 1]),
          b = v3(path[i]);
        const mark = new THREE.Mesh(
          new THREE.BoxGeometry(Math.abs(a.x - b.x) + 0.09, 0.012, Math.abs(a.z - b.z) + 0.09),
          new THREE.MeshBasicMaterial({ color: 0xffad24, toneMapped: false }),
        );
        mark.position.copy(a.lerp(b, 0.5));
        mark.position.y += 0.03;
        trail.add(mark);
      }
    }
    practice = practiceWalk();
    if (callbacks.onWalk) {
      recording = recordWalk(performance.now());
      sampleWalk(path ? "Bypass test" : "Start");
    }
    container.append(footHint, practiceHint, crosshair);
    captureMouse();
    if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
    mode = "walk";
    repaint();
    notify();

    let previous = performance.now();
    const tick = (now: number) => {
      if (!onFoot || !walkFreePos) return;
      const seconds = (now - previous) / 1000;
      previous = now;
      const held = (...codes: string[]) => (codes.some((code) => footKeys.has(code)) ? 1 : 0);
      const forward = held("KeyW", "ArrowUp") - held("KeyS", "ArrowDown");
      const right = held("KeyD", "ArrowRight") - held("KeyA", "ArrowLeft");
      const [x, , z] = moveWalkPosition([0, 0, 0], freeYaw, 0, forward, right, 0, 1);
      const before = onFoot.body;
      onFoot.body = stepWalker(
        onFoot.body,
        { move: [x, z], jump: footKeys.has("Space"), climb: forward },
        footSolids(),
        expanded.ladders,
        player,
        seconds,
      );
      const landed = practice.step(before, onFoot.body);
      if (before.grounded && onFoot.body.rise > 0 && !onFoot.body.climbing) sampleWalk("Jump");
      else if (landed) sampleWalk("Landed · " + landed);
      else sampleWalk();
      const status = practice.status();
      if (practiceHint.textContent !== status) practiceHint.textContent = status;
      const played = play.step(onFoot.body.feet, onFoot.opened, seconds);
      onFoot.body.feet = played.feet;
      for (const inter of played.used) {
        footNote = inter.action;
        sampleWalk(inter.label, false, inter.id);
      }
      const { feet } = onFoot.body;
      if (feet[1] < lowest - 15) {
        sampleWalk("Fell out");
        returnToStart(
          `You fell out of the level near ${feet[0].toFixed(1)}, ${feet[2].toFixed(1)}. Back at the start.`,
        );
      }
      const [px, py, pz] = onFoot.body.feet;
      walkFreePos.set(px, py + player.eyeHeight, pz);
      draw();
      const found = inReach();
      footHint.textContent = found
        ? `E: ${found.inter.label}`
        : footNote ||
          (document.pointerLockElement === container ? "" : "Click to capture the mouse · ") +
            (trail.children.length
              ? "Follow the gold line · WASD move · Shift+R restart with doors closed · Esc leave"
              : "WASD move · Space jump · E use · N note there · F note here · R return · Shift+R reset doors · Esc leave");
      onFoot.frame = requestAnimationFrame(tick);
    };
    onFoot.frame = requestAnimationFrame(tick);
  };

  const selectStop = (idx: number, look?: Vec3) => {
    if (idx < 0 || idx >= indexedStops.length) return;
    pauseTour();
    leaveFoot();
    captured = null;
    selectedStop = idx;
    walkFreePos = null;
    lookYaw = 0;
    lookPitch = 0;
    const entry = indexedStops[idx];
    if (entry.routeDist !== null) {
      offRouteStop = null;
      routePos = entry.routeDist;
    } else {
      offRouteStop = entry.stop;
    }
    if (look) {
      const eye = getEye();
      const from = getGaze(eye).sub(eye);
      const to = v3(look).sub(eye);
      lookYaw = Math.atan2(to.x, to.z) - Math.atan2(from.x, from.z);
      lookPitch =
        Math.atan2(to.y, Math.hypot(to.x, to.z)) - Math.atan2(from.y, Math.hypot(from.x, from.z));
    }
    if (mode !== "walk") {
      mode = "walk";
      repaint();
    } else draw();
    notify();
  };

  const selectStopById = (id: string) => {
    const idx = indexedStops.findIndex((s) => s.stop.id === id);
    if (idx >= 0) selectStop(idx);
  };

  const setMode = (next: ViewerMode) => {
    pauseTour();
    const wasOnFoot = onFoot !== null || !!inspectedDoors;
    leaveFoot();
    if (mode === next && !wasOnFoot) return;
    mode = next;
    walkFreePos = null;
    lookYaw = 0;
    lookPitch = 0;
    repaint();
    notify();
  };

  const setLit = (next: boolean) => {
    if (isLit === next) return;
    isLit = next;
    repaint();
    notify();
  };

  const setSecrets = (next: boolean) => {
    if (showSecrets === next) return;
    showSecrets = next;
    draw();
    notify();
  };

  const moveToDistance = (metres: number) => {
    leaveFoot();
    captured = null;
    offRouteStop = null;
    walkFreePos = null;
    routePos = metres;
    lookYaw = 0;
    lookPitch = 0;
    updateNearestStop();
    if (mode !== "walk") {
      mode = "walk";
      repaint();
    } else {
      draw();
    }
    notify();
  };

  const setProgress = (t: number) => {
    pauseTour();
    moveToDistance(Math.max(0, Math.min(1, t)) * totalLen);
  };

  const toggleTour = (speed: number) => {
    if (tourFrame !== null) return pauseTour();
    if (!(speed > 0) || !Number.isFinite(speed)) return;
    const stops = indexedStops
      .flatMap((s) => (s.routeDist === null ? [] : [s.routeDist]))
      .sort((a, b) => a - b);
    const start = routePos >= totalLen - 0.01 ? 0 : routePos;
    let previous = performance.now() + (stops.some((s) => Math.abs(s - start) < 0.05) ? 1200 : 0);
    const tick = (now: number) => {
      if (now > previous) {
        const next = advanceTour(
          routePos,
          speed * Math.min(0.1, (now - previous) / 1000),
          totalLen,
          stops,
        );
        previous = now + (next.hold ? 1600 : 0);
        if (next.distance >= totalLen) tourFrame = null;
        moveToDistance(next.distance);
      }
      if (tourFrame !== null) tourFrame = requestAnimationFrame(tick);
    };
    tourFrame = requestAnimationFrame(tick);
    moveToDistance(start);
  };

  const setOrbit = (orbit: OrbitParams) => {
    if (orbit.yaw !== undefined) yaw = orbit.yaw;
    if (orbit.pitch !== undefined) pitch = orbit.pitch;
    if (orbit.dist !== undefined) dist = orbit.dist;
    if (orbit.target) targetVec = v3(orbit.target);
    draw();
  };

  const setConnections = (visible: boolean) => {
    connections.visible = visible;
    draw();
  };

  const focusExit = (id: string) => {
    const exit = area.exits?.find((item) => item.id === id);
    if (!exit) return;
    pauseTour();
    leaveFoot();
    captured = null;
    connections.visible = true;
    if (mode === "walk") {
      walkFreePos = v3(exit.at).add(
        new THREE.Vector3(-exit.out[0] * 2, eyeHeight, -exit.out[1] * 2),
      );
      freeYaw = Math.atan2(exit.out[0], exit.out[1]);
      freePitch = 0;
      draw();
    } else {
      setOrbit({
        target: [exit.at[0], exit.at[1] + exit.height / 2, exit.at[2]],
        dist: Math.max(3, exit.width * 2),
      });
    }
  };

  const resetOrbit = () => {
    setOrbit({
      yaw: area.overview?.yaw ?? 0.62,
      pitch: area.overview?.pitch ?? 0.62,
      dist: area.overview?.dist ?? radius * 3,
      target: area.overview ? area.overview.target : [center.x, center.y, center.z],
    });
  };

  const setHidePins = (hide: boolean) => {
    hidePins = hide;
    draw();
  };

  const setNotes = (nextNotes: AreaNote[], nextSelectedId: string | null) => {
    for (const { el } of notePinEls) el.remove();
    notesList = nextNotes;
    selectedNoteId = nextSelectedId;
    notePinEls = notesList.map((note, idx) => {
      const btn = document.createElement("button");
      btn.type = "button";
      const statusClass =
        note.status === "done"
          ? " ld-note-pin-done"
          : note.status === "question"
            ? " ld-note-pin-question"
            : "";
      btn.className = `ld-note-pin${statusClass}`;
      btn.textContent = `N${idx + 1}`;
      btn.title = note.text;
      btn.addEventListener("click", (ev) => {
        ev.stopPropagation();
        callbacks.onSelectNote?.(note.id);
      });
      container.append(btn);
      return { note, el: btn };
    });
    draw();
  };

  const setDraftPoint = (point: Vec3 | null) => {
    draftPoint = point;
    draw();
  };

  const getCurrentCamera = (): NoteCamera => {
    const position: Vec3 = [
      round(camera.position.x),
      round(camera.position.y),
      round(camera.position.z),
    ];
    if (mode === "above") {
      const target: Vec3 = [round(targetVec.x), round(targetVec.y), round(targetVec.z)];
      return {
        mode: "above",
        position,
        lookAt: target,
        orbit: {
          yaw: round(yaw, 3),
          pitch: round(pitch, 3),
          dist: round(dist),
          target,
        },
      };
    }
    const dir = new THREE.Vector3(0, 0, -1).applyQuaternion(camera.quaternion);
    const lookAt: Vec3 = [
      round(camera.position.x + dir.x * 8),
      round(camera.position.y + dir.y * 8),
      round(camera.position.z + dir.z * 8),
    ];
    return {
      mode: "walk",
      position,
      lookAt,
      walk: {
        progress: round(routePos / totalLen, 4),
        stopId: offRouteStop?.id,
        lookYaw: round(lookYaw, 3),
        lookPitch: round(lookPitch, 3),
        ...(walkFreePos
          ? {
              free: {
                position: [
                  round(walkFreePos.x),
                  round(walkFreePos.y),
                  round(walkFreePos.z),
                ] as Vec3,
                yaw: round(freeYaw, 3),
                pitch: round(freePitch, 3),
              },
            }
          : {}),
      },
    };
  };

  type PeerMarkerState = {
    group: THREE.Group;
    cone: THREE.Mesh;
    color: string;
    currentEye: THREE.Vector3;
    targetEye: THREE.Vector3;
    currentDir: THREE.Vector3;
    targetDir: THREE.Vector3;
  };
  type SmoothCameraGoal =
    | { mode: "above"; yaw: number; pitch: number; dist: number; target: THREE.Vector3 }
    | { mode: "walk"; eye: THREE.Vector3; lookAt: THREE.Vector3 };

  const UP = new THREE.Vector3(0, 1, 0);
  const peerMarkers = new Map<string, PeerMarkerState>();
  let smoothCameraGoal: SmoothCameraGoal | null = null;
  let smoothRaf: number | null = null;
  let lastSmoothTick = 0;

  const syncPeerTransform = (entry: PeerMarkerState) => {
    entry.group.position.copy(entry.currentEye);
    entry.cone.position.copy(entry.currentDir).multiplyScalar(0.45);
    entry.cone.quaternion.setFromUnitVectors(UP, entry.currentDir);
  };

  const disposePeerMarker = (entry: PeerMarkerState) => {
    peerGroup.remove(entry.group);
    entry.group.traverse((obj) => {
      if (obj instanceof THREE.Mesh) {
        obj.geometry.dispose();
        if (Array.isArray(obj.material)) obj.material.forEach((m) => m.dispose());
        else obj.material.dispose();
      }
    });
  };

  const PING_DURATION_MS = 3200;

  const disposePing = (ping: ActivePing) => {
    pingGroup.remove(ping.group);
    ping.el.remove();
    ping.group.traverse((obj) => {
      if (obj instanceof THREE.Mesh) {
        obj.geometry.dispose();
        if (Array.isArray(obj.material)) obj.material.forEach((m) => m.dispose());
        else obj.material.dispose();
      }
    });
  };

  const stepSmooth = (now: number) => {
    const dt = Math.min(0.1, Math.max(0.001, (now - lastSmoothTick) / 1000));
    lastSmoothTick = now;
    // Exponential damping gives smooth motion across 50-120ms network intervals without overshooting.
    const alpha = 1 - Math.exp(-14 * dt);
    let active = false;

    for (let i = activePings.length - 1; i >= 0; i--) {
      const ping = activePings[i];
      const t = (now - ping.startedAt) / PING_DURATION_MS;
      if (t >= 1) {
        disposePing(ping);
        activePings.splice(i, 1);
        continue;
      }
      const easeOut = 1 - (1 - t) * (1 - t);
      const scale = 0.5 + 3.2 * easeOut;
      ping.ring.scale.set(scale, scale, 1);
      ping.ringMat.opacity = Math.max(0, 0.9 * (1 - t * 1.1));
      const fade = t < 0.6 ? 1 : (1 - t) / 0.4;
      ping.dotMat.opacity = fade;
      ping.beamMat.opacity = 0.45 * fade;
      ping.el.style.opacity = String(fade);
      active = true;
    }

    for (const entry of peerMarkers.values()) {
      const eyeDistSq = entry.currentEye.distanceToSquared(entry.targetEye);
      const dirDistSq = entry.currentDir.distanceToSquared(entry.targetDir);
      if (eyeDistSq > 1e-5 || dirDistSq > 1e-5) {
        entry.currentEye.lerp(entry.targetEye, alpha);
        entry.currentDir.lerp(entry.targetDir, alpha);
        if (entry.currentDir.lengthSq() > 1e-6) entry.currentDir.normalize();
        else entry.currentDir.copy(entry.targetDir);
        syncPeerTransform(entry);
        active = true;
      } else if (eyeDistSq > 0 || dirDistSq > 0) {
        entry.currentEye.copy(entry.targetEye);
        entry.currentDir.copy(entry.targetDir);
        syncPeerTransform(entry);
      }
    }

    if (smoothCameraGoal) {
      if (smoothCameraGoal.mode === "above" && mode === "above") {
        const dy = Math.atan2(
          Math.sin(smoothCameraGoal.yaw - yaw),
          Math.cos(smoothCameraGoal.yaw - yaw),
        );
        const dp = smoothCameraGoal.pitch - pitch;
        const dd = smoothCameraGoal.dist - dist;
        const targetDistSq = targetVec.distanceToSquared(smoothCameraGoal.target);
        if (
          Math.abs(dy) > 1e-4 ||
          Math.abs(dp) > 1e-4 ||
          Math.abs(dd) > 1e-3 ||
          targetDistSq > 1e-4
        ) {
          yaw += dy * alpha;
          pitch += dp * alpha;
          dist += dd * alpha;
          targetVec.lerp(smoothCameraGoal.target, alpha);
          active = true;
        } else {
          yaw = smoothCameraGoal.yaw;
          pitch = smoothCameraGoal.pitch;
          dist = smoothCameraGoal.dist;
          targetVec.copy(smoothCameraGoal.target);
          smoothCameraGoal = null;
        }
      } else if (smoothCameraGoal.mode === "walk" && mode === "walk" && captured) {
        const curEye = v3(captured.position);
        const curLook = v3(captured.lookAt);
        const eyeDistSq = curEye.distanceToSquared(smoothCameraGoal.eye);
        const lookDistSq = curLook.distanceToSquared(smoothCameraGoal.lookAt);
        if (eyeDistSq > 1e-4 || lookDistSq > 1e-4) {
          curEye.lerp(smoothCameraGoal.eye, alpha);
          curLook.lerp(smoothCameraGoal.lookAt, alpha);
          captured = {
            mode: "walk",
            position: [curEye.x, curEye.y, curEye.z],
            lookAt: [curLook.x, curLook.y, curLook.z],
          };
          active = true;
        } else {
          captured = {
            mode: "walk",
            position: [smoothCameraGoal.eye.x, smoothCameraGoal.eye.y, smoothCameraGoal.eye.z],
            lookAt: [
              smoothCameraGoal.lookAt.x,
              smoothCameraGoal.lookAt.y,
              smoothCameraGoal.lookAt.z,
            ],
          };
          smoothCameraGoal = null;
        }
      } else {
        smoothCameraGoal = null;
      }
    }

    draw();
    if (active) {
      smoothRaf = requestAnimationFrame(stepSmooth);
    } else {
      smoothRaf = null;
    }
  };

  const ensureSmoothLoop = () => {
    if (smoothRaf === null) {
      lastSmoothTick = performance.now();
      smoothRaf = requestAnimationFrame(stepSmooth);
    }
  };

  const setPeers = (peers: PeerMarker[]) => {
    const nextIds = new Set(peers.map((p) => p.id));
    let changed = false;
    for (const [id, entry] of peerMarkers) {
      if (!nextIds.has(id)) {
        disposePeerMarker(entry);
        peerMarkers.delete(id);
        changed = true;
      }
    }
    let needsSmooth = false;
    for (const peer of peers) {
      const eye = v3(peer.eye);
      const dir = v3(peer.target).sub(eye);
      if (dir.lengthSq() > 1e-4) dir.normalize();
      else dir.set(0, 0, -1);

      const existing = peerMarkers.get(peer.id);
      if (existing && existing.color === peer.color) {
        existing.targetEye.copy(eye);
        existing.targetDir.copy(dir);
        needsSmooth = true;
        continue;
      }
      if (existing) {
        disposePeerMarker(existing);
        peerMarkers.delete(peer.id);
      }
      const group = new THREE.Group();
      const mat = new THREE.MeshBasicMaterial({ color: peer.color, toneMapped: false });
      const head = new THREE.Mesh(new THREE.SphereGeometry(0.24, 12, 8), mat);
      const cone = new THREE.Mesh(new THREE.ConeGeometry(0.18, 0.55, 8), mat.clone());
      group.add(head, cone);
      peerGroup.add(group);
      const entry: PeerMarkerState = {
        group,
        cone,
        color: peer.color,
        currentEye: eye.clone(),
        targetEye: eye.clone(),
        currentDir: dir.clone(),
        targetDir: dir.clone(),
      };
      syncPeerTransform(entry);
      peerMarkers.set(peer.id, entry);
      changed = true;
    }
    if (needsSmooth) ensureSmoothLoop();
    else if (changed) draw();
  };

  const addPing = (ping: PingMarker) => {
    const point = v3(ping.point);
    const group = new THREE.Group();
    group.position.copy(point);

    const ringMat = new THREE.MeshBasicMaterial({
      color: ping.color,
      side: THREE.DoubleSide,
      transparent: true,
      opacity: 0.9,
      depthTest: false,
      toneMapped: false,
    });
    const ring = new THREE.Mesh(new THREE.RingGeometry(0.3, 0.44, 32), ringMat);
    ring.rotation.x = -Math.PI / 2;
    ring.position.y = 0.04;
    ring.renderOrder = 95;

    const dotMat = new THREE.MeshBasicMaterial({
      color: ping.color,
      transparent: true,
      opacity: 1,
      depthTest: false,
      toneMapped: false,
    });
    const dot = new THREE.Mesh(new THREE.SphereGeometry(0.14, 12, 8), dotMat);
    dot.renderOrder = 96;

    const beamMat = new THREE.MeshBasicMaterial({
      color: ping.color,
      transparent: true,
      opacity: 0.45,
      depthTest: false,
      toneMapped: false,
    });
    const beam = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.03, 2.2, 8), beamMat);
    beam.position.y = 1.1;
    beam.renderOrder = 94;

    group.add(ring, dot, beam);
    pingGroup.add(group);

    const el = document.createElement("div");
    el.className = "ld-ping-pin";
    el.style.setProperty("--ping-color", ping.color);
    el.textContent = ping.author;
    container.append(el);

    activePings.push({
      group,
      ring,
      ringMat,
      dotMat,
      beamMat,
      point,
      el,
      startedAt: performance.now(),
    });
    draw();
    ensureSmoothLoop();
  };

  const applyCamera = (cam: NoteCamera, options?: { smooth?: boolean }) => {
    pauseTour();
    leaveFoot();
    if (options?.smooth && mode === cam.mode) {
      if (cam.mode === "above") {
        let nextYaw: number;
        let nextPitch: number;
        let nextDist: number;
        let nextTarget: THREE.Vector3;
        if (cam.orbit) {
          nextYaw = cam.orbit.yaw;
          nextPitch = cam.orbit.pitch;
          nextDist = cam.orbit.dist;
          nextTarget = v3(cam.orbit.target);
        } else {
          nextTarget = v3(cam.lookAt);
          const offset = v3(cam.position).sub(nextTarget);
          nextDist = Math.max(MIN_ORBIT_DIST, Math.min(MAX_ORBIT_DIST, offset.length()));
          nextPitch = Math.max(
            0.02,
            Math.min(1.52, Math.asin(Math.max(-1, Math.min(1, offset.y / nextDist)))),
          );
          nextYaw = Math.atan2(offset.x, offset.z);
        }
        smoothCameraGoal = {
          mode: "above",
          yaw: nextYaw,
          pitch: nextPitch,
          dist: nextDist,
          target: nextTarget,
        };
        ensureSmoothLoop();
        return;
      }
      walkFreePos = null;
      if (!captured) {
        const cur = getCurrentCamera();
        captured = { mode: "walk", position: [...cur.position], lookAt: [...cur.lookAt] };
      }
      smoothCameraGoal = {
        mode: "walk",
        eye: v3(cam.position),
        lookAt: v3(cam.lookAt),
      };
      ensureSmoothLoop();
      return;
    }
    smoothCameraGoal = null;
    mode = cam.mode;
    walkFreePos = null;
    captured = cam.mode === "walk" ? cam : null;
    if (cam.mode === "above") {
      if (cam.orbit) {
        yaw = cam.orbit.yaw;
        pitch = cam.orbit.pitch;
        dist = cam.orbit.dist;
        targetVec = v3(cam.orbit.target);
      } else {
        targetVec = v3(cam.lookAt);
        const offset = v3(cam.position).sub(targetVec);
        dist = Math.max(MIN_ORBIT_DIST, Math.min(MAX_ORBIT_DIST, offset.length()));
        pitch = Math.max(
          0.02,
          Math.min(1.52, Math.asin(Math.max(-1, Math.min(1, offset.y / dist)))),
        );
        yaw = Math.atan2(offset.x, offset.z);
      }
    } else if (cam.walk) {
      routePos = Math.max(0, Math.min(1, cam.walk.progress)) * totalLen;
      if (cam.walk.stopId) {
        const entry = indexedStops.find((s) => s.stop.id === cam.walk?.stopId);
        offRouteStop = entry?.stop ?? null;
      } else {
        offRouteStop = null;
      }
      if (cam.walk.free) {
        captured = null;
        walkFreePos = v3(cam.walk.free.position);
        freeYaw = cam.walk.free.yaw;
        freePitch = clampWalkPitch(cam.walk.free.pitch);
        lookYaw = cam.walk.lookYaw;
        lookPitch = cam.walk.lookPitch;
      } else {
        // Reuse the recorded world pose even when another draft reroutes this stretch.
        lookYaw = 0;
        lookPitch = 0;
      }
    }
    repaint();
    notify();
  };

  const selection = new THREE.Box3();
  const outline = new THREE.Box3Helper(selection, 0xffaf24);
  outline.visible = false;
  outline.renderOrder = 100;
  const outlineMaterial = outline.material as THREE.LineBasicMaterial;
  outlineMaterial.depthTest = false;
  outlineMaterial.toneMapped = false;
  if (callbacks.onPiece) scene.add(outline);

  function highlight(id?: string) {
    highlighted = id;
    selection.makeEmpty();
    if (id) {
      scene.traverse((obj) => {
        if (
          obj.userData.pieceId === id &&
          (obj.parent?.visible || nearObjects.includes(obj.parent!))
        )
          selection.expandByObject(obj);
      });
    }
    outline.visible = !selection.isEmpty();
    if (outline.visible) selection.expandByScalar(0.05);
    draw();
  }

  const visibleMeshes = () =>
    shapes.filter((s) => s.group.visible && s.mesh.visible).map((s) => s.mesh);
  const pieceOf = (obj: THREE.Object3D): string | undefined =>
    typeof obj.userData.pieceId === "string" ? obj.userData.pieceId : undefined;

  const captureSpot = (at: THREE.Vector3, pieceId?: string) => {
    renderer.render(scene, camera);
    callbacks.onPickSpot?.({
      point: [round(at.x), round(at.y), round(at.z)],
      pieceId,
      camera: getCurrentCamera(),
      beforeImage: renderer.domElement.toDataURL("image/png"),
    });
  };

  /** A note 1 m ahead of the eye, or on whatever stands closer than that. */
  const noteAhead = () => {
    const ahead = camera.getWorldDirection(new THREE.Vector3());
    raycaster.set(camera.position, ahead);
    const [hit] = raycaster.intersectObjects(visibleMeshes(), false);
    if (hit?.distance < 1) captureSpot(hit.point, pieceOf(hit.object));
    else captureSpot(camera.position.clone().add(ahead));
  };

  const pickSpot = (clientX: number, clientY: number, altKey = false) => {
    if (!callbacks.onPickSpot && !callbacks.onPiece && !callbacks.onPing) return;
    const rect = renderer.domElement.getBoundingClientRect();
    if (!rect.width || !rect.height) return;
    const ndcX = ((clientX - rect.left) / rect.width) * 2 - 1;
    const ndcY = -((clientY - rect.top) / rect.height) * 2 + 1;
    raycaster.setFromCamera(new THREE.Vector2(ndcX, ndcY), camera);
    const targets: THREE.Object3D[] = visibleMeshes();
    if (callbacks.onPiece) {
      raycaster.params.Line.threshold = 0.16;
      for (const obj of scene.children) if (obj.visible && obj.userData.pieceId) targets.push(obj);
    }
    const hits = raycaster.intersectObjects(targets, false);
    if (hits.length === 0) return;

    const hit = hits[0];
    const point: Vec3 = [round(hit.point.x), round(hit.point.y), round(hit.point.z)];
    const pieceId = pieceOf(hit.object);
    if (callbacks.onPiece) {
      callbacks.onPiece(pieceId, point, hit.object.userData.bounds);
      return;
    }
    if (callbacks.onPing?.(point, altKey)) return;
    captureSpot(hit.point, pieceId);
  };

  // Pointer, wheel & keyboard interactions
  let dragMode: "orbit" | "pan" | "look" = "orbit";
  const onContextMenu = (e: MouseEvent) => e.preventDefault();

  const onPointerDown = (e: PointerEvent) => {
    if (document.pointerLockElement === container) return;
    pauseTour();
    smoothCameraGoal = null;
    if ((e.target as HTMLElement).closest(".ld-pin, .ld-note-pin")) return;
    activePointers.add(e.pointerId);
    if (activePointers.size > 1) {
      drag = null;
      tapStart = null;
      return;
    }
    if (mode === "walk") {
      dragMode = "look";
    } else if (e.button === 2 || e.button === 1 || (e.button === 0 && e.shiftKey)) {
      dragMode = "pan";
    } else {
      dragMode = "orbit";
    }
    drag = [e.clientX, e.clientY];
    tapStart = { moved: 0, button: e.button };
    container.setPointerCapture(e.pointerId);
  };
  const onPointerMove = (e: PointerEvent) => {
    if (!drag) return;
    const dx = e.clientX - drag[0];
    const dy = e.clientY - drag[1];
    drag = [e.clientX, e.clientY];
    if (tapStart) tapStart.moved += Math.hypot(dx, dy);
    if (dragMode === "look") {
      if (walkFreePos) {
        const next = lookWalkDelta(freeYaw, freePitch, dx, dy);
        freeYaw = next.yaw;
        freePitch = next.pitch;
      } else {
        const { basePitch } = getRailLook();
        const next = lookWalkDelta(lookYaw, basePitch + lookPitch, dx, dy);
        lookYaw = next.yaw;
        lookPitch = next.pitch - basePitch;
      }
    } else if (dragMode === "pan") {
      const next = panOrbitTarget(
        [targetVec.x, targetVec.y, targetVec.z],
        yaw,
        pitch,
        dist,
        dx,
        dy,
        container.clientHeight,
      );
      targetVec.set(next[0], next[1], next[2]);
    } else {
      yaw -= dx * 0.006;
      pitch = Math.max(0.02, Math.min(1.52, pitch + dy * 0.005));
    }
    draw();
  };
  const onPointerUp = (e: PointerEvent) => {
    activePointers.delete(e.pointerId);
    const wasTap =
      e.type === "pointerup" &&
      dragMode !== "pan" &&
      tapStart !== null &&
      tapStart.button <= 0 &&
      tapStart.moved <= 6 &&
      activePointers.size === 0;
    drag = null;
    tapStart = null;
    if (wasTap && onFoot) {
      captureMouse();
    } else if (wasTap) {
      pickSpot(e.clientX, e.clientY, e.altKey);
    }
  };
  const onWheel = (e: WheelEvent) => {
    e.preventDefault();
    if (onFoot) return;
    smoothCameraGoal = null;
    if (mode === "walk") {
      pauseTour();
      if (walkFreePos) {
        const step = (-e.deltaY / 100) * 1.2;
        const next = moveWalkPosition(
          [walkFreePos.x, walkFreePos.y, walkFreePos.z],
          freeYaw,
          freePitch,
          1,
          0,
          0,
          step,
        );
        walkFreePos.set(next[0], next[1], next[2]);
        draw();
      } else {
        captured = null;
        offRouteStop = null;
        routePos = scrubRoutePos(routePos, totalLen, e.deltaY);
        updateNearestStop();
        draw();
        notify();
      }
      return;
    }
    dist = zoomOrbitDist(dist, e.deltaY);
    draw();
  };

  const MOVE_KEYS = new Set(["KeyW", "KeyA", "KeyS", "KeyD", "KeyQ", "KeyE"]);
  const heldKeys = new Set<string>();
  let shiftHeld = false;
  let moveRaf: number | null = null;
  let lastTick = 0;

  const isTyping = (target: EventTarget | null) => {
    if (!(target instanceof HTMLElement)) return false;
    const tag = target.tagName;
    return (
      tag === "INPUT" ||
      tag === "TEXTAREA" ||
      tag === "SELECT" ||
      target.isContentEditable ||
      target.closest('[role="dialog"], [role="listbox"], [role="combobox"], [role="menu"]') !== null
    );
  };

  const stepMove = (now: number) => {
    if (heldKeys.size === 0) {
      moveRaf = null;
      return;
    }
    const dt = Math.min(0.1, (now - lastTick) / 1000);
    lastTick = now;
    const forward = (heldKeys.has("KeyW") ? 1 : 0) - (heldKeys.has("KeyS") ? 1 : 0);
    const right = (heldKeys.has("KeyD") ? 1 : 0) - (heldKeys.has("KeyA") ? 1 : 0);
    const up = (heldKeys.has("KeyE") ? 1 : 0) - (heldKeys.has("KeyQ") ? 1 : 0);
    if (forward !== 0 || right !== 0 || up !== 0) {
      if (mode === "walk") {
        detachWalk();
        if (walkFreePos) {
          const speed = DEFAULT_PLAYER.walkSpeed * (shiftHeld ? 2 : 1);
          const next = moveWalkPosition(
            [walkFreePos.x, walkFreePos.y, walkFreePos.z],
            freeYaw,
            freePitch,
            forward,
            right,
            up,
            speed * dt,
          );
          walkFreePos.set(next[0], next[1], next[2]);
          draw();
        }
      } else {
        const speed = Math.max(4, dist * 0.45);
        const next = moveOrbitTarget(
          [targetVec.x, targetVec.y, targetVec.z],
          yaw,
          forward,
          right,
          up,
          speed * dt,
        );
        targetVec.set(next[0], next[1], next[2]);
        draw();
      }
    }
    moveRaf = requestAnimationFrame(stepMove);
  };

  const onLockedMouse = (e: MouseEvent) => {
    if (!onFoot || document.pointerLockElement !== container) return;
    const next = lookWalkDelta(freeYaw, freePitch, e.movementX, e.movementY, 0.0025);
    freeYaw = next.yaw;
    freePitch = next.pitch;
  };

  // The browser handles Escape itself while the mouse is captured, so losing the capture is the signal.
  const onPointerLockChange = () => {
    const locked = document.pointerLockElement === container;
    if (locked && !onFoot) document.exitPointerLock();
    else if (!locked && onFoot && !releasedForNote) setMode("walk");
    releasedForNote = false;
  };

  const FOOT_KEYS = /^(Key[WASDERNFCV]|Arrow(Up|Down|Left|Right)|Space|Escape)$/;
  // Runs before the app's shortcuts, which use some of the same keys.
  const onFootKeyDown = (e: KeyboardEvent) => {
    if (!onFoot || e.ctrlKey || e.metaKey || e.altKey || isTyping(e.target)) return;
    if (!FOOT_KEYS.test(e.code)) return;
    e.preventDefault();
    e.stopImmediatePropagation();
    if (e.repeat) return;
    if (e.code === "Escape") setMode("walk");
    else if (e.code === "KeyE") pullInReach();
    else if (e.code === "KeyC") {
      practice.save(onFoot.body, freeYaw, freePitch, onFoot.opened);
      if (onFoot.body.grounded) sampleWalk("Checkpoint");
    } else if (e.code === "KeyV") {
      const saved = practice.retry(onFoot.opened);
      if (!saved) return;
      footKeys.clear();
      footNote = "";
      onFoot.body = saved.body;
      freeYaw = saved.yaw;
      freePitch = saved.pitch;
      moving.step(onFoot.opened);
      sampleWalk("Retry", true);
      const [x, y, z] = saved.body.feet;
      walkFreePos?.set(x, y + onFoot.player.eyeHeight, z);
    } else if (e.code === "KeyR") {
      if (e.shiftKey) {
        onFoot.opened.clear();
        moving.step(onFoot.opened);
      }
      returnToStart(
        e.shiftKey
          ? "Back at the start. All doors closed."
          : "Back at the start. Doors stay as you left them.",
      );
    } else if (e.code === "KeyN" || e.code === "KeyF") {
      footKeys.clear();
      releasedForNote = document.pointerLockElement === container;
      document.exitPointerLock();
      if (e.code === "KeyF") return noteAhead();
      const rect = container.getBoundingClientRect();
      pickSpot(rect.left + rect.width / 2, rect.top + rect.height / 2);
    } else {
      footKeys.add(e.code);
      footNote = "";
    }
  };

  const onKeyDown = (e: KeyboardEvent) => {
    shiftHeld = e.shiftKey;
    if (e.defaultPrevented || e.ctrlKey || e.metaKey || e.altKey || isTyping(e.target)) return;
    if (!MOVE_KEYS.has(e.code)) return;
    smoothCameraGoal = null;
    if (mode === "walk") pauseTour();
    if (!heldKeys.has(e.code)) {
      heldKeys.add(e.code);
      if (moveRaf === null) {
        lastTick = performance.now();
        moveRaf = requestAnimationFrame(stepMove);
      }
    }
  };
  const onKeyUp = (e: KeyboardEvent) => {
    shiftHeld = e.shiftKey;
    heldKeys.delete(e.code);
    footKeys.delete(e.code);
  };
  const onBlur = () => {
    pauseTour();
    shiftHeld = false;
    heldKeys.clear();
    footKeys.clear();
  };

  container.addEventListener("contextmenu", onContextMenu);
  container.addEventListener("pointerdown", onPointerDown);
  container.addEventListener("pointermove", onPointerMove);
  container.addEventListener("pointerup", onPointerUp);
  container.addEventListener("pointercancel", onPointerUp);
  container.addEventListener("wheel", onWheel, { passive: false });
  document.addEventListener("mousemove", onLockedMouse);
  document.addEventListener("pointerlockchange", onPointerLockChange);
  window.addEventListener("keydown", onFootKeyDown, { capture: true });
  window.addEventListener("keydown", onKeyDown);
  window.addEventListener("keyup", onKeyUp);
  window.addEventListener("blur", onBlur);

  const resizeObserver = new ResizeObserver(draw);
  resizeObserver.observe(container);

  const themeObserver = new MutationObserver(repaint);
  themeObserver.observe(document.documentElement, {
    attributes: true,
    attributeFilter: ["class", "data-theme", "style"],
  });
  const paletteHost = container.closest("[data-beat-palette]");
  if (paletteHost) {
    themeObserver.observe(paletteHost, {
      attributes: true,
      attributeFilter: ["style"],
    });
  }

  repaint();
  notify();

  const dispose = () => {
    recording = undefined;
    leaveFoot();
    if (tourFrame !== null) cancelAnimationFrame(tourFrame);
    if (moveRaf !== null) cancelAnimationFrame(moveRaf);
    if (smoothRaf !== null) cancelAnimationFrame(smoothRaf);
    container.removeEventListener("contextmenu", onContextMenu);
    container.removeEventListener("pointerdown", onPointerDown);
    container.removeEventListener("pointermove", onPointerMove);
    container.removeEventListener("pointerup", onPointerUp);
    container.removeEventListener("pointercancel", onPointerUp);
    container.removeEventListener("wheel", onWheel);
    document.removeEventListener("mousemove", onLockedMouse);
    document.removeEventListener("pointerlockchange", onPointerLockChange);
    window.removeEventListener("keydown", onFootKeyDown, { capture: true });
    window.removeEventListener("keydown", onKeyDown);
    window.removeEventListener("keyup", onKeyUp);
    window.removeEventListener("blur", onBlur);
    resizeObserver.disconnect();
    themeObserver.disconnect();
    for (const { el } of exitLabels) el.remove();
    for (const p of pinEls) p.remove();
    for (const { el } of interactiveEls) el.remove();
    for (const { el } of notePinEls) el.remove();
    for (const ping of activePings.splice(0)) disposePing(ping);
    draftPinEl.remove();
    outline.dispose();
    sun.shadow.dispose();
    scene.traverse((obj) => {
      if (obj instanceof THREE.Mesh || obj instanceof THREE.Line) {
        obj.geometry.dispose();
        obj.material.dispose();
      }
    });
    for (const shape of shapes) {
      shape.litMat.dispose();
      shape.plainMat.dispose();
    }
    renderer.dispose();
    renderer.domElement.remove();
  };

  return {
    setMode,
    setConnections,
    focusExit,
    setLit,
    setSecrets,
    setProgress,
    toggleTour,
    walkFreely,
    inspectWalk(frame) {
      pauseTour();
      leaveFoot();
      smoothCameraGoal = null;
      captured = null;
      mode = "walk";
      inspectedDoors = new Set(frame.opened);
      walkFreePos = v3(frame.feet);
      walkFreePos.y += eyeHeight;
      freeYaw = frame.yaw;
      freePitch = frame.pitch;
      repaint();
      notify();
    },
    getCurrentCamera,
    highlight,
    selectStop,
    selectStopById,
    setOrbit,
    resetOrbit,
    setHidePins,
    setNotes,
    setDraftPoint,
    setPeers,
    addPing,
    applyCamera,
    repaint,
    dispose,
  };
}
