import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import { expect, test } from "vite-plus/test";
import { parseSketch } from "../agent/sketch.ts";
import { checkArea } from "./checks.ts";
import { exportAreaHtml } from "./exportHtml.ts";
import { clipsOf, isMoving, LIFT_PLATFORM, lookOf, mechanismOf } from "./mechanism.ts";
import { movingPieces, playSwitches } from "./moving.ts";
import type { Area, Vec3 } from "./types.ts";
import { buildUnrealManifest, buildWalkPlan } from "./unreal.ts";
import { rules, switchRules } from "./wiring.ts";

/** One corridor with every kind of moving piece and switch. */
const area: Area = JSON.parse(readFileSync("src/area/fixtures/mechanisms.json", "utf8"));
const switchOf = (id: string, from = area) => from.interactives.find((i) => i.id === id)!;

function changed(edit: (copy: Area) => void): Area {
  const copy = structuredClone(area);
  edit(copy);
  return copy;
}

const failures = (from: Area) =>
  checkArea(from)
    .checks.filter((c) => !c.ok)
    .map((c) => c.detail);

test("area.actions: a switch opens, closes and toggles, and waits for what it needs", () => {
  const opened = new Set<string>();
  expect(rules.use(switchOf("bridge-zone"), opened)).toBe(false);
  expect(opened).toEqual(new Set());
  rules.use(switchOf("gate-lever"), opened);
  expect(rules.changes(switchOf("gate-lever"), opened)).toBe(false);
  expect(rules.use(switchOf("bridge-zone"), opened)).toBe(true);
  rules.use(switchOf("door-plate"), opened);
  expect(opened).toEqual(new Set(["bridge", "door"]));
  rules.use(switchOf("door-plate"), opened);
  expect(opened).toEqual(new Set(["bridge"]));
});

test("area.actions: a route sets off the plates and zones it crosses", () => {
  expect(failures(area)).toEqual([]);
  const missed = changed((copy) => {
    switchOf("door-plate", copy).at = [18, 0, 2.5];
  });
  expect(failures(missed).join()).toMatch(/door/);
  const early = changed((copy) => {
    switchOf("gate-lever", copy).at = [14, 0, 1];
    copy.routes[0].opened = ["door"];
  });
  expect(failures(early).join()).toMatch(/gate/);
});

test("area.actions: a sketch may only wire what can move", () => {
  const { id, ...sketch } = area;
  const parse = (edit: (copy: Area) => void) => () => {
    const { id: _, ...copy } = changed(edit);
    return parseSketch(copy, id);
  };
  expect(parseSketch(sketch, id).interactives).toEqual(area.interactives);
  expect(
    parse((copy) => {
      switchOf("lift-lever", copy).does = [{ target: "floor-top", to: "open" }];
    }),
  ).toThrow(/floor-top/);
  expect(
    parse((copy) => {
      switchOf("lift", copy).opens = "gate";
    }),
  ).toThrow(/only moves itself/);
  expect(
    parse((copy) => {
      Object.assign(copy.pieces[0], { mechanism: "door" });
    }),
  ).toThrow(/no states/);
});

test("area.motion: every piece starts at its closed place and ends at its open one", () => {
  const clips = clipsOf(area);
  expect(clips.map((c) => c.id)).toEqual(["gate", "bridge", "door", "planks", "lift"]);
  const moving = movingPieces(clips);
  for (const piece of area.pieces.filter(isMoving)) {
    const { closed, open } = piece.states;
    const travel = [0, 2, 4].map((i) => (open[i] + open[i + 1] - closed[i] - closed[i + 1]) / 2);
    expect(moving.offset(piece.id)).toEqual([0, 0, 0]);
    moving.step(new Set([piece.id]));
    moving.offset(piece.id).forEach((n, i) => expect(n).toBeCloseTo(travel[i], 3));
  }
  expect(clips.find((c) => c.id === "door")!.seconds).toBeCloseTo(1, 1);
});

test("area.motion: a gate blocks until it is fully open and stays open until fully closed", () => {
  const moving = movingPieces(clipsOf(area));
  const gate = new Set(["gate"]);
  moving.step(gate, 0.5);
  expect(moving.isMoving("gate")).toBe(true);
  expect(moving.settled(gate)).toEqual(new Set());
  moving.step(gate);
  expect(moving.settled(gate)).toEqual(gate);
  moving.step(new Set(), 0.5);
  expect(moving.settled(new Set())).toEqual(gate);
});

