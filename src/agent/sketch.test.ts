import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, test } from "vite-plus/test";
import { storyStore } from "../story/store.ts";
import type { StoryEvent } from "../story/types.ts";
import { workspaceStore } from "../workspace/store.ts";
import { reviewSketch, reviseSketch } from "./sketch.ts";
import { storyTools } from "./tools.ts";
import { gamePlayer } from "../workspace/types.ts";

const { id, ...sample } = JSON.parse(readFileSync("areas/sunken-bell.json", "utf8"));

test("agent.preview: a note revision stays temporary until kept and preserves its source and lock", async () => {
  const root = mkdtempSync(join(tmpdir(), "ld-preview-"));
  try {
    const store = workspaceStore(root);
    const { area } = reviewSketch(sample);
    const first = store.keepSketch("default", undefined, area);
    store.pickLevelVariant("default", first.levelId, first.variantId);
    const path = join(root, "areas", first.variantId + ".json");
    const original = readFileSync(path, "utf8");
    const heard: StoryEvent[] = [];
    const tools = storyTools({
      stories: storyStore(join(root, "storyboards")),
      view: () => ({ page: "levels", game: "default" }),
      levels: {
        list: () => [],
        read: () => JSON.parse(original),
        notes: () => [{ text: "Move the light" }],
      },
    });
    const run = (name: string, args: object) =>
      tools
        .find((t) => t.name === name)!
        .run(args, {
          signal: new AbortController().signal,
          notify: (e) => heard.push(e as StoryEvent),
        });
    expect(await run("get_level", { level: first.variantId, geometry: true })).toMatchObject({
      notes: [{ text: "Move the light" }],
    });
    const args = { game: "default", source: first.variantId, level: first.levelId };
    expect(() => run("preview_level", { ...args, sketch: '{"routes":[]}' })).toThrow(/routes/);
    expect(heard).toHaveLength(0);
    const result = await run("preview_level", {
      ...args,
      sketch: JSON.stringify({ title: "Lamplight", lights: [{ id: "lamp", at: [1, 4, 5] }] }),
    });
    expect(result).toMatchObject({
      changes: [],
      summary: { branches: expect.any(Array), landmarks: expect.any(Array) },
    });
    expect(
      await run("check_level", { level: first.variantId, against: first.variantId }),
    ).toMatchObject({ changes: [] });
    expect(store.listGames()[0].levels[0].variants).toHaveLength(1);
    const preview = heard[0];
    if (preview.type !== "sketch") return expect.unreachable();
    expect(preview.area.pieces).toEqual(sample.pieces);
    const kept = store.keepSketch(preview.game, preview.levelId, preview.area);
    expect(kept.games[0].levels[0]).toMatchObject({
      picked: first.variantId,
      variants: [{ id: first.variantId }, { id: kept.variantId, label: "Lamplight" }],
    });
    expect(readFileSync(path, "utf8")).toBe(original);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("agent.preview: invalid shapes fail early, unreachable views remain reviewable", () => {
  expect(() =>
    reviewSketch({
      ...sample,
      pieces: [{ id, type: "stairs", width: 1, from: [0, 0, 0], to: [0, 1, 3], riser: 0 }],
    }),
  ).toThrow(/riser/);
  const { issues } = reviewSketch({
    ...sample,
    stops: [
      { ...sample.stops[0], sees: [{ target: "missing", label: "Goal" }] },
      ...sample.stops.slice(1),
    ],
  });
  expect(issues.some((i) => i.detail.includes("missing"))).toBe(true);
});

test("agent.preview: small edits keep unrelated pieces and never mutate the source", () => {
  const { area } = reviewSketch(sample);
  const first = area.pieces[0];
  const revision = reviseSketch(area, {
    edit: { pieces: [{ id: first.id, material: "wood" }] },
    remove: { lights: [area.lights[0].id] },
  });
  const after = reviewSketch(revision).area;
  expect(after.pieces[0]).toEqual({ ...first, material: "wood" });
  expect(after.pieces.slice(1)).toEqual(area.pieces.slice(1));
  expect(after.lights).toEqual(area.lights.slice(1));
  expect(area.pieces).toEqual(sample.pieces);
  expect(() => reviseSketch(area, { remove: { pieces: ["absent"] } })).toThrow("absent");
});

test("agent.preview: game measurements change the verdict and the director's pacing summary", () => {
  const defaults = reviewSketch(sample);
  const slower = reviewSketch(sample, gamePlayer({ walkSpeed: 3, maxStep: 0.1, maxJump: 2 }));
  expect(slower.issues.map((i) => i.category)).toEqual(expect.arrayContaining(["steps", "pacing"]));
  expect(slower.summary!.secondsOnFoot).toBeCloseTo(defaults.summary!.secondsOnFoot * 2, 0);
  expect(gamePlayer({ maxJump: 2 })).toEqual({ maxJumpDist: 2 });
  expect(gamePlayer({ maxJump: 2, maxJumpDist: 5 })).toEqual({ maxJumpDist: 5 });
});
