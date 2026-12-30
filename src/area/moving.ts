import type { Object3D } from "three";
import type { Clip, Pose } from "./mechanism.ts";
import type { Bounds, Interactive, Vec3 } from "./types.ts";
import type { switchRules } from "./wiring.ts";

/**
 * Where every door and lift is while it moves between its two states.
 * Exported sketches embed this function's source, so it may not use anything outside itself.
 */
export function movingPieces(clips: Clip[]) {
  const byId = new Map(clips.map((clip) => [clip.id, clip]));
  /** Seconds along the way to open, for what is neither closed nor resting. */
  const along = new Map(clips.map(({ id }) => [id, 0]));
  const poseOf = ({ id, seconds, poses }: Clip): Pose => {
    const at = seconds ? (along.get(id)! / seconds) * (poses.length - 1) : 0;
    const [a, b] = [poses[Math.floor(at)], poses[Math.ceil(at)]];
    return a.map((n, i) => n + (b[i] - n) * (at % 1)) as Pose;
  };
  const isMoving = (id: string) => {
    const clip = byId.get(id);
    return !!clip && along.get(id)! > 0 && along.get(id)! < clip.seconds;
  };
  return {
    isMoving,
    /** Moves on toward the wanted states. Without a time it is there at once. */
    step(opened: ReadonlySet<string>, seconds = Infinity) {
      for (const { id, seconds: whole } of clips) {
        const now = along.get(id)!;
        along.set(id, opened.has(id) ? Math.min(whole, now + seconds) : Math.max(0, now - seconds));
      }
    },
    /** What a body meets: a door is in the way until it is fully open, and open until fully closed. */
    settled(opened: ReadonlySet<string>) {
      const now = new Set(opened);
      for (const { id, seconds } of clips) {
        if (opened.has(id) ? along.get(id)! < seconds : along.get(id)! > 0) {
          if (opened.has(id)) now.delete(id);
          else now.add(id);
        }
      }
      return now;
    },
    /** How far a piece has moved from where it rests while closed. */
    offset(id: string): Vec3 {
      const clip = byId.get(id)!;
      const pose = poseOf(clip);
      return [pose[0] - clip.center[0], pose[1] - clip.center[1], pose[2] - clip.center[2]];
    },
    /** Puts a group of closed meshes, which keep their own places inside it, where the piece is now. */
    place(id: string, group: Object3D) {
      const clip = byId.get(id)!;
      const [x, y, z, qx, qy, qz, qw, sx, sy, sz] = poseOf(clip);
      group.quaternion.set(qx, qy, qz, qw);
      group.scale.set(sx, sy, sz);
      group.position
        .set(...clip.center)
        .multiply(group.scale)
        .applyQuaternion(group.quaternion)
        .negate();
      group.position.x += x;
      group.position.y += y;
      group.position.z += z;
    },
  };
}

/**
 * What the levers, plates and lifts of a level do for someone on foot.
 * Exported sketches embed this function's source, so it may not use anything outside itself.
 */
export function playSwitches(
  rules: ReturnType<typeof switchRules>,
  moving: ReturnType<typeof movingPieces>,
  interactives: Interactive[],
  platform: Vec3,
) {
  const lifts = interactives.filter((i) => i.kind === "lift" && i.to);
  const automatic = interactives.filter((i) => i.kind === "plate" || i.kind === "zone");
  const standingIn = new Set<string>();
  const surface = (lift: Interactive) => {
    const [x, y, z] = moving.offset(lift.id);
    return [lift.at[0] + x, lift.at[1] + y, lift.at[2] + z];
  };
  const [halfX, thick, halfZ] = [platform[0] / 2, platform[1], platform[2] / 2];
  return {
    /** What a press of the use key could do something with. */
    usable: (opened: ReadonlySet<string>) =>
      interactives.filter((i) =>
        lifts.includes(i)
          ? !moving.isMoving(i.id)
          : !automatic.includes(i) && rules.changes(i, opened),
      ),
    use(inter: Interactive, opened: Set<string>) {
      if (lifts.includes(inter)) {
        if (!opened.delete(inter.id)) opened.add(inter.id);
      } else if (!rules.use(inter, opened)) return "Nothing happens yet.";
      return inter.action;
    },
    /** One frame: plates and zones react, everything moves on, and a lift takes its rider along. */
    step(feet: Vec3, opened: Set<string>, seconds: number) {
      const used = automatic.filter((inter) => {
        if (!rules.stoodOn(inter, feet)) {
          standingIn.delete(inter.id);
          return false;
        }
        if (standingIn.has(inter.id) || !rules.ready(inter, opened)) return false;
        standingIn.add(inter.id);
        return rules.changes(inter, opened) && rules.use(inter, opened);
      });
      const ridden = lifts.find((lift) => {
        const [x, y, z] = surface(lift);
        return (
          Math.abs(feet[0] - x) <= halfX &&
          Math.abs(feet[2] - z) <= halfZ &&
          Math.abs(feet[1] - y) <= 0.1
        );
      });
      const before = ridden && moving.offset(ridden.id);
      moving.step(opened, seconds);
      const after = ridden && moving.offset(ridden.id);
      const carried = feet.map((n, i) => n + (before && after ? after[i] - before[i] : 0)) as Vec3;
      return { used, feet: carried };
    },
    platforms: () =>
      lifts.map((lift): Bounds => {
        const [x, y, z] = surface(lift);
        return [x - halfX, x + halfX, y - thick, y, z - halfZ, z + halfZ];
      }),
  };
}
