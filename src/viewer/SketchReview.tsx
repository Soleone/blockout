import { useState } from "react";
import { Button } from "@/components/ui/button";
import type { StoryEvent } from "@/story/types.ts";
import { keepSketch } from "@/workspace/api.ts";
import type { Game } from "@/workspace/types.ts";
import { CompareView } from "./CompareView.tsx";

type Proposal = Extract<StoryEvent, { type: "sketch" }>;
export function SketchReview({
  game,
  previews,
  onDiscard,
  onKeep,
}: {
  game: Game;
  previews: Proposal[];
  onDiscard: (id: string) => void;
  onKeep: (id: string, result: Awaited<ReturnType<typeof keepSketch>>) => void;
}) {
  const [selection, setSelection] = useState<string[]>([]);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [destinations, setDestinations] = useState<Record<string, string>>({});
  if (!previews.length) return null;
  const variants = previews.map(({ area }) => ({ id: area.id, label: area.title }));
  const chosen = selection.filter((id) => variants.some((v) => v.id === id));
  const selectedIds = chosen.length ? chosen : variants.slice(0, 3).map((v) => v.id);
  const destination = (p: Proposal) =>
    destinations[p.area.id] ?? game.levels.find((l) => l.id === p.levelId)?.id ?? "";
  async function save(id: string) {
    const p = previews.find((p) => p.area.id === id)!;
    setSaving(true);
    setError("");
    try {
      const result = await keepSketch(game.id, destination(p) || undefined, p.area);
      onKeep(id, result);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setSaving(false);
    }
  }
  return (
    <section className="border-b pb-5">
      <h2 className="font-heading text-xl font-semibold">Unsaved sketches</h2>
      <p className="text-sm text-muted-foreground">
        Keep a sketch before reloading. Existing variants stay intact.
      </p>
      <CompareView
        previews={previews.map((p) => p.area)}
        saving={saving}
        variants={variants}
        selectedIds={selectedIds}
        onToggleId={(id) =>
          setSelection(
            selectedIds.includes(id) ? selectedIds.filter((v) => v !== id) : [...selectedIds, id],
          )
        }
        onFocusVariant={(id) => setSelection([id])}
        onPickVariant={(id) => void save(id)}
      />
      {previews
        .filter((p) => selectedIds.includes(p.area.id))
        .map((p) => (
          <div key={p.area.id} className="flex flex-wrap items-center gap-2 py-1 text-sm">
            <label>
              Keep {p.area.title} in{" "}
              <select
                className="rounded border bg-background p-1"
                disabled={saving}
                value={destination(p)}
                onChange={(e) => setDestinations({ ...destinations, [p.area.id]: e.target.value })}
              >
                <option value="">New level</option>
                {game.levels.map((l) => (
                  <option value={l.id} key={l.id}>
                    {l.title}
                  </option>
                ))}
              </select>
            </label>
            <Button
              size="sm"
              variant="ghost"
              disabled={saving}
              onClick={() => onDiscard(p.area.id)}
            >
              Discard
            </Button>
          </div>
        ))}
      {error && (
        <p role="alert" className="text-destructive">
          {error}
        </p>
      )}
    </section>
  );
}
