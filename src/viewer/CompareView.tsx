import { AlertTriangle, CheckCircle2, GitFork, Lock, Maximize2 } from "lucide-react";
import { useEffect, useEffectEvent, useMemo, useRef, useState } from "react";
import { loadNotes } from "@/annotations/api.ts";
import type { AreaNote } from "@/annotations/types.ts";
import { compareReviews, snapshot, type Snapshot } from "@/area/regression.ts";
import type { Area, Vec3 } from "@/area/types.ts";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { ButtonGroup } from "@/components/ui/button-group";
import { useHotkey } from "@/hotkeys/HotkeysProvider.tsx";
import { HotkeyTooltip } from "@/hotkeys/HotkeyTooltip.tsx";
import { useMultiplayer } from "@/multiplayer/session.tsx";
import { loadAreaById } from "@/viewer/catalog.ts";
import { createAreaViewer, type AreaViewer, type ViewerState } from "@/viewer/scene.ts";
import { CameraModeToggle, LightToggle, SecretsToggle } from "@/viewer/ViewerControls.tsx";
import { promisesFor } from "@/world/promises.ts";
import type { World } from "@/world/types.ts";
import { gamePlayer, type Game, type LevelVariant } from "@/workspace/types.ts";

interface SharedViewControls {
  mode: "above" | "walk";
  lit: boolean;
  secrets: boolean;
  progress: number;
  progressRev: number;
  stop?: { id: string; name: string; target?: string | Vec3 };
  note?: AreaNote;
}

interface CompareCardProps {
  baseline?: Snapshot;
  publish?: (snapshot: Snapshot) => void;
  player?: Game["player"];
  world?: World;
  levelId?: string;
  preview?: Area;
  actions?: React.ReactNode;
  variant: LevelVariant;
  picked: boolean;
  shared: SharedViewControls;
  onNote: (note: AreaNote) => void;
  onStop: (stop: NonNullable<SharedViewControls["stop"]>) => void;
  onFocusVariant: (variantId: string) => void;
  onPickVariant?: (variantId: string) => void;
}

