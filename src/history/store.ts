import { existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";

const MAX_STEPS = 30;
const SAFE_SEGMENT = /^[a-zA-Z0-9._-]+$/;

export type HistoryKind = "area" | "notes" | "world";

export interface HistoryEntry<T = unknown> {
  id: string;
  timestamp: string;
  author: string;
  summary: string;
  kind: HistoryKind;
  targetId: string;
  before: T;
}

export interface HistorySummary {
  id: string;
  timestamp: string;
  author: string;
  summary: string;
  kind: HistoryKind;
  targetId: string;
}

function writeAtomic(filePath: string, value: unknown): void {
  mkdirSync(dirname(filePath), { recursive: true });
  const tmp = `${filePath}.tmp-${process.pid}-${Date.now()}`;
  writeFileSync(tmp, `${JSON.stringify(value, null, 2)}\n`);
  renameSync(tmp, filePath);
}

/** Disk-backed undo and redo stacks under `<root>/.history/`. */
export function historyStore(root: string) {
  function fileOf(kind: HistoryKind, targetId: string): string {
    if (!SAFE_SEGMENT.test(targetId) || targetId.includes("..")) {
      throw new Error(`Invalid history target: ${targetId}`);
    }
    return join(root, ".history", `${kind}-${targetId}.json`);
  }

  const redoFileOf = (kind: HistoryKind, targetId: string) =>
    fileOf(kind, targetId).replace(/json$/, "redo.json");

  function readEntries<T = unknown>(
    kind: HistoryKind,
    targetId: string,
    file = fileOf(kind, targetId),
  ): HistoryEntry<T>[] {
    if (!existsSync(file)) return [];
    return JSON.parse(readFileSync(file, "utf8")) as HistoryEntry<T>[];
  }

  function list(kind: HistoryKind, targetId: string): HistorySummary[] {
    return readEntries(kind, targetId).map(({ before: _before, ...meta }) => meta);
  }

  function record<T>(input: {
    kind: HistoryKind;
    targetId: string;
    author?: string;
    summary?: string;
    before: T;
  }): HistoryEntry<T> {
    const entry: HistoryEntry<T> = {
      id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
      timestamp: new Date().toISOString(),
      author: input.author?.trim() || "Host",
      summary: input.summary?.trim() || `Updated ${input.kind}`,
      kind: input.kind,
      targetId: input.targetId,
      before: input.before,
    };
    const next = [...readEntries<T>(input.kind, input.targetId), entry].slice(-MAX_STEPS);
    writeAtomic(fileOf(input.kind, input.targetId), next);
    rmSync(redoFileOf(input.kind, input.targetId), { force: true });
    return entry;
  }

  function pop<T = unknown>(
    kind: HistoryKind,
    targetId: string,
  ): { entry: HistoryEntry<T>; remaining: number } {
    const steps = readEntries<T>(kind, targetId);
    const entry = steps.pop();
    if (!entry) throw new Error("Nothing to undo");
    writeAtomic(fileOf(kind, targetId), steps);
    return { entry, remaining: steps.length };
  }

  /**
   * Undoes or redoes one step and returns the state to restore. `current` goes on the other stack.
   */
  function step<T>(direction: "undo" | "redo", kind: HistoryKind, targetId: string, current: T): T {
    const files = { undo: fileOf(kind, targetId), redo: redoFileOf(kind, targetId) };
    const source = readEntries<T>(kind, targetId, files[direction]);
    const entry = source.pop();
    if (!entry) throw new Error(`Nothing to ${direction}`);
    const other = files[direction === "undo" ? "redo" : "undo"];
    writeAtomic(other, [...readEntries<T>(kind, targetId, other), { ...entry, before: current }]);
    writeAtomic(files[direction], source);
    return entry.before;
  }

  return {
    step,
    canRedo: (kind: HistoryKind, targetId: string) =>
      readEntries(kind, targetId, redoFileOf(kind, targetId)).length > 0,
    list,
    record,
    pop,
    canUndo: (kind: HistoryKind, targetId: string) => readEntries(kind, targetId).length > 0,
  };
}
