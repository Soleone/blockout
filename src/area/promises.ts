import { rayHitBox, activeBoxes, type CheckResult } from "./checks.ts";
import { openAtStop, samplePath } from "./routeState.ts";
import type { Area, Bounds, ExpandedArea, PlayerSpec, Vec3 } from "./types.ts";

/** Something the world map says a level must have, in the level's own metres. */
export interface LinkPromise {
  id: string;
  /** Leave through an exit, land below a drop, or look out through a window. */
  need: "exit" | "landing" | "view";
  /** What it is for, such as "Prison gate, path to The Ravine". */
  purpose: string;
  /** Bottom centre of the opening. */
  at: Vec3;
  out: [number, number];
  width: number;
  height: number;
  /** The place on the other end. */
  beyond: Bounds;
}

/** How far a level may be off the map, in metres. */
const TOLERANCE = 0.1;
const WINDOW_SAMPLES = 5;

const SIDES: Record<string, string> = {
  "0,-1": "north",
  "0,1": "south",
  "1,0": "east",
  "-1,0": "west",
};
const spot = (point: Vec3) => `[${point.map((n) => +n.toFixed(2)).join(", ")}]`;

export function describePromise({ id, need, purpose, at, out, width, height }: LinkPromise) {
  const facing = SIDES[out.join()];
  if (need === "view")
    return `${purpose}: a stop that looks out ${facing} through a ${width} × ${height} m window at ${spot(at)}`;
  if (need === "landing")
    return `${purpose}: exit "${id}" where the player lands, below ${spot(at)}, with a route from it`;
  return `${purpose}: exit "${id}" at ${spot(at)}, out [${out.join(", ")}] (${facing}), ${width} × ${height} m, with a route to it`;
}

function exitProblems(area: Area, promise: LinkPromise): string[] {
  const { id, need, at, out, width, height } = promise;
  const exit = area.exits?.find((each) => each.id === id);
  if (!exit) return ["there is no such exit"];
  const problems: string[] = [];
  const off = exit.at.map((n, axis) => Math.abs(n - at[axis]));
  if (need === "landing") {
    if (Math.max(off[0], off[2]) > TOLERANCE || exit.at[1] >= at[1])
      problems.push(`it is at ${spot(exit.at)}`);
  } else {
    if (Math.max(...off) > TOLERANCE) problems.push(`it is at ${spot(exit.at)}`);
    if (exit.out[0] * out[0] + exit.out[1] * out[1] < 0.99)
      problems.push(`it faces [${exit.out.join(", ")}]`);
    if (Math.abs(exit.width - width) > TOLERANCE || Math.abs(exit.height - height) > TOLERANCE)
      problems.push(`it is ${exit.width} × ${exit.height} m`);
  }
  const reached = area.routes.some((route) =>
    samplePath(route).some(
      (p) =>
        Math.hypot(p[0] - exit.at[0], p[2] - exit.at[2]) <= 1 && Math.abs(p[1] - exit.at[1]) <= 0.5,
    ),
  );
  if (!reached) problems.push("no route comes within 1 m of it");
  return problems;
}

/** Whether some stop sees the other place through the window, past this level's own geometry. */
function seesBeyond(
  area: Area,
  expanded: ExpandedArea,
  player: PlayerSpec,
  { at, out, width, height, beyond }: LinkPromise,
): boolean {
  const samples = Array.from({ length: WINDOW_SAMPLES }, (_, i) => (i + 0.5) / WINDOW_SAMPLES);
  return area.stops.some((stop) => {
    const boxes = activeBoxes(expanded, openAtStop(area, stop));
    const eye: Vec3 = [stop.at[0], stop.at[1] + player.eyeHeight, stop.at[2]];
    return samples.some((across) =>
      samples.some((up) => {
        const side = (across - 0.5) * width;
        // The ray reaches the window at 1.
        const ray: Vec3 = [
          at[0] + out[1] * side - eye[0],
          at[1] + up * height - eye[1],
          at[2] + out[0] * side - eye[2],
        ];
        if (ray[0] * out[0] + ray[2] * out[1] <= 0) return false;
        const place = rayHitBox(eye, ray, beyond, 1, 1e4);
        if (place === null) return false;
        // Places may overlap on the map, so look at least a metre past the window.
        const end = Math.max(place, 1 + 1 / Math.hypot(...ray));
        return boxes.every(({ bounds }) => rayHitBox(eye, ray, bounds, 0, end) === null);
      }),
    );
  });
}

/** Hold a level to the links the world map gives its place. */
export function checkPromises(
  area: Area,
  expanded: ExpandedArea,
  player: PlayerSpec,
  promises: LinkPromise[],
): CheckResult[] {
  return promises.map((promise) => {
    const problems =
      promise.need !== "view"
        ? exitProblems(area, promise)
        : seesBeyond(area, expanded, player, promise)
          ? []
          : ["no stop has that view"];
    const needed = describePromise(promise);
    return {
      id: "world:" + promise.id,
      category: "world",
      label: "World map",
      focus: { point: promise.at },
      detail: problems.length ? `${needed}. Now ${problems.join(", ")}` : promise.purpose,
      ok: problems.length === 0,
    };
  });
}
