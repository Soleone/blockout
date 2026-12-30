import { checkArea, type CheckReport } from "./checks.ts";
import { reviewArea } from "./review.ts";
import type { LinkPromise } from "./promises.ts";
import type { Area, PlayerSpec, Vec3 } from "./types.ts";

export interface Snapshot {
  area: Area;
  report: CheckReport;
  review: ReturnType<typeof reviewArea>;
}

export function snapshot(
  area: Area,
  player?: Partial<PlayerSpec>,
  promises?: LinkPromise[],
): Snapshot {
  const report = checkArea(area, player, promises);
  return { area, report, review: reviewArea(area, report) };
}

interface Change {
  kind: "regression" | "improvement" | "coverage" | "changed";
  detail: string;
  stopId?: string;
  target?: string | Vec3;
}

// Match sightlines by the promise, never by their position in the stop's list.
function checks({ report }: Snapshot) {
  const results = new Map<string, CheckReport["checks"][number]>();
  for (const check of report.checks) {
    if (check.category === "summary") continue;
    // A second blocked route must surface even if another route already failed.
    if (["geo:steps", "geo:gaps", "geo:headroom", "geo:obstruction"].includes(check.id)) {
      for (const route of report.routes) {
        const issue = route.problems[check.category];
        results.set("route:" + JSON.stringify([route.id, check.id]), {
          ...check,
          ok: !issue,
          detail: issue ?? "Clear",
          label: check.label,
        });
      }
      // Declared stair risers are checked independently of any drawn path.
      if (check.id !== "geo:steps") continue;
      if (
        report.routes.some((r) => r.problems.steps && check.detail.startsWith(r.problems.steps))
      ) {
        results.set(check.id, { ...check, ok: true });
        continue;
      }
    }
    let key = check.id;
    if (check.category === "sightline" && check.focus && "stopId" in check.focus) {
      const id = check.focus.stopId;
      key = JSON.stringify([id, check.target]);
    }
    results.set(key, check);
  }
  return results;
}

export function compareReviews(before: Snapshot, after: Snapshot) {
  const changes: Change[] = [];
  const old = checks(before),
    next = checks(after);

  for (const [key, current] of next) {
    const prior = old.get(key);
    const stopId = current.focus && "stopId" in current.focus ? current.focus.stopId : undefined;
    const target = current.target;
    const name = stopId ? stopId + " · " + current.label : current.label;
    if (!current.ok && (!prior || prior.ok))
      changes.push({ kind: "regression", detail: name + " · " + current.detail, stopId, target });
    else if (current.ok && prior && !prior.ok)
      changes.push({
        kind: "improvement",
        detail: name + " now passes (was " + prior.detail + ")",
        stopId,
        target,
      });
    else if (!current.ok && prior && prior.detail !== current.detail)
      changes.push({
        kind: "changed",
        detail: "Still failing · " + name + " · " + current.detail,
        stopId,
        target,
      });
  }
  for (const [key, prior] of old) {
    if (next.has(key)) continue;
    if (prior.focus && "stopId" in prior.focus) {
      const id = prior.focus.stopId;
      if (after.area.stops.some((s) => s.id === id))
        changes.push({
          kind: "coverage",
          detail: id + " no longer checks " + prior.label,
          stopId: id,
        });
    } else if (!prior.ok && !key.startsWith("route:"))
      changes.push({ kind: "coverage", detail: prior.label + " no longer checked" });
  }
  for (const stop of before.area.stops) {
    if (!after.area.stops.some((s) => s.id === stop.id))
      changes.push({ kind: "coverage", detail: "Stop removed · " + stop.name });
  }
  for (const route of before.area.routes) {
    if (!after.area.routes.some((r) => r.id === route.id))
      changes.push({ kind: "coverage", detail: "Route removed · " + route.id });
  }
  for (const route of after.report.routes) {
    const previous = before.report.routes.find((r) => r.id === route.id);
    if (!previous) continue;
    for (const gate of previous.opened)
      if (!route.opened.includes(gate) && after.area.pieces.some((p) => p.id === gate))
        changes.push({ kind: "changed", detail: route.id + " no longer activates " + gate });
  }
  for (const branch of before.review.branches) {
    const nextBranch = after.review.branches.find((b) => b.id === branch.id);
    if (!nextBranch) continue;
    if (branch.kind !== nextBranch.kind)
      changes.push({
        kind: "changed",
        detail: `${branch.id} · ${branch.kind} → ${nextBranch.kind}`,
      });
    else if (
      branch.saved !== undefined &&
      nextBranch.saved !== undefined &&
      Math.abs(branch.saved - nextBranch.saved) >= 0.1
    )
      changes.push({
        kind: "changed",
        detail: `${branch.id} · time saved ${branch.saved.toFixed(1)} → ${nextBranch.saved.toFixed(1)} s`,
      });
  }
  for (const landmark of before.review.landmarks) {
    const now = after.review.landmarks.find((l) => l.id === landmark.id);
    if (!now) continue;
    for (const view of landmark.views) {
      const current = now.views.find((v) => v.stopId === view.stopId);
      if (!current || !!current.blocker === !!view.blocker) continue;
      const key = JSON.stringify([view.stopId, landmark.id]);
      if (old.has(key) && next.has(key)) continue;
      changes.push({
        kind: "changed",
        stopId: view.stopId,
        target: landmark.id,
        detail: `${view.stopId} · ${landmark.id} ${current.blocker ? "now blocked by " + current.blocker : "now visible"}`,
      });
    }
  }
  for (const [from, to, added] of [
    [before, after, false],
    [after, before, true],
  ] as const) {
    for (const item of from.review.items) {
      if (
        item.source !== "candidate" ||
        to.review.items.some((i) => i.rule === item.rule && i.subject === item.subject)
      )
        continue;
      const exists =
        after.area.routes.some((r) => r.id === item.subject) ||
        after.area.stops.some((s) => s.id === item.subject) ||
        after.review.landmarks.some((l) => l.id === item.subject) ||
        after.area.exits?.some((e) => e.id === item.subject) ||
        after.area.interactives.some((i) => i.id === item.subject);
      if (!added && !exists) continue;
      changes.push({
        kind: "changed",
        detail: added
          ? "Review · " + item.prompt
          : "Advisory cleared · " + item.rule + " · " + item.subject,
        stopId: after.area.stops.some((s) => s.id === item.stopId) ? item.stopId : undefined,
      });
    }
  }
  const prev = before.report.profile,
    cur = after.report.profile;
  if (prev && cur && Math.abs(prev.walkSeconds - cur.walkSeconds) >= 0.1)
    changes.push({
      kind: "changed",
      detail: `Main walk · ${prev.walkSeconds.toFixed(1)} → ${cur.walkSeconds.toFixed(1)} s`,
    });
  return changes;
}
