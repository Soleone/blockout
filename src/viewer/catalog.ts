import { loadAreaFromDisk } from "@/annotations/api.ts";
import type { Area } from "@/area/types.ts";

export interface AreaSummary {
  id: string;
  title: string;
  brief: string;
}

const bundledModules = import.meta.glob("../../areas/*.json", { eager: true }) as Record<
  string,
  unknown
>;

function extractBundledAreas(): Map<string, Area> {
  const map = new Map<string, Area>();
  for (const [path, mod] of Object.entries(bundledModules)) {
    if (path.endsWith(".notes.json")) continue;
    const raw =
      mod && typeof mod === "object" && "default" in mod
        ? (mod as { default: unknown }).default
        : mod;
    const area = raw as Partial<Area> | undefined;
    if (area?.id && area.title && Array.isArray(area.pieces)) {
      map.set(area.id, area as Area);
    }
  }
  return map;
}

const BUNDLED_AREAS = extractBundledAreas();

export function listBundledAreas(): AreaSummary[] {
  return [...BUNDLED_AREAS.values()]
    .map((a) => ({ id: a.id, title: a.title, brief: a.brief }))
    .sort((a, b) => a.id.localeCompare(b.id));
}

export function getBundledArea(id: string): Area | undefined {
  return BUNDLED_AREAS.get(id);
}

export async function loadAreaCatalog(): Promise<AreaSummary[]> {
  try {
    const res = await fetch("/api/areas", { cache: "no-store" });
    if (res.ok && res.headers.get("content-type")?.includes("application/json")) {
      const list = (await res.json()) as AreaSummary[];
      if (Array.isArray(list) && list.length > 0) return list;
    }
  } catch {
    // Fall back to bundled areas when running without the local dev server.
  }
  return listBundledAreas();
}

export async function loadAreaById(id: string): Promise<Area | null> {
  const fromDisk = await loadAreaFromDisk(id);
  if (fromDisk) return fromDisk;
  return getBundledArea(id) ?? null;
}

const VERSION_SUFFIX = /^(.+)-v\d+$/;

/** Pick up to 3 default areas to compare, preferring version siblings (e.g. prison-v1..v3). */
export function defaultCompareIds(currentId: string, catalog: AreaSummary[], limit = 3): string[] {
  const match = VERSION_SUFFIX.exec(currentId);
  if (match) {
    const prefix = `${match[1]}-v`;
    const siblings = catalog.filter((a) => a.id.startsWith(prefix)).map((a) => a.id);
    if (siblings.length >= 2) return siblings.slice(0, limit);
  }

  // Otherwise, if any version group exists in the catalog, offer it first.
  const groups = new Map<string, string[]>();
  for (const item of catalog) {
    const m = VERSION_SUFFIX.exec(item.id);
    if (!m) continue;
    const list = groups.get(m[1]) ?? [];
    list.push(item.id);
    groups.set(m[1], list);
  }
  for (const ids of groups.values()) {
    if (ids.length >= 2) return ids.slice(0, limit);
  }

  const ordered = [currentId, ...catalog.map((a) => a.id).filter((id) => id !== currentId)];
  return ordered.slice(0, Math.min(limit, ordered.length));
}
