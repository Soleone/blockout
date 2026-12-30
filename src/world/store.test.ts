import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, test } from "vite-plus/test";
import type { Game } from "../workspace/types.ts";
import { worldStore } from "./store.ts";
import type { Place } from "./types.ts";

const game: Game = {
  id: "tower",
  name: "Tower",
  stories: [],
  levels: [{ id: "cellar", title: "Cellar", variants: [] }],
};

const placed = (id: string): Place => ({ id, title: id, at: [0, 0, 0], size: [20, 6, 20] });

function store() {
  const worlds = worldStore(mkdtempSync(join(tmpdir(), "ld-world-")), () => [game]);
  worlds.change("tower", {
    places: [placed("hall"), { ...placed("vault"), level: "cellar" }, placed("roof")],
    links: [
      { id: "stairs", kind: "path", from: "hall", to: "vault" },
      { id: "chute", kind: "drop", from: "roof", to: "hall" },
    ],
  });
  return worlds;
}

test("world.change: a known place keeps the fields that weren't given, and null clears one", () => {
  const worlds = store();
  const { world } = worlds.change("tower", {
    places: [{ id: "vault", at: [0, -12, 0], level: null }],
  });
  expect(world.places[1]).toEqual({ ...placed("vault"), at: [0, -12, 0] });
  expect(world.places).toHaveLength(3);
});

test("world.remove: removing a place takes its links with it", () => {
  const { world } = store().change("tower", { removePlaces: ["vault"] });
  expect(world.places.map(({ id }) => id)).toEqual(["hall", "roof"]);
  expect(world.links.map(({ id }) => id)).toEqual(["chute"]);
});

test.each([
  ["a link to a missing place", { links: [{ id: "x", kind: "path", from: "hall", to: "moon" }] }],
  ["a link to itself", { links: [{ id: "stairs", to: "hall" }] }],
  ["a new place without a size", { places: [{ id: "x", title: "X", at: [0, 0, 0] }] }],
  ["a level outside the game", { places: [{ id: "hall", level: "elsewhere" }] }],
  ["a second place for one level", { places: [{ id: "hall", level: "cellar" }] }],
  ["an opening without a size", { links: [{ id: "stairs", opening: { at: [0, 0, 0] } }] }],
  ["an empty box", { places: [{ id: "hall", size: [0, 6, 20] }] }],
])("world.check: refuses %s and saves nothing", (_what, change) => {
  const worlds = store();
  const before = worlds.read("tower").world;
  expect(() => worlds.change("tower", change)).toThrow();
  expect(worlds.read("tower").world).toEqual(before);
});

test("world.undo: takes back changes one at a time, down to an empty world", () => {
  const worlds = store();
  worlds.change("tower", { removePlaces: ["hall"] });
  expect(worlds.undo("tower").world.places).toHaveLength(3);
  expect(worlds.undo("tower")).toEqual({
    world: { places: [], links: [] },
    canUndo: false,
    canRedo: true,
  });
});

test("world.redo: brings undone changes back until a new change is made", () => {
  const worlds = store();
  const built = worlds.read("tower").world;
  worlds.undo("tower");
  expect(worlds.redo("tower")).toEqual({ world: built, canUndo: true, canRedo: false });
  worlds.undo("tower");
  worlds.change("tower", { places: [placed("shed")] });
  expect(() => worlds.redo("tower")).toThrow("Nothing to redo");
});
