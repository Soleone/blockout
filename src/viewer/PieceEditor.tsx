import { useEffect, useEffectEvent, useLayoutEffect, useMemo, useRef, useState } from "react";
import { Minus, Plus, Redo2, Undo2 } from "lucide-react";
import type { NoteCamera } from "@/annotations/types.ts";
import { stairMeasurements } from "@/area/expand.ts";
import { checkArea } from "@/area/checks.ts";
import { rules } from "@/area/wiring.ts";
import type { LinkPromise } from "@/area/promises.ts";
import type { Area, Bounds, Piece, Vec3 } from "@/area/types.ts";
import { ConnectionsEditor } from "./ConnectionsPanel.tsx";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useMultiplayer } from "@/multiplayer/session.tsx";
import { keepSketch } from "@/workspace/api.ts";
import { gamePlayer, type Game } from "@/workspace/types.ts";
import {
  dimensions,
  fitStairs,
  movePiece,
  parseMetres,
  placePiece,
  presets,
  turnPiece,
} from "./pieceEdits.ts";
import { createAreaViewer, type AreaViewer } from "./scene.ts";
import { LightToggle } from "./ViewerControls.tsx";

type Placement = (typeof presets)[number] | "landing";

function readDraft(key: string, source: Area) {
  try {
    const draft = JSON.parse(sessionStorage.getItem(key) ?? "null");
    if (draft?.base === JSON.stringify(source)) {
      if (draft.area && Array.isArray(draft.area.pieces))
        return draft as { area: Area; title: string };
      if (Array.isArray(draft.pieces))
        return { area: { ...source, pieces: draft.pieces as Piece[] }, title: String(draft.title) };
    }
  } catch {
    // Storage may be disabled.
  }
}

function DimensionValue({
  label,
  metres,
  onCommit,
}: {
  label: string;
  metres: number;
  onCommit: (next: number) => void;
}) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState("");
  const inputRef = useRef<HTMLInputElement>(null);
  const cancelledRef = useRef(false);

  useEffect(() => {
    if (!editing) return;
    inputRef.current?.focus();
    inputRef.current?.select();
  }, [editing]);

  function commit() {
    if (cancelledRef.current) {
      cancelledRef.current = false;
      return;
    }
    setEditing(false);
    const next = parseMetres(draft);
    if (next !== null && next !== metres) onCommit(next);
  }

  if (editing) {
    return (
      <input
        ref={inputRef}
        type="text"
        inputMode="decimal"
        aria-label={label + " in metres"}
        value={draft}
        className="h-7 w-16 rounded-md border border-ring bg-background px-1.5 text-center text-sm tabular-nums text-foreground outline-none ring-2 ring-ring/30"
        onChange={(e) => setDraft(e.target.value)}
        onBlur={commit}
        onKeyDown={(e) => {
          if (e.key === "Escape") {
            e.preventDefault();
            cancelledRef.current = true;
            setEditing(false);
          } else if (e.key === "Enter") {
            e.preventDefault();
            e.currentTarget.blur();
          }
        }}
      />
    );
  }

  return (
    <button
      type="button"
      aria-label={"Edit " + label}
      title="Click to enter value"
      className="h-7 min-w-16 rounded-md px-1.5 text-center tabular-nums transition-colors hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring"
      onClick={() => {
        cancelledRef.current = false;
        setDraft(String(metres));
        setEditing(true);
      }}
    >
      {metres} m
    </button>
  );
}

