import { Box, GitFork, Lock, Plus, Redo2, Undo2 } from "lucide-react";
import { useEffect, useState } from "react";
import { InlineEdit } from "@/components/InlineEdit.tsx";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useHotkey } from "@/hotkeys/HotkeysProvider.tsx";
import { HotkeyTooltip } from "@/hotkeys/HotkeyTooltip.tsx";
import { useMultiplayer } from "@/multiplayer/session.tsx";
import { IndexCard, IndexGrid, IndexHeader, type IndexCardState } from "@/workspace/IndexCard.tsx";
import type { AppRoute, Game } from "@/workspace/types.ts";
import { VariantMenu } from "@/workspace/VariantMenu.tsx";
import {
  createStory,
  duplicateDraft,
  expandBeat,
  loadStory,
  linkLevel,
  type OpenStory,
  pickDraft,
  redoStory,
  undoStory,
  unpickDraft,
  updateDraft,
  updateStoryMeta,
} from "./api.ts";
import type { Palette } from "./palette.ts";
import { DraftView } from "./DraftView.tsx";
import { Pacing, StoryMap } from "./StoryMap.tsx";
import { activeStoryDraft, StoryPreview, useStoryPreview } from "./StoryPreview.tsx";
import type { Draft, Storyboard, StorySummary } from "./types.ts";

type StoryRoute = Extract<AppRoute, { section: "stories" }>;

function StoryIndexCard({
  story,
  subCount,
  linkedLevels,
  onOpen,
}: {
  story: StorySummary;
  subCount: number;
  linkedLevels: { id: string; title: string }[];
  onOpen: () => void;
}) {
  const fullStory = useStoryPreview(story.id);
  const draft = activeStoryDraft(fullStory);
  const beatCount = draft?.moments.length ?? 0;
  const totalMinutes = draft?.moments.reduce((sum, m) => sum + (m.minutes || 0), 0) ?? 0;

  const state: IndexCardState = story.picked
    ? { kind: "locked", label: story.pickedTitle ?? story.picked }
    : story.draftCount > 1
      ? { kind: "exploring", count: story.draftCount }
      : { kind: "draft", empty: story.draftCount === 0 };

  const hasMeta = beatCount > 0 || subCount > 0 || linkedLevels.length > 0;

  return (
    <IndexCard
      title={story.title}
      brief={story.brief}
      state={state}
      preview={<StoryPreview story={fullStory} />}
      meta={
        hasMeta ? (
          <>
            {beatCount > 0 ? (
              <span>
                {beatCount} {beatCount === 1 ? "beat" : "beats"}
                {totalMinutes > 0 ? ` · ${totalMinutes}m` : ""}
              </span>
            ) : null}
            {subCount > 0 ? <span>{subCount} nested</span> : null}
            {linkedLevels.length > 0 ? (
              <span className="inline-flex min-w-0 items-center gap-1">
                <Box className="size-3.5 shrink-0" />
                <span className="truncate">
                  {linkedLevels.length === 1
                    ? linkedLevels[0].title
                    : `${linkedLevels.length} levels`}
                </span>
              </span>
            ) : null}
          </>
        ) : undefined
      }
      onClick={onOpen}
    />
  );
}

