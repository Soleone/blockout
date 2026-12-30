import { readBuildyard } from "./buildyard.ts";
import { connectionErrors } from "../area/connections.ts";
import {
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  renameSync,
  writeFileSync,
} from "node:fs";
import { dirname, join } from "node:path";
import type { Area } from "../area/types.ts";
import { checkSlug } from "../story/checkDraft.ts";
import {
  isPaletteSlot,
  isThemeToken,
  normalizePalette,
  type Palette,
  type PaletteEntry,
  THEME_TOKEN_IDS,
} from "../story/palette.ts";
import type { Game, GamesFile, LevelGroup } from "./types.ts";

function writeJson(path: string, value: unknown): void {
  mkdirSync(dirname(path), { recursive: true });
  const tmp = `${path}.tmp-${process.pid}-${Date.now()}`;
  writeFileSync(tmp, `${JSON.stringify(value, null, 2)}\n`);
  renameSync(tmp, path);
}

function slugify(text: string): string {
  return text
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

const AGENT_HANDLE = /^[a-z][a-z0-9_-]{0,23}$/;

function normalizeAgentHandle(raw: unknown): string {
  if (typeof raw !== "string") throw new Error("Agent name must be text");
  const clean = raw.trim().replace(/^@+/, "").toLowerCase();
  if (!clean) return "agent";
  if (!AGENT_HANDLE.test(clean)) {
    throw new Error("Agent name must start with a letter and use only letters, numbers, - or _");
  }
  return clean;
}

/** Manages games.json alongside storyboards/ and areas/ without moving existing files. */
export function workspaceStore(root: string) {
  const gamesPath = join(root, "games.json");
  const areasDir = join(root, "areas");
  const storiesDir = join(root, "storyboards");

  function readRaw(): GamesFile {
    if (!existsSync(gamesPath)) {
      return {
        games: [
          {
            id: "default",
            name: "Default Game",
            stories: [],
            levels: [],
          },
        ],
      };
    }
    return JSON.parse(readFileSync(gamesPath, "utf8")) as GamesFile;
  }

  function paletteOwner(file: GamesFile, gameId: unknown) {
    if (gameId === null) return file;
    if (typeof gameId !== "string")
      throw new Error("Use a game ID, or null for the global palette");
    const game = file.games.find((entry) => entry.id === gameId);
    if (!game) throw new Error(`No game ${gameId}`);
    return game;
  }

  function readPalette(gameId: string | null): Palette {
    return normalizePalette(paletteOwner(readRaw(), gameId).palette);
  }

  function updatePalette(gameId: unknown, changes: unknown): Palette {
    if (!changes || typeof changes !== "object" || Array.isArray(changes)) {
      throw new Error("Give palette changes as an object keyed by slot");
    }
    const file = readRaw();
    const owner = paletteOwner(file, gameId);
    const palette: Palette = normalizePalette(owner.palette);
    for (const [slot, patch] of Object.entries(changes)) {
      if (!isPaletteSlot(slot)) throw new Error(`Unknown palette slot: ${slot}`);
      if (patch === null) {
        delete palette[slot];
        continue;
      }
      if (typeof patch === "string") {
        if (!isThemeToken(patch)) {
          throw new Error(`${slot} needs a theme token (${THEME_TOKEN_IDS.join(", ")}) or null`);
        }
        palette[slot] = { ...palette[slot], token: patch };
        continue;
      }
      if (!patch || typeof patch !== "object" || Array.isArray(patch)) {
        throw new Error(`${slot} needs a theme token, { token, name }, or null to reset it`);
      }
      const next: PaletteEntry = { ...palette[slot] };
      for (const [key, value] of Object.entries(patch)) {
        if (key === "token") {
          if (value === null) delete next.token;
          else if (typeof value === "string" && isThemeToken(value)) next.token = value;
          else
            throw new Error(`${slot} needs a theme token (${THEME_TOKEN_IDS.join(", ")}) or null`);
        } else if (key === "name") {
          if (value === null) delete next.name;
          else if (typeof value === "string") {
            const trimmed = value.trim();
            if (!trimmed) delete next.name;
            else if (trimmed.length > 40)
              throw new Error(`${slot} name must be 40 characters or fewer`);
            else next.name = trimmed;
          } else {
            throw new Error(`${slot} name must be text or null`);
          }
        } else {
          throw new Error(`Unknown palette field on ${slot}: ${key}`);
        }
      }
      if (next.token || next.name) palette[slot] = next;
      else delete palette[slot];
    }
    owner.palette = palette;
    writeJson(gamesPath, file);
    return palette;
  }

  /** Returns games and appends any untracked storyboards/areas on disk to the first game. */
  function configuredGames(file = readRaw()): Game[] {
    const games = file.games.map((g) => ({
      ...g,
      palette: g.palette ? normalizePalette(g.palette) : undefined,
      stories: [...g.stories],
      levels: g.levels.map((l) => ({ ...l, variants: [...l.variants] })),
    }));
    if (games.length === 0) return games;

    const knownStories = new Set(games.flatMap((g) => g.stories));
    if (existsSync(storiesDir)) {
      for (const f of readdirSync(storiesDir).sort()) {
        if (!f.endsWith(".json")) continue;
        const id = f.slice(0, -".json".length);
        if (!knownStories.has(id)) {
          games[0].stories.push(id);
          knownStories.add(id);
        }
      }
    }

    const knownAreas = new Set(
      games.flatMap((g) => g.levels.flatMap((l) => l.variants.map((v) => v.id))),
    );
    if (existsSync(areasDir)) {
      for (const f of readdirSync(areasDir).sort()) {
        if (!f.endsWith(".json") || f.endsWith(".notes.json")) continue;
        const id = f.slice(0, -".json".length);
        if (!knownAreas.has(id)) {
          let title = id;
          let brief = "";
          try {
            const parsed = JSON.parse(readFileSync(join(areasDir, f), "utf8")) as Partial<Area>;
            if (parsed.title) title = parsed.title;
            if (parsed.brief) brief = parsed.brief;
          } catch {
            // Keep filename as fallback title.
          }
          games[0].levels.push({
            id,
            title,
            brief,
            variants: [{ id, label: "Draft" }],
          });
          knownAreas.add(id);
        }
      }
    }

    return games;
  }

  // Apply project measurements only to the read model. Never save them over game settings.
  function listGames(): Game[] {
    return configuredGames().map((game) => {
      if (!game.unrealProject) return game;
      try {
        const { player } = readBuildyard(game.unrealProject);
        if (!player || !Object.keys(player).length) return game;
        return { ...game, player: { ...game.player, ...player }, playerSource: "BuildYard" };
      } catch (error) {
        return {
          ...game,
          playerSource: "Using game settings. Cannot read BuildYard: " + String(error),
        };
      }
    });
  }

  function saveGame(input: {
    id?: string;
    name: string;
    description?: string;
    unrealProject?: string;
    player?: Game["player"];
  }): Game[] {
    const name = input.name.trim();
    if (!name) throw new Error("Game name is required");
    const id = (input.id?.trim() || slugify(name)).toLowerCase();
    checkSlug(id, "A game");

    const file = readRaw();
    const cleanUnreal = input.unrealProject?.trim() || undefined;
    const existing = file.games.find((g) => g.id === id);
    if (existing) {
      existing.name = name;
      existing.description = input.description?.trim() || undefined;
      existing.unrealProject = cleanUnreal;
      existing.player = input.player;
    } else {
      file.games.push({
        id,
        name,
        description: input.description?.trim() || undefined,
        unrealProject: cleanUnreal,
        player: input.player,
        stories: [],
        levels: [],
      });
    }
    if (cleanUnreal) file.lastUnrealProjectPath = cleanUnreal;
    writeJson(gamesPath, file);
    return listGames();
  }

  function readLastUnrealProjectPath(): string | undefined {
    return readRaw().lastUnrealProjectPath;
  }

  function saveLastUnrealProjectPath(path: string): void {
    const clean = path.trim();
    if (!clean) return;
    const file = readRaw();
    file.lastUnrealProjectPath = clean;
    writeJson(gamesPath, file);
  }

  function deleteGame(id: string): Game[] {
    checkSlug(id, "A game");
    const file = readRaw();
    if (file.games.length <= 1) throw new Error("Keep at least one game");
    const next = file.games.filter((g) => g.id !== id);
    if (next.length === file.games.length) throw new Error(`No game ${id}`);
    writeJson(gamesPath, { ...file, games: next });
    return listGames();
  }

  function findLevel(file: GamesFile, gameId: string, levelId: string): LevelGroup {
    const game = file.games.find((g) => g.id === gameId);
    if (!game) throw new Error(`No game ${gameId}`);
    const level = game.levels.find((l) => l.id === levelId);
    if (!level) throw new Error(`No level ${levelId} in ${gameId}`);
    return level;
  }

  function updateLevel(
    gameId: string,
    levelId: string,
    edit: { title?: string; brief?: string },
  ): Game[] {
    checkSlug(gameId, "A game");
    checkSlug(levelId, "A level");
    const file = readRaw();
    const level = findLevel(file, gameId, levelId);
    if (edit.title !== undefined) {
      const cleanTitle = edit.title.trim();
      if (!cleanTitle) throw new Error("Level title is required");
      level.title = cleanTitle;
    }
    if (edit.brief !== undefined) {
      const cleanBrief = edit.brief.trim();
      level.brief = cleanBrief || undefined;
    }
    writeJson(gamesPath, file);
    return listGames();
  }

  function pickLevelVariant(gameId: string, levelId: string, variantId: string): Game[] {
    checkSlug(gameId, "A game");
    checkSlug(levelId, "A level");
    checkSlug(variantId, "A variant");
    const file = readRaw();
    const level = findLevel(file, gameId, levelId);
    if (!level.variants.some((v) => v.id === variantId)) {
      throw new Error(`No variant ${variantId} in ${levelId}`);
    }
    level.picked = variantId;
    writeJson(gamesPath, file);
    return listGames();
  }

  function unpickLevelVariant(gameId: string, levelId: string): Game[] {
    checkSlug(gameId, "A game");
    checkSlug(levelId, "A level");
    const file = readRaw();
    const level = findLevel(file, gameId, levelId);
    level.picked = undefined;
    writeJson(gamesPath, file);
    return listGames();
  }

  function setLevelStory(gameId: string, levelId: string, storyId?: string): Game[] {
    checkSlug(gameId, "A game");
    checkSlug(levelId, "A level");
    const cleanStory = storyId?.trim() || undefined;
    if (cleanStory) checkSlug(cleanStory, "A storyboard");
    const file = readRaw();
    const level = findLevel(file, gameId, levelId);
    level.storyId = cleanStory;
    writeJson(gamesPath, file);
    return listGames();
  }

  function addStoryToGame(gameId: string, storyId: string): Game[] {
    checkSlug(gameId, "A game");
    checkSlug(storyId, "A storyboard");
    const file = readRaw();
    const game = file.games.find((g) => g.id === gameId);
    if (!game) throw new Error(`No game ${gameId}`);
    if (!game.stories.includes(storyId)) {
      game.stories.push(storyId);
      writeJson(gamesPath, file);
    }
    return listGames();
  }

  function createLevel(
    gameId: string,
    title: string,
    brief = "",
    storyId?: string,
    sketch?: Area,
  ): { games: Game[]; levelId: string; variantId: string } {
    checkSlug(gameId, "A game");
    const cleanStory = storyId?.trim() || undefined;
    if (cleanStory) checkSlug(cleanStory, "A storyboard");
    const cleanTitle = title.trim();
    if (!cleanTitle) throw new Error("Level title is required");
    const baseId = slugify(cleanTitle);
    checkSlug(baseId, "A level");

    const file = readRaw();
    file.games = configuredGames(file);
    const game = file.games.find((g) => g.id === gameId);
    if (!game) throw new Error(`No game ${gameId}`);

    let levelId = baseId;
    let suffix = 2;
    while (game.levels.some((l) => l.id === levelId)) {
      levelId = `${baseId}-${suffix}`;
      suffix++;
    }

    let variantId = `${levelId}-v1`;
    let vSuffix = 2;
    while (existsSync(join(areasDir, `${variantId}.json`))) {
      variantId = `${levelId}-v${vSuffix}`;
      vSuffix++;
    }

    const cleanBrief = brief.trim() || `3D sketch for ${cleanTitle}.`;
    const starterArea: Area = {
      id: variantId,
      title: `${cleanTitle}: Draft 1`,
      brief: cleanBrief,
      overview: { target: [0, 1, 0], dist: 18, yaw: 0.7, pitch: 0.55 },
      pieces: [
        {
          id: "floor",
          type: "box",
          bounds: [-6, 6, -0.5, 0, -6, 6],
          material: "floor",
        },
        {
          id: "landmark",
          type: "box",
          bounds: [-1, 1, 0, 4, -5, -3],
          material: "stone",
        },
      ],
      interactives: [],
      routes: [
        {
          id: "main",
          kind: "main",
          points: [
            [0, 0, 4],
            [0, 0, -1],
          ],
        },
      ],
      stops: [
        {
          id: "entry",
          name: "Entry",
          text: "Starting vantage point looking toward the landmark.",
          at: [0, 0, 4],
          look: [0, 2, -4],
          route: "main",
          kind: "main",
          sees: [{ target: "landmark", label: "Landmark" }],
        },
        {
          id: "center",
          name: "Landmark",
          text: "Closer view of the central space.",
          at: [0, 0, -1],
          look: [0, 2, -4],
          route: "main",
          kind: "main",
        },
      ],
      lights: [{ id: "key", at: [0, 5, 0], color: "#ffd8a8", range: 16 }],
    };

    writeJson(
      join(areasDir, `${variantId}.json`),
      sketch ? { ...sketch, id: variantId } : starterArea,
    );
    game.levels.push({
      id: levelId,
      title: cleanTitle,
      brief: cleanBrief,
      ...(cleanStory ? { storyId: cleanStory } : {}),
      variants: [{ id: variantId, label: sketch?.title ?? "Draft 1" }],
    });
    writeJson(gamesPath, file);
    return { games: listGames(), levelId, variantId };
  }

  function duplicateLevelVariant(
    gameId: string,
    levelId: string,
    sourceVariantId: string,
    label?: string,
  ): { games: Game[]; variantId: string } {
    checkSlug(gameId, "A game");
    checkSlug(levelId, "A level");
    checkSlug(sourceVariantId, "A variant");
    const file = readRaw();
    const level = findLevel(file, gameId, levelId);
    const sourceEntry = level.variants.find((v) => v.id === sourceVariantId);
    if (!sourceEntry) throw new Error(`No variant ${sourceVariantId} in ${levelId}`);

    const sourcePath = join(areasDir, `${sourceVariantId}.json`);
    if (!existsSync(sourcePath)) throw new Error(`Area file ${sourceVariantId}.json not found`);
    const area = JSON.parse(readFileSync(sourcePath, "utf8")) as Area;

    return appendVariant(file, level, area, label?.trim() || `${sourceEntry.label} (copy)`);
  }

  function keepSketch(gameId: string, levelId: string | undefined, area: Area) {
    const errors = connectionErrors(area);
    if (errors.length) throw new Error(errors.join(". "));
    if (!levelId) return createLevel(gameId, area.title, area.brief, undefined, area);
    checkSlug(levelId, "A level");
    const file = readRaw();
    file.games = configuredGames(file);
    const level = findLevel(file, gameId, levelId);
    return { ...appendVariant(file, level, area, area.title), levelId };
  }

  function appendVariant(file: GamesFile, level: LevelGroup, area: Area, nextLabel: string) {
    const levelId = level.id;
    // Generate a unique slug like <levelId>-v4 or <source>-copy-2.
    let n = level.variants.length + 1;
    let nextId = `${levelId}-v${n}`;
    while (existsSync(join(areasDir, `${nextId}.json`))) {
      n++;
      nextId = `${levelId}-v${n}`;
    }

    const cloned: Area = {
      ...area,
      id: nextId,
      title: `${level.title}: ${nextLabel}`,
    };
    writeJson(join(areasDir, `${nextId}.json`), cloned);

    level.variants.push({ id: nextId, label: nextLabel });
    writeJson(gamesPath, file);
    return { games: listGames(), variantId: nextId };
  }

  function readAgentHandle(): string {
    return readRaw().agentHandle ?? "agent";
  }

  function updateAgentHandle(raw: unknown): string {
    const handle = normalizeAgentHandle(raw);
    const file = readRaw();
    if (handle === "agent") delete file.agentHandle;
    else file.agentHandle = handle;
    writeJson(gamesPath, file);
    return handle;
  }

  return {
    listGames,
    configuredGames,
    readPalette,
    updatePalette,
    readAgentHandle,
    updateAgentHandle,
    saveGame,
    readLastUnrealProjectPath,
    saveLastUnrealProjectPath,
    deleteGame,
    addStoryToGame,
    setLevelStory,
    createLevel,
    updateLevel,
    pickLevelVariant,
    unpickLevelVariant,
    duplicateLevelVariant,
    keepSketch,
  };
}
