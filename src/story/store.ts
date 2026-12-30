import {
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  renameSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { dirname, join } from "node:path";
import { checkDraft, checkSlug } from "./checkDraft.ts";
import type { Draft, Moment, Storyboard, StoryParent } from "./types.ts";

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

/** Storyboards as files, one each. Every change can be undone and redone. */
export function storyStore(folder: string) {
  const fileOf = (id: string) => {
    checkSlug(id, "A storyboard");
    return join(folder, `${id}.json`);
  };
  const historyOf = (id: string) => join(folder, ".history", `${id}.json`);
  const redoOf = (id: string) => join(folder, ".history", `${id}.redo.json`);

  function writeJson(path: string, value: unknown): void {
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(`${path}.tmp`, `${JSON.stringify(value, null, 2)}\n`);
    renameSync(`${path}.tmp`, path);
  }

  function read(id: string): Storyboard {
    const file = fileOf(id);
    if (!existsSync(file)) throw new Error(`No storyboard ${id}`);
    return JSON.parse(readFileSync(file, "utf8")) as Storyboard;
  }

  function stepsIn(file: string): Storyboard[] {
    return existsSync(file) ? (JSON.parse(readFileSync(file, "utf8")) as Storyboard[]) : [];
  }

  /** Moves the story one step along one stack and keeps the current one on the other. */
  function step(id: string, direction: "undo" | "redo"): void {
    const [from, to] =
      direction === "undo" ? [historyOf(id), redoOf(id)] : [redoOf(id), historyOf(id)];
    const steps = stepsIn(from);
    const next = steps.pop();
    if (!next) throw new Error(`Nothing to ${direction}`);
    writeJson(to, [...stepsIn(to), read(id)]);
    writeJson(fileOf(id), next);
    writeJson(from, steps);
  }

  function change(id: string, edit: (story: Storyboard) => Partial<Storyboard>): Storyboard {
    const before = read(id);
    const after = { ...before, ...edit(before), id };
    writeJson(historyOf(id), [...stepsIn(historyOf(id)), before].slice(-UNDO_STEPS));
    rmSync(redoOf(id), { force: true });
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
      existsSync(folder)
        ? readdirSync(folder)
            .filter((file) => file.endsWith(".json"))
            .sort()
            .map((file) => read(file.slice(0, -".json".length)))
        : [],
    canUndo: (id: string) => stepsIn(historyOf(id)).length > 0,
    canRedo: (id: string) => stepsIn(redoOf(id)).length > 0,
    create(id: string, title: string, brief: string, parent?: StoryParent): void {
      if (existsSync(fileOf(id))) throw new Error(`There already is a storyboard ${id}`);
      const story: Storyboard = {
        id,
        title,
        brief,
        ...(parent ? { parent } : {}),
        fixed: [],
        ideas: [],
        questions: [],
        drafts: [],
      };
      writeJson(fileOf(id), story);
    },
    undo: (id: string) => step(id, "undo"),
    redo: (id: string) => step(id, "redo"),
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
    updateMeta(id: string, edit: { title?: string; brief?: string }): void {
      change(id, (story) => {
        const next: Partial<Storyboard> = {};
        if (edit.title !== undefined) {
          const cleanTitle = edit.title.trim();
          if (!cleanTitle) throw new Error("Storyboard title is required");
          next.title = cleanTitle;
        }
        if (edit.brief !== undefined) {
          next.brief = edit.brief.trim();
        }
        return Object.keys(next).length > 0 ? next : { title: story.title };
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
    unpick(id: string): void {
      change(id, () => ({ picked: undefined }));
    },
    /** Creates a child storyboard for a beat and links it from that beat. */
    expandBeat(parentId: string, draftId: string, beatId: string): { childId: string } {
      const parent = read(parentId);
      const draft = draftOf(parent, draftId);
      const beat = draft.moments.find((m) => m.id === beatId);
      if (!beat) throw new Error(`No beat ${beatId} in ${draftId}`);
      if (beat.storyboard && existsSync(fileOf(beat.storyboard))) {
        return { childId: beat.storyboard };
      }

      let childId = `${parentId}-${beatId}`;
      let n = 2;
      while (existsSync(fileOf(childId))) {
        childId = `${parentId}-${beatId}-${n}`;
        n++;
      }

      const childDrafts: Draft[] = [];
      if (beat.steps && beat.steps.length > 0) {
        const count = beat.steps.length;
        const stepMinutes = Math.max(0.5, Math.round((beat.minutes / count) * 10) / 10);
        const childMoments: Moment[] = beat.steps.map((step, i) => ({
          id: `step-${i + 1}`,
          title: step.teaches ?? `Step ${i + 1}`,
          text: step.text,
          minutes: stepMinutes,
          x: Math.round(12 + (count === 1 ? 38 : (i / (count - 1)) * 76)),
          y: 25,
        }));
        childDrafts.push({
          id: "initial",
          title: `${beat.title} (current)`,
          idea: beat.text,
          spaces: [{ name: beat.title, x: 5, y: 10, w: 90, h: 30 }],
          moments: childMoments,
          ways: [],
        });
      }

      const childStory: Storyboard = {
        id: childId,
        title: beat.title,
        brief: beat.text,
        parent: { storyboardId: parentId, beatId },
        fixed: [],
        ideas: [],
        questions: [],
        drafts: childDrafts,
      };
      writeJson(fileOf(childId), childStory);

      change(parentId, (story) => ({
        drafts: story.drafts.map((d) =>
          d.id === draftId
            ? {
                ...d,
                moments: d.moments.map((m) =>
                  m.id === beatId ? { ...m, storyboard: childId } : m,
                ),
              }
            : d,
        ),
      }));

      return { childId };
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
