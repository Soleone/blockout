import { snapshot, compareReviews } from "./regression.ts";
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

test("area.choices: compare a rejoining path against the skipped section and actual switch reach", () => {
  const area = hall();
  area.pieces[0] = { id: "floor", type: "box", bounds: [-1, 11, -1, 0, -1, 5] };
  area.routes.push({
    id: "loop",
    kind: "side",
    points: [
      [2, 0, 0],
      [2, 0, 3],
      [9, 0, 3],
      [9, 0, 0],
    ],
  });
  const detour = snapshot(area, { walkSpeed: 2 });
  expect(detour.review.branches[0]).toMatchObject({ kind: "rejoins", seconds: 6.5, saved: -3 });
  expect(detour.report.ok).toBe(true);
  expect(detour.review.items.map((i) => i.rule)).toEqual(
    expect.arrayContaining(["route.bypass", "route.payoff", "gate.bypass"]),
  );
  area.routes[1].points[1][2] = area.routes[1].points[2][2] = 1.8;
  const close = snapshot(area).review;
  expect(close.branches[0].opened).toEqual(["gate"]);
  expect(close.items.some((i) => i.rule === "route.bypass")).toBe(false);
  expect(close.items.some((i) => i.rule === "route.shortcut")).toBe(true);
});

test("area.choices: disconnected paths, spurs and useful shortcuts have different evidence", () => {
  const area = hall();
  area.interactives = [];
  area.routes[0].points = [
    [0, 0, 0],
    [0, 0, 12],
    [10, 0, 12],
    [10, 0, 0],
  ];
  area.routes.push({
    id: "link",
    kind: "side",
    points: [
      [10, 0, 0],
      [0, 0, 0],
    ],
  });
  area.stops = [
    {
      id: "return",
      route: "link",
      name: "Return",
      kind: "shortcut",
      text: "",
      at: [5, 0, 0],
      look: [0, 0, 0],
    },
  ];
  const link = snapshot(area).review;
  expect(link.branches[0].saved).toBeCloseTo(4);
  expect(link.items.some((i) => i.rule === "route.shortcut")).toBe(false);
  area.routes[1].points[0] = [7, 0, 0];
  expect(snapshot(area).review.branches[0]).toMatchObject({ kind: "spur", saved: undefined });
  area.routes[1].points[1] = [3, 0, 0];
  expect(snapshot(area).review.items.some((i) => i.rule === "route.link")).toBe(true);
});

function gallery(): Area {
  const area = hall();
  area.interactives = [];
  area.pieces.splice(1, 1, { type: "box", id: "bell", bounds: [4, 6, 0, 4, 9, 10] });
  area.stops = [10, 5, 0, 2].map((x) => ({
    id: "s" + x,
    name: "Stop " + x,
    at: [x, 0, 0],
    look: [5, 2, 9],
    text: "",
  }));
  area.stops[1].sees = [
    { target: "bell", label: "Bell" },
    { target: [5, 2, -5], label: "Behind" },
  ];
  return area;
}

test("area.reveals: walk order, occlusion and returns follow closed geometry, independent of stop order", () => {
  const area = gallery();
  expect(snapshot(area).review.items.some((i) => i.rule === "view.exposure")).toBe(true);
  area.pieces.push({ type: "box", id: "screen", bounds: [4.7, 5.3, 0, 4, 4, 5] });
  const { landmarks, items } = snapshot(area).review;
  expect(landmarks[0]).toMatchObject({ first: "s0", returns: "s10" });
  expect(landmarks[0].views.map((v) => v.blocker)).toEqual([null, null, "screen", null]);
  expect(items.some((i) => i.rule === "view.exposure")).toBe(false);
  area.stops[1].kind = "secret";
  area.pieces.push({ type: "box", id: "wall", bounds: [-1, 11, 0, 4, 6, 7] });
  expect(snapshot(area).review.items.find((i) => i.rule === "view.foreshadow")).toMatchObject({
    subject: "bell",
    stopId: "s0",
  });
});

