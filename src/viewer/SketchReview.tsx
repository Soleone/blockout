import { useEffect, useRef, useState } from "react";
import { saveAreaToDisk } from "@/annotations/api.ts";
import { Button } from "@/components/ui/button";
import type { StoryEvent } from "@/story/types.ts";
import { keepSketch } from "@/workspace/api.ts";
import type { Game } from "@/workspace/types.ts";
import { levelOfVariant } from "@/world/promises.ts";
import { useWorld } from "@/world/useWorld.ts";
import { CompareView } from "./CompareView.tsx";

type Proposal = Extract<StoryEvent, { type: "sketch" }>;
export function SketchReview({
  game,
  previews,
  changes,
  onDiscard,
  onKeep,
  onApply,
}: {
  game: Game;
  previews: Proposal[];
  changes: number;
  onDiscard: (id: string) => void;
  onKeep: (id: string, result: Awaited<ReturnType<typeof keepSketch>>) => void;
  onApply: (id: string, sourceVariantId: string) => void;
}) {
  const [selection, setSelection] = useState<string[]>([]);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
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
  const destination = (p: Proposal) =>
    destinations[p.area.id] ??
    game.levels.find((l) => l.id === p.levelId)?.id ??
    game.levels.find((l) => l.variants.some((v) => v.id === p.source))?.id ??
    "";
  async function save(id: string) {
    const p = previews.find((p) => p.area.id === id)!;
    setSaving(true);
    setError("");
    try {
      const result = await keepSketch(game.id, destination(p) || undefined, p.area);
      setCollapsed(true);
      onKeep(id, result);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setSaving(false);
    }
  }
  async function applyToSource(id: string) {
    const p = previews.find((p) => p.area.id === id)!;
    if (!p.source) return;
    setSaving(true);
    setError("");
    try {
      await saveAreaToDisk(
        { ...p.area, id: p.source },
        { summary: `Applied preview: ${p.area.title}` },
      );
      setCollapsed(true);
      onApply(id, p.source);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setSaving(false);
    }
  }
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
                  <Button size="sm" disabled={saving} onClick={() => void save(id)}>
                    {p.source ? "Keep as variant" : "Keep sketch"}
                  </Button>
                  {p.source ? (
                    <Button
                      size="sm"
                      variant="outline"
                      disabled={saving}
                      onClick={() => void applyToSource(id)}
                    >
                      Apply to source
                    </Button>
                  ) : null}
                  <Button
                    size="sm"
                    variant="ghost"
                    disabled={saving}
                    onClick={() => onDiscard(p.area.id)}
                  >
                    Discard
                  </Button>
                </div>
              );
            }}
          />
          {error && (
            <p role="alert" className="text-destructive">
              {error}
            </p>
          )}
        </>
      )}
    </section>
  );
}
