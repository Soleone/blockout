import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from "react";

import { AgentDock } from "@/agent/AgentDock.tsx";
import { TooltipProvider } from "@/components/soleone/tooltip/tooltip";
import { HotkeysProvider, useHotkey } from "@/hotkeys/HotkeysProvider.tsx";
import { MultiplayerProvider } from "@/multiplayer/session.tsx";
import { listStories, reportView } from "@/story/api.ts";
import { type Palette, paletteStyle } from "@/story/palette.ts";
import { StoryPage } from "@/story/StoryPage.tsx";
import type { Sketch } from "@/multiplayer/protocol.ts";
import type { StoryEvent, StorySummary, View } from "@/story/types.ts";
import { listBundledGames, loadGames, loadGlobalPalette, loadSettings } from "@/workspace/api.ts";
import { AppHeader } from "@/workspace/AppHeader.tsx";
import { GamesSheet } from "@/workspace/GamesSheet.tsx";
import {
  findGameByStory,
  findLevelByVariant,
  formatRoute,
  parseRoute,
  resolveTabRoute,
  sectionMemoryKey,
  type SectionRouteMemory,
} from "@/workspace/routes.ts";
import type { AppRoute, Game } from "@/workspace/types.ts";
import { WorldPage } from "@/world/WorldPage.tsx";

const LevelsPage = lazy(async () => ({
  default: (await import("@/viewer/LevelsPage.tsx")).LevelsPage,
}));
const SketchReview = lazy(async () => ({
  default: (await import("@/viewer/SketchReview.tsx")).SketchReview,
}));

function toAgentView(route: AppRoute, games: Game[]): View {
  if (route.section === "stories") {
    return {
      page: "story",
      game: route.game,
      storyboard: route.storyId,
      draft: route.variantId,
      moment: route.momentId,
    };
  }
  if (route.section === "world") return { page: "world", game: route.game };
  const group = games.find((g) => g.id === route.game)?.levels.find((l) => l.id === route.levelId);
  return {
    page: "levels",
    game: route.game,
    level: route.levelId,
    variant: route.variantId ?? group?.picked ?? group?.variants[0]?.id,
  };
}

function GlobalNavHotkeys({
  activeGame,
  stories,
  route,
  onNavigate,
  onSelectTab,
  onOpenGames,
}: {
  activeGame: Game;
  stories: StorySummary[];
  route: AppRoute;
  onNavigate: (route: AppRoute) => void;
  onSelectTab: (section: AppRoute["section"]) => void;
  onOpenGames: () => void;
}) {
  const parentRoute = useMemo<AppRoute | null>(() => {
    if (route.section === "stories") {
      if (!route.storyId) return null;
      const current = stories.find((s) => s.id === route.storyId);
      if (route.compare && current?.picked) {
        return { game: activeGame.id, section: "stories", storyId: route.storyId };
      }
      if (current?.parent) {
        return {
          game: activeGame.id,
          section: "stories",
          storyId: current.parent.storyboardId,
        };
      }
      return { game: activeGame.id, section: "stories" };
    }
    if (route.section === "world" || !route.levelId) return null;
    const level = activeGame.levels.find((l) => l.id === route.levelId);
    if (route.compare && level?.picked) {
      return { game: activeGame.id, section: "levels", levelId: route.levelId };
    }
    return { game: activeGame.id, section: "levels" };
  }, [activeGame, route, stories]);

  useHotkey({
    id: "nav.stories",
    shortcut: "g s",
    label: "Storyboards",
    group: "Navigation",
    handler: () => onSelectTab("stories"),
  });

  useHotkey({
    id: "nav.world",
    shortcut: "g w",
    label: "World",
    group: "Navigation",
    handler: () => onSelectTab("world"),
  });

  useHotkey({
    id: "nav.levels",
    shortcut: "g l",
    label: "Levels",
    group: "Navigation",
    handler: () => onSelectTab("levels"),
  });

  useHotkey({
    id: "nav.games",
    shortcut: "g g",
    label: "Manage games",
    group: "Navigation",
    handler: onOpenGames,
  });

  useHotkey({
    id: "nav.up",
    shortcut: "g u",
    label: "Go up one level",
    group: "Navigation",
    enabled: parentRoute !== null,
    handler: () => {
      if (parentRoute) onNavigate(parentRoute);
    },
  });

  return null;
}

/** The agent corrects a sketch by previewing it again under the same title. */
function isRetryOf(next: Sketch, earlier: Sketch): boolean {
  return (
    next.game === earlier.game &&
    next.levelId === earlier.levelId &&
    next.source === earlier.source &&
    next.area.title === earlier.area.title
  );
}

