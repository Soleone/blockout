import type { Vec3 } from "@/area/types.ts";

export const MIN_ORBIT_DIST = 2;
export const MAX_ORBIT_DIST = 160;
export const WALK_PITCH_LIMIT = 1.5;
const WALK_LOOK_SENSITIVITY = 0.005;

export function clampWalkPitch(pitch: number): number {
  return Math.max(-WALK_PITCH_LIMIT, Math.min(WALK_PITCH_LIMIT, pitch));
}

/** First-person mouse look: dragging right turns right (-yaw), dragging up looks up (+pitch). */
export function lookWalkDelta(
  yaw: number,
  pitch: number,
  dx: number,
  dy: number,
  sensitivity = WALK_LOOK_SENSITIVITY,
): { yaw: number; pitch: number } {
  return {
    yaw: yaw - dx * sensitivity,
    pitch: clampWalkPitch(pitch - dy * sensitivity),
  };
}

export function zoomOrbitDist(dist: number, deltaY: number): number {
  return Math.max(MIN_ORBIT_DIST, Math.min(MAX_ORBIT_DIST, dist * (1 + deltaY * 0.001)));
}

/** First-person movement: forward follows the look direction, strafing stays level. A pitch of 0 keeps to the ground. */
export function moveWalkPosition(
  pos: Vec3,
  yaw: number,
  pitch: number,
  forward: number,
  right: number,
  up: number,
  step: number,
): Vec3 {
  const planarLen = Math.hypot(forward, right);
  const f = planarLen > 1 ? forward / planarLen : forward;
  const r = planarLen > 1 ? right / planarLen : right;

  // Walk camera faces (+sin(yaw), +cos(yaw)) on the XZ plane.
  const fx = Math.sin(yaw) * Math.cos(pitch);
  const fy = Math.sin(pitch);
  const fz = Math.cos(yaw) * Math.cos(pitch);
  // Right vector = forward x up (+Y).
  const rx = -Math.cos(yaw);
  const rz = Math.sin(yaw);

  return [
    pos[0] + (fx * f + rx * r) * step,
    pos[1] + (fy * f + up) * step,
    pos[2] + (fz * f + rz * r) * step,
  ];
}

/** Scrubs position along the main route from a wheel delta (wheel up = forward). */
export function scrubRoutePos(
  routePos: number,
  totalLen: number,
  deltaY: number,
  metersPerNotch = 1.5,
): number {
  const delta = (-deltaY / 100) * metersPerNotch;
  return Math.max(0, Math.min(totalLen, routePos + delta));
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

/** Travel in metres so unevenly spaced route vertices don't change the camera speed. */
export function advanceTour(position: number, metres: number, total: number, stops: number[]) {
  const next = stops.find((distance) => distance > position + 1e-6);
  const end = Math.min(total, position + metres);
  return next !== undefined && next <= end
    ? { distance: next, hold: true }
    : { distance: end, hold: false };
}

/** Convert a Walk-it camera pose into floor-level stop `at` and `look` coordinates. */
export function stopPoseFromWalkCamera(
  cam: { mode: "above" | "walk"; position: Vec3; lookAt: Vec3 },
  eyeHeight: number,
): { at: Vec3; look: Vec3 } | null {
  if (cam.mode !== "walk") return null;
  const r2 = (n: number) => Math.round(n * 100) / 100;
  return {
    at: [r2(cam.position[0]), r2(cam.position[1] - eyeHeight), r2(cam.position[2])],
    look: [r2(cam.lookAt[0]), r2(cam.lookAt[1]), r2(cam.lookAt[2])],
  };
}
