import { movable, opensOf, rules } from "./wiring.ts";
import { analyzeDesign } from "./design.ts";
import {
  activeBoxes,
  bodySweepBounds,
  delta,
  locateOnRoute,
  rayHitBox,
  sightBlocker,
  type CheckReport,
} from "./checks.ts";
import { outsideFrame } from "./framing.ts";
import { wallOpenings } from "./openings.ts";
import { reachFrom } from "./reach.ts";
import { isSecretSwitch, samplePath, usableSwitches, withinUse } from "./routeState.ts";
import { connectionErrors, connectionOverlay } from "./connections.ts";
import { expandArea } from "./expand.ts";
import type { Area, ExpandedArea, PlayerSpec, Vec3 } from "./types.ts";

export interface ReviewItem {
  rule: string;
  subject: string;
  prompt: string;
  stopId?: string;
  look?: Vec3;
  point?: Vec3;
  source: "check" | "candidate" | "playtest";
  /** The designer's reason for keeping it, from the sketch's accepted findings. */
  accepted?: string;
}

/** A floor spanning two deck ends can turn an intended jump into a walk.
 * This is only a prompt. Walls, rails or deliberate alternate paths may explain it. */
function bridgeBypasses(area: Area, expanded: ExpandedArea, player: PlayerSpec): ReviewItem[] {
  const items: ReviewItem[] = [];
  const decksById = new Map(
    area.pieces
      .filter((p) => p.type === "bridge")
      .map((p) => [
        p.id,
        { axis: Math.abs(p.to[0] - p.from[0]) >= Math.abs(p.to[1] - p.from[1]) ? 0 : 4, top: p.y },
      ]),
  );
  const decks = expanded.boxes.filter((b) => decksById.get(b.pieceId)?.top === b.bounds[3]);
  for (const a of decks) {
    const axis = decksById.get(a.pieceId)!.axis;
    const cross = 4 - axis;
    for (const b of decks) {
      if (decksById.get(b.pieceId)!.axis !== axis || a.bounds[3] !== b.bounds[3]) continue;
      const end = a.bounds[axis + 1],
        start = b.bounds[axis];
      if (start - end <= player.radius * 2 || start - end > player.maxJumpDist) continue;
      const low = Math.max(a.bounds[cross], b.bounds[cross]);
      const high = Math.min(a.bounds[cross + 1], b.bounds[cross + 1]);
      if (high - low < player.radius * 2) continue;
      for (const floor of expanded.boxes) {
        const f = floor.bounds;
        if (
          !floor.solid ||
          floor.state ||
          f[3] !== a.bounds[3] ||
          f[axis] > end ||
          f[axis + 1] < start
        )
          continue;
        const width = Math.min(f[cross + 1], high) - Math.max(f[cross], low);
        if (width < player.radius * 2) continue;
        items.push({
          source: "candidate",
          rule: "bridge.bypass",
          subject: a.pieceId + " → " + b.pieceId,
          prompt:
            floor.pieceId +
            " spans the " +
            (start - end).toFixed(1) +
            " m gap along " +
            width.toFixed(1) +
            " m of deck width. Can you walk around the jump?",
        });
        break;
      }
    }
  }
  return items;
}

/** Every ordinary door, for a player who has not found any secret switch. */
function ordinaryDoors(area: Area): Set<string> {
  return new Set(area.interactives.filter((i) => !isSecretSwitch(area, i)).flatMap(opensOf));
}

function wayIn(path: Vec3[]): string {
  return path
    .slice(-4)
    .map((p) => `[${p.map((n) => +n.toFixed(1)).join(", ")}]`)
    .join(" → ");
}

/** Doors on the main route that the player can get past with the switch untouched. */
function skippedSwitches(area: Area, expanded: ExpandedArea, player: PlayerSpec): ReviewItem[] {
  const main = area.routes.find((r) => r.kind === "main");
  if (!main) return [];
  const [start] = main.points;
  /** First route point past a closed door. A door back to the start's side is a shortcut home. */
  const past = (door: string): Vec3 | undefined => {
    const closed = expanded.boxes.find((b) => b.pieceId === door && b.state === "closed");
    if (!closed) return;
    const sweep = bodySweepBounds(closed.bounds, player);
    const [x0, x1, , , z0, z1] = closed.bounds;
    const axis = x1 - x0 < z1 - z0 ? 0 : 2;
    const middle = axis === 0 ? (x0 + x1) / 2 : (z0 + z1) / 2;
    return main.points.find((to, i) => {
      if (i === 0 || (start[axis] - middle) * (to[axis] - middle) >= 0) return false;
      const from = main.points[i - 1];
      return rayHitBox(from, delta(to, from), sweep, 0, 1) !== null;
    });
  };
  const doors = new Set(usableSwitches(area, main).flatMap(opensOf));
  return [...doors].flatMap((door): ReviewItem[] => {
    const beyond = main.opened?.includes(door) ? undefined : past(door);
    if (!beyond) return [];
    const others = ordinaryDoors(area);
    others.delete(door);
    const path = reachFrom(start, area, expanded, player, others)(beyond);
    if (!path) return [];
    return [
      {
        source: "candidate",
        rule: "switch.skip",
        subject: door,
        point: path.at(-2) ?? path[0],
        prompt: `The player can get past ${door} on the main route while it is still closed. The way past ends ${wayIn(path)}. Close that way or explain the skip.`,
      },
    ];
  });
}

