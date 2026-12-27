import {
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  renameSync,
  writeFileSync,
} from "node:fs";
import { join } from "node:path";
import { checkDraft, checkSlug } from "./checkDraft.ts";
import type { Draft, Moment, Storyboard } from "./types.ts";

const UNDO_STEPS = 30;

export type DraftChange = Partial<Omit<Draft, "id" | "moments">> & {
  /** A known id changes only the fields given; a new one is added at the end, or after the moment `after` names. */
  moments?: (Partial<Moment> & { id: string; after?: string })[];
  removeMoments?: string[];
};

function changedDraft(draft: Draft, change: DraftChange): Draft {
  const { moments: edits = [], removeMoments = [], ...fields } = change;
  const moments = draft.moments.filter(({ id }) => !removeMoments.includes(id));
  for (const { after, ...edit } of edits) {
    const index = moments.findIndex(({ id }) => id === edit.id);
    if (index >= 0) {
      moments[index] = { ...moments[index], ...edit };
      continue;
    }
    const before = moments.findIndex(({ id }) => id === after);
    if (after && before < 0) throw new Error(`No moment ${after} to put ${edit.id} after`);
    // checkDraft refuses a new moment with fields missing.
    moments.splice(after ? before + 1 : moments.length, 0, edit as Moment);
  }
  return { ...draft, ...fields, id: draft.id, moments };
}

/** Storyboards as files, one each. Every change can be undone. */
export function storyStore(folder: string) {
  const fileOf = (id: string) => {
    checkSlug(id, "A storyboard");
    return join(folder, `${id}.json`);
  };
  const historyOf = (id: string) => join(folder, ".history", `${id}.json`);

  function writeJson(path: string, value: unknown): void {
    writeFileSync(`${path}.tmp`, `${JSON.stringify(value, null, 2)}\n`);
    renameSync(`${path}.tmp`, path);
  }

  function read(id: string): Storyboard {
    const file = fileOf(id);
    if (!existsSync(file)) throw new Error(`No storyboard ${id}`);
    return JSON.parse(readFileSync(file, "utf8")) as Storyboard;
  }

  function history(id: string): Storyboard[] {
    return existsSync(historyOf(id))
      ? (JSON.parse(readFileSync(historyOf(id), "utf8")) as Storyboard[])
      : [];
  }

  function writeHistory(id: string, steps: Storyboard[]): void {
    mkdirSync(join(folder, ".history"), { recursive: true });
    writeJson(historyOf(id), steps);
  }

  function change(id: string, edit: (story: Storyboard) => Partial<Storyboard>): Storyboard {
    const before = read(id);
    const after = { ...before, ...edit(before), id };
    writeHistory(id, [...history(id), before].slice(-UNDO_STEPS));
    writeJson(fileOf(id), after);
    return after;
  }

  function draftOf(story: Storyboard, id: string): Draft {
    const draft = story.drafts.find((each) => each.id === id);
    if (!draft) throw new Error(`No draft ${id} in ${story.id}`);
    return draft;
  }

  return {
    read,
    change,
    list: () =>
      readdirSync(folder)
        .filter((file) => file.endsWith(".json"))
        .sort()
        .map((file) => read(file.slice(0, -".json".length))),
    canUndo: (id: string) => history(id).length > 0,
    create(id: string, title: string, brief: string): void {
      if (existsSync(fileOf(id))) throw new Error(`There already is a storyboard ${id}`);
      const story: Storyboard = {
        id,
        title,
        brief,
        fixed: [],
        ideas: [],
        questions: [],
        drafts: [],
      };
      writeJson(fileOf(id), story);
    },
    undo(id: string): void {
      const steps = history(id);
      const last = steps.pop();
      if (!last) throw new Error("Nothing to undo");
      writeJson(fileOf(id), last);
      writeHistory(id, steps);
    },
    /** Adds a draft, or replaces the one with the same id. */
    saveDraft(id: string, draft: Draft): void {
      checkDraft(draft);
      change(id, ({ drafts }) => ({
        drafts: drafts.some((each) => each.id === draft.id)
          ? drafts.map((each) => (each.id === draft.id ? draft : each))
          : [...drafts, draft],
      }));
    },
    changeDraft(id: string, draftId: string, edit: DraftChange): void {
      change(id, (story) => {
        const draft = changedDraft(draftOf(story, draftId), edit);
        checkDraft(draft);
        return { drafts: story.drafts.map((each) => (each.id === draftId ? draft : each)) };
      });
    },
    removeDraft(id: string, draftId: string): void {
      change(id, (story) => {
        draftOf(story, draftId);
        return {
          drafts: story.drafts.filter((each) => each.id !== draftId),
          picked: story.picked === draftId ? undefined : story.picked,
        };
      });
    },
    pick(id: string, draftId: string): void {
      change(id, (story) => ({ picked: draftOf(story, draftId).id }));
    },
    duplicateDraft(id: string, draftId: string, title?: string): string {
      let nextId = "";
      change(id, (story) => {
        const source = draftOf(story, draftId);
        let n = 2;
        nextId = `${source.id}-v${n}`;
        while (story.drafts.some((each) => each.id === nextId)) {
          n++;
          nextId = `${source.id}-v${n}`;
        }
        const clone: Draft = {
          ...structuredClone(source),
          id: nextId,
          title: title?.trim() || `${source.title} (copy)`,
        };
        return { drafts: [...story.drafts, clone] };
      });
      return nextId;
    },
  };
}

export type StoryStore = ReturnType<typeof storyStore>;