export function App() {
  const [games, setGames] = useState<Game[]>(() => listBundledGames());
  const [workspaceReady, setWorkspaceReady] = useState(false);
  const [stories, setStories] = useState<StorySummary[]>([]);
  const [route, setRoute] = useState<AppRoute>(() =>
    parseRoute(window.location.pathname, window.location.search, listBundledGames()),
  );
  const [gamesOpen, setGamesOpen] = useState(false);
  const [globalPalette, setGlobalPalette] = useState<Palette>({});
  const [agentHandle, setAgentHandle] = useState("agent");
  const [isRemoteSession, setIsRemoteSession] = useState(false);
  /** Counts agent edits so open pages refresh. */
  const [changes, setChanges] = useState(0);
  const tabRoutesRef = useRef<SectionRouteMemory>({});

  useEffect(() => {
    if (isRemoteSession) return;
    let active = true;
    void loadGlobalPalette().then(
      (palette) => active && setGlobalPalette(palette),
      () => {},
    );
    void loadSettings().then(
      (settings) => active && setAgentHandle(settings.agentHandle),
      () => {},
    );
    void loadGames().then((loaded) => {
      if (!active || loaded.length === 0) return;
      setGames(loaded);
      setRoute(parseRoute(window.location.pathname, window.location.search, loaded));
      setWorkspaceReady(true);
    });
    return () => {
      active = false;
    };
  }, [changes, isRemoteSession]);

  useEffect(() => {
    if (isRemoteSession) return;
    let active = true;
    listStories().then(
      (list) => active && setStories(list),
      () => {},
    );
    return () => {
      active = false;
    };
  }, [changes, isRemoteSession]);

  const navigate = useCallback((next: AppRoute, replace = false) => {
    setRoute(next);
    const url = formatRoute(next);
    const current = `${window.location.pathname}${window.location.search}`;
    if (url !== current) {
      const target = `${url}${window.location.hash}`;
      if (replace) {
        window.history.replaceState(null, "", target);
      } else {
        window.history.pushState(null, "", target);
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
    // The bundled fallback doesn't know the user's game IDs. Keep the original
    // deep link intact until the workspace can resolve its owner.
    if (!workspaceReady) return;
    tabRoutesRef.current[sectionMemoryKey(route.game, route.section)] = route;
    const expected = formatRoute(route);
    const current = `${window.location.pathname}${window.location.search}`;
    if (expected !== current) {
      window.history.replaceState(null, "", `${expected}${window.location.hash}`);
    }
    reportView(toAgentView(route, games)).catch(() => {});
  }, [route, games, workspaceReady]);

  const activeGame = useMemo(
    () => games.find((g) => g.id === route.game) ?? games[0],
    [games, route.game],
  );

  const selectTab = useCallback(
    (section: AppRoute["section"]) => {
      tabRoutesRef.current[sectionMemoryKey(route.game, route.section)] = route;
      navigate(resolveTabRoute(route, section, tabRoutesRef.current));
    },
    [navigate, route],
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
    (levelOrAreaId: string) => {
      for (const game of games) {
        const direct = game.levels.find((l) => l.id === levelOrAreaId);
        if (direct) {
          navigate({
            game: game.id,
            section: "levels",
            levelId: direct.id,
          });
          return;
        }
      }
      const hit = findLevelByVariant(games, levelOrAreaId);
      if (hit) {
        navigate({
          game: hit.game.id,
          section: "levels",
          levelId: hit.level.id,
          variantId: levelOrAreaId,
        });
        return;
      }
      navigate({
        game: activeGame.id,
        section: "levels",
        levelId: levelOrAreaId,
        variantId: levelOrAreaId,
      });
    },
    [activeGame.id, games, navigate],
  );

  const [batch, setBatch] = useState(0);
  const [previews, setPreviews] = useState<Sketch[]>([]);
  /** The host's list while visiting its room; this person's own previews wait until they leave. */
  const [roomSketches, setRoomSketches] = useState<Sketch[]>([]);
  const sketches = isRemoteSession ? roomSketches : previews;
  const follow = useCallback(
    (event: StoryEvent) => {
      if (event.type === "sketch") {
        setPreviews((old) => [event, ...old.filter((p) => !isRetryOf(event, p))]);
        setBatch((b) => b + 1);
        return;
      }
      setChanges((count) => count + 1);
      if (event.type === "show") {
        if (event.storyboard) {
          const owner = findGameByStory(games, event.storyboard);
          navigate({
            game: owner?.id ?? activeGame.id,
            section: "stories",
            storyId: event.storyboard,
            variantId: event.draft,
            momentId: event.moment,
          });
        } else if (event.level || event.variant) {
          const targetId = event.variant ?? event.level!;
          const byVariant = findLevelByVariant(games, targetId);
          if (byVariant) {
            navigate({
              game: byVariant.game.id,
              section: "levels",
              levelId: byVariant.level.id,
              variantId: event.variant ?? targetId,
              noteId: event.note,
            });
          } else {
            const ownerGame = games.find((g) => g.levels.some((l) => l.id === event.level));
            navigate({
              game: ownerGame?.id ?? activeGame.id,
              section: "levels",
              levelId: event.level,
              variantId: event.variant,
              noteId: event.note,
            });
          }
        }
      }
    },
    [activeGame.id, games, navigate],
  );

  const receiveRoomSketches = useCallback((next: Sketch[]) => {
    setRoomSketches((old) => {
      if (next[0] && !old.some(({ area }) => area.id === next[0].area.id)) setBatch((b) => b + 1);
      return next;
    });
  }, []);
  const settleSketch = useCallback(
    (id: string) => setPreviews((old) => old.filter((p) => p.area.id !== id)),
    [],
  );

  const page: View["page"] = route.section === "stories" ? "story" : route.section;

  const bumpChanges = useCallback(() => setChanges((count) => count + 1), []);

  const handleRemoteGame = useCallback(
    (game: Game, remoteStories: StorySummary[], palette: Palette, handle: string) => {
      setIsRemoteSession(true);
      setGames([game]);
      setStories(remoteStories);
      setGlobalPalette(palette);
      setAgentHandle(handle);
      setRoute((prev) =>
        prev.game === game.id
          ? prev
          : {
              game: game.id,
              section: game.stories.length > 0 ? "stories" : "levels",
            },
      );
    },
    [],
  );

  const handleLeaveRemoteGame = useCallback(() => {
    setIsRemoteSession(false);
    setRoomSketches([]);
    setChanges((count) => count + 1);
  }, []);

  if (!workspaceReady) return <p role="status">Loading workspace…</p>;

  return (
    <TooltipProvider delay={250}>
      <HotkeysProvider>
        <MultiplayerProvider
          activeGame={activeGame}
          stories={stories}
          globalPalette={globalPalette}
          agentHandle={agentHandle}
          route={route}
          onNavigate={navigate}
          onRemoteGame={handleRemoteGame}
          onLeaveRemoteGame={handleLeaveRemoteGame}
          onRemoteAgentEvent={follow}
          onBumpChanges={bumpChanges}
          sketches={sketches}
          onRoomSketches={receiveRoomSketches}
          onSketchSettled={settleSketch}
        >
          <GlobalNavHotkeys
            activeGame={activeGame}
            stories={stories}
            route={route}
            onNavigate={navigate}
            onSelectTab={selectTab}
            onOpenGames={() => setGamesOpen(true)}
          />
          <AgentDock page={page} onEvent={follow}>
            <div
              data-beat-palette=""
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
                onSelectTab={selectTab}
                onSelectGame={selectGame}
                onOpenGames={() => setGamesOpen(true)}
                onGamesChange={setGames}
                onStoriesChange={bumpChanges}
              />

              <div className="ld-scroll-pane min-w-0 flex-1 overflow-y-auto">
                <div className="mx-auto flex max-w-7xl flex-col gap-4 px-4 py-5 sm:px-6">
                  {sketches.length > 0 && (
                    <Suspense fallback={<p>Loading sketches…</p>}>
                      <SketchReview
                        changes={changes}
                        key={batch}
                        game={activeGame}
                        previews={sketches.filter((p) => p.game === activeGame.id)}
                        onKeep={(result) => {
                          setGames(result.games);
                          navigate({
                            game: activeGame.id,
                            section: "levels",
                            levelId: result.levelId,
                            variantId: result.variantId,
                          });
                        }}
                        onApply={(sourceVariantId) => {
                          const hit = findLevelByVariant(games, sourceVariantId);
                          if (hit) {
                            navigate({
                              game: hit.game.id,
                              section: "levels",
                              levelId: hit.level.id,
                              variantId: sourceVariantId,
                            });
                          }
                        }}
                      />
                    </Suspense>
                  )}
                  {route.section === "stories" ? (
                    <StoryPage
                      game={activeGame}
                      globalPalette={globalPalette}
                      stories={stories}
                      route={route}
                      changes={changes}
                      onNavigate={navigate}
                      onOpenLevel={openLevelByAreaId}
                      onStoriesChange={bumpChanges}
                    />
                  ) : route.section === "world" ? (
                    <WorldPage
                      key={activeGame.id}
                      game={activeGame}
                      changes={changes}
                      onNavigate={navigate}
                    />
                  ) : (
                    <Suspense fallback={<p>Loading levels…</p>}>
                      <LevelsPage
                        key={formatRoute(route)}
                        game={activeGame}
                        stories={stories}
                        route={route}
                        changes={changes}
                        onNavigate={navigate}
                        onGamesChange={setGames}
                      />
                    </Suspense>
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
              agentHandle={agentHandle}
              onAgentHandleSave={setAgentHandle}
              onPaletteSave={(gameId, palette) => {
                if (gameId === null) setGlobalPalette(palette);
                else
                  setGames((previous) =>
                    previous.map((game) => (game.id === gameId ? { ...game, palette } : game)),
                  );
              }}
            />
          </AgentDock>
        </MultiplayerProvider>
      </HotkeysProvider>
    </TooltipProvider>
  );
}
