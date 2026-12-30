import { runInThisContext } from "node:vm";
import { expect, test } from "vite-plus/test";
import { exportAreaHtml } from "./exportHtml.ts";
import { DEFAULT_PLAYER, type Area, type Bounds } from "./types.ts";
import { stepWalker, type Walker } from "./walker.ts";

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
