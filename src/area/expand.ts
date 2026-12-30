import { isMoving, lookOf } from "./mechanism.ts";
import type {
  Area,
  Bounds,
  BridgePiece,
  ExpandedArea,
  ExpandedBox,
  ExpandedLadder,
  ExpandedProp,
  Material,
  Opening,
  Piece,
  Range,
  RoomPiece,
  StairsPiece,
  Tag,
  TowerPiece,
  Vec3,
  WallPiece,
} from "./types.ts";

function boundsCenter(b: Bounds): Vec3 {
  return [(b[0] + b[1]) / 2, (b[2] + b[3]) / 2, (b[4] + b[5]) / 2];
}

function uniqueSorted(values: number[]): number[] {
  const sorted = [...values].toSorted((a, b) => a - b);
  const out: number[] = [];
  for (const v of sorted) {
    if (out.length === 0 || Math.abs(v - out[out.length - 1]) > 1e-6) {
      out.push(v);
    }
  }
  return out;
}

/**
 * Slices a 2D rectangle [u0, u1] x [w0, w1] around rectangular cutouts,
 * returning the remaining solid sub-rectangles.
 */
function sliceRect2D(
  uRange: Range,
  wRange: Range,
  holes: { u: Range; w: Range }[],
): { u: Range; w: Range }[] {
  if (holes.length === 0) return [{ u: uRange, w: wRange }];

  const us = uniqueSorted([
    uRange[0],
    uRange[1],
    ...holes.flatMap((h) => [
      Math.max(uRange[0], Math.min(uRange[1], h.u[0])),
      Math.max(uRange[0], Math.min(uRange[1], h.u[1])),
    ]),
  ]);
  const ws = uniqueSorted([
    wRange[0],
    wRange[1],
    ...holes.flatMap((h) => [
      Math.max(wRange[0], Math.min(wRange[1], h.w[0])),
      Math.max(wRange[0], Math.min(wRange[1], h.w[1])),
    ]),
  ]);

  const cells: { u: Range; w: Range }[] = [];
  for (let i = 0; i < us.length - 1; i++) {
    for (let j = 0; j < ws.length - 1; j++) {
      const cu = (us[i] + us[i + 1]) / 2;
      const cw = (ws[j] + ws[j + 1]) / 2;
      const inside = holes.some((h) => cu > h.u[0] && cu < h.u[1] && cw > h.w[0] && cw < h.w[1]);
      if (!inside) {
        cells.push({ u: [us[i], us[i + 1]], w: [ws[j], ws[j + 1]] });
      }
    }
  }
  return cells;
}

function expandWall(
  pieceId: string,
  axis: "x" | "z",
  u: Range,
  y: Range,
  v: Range,
  openings: Opening[] | undefined,
  material: Material,
  tag?: Tag,
): ExpandedBox[] {
  const holes = (openings ?? []).map((o) => ({ u: o.u, w: o.y }));
  const cells = sliceRect2D(u, y, holes);
  const out: ExpandedBox[] = [];

  for (const cell of cells) {
    const bounds: Bounds =
      axis === "x"
        ? [cell.u[0], cell.u[1], cell.w[0], cell.w[1], v[0], v[1]]
        : [v[0], v[1], cell.w[0], cell.w[1], cell.u[0], cell.u[1]];
    out.push({ pieceId, bounds, material, tag, solid: true });
  }

  for (const o of openings ?? []) {
    if (!o.bars || o.bars <= 0) continue;
    const span = o.u[1] - o.u[0];
    const step = span / (o.bars + 1);
    const vMid = (v[0] + v[1]) / 2;
    for (let i = 1; i <= o.bars; i++) {
      const pos = o.u[0] + step * i;
      const bounds: Bounds =
        axis === "x"
          ? [pos - 0.05, pos + 0.05, o.y[0], o.y[1], vMid - 0.05, vMid + 0.05]
          : [vMid - 0.05, vMid + 0.05, o.y[0], o.y[1], pos - 0.05, pos + 0.05];
      out.push({
        pieceId: o.id ?? pieceId,
        bounds,
        material: "iron",
        tag,
        solid: true,
      });
    }
  }

  return out;
}

function expandWallPiece(p: WallPiece): ExpandedBox[] {
  return expandWall(p.id, p.axis, p.u, p.y, p.v, p.openings, p.material ?? "stone", p.tag);
}

