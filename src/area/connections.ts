import { z } from "zod";
import type { Area, Bounds, Vec3 } from "./types.ts";

const id = z
  .string()
  .regex(
    /^(?!(?:constructor|prototype|toString|toLocaleString|valueOf|hasOwnProperty|isPrototypeOf|propertyIsEnumerable)$)[a-zA-Z0-9][a-zA-Z0-9._-]*$/,
  );
const vector = z.tuple([z.number(), z.number(), z.number()]);
const positive = z.number().positive();
const surface = z.enum(["wall", "floor", "ceiling", "step", "support", "rail", "trim"]);
const kind = z.enum(["lights", "props", "breakables", "loot", "encounters", "fauna", "flora"]);
const unique = <T extends z.ZodType>(item: T) =>
  z
    .array(item)
    .min(1)
    .refine((values) => new Set(values).size === values.length);

const exit = z.strictObject({
  id,
  at: vector,
  out: z.tuple([z.number(), z.number()]).refine(([x, z]) => Math.abs(Math.hypot(x, z) - 1) <= 1e-4),
  width: positive,
  height: positive,
  note: z.string().optional(),
  to: z
    .string()
    .regex(/^[\w.-]+\/[\w.-]+$/)
    .optional(),
});
export type NamedExit = z.infer<typeof exit>;

const box = z.object({ center: vector, size: vector });
export const worldContext = z.object({
  version: z.literal(1),
  units: z.literal("cm"),
  upAxis: z.literal("Z"),
  project: z.string().min(1),
  map: z.string().min(1),
  subject: z.string().nullable().optional(),
  capturedAt: z.string().optional(),
  areas: z.array(box.extend({ id })),
  nearby: z
    .array(box.extend({ ref: z.string(), area: z.string() }))
    .max(300)
    .optional(),
  exits: z.array(
    z.object({
      area: z.string(),
      address: z.string().min(1),
      at: vector,
      yaw: z.number(),
      to: z.string(),
      width: positive.optional(),
      height: positive.optional(),
    }),
  ),
});

const place = z.strictObject({
  kit: id.optional(),
  surfaces: z.partialRecord(surface, id).optional(),
  mix: z
    .array(
      z.strictObject({
        from: id,
        weight: positive.optional(),
        take: z
          .strictObject({
            surfaces: unique(surface).optional(),
            pools: z.partialRecord(kind, z.union([unique(id), z.literal("*")])).optional(),
          })
          .refine(({ surfaces, pools }) => !!(surfaces?.length || Object.keys(pools ?? {}).length)),
      }),
    )
    .optional(),
  clearPools: unique(kind).optional(),
  pools: z.partialRecord(kind, z.record(id, z.number().nonnegative())).optional(),
  limits: z
    .partialRecord(
      kind,
      z.strictObject({
        max: z.int().nonnegative(),
        per100m2: z.number().nonnegative().optional(),
        minSpacingCm: z.number().nonnegative().optional(),
      }),
    )
    .optional(),
});
export const areaConnections = z.object({
  kit: id.optional(),
  places: z
    .record(
      id.refine((value) => value !== "default"),
      place,
    )
    .optional(),
  exits: z.array(exit).optional(),
  entryExit: id.optional(),
  worldContext: worldContext.optional(),
});
export type AreaConnections = z.infer<typeof areaConnections>;

export function connectionErrors(area: Area) {
  const parsed = areaConnections.safeParse(area);
  if (!parsed.success)
    return parsed.error.issues.map((issue) => issue.path.join(".") + " " + issue.message);
  const ids = new Set(area.exits?.map((exit) => exit.id.toLowerCase()));
  const errors = [];
  if (area.exits && ids.size !== area.exits.length) errors.push("Exit IDs must be unique");
  if (area.entryExit && !area.exits?.some((exit) => exit.id === area.entryExit))
    errors.push("Entry must name a local exit");
  for (const item of [...area.pieces, ...area.interactives, ...area.lights]) {
    if (item.place && item.place !== "default" && !Object.hasOwn(area.places ?? {}, item.place))
      errors.push(item.id + " references missing place " + item.place);
  }
  return errors;
}

type Guide = { id: string; at: Vec3; size: Vec3; yaw: number };

