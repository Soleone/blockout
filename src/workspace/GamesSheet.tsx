import { Plus, Trash2 } from "lucide-react";
import { useState } from "react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Separator } from "@/components/ui/separator";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import { deleteGame, saveGame } from "./api.ts";
import type { Game } from "./types.ts";

export function GamesSheet({
  open,
  onOpenChange,
  games,
  activeGameId,
  onSelectGame,
  onGamesChange,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  games: Game[];
  activeGameId: string;
  onSelectGame: (gameId: string) => void;
  onGamesChange: (games: Game[]) => void;
}) {
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [unrealProject, setUnrealProject] = useState("");
  const [error, setError] = useState<string>();
  const [busy, setBusy] = useState(false);

  async function handleAdd(event: React.FormEvent) {
    event.preventDefault();
    if (!name.trim() || busy) return;
    setBusy(true);
    setError(undefined);
    try {
      const next = await saveGame({
        name: name.trim(),
        description: description.trim() || undefined,
        unrealProject: unrealProject.trim() || undefined,
      });
      onGamesChange(next);
      const added = next.find((g) => g.name === name.trim());
      if (added) onSelectGame(added.id);
      setName("");
      setDescription("");
      setUnrealProject("");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not save game");
    } finally {
      setBusy(false);
    }
  }

  async function handleDelete(id: string) {
    if (busy) return;
    setBusy(true);
    setError(undefined);
    try {
      const next = await deleteGame(id);
      onGamesChange(next);
      if (id === activeGameId && next[0]) onSelectGame(next[0].id);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not remove game");
    } finally {
      setBusy(false);
    }
  }

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent side="left">
        <SheetHeader>
          <SheetTitle>Games</SheetTitle>
          <SheetDescription>
            Each game holds its own storyboards, levels, and optional Unreal project link.
          </SheetDescription>
        </SheetHeader>

        <div className="flex flex-1 flex-col gap-4 overflow-y-auto px-4 pb-6">
          {error ? <p className="text-sm text-destructive">{error}</p> : null}

          <ul className="flex flex-col gap-2">
            {games.map((game) => {
              const active = game.id === activeGameId;
              return (
                <li
                  key={game.id}
                  className="flex items-start justify-between gap-2 rounded-md border border-border p-3"
                >
                  <button
                    type="button"
                    className="flex min-w-0 flex-1 flex-col gap-1 text-left"
                    onClick={() => {
                      onSelectGame(game.id);
                      onOpenChange(false);
                    }}
                  >
                    <span className="flex items-center gap-2 font-medium">
                      <span className="truncate">{game.name}</span>
                      {active ? <Badge variant="secondary">Active</Badge> : null}
                    </span>
                    {game.description ? (
                      <span className="text-xs text-muted-foreground">{game.description}</span>
                    ) : null}
                    {game.unrealProject ? (
                      <span className="truncate font-mono text-xs text-muted-foreground">
                        {game.unrealProject}
                      </span>
                    ) : null}
                    <span className="text-xs text-muted-foreground">
                      {game.stories.length} {game.stories.length === 1 ? "story" : "stories"} ·{" "}
                      {game.levels.length} {game.levels.length === 1 ? "level" : "levels"}
                    </span>
                  </button>
                  {games.length > 1 ? (
                    <Button
                      variant="ghost"
                      size="icon-sm"
                      aria-label={`Remove ${game.name}`}
                      disabled={busy}
                      onClick={() => void handleDelete(game.id)}
                    >
                      <Trash2 className="size-4" />
                    </Button>
                  ) : null}
                </li>
              );
            })}
          </ul>

          <Separator />

          <form className="flex flex-col gap-3" onSubmit={(e) => void handleAdd(e)}>
            <h3 className="text-sm font-medium">Add game</h3>
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="new-game-name">Name</Label>
              <Input
                id="new-game-name"
                placeholder="e.g. Hollow Crown"
                value={name}
                onChange={(e) => setName(e.target.value)}
                required
              />
            </div>
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="new-game-desc">Short note</Label>
              <Input
                id="new-game-desc"
                placeholder="Genre or one-line pitch (optional)"
                value={description}
                onChange={(e) => setDescription(e.target.value)}
              />
            </div>
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="new-game-unreal">Unreal project path</Label>
              <Input
                id="new-game-unreal"
                placeholder="e.g. /mnt/d/workspace/unreal/MyGame (optional)"
                value={unrealProject}
                onChange={(e) => setUnrealProject(e.target.value)}
              />
            </div>
            <Button type="submit" disabled={busy || !name.trim()}>
              <Plus data-icon="inline-start" />
              Add game
            </Button>
          </form>
        </div>
      </SheetContent>
    </Sheet>
  );
}
