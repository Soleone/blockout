import type { Storyboard, View } from "./types.ts";

export interface OpenStory {
  story: Storyboard;
  canUndo: boolean;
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

export const listStories = () => call<Pick<Storyboard, "id" | "title">[]>("/api/stories");
export const loadStory = (id: string) => call<OpenStory>(at("", id));
export const undoStory = (id: string) => call<OpenStory>(at("/undo", id), {});
export const pickDraft = (id: string, draft: string) => call<OpenStory>(at("/pick", id), { draft });
export const duplicateDraft = (id: string, draft: string, title?: string) =>
  call<OpenStory & { variantId: string }>(at("/duplicate", id), { draft, title });
export const reportView = (view: View) => call("/api/view", view);