export function connectionOverlay(area: Area) {
  const context = area.worldContext;
  const entry =
    area.exits?.find((exit) => exit.id === area.entryExit) ??
    (area.exits?.length === 1 ? area.exits[0] : undefined);
  const matches = context?.exits.filter((peer) => peer.address === entry?.to) ?? [];
  const anchor = matches.length === 1 ? matches[0] : undefined;
  const angle =
    anchor && entry
      ? Math.atan2(entry.out[1], entry.out[0]) - ((anchor.yaw + 180) * Math.PI) / 180
      : 0;
  const c = Math.cos(angle);
  const s = Math.sin(angle);
  const local = ([x, y, z]: Vec3): Vec3 => {
    if (!anchor || !entry) return [x / 100, z / 100, y / 100];
    const dx = (x - anchor.at[0]) / 100;
    const dz = (y - anchor.at[1]) / 100;
    return [
      entry.at[0] + dx * c - dz * s,
      entry.at[1] + (z - anchor.at[2]) / 100,
      entry.at[2] + dx * s + dz * c,
    ];
  };
  const exits = (area.exits ?? []).map((exit) => {
    const peers = context?.exits.filter((peer) => peer.address === exit.to) ?? [];
    const peer = peers.length === 1 ? peers[0] : undefined;
    const peerAt = peer && local(peer.at);
    const peerDir = peer ? (peer.yaw * Math.PI) / 180 + angle : 0;
    const conflict =
      peer &&
      anchor &&
      ((peer.to && peer.to !== (context?.subject ?? area.id) + "/" + exit.id) ||
        Math.hypot(...exit.at.map((x, i) => x - peerAt![i])) > 0.01001 ||
        Math.abs((peer.width ?? 0) / 100 - exit.width) > 0.01001 ||
        Math.abs((peer.height ?? 0) / 100 - exit.height) > 0.01001 ||
        exit.out[0] * Math.cos(peerDir) + exit.out[1] * Math.sin(peerDir) >
          -Math.cos(Math.PI / 180));
    const status = !exit.to
      ? "Planned"
      : !peer || !anchor
        ? "Unverified"
        : conflict
          ? "Conflicting"
          : "Mapped";
    return { ...exit, status };
  });
  const guides: Guide[] = [];
  if (anchor && context) {
    for (const item of [...context.areas, ...(context.nearby ?? [])]) {
      const key = "id" in item ? item.id : item.ref;
      if (key === context.subject) continue;
      guides.push({
        id: key,
        at: local(item.center),
        size: [item.size[0] / 100, item.size[2] / 100, item.size[1] / 100],
        yaw: angle,
      });
    }
  }
  return { exits, guides };
}

export function fitsAperture(exit: NamedExit, bounds: Bounds) {
  const [x0, x1, y0, y1, z0, z1] = bounds;
  const [x, y, z] = exit.at;
  const width = exit.width / 2 - 0.01;
  if (width <= 0 || Math.min(y1, y + exit.height) - Math.max(y0, y) <= 0.01) return true;
  const [nx, nz] = exit.out;
  const dx = (x0 + x1) / 2 - x;
  const dz = (z0 + z1) / 2 - z;
  const hx = (x1 - x0) / 2;
  const hz = (z1 - z0) / 2;
  const thickness = 0.035;
  return (
    Math.abs(dx) >= hx + Math.abs(nz) * width + Math.abs(nx) * thickness ||
    Math.abs(dz) >= hz + Math.abs(nx) * width + Math.abs(nz) * thickness ||
    Math.abs(dx * nx + dz * nz) >= hx * Math.abs(nx) + hz * Math.abs(nz) + thickness ||
    Math.abs(-dx * nz + dz * nx) >= hx * Math.abs(nz) + hz * Math.abs(nx) + width
  );
}

export function parseKitSummary(value: unknown) {
  return z
    .object({
      version: z.literal(1),
      default: id.optional(),
      looks: z
        .record(
          id,
          z.object({
            tint: z
              .string()
              .regex(/^#[\da-fA-F]{6}$/)
              .optional(),
          }),
        )
        .optional(),
      kits: z.record(
        id,
        z.object({
          description: z.string().optional(),
          available: z.boolean(),
          surfaces: z.partialRecord(
            surface,
            z.object({ value: id, source: z.string(), via: id.optional() }),
          ),
          pools: z.partialRecord(
            kind,
            z.record(id, z.object({ value: positive, source: z.string(), via: id.optional() })),
          ),
        }),
      ),
    })
    .parse(value);
}
