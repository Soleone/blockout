import * as THREE from "three";
import { addSwitches } from "./switches.ts";
import { runInThisContext } from "node:vm";
import { expect, test } from "vite-plus/test";
import { exportAreaHtml } from "./exportHtml.ts";
import { rules } from "./wiring.ts";
import { DEFAULT_PLAYER, type Area, type Bounds, type Interactive, type Vec3 } from "./types.ts";
import { practiceWalk, stepWalker, usableFrom, type Walker } from "./walker.ts";

const floor: Bounds = [-20, 20, -1, 0, -20, 20];

/** Holds a direction for some seconds at 60 frames a second and reports the highest point too. */
function hold(solids: Bounds[], move: [number, number], seconds: number, jump = false) {
  let walker: Walker = { feet: [0, 0, 0], rise: 0, grounded: true };
  let top = 0;
  for (let frame = 0; frame < seconds * 60; frame++) {
    const input = { move, jump: jump && frame === 0, climb: 0 };
    walker = stepWalker(walker, input, solids, [], DEFAULT_PLAYER, 1 / 60);
    top = Math.max(top, walker.feet[1]);
  }
  return { ...walker, top };
}

test("area.walk: walls stop the player, steps carry them and higher ledges need a jump", () => {
  expect(hold([floor, [2, 3, 0, 3, -5, 5]], [1, 0], 1).feet[0]).toBeCloseTo(
    2 - DEFAULT_PLAYER.radius,
    1,
  );
  expect(hold([floor, [2, 9, 0, 0.4, -5, 5]], [1, 0], 1).feet[1]).toBeCloseTo(0.4);
  const ledge: Bounds = [2, 9, 0, 0.8, -5, 5];
  expect(hold([floor, ledge], [1, 0], 1).feet[1]).toBe(0);
  expect(hold([floor, ledge], [1, 0], 1, true).feet[1]).toBeCloseTo(0.8);
});

test("area.walk: a jump is as high and as long as the game's player", () => {
  const { maxJumpDist, maxJumpHeight, walkSpeed } = DEFAULT_PLAYER;
  const jump = hold([floor], [1, 0], maxJumpDist / walkSpeed, true);
  expect(jump.top).toBeCloseTo(maxJumpHeight, 1);
  expect(jump.feet[0]).toBeCloseTo(maxJumpDist, 0);
  expect(hold([[-1, 1, -1, 0, -1, 1]], [1, 0], 2).feet[1]).toBeLessThan(-1);
});

test("area.walk: a frame stamped in the past does not sink the player into the floor", () => {
  const start: Walker = { feet: [0, 0, 0], rise: 0, grounded: false };
  const input = { move: [0, 0] as [number, number], jump: false, climb: 0 };
  const late = stepWalker(start, input, [floor], [], DEFAULT_PLAYER, -0.02);
  expect(stepWalker(late, input, [floor], [], DEFAULT_PLAYER, 1 / 60).feet[1]).toBe(0);
});

test("area.walk: an exported sketch carries a walker that runs on its own", () => {
  const area: Area = {
    id: "a",
    title: "A",
    brief: "",
    pieces: [{ id: "floor", type: "box", bounds: floor }],
    interactives: [],
    routes: [
      {
        id: "main",
        kind: "main",
        points: [
          [0, 0, 0],
          [5, 0, 0],
        ],
      },
    ],
    stops: [],
    lights: [],
  };
  const source = /const stepWalker = (.*?);\n\/\/ end walker/s.exec(exportAreaHtml(area))![1];
  const embedded = runInThisContext(`(${source})`) as typeof stepWalker;
  const start: Walker = { feet: [0, 0, 0], rise: 0, grounded: true };
  const input = { move: [1, 0] as [number, number], jump: false, climb: 0 };
  expect(embedded(start, input, [floor], [], DEFAULT_PLAYER, 0.1)).toEqual(
    stepWalker(start, input, [floor], [], DEFAULT_PLAYER, 0.1),
  );
});

