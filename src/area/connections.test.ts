import { readFileSync } from "node:fs";
import { expect, test } from "vite-plus/test";
import { reviewItems } from "./review.ts";
import { checkArea } from "./checks.ts";
import { connectionErrors, connectionOverlay } from "./connections.ts";
import { exportAreaHtml } from "./exportHtml.ts";
import { buildUnrealManifest } from "./unreal.ts";
import type { Area } from "./types.ts";

function corridor(): Area {
  return {
    brief: "",
    interactives: [],
    lights: [],
    ...JSON.parse(
      readFileSync(new URL("../../test/fixtures/named-seams.json", import.meta.url), "utf8"),
    ),
  };
}

test("area.connections: a sealed aperture fails while a route that starts inside keeps its named entry", () => {
  const area = corridor();
  expect(connectionErrors(area)).toEqual([]);
  expect(checkArea(area).checks.find((check) => check.id === "geo:exits")?.ok).toBe(true);
  area.pieces.push({ id: "blocked-west", type: "box", bounds: [0, 0.2, 0, 3, -1.5, 1.5] });
  expect(checkArea(area).checks.find((check) => check.id === "geo:exits")?.detail).toContain(
    "exit.west is obstructed",
  );
  expect(exportAreaHtml(area)).toContain("exit.west · Planned");
  const manifest = buildUnrealManifest(area);
  expect(manifest.entryExit).toBe("exit.west");
  expect(manifest.exits?.[1]).toMatchObject({
    id: "exit.east",
    at: [600, 0, 0],
    yaw: 0,
    widthCm: 300,
    heightCm: 300,
  });
});

test("area.connections: secondary exits use the same entry transform and mark a 20 cm mismatch", () => {
  const area = corridor();
  area.exits![0].to = "neighbor/west";
  area.exits![1].to = "other/east";
  area.worldContext = {
    version: 1,
    units: "cm",
    upAxis: "Z",
    project: "Fixture.uproject",
    map: "/Game/Test",
    areas: [],
    exits: [
      {
        address: "neighbor/west",
        area: "neighbor",
        at: [100, 200, 50],
        yaw: 90,
        width: 300,
        height: 300,
        to: "",
      },
      {
        address: "other/east",
        area: "other",
        at: [100, 820, 50],
        yaw: -90,
        width: 300,
        height: 300,
        to: "",
      },
    ],
  };
  const connections = () =>
    reviewItems(area, checkArea(area)).filter((item) => item.rule === "exit.connection");
  expect(connections()).toMatchObject([{ source: "candidate", subject: area.exits![1].id }]);
  expect(connectionOverlay(area).exits.map((exit) => exit.status)).toEqual([
    "Mapped",
    "Conflicting",
  ]);
  delete area.worldContext;
  expect(connections()).toHaveLength(2);
  delete area.exits![1].to;
  expect(connections()).toHaveLength(1);
});

test("area.connections: rejects duplicate exits, bad directions and missing places", () => {
  const area = corridor();
  area.exits![1].id = "exit.WEST";
  expect(connectionErrors(area)).toContain("Exit IDs must be unique");
  area.exits![1].out = [0, 0];
  expect(connectionErrors(area)[0]).toContain("exits.1.out");
  area.exits![1].out = [1, 0];
  area.pieces[0].place = "missing";
  expect(connectionErrors(area)).toContain("floor references missing place missing");
});

test("area.connections: the saved sketch validator retains kit, place and boundary data", async () => {
  const { reviewSketch } = await import("../agent/sketch.ts");
  const { id: _id, ...area } = corridor();
  area.kit = "prison";
  area.places = { drain: { mix: [{ from: "crypt", take: { pools: { lights: ["mushrooms"] } } }] } };
  area.pieces[0].place = "drain";
  const saved = reviewSketch(JSON.parse(JSON.stringify(area))).area;
  expect(saved.exits).toEqual(area.exits);
  expect(saved.entryExit).toBe(area.entryExit);
  expect(saved.kit).toBe("prison");
  expect(saved.places).toEqual(area.places);
  expect(saved.pieces[0].place).toBe("drain");
});

test("area.connections: a clear exit must also fit the linked player", () => {
  const area = corridor();
  const exit = area.exits![0];
  exit.width = 0.7;
  exit.height = 1.9;
  const check = (radius: number, height: number) =>
    checkArea(area, { radius, height }).checks.find((c) => c.id === "geo:exits");
  expect(check(0.35, 1.9)?.ok).toBe(true);
  expect(check(0.36, 1.9)).toMatchObject({ ok: false, focus: { point: exit.at } });
  expect(check(0.34, 1.92)?.ok).toBe(false);
});
