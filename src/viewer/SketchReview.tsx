import { useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import type { Sketch } from "@/multiplayer/protocol.ts";
import { useMultiplayer } from "@/multiplayer/session.tsx";
import type { keepSketch } from "@/workspace/api.ts";
import type { Game } from "@/workspace/types.ts";
import { levelOfVariant } from "@/world/promises.ts";
import { useWorld } from "@/world/useWorld.ts";
import { CompareView } from "./CompareView.tsx";

type Kept = Awaited<ReturnType<typeof keepSketch>>;

export function SketchReview({
  game,
  previews,
  changes,
  onKeep,
  onApply,
}: {
  game: Game;
  previews: Sketch[];
  changes: number;
  onKeep: (result: Kept) => void;
  onApply: (sourceVariantId: string) => void;
}) {
  const [selection, setSelection] = useState<string[]>([]);
  const [saving, setSaving] = useState(false);
  const [failure, setFailure] = useState<{ id: string; message: string }>();
  const [asked, setAsked] = useState<string[]>([]);
  const { mode, myPermissions, settleSketch, requestKeep } = useMultiplayer();
  const canEdit = mode !== "guest" || myPermissions.canEdit;
  const [destinations, setDestinations] = useState<Record<string, string>>({});
  const [collapsed, setCollapsed] = useState(false);
  const { open } = useWorld(game.id, changes);
  const section = useRef<HTMLElement>(null);
  const latest = previews[0];
  useEffect(() => {
    if (latest && !collapsed) section.current?.scrollIntoView({ block: "nearest" });
  }, [latest, collapsed]);
  if (!latest) return null;
  const variants = previews.map(({ area }) => ({ id: area.id, label: area.title }));
  const sourceLevel = game.levels.find((l) => l.variants.some((v) => v.id === latest.source));
  const source = sourceLevel?.variants.find((v) => v.id === latest.source);
  if (source) variants.unshift({ ...source, label: "Source · " + source.label });
  const chosen = selection.filter((id) => variants.some((v) => v.id === id));
  const selectedIds = chosen.length ? chosen : variants.slice(0, 3).map((v) => v.id);
  const destination = (p: Sketch) =>
    destinations[p.area.id] ??
    game.levels.find((l) => l.id === p.levelId)?.id ??
    game.levels.find((l) => l.variants.some((v) => v.id === p.source))?.id ??
    "";
  async function settle(id: string, change: () => Promise<void>) {
    setSaving(true);
    setFailure(undefined);
    try {
      await change();
    } catch (e) {
      setFailure({ id, message: (e as Error).message });
    } finally {
      setSaving(false);
    }
  }
  const keep = (p: Sketch) =>
    settle(p.area.id, async () => {
      const levelId = destination(p) || undefined;
      const result = await settleSketch<Kept>("sketch_keep", p.area.id, { levelId });
      setCollapsed(true);
      onKeep(result);
    });
  const apply = (p: Sketch, source: string) =>
    settle(p.area.id, async () => {
      await settleSketch("sketch_apply", p.area.id);
      setCollapsed(true);
      onApply(source);
    });
  const discard = (p: Sketch) =>
    settle(p.area.id, async () => {
      await settleSketch("sketch_discard", p.area.id);
    });
  return (
    <section ref={section} className="border-b pb-5">
      <div className="flex items-center justify-between">
        <h2 className="font-heading text-xl font-semibold">Unsaved sketches ({previews.length})</h2>
        <Button size="sm" variant="outline" onClick={() => setCollapsed(!collapsed)}>
          {collapsed ? "Review sketches" : "Collapse"}
        </Button>
      </div>
      {!collapsed && (
        <>
          <p className="text-sm text-muted-foreground">
            Keep a sketch before reloading. Existing variants stay intact.
          </p>
          <CompareView
            player={game.player}
            world={open?.world}
            levelOf={(id) => {
              const p = previews.find(({ area }) => area.id === id);
              return p ? destination(p) : levelOfVariant(game, id);
            }}
            previews={previews.map((p) => p.area)}
            variants={variants}
            selectedIds={selectedIds}
            onToggleId={(id) =>
              setSelection(
                selectedIds.includes(id)
                  ? selectedIds.filter((v) => v !== id)
                  : [...selectedIds, id],
              )
            }
            onFocusVariant={(id) => setSelection([id])}
            actions={(id) => {
              const p = previews.find((p) => p.area.id === id);
              if (!p) return <span className="text-sm text-muted-foreground">Saved version</span>;
              const { source } = p;
              return (
                <div className="flex flex-wrap items-center gap-2 text-sm">
                  <label className="min-w-0">
                    Save to{" "}
                    <select
                      className="max-w-48 rounded border bg-background p-1"
                      disabled={saving}
                      value={destination(p)}
                      onChange={(e) =>
                        setDestinations({ ...destinations, [p.area.id]: e.target.value })
                      }
                    >
                      <option value="">New level</option>
                      {game.levels.map((l) => (
                        <option value={l.id} key={l.id}>
                          {l.title}
                        </option>
                      ))}
                    </select>
                  </label>
                  {canEdit ? (
                    <>
                      <Button size="sm" disabled={saving} onClick={() => void keep(p)}>
                        {source ? "Keep as variant" : "Keep sketch"}
                      </Button>
                      {source ? (
                        <Button
                          size="sm"
                          variant="outline"
                          disabled={saving}
                          onClick={() => void apply(p, source)}
                        >
                          Apply to source
                        </Button>
                      ) : null}
                      <Button
                        size="sm"
                        variant="ghost"
                        disabled={saving}
                        onClick={() => void discard(p)}
                      >
                        Discard
                      </Button>
                    </>
                  ) : (
                    <Button
                      size="sm"
                      disabled={asked.includes(id)}
                      onClick={() => {
                        requestKeep(p, destination(p) || undefined);
                        setAsked([...asked, id]);
                      }}
                    >
                      {asked.includes(id) ? "Asked the host" : "Ask host to keep"}
                    </Button>
                  )}
                  {failure?.id === id ? (
                    <p role="alert" className="w-full text-destructive">
                      {failure.message}
                    </p>
                  ) : null}
                </div>
              );
            }}
          />
        </>
      )}
    </section>
  );
}
