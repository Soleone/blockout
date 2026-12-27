import { BookOpen, Box, CheckCircle2, Gamepad2, GitFork, PanelLeft, Settings2 } from "lucide-react";
import { ThemePicker } from "@/components/soleone/theme-picker";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/soleone/tooltip/tooltip";
import { Button } from "@/components/ui/button";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Separator } from "@/components/ui/separator";
import type { AppRoute, Game, LevelGroup } from "./types.ts";

export interface StorySummary {
  id: string;
  title: string;
}

function LevelStatusIcon({ level }: { level: LevelGroup }) {
  if (level.picked) {
    return <CheckCircle2 className="size-3.5 shrink-0 text-primary" />;
  }
  if (level.variants.length > 1) {
    return <GitFork className="size-3.5 shrink-0 text-muted-foreground" />;
  }
  return <Box className="size-3.5 shrink-0 text-muted-foreground" />;
}

export function WorkspaceSidebar({
  open,
  onToggle,
  games,
  activeGame,
  stories,
  route,
  onNavigate,
  onSelectGame,
  onOpenGames,
}: {
  open: boolean;
  onToggle: () => void;
  games: Game[];
  activeGame: Game;
  stories: StorySummary[];
  route: AppRoute;
  onNavigate: (route: AppRoute) => void;
  onSelectGame: (gameId: string) => void;
  onOpenGames: () => void;
}) {
  const gameStories = activeGame.stories.map((id) => {
    const found = stories.find((s) => s.id === id);
    return found ?? { id, title: id };
  });

  if (!open) {
    return (
      <aside
        aria-label="Workspace"
        className="flex w-13 shrink-0 flex-col items-center gap-2 border-r border-border bg-sidebar py-3 text-sidebar-foreground"
      >
        <Tooltip>
          <TooltipTrigger
            render={
              <Button variant="ghost" size="icon-sm" aria-label="Expand sidebar" onClick={onToggle}>
                <PanelLeft className="size-4" />
              </Button>
            }
          />
          <TooltipContent side="right">Expand sidebar</TooltipContent>
        </Tooltip>

        <Tooltip>
          <TooltipTrigger
            render={
              <Button
                variant="ghost"
                size="icon-sm"
                aria-label={`Game: ${activeGame.name}`}
                onClick={onOpenGames}
              >
                <Gamepad2 className="size-4" />
              </Button>
            }
          />
          <TooltipContent side="right">Game: {activeGame.name}</TooltipContent>
        </Tooltip>

        <Separator className="my-1 w-7" />

        <Tooltip>
          <TooltipTrigger
            render={
              <Button
                variant={route.section === "stories" ? "secondary" : "ghost"}
                size="icon-sm"
                aria-label="Storyboards"
                onClick={() =>
                  onNavigate({
                    game: activeGame.id,
                    section: "stories",
                    storyId: activeGame.stories[0],
                  })
                }
              >
                <BookOpen className="size-4" />
              </Button>
            }
          />
          <TooltipContent side="right">Storyboards</TooltipContent>
        </Tooltip>

        <Tooltip>
          <TooltipTrigger
            render={
              <Button
                variant={route.section === "levels" ? "secondary" : "ghost"}
                size="icon-sm"
                aria-label="Levels"
                onClick={() => onNavigate({ game: activeGame.id, section: "levels" })}
              >
                <Box className="size-4" />
              </Button>
            }
          />
          <TooltipContent side="right">Levels</TooltipContent>
        </Tooltip>

        <div className="mt-auto">
          <ThemePicker />
        </div>
      </aside>
    );
  }

  return (
    <aside
      aria-label="Workspace"
      className="flex w-60 shrink-0 flex-col border-r border-border bg-sidebar text-sidebar-foreground"
    >
      <div className="flex items-center gap-1.5 border-b border-border p-2.5">
        <Select
          value={activeGame.id}
          onValueChange={(value) => {
            if (value) onSelectGame(value);
          }}
        >
          <SelectTrigger aria-label="Active game" size="sm" className="min-w-0 flex-1">
            <Gamepad2 className="size-3.5 shrink-0 text-muted-foreground" />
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
        <Tooltip>
          <TooltipTrigger
            render={
              <Button
                variant="ghost"
                size="icon-sm"
                aria-label="Manage games"
                onClick={onOpenGames}
              >
                <Settings2 className="size-4" />
              </Button>
            }
          />
          <TooltipContent side="bottom">Manage games</TooltipContent>
        </Tooltip>
        <Tooltip>
          <TooltipTrigger
            render={
              <Button
                variant="ghost"
                size="icon-sm"
                aria-label="Collapse sidebar"
                onClick={onToggle}
              >
                <PanelLeft className="size-4" />
              </Button>
            }
          />
          <TooltipContent side="bottom">Collapse sidebar</TooltipContent>
        </Tooltip>
      </div>

      <nav className="flex flex-1 flex-col gap-5 overflow-y-auto p-2.5">
        <section className="flex flex-col gap-1">
          <button
            type="button"
            className="flex items-center gap-1.5 px-2 py-1 text-left text-xs font-medium text-muted-foreground hover:text-foreground"
            onClick={() =>
              onNavigate({
                game: activeGame.id,
                section: "stories",
                storyId: activeGame.stories[0],
              })
            }
          >
            <BookOpen className="size-3.5" />
            <span>Storyboards</span>
          </button>
          {gameStories.length === 0 ? (
            <p className="px-2 py-1 text-xs text-muted-foreground">No storyboards yet</p>
          ) : (
            gameStories.map((story) => {
              const active = route.section === "stories" && route.storyId === story.id;
              return (
                <Button
                  key={story.id}
                  variant={active ? "secondary" : "ghost"}
                  size="sm"
                  className="w-full justify-start"
                  aria-current={active ? "page" : undefined}
                  onClick={() =>
                    onNavigate({
                      game: activeGame.id,
                      section: "stories",
                      storyId: story.id,
                    })
                  }
                >
                  <span className="truncate">{story.title}</span>
                </Button>
              );
            })
          )}
        </section>

        <section className="flex flex-col gap-1">
          <button
            type="button"
            className="flex items-center gap-1.5 px-2 py-1 text-left text-xs font-medium text-muted-foreground hover:text-foreground"
            onClick={() => onNavigate({ game: activeGame.id, section: "levels" })}
          >
            <Box className="size-3.5" />
            <span>Levels</span>
          </button>
          {activeGame.levels.length === 0 ? (
            <p className="px-2 py-1 text-xs text-muted-foreground">No levels yet</p>
          ) : (
            activeGame.levels.map((level) => {
              const active = route.section === "levels" && route.levelId === level.id;
              return (
                <Button
                  key={level.id}
                  variant={active ? "secondary" : "ghost"}
                  size="sm"
                  className="w-full justify-start"
                  aria-current={active ? "page" : undefined}
                  onClick={() =>
                    onNavigate({
                      game: activeGame.id,
                      section: "levels",
                      levelId: level.id,
                      variantId: level.picked,
                      compare: !level.picked && level.variants.length > 1,
                    })
                  }
                >
                  <LevelStatusIcon level={level} />
                  <span className="truncate">{level.title}</span>
                  {level.variants.length > 1 ? (
                    <span className="ml-auto text-xs text-muted-foreground tabular-nums">
                      {level.variants.length}
                    </span>
                  ) : null}
                </Button>
              );
            })
          )}
        </section>
      </nav>

      <div className="flex items-center justify-between border-t border-border p-2.5">
        <span className="truncate text-xs text-muted-foreground">{activeGame.name}</span>
        <ThemePicker />
      </div>
    </aside>
  );
}
