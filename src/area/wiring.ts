import type { Action, Area, Interactive, Vec3 } from "./types.ts";

/**
 * What using a switch does. The set holds what is out of its first state: open pieces, and
 * lifts at their far end.
 * Exported sketches embed this function's source, so it may not use anything outside itself.
 */
export function switchRules() {
  const actions = (inter: Interactive): Action[] => [
    ...(inter.opens ? [{ target: inter.opens, to: "open" as const }] : []),
    ...(inter.does ?? []),
  ];
  const ready = (inter: Interactive, opened: ReadonlySet<string>) =>
    (inter.needs ?? []).every((need) => opened.has(need.target) === (need.is === "open"));
  const radius = (inter: Interactive) => inter.radius ?? (inter.kind === "plate" ? 0.6 : 1.5);
  return {
    actions,
    ready,
    /** How far a plate or zone reaches from its middle. */
    radius,
    /** Whether using it would move anything, as long as its needs are met. */
    changes: (inter: Interactive, opened: ReadonlySet<string>) =>
      actions(inter).some(
        ({ target, to }) => to === "toggle" || opened.has(target) !== (to === "open"),
      ),
    /** Whether everything it moves is where it puts it, which a lever shows with its handle. */
    isOn: (inter: Interactive, opened: ReadonlySet<string>) =>
      actions(inter).length > 0 &&
      actions(inter).every(({ target, to }) => opened.has(target) === (to !== "close")),
    /** Does everything the switch does, or nothing when its needs are not met. */
    use(inter: Interactive, opened: Set<string>) {
      if (!ready(inter, opened)) return false;
      for (const { target, to } of actions(inter)) {
        if (to === "open" || (to === "toggle" && !opened.has(target))) opened.add(target);
        else opened.delete(target);
      }
      return true;
    },
    /** Plates and zones work by themselves while the player stands in them. */
    stoodOn(inter: Interactive, feet: Vec3) {
      if (inter.kind !== "plate" && inter.kind !== "zone") return false;
      const [x, y, z] = inter.at;
      return Math.hypot(feet[0] - x, feet[2] - z) <= radius(inter) && Math.abs(feet[1] - y) <= 0.6;
    },
  };
}

export const rules = switchRules();

/** Everything a switch can open. A toggle counts, because its target may be closed. */
export function opensOf(inter: Interactive): string[] {
  return rules
    .actions(inter)
    .filter(({ to }) => to !== "close")
    .map(({ target }) => target);
}

/** Works without the player choosing to use it. */
export const isAutomatic = (inter: Interactive) => inter.kind === "plate" || inter.kind === "zone";

/** What an action can move: boxes with a closed and an open state, and lifts. */
export function movable(area: Area): Set<string> {
  return new Set([
    ...area.pieces.filter((p) => p.type === "box" && p.states).map((p) => p.id),
    ...area.interactives.filter((i) => i.kind === "lift" && i.to).map((i) => i.id),
  ]);
}