test("area.motion: a portcullis shows bars inside its box and a plain door shows none", () => {
  const [gate, bridge, door] = area.pieces.filter(isMoving);
  expect([gate, bridge, door].map(mechanismOf)).toEqual(["portcullis", "drawbridge", "door"]);
  const { closed } = gate.states;
  const bars = lookOf(gate, closed)!;
  expect(bars.length).toBeGreaterThan(4);
  for (const bar of bars)
    bar.forEach((n, i) =>
      i % 2
        ? expect(n).toBeLessThanOrEqual(closed[i])
        : expect(n).toBeGreaterThanOrEqual(closed[i]),
    );
  expect(lookOf(door, door.states.closed)).toBeUndefined();
});

const play = () => {
  const moving = movingPieces(clipsOf(area));
  return playSwitches(rules, moving, area.interactives, LIFT_PLATFORM);
};

test("area.motion: a lift carries its rider, and a switch can send it back", () => {
  const game = play();
  const opened = new Set<string>();
  game.use(switchOf("lift"), opened);
  let feet: Vec3 = [28, 0, 0];
  feet = game.step(feet, opened, 0.5).feet;
  expect(feet[1]).toBeGreaterThan(0.5);
  expect(game.usable(opened).map((i) => i.id)).not.toContain("lift");
  for (let i = 0; i < 100; i++) feet = game.step(feet, opened, 0.1).feet;
  expect(feet[1]).toBeCloseTo(5, 2);
  game.use(switchOf("lift-lever"), opened);
  expect(game.step([31, 5, 0], opened, 0.5).feet).toEqual([31, 5, 0]);
  expect(game.platforms()[0][3]).toBeLessThan(5);
});

test("area.actions: a plate works once for each time the player steps on it", () => {
  const game = play();
  const opened = new Set<string>();
  const step = (feet: Vec3) => game.step(feet, opened, 0.1).used.map((i) => i.id);
  expect(step([18, 0, 0])).toEqual(["door-plate"]);
  expect(step([18.2, 0, 0])).toEqual([]);
  expect(step([15, 0, 0])).toEqual([]);
  expect(step([18, 0, 0])).toEqual(["door-plate"]);
  expect(opened.has("door")).toBe(false);
  // Standing in a zone counts once its needs are met.
  expect(step([10, 0, 0])).toEqual([]);
  opened.add("gate");
  expect(step([10, 0, 0])).toEqual(["bridge-zone"]);
});

test("area.motion: what an exported page embeds runs on its own", () => {
  expect(exportAreaHtml(area)).toContain(movingPieces.toString());
  const alone = <T>(fn: T) => runInNewContext(`(${String(fn)})`) as T;
  const moving = alone(movingPieces)(clipsOf(area));
  const game = alone(playSwitches)(alone(switchRules)(), moving, area.interactives, LIFT_PLATFORM);
  const opened = new Set(["gate"]);
  expect(game.step([10, 0, 0], opened, 9).used.map((i) => i.id)).toEqual(["bridge-zone"]);
  expect([...moving.settled(opened)]).toEqual(["gate", "bridge"]);
});

test("unreal.interactives: actions, needs and mechanisms reach the manifest and the walk plan", () => {
  const { doors, switches } = buildUnrealManifest(area);
  expect(doors.map((d) => [d.label, d.kind, d.mode])).toEqual([
    ["gate", "portcullis", "slide"],
    ["bridge", "drawbridge", "hinge"],
    ["door", "door", "slide"],
    ["planks", "crumbling-floor", "slide"],
  ]);
  // The bridge hangs on its far edge and falls back toward the player.
  expect(doors[1]).toMatchObject({ baseAt: [1600, 0, -15], baseYaw: 180, hingeAngleDeg: -90 });
  expect(switches.find((s) => s.id === "bridge-zone")).toMatchObject({
    kind: "zone",
    radiusCm: 150,
    actions: [{ target: "bridge", to: "open" }],
    needs: [{ target: "gate", is: "open" }],
  });
  const plate = buildWalkPlan(area).interactives.find((i) => i.id === "door-plate")!;
  expect(plate.actions.map((a) => [a.target, a.to])).toEqual([
    ["door", "toggle"],
    ["gate", "close"],
  ]);
});
