import { usableSwitches } from "./routeState.ts";
import { gateBypasses } from "./gates.ts";
import { expandArea, toUnrealCoords } from "./expand.ts";
import {
  DEFAULT_PLAYER,
  type Area,
  type Bounds,
  type ExpandedLadder,
  type Material,
  type PlayerSpec,
  type StairsPiece,
  type Vec3,
} from "./types.ts";

type UnrealShape = "cube" | "cone";

interface UnrealClassBinding {
  class: string;
  /** Optional UPROPERTY overrides; string values starting with "$" resolve against the item's fields. */
  properties?: Record<string, string | number | boolean | number[]>;
}

type UnrealClassEntry = string | UnrealClassBinding;

type UnrealClassKind =
  | "lift"
  | "door"
  | "drawbridge"
  | "lever"
  | "trigger"
  | "ladder"
  | "stairs"
  | "gameMode";

export type UnrealClassMap = Partial<Record<UnrealClassKind, UnrealClassEntry | null>>;

export const DEFAULT_UNREAL_CLASSES: Partial<Record<UnrealClassKind, UnrealClassBinding>> = {
  lift: { class: "/Script/LevelDesignRuntime.LevelDesignLift" },
  door: { class: "/Script/LevelDesignRuntime.LevelDesignDoor" },
  drawbridge: { class: "/Script/LevelDesignRuntime.LevelDesignDoor" },
  lever: { class: "/Script/LevelDesignRuntime.LevelDesignSwitch" },
  trigger: { class: "/Script/LevelDesignRuntime.LevelDesignSwitch" },
  ladder: { class: "/Script/LevelDesignRuntime.LevelDesignLadder" },
  gameMode: { class: "/Script/LevelDesignRuntime.LevelDesignGameMode" },
};

interface UnrealActor {
  pieceId: string;
  label: string;
  folder: string;
  shape: UnrealShape;
  /** Center position in Unreal world centimetres (X, Y, Z-up). */
  center: Vec3;
  /** Full extents in Unreal centimetres (strictly positive). */
  size: Vec3;
  material: Material;
}

interface UnrealDoor {
  pieceId: string;
  label: string;
  folder: string;
  kind: "door" | "drawbridge";
  mode: "hinge" | "slide";
  closedCenter: Vec3;
  closedSize: Vec3;
  openCenter: Vec3;
  openSize: Vec3;
  hingePivot?: Vec3;
  hingeAxis?: Vec3;
  hingeAngleDeg?: number;
  widthCm: number;
  heightCm: number;
  thicknessCm: number;
  material: Material;
}

interface UnrealLift {
  id: string;
  label: string;
  folder: string;
  start: Vec3;
  end: Vec3;
  travelOffset: Vec3;
  platformSize: Vec3;
  platformWidthCm: number;
  platformDepthCm: number;
  travelSpeedCmS: number;
  material: Material;
}

interface UnrealSwitch {
  id: string;
  label: string;
  promptLabel: string;
  folder: string;
  kind: "lever" | "trigger";
  at: Vec3;
  opens?: string;
  material: Material;
}

interface UnrealLadder {
  pieceId: string;
  label: string;
  folder: string;
  at: Vec3;
  yaw: number;
  heightCm: number;
  widthCm: number;
  material: Material;
}

interface UnrealParametricStairs {
  pieceId: string;
  label: string;
  folder: string;
  at: Vec3;
  yaw: number;
  steps: number;
  riserCm: number;
  treadCm: number;
  widthCm: number;
  material: Material;
}

interface UnrealLight {
  id: string;
  label: string;
  folder: string;
  at: Vec3;
  color: string;
  rangeCm: number;
}

interface UnrealPlayerStart {
  label: string;
  folder: string;
  at: Vec3;
  yaw: number;
}

