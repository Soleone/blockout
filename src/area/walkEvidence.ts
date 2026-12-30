import { z } from "zod";
import { buildWalkPlan } from "./unreal.ts";
import type { Area, PlayerSpec, Vec3 } from "./types.ts";

export function walkInput(area: Area, player?: Partial<PlayerSpec>) {
  return JSON.stringify(["closed-gates-v1", area, buildWalkPlan(area, player).player]);
}

const evidence = z.object({
  playerSpec: z.record(z.string(), z.number()).optional(),
  routes: z
    .array(
      z.object({
        id: z.string(),
        segments: z.array(z.object({ traversal: z.object({ ok: z.boolean() }) })),
      }),
    )
    .optional(),
  areaId: z.string(),
  mapPath: z.string().startsWith("/Game/"),
  revision: z.string(),
  ok: z.boolean(),
  failures: z.array(z.string().max(1000)).max(500),
});

function parseWalk(input: unknown) {
  const result = evidence.safeParse(input);
  if (!result.success || result.data.ok !== (result.data.failures.length === 0))
    throw new Error("Invalid Unreal walk report. Choose the JSON from walk-unreal.");
  if (result.data.ok && result.data.routes?.some((r) => r.segments.some((s) => !s.traversal.ok)))
    throw new Error("Report contains failed segments marked as passing.");
  return result.data;
}

export function readWalk(input: unknown, area: Area, revision: string) {
  const walk = parseWalk(input);
  if (walk.areaId !== area.id || walk.revision !== revision)
    throw new Error("This report is stale or for another sketch or player. Run walk-unreal again.");
  return walk;
}
export type WalkEvidence = ReturnType<typeof readWalk>;

export function failurePoint(area: Area, failure: string): Vec3 | undefined {
  const hit = / at \((-?[\d.]+), (-?[\d.]+), (-?[\d.]+)\)/.exec(failure);
  if (hit && hit.slice(1).every((v) => Number.isFinite(Number(v))))
    return [Number(hit[1]) / 100, Number(hit[3]) / 100, Number(hit[2]) / 100];
  const match = /^(.+?)\[(\d+)\]:/.exec(failure);
  if (match) {
    const points = area.routes.find((r) => r.id === match[1])?.points;
    const start = points?.[Number(match[2])];
    if (!start) return;
    return start;
  }
  const piece = area.pieces.find((p) => p.id === failure);
  if (piece?.type === "stairs") return piece.from;
  if (piece?.type === "ladder") return [piece.at[0], piece.y[1], piece.at[1]];
  return area.interactives.find((i) => i.id === failure)?.at;
}

export function compareWalk(previous: unknown, current: WalkEvidence) {
  const before = parseWalk(previous);
  const a = before.playerSpec,
    b = current.playerSpec;
  if (
    !a ||
    !b ||
    Object.keys(a).length !== Object.keys(b).length ||
    Object.keys(a).some((key) => a[key] !== b[key])
  )
    throw new Error("Use reports with the same player measurements.");
  if (!before.routes?.length || !current.routes?.length)
    throw new Error("Both reports need route results.");
  function counts(route: NonNullable<WalkEvidence["routes"]>[number]) {
    return {
      failed: route.segments.filter((s) => !s.traversal.ok).length,
      total: route.segments.length,
    };
  }
  const old = new Map(before.routes.map((r) => [r.id, counts(r)]));
  const next = new Map(current.routes.map((r) => [r.id, counts(r)]));
  return {
    map: before.mapPath,
    findings: before.failures.length,
    rows: [...new Set([...old.keys(), ...next.keys()])].map((id) => ({
      id,
      before: old.get(id),
      after: next.get(id),
    })),
  };
}
