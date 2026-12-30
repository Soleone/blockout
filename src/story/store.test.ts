import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, test } from "vite-plus/test";
import { storyTools } from "../agent/tools.ts";
import { checkDraft } from "./checkDraft.ts";
import { storyStore } from "./store.ts";
import type { Storyboard } from "./types.ts";

const id = "opening";
const draftId = "draft-a";

const sampleStoryboard: Storyboard = {
  id,
  title: "Opening",
  brief: "Generic opening storyboard fixture.",
  fixed: ["Start locked in a room"],
  ideas: [],
  questions: [],
  drafts: [
    {
      id: draftId,
      title: "Draft A",
      idea: "Find a key and open the main gate.",
      spaces: [{ name: "Room", x: 10, y: 10, w: 70, h: 30 }],
      moments: [
        {
          id: "entry",
          title: "Entry room",
          text: "Look around, find the hidden tool, and unlock the door.",
          minutes: 3,
          x: 20,
          y: 25,
          steps: [
            { text: "Inspect the locked door." },
            { text: "Find the tool and open the crate.", teaches: "Interact" },
            { text: "Unlock the door.", teaches: "Key items" },
          ],
        },
        {
          id: "gate",
          title: "The gate",
          text: "The main gate drops shut behind the player.",
          minutes: 2,
          x: 65,
          y: 25,
        },
      ],
      ways: [{ kind: "shortcut", label: "The side key", from: "entry", to: "gate" }],
    },
    {
      id: "draft-b",
      title: "Draft B",
      idea: "Loop straight back to the entrance.",
      spaces: [{ name: "Hall", x: 10, y: 10, w: 70, h: 30 }],
      moments: [
        {
          id: "entry",
          title: "Entry hall",
          text: "The way forward is already open.",
          minutes: 2,
          x: 25,
          y: 25,
        },
      ],
      ways: [],
    },
  ],
};

function makeStories() {
  const folder = mkdtempSync(join(tmpdir(), "stories-"));
  const stories = storyStore(folder);
  stories.create(id, sampleStoryboard.title, sampleStoryboard.brief);
  stories.change(id, () => ({ fixed: sampleStoryboard.fixed }));
  for (const draft of sampleStoryboard.drafts) {
    stories.saveDraft(id, draft);
  }
  stories.pick(id, draftId);
  return storyStore(folder);
}

const draftIn = (stories: ReturnType<typeof storyStore>) =>
  stories.read(id).drafts.find((draft) => draft.id === draftId)!;

test("story.check: every fixture draft can be drawn", () => {
  for (const story of makeStories().list()) story.drafts.forEach(checkDraft);
});

test("story.check: a draft the page can't draw is refused and nothing is saved", () => {
  const stories = makeStories();
  // Reset undo history from fixture creation so we verify refused changes don't push undo steps.
  const folder = mkdtempSync(join(tmpdir(), "stories-refuse-"));
  const fresh = storyStore(folder);
  fresh.create(id, sampleStoryboard.title, sampleStoryboard.brief);
  fresh.saveDraft(id, sampleStoryboard.drafts[0]);
  const baseUndo = fresh.canUndo(id);
  const before = fresh.read(id);

  expect(() => fresh.changeDraft(id, draftId, { moments: [{ id: "entry", x: 400 }] })).toThrow(
    "entry must be at x 0 to 100",
  );
  expect(() => fresh.changeDraft(id, draftId, { removeMoments: ["gate"] })).toThrow(
    "The side key leads to a missing moment: gate",
  );
  expect(() => fresh.read("../package")).toThrow("lowercase words");
  expect(fresh.read(id)).toEqual(before);
  expect(fresh.canUndo(id)).toBe(baseUndo);
  expect(stories.read(id).drafts).toHaveLength(2);
});

test("story.change: only the given fields of a moment change, and a new one lands after the named one", () => {
  const stories = makeStories();
  const entry = draftIn(stories).moments[0];
  stories.changeDraft(id, draftId, {
    moments: [
      { id: "entry", title: "Waking up" },
      { ...entry, id: "steps-outside", after: "entry" },
    ],
  });
  const { moments } = draftIn(stories);
  expect(moments[0]).toEqual({ ...entry, title: "Waking up" });
  expect(moments[1]).toEqual({ ...entry, id: "steps-outside" });
});