interface UnrealManifest {
  version: 2;
  areaId: string;
  title: string;
  brief: string;
  classes: Partial<Record<UnrealClassKind, UnrealClassBinding>>;
  playerStart: UnrealPlayerStart;
  actors: UnrealActor[];
  doors: UnrealDoor[];
  lifts: UnrealLift[];
  switches: UnrealSwitch[];
  ladders: UnrealLadder[];
  stairs: UnrealParametricStairs[];
  lights: UnrealLight[];
  entryExit?: string;
  exits?: {
    id: string;
    at: Vec3;
    yaw: number;
    widthCm: number;
    heightCm: number;
    to?: string;
    note?: string;
  }[];
}

const PLAYER_START_Z_OFFSET_CM = 96;
const DEFAULT_LIFT_PLATFORM_SIZE_CM: Vec3 = [320, 320, 40];
const DEFAULT_LIFT_SPEED_CM_S = 350;

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

function roundVec(v: Vec3): Vec3 {
  return [round2(v[0]), round2(v[1]), round2(v[2])];
}

function boundsToUnreal(bounds: Bounds): { min: Vec3; max: Vec3; center: Vec3; size: Vec3 } {
  const min = roundVec(toUnrealCoords([bounds[0], bounds[2], bounds[4]]));
  const max = roundVec(toUnrealCoords([bounds[1], bounds[3], bounds[5]]));
  return {
    min,
    max,
    center: [
      round2((min[0] + max[0]) / 2),
      round2((min[1] + max[1]) / 2),
      round2((min[2] + max[2]) / 2),
    ],
    size: [round2(max[0] - min[0]), round2(max[1] - min[1]), round2(max[2] - min[2])],
  };
}

function resolveClassMap(
  overrides?: UnrealClassMap,
): Partial<Record<UnrealClassKind, UnrealClassBinding>> {
  const out: Partial<Record<UnrealClassKind, UnrealClassBinding>> = { ...DEFAULT_UNREAL_CLASSES };
  if (!overrides) return out;
  for (const [key, value] of Object.entries(overrides) as [
    UnrealClassKind,
    UnrealClassEntry | null | undefined,
  ][]) {
    if (value === null) {
      delete out[key];
    } else if (typeof value === "string") {
      out[key] = { class: value };
    } else if (value) {
      out[key] = value;
    }
  }
  return out;
}

function facingToYaw(facing: ExpandedLadder["facing"]): number {
  switch (facing) {
    case "east":
      return 0;
    case "south":
      return 90;
    case "west":
      return 180;
    case "north":
      return -90;
  }
}

