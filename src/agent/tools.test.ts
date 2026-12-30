import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, test } from "vite-plus/test";
import type { AreaNote, NotesFile } from "../annotations/types.ts";
import { storyStore } from "../story/store.ts";
import type { Draft, StoryEvent } from "../story/types.ts";
import { workspaceStore } from "../workspace/store.ts";
import { worldStore } from "../world/store.ts";
import { type NoteAction, storyTools, worldTools } from "./tools.ts";

const sampleArea = JSON.parse(readFileSync("areas/sunken-bell.json", "utf8"));

const sampleDraft: Draft = {
  id: "v1",
  title: "First route",
  idea: "Descend to the bell then loop back above.",
  strength: "Clear landmark reveal.",
  risk: "Tight opening.",
  spaces: [{ name: "Entry", x: 5, y: 10, w: 90, h: 30 }],
  moments: [
    {
      id: "entry",
      title: "Entry ledge",
      text: "See the bell across the flood.",
      minutes: 2,
      x: 20,
      y: 25,
    },
    {
      id: "bell",
      title: "Sunken bell",
      text: "Ring the bell and open the shortcut.",
      minutes: 3,
      x: 75,
      y: 25,
    },
  ],
  ways: [],
};

function makeHarness(gameId = "game-2") {
  const root = mkdtempSync(join(tmpdir(), "ld-tools-"));
  const stories = storyStore(join(root, "storyboards"));
  const workspace = workspaceStore(root);
  workspace.saveGame({ id: "game-1", name: "First Game" });
  workspace.saveGame({ id: gameId, name: "Second Game" });

  const notesByLevel = new Map<string, NotesFile>();
  const areas = new Map<string, typeof sampleArea>([["sunken-bell", sampleArea]]);
  const heard: StoryEvent[] = [];
  const worlds = worldStore(join(root, "worlds"), () => workspace.listGames());

  const tools = storyTools({
    stories,
    games: () => workspace.listGames(),
    onCreateStoryboard: (g, storyId) => {
      if (g) workspace.addStoryToGame(g, storyId);
    },
    worldOf: (id) => worlds.read(id).world,
    view: () => ({ page: "levels", game: gameId, level: "sunken-bell", variant: "sunken-bell" }),
    levels: {
      list: () => [...areas.values()].map(({ id, title }) => ({ id, title })),
      read: (id) => {
        const found = areas.get(id);
        if (!found) throw new Error(`No level ${id}`);
        return found;
      },
      notes: (id, options) => {
        const list = notesByLevel.get(id)?.notes ?? [];
        return options?.includeDone ? list : list.filter((n) => n.status !== "done");
      },
      updateNote: (id, noteId, action: NoteAction, reply?: string) => {
        const file = notesByLevel.get(id) ?? { areaId: id, notes: [] };
        const note = file.notes.find((n) => n.id === noteId);
        if (!note) throw new Error(`No note ${noteId} on ${id}`);
        if (action === "question" && !reply?.trim()) throw new Error("A question requires a reply");
        if (action === "resolve") {
          note.status = "done";
          note.resolvedAt = "2026-12-29T03:00:00.000Z";
          if (reply) note.reply = reply;
        } else if (action === "question") {
          note.status = "question";
          note.reply = reply;
          delete note.resolvedAt;
        } else {
          note.status = "open";
          delete note.resolvedAt;
          delete note.reply;
        }
        return note;
      },
    },
  });

  const run = (name: string, args: object = {}) =>
    tools
      .find((t) => t.name === name)!
      .run(args, {
        signal: new AbortController().signal,
        notify: (e) => heard.push(e as StoryEvent),
      });

  return {
    root,
    stories,
    workspace,
    worlds,
    notesByLevel,
    areas,
    heard,
    run,
    cleanup: () => rmSync(root, { recursive: true, force: true }),
  };
}

