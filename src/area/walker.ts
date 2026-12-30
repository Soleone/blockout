import type { Bounds, ExpandedLadder, Interactive, PlayerSpec, Vec3 } from "./types.ts";

export interface Walker {
  feet: Vec3;
  /** Upward speed in m/s. */
  rise: number;
  grounded: boolean;
  climbing?: boolean;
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
  elapsed: number,
): Walker {
  // The first animation frame can be stamped before the click that started the walk.
  const seconds = Math.min(0.05, Math.max(0, elapsed));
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
  // Integrate the full ballistic arc, including gravity on the launch frame.
  const ballistic = !ladder || (grounded && !input.climb);
  if (ladder && input.climb) rise = input.climb * 2.5;
  else if (ladder && !grounded) rise = 0;
  else if (grounded && input.jump) rise = (gravity * airTime) / 2;
  if (ballistic) rise -= gravity * seconds;

  const from = feet[1];
  // On the ground, follow steps down instead of hopping off each one.
  const stick = grounded && rise <= 0 && !ladder ? player.maxStep : 0;
  let to = from + rise * seconds + (ballistic ? 0.5 * gravity * seconds ** 2 : 0);
  const over = walls.filter((b) => hits([feet[0], b[2], feet[2]], b));
  const floor = Math.max(...over.map((b) => b[3]).filter((top) => top <= from + 1e-3));
  const ceiling = Math.min(
    ...over.map((b) => b[2]).filter((y) => y >= from + player.height - 1e-3),
  );
  if (to + player.height > ceiling) {
    to = ceiling - player.height;
    rise = Math.min(0, rise);
  }
  grounded = rise <= 0 && to - stick <= floor + 1e-8;
  if (grounded) {
    to = floor;
    rise = 0;
  }
  feet[1] = to;
  return { feet, rise, grounded, climbing: !!ladder && !!input.climb };
}

/**
 * The switch or lift end the player can use: lifts from beside them, everything else within
 * arm's reach, in view and not behind a wall. Embedded in exported sketches like stepWalker.
 */
export function usableFrom(
  feet: Vec3,
  eye: Vec3,
  facing: Vec3,
  interactives: Interactive[],
  opened: ReadonlySet<string>,
  solids: Bounds[],
): { inter: Interactive; at: Vec3 } | undefined {
  for (const inter of interactives) {
    if (inter.opens && opened.has(inter.opens)) continue;
    if (inter.kind === "lift") {
      const at = [inter.at, inter.to].find(
        (p) => p && Math.hypot(p[0] - feet[0], p[1] - feet[1], p[2] - feet[2]) < 1.5,
      );
      if (at) return { inter, at };
      continue;
    }
    // A lever's anchor is on the floor. Aim at its handle.
    const to = [
      inter.at[0] - eye[0],
      inter.at[1] + (inter.kind === "lever" ? 1.05 : 0) - eye[1],
      inter.at[2] - eye[2],
    ];
    const away = Math.hypot(to[0], to[1], to[2]) || 1;
    const dir = [to[0] / away, to[1] / away, to[2] / away];
    if (away > 2.4 || dir[0] * facing[0] + dir[1] * facing[1] + dir[2] * facing[2] < 0.85) continue;
    // Sketches often put a switch just inside the piece it sits on, so the last stretch is free.
    let hidden = false;
    for (let d = 0; d < away - 0.35 && !hidden; d += 0.05) {
      const [x, y, z] = [eye[0] + dir[0] * d, eye[1] + dir[1] * d, eye[2] + dir[2] * d];
      hidden = solids.some(
        (b) => x > b[0] && x < b[1] && y > b[2] && y < b[3] && z > b[4] && z < b[5],
      );
    }
    if (!hidden) return { inter, at: inter.at };
  }
  return undefined;
}

// Exported sketches embed this alongside stepWalker.
export function practiceWalk() {
  let spot: { feet: Vec3; yaw: number; pitch: number; opened: string[] } | undefined;
  let takeoff: Vec3 | undefined;
  let result = "";
  let message = "";
  let retries = 0;
  return {
    save(body: Walker, yaw: number, pitch: number, opened: ReadonlySet<string>) {
      if (!body.grounded) {
        message = "Land before saving";
        return;
      }
      spot = { feet: [...body.feet], yaw, pitch, opened: [...opened] };
      retries = 0;
      message = "Checkpoint saved";
      result = "";
    },
    retry(opened: Set<string>) {
      if (!spot) {
        message = "Save a checkpoint first";
        return;
      }
      opened.clear();
      for (const id of spot.opened) opened.add(id);
      retries++;
      takeoff = undefined;
      message = "";
      const body: Walker = { feet: [...spot.feet], rise: 0, grounded: true };
      return { body, yaw: spot.yaw, pitch: spot.pitch };
    },
    interrupt() {
      takeoff = undefined;
      message = "";
    },
    step(before: Walker, after: Walker) {
      if (after.climbing) takeoff = undefined;
      else if (before.grounded && after.rise > 0) takeoff = before.feet;
      if (!takeoff || !after.grounded) return;
      const [x, y, z] = after.feet;
      const distance = Math.hypot(x - takeoff[0], z - takeoff[2]);
      const height = y - takeoff[1];
      result =
        "Jump " +
        distance.toFixed(2) +
        " m" +
        (Math.abs(height) < 0.01
          ? ""
          : " · " + (height > 0 ? "↑ " : "↓ ") + Math.abs(height).toFixed(2) + " m");
      takeoff = undefined;
      message = "";
      return result;
    },
    status() {
      const controls = spot ? "C replace · V retry" : "C save checkpoint";
      return [message, retries ? "Attempt " + (retries + 1) : "", result, controls]
        .filter(Boolean)
        .join("  ·  ");
    },
  };
}