function cross(a: Vec3, b: Vec3): Vec3 {
  return [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
}

function dot(a: Vec3, b: Vec3): number {
  return a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
}

/**
 * Detects whether a stateful box's closed -> open transition is a 90-degree rigid hinge
 * rotation (like a drawbridge) around a shared horizontal edge.
 */
function detectHinge(
  closed: { min: Vec3; max: Vec3; center: Vec3; size: Vec3 },
  open: { min: Vec3; max: Vec3; center: Vec3; size: Vec3 },
): { pivot: Vec3; axis: Vec3; angleDeg: number } | null {
  const eps = 1.5;
  for (const axisIdx of [0, 1] as const) {
    const otherIdx = axisIdx === 0 ? 1 : 0;
    if (
      Math.abs(closed.min[axisIdx] - open.min[axisIdx]) > eps ||
      Math.abs(closed.max[axisIdx] - open.max[axisIdx]) > eps
    ) {
      continue;
    }
    if (
      Math.abs(closed.size[otherIdx] - open.size[2]) > eps ||
      Math.abs(closed.size[2] - open.size[otherIdx]) > eps
    ) {
      continue;
    }

    // Find shared corner in (otherIdx, Z)
    const otherCandidates = [closed.min[otherIdx], closed.max[otherIdx]];
    const zCandidates = [closed.min[2], closed.max[2]];
    let sharedOther: number | null = null;
    let sharedZ: number | null = null;
    for (const oc of otherCandidates) {
      if (Math.abs(oc - open.min[otherIdx]) <= eps || Math.abs(oc - open.max[otherIdx]) <= eps) {
        sharedOther = oc;
        break;
      }
    }
    for (const zc of zCandidates) {
      if (Math.abs(zc - open.min[2]) <= eps || Math.abs(zc - open.max[2]) <= eps) {
        sharedZ = zc;
        break;
      }
    }
    if (sharedOther === null || sharedZ === null) continue;

    const pivot: Vec3 = [0, 0, round2(sharedZ)];
    pivot[axisIdx] = closed.center[axisIdx];
    pivot[otherIdx] = round2(sharedOther);

    const axis: Vec3 = axisIdx === 0 ? [1, 0, 0] : [0, 1, 0];
    const relClosed: Vec3 = [
      closed.center[0] - pivot[0],
      closed.center[1] - pivot[1],
      closed.center[2] - pivot[2],
    ];
    const relOpen: Vec3 = [
      open.center[0] - pivot[0],
      open.center[1] - pivot[1],
      open.center[2] - pivot[2],
    ];
    const dir = dot(cross(axis, relClosed), relOpen);
    return { pivot, axis, angleDeg: dir >= 0 ? 90 : -90 };
  }
  return null;
}

function buildParametricStairs(piece: StairsPiece, folder: string): UnrealParametricStairs {
  const dy = Math.abs(piece.to[1] - piece.from[1]);
  const steps = Math.max(1, Math.ceil(dy / (piece.riser ?? 0.4)));
  const low = piece.from[1] <= piece.to[1] ? piece.from : piece.to;
  const high = piece.from[1] <= piece.to[1] ? piece.to : piece.from;
  const lowUe = toUnrealCoords(low);
  const highUe = toUnrealCoords(high);
  const dx = highUe[0] - lowUe[0];
  const dyUe = highUe[1] - lowUe[1];
  const runCm = Math.hypot(dx, dyUe);
  const yaw = runCm > 1e-4 ? round2((Math.atan2(dyUe, dx) * 180) / Math.PI) : 0;

  return {
    pieceId: piece.id,
    label: piece.id,
    folder,
    at: roundVec(lowUe),
    yaw,
    steps,
    riserCm: round2((dy / steps) * 100),
    treadCm: round2(runCm / steps),
    widthCm: round2(piece.width * 100),
    material: piece.material ?? "step",
  };
}

function resolvePlayerStart(area: Area): UnrealPlayerStart {
  const mainRoute = area.routes.find((r) => r.kind === "main") ?? area.routes[0];
  let from: Vec3 = [0, 0, 0];
  let toward: Vec3 = [1, 0, 0];

  if (mainRoute && mainRoute.points.length >= 2) {
    from = mainRoute.points[0];
    toward = mainRoute.points[1];
  } else if (mainRoute && mainRoute.points.length === 1) {
    from = mainRoute.points[0];
    toward = [from[0] + 1, from[1], from[2]];
  } else if (area.stops.length > 0) {
    from = area.stops[0].at;
    toward = area.stops[0].look;
  }

  const startUe = toUnrealCoords(from);
  const towardUe = toUnrealCoords(toward);
  const dx = towardUe[0] - startUe[0];
  const dy = towardUe[1] - startUe[1];
  const yaw = Math.hypot(dx, dy) > 1e-4 ? round2((Math.atan2(dy, dx) * 180) / Math.PI) : 0;

  return {
    label: `${area.id}_start`,
    folder: area.id,
    at: [round2(startUe[0]), round2(startUe[1]), round2(startUe[2] + PLAYER_START_Z_OFFSET_CM)],
    yaw,
  };
}

export function buildUnrealManifest(
  area: Area,
  options?: { classMap?: UnrealClassMap },
): UnrealManifest {
  const classes = resolveClassMap(options?.classMap);
  const useParametricStairs = Boolean(classes.stairs);
  const expanded = expandArea(area);

  const stairsIds = new Set(
    useParametricStairs ? area.pieces.filter((p) => p.type === "stairs").map((p) => p.id) : [],
  );

  // Stateful boxes (doors/drawbridges) are emitted into manifest.doors, not static actors
  const staticBoxes = expanded.boxes.filter((b) => !b.state && !stairsIds.has(b.pieceId));

  const counts = new Map<string, number>();
  for (const b of staticBoxes) counts.set(b.pieceId, (counts.get(b.pieceId) ?? 0) + 1);
  for (const p of expanded.props) counts.set(p.pieceId, (counts.get(p.pieceId) ?? 0) + 1);

  const seen = new Map<string, number>();
  const makeLabelAndFolder = (pieceId: string): { label: string; folder: string } => {
    const total = counts.get(pieceId) ?? 1;
    if (total === 1) {
      return { label: pieceId, folder: `${area.id}/pieces` };
    }
    const idx = (seen.get(pieceId) ?? 0) + 1;
    seen.set(pieceId, idx);
    return {
      label: `${pieceId}_${String(idx).padStart(2, "0")}`,
      folder: `${area.id}/pieces/${pieceId}`,
    };
  };

  const actors: UnrealActor[] = [];
  for (const box of staticBoxes) {
    const { center, size } = boundsToUnreal(box.bounds);
    const { label, folder } = makeLabelAndFolder(box.pieceId);
    actors.push({
      pieceId: box.pieceId,
      label,
      folder,
      shape: "cube",
      center,
      size,
      material: box.material,
    });
  }

  for (const prop of expanded.props) {
    const center = toUnrealCoords(prop.at);
    const { label, folder } = makeLabelAndFolder(prop.pieceId);
    actors.push({
      pieceId: prop.pieceId,
      label,
      folder,
      shape: "cone",
      center: roundVec(center),
      size: [160, 160, 180],
      material: prop.material,
    });
  }

  const doors: UnrealDoor[] = [];
  for (const piece of area.pieces) {
    if (piece.type !== "box" || !piece.states) continue;
    const closed = boundsToUnreal(piece.states.closed);
    const open = boundsToUnreal(piece.states.open);
    const hinge = detectHinge(closed, open);
    const mode = hinge ? "hinge" : "slide";
    const kind = hinge ? "drawbridge" : "door";
    const sortedHoriz = [closed.size[0], closed.size[1]].toSorted((a, b) => a - b);

    doors.push({
      pieceId: piece.id,
      label: piece.id,
      folder: `${area.id}/interactives`,
      kind,
      mode,
      closedCenter: closed.center,
      closedSize: closed.size,
      openCenter: open.center,
      openSize: open.size,
      ...(hinge
        ? {
            hingePivot: hinge.pivot,
            hingeAxis: hinge.axis,
            hingeAngleDeg: hinge.angleDeg,
          }
        : {}),
      widthCm: sortedHoriz[1],
      heightCm: closed.size[2],
      thicknessCm: sortedHoriz[0],
      material: piece.material ?? "stone",
    });
  }

  const lifts: UnrealLift[] = [];
  const switches: UnrealSwitch[] = [];
  for (const inter of area.interactives) {
    if (inter.kind === "lift" && inter.to) {
      const start = roundVec(toUnrealCoords(inter.at));
      const end = roundVec(toUnrealCoords(inter.to));
      lifts.push({
        id: inter.id,
        label: inter.id,
        folder: `${area.id}/interactives`,
        start,
        end,
        travelOffset: roundVec([end[0] - start[0], end[1] - start[1], end[2] - start[2]]),
        platformSize: [...DEFAULT_LIFT_PLATFORM_SIZE_CM],
        platformWidthCm: DEFAULT_LIFT_PLATFORM_SIZE_CM[0],
        platformDepthCm: DEFAULT_LIFT_PLATFORM_SIZE_CM[1],
        travelSpeedCmS: DEFAULT_LIFT_SPEED_CM_S,
        material: "step",
      });
    } else if (inter.kind === "lever" || inter.kind === "trigger") {
      switches.push({
        id: inter.id,
        label: inter.id,
        promptLabel: inter.label,
        folder: `${area.id}/interactives`,
        kind: inter.kind,
        at: roundVec(toUnrealCoords(inter.at)),
        opens: inter.opens,
        material: inter.kind === "lever" ? "iron" : "secret",
      });
    }
  }

  const ladders: UnrealLadder[] = expanded.ladders.map((ladder) => ({
    pieceId: ladder.pieceId,
    label: ladder.pieceId,
    folder: `${area.id}/interactives`,
    at: roundVec(toUnrealCoords([ladder.at[0], ladder.y[0], ladder.at[1]])),
    yaw: facingToYaw(ladder.facing),
    heightCm: round2((ladder.y[1] - ladder.y[0]) * 100),
    widthCm: round2(ladder.width * 100),
    material: "wood",
  }));

  const stairs: UnrealParametricStairs[] = useParametricStairs
    ? area.pieces
        .filter((p): p is StairsPiece => p.type === "stairs")
        .map((p) => buildParametricStairs(p, `${area.id}/pieces`))
    : [];

  const lights: UnrealLight[] = area.lights.map((light) => {
    const at = toUnrealCoords(light.at);
    return {
      id: light.id,
      label: light.id,
      folder: `${area.id}/lights`,
      at: roundVec(at),
      color: light.color ?? "#ffaa55",
      rangeCm: round2((light.range ?? 12) * 100),
    };
  });

  return {
    version: 2,
    areaId: area.id,
    title: area.title,
    brief: area.brief,
    classes,
    playerStart: resolvePlayerStart(area),
    actors,
    doors,
    lifts,
    switches,
    ladders,
    stairs,
    lights,
    ...(area.entryExit ? { entryExit: area.entryExit } : {}),
    ...(area.exits
      ? {
          exits: area.exits.map(({ id, at, out, width, height, to, note }) => ({
            id,
            at: roundVec(toUnrealCoords(at)),
            yaw: round2((Math.atan2(out[1], out[0]) * 180) / Math.PI),
            widthCm: round2(width * 100),
            heightCm: round2(height * 100),
            to,
            note,
          })),
        }
      : {}),
  };
}

interface UnrealWalkPlayer {
  radiusCm: number;
  halfHeightCm: number;
  heightCm: number;
  maxStepCm: number;
  walkSpeedCmS: number;
  maxJumpDistCm: number;
  maxJumpHeightCm: number;
}

interface UnrealWalkSegment {
  from: Vec3;
  to: Vec3;
  kind: "walk" | "lift" | "ladder";
  interactiveId?: string;
}

interface UnrealWalkRoute {
  id: string;
  kind: "main" | "side";
  /** Doors already open when the walk starts. */
  opened: string[];
  /** Switches this walk may use. The rest stay untouched. */
  uses: string[];
  segments: UnrealWalkSegment[];
}

interface UnrealWalkInteractive {
  bypass?: Vec3[];
  secretGate?: boolean;
  id: string;
  kind: "lever" | "lift" | "trigger";
  at: Vec3;
  to?: Vec3;
  opens?: string;
}

interface UnrealWalkStairs {
  id: string;
  bottom: Vec3;
  top: Vec3;
  riserCm: number;
  steps: number;
}

interface UnrealWalkPlan {
  version: 1;
  areaId: string;
  title: string;
  player: UnrealWalkPlayer;
  playerStart: UnrealPlayerStart;
  routes: UnrealWalkRoute[];
  interactives: UnrealWalkInteractive[];
  stairs: UnrealWalkStairs[];
}

function dist3(a: Vec3, b: Vec3): number {
  return Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
}

function dist2XZ(a: Vec3, b: Vec3): number {
  return Math.hypot(a[0] - b[0], a[2] - b[2]);
}

export function buildWalkPlan(area: Area, playerOverrides?: Partial<PlayerSpec>): UnrealWalkPlan {
  const expanded = expandArea(area);
  const p: PlayerSpec = { ...DEFAULT_PLAYER, ...playerOverrides };

  const routes: UnrealWalkRoute[] = area.routes.map((route) => {
    const segments: UnrealWalkSegment[] = [];
    for (let i = 0; i < route.points.length - 1; i++) {
      const a = route.points[i];
      const b = route.points[i + 1];

      const lift = area.interactives.find((inter) => {
        if (inter.kind !== "lift" || !inter.to) return false;
        return (
          (dist3(a, inter.at) < 1.2 && dist3(b, inter.to) < 1.2) ||
          (dist3(a, inter.to) < 1.2 && dist3(b, inter.at) < 1.2)
        );
      });

      const ladder =
        !lift && Math.abs(a[1] - b[1]) >= 1.0
          ? expanded.ladders.find((lad) => {
              const la: Vec3 = [lad.at[0], a[1], lad.at[1]];
              const lb: Vec3 = [lad.at[0], b[1], lad.at[1]];
              const yLo = Math.min(a[1], b[1]);
              const yHi = Math.max(a[1], b[1]);
              return (
                dist2XZ(a, la) < 1.2 &&
                dist2XZ(b, lb) < 1.2 &&
                yLo >= lad.y[0] - 0.5 &&
                yHi <= lad.y[1] + 0.5
              );
            })
          : undefined;

      segments.push({
        from: roundVec(toUnrealCoords(a)),
        to: roundVec(toUnrealCoords(b)),
        kind: lift ? "lift" : ladder ? "ladder" : "walk",
        interactiveId: lift?.id ?? ladder?.pieceId,
      });
    }
    return {
      id: route.id,
      kind: route.kind,
      opened: route.opened ?? [],
      uses: usableSwitches(area, route).map((i) => i.id),
      segments,
    };
  });

  const bypasses = gateBypasses(area, expanded, p);
  const interactives: UnrealWalkInteractive[] = area.interactives.map((inter) => ({
    id: inter.id,
    secretGate: inter.opens ? bypasses.get(inter.opens)?.secret : undefined,
    bypass: inter.opens
      ? bypasses.get(inter.opens)?.path.map((point) => roundVec(toUnrealCoords(point)))
      : undefined,
    kind: inter.kind,
    at: roundVec(toUnrealCoords(inter.at)),
    to: inter.to ? roundVec(toUnrealCoords(inter.to)) : undefined,
    opens: inter.opens,
  }));

  const stairs: UnrealWalkStairs[] = [];
  for (const piece of area.pieces) {
    if (piece.type !== "stairs") continue;
    const dy = Math.abs(piece.to[1] - piece.from[1]);
    const steps = Math.max(1, Math.ceil(dy / (piece.riser ?? 0.4)));
    const low = piece.from[1] <= piece.to[1] ? piece.from : piece.to;
    const high = piece.from[1] <= piece.to[1] ? piece.to : piece.from;
    stairs.push({
      id: piece.id,
      bottom: roundVec(toUnrealCoords(low)),
      top: roundVec(toUnrealCoords(high)),
      riserCm: round2((dy / steps) * 100),
      steps,
    });
  }

  return {
    version: 1,
    areaId: area.id,
    title: area.title,
    player: {
      radiusCm: round2(p.radius * 100),
      halfHeightCm: round2((p.height * 100) / 2),
      heightCm: round2(p.height * 100),
      maxStepCm: round2(p.maxStep * 100),
      walkSpeedCmS: round2(p.walkSpeed * 100),
      maxJumpDistCm: round2(p.maxJumpDist * 100),
      maxJumpHeightCm: round2(p.maxJumpHeight * 100),
    },
    playerStart: resolvePlayerStart(area),
    routes,
    interactives,
    stairs,
  };
}