test("story.undo: undo takes back one change at a time", () => {
  const stories = makeStories();
  const before = stories.read(id);
  stories.pick(id, "draft-b");
  const picked = stories.read(id);
  stories.removeDraft(id, "draft-b");
  expect(stories.read(id).picked).toBeUndefined();
  stories.undo(id);
  expect(stories.read(id)).toEqual(picked);
  stories.undo(id);
  expect(stories.read(id)).toEqual(before);
});

test("story.redo: redo brings an undone change back until a new change is made", () => {
  const stories = makeStories();
  stories.pick(id, "draft-b");
  const picked = stories.read(id);
  stories.undo(id);
  stories.redo(id);
  expect(stories.read(id)).toEqual(picked);
  stories.undo(id);
  stories.unpick(id);
  expect(stories.canRedo(id)).toBe(false);
});

test("agent.follow: the page hears what the agent changed or wants to show", async () => {
  const stories = makeStories();
  const heard: unknown[] = [];
  const tools = storyTools({
    stories,
    levels: { notes: () => [], list: () => [], read: () => expect.unreachable() },
    view: () => ({ page: "story" }),
  });
  const run = (name: string, args: object) =>
    tools
      .find((tool) => tool.name === name)!
      .run(args, { signal: new AbortController().signal, notify: (event) => heard.push(event) });

  await run("save_notes", { storyboard: id, ideas: ["A cat"] });
  await run("show", { storyboard: id, draft: draftId, moment: "gate" });
  expect(stories.read(id)).toMatchObject({ ideas: ["A cat"], picked: draftId });
  expect(heard).toEqual([
    { type: "changed", storyboard: id },
    { type: "show", storyboard: id, draft: draftId, moment: "gate" },
  ]);
  expect(() => run("show", { storyboard: id, draft: draftId, moment: "nowhere" })).toThrow(
    "No moment nowhere",
  );
});

test("story.nesting: expanding a beat creates a linked child storyboard seeded from its steps", () => {
  const stories = makeStories();
  const { childId } = stories.expandBeat(id, draftId, "entry");
  expect(childId).toBe("opening-entry");

  const child = stories.read(childId);
  expect(child.parent).toEqual({ storyboardId: id, beatId: "entry" });
  expect(child.drafts).toHaveLength(1);
  expect(child.drafts[0].moments.length).toBeGreaterThan(0);
  child.drafts.forEach(checkDraft);

  const parentBeat = draftIn(stories).moments.find((m) => m.id === "entry");
  expect(parentBeat?.storyboard).toBe(childId);
});

test("story.detail: linking a beat to a saved variant and unlinking are undoable", () => {
  const stories = makeStories();
  const original = draftIn(stories);
  const link = (level?: string) =>
    stories.changeDraft(id, draftId, { moments: [{ id: "entry", level }] });
  link("beacon-v2");
  expect(draftIn(stories).moments[0]).toEqual({ ...original.moments[0], level: "beacon-v2" });
  link();
  expect(draftIn(stories)).toEqual(original);
  stories.undo(id);
  expect(draftIn(stories).moments[0].level).toBe("beacon-v2");
  stories.undo(id);
  expect(draftIn(stories)).toEqual(original);
});

test("story.edit: storyboard title and brief can be updated, validated, and undone", () => {
  const stories = makeStories();
  const original = stories.read(id);

  stories.updateMeta(id, { title: "The First Night", brief: "Escape the cellar." });
  expect(stories.read(id)).toMatchObject({
    title: "The First Night",
    brief: "Escape the cellar.",
  });

  // Clearing brief is allowed; blank title is refused.
  stories.updateMeta(id, { brief: "   " });
  expect(stories.read(id).brief).toBe("");
  expect(() => stories.updateMeta(id, { title: "   " })).toThrow("title is required");

  // Both changes can be undone back to the original.
  stories.undo(id);
  expect(stories.read(id).brief).toBe("Escape the cellar.");
  stories.undo(id);
  expect(stories.read(id)).toEqual(original);
});
