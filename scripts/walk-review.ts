import { createHash } from "node:crypto";
import type { Area, PlayerSpec } from "../src/area/types.ts";
import { buildWalkPlan } from "../src/area/unreal.ts";
import { resolveAppPaths } from "../src/workspace/paths.ts";
import { workspaceStore } from "../src/workspace/store.ts";
import { gamePlayer } from "../src/workspace/types.ts";
import { readBuildyard } from "../src/workspace/buildyard.ts";

export function gameMeasurements(id: string) {
  const game = workspaceStore(resolveAppPaths().dataDir)
    .configuredGames()
    .find((g) => g.id === id);
  if (!game) throw new Error("Unknown game: " + id);
  return { ...gamePlayer(game.player), ...readBuildyard(game.unrealProject).player };
}

export function walkRevision(area: Area, player?: Partial<PlayerSpec>) {
  return createHash("sha256")
    .update(JSON.stringify([area, buildWalkPlan(area, player).player]))
    .digest("hex");
}
