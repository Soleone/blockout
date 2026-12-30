import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { z } from "zod";
import { historyStore } from "../history/store.ts";
import { checkSlug } from "../story/checkDraft.ts";
import type { Game } from "../workspace/types.ts";
import { type OpenWorld, type World, world, worldChange } from "./types.ts";

function parse<T>(schema: z.ZodType<T>, value: unknown): T {
  const result = schema.safeParse(value);
  if (result.success) return result.data;
  const [issue] = result.error.issues;
  throw new Error(`${issue.path.join(".") || "The world"}: ${issue.message}`);
}

function merged(items: { id: string }[], edits: { id: string }[] = [], removed: string[] = []) {
  const byId = new Map(items.map((item) => [item.id, item]));
  for (const id of removed) {
    if (!byId.delete(id)) throw new Error(`Nothing called ${id} to remove`);
  }
  for (const edit of edits) {
    const fields = Object.entries({ ...byId.get(edit.id), ...edit });
    byId.set(edit.id, {
      id: edit.id,
      ...Object.fromEntries(fields.filter(([, value]) => value !== null)),
    });
  }
  return [...byId.values()];
}

function checkReferences({ places, links }: World, game: Game): void {
  const ids = new Set(places.map(({ id }) => id));
  for (const { id, from, to } of links) {
    for (const end of [from, to]) {
      if (!ids.has(end)) throw new Error(`Link ${id} leads to a missing place: ${end}`);
    }
    if (from === to) throw new Error(`Link ${id} must join two different places`);
  }
  const builders = new Map<string, string>();
  for (const { id, level } of places) {
    if (!level) continue;
    const other = builders.get(level);
    if (other) throw new Error(`${level} already builds ${other}, so it can't build ${id} as well`);
    builders.set(level, id);
    if (!game.levels.some((each) => each.id === level)) {
      throw new Error(`${id} names a level that is not in this game: ${level}`);
    }
  }
}

/** One world map per game. Every change can be undone and redone. */
export function worldStore(folder: string, games: () => Game[]) {
  const history = historyStore(folder);

  function gameOf(id: string): Game {
    checkSlug(id, "A game");
    const game = games().find((each) => each.id === id);
    if (!game) throw new Error(`No game ${id}`);
    return game;
  }

  const fileOf = (gameId: string) => join(folder, `${gameId}.json`);

  function load(gameId: string): World {
    const file = fileOf(gameId);
    if (!existsSync(file)) return { places: [], links: [] };
    return parse(world, JSON.parse(readFileSync(file, "utf8")));
  }

  function write(gameId: string, next: World): OpenWorld {
    mkdirSync(folder, { recursive: true });
    const file = fileOf(gameId);
    writeFileSync(`${file}.tmp`, `${JSON.stringify(next, null, 2)}\n`);
    renameSync(`${file}.tmp`, file);
    return read(gameId);
  }

  function read(gameId: string): OpenWorld {
    gameOf(gameId);
    return {
      world: load(gameId),
      canUndo: history.canUndo("world", gameId),
      canRedo: history.canRedo("world", gameId),
    };
  }

  function step(direction: "undo" | "redo", gameId: string): OpenWorld {
    gameOf(gameId);
    return write(gameId, history.step(direction, "world", gameId, load(gameId)));
  }

  return {
    read,
    /** Removing a place also removes its links. */
    change(gameId: string, raw: unknown): OpenWorld {
      const game = gameOf(gameId);
      const edit = parse(worldChange, raw);
      const before = load(gameId);
      const gone = new Set(edit.removePlaces);
      const links = before.links.filter(({ from, to }) => !gone.has(from) && !gone.has(to));
      const next = parse(world, {
        places: merged(before.places, edit.places, edit.removePlaces),
        links: merged(links, edit.links, edit.removeLinks),
      });
      checkReferences(next, game);
      history.record({ kind: "world", targetId: gameId, summary: "Changed the world", before });
      return write(gameId, next);
    },
    undo: (gameId: string) => step("undo", gameId),
    redo: (gameId: string) => step("redo", gameId),
  };
}

export type WorldStore = ReturnType<typeof worldStore>;