/** Secrets that give themselves away: reachable without their switch, or beside the main path. */
function exposedSecrets(area: Area, expanded: ExpandedArea, report: CheckReport): ReviewItem[] {
  const { player } = report;
  const main = area.routes.find((r) => r.kind === "main");
  if (!main) return [];
  const items: ReviewItem[] = [];
  const secrets = area.interactives.filter((i) => opensOf(i).length && isSecretSwitch(area, i));
  // A stop at the switch itself is where the player finds it, not what it hides.
  const guarded = area.stops.filter((stop) => {
    const opened = report.routes.find((r) => r.id === stop.route)?.opened ?? [];
    return (
      stop.kind === "secret" &&
      secrets.some((i) => opensOf(i).some((door) => opened.includes(door))) &&
      !secrets.some((i) => withinUse(stop.at, i))
    );
  });
  const pathTo = guarded.length
    ? reachFrom(main.points[0], area, expanded, player, ordinaryDoors(area))
    : undefined;
  for (const stop of guarded) {
    const path = pathTo?.(stop.at);
    if (!path) continue;
    items.push({
      source: "candidate",
      rule: "secret.reach",
      subject: stop.id,
      point: path.at(-2) ?? path[0],
      prompt: `The player can reach ${stop.name} without its switch. The way in ends ${wayIn(path)}. Close that way or explain the skip.`,
    });
  }
  const boxes = activeBoxes(expanded, new Set());
  for (const inter of secrets) {
    if (main.uses?.includes(inter.id)) continue;
    const beside = area.stops.find(
      (stop) =>
        (!stop.route || stop.route === main.id) &&
        withinUse(stop.at, inter) &&
        !sightBlocker(stop.at, player.eyeHeight, inter.at, null, boxes),
    );
    const passed = samplePath(main).find(
      (p) => withinUse(p, inter) && !sightBlocker(p, player.eyeHeight, inter.at, null, boxes),
    );
    const point = beside?.at ?? passed;
    if (!point) continue;
    items.push({
      source: "candidate",
      rule: "secret.beside",
      subject: inter.id,
      stopId: beside?.id,
      point,
      prompt: `${inter.id} is in plain reach of the main path${beside ? ` at ${beside.name}` : ""}. Is it still a secret there? Move it off the path, or say what it teaches.`,
    });
  }
  return items;
}

/** Attach the designer's reasons, and flag reasons whose finding is gone. */
function answer(area: Area, items: ReviewItem[]): ReviewItem[] {
  const open = [...(area.accepted ?? [])];
  const answered = items.map((item) => {
    const index = open.findIndex((a) => a.rule === item.rule && a.subject === item.subject);
    if (index < 0 || item.source !== "candidate") return item;
    const [{ reason }] = open.splice(index, 1);
    return { ...item, accepted: reason };
  });
  return [
    ...answered,
    ...open.map(({ rule, subject }): ReviewItem => ({
      source: "candidate",
      rule: "accepted.stale",
      subject: rule + " " + subject,
      prompt: `Nothing reports ${rule} for ${subject} any more, or it is a failed check that has to be fixed. Remove the accepted entry.`,
    })),
  ];
}

/** Keep human judgement and experimental rules out of the pass/fail contract. */
export function reviewItems(area: Area, report: CheckReport): ReviewItem[] {
  return reviewArea(area, report).items;
}

