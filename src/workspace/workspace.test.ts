import { localPath } from "./buildyard.ts";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Readable } from "node:stream";
import type { IncomingMessage, ServerResponse } from "node:http";
import { afterEach, describe, expect, test } from "vite-plus/test";
import { createAgentHandler } from "@/agent/handler.ts";
import { paletteTools } from "@/agent/tools.ts";
import { storyStore } from "@/story/store.ts";
import { ensureWorkspace, resolveAppPaths } from "./paths.ts";
import { inferParentDir, resolveExistingDir } from "./pickDirectory.ts";
import {
  formatRoute,
  parseRoute,
  resolveTabRoute,
  sectionMemoryKey,
  type SectionRouteMemory,
} from "./routes.ts";
import { workspaceStore } from "./store.ts";
import type { Game } from "./types.ts";

const tempDirs: string[] = [];

function makeWorkspace() {
  const dir = mkdtempSync(join(tmpdir(), "level-design-ws-"));
  tempDirs.push(dir);
  mkdirSync(join(dir, "areas"), { recursive: true });
  mkdirSync(join(dir, "storyboards"), { recursive: true });
  writeFileSync(
    join(dir, "areas", "prison-v1.json"),
    JSON.stringify({ id: "prison-v1", title: "Prison V1", brief: "Draft 1", pieces: [] }),
  );
  writeFileSync(
    join(dir, "games.json"),
    JSON.stringify({
      games: [
        {
          id: "alpha",
          name: "Alpha",
          stories: ["opening"],
          levels: [
            {
              id: "prison",
              title: "The Prison",
              variants: [{ id: "prison-v1", label: "Cellblock" }],
            },
          ],
        },
      ],
    }),
  );
  return dir;
}

afterEach(() => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop();
    if (dir) rmSync(dir, { recursive: true, force: true });
  }
});

const sampleGames: Game[] = [
  {
    id: "alpha",
    name: "Alpha",
    stories: ["opening"],
    levels: [
      {
        id: "prison",
        title: "The Prison",
        variants: [
          { id: "prison-v1", label: "Cellblock" },
          { id: "prison-v2", label: "Cliff" },
        ],
      },
    ],
  },
  {
    id: "sandbox",
    name: "Sandbox",
    stories: [],
    levels: [
      {
        id: "sunken-bell",
        title: "The Sunken Bell",
        variants: [{ id: "sunken-bell", label: "Original" }],
        picked: "sunken-bell",
      },
    ],
  },
];