function StoryOverview({
  game,
  stories,
  onOpenStory,
  onCreated,
}: {
  game: Game;
  stories: StorySummary[];
  onOpenStory: (storyId: string) => void;
  onCreated: (storyId: string) => void;
}) {
  const [creating, setCreating] = useState(false);
  const [title, setTitle] = useState("");
  const [brief, setBrief] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  const { mode: mpMode } = useMultiplayer();

  useHotkey({
    id: "story.new",
    shortcut: "n",
    label: "New storyboard",
    group: "Storyboard",
    enabled: mpMode !== "guest",
    handler: () => setCreating((v) => !v),
  });

  const gameStoryIds = new Set(game.stories);
  const byId = new Map(stories.map((s) => [s.id, s]));
  // Show top-level storyboards belonging to this game (child sub-storyboards live under their parent beat).
  const topLevel = game.stories
    .map(
      (id) =>
        byId.get(id) ?? {
          id,
          title: id,
          brief: "",
          draftCount: 0,
        },
    )
    .filter((s) => !s.parent);

  // Also count how many child storyboards belong to each parent.
  const childCounts = new Map<string, number>();
  for (const s of stories) {
    if (s.parent && (gameStoryIds.has(s.id) || gameStoryIds.has(s.parent.storyboardId))) {
      childCounts.set(s.parent.storyboardId, (childCounts.get(s.parent.storyboardId) ?? 0) + 1);
    }
  }

  async function handleCreate(e: React.FormEvent) {
    e.preventDefault();
    if (!title.trim() || busy) return;
    setBusy(true);
    setError(undefined);
    try {
      const { storyId } = await createStory(game.id, title.trim(), brief.trim());
      setTitle("");
      setBrief("");
      setCreating(false);
      onCreated(storyId);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not create storyboard");
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="flex flex-col gap-6 pb-20">
      <IndexHeader
        title="Storyboards"
        subtitle={`Player journeys and pacing drafts for ${game.name}.`}
        action={
          mpMode !== "guest" ? (
            <HotkeyTooltip label="New storyboard" shortcut="n">
              <Button size="sm" onClick={() => setCreating((v) => !v)}>
                <Plus data-icon="inline-start" />
                New storyboard
              </Button>
            </HotkeyTooltip>
          ) : undefined
        }
      />

      {creating ? (
        <form
          onSubmit={(e) => void handleCreate(e)}
          onKeyDown={(e) => {
            if (e.key === "Escape") {
              setCreating(false);
              setError(undefined);
            }
          }}
          className="flex flex-col gap-3 rounded-2xl bg-card p-5 shadow-sm"
        >
          <div className="grid gap-3 sm:grid-cols-2">
            <Input
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="Storyboard title (e.g. The Ravine Descent)"
              autoFocus
            />
            <Input
              value={brief}
              onChange={(e) => setBrief(e.target.value)}
              placeholder="Short brief (optional)"
            />
          </div>
          {error ? <p className="text-xs text-destructive">{error}</p> : null}
          <div className="flex items-center gap-2">
            <Button type="submit" size="sm" disabled={!title.trim() || busy}>
              Create storyboard
            </Button>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={() => {
                setCreating(false);
                setError(undefined);
              }}
            >
              Cancel
            </Button>
          </div>
        </form>
      ) : null}

      {topLevel.length === 0 ? (
        <p className="text-muted-foreground">
          No storyboards in {game.name} yet. Click New storyboard or ask the agent to draft one.
        </p>
      ) : (
        <IndexGrid>
          {topLevel.map((story) => (
            <StoryIndexCard
              key={story.id}
              story={story}
              subCount={childCounts.get(story.id) ?? 0}
              linkedLevels={game.levels.filter((l) => l.storyId === story.id)}
              onOpen={() => onOpenStory(story.id)}
            />
          ))}
        </IndexGrid>
      )}
    </main>
  );
}

/** The journey before the levels: index, side-by-side compare while exploring, or full-screen locked variant. */
export function StoryPage({
  game,
  globalPalette,
  stories,
  route,
  changes,
  onNavigate,
  onOpenLevel,
  onStoriesChange,
}: {
  game: Game;
  globalPalette?: Palette;
  stories: StorySummary[];
  route: StoryRoute;
  changes: number;
  onNavigate: (route: AppRoute) => void;
  onOpenLevel: (level: string) => void;
  onStoriesChange: () => void;
}) {
  const [open, setOpen] = useState<OpenStory>();
  const [failure, setFailure] = useState<string>();
  const [busy, setBusy] = useState(false);
  const {
    mode: mpMode,
    myPermissions,
    pendingMyRequests,
    requestAccess,
    fetchRemoteResource,
    sendMutation,
    syncVersion,
  } = useMultiplayer();
  const canEdit = mpMode !== "guest" || myPermissions.canEdit;
  const id = route.storyId;

  useEffect(() => {
    if (!id) return;
    let current = true;
    const req = mpMode === "guest" ? fetchRemoteResource<OpenStory>("story", id) : loadStory(id);
    req.then(
      (loaded) => {
        if (!current) return;
        setOpen(loaded);
        setFailure(undefined);
      },
      (error: Error) => current && setFailure(error.message),
    );
    return () => {
      current = false;
    };
  }, [id, changes, fetchRemoteResource, mpMode, syncVersion]);

  const loadedStory = open && open.story.id === id ? open : undefined;

  function doUndo(storyId: string) {
    return mpMode === "guest"
      ? sendMutation<OpenStory>("story_undo", storyId, {})
      : undoStory(storyId);
  }

  function doRedo(storyId: string) {
    return mpMode === "guest"
      ? sendMutation<OpenStory>("story_redo", storyId, {})
      : redoStory(storyId);
  }

  useHotkey({
    id: "story.redo",
    shortcut: "mod+shift+z",
    label: "Redo storyboard change",
    group: "Storyboard",
    enabled: Boolean(loadedStory?.canRedo && !busy && canEdit),
    handler: () => {
      if (loadedStory) void run(doRedo(loadedStory.story.id));
    },
  });

  useHotkey({
    id: "story.undo",
    shortcut: "mod+z",
    label: "Undo storyboard change",
    group: "Storyboard",
    enabled: Boolean(loadedStory?.canUndo && !busy && canEdit),
    handler: () => {
      if (loadedStory) void run(doUndo(loadedStory.story.id));
    },
  });

  if (!id) {
    return (
      <StoryOverview
        game={game}
        stories={stories}
        onOpenStory={(storyId) => onNavigate({ game: game.id, section: "stories", storyId })}
        onCreated={(storyId) => {
          onStoriesChange();
          onNavigate({ game: game.id, section: "stories", storyId });
        }}
      />
    );
  }

  async function run(change: Promise<OpenStory>, onDone?: (next: OpenStory) => void) {
    setBusy(true);
    try {
      const next = await change;
      setOpen(next);
      setFailure(undefined);
      onStoriesChange();
      onDone?.(next);
    } catch (error) {
      setFailure((error as Error).message);
    } finally {
      setBusy(false);
    }
  }

  const doUpdateMeta = (storyId: string, edit: { title?: string; brief?: string }) =>
    mpMode === "guest"
      ? sendMutation<OpenStory>("story_update", storyId, edit)
      : updateStoryMeta(storyId, edit);

  const doUpdateDraft = (
    storyId: string,
    draftId: string,
    edit: {
      title?: string;
      idea?: string;
      moments?: { id: string; title?: string; text?: string }[];
    },
  ) =>
    mpMode === "guest"
      ? sendMutation<OpenStory>("story_change_draft", storyId, { draft: draftId, ...edit })
      : updateDraft(storyId, draftId, edit);

  const doPickDraft = (storyId: string, draftId: string) =>
    mpMode === "guest"
      ? sendMutation<OpenStory>("story_pick", storyId, { draft: draftId })
      : pickDraft(storyId, draftId);

  const doUnpickDraft = (storyId: string) =>
    mpMode === "guest"
      ? sendMutation<OpenStory>("story_unpick", storyId, {})
      : unpickDraft(storyId);

  const doLinkLevel = (
    storyId: string,
    gameId: string,
    draftId: string,
    moment: string,
    level: string,
  ) =>
    mpMode === "guest"
      ? sendMutation<OpenStory>("story_link_level", storyId, {
          gameId,
          draft: draftId,
          moment,
          level,
        })
      : linkLevel(storyId, gameId, draftId, moment, level);

  async function handleDuplicate(storyId: string, variantId: string) {
    setBusy(true);
    try {
      const result =
        mpMode === "guest"
          ? await sendMutation<OpenStory & { variantId: string }>("story_duplicate", storyId, {
              draft: variantId,
            })
          : await duplicateDraft(storyId, variantId);
      setOpen({ story: result.story, canUndo: result.canUndo, canRedo: result.canRedo });
      setFailure(undefined);
      onStoriesChange();
      onNavigate({
        game: game.id,
        section: "stories",
        storyId,
        variantId: result.variantId,
      });
    } catch (error) {
      setFailure((error as Error).message);
    } finally {
      setBusy(false);
    }
  }

  async function handleExpandBeat(storyId: string, draftId: string, beatId: string) {
    setBusy(true);
    try {
      const { childId } =
        mpMode === "guest"
          ? await sendMutation<{ childId: string }>("story_expand_beat", storyId, {
              draft: draftId,
              beatId,
              gameId: game.id,
            })
          : await expandBeat(storyId, draftId, beatId, game.id);
      setFailure(undefined);
      onStoriesChange();
      onNavigate({
        game: game.id,
        section: "stories",
        storyId: childId,
      });
    } catch (error) {
      setFailure((error as Error).message);
    } finally {
      setBusy(false);
    }
  }

  const show = (variantId?: string, momentId?: string, compare = false) =>
    onNavigate({
      game: game.id,
      section: "stories",
      storyId: id,
      variantId: compare ? undefined : variantId,
      compare: compare || undefined,
      momentId: compare ? undefined : momentId,
    });

  if (failure) return <p className="text-sm text-destructive">{failure}</p>;
  if (!open || open.story.id !== id) return null;
  const { story, canUndo, canRedo } = open;

  // Unified default: locked-in storyboards open straight to the locked variant; exploring ones open Compare.
  const compareMode = Boolean(
    route.compare || (!route.variantId && !story.picked && story.drafts.length > 1),
  );
  const activeVariantId = route.variantId ?? story.picked ?? story.drafts[0]?.id;
  const draft = compareMode ? undefined : story.drafts.find((each) => each.id === activeVariantId);

  const variantOptions = story.drafts.map((d) => ({ id: d.id, label: d.title }));

  return (
    <main className="flex flex-col gap-6 pb-20">
      <header className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0 flex-1 max-w-2xl space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="min-w-0 font-heading text-3xl font-bold tracking-tight">
              <InlineEdit
                value={story.title}
                required
                disabled={busy || !canEdit}
                ariaLabel="Edit storyboard title"
                onSave={(title) => void run(doUpdateMeta(story.id, { title }))}
              />
            </h1>
            {compareMode ? <Badge variant="outline">Compare variants</Badge> : null}
          </div>
          <div className="text-muted-foreground">
            <InlineEdit
              value={story.brief}
              multiline
              disabled={busy || !canEdit}
              placeholder="Add a description..."
              ariaLabel="Edit storyboard description"
              onSave={(brief) => void run(doUpdateMeta(story.id, { brief }))}
            />
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {!canEdit ? (
            <Button
              variant="outline"
              size="sm"
              disabled={pendingMyRequests.edit}
              onClick={() => requestAccess("edit")}
            >
              <Lock data-icon="inline-start" />
              {pendingMyRequests.edit ? "Edit access requested…" : "Request edit access"}
            </Button>
          ) : null}
          <HotkeyTooltip label="Undo last change" shortcut="mod+z">
            <Button
              variant="outline"
              size="sm"
              disabled={!canUndo || busy || !canEdit}
              onClick={() => void run(doUndo(story.id))}
            >
              <Undo2 data-icon="inline-start" />
              Undo
            </Button>
          </HotkeyTooltip>
          <HotkeyTooltip label="Redo" shortcut="mod+shift+z">
            <Button
              variant="outline"
              size="sm"
              disabled={!canRedo || busy || !canEdit}
              onClick={() => void run(doRedo(story.id))}
            >
              <Redo2 data-icon="inline-start" />
              Redo
            </Button>
          </HotkeyTooltip>
          <VariantMenu
            variants={variantOptions}
            activeId={draft?.id}
            pickedId={story.picked}
            compareMode={compareMode}
            busy={busy || !canEdit}
            onSelect={(variantId) => show(variantId)}
            onCompare={() => show(undefined, undefined, true)}
            onPick={(variantId) =>
              void run(doPickDraft(story.id, variantId), () => show(variantId))
            }
            onUnpick={() =>
              void run(doUnpickDraft(story.id), (next) =>
                show(undefined, undefined, next.story.drafts.length > 1),
              )
            }
            onDuplicate={(variantId) => void handleDuplicate(story.id, variantId)}
          />
        </div>
      </header>

      {draft ? (
        <DraftView
          draft={draft}
          tags={story.tags}
          globalPalette={globalPalette}
          gamePalette={game.palette}
          selected={route.momentId}
          busy={busy || !canEdit}
          onSelect={(momentId) => show(draft.id, momentId)}
          levels={game.levels}
          onLinkLevel={(moment, level) =>
            void run(doLinkLevel(story.id, game.id, draft.id, moment, level))
          }
          onOpenLevel={onOpenLevel}
          onOpenSubStory={(childId) =>
            onNavigate({ game: game.id, section: "stories", storyId: childId })
          }
          onExpandBeat={(beatId) => void handleExpandBeat(story.id, draft.id, beatId)}
          onEditDraft={(edit) => void run(doUpdateDraft(story.id, draft.id, edit))}
          onEditBeat={(beatId, edit) =>
            void run(doUpdateDraft(story.id, draft.id, { moments: [{ id: beatId, ...edit }] }))
          }
        />
      ) : (
        <Variants
          story={story}
          busy={busy || !canEdit}
          onOpen={(each) => show(each)}
          onPick={(each) => void run(doPickDraft(story.id, each), () => show(each))}
        />
      )}
      <Notes story={story} />
    </main>
  );
}

function Variants({
  story,
  busy,
  onOpen,
  onPick,
}: {
  story: Storyboard;
  busy: boolean;
  onOpen: (draft: string) => void;
  onPick: (draft: string) => void;
}) {
  if (!story.drafts.length) {
    return (
      <p className="rounded-md border border-dashed border-border p-8 text-center text-sm text-muted-foreground">
        No variants yet. Ask the agent to draft two or three competing versions of this storyboard.
      </p>
    );
  }
  const card = (draft: Draft) => {
    const picked = draft.id === story.picked;
    return (
      <li key={draft.id}>
        <article className="flex h-full flex-col gap-3 rounded-lg border border-border bg-card p-3">
          <div className="flex items-start justify-between gap-2">
            <button
              type="button"
              className="flex min-w-0 items-center gap-2 text-left font-medium hover:text-primary"
              onClick={() => onOpen(draft.id)}
            >
              {picked ? (
                <Lock className="size-4 shrink-0 text-primary" />
              ) : (
                <GitFork className="size-4 shrink-0 text-muted-foreground" />
              )}
              <span className="truncate">{draft.title}</span>
            </button>
            <div className="flex shrink-0 items-center gap-1.5">
              {picked ? (
                <Badge variant="secondary">Locked</Badge>
              ) : (
                <Button
                  size="xs"
                  variant="outline"
                  disabled={busy}
                  onClick={() => onPick(draft.id)}
                >
                  <Lock data-icon="inline-start" />
                  Lock in
                </Button>
              )}
            </div>
          </div>
          <button
            type="button"
            className="flex flex-1 flex-col gap-3 text-left outline-none focus-visible:ring-2 focus-visible:ring-ring"
            onClick={() => onOpen(draft.id)}
          >
            <StoryMap draft={draft} tags={story.tags} />
            <Pacing draft={draft} tags={story.tags} />
            <span className="text-sm text-muted-foreground">{draft.idea}</span>
          </button>
        </article>
      </li>
    );
  };
  return (
    <ul className="grid grid-cols-[repeat(auto-fill,minmax(min(100%,18rem),1fr))] gap-4">
      {story.drafts.map(card)}
    </ul>
  );
}

function Notes({ story }: { story: Storyboard }) {
  const groups = [
    { title: "To decide", items: story.questions },
    { title: "Ideas", items: story.ideas },
    { title: "Always true", items: story.fixed },
  ].filter(({ items }) => items.length);
  if (!groups.length) return null;
  return (
    <section
      aria-label="Notes"
      className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,16rem),1fr))] gap-x-8 gap-y-6 border-t border-border pt-6"
    >
      {groups.map(({ title, items }) => (
        <div key={title}>
          <h2 className="mb-2 font-medium">{title}</h2>
          <ul className="space-y-2 text-sm text-muted-foreground">
            {items.map((item) => (
              <li key={item}>{item}</li>
            ))}
          </ul>
        </div>
      ))}
    </section>
  );
}
