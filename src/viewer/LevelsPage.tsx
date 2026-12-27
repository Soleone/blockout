import {
  ArrowLeft,
  Box,
  Check,
  CheckCircle2,
  Columns3,
  CopyPlus,
  Download,
  FolderOpen,
  GitFork,
  X,
} from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  loadAreaFromDisk,
  loadNotes,
  revertNoteOnDisk,
  saveNoteImage,
  saveNotes,
  type StorageMode,
} from "@/annotations/api.ts";
import { NotesPanel } from "@/annotations/NotesPanel.tsx";
import type { AreaNote } from "@/annotations/types.ts";
import { checkArea } from "@/area/checks.ts";
import { exportAreaHtml } from "@/area/exportHtml.ts";
import type { Area } from "@/area/types.ts";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { loadAreaById } from "@/viewer/catalog.ts";
import { CompareView } from "@/viewer/CompareView.tsx";
import {
  createAreaViewer,
  type AreaViewer,
  type SpotPick,
  type ViewerState,
} from "@/viewer/scene.ts";
import { duplicateLevelVariant, pickLevelVariant } from "@/workspace/api.ts";
import type { AppRoute, Game, LevelGroup } from "@/workspace/types.ts";

type LevelRoute = Extract<AppRoute, { section: "levels" }>;

function nextNoteId(notes: AreaNote[]): string {
  const used = new Set(notes.map((n) => n.id));
  let i = notes.length + 1;
  while (used.has(`n-${i}`)) i++;
  return `n-${i}`;
}