test("area.walk: a switch works in view and within reach, once, and not through a wall", () => {
  const lever: Interactive = {
    id: "lever",
    label: "Lever",
    action: "Opens the gate",
    kind: "lever",
    at: [0, 1.5, 2],
    opens: "gate",
  };
  const lift: Interactive = { ...lever, id: "lift", kind: "lift", at: [9, 0, 0], to: [9, 5, 0] };
  const from = (feet: Vec3, facing: Vec3, solids: Bounds[] = [], opened: string[] = []) => {
    const eye: Vec3 = [feet[0], feet[1] + 1.6, feet[2]];
    return usableFrom(
      feet,
      eye,
      facing,
      [{ ...lift, opens: undefined }, lever].filter(
        (i) => i.kind === "lift" || rules.changes(i, new Set(opened)),
      ),
      solids,
    );
  };
  expect(from([0, 0, 0], [0, 0, 1])?.inter.id).toBe("lever");
  expect(from([0, 0, 0], [0, 0, -1])).toBeUndefined();
  expect(from([0, 0, -2], [0, 0, 1])).toBeUndefined();
  expect(from([0, 0, 0], [0, 0, 1], [[-1, 1, 0, 3, 1, 1.2]])).toBeUndefined();
  expect(from([0, 0, 0], [0, 0, 1], [], ["gate"])).toBeUndefined();
  expect(from([9, 5, 0.5], [0, 0, 1])?.at).toEqual([9, 5, 0]);
});

test("area.walk: a floor lever can be used at handle height and returns to its starting angle on reset", () => {
  const lever: Interactive = {
    id: "handle",
    label: "Handle",
    kind: "lever",
    at: [0, 0, 2],
    action: "Raise gate",
    opens: "gate",
  };
  const scene = new THREE.Scene();
  const update = addSwitches(THREE, scene, [lever], rules);
  const handle = scene.children[1];
  const eye: Vec3 = [0, 1.7, 0];
  const aim = handle.position
    .clone()
    .sub(new THREE.Vector3(...eye))
    .normalize()
    .toArray();
  expect(usableFrom([0, 0, 0], eye, aim, [lever], [])?.inter).toBe(lever);
  update(new Set());
  const rest = handle.rotation.z;
  update(new Set(["gate"]));
  expect(handle.rotation.z).toBe(-rest);
  update(new Set());
  expect(handle.rotation.z).toBe(rest);
});

test("area.walk: retry restores a grounded checkpoint, facing and switches on every attempt", () => {
  const session = practiceWalk();
  const opened = new Set(["entrance"]);
  const body: Walker = { feet: [2, 1, 3], rise: 0, grounded: true };
  expect(session.retry(opened)).toBeUndefined();
  session.save(body, 1, -0.3, opened);
  opened.clear();
  opened.add("secret");
  body.feet[0] = 20;
  session.save({ ...body, grounded: false }, 2, 0, opened);
  const retry = session.retry(opened)!;
  expect(retry).toEqual({
    body: { feet: [2, 1, 3], rise: 0, grounded: true },
    yaw: 1,
    pitch: -0.3,
  });
  expect([...opened]).toEqual(["entrance"]);
  retry.body.feet[1] = 10;
  expect(session.retry(opened)?.body.feet).toEqual([2, 1, 3]);
  expect(session.status()).toContain("Attempt 3");
});

test("area.walk: measure jump displacement, excluding climbs and interrupted flights", () => {
  const session = practiceWalk();
  const start: Walker = { feet: [0, 3, 0], grounded: true, rise: 0 };
  const air: Walker = { feet: [0, 4, 1], grounded: false, rise: 2 };
  const end: Walker = { feet: [3, 1, 4], grounded: true, rise: 0 };
  session.step(start, { ...air, climbing: true });
  session.step(air, end);
  expect(session.status()).not.toContain("Jump");
  session.step(start, air);
  session.interrupt();
  session.step(air, end);
  expect(session.status()).not.toContain("Jump");
  session.step(start, air);
  session.step(air, end);
  expect(session.status()).toContain("Jump 5.00 m · ↓ 2.00 m");
});

test("area.walk: equal-height jumps land at the configured range at 30, 60 and 120 fps", () => {
  for (const fps of [30, 60, 120]) {
    let body: Walker = { feet: [0, 0, 0], rise: 0, grounded: true };
    for (let frame = 0; frame < fps; frame++) {
      body = stepWalker(
        body,
        { move: [1, 0], climb: 0, jump: frame === 0 },
        [floor],
        [],
        DEFAULT_PLAYER,
        1 / fps,
      );
      if (body.grounded) break;
    }
    expect(body.grounded).toBe(true);
    expect(body.feet[0]).toBeCloseTo(DEFAULT_PLAYER.maxJumpDist, 5);
  }
});
