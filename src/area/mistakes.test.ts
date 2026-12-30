import { expect, test } from "vite-plus/test";
import { parseSketch } from "../agent/sketch.ts";
import { checkArea } from "./checks.ts";
import { reviewItems } from "./review.ts";
import { openAtStop } from "./routeState.ts";
import type { Area, Piece, Vec3 } from "./types.ts";

function area(pieces: Piece[], points: Vec3[], rest: Partial<Area> = {}): Area {
  return {
    id: "sample",
    title: "Sample",
    brief: "Sample",
    pieces,
    interactives: [],
    routes: [{ id: "main", kind: "main", points }],
    stops: [{ id: "start", name: "Start", text: "Start", at: points[0], look: points[1] }],
    lights: [],
    ...rest,
  };
}

const questions = (sketch: Area) =>
  reviewItems(sketch, checkArea(sketch)).filter((item) => item.source === "candidate");
const rules = (sketch: Area) => questions(sketch).map((item) => item.rule);

test("area.openings: asks about an arch onto a drop until it has a rail or a floor", () => {
  const upper: Piece = { id: "deck", type: "box", bounds: [-4, 4, -0.4, 0, -3, 0] };
  const wall: Piece = {
    id: "wall",
    type: "wall",
    axis: "x",
    u: [-2, 2],
    y: [0, 3],
    v: [0, 0.2],
    openings: [{ id: "arch", u: [-1.4, 1.4], y: [0, 2.4] }],
  };
  const lower: Piece = { id: "lower", type: "box", bounds: [-4, 4, -3.4, -3, 0, 3] };
  const walk: Vec3[] = [
    [-3, 0, -2],
    [3, 0, -2],
  ];
  const open = area([upper, wall, lower], walk);
  expect(questions(open)).toContainEqual(
    expect.objectContaining({
      rule: "opening.drop",
      subject: "wall/arch",
      prompt: expect.stringContaining("3.00 m drop"),
    }),
  );
  const rail: Piece = { id: "rail", type: "box", bounds: [-2, 2, 0, 1, 0.24, 0.3] };
  expect(rules(area([upper, wall, lower, rail], walk))).not.toContain("opening.drop");
  const landing: Piece = { id: "landing", type: "box", bounds: [-4, 4, -0.4, 0, 0, 3] };
  expect(rules(area([upper, wall, landing], walk))).not.toContain("opening.drop");
});

test("area.openings: asks about bars the player fits between or can walk around", () => {
  const floor: Piece = { id: "floor", type: "box", bounds: [-4, 4, -0.4, 0, -3, 3] };
  const row = (u: [number, number], bars: number): Piece => ({
    id: "row",
    type: "wall",
    axis: "x",
    u,
    y: [0, 3],
    v: [0, 0.2],
    openings: [{ id: "cell", u: [-1.4, 1.4], y: [0, 2.4], bars }],
  });
  const walk: Vec3[] = [
    [-3, 0, -2],
    [3, 0, -2],
  ];
  expect(rules(area([floor, row([-2, 2], 2)], walk))).toEqual(
    expect.arrayContaining(["bars.gap", "bars.around"]),
  );
  const closed = rules(area([floor, row([-4, 4], 8)], walk));
  expect(closed).not.toContain("bars.gap");
  expect(closed).not.toContain("bars.around");
});

/** A gallery over a pit. The vault below is meant to be entered through a secret door only. */
function vault(): Area {
  return area(
    [
      { id: "gallery", type: "box", bounds: [0, 10, 3.6, 4, 0, 3] },
      { id: "pit", type: "box", bounds: [0, 10, -0.4, 0, 3, 9] },
      { id: "stair-side", type: "box", bounds: [0, 10, -0.4, 0, 9.3, 12] },
      { id: "west", type: "box", bounds: [-0.3, 0, 0, 7, 0, 12] },
      { id: "east", type: "box", bounds: [10, 10.3, 0, 7, 0, 12] },
      { id: "north", type: "box", bounds: [0, 10, 4, 7, -0.3, 0] },
      {
        id: "door",
        type: "box",
        tag: "secret",
        states: { closed: [0, 10, -0.4, 7, 9, 9.3], open: [0, 10, -8, -0.4, 9, 9.3] },
      },
    ],
    [
      [1, 4, 1.5],
      [9, 4, 1.5],
    ],
    {
      interactives: [
        {
          id: "brick",
          label: "Brick",
          action: "Opens the vault",
          kind: "trigger",
          tag: "secret",
          at: [5, 1.2, 11.8],
          opens: "door",
        },
      ],
      routes: [
        {
          id: "main",
          kind: "main",
          points: [
            [1, 4, 1.5],
            [9, 4, 1.5],
          ],
        },
        {
          id: "secret",
          kind: "side",
          points: [
            [5, 0, 11],
            [5, 0, 5],
          ],
        },
      ],
      stops: [
        { id: "start", name: "Start", text: "Start", at: [1, 4, 1.5], look: [9, 4, 1.5] },
        {
          id: "relic",
          name: "Relic",
          text: "Relic",
          kind: "secret",
          route: "secret",
          at: [5, 0, 5],
          look: [5, 1, 9],
        },
      ],
    },
  );
}

test("area.secrets: finds a drop into a vault that skips its switch, until the ledge is railed", () => {
  const open = vault();
  expect(checkArea(open).ok).toBe(true);
  expect(questions(open)).toContainEqual(
    expect.objectContaining({ rule: "secret.reach", subject: "relic", point: expect.any(Array) }),
  );
  open.pieces.push({ id: "rail", type: "box", bounds: [0, 10, 4, 7, 2.9, 3] });
  expect(rules(open)).not.toContain("secret.reach");
  // An ordinary door does not hide the leak behind it.
  open.pieces.push({
    id: "hatch",
    type: "box",
    states: { closed: [0, 10, 3.7, 4, 3, 4], open: [0, 10, -9, -8, 3, 4] },
  });
  open.pieces = open.pieces.filter((p) => p.id !== "rail");
  open.interactives.push({
    id: "lever",
    label: "Lever",
    action: "Opens the hatch",
    kind: "lever",
    at: [9, 5, 1],
    opens: "hatch",
  });
  expect(rules(open)).toContain("secret.reach");
});

