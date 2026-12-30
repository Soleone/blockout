import { delta } from "./checks.ts";
import type { Vec3 } from "./types.ts";

function dot(a: Vec3, b: Vec3): number {
  return a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
}

/** Whether a target sits outside the 16:9 frame of the walk camera (70 degrees tall). */
export function outsideFrame(eye: Vec3, look: Vec3, target: Vec3): boolean {
  const direction = delta(look, eye);
  const length = Math.hypot(...direction);
  if (length < 1e-6) return false;
  const forward: Vec3 = [direction[0] / length, direction[1] / length, direction[2] / length];
  const horizontal = Math.hypot(forward[0], forward[2]);
  const right: Vec3 =
    horizontal < 1e-6 ? [1, 0, 0] : [forward[2] / horizontal, 0, -forward[0] / horizontal];
  const up: Vec3 = [
    -forward[1] * right[2],
    forward[2] * right[0] - forward[0] * right[2],
    forward[1] * right[0],
  ];
  const offset = delta(target, eye);
  const depth = dot(offset, forward);
  const halfHeight = depth * Math.tan((35 * Math.PI) / 180);
  return (
    depth <= 0 ||
    Math.abs(dot(offset, up)) > halfHeight ||
    Math.abs(dot(offset, right)) > (halfHeight * 16) / 9
  );
}
