import type { Vec3 } from "@/area/types.ts";

export const MIN_ORBIT_DIST = 2;
export const MAX_ORBIT_DIST = 160;

export function zoomOrbitDist(dist: number, deltaY: number): number {
  return Math.max(MIN_ORBIT_DIST, Math.min(MAX_ORBIT_DIST, dist * (1 + deltaY * 0.001)));
}

/** Screen-space pan matching Three.js OrbitControls: dragging right moves the scene right (target left). */
export function panOrbitTarget(
  target: Vec3,
  yaw: number,
  pitch: number,
  dist: number,
  dx: number,
  dy: number,
  viewportHeight: number,
  fovDeg = 38,
): Vec3 {
  const fovRad = (fovDeg * Math.PI) / 180;
  const worldPerPx = (2 * dist * Math.tan(fovRad / 2)) / Math.max(viewportHeight, 1);

  const cosY = Math.cos(yaw);
  const sinY = Math.sin(yaw);
  const cosP = Math.cos(pitch);
  const sinP = Math.sin(pitch);

  // Camera right vector in world space.
  const rx = cosY;
  const rz = -sinY;

  // Camera up vector in world space (orthogonal to look direction and right).
  const ux = -sinY * sinP;
  const uy = cosP;
  const uz = -cosY * sinP;

  const panX = -dx * worldPerPx;
  const panY = dy * worldPerPx;

  return [
    target[0] + rx * panX + ux * panY,
    target[1] + uy * panY,
    target[2] + rz * panX + uz * panY,
  ];
}

/** Ground-plane forward/strafe + vertical movement for WASD / Q,E keys. */
export function moveOrbitTarget(
  target: Vec3,
  yaw: number,
  forward: number,
  right: number,
  up: number,
  step: number,
): Vec3 {
  const cosY = Math.cos(yaw);
  const sinY = Math.sin(yaw);

  // Forward on XZ plane (camera looks from +sinY,+cosY toward target).
  const fx = -sinY;
  const fz = -cosY;
  const rx = cosY;
  const rz = -sinY;

  return [
    target[0] + (fx * forward + rx * right) * step,
    target[1] + up * step,
    target[2] + (fz * forward + rz * right) * step,
  ];
}
