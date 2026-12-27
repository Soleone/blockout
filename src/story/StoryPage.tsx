import { ArrowLeft, Check, Undo2 } from "lucide-react";
import { useEffect, useState } from "react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { listStories, loadStory, type OpenStory, pickDraft, undoStory } from "./api.ts";
import { DraftView } from "./DraftView.tsx";
import { Pacing, StoryMap } from "./StoryMap.tsx";
import type { Draft, Storyboard, View } from "./types.ts";

/** The journey before the levels: its drafts side by side, then one of them in detail. */
export function StoryPage({
  view,
  changes,
  onView,
  onOpenLevel,
}: {
  view: View;
  changes: number;
  onView: (view: View) => void;
  onOpenLevel: (level: string) => void;
}) {
  const [stories, setStories] = useState<Pick<Storyboard, "id" | "title">[]>([]);
  const [open, setOpen] = useState<OpenStory>();
  const [failure, setFailure] = useState<string>();
  const id = view.storyboard ?? stories[0]?.id;

  useEffect(() => {
    listStories().then(setStories, (error: Error) => setFailure(error.message));
  }, [changes]);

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
    try {
      setOpen(await change);
      setFailure(undefined);
    } catch (error) {
      setFailure((error as Error).message);
    }
  }

  const show = (draft?: string, moment?: string) =>
    onView({ page: "story", storyboard: id, draft, moment });

  if (failure) return <p className="text-sm text-destructive">{failure}</p>;
  if (!open) return null;
  const { story, canUndo } = open;
  const draft = story.drafts.find((each) => each.id === view.draft);

  return (
    <main className="flex flex-col gap-6 pb-20">
      {stories.length > 1 ? (
        <nav aria-label="Storyboards" className="flex flex-wrap gap-1.5">
          {stories.map((each) => (
            <Button
              key={each.id}
              size="sm"
              variant={each.id === story.id ? "default" : "outline"}
              aria-current={each.id === story.id ? "page" : undefined}
              onClick={() => onView({ page: "story", storyboard: each.id })}
            >
              {each.title}
            </Button>
          ))}
        </nav>
      ) : null}

      <header className="flex flex-wrap items-start justify-between gap-3">
        <div className="max-w-2xl space-y-1">
          {draft ? (
            <Button variant="ghost" size="sm" className="-ml-2.5" onClick={() => show()}>
              <ArrowLeft data-icon="inline-start" />
              All drafts
            </Button>
          ) : null}
          <h1 className="font-heading text-3xl font-bold tracking-tight">
            {draft ? draft.title : story.title}
          </h1>
          <p className="text-muted-foreground">{draft ? draft.idea : story.brief}</p>
        </div>
        <div className="flex items-center gap-2">
          <Button
            variant="outline"
            size="sm"
            disabled={!canUndo}
            onClick={() => void run(undoStory(story.id))}
          >
            <Undo2 data-icon="inline-start" />
            Undo
          </Button>
          {draft && draft.id !== story.picked ? (
            <Button size="sm" onClick={() => void run(pickDraft(story.id, draft.id))}>
              <Check data-icon="inline-start" />
              Pick this one
            </Button>
          ) : null}
          {draft && draft.id === story.picked ? <Badge>Your pick</Badge> : null}
        </div>
      </header>

      {draft ? (
        <DraftView
          draft={draft}
          selected={view.moment}
          onSelect={(moment) => show(draft.id, moment)}
          onOpenLevel={onOpenLevel}
        />
      ) : (
        <Drafts story={story} onOpen={(each) => show(each)} />
      )}
      <Notes story={story} />
    </main>
  );
}

function Drafts({ story, onOpen }: { story: Storyboard; onOpen: (draft: string) => void }) {
  if (!story.drafts.length) {
    return <p className="text-muted-foreground">No drafts yet. Ask the agent for three.</p>;
  }
  const card = (draft: Draft) => (
    <li key={draft.id}>
      <button
        type="button"
        className="flex h-full w-full flex-col gap-3 rounded-lg border border-border p-3 text-left outline-none hover:bg-muted/50 focus-visible:ring-2 focus-visible:ring-ring"
        onClick={() => onOpen(draft.id)}
      >
        <StoryMap draft={draft} />
        <Pacing draft={draft} />
        <span className="flex items-center gap-2 font-medium">
          {draft.title}
          {draft.id === story.picked ? <Badge>Your pick</Badge> : null}
        </span>
        <span className="text-sm text-muted-foreground">{draft.idea}</span>
      </button>
    </li>
  );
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
