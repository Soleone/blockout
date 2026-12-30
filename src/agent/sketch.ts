import { movable, rules } from "../area/wiring.ts";
import { z } from "zod";
import { areaConnections, connectionErrors } from "../area/connections.ts";
import { snapshot, compareReviews } from "../area/regression.ts";

import type { LinkPromise } from "../area/promises.ts";
import type { Area, PlayerSpec } from "../area/types.ts";

const name = z.string().trim().min(1);
const id = name.regex(/^[a-z0-9-]+$/);
const n = z.number().min(-1000).max(1000);
const size = n.min(0.01);
const pair = z.tuple([n, n]);
const point = z.tuple([n, n, n]);
const span = pair.refine(([a, b]) => a < b, "Expected increasing bounds");
const bounds = z
  .tuple([n, n, n, n, n, n])
  .refine(([a, b, c, d, e, f]) => a < b && c < d && e < f, "Expected x0<x1, y0<y1, z0<z1");
const side = z.enum(["north", "south", "east", "west"]);
const opening = { id: id.optional(), u: span, y: span, bars: z.int().min(0).max(64).optional() };
const tag = z.enum(["near", "secret", "hidden"]).optional();
const place = z
  .string()
  .regex(/^[a-zA-Z0-9][a-zA-Z0-9._-]*$/)
  .optional();
const base = {
  id,
  place,
  tag,
  material: z
    .enum(["stone", "floor", "step", "iron", "wood", "bone", "silver", "chest", "secret"])
    .optional(),
};
const piece = z.discriminatedUnion("type", [
  z.strictObject({
    ...base,
    type: z.literal("box"),
    surface: z.enum(["wall", "floor", "ceiling", "step", "support", "rail", "trim"]).optional(),
    bounds: bounds.optional(),
    states: z.strictObject({ closed: bounds, open: bounds }).optional(),
    mechanism: z
      .enum(["door", "portcullis", "drawbridge", "trapdoor", "crumbling-floor"])
      .optional(),
    seconds: n.min(0.1).max(30).optional(),
  }),
  z.strictObject({
    ...base,
    type: z.literal("wall"),
    axis: z.enum(["x", "z"]),
    u: span,
    y: span,
    v: span,
    openings: z.array(z.strictObject(opening)).max(16).optional(),
  }),
  z.strictObject({
    ...base,
    type: z.literal("stairs"),
    from: point,
    to: point,
    width: size,
    riser: size.min(0.1).optional(),
  }),
  z.strictObject({
    ...base,
    type: z.literal("bridge"),
    from: pair,
    to: pair,
    y: n,
    width: size,
    thickness: size.optional(),
    piers: z.array(n.min(0).max(1)).max(32).optional(),
    pierFloor: n.optional(),
    pierSize: size.optional(),
  }),
  z.strictObject({
    ...base,
    type: z.literal("tower"),
    at: pair,
    size: z.tuple([size, size]),
    y: span,
    wall: size.optional(),
    floors: z
      .array(
        z.strictObject({
          y: n,
          thickness: size.optional(),
          x: span.optional(),
          z: span.optional(),
        }),
      )
      .optional(),
    openings: z
      .array(z.strictObject({ ...opening, side }))
      .max(16)
      .optional(),
    belfry: z
      .strictObject({ height: size, roof: size.optional(), overhang: n.optional() })
      .optional(),
  }),
  z.strictObject({
    ...base,
    type: z.literal("room"),
    bounds,
    wall: size.optional(),
    openSides: z.array(z.enum([...side.options, "top", "bottom"])).optional(),
    floors: z
      .array(
        z.strictObject({
          y: n,
          thickness: size.optional(),
          hole: z.tuple([n, n, n, n]).optional(),
        }),
      )
      .optional(),
  }),
  z.strictObject({
    id,
    tag,
    type: z.literal("ladder"),
    place,
    at: pair,
    y: span,
    width: size.optional(),
    facing: side.optional(),
  }),
  z.strictObject({ ...base, type: z.literal("prop"), shape: z.literal("bell"), at: point }),
]);

