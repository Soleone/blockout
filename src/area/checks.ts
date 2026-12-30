import { opensOf, rules } from "./wiring.ts";
import { gateBypasses } from "./gates.ts";
import { openAtStop, usableSwitches, withinUse } from "./routeState.ts";
import { connectionErrors, fitsAperture } from "./connections.ts";
import { checkPromises, type LinkPromise } from "./promises.ts";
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

export interface CheckResult {
  id: string;
  category:
    | "sightline"
    | "pacing"
    | "steps"
    | "gaps"
    | "headroom"
    | "obstruction"
    | "overlap"
    | "world"
    | "summary";
  label: string;
  target?: string | Vec3;
  focus?: { stopId: string; look?: Vec3 } | { point: Vec3 };
  detail: string;
  ok: boolean;
}

export interface CheckReport {
  areaId: string;
  ok: boolean;
  player: PlayerSpec;
  checks: CheckResult[];
  gatePaths: { door: string; path: Vec3[]; secret: boolean }[];
  routes: {
    id: string;
    opened: string[];
    unsupportedTurns: Vec3[];
    problems: Record<string, string>;
  }[];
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

export function delta(a: Vec3, b: Vec3): Vec3 {
  return [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
}

/** Slab ray-AABB intersection; returns hit distance t in [tMin, tMax] or null. */
export function rayHitBox(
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

export function activeBoxes(expanded: ExpandedArea, opened: Set<string>): ExpandedBox[] {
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

export function onFoot(a: Vec3, b: Vec3, interactives: Interactive[], expanded: ExpandedArea) {
  return !isLiftSegment(a, b, interactives) && !ladderForSegment(a, b, expanded);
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
    const vertical = !onFoot(a, b, interactives, expanded);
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

export function sightBlocker(
  at: Vec3,
  eyeHeight: number,
  targetPos: Vec3,
  targetId: string | null,
  closedBoxes: ExpandedBox[],
) {
  const eye: Vec3 = [at[0], at[1] + eyeHeight, at[2]];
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
    for (const bounds of box.look ?? [box.bounds]) {
      const hit = rayHitBox(eye, dir, bounds, 0.05, closest);
      if (hit !== null) {
        blocker = box.pieceId;
        closest = hit;
      }
    }
  }

  return blocker;
}

function checkSightlines(area: Area, expanded: ExpandedArea, player: PlayerSpec): CheckResult[] {
  const results: CheckResult[] = [];
  for (const stop of area.stops) {
    const closedBoxes = activeBoxes(expanded, openAtStop(area, stop));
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
          target: sight.target,
          detail: `Unknown target "${targetId}"`,
          ok: false,
        });
        continue;
      }

      const blocker = sightBlocker(stop.at, player.eyeHeight, targetPos, targetId, closedBoxes);
      results.push({
        id: `sight:${stop.id}:${idx}`,
        category: "sightline",
        focus: { stopId: stop.id, look: targetPos },
        label: sight.label,
        target: sight.target,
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

/** Name several issues at once so one revision can fix them together. */
function listIssues(issues: string[]): string {
  const more = issues.length > 5 ? ` (+${issues.length - 5} more)` : "";
  return issues.slice(0, 5).join(". ") + more;
}

export function bodySweepBounds(bounds: Bounds, player: PlayerSpec): Bounds {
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

function checkRoutesAndGeometry(area: Area, expanded: ExpandedArea, player: PlayerSpec) {
  const routes: CheckReport["routes"] = [];
  const focus: Partial<Record<CheckResult["category"], CheckResult["focus"]>> = {};
  const stepIssues: string[] = [];
  const gapIssues: string[] = [];
  const headroomIssues: string[] = [];
  const obstructionIssues: string[] = [];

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
    const groups = {
      steps: stepIssues,
      gaps: gapIssues,
      headroom: headroomIssues,
      obstruction: obstructionIssues,
    };
    const counts = Object.entries(groups).map(([category, issues]) => ({
      category,
      issues,
      start: issues.length,
    }));
    const opened = new Set(route.opened);
    const switches = usableSwitches(area, route);
    const used = new Set<string>();
    const reached = new Set<string>();
    let active = activeBoxes(expanded, opened);
    const unsupportedTurns: Vec3[] = [];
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
          const boxes = active;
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
      // Both support and body tests stay inside this swept XZ rectangle.
      // Keep expansion order for overlapping floors and first-hit diagnostics.
      const margin = player.radius + 1e-8;
      const minX = Math.min(a[0], b[0]) - margin;
      const maxX = Math.max(a[0], b[0]) + margin;
      const minZ = Math.min(a[2], b[2]) - margin;
      const maxZ = Math.max(a[2], b[2]) + margin;
      const nearby = ({ bounds }: ExpandedBox) =>
        bounds[1] >= minX && bounds[0] <= maxX && bounds[5] >= minZ && bounds[4] <= maxZ;
      let boxes = active.filter(nearby);
      for (let s = 0; s <= samples; s++) {
        const pos = lerp3(a, b, s / samples);

        // Activate any nearby trigger/lever along the route (e.g. drawbridge lever, secret brick)
        let moved = false;
        for (const inter of switches) {
          if (used.has(inter.id) || !withinUse(pos, inter)) continue;
          reached.add(inter.id);
          if (!rules.use(inter, opened)) continue;
          used.add(inter.id);
          moved = true;
        }

        if (moved) {
          active = activeBoxes(expanded, opened);
          boxes = active.filter(nearby);
        }
        const groundY = hasSupport(pos, boxes, area.interactives, player);
        // A short jump can span a gap, but turning midair may require a landing.
        if (s === 0 && i > 0 && (groundY === null || Math.abs(groundY - a[1]) > player.maxStep)) {
          const prev = route.points[i - 1];
          const lengths = dist2XZ(prev, a) * dist2XZ(a, b);
          const dot = (a[0] - prev[0]) * (b[0] - a[0]) + (a[2] - prev[2]) * (b[2] - a[2]);
          if (
            lengths > 0 &&
            dot < Math.cos(Math.PI / 6) * lengths &&
            !unsupportedTurns.some((point) => dist3(point, a) < 0.01)
          )
            unsupportedTurns.push(a);
        }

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
    for (const id of route.uses ?? []) {
      if (used.has(id)) continue;
      focus.obstruction ??= { point: route.points[0] };
      obstructionIssues.push(
        reached.has(id)
          ? `${route.id} uses ${id} before what it needs is done`
          : `${route.id} never comes within reach of ${id}, which it uses`,
      );
    }
    routes.push({
      id: route.id,
      opened: [...opened],
      unsupportedTurns,
      problems: Object.fromEntries(
        counts.filter((g) => g.issues.length > g.start).map((g) => [g.category, g.issues[g.start]]),
      ),
    });
  }

  const checks: CheckResult[] = [
    {
      id: "geo:steps",
      category: "steps",
      label: "Step height",
      detail: stepIssues.length === 0 ? `All steps ≤ ${player.maxStep} m` : listIssues(stepIssues),
      ok: stepIssues.length === 0,
    },
    {
      id: "geo:gaps",
      category: "gaps",
      label: "Jumpable gaps",
      detail:
        gapIssues.length === 0
          ? `All gaps ≤ ${player.maxJumpDist} m across, ${player.maxJumpHeight} m up`
          : listIssues(gapIssues),
      ok: gapIssues.length === 0,
    },
    {
      id: "geo:headroom",
      category: "headroom",
      label: "Headroom along routes",
      detail:
        headroomIssues.length === 0
          ? `At least ${player.height} m everywhere`
          : listIssues(headroomIssues),
      ok: headroomIssues.length === 0,
    },
    {
      id: "geo:obstruction",
      category: "obstruction",
      label: "Clear routes",
      detail:
        obstructionIssues.length === 0
          ? "No walls or floors blocking routes"
          : listIssues(obstructionIssues),
      ok: obstructionIssues.length === 0,
    },
  ];
  return { routes, checks: checks.map((c) => ({ ...c, focus: focus[c.category] })) };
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
    detail: issues.length === 0 ? "No overlapping coplanar faces" : listIssues(issues),
    ok: issues.length === 0,
  };
}

export function checkArea(
  area: Area,
  playerOverrides?: Partial<PlayerSpec>,
  promises: LinkPromise[] = [],
): CheckReport {
  const player: PlayerSpec = { ...DEFAULT_PLAYER, ...playerOverrides };
  const expanded = expandArea(area);
  const pacing = checkPacing(area, expanded, player);
  const traversal = checkRoutesAndGeometry(area, expanded, player);
  const checks: CheckResult[] = [
    ...checkSightlines(area, expanded, player),
    ...pacing.checks,
    ...traversal.checks,
    checkCoplanarOverlaps(expanded),
    ...checkPromises(area, expanded, player, promises),
  ];
  const gatePaths: CheckReport["gatePaths"] = [];
  for (const [door, { path, secret }] of gateBypasses(area, expanded, player)) {
    gatePaths.push({ door, path, secret });
    if (!secret) continue;
    checks.push({
      id: "geo:bypass:" + door,
      label: "Closed door bypass",
      category: "obstruction",
      ok: false,
      focus: { point: path[1] },
      detail: `Can walk around ${door} without activating ${area.interactives.find((i) => opensOf(i).includes(door))!.id}.`,
    });
  }
  for (const stop of area.stops) {
    if (!stop.route || area.routes.some((route) => route.id === stop.route)) continue;
    checks.push({
      id: "route:" + stop.id,
      category: "obstruction",
      label: "Stop route",
      detail: `${stop.name} references missing route "${stop.route}"`,
      focus: { stopId: stop.id },
      ok: false,
    });
  }
  const errors = connectionErrors(area);
  if (area.exits || errors.length) {
    let focus: CheckResult["focus"];
    if (!errors.length) {
      for (const exit of area.exits ?? []) {
        if (exit.width < player.radius * 2 || exit.height < player.height) {
          errors.push(
            `${exit.id} is ${exit.width} × ${exit.height} m. Player needs ${player.radius * 2} × ${player.height} m`,
          );
          focus ??= { point: exit.at };
        }
        const blocker = expanded.boxes.find(
          (box) => box.state !== "open" && !fitsAperture(exit, box.bounds),
        );
        if (blocker) {
          errors.push(exit.id + " is obstructed by " + blocker.pieceId);
          focus ??= { point: exit.at };
        }
      }
    }
    checks.push({
      id: "geo:exits",
      label: "Named exits",
      focus,
      ok: !errors.length,
      category: "obstruction",
      detail: errors.join(". ") || "Declared exit apertures are clear",
    });
  }
  return {
    areaId: area.id,
    gatePaths,
    routes: traversal.routes,
    profile: pacing.profile,
    ok: checks.every((c) => c.ok),
    player,
    checks,
  };
}
