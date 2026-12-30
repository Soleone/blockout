import type { Area, Interactive, Route, Stop, Vec3 } from "./types.ts";

/** How close a route must pass for its player to use a switch. */
export function withinUse(pos: Vec3, inter: Interactive): boolean {
  return (
    Math.hypot(pos[0] - inter.at[0], pos[2] - inter.at[2]) <= 2 &&
    Math.abs(pos[1] - inter.at[1]) <= 2.2
  );
}

export function isSecretSwitch(area: Area, inter: Interactive): boolean {
  const door = area.pieces.find((p) => p.id === inter.opens);
  return (
    inter.tag === "secret" ||
    door?.tag === "secret" ||
    (!!door && "material" in door && door.material === "secret")
  );
}

/**
 * Switches the player uses on a route. A main route never uses a secret by accident:
 * it has to work for a player who missed it, unless the route names the switch.
 */
export function usableSwitches(area: Area, route: Route): Interactive[] {
  return area.interactives.filter((inter) => {
    if (!inter.opens) return false;
    if (route.uses) return route.uses.includes(inter.id);
    return route.kind !== "main" || !isSecretSwitch(area, inter);
  });
}

/** Pieces already open when the player stands at a stop, as far as its route declares them. */
export function openAtStop(area: Area, stop: Stop): Set<string> {
  const route = area.routes.find((r) => r.id === stop.route);
  const open = new Set(route?.opened);
  if (!route?.uses) return open;
  const walked = samplesUpTo(route, stop.at);
  for (const inter of usableSwitches(area, route)) {
    if (walked.some((pos) => withinUse(pos, inter))) open.add(inter.opens!);
  }
  return open;
}

/** Positions along the walk every 0.25 m, ending where it comes closest to a point. */
function samplesUpTo(route: Route, end: Vec3): Vec3[] {
  const samples = samplePath(route);
  const distance = (p: Vec3) => Math.hypot(p[0] - end[0], p[1] - end[1], p[2] - end[2]);
  const nearest = samples.reduce(
    (best, pos, i) => (distance(pos) < distance(samples[best]) - 1e-6 ? i : best),
    0,
  );
  return samples.slice(0, nearest + 1);
}

export function samplePath(route: Route): Vec3[] {
  return route.points.slice(1).flatMap((b, i) => {
    const a = route.points[i];
    const count = Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]) / 0.25);
    return Array.from({ length: count + 1 }, (_, s): Vec3 => {
      const t = count ? s / count : 0;
      return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
    });
  });
}
