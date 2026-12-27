import { ArrowLeft, Check, CheckCircle2, CopyPlus, GitFork, Undo2 } from "lucide-react";
import { useEffect, useState } from "react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import type { AppRoute, Game } from "@/workspace/types.ts";
import { duplicateDraft, loadStory, type OpenStory, pickDraft, undoStory } from "./api.ts";
import { DraftView } from "./DraftView.tsx";
import { Pacing, StoryMap } from "./StoryMap.tsx";
import type { Draft, Storyboard } from "./types.ts";

type StoryRoute = Extract<AppRoute, { section: "stories" }>;

/** The journey before the levels: its variants side by side, then one of them in detail. */
export function StoryPage({
  game,
  route,
  changes,
  onNavigate,
  onOpenLevel,
}: {
  game: Game;
  route: StoryRoute;
  changes: number;
  onNavigate: (route: AppRoute) => void;
  onOpenLevel: (level: string) => void;
}) {
  const [open, setOpen] = useState<OpenStory>();
  const [failure, setFailure] = useState<string>();
  const [busy, setBusy] = useState(false);
  const id = route.storyId ?? game.stories[0];

  useEffect(() => {
    if (!id) return;
    let current = true;
    loadStory(id).then(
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
  }, [id, changes]);

  async function run(change: Promise<OpenStory>) {
    setBusy(true);
    try {
      setOpen(await change);
      setFailure(undefined);
    } catch (error) {
      setFailure((error as Error).message);
    } finally {
      setBusy(false);
    }
  }

  async function handleDuplicate(storyId: string, variantId: string) {
    setBusy(true);
    try {
      const result = await duplicateDraft(storyId, variantId);
      setOpen({ story: result.story, canUndo: result.canUndo });
      setFailure(undefined);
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

  const show = (variantId?: string, momentId?: string) =>
    onNavigate({ game: game.id, section: "stories", storyId: id, variantId, momentId });

  if (!id) {
    return (
      <main className="flex flex-col gap-4 py-8">
        <h1 className="font-heading text-3xl font-bold tracking-tight">Storyboards</h1>
        <p className="text-muted-foreground">
          No storyboards in {game.name} yet. Ask the agent to draft three variants of an opening or
          area.
        </p>
      </main>
    );
  }

  if (failure) return <p className="text-sm text-destructive">{failure}</p>;
  if (!open) return null;
  const { story, canUndo } = open;
  const draft = story.drafts.find((each) => each.id === route.variantId);
  const isPicked = draft !== undefined && draft.id === story.picked;

  return (
    <main className="flex flex-col gap-6 pb-20">
      <header className="flex flex-wrap items-start justify-between gap-3">
        <div className="max-w-2xl space-y-1">
          {draft ? (
            <Button variant="ghost" size="sm" onClick={() => show()}>
              <ArrowLeft data-icon="inline-start" />
              All variants ({story.drafts.length})
            </Button>
          ) : null}
          <h1 className="font-heading text-3xl font-bold tracking-tight">
            {draft ? draft.title : story.title}
          </h1>
          <p className="text-muted-foreground">{draft ? draft.idea : story.brief}</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Button
            variant="outline"
            size="sm"
            disabled={!canUndo || busy}
            onClick={() => void run(undoStory(story.id))}
          >
            <Undo2 data-icon="inline-start" />
            Undo
          </Button>
          {draft ? (
            <Button
              variant="outline"
              size="sm"
              disabled={busy}
              onClick={() => void handleDuplicate(story.id, draft.id)}
            >
              <CopyPlus data-icon="inline-start" />
              Duplicate as variant
            </Button>
          ) : null}
          {draft && !isPicked ? (
            <Button
              size="sm"
              disabled={busy}
              onClick={() => void run(pickDraft(story.id, draft.id))}
            >
              <Check data-icon="inline-start" />
              Pick this variant
            </Button>
          ) : null}
          {isPicked ? (
            <Badge>
              <CheckCircle2 data-icon="inline-start" />
              Picked
            </Badge>
          ) : null}
        </div>
      </header>

      {draft ? (
        <DraftView
          draft={draft}
          selected={route.momentId}
          onSelect={(momentId) => show(draft.id, momentId)}
          onOpenLevel={onOpenLevel}
        />
      ) : (
        <Variants story={story} onOpen={(each) => show(each)} />
      )}
      <Notes story={story} />
    </main>
  );
}

function Variants({ story, onOpen }: { story: Storyboard; onOpen: (draft: string) => void }) {
  if (!story.drafts.length) {
    return <p className="text-muted-foreground">No variants yet. Ask the agent for three.</p>;
  }
  const card = (draft: Draft) => {
    const picked = draft.id === story.picked;
    return (
      <li key={draft.id}>
        <button
          type="button"
          className="flex h-full w-full flex-col gap-3 rounded-lg border border-border p-3 text-left outline-none hover:bg-muted/50 focus-visible:ring-2 focus-visible:ring-ring"
          onClick={() => onOpen(draft.id)}
        >
          <StoryMap draft={draft} />
          <Pacing draft={draft} />
          <span className="flex items-center gap-2 font-medium">
            {picked ? (
              <CheckCircle2 className="size-4 shrink-0 text-primary" />
            ) : (
              <GitFork className="size-4 shrink-0 text-muted-foreground" />
            )}
            <span className="truncate">{draft.title}</span>
            {picked ? <Badge>Picked</Badge> : null}
          </span>
          <span className="text-sm text-muted-foreground">{draft.idea}</span>
        </button>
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
