import {
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  renameSync,
  writeFileSync,
} from "node:fs";
import type { IncomingMessage, ServerResponse } from "node:http";
import { join, resolve } from "node:path";
import { agentHost } from "@soleone/agent-host";
import type { AreaNote, NotesFile } from "../annotations/types.ts";
import type { Area } from "../area/types.ts";
import { historyStore } from "../history/store.ts";
import { checkSlug } from "../story/checkDraft.ts";
import { type DraftChange, storyStore } from "../story/store.ts";
import type { View } from "../story/types.ts";
import { type AppPaths, ensureWorkspace, resolveAppPaths } from "../workspace/paths.ts";
import {
  inferParentDir,
  type PickDirectoryOptions,
  pickDirectory as nativePickDirectory,
} from "../workspace/pickDirectory.ts";
import { workspaceStore } from "../workspace/store.ts";
import { gamePlayer } from "../workspace/types.ts";
import { worldStore } from "../world/store.ts";
import { reviewSketch } from "./sketch.ts";
import { instructions, type NoteAction, paletteTools, storyTools, worldTools } from "./tools.ts";

const defaultRoot = resolve(import.meta.dirname, "../..");

function readAppVersion(repoRoot: string): string {
  try {
    const pkg = JSON.parse(readFileSync(join(repoRoot, "package.json"), "utf8")) as {
      version?: unknown;
    };
    return typeof pkg.version === "string" ? pkg.version : "0.0.0";
  } catch {
    return "0.0.0";
  }
}

function levelsIn(folder: string) {
  const history = historyStore(folder);
  const read = (id: string) => {
    checkSlug(id, "A level");
    const path = join(folder, `${id}.json`);
    if (!existsSync(path))
      throw new Error(`No level variant ${id}. list_storyboards names them all`);
    return JSON.parse(readFileSync(path, "utf8")) as Area;
  };
  const readNotesFile = (id: string): NotesFile => {
    checkSlug(id, "A level");
    const path = join(folder, `${id}.notes.json`);
    if (!existsSync(path)) return { areaId: id, notes: [] };
    return JSON.parse(readFileSync(path, "utf8")) as NotesFile;
  };
  return {
    read,
    notes(id: string, options?: { includeDone?: boolean }): AreaNote[] {
      const file = readNotesFile(id);
      return options?.includeDone
        ? file.notes
        : file.notes.filter((note) => note.status !== "done");
    },
    updateNote(id: string, noteId: string, action: NoteAction, reply?: string): AreaNote {
      const file = readNotesFile(id);
      const before = structuredClone(file);
      const note = file.notes.find((n) => n.id === noteId);
      if (!note) throw new Error(`No note ${noteId} on ${id}`);
      const cleanReply = reply?.trim();
      if (action === "question" && !cleanReply) {
        throw new Error("A question requires a reply");
      }
      if (action === "resolve") {
        note.status = "done";
        note.resolvedAt = new Date().toISOString();
        if (cleanReply) note.reply = cleanReply;
      } else if (action === "question") {
        note.status = "question";
        note.reply = cleanReply;
        delete note.resolvedAt;
      } else {
        note.status = "open";
        delete note.resolvedAt;
        if (cleanReply) note.reply = cleanReply;
        else delete note.reply;
      }
      history.record({
        kind: "notes",
        targetId: id,
        author: "agent",
        summary: `${action} note ${noteId}`,
        before,
      });
      mkdirSync(folder, { recursive: true });
      const notesPath = join(folder, `${id}.notes.json`);
      const tmp = `${notesPath}.tmp-${process.pid}-${Date.now()}`;
      writeFileSync(tmp, `${JSON.stringify(file, null, 2)}\n`);
      renameSync(tmp, notesPath);
      return note;
    },
    list: () =>
      existsSync(folder)
        ? readdirSync(folder)
            .filter((file) => file.endsWith(".json") && !file.endsWith(".notes.json"))
            .map((file) => read(file.slice(0, -".json".length)))
            .map(({ id, title }) => ({ id, title }))
        : [],
  };
}

async function readJson(req: IncomingMessage): Promise<unknown> {
  const chunks: Buffer[] = [];
  for await (const chunk of req) chunks.push(chunk as Buffer);
  return JSON.parse(Buffer.concat(chunks).toString("utf8"));
}

function send(res: ServerResponse, status: number, body: unknown): void {
  res.writeHead(status, { "content-type": "application/json", "cache-control": "no-store" });
  res.end(JSON.stringify(body));
}

export interface AgentHandlerOptions {
  paths?: AppPaths;
  repoRoot?: string;
  desktop?: boolean;
  onCheckForUpdates?: () => void;
  pickDirectory?: (options?: PickDirectoryOptions) => Promise<string | null>;
}

