import { behaviors, CUBE, defaultValues, interactives, type Values } from "@soleone/interactives";
import { Box3, Matrix4, Vector3 } from "three";
import type { Area, Bounds, BoxPiece, Interactive, Mechanism, Vec3 } from "./types.ts";

// How a level's moving pieces look and move. The sketch says where a piece starts and ends, and the
// Interactives library how it gets there, so a gate here feels like the plugin's gate in Unreal.

export type MovingBox = BoxPiece & { states: NonNullable<BoxPiece["states"]> };

export const isMoving = (piece: Area["pieces"][number]): piece is MovingBox =>
  piece.type === "box" && !!piece.states;

/** The plugin's Blueprint a mechanism is modelled on, and the setting that says how long it takes. */
const MODELS: Record<Mechanism, { blueprint: string; seconds: string }> = {
  door: { blueprint: "BP_Door", seconds: "Motion.MoveSeconds" },
  trapdoor: { blueprint: "BP_Trapdoor", seconds: "Motion.MoveSeconds" },
  portcullis: { blueprint: "BP_Portcullis", seconds: "MoveSeconds" },
  drawbridge: { blueprint: "BP_Drawbridge", seconds: "MoveSeconds" },
  "crumbling-floor": { blueprint: "BP_CrumbleFloor", seconds: "WarningDelay" },
};

export const LIFT_PLATFORM: Vec3 = [3.2, 0.4, 3.2];
export const LIFT_SPEED = 3.5;

function model(blueprint: string, changes: Values) {
  const thing = interactives.find(({ name }) => name === blueprint);
  if (!thing) throw new Error(`The interactives library has no ${blueprint}`);
  const values = { ...defaultValues(thing), ...changes };
  return { values, behavior: behaviors[thing.type].make(thing, values, () => CUBE) };
}

export interface Hinge {
  pivot: Vec3;
  /** 0, 1 or 2: the axis it turns around. */
  axis: number;
  /** Quarter turn, right-handed around the axis. */
  angle: 90 | -90;
}

const EPS = 0.015;
const near = (a: number, b: number) => Math.abs(a - b) <= EPS;

/** The quarter turn around a shared edge that takes the closed box to the open one, if there is one. */
function findHinge({ closed, open }: MovingBox["states"]): Hinge | undefined {
  const size = (b: Bounds, axis: number) => b[axis * 2 + 1] - b[axis * 2];
  const middle = (b: Bounds, axis: number) => (b[axis * 2] + b[axis * 2 + 1]) / 2;
  // A box of the same size and shape slid there.
  if ([0, 1, 2].every((axis) => near(size(closed, axis), size(open, axis)))) return;
  for (const axis of [0, 2, 1]) {
    const [b, c] = [(axis + 1) % 3, (axis + 2) % 3];
    if (!near(closed[axis * 2], open[axis * 2])) continue;
    if (!near(closed[axis * 2 + 1], open[axis * 2 + 1])) continue;
    if (!near(size(closed, b), size(open, c)) || !near(size(closed, c), size(open, b))) continue;
    const shared = (other: number) =>
      [closed[other * 2], closed[other * 2 + 1]].filter(
        (edge) => near(edge, open[other * 2]) || near(edge, open[other * 2 + 1]),
      );
    const turns = shared(b).flatMap((eb) =>
      shared(c).flatMap((ec) =>
        ([90, -90] as const).map((angle) => {
          const sign = angle / 90;
          const pivot: Vec3 = [0, 0, 0];
          pivot[axis] = middle(closed, axis);
          pivot[b] = eb;
          pivot[c] = ec;
          const missed = Math.hypot(
            eb - sign * (middle(closed, c) - ec) - middle(open, b),
            ec + sign * (middle(closed, b) - eb) - middle(open, c),
          );
          return { hinge: { pivot, axis, angle }, missed };
        }),
      ),
    );
    if (turns.length) return turns.toSorted((x, y) => x.missed - y.missed)[0].hinge;
  }
}

/** The hinge of a piece, unless its mechanism slides or falls. */
export const hingeOf = (piece: MovingBox) =>
  piece.mechanism === "portcullis" || piece.mechanism === "crumbling-floor"
    ? undefined
    : findHinge(piece.states);