function expandBridge(p: BridgePiece): ExpandedBox[] {
  const thick = p.thickness ?? 0.6;
  const halfW = p.width / 2;
  const dx = p.to[0] - p.from[0];
  const dz = p.to[1] - p.from[1];
  const material = p.material ?? "stone";

  let deckBounds: Bounds;
  if (Math.abs(dx) >= Math.abs(dz)) {
    const x0 = Math.min(p.from[0], p.to[0]);
    const x1 = Math.max(p.from[0], p.to[0]);
    const zMid = (p.from[1] + p.to[1]) / 2;
    deckBounds = [x0, x1, p.y - thick, p.y, zMid - halfW, zMid + halfW];
  } else {
    const z0 = Math.min(p.from[1], p.to[1]);
    const z1 = Math.max(p.from[1], p.to[1]);
    const xMid = (p.from[0] + p.to[0]) / 2;
    deckBounds = [xMid - halfW, xMid + halfW, p.y - thick, p.y, z0, z1];
  }

  const out: ExpandedBox[] = [
    { pieceId: p.id, bounds: deckBounds, material, tag: p.tag, solid: true },
  ];

  const pierFloor = p.pierFloor ?? 0;
  const halfPier = (p.pierSize ?? 1.1) / 2;
  for (const t of p.piers ?? []) {
    const px = p.from[0] + dx * t;
    const pz = p.from[1] + dz * t;
    if (p.y - thick > pierFloor) {
      out.push({
        pieceId: p.id,
        bounds: [
          px - halfPier,
          px + halfPier,
          pierFloor,
          p.y - thick,
          pz - halfPier,
          pz + halfPier,
        ],
        material,
        tag: p.tag,
        solid: true,
      });
    }
  }

  return out;
}

export function stairMeasurements(p: StairsPiece) {
  const riser = p.riser ?? 0.4;
  const dy = p.to[1] - p.from[1];
  const n = Math.max(1, Math.ceil(Math.abs(dy) / riser));
  const dx = p.to[0] - p.from[0];
  const dz = p.to[2] - p.from[2];
  return { n, dx, dy, dz, rise: Math.abs(dy) / n, tread: Math.max(Math.abs(dx), Math.abs(dz)) / n };
}

function expandStairs(p: StairsPiece): ExpandedBox[] {
  const { n, dx, dy, dz } = stairMeasurements(p);
  const yLow = Math.min(p.from[1], p.to[1]);
  const alongZ = Math.abs(dz) >= Math.abs(dx);
  const halfW = p.width / 2;
  const material = p.material ?? "step";

  const out: ExpandedBox[] = [];
  for (let i = 0; i < n; i++) {
    const topY = dy < 0 ? p.from[1] + dy * ((i + 1) / n) : p.from[1] + dy * (i / n);
    // Skip the step whose tread is flush with the bottom floor (it z-fights with the floor below).
    if (n > 1 && Math.abs(topY - yLow) < 1e-6) continue;
    const t0 = i / n;
    const t1 = (i + 1) / n;
    const botY = Math.abs(dy) < 1e-6 ? topY - 0.7 : Math.max(yLow, topY - 0.7);
    let bounds: Bounds;
    if (alongZ) {
      const z0 = p.from[2] + dz * t0;
      const z1 = p.from[2] + dz * t1;
      const xMid = (p.from[0] + p.to[0]) / 2;
      bounds = [xMid - halfW, xMid + halfW, botY, topY, Math.min(z0, z1), Math.max(z0, z1)];
    } else {
      const x0 = p.from[0] + dx * t0;
      const x1 = p.from[0] + dx * t1;
      const zMid = (p.from[2] + p.to[2]) / 2;
      bounds = [Math.min(x0, x1), Math.max(x0, x1), botY, topY, zMid - halfW, zMid + halfW];
    }
    out.push({ pieceId: p.id, bounds, material, tag: p.tag, solid: true });
  }
  return out;
}

