import type { Area, Bounds, Piece, Vec3 } from "../area/types.ts";

function add(value: number, delta: number) {
  return Math.round((value + delta) * 10000) / 10000;
}

function shift(values: number[], delta: number, start = 0) {
  values[start] = add(values[start], delta);
  values[start + 1] = add(values[start + 1], delta);
}

function moveBounds(b: Bounds, [x, y, z]: Vec3) {
  shift(b, x);
  shift(b, y, 2);
  shift(b, z, 4);
}

/** Openings and floor cutouts are in world coordinates. Move them with their parent. */
export function movePiece(original: Piece, delta: Vec3): Piece {
  const p = structuredClone(original);
  const [x, y, z] = delta;
  switch (p.type) {
    case "box":
      if (p.bounds) moveBounds(p.bounds, delta);
      if (p.states) {
        moveBounds(p.states.closed, delta);
        moveBounds(p.states.open, delta);
      }
      break;
    case "room":
      moveBounds(p.bounds, delta);
      for (const floor of p.floors ?? []) {
        floor.y = add(floor.y, y);
        if (floor.hole) {
          shift(floor.hole, x);
          shift(floor.hole, z, 2);
        }
      }
      break;
    case "wall":
      shift(p.u, p.axis === "x" ? x : z);
      shift(p.v, p.axis === "x" ? z : x);
      shift(p.y, y);
      for (const o of p.openings ?? []) {
        shift(o.u, p.axis === "x" ? x : z);
        shift(o.y, y);
      }
      break;
    case "stairs":
    case "prop":
      for (const v of p.type === "stairs" ? [p.from, p.to] : [p.at]) {
        v[0] = add(v[0], x);
        v[1] = add(v[1], y);
        v[2] = add(v[2], z);
      }
      break;
    case "bridge":
      for (const v of [p.from, p.to]) {
        v[0] = add(v[0], x);
        v[1] = add(v[1], z);
      }
      p.y = add(p.y, y);
      // Pier footings stay grounded when the deck moves.
      break;
    case "ladder":
    case "tower":
      p.at[0] = add(p.at[0], x);
      p.at[1] = add(p.at[1], z);
      shift(p.y, y);
      if (p.type === "tower") {
        for (const floor of p.floors ?? []) {
          floor.y = add(floor.y, y);
          if (floor.x) shift(floor.x, x);
          if (floor.z) shift(floor.z, z);
        }
        for (const o of p.openings ?? []) {
          shift(o.u, o.side === "north" || o.side === "south" ? x : z);
          shift(o.y, y);
        }
      }
  }
  return p;
}

interface Dimension {
  label: string;
  metres: number;
  change: (by: number) => Piece | null;
}

export function parseMetres(raw: string): number | null {
  const match = /^\s*(\d+(?:\.\d+)?|\.\d+)\s*m?\s*$/i.exec(raw);
  if (!match) return null;
  const value = Number(match[1]);
  return Number.isFinite(value) ? value : null;
}

export function dimensions(original: Piece): Dimension[] {
  const result: Dimension[] = [];
  function size(label: string, value: number, apply: (p: Piece, by: number) => void, min = 0.1) {
    result.push({
      label,
      metres: add(value, 0),
      change: (by) => {
        if (add(value, by) < min) return null;
        const p = structuredClone(original);
        apply(p, by);
        return p;
      },
    });
  }
  if (original.type === "box" && original.bounds && !original.states) {
    const b = original.bounds;
    ["Width", "Height", "Depth"].forEach((label, i) => {
      const lo = i * 2,
        hi = lo + 1;
      size(label, b[hi] - b[lo], (p, by) => {
        if (p.type !== "box" || !p.bounds) return;
        if (i !== 1) p.bounds[lo] = add(b[lo], -by / 2);
        p.bounds[hi] = add(b[hi], i === 1 ? by : by / 2);
      });
    });
  }
  if (original.type === "bridge" || original.type === "stairs") {
    size("Width", original.width, (p, by) => {
      if (p.type === "bridge" || p.type === "stairs") p.width = add(p.width, by);
    });
    const axis =
      Math.abs(original.to[0] - original.from[0]) >=
      Math.abs(original.to.at(-1)! - original.from.at(-1)!)
        ? 0
        : original.from.length - 1;
    const span = original.to[axis] - original.from[axis];
    for (const end of ["from", "to"] as const) {
      size(end === "from" ? "Length at start" : "Length at end", Math.abs(span), (p, by) => {
        if (p.type === "bridge" || p.type === "stairs")
          p[end][axis] = add(p[end][axis], Math.sign(span) * by * (end === "from" ? -1 : 1));
      });
    }
  }
  if (original.type === "stairs") {
    const rise = original.to[1] - original.from[1];
    size("Rise", Math.abs(rise), (p, by) => {
      if (p.type === "stairs") p.to[1] = add(p.to[1], (Math.sign(rise) || 1) * by);
    });
  }
  if (original.type === "wall") {
    const last = Math.max(original.u[0] + 0.1, ...(original.openings ?? []).map((o) => o.u[1]));
    size(
      "Length",
      original.u[1] - original.u[0],
      (p, by) => {
        if (p.type === "wall") p.u[1] = add(p.u[1], by);
      },
      add(last, -original.u[0]),
    );
  }
  if (original.type === "wall" || original.type === "ladder") {
    const top =
      original.type === "wall"
        ? Math.max(original.y[0] + 0.1, ...(original.openings ?? []).map((o) => o.y[1]))
        : original.y[0] + 0.1;
    size(
      "Height",
      original.y[1] - original.y[0],
      (p, by) => {
        if (p.type === "wall" || p.type === "ladder") p.y[1] = add(p.y[1], by);
      },
      add(top, -original.y[0]),
    );
  }
  return result;
}

