import type { Bounds, ExpandedLadder, PlayerSpec, Vec3 } from "./types.ts";

export interface Walker {
  feet: Vec3;
  /** Upward speed in m/s. */
  rise: number;
  grounded: boolean;
}

/**
 * Moves a square body the width of the player through one frame.
 * Exported sketches embed this function's source, so it may not use anything outside itself.
 */
export function stepWalker(
  walker: Walker,
  input: { move: [number, number]; jump: boolean; climb: number },
  solids: Bounds[],
  ladders: Pick<ExpandedLadder, "at" | "y">[],
  player: PlayerSpec,
  seconds: number,
): Walker {
  const r = player.radius;
  const airTime = player.maxJumpDist / player.walkSpeed;
  const gravity = (8 * player.maxJumpHeight) / airTime ** 2;
  const hits = ([x, y, z]: Vec3, b: Bounds) =>
    x + r > b[0] + 1e-4 &&
    x - r < b[1] - 1e-4 &&
    y + player.height > b[2] + 1e-4 &&
    y < b[3] - 1e-4 &&
    z + r > b[4] + 1e-4 &&
    z - r < b[5] - 1e-4;
  // A door that opened onto the player must not hold them in place.
  const walls = solids.filter((b) => !hits(walker.feet, b));

  let feet: Vec3 = [...walker.feet];
  let { rise, grounded } = walker;
  for (const axis of [0, 2] as const) {
    const distance = input.move[axis / 2] * player.walkSpeed * seconds;
    const parts = Math.max(1, Math.ceil(Math.abs(distance) / 0.05));
    for (let part = 0; part < parts; part++) {
      const next: Vec3 = [...feet];
      next[axis] += distance / parts;
      const touched = walls.filter((b) => hits(next, b));
      if (touched.length) {
        next[1] = Math.max(...touched.map((b) => b[3]));
        const canStep = grounded && next[1] - feet[1] <= player.maxStep + 1e-4;
        if (!canStep || walls.some((b) => hits(next, b))) break;
      }
      feet = next;
    }
  }

  const ladder = ladders.find(
    ({ at, y }) =>
      Math.hypot(feet[0] - at[0], feet[2] - at[1]) < 0.9 &&
      feet[1] > y[0] - 0.5 &&
      feet[1] < y[1] + 0.3,
  );
  if (ladder && input.climb) rise = input.climb * 2.5;
  else if (ladder && !grounded) rise = 0;
  else if (grounded && input.jump) rise = (gravity * airTime) / 2;
  else rise -= gravity * seconds;

  const from = feet[1];
  // On the ground, follow steps down instead of hopping off each one.
  const stick = grounded && rise <= 0 && !ladder ? player.maxStep : 0;
  let to = from + rise * seconds;
  const over = walls.filter((b) => hits([feet[0], b[2], feet[2]], b));
  const floor = Math.max(...over.map((b) => b[3]).filter((top) => top <= from + 1e-3));
  const ceiling = Math.min(
    ...over.map((b) => b[2]).filter((y) => y >= from + player.height - 1e-3),
  );
  if (to + player.height > ceiling) {
    to = ceiling - player.height;
    rise = Math.min(0, rise);
  }
  grounded = rise <= 0 && to - stick <= floor;
  if (grounded) {
    to = floor;
    rise = 0;
  }
  feet[1] = to;
  return { feet, rise, grounded };
}
