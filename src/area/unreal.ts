import { expandArea, toUnrealCoords } from "./expand.ts";
import {
  DEFAULT_PLAYER,
  type Area,
  type Bounds,
  type ExpandedLadder,
  type Material,
  type PlayerSpec,
  type Vec3,
} from "./types.ts";

type UnrealShape = "cube" | "cone";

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
  version: 1;
  areaId: string;
  title: string;
  brief: string;
  playerStart: UnrealPlayerStart;
  actors: UnrealActor[];
  lights: UnrealLight[];
}

const PLAYER_START_Z_OFFSET_CM = 96;

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

function boundsToUnreal(bounds: Bounds): { center: Vec3; size: Vec3 } {
  const min = toUnrealCoords([bounds[0], bounds[2], bounds[4]]);
  const max = toUnrealCoords([bounds[1], bounds[3], bounds[5]]);
  return {
    center: [
      round2((min[0] + max[0]) / 2),
      round2((min[1] + max[1]) / 2),
      round2((min[2] + max[2]) / 2),
    ],
    size: [round2(max[0] - min[0]), round2(max[1] - min[1]), round2(max[2] - min[2])],
  };
}

function ladderToBounds(ladder: ExpandedLadder): Bounds {
  const halfW = ladder.width / 2;
  const halfD = 0.08;
  const [x, z] = ladder.at;
  if (ladder.facing === "east" || ladder.facing === "west") {
    return [x - halfD, x + halfD, ladder.y[0], ladder.y[1], z - halfW, z + halfW];
  }
  return [x - halfW, x + halfW, ladder.y[0], ladder.y[1], z - halfD, z + halfD];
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

export function buildUnrealManifest(area: Area): UnrealManifest {
  const expanded = expandArea(area);
  const initialBoxes = expanded.boxes.filter((b) => !b.state || b.state === "closed");

  const counts = new Map<string, number>();
  for (const b of initialBoxes) counts.set(b.pieceId, (counts.get(b.pieceId) ?? 0) + 1);
  for (const l of expanded.ladders) counts.set(l.pieceId, (counts.get(l.pieceId) ?? 0) + 1);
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

  for (const box of initialBoxes) {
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

  for (const ladder of expanded.ladders) {
    const { center, size } = boundsToUnreal(ladderToBounds(ladder));
    const { label, folder } = makeLabelAndFolder(ladder.pieceId);
    actors.push({
      pieceId: ladder.pieceId,
      label,
      folder,
      shape: "cube",
      center,
      size,
      material: "wood",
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
      center: [round2(center[0]), round2(center[1]), round2(center[2])],
      size: [160, 160, 180],
      material: prop.material,
    });
  }

  const lights: UnrealLight[] = area.lights.map((light) => {
    const at = toUnrealCoords(light.at);
    return {
      id: light.id,
      label: light.id,
      folder: `${area.id}/lights`,
      at: [round2(at[0]), round2(at[1]), round2(at[2])],
      color: light.color ?? "#ffaa55",
      rangeCm: round2((light.range ?? 12) * 100),
    };
  });

  return {
    version: 1,
    areaId: area.id,
    title: area.title,
    brief: area.brief,
    playerStart: resolvePlayerStart(area),
    actors,
    lights,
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
  segments: UnrealWalkSegment[];
}

interface UnrealWalkInteractive {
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

function roundVec(v: Vec3): Vec3 {
  return [round2(v[0]), round2(v[1]), round2(v[2])];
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
    return { id: route.id, kind: route.kind, segments };
  });

  const interactives: UnrealWalkInteractive[] = area.interactives.map((inter) => ({
    id: inter.id,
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