export interface AgentHandler {
  handle: (req: IncomingMessage, res: ServerResponse) => Promise<boolean>;
  stop: () => void;
}

export function createAgentHandler(options: AgentHandlerOptions = {}): AgentHandler {
  const repoRoot = options.repoRoot ?? defaultRoot;
  const paths = options.paths ?? resolveAppPaths();
  if (!process.env.VITEST) ensureWorkspace(paths, repoRoot);

  const version = readAppVersion(repoRoot);
  const desktop = options.desktop ?? process.env.BLOCKOUT_DESKTOP === "1";
  const stories = storyStore(paths.storiesDir);
  const workspace = workspaceStore(paths.dataDir);
  const worlds = worldStore(paths.worldsDir, () => workspace.listGames());
  let view: View = { page: "story" };
  const agent = agentHost({
    folder: paths.agentDir,
    instructions,
    tools: [
      ...storyTools({
        stories,
        levels: levelsIn(paths.areasDir),
        games: () => workspace.listGames(),
        onCreateStoryboard: (gameId, storyId) => {
          const targetGame = gameId ?? workspace.listGames()[0]?.id;
          if (targetGame) workspace.addStoryToGame(targetGame, storyId);
        },
        worldOf: (gameId) => worlds.read(gameId).world,
        view: () => ({
          ...view,
          player: gamePlayer(workspace.listGames().find((g) => g.id === view.game)?.player),
        }),
      }),
      ...paletteTools(workspace, () => view),
      ...worldTools(worlds, () => view),
    ],
  });

  const full = (id: string) => ({
    story: stories.read(id),
    canUndo: stories.canUndo(id),
    canRedo: stories.canRedo(id),
  });
  const pickDir = options.pickDirectory ?? nativePickDirectory;
  const actions: Record<string, (id: string, body: unknown) => unknown> = {
    "GET /api/app/info": () => ({ version, desktop }),
    "POST /api/app/update": () => {
      if (!desktop) throw new Error("Only the Windows app updates itself");
      options.onCheckForUpdates?.();
      return { ok: true };
    },
    "POST /api/pick-directory": async (_id, body) => {
      const { currentPath } = (body ?? {}) as { currentPath?: string };
      const lastPath = workspace.readLastUnrealProjectPath() || currentPath?.trim();
      const picked = await pickDir({
        initialDir: inferParentDir(lastPath),
        title: "Select Unreal project folder",
      });
      if (picked) workspace.saveLastUnrealProjectPath(picked);
      return { path: picked };
    },
    "GET /api/games": () => workspace.listGames(),
    "GET /api/palette": () => workspace.readPalette(null),
    "POST /api/palette": (_id, body) => {
      const { gameId, changes } = body as { gameId: unknown; changes: unknown };
      return workspace.updatePalette(gameId, changes);
    },
    "GET /api/settings": () => ({ agentHandle: workspace.readAgentHandle() }),
    "POST /api/settings": (_id, body) => {
      const { agentHandle } = (body ?? {}) as { agentHandle?: unknown };
      return { agentHandle: workspace.updateAgentHandle(agentHandle) };
    },
    "POST /api/games/save": (_id, body) =>
      workspace.saveGame(body as Parameters<typeof workspace.saveGame>[0]),
    "POST /api/games/delete": (_id, body) => workspace.deleteGame((body as { id: string }).id),
    "POST /api/level/keep": (_id, body) => {
      const { gameId, levelId, sketch } = body as {
        gameId: string;
        levelId?: string;
        sketch: unknown;
      };
      return workspace.keepSketch(gameId, levelId, reviewSketch(sketch).area);
    },
    "POST /api/level/create": (_id, body) => {
      const { gameId, title, brief, storyId } = body as {
        gameId: string;
        title: string;
        brief?: string;
        storyId?: string;
      };
      return workspace.createLevel(gameId, title, brief, storyId);
    },
    "POST /api/level/update": (_id, body) => {
      const { gameId, levelId, title, brief } = body as {
        gameId: string;
        levelId: string;
        title?: string;
        brief?: string;
      };
      return workspace.updateLevel(gameId, levelId, { title, brief });
    },
    "POST /api/level/story": (_id, body) => {
      const { gameId, levelId, storyId } = body as {
        gameId: string;
        levelId: string;
        storyId?: string;
      };
      return workspace.setLevelStory(gameId, levelId, storyId);
    },
    "POST /api/level/pick": (_id, body) => {
      const { gameId, levelId, variantId } = body as {
        gameId: string;
        levelId: string;
        variantId: string;
      };
      return workspace.pickLevelVariant(gameId, levelId, variantId);
    },
    "POST /api/level/unpick": (_id, body) => {
      const { gameId, levelId } = body as { gameId: string; levelId: string };
      return workspace.unpickLevelVariant(gameId, levelId);
    },
    "POST /api/level/duplicate": (_id, body) => {
      const { gameId, levelId, sourceVariantId, label } = body as {
        gameId: string;
        levelId: string;
        sourceVariantId: string;
        label?: string;
      };
      return workspace.duplicateLevelVariant(gameId, levelId, sourceVariantId, label);
    },
    "GET /api/world": (id) => worlds.read(id),
    "POST /api/world/change": (id, body) => worlds.change(id, body),
    "POST /api/world/undo": (id) => worlds.undo(id),
    "POST /api/world/redo": (id) => worlds.redo(id),
    "GET /api/stories": () =>
      stories.list().map((s) => ({
        id: s.id,
        title: s.title,
        brief: s.brief,
        picked: s.picked,
        pickedTitle: s.drafts.find((d) => d.id === s.picked)?.title,
        draftCount: s.drafts.length,
        parent: s.parent,
      })),
    "GET /api/story": (id) => full(id),
    "POST /api/story/create": (_id, body) => {
      const { gameId, title, brief, levelId } = body as {
        gameId: string;
        title: string;
        brief?: string;
        levelId?: string;
      };
      const cleanTitle = title.trim();
      if (!cleanTitle) throw new Error("Storyboard title is required");
      const base = cleanTitle
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, "-")
        .replace(/^-+|-+$/g, "");
      let storyId = base || "storyboard";
      let n = 2;
      const existingIds = new Set(stories.list().map((s) => s.id));
      while (existingIds.has(storyId)) {
        storyId = `${base || "storyboard"}-${n}`;
        n++;
      }
      stories.create(storyId, cleanTitle, brief?.trim() || `Storyboard for ${cleanTitle}.`);
      workspace.addStoryToGame(gameId, storyId);
      if (levelId) {
        const games = workspace.setLevelStory(gameId, levelId, storyId);
        return { storyId, games };
      }
      return { storyId };
    },
    "POST /api/story/link-level": (id, body) => {
      const { gameId, draft, moment, level } = body as {
        gameId: string;
        draft: string;
        moment: string;
        level: string;
      };
      const game = workspace.listGames().find((g) => g.id === gameId);
      if (!game?.stories.includes(id)) throw new Error("Storyboard is not in this game");
      if (level !== "" && !game.levels.some((l) => l.variants.some((v) => v.id === level)))
        throw new Error("Choose a sketch from this game");
      stories.changeDraft(id, draft, { moments: [{ id: moment, level: level || undefined }] });
      return full(id);
    },
    "POST /api/story/undo": (id) => {
      stories.undo(id);
      return full(id);
    },
    "POST /api/story/redo": (id) => {
      stories.redo(id);
      return full(id);
    },
    "POST /api/story/update": (id, body) => {
      const { title, brief } = body as { title?: string; brief?: string };
      stories.updateMeta(id, { title, brief });
      return full(id);
    },
    "POST /api/story/change-draft": (id, body) => {
      const { draft, ...edit } = body as DraftChange & { draft: string };
      stories.changeDraft(id, draft, edit);
      return full(id);
    },
    "POST /api/story/pick": (id, body) => {
      stories.pick(id, (body as { draft: string }).draft);
      return full(id);
    },
    "POST /api/story/unpick": (id) => {
      stories.unpick(id);
      return full(id);
    },
    "POST /api/story/duplicate": (id, body) => {
      const { draft, title } = body as { draft: string; title?: string };
      const variantId = stories.duplicateDraft(id, draft, title);
      return { ...full(id), variantId };
    },
    "POST /api/story/expand-beat": (id, body) => {
      const { draft, beatId, gameId } = body as {
        draft: string;
        beatId: string;
        gameId?: string;
      };
      const { childId } = stories.expandBeat(id, draft, beatId);
      if (gameId) {
        workspace.addStoryToGame(gameId, childId);
      }
      return { childId };
    },
    "POST /api/view": (_id, body) => {
      view = body as View;
      return {};
    },
  };

  return {
    stop: () => agent.stop(),
    handle: async (req, res) => {
      const url = new URL(req.url ?? "/", "http://localhost");
      const action = actions[`${req.method} ${url.pathname}`];
      const forAgent = url.pathname.startsWith("/api/agent/");
      if (!action && !forAgent) return false;
      // Another website can't send JSON here without the browser asking first.
      if (req.method !== "GET" && !req.headers["content-type"]?.startsWith("application/json")) {
        send(res, 415, { error: "Send JSON" });
        return true;
      }
      if (forAgent) {
        await agent.handle("/api/agent/", req, res);
        return true;
      }
      try {
        const body = req.method === "GET" ? undefined : await readJson(req);
        send(res, 200, await action(url.searchParams.get("id") ?? "", body));
      } catch (error) {
        send(res, 400, { error: (error as Error).message });
      }
      return true;
    },
  };
}
