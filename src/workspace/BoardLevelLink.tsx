import { BookOpen, Box, Check, ChevronDown, Link2, Plus, Unlink } from "lucide-react";
import { useState } from "react";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/soleone/tooltip/tooltip";
import { Button } from "@/components/ui/button";
import { ButtonGroup } from "@/components/ui/button-group";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { useMultiplayer } from "@/multiplayer/session.tsx";
import { createStory } from "@/story/api.ts";
import type { StorySummary } from "@/story/types.ts";
import { createLevel, setLevelStory } from "./api.ts";
import type { AppRoute, Game } from "./types.ts";

/** Always-visible header control to connect a storyboard and level and jump between them in one click. */
export function BoardLevelLink({
  game,
  stories,
  route,
  onNavigate,
  onGamesChange,
  onStoriesChange,
}: {
  game: Game;
  stories: StorySummary[];
  route: AppRoute;
  onNavigate: (route: AppRoute) => void;
  onGamesChange: (games: Game[]) => void;
  onStoriesChange: () => void;
}) {
  const { mode, sendMutation } = useMultiplayer();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();

  const storiesById = new Map(stories.map((s) => [s.id, s]));

  const linkStory = (levelId: string, storyId?: string) =>
    mode === "guest"
      ? sendMutation<Game[]>("level_story", levelId, { gameId: game.id, levelId, storyId })
      : setLevelStory(game.id, levelId, storyId);

  async function runAction(fn: () => Promise<void>) {
    if (busy) return;
    setBusy(true);
    setError(undefined);
    try {
      await fn();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not update link");
    } finally {
      setBusy(false);
    }
  }

  if (route.section === "stories" && route.storyId) {
    const storyId = route.storyId;
    const currentStory = storiesById.get(storyId);
    const storyTitle = currentStory?.title ?? storyId;
    const storyBrief = currentStory?.brief ?? "";
    const linkedLevels = game.levels.filter((l) => l.storyId === storyId);
    const otherLevels = game.levels.filter((l) => l.storyId !== storyId);

    const openLevel = (levelId: string) =>
      onNavigate({ game: game.id, section: "levels", levelId });

    const connectLevel = (levelId: string) =>
      void runAction(async () => {
        const nextGames = await linkStory(levelId, storyId);
        onGamesChange(nextGames);
      });

    const disconnectLevel = (levelId: string) =>
      void runAction(async () => {
        const nextGames = await linkStory(levelId, undefined);
        onGamesChange(nextGames);
      });

    const createLinkedLevel = () =>
      void runAction(async () => {
        const result = await createLevel(game.id, storyTitle, storyBrief, storyId);
        onGamesChange(result.games);
        onNavigate({
          game: game.id,
          section: "levels",
          levelId: result.levelId,
          variantId: result.variantId,
        });
      });

    const menuContent = (
      <DropdownMenuContent align="end" className="min-w-60">
        {error ? (
          <>
            <p className="px-2 py-1.5 text-xs text-destructive">{error}</p>
            <DropdownMenuSeparator />
          </>
        ) : null}

        {linkedLevels.length > 0 ? (
          <DropdownMenuGroup>
            <DropdownMenuLabel>
              Connected {linkedLevels.length === 1 ? "level" : "levels"}
            </DropdownMenuLabel>
            {linkedLevels.map((lvl) => (
              <DropdownMenuItem key={lvl.id} onClick={() => openLevel(lvl.id)}>
                <Box className="size-3.5 text-primary" />
                <span className="min-w-0 flex-1 truncate">{lvl.title}</span>
              </DropdownMenuItem>
            ))}
          </DropdownMenuGroup>
        ) : null}

        {linkedLevels.length > 0 ? <DropdownMenuSeparator /> : null}

        {otherLevels.length > 0 ? (
          <DropdownMenuGroup>
            <DropdownMenuLabel>
              {linkedLevels.length > 0 ? "Connect another level" : "Connect existing level"}
            </DropdownMenuLabel>
            {otherLevels.map((lvl) => {
              const prevStory = lvl.storyId
                ? (storiesById.get(lvl.storyId)?.title ?? lvl.storyId)
                : null;
              return (
                <DropdownMenuItem key={lvl.id} onClick={() => connectLevel(lvl.id)}>
                  <Link2 className="size-3.5 text-muted-foreground" />
                  <span className="min-w-0 flex-1 truncate">{lvl.title}</span>
                  {prevStory ? (
                    <span className="max-w-24 truncate text-xs text-muted-foreground">
                      {prevStory}
                    </span>
                  ) : null}
                </DropdownMenuItem>
              );
            })}
          </DropdownMenuGroup>
        ) : null}

        {mode !== "guest" ? (
          <DropdownMenuItem onClick={createLinkedLevel}>
            <Plus className="size-3.5" />
            New level for this board
          </DropdownMenuItem>
        ) : null}

        {linkedLevels.length > 0 ? (
          <>
            <DropdownMenuSeparator />
            <DropdownMenuGroup>
              {linkedLevels.map((lvl) => (
                <DropdownMenuItem key={`unlink-${lvl.id}`} onClick={() => disconnectLevel(lvl.id)}>
                  <Unlink className="size-3.5 text-muted-foreground" />
                  <span className="min-w-0 flex-1 truncate">
                    Disconnect {linkedLevels.length > 1 ? lvl.title : "level"}
                  </span>
                </DropdownMenuItem>
              ))}
            </DropdownMenuGroup>
          </>
        ) : null}
      </DropdownMenuContent>
    );

    if (linkedLevels.length === 1) {
      const target = linkedLevels[0];
      return (
        <ButtonGroup>
          <Tooltip>
            <TooltipTrigger
              render={
                <Button
                  variant="outline"
                  size="sm"
                  disabled={busy}
                  onClick={() => openLevel(target.id)}
                >
                  <Box data-icon="inline-start" className="text-primary" />
                  <span className="max-w-36 truncate">{target.title}</span>
                </Button>
              }
            />
            <TooltipContent side="bottom">Open linked 3D level</TooltipContent>
          </Tooltip>
          <DropdownMenu>
            <DropdownMenuTrigger
              render={
                <Button
                  variant="outline"
                  size="icon-sm"
                  disabled={busy}
                  aria-label="Manage connected levels"
                >
                  <ChevronDown className="size-3.5" />
                </Button>
              }
            />
            {menuContent}
          </DropdownMenu>
        </ButtonGroup>
      );
    }

    if (linkedLevels.length > 1) {
      return (
        <DropdownMenu>
          <DropdownMenuTrigger
            render={
              <Button variant="outline" size="sm" disabled={busy}>
                <Box data-icon="inline-start" className="text-primary" />
                {linkedLevels.length} levels
                <ChevronDown data-icon="inline-end" />
              </Button>
            }
          />
          {menuContent}
        </DropdownMenu>
      );
    }

    return (
      <DropdownMenu>
        <DropdownMenuTrigger
          render={
            <Button variant="ghost" size="sm" disabled={busy}>
              <Link2 data-icon="inline-start" />
              Connect level
              <ChevronDown data-icon="inline-end" />
            </Button>
          }
        />
        {menuContent}
      </DropdownMenu>
    );
  }

  if (route.section === "levels" && route.levelId) {
    const level = game.levels.find((l) => l.id === route.levelId);
    if (!level) return null;

    const linkedStoryId = level.storyId;
    const linkedStory = linkedStoryId ? storiesById.get(linkedStoryId) : undefined;
    const gameStories = game.stories.map(
      (id) =>
        storiesById.get(id) ?? {
          id,
          title: id,
          brief: "",
          draftCount: 0,
        },
    );

    const openStory = (storyId: string) =>
      onNavigate({ game: game.id, section: "stories", storyId });

    const connectStory = (storyId: string) =>
      void runAction(async () => {
        const nextGames = await linkStory(level.id, storyId);
        onGamesChange(nextGames);
      });

    const disconnectStory = () =>
      void runAction(async () => {
        const nextGames = await linkStory(level.id, undefined);
        onGamesChange(nextGames);
      });

    const createLinkedStory = () =>
      void runAction(async () => {
        const result = await createStory(game.id, level.title, level.brief ?? "", level.id);
        if (result.games) onGamesChange(result.games);
        onStoriesChange();
        onNavigate({
          game: game.id,
          section: "stories",
          storyId: result.storyId,
        });
      });

    const menuContent = (
      <DropdownMenuContent align="end" className="min-w-60">
        {error ? (
          <>
            <p className="px-2 py-1.5 text-xs text-destructive">{error}</p>
            <DropdownMenuSeparator />
          </>
        ) : null}

        {gameStories.length > 0 ? (
          <DropdownMenuGroup>
            <DropdownMenuLabel>
              {linkedStoryId ? "Connected storyboard" : "Connect existing storyboard"}
            </DropdownMenuLabel>
            {gameStories.map((story) => {
              const isCurrent = story.id === linkedStoryId;
              return (
                <DropdownMenuItem
                  key={story.id}
                  onClick={() => (isCurrent ? openStory(story.id) : connectStory(story.id))}
                >
                  <BookOpen
                    className={
                      isCurrent ? "size-3.5 text-primary" : "size-3.5 text-muted-foreground"
                    }
                  />
                  <span className="min-w-0 flex-1 truncate">{story.title}</span>
                  {isCurrent ? <Check className="size-3.5 text-primary" /> : null}
                </DropdownMenuItem>
              );
            })}
          </DropdownMenuGroup>
        ) : null}

        {gameStories.length > 0 ? <DropdownMenuSeparator /> : null}

        {mode !== "guest" ? (
          <DropdownMenuItem onClick={createLinkedStory}>
            <Plus className="size-3.5" />
            New storyboard for this level
          </DropdownMenuItem>
        ) : null}

        {linkedStoryId ? (
          <>
            <DropdownMenuSeparator />
            <DropdownMenuItem onClick={disconnectStory}>
              <Unlink className="size-3.5 text-muted-foreground" />
              Disconnect storyboard
            </DropdownMenuItem>
          </>
        ) : null}
      </DropdownMenuContent>
    );

    if (linkedStoryId) {
      return (
        <ButtonGroup>
          <Tooltip>
            <TooltipTrigger
              render={
                <Button
                  variant="outline"
                  size="sm"
                  disabled={busy}
                  onClick={() => openStory(linkedStoryId)}
                >
                  <BookOpen data-icon="inline-start" className="text-primary" />
                  <span className="max-w-36 truncate">{linkedStory?.title ?? linkedStoryId}</span>
                </Button>
              }
            />
            <TooltipContent side="bottom">Open linked storyboard</TooltipContent>
          </Tooltip>
          <DropdownMenu>
            <DropdownMenuTrigger
              render={
                <Button
                  variant="outline"
                  size="icon-sm"
                  disabled={busy}
                  aria-label="Manage connected storyboard"
                >
                  <ChevronDown className="size-3.5" />
                </Button>
              }
            />
            {menuContent}
          </DropdownMenu>
        </ButtonGroup>
      );
    }

    return (
      <DropdownMenu>
        <DropdownMenuTrigger
          render={
            <Button variant="ghost" size="sm" disabled={busy}>
              <Link2 data-icon="inline-start" />
              Connect board
              <ChevronDown data-icon="inline-end" />
            </Button>
          }
        />
        {menuContent}
      </DropdownMenu>
    );
  }

  return null;
}
