import {
  ArrowDownToLine,
  BookOpen,
  Box,
  ChevronRight,
  Gamepad2,
  Keyboard,
  Map as MapIcon,
  Settings2,
} from "lucide-react";
import { Fragment, useEffect, useState } from "react";
import { ThemePicker } from "@/components/soleone/theme-picker";
import { Button } from "@/components/ui/button";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Separator } from "@/components/ui/separator";
import { useHotkeysDialog } from "@/hotkeys/HotkeysProvider.tsx";
import { HotkeyTooltip } from "@/hotkeys/HotkeyTooltip.tsx";
import { SharePopover } from "@/multiplayer/SharePopover.tsx";
import type { StorySummary } from "@/story/types.ts";
import { BoardLevelLink } from "./BoardLevelLink.tsx";
import type { AppRoute, Game } from "./types.ts";

interface BreadcrumbItem {
  label: string;
  onClick?: () => void;
}

function buildStoryChain(
  storyId: string,
  stories: StorySummary[],
  gameId: string,
  onNavigate: (route: AppRoute) => void,
): BreadcrumbItem[] {
  const byId = new Map(stories.map((s) => [s.id, s]));
  const chain: StorySummary[] = [];
  const seen = new Set<string>();
  let current = byId.get(storyId);
  while (current && !seen.has(current.id)) {
    chain.unshift(current);
    seen.add(current.id);
    current = current.parent ? byId.get(current.parent.storyboardId) : undefined;
  }
  if (chain.length === 0) {
    return [{ label: storyId }];
  }
  return chain.map((item, idx) => {
    const isLast = idx === chain.length - 1;
    return {
      label: item.title,
      onClick: isLast
        ? undefined
        : () => onNavigate({ game: gameId, section: "stories", storyId: item.id }),
    };
  });
}