describe("workspace", () => {
  test("workspace.routes: round-trips story, level, variant, and compare paths", () => {
    const cases = [
      {
        route: {
          game: "alpha",
          section: "stories" as const,
          storyId: "opening",
          compare: true,
        },
        url: "/alpha/stories/opening/compare",
      },
      {
        route: {
          game: "alpha",
          section: "stories" as const,
          storyId: "opening",
          variantId: "loop",
          momentId: "cell",
        },
        url: "/alpha/stories/opening/loop?moment=cell",
      },
      {
        route: { game: "alpha", section: "levels" as const, levelId: "prison", compare: true },
        url: "/alpha/levels/prison/compare",
      },
      {
        route: {
          game: "alpha",
          section: "levels" as const,
          levelId: "prison",
          variantId: "prison-v2",
        },
        url: "/alpha/levels/prison/prison-v2",
      },
      { route: { game: "alpha", section: "world" as const }, url: "/alpha/world" },
    ];

    for (const item of cases) {
      expect(formatRoute(item.route)).toBe(item.url);
      const parsedUrl = new URL(`http://localhost${item.url}`);
      expect(parseRoute(parsedUrl.pathname, parsedUrl.search, sampleGames)).toEqual(item.route);
    }
  });

  test("workspace.routes: maps legacy query URLs to the owning game and level", () => {
    expect(parseRoute("/", "?area=prison-v2", sampleGames)).toEqual({
      game: "alpha",
      section: "levels",
      levelId: "prison",
      variantId: "prison-v2",
    });
    expect(parseRoute("/", "?compare=prison-v1,prison-v2", sampleGames)).toEqual({
      game: "alpha",
      section: "levels",
      levelId: "prison",
      compare: true,
    });
  });

  test("workspace.routes: switching tabs preserves previous selection per game and clicking active tab returns to index", () => {
    const storyRoute = {
      game: "alpha",
      section: "stories" as const,
      storyId: "opening",
      variantId: "loop",
      momentId: "cell",
    };
    const levelRoute = {
      game: "alpha",
      section: "levels" as const,
      levelId: "prison",
      variantId: "prison-v2",
    };
    const memory: SectionRouteMemory = {
      [sectionMemoryKey("alpha", "stories")]: storyRoute,
    };

    // First switch to Levels falls back to the Levels index.
    expect(resolveTabRoute(storyRoute, "levels", memory)).toEqual({
      game: "alpha",
      section: "levels",
    });

    // After selecting a level, switching back to Storyboards restores the previous story selection.
    memory[sectionMemoryKey("alpha", "levels")] = levelRoute;
    expect(resolveTabRoute(levelRoute, "stories", memory)).toEqual(storyRoute);

    // Switching back to Levels restores the previous level selection.
    expect(resolveTabRoute(storyRoute, "levels", memory)).toEqual(levelRoute);

    // Clicking the already active tab returns to its index.
    expect(resolveTabRoute(levelRoute, "levels", memory)).toEqual({
      game: "alpha",
      section: "levels",
    });

    // Another game does not inherit alpha's remembered selection.
    const sandboxLevel = {
      game: "sandbox",
      section: "levels" as const,
      levelId: "sunken-bell",
      variantId: "sunken-bell",
    };
    expect(resolveTabRoute(sandboxLevel, "stories", memory)).toEqual({
      game: "sandbox",
      section: "stories",
    });
  });

  test("workspace.games: creates, updates, and removes games while keeping at least one", () => {
    const dir = makeWorkspace();
    const store = workspaceStore(dir);

    const added = store.saveGame({ name: "Hollow Crown", description: "Dark delve" });
    expect(added.map((g) => g.id)).toEqual(["alpha", "hollow-crown"]);

    const updated = store.saveGame({ id: "hollow-crown", name: "Hollow Crown II" });
    expect(updated.find((g) => g.id === "hollow-crown")?.name).toBe("Hollow Crown II");

    const afterDelete = store.deleteGame("hollow-crown");
    expect(afterDelete.map((g) => g.id)).toEqual(["alpha"]);

    expect(() => store.deleteGame("alpha")).toThrow(/at least one/i);
  });

  test("workspace.games: infers parent directory and remembers last used Unreal project path", async () => {
    expect(inferParentDir("/mnt/d/workspace/unreal/MyGame", "linux")).toBe(
      "/mnt/d/workspace/unreal",
    );
    expect(inferParentDir("/mnt/d/workspace/unreal/MyGame/", "linux")).toBe(
      "/mnt/d/workspace/unreal",
    );
    expect(inferParentDir("D:\\workspace\\unreal\\MyGame", "win32")).toBe("D:\\workspace\\unreal");
    expect(inferParentDir("D:\\workspace\\unreal\\MyGame\\", "win32")).toBe(
      "D:\\workspace\\unreal",
    );
    expect(inferParentDir("D:\\MyGame", "win32")).toBe("D:\\");
    expect(inferParentDir("/", "linux")).toBe("/");
    expect(inferParentDir("   ", "linux")).toBeUndefined();

    const dir = makeWorkspace();
    const existingParent = join(dir, "unreal-root");
    mkdirSync(existingParent, { recursive: true });
    expect(resolveExistingDir(join(existingParent, "deleted-child", "nested"))).toBe(
      existingParent,
    );

    const store = workspaceStore(dir);
    expect(store.readLastUnrealProjectPath()).toBeUndefined();
    store.saveGame({ name: "Hollow Crown", unrealProject: "/mnt/d/unreal/HollowCrown" });
    expect(workspaceStore(dir).readLastUnrealProjectPath()).toBe("/mnt/d/unreal/HollowCrown");

    // Verify /api/pick-directory uses the stored path's parent and updates it on selection.
    const seenInitialDirs: (string | undefined)[] = [];
    const results: (string | null)[] = ["/mnt/d/unreal/SecondGame", null, "/mnt/e/other/ThirdGame"];
    const handler = createAgentHandler({
      paths: resolveAppPaths({ BLOCKOUT_DATA: dir }),
      pickDirectory: async (opts) => {
        seenInitialDirs.push(opts?.initialDir);
        return results.shift() ?? null;
      },
    });

    async function postPick(body: object) {
      const req = Readable.from([Buffer.from(JSON.stringify(body))]) as unknown as IncomingMessage;
      req.method = "POST";
      req.url = "/api/pick-directory";
      req.headers = { "content-type": "application/json" };
      let payload = "";
      let status = 0;
      const res = {
        writeHead(code: number) {
          status = code;
        },
        end(chunk?: string) {
          if (chunk) payload += chunk;
        },
      } as unknown as ServerResponse;
      await handler.handle(req, res);
      return { status, body: JSON.parse(payload) as { path: string | null } };
    }

    try {
      const first = await postPick({});
      expect(first).toEqual({ status: 200, body: { path: "/mnt/d/unreal/SecondGame" } });

      // Cancelled pick leaves stored path untouched.
      const cancelled = await postPick({});
      expect(cancelled).toEqual({ status: 200, body: { path: null } });

      const third = await postPick({});
      expect(third).toEqual({ status: 200, body: { path: "/mnt/e/other/ThirdGame" } });

      expect(seenInitialDirs).toEqual(["/mnt/d/unreal", "/mnt/d/unreal", "/mnt/d/unreal"]);
      expect(workspaceStore(dir).readLastUnrealProjectPath()).toBe("/mnt/e/other/ThirdGame");
    } finally {
      handler.stop();
    }
  });

  test("workspace.palette: saves scoped token and name patches and rejects invalid edits atomically", () => {
    const dir = makeWorkspace();
    const store = workspaceStore(dir);
    store.saveGame({ name: "Beta" });
    store.updatePalette(null, { secret: { token: "cyan", name: "Hidden" }, look: "green" });
    store.updatePalette("alpha", { secret: { token: "accent", name: "Lore" } });
    expect(() => store.updatePalette("alpha", { look: "blue", secret: "#a78bfa" })).toThrow(
      /theme token/,
    );
    expect(() => store.updatePalette("alpha", { prototype: "blue" })).toThrow(
      /Unknown palette slot/,
    );
    expect(() => store.updatePalette(undefined, { secret: "blue" })).toThrow(/game ID/);
    expect(() => store.updatePalette("missing", { secret: "blue" })).toThrow(/No game/);
    const reopened = workspaceStore(dir);
    expect(reopened.readPalette("alpha")).toEqual({ secret: { token: "accent", name: "Lore" } });
    expect(reopened.readPalette("beta")).toEqual({});
    expect(reopened.updatePalette("alpha", { secret: { name: null } })).toEqual({
      secret: { token: "accent" },
    });
    expect(reopened.updatePalette("alpha", { secret: null })).toEqual({});
    reopened.deleteGame("beta");
    expect(reopened.updatePalette(null, { secret: null })).toEqual({ look: { token: "green" } });
  });

  test("workspace.palette: the agent can read and edit both scopes and notifies open pages", async () => {
    const store = workspaceStore(makeWorkspace());
    const tools = paletteTools(store, () => ({ page: "story", game: "alpha" }));
    const heard: unknown[] = [];
    const context = {
      signal: new AbortController().signal,
      notify: (event: unknown) => heard.push(event),
    };
    const change = tools.find((tool) => tool.name === "change_beat_palette")!;
    const get = tools.find((tool) => tool.name === "get_beat_palette")!;
    await change.run(
      { gameId: null, changes: { secret: { token: "cyan", name: "Clue" } } },
      context,
    );
    await change.run({ gameId: "alpha", changes: { secret: "orange" } }, context);
    expect(await get.run({}, context)).toMatchObject({
      global: { secret: { token: "cyan", name: "Clue" } },
      game: { secret: { token: "orange" } },
      gameId: "alpha",
    });
    expect(heard).toEqual([{ type: "palette-changed" }, { type: "palette-changed" }]);
  });

  test("workspace.variants: picks and duplicates level and story variants", () => {
    const dir = makeWorkspace();
    const store = workspaceStore(dir);

    const dup = store.duplicateLevelVariant("alpha", "prison", "prison-v1", "Flooded wing");
    expect(dup.variantId).toBe("prison-v2");
    const prison = dup.games[0].levels[0];
    expect(prison.variants).toHaveLength(2);
    expect(prison.variants[1]).toEqual({ id: "prison-v2", label: "Flooded wing" });

    const picked = store.pickLevelVariant("alpha", "prison", "prison-v2");
    expect(picked[0].levels[0].picked).toBe("prison-v2");

    const unpicked = store.unpickLevelVariant("alpha", "prison");
    expect(unpicked[0].levels[0].picked).toBeUndefined();

    // Storyboard variant duplication & unpick
    const stories = storyStore(join(dir, "storyboards"));
    stories.create("opening", "Opening", "Escape the cell");
    stories.saveDraft("opening", {
      id: "loop",
      title: "Same night twice",
      idea: "Loop back after failing at the gate",
      spaces: [{ name: "Cell", x: 10, y: 10, w: 30, h: 20 }],
      moments: [{ id: "wake", title: "Wake", text: "In the dark", minutes: 1, x: 20, y: 20 }],
      ways: [],
    });
    const clonedId = stories.duplicateDraft("opening", "loop", "Same night twice (alt)");
    stories.pick("opening", "loop");
    expect(stories.read("opening").picked).toBe("loop");
    stories.unpick("opening");
    expect(stories.read("opening").picked).toBeUndefined();
    const story = stories.read("opening");
    expect(story.drafts.map((d) => d.id)).toEqual(["loop", clonedId]);
    expect(story.drafts[1].title).toBe("Same night twice (alt)");
  });

  test("workspace.create: creates a new level with starter area JSON", () => {
    const dir = makeWorkspace();
    const store = workspaceStore(dir);
    const created = store.createLevel("alpha", "The Cistern", "Flooded vault");
    expect(created.levelId).toBe("the-cistern");
    expect(created.variantId).toBe("the-cistern-v1");
    const level = created.games[0].levels.find((l) => l.id === "the-cistern");
    expect(level?.variants).toEqual([{ id: "the-cistern-v1", label: "Draft 1" }]);
  });

  test("workspace.links: connects, switches, and disconnects levels and storyboards", () => {
    const dir = makeWorkspace();
    const store = workspaceStore(dir);

    const linked = store.setLevelStory("alpha", "prison", "opening");
    expect(linked[0].levels.find((l) => l.id === "prison")?.storyId).toBe("opening");

    const created = store.createLevel("alpha", "The Courtyard", "Outer yard", "opening");
    const linkedToOpening = created.games[0].levels.filter((l) => l.storyId === "opening");
    expect(linkedToOpening.map((l) => l.id)).toEqual(["prison", "the-courtyard"]);

    const disconnected = store.setLevelStory("alpha", "prison", undefined);
    expect(disconnected[0].levels.find((l) => l.id === "prison")?.storyId).toBeUndefined();
    expect(disconnected[0].levels.find((l) => l.id === "the-courtyard")?.storyId).toBe("opening");
  });

  test("workspace.edit: updates a level's title and description in games.json", () => {
    const dir = makeWorkspace();
    const store = workspaceStore(dir);

    const updated = store.updateLevel("alpha", "prison", {
      title: "The Old Prison",
      brief: "Multi-tier cellblock with a hidden drain.",
    });
    expect(updated[0].levels[0]).toMatchObject({
      id: "prison",
      title: "The Old Prison",
      brief: "Multi-tier cellblock with a hidden drain.",
    });

    // Clearing brief removes it; blank title is refused.
    const cleared = store.updateLevel("alpha", "prison", { brief: "  " });
    expect(cleared[0].levels[0].brief).toBeUndefined();
    expect(() => store.updateLevel("alpha", "prison", { title: "   " })).toThrow(
      "title is required",
    );
  });

  test("workspace.paths: uses XDG defaults, config.json dataDir, env overrides, and seeds Sandbox", () => {
    const home = mkdtempSync(join(tmpdir(), "level-design-home-"));
    tempDirs.push(home);

    const defaults = resolveAppPaths({}, home);
    expect(defaults.configDir).toBe(join(home, ".config", "blockout"));
    expect(defaults.dataDir).toBe(join(home, ".local", "share", "blockout"));

    const xdg = resolveAppPaths(
      { XDG_CONFIG_HOME: join(home, "cfg"), XDG_DATA_HOME: join(home, "share") },
      home,
    );
    expect(xdg.configDir).toBe(join(home, "cfg", "blockout"));
    expect(xdg.dataDir).toBe(join(home, "share", "blockout"));

    mkdirSync(xdg.configDir, { recursive: true });
    writeFileSync(xdg.configFile, JSON.stringify({ dataDir: "~/designs" }));
    const fromConfig = resolveAppPaths({ XDG_CONFIG_HOME: join(home, "cfg") }, home);
    expect(fromConfig.dataDir).toBe(join(home, "designs"));

    const fromEnv = resolveAppPaths(
      { XDG_CONFIG_HOME: join(home, "cfg"), BLOCKOUT_DATA: join(home, "override") },
      home,
    );
    expect(fromEnv.dataDir).toBe(join(home, "override"));

    const repoRoot = mkdtempSync(join(tmpdir(), "level-design-repo-"));
    tempDirs.push(repoRoot);
    mkdirSync(join(repoRoot, "areas"), { recursive: true });
    writeFileSync(
      join(repoRoot, "areas", "sunken-bell.json"),
      JSON.stringify({ id: "sunken-bell", title: "The Sunken Bell", brief: "Demo", pieces: [] }),
    );
    ensureWorkspace(fromEnv, repoRoot);
    expect(existsSync(fromEnv.storiesDir)).toBe(true);
    expect(existsSync(fromEnv.agentDir)).toBe(true);
    expect(existsSync(join(fromEnv.areasDir, "sunken-bell.json"))).toBe(true);
    const seeded = JSON.parse(readFileSync(fromEnv.gamesFile, "utf8")) as { games: Game[] };
    expect(seeded.games.map((g) => g.id)).toEqual(["sandbox"]);
    expect(seeded.games[0].levels.map((l) => l.id)).toEqual(["sunken-bell"]);
  });
});

