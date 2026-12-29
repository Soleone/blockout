import { expandArea, stairMeasurements } from "./expand.ts";
import {
  DEFAULT_PLAYER,
  type Area,
  type Bounds,
  type ExpandedArea,
  type ExpandedBox,
  type ExpandedLadder,
  type Interactive,
  type PlayerSpec,
  type Route,
  type Vec3,
} from "./types.ts";

interface CheckResult {
  id: string;
  category:
    | "sightline"
    | "pacing"
    | "steps"
    | "gaps"
    | "headroom"
    | "obstruction"
    | "overlap"
    | "route"
    | "review"
    | "summary";
  label: string;
  focus?: { stopId: string; look?: Vec3 } | { point: Vec3 };
  detail: string;
  ok: boolean;
  warning?: true;
}

export interface CheckReport {
  areaId: string;
  ok: boolean;
  player: PlayerSpec;
  checks: CheckResult[];
  profile?: {
    points: { distance: number; height: number }[];
    stops: { name: string; distance: number }[];
    walkSeconds: number;
    heightSpan: number;
    longest?: { from: number; to: number; seconds: number };
  };
}

function dist3(a: Vec3, b: Vec3): number {
  return Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
}

function dist2XZ(a: Vec3, b: Vec3): number {
  return Math.hypot(a[0] - b[0], a[2] - b[2]);
}

function lerp3(a: Vec3, b: Vec3, t: number): Vec3 {
  return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
}

