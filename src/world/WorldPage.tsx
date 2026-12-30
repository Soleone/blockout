import { Plus, Redo2, Undo2 } from "lucide-react";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { useHotkey } from "@/hotkeys/HotkeysProvider.tsx";
import { HotkeyTooltip } from "@/hotkeys/HotkeyTooltip.tsx";
import { useMultiplayer } from "@/multiplayer/session.tsx";
import { IndexHeader } from "@/workspace/IndexCard.tsx";
import type { AppRoute, Game } from "@/workspace/types.ts";
import { changeWorld, redoWorld, undoWorld } from "./api.ts";
import { PlacePanel } from "./PlacePanel.tsx";
import type { OpenWorld, World, WorldChange } from "./types.ts";
import { useWorld } from "./useWorld.ts";
import { WorldLegend, WorldMap } from "./WorldMap.tsx";

function freeId(prefix: string, items: { id: string }[]): string {
  let n = 1;
  while (items.some(({ id }) => id === `${prefix}-${n}`)) n++;
  return `${prefix}-${n}`;
}

/** Puts a new place to the right of everything, where it covers nothing. */
function newPlace({ places }: World) {
  const id = freeId("place", places);
  const right = Math.max(-20, ...places.map(({ at, size }) => at[0] + size[0] / 2));
  return {
    id,
    title: `Place ${id.slice("place-".length)}`,
    at: [Math.round(right) + 20, 0, 0] as [number, number, number],
    size: [20, 6, 20] as [number, number, number],
  };
}

/** How the game's places sit and connect, before and after they have levels. */
export function WorldPage({
  game,
  changes,
  onNavigate,
}: {
  game: Game;
  changes: number;
  onNavigate: (route: AppRoute) => void;
}) {
  const { open, setOpen, failure, setFailure } = useWorld(game.id, changes);
  const [busy, setBusy] = useState(false);
  const [selected, setSelected] = useState<string>();
  /** The next place clicked gets linked to the selected one. */
  const [linking, setLinking] = useState(false);
  const { mode: mpMode, myPermissions, sendMutation } = useMultiplayer();
  const isGuest = mpMode === "guest";
  const canEdit = !isGuest || myPermissions.canEdit;

  async function run(request: Promise<OpenWorld>) {
    setBusy(true);
    try {
      setOpen(await request);
      setFailure(undefined);
    } catch (error) {
      setFailure((error as Error).message);
    } finally {
      setBusy(false);
    }
  }

  const change = (edit: WorldChange) =>
    run(
      isGuest ? sendMutation<OpenWorld>("world_change", game.id, edit) : changeWorld(game.id, edit),
    );
  const undo = () =>
    run(isGuest ? sendMutation<OpenWorld>("world_undo", game.id, {}) : undoWorld(game.id));
  const redo = () =>
    run(isGuest ? sendMutation<OpenWorld>("world_redo", game.id, {}) : redoWorld(game.id));

  function addPlace() {
    if (!open) return;
    const place = newPlace(open.world);
    setSelected(place.id);
    void change({ places: [place] });
  }

  function select(id?: string) {
    if (linking && open && selected && id && id !== selected) {
      const link = { id: freeId("link", open.world.links), kind: "path" as const };
      void change({ links: [{ ...link, from: selected, to: id }] });
    } else {
      setSelected(id);
    }
    setLinking(false);
  }

  const ready = Boolean(open) && canEdit && !busy;
  useHotkey({
    id: "world.new",
    shortcut: "n",
    label: "Add place",
    group: "World",
    enabled: ready,
    handler: addPlace,
  });
  useHotkey({
    id: "world.undo",
    shortcut: "mod+z",
    label: "Undo world change",
    group: "World",
    enabled: ready && Boolean(open?.canUndo),
    handler: () => void undo(),
  });
  useHotkey({
    id: "world.redo",
    shortcut: "mod+shift+z",
    label: "Redo world change",
    group: "World",
    enabled: ready && Boolean(open?.canRedo),
    handler: () => void redo(),
  });
  useHotkey({
    id: "world.cancel-link",
    shortcut: "escape",
    label: "Stop linking",
    group: "World",
    enabled: linking,
    handler: () => setLinking(false),
  });

  const world = open?.world;
  const place = world?.places.find(({ id }) => id === selected);

  return (
    <main className="flex flex-col gap-6 pb-20">
      <IndexHeader
        title="World"
        subtitle={`Where the places of ${game.name} sit and how they connect.`}
        action={
          canEdit ? (
            <div className="flex gap-2">
              <HotkeyTooltip label="Undo" shortcut="mod+z">
                <Button
                  variant="ghost"
                  size="sm"
                  disabled={!ready || !open?.canUndo}
                  onClick={() => void undo()}
                >
                  <Undo2 data-icon="inline-start" />
                  Undo
                </Button>
              </HotkeyTooltip>
              <HotkeyTooltip label="Redo" shortcut="mod+shift+z">
                <Button
                  variant="ghost"
                  size="sm"
                  disabled={!ready || !open?.canRedo}
                  onClick={() => void redo()}
                >
                  <Redo2 data-icon="inline-start" />
                  Redo
                </Button>
              </HotkeyTooltip>
              <HotkeyTooltip label="Add place" shortcut="n">
                <Button size="sm" disabled={!ready} onClick={addPlace}>
                  <Plus data-icon="inline-start" />
                  Add place
                </Button>
              </HotkeyTooltip>
            </div>
          ) : undefined
        }
      />

      {failure ? (
        <p role="alert" className="text-sm text-destructive">
          {failure}
        </p>
      ) : null}
      {linking && place ? (
        <p role="status" className="text-sm">
          Click the place {place.title} should connect to, or press Esc.
        </p>
      ) : null}

      {!world ? null : world.places.length === 0 ? (
        <p className="text-muted-foreground">
          No places yet. Add one, or ask the agent to lay out the world. A place starts as a rough
          box and can get a level later.
        </p>
      ) : (
        <div className="grid items-start gap-6 lg:grid-cols-[minmax(0,1fr)_20rem]">
          <div className="space-y-5">
            {(["above", "side"] as const).map((side) => (
              <WorldMap
                key={side}
                world={world}
                side={side}
                selected={selected}
                editable={ready && !linking}
                onSelect={select}
                onChange={(edit) => void change(edit)}
              />
            ))}
            <WorldLegend links={world.links} />
          </div>
          {place ? (
            <PlacePanel
              world={world}
              place={place}
              game={game}
              disabled={!ready}
              onChange={(edit) => void change(edit)}
              onStartLink={() => setLinking(true)}
              onOpenLevel={(levelId) => onNavigate({ game: game.id, section: "levels", levelId })}
            />
          ) : (
            <p className="text-sm text-muted-foreground">
              Select a place to describe it, link it or connect its level. Places with a dashed
              outline have no level yet.
            </p>
          )}
        </div>
      )}
    </main>
  );
}