const orbit = { target: point, dist: size.optional(), yaw: n.optional(), pitch: n.optional() };
const sketch = z.strictObject({
  accepted: z.array(z.strictObject({ rule: name, subject: name, reason: name.min(12) })).optional(),
  ...areaConnections.shape,
  title: name,
  brief: name,
  overview: z.strictObject(orbit).optional(),
  pieces: z.array(piece).min(1).max(300),
  routes: z
    .array(
      z.strictObject({
        id,
        kind: z.enum(["main", "side"]),
        points: z.array(point).min(2).max(200),
        opened: z.array(id).optional(),
        uses: z.array(id).optional(),
      }),
    )
    .min(1)
    .max(20),
  stops: z
    .array(
      z.strictObject({
        id,
        name,
        text: name,
        at: point,
        look: point,
        route: id.optional(),
        kind: z.enum(["main", "shortcut", "secret"]).optional(),
        sees: z.array(z.strictObject({ target: z.union([id, point]), label: name })).optional(),
      }),
    )
    .min(1),
  interactives: z
    .array(
      z.strictObject({
        id,
        label: name,
        action: name,
        at: point,
        kind: z.enum(["lever", "lift", "trigger", "plate", "zone"]),
        place,
        opens: id.optional(),
        does: z
          .array(z.strictObject({ target: id, to: z.enum(["open", "close", "toggle"]) }))
          .min(1)
          .max(16)
          .optional(),
        needs: z
          .array(z.strictObject({ target: id, is: z.enum(["open", "closed"]) }))
          .min(1)
          .max(16)
          .optional(),
        radius: size.min(0.3).max(20).optional(),
        to: point.optional(),
        atStop: id.optional(),
        tag,
      }),
    )
    .default([]),
  lights: z
    .array(
      z.strictObject({
        id,
        at: point,
        place,
        color: z
          .string()
          .regex(/^#[0-9a-fA-F]{6}$/)
          .optional(),
        range: size.optional(),
      }),
    )
    .max(32)
    .default([]),
  views: z
    .array(
      z.strictObject({
        id,
        label: name.optional(),
        mode: z.enum(["above", "walk"]),
        stop: id.optional(),
        lit: z.boolean().optional(),
        secrets: z.boolean().optional(),
        orbit: z
          .strictObject({ ...orbit, target: point.optional(), yaw: n, pitch: n, dist: size })
          .optional(),
      }),
    )
    .optional(),
});

export function summarizeAreaChecks(
  area: Area,
  player?: Partial<PlayerSpec>,
  baseline?: Area,
  promises?: LinkPromise[],
) {
  const current = snapshot(area, player, promises);
  const { report, review } = current;
  const { profile } = report;
  return {
    issues: report.checks.filter((c) => !c.ok),
    changes: baseline ? compareReviews(snapshot(baseline, player, promises), current) : undefined,
    advisory: review.items.filter((item) => item.source === "candidate"),
    summary: profile && {
      branches: review.branches,
      landmarks: review.landmarks.map(({ id, first, returns, views }) => ({
        id,
        first,
        returns,
        clearAt: views.filter((v) => !v.blocker).map((v) => v.stopId),
      })),
      secondsOnFoot: Number(profile.walkSeconds.toFixed(1)),
      verticalSpan: profile.heightSpan,
      longestWalk: report.checks.find((c) => c.category === "pacing")?.detail,
      sideRoutes: area.routes.filter((r) => r.kind === "side").length,
      secrets: area.stops.filter((s) => s.kind === "secret").map((s) => s.name),
      shortcuts: area.stops.filter((s) => s.kind === "shortcut").map((s) => s.name),
    },
  };
}

/** Turn untrusted sketch data into an area, or name every problem that needs fixing. */
export function parseSketch(input: unknown, areaId: string): Area {
  const parsed = sketch.safeParse(input);
  if (!parsed.success)
    throw new Error(
      parsed.error.issues
        .slice(0, 20)
        .map((i) => i.path.join(".") + " " + i.message)
        .join("\n"),
    );
  const area: Area = { id: areaId, ...parsed.data };
  const errors = connectionErrors(area);
  const ids = [...area.pieces, ...area.interactives, ...area.stops, ...area.routes].map(
    (item) => item.id,
  );
  for (const repeated of new Set(ids.filter((each, i) => ids.indexOf(each) !== i)))
    errors.push("Duplicate id " + repeated);
  if (area.routes.filter((r) => r.kind === "main").length !== 1)
    errors.push("Provide one main route");
  const stops = new Set(area.stops.map((s) => s.id));
  const doors = new Set(area.pieces.filter((p) => p.type === "box" && p.states).map((p) => p.id));
  const targets = movable(area);
  const switches = new Set(
    area.interactives.filter((i) => rules.actions(i).length).map((i) => i.id),
  );
  for (const piece of area.pieces) {
    if (piece.type === "box" && !piece.states && (piece.mechanism || piece.seconds))
      errors.push(piece.id + " has a mechanism but no states");
  }
  for (const stop of area.stops) {
    if (stop.route && !area.routes.some((r) => r.id === stop.route))
      errors.push("Unknown route " + stop.route);
  }
  for (const item of area.interactives) {
    for (const { target } of [...rules.actions(item), ...(item.needs ?? [])])
      if (!targets.has(target)) errors.push("Expected a box with states for " + target);
    if (item.kind === "lift" && (item.opens || item.does || item.needs))
      errors.push(item.id + " is a lift, so it only moves itself. Let a switch do the rest");
    if (item.atStop && !stops.has(item.atStop)) errors.push("Unknown stop " + item.atStop);
  }
  for (const route of area.routes) {
    for (const door of route.opened ?? [])
      if (!doors.has(door)) errors.push(route.id + " starts with unknown door " + door);
    for (const used of route.uses ?? [])
      if (!switches.has(used)) errors.push(route.id + " uses unknown switch " + used);
  }
  for (const view of area.views ?? [])
    if (view.stop && !stops.has(view.stop)) errors.push("Unknown stop " + view.stop);
  if (errors.length) throw new Error(errors.join("\n"));
  return area;
}

export function reviewSketch(
  input: unknown,
  player?: Partial<PlayerSpec>,
  baseline?: Area,
  promises?: LinkPromise[],
) {
  const area = parseSketch(input, "preview");
  return { area, ...summarizeAreaChecks(area, player, baseline, promises) };
}

// Keep the model's output proportional to the change. Validate the assembled result below.
export function reviseSketch(source: Area, input: unknown) {
  const { id: _id, ...base } = source;
  const {
    edit = {},
    remove = {},
    ...fields
  } = z
    .object({
      edit: z.record(z.string(), z.array(z.looseObject({ id }))).optional(),
      remove: z.record(z.string(), z.array(id)).optional(),
    })
    .passthrough()
    .parse(input);
  const next: Record<string, unknown> = { ...base, ...fields };
  for (const key of new Set([...Object.keys(edit), ...Object.keys(remove)])) {
    if (
      !["pieces", "interactives", "stops", "routes", "lights", "views"].includes(key) ||
      key in fields
    )
      throw new Error("Use one edit method per collection: " + key);
    const items = (next[key] ?? []) as { id: string }[];
    const byId = new Map(items.map((item) => [item.id, item]));
    for (const itemId of remove[key] ?? []) {
      if (!byId.delete(itemId)) throw new Error("No " + itemId + " in " + key);
    }
    for (const item of edit[key] ?? []) {
      byId.set(item.id, { ...byId.get(item.id), ...item });
    }
    next[key] = [...byId.values()];
  }
  return next;
}
