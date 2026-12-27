import type { Area } from "../area/types.ts";
import type { AreaNote, AreaPatch, CollectionPatch } from "./types.ts";

function jsonEqual(a: unknown, b: unknown): boolean {
  return JSON.stringify(a) === JSON.stringify(b);
}

function diffCollection<T extends { id: string }>(
  before: T[] | undefined,
  after: T[] | undefined,
): CollectionPatch<T> | undefined {
  const prev = before ?? [];
  const next = after ?? [];
  const prevById = new Map(prev.map((item) => [item.id, item]));
  const nextById = new Map(next.map((item) => [item.id, item]));

  const updated: { id: string; before: T; after: T }[] = [];
  const added: T[] = [];
  const removed: T[] = [];

  for (const item of next) {
    const old = prevById.get(item.id);
    if (!old) {
      added.push(structuredClone(item));
    } else if (!jsonEqual(old, item)) {
      updated.push({
        id: item.id,
        before: structuredClone(old),
        after: structuredClone(item),
      });
    }
  }
  for (const item of prev) {
    if (!nextById.has(item.id)) {
      removed.push(structuredClone(item));
    }
  }

  if (updated.length === 0 && added.length === 0 && removed.length === 0) {
    return undefined;
  }
  return { updated, added, removed };
}

function revertCollection<T extends { id: string }>(
  current: T[] | undefined,
  patch: CollectionPatch<T> | undefined,
): T[] | undefined {
  if (!patch) return current;
  const addedIds = new Set(patch.added.map((item) => item.id));
  const updatedById = new Map(patch.updated.map((u) => [u.id, u.before]));

  const next: T[] = [];
  const seen = new Set<string>();
  for (const item of current ?? []) {
    if (addedIds.has(item.id)) continue;
    const restored = updatedById.get(item.id);
    next.push(structuredClone(restored ?? item));
    seen.add(item.id);
  }
  for (const item of patch.removed) {
    if (!seen.has(item.id)) {
      next.push(structuredClone(item));
      seen.add(item.id);
    }
  }
  return next;
}

export function diffAreas(before: Area, after: Area): AreaPatch {
  const patch: AreaPatch = {};
  const pieces = diffCollection(before.pieces, after.pieces);
  if (pieces) patch.pieces = pieces;
  const interactives = diffCollection(before.interactives, after.interactives);
  if (interactives) patch.interactives = interactives;
  const routes = diffCollection(before.routes, after.routes);
  if (routes) patch.routes = routes;
  const stops = diffCollection(before.stops, after.stops);
  if (stops) patch.stops = stops;
  const lights = diffCollection(before.lights, after.lights);
  if (lights) patch.lights = lights;
  const views = diffCollection(before.views, after.views);
  if (views) patch.views = views;

  const scalars: NonNullable<AreaPatch["scalars"]> = {};
  if (before.title !== after.title) scalars.title = { before: before.title, after: after.title };
  if (before.brief !== after.brief) scalars.brief = { before: before.brief, after: after.brief };
  if (!jsonEqual(before.overview, after.overview)) {
    scalars.overview = {
      before: structuredClone(before.overview),
      after: structuredClone(after.overview),
    };
  }
  if (Object.keys(scalars).length > 0) patch.scalars = scalars;
  return patch;
}

export function hasPatchChanges(patch: AreaPatch): boolean {
  return Boolean(
    patch.pieces ||
    patch.interactives ||
    patch.routes ||
    patch.stops ||
    patch.lights ||
    patch.views ||
    patch.scalars,
  );
}

export function revertAreaPatch(current: Area, patch: AreaPatch): Area {
  const next: Area = structuredClone(current);
  if (patch.pieces) next.pieces = revertCollection(next.pieces, patch.pieces) ?? [];
  if (patch.interactives) {
    next.interactives = revertCollection(next.interactives, patch.interactives) ?? [];
  }
  if (patch.routes) next.routes = revertCollection(next.routes, patch.routes) ?? [];
  if (patch.stops) next.stops = revertCollection(next.stops, patch.stops) ?? [];
  if (patch.lights) next.lights = revertCollection(next.lights, patch.lights) ?? [];
  if (patch.views) next.views = revertCollection(next.views, patch.views);
  if (patch.scalars?.title) next.title = patch.scalars.title.before;
  if (patch.scalars?.brief) next.brief = patch.scalars.brief.before;
  if (patch.scalars && "overview" in patch.scalars) {
    next.overview = structuredClone(patch.scalars.overview?.before);
  }
  return next;
}

export function formatNotesAsText(area: Pick<Area, "id" | "title">, notes: AreaNote[]): string {
  const lines: string[] = [`# Notes for ${area.title} (${area.id})`];
  if (notes.length === 0) {
    lines.push("", "(No notes)");
    return lines.join("\n");
  }
  for (const note of notes) {
    const pieceLabel = note.pieceId ? `piece: ${note.pieceId}` : "piece: (none)";
    const pt = note.point.map((n) => Number(n.toFixed(2))).join(", ");
    const pos = note.camera.position.map((n) => Number(n.toFixed(2))).join(", ");
    const look = note.camera.lookAt.map((n) => Number(n.toFixed(2))).join(", ");
    lines.push(
      "",
      `- [${note.status}] ${note.id} (${pieceLabel}, point: [${pt}])`,
      `  note: ${note.text}`,
      `  view: ${note.camera.mode} from [${pos}] looking at [${look}]`,
    );
    if (note.beforeImage && !note.beforeImage.startsWith("data:")) {
      lines.push(`  beforeImage: ${note.beforeImage}`);
    }
    if (note.reply) {
      lines.push(`  reply: ${note.reply}`);
    }
  }
  return lines.join("\n");
}