function CompareCard({
  baseline,
  publish,
  player,
  world,
  levelId,
  preview,
  actions,
  variant,
  picked,
  shared,
  onStop,
  onNote,
  onFocusVariant,
  onPickVariant,
}: CompareCardProps) {
  const [loadedArea, setArea] = useState<Area | null>(null);
  const area = preview ?? loadedArea;
  const [openNotes, setOpenNotes] = useState<AreaNote[]>([]);
  const [viewerState, setViewerState] = useState<ViewerState>({
    mode: shared.mode,
    lit: shared.lit,
    secrets: shared.secrets,
    playing: false,
    onFoot: false,
    selectedStop: 0,
    progress: shared.progress,
  });

  const syncStop = useEffectEvent(onStop);
  const stageRef = useRef<HTMLDivElement | null>(null);
  const viewerRef = useRef<AreaViewer | null>(null);
  const { mode: mpMode, fetchRemoteResource, syncVersion } = useMultiplayer();

  useEffect(() => {
    if (preview) return;
    let cancelled = false;
    const loadPair =
      mpMode === "guest"
        ? Promise.all([
            fetchRemoteResource<Area>("area", variant.id).catch(() => loadAreaById(variant.id)),
            fetchRemoteResource<{ areaId: string; notes: AreaNote[] }>("notes", variant.id)
              .then((notesFile) => ({ notesFile }))
              .catch(() => ({ notesFile: { areaId: variant.id, notes: [] as AreaNote[] } })),
          ])
        : Promise.all([loadAreaById(variant.id), loadNotes(variant.id)]);
    void loadPair.then(([loaded, notesResult]) => {
      if (cancelled) return;
      setArea(loaded);
      setOpenNotes(notesResult.notesFile.notes.filter((n) => n.status !== "done"));
    });
    return () => {
      cancelled = true;
    };
  }, [variant.id, preview, mpMode, fetchRemoteResource, syncVersion]);

  const current = useMemo(
    () => (area ? snapshot(area, gamePlayer(player), world && promisesFor(world, levelId)) : null),
    [area, player, world, levelId],
  );
  const report = current?.report;
  useEffect(() => {
    if (current && publish) publish(current);
  }, [current, publish]);
  const changes = useMemo(
    () => (baseline && current ? compareReviews(baseline, current) : []),
    [baseline, current],
  );

  useEffect(() => {
    const el = stageRef.current;
    if (!el || !area) return;
    const viewer = createAreaViewer(el, area, {
      eyeHeight: player?.eyeHeight,
      onStop: (stop) => syncStop({ id: stop.id, name: stop.name }),
      onStateChange: (next) => setViewerState(next),
    });

    viewerRef.current = viewer;
    return () => {
      viewer.dispose();
      viewerRef.current = null;
    };
  }, [area, player?.eyeHeight]);

  useEffect(() => {
    viewerRef.current?.setMode(shared.mode);
  }, [area, shared.mode]);

  useEffect(() => {
    viewerRef.current?.setLit(shared.lit);
  }, [area, shared.lit]);

  useEffect(() => {
    viewerRef.current?.setSecrets(shared.secrets);
  }, [area, shared.secrets]);

  useEffect(() => {
    if (shared.note) {
      viewerRef.current?.applyCamera(shared.note.camera);
      return;
    }
    if (shared.mode !== "walk") return;
    if (shared.stop && current) {
      const { id, target } = shared.stop;
      const look =
        typeof target === "string"
          ? current.review.landmarks.find((l) => l.id === target)?.look
          : target;
      viewerRef.current?.selectStop(
        current.area.stops.findIndex((s) => s.id === id),
        look,
      );
    } else if (shared.progressRev) viewerRef.current?.setProgress(shared.progress);
  }, [current, shared.mode, shared.note, shared.stop, shared.progress, shared.progressRev]);

  if (!area || !report) {
    return (
      <div className="flex h-[520px] items-center justify-center rounded-md border border-border bg-card text-sm text-muted-foreground">
        Loading {variant.label}...
      </div>
    );
  }

  const failedChecks = report.checks.filter((c) => !c.ok);
  const pacingCheck = report.checks.find((c) => c.category === "pacing");
  const activeStop = area.stops[viewerState.selectedStop];
  const missing =
    shared.mode === "walk" && shared.stop && !area.stops.some((s) => s.id === shared.stop?.id);

  return (
    <article className="flex flex-col gap-3 rounded-md border border-border bg-card p-3">
      <div className="flex items-start justify-between gap-2">
        <button
          type="button"
          className="min-w-0 flex-1 text-left group outline-none focus-visible:ring-2 focus-visible:ring-ring rounded"
          onClick={() => onFocusVariant(variant.id)}
        >
          <div className="flex items-center gap-2">
            {picked ? (
              <Lock className="size-4 shrink-0 text-primary" />
            ) : (
              <GitFork className="size-4 shrink-0 text-muted-foreground" />
            )}
            <h2 className="truncate font-heading text-lg font-semibold group-hover:text-primary">
              {variant.label}
            </h2>
            {picked ? <Badge variant="secondary">Locked</Badge> : null}
          </div>
          <p className="mt-0.5 line-clamp-2 text-xs text-muted-foreground">{area.brief}</p>
        </button>
        <div className="flex shrink-0 items-center gap-1.5">
          {!picked && onPickVariant ? (
            <Button variant="outline" size="sm" onClick={() => onPickVariant(variant.id)}>
              <Lock data-icon="inline-start" /> Lock in
            </Button>
          ) : null}
          <HotkeyTooltip label={`Inspect ${variant.label} full screen`}>
            <Button
              variant="ghost"
              size="icon-sm"
              aria-label={`Inspect ${variant.label} full screen`}
              onClick={() => onFocusVariant(variant.id)}
            >
              <Maximize2 className="size-4" />
            </Button>
          </HotkeyTooltip>
        </div>
      </div>

      {actions}
      {missing && (
        <p role="status" className="text-sm text-muted-foreground">
          No matching stop for “{shared.stop?.name}”. Showing the previous position.
        </p>
      )}
      <div
        ref={stageRef}
        className="ld-stage h-[clamp(340px,48vh,640px)] w-full rounded border border-border"
        aria-label={`3D sketch of ${variant.label}`}
      />

      <div className="flex flex-wrap items-center gap-1.5 text-xs">
        {failedChecks.length === 0 ? (
          <span className="inline-flex items-center gap-1 font-medium text-foreground">
            <CheckCircle2 className="size-3.5 text-primary" />
            All {report.checks.length} checks pass
          </span>
        ) : (
          <span className="inline-flex items-center gap-1 font-medium text-destructive">
            <AlertTriangle className="size-3.5" />
            {failedChecks.length} failed
          </span>
        )}
        {report.profile && (
          <span className="text-muted-foreground" title={pacingCheck?.detail}>
            · {report.profile.walkSeconds.toFixed(1)} s on foot ·{" "}
            {report.profile.heightSpan.toFixed(1)} m vertical span
            {report.profile.longest &&
              ` · ${report.profile.longest.seconds.toFixed(1)} s longest walk`}
          </span>
        )}
        <span className="text-muted-foreground">
          · {area.stops.length} stops · {area.interactives.length} interactives
        </span>
      </div>
      {publish && <p className="text-xs font-medium">Baseline for comparison</p>}
      {baseline && (
        <details className="rounded border border-border p-2 text-xs">
          <summary className="cursor-pointer font-medium">
            {changes.length === 0
              ? "No tracked changes"
              : `${changes.filter((c) => c.kind === "regression").length} new failures · ${changes.filter((c) => c.kind === "improvement").length} fixed · ${changes.length} total changes`}
          </summary>
          <p className="my-2 text-muted-foreground">
            Matched by ID. Coverage changes may be intentional in alternative layouts.
          </p>
          {changes.map((change, i) => (
            <div className="border-t py-1.5" key={i}>
              <span className={change.kind === "regression" ? "text-destructive" : "font-medium"}>
                {change.kind}
              </span>{" "}
              · {change.detail}{" "}
              {change.stopId && (
                <button
                  className="underline"
                  onClick={() => {
                    onStop({
                      id: change.stopId!,
                      target: change.target,
                      name: area.stops.find((s) => s.id === change.stopId)?.name ?? change.stopId!,
                    });
                    stageRef.current?.scrollIntoView({ block: "center" });
                  }}
                >
                  Visit ↗
                </button>
              )}
            </div>
          ))}
        </details>
      )}
      {openNotes.length > 0 && (
        <div className="space-y-1">
          <p className="text-xs text-muted-foreground">Compare from a note’s camera</p>
          {openNotes.map((note) => (
            <button
              type="button"
              className="block w-full truncate rounded border px-2 py-1.5 text-left text-sm hover:bg-muted"
              key={note.id}
              title={note.text}
              onClick={() => onNote({ ...note })}
            >
              {note.text}
            </button>
          ))}
        </div>
      )}

      {failedChecks.length > 0 ? (
        <ul className="space-y-0.5 text-xs text-destructive">
          {failedChecks.slice(0, 3).map((c) => (
            <li key={c.id}>
              {c.label}: {c.detail}
            </li>
          ))}
        </ul>
      ) : null}

      <div className="space-y-1.5 border-t border-border pt-2">
        <div className="flex flex-wrap gap-1">
          {area.stops.map((stop, idx) => {
            const active = idx === viewerState.selectedStop;
            return (
              <Button
                key={stop.id}
                variant={active ? "default" : "outline"}
                size="xs"
                title="Show this stop in all variants that share its ID"
                onClick={() => onStop({ id: stop.id, name: stop.name })}
              >
                {idx + 1}. {stop.name}
              </Button>
            );
          })}
        </div>
        {!shared.note && activeStop ? (
          <p className="text-xs text-muted-foreground">{activeStop.text}</p>
        ) : null}
      </div>
    </article>
  );
}