function expandTower(p: TowerPiece): ExpandedBox[] {
  const w = p.wall ?? 0.8;
  const material = p.material ?? "stone";
  const x0 = p.at[0] - p.size[0] / 2;
  const x1 = p.at[0] + p.size[0] / 2;
  const z0 = p.at[1] - p.size[1] / 2;
  const z1 = p.at[1] + p.size[1] / 2;
  const ix0 = x0 + w;
  const ix1 = x1 - w;
  const iz0 = z0 + w;
  const iz1 = z1 - w;

  const bySide = (side: "north" | "south" | "east" | "west") =>
    (p.openings ?? []).filter((o) => o.side === side);

  const out: ExpandedBox[] = [
    ...expandWall(p.id, "x", [x0, x1], p.y, [z0, iz0], bySide("north"), material, p.tag),
    ...expandWall(p.id, "x", [x0, x1], p.y, [iz1, z1], bySide("south"), material, p.tag),
    ...expandWall(p.id, "z", [iz0, iz1], p.y, [x0, ix0], bySide("west"), material, p.tag),
    ...expandWall(p.id, "z", [iz0, iz1], p.y, [ix1, x1], bySide("east"), material, p.tag),
  ];

  for (const floor of p.floors ?? []) {
    const t = floor.thickness ?? 0.5;
    const fx = floor.x ?? [ix0, ix1];
    const fz = floor.z ?? [iz0, iz1];
    out.push({
      pieceId: p.id,
      bounds: [fx[0], fx[1], floor.y - t, floor.y, fz[0], fz[1]],
      material,
      tag: p.tag,
      solid: true,
    });
  }

  if (p.belfry) {
    const corniceTop = p.y[1] + 0.5;
    const over = p.belfry.overhang ?? 0.4;
    const pillarTop = corniceTop + p.belfry.height;
    const roofThick = p.belfry.roof ?? 0.6;
    const roofOver = over + 0.2;

    out.push({
      pieceId: p.id,
      bounds: [x0 - over, x1 + over, p.y[1], corniceTop, z0 - over, z1 + over],
      material,
      tag: p.tag,
      solid: true,
    });
    const corners: [Range, Range][] = [
      [
        [x0, ix0],
        [z0, iz0],
      ],
      [
        [ix1, x1],
        [z0, iz0],
      ],
      [
        [x0, ix0],
        [iz1, z1],
      ],
      [
        [ix1, x1],
        [iz1, z1],
      ],
    ];
    for (const [cx, cz] of corners) {
      out.push({
        pieceId: p.id,
        bounds: [cx[0], cx[1], corniceTop, pillarTop, cz[0], cz[1]],
        material,
        tag: p.tag,
        solid: true,
      });
    }
    out.push({
      pieceId: p.id,
      bounds: [
        x0 - roofOver,
        x1 + roofOver,
        pillarTop,
        pillarTop + roofThick,
        z0 - roofOver,
        z1 + roofOver,
      ],
      material,
      tag: p.tag,
      solid: true,
    });
  }

  return out;
}

function expandRoom(p: RoomPiece): ExpandedBox[] {
  const [x0, x1, y0, y1, z0, z1] = p.bounds;
  const w = p.wall ?? 0.4;
  const open = new Set(p.openSides ?? []);
  const material = p.material ?? "stone";
  const out: ExpandedBox[] = [];

  if (!open.has("north")) {
    out.push({
      pieceId: p.id,
      bounds: [x0, x1, y0, y1, z0 - w, z0],
      material,
      tag: p.tag,
      solid: true,
    });
  }
  if (!open.has("south")) {
    out.push({
      pieceId: p.id,
      bounds: [x0, x1, y0, y1, z1, z1 + w],
      material,
      tag: p.tag,
      solid: true,
    });
  }
  if (!open.has("west")) {
    out.push({
      pieceId: p.id,
      bounds: [x0 - w, x0, y0, y1, z0, z1],
      material,
      tag: p.tag,
      solid: true,
    });
  }
  if (!open.has("east")) {
    out.push({
      pieceId: p.id,
      bounds: [x1, x1 + w, y0, y1, z0, z1],
      material,
      tag: p.tag,
      solid: true,
    });
  }
  if (!open.has("top")) {
    out.push({
      pieceId: p.id,
      bounds: [x0, x1, y1, y1 + w, z0, z1],
      material,
      tag: p.tag,
      solid: true,
    });
  }

  for (const floor of p.floors ?? []) {
    const t = floor.thickness ?? 0.5;
    const holes = floor.hole
      ? [{ u: [floor.hole[0], floor.hole[1]] as Range, w: [floor.hole[2], floor.hole[3]] as Range }]
      : [];
    for (const cell of sliceRect2D([x0, x1], [z0, z1], holes)) {
      out.push({
        pieceId: p.id,
        bounds: [cell.u[0], cell.u[1], floor.y - t, floor.y, cell.w[0], cell.w[1]],
        material,
        tag: p.tag,
        solid: true,
      });
    }
  }

  return out;
}

