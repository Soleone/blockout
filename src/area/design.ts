import { opensOf } from "./wiring.ts";
import { type CheckReport, activeBoxes, locateOnRoute, onFoot, sightBlocker } from "./checks.ts";
import type { ReviewItem } from "./review.ts";
import type { Area, ExpandedArea, Vec3 } from "./types.ts";

export function analyzeDesign(area: Area, expanded: ExpandedArea, { player, routes }: CheckReport) {
  const main = area.routes.find((r) => r.kind === "main");
  const items: ReviewItem[] = [];
  for (const route of routes) {
    for (const point of route.unsupportedTurns) {
      items.push({
        rule: "route.landing",
        subject: route.id,
        source: "candidate",
        point,
        prompt: `${route.id} turns over a gap or drop at [${point.join(", ")}]. Is there room to land before changing direction?`,
      });
    }
  }
  const locate = (point: Vec3) => main && locateOnRoute(main, point, area.interactives, expanded);
  const ordered = area.stops
    .flatMap((stop) => {
      if (stop.route && stop.route !== main?.id) return [];
      const pos = locate(stop.at);
      return pos ? [{ stop, distance: pos.rawDist }] : [];
    })
    .sort((a, b) => a.distance - b.distance);
  const branches = area.routes.flatMap((route) => {
    if (!main || route.kind !== "side" || route.points.length < 2) return [];
    const start = locate(route.points[0]),
      end = locate(route.points.at(-1)!);
    const located = (at: Vec3) => locateOnRoute(route, at, area.interactives, expanded);
    const beats = area.stops.filter((s) => s.route === route.id && located(s.at));
    const opened = routes.find((r) => r.id === route.id)?.opened ?? [];
    const switches = area.interactives.filter(
      (i) => located(i.at) || opensOf(i).some((door) => opened.includes(door)),
    );
    let walk = 0;
    for (let i = 1; i < route.points.length; i++) {
      const a = route.points[i - 1],
        b = route.points[i];
      if (onFoot(a, b, area.interactives, expanded))
        walk += Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]);
    }
    const seconds = walk / player.walkSpeed;
    const saved =
      start && end
        ? Math.abs(end.walkDist - start.walkDist) / player.walkSpeed - seconds
        : undefined;
    const kind = start && end ? "rejoins" : start || end ? "spur" : "no direct link";
    const fork = start ?? end;

    const add = (rule: string, prompt: string) =>
      items.push({
        source: "candidate",
        rule,
        subject: route.id,
        stopId: beats[0]?.id,
        point: route.points[0],
        prompt: route.id + " · " + prompt,
      });
    if (!fork)
      add(
        "route.link",
        "Neither end meets the main route within 1 m. Can the player enter from another path?",
      );
    else if (!beats.length && !switches.length)
      add(
        "route.payoff",
        kind === "spur"
          ? `No stop or interaction marks the payoff for this ${seconds.toFixed(1)} s detour each way. What rewards exploring it?`
          : "The paths rejoin without a distinct stop or interaction. What makes this choice matter?",
      );
    if (start && end && saved !== undefined) {
      if (
        (beats.some((s) => s.kind === "shortcut") || switches.some((i) => opensOf(i).length)) &&
        saved < 2
      )
        add(
          "route.shortcut",
          `This link ${saved < 0 ? "adds" : "saves"} ${Math.abs(saved).toFixed(1)} s on foot. Is the return safer or easier to read?`,
        );
      const skipped = area.interactives.filter((i) => {
        const pos = locate(i.at);
        return (
          opensOf(i).length &&
          pos &&
          pos.rawDist > Math.min(start.rawDist, end.rawDist) &&
          pos.rawDist < Math.max(start.rawDist, end.rawDist) &&
          !opensOf(i).some((door) => opened.includes(door))
        );
      });
      if (skipped.length)
        add(
          "route.bypass",
          `This path goes around ${skipped.map((i) => i.label).join(", ")}. Try it before activating the switch. Is the skip intended?`,
        );
    }
    return [{ id: route.id, kind, seconds, saved, opened, stops: beats.map((s) => s.id) }];
  });
  const boxes = activeBoxes(expanded, new Set());
  const targets = new Set(
    area.stops.flatMap(
      (s) => s.sees?.flatMap((v) => (typeof v.target === "string" ? [v.target] : [])) ?? [],
    ),
  );
  const landmarks = [...targets].flatMap((id) => {
    const look = expanded.centers.get(id);
    if (!look || !ordered.length) return [];
    const views = ordered.map(({ stop }) => ({
      stopId: stop.id,
      blocker: sightBlocker(stop.at, player.eyeHeight, look, id, boxes),
    }));
    const first = views.findIndex((v) => !v.blocker);
    const hidden = views.findIndex((v, i) => i > first && !!v.blocker);
    const returns =
      first >= 0 && hidden >= 0 ? views.findIndex((v, i) => i > hidden && !v.blocker) : -1;
    let run = 0;
    for (const [i, v] of views.entries()) {
      run = v.blocker ? 0 : run + 1;
      if (run === 4) {
        items.push({
          source: "candidate",
          rule: "view.exposure",
          subject: id,
          stopId: views[i - 1].stopId,
          look,
          prompt: `${id} has a clear line from four consecutive stops starting at ${ordered[i - 3].stop.name}. Keep it for orientation or briefly hide it for a stronger reveal?`,
        });
        break;
      }
    }
    if (
      first === -1 &&
      area.stops.some((s) => s.kind === "secret" && s.sees?.some((v) => v.target === id))
    )
      items.push({
        source: "candidate",
        rule: "view.foreshadow",
        subject: id,
        stopId: ordered[0].stop.id,
        look,
        prompt: `${id} is featured at a secret but blocked from every main stop. Is there another clue to the detour?`,
      });
    return [{ id, look, views, first: views[first]?.stopId, returns: views[returns]?.stopId }];
  });
  return { items, branches, landmarks };
}