interface CompareViewProps {
  world?: World;
  /** The level group a variant belongs to, so it is held to that place on the map. */
  levelOf: (variantId: string) => string | undefined;
  player?: Game["player"];
  previews?: Area[];
  actions?: (id: string) => React.ReactNode;
  variants: LevelVariant[];
  pickedId?: string;
  selectedIds: string[];
  onToggleId: (id: string) => void;
  onFocusVariant: (variantId: string) => void;
  onPickVariant?: (variantId: string) => void;
}

const MAX_COMPARE = 3;

export function CompareView({
  player,
  world,
  levelOf,
  previews,
  actions,
  variants,
  pickedId,
  selectedIds,
  onToggleId,
  onFocusVariant,
  onPickVariant,
}: CompareViewProps) {
  const [shared, setShared] = useState<SharedViewControls>({
    mode: "above",
    lit: true,
    secrets: true,
    progress: 0,
    progressRev: 0,
  });

  useHotkey({
    id: "compare.mode",
    shortcut: "v",
    label: "Toggle From above / Walk it",
    group: "3D Viewer",
    handler: () =>
      setShared((s) =>
        s.mode === "above"
          ? {
              ...s,
              note: undefined,
              progressRev: s.note ? s.progressRev + 1 : s.progressRev,
              mode: "walk",
            }
          : { ...s, note: undefined, mode: "above" },
      ),
  });

  useHotkey({
    id: "compare.light",
    shortcut: "l",
    label: "Toggle light",
    group: "3D Viewer",
    handler: () => setShared((s) => ({ ...s, lit: !s.lit })),
  });

  useHotkey({
    id: "compare.secrets",
    shortcut: "h",
    label: "Toggle secrets",
    group: "3D Viewer",
    handler: () => setShared((s) => ({ ...s, secrets: !s.secrets })),
  });

  const selectedVariants = selectedIds
    .map((id) => variants.find((v) => v.id === id))
    .filter((v): v is LevelVariant => v !== undefined);

  const [chosen, setChosen] = useState<string>();
  const [baseline, setBaseline] = useState<Snapshot>();
  const baseId = [chosen, pickedId, selectedVariants[0]?.id].find(
    (id) => id && selectedIds.includes(id),
  );
  const comparing = selectedVariants.length > 1;
  const gridClass =
    selectedVariants.length === 1
      ? "grid grid-cols-1"
      : selectedVariants.length <= 2
        ? "grid grid-cols-1 gap-4 lg:grid-cols-2"
        : "grid grid-cols-1 gap-4 lg:grid-cols-2 xl:grid-cols-3";

  return (
    <section className="mt-4 flex flex-col gap-4 pb-8">
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-md border border-border bg-card p-3">
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="mr-1 text-xs font-medium text-muted-foreground">
            Compare ({selectedVariants.length}/{MAX_COMPARE}):
          </span>
          {variants.map((item) => {
            const active = selectedIds.includes(item.id);
            const disabled = !active && selectedIds.length >= MAX_COMPARE;
            return (
              <Button
                key={item.id}
                variant={active ? "default" : "outline"}
                size="sm"
                disabled={disabled}
                aria-pressed={active}
                onClick={() => onToggleId(item.id)}
              >
                {item.id === pickedId ? (
                  <CheckCircle2 data-icon="inline-start" />
                ) : (
                  <GitFork data-icon="inline-start" />
                )}
                {item.label}
              </Button>
            );
          })}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <CameraModeToggle
            mode={shared.mode}
            scopeSuffix=" (all variants)"
            tooltipSide="bottom"
            onChange={(mode) =>
              setShared((s) => ({
                ...s,
                note: undefined,
                progressRev: mode === "walk" && s.note ? s.progressRev + 1 : s.progressRev,
                mode,
              }))
            }
          />
          <input
            type="range"
            min={0}
            max={1000}
            value={Math.round(shared.progress * 1000)}
            aria-label="Sync route position across compared variants"
            className="h-8 w-36 accent-primary"
            onChange={(e) =>
              setShared((s) => ({
                ...s,
                mode: "walk",
                note: undefined,
                stop: undefined,
                progress: Number(e.target.value) / 1000,
                progressRev: s.progressRev + 1,
              }))
            }
          />
          <ButtonGroup aria-label="View">
            <LightToggle
              on={shared.lit}
              scopeSuffix=" (all variants)"
              shortcut="l"
              tooltipSide="bottom"
              onToggle={() => setShared((s) => ({ ...s, lit: !s.lit }))}
            />
            <SecretsToggle
              on={shared.secrets}
              scopeSuffix=" (all variants)"
              shortcut="h"
              tooltipSide="bottom"
              onToggle={() => setShared((s) => ({ ...s, secrets: !s.secrets }))}
            />
          </ButtonGroup>
        </div>
      </div>

      {comparing && (
        <label className="flex flex-wrap items-center gap-2 text-sm">
          Compare changes against
          <select
            value={baseId}
            className="rounded border border-input bg-background px-2 py-1"
            onChange={(e) => setChosen(e.target.value)}
          >
            {selectedVariants.map((v) => (
              <option key={v.id} value={v.id}>
                {v.label}
              </option>
            ))}
          </select>
        </label>
      )}
      {shared.note && (
        <p className="text-sm" role="status">
          From the saved camera · {shared.note.text}
        </p>
      )}
      {selectedVariants.length === 0 ? (
        <p className="rounded-md border border-border p-6 text-center text-sm text-muted-foreground">
          Select two or three variants above to compare them side by side.
        </p>
      ) : (
        <div className={gridClass}>
          {selectedVariants.map((variant) => (
            <CompareCard
              publish={comparing && variant.id === baseId ? setBaseline : undefined}
              baseline={
                comparing && variant.id !== baseId && baseline?.area.id === baseId
                  ? baseline
                  : undefined
              }
              player={player}
              world={world}
              levelId={levelOf(variant.id)}
              preview={previews?.find((p) => p.id === variant.id)}
              actions={actions?.(variant.id)}
              key={variant.id}
              variant={variant}
              picked={variant.id === pickedId}
              shared={shared}
              onNote={(note) =>
                setShared((s) => ({
                  ...s,
                  note,
                  mode: note.camera.mode,
                  progress: note.camera.walk?.progress ?? s.progress,
                  stop: undefined,
                }))
              }
              onStop={(stop) => setShared((s) => ({ ...s, note: undefined, mode: "walk", stop }))}
              onFocusVariant={onFocusVariant}
              onPickVariant={onPickVariant}
            />
          ))}
        </div>
      )}
    </section>
  );
}