export function mechanismOf(piece: MovingBox): Mechanism {
  const hinge = hingeOf(piece);
  return piece.mechanism ?? (hinge && hinge.axis !== 1 ? "drawbridge" : "door");
}

export function secondsOf(piece: MovingBox): number {
  const { blueprint, seconds } = MODELS[mechanismOf(piece)];
  return piece.seconds ?? (model(blueprint, {}).values[seconds] as number);
}

/** The bars or planks inside a box, laid out as the plugin does. Everything else is the box itself. */
export function lookOf(piece: MovingBox, bounds: Bounds): Bounds[] | undefined {
  const mechanism = mechanismOf(piece);
  if (mechanism !== "portcullis" && mechanism !== "crumbling-floor") return;
  const [x0, x1, y0, y1, z0, z1] = bounds;
  const [wide, tall, deep] = [x1 - x0, y1 - y0, z1 - z0].map((n) => n * 100);
  // The plugin's X: through a gate, and along a plank.
  const alongX = mechanism === "portcullis" ? wide < deep : wide >= deep;
  const [ahead, across] = alongX ? [wide, deep] : [deep, wide];
  const layout: Values =
    mechanism === "portcullis"
      ? {
          Width: across,
          Height: tall,
          Thickness: ahead,
          BarCount: Math.min(16, Math.max(2, Math.round(across / 45))),
          bHasLever: false,
        }
      : { Width: across, Length: ahead, Thickness: tall };
  const { behavior } = model(MODELS[mechanism].blueprint, layout);
  const { LeafMesh = [], BarMesh = [], PlankMesh = [] } = behavior.parts();
  const floor = mechanism === "portcullis" ? y0 : y1;
  return [...LeafMesh, ...BarMesh, ...PlankMesh]
    .map(({ at, turn, scale }) => {
      const { min, max } = new Box3()
        .copy(CUBE)
        .applyMatrix4(new Matrix4().compose(at, turn, scale));
      const place = (from: number, to: number, base: number): [number, number] => [
        base + from / 100,
        base + to / 100,
      ];
      const [px, pz] = alongX ? (["x", "y"] as const) : (["y", "x"] as const);
      const [cx, cz] = [(x0 + x1) / 2, (z0 + z1) / 2];
      return [
        ...place(min[px], max[px], cx),
        ...place(min.z, max.z, floor),
        ...place(min[pz], max[pz], cz),
      ].map((n, i) =>
        // Bars thicker than a thin or retracted gate stay inside it.
        Math.min(bounds[i - (i % 2) + 1], Math.max(bounds[i - (i % 2)], n)),
      ) as Bounds;
    })
    .filter((b) => b[1] - b[0] > 1e-4 && b[3] - b[2] > 1e-4 && b[5] - b[4] > 1e-4);
}

/** Position of the middle, turn as a quaternion, and scale against the closed box. */
export type Pose = [number, number, number, number, number, number, number, number, number, number];

/** A move from closed to open as poses at an even pace. Backwards, it closes. */
export interface Clip {
  id: string;
  /** Middle of the piece while closed. */
  center: Vec3;
  seconds: number;
  poses: Pose[];
}

const FPS = 30;

/** Plays an opening in the library. Reads how far it is, from 0 to 1, and any sideways shake in metres. */
function play(blueprint: string, changes: Values, read: (parts: Reading) => Progress): Progress[] {
  const { behavior } = model(blueprint, changes);
  const reading = () => read({ parts: behavior.parts(), solids: behavior.solids?.() ?? [] });
  const steps = [reading()];
  behavior.act(new Vector3());
  while (behavior.step(1 / FPS, null)) steps.push(reading());
  return steps;
}
type Progress = { along: number; shake?: number };
type Reading = {
  parts: ReturnType<ReturnType<typeof model>["behavior"]["parts"]>;
  solids: { place: { at: Vector3 } }[];
};