export const presets = ["Platform", "Wall", "Stairs", "Pillar"] as const;
export function placePiece(
  area: Area,
  kind: (typeof presets)[number],
  at: Vec3,
  step: number,
): Piece {
  const used = new Set(
    [...area.pieces, ...area.routes, ...area.stops, ...area.interactives].map((p) => p.id),
  );
  for (const p of area.pieces) {
    if (p.type === "wall" || p.type === "tower")
      for (const o of p.openings ?? []) if (o.id) used.add(o.id);
  }
  let i = 1;
  while (used.has(kind.toLowerCase() + "-" + i)) i++;
  const id = kind.toLowerCase() + "-" + i;
  const x = add(Math.round(at[0] / step) * step, 0),
    z = add(Math.round(at[2] / step) * step, 0),
    y = at[1];
  switch (kind) {
    case "Stairs":
      return {
        id,
        type: "stairs",
        from: [x, y, z],
        to: [x, add(y, 2), add(z, -4)],
        width: 2,
        riser: 0.25,
      };
    case "Wall":
      return {
        id,
        type: "wall",
        axis: "x",
        u: [add(x, -2), add(x, 2)],
        v: [add(z, -0.2), add(z, 0.2)],
        y: [y, add(y, 3)],
      };
    case "Platform":
      return {
        id,
        type: "box",
        bounds: [x - 2, x + 2, y, add(y, 0.25), z - 2, z + 2],
        material: "wood",
      };
    case "Pillar":
      return { id, type: "box", bounds: [x - 0.5, x + 0.5, y, add(y, 3), z - 0.5, z + 0.5] };
  }
}

// Rotate clockwise in the north-up view. Keep the first landing fixed.
export function turnPiece(original: Piece): Piece | null {
  const p = structuredClone(original);
  if (p.type === "stairs" || p.type === "bridge") {
    const z = p.from.length - 1;
    const dx = p.to[0] - p.from[0];
    p.to[0] = add(p.from[0], p.from[z] - p.to[z]);
    p.to[z] = add(p.from[z], dx);
    return p;
  }
  if (p.type === "wall") {
    const u = (p.u[0] + p.u[1]) / 2,
      v = (p.v[0] + p.v[1]) / 2;
    for (const o of p.openings ?? []) {
      if (p.axis === "z") o.u = [2 * u - o.u[1], 2 * u - o.u[0]];
      shift(o.u, v - u);
    }
    shift(p.u, v - u);
    shift(p.v, u - v);
    p.axis = p.axis === "x" ? "z" : "x";
    return p;
  }
  if (p.type === "box" && p.bounds && !p.states) {
    const [x0, x1, y0, y1, z0, z1] = p.bounds;
    const delta = (x1 - x0 - (z1 - z0)) / 2;
    if (!delta) return null;
    p.bounds = [add(x0, delta), add(x1, -delta), y0, y1, add(z0, -delta), add(z1, delta)];
    return p;
  }
  return null;
}

// A straight run can only reach a landing directly across from its start.
export function fitStairs(
  stairs: Extract<Piece, { type: "stairs" }>,
  target: Bounds,
): Piece | string {
  const [x, y, z] = stairs.from;
  const [x0, x1, , top, z0, z1] = target;
  if (top === y) return "Choose a landing at a different height.";
  const endX = Math.max(x0, Math.min(x1, x));
  const endZ = Math.max(z0, Math.min(z1, z));
  if (endX !== x && endZ !== z)
    return "The landing is diagonal. Move the stair start north, south, east or west to line it up.";
  if (Math.abs(endX - x) + Math.abs(endZ - z) < 0.1)
    return "Move the start outside the landing so there is room for steps.";
  return { ...stairs, to: [endX, top, endZ] };
}