describe("agent tools", () => {
  test("world.agent: changes the active game's map and tells open pages", async () => {
    const h = makeHarness();
    try {
      const change = worldTools(h.worlds, () => ({ page: "world", game: "game-2" })).find(
        ({ name }) => name === "change_world",
      )!;
      const heard: unknown[] = [];
      const place = { id: "hall", title: "Hall", at: [0, 0, 0], size: [20, 6, 20] };
      await change.run(
        { places: [place] },
        { signal: new AbortController().signal, notify: (event) => heard.push(event) },
      );
      expect(h.worlds.read("game-2").world.places).toEqual([place]);
      expect(h.worlds.read("game-1").world.places).toEqual([]);
      expect(heard).toEqual([{ type: "world-changed" }]);
    } finally {
      h.cleanup();
    }
  });

  test("world.fit: reading, checking and previewing a level all name the exit the map needs", async () => {
    const h = makeHarness();
    try {
      const { id: _id, ...sketch } = sampleArea;
      const kept = h.workspace.keepSketch("game-2", undefined, {
        ...sampleArea,
        id: "sunken-bell",
      });
      const spot = { at: [0, 0, 0], size: [60, 30, 60] };
      h.worlds.change("game-2", {
        places: [
          { ...spot, id: "bell", title: "Bell", level: kept.levelId },
          { ...spot, id: "sewer", title: "Sewer" },
        ],
        links: [
          {
            id: "grate",
            kind: "path",
            from: "bell",
            to: "sewer",
            opening: { at: [19, 4, 0], out: "east", width: 2, height: 3 },
          },
        ],
      });
      h.areas.set(kept.variantId, { ...sampleArea, id: kept.variantId });
      const failing = [expect.objectContaining({ id: "world:grate", ok: false })];
      expect(await h.run("get_level", { level: kept.variantId })).toMatchObject({
        worldMapNeeds: [expect.stringContaining('exit "grate" at [19, 4, 0]')],
      });
      expect(await h.run("check_level", { level: kept.variantId })).toMatchObject({
        issues: failing,
      });
      const ask = { game: "game-2", level: kept.levelId, sketch };
      expect(await h.run("preview_level", ask)).toMatchObject({ issues: failing });
      const exits = [{ id: "grate", at: [19, 4, 0], out: [1, 0], width: 2, height: 3 }];
      const { issues } = (await h.run("preview_level", {
        ...ask,
        sketch: { ...sketch, exits },
      })) as {
        issues: { id: string; detail: string }[];
      };
      expect(issues.find(({ id }) => id === "world:grate")?.detail).not.toContain("no such exit");
    } finally {
      h.cleanup();
    }
  });

  test("agent.notes: list_notes and update_note resolve, ask, reopen and notify open pages", async () => {
    const h = makeHarness();
    try {
      const note: AreaNote = {
        id: "n-1",
        createdAt: "2026-12-29T00:00:00.000Z",
        text: "Drawbridge overlaps the tower wall",
        status: "open",
        point: [-0.7, 21.5, 4.4],
        pieceId: "drawbridge",
        camera: { mode: "above", position: [10, 25, 15], lookAt: [0, 20, 4] },
      };
      h.notesByLevel.set("sunken-bell", { areaId: "sunken-bell", notes: [note] });

      const open = (await h.run("list_notes", { level: "sunken-bell" })) as { notes: AreaNote[] };
      expect(open.notes).toHaveLength(1);
      expect(open.notes[0].id).toBe("n-1");

      expect(() =>
        h.run("update_note", { level: "sunken-bell", note: "n-1", action: "question" }),
      ).toThrow(/reply/);

      await h.run("update_note", {
        level: "sunken-bell",
        note: "n-1",
        action: "question",
        reply: "Offset by 0.08m or recess the wall?",
      });
      expect(note.status).toBe("question");

      await h.run("update_note", {
        level: "sunken-bell",
        note: "n-1",
        action: "resolve",
        reply: "Offset drawbridge to z = 4.08",
      });
      expect(note.status).toBe("done");
      expect(note.reply).toBe("Offset drawbridge to z = 4.08");

      const afterResolve = (await h.run("list_notes", { level: "sunken-bell" })) as {
        notes: AreaNote[];
      };
      expect(afterResolve.notes).toHaveLength(0);

      const withDone = (await h.run("list_notes", {
        level: "sunken-bell",
        includeDone: true,
      })) as { notes: AreaNote[] };
      expect(withDone.notes).toHaveLength(1);

      await h.run("update_note", { level: "sunken-bell", note: "n-1", action: "reopen" });
      expect(note.status).toBe("open");
      expect(h.heard.filter((e) => e.type === "notes-changed")).toHaveLength(3);
    } finally {
      h.cleanup();
    }
  });

  test("agent.level_id: a level's id is answered with its variants instead of an empty result", async () => {
    const h = makeHarness();
    try {
      const created = h.workspace.createLevel("game-2", "Belfry", "Tower climb.");
      for (const name of ["list_notes", "check_level", "get_level"])
        expect(() => h.run(name, { level: created.levelId })).toThrow(created.variantId);
      expect(() => h.run("list_notes", { level: "nowhere" })).toThrow(/nowhere/);
    } finally {
      h.cleanup();
    }
  });

  test("agent.preview: preview_level accepts inline sketch object and gives clear error when sketch is missing", async () => {
    const h = makeHarness();
    try {
      expect(() => h.run("preview_level", { game: "game-2" })).toThrow(/game, sketch/);
      const res = (await h.run("preview_level", {
        game: "game-2",
        source: "sunken-bell",
        sketch: {
          title: "Clear bridge",
          edit: {
            pieces: [
              {
                id: "drawbridge",
                states: {
                  closed: [-1.5, 1.5, 18, 24, 4.08, 4.48],
                  open: [-1.5, 1.5, 17.6, 18, 4.08, 10],
                },
              },
            ],
          },
        },
      })) as { preview: string; issues: unknown[] };
      expect(res.preview).toBe("Clear bridge");
      expect(h.heard[0]).toMatchObject({ type: "sketch", source: "sunken-bell" });

      const check = (await h.run("check_level", { level: "sunken-bell" })) as {
        level: string;
        issues: unknown[];
        summary: { secondsOnFoot: number };
      };
      expect(check.level).toBe("sunken-bell");
      expect(check.summary.secondsOnFoot).toBeGreaterThan(0);
    } finally {
      h.cleanup();
    }
  });

  test("agent.view: list_storyboards returns active game level groups, and create/expand/duplicate stay in game", async () => {
    const h = makeHarness();
    try {
      const created = h.workspace.createLevel("game-2", "Belfry", "Tower climb.");
      writeFileSync(join(h.root, "areas", `${created.variantId}.json`), JSON.stringify(sampleArea));

      await h.run("create_storyboard", {
        id: "belfry-journey",
        title: "Belfry Journey",
        brief: "Climb the flooded tower.",
      });
      expect(h.workspace.listGames().find((g) => g.id === "game-2")?.stories).toContain(
        "belfry-journey",
      );

      await h.run("save_draft", { storyboard: "belfry-journey", draft: sampleDraft });
      await h.run("save_notes", {
        storyboard: "belfry-journey",
        title: "Belfry Ascent",
        tags: [{ id: "reveal", label: "Reveal", color: "gold" }],
      });
      expect(h.stories.read("belfry-journey").title).toBe("Belfry Ascent");
      expect(h.stories.read("belfry-journey").tags).toEqual([
        { id: "reveal", label: "Reveal", color: "gold" },
      ]);

      const dup = (await h.run("duplicate_draft", {
        storyboard: "belfry-journey",
        draft: "v1",
        title: "Alt route",
      })) as { draftId: string };
      expect(dup.draftId).toBe("v1-v2");

      const expanded = (await h.run("expand_beat", {
        storyboard: "belfry-journey",
        draft: "v1",
        beat: "bell",
      })) as { childId: string };
      expect(h.workspace.listGames().find((g) => g.id === "game-2")?.stories).toContain(
        expanded.childId,
      );

      const listed = (await h.run("list_storyboards")) as {
        game: { id: string };
        levels: { id: string; variants: { id: string }[] }[];
        storyboards: { id: string }[];
      };
      expect(listed.game.id).toBe("game-2");
      expect(listed.levels[0]).toMatchObject({
        id: created.levelId,
        variants: [{ id: created.variantId }],
      });
      expect(listed.storyboards.map((s) => s.id)).toContain("belfry-journey");

      await h.run("show", { level: "sunken-bell", variant: "sunken-bell", note: "n-1" });
      expect(h.heard.at(-1)).toEqual({
        type: "show",
        level: "sunken-bell",
        variant: "sunken-bell",
        note: "n-1",
      });
    } finally {
      h.cleanup();
    }
  });
});