function progressOf(piece: MovingBox): Progress[] {
  const mechanism = mechanismOf(piece);
  const { blueprint, seconds } = MODELS[mechanism];
  const timing: Values = { [seconds]: secondsOf(piece) };
  if (mechanism === "crumbling-floor")
    return play(blueprint, timing, ({ parts: { PlankMesh: planks } }) =>
      planks.length ? { along: 0, shake: planks[0].at.x / 100 } : { along: 1 },
    );
  if (mechanism === "door" || mechanism === "trapdoor") {
    const slide: Values = {
      "Motion.Moves": [100, 0, 0],
      "Motion.Turns": [0, 0, 0],
      "Part.RelativeLocation": [0, 0, 0],
    };
    return play(blueprint, { ...timing, ...slide }, ({ parts }) => ({
      along: parts.Part[0].at.x / 100,
    }));
  }
  // Both gates share one clock, and only the one that slides shows it as a distance.
  const lift: Values = { Mode: "Portcullis", Height: 125 };
  return play(blueprint, { ...timing, ...lift }, ({ solids }) => ({
    along: (solids[0].place.at.z - 62.5) / 100,
  }));
}

const centerOf = (b: Bounds): Vec3 => [(b[0] + b[1]) / 2, (b[2] + b[3]) / 2, (b[4] + b[5]) / 2];
const tidy = (n: number) => Math.round(n * 1e4) / 1e4;

function poseAt(piece: MovingBox, hinge: Hinge | undefined, { along, shake = 0 }: Progress): Pose {
  const { closed, open } = piece.states;
  const from = centerOf(closed);
  if (hinge) {
    const { pivot, axis, angle } = hinge;
    const turn = ((angle * along) / 180) * Math.PI;
    const [b, c] = [(axis + 1) % 3, (axis + 2) % 3];
    const at: Vec3 = [...from];
    const [db, dc] = [from[b] - pivot[b], from[c] - pivot[c]];
    at[b] = pivot[b] + db * Math.cos(turn) - dc * Math.sin(turn);
    at[c] = pivot[c] + db * Math.sin(turn) + dc * Math.cos(turn);
    const quaternion = [0, 0, 0, Math.cos(turn / 2)];
    quaternion[axis] = Math.sin(turn / 2);
    return [...at, ...quaternion, 1, 1, 1].map(tidy) as Pose;
  }
  const to = centerOf(open);
  const at = from.map((n, i) => n + (to[i] - n) * along);
  const scale = [0, 2, 4].map((i) => {
    const [a, b] = [closed[i + 1] - closed[i], open[i + 1] - open[i]];
    return (a + (b - a) * along) / a;
  });
  return [at[0] + shake, at[1], at[2], 0, 0, 0, 1, ...scale].map(tidy) as Pose;
}

function doorClip(piece: MovingBox): Clip {
  const progress = progressOf(piece);
  const hinge = hingeOf(piece);
  return {
    id: piece.id,
    center: centerOf(piece.states.closed),
    seconds: (progress.length - 1) / FPS,
    poses: progress.map((step) => poseAt(piece, hinge, step)),
  };
}

function liftClip({ id, at, to }: Interactive & { to: Vec3 }): Clip {
  const travel = to.map((n, i) => n - at[i]);
  const progress = play(
    "BP_Elevator",
    { TopOffset: [0, 0, Math.hypot(...travel) * 100], TravelSpeed: LIFT_SPEED * 100 },
    ({ solids }) => ({ along: (solids[0].place.at.z + 9) / (Math.hypot(...travel) * 100) }),
  );
  // The platform's top is where the feet are.
  const center: Vec3 = [at[0], at[1] - LIFT_PLATFORM[1] / 2, at[2]];
  return {
    id,
    center,
    seconds: (progress.length - 1) / FPS,
    poses: progress.map(
      ({ along }) =>
        [...center.map((n, i) => n + travel[i] * along), 0, 0, 0, 1, 1, 1, 1].map(tidy) as Pose,
    ),
  };
}

export function clipsOf(area: Area): Clip[] {
  return [
    ...area.pieces.filter(isMoving).map(doorClip),
    ...area.interactives.flatMap((i) =>
      i.kind === "lift" && i.to ? [liftClip({ ...i, to: i.to })] : [],
    ),
  ];
}
