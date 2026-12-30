import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, test } from "vite-plus/test";
import type { Area } from "./types.ts";
import { buildUnrealManifest, buildWalkPlan, DEFAULT_UNREAL_CLASSES } from "./unreal.ts";

const sunkenBellPath = resolve(import.meta.dirname, "../../areas/sunken-bell.json");
function loadSunkenBell(): Area {
  return JSON.parse(readFileSync(sunkenBellPath, "utf8")) as Area;
}

describe("Unreal greybox manifest", () => {
  test("unreal.manifest: converts Sunken Bell to unmirrored cm boxes, moving doors, lift, switches, and ladder with ID labels", () => {
    const manifest = buildUnrealManifest(loadSunkenBell());

    expect(manifest.version).toBe(2);
    expect(manifest.areaId).toBe("sunken-bell");
    expect(manifest.actors.length).toBeGreaterThan(40);
    expect(manifest.lights).toHaveLength(9);

    // Every static actor has strictly positive size in cm and a unique label
    const labels = new Set<string>();
    for (const actor of manifest.actors) {
      expect(actor.size[0]).toBeGreaterThan(0);
      expect(actor.size[1]).toBeGreaterThan(0);
      expect(actor.size[2]).toBeGreaterThan(0);
      expect(labels.has(actor.label)).toBe(false);
      labels.add(actor.label);
    }

    // Stateful pieces move to manifest.doors (not static actors)
    expect(manifest.actors.some((a) => a.pieceId === "drawbridge")).toBe(false);
    expect(manifest.actors.some((a) => a.pieceId === "secret-door")).toBe(false);
    expect(manifest.doors).toHaveLength(2);

    const drawbridge = manifest.doors.find((d) => d.pieceId === "drawbridge");
    expect(drawbridge?.kind).toBe("drawbridge");
    expect(drawbridge?.mode).toBe("hinge");
    // Closed drawbridge: x [-1.5, 1.5], y [18, 23.6], z [4.4, 4.8] -> UE center (0, 460, 2080), size (300, 40, 560)
    expect(drawbridge?.closedCenter).toEqual([0, 460, 2080]);
    expect(drawbridge?.closedSize).toEqual([300, 40, 560]);
    expect(drawbridge?.openCenter).toEqual([0, 720, 1780]);
    expect(drawbridge?.openSize).toEqual([300, 560, 40]);
    expect(drawbridge?.hingePivot).toEqual([0, 440, 1800]);
    expect(drawbridge?.hingeAxis).toEqual([1, 0, 0]);
    expect(drawbridge?.hingeAngleDeg).toBe(-90);

    const secretDoor = manifest.doors.find((d) => d.pieceId === "secret-door");
    expect(secretDoor?.kind).toBe("door");
    expect(secretDoor?.mode).toBe("slide");

    // Non-mirroring check: standing at entrance facing +X (east, yaw 0),
    // UE left is -Y. The raised drawbridge must be ahead (+X) and to the left (-Y) of the entrance.
    const start = manifest.playerStart;
    expect(drawbridge!.closedCenter[0]).toBeGreaterThan(start.at[0]);
    expect(drawbridge!.closedCenter[1]).toBeLessThan(start.at[1]);

    // Bell prop stays in static actors
    const bell = manifest.actors.find((a) => a.label === "sunken-bell");
    expect(bell?.shape).toBe("cone");
    expect(bell?.center).toEqual([0, 0, 2330]);
  });

  test("unreal.interactives: emits playable lift (>= 3 m wide), switches wired to doors, and oriented climbable ladder", () => {
    const manifest = buildUnrealManifest(loadSunkenBell());

    expect(manifest.lifts).toHaveLength(1);
    const lift = manifest.lifts[0];
    expect(lift.id).toBe("tower-lift");
    expect(lift.start).toEqual([0, 0, 400]);
    expect(lift.end).toEqual([0, 0, 1800]);
    expect(lift.travelOffset).toEqual([0, 0, 1400]);
    // Must be >= 300 cm wide to bridge cleanly to tower upper floor at z=1.5 (y=150 cm)
    expect(lift.platformWidthCm).toBeGreaterThanOrEqual(300);
    expect(lift.platformDepthCm).toBeGreaterThanOrEqual(300);

    expect(manifest.switches).toHaveLength(2);
    const lever = manifest.switches.find((s) => s.id === "drawbridge-lever");
    expect(lever?.kind).toBe("lever");
    expect(lever?.at).toEqual([0, 320, 1800]);
    expect(lever?.actions).toEqual([{ target: "drawbridge", to: "open" }]);

    const brick = manifest.switches.find((s) => s.id === "secret-brick");
    expect(brick?.kind).toBe("trigger");
    expect(brick?.at).toEqual([475, -1810, 110]);
    expect(brick?.actions).toEqual([{ target: "secret-door", to: "open" }]);

    // Ladders move to manifest.ladders with bottom-center origin and front-facing yaw
    expect(manifest.actors.some((a) => a.pieceId === "secret-ladder")).toBe(false);
    expect(manifest.ladders).toHaveLength(1);
    const ladder = manifest.ladders[0];
    expect(ladder.pieceId).toBe("secret-ladder");
    expect(ladder.at).toEqual([470, -2040, 0]);
    expect(ladder.yaw).toBe(90); // south -> +Y in Unreal
    expect(ladder.heightCm).toBe(1280);
    expect(ladder.widthCm).toBe(80);
  });

  test("unreal.class-map: lets a game override actor classes and map parametric stairs without touching repo code", () => {
    const manifest = buildUnrealManifest(loadSunkenBell(), {
      classMap: {
        lift: {
          class: "/Script/ExampleGame.MyElevator",
          properties: { TopOffset: "$travelOffset", PlatformWidth: "$platformWidthCm" },
        },
        drawbridge: "/Script/ExampleGame.MyGate",
        stairs: {
          class: "/Script/ExampleGame.MyStairs",
          properties: { StepCount: "$steps", StepHeight: "$riserCm" },
        },
        gameMode: null,
      },
    });

    expect(manifest.classes.lift?.class).toBe("/Script/ExampleGame.MyElevator");
    expect(manifest.classes.lift?.properties?.TopOffset).toBe("$travelOffset");
    expect(manifest.classes.drawbridge?.class).toBe("/Script/ExampleGame.MyGate");
    expect(manifest.classes.ladder).toEqual(DEFAULT_UNREAL_CLASSES.ladder);
    expect(manifest.classes.gameMode).toBeUndefined();

    // When stairs is mapped, stair pieces emit into manifest.stairs instead of static step boxes
    expect(manifest.stairs.map((s) => s.pieceId)).toEqual([
      "west-stairs",
      "east-stairs",
      "water-stairs",
    ]);
    expect(manifest.actors.some((a) => a.pieceId === "west-stairs")).toBe(false);
    expect(manifest.stairs[0].riserCm).toBe(40);
    expect(manifest.stairs[0].widthCm).toBe(400);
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
