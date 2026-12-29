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
    expect(stop2?.focus).toMatchObject({ stopId: area.stops[1].id, look: expect.any(Array) });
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

  test("area.traversal: catches unclosed gaps before ladders/lifts, unsupported ladder ends, and full-radius grazing", () => {
    // 1. Unclosed void right before a ladder (removing secret-room's y=0 floor)
    const noSecretFloor = loadSunkenBell();
    const secretRoom = noSecretFloor.pieces.find((p) => p.id === "secret-room");
    if (secretRoom && secretRoom.type === "room") {
      secretRoom.floors = secretRoom.floors?.filter((f) => f.y !== 0);
    }
    const noFloorGap = checkArea(noSecretFloor).checks.find((c) => c.id === "geo:gaps");
    expect(noFloorGap?.ok).toBe(false);
    expect(noFloorGap?.detail).toContain("before ladder");

    // 2. Unclosed void right before a lift
    const voidBeforeLift: Area = {
      id: "void-lift",
      title: "Void before lift",
      brief: "Test area",
      pieces: [{ id: "start-pad", type: "box", bounds: [-2, 2, -1, 0, -2, 2] }],
      interactives: [
        {
          id: "lift-1",
          label: "Lift",
          action: "Goes up",
          at: [5, 0, 0],
          to: [5, 6, 0],
          kind: "lift",
        },
      ],
      routes: [
        {
          id: "main",
          kind: "main",
          points: [
            [0, 0, 0],
            [5, 0.7, 0],
            [5, 6, 0],
          ],
        },
      ],
      stops: [],
      lights: [],
    };
    const liftGap = checkArea(voidBeforeLift).checks.find((c) => c.id === "geo:gaps");
    expect(liftGap?.ok).toBe(false);
    expect(liftGap?.detail).toContain("before lift");

    // 3. Ladder top ending over an open floor cutout
    const ladderTopInHole = loadSunkenBell();
    const sideRoute = ladderTopInHole.routes.find((r) => r.id === "side");
    if (sideRoute) {
      const idx = sideRoute.points.findIndex(
        (pt) => pt[0] === 4.7 && pt[1] === 12 && pt[2] === -21,
      );
      sideRoute.points[idx] = [4.7, 12, -20];
    }
    const topGap = checkArea(ladderTopInHole).checks.find((c) => c.id === "geo:gaps");
    expect(topGap?.ok).toBe(false);
    expect(topGap?.detail).toContain("ladder top has no floor support");

    // 4. Ladder bottom with no floor support (descending into a void)
    const ladderBottomVoid: Area = {
      id: "void-ladder-bottom",
      title: "Void ladder bottom",
      brief: "Test area",
      pieces: [
        { id: "upper-pad", type: "box", bounds: [-2, 2, 5.5, 6, -2, 2] },
        { id: "lad-1", type: "ladder", at: [0, 0], y: [0, 6] },
      ],
      interactives: [],
      routes: [
        {
          id: "main",
          kind: "main",
          points: [
            [0, 6, 0],
            [0, 0, 0],
          ],
        },
      ],
      stops: [],
      lights: [],
    };
    const bottomGap = checkArea(ladderBottomVoid).checks.find((c) => c.id === "geo:gaps");
    expect(bottomGap?.ok).toBe(false);
    expect(bottomGap?.detail).toContain("ladder bottom has no floor support");

    // 5. Full player.radius (0.35 m) catches torso and headroom grazes that 0.85*radius missed (0.32 m from centerline)
    const torsoGraze = loadSunkenBell();
    torsoGraze.pieces.push({
      id: "narrow-post",
      type: "box",
      bounds: [-8, -7, 18, 20, 11.82, 12.2],
    });
    expect(checkArea(torsoGraze).checks.find((c) => c.id === "geo:obstruction")?.ok).toBe(false);

    const headGraze = loadSunkenBell();
    headGraze.pieces.push({
      id: "narrow-eave",
      type: "box",
      bounds: [-8, -7, 19.4, 20, 11.82, 12.2],
    });
    expect(checkArea(headGraze).checks.find((c) => c.id === "geo:headroom")?.ok).toBe(false);
  });

  test("area.expand: stairs omit floor-level treads and stay above their lower elevation", () => {
    const area = loadSunkenBell();
    const expanded = expandArea(area);
    const waterSteps = expanded.boxes.filter((b) => b.pieceId === "water-stairs");
    expect(waterSteps.length).toBe(9);
    for (const step of waterSteps) {
      expect(step.bounds[2]).toBeGreaterThanOrEqual(0);
      expect(step.bounds[3]).toBeGreaterThan(0);
      expect(step.bounds[3]).toBeLessThan(4);
    }
  });

  test("area.traversal: detects coplanar overlapping faces and ignores clean touches or crossings", () => {
    const overlapping = loadSunkenBell();
    overlapping.pieces.push({
      id: "z-fight-slab",
      type: "box",
      bounds: [-2, 2, -0.5, 0, -2, 2],
    });
    const overlapCheck = checkArea(overlapping).checks.find((c) => c.id === "geo:overlap");
    expect(overlapCheck?.ok).toBe(false);
    expect(overlapCheck?.detail).toContain("cistern-floor");
    expect(overlapCheck?.detail).toContain("z-fight-slab");
    expect(overlapCheck?.focus).toMatchObject({ point: expect.any(Array) });

    // A box merely resting on top of the floor (touching at y=0, no volume intersection) passes
    const touching = loadSunkenBell();
    touching.pieces.push({
      id: "resting-crate",
      type: "box",
      bounds: [-2, 2, 0, 1, -2, 2],
    });
    expect(checkArea(touching).checks.find((c) => c.id === "geo:overlap")?.ok).toBe(true);
  });

  test("area.traversal: reports a stop whose named route was removed", () => {
    const area = loadSunkenBell();
    const stop = area.stops.find((s) => s.route === "side")!;
    area.routes = area.routes.filter((route) => route.id !== "side");
    expect(checkArea(area).checks).toContainEqual(
      expect.objectContaining({
        ok: false,
        detail: expect.stringContaining('"side"'),
        focus: { stopId: stop.id },
      }),
    );
  });

  test("area.traversal: sweeps the ladder shaft and offset landings against active geometry", () => {
    const area: Area = {
      id: "shaft",
      title: "Shaft",
      brief: "A shaft with a side landing",
      pieces: [
        { id: "pad", type: "box", bounds: [-2, 2, -0.4, 0, -2, 3] },
        {
          id: "floor",
          type: "room",
          bounds: [-2, 2, 3.7, 4, -2, 3],
          openSides: ["north", "south", "east", "west", "top", "bottom"],
          floors: [{ y: 4, thickness: 0.3, hole: [-0.65, 0.65, -0.25, 0.9] }],
        },
        { id: "ladder", type: "ladder", at: [0, 0], y: [0, 4], facing: "south" },
      ],
      interactives: [],
      routes: [
        {
          id: "main",
          kind: "main",
          points: [
            [0, 0, 2.5],
            [0, 0, 1.05],
            [0, 4, 1.05],
          ],
        },
      ],
      stops: [],
      lights: [],
    };
    const obstruction = () => checkArea(area).checks.find((c) => c.id === "geo:obstruction");
    expect(checkArea(area).ok).toBe(true);

    area.pieces.push({
      id: "shaft-cover",
      type: "box",
      states: { closed: [-0.8, 0.8, 2, 2.12, -0.2, 0.91], open: [2.1, 3, 2, 2.12, -0.2, 0.91] },
    });
    expect(obstruction()).toMatchObject({
      ok: false,
      detail: expect.stringContaining("shaft-cover"),
    });
    area.interactives.push({
      id: "release",
      kind: "lever",
      at: [0, 1, 2.5],
      label: "Release",
      action: "Uncover the shaft",
      opens: "shaft-cover",
    });
    expect(obstruction()?.ok).toBe(true);

    area.pieces.pop();
    area.routes[0].points.shift();
    for (const y of [0, 4]) {
      area.pieces.push({
        id: "landing-post",
        type: "box",
        bounds: [0.25, 0.5, y, y + 2, 0.72, 0.82],
      });
      expect(obstruction()).toMatchObject({
        ok: false,
        detail: expect.stringContaining("landing-post"),
      });
      area.pieces.pop();
    }
  });

  test("area.traversal: warns about exposed sills and walkable gaps around declared bars", () => {
    const area: Area = {
      id: "openings",
      title: "Openings",
      brief: "Boundary review",
      pieces: [
        { id: "deck", type: "box", bounds: [-4, 4, -0.4, 0, -3, 0] },
        { id: "lower-deck", type: "box", bounds: [-4, 4, -3.4, -3, 0, 3] },
      ],
      interactives: [],
      routes: [],
      stops: [],
      lights: [],
    };
    const boundary = {
      id: "boundary",
      type: "wall",
      axis: "x",
      u: [-2, 2],
      y: [0, 3],
      v: [0, 0.2],
      openings: [{ id: "opening", u: [-1.4, 1.4], y: [0, 2.4] }],
    } satisfies Extract<Area["pieces"][number], { type: "wall" }>;
    area.pieces.push(boundary);
    const warnings = () => checkArea(area).checks.filter((check) => check.warning);
    expect(checkArea(area).ok).toBe(true);
    expect(warnings()).toContainEqual(
      expect.objectContaining({ detail: expect.stringContaining("3.00 m drop") }),
    );

    area.pieces.push({ id: "guardrail", type: "box", bounds: [-2, 2, 0, 1, 0.24, 0.3] });
    expect(warnings()).toEqual([]);
    area.pieces.pop();

    area.pieces[1] = { id: "receiving-deck", type: "box", bounds: [-4, 4, -0.4, 0, 0, 3] };
    expect(warnings()).toEqual([]);
    area.pieces[2] = { ...boundary, openings: [{ ...boundary.openings[0], bars: 2 }] };
    expect(warnings().map((check) => check.label)).toEqual(["Barred opening", "Way around bars"]);
    area.pieces[2] = { ...boundary, openings: [{ ...boundary.openings[0], y: [1, 2], bars: 6 }] };
    expect(warnings()).toEqual([]);
  });

  test("area.traversal: distinguishes auto-use proximity from an occluded switch and a staged use", () => {
    const area: Area = {
      id: "optional-switch",
      title: "Optional switch",
      brief: "Trigger review",
      pieces: [
        { id: "floor", type: "box", bounds: [-2, 5, -0.3, 0, -2, 3] },
        { id: "wall", type: "box", bounds: [-2, 5, 0, 3, 0.55, 0.65] },
      ],
      interactives: [
        {
          id: "trigger",
          kind: "trigger",
          tag: "secret",
          at: [2, 1.3, 1],
          opens: "panel",
          label: "Trigger",
          action: "Open panel",
        },
      ],
      routes: [
        {
          id: "main",
          kind: "main",
          points: [
            [0, 0, 0],
            [4, 0, 0],
          ],
        },
      ],
      stops: [],
      lights: [],
    };
    const report = () => checkArea(area, { useReach: 2.5 });
    expect(report().ok).toBe(true);
    expect(report().checks.find((check) => check.warning)?.detail).toContain(
      "occluded from the approach",
    );
    area.pieces.pop();
    area.stops.push({
      id: "practice",
      name: "Practice",
      text: "Try the panel",
      kind: "secret",
      route: "main",
      at: [2, 0, 0],
      look: [2, 1.3, 1],
    });
    area.interactives[0].atStop = "practice";
    expect(report().checks.find((check) => check.warning)?.detail).toMatch(
      /in clear reach.*explicitly staged/,
    );
  });

  test("area.sightlines: flags an unobstructed promise outside the first frame and a longer shortcut", () => {
    const area: Area = {
      id: "reviews",
      title: "Reviews",
      brief: "Framing and shortcuts",
      pieces: [{ id: "floor", type: "box", bounds: [-9, 9, -0.3, 0, -2, 10] }],
      interactives: [],
      lights: [],
      routes: [
        {
          id: "main",
          kind: "main",
          points: [
            [0, 0, 0],
            [0, 0, 6],
          ],
        },
        {
          id: "detour",
          kind: "side",
          points: [
            [0, 0, 0],
            [2, 0, 3],
            [0, 0, 6],
          ],
        },
      ],
      stops: [
        {
          id: "start",
          name: "Start",
          at: [0, 0, 0],
          look: [0, 1.75, 4],
          text: "Start",
          sees: [{ label: "Far side", target: [5, 1.75, 1] }],
        },
        {
          id: "detour-stop",
          name: "Shortcut",
          kind: "shortcut",
          route: "detour",
          at: [2, 0, 3],
          look: [0, 1.75, 6],
          text: "Shortcut",
        },
      ],
    };
    const report = checkArea(area);
    expect(report.ok).toBe(true);
    expect(report.checks.filter((check) => check.warning).map((check) => check.label)).toEqual([
      "Shortcut travel",
      "Starting view",
    ]);
    area.stops[0].look = [5, 1.75, 1];
    expect(
      checkArea(area)
        .checks.filter((check) => check.warning)
        .map((check) => check.label),
    ).toEqual(["Shortcut travel"]);
  });

  test("area.export: generates a self-contained single-file HTML sketch with embedded checks", () => {
    const html = exportAreaHtml(loadSunkenBell());
    expect(html).toContain("<!DOCTYPE html>");
    expect(html).toContain("The Sunken Bell");
    expect(html).toContain("drawbridge-lever");
    expect(html).toContain("Checked against the geometry");
  });
});

