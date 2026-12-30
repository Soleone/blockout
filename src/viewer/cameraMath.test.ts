import { describe, expect, test } from "vite-plus/test";
import {
  advanceTour,
  MAX_ORBIT_DIST,
  MIN_ORBIT_DIST,
  WALK_PITCH_LIMIT,
  clampWalkPitch,
  lookWalkDelta,
  moveOrbitTarget,
  moveWalkPosition,
  panOrbitTarget,
  scrubRoutePos,
  stopPoseFromWalkCamera,
  zoomOrbitDist,
} from "./cameraMath.ts";

describe("cameraMath", () => {
  test("viewer.camera: zooms smoothly down to close inspection and clamps bounds", () => {
    expect(zoomOrbitDist(20, -500)).toBe(10);
    expect(zoomOrbitDist(3, -900)).toBe(MIN_ORBIT_DIST);
    expect(zoomOrbitDist(150, 500)).toBe(MAX_ORBIT_DIST);
  });

  test("viewer.camera: right-drag pan shifts orbit target in screen space", () => {
    const start: [number, number, number] = [0, 0, 0];
    // At yaw = 0, camera looks toward -Z from +Z, so camera right is +X.
    // Dragging right (+dx) moves the scene right, meaning target moves left (-X).
    const pannedRight = panOrbitTarget(start, 0, 0.5, 20, 100, 0, 600);
    expect(pannedRight[0]).toBeLessThan(0);
    expect(pannedRight[1]).toBeCloseTo(0, 5);

    // Dragging down (+dy) lifts the orbit target (+Y).
    const pannedDown = panOrbitTarget(start, 0, 0.5, 20, 0, 100, 600);
    expect(pannedDown[1]).toBeGreaterThan(0);
  });

  test("viewer.camera: WASD and Q/E move target relative to camera yaw", () => {
    const start: [number, number, number] = [0, 0, 0];
    // At yaw = 0, forward is -Z, right is +X, up is +Y.
    const moved = moveOrbitTarget(start, 0, 1, 1, 1, 2);
    expect(moved[0]).toBeCloseTo(2, 5);
    expect(moved[1]).toBeCloseTo(2, 5);
    expect(moved[2]).toBeCloseTo(-2, 5);
  });

  test("viewer.camera: walk mode WASD and Q/E move freely relative to facing yaw", () => {
    const start: [number, number, number] = [0, 1.75, 0];
    // At walk yaw = 0, camera faces +Z, right is -X, up is +Y.
    const forward = moveWalkPosition(start, 0, 0, 1, 0, 0, 3);
    expect(forward[0]).toBeCloseTo(0, 5);
    expect(forward[1]).toBeCloseTo(1.75, 5);
    expect(forward[2]).toBeCloseTo(3, 5);

    const strafeRight = moveWalkPosition(start, 0, 0, 0, 1, 1, 2);
    expect(strafeRight[0]).toBeCloseTo(-2, 5);
    expect(strafeRight[1]).toBeCloseTo(3.75, 5);
    expect(strafeRight[2]).toBeCloseTo(0, 5);

    // Diagonal input is normalized so planar distance matches step.
    const diag = moveWalkPosition(start, 0, 0, 1, 1, 0, 2);
    expect(Math.hypot(diag[0] - start[0], diag[2] - start[2])).toBeCloseTo(2, 5);

    // Looking up 30 degrees, forward climbs and strafing stays level.
    const climb = moveWalkPosition(start, 0, Math.PI / 6, 1, 0, 0, 2);
    expect(climb[1]).toBeCloseTo(2.75, 5);
    expect(climb[2]).toBeCloseTo(Math.sqrt(3), 5);
    expect(moveWalkPosition(start, 0, Math.PI / 6, 0, 1, 0, 2)[1]).toBeCloseTo(1.75, 5);
  });

  test("viewer.camera: walk mode scroll scrubs route and clamps pitch", () => {
    expect(scrubRoutePos(10, 50, -100, 1.5)).toBeCloseTo(11.5, 5);
    expect(scrubRoutePos(10, 50, 100, 1.5)).toBeCloseTo(8.5, 5);
    expect(scrubRoutePos(0.5, 50, 200, 1.5)).toBe(0);
    expect(scrubRoutePos(49.5, 50, -200, 1.5)).toBe(50);

    expect(clampWalkPitch(3)).toBe(WALK_PITCH_LIMIT);
    expect(clampWalkPitch(-3)).toBe(-WALK_PITCH_LIMIT);
  });

  test("viewer.camera: walk mode mouse look turns right on +dx and looks up on -dy", () => {
    // At yaw = 0 camera faces +Z, right is -X (negative sin(yaw)), up is +Y (positive sin(pitch)).
    const right = lookWalkDelta(0, 0, 100, 0);
    expect(right.yaw).toBeLessThan(0);
    expect(Math.sin(right.yaw)).toBeLessThan(0);

    const up = lookWalkDelta(0, 0, 0, -100);
    expect(up.pitch).toBeGreaterThan(0);

    const clamped = lookWalkDelta(0, 0, 0, -10000);
    expect(clamped.pitch).toBe(WALK_PITCH_LIMIT);
  });
});

test("viewer.tour: route playback lands on each stop once and ends at the route boundary", () => {
  const stops = [0, 2, 2, 4.25, 10];
  expect(advanceTour(0, 3, 10, stops)).toEqual({ distance: 2, hold: true });
  expect(advanceTour(2, 0.5, 10, stops)).toEqual({ distance: 2.5, hold: false });
  expect(advanceTour(2.5, 2, 10, stops)).toEqual({ distance: 4.25, hold: true });
  expect(advanceTour(9, 3, 10, [])).toEqual({ distance: 10, hold: false });
});

test("area.edit-stop: derives floor-level stop pose only from Walk-it camera", () => {
  expect(
    stopPoseFromWalkCamera({ mode: "above", position: [30, 35, 40], lookAt: [0, 10, 0] }, 1.65),
  ).toBeNull();
  expect(
    stopPoseFromWalkCamera(
      { mode: "walk", position: [2.345, 5.65, -4.123], lookAt: [2.345, 5.65, -12.123] },
      1.65,
    ),
  ).toEqual({
    at: [2.35, 4, -4.12],
    look: [2.35, 5.65, -12.12],
  });
});
