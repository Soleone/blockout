import { createHash } from "node:crypto";
import { basename, dirname, resolve } from "node:path";
import type { Area, PlayerSpec } from "../src/area/types.ts";
import { walkInput } from "../src/area/walkEvidence.ts";
import { resolveAppPaths } from "../src/workspace/paths.ts";
import { workspaceStore } from "../src/workspace/store.ts";
import { levelOfVariant, promisesFor } from "../src/world/promises.ts";
import { worldStore } from "../src/world/store.ts";
import { gamePlayer } from "../src/workspace/types.ts";
import { readBuildyard } from "../src/workspace/buildyard.ts";

export function gameMeasurements(id: string) {
  const game = workspaceStore(resolveAppPaths().dataDir)
    .configuredGames()
    .find((g) => g.id === id);
  if (!game) throw new Error("Unknown game: " + id);
  const project = readBuildyard(game.unrealProject);
  // Checking against a default body would pass jumps and gaps this game's player cannot make.
  if (game.unrealProject && !project.player && !game.player)
    throw new Error(`${game.unrealProject}: ${project.status}. Fix the link or pass --player.`);
  return { ...gamePlayer(game.player), ...project.player };
}

/** The game that lists a saved draft, so its player is used without having to be named. */
export function gameOf(areaPath: string): string | undefined {
  const paths = resolveAppPaths();
  if (dirname(resolve(areaPath)) !== resolve(paths.areasDir)) return;
  const id = basename(areaPath, ".json");
  return workspaceStore(paths.dataDir)
    .configuredGames()
    .find((g) => g.levels.some((l) => l.variants.some((v) => v.id === id)))?.id;
}

/** What the world map asks of a saved draft, or nothing when no level of the game lists it. */
export function mapPromises(gameId: string, areaId: string) {
  const paths = resolveAppPaths();
  const games = workspaceStore(paths.dataDir).configuredGames();
  const level = levelOfVariant(
    games.find(({ id }) => id === gameId),
    areaId,
  );
  if (!level) return;
  return promisesFor(worldStore(paths.worldsDir, () => games).read(gameId).world, level);
}

export function walkRevision(area: Area, player?: Partial<PlayerSpec>) {
  return createHash("sha256").update(walkInput(area, player)).digest("hex");
}
