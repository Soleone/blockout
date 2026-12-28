import { readFileSync } from "node:fs";
import { expect, test } from "vite-plus/test";
import { reviewSketch } from "../agent/sketch.ts";
import type { Area, Piece } from "../area/types.ts";
import {
  dimensions,
  fitStairs,
  movePiece,
  parseMetres,
  placePiece,
  presets,
  turnPiece,
} from "./pieceEdits.ts";

test("area.edit: moving a room carries the cutout and moving a gate keeps both states aligned", () => {
  const room: Piece = {
    id: "room",
    type: "room",
    bounds: [0, 8, 0, 6, 0, 6],
    floors: [{ y: 3, hole: [1, 2, 3, 4] }],
  };
  expect(movePiece(room, [1, 2, -3])).toMatchObject({
    bounds: [1, 9, 2, 8, -3, 3],
    floors: [{ y: 5, hole: [2, 3, 0, 1] }],
  });
  expect(room.floors?.[0].hole).toEqual([1, 2, 3, 4]);
  const gate: Piece = {
    id: "gate",
    type: "box",
    states: { closed: [1, 2, 0, 3, 0, 1], open: [1, 2, 3, 6, 0, 1] },
  };
  expect(movePiece(gate, [-1, 1, 2])).toMatchObject({
    states: { closed: [0, 1, 1, 4, 2, 3], open: [0, 1, 4, 7, 2, 3] },
  });
});

test("area.edit: wall openings follow translation and rotation and limit shrinking", () => {
  const wall: Piece = {
    type: "wall",
    id: "wall",
    axis: "z",
    u: [2, 8],
    v: [10, 11],
    y: [0, 4],
    openings: [{ u: [5, 7], y: [0, 3] }],
  };
  expect(movePiece(wall, [1, 2, 3])).toMatchObject({ openings: [{ u: [8, 10], y: [2, 5] }] });
  expect(turnPiece(wall)).toMatchObject({
    axis: "x",
    u: [7.5, 13.5],
    v: [4.5, 5.5],
    openings: [{ u: [8.5, 10.5] }],
  });
  for (const d of dimensions(wall)) {
    expect(d.change(-1)).toBeTruthy();
    expect(d.change(-1.1)).toBeNull();
  }
  let p: Piece = wall;
  for (let i = 0; i < 4; i++) p = turnPiece(p)!;
  expect(p).toEqual(wall);
});

test("area.edit: reverse stairs extend at either end and turn around the first landing", () => {
  const stairs: Piece = { type: "stairs", id: "steps", from: [1, 0, 2], to: [1, 2, -2], width: 2 };
  const adjust = (label: string, by: number) =>
    dimensions(stairs)
      .find((d) => d.label === label)!
      .change(by);
  expect(adjust("Length at start", 1)).toMatchObject({ from: [1, 0, 3], to: stairs.to });
  expect(adjust("Length at end", 1)).toMatchObject({ from: stairs.from, to: [1, 2, -3] });
  expect(adjust("Width", -2)).toBeNull();
  expect(turnPiece(stairs)).toMatchObject({ from: stairs.from, to: [5, 2, 2] });
});

test("area.edit: presets snap horizontally, retain surface height and pass the save validator", () => {
  const area: Area = JSON.parse(readFileSync("areas/sunken-bell.json", "utf8"));
  for (const kind of presets) area.pieces.push(placePiece(area, kind, [1.1, 0.25, -1.8], 0.5));
  const extra = placePiece(area, "Platform", [1.1, 0.25, -1.8], 0.5);
  expect(extra).toMatchObject({ id: "platform-2", bounds: [-1, 3, 0.25, 0.5, -4, 0] });
  area.pieces.push(extra);
  const { id: _id, ...sketch } = area;
  expect(reviewSketch(sketch).area.pieces).toEqual(area.pieces);
});

test("area.edit: fitting stairs reaches the platform edge and top without moving the start", () => {
  const stairs: Piece = { type: "stairs", id: "steps", from: [1, 0, 2], to: [1, 2, -2], width: 2 };
  expect(fitStairs(stairs, [5, 9, 2, 3, 1, 4])).toMatchObject({ from: stairs.from, to: [5, 3, 2] });
  expect(fitStairs(stairs, [-2, 2, -3, -2, -8, -4])).toMatchObject({
    from: stairs.from,
    to: [1, -2, -4],
  });
  expect(fitStairs(stairs, [5, 9, 2, 3, 5, 9])).toMatch(/diagonal/);
  expect(fitStairs(stairs, [0, 2, 2, 3, 0, 4])).toMatch(/outside/);
});

test("area.edit: direct metre input accepts plain or suffixed decimals and rejects invalid text", () => {
  expect(parseMetres("12")).toBe(12);
  expect(parseMetres(" 3.25 m ")).toBe(3.25);
  expect(parseMetres(".5")).toBe(0.5);
  expect(parseMetres("-2")).toBeNull();
  expect(parseMetres("12px")).toBeNull();
  expect(parseMetres("")).toBeNull();
});
