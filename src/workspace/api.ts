import bundledGames from "../../games.json";
import type { Palette, PalettePatch } from "../story/palette.ts";
import type { Game, GamesFile } from "./types.ts";

const BUNDLED_GAMES = (bundledGames as GamesFile).games;

export function listBundledGames(): Game[] {
  return BUNDLED_GAMES;
}

async function call<T>(path: string, body?: object): Promise<T> {
  const res = await fetch(
    path,
    body && {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
    },
  );
  if (!res.headers.get("content-type")?.startsWith("application/json")) {
    throw new Error("Workspace changes need the local app: run pnpm dev");
  }
  const result = (await res.json()) as T & { error?: string };
  if (!res.ok) throw new Error(result.error ?? `Request failed (${res.status})`);
  return result;
}

export async function loadGames(): Promise<Game[]> {
  try {
    const res = await fetch("/api/games", { cache: "no-store" });
    if (res.ok && res.headers.get("content-type")?.includes("application/json")) {
      const data = (await res.json()) as Game[];
      if (Array.isArray(data) && data.length > 0) return data;
    }
  } catch {
    // Fall back to bundled games when running without the local dev server.
  }
  return BUNDLED_GAMES;
}

export const loadGlobalPalette = () => call<Palette>("/api/palette");

export const updatePalette = (gameId: string | null, changes: PalettePatch) =>
  call<Palette>("/api/palette", { gameId, changes });

export const loadSettings = () => call<{ agentHandle: string }>("/api/settings");

export const saveSettings = (settings: { agentHandle: string }) =>
  call<{ agentHandle: string }>("/api/settings", settings);

export const saveGame = (game: {
  id?: string;
  name: string;
  description?: string;
  unrealProject?: string;
  player?: Game["player"];
}) => call<Game[]>("/api/games/save", game);

export const deleteGame = (id: string) => call<Game[]>("/api/games/delete", { id });

export const pickDirectory = (currentPath?: string) =>
  call<{ path: string | null }>("/api/pick-directory", { currentPath });

export const createLevel = (gameId: string, title: string, brief?: string, storyId?: string) =>
  call<{ games: Game[]; levelId: string; variantId: string }>("/api/level/create", {
    gameId,
    title,
    brief,
    storyId,
  });

export const setLevelStory = (gameId: string, levelId: string, storyId?: string) =>
  call<Game[]>("/api/level/story", { gameId, levelId, storyId });

export const updateLevel = (
  gameId: string,
  levelId: string,
  edit: { title?: string; brief?: string },
) => call<Game[]>("/api/level/update", { gameId, levelId, ...edit });

export const pickLevelVariant = (gameId: string, levelId: string, variantId: string) =>
  call<Game[]>("/api/level/pick", { gameId, levelId, variantId });

export const unpickLevelVariant = (gameId: string, levelId: string) =>
  call<Game[]>("/api/level/unpick", { gameId, levelId });

export const duplicateLevelVariant = (
  gameId: string,
  levelId: string,
  sourceVariantId: string,
  label?: string,
) =>
  call<{ games: Game[]; variantId: string }>("/api/level/duplicate", {
    gameId,
    levelId,
    sourceVariantId,
    label,
  });

export function keepSketch(
  gameId: string,
  levelId: string | undefined,
  area: import("../area/types.ts").Area,
) {
  const { id: _id, ...sketch } = area;
  return call<{ games: Game[]; levelId: string; variantId: string }>("/api/level/keep", {
    gameId,
    levelId,
    sketch,
  });
}