test("area.regression: reordering is neutral, blocked promises regress and deleting the test never fixes it", () => {
  const area = gallery();
  const before = snapshot(structuredClone(area));
  area.stops[1].sees!.reverse();
  expect(compareReviews(before, snapshot(area))).toEqual([]);
  area.pieces.push({ type: "box", id: "screen", bounds: [4.7, 5.3, 0, 4, 4, 5] });
  const blocked = snapshot(structuredClone(area));
  expect(compareReviews(before, blocked).filter((c) => c.kind === "regression")).toMatchObject([
    { stopId: "s5", detail: expect.stringContaining("screen") },
  ]);
  expect(compareReviews(blocked, before).some((c) => c.kind === "improvement")).toBe(true);
  area.stops[1].sees!.pop();
  const changes = compareReviews(blocked, snapshot(area));
  expect(changes.some((c) => c.kind === "coverage" && c.detail.includes("Bell"))).toBe(true);
  expect(changes.some((c) => c.kind === "improvement")).toBe(false);
});

test("area.regression: losing access to another route is visible even with an existing obstruction", () => {
  const area = hall();
  area.interactives = [];
  area.routes.push({
    id: "back",
    kind: "side",
    points: [
      [0, 0, 0],
      [4, 0, 0],
    ],
  });
  const before = snapshot(structuredClone(area));
  area.pieces.push({ type: "box", id: "crate", bounds: [2, 3, 0, 2, -1, 1] });
  const after = snapshot(structuredClone(area));
  expect(
    compareReviews(before, after).some((c) => c.kind === "regression" && c.detail.includes("back")),
  ).toBe(true);
  area.routes.pop();
  expect(
    compareReviews(after, snapshot(area)).some(
      (c) => c.kind === "coverage" && c.detail.includes("back"),
    ),
  ).toBe(true);
});

test("area.choices: flag a turn over a short gap while allowing a straight jump", () => {
  const a = hall();
  a.pieces = [
    { id: "start", type: "box", bounds: [-1, 1, -1, 0, -1, 1] },
    { id: "end", type: "box", bounds: [3, 5, -1, 0, -1, 3] },
  ];
  a.interactives = [];
  a.routes[0].points = [
    [0, 0, 0],
    [2, 0, 0],
    [4, 0, 2],
  ];
  const turns = () => snapshot(a).review.items.filter((i) => i.rule === "route.landing");
  expect(turns()[0]?.point).toEqual([2, 0, 0]);
  a.routes[0].points[2] = [4, 0, 0];
  expect(turns()).toEqual([]);
});

test("area.traversal: closed doors cannot be bypassed off-route on either axis", async () => {
  const { buildWalkPlan } = await import("./unreal.ts");
  const area = hall();
  const door = area.pieces[1];
  if (door.type !== "box" || !door.states) throw new Error();
  door.tag = "secret";
  door.states.closed[4] = -0.2;
  const [bypass] = checkArea(area).gatePaths;
  expect(bypass).toMatchObject({ door: "gate", secret: true });
  expect(bypass.path[0][0]).toBeLessThan(6);
  expect(bypass.path.at(-1)![0]).toBeGreaterThan(7);
  area.pieces.push({ type: "box", id: "wall", bounds: [-1, 11, 0, 3, -2, -1] });
  expect(checkArea(area).ok).toBe(false);
  expect(reviewItems(area, checkArea(area))).toContainEqual(
    expect.objectContaining({
      rule: "geo:bypass:gate",
      source: "check",
      point: expect.any(Array),
    }),
  );
  expect(buildWalkPlan(area).interactives[0].actions[0].bypass).toEqual(
    expect.arrayContaining([[expect.any(Number), -60, 0]]),
  );
  expect(checkArea(area, { radius: 0.41 }).checks.some((c) => c.id === "geo:bypass:gate")).toBe(
    false,
  );
  area.routes = [];
  for (const piece of area.pieces) {
    if (piece.type !== "box") continue;
    for (const b of piece.states ? [piece.states.closed, piece.states.open] : [piece.bounds!]) {
      [b[0], b[1], b[4], b[5]] = [b[4], b[5], b[0], b[1]];
    }
  }
  expect(buildWalkPlan(area).interactives[0].actions[0].bypass).toBeDefined();
  area.pieces.push({ type: "box", id: "jamb", bounds: [-1, -0.2, 0, 3, 6, 7] });
  expect(buildWalkPlan(area).interactives[0].actions[0].bypass).toBeUndefined();
});
