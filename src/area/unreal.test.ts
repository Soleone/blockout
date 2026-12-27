import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, test } from "vite-plus/test";
import type { Area } from "./types.ts";
import { buildUnrealManifest, buildWalkPlan } from "./unreal.ts";

const sunkenBellPath = resolve(import.meta.dirname, "../../areas/sunken-bell.json");
function loadSunkenBell(): Area {
  return JSON.parse(readFileSync(sunkenBellPath, "utf8")) as Area;
}

describe("Unreal greybox manifest", () => {
  test("unreal.manifest: converts Sunken Bell to unmirrored cm boxes with ID labels and initial states only", () => {
    const manifest = buildUnrealManifest(loadSunkenBell());

    expect(manifest.areaId).toBe("sunken-bell");
    expect(manifest.actors.length).toBeGreaterThan(40);
    expect(manifest.lights).toHaveLength(9);

    // Every actor has strictly positive size in cm and a unique label
    const labels = new Set<string>();
    for (const actor of manifest.actors) {
      expect(actor.size[0]).toBeGreaterThan(0);
      expect(actor.size[1]).toBeGreaterThan(0);
      expect(actor.size[2]).toBeGreaterThan(0);
      expect(labels.has(actor.label)).toBe(false);
      labels.add(actor.label);
    }

    // Stateful pieces spawn only in their closed state (one actor each)
    const drawbridges = manifest.actors.filter((a) => a.pieceId === "drawbridge");
    expect(drawbridges).toHaveLength(1);
    expect(drawbridges[0].label).toBe("drawbridge");
    // Closed drawbridge: x [-1.5, 1.5], y [18, 24], z [4, 4.4] -> UE center (0, 420, 2100), size (300, 40, 600)
    expect(drawbridges[0].center).toEqual([0, 420, 2100]);
    expect(drawbridges[0].size).toEqual([300, 40, 600]);

    const secretDoors = manifest.actors.filter((a) => a.pieceId === "secret-door");
    expect(secretDoors).toHaveLength(1);
    expect(secretDoors[0].label).toBe("secret-door");

    // Non-mirroring check: standing at entrance facing +X (east, yaw 0),
    // UE left is -Y. The raised drawbridge must be ahead (+X) and to the left (-Y) of the entrance.
    const start = manifest.playerStart;
    expect(drawbridges[0].center[0]).toBeGreaterThan(start.at[0]);
    expect(drawbridges[0].center[1]).toBeLessThan(start.at[1]);

    // Ladder and bell prop are included with their IDs
    expect(manifest.actors.some((a) => a.label === "secret-ladder")).toBe(true);
    const bell = manifest.actors.find((a) => a.label === "sunken-bell");
    expect(bell?.shape).toBe("cone");
    expect(bell?.center).toEqual([0, 0, 2330]);
  });

  test("unreal.player-start: places PlayerStart at main route start raised 96 cm facing along the tunnel", () => {
    const manifest = buildUnrealManifest(loadSunkenBell());

    // First main route point is [-23, 18, 11.5] -> UE (-2300, 1150, 1800), plus 96 cm Z
    expect(manifest.playerStart.label).toBe("sunken-bell_start");
    expect(manifest.playerStart.at).toEqual([-2300, 1150, 1896]);
    // Second main route point is [-16, 18, 11.5] -> UE (-1600, 1150, 1800) => +X => yaw 0
    expect(manifest.playerStart.yaw).toBe(0);
  });

  test("unreal.walk-plan: converts player spec, routes, lifts, ladders, and stairs to Unreal cm", () => {
    const plan = buildWalkPlan(loadSunkenBell());

    expect(plan.player).toEqual({
      radiusCm: 35,
      halfHeightCm: 95,
      heightCm: 190,
      maxStepCm: 45,
      walkSpeedCmS: 600,
      maxJumpDistCm: 500,
      maxJumpHeightCm: 90,
    });

    const main = plan.routes.find((r) => r.id === "main");
    const side = plan.routes.find((r) => r.id === "side");
    expect(main?.segments.some((s) => s.kind === "lift" && s.interactiveId === "tower-lift")).toBe(
      true,
    );
    expect(
      side?.segments.some((s) => s.kind === "ladder" && s.interactiveId === "secret-ladder"),
    ).toBe(true);
    expect(plan.stairs.map((s) => s.id)).toEqual(["west-stairs", "east-stairs", "water-stairs"]);
    expect(plan.stairs.every((s) => s.riserCm === 40 && s.bottom[2] < s.top[2])).toBe(true);
  });
});
