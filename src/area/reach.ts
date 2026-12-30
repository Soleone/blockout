import { activeBoxes, delta, rayHitBox } from "./checks.ts";
import type { Area, ExpandedArea, PlayerSpec, Vec3 } from "./types.ts";

const CELL = 0.2;
const BUCKET = 2;
const DIRECTIONS = [-1, 0, 1].flatMap((dx) =>
  [-1, 0, 1].flatMap((dz) => (dx || dz ? [[dx, dz]] : [])),
);

interface Place {
  i: number;
  k: number;
  y: number;
  from?: Place;
}

/**
 * Where a player can get from the start with only the given doors open. Covers walking,
 * stepping up, dropping any height, jumping, climbing ladders and riding lifts. Returns a
 * lookup that gives the path to a point, or nothing when it is out of reach.
 * shortcut: a 0.2 m grid misses gaps less than 0.2 m wider than the player, and jumps go in
 * eight directions. Use a real capsule solver if either lets a bypass through.
 */
export function reachFrom(
  start: Vec3,
  area: Area,
  expanded: ExpandedArea,
  player: PlayerSpec,
  opened: Set<string>,
) {
  const r = player.radius - 0.02;
  const solids = activeBoxes(expanded, opened).map((b) => b.bounds);
  const buckets = new Map<string, typeof solids>();
  for (const b of solids) {
    for (let x = Math.floor((b[0] - r) / BUCKET); x <= Math.floor((b[1] + r) / BUCKET); x++) {
      for (let z = Math.floor((b[4] - r) / BUCKET); z <= Math.floor((b[5] + r) / BUCKET); z++) {
        const key = x + "," + z;
        const bucket = buckets.get(key);
        if (bucket) bucket.push(b);
        else buckets.set(key, [b]);
      }
    }
  }

  type Column = { floors: number[]; blocks: [number, number][] };
  const columns = new Map<string, Column>();
  function column(i: number, k: number): Column {
    const key = i + "," + k;
    const known = columns.get(key);
    if (known) return known;
    const x = i * CELL;
    const z = k * CELL;
    const near = buckets.get(Math.floor(x / BUCKET) + "," + Math.floor(z / BUCKET)) ?? [];
    const blocks = near
      .filter((b) => x > b[0] - r && x < b[1] + r && z > b[4] - r && z < b[5] + r)
      .map((b): [number, number] => [b[2], b[3]]);
    const tops = near
      .filter((b) => x >= b[0] && x <= b[1] && z >= b[4] && z <= b[5])
      .map((b) => b[3]);
    const floors = [...new Set(tops)].filter((y) => clear(blocks, y, y + player.height));
    const made = { floors: floors.sort((a, b) => b - a), blocks };
    columns.set(key, made);
    return made;
  }
  /** Anything lower than a step underfoot is walked over, so it does not block the body. */
  function clear(blocks: [number, number][], feet: number, head: number): boolean {
    return blocks.every(([y0, y1]) => y1 <= feet + player.maxStep + 0.01 || y0 >= head - 0.05);
  }
  const airborne = (blocks: [number, number][], feet: number) =>
    blocks.every(([y0, y1]) => y1 <= feet + 0.05 || y0 >= feet + player.height - 0.05);

  // Height of the feet above take-off after a distance. Past the far end both keep falling.
  const { maxJumpDist: far, maxJumpHeight: high } = player;
  const jumps = [
    // Under a low ceiling, or off an edge.
    (d: number) => (d <= far ? 0 : -Infinity),
    // At a run.
    (d: number) => 4 * high * (d / far) * (1 - d / far),
    // Straight up against an edge, then over it.
    (d: number) => high * (1 - ((2 * d) / far) ** 2),
  ];
  const lowest = Math.min(...solids.map((b) => b[3]));

  const seen = new Map<string, Place>();
  const queue: Place[] = [];
  function visit(i: number, k: number, y: number, from?: Place) {
    const key = i + "," + k + "," + y.toFixed(2);
    if (seen.has(key)) return;
    const place = { i, k, y, from };
    seen.set(key, place);
    queue.push(place);
  }
  /** Land on every floor near a point that the point has a clear line to. */
  function visitAround(point: Vec3, reach: number, from?: Place) {
    const cells = Math.ceil(reach / CELL);
    const ci = Math.round(point[0] / CELL);
    const ck = Math.round(point[2] / CELL);
    const chest: Vec3 = [point[0], point[1] + 1, point[2]];
    for (let i = ci - cells; i <= ci + cells; i++) {
      for (let k = ck - cells; k <= ck + cells; k++) {
        for (const y of column(i, k).floors) {
          if (Math.abs(y - point[1]) > 0.6) continue;
          const line = delta([i * CELL, y + 1, k * CELL], chest);
          if (solids.every((b) => rayHitBox(chest, line, b, 0, 1) === null)) visit(i, k, y, from);
        }
      }
    }
  }
  const rides = [
    ...expanded.ladders.map(({ at, y }): [Vec3, Vec3] => [
      [at[0], y[0], at[1]],
      [at[0], y[1], at[1]],
    ]),
    ...area.interactives.flatMap((i): [Vec3, Vec3][] =>
      i.kind === "lift" && i.to ? [[i.at, i.to]] : [],
    ),
  ];

  visitAround(start, 0.6);
  for (let n = 0; n < queue.length; n++) {
    const here = queue[n];
    const { i, k, y } = here;
    const headroom = column(i, k).blocks;
    for (const [dx, dz] of DIRECTIONS) {
      const next = column(i + dx, k + dz);
      let level = false;
      for (const floor of next.floors) {
        if (floor > y + player.maxJumpHeight) continue;
        const top = Math.max(y, floor);
        const fits =
          floor > y
            ? clear(headroom, y, top + player.height)
            : clear(next.blocks, floor, top + player.height);
        if (!fits) continue;
        level ||= Math.abs(floor - y) <= player.maxStep;
        visit(i + dx, k + dz, floor, here);
      }
      if (level) continue;
      for (const rise of jumps) {
        for (let step = 1; ; step++) {
          const feet = y + rise(step * CELL * Math.hypot(dx, dz));
          if (feet < lowest) break;
          const air = column(i + dx * step, k + dz * step);
          if (!airborne(air.blocks, feet)) break;
          for (const floor of air.floors) {
            if (floor <= feet + 0.05 && clear(air.blocks, floor, feet + player.height))
              visit(i + dx * step, k + dz * step, floor, here);
          }
        }
      }
    }
    const at: Vec3 = [i * CELL, y, k * CELL];
    for (const [low, high] of rides) {
      for (const [near, far] of [
        [low, high],
        [high, low],
      ]) {
        if (Math.hypot(at[0] - near[0], at[2] - near[2]) > 1 || Math.abs(y - near[1]) > 0.6)
          continue;
        visitAround(far, 1.2, here);
      }
    }
  }

  return (point: Vec3): Vec3[] | undefined => {
    for (const place of seen.values()) {
      const at: Vec3 = [place.i * CELL, place.y, place.k * CELL];
      if (Math.hypot(at[0] - point[0], at[2] - point[2]) > 0.5) continue;
      if (Math.abs(at[1] - point[1]) > 0.5) continue;
      return corners(place);
    }
  };
}

function corners(end: Place): Vec3[] {
  const path: Vec3[] = [];
  let turn = "";
  for (let place: Place | undefined = end; place; place = place.from) {
    const { from }: Place = place;
    const next = from
      ? [
          Math.sign(place.i - from.i),
          Math.sign(place.k - from.k),
          Math.sign(place.y - from.y),
        ].join()
      : "start";
    if (next !== turn) path.push([place.i * CELL, place.y, place.k * CELL]);
    turn = next;
  }
  return path.reverse();
}
