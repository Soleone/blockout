import { expect, test } from "vite-plus/test";
import { compareProject, localProjectsUrl } from "../../scripts/project-review.ts";
import { projectPlayer } from "../workspace/buildyard.ts";
import { checkArea } from "./checks.ts";
import { reviewItems } from "./review.ts";
import type { Area } from "./types.ts";

function hall(): Area {
  return {
    id: "hall",
    title: "Hall",
    brief: "",
    lights: [],
    stops: [],
    pieces: [
      { id: "floor", type: "box", bounds: [-1, 11, -1, 0, -1, 1] },
      {
        id: "gate",
        type: "box",
        states: { closed: [6, 7, 0, 3, -1, 1], open: [6, 7, 0, 3, 5, 7] },
      },
    ],
    interactives: [
      {
        id: "handle",
        label: "Handle",
        kind: "lever",
        action: "Open",
        at: [5, 0, 0],
        opens: "gate",
      },
    ],
    routes: [
      {
        id: "hall",
        kind: "main",
        points: [
          [0, 0, 0],
          [10, 0, 0],
        ],
      },
    ],
  };
}

test("area.traversal: mid-segment switches refresh candidates and each route starts closed", () => {
  const area = hall();
  expect(checkArea(area).ok).toBe(true);
  area.routes.push({
    id: "back",
    kind: "side",
    points: [
      [9, 0, 0],
      [7, 0, 0],
    ],
  });
  expect(checkArea(area).checks.find((c) => !c.ok)?.detail).toContain("back hits gate");
  area.routes.pop();
  const gate = area.pieces[1];
  if (gate.type !== "box" || !gate.states) throw new Error();
  [gate.states.closed, gate.states.open] = [gate.states.open, gate.states.closed];
  expect(checkArea(area).checks.find((c) => !c.ok)?.detail).toContain("hall hits gate");
});

test("area.review: missing coverage stays advisory and playtest questions remain distinct", () => {
  const area = hall();
  area.stops = [
    { id: "vault", kind: "secret", at: [0, 0, 2], name: "Vault", text: "", look: [0, 0, 0] },
  ];
  const report = checkArea(area);
  const rows = reviewItems(area, report);
  expect(report.ok).toBe(true);
  expect(rows.filter((i) => i.source === "candidate").map((i) => i.rule)).toEqual([
    "stop.route",
    "opening.sightline",
  ]);
  expect(rows.find((i) => i.rule === "secret.cue")).toMatchObject({
    source: "playtest",
    stopId: "vault",
  });
  area.interactives[0].opens = "missing";
  expect(reviewItems(area, checkArea(area))).toEqual(
    expect.arrayContaining([
      expect.objectContaining({ rule: "switch.target", source: "candidate" }),
      expect.objectContaining({ rule: "geo:obstruction", source: "check" }),
    ]),
  );
});

test("area.review: a floor beside a jump only triggers when it spans a player-wide strip", () => {
  const area = hall();
  area.pieces = [
    { type: "bridge", id: "near", from: [0, 0], to: [4, 0], width: 2, y: 0 },
    { type: "bridge", id: "far", from: [10, 0], to: [7, 0], width: 2, y: 0 },
    { type: "box", id: "ledge", bounds: [0, 10, -1, 0, 0.2, 2] },
  ];
  area.interactives = [];
  const bypass = (radius: number) =>
    reviewItems(area, checkArea(area, { radius })).find((i) => i.rule === "bridge.bypass");
  expect(bypass(0.35)?.prompt).toContain("ledge spans the 3.0 m gap");
  expect(bypass(0.45)).toBeUndefined();
  area.pieces.pop();
  expect(bypass(0.35)).toBeUndefined();
});

test("area.project: convert only declared dimensions and compare full project paths", () => {
  expect(
    projectPlayer({ radiusCm: 34, heightCm: 192, walkSpeedCmS: 600, maxSlopeDeg: 45 }),
  ).toEqual({ radius: 0.34, height: 1.92, walkSpeed: 6 });
  expect(() => projectPlayer({ walkSpeedCmS: 0 })).toThrow();
  const projects = [{ name: "Demo", file: "D:/Game/Demo.uproject", interactives: true }];
  expect(compareProject(projects, "Demo", "d:/game/demo.uproject")).toContain(
    "Interactives detected",
  );
  expect(compareProject(projects, "Demo", "/mnt/d/Game/Demo.uproject")).toContain(
    "Project matched",
  );
  expect(compareProject(projects, "Demo", "/mnt/e/Game/Demo.uproject")).toContain("different");
  expect(compareProject(projects, "Demo", "d:/copy/demo.uproject")).toContain("different");
  expect(localProjectsUrl("http://127.0.0.1:4318").pathname).toBe("/api/projects");
  expect(() => localProjectsUrl("http://example.com")).toThrow();
});

test("area.review: opening feedback follows the first reachable tour stop in route order", () => {
  const area = hall();
  area.stops = [8, -4, 1].map((x) => ({
    id: String(x),
    name: String(x),
    text: "",
    at: [x, 0, 0],
    look: [0, 0, 0],
  }));
  const rows = reviewItems(area, checkArea(area));
  expect(rows.find((row) => row.rule === "opening.read")?.stopId).toBe("1");
  expect(rows.find((row) => row.rule === "stop.route")?.stopId).toBe("-4");
});