test("area.project: a project linked from Windows is found on its mounted drive in WSL", () => {
  expect(localPath("D:\\work\\My Game", "linux")).toBe("/mnt/d/work/My Game");
  expect(localPath("D:\\work\\My Game", "win32")).toBe("D:\\work\\My Game");
  expect(localPath("/mnt/d/work", "linux")).toBe("/mnt/d/work");
});

test("area.project: adapter dimensions follow the project without changing saved game settings", () => {
  const dir = makeWorkspace();
  const store = workspaceStore(dir);
  const player = { height: 2, maxWalkBetweenStopsSec: 7 };
  writeFileSync(join(dir, "Demo.uproject"), "{}");
  const config = join(dir, "buildyard.json");
  writeFileSync(config, JSON.stringify({ project: "Demo.uproject", player: { heightCm: 185 } }));
  store.saveGame({ name: "Demo", unrealProject: dir, player });
  const demo = () => store.listGames().find((g) => g.id === "demo")!;
  expect(demo().player).toEqual({ ...player, height: 1.85 });
  store.createLevel("demo", "Courtyard");
  expect(store.configuredGames().find((g) => g.id === "demo")?.player).toEqual(player);
  writeFileSync(config, "{");
  expect(demo().player).toEqual(player);
  expect(demo().playerSource).toContain("Cannot read");
});