function expandPiece(
  p: Piece,
  boxes: ExpandedBox[],
  ladders: ExpandedLadder[],
  props: ExpandedProp[],
): Vec3 {
  switch (p.type) {
    case "box": {
      const material = p.material ?? "stone";
      if (isMoving(p)) {
        boxes.push({
          pieceId: p.id,
          bounds: p.states.closed,
          look: lookOf(p, p.states.closed),
          material,
          tag: p.tag,
          state: "closed",
          solid: true,
        });
        boxes.push({
          pieceId: p.id,
          bounds: p.states.open,
          look: lookOf(p, p.states.open),
          material,
          tag: p.tag,
          state: "open",
          solid: true,
        });
        return boundsCenter(p.states.closed);
      }
      if (!p.bounds) {
        throw new Error(`Box piece "${p.id}" must define either bounds or states`);
      }
      boxes.push({ pieceId: p.id, bounds: p.bounds, material, tag: p.tag, solid: true });
      return boundsCenter(p.bounds);
    }
    case "wall": {
      const created = expandWallPiece(p);
      boxes.push(...created);
      const midU = (p.u[0] + p.u[1]) / 2;
      const midY = (p.y[0] + p.y[1]) / 2;
      const midV = (p.v[0] + p.v[1]) / 2;
      return p.axis === "x" ? [midU, midY, midV] : [midV, midY, midU];
    }
    case "bridge": {
      const created = expandBridge(p);
      boxes.push(...created);
      return [(p.from[0] + p.to[0]) / 2, p.y, (p.from[1] + p.to[1]) / 2];
    }
    case "stairs": {
      const created = expandStairs(p);
      boxes.push(...created);
      return [(p.from[0] + p.to[0]) / 2, (p.from[1] + p.to[1]) / 2, (p.from[2] + p.to[2]) / 2];
    }
    case "tower": {
      const created = expandTower(p);
      boxes.push(...created);
      return [p.at[0], (p.y[0] + p.y[1]) / 2, p.at[1]];
    }
    case "room": {
      const created = expandRoom(p);
      boxes.push(...created);
      return boundsCenter(p.bounds);
    }
    case "ladder": {
      ladders.push({
        pieceId: p.id,
        at: p.at,
        y: p.y,
        width: p.width ?? 0.8,
        facing: p.facing ?? "south",
        tag: p.tag,
      });
      return [p.at[0], (p.y[0] + p.y[1]) / 2, p.at[1]];
    }
    case "prop": {
      props.push({
        pieceId: p.id,
        shape: p.shape,
        at: p.at,
        material: p.material ?? "chest",
        tag: p.tag,
      });
      return p.at;
    }
  }
}

function validateArea(area: Area): void {
  if (!area.id || !area.title) {
    throw new Error("Area must have id and title");
  }
  const seen = new Set<string>();
  const register = (kind: string, id: string) => {
    if (!id) throw new Error(`Missing id on ${kind}`);
    if (seen.has(id)) throw new Error(`Duplicate id "${id}" in area "${area.id}"`);
    seen.add(id);
  };
  for (const p of area.pieces) register("piece", p.id);
  for (const i of area.interactives) register("interactive", i.id);
  for (const s of area.stops) register("stop", s.id);
  for (const r of area.routes) register("route", r.id);
}

export function expandArea(area: Area): ExpandedArea {
  validateArea(area);
  const boxes: ExpandedBox[] = [];
  const ladders: ExpandedLadder[] = [];
  const props: ExpandedProp[] = [];
  const centers = new Map<string, Vec3>();

  for (const piece of area.pieces) {
    const center = expandPiece(piece, boxes, ladders, props);
    centers.set(piece.id, center);
  }
  for (const inter of area.interactives) {
    centers.set(inter.id, inter.at);
  }
  for (const stop of area.stops) {
    centers.set(stop.id, stop.at);
  }

  return { boxes, ladders, props, centers };
}

/** Converts an area point [x, y, z] in metres (Y-up, right-handed) to Unreal [x, y, z] in cm (Z-up, left-handed). */
export function toUnrealCoords(p: Vec3): Vec3 {
  return [p[0] * 100, p[2] * 100, p[1] * 100];
}