test("area.switches: asks when a jump clears the gate that the main route opens with a lever", () => {
  const floor: Piece = { id: "floor", type: "box", bounds: [0, 4, -0.4, 0, 0, 12] };
  const ledge: Piece = { id: "ledge", type: "box", bounds: [0, 1, 0, 0.8, 2, 4] };
  const gate = (top: number): Piece => ({
    id: "gate",
    type: "box",
    states: { closed: [0, 4, 0, top, 5, 5.2], open: [0, 4, top + 0.1, 2 * top, 5, 5.2] },
  });
  const sketch = (top: number) =>
    area(
      [floor, ledge, gate(top)],
      [
        [2.5, 0, 1],
        [2.5, 0, 11],
      ],
      {
        interactives: [
          {
            id: "lever",
            label: "Lever",
            action: "Opens the gate",
            kind: "lever",
            at: [2.5, 1, 1.5],
            opens: "gate",
          },
        ],
      },
    );
  expect(questions(sketch(1.2))).toContainEqual(
    expect.objectContaining({ rule: "switch.skip", subject: "gate", point: expect.any(Array) }),
  );
  expect(rules(sketch(3))).not.toContain("switch.skip");
});

test("area.secrets: asks about a secret switch in plain reach of the main path", () => {
  const sketch = vault();
  sketch.interactives[0].at = [5, 5, 0.1];
  expect(rules(sketch)).toContain("secret.beside");
  sketch.pieces.push({ id: "screen", type: "box", bounds: [3, 7, 4, 7, 1, 1.1] });
  expect(rules(sketch)).not.toContain("secret.beside");
});

function gatedHall(): Area {
  return area(
    [
      { id: "floor", type: "box", bounds: [-1, 11, -0.4, 0, -1, 1] },
      { id: "far", type: "box", bounds: [11, 12, 0, 1, -1, 1] },
      {
        id: "gate",
        type: "box",
        states: { closed: [6, 6.4, 0, 3, -1, 1], open: [6, 6.4, 3, 6, -1, 1] },
      },
    ],
    [
      [0, 0, 0],
      [10, 0, 0],
    ],
    {
      interactives: [
        {
          id: "handle",
          label: "Handle",
          action: "Raises the gate",
          kind: "lever",
          at: [5, 1, 0.8],
          opens: "gate",
        },
      ],
    },
  );
}
const blocked = (sketch: Area) =>
  checkArea(sketch).checks.find((check) => check.id === "geo:obstruction")!;

test("area.state: a main route cannot lean on a secret switch unless it says so", () => {
  const hall = gatedHall();
  expect(blocked(hall).ok).toBe(true);
  hall.interactives[0].tag = "secret";
  expect(blocked(hall).detail).toContain("main hits gate");
  hall.routes[0].uses = ["handle"];
  expect(blocked(hall).ok).toBe(true);
  hall.interactives[0].at = [5, 1, 9];
  expect(blocked(hall).detail).toContain("never comes within reach of handle");
});

test("area.state: a return visit starts with its doors open, for the walk and for its views", () => {
  const hall = gatedHall();
  hall.routes[0].uses = [];
  expect(blocked(hall).ok).toBe(false);
  hall.routes[0].opened = ["gate"];
  expect(blocked(hall).ok).toBe(true);
  hall.stops = [
    {
      id: "again",
      name: "Again",
      text: "Again",
      route: "main",
      at: [0, 0, 0],
      look: [10, 1, 0],
      sees: [{ target: "far", label: "The far end" }],
    },
  ];
  const sight = () => checkArea(hall).checks.find((check) => check.category === "sightline")!;
  expect(sight().ok).toBe(true);
  hall.routes[0].opened = [];
  expect(sight().detail).toBe("Blocked by gate");
  hall.routes[0].uses = ["handle"];
  expect(openAtStop(hall, hall.stops[0]).size).toBe(0);
  expect([...openAtStop(hall, { ...hall.stops[0], at: [4, 0, 0] })]).toEqual(["gate"]);
});

test("area.accepted: a reason answers a question, never a failed check, and goes stale with it", () => {
  const sketch = vault();
  const answer = { rule: "secret.reach", subject: "relic", reason: "A brave drop skips the door." };
  sketch.accepted = [answer, { ...answer, rule: "geo:gaps", subject: "geo:gaps" }];
  const items = questions(sketch);
  expect(items.find((item) => item.rule === "secret.reach")?.accepted).toBe(answer.reason);
  expect(items.filter((item) => item.rule === "accepted.stale")).toHaveLength(1);
  sketch.accepted = [answer];
  sketch.pieces.push({ id: "rail", type: "box", bounds: [0, 10, 4, 7, 2.9, 3] });
  expect(rules(sketch)).toContain("accepted.stale");
});

test("area.accepted: a malformed sketch reports all its broken references together", () => {
  const { id: _id, ...sketch } = gatedHall();
  sketch.pieces.push({ ...sketch.pieces[0] });
  sketch.routes[0].uses = ["missing-switch"];
  sketch.routes[0].opened = ["floor"];
  expect(() => parseSketch(sketch, "hall")).toThrow(
    /Duplicate id floor[\s\S]*unknown door floor[\s\S]*unknown switch missing-switch/,
  );
});