export function AppHeader({
  games,
  activeGame,
  stories,
  route,
  onNavigate,
  onSelectTab,
  onSelectGame,
  onOpenGames,
  onGamesChange,
  onStoriesChange,
}: {
  games: Game[];
  activeGame: Game;
  stories: StorySummary[];
  route: AppRoute;
  onNavigate: (route: AppRoute) => void;
  onSelectTab: (section: AppRoute["section"]) => void;
  onSelectGame: (gameId: string) => void;
  onOpenGames: () => void;
  onGamesChange: (games: Game[]) => void;
  onStoriesChange: () => void;
}) {
  const [desktop, setDesktop] = useState(false);

  useEffect(() => {
    let active = true;
    fetch("/api/app/info")
      .then((res) => (res.ok ? (res.json() as Promise<{ desktop?: boolean }>) : null))
      .then((info) => {
        if (active && info?.desktop) setDesktop(true);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, []);

  const checkForUpdates = () => {
    void fetch("/api/app/update", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: "{}",
    }).catch(() => {});
  };

  const { setOpen: setHelpOpen } = useHotkeysDialog();
  const breadcrumbs: BreadcrumbItem[] = [];

  if (route.section === "stories" && route.storyId) {
    breadcrumbs.push(...buildStoryChain(route.storyId, stories, activeGame.id, onNavigate));
    if (route.compare) {
      const last = breadcrumbs[breadcrumbs.length - 1];
      if (last) {
        const sid = route.storyId;
        last.onClick = () => onNavigate({ game: activeGame.id, section: "stories", storyId: sid });
      }
      breadcrumbs.push({ label: "Compare" });
    }
  } else if (route.section === "levels" && route.levelId) {
    const level = activeGame.levels.find((l) => l.id === route.levelId);
    const label = level?.title ?? route.levelId;
    if (route.compare) {
      const lid = route.levelId;
      breadcrumbs.push({
        label,
        onClick: () => onNavigate({ game: activeGame.id, section: "levels", levelId: lid }),
      });
      breadcrumbs.push({ label: "Compare" });
    } else {
      breadcrumbs.push({ label });
    }
  }

  return (
    <header className="sticky top-0 z-30 flex h-13 shrink-0 items-center gap-1 sm:gap-2 border-b border-border bg-background/95 px-2 backdrop-blur sm:px-6">
      <div className="mr-2 hidden shrink-0 items-center gap-2 text-sm font-semibold sm:flex">
        <img src={`${import.meta.env.BASE_URL}favicon.svg`} alt="" className="size-5" />
        Blockout
      </div>
      <div className="flex items-center gap-1.5">
        <Select
          value={activeGame.id}
          onValueChange={(value) => {
            if (value) onSelectGame(value);
          }}
        >
          <SelectTrigger
            aria-label="Active game"
            size="sm"
            className="max-w-28 max-[380px]:max-w-16 sm:max-w-44"
          >
            <Gamepad2 className="max-[380px]:hidden size-3.5 shrink-0 text-muted-foreground" />
            <SelectValue>{activeGame.name}</SelectValue>
          </SelectTrigger>
          <SelectContent align="start">
            {games.map((game) => (
              <SelectItem key={game.id} value={game.id}>
                {game.name}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>

        <HotkeyTooltip label="Manage games" shortcut="g g" side="bottom">
          <Button variant="ghost" size="icon-sm" aria-label="Manage games" onClick={onOpenGames}>
            <Settings2 className="size-4" />
          </Button>
        </HotkeyTooltip>
      </div>

      <Separator orientation="vertical" className="mx-1 hidden h-5 sm:block" />

      <nav aria-label="Sections" className="flex items-center gap-1">
        <HotkeyTooltip label="Storyboards" shortcut="g s" side="bottom">
          <Button
            variant={route.section === "stories" ? "secondary" : "ghost"}
            size="sm"
            aria-current={route.section === "stories" ? "page" : undefined}
            aria-label="Storyboards"
            onClick={() => onSelectTab("stories")}
          >
            <BookOpen data-icon="inline-start" />
            <span className="hidden sm:inline">Storyboards</span>
          </Button>
        </HotkeyTooltip>
        <HotkeyTooltip label="World" shortcut="g w" side="bottom">
          <Button
            variant={route.section === "world" ? "secondary" : "ghost"}
            size="sm"
            aria-current={route.section === "world" ? "page" : undefined}
            aria-label="World"
            onClick={() => onSelectTab("world")}
          >
            <MapIcon data-icon="inline-start" />
            <span className="hidden sm:inline">World</span>
          </Button>
        </HotkeyTooltip>
        <HotkeyTooltip label="Levels" shortcut="g l" side="bottom">
          <Button
            variant={route.section === "levels" ? "secondary" : "ghost"}
            size="sm"
            aria-current={route.section === "levels" ? "page" : undefined}
            aria-label="Levels"
            onClick={() => onSelectTab("levels")}
          >
            <Box data-icon="inline-start" />
            <span className="hidden sm:inline">Levels</span>
          </Button>
        </HotkeyTooltip>
      </nav>

      {breadcrumbs.length > 0 ? (
        <nav
          aria-label="Breadcrumb"
          className="hidden min-w-0 items-center gap-1 text-sm text-muted-foreground md:flex"
        >
          {breadcrumbs.map((crumb, idx) => {
            const isLast = idx === breadcrumbs.length - 1;
            const isDirectParent = idx === breadcrumbs.length - 2;
            return (
              <Fragment key={`${crumb.label}-${idx}`}>
                <ChevronRight className="size-3.5 shrink-0 text-muted-foreground/60" />
                {crumb.onClick ? (
                  isDirectParent ? (
                    <HotkeyTooltip label={`Back to ${crumb.label}`} shortcut="g u" side="bottom">
                      <button
                        type="button"
                        className="truncate rounded px-1 py-0.5 hover:bg-muted hover:text-foreground"
                        onClick={crumb.onClick}
                      >
                        {crumb.label}
                      </button>
                    </HotkeyTooltip>
                  ) : (
                    <button
                      type="button"
                      className="truncate rounded px-1 py-0.5 hover:bg-muted hover:text-foreground"
                      onClick={crumb.onClick}
                    >
                      {crumb.label}
                    </button>
                  )
                ) : (
                  <span className={isLast ? "truncate font-medium text-foreground" : "truncate"}>
                    {crumb.label}
                  </span>
                )}
              </Fragment>
            );
          })}
        </nav>
      ) : null}

      <div className="ml-auto flex items-center gap-1.5">
        <SharePopover />
        <BoardLevelLink
          game={activeGame}
          stories={stories}
          route={route}
          onNavigate={onNavigate}
          onGamesChange={onGamesChange}
          onStoriesChange={onStoriesChange}
        />
        {desktop ? (
          <HotkeyTooltip label="Check for updates" side="bottom">
            <Button
              variant="ghost"
              size="icon-sm"
              aria-label="Check for updates"
              onClick={checkForUpdates}
            >
              <ArrowDownToLine className="size-4" />
            </Button>
          </HotkeyTooltip>
        ) : null}
        <HotkeyTooltip label="Keyboard shortcuts" shortcut="?" side="bottom">
          <Button
            variant="ghost"
            size="icon-sm"
            aria-label="Keyboard shortcuts"
            onClick={() => setHelpOpen(true)}
          >
            <Keyboard className="size-4" />
          </Button>
        </HotkeyTooltip>
        <ThemePicker />
      </div>
    </header>
  );
}
