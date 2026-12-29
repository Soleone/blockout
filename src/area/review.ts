import { analyzeDesign } from "./design.ts";
import { locateOnRoute, type CheckReport } from "./checks.ts";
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
  for (const { door, point } of report.alternateGatePaths)
    items.push({
      source: "candidate",
      rule: "gate.bypass",
      subject: door,
      point,
      prompt: `The player can walk around ${door} while it is closed. Is the alternate path intentional?`,
    });
  const main = area.routes.find((r) => r.kind === "main");
  const expanded = expandArea(area);
  const { items: design, branches, landmarks } = analyzeDesign(area, expanded, report);
  items.push(...bridgeBypasses(area, expanded, report.player), ...design);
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
  for (const item of area.interactives) {
    if (item.opens && !area.pieces.some((p) => p.id === item.opens && p.type === "box" && p.states))
      items.push({
        source: "candidate",
        rule: "switch.target",
        subject: item.id,
        prompt: item.id + " points to " + item.opens + " without open and closed geometry.",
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
  return { items, branches, landmarks };
}