test("area.inspect: the beacon court offers a sighted detour and a return through the released gate", () => {
  const area = JSON.parse(
    readFileSync(resolve(import.meta.dirname, "../../areas/last-beacon.json"), "utf8"),
  ) as Area;
  expect(checkArea(area).checks.filter((c) => !c.ok)).toEqual([]);
  const release = area.interactives.find((i) => i.opens === "portcullis")!;
  expect(area.stops.find((s) => s.id === release.atStop)?.kind).toBe("shortcut");
  area.interactives = [];
  expect(checkArea(area).checks.find((c) => c.category === "obstruction")).toMatchObject({
    ok: false,
    detail: expect.stringContaining("portcullis"),
    focus: { point: expect.any(Array) },
  });
});

test("area.profile: pacing includes approach and exit and projects stops between vertices", () => {
  const area = loadSunkenBell();
  area.routes = [
    {
      id: "test-path",
      kind: "main",
      points: [
        [0, 0, 0],
        [0, 0, 90],
      ],
    },
  ];
  area.stops = [{ id: "mid", name: "Turn", at: [0, 0, 30], look: [0, 1, 40], text: "Turn" }];
  const report = checkArea(area);
  expect(report.profile).toMatchObject({
    heightSpan: 0,
    walkSeconds: 15,
    longest: { from: 30, to: 90, seconds: 10 },
  });
  const pacing = report.checks.find((c) => c.category === "pacing");
  expect(pacing).toMatchObject({
    ok: false,
    focus: { point: [0, 0, 30] },
    detail: expect.stringContaining("60 m, 10.0 s"),
  });
});
