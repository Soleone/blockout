import type { Vec3 } from "@/area/types.ts";

export interface WalkFrame {
  time: number;
  feet: Vec3;
  yaw: number;
  pitch: number;
  opened: string[];
  event?: string;
  used?: string;
  cut?: boolean;
}
export interface Playthrough {
  frames: WalkFrame[];
  distance: number;
  capped: boolean;
}

export function recordWalk(start: number) {
  const frames: WalkFrame[] = [];
  const run: Playthrough = { frames, distance: 0, capped: false };
  function sample(
    now: number,
    feet: Vec3,
    yaw: number,
    pitch: number,
    opened: ReadonlySet<string>,
    event?: string,
    cut = false,
    used?: string,
  ) {
    const last = frames.at(-1);
    const time = (now - start) / 1000;
    if (last && !event && time - last.time < 0.099) return;
    // Bound memory even if the viewer is left open overnight.
    if (frames.length >= 18000) {
      run.capped = true;
      return;
    }
    if (last && !cut) run.distance += Math.hypot(feet[0] - last.feet[0], feet[2] - last.feet[2]);
    frames.push({ time, feet: [...feet], yaw, pitch, opened: [...opened], event, cut, used });
  }
  return { run, sample };
}