function LevelOverview({
  game,
  onOpenLevel,
}: {
  game: Game;
  onOpenLevel: (level: LevelGroup) => void;
}) {
  return (
    <main className="flex flex-col gap-6 pb-20">
      <header className="space-y-1">
        <h1 className="font-heading text-3xl font-bold tracking-tight">Levels</h1>
        <p className="text-muted-foreground">
          3D area sketches for {game.name}. Compare competing variants, pick one, and iterate with
          spot notes.
        </p>
      </header>

      {game.levels.length === 0 ? (
        <p className="text-muted-foreground">No levels in {game.name} yet.</p>
      ) : (
        <ul className="grid grid-cols-[repeat(auto-fill,minmax(min(100%,18rem),1fr))] gap-4">
          {game.levels.map((level) => {
            const pickedVariant = level.variants.find((v) => v.id === level.picked);
            return (
              <li key={level.id}>
                <button
                  type="button"
                  className="flex h-full w-full flex-col gap-2.5 rounded-lg border border-border bg-card p-4 text-left outline-none hover:bg-muted/50 focus-visible:ring-2 focus-visible:ring-ring"
                  onClick={() => onOpenLevel(level)}
                >
                  <div className="flex items-center gap-2">
                    {pickedVariant ? (
                      <CheckCircle2 className="size-4 shrink-0 text-primary" />
                    ) : level.variants.length > 1 ? (
                      <GitFork className="size-4 shrink-0 text-muted-foreground" />
                    ) : (
                      <Box className="size-4 shrink-0 text-muted-foreground" />
                    )}
                    <span className="truncate font-heading text-lg font-semibold">
                      {level.title}
                    </span>
                  </div>
                  {level.brief ? (
                    <p className="line-clamp-2 text-sm text-muted-foreground">{level.brief}</p>
                  ) : null}
                  <div className="mt-auto flex flex-wrap items-center gap-1.5 pt-2">
                    {pickedVariant ? (
                      <Badge>Picked: {pickedVariant.label}</Badge>
                    ) : (
                      <Badge variant="outline">
                        <GitFork data-icon="inline-start" />
                        {level.variants.length}{" "}
                        {level.variants.length === 1 ? "variant" : "variants"}
                      </Badge>
                    )}
                  </div>
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </main>
  );
}

/** The 3D sketches of levels, grouped by level and variant inside the active game. */
export function LevelsPage({
  game,
  route,
  onNavigate,
  onGamesChange,
}: {
  game: Game;
  route: LevelRoute;
  onNavigate: (route: AppRoute) => void;
  onGamesChange: (games: Game[]) => void;
}) {
  const level = useMemo(
    () => (route.levelId ? game.levels.find((l) => l.id === route.levelId) : undefined),
    [game.levels, route.levelId],
  );

  const compareMode = Boolean(
    level && (route.compare || (!route.variantId && !level.picked && level.variants.length > 1)),
  );
  const activeVariantId =
    route.variantId ?? level?.picked ?? level?.variants[0]?.id ?? route.levelId;
  const activeVariant = level?.variants.find((v) => v.id === activeVariantId);

  const [customCompare, setCustomCompare] = useState<{ levelId: string; ids: string[] } | null>(
    null,
  );
  const compareIds = useMemo(() => {
    if (!level) return [];
    if (customCompare && customCompare.levelId === level.id) {
      return customCompare.ids.filter((id) => level.variants.some((v) => v.id === id));
    }
    return level.variants.slice(0, 3).map((v) => v.id);
  }, [customCompare, level]);
  const [area, setArea] = useState<Area | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [busyAction, setBusyAction] = useState(false);
  const [viewerState, setViewerState] = useState<ViewerState>({
    mode: "above",
    lit: false,
    secrets: true,
    selectedStop: 0,
    progress: 0,
  });

  const [notes, setNotes] = useState<AreaNote[]>([]);
  const [storageMode, setStorageMode] = useState<StorageMode>("browser");
  const [selectedNoteId, setSelectedNoteId] = useState<string | null>(null);
  const [sidebarTab, setSidebarTab] = useState<"stops" | "notes">("stops");
  const [draftPick, setDraftPick] = useState<SpotPick | null>(null);
  const [draftText, setDraftText] = useState("");
  const [busyNoteId, setBusyNoteId] = useState<string | null>(null);

  const stageRef = useRef<HTMLDivElement | null>(null);
  const viewerRef = useRef<AreaViewer | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const draftInputRef = useRef<HTMLInputElement | null>(null);

  const loadedAreaId = area?.id;

  // Load the active variant area JSON.
  useEffect(() => {
    if (compareMode || !activeVariantId) return;
    let cancelled = false;
    void loadAreaById(activeVariantId).then((loaded) => {
      if (cancelled) return;
      if (loaded) {
        setArea(loaded);
        setLoadError(null);
      } else {
        setLoadError(`Could not load variant "${activeVariantId}"`);
      }
    });
    return () => {
      cancelled = true;
    };
  }, [activeVariantId, compareMode]);

  const report = useMemo(() => (area ? checkArea(area) : null), [area]);

  // Load notes whenever the active area ID changes.
  useEffect(() => {
    if (!loadedAreaId) return;
    let cancelled = false;
    void loadNotes(loadedAreaId).then(({ notesFile, mode }) => {
      if (cancelled) return;
      setNotes(notesFile.notes);
      setStorageMode(mode);
      if (notesFile.notes.length > 0) setSidebarTab("notes");
    });
    return () => {
      cancelled = true;
    };
  }, [loadedAreaId]);

  // Keep viewer synced with notes and draft marker.
  useEffect(() => {
    viewerRef.current?.setNotes(notes, selectedNoteId);
  }, [notes, selectedNoteId]);

  useEffect(() => {
    viewerRef.current?.setDraftPoint(draftPick?.point ?? null);
    if (draftPick) {
      requestAnimationFrame(() => draftInputRef.current?.focus());
    }
  }, [draftPick]);

  const handleSelectNoteById = useCallback((noteId: string) => {
    setSelectedNoteId(noteId);
    setSidebarTab("notes");
  }, []);

  useEffect(() => {
    if (compareMode || !area) return;
    const el = stageRef.current;
    if (!el) return;
    const viewer = createAreaViewer(el, area, {
      onStateChange: (next) => setViewerState(next),
      onPickSpot: (pick) => {
        setDraftPick(pick);
        setDraftText("");
      },
      onSelectNote: handleSelectNoteById,
    });
    viewerRef.current = viewer;
    return () => {
      viewer.dispose();
      viewerRef.current = null;
    };
  }, [area, compareMode, handleSelectNoteById]);

  // Re-apply pins whenever the viewer is recreated.
  useEffect(() => {
    viewerRef.current?.setNotes(notes, selectedNoteId);
    viewerRef.current?.setDraftPoint(draftPick?.point ?? null);
  }, [area, notes, selectedNoteId, draftPick]);

  if (!route.levelId) {
    return (
      <LevelOverview
        game={game}
        onOpenLevel={(target) =>
          onNavigate({
            game: game.id,
            section: "levels",
            levelId: target.id,
            variantId: target.picked,
            compare: !target.picked && target.variants.length > 1,
          })
        }
      />
    );
  }

  const persistNotes = async (nextNotes: AreaNote[]) => {
    if (!area) return;
    setNotes(nextNotes);
    try {
      await saveNotes({ areaId: area.id, notes: nextNotes }, storageMode);
      setLoadError(null);
    } catch (err) {
      setLoadError(err instanceof Error ? err.message : "Could not save notes");
    }
  };

  const handleSaveDraft = async (e: React.FormEvent) => {
    e.preventDefault();
    const text = draftText.trim();
    if (!draftPick || !text || !area) return;

    const id = nextNoteId(notes);
    let beforeImage: string | undefined;
    try {
      beforeImage = await saveNoteImage(
        area.id,
        `${id}-before.png`,
        draftPick.beforeImage,
        storageMode,
      );
    } catch {
      beforeImage = draftPick.beforeImage;
    }

    const created: AreaNote = {
      id,
      createdAt: new Date().toISOString(),
      text,
      status: "open",
      point: draftPick.point,
      pieceId: draftPick.pieceId,
      camera: draftPick.camera,
      beforeImage,
    };

    const nextNotes = [...notes, created];
    setDraftPick(null);
    setDraftText("");
    setSelectedNoteId(created.id);
    setSidebarTab("notes");
    await persistNotes(nextNotes);
  };

  const handleSelectNote = (note: AreaNote) => {
    setSelectedNoteId(note.id);
    viewerRef.current?.applyCamera(note.camera);
  };

  const handleAnswerQuestion = (noteId: string, answer: string) => {
    const nextNotes = notes.map((n) =>
      n.id === noteId
        ? {
            ...n,
            status: "open" as const,
            text: `${n.text}\nAnswer: ${answer}`,
            reply: undefined,
          }
        : n,
    );
    void persistNotes(nextNotes);
  };

  const handleRevertNote = async (noteId: string) => {
    if (!area) return;
    setBusyNoteId(noteId);
    try {
      const { area: revertedArea, notesFile } = await revertNoteOnDisk(area.id, noteId);
      setArea(revertedArea);
      setNotes(notesFile.notes);
      setLoadError(null);
    } catch (err) {
      setLoadError(err instanceof Error ? err.message : "Could not revert note");
    } finally {
      setBusyNoteId(null);
    }
  };

  const handleDeleteNote = (noteId: string) => {
    const nextNotes = notes.filter((n) => n.id !== noteId);
    if (selectedNoteId === noteId) setSelectedNoteId(null);
    void persistNotes(nextNotes);
  };

  const handleReload = async () => {
    if (!area) return;
    const [diskArea, loaded] = await Promise.all([loadAreaFromDisk(area.id), loadNotes(area.id)]);
    if (diskArea) setArea(diskArea);
    setNotes(loaded.notesFile.notes);
    setStorageMode(loaded.mode);
  };

  const handleOpenFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const text = await file.text();
      const parsed = JSON.parse(text) as Area;
      checkArea(parsed);
      setArea(parsed);
      setDraftPick(null);
      setSelectedNoteId(null);
      setLoadError(null);
    } catch (err) {
      setLoadError(err instanceof Error ? err.message : "Could not read area JSON");
    }
    e.target.value = "";
  };

  const handleExportHtml = () => {
    if (!area) return;
    const html = exportAreaHtml(area);
    const blob = new Blob([html], { type: "text/html;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `${area.id}.html`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handlePickVariant = async (variantId: string) => {
    if (!level || busyAction) return;
    setBusyAction(true);
    try {
      const nextGames = await pickLevelVariant(game.id, level.id, variantId);
      onGamesChange(nextGames);
      setLoadError(null);
    } catch (err) {
      setLoadError(err instanceof Error ? err.message : "Could not pick variant");
    } finally {
      setBusyAction(false);
    }
  };

  const handleDuplicateVariant = async () => {
    if (!level || !activeVariantId || busyAction) return;
    setBusyAction(true);
    try {
      const result = await duplicateLevelVariant(game.id, level.id, activeVariantId);
      onGamesChange(result.games);
      setLoadError(null);
      onNavigate({
        game: game.id,
        section: "levels",
        levelId: level.id,
        variantId: result.variantId,
      });
    } catch (err) {
      setLoadError(err instanceof Error ? err.message : "Could not duplicate variant");
    } finally {
      setBusyAction(false);
    }
  };

  const handleToggleCompareId = (id: string) => {
    if (!level) return;
    const next = compareIds.includes(id)
      ? compareIds.filter((item) => item !== id)
      : compareIds.length >= 3
        ? compareIds
        : [...compareIds, id];
    setCustomCompare({ levelId: level.id, ids: next });
  };

  const openNoteCount = notes.filter((n) => n.status !== "done").length;
  const isPicked = Boolean(level && activeVariantId && level.picked === activeVariantId);

  return (
    <div className="flex flex-col">
      {level ? (
        <nav
          aria-label="Level variants"
          className="mb-4 flex flex-wrap items-center justify-between gap-2 border-b border-border pb-3"
        >
          <div className="flex flex-wrap items-center gap-1.5">
            <Button
              variant="ghost"
              size="sm"
              onClick={() => onNavigate({ game: game.id, section: "levels" })}
            >
              <ArrowLeft data-icon="inline-start" />
              Levels
            </Button>
            {level.variants.map((variant) => {
              const active = !compareMode && variant.id === activeVariantId;
              const picked = level.picked === variant.id;
              return (
                <Button
                  key={variant.id}
                  variant={active ? "default" : "outline"}
                  size="sm"
                  aria-current={active ? "page" : undefined}
                  onClick={() =>
                    onNavigate({
                      game: game.id,
                      section: "levels",
                      levelId: level.id,
                      variantId: variant.id,
                    })
                  }
                >
                  {picked ? (
                    <CheckCircle2 data-icon="inline-start" />
                  ) : (
                    <GitFork data-icon="inline-start" />
                  )}
                  {variant.label}
                </Button>
              );
            })}
          </div>
          {level.variants.length > 1 ? (
            <Button
              variant={compareMode ? "default" : "outline"}
              size="sm"
              aria-pressed={compareMode}
              onClick={() =>
                onNavigate(
                  compareMode
                    ? {
                        game: game.id,
                        section: "levels",
                        levelId: level.id,
                        variantId: activeVariantId,
                      }
                    : {
                        game: game.id,
                        section: "levels",
                        levelId: level.id,
                        compare: true,
                      },
                )
              }
            >
              <Columns3 data-icon="inline-start" />
              Compare variants
            </Button>
          ) : null}
        </nav>
      ) : null}

      <header className="flex flex-wrap items-start justify-between gap-4">
        <div className="space-y-1">
          <h1 className="font-heading text-3xl font-bold tracking-tight sm:text-4xl">
            {compareMode
              ? `${level?.title ?? "Level"} · Compare variants`
              : activeVariant
                ? `${level?.title}: ${activeVariant.label}`
                : (area?.title ?? "Level")}
          </h1>
          <p className="max-w-2xl text-sm text-muted-foreground sm:text-base">
            {compareMode
              ? "Orbit, pan, walk, and check competing variants side by side. Pick one or open any variant to leave spot notes."
              : (area?.brief ?? level?.brief ?? "")}
          </p>
          {loadError ? <p className="text-sm text-destructive">{loadError}</p> : null}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <input
            ref={fileInputRef}
            type="file"
            accept=".json,application/json"
            className="hidden"
            onChange={(e) => {
              void handleOpenFile(e);
            }}
          />
          {!compareMode && level && activeVariantId ? (
            <>
              <Button
                variant="outline"
                size="sm"
                disabled={busyAction}
                onClick={() => void handleDuplicateVariant()}
              >
                <CopyPlus data-icon="inline-start" />
                Duplicate as variant
              </Button>
              {isPicked ? (
                <Badge>
                  <CheckCircle2 data-icon="inline-start" />
                  Picked
                </Badge>
              ) : (
                <Button
                  size="sm"
                  disabled={busyAction}
                  onClick={() => void handlePickVariant(activeVariantId)}
                >
                  <Check data-icon="inline-start" />
                  Pick this variant
                </Button>
              )}
            </>
          ) : null}
          <Button variant="outline" size="sm" onClick={() => fileInputRef.current?.click()}>
            <FolderOpen data-icon="inline-start" />
            Open JSON
          </Button>
          {!compareMode && area ? (
            <Button variant="outline" size="sm" onClick={handleExportHtml}>
              <Download data-icon="inline-start" />
              Export HTML
            </Button>
          ) : null}
        </div>
      </header>

      {compareMode && level ? (
        <CompareView
          variants={level.variants}
          pickedId={level.picked}
          selectedIds={compareIds}
          onToggleId={handleToggleCompareId}
          onFocusVariant={(variantId) =>
            onNavigate({
              game: game.id,
              section: "levels",
              levelId: level.id,
              variantId,
            })
          }
          onPickVariant={(variantId) => void handlePickVariant(variantId)}
        />
      ) : area && report ? (
        <>
          <main className="mt-4 grid flex-1 grid-cols-1 gap-5 lg:grid-cols-[minmax(0,1fr)_340px]">
            <div className="flex flex-col gap-3">
              <div
                ref={stageRef}
                className="ld-stage h-[64vh] min-h-[360px] w-full rounded-md border border-border"
                aria-label="3D level design sketch. Left-drag to orbit, right-drag or Shift-drag to pan, scroll to zoom, WASD to move. Click a spot to leave a note."
              />
              <div className="flex flex-wrap items-center gap-2">
                <Button
                  variant={viewerState.mode === "above" ? "default" : "outline"}
                  size="sm"
                  aria-pressed={viewerState.mode === "above"}
                  onClick={() => viewerRef.current?.setMode("above")}
                >
                  From above
                </Button>
                <Button
                  variant={viewerState.mode === "walk" ? "default" : "outline"}
                  size="sm"
                  aria-pressed={viewerState.mode === "walk"}
                  onClick={() => viewerRef.current?.setMode("walk")}
                >
                  Walk it
                </Button>
                <input
                  type="range"
                  min={0}
                  max={1000}
                  value={Math.round(viewerState.progress * 1000)}
                  aria-label="Position along route"
                  className="h-9 min-w-[160px] flex-1 accent-primary"
                  onChange={(e) => viewerRef.current?.setProgress(Number(e.target.value) / 1000)}
                />
                <Button
                  variant={viewerState.lit ? "default" : "outline"}
                  size="sm"
                  aria-pressed={viewerState.lit}
                  onClick={() => viewerRef.current?.setLit(!viewerState.lit)}
                >
                  Light
                </Button>
                <Button
                  variant={viewerState.secrets ? "default" : "outline"}
                  size="sm"
                  aria-pressed={viewerState.secrets}
                  onClick={() => viewerRef.current?.setSecrets(!viewerState.secrets)}
                >
                  Secrets
                </Button>
              </div>
              <p className="text-xs text-muted-foreground">
                Left-drag to orbit · Right-drag or Shift+drag to pan · Scroll to zoom · WASD to move
                · Click a spot to leave a note
              </p>

              {draftPick ? (
                <form
                  className="flex flex-wrap items-center gap-2 rounded-md border border-border bg-card p-2.5"
                  onSubmit={(e) => {
                    void handleSaveDraft(e);
                  }}
                  onKeyDown={(e) => {
                    if (e.key === "Escape") setDraftPick(null);
                  }}
                >
                  <img
                    src={draftPick.beforeImage}
                    alt="Captured view"
                    className="h-10 w-16 shrink-0 rounded border border-border object-cover"
                  />
                  <div className="min-w-[180px] flex-1 space-y-1">
                    <div className="text-xs text-muted-foreground">
                      {draftPick.pieceId ?? "Spot"} · [{draftPick.point.join(", ")}]
                    </div>
                    <input
                      ref={draftInputRef}
                      type="text"
                      value={draftText}
                      onChange={(e) => setDraftText(e.target.value)}
                      placeholder="Type a note for this spot (Enter to save, Esc to cancel)"
                      className="h-9 w-full rounded-md border border-input bg-background px-2.5 text-sm text-foreground"
                    />
                  </div>
                  <Button type="submit" size="sm" disabled={!draftText.trim()}>
                    Save note
                  </Button>
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon-sm"
                    aria-label="Cancel note"
                    onClick={() => setDraftPick(null)}
                  >
                    <X className="size-4" />
                  </Button>
                </form>
              ) : null}
            </div>

            <aside className="flex flex-col gap-3">
              <div className="flex items-center gap-2">
                <Button
                  variant={sidebarTab === "stops" ? "default" : "outline"}
                  size="sm"
                  onClick={() => setSidebarTab("stops")}
                >
                  Stops ({area.stops.length})
                </Button>
                <Button
                  variant={sidebarTab === "notes" ? "default" : "outline"}
                  size="sm"
                  onClick={() => setSidebarTab("notes")}
                >
                  Notes ({openNoteCount > 0 ? `${openNoteCount} open` : notes.length})
                </Button>
              </div>

              {sidebarTab === "notes" ? (
                <NotesPanel
                  area={area}
                  notes={notes}
                  selectedNoteId={selectedNoteId}
                  storageMode={storageMode}
                  busyNoteId={busyNoteId}
                  onSelectNote={handleSelectNote}
                  onAnswerQuestion={handleAnswerQuestion}
                  onRevertNote={(id) => {
                    void handleRevertNote(id);
                  }}
                  onDeleteNote={handleDeleteNote}
                  onReload={() => {
                    void handleReload();
                  }}
                />
              ) : (
                <>
                  <ol className="divide-y divide-border border-t border-border">
                    {area.stops.map((stop, idx) => {
                      const active = idx === viewerState.selectedStop;
                      const titleColor =
                        stop.kind === "secret"
                          ? "text-destructive"
                          : stop.kind === "shortcut"
                            ? "text-foreground"
                            : "text-primary";
                      return (
                        <li key={stop.id}>
                          <button
                            type="button"
                            className="block w-full py-2.5 text-left"
                            onClick={() => viewerRef.current?.selectStop(idx)}
                          >
                            <span className={`font-medium ${titleColor}`}>
                              {idx + 1}. {stop.name}
                            </span>
                            {active ? (
                              <span className="mt-1 block text-sm text-muted-foreground">
                                {stop.text}
                              </span>
                            ) : null}
                          </button>
                        </li>
                      );
                    })}
                  </ol>

                  {area.interactives.length > 0 ? (
                    <div className="space-y-2 border-t border-border pt-3">
                      <h2 className="font-heading text-sm font-semibold uppercase tracking-wide text-muted-foreground">
                        Interactives
                      </h2>
                      <ul className="space-y-1.5 text-sm">
                        {area.interactives.map((inter) => (
                          <li key={inter.id}>
                            <span className="font-medium text-foreground">{inter.label}:</span>{" "}
                            <span className="text-muted-foreground">{inter.action}</span>
                          </li>
                        ))}
                      </ul>
                    </div>
                  ) : null}
                </>
              )}
            </aside>
          </main>

          <section className="mt-8 border-t border-border pt-6 pb-8">
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <h2 className="font-heading text-xl font-semibold">Checked against the geometry</h2>
              <p className="text-sm text-muted-foreground">
                Player: {report.player.height} m tall, {report.player.walkSpeed} m/s walk,{" "}
                {report.player.maxStep} m step, {report.player.maxJumpDist} m jump
              </p>
            </div>
            <dl className="mt-3 grid grid-cols-1 gap-x-6 gap-y-2 sm:grid-cols-2 lg:grid-cols-4">
              {report.checks.map((c) => (
                <div key={c.id} className="border-t border-border py-2">
                  <dt className="text-xs text-muted-foreground">{c.label}</dt>
                  <dd
                    className={`text-sm font-semibold ${c.ok ? "text-foreground" : "text-destructive"}`}
                  >
                    {c.detail}
                  </dd>
                </div>
              ))}
            </dl>
          </section>
        </>
      ) : (
        <p className="mt-8 text-sm text-muted-foreground">Loading level...</p>
      )}
    </div>
  );
}