export function PieceEditor({
  source,
  game,
  levelId,
  promises,
  onClose,
  onSave,
}: {
  source: Area;
  game: Game;
  levelId: string;
  promises?: LinkPromise[];
  onClose: () => void;
  onSave: (games: Game[], variantId: string) => void;
}) {
  const { mode: mpMode, sendMutation } = useMultiplayer();
  const draftKey = JSON.stringify(["piece-editor", game.id, levelId, source.id]);
  const [draft] = useState(() => readDraft(draftKey, source));
  const [history, setHistory] = useState(() => (draft ? [source, draft.area] : [source]));
  const [index, setIndex] = useState(draft ? 1 : 0);
  const [storageFailed, setStorageFailed] = useState(false);
  const area = history[index];
  const pieces = area.pieces;
  const [selected, setSelected] = useState("");
  const piece = pieces.find((p) => p.id === selected);
  const steps = piece?.type === "stairs" && stairMeasurements(piece);
  const turned = piece && turnPiece(piece);
  const [placing, setPlacing] = useState<Placement>();
  const [hint, setHint] = useState("");
  const [step, setStep] = useState(0.5);
  const [lit, setLit] = useState(true);
  const [title, setTitle] = useState(draft?.title ?? "Layout edit");
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  const [original, setOriginal] = useState(false);
  const [confirmExit, setConfirmExit] = useState(false);
  const stage = useRef<HTMLDivElement>(null);
  const viewer = useRef<AreaViewer | null>(null);
  const canvas = useRef<HTMLCanvasElement | null>(null);
  const pose = useRef<NoteCamera | null>(null);
  const displayed = original ? source : area;
  const failed = useMemo(
    () => checkArea(area, gamePlayer(game.player), promises).checks.filter((c) => !c.ok),
    [area, game.player, promises],
  );

  function clearDraft() {
    try {
      sessionStorage.removeItem(draftKey);
    } catch {
      // Editing also works without storage.
    }
  }
  function remember(next: Area, name = title) {
    if (next === source) return clearDraft();
    try {
      sessionStorage.setItem(
        draftKey,
        JSON.stringify({ base: JSON.stringify(source), area: next, title: name }),
      );
      setStorageFailed(false);
    } catch {
      clearDraft();
      setStorageFailed(true);
    }
  }

  function commitArea(next: Area, id = selected) {
    remember(next);
    setHistory([...history.slice(0, index + 1), next]);
    setIndex(index + 1);
    setSelected(id);
    setPlacing(undefined);
    setError("");
    setConfirmExit(false);
  }
  function commit(next: Piece[], id: string) {
    commitArea({ ...area, pieces: next }, id);
  }
  function replace(next: Piece) {
    commit(
      pieces.map((p) => (p.id === next.id ? next : p)),
      next.id,
    );
  }
  const pick = useEffectEvent((id: string | undefined, point: Vec3, bounds?: Bounds) => {
    if (original || saving) return;
    if (placing === "landing") {
      if (piece?.type !== "stairs") return;
      if (!bounds || id === selected)
        return setHint("Choose another solid surface for the landing.");
      const fitted = fitStairs(piece, bounds);
      if (typeof fitted === "string") return setHint(fitted);
      replace(fitted);
      return;
    }
    if (placing) {
      const next = placePiece(area, placing, point, step);
      commit([...pieces, next], next.id);
      return;
    }
    const owner = pieces.find(
      (p) =>
        p.id === id ||
        ((p.type === "wall" || p.type === "tower") && p.openings?.some((o) => o.id === id)),
    );
    setSelected(owner?.id ?? "");
  });

  useLayoutEffect(() => {
    canvas.current ??= document.createElement("canvas");
    const v = createAreaViewer(stage.current!, displayed, {
      canvas: canvas.current,
      onPiece: pick,
      eyeHeight: game.player?.eyeHeight,
    });
    viewer.current = v;
    v.setHidePins(true);
    v.setSecrets(false);
    if (pose.current) v.applyCamera(pose.current);
    return () => {
      pose.current = v.getCurrentCamera();
      v.dispose();
      viewer.current = null;
    };
  }, [displayed, game.player?.eyeHeight]);
  useLayoutEffect(() => {
    viewer.current?.setLit(lit);
  }, [lit, displayed, game.player?.eyeHeight]);
  useLayoutEffect(() => {
    viewer.current?.highlight(
      original || (placing && placing !== "landing") ? undefined : selected,
    );
  }, [selected, displayed, original, placing, game.player?.eyeHeight]);
  function undo(delta: number) {
    const next = Math.max(0, Math.min(index + delta, history.length - 1));
    remember(history[next]);
    setIndex(next);
    setConfirmExit(false);
    setPlacing(undefined);
    setOriginal(false);
    setError("");
  }
  const key = useEffectEvent((e: KeyboardEvent) => {
    if (
      saving ||
      e.target instanceof HTMLInputElement ||
      e.target instanceof HTMLTextAreaElement ||
      (e.target instanceof HTMLElement && e.target.isContentEditable)
    )
      return;
    if (e.key === "Escape") {
      setPlacing(undefined);
      setOriginal(false);
      return;
    }
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "z") {
      e.preventDefault();
      undo(e.shiftKey ? 1 : -1);
    }
  });
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => key(e);
    const guard = (e: BeforeUnloadEvent) => {
      if (index > 0) e.preventDefault();
    };
    window.addEventListener("keydown", onKey);
    window.addEventListener("beforeunload", guard);
    return () => {
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("beforeunload", guard);
    };
  }, [index]);
  async function save() {
    if (!index || saving || !title.trim()) return;
    setSaving(true);
    try {
      const nextArea = { ...area, title: title.trim() };
      const result =
        mpMode === "guest"
          ? await (async () => {
              const { id: _id, ...sketch } = nextArea;
              return sendMutation<{ games: Game[]; levelId: string; variantId: string }>(
                "level_keep",
                source.id,
                { gameId: game.id, levelId, sketch },
              );
            })()
          : await keepSketch(game.id, levelId, nextArea);
      clearDraft();
      onSave(result.games, result.variantId);
    } catch (e) {
      setError((e as Error).message);
      setSaving(false);
    }
  }
  function nudge(delta: Vec3) {
    if (piece) replace(movePiece(piece, delta));
  }
  const referenced =
    piece &&
    (area.interactives.some(
      (i) =>
        rules.actions(i).some((a) => a.target === piece.id) ||
        i.needs?.some((need) => need.target === piece.id),
    ) ||
      area.stops.some((s) =>
        s.sees?.some(
          (t) =>
            t.target === piece.id ||
            ((piece.type === "wall" || piece.type === "tower") &&
              piece.openings?.some((o) => o.id && o.id === t.target)),
        ),
      ));
  return (
    <section className="space-y-4">
      <header className="flex flex-wrap items-center gap-2">
        <h1 className="mr-auto font-heading text-xl font-semibold">Edit pieces · {source.title}</h1>
        <Button variant="outline" size="sm" disabled={!index || saving} onClick={() => undo(-1)}>
          <Undo2 />
          Undo
        </Button>
        <Button
          variant="outline"
          size="sm"
          disabled={index === history.length - 1 || saving}
          onClick={() => undo(1)}
        >
          <Redo2 />
          Redo
        </Button>
        <Button
          variant="outline"
          size="sm"
          disabled={!index || saving}
          aria-pressed={original}
          onClick={() => setOriginal(!original)}
        >
          {original ? "Back to edits" : "Show original"}
        </Button>
        <Button
          variant="ghost"
          size="sm"
          disabled={saving}
          onClick={() => (index ? setConfirmExit(true) : onClose())}
        >
          Close
        </Button>
      </header>
      {storageFailed && index > 0 && (
        <p role="alert">Draft recovery is unavailable. Save before leaving this page.</p>
      )}
      {draft && history[1] === draft.area && index === 1 && (
        <p role="status" className="text-sm">
          Recovered edits from this tab. Undo returns to the saved sketch.
        </p>
      )}
      {confirmExit && (
        <div role="alert" className="flex flex-wrap items-center gap-2 rounded border p-2 text-sm">
          Discard your unsaved edits?
          <Button
            size="sm"
            variant="destructive"
            disabled={saving}
            onClick={() => {
              clearDraft();
              onClose();
            }}
          >
            Discard edits
          </Button>
          <Button size="sm" variant="outline" onClick={() => setConfirmExit(false)}>
            Keep editing
          </Button>
        </div>
      )}
      <div className="grid items-start gap-4 lg:grid-cols-[minmax(0,1fr)_320px]">
        <div className="space-y-2 lg:sticky lg:top-16">
          <div className="flex flex-wrap gap-1">
            <Button
              size="sm"
              variant={!placing ? "default" : "outline"}
              onClick={() => setPlacing(undefined)}
            >
              Select
            </Button>
            {presets.map((kind) => (
              <Button
                key={kind}
                size="sm"
                disabled={original || saving}
                variant={placing === kind ? "default" : "outline"}
                onClick={() => setPlacing(placing === kind ? undefined : kind)}
              >
                <Plus />
                {kind}
              </Button>
            ))}
          </div>
          <p role="status" className="text-sm text-muted-foreground">
            {original
              ? "Original · preview only"
              : placing === "landing"
                ? hint ||
                  "Click the destination platform to fit the stairs to its nearest edge. Esc cancels."
                : placing
                  ? `Click a surface to place a ${placing.toLowerCase()} on the ${step} m grid. Esc cancels.`
                  : "Click a piece or choose it from the list. Drag to orbit, right-drag to pan."}
          </p>
          <div
            ref={stage}
            className="ld-stage h-[51vh] min-h-72 rounded-md border lg:h-[62vh]"
            aria-label="Editable level sketch"
          />
          <div className="flex flex-wrap items-center gap-2">
            <Button
              size="sm"
              variant="outline"
              onClick={() => viewer.current?.setOrbit({ yaw: 0, pitch: 1.54 })}
            >
              North up
            </Button>
            <Button size="sm" variant="outline" onClick={() => viewer.current?.resetOrbit()}>
              Reset view
            </Button>
            <LightToggle on={lit} onToggle={() => setLit(!lit)} />
            <span className="ml-auto text-sm">
              {index} unsaved {index === 1 ? "edit" : "edits"}
            </span>
          </div>
        </div>
        <aside className="min-w-0 space-y-4">
          <fieldset disabled={original || saving}>
            <ConnectionsEditor
              area={area}
              change={commitArea}
              linkedProject={game.unrealProject}
              focus={(id) => viewer.current?.focusExit(id)}
            />
          </fieldset>
          <fieldset disabled={original || saving} className="min-w-0 space-y-3 disabled:opacity-60">
            <label className="block text-sm font-medium">
              Selected piece
              <select
                className="mt-1 h-9 w-full rounded-md border bg-background px-2"
                value={piece?.id ?? ""}
                onChange={(e) => {
                  setSelected(e.target.value);
                  setPlacing(undefined);
                }}
              >
                <option value="">Choose a piece…</option>
                {pieces.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.id} · {p.type}
                  </option>
                ))}
              </select>
            </label>
            <div className="flex items-center gap-1">
              <span className="mr-auto text-sm">Step</span>
              {[0.1, 0.5, 1, 2].map((n) => (
                <Button
                  key={n}
                  size="sm"
                  aria-pressed={step === n}
                  variant={step === n ? "default" : "outline"}
                  onClick={() => setStep(n)}
                >
                  {n} m
                </Button>
              ))}
            </div>
            {piece && (
              <>
                <div className="grid grid-cols-3 gap-1">
                  {(
                    [
                      ["West", [-step, 0, 0]],
                      ["North", [0, 0, -step]],
                      ["East", [step, 0, 0]],
                      ["Lower", [0, -step, 0]],
                      ["South", [0, 0, step]],
                      ["Raise", [0, step, 0]],
                    ] as [string, Vec3][]
                  ).map(([label, d]) => (
                    <Button key={label} variant="outline" size="sm" onClick={() => nudge(d)}>
                      {label}
                    </Button>
                  ))}
                </div>
                {piece.type === "stairs" && (
                  <Button
                    size="sm"
                    className="mr-1"
                    variant={placing === "landing" ? "default" : "outline"}
                    onClick={() => {
                      setHint("");
                      setPlacing(placing === "landing" ? undefined : "landing");
                    }}
                  >
                    Fit to landing
                  </Button>
                )}
                {turned && (
                  <Button size="sm" variant="outline" onClick={() => replace(turned)}>
                    Turn 90° clockwise
                  </Button>
                )}
                {steps && (
                  <p className="text-sm text-muted-foreground">
                    {steps.n} {steps.n === 1 ? "step" : "steps"} · {steps.rise.toFixed(2)} m rise ·{" "}
                    {steps.tread.toFixed(2)} m tread
                    {steps.rise > steps.tread && (
                      <strong className="block text-foreground">
                        Steeper than 45°. Extend the start for a gentler climb.
                      </strong>
                    )}
                  </p>
                )}
                {dimensions(piece).map((d) => (
                  <div key={d.label} className="flex items-center gap-2 text-sm">
                    <span className="mr-auto">{d.label}</span>
                    <Button
                      size="icon-sm"
                      variant="outline"
                      aria-label={"Decrease " + d.label}
                      disabled={!d.change(-step)}
                      onClick={() => replace(d.change(-step)!)}
                    >
                      <Minus />
                    </Button>
                    <DimensionValue
                      key={`${piece.id}:${d.label}`}
                      label={d.label}
                      metres={d.metres}
                      onCommit={(next) => {
                        const updated = d.change(next - d.metres);
                        if (updated) replace(updated);
                      }}
                    />
                    <Button
                      size="icon-sm"
                      variant="outline"
                      aria-label={"Increase " + d.label}
                      onClick={() => replace(d.change(step)!)}
                    >
                      <Plus />
                    </Button>
                  </div>
                ))}
                <Button
                  size="sm"
                  variant="outline"
                  disabled={!!referenced || pieces.length === 1}
                  onClick={() =>
                    commit(
                      pieces.filter((p) => p.id !== piece.id),
                      "",
                    )
                  }
                >
                  Remove piece
                </Button>
                {referenced && (
                  <p className="text-xs text-muted-foreground">
                    A sightline or interaction depends on this piece.
                  </p>
                )}
              </>
            )}
          </fieldset>
          <div className="space-y-1 border-t pt-3 text-sm" aria-live="polite">
            <strong>
              {failed.length
                ? `${failed.length} ${failed.length === 1 ? "check" : "checks"} failed`
                : "All geometry checks pass"}
            </strong>
            {failed.map((c) => (
              <p className="text-destructive" key={c.id}>
                {c.label} · {c.detail}
              </p>
            ))}
            <p className="text-xs text-muted-foreground">
              Routes, stops and neighboring pieces stay in place. Check their fit before saving.
            </p>
          </div>
          <div className="space-y-2 border-t pt-3">
            <Input
              disabled={saving}
              aria-label="Variant name"
              value={title}
              onChange={(e) => {
                setTitle(e.target.value);
                remember(area, e.target.value);
              }}
            />
            <Button
              className="w-full"
              disabled={!index || saving || !title.trim() || original}
              onClick={() => void save()}
            >
              Save as new variant
            </Button>
            {error && (
              <p role="alert" className="text-sm text-destructive">
                {error}
              </p>
            )}
          </div>
        </aside>
      </div>
    </section>
  );
}