function delta(a: Vec3, b: Vec3): Vec3 {
  return [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
}

function dot(a: Vec3, b: Vec3): number {
  return a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
}

/** Slab ray-AABB intersection; returns hit distance t in [tMin, tMax] or null. */
function rayHitBox(
  origin: Vec3,
  dir: Vec3,
  box: Bounds,
  tMin: number,
  tMax: number,
): number | null {
  let lo = tMin;
  let hi = tMax;
  for (let axis = 0; axis < 3; axis++) {
    const minB = box[axis * 2];
    const maxB = box[axis * 2 + 1];
    const d = dir[axis];
    if (Math.abs(d) < 1e-8) {
      if (origin[axis] < minB || origin[axis] > maxB) return null;
    } else {
      let t1 = (minB - origin[axis]) / d;
      let t2 = (maxB - origin[axis]) / d;
      if (t1 > t2) {
        const tmp = t1;
        t1 = t2;
        t2 = tmp;
      }
      lo = Math.max(lo, t1);
      hi = Math.min(hi, t2);
      if (lo > hi) return null;
    }
  }
  return lo;
}

function boxesOverlap(a: Bounds, b: Bounds): boolean {
  return a[0] < b[1] && a[1] > b[0] && a[2] < b[3] && a[3] > b[2] && a[4] < b[5] && a[5] > b[4];
}

function activeBoxes(expanded: ExpandedArea, opened: Set<string>): ExpandedBox[] {
  return expanded.boxes.filter((b) => {
    if (!b.solid) return false;
    if (!b.state) return true;
    return opened.has(b.pieceId) ? b.state === "open" : b.state === "closed";
  });
}

function isLiftSegment(a: Vec3, b: Vec3, interactives: Interactive[]): boolean {
  return interactives.some((inter) => {
    if (inter.kind !== "lift" || !inter.to) return false;
    const forward = dist3(a, inter.at) < 1.2 && dist3(b, inter.to) < 1.2;
    const backward = dist3(a, inter.to) < 1.2 && dist3(b, inter.at) < 1.2;
    return forward || backward;
  });
}

function ladderForSegment(a: Vec3, b: Vec3, expanded: ExpandedArea): ExpandedLadder | undefined {
  if (Math.abs(a[1] - b[1]) < 1.0) return;
  return expanded.ladders.find((lad) => {
    const la: Vec3 = [lad.at[0], a[1], lad.at[1]];
    const lb: Vec3 = [lad.at[0], b[1], lad.at[1]];
    const nearXZ = dist2XZ(a, la) < 1.2 && dist2XZ(b, lb) < 1.2;
    const yLo = Math.min(a[1], b[1]);
    const yHi = Math.max(a[1], b[1]);
    return nearXZ && yLo >= lad.y[0] - 0.5 && yHi <= lad.y[1] + 0.5;
  });
}

function checkRouteReferences(area: Area): CheckResult[] {
  const routeIds = new Set(area.routes.map((route) => route.id));
  return area.stops.flatMap((stop) => {
    if (stop.route === undefined || routeIds.has(stop.route)) return [];
    return [
      {
        id: `route:${stop.id}`,
        category: "route",
        label: "Stop route",
        detail: `${stop.name} references missing route "${stop.route}"`,
        focus: { stopId: stop.id },
        ok: false,
      },
    ];
  });
}

/** Distance along a route polyline (excluding vertical lift/ladder segments). */
export function locateOnRoute(
  route: Route,
  point: Vec3,
  interactives: Interactive[],
  expanded: ExpandedArea,
): { walkDist: number; rawDist: number; segIndex: number } | null {
  let bestErr = Number.POSITIVE_INFINITY;
  let bestWalk = 0;
  let bestRaw = 0;
  let bestSeg = 0;
  let walkAcc = 0;
  let rawAcc = 0;

  for (let i = 0; i < route.points.length - 1; i++) {
    const a = route.points[i];
    const b = route.points[i + 1];
    const segLen = dist3(a, b);
    const vertical = isLiftSegment(a, b, interactives) || ladderForSegment(a, b, expanded);
    const abx = b[0] - a[0];
    const aby = b[1] - a[1];
    const abz = b[2] - a[2];
    const lenSq = abx * abx + aby * aby + abz * abz;
    const t =
      lenSq < 1e-8
        ? 0
        : Math.max(
            0,
            Math.min(
              1,
              ((point[0] - a[0]) * abx + (point[1] - a[1]) * aby + (point[2] - a[2]) * abz) / lenSq,
            ),
          );
    const proj = lerp3(a, b, t);
    const err = dist3(point, proj);
    if (err < bestErr) {
      bestErr = err;
      bestWalk = walkAcc + (vertical ? 0 : segLen * t);
      bestRaw = rawAcc + segLen * t;
      bestSeg = i;
    }
    rawAcc += segLen;
    if (!vertical) walkAcc += segLen;
  }

  return bestErr <= 1.0 ? { walkDist: bestWalk, rawDist: bestRaw, segIndex: bestSeg } : null;
}

function checkSightlines(area: Area, expanded: ExpandedArea, player: PlayerSpec): CheckResult[] {
  const results: CheckResult[] = [];
  const closedBoxes = activeBoxes(expanded, new Set());

  for (const stop of area.stops) {
    for (let idx = 0; idx < (stop.sees ?? []).length; idx++) {
      const sight = stop.sees![idx];
      const targetId = typeof sight.target === "string" ? sight.target : null;
      const targetPos = targetId ? expanded.centers.get(targetId) : (sight.target as Vec3);
      if (!targetPos) {
        results.push({
          id: `sight:${stop.id}:${idx}`,
          category: "sightline",
          focus: { stopId: stop.id },
          label: sight.label,
          detail: `Unknown target "${targetId}"`,
          ok: false,
        });
        continue;
      }

      const eye: Vec3 = [stop.at[0], stop.at[1] + player.eyeHeight, stop.at[2]];
      const dx = targetPos[0] - eye[0];
      const dy = targetPos[1] - eye[1];
      const dz = targetPos[2] - eye[2];
      const len = Math.hypot(dx, dy, dz);
      const dir: Vec3 = len > 1e-6 ? [dx / len, dy / len, dz / len] : [0, 0, 1];
      const maxT = Math.max(0.1, len - 0.7);

      let blocker: string | null = null;
      let closest = maxT;
      for (const box of closedBoxes) {
        if (targetId && box.pieceId === targetId) continue;
        const hit = rayHitBox(eye, dir, box.bounds, 0.05, closest);
        if (hit !== null) {
          blocker = box.pieceId;
          closest = hit;
        }
      }

      results.push({
        id: `sight:${stop.id}:${idx}`,
        category: "sightline",
        focus: { stopId: stop.id, look: targetPos },
        label: sight.label,
        detail: blocker ? `Blocked by ${blocker}` : "Clear",
        ok: blocker === null,
      });
    }
  }

  return results;
}

function checkPacing(
  area: Area,
  expanded: ExpandedArea,
  player: PlayerSpec,
): Pick<CheckReport, "checks" | "profile"> {
  const mainRoute = area.routes.find((r) => r.kind === "main") ?? area.routes[0];
  if (!mainRoute || mainRoute.points.length < 2) return { checks: [] };

  let walkTotal = 0;
  let distance = 0;
  const points = [{ distance, height: mainRoute.points[0][1] }];
  let hasLift = false;
  for (let i = 0; i < mainRoute.points.length - 1; i++) {
    const a = mainRoute.points[i];
    const b = mainRoute.points[i + 1];
    distance += dist3(a, b);
    points.push({ distance, height: b[1] });
    if (isLiftSegment(a, b, area.interactives)) {
      hasLift = true;
    } else if (!ladderForSegment(a, b, expanded)) {
      walkTotal += dist3(a, b);
    }
  }

  const stopDists = [{ raw: 0, distance: 0, name: "Start", point: mainRoute.points[0] }];
  for (const stop of area.stops) {
    if (stop.route && stop.route !== mainRoute.id) continue;
    const loc = locateOnRoute(mainRoute, stop.at, area.interactives, expanded);
    if (loc)
      stopDists.push({ raw: loc.rawDist, distance: loc.walkDist, name: stop.name, point: stop.at });
  }
  stopDists.push({
    raw: distance,
    distance: walkTotal,
    name: "End",
    point: mainRoute.points[mainRoute.points.length - 1],
  });
  stopDists.sort((a, b) => a.raw - b.raw);
  const heights = points.map((p) => p.height);
  const profile: NonNullable<CheckReport["profile"]> = {
    points,
    stops: stopDists.slice(1, -1).map((s) => ({ name: s.name, distance: s.raw })),
    walkSeconds: walkTotal / player.walkSpeed,
    heightSpan: Math.max(...heights) - Math.min(...heights),
  };

  const results: CheckResult[] = [];
  if (walkTotal > 0) {
    let worst = 0;
    let start = 0;
    for (let i = 1; i < stopDists.length; i++) {
      const span = stopDists[i].distance - stopDists[i - 1].distance;
      if (span > worst) {
        worst = span;
        start = i - 1;
      }
    }
    const sec = worst / player.walkSpeed;
    profile.longest = { from: stopDists[start].raw, to: stopDists[start + 1].raw, seconds: sec };
    results.push({
      id: "pacing:longest-walk",
      category: "pacing",
      focus: { point: stopDists[start].point },
      label: "Longest walk between stops",
      detail: `${Math.round(worst)} m, ${sec.toFixed(1)} s (limit ${player.maxWalkBetweenStopsSec} s) · ${stopDists[start].name} → ${stopDists[start + 1].name}`,
      ok: sec <= player.maxWalkBetweenStopsSec,
    });
  }

  results.push({
    id: "pacing:round-trip",
    category: "summary",
    label: "Main route on foot",
    detail: `${Math.round(walkTotal)} m${hasLift ? ", plus the lift" : ""}`,
    ok: true,
  });

  // Footprint & verticality summary
  let minX = Number.POSITIVE_INFINITY;
  let maxX = Number.NEGATIVE_INFINITY;
  let minY = Number.POSITIVE_INFINITY;
  let maxY = Number.NEGATIVE_INFINITY;
  let minZ = Number.POSITIVE_INFINITY;
  let maxZ = Number.NEGATIVE_INFINITY;
  for (const b of expanded.boxes) {
    if (b.tag === "hidden") continue;
    minX = Math.min(minX, b.bounds[0]);
    maxX = Math.max(maxX, b.bounds[1]);
    minY = Math.min(minY, b.bounds[2]);
    maxY = Math.max(maxY, b.bounds[3]);
    minZ = Math.min(minZ, b.bounds[4]);
    maxZ = Math.max(maxZ, b.bounds[5]);
  }
  if (Number.isFinite(minX)) {
    results.push({
      id: "summary:dimensions",
      category: "summary",
      label: "Footprint and height",
      detail: `${Math.round(maxX - minX)} × ${Math.round(maxZ - minZ)} m, ${Math.round(maxY - Math.max(0, minY))} m high`,
      ok: true,
    });
  }

  return { checks: results, profile };
}

function hasSupport(
  pos: Vec3,
  boxes: ExpandedBox[],
  interactives: Interactive[],
  player: PlayerSpec,
): number | null {
  const r = player.radius;
  let bestY: number | null = null;
  for (const box of boxes) {
    const b = box.bounds;
    if (pos[0] + r < b[0] || pos[0] - r > b[1] || pos[2] + r < b[4] || pos[2] - r > b[5]) continue;
    const top = b[3];
    if (top >= pos[1] - 0.85 && top <= pos[1] + player.maxStep + 0.15) {
      if (bestY === null || Math.abs(top - pos[1]) < Math.abs(bestY - pos[1])) {
        bestY = top;
      }
    }
  }
  if (bestY !== null) return bestY;

  // Lift platforms support the player at their start and end landings.
  for (const inter of interactives) {
    if (inter.kind !== "lift") continue;
    if (dist2XZ(pos, inter.at) <= 1.6 && Math.abs(pos[1] - inter.at[1]) <= 0.5) return inter.at[1];
    if (inter.to && dist2XZ(pos, inter.to) <= 1.6 && Math.abs(pos[1] - inter.to[1]) <= 0.5) {
      return inter.to[1];
    }
  }

  return null;
}

function bodySweepBounds(bounds: Bounds, player: PlayerSpec): Bounds {
  const [x0, x1, y0, y1, z0, z1] = bounds;
  const r = player.radius - 1e-4;
  return [x0 - r, x1 + r, y0 - player.height + 1e-4, y1 - 1e-4, z0 - r, z1 + r];
}

function ladderObstruction(
  ladder: ExpandedLadder,
  a: Vec3,
  b: Vec3,
  boxes: ExpandedBox[],
  player: PlayerSpec,
): { blocker: string; point: Vec3 } | undefined {
  const facing = { north: [0, -1], south: [0, 1], east: [1, 0], west: [-1, 0] };
  const [dx, dz] = facing[ladder.facing];
  const x = ladder.at[0] + dx * player.radius;
  const z = ladder.at[1] + dz * player.radius;
  // Landings can sit beside a cutout. Sweep onto the ladder face, up or down, then off.
  const path: Vec3[] = [a, [x, a[1], z], [x, b[1], z], b];
  for (let i = 0; i < path.length - 1; i++) {
    const from = path[i];
    const to = path[i + 1];
    const direction = delta(to, from);
    let closest = 1;
    let blocker: string | undefined;
    for (const box of boxes) {
      if (box.pieceId === ladder.pieceId) continue;
      const swept = bodySweepBounds(box.bounds, player);
      const hit = rayHitBox(from, direction, swept, 0, closest);
      if (hit === null) continue;
      closest = hit;
      blocker = box.pieceId;
    }
    if (blocker !== undefined) return { blocker, point: lerp3(from, to, closest) };
  }
}

function warning(
  id: string,
  label: string,
  detail: string,
  focus: CheckResult["focus"],
): CheckResult {
  return { id, category: "review", label, detail, focus, ok: true, warning: true };
}

function checkWallOpenings(area: Area, boxes: ExpandedBox[], player: PlayerSpec): CheckResult[] {
  const results: CheckResult[] = [];
  for (const wall of area.pieces) {
    if (wall.type !== "wall") continue;
    let reportedBarEnd = false;
    for (const [index, opening] of (wall.openings ?? []).entries()) {
      const span = opening.u[1] - opening.u[0];
      const radius = player.radius;
      if (span <= 2 * radius || opening.y[1] - opening.y[0] < player.height) continue;
      const sill = opening.y[0];
      const point = (u: number, v: number): Vec3 =>
        wall.axis === "x" ? [u, sill, v] : [v, sill, u];
      const middle = (opening.u[0] + opening.u[1]) / 2;
      const center = point(middle, (wall.v[0] + wall.v[1]) / 2);
      const label = opening.id ? `${wall.id}/${opening.id}` : wall.id;
      const location = `[${center.map((n) => n.toFixed(2)).join(", ")}]`;
      const entry = (u: number) => point(u, wall.v[0] - radius - 0.01);
      const exit = (u: number) => point(u, wall.v[1] + radius + 0.01);
      const floorBelow = ([x, y, z]: Vec3) => {
        let top = -Infinity;
        for (const { bounds: b } of boxes) {
          if (x >= b[0] && x <= b[1] && z >= b[4] && z <= b[5] && b[3] <= y + player.maxStep) {
            top = Math.max(top, b[3]);
          }
        }
        return top;
      };
      const isClear = (from: Vec3, to: Vec3) =>
        !boxes.some(
          (box) =>
            rayHitBox(from, delta(to, from), bodySweepBounds(box.bounds, player), 0, 1) !== null,
        );
      if (opening.bars && opening.bars > 0) {
        const gap = span / (opening.bars + 1) - 0.05;
        if (gap >= 2 * radius) {
          results.push(
            warning(
              `bars:${wall.id}:${index}`,
              "Barred opening",
              `${label} has a ${gap.toFixed(2)} m gap by its jamb near ${location}.`,
              { point: center },
            ),
          );
        }
        if (reportedBarEnd) continue;
        const endGap = [wall.u[0] - radius - 0.01, wall.u[1] + radius + 0.01].find((u) => {
          const a = entry(u);
          const b = exit(u);
          return Math.min(floorBelow(a), floorBelow(b)) >= sill - player.maxStep && isClear(a, b);
        });
        if (endGap !== undefined) {
          reportedBarEnd = true;
          results.push(
            warning(
              `bar-end:${wall.id}`,
              "Way around bars",
              `${label} can be bypassed around the end of ${wall.id} near ${point(
                endGap,
                center[wall.axis === "x" ? 2 : 0],
              )
                .map((n) => n.toFixed(2))
                .join(", ")}.`,
              { point: entry(endGap) },
            ),
          );
        }
        continue;
      }
      const from = entry(middle);
      const to = exit(middle);
      const low = Math.min(floorBelow(from), floorBelow(to));
      const high = Math.max(floorBelow(from), floorBelow(to));
      if (high < sill - player.maxStep || low >= sill - player.maxStep || !isClear(from, to))
        continue;
      const drop = Number.isFinite(low)
        ? `a ${(sill - low).toFixed(2)} m drop`
        : "no receiving surface";
      results.push(
        warning(
          `opening:${wall.id}:${index}`,
          "Opening at floor level",
          `${label} has ${drop} near ${location}. Review the edge in both directions.`,
          { point: center },
        ),
      );
    }
  }
  return results;
}

function eyeAt(point: Vec3, player: PlayerSpec): Vec3 {
  return [point[0], point[1] + player.eyeHeight, point[2]];
}

function clearUseRay(from: Vec3, target: Vec3, boxes: ExpandedBox[]): boolean {
  const length = dist3(from, target);
  return (
    length < 0.03 ||
    !boxes.some(
      (box) =>
        rayHitBox(from, delta(target, from), box.bounds, 0.01 / length, 1 - 0.02 / length) !== null,
    )
  );
}

function outsideFrame(eye: Vec3, look: Vec3, target: Vec3): boolean {
  const direction = delta(look, eye);
  const length = Math.hypot(...direction);
  if (length < 1e-6) return false;
  const forward: Vec3 = [direction[0] / length, direction[1] / length, direction[2] / length];
  const horizontal = Math.hypot(forward[0], forward[2]);
  const right: Vec3 =
    horizontal < 1e-6 ? [1, 0, 0] : [forward[2] / horizontal, 0, -forward[0] / horizontal];
  const up: Vec3 = [
    -forward[1] * right[2],
    forward[2] * right[0] - forward[0] * right[2],
    forward[1] * right[0],
  ];
  const offset = delta(target, eye);
  const depth = dot(offset, forward);
  const halfHeight = depth * Math.tan((35 * Math.PI) / 180);
  return (
    depth <= 0 ||
    Math.abs(dot(offset, up)) > halfHeight ||
    Math.abs(dot(offset, right)) > (halfHeight * 16) / 9
  );
}

function checkRouteReview(
  area: Area,
  expanded: ExpandedArea,
  player: PlayerSpec,
  sightlines: CheckResult[],
): CheckResult[] {
  const main = area.routes.find((r) => r.kind === "main");
  if (!main) return [];
  const results: CheckResult[] = [];
  const shortcuts = new Set(
    area.stops.filter((stop) => stop.kind === "shortcut").map((stop) => stop.route),
  );
  for (const route of area.routes) {
    if (route.kind !== "side" || route.points.length < 2 || !shortcuts.has(route.id)) continue;
    const from = locateOnRoute(main, route.points[0], area.interactives, expanded);
    const to = locateOnRoute(main, route.points.at(-1)!, area.interactives, expanded);
    if (!from || !to) continue;
    const ordinary = Math.abs(to.rawDist - from.rawDist);
    const distance = route.points
      .slice(1)
      .reduce((total, point, i) => total + dist3(route.points[i], point), 0);
    if (ordinary > 0.1 && distance >= ordinary - 0.1) {
      results.push(
        warning(
          `shortcut:${route.id}`,
          "Shortcut travel",
          `${route.id} is ${distance.toFixed(1)} m versus ${ordinary.toFixed(1)} m along the main route.`,
          { point: route.points[0] },
        ),
      );
    }
  }

  const start = area.stops.find(
    (stop) =>
      (!stop.route || stop.route === main.id) &&
      main.points[0] &&
      dist3(stop.at, main.points[0]) <= 1,
  );
  if (!start) return results;
  for (const sight of sightlines) {
    const focus = sight.focus;
    if (!sight.ok || !focus || !("stopId" in focus) || focus.stopId !== start.id || !focus.look)
      continue;
    if (outsideFrame(eyeAt(start.at, player), start.look, focus.look)) {
      results.push(
        warning(
          `frame:${sight.id}`,
          "Starting view",
          `${sight.label} lies outside the 16:9 starting frame.`,
          focus,
        ),
      );
    }
  }
  return results;
}

function optionalTriggerWarning(
  route: Route,
  trigger: Interactive,
  pos: Vec3,
  heading: Vec3,
  stop: Area["stops"][number] | undefined,
  boxes: ExpandedBox[],
  player: PlayerSpec,
): CheckResult {
  const approach = delta(trigger.at, pos);
  const forward = heading[0] * approach[0] + heading[2] * approach[2] > 0;
  const visible = clearUseRay(eyeAt(pos, player), trigger.at, boxes);
  const detail = [
    `${route.id} comes within ${dist2XZ(pos, trigger.at).toFixed(2)} m horizontally of ${trigger.id}, inside the checker's auto-use range`,
    `${forward ? "ahead" : "to the side or behind"} and ${visible ? "visible from the approach" : "occluded from the approach"}`,
  ];
  if (player.useReach !== undefined) {
    const eye = eyeAt(stop?.at ?? pos, player);
    const distance = dist3(eye, trigger.at);
    const useRay = clearUseRay(eye, trigger.at, boxes);
    const place = stop ? `use stop ${stop.id}` : "this approach";
    const withinReach = distance <= player.useReach;
    detail.push(
      `${place} is ${distance.toFixed(2)} m from the target (${player.useReach} m reach), ${withinReach && useRay ? "in clear reach" : "occluded or beyond reach"}`,
    );
  }
  if (stop && outsideFrame(eyeAt(stop.at, player), stop.look, trigger.at)) {
    detail.push(`use stop ${stop.id} faces away from the target`);
  }
  if (stop && (!stop.route || stop.route === route.id))
    detail.push("use is explicitly staged on this route");
  return warning(
    `trigger:${route.id}:${trigger.id}`,
    "Optional trigger near main route",
    detail.join(". ") + ".",
    { point: pos },
  );
}

function checkRoutesAndGeometry(
  area: Area,
  expanded: ExpandedArea,
  player: PlayerSpec,
): CheckResult[] {
  const focus: Partial<Record<CheckResult["category"], CheckResult["focus"]>> = {};
  const stepIssues: string[] = [];
  const gapIssues: string[] = [];
  const headroomIssues: string[] = [];
  const obstructionIssues: string[] = [];
  const stops = new Map(area.stops.map((stop) => [stop.id, stop]));
  const optional = new Map<string, Area["stops"][number] | undefined>();
  for (const inter of area.interactives) {
    const stop = inter.atStop ? stops.get(inter.atStop) : undefined;
    if (inter.tag === "secret" || inter.tag === "hidden" || stop?.kind === "secret")
      optional.set(inter.id, stop);
  }
  const approaches = new Map<string, { distance: number; check: CheckResult }>();

  // 1. Check declared stairs risers directly
  for (const piece of area.pieces) {
    if (piece.type !== "stairs") continue;
    const { rise: actualRiser } = stairMeasurements(piece);
    if (actualRiser > player.maxStep + 1e-4) {
      focus.steps ??= { point: piece.from };
      stepIssues.push(`${piece.id} riser ${actualRiser.toFixed(2)} m > ${player.maxStep} m`);
    }
  }

  // 2. Walk every route and verify steps, jump gaps, headroom, and obstructions
  for (const route of area.routes) {
    const opened = new Set<string>();
    let gapStart: Vec3 | null = null;
    let prevGroundY: number | null = null;
    let prevWasSupported = false;

    for (let i = 0; i < route.points.length - 1; i++) {
      const a = route.points[i];
      const b = route.points[i + 1];
      const lift = isLiftSegment(a, b, area.interactives);
      const ladder = lift ? undefined : ladderForSegment(a, b, expanded);
      if (lift || ladder) {
        if (gapStart !== null) {
          const gapDist = dist2XZ(gapStart, a);
          focus.gaps ??= { point: a };
          gapIssues.push(
            `${route.id}: unclosed ${gapDist.toFixed(1)} m gap before ${lift ? "lift" : "ladder"} near [${Math.round(a[0])},${Math.round(a[1])},${Math.round(a[2])}]`,
          );
          gapStart = null;
        }
        if (ladder) {
          const boxes = activeBoxes(expanded, opened);
          const bottom = a[1] <= b[1] ? a : b;
          const top = a[1] <= b[1] ? b : a;
          if (hasSupport(bottom, boxes, area.interactives, player) === null) {
            focus.gaps ??= { point: bottom };
            gapIssues.push(
              `${route.id}: ladder bottom has no floor support near [${Math.round(bottom[0])},${Math.round(bottom[1])},${Math.round(bottom[2])}]`,
            );
          }
          if (hasSupport(top, boxes, area.interactives, player) === null) {
            focus.gaps ??= { point: top };
            gapIssues.push(
              `${route.id}: ladder top has no floor support near [${Math.round(top[0])},${Math.round(top[1])},${Math.round(top[2])}]`,
            );
          }
          const obstruction = ladderObstruction(ladder, a, b, boxes, player);
          if (obstruction) {
            focus.obstruction ??= { point: obstruction.point };
            obstructionIssues.push(
              `${route.id}: ladder ${ladder.pieceId} hits ${obstruction.blocker} near [${obstruction.point.map((n) => n.toFixed(2)).join(", ")}]`,
            );
          }
        }
        prevWasSupported = false;
        continue;
      }

      const segLen = dist3(a, b);
      const samples = Math.max(1, Math.ceil(segLen / 0.25));
      const heading = delta(b, a);
      for (let s = 0; s <= samples; s++) {
        const pos = lerp3(a, b, s / samples);

        // Activate any nearby trigger/lever along the route (e.g. drawbridge lever, secret brick)
        for (const inter of area.interactives) {
          if (!inter.opens) continue;
          const review = route.kind === "main" && optional.has(inter.id);
          if (!review && opened.has(inter.opens)) continue;
          const distance = dist2XZ(pos, inter.at);
          if (distance > 2 || Math.abs(pos[1] - inter.at[1]) > 2.2) continue;
          if (review) {
            const key = `${route.id}:${inter.id}`;
            if (distance < (approaches.get(key)?.distance ?? Infinity)) {
              const beforeUse = new Set(opened);
              beforeUse.delete(inter.opens);
              const boxes = activeBoxes(expanded, beforeUse);
              approaches.set(key, {
                distance,
                check: optionalTriggerWarning(
                  route,
                  inter,
                  pos,
                  heading,
                  optional.get(inter.id),
                  boxes,
                  player,
                ),
              });
            }
          }
          opened.add(inter.opens);
        }

        const boxes = activeBoxes(expanded, opened);
        const groundY = hasSupport(pos, boxes, area.interactives, player);

        if (groundY !== null) {
          if (gapStart !== null) {
            const gapDist = dist2XZ(gapStart, pos);
            const rise = groundY - gapStart[1];
            if (gapDist > player.maxJumpDist + 0.05) {
              focus.gaps ??= { point: pos };
              gapIssues.push(
                `${route.id}: ${gapDist.toFixed(1)} m gap near [${Math.round(pos[0])},${Math.round(pos[1])},${Math.round(pos[2])}] (max ${player.maxJumpDist} m)`,
              );
            } else if (rise > player.maxJumpHeight + 0.05) {
              focus.gaps ??= { point: pos };
              gapIssues.push(
                `${route.id}: ${rise.toFixed(2)} m jump up near [${Math.round(pos[0])},${Math.round(pos[1])},${Math.round(pos[2])}] (max ${player.maxJumpHeight} m)`,
              );
            }
            gapStart = null;
          } else if (prevWasSupported && prevGroundY !== null) {
            const stepUp = groundY - prevGroundY;
            if (stepUp > player.maxStep + 0.05) {
              focus.steps ??= { point: pos };
              stepIssues.push(
                `${route.id}: ${stepUp.toFixed(2)} m step up near [${Math.round(pos[0])},${Math.round(pos[1])},${Math.round(pos[2])}]`,
              );
            }
          }
          prevGroundY = groundY;
          prevWasSupported = true;
        } else {
          if (gapStart === null) {
            gapStart = pos;
          }
          prevWasSupported = false;
        }

        // Body obstruction and headroom checks
        const r = player.radius;
        const baseY = groundY ?? pos[1];
        const torsoBox: Bounds = [
          pos[0] - r,
          pos[0] + r,
          baseY + player.maxStep + 0.08,
          baseY + player.height * 0.65,
          pos[2] - r,
          pos[2] + r,
        ];
        const headBox: Bounds = [
          pos[0] - r,
          pos[0] + r,
          baseY + player.height * 0.65,
          baseY + player.height - 0.05,
          pos[2] - r,
          pos[2] + r,
        ];

        for (const box of boxes) {
          if (boxesOverlap(torsoBox, box.bounds)) {
            const msg = `${route.id} hits ${box.pieceId} near [${Math.round(pos[0])},${Math.round(baseY)},${Math.round(pos[2])}]`;
            focus.obstruction ??= { point: pos };
            if (!obstructionIssues.includes(msg)) obstructionIssues.push(msg);
          } else if (boxesOverlap(headBox, box.bounds)) {
            const clearance = box.bounds[2] - baseY;
            const msg = `${route.id} low headroom (${clearance.toFixed(2)} m < ${player.height} m) under ${box.pieceId}`;
            focus.headroom ??= { point: pos };
            if (!headroomIssues.includes(msg)) headroomIssues.push(msg);
          }
        }
      }
    }

    if (gapStart !== null) {
      const end = route.points[route.points.length - 1];
      const gapDist = dist2XZ(gapStart, end);
      focus.gaps ??= { point: end };
      gapIssues.push(
        `${route.id}: unclosed ${gapDist.toFixed(1)} m gap at route end near [${Math.round(end[0])},${Math.round(end[1])},${Math.round(end[2])}]`,
      );
    }
  }

  const checks: CheckResult[] = [
    {
      id: "geo:steps",
      category: "steps",
      label: "Step height",
      detail: stepIssues.length === 0 ? `All steps <= ${player.maxStep} m` : stepIssues[0],
      ok: stepIssues.length === 0,
    },
    {
      id: "geo:gaps",
      category: "gaps",
      label: "Jumpable gaps",
      detail:
        gapIssues.length === 0
          ? `All gaps <= ${player.maxJumpDist} m across, ${player.maxJumpHeight} m up`
          : gapIssues[0],
      ok: gapIssues.length === 0,
    },
    {
      id: "geo:headroom",
      category: "headroom",
      label: "Headroom along routes",
      detail:
        headroomIssues.length === 0 ? `At least ${player.height} m everywhere` : headroomIssues[0],
      ok: headroomIssues.length === 0,
    },
    {
      id: "geo:obstruction",
      category: "obstruction",
      label: "Clear routes",
      detail:
        obstructionIssues.length === 0
          ? "No walls or floors blocking routes"
          : obstructionIssues[0],
      ok: obstructionIssues.length === 0,
    },
  ];
  return [
    ...checks.map((c) => ({ ...c, focus: focus[c.category] })),
    ...Array.from(approaches.values(), ({ check }) => check),
  ];
}

function checkCoplanarOverlaps(expanded: ExpandedArea): CheckResult {
  const EPS = 1e-3;
  const solid = activeBoxes(expanded, new Set());
  const issues: string[] = [];
  const seen = new Set<string>();
  let focus: CheckResult["focus"];

  for (let i = 0; i < solid.length; i++) {
    const a = solid[i];
    const A = a.bounds;
    for (let j = i + 1; j < solid.length; j++) {
      const b = solid[j];
      if (a.pieceId === b.pieceId) continue;
      const B = b.bounds;

      const ox = Math.min(A[1], B[1]) - Math.max(A[0], B[0]);
      const oy = Math.min(A[3], B[3]) - Math.max(A[2], B[2]);
      const oz = Math.min(A[5], B[5]) - Math.max(A[4], B[4]);
      if (ox <= EPS || oy <= EPS || oz <= EPS) continue;

      const faces: string[] = [];
      if (Math.abs(A[0] - B[0]) < EPS || Math.abs(A[1] - B[1]) < EPS) faces.push("X");
      if (Math.abs(A[2] - B[2]) < EPS || Math.abs(A[3] - B[3]) < EPS) faces.push("Y");
      if (Math.abs(A[4] - B[4]) < EPS || Math.abs(A[5] - B[5]) < EPS) faces.push("Z");
      if (faces.length === 0) continue;

      const key =
        a.pieceId < b.pieceId ? `${a.pieceId}\0${b.pieceId}` : `${b.pieceId}\0${a.pieceId}`;
      if (seen.has(key)) continue;
      seen.add(key);

      focus ??= {
        point: [
          (Math.max(A[0], B[0]) + Math.min(A[1], B[1])) / 2,
          (Math.max(A[2], B[2]) + Math.min(A[3], B[3])) / 2,
          (Math.max(A[4], B[4]) + Math.min(A[5], B[5])) / 2,
        ],
      };
      issues.push(`${a.pieceId} overlaps ${b.pieceId} on coplanar ${faces.join("/")} face`);
    }
  }

  return {
    id: "geo:overlap",
    category: "overlap",
    label: "Coplanar overlaps",
    focus,
    detail:
      issues.length === 0
        ? "No overlapping coplanar faces"
        : issues.length === 1
          ? issues[0]
          : `${issues[0]} (+${issues.length - 1} more)`,
    ok: issues.length === 0,
  };
}

export function checkArea(area: Area, playerOverrides?: Partial<PlayerSpec>): CheckReport {
  const player: PlayerSpec = { ...DEFAULT_PLAYER, ...playerOverrides };
  const expanded = expandArea(area);
  const pacing = checkPacing(area, expanded, player);
  const sightlines = checkSightlines(area, expanded, player);
  const checks: CheckResult[] = [
    ...checkRouteReferences(area),
    ...sightlines,
    ...pacing.checks,
    ...checkRoutesAndGeometry(area, expanded, player),
    checkCoplanarOverlaps(expanded),
    ...checkWallOpenings(area, activeBoxes(expanded, new Set()), player),
    ...checkRouteReview(area, expanded, player, sightlines),
  ];
  return {
    areaId: area.id,
    profile: pacing.profile,
    ok: checks.every((c) => c.ok),
    player,
    checks,
  };
}
