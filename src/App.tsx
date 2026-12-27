import { useCallback, useEffect, useState } from "react";
import { AgentDock } from "@/agent/AgentDock.tsx";
import { ThemePicker } from "@/components/soleone/theme-picker";
import { TooltipProvider } from "@/components/soleone/tooltip/tooltip";
import { Button } from "@/components/ui/button";
import { reportView } from "@/story/api.ts";
import { StoryPage } from "@/story/StoryPage.tsx";
import type { StoryEvent, View } from "@/story/types.ts";
import { LevelsPage } from "@/viewer/LevelsPage.tsx";

function readView(): View {
  const params = new URLSearchParams(window.location.search);
  if (params.has("area") || params.has("compare")) return { page: "levels" };
  const get = (name: string) => params.get(name) ?? undefined;
  return {
    page: "story",
    storyboard: get("story"),
    draft: get("draft"),
    moment: get("moment"),
  };
}

/** The levels page keeps its own address, so this one only writes the story's. */
function writeAddress({ storyboard, draft, moment }: View): void {
  const params = new URLSearchParams();
  if (storyboard) params.set("story", storyboard);
  if (draft) params.set("draft", draft);
  if (moment) params.set("moment", moment);
  window.history.replaceState(null, "", `?${params}`);
}

export function App() {
  const [view, setView] = useState(readView);
  /** Counts the agent's changes, so the page loads them. */
  const [changes, setChanges] = useState(0);

  useEffect(() => {
    if (view.page === "story") writeAddress(view);
    // Without the local app there is no agent to tell.
    reportView(view).catch(() => {});
  }, [view]);

  const levelOpened = useCallback((level: string) => setView({ page: "levels", level }), []);

  function openLevel(level: string) {
    window.history.replaceState(null, "", `?area=${encodeURIComponent(level)}`);
    setView({ page: "levels", level });
  }

  function follow(event: StoryEvent) {
    setChanges((count) => count + 1);
    if (event.type === "show") {
      const { storyboard, draft, moment } = event;
      setView({ page: "story", storyboard, draft, moment });
    }
  }

  return (
    <TooltipProvider>
      <AgentDock page={view.page} onEvent={follow}>
        <div className="mx-auto flex min-h-svh max-w-7xl flex-col gap-4 px-4 py-5 sm:px-6">
          <nav aria-label="Pages" className="flex items-center gap-1.5">
            <Button
              variant={view.page === "story" ? "secondary" : "ghost"}
              aria-current={view.page === "story" ? "page" : undefined}
              onClick={() => setView({ page: "story" })}
            >
              Story
            </Button>
            <Button
              variant={view.page === "levels" ? "secondary" : "ghost"}
              aria-current={view.page === "levels" ? "page" : undefined}
              onClick={() => setView({ page: "levels" })}
            >
              Levels
            </Button>
            <div className="ml-auto">
              <ThemePicker />
            </div>
          </nav>
          {view.page === "story" ? (
            <StoryPage view={view} changes={changes} onView={setView} onOpenLevel={openLevel} />
          ) : (
            <LevelsPage onOpen={levelOpened} />
          )}
        </div>
      </AgentDock>
    </TooltipProvider>
  );
}
