import { ArrowLeft, FolderOpen, Palette as PaletteIcon, Plus, Trash2 } from "lucide-react";
import { useState } from "react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import { AnchoredDialogContent } from "@/components/variants/dialog";
import type { Palette } from "../story/palette.ts";
import { deleteGame, pickDirectory, saveGame, saveSettings } from "./api.ts";
import { PaletteEditor } from "./PaletteEditor.tsx";
import type { Game } from "./types.ts";

export function GamesSheet({
  open,
  onOpenChange,
  games,
  activeGameId,
  onSelectGame,
  onGamesChange,
  globalPalette,
  onPaletteSave,
  agentHandle,
  onAgentHandleSave,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  games: Game[];
  activeGameId: string;
  onSelectGame: (gameId: string) => void;
  onGamesChange: (games: Game[]) => void;
  globalPalette: Palette;
  onPaletteSave: (gameId: string | null, palette: Palette) => void;
  agentHandle: string;
  onAgentHandleSave: (handle: string) => void;
}) {
  const [addOpen, setAddOpen] = useState(false);
  const [handleDraft, setHandleDraft] = useState(agentHandle);
  const [handleError, setHandleError] = useState<string>();
  const [handleSaved, setHandleSaved] = useState(false);
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [unrealProject, setUnrealProject] = useState("");
  const [error, setError] = useState<string>();
  const [addError, setAddError] = useState<string>();
  const [busy, setBusy] = useState(false);
  const [picking, setPicking] = useState(false);
  const [paletteScope, setPaletteScope] = useState<string | null>();
  const paletteGame = games.find((game) => game.id === paletteScope);

  function setOpen(next: boolean) {
    if (next) {
      setHandleDraft(agentHandle);
      setHandleError(undefined);
      setHandleSaved(false);
    }
    if (!next) {
      setPaletteScope(undefined);
      setAddOpen(false);
    }
    onOpenChange(next);
  }

  async function handleSaveAgentHandle(event: React.FormEvent) {
    event.preventDefault();
    setHandleError(undefined);
    setHandleSaved(false);
    try {
      const saved = await saveSettings({ agentHandle: handleDraft });
      setHandleDraft(saved.agentHandle);
      onAgentHandleSave(saved.agentHandle);
      setHandleSaved(true);
    } catch (err) {
      setHandleError(err instanceof Error ? err.message : "Could not save agent name");
    }
  }

  function setDialogOpen(next: boolean) {
    if (!next) setAddError(undefined);
    setAddOpen(next);
  }

  async function handleBrowse() {
    if (picking || busy) return;
    setPicking(true);
    setAddError(undefined);
    try {
      const { path } = await pickDirectory(unrealProject.trim() || undefined);
      if (path) setUnrealProject(path);
    } catch (err) {
      setAddError(err instanceof Error ? err.message : "Could not open folder picker");
    } finally {
      setPicking(false);
    }
  }

  async function handleAdd(event: React.FormEvent) {
    event.preventDefault();
    if (!name.trim() || busy) return;
    setBusy(true);
    setAddError(undefined);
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
      setAddOpen(false);
    } catch (err) {
      setAddError(err instanceof Error ? err.message : "Could not save game");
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

  if (paletteScope === null || paletteGame) {
    const gameId = paletteGame?.id ?? null;
    return (
      <Sheet open={open} onOpenChange={setOpen}>
        <SheetContent side="left">
          <SheetHeader>
            <SheetTitle>
              {paletteGame ? `${paletteGame.name} beat palette` : "Global beat palette"}
            </SheetTitle>
            <SheetDescription>
              {paletteGame
                ? "Pick theme tokens or rename slots for this game. Unset slots inherit the global palette."
                : "Pick theme tokens or rename slots. Colors adapt automatically to the active theme."}
            </SheetDescription>
          </SheetHeader>
          <div className="flex flex-1 flex-col gap-4 overflow-y-auto px-4 pb-6">
            <Button
              variant="ghost"
              size="sm"
              className="self-start"
              onClick={() => setPaletteScope(undefined)}
            >
              <ArrowLeft data-icon="inline-start" />
              Back to games
            </Button>
            <PaletteEditor
              key={gameId ?? ""}
              gameId={gameId}
              palette={paletteGame ? (paletteGame.palette ?? {}) : globalPalette}
              inherited={paletteGame ? globalPalette : undefined}
              onSave={(palette) => onPaletteSave(gameId, palette)}
            />
          </div>
        </SheetContent>
      </Sheet>
    );
  }

  return (
    <>
      <Sheet open={open} onOpenChange={setOpen}>
        <SheetContent side="left">
          <SheetHeader>
            <SheetTitle>Games</SheetTitle>
            <SheetDescription>
              Each game holds its own storyboards, levels, and optional Unreal project link.
            </SheetDescription>
          </SheetHeader>

          <div className="flex flex-1 flex-col gap-4 overflow-y-auto px-4 pb-6">
            {error ? <p className="text-sm text-destructive">{error}</p> : null}

            <div className="flex flex-wrap items-center gap-2">
              <Button onClick={() => setDialogOpen(true)}>
                <Plus data-icon="inline-start" />
                Add game
              </Button>
              <Button variant="outline" onClick={() => setPaletteScope(null)}>
                <PaletteIcon data-icon="inline-start" />
                Global beat palette
              </Button>
            </div>

            <form
              className="flex flex-col gap-1.5 rounded-md border border-border p-3"
              onSubmit={(e) => void handleSaveAgentHandle(e)}
            >
              <Label htmlFor="global-agent-handle">Agent mention name (multiplayer)</Label>
              <div className="flex items-center gap-1.5">
                <span className="text-sm text-muted-foreground">@</span>
                <Input
                  id="global-agent-handle"
                  value={handleDraft}
                  onChange={(e) => {
                    setHandleDraft(e.target.value);
                    setHandleSaved(false);
                  }}
                  placeholder="agent"
                />
                <Button size="sm" variant="outline" type="submit">
                  Save
                </Button>
              </div>
              <p className="text-2xs text-muted-foreground">
                Triggers alongside <code>@agent</code> and <code>@a</code>.
                {handleSaved ? " Saved." : ""}
              </p>
              {handleError ? <p className="text-xs text-destructive">{handleError}</p> : null}
            </form>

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
                        setOpen(false);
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
                    <Button
                      variant="ghost"
                      size="icon-sm"
                      aria-label={`Edit ${game.name} beat palette`}
                      title={`Edit ${game.name} beat palette`}
                      onClick={() => setPaletteScope(game.id)}
                    >
                      <PaletteIcon />
                    </Button>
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
          </div>
        </SheetContent>
      </Sheet>

      <Dialog open={addOpen} onOpenChange={setDialogOpen}>
        <AnchoredDialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Add game</DialogTitle>
            <DialogDescription>
              Create a game to organize its storyboards, levels, and optional Unreal project.
            </DialogDescription>
          </DialogHeader>

          <form className="flex flex-col gap-4" onSubmit={(e) => void handleAdd(e)}>
            {addError ? <p className="text-sm text-destructive">{addError}</p> : null}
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
              <div className="flex items-center gap-2">
                <Input
                  id="new-game-unreal"
                  placeholder="e.g. /mnt/d/workspace/unreal/MyGame (optional)"
                  value={unrealProject}
                  onChange={(e) => setUnrealProject(e.target.value)}
                />
                <Button
                  type="button"
                  variant="outline"
                  size="icon"
                  aria-label="Browse for Unreal project folder"
                  title="Browse for folder"
                  disabled={picking || busy}
                  onClick={() => void handleBrowse()}
                >
                  <FolderOpen className="size-4" />
                </Button>
              </div>
            </div>
            <DialogFooter>
              <Button
                type="button"
                variant="outline"
                disabled={busy}
                onClick={() => setDialogOpen(false)}
              >
                Cancel
              </Button>
              <Button type="submit" disabled={busy || !name.trim()}>
                <Plus data-icon="inline-start" />
                Add game
              </Button>
            </DialogFooter>
          </form>
        </AnchoredDialogContent>
      </Dialog>
    </>
  );
}