export function reviewArea(area: Area, report: CheckReport) {
  const items: ReviewItem[] = report.checks
    .filter((c) => !c.ok)
    .map((c) => ({
      source: "check",
      rule: c.id.split(":")[0] === "sight" ? "sightline" : c.id,
      subject: c.id,
      prompt: c.label + " · " + c.detail,
      ...c.focus,
    }));
  for (const { door, path } of report.gatePaths.filter((g) => !g.secret))
    items.push({
      source: "candidate",
      rule: "gate.bypass",
      subject: door,
      point: path[1],
      prompt: `The player can walk around ${door} while it is closed. Is the alternate path intentional?`,
    });
  const main = area.routes.find((r) => r.kind === "main");
  const expanded = expandArea(area);
  const { items: design, branches, landmarks } = analyzeDesign(area, expanded, report);
  items.push(
    ...bridgeBypasses(area, expanded, report.player),
    ...wallOpenings(area, activeBoxes(expanded, new Set()), report.player),
    ...skippedSwitches(area, expanded, report.player),
    ...exposedSecrets(area, expanded, report),
    ...design,
  );
  if (!main || main.points.length < 2 || area.routes.filter((r) => r.kind === "main").length !== 1)
    items.push({
      source: "candidate",
      rule: "route.main",
      subject: area.id,
      prompt: "The tour needs one main route with at least two points.",
    });
  if (area.exits?.length && !connectionErrors(area).length) {
    for (const exit of connectionOverlay(area).exits) {
      if (exit.status !== "Conflicting" && exit.status !== "Unverified") continue;
      items.push({
        source: "candidate",
        rule: "exit.connection",
        subject: exit.id,
        prompt:
          exit.status === "Conflicting"
            ? exit.id +
              " conflicts with " +
              exit.to +
              ". Check sill alignment, dimensions, facing and the return link."
            : exit.id +
              " → " +
              exit.to +
              " cannot be verified. Check the entry and refresh the BuildYard context.",
      });
    }
  }
  let start: Area["stops"][number] | undefined;
  let firstDistance = Infinity;
  for (const stop of area.stops) {
    const route = stop.route ? area.routes.find((r) => r.id === stop.route) : main;
    const target = { subject: stop.id, stopId: stop.id };
    const location = route && locateOnRoute(route, stop.at, area.interactives, expanded);
    if (route === main && location && location.rawDist < firstDistance) {
      start = stop;
      firstDistance = location.rawDist;
    }
    if (!location)
      items.push({
        ...target,
        source: "candidate",
        rule: "stop.route",
        prompt:
          stop.name +
          " is missing from its route or more than 1 m away. Check the tour and pacing.",
      });
    if (stop.kind === "secret")
      items.push({
        ...target,
        source: "playtest",
        rule: "secret.cue",
        prompt:
          "At " +
          stop.name +
          ", what clue led you here with Secrets off? Was the reward worth the detour?",
      });
    if (stop.kind === "shortcut")
      items.push({
        ...target,
        source: "playtest",
        rule: "shortcut.return",
        prompt:
          "At " +
          stop.name +
          ", did you recognize the far side? Time the return before and after unlocking.",
      });
  }
  const targets = movable(area);
  for (const item of area.interactives) {
    for (const { target } of rules.actions(item).filter((a) => !targets.has(a.target)))
      items.push({
        source: "candidate",
        rule: "switch.target",
        subject: item.id,
        prompt: item.id + " points to " + target + " without open and closed geometry.",
      });
  }
  if (!start?.sees?.length)
    items.push({
      source: "candidate",
      rule: "opening.sightline",
      subject: start?.id ?? area.id,
      stopId: start?.id,
      prompt: "No sightline is declared at the first main stop. Is the goal deliberately hidden?",
    });
  for (const check of report.checks) {
    if (!start || !check.ok || !check.focus || !("stopId" in check.focus)) continue;
    const { stopId, look } = check.focus;
    if (stopId !== start.id || !look) continue;
    const eye: Vec3 = [start.at[0], start.at[1] + report.player.eyeHeight, start.at[2]];
    if (outsideFrame(eye, start.look, look))
      items.push({
        source: "candidate",
        rule: "opening.frame",
        subject: check.id,
        stopId,
        look,
        prompt: `"${check.label}" is outside the first frame, so the player has to turn to see it. Turn the opening view or move it.`,
      });
  }
  items.push({
    source: "playtest",
    rule: "opening.read",
    subject: area.id,
    stopId: start?.id,
    prompt:
      "Before reading the brief, where would you go first? Which shape or light drew your eye?",
  });
  items.push({
    source: "playtest",
    rule: "engine.walk",
    subject: area.id,
    prompt:
      "In the game, walk the main route and detours. Record the map, build and any mismatch at jumps, landings or switches.",
  });
  return { items: answer(area, items), branches, landmarks };
}
