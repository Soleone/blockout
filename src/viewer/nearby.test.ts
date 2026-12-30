import { expect, test } from "vite-plus/test";
import type { AreaNote } from "@/annotations/types.ts";
import type { Stop, Vec3 } from "@/area/types.ts";
import { findNearby } from "./nearby.ts";

const stop = (id: string, at: Vec3): Stop => ({ id, name: id, text: "", at, look: at });
const note = (id: string, point: Vec3, status: AreaNote["status"] = "open"): AreaNote => ({
  id,
  createdAt: "",
  text: id,
  status,
  point,
  camera: { mode: "walk", position: point, lookAt: point },
});
const eye: Vec3 = [0, 1.6, 0];

test("viewer.nearby: lists what is around the player, nearest first, and opens what is close", () => {
  const found = findNearby(
    eye,
    1.6,
    [stop("far", [20, 0, 0]), stop("ahead", [5.2, 0, 0]), stop("here", [0, 0, 1])],
    [note("floor", [1.5, 0, 0]), note("resolved", [0, 0, 0], "done")],
  );
  expect(found).toEqual([
    { kind: "stop", id: "here", metres: 1, close: true },
    { kind: "note", id: "floor", metres: 2, close: true },
    { kind: "stop", id: "ahead", metres: 5, close: false },
  ]);
});

test("viewer.nearby: a stop a storey below is not close, and at most four show", () => {
  expect(findNearby([0, 5.6, 0], 1.6, [stop("below", [0, 0, 0])], [])[0].close).toBe(false);
  const crowd = [1, 2, 3, 4, 5].map((x) => note(`n-${x}`, [x, 1, 0]));
  expect(findNearby(eye, 1.6, [], crowd)).toHaveLength(4);
});
