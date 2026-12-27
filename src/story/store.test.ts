import { cpSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { expect, test } from "vite-plus/test";
import { storyTools } from "../agent/tools.ts";
import { checkDraft } from "./checkDraft.ts";
import { storyStore } from "./store.ts";

const shipped = resolve(import.meta.dirname, "../../storyboards");
const id = "soulsloop-opening";
const draftId = "same-night-twice";

function copyOfStories() {
  const folder = mkdtempSync(join(tmpdir(), "stories-"));
  cpSync(join(shipped, `${id}.json`), join(folder, `${id}.json`));
  return storyStore(folder);
}

const draftIn = (stories: ReturnType<typeof storyStore>) =>
  stories.read(id).drafts.find((draft) => draft.id === draftId)!;

test("story.check: every storyboard in the repo can be drawn", () => {
  for (const story of storyStore(shipped).list()) story.drafts.forEach(checkDraft);
});

test("story.check: a draft the page can't draw is refused and nothing is saved", () => {
  const stories = copyOfStories();
  const before = stories.read(id);
  expect(() => stories.changeDraft(id, draftId, { moments: [{ id: "cell", x: 400 }] })).toThrow(
    "cell must be at x 0 to 100",
  );
  expect(() => stories.changeDraft(id, draftId, { removeMoments: ["gate"] })).toThrow(
    "The captain's key leads to a missing moment: gate",
  );
  expect(() => stories.read("../package")).toThrow("lowercase words");
  expect(stories.read(id)).toEqual(before);
  expect(stories.canUndo(id)).toBe(false);
});

test("story.change: only the given fields of a moment change, and a new one lands after the named one", () => {
  const stories = copyOfStories();
  const cell = draftIn(stories).moments[0];
  stories.changeDraft(id, draftId, {
    moments: [
      { id: "cell", title: "Waking up" },
      { ...cell, id: "steps-outside", after: "cell" },
    ],
  });
  const { moments } = draftIn(stories);
  expect(moments[0]).toEqual({ ...cell, title: "Waking up" });
  expect(moments[1]).toEqual({ ...cell, id: "steps-outside" });
});

test("story.undo: undo takes back one change at a time", () => {
  const stories = copyOfStories();
  const before = stories.read(id);
  stories.pick(id, "three-crossings");
  const picked = stories.read(id);
  stories.removeDraft(id, "three-crossings");
  expect(stories.read(id).picked).toBeUndefined();
  stories.undo(id);
  expect(stories.read(id)).toEqual(picked);
  stories.undo(id);
  expect(stories.read(id)).toEqual(before);
  expect(stories.canUndo(id)).toBe(false);
});

test("agent.follow: the page hears what the agent changed or wants to show", async () => {
  const stories = copyOfStories();
  const heard: unknown[] = [];
  const tools = storyTools({
    stories,
    levels: { list: () => [], read: () => expect.unreachable() },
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
  const stories = copyOfStories();
  const { childId } = stories.expandBeat(id, draftId, "cell");
  expect(childId).toBe("soulsloop-opening-cell");

  const child = stories.read(childId);
  expect(child.parent).toEqual({ storyboardId: id, beatId: "cell" });
  expect(child.drafts).toHaveLength(1);
  expect(child.drafts[0].moments.length).toBeGreaterThan(0);
  child.drafts.forEach(checkDraft);

  const parentBeat = draftIn(stories).moments.find((m) => m.id === "cell");
  expect(parentBeat?.storyboard).toBe(childId);
});
