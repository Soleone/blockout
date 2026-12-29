import type { Area } from "@/area/types.ts";
import type { NotesFile } from "./types.ts";

export type StorageMode = "local" | "browser";

function storageKey(areaId: string): string {
  return `level-design:notes:${areaId}`;
}

export async function loadNotes(
  areaId: string,
): Promise<{ notesFile: NotesFile; mode: StorageMode }> {
  try {
    const res = await fetch(`/api/notes/${encodeURIComponent(areaId)}`, { cache: "no-store" });
    if (res.ok && res.headers.get("content-type")?.includes("application/json")) {
      const notesFile = (await res.json()) as NotesFile;
      return { notesFile, mode: "local" };
    }
  } catch {
    // Fall back to browser storage when running without the local dev server.
  }

  try {
    const raw = localStorage.getItem(storageKey(areaId));
    if (raw) {
      const parsed = JSON.parse(raw) as NotesFile;
      if (parsed && Array.isArray(parsed.notes)) {
        return { notesFile: parsed, mode: "browser" };
      }
    }
  } catch {
    // Ignore storage read errors.
  }
  return { notesFile: { areaId, notes: [] }, mode: "browser" };
}

export async function saveNotes(notesFile: NotesFile, mode: StorageMode): Promise<void> {
  if (mode === "local") {
    const res = await fetch(`/api/notes/${encodeURIComponent(notesFile.areaId)}`, {
      method: "PUT",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(notesFile),
    });
    if (!res.ok) throw new Error(`Failed to save notes (${res.status})`);
    return;
  }
  localStorage.setItem(storageKey(notesFile.areaId), JSON.stringify(notesFile));
}

export async function saveNoteImage(
  areaId: string,
  filename: string,
  dataUrl: string,
  mode: StorageMode,
): Promise<string> {
  if (mode !== "local") return dataUrl;
  const res = await fetch(
    `/api/notes/${encodeURIComponent(areaId)}/image/${encodeURIComponent(filename)}`,
    {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ dataUrl }),
    },
  );
  if (!res.ok) throw new Error(`Failed to save view image (${res.status})`);
  const body = (await res.json()) as { path: string };
  return body.path;
}

export function resolveNoteAssetUrl(
  areaId: string,
  pathOrDataUrl: string | undefined,
): string | undefined {
  if (!pathOrDataUrl) return undefined;
  if (pathOrDataUrl.startsWith("data:") || pathOrDataUrl.startsWith("http")) {
    return pathOrDataUrl;
  }
  const slash = pathOrDataUrl.lastIndexOf("/");
  const filename = slash >= 0 ? pathOrDataUrl.slice(slash + 1) : pathOrDataUrl;
  return `/api/notes/${encodeURIComponent(areaId)}/asset/${encodeURIComponent(filename)}`;
}

export async function loadAreaFromDisk(areaId: string): Promise<Area | null> {
  try {
    const res = await fetch(`/api/area/${encodeURIComponent(areaId)}`, { cache: "no-store" });
    if (res.ok && res.headers.get("content-type")?.includes("application/json")) {
      return (await res.json()) as Area;
    }
  } catch {
    // Ignore when running statically.
  }
  return null;
}

export async function saveAreaToDisk(
  area: Area,
  options?: { summary?: string; author?: string },
): Promise<{ ok: true; canUndo: boolean }> {
  const params = new URLSearchParams();
  if (options?.summary) params.set("summary", options.summary);
  if (options?.author) params.set("author", options.author);
  const query = params.size ? `?${params.toString()}` : "";
  const res = await fetch(`/api/area/${encodeURIComponent(area.id)}${query}`, {
    method: "PUT",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(area),
  });
  if (!res.ok) {
    const body = (await res.json().catch(() => ({}))) as { error?: string };
    throw new Error(body.error ?? `Failed to save area (${res.status})`);
  }
  return (await res.json()) as { ok: true; canUndo: boolean };
}

export async function revertNoteOnDisk(
  areaId: string,
  noteId: string,
): Promise<{ area: Area; notesFile: NotesFile }> {
  const res = await fetch(
    `/api/notes/${encodeURIComponent(areaId)}/revert/${encodeURIComponent(noteId)}`,
    { method: "POST" },
  );
  if (!res.ok) {
    const body = (await res.json().catch(() => ({}))) as { error?: string };
    throw new Error(body.error ?? `Failed to revert note (${res.status})`);
  }
  return (await res.json()) as { area: Area; notesFile: NotesFile };
}
