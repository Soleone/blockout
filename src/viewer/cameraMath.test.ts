import { describe, expect, test } from "vite-plus/test";
import {
  advanceTour,
  MAX_ORBIT_DIST,
  MIN_ORBIT_DIST,
  moveOrbitTarget,
  panOrbitTarget,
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
});

test("viewer.tour: route playback lands on each stop once and ends at the route boundary", () => {
  const stops = [0, 2, 2, 4.25, 10];
  expect(advanceTour(0, 3, 10, stops)).toEqual({ distance: 2, hold: true });
  expect(advanceTour(2, 0.5, 10, stops)).toEqual({ distance: 2.5, hold: false });
  expect(advanceTour(2.5, 2, 10, stops)).toEqual({ distance: 4.25, hold: true });
  expect(advanceTour(9, 3, 10, [])).toEqual({ distance: 10, hold: false });
});
