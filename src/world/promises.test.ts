import { readFileSync } from "node:fs";
import { expect, test } from "vite-plus/test";
import { checkArea } from "../area/checks.ts";
import type { Area } from "../area/types.ts";
import { flipped, promisesFor, suggestedOpening } from "./promises.ts";
import type { Link, Place, World } from "./types.ts";

const place = (id: string, at: Place["at"]): Place => ({
  id,
  title: id,
  at,
  size: [12, 6, 12],
  level: id,
});

/** Hall and vault stand side by side, and share a doorway halfway. */
function map(link: Partial<Link> = {}): World {
  return {
    places: [place("hall", [100, 20, 0]), place("vault", [112, 20, 0])],
    links: [
      {
        id: "gate",
        kind: "path",
        from: "hall",
        to: "vault",
        opening: { at: [106, 20, 0], out: "east", width: 3, height: 3 },
        ...link,
      },
    ],
  };
}

/** A 6 m corridor along X, open at both ends. */
function corridor(): Area {
  const area = {
    brief: "",
    interactives: [],
    lights: [],
    ...JSON.parse(
      readFileSync(new URL("../../test/fixtures/named-seams.json", import.meta.url), "utf8"),
    ),
  } as Area;
  area.exits![1].id = "gate";
  return area;
}

const verdict = (area: Area, world: World, level: string) =>
  checkArea(area, undefined, promisesFor(world, level)).checks.find((c) => c.id === "world:gate");

test("world.opening: both levels on a link get the same doorway in their own metres, facing out", () => {
  expect(promisesFor(map(), "hall")).toMatchObject([
    { id: "gate", need: "exit", at: [6, 0, 0], out: [1, 0], width: 3, height: 3 },
  ]);
  expect(promisesFor(map(), "vault")).toMatchObject([
    { id: "gate", need: "exit", at: [-6, 0, 0], out: [-1, 0] },
  ]);
  const [link] = map().links;
  const turned = { ...map(), links: [{ ...link, ...flipped(link) }] };
  expect(promisesFor(turned, "hall")).toEqual(promisesFor(map(), "hall"));
});

test("world.opening: a link without an opening, and a place seen by a view, ask for nothing", () => {
  expect(promisesFor(map({ opening: undefined }), "hall")).toEqual([]);
  expect(promisesFor(map({ kind: "view" }), "vault")).toEqual([]);
  expect(promisesFor(map(), "elsewhere")).toEqual([]);
});

test("world.opening: the first guess sits between the two places and faces the second", () => {
  const [hall, vault] = map().places;
  expect(suggestedOpening(hall, vault)).toMatchObject({ at: [106, 20, 0], out: "east" });
  expect(suggestedOpening(vault, hall)).toMatchObject({ at: [106, 20, 0], out: "west" });
});

test("world.fit: an exit has to match the map's spot, facing and size, and a route has to reach it", () => {
  expect(verdict(corridor(), map(), "hall")).toMatchObject({ ok: true });

  const change = (edit: (area: Area) => void) => {
    const area = corridor();
    edit(area);
    return verdict(area, map(), "hall")!;
  };
  expect(change((a) => (a.exits![1].id = "door")).detail).toContain("no such exit");
  expect(change((a) => (a.exits![1].at = [6, 1, 0])).detail).toContain("it is at [6, 1, 0]");
  expect(change((a) => (a.exits![1].out = [-1, 0])).detail).toContain("it faces [-1, 0]");
  expect(change((a) => (a.exits![1].width = 2)).detail).toContain("it is 2 × 3 m");
  const unreached = change(
    (a) =>
      (a.routes[0].points = [
        [1, 0, 0],
        [3, 0, 0],
      ]),
  );
  expect(unreached).toMatchObject({ ok: false, focus: { point: [6, 0, 0] } });
  expect(unreached.detail).toContain("no route");
});

test("world.fit: a drop lands anywhere below its opening, and not beside it", () => {
  const drop = map({
    kind: "drop",
    from: "vault",
    to: "hall",
    opening: { at: [106, 28, 0], out: "west", width: 3, height: 3 },
  });
  expect(verdict(corridor(), drop, "hall")).toMatchObject({ ok: true });
  drop.links[0].opening!.at = [104, 28, 0];
  expect(verdict(corridor(), drop, "hall")).toMatchObject({ ok: false });
});

test("world.fit: a view needs a stop that sees the other place past this level's walls", () => {
  const area = corridor();
  area.stops = [{ id: "look", name: "Look", text: "", at: [2, 0, 0], look: [6, 1, 0] }];
  const view = map({ kind: "view" });
  expect(verdict(area, view, "hall")).toMatchObject({ ok: true });
  area.pieces.push({ id: "shutter", type: "box", bounds: [6, 6.2, 0, 3, -1.5, 1.5] });
  expect(verdict(area, view, "hall")).toMatchObject({ ok: false });
  const elsewhere = map({ kind: "view" });
  elsewhere.places[1].at = [80, 20, 0];
  expect(verdict(corridor(), elsewhere, "hall")).toMatchObject({ ok: false });
});
