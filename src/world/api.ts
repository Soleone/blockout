import type { OpenWorld, WorldChange } from "./types.ts";

async function call(path: string, gameId: string, body?: object): Promise<OpenWorld> {
  const response = await fetch(
    `/api/world${path}?id=${encodeURIComponent(gameId)}`,
    body && {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
    },
  );
  if (!response.headers.get("content-type")?.startsWith("application/json")) {
    throw new Error("The world map needs the local app: run pnpm dev");
  }
  const result = (await response.json()) as OpenWorld & { error?: string };
  if (!response.ok) throw new Error(result.error);
  return result;
}

export const loadWorld = (gameId: string) => call("", gameId);
export const changeWorld = (gameId: string, change: WorldChange) => call("/change", gameId, change);
export const undoWorld = (gameId: string) => call("/undo", gameId, {});
export const redoWorld = (gameId: string) => call("/redo", gameId, {});
