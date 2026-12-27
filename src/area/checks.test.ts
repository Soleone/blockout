import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, test } from "vite-plus/test";
import { checkArea } from "./checks.ts";
import { expandArea, toUnrealCoords } from "./expand.ts";
import { exportAreaHtml } from "./exportHtml.ts";
import type { Area } from "./types.ts";

const sunkenBellPath = resolve(import.meta.dirname, "../../areas/sunken-bell.json");
function loadSunkenBell(): Area {
  return JSON.parse(readFileSync(sunkenBellPath, "utf8")) as Area;
}

describe("area format and headless checks", () => {
  test("area.expand: expands Sunken Bell semantic pieces and maps coordinates to Unreal", () => {
    const area = loadSunkenBell();
    const expanded = expandArea(area);

    expect(expanded.boxes.length).toBeGreaterThan(40);
    expect(expanded.ladders).toHaveLength(1);
    expect(expanded.props).toHaveLength(1);
    expect(expanded.centers.has("tower-bridge")).toBe(true);
    expect(expanded.centers.has("drawbridge-lever")).toBe(true);
    expect(toUnrealCoords([4, 18, -12])).toEqual([400, -1200, 1800]);
  });

  test("area.sightlines: Sunken Bell passes all sightlines and detects a blocking roof", () => {
    const area = loadSunkenBell();
    const clean = checkArea(area);
    const sightlines = clean.checks.filter((c) => c.category === "sightline");
    expect(sightlines.length).toBe(7);
    expect(sightlines.every((c) => c.ok)).toBe(true);

    // Deliberately place a wall in front of the skeleton sightline from stop 2
    area.pieces.push({
      id: "blocker-wall",
      type: "box",
      bounds: [2, 8, 4, 12, -8, -4],
    });
    const broken = checkArea(area);
    const stop2 = broken.checks.find((c) => c.label === "Stop 2 sees the skeleton");
    expect(stop2?.ok).toBe(false);
    expect(stop2?.detail).toContain("blocker-wall");
  });

  test("area.traversal: Sunken Bell passes all traversal checks and broken copies fail each one", () => {
    const clean = checkArea(loadSunkenBell());
    expect(clean.checks.filter((c) => !c.ok)).toEqual([]);
    expect(clean.ok).toBe(true);

    // 1. Step too high
    const highStep = loadSunkenBell();
    const westStairs = highStep.pieces.find((p) => p.id === "west-stairs");
    if (westStairs && westStairs.type === "stairs") westStairs.riser = 0.8;
    expect(checkArea(highStep).checks.find((c) => c.id === "geo:steps")?.ok).toBe(false);

    // 2. Gap too wide to jump (widen the north gallery gap from 3 m to 7 m)
    const wideGap = loadSunkenBell();
    const eastGallery = wideGap.pieces.find((p) => p.id === "north-gallery-east");
    if (eastGallery && eastGallery.type === "bridge") eastGallery.from = [1, -16];
    expect(checkArea(wideGap).checks.find((c) => c.id === "geo:gaps")?.ok).toBe(false);

    // 3. Too little headroom (low beam over the causeway at y = 19.3, leaving 1.3 m)
    const lowCeiling = loadSunkenBell();
    lowCeiling.pieces.push({
      id: "low-beam",
      type: "box",
      bounds: [-8, -6, 19.3, 20, 9, 14],
    });
    expect(checkArea(lowCeiling).checks.find((c) => c.id === "geo:headroom")?.ok).toBe(false);

    // 4. Wall blocking the route
    const blockedRoute = loadSunkenBell();
    blockedRoute.pieces.push({
      id: "roadblock",
      type: "box",
      bounds: [-8, -7, 18, 21, 9, 14],
    });
    expect(checkArea(blockedRoute).checks.find((c) => c.id === "geo:obstruction")?.ok).toBe(false);
  });

  test("area.export: generates a self-contained single-file HTML sketch with embedded checks", () => {
    const html = exportAreaHtml(loadSunkenBell());
    expect(html).toContain("<!DOCTYPE html>");
    expect(html).toContain("The Sunken Bell");
    expect(html).toContain("drawbridge-lever");
    expect(html).toContain("Checked against the geometry");
  });
});
