import type { Game } from "@/workspace/types.ts";
import type { Storyboard, StorySummary, View } from "./types.ts";

export interface OpenStory {
  story: Storyboard;
  canUndo: boolean;
  canRedo: boolean;
}

async function call<T>(path: string, body?: object): Promise<T> {
  const response = await fetch(
    path,
    body && {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
    },
  );
  if (!response.headers.get("content-type")?.startsWith("application/json")) {
    throw new Error("Storyboards need the local app: run pnpm dev");
  }
  const result = (await response.json()) as T & { error?: string };
  if (!response.ok) throw new Error(result.error);
  return result;
}

const at = (action: string, id: string) => `/api/story${action}?id=${encodeURIComponent(id)}`;

export const listStories = () => call<StorySummary[]>("/api/stories");
export const loadStory = (id: string) => call<OpenStory>(at("", id));
export const createStory = (gameId: string, title: string, brief: string, levelId?: string) =>
  call<{ storyId: string; games?: Game[] }>("/api/story/create", { gameId, title, brief, levelId });
export const undoStory = (id: string) => call<OpenStory>(at("/undo", id), {});
export const redoStory = (id: string) => call<OpenStory>(at("/redo", id), {});
export const updateStoryMeta = (id: string, edit: { title?: string; brief?: string }) =>
  call<OpenStory>(at("/update", id), edit);
export const updateDraft = (
  id: string,
  draft: string,
  edit: {
    title?: string;
    idea?: string;
    moments?: { id: string; title?: string; text?: string }[];
  },
) => call<OpenStory>(at("/change-draft", id), { draft, ...edit });
export const pickDraft = (id: string, draft: string) => call<OpenStory>(at("/pick", id), { draft });
export const unpickDraft = (id: string) => call<OpenStory>(at("/unpick", id), {});
export const duplicateDraft = (id: string, draft: string, title?: string) =>
  call<OpenStory & { variantId: string }>(at("/duplicate", id), { draft, title });
export const linkLevel = (
  id: string,
  gameId: string,
  draft: string,
  moment: string,
  level: string,
) => call<OpenStory>(at("/link-level", id), { gameId, draft, moment, level });
export const expandBeat = (id: string, draft: string, beatId: string, gameId?: string) =>
  call<{ childId: string }>(at("/expand-beat", id), { draft, beatId, gameId });
export const reportView = (view: View) => call("/api/view", view);
