import { useCallback, useEffect, useMemo, useState } from "react";
import { AgentDock } from "@/agent/AgentDock.tsx";
import { TooltipProvider } from "@/components/soleone/tooltip/tooltip";
import { listStories, reportView } from "@/story/api.ts";
import { type Palette, paletteStyle } from "@/story/palette.ts";
import { StoryPage } from "@/story/StoryPage.tsx";
import type { StoryEvent, StorySummary, View } from "@/story/types.ts";
import { LevelsPage } from "@/viewer/LevelsPage.tsx";
import { listBundledGames, loadGames, loadGlobalPalette } from "@/workspace/api.ts";
import { AppHeader } from "@/workspace/AppHeader.tsx";
import { GamesSheet } from "@/workspace/GamesSheet.tsx";
import {
  findGameByStory,
  findLevelByVariant,
  formatRoute,
  parseRoute,
} from "@/workspace/routes.ts";
import type { AppRoute, Game } from "@/workspace/types.ts";

function toAgentView(route: AppRoute): View {
  if (route.section === "stories") {
    return {
      page: "story",
      game: route.game,
      storyboard: route.storyId,
      draft: route.variantId,
      moment: route.momentId,
    };
  }
  return {
    page: "levels",
    game: route.game,
    level: route.variantId ?? route.levelId,
    variant: route.variantId,
  };
}

export function App() {
  const [games, setGames] = useState<Game[]>(() => listBundledGames());
  const [stories, setStories] = useState<StorySummary[]>([]);
  const [route, setRoute] = useState<AppRoute>(() =>
    parseRoute(window.location.pathname, window.location.search, listBundledGames()),
  );
  const [gamesOpen, setGamesOpen] = useState(false);
  const [globalPalette, setGlobalPalette] = useState<Palette>({});
  /** Counts agent edits so open pages refresh. */
  const [changes, setChanges] = useState(0);

  useEffect(() => {
    let active = true;
    void loadGlobalPalette().then(
      (palette) => active && setGlobalPalette(palette),
      () => {},
    );
    void loadGames().then((loaded) => {
      if (!active || loaded.length === 0) return;
      setGames(loaded);
      setRoute((prev) =>
        loaded.some((g) => g.id === prev.game)
          ? prev
          : parseRoute(window.location.pathname, window.location.search, loaded),
      );
    });
    return () => {
      active = false;
    };
  }, [changes]);

  useEffect(() => {
    let active = true;
    listStories().then(
      (list) => active && setStories(list),
      () => {},
    );
    return () => {
      active = false;
    };
  }, [changes]);

  const navigate = useCallback((next: AppRoute, replace = false) => {
    setRoute(next);
    const url = formatRoute(next);
    const current = `${window.location.pathname}${window.location.search}`;
    if (url !== current) {
      if (replace) {
        window.history.replaceState(null, "", url);
      } else {
        window.history.pushState(null, "", url);
      }
    }
  }, []);

  useEffect(() => {
    const onPopState = () => {
      setRoute(parseRoute(window.location.pathname, window.location.search, games));
    };
    window.addEventListener("popstate", onPopState);
    return () => window.removeEventListener("popstate", onPopState);
  }, [games]);

  useEffect(() => {
    const expected = formatRoute(route);
    const current = `${window.location.pathname}${window.location.search}`;
    if (expected !== current) {
      window.history.replaceState(null, "", expected);
    }
    reportView(toAgentView(route)).catch(() => {});
  }, [route]);

  const activeGame = useMemo(
    () => games.find((g) => g.id === route.game) ?? games[0],
    [games, route.game],
  );

  const selectGame = useCallback(
    (gameId: string) => {
      const target = games.find((g) => g.id === gameId);
      if (!target) return;
      if (target.stories.length > 0 || target.levels.length === 0) {
        navigate({ game: target.id, section: "stories" });
      } else {
        navigate({ game: target.id, section: "levels" });
      }
    },
    [games, navigate],
  );

  const openLevelByAreaId = useCallback(
    (areaId: string) => {
      const hit = findLevelByVariant(games, areaId);
      if (hit) {
        navigate({
          game: hit.game.id,
          section: "levels",
          levelId: hit.level.id,
          variantId: areaId,
        });
        return;
      }
      navigate({
        game: activeGame.id,
        section: "levels",
        levelId: areaId,
        variantId: areaId,
      });
    },
    [activeGame.id, games, navigate],
  );

  function follow(event: StoryEvent) {
    setChanges((count) => count + 1);
    if (event.type === "show") {
      const owner = findGameByStory(games, event.storyboard);
      navigate({
        game: owner?.id ?? activeGame.id,
        section: "stories",
        storyId: event.storyboard,
        variantId: event.draft,
        momentId: event.moment,
      });
    }
  }

  const page: View["page"] = route.section === "stories" ? "story" : "levels";

  const bumpChanges = useCallback(() => setChanges((count) => count + 1), []);

  return (
    <TooltipProvider>
      <AgentDock page={page} onEvent={follow}>
        <div
          className="flex min-h-svh w-full flex-col"
          // oxlint-disable-next-line shadcn/no-inline-styles -- paletteStyle emits only CSS custom properties.
          style={paletteStyle(globalPalette, activeGame.palette)}
        >
          <AppHeader
            games={games}
            activeGame={activeGame}
            stories={stories}
            route={route}
            onNavigate={navigate}
            onSelectGame={selectGame}
            onOpenGames={() => setGamesOpen(true)}
          />

          <div className="min-w-0 flex-1 overflow-y-auto">
            <div className="mx-auto flex max-w-7xl flex-col gap-4 px-4 py-5 sm:px-6">
              {route.section === "stories" ? (
                <StoryPage
                  game={activeGame}
                  stories={stories}
                  route={route}
                  changes={changes}
                  onNavigate={navigate}
                  onOpenLevel={openLevelByAreaId}
                  onStoriesChange={bumpChanges}
                />
              ) : (
                <LevelsPage
                  game={activeGame}
                  route={route}
                  onNavigate={navigate}
                  onGamesChange={setGames}
                />
              )}
            </div>
          </div>
        </div>

        <GamesSheet
          open={gamesOpen}
          onOpenChange={setGamesOpen}
          games={games}
          activeGameId={activeGame.id}
          onSelectGame={selectGame}
          onGamesChange={setGames}
          globalPalette={globalPalette}
          onPaletteSave={(gameId, palette) => {
            if (gameId === null) setGlobalPalette(palette);
            else
              setGames((previous) =>
                previous.map((game) => (game.id === gameId ? { ...game, palette } : game)),
              );
          }}
        />
      </AgentDock>
    </TooltipProvider>
  );
}
