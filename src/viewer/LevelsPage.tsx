import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Columns3, Download, FolderOpen, X } from "lucide-react";
import sunkenBellData from "../../areas/sunken-bell.json";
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
import {
  defaultCompareIds,
  listBundledAreas,
  loadAreaById,
  loadAreaCatalog,
  type AreaSummary,
} from "@/viewer/catalog.ts";
import { checkArea } from "@/area/checks.ts";
import { exportAreaHtml } from "@/area/exportHtml.ts";
import type { Area } from "@/area/types.ts";
import { Button } from "@/components/ui/button";
import { CompareView } from "@/viewer/CompareView.tsx";
import {
  createAreaViewer,
  type AreaViewer,
  type SpotPick,
  type ViewerState,
} from "@/viewer/scene.ts";

const defaultArea = sunkenBellData as unknown as Area;

function readInitialUrlState(): { areaId: string | null; compareIds: string[] | null } {
  const params = new URLSearchParams(window.location.search);
  const compareRaw = params.get("compare");
  if (compareRaw) {
    const ids = compareRaw
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean)
      .slice(0, 3);
    if (ids.length > 0) return { areaId: ids[0], compareIds: ids };
  }
  const areaId = params.get("area")?.trim() || null;
  return { areaId, compareIds: null };
}

function syncUrlState(compareMode: boolean, areaId: string, compareIds: string[]): void {
  const url = new URL(window.location.href);
  if (compareMode && compareIds.length > 0) {
    url.searchParams.delete("area");
    url.searchParams.set("compare", compareIds.join(","));
  } else {
    url.searchParams.delete("compare");
    url.searchParams.set("area", areaId);
  }
  window.history.replaceState(null, "", `${url.pathname}${url.search}`);
}

function nextNoteId(notes: AreaNote[]): string {
  const used = new Set(notes.map((n) => n.id));
  let i = notes.length + 1;
  while (used.has(`n-${i}`)) i++;
  return `n-${i}`;
}

/** The 3D sketches of areas. `onOpen` hears which one is open. */
export function LevelsPage({ onOpen }: { onOpen: (areaId: string) => void }) {
  const initialUrl = useMemo(() => readInitialUrlState(), []);
  const [catalog, setCatalog] = useState<AreaSummary[]>(() => listBundledAreas());
  const [area, setArea] = useState<Area>(defaultArea);
  const [compareMode, setCompareMode] = useState<boolean>(initialUrl.compareIds !== null);
  const [compareIds, setCompareIds] = useState<string[]>(initialUrl.compareIds ?? []);
  const [loadError, setLoadError] = useState<string | null>(null);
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

  const report = useMemo(() => checkArea(area), [area]);

  // Load area catalog and initial area from disk in local dev so agent edits appear on refresh.
  useEffect(() => {
    let cancelled = false;
    void loadAreaCatalog().then((list) => {
      if (!cancelled && list.length > 0) setCatalog(list);
    });
    const targetId = initialUrl.areaId ?? defaultArea.id;
    void loadAreaById(targetId).then((loaded) => {
      if (!cancelled && loaded) setArea(loaded);
    });
    return () => {
      cancelled = true;
    };
  }, [initialUrl.areaId]);

  useEffect(() => {
    syncUrlState(compareMode, area.id, compareIds);
    onOpen(area.id);
  }, [compareMode, area.id, compareIds, onOpen]);

  // Load notes whenever the active area ID changes.
  useEffect(() => {
    let cancelled = false;
    void loadNotes(area.id).then(({ notesFile, mode }) => {
      if (cancelled) return;
      setNotes(notesFile.notes);
      setStorageMode(mode);
      if (notesFile.notes.length > 0) setSidebarTab("notes");
    });
    return () => {
      cancelled = true;
    };
  }, [area.id]);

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
    if (compareMode) return;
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

  // Re-apply pins whenever the viewer is recreated (e.g. after reloading/reverting area).
  useEffect(() => {
    viewerRef.current?.setNotes(notes, selectedNoteId);
    viewerRef.current?.setDraftPoint(draftPick?.point ?? null);
  }, [area, notes, selectedNoteId, draftPick]);

  const persistNotes = async (nextNotes: AreaNote[]) => {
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
    if (!draftPick || !text) return;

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
      setCompareMode(false);
      setDraftPick(null);
      setSelectedNoteId(null);
      setLoadError(null);
    } catch (err) {
      setLoadError(err instanceof Error ? err.message : "Could not read area JSON");
    }
    e.target.value = "";
  };

  const handleExportHtml = () => {
    const html = exportAreaHtml(area);
    const blob = new Blob([html], { type: "text/html;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `${area.id}.html`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleSelectArea = async (id: string) => {
    setCompareMode(false);
    if (id === area.id) return;
    const loaded = await loadAreaById(id);
    if (!loaded) {
      setLoadError(`Could not load area "${id}"`);
      return;
    }
    setArea(loaded);
    setDraftPick(null);
    setSelectedNoteId(null);
    setSidebarTab("stops");
    setLoadError(null);
  };

  const handleToggleCompare = () => {
    if (compareMode) {
      setCompareMode(false);
      return;
    }
    setCompareIds((prev) => (prev.length >= 2 ? prev : defaultCompareIds(area.id, catalog)));
    setCompareMode(true);
  };

  const handleToggleCompareId = (id: string) => {
    setCompareIds((prev) => {
      if (prev.includes(id)) return prev.filter((item) => item !== id);
      if (prev.length >= 3) return prev;
      return [...prev, id];
    });
  };

  const handleFocusFromCompare = (picked: Area) => {
    setArea(picked);
    setDraftPick(null);
    setSelectedNoteId(null);
    setSidebarTab("stops");
    setCompareMode(false);
    setLoadError(null);
  };

  const openNoteCount = notes.filter((n) => n.status !== "done").length;

  return (
    <div className="flex flex-col">
      <nav
        aria-label="Areas"
        className="mb-4 flex flex-wrap items-center justify-between gap-2 border-b border-border pb-3"
      >
        <div className="flex flex-wrap items-center gap-1.5">
          {catalog.map((item) => {
            const active = !compareMode && item.id === area.id;
            return (
              <Button
                key={item.id}
                variant={active ? "default" : "outline"}
                size="sm"
                aria-current={active ? "page" : undefined}
                onClick={() => {
                  void handleSelectArea(item.id);
                }}
              >
                {item.title}
              </Button>
            );
          })}
        </div>
        <Button
          variant={compareMode ? "default" : "outline"}
          size="sm"
          aria-pressed={compareMode}
          onClick={handleToggleCompare}
          disabled={catalog.length < 2}
        >
          <Columns3 className="size-4" />
          Compare
        </Button>
      </nav>

      <header className="flex flex-wrap items-start justify-between gap-4">
        <div className="space-y-1">
          <h1 className="font-heading text-3xl font-bold tracking-tight sm:text-4xl">
            {compareMode ? "Compare versions" : area.title}
          </h1>
          <p className="max-w-2xl text-sm text-muted-foreground sm:text-base">
            {compareMode
              ? "Orbit, walk, and check up to three versions side by side. Open any version to leave spot notes."
              : area.brief}
          </p>
          {loadError ? <p className="text-sm text-destructive">{loadError}</p> : null}
        </div>
        <div className="flex items-center gap-2">
          <input
            ref={fileInputRef}
            type="file"
            accept=".json,application/json"
            className="hidden"
            onChange={(e) => {
              void handleOpenFile(e);
            }}
          />
          <Button variant="outline" size="sm" onClick={() => fileInputRef.current?.click()}>
            <FolderOpen className="size-4" />
            Open area
          </Button>
          {!compareMode ? (
            <Button variant="outline" size="sm" onClick={handleExportHtml}>
              <Download className="size-4" />
              Export HTML
            </Button>
          ) : null}
        </div>
      </header>

      {compareMode ? (
        <CompareView
          catalog={catalog}
          selectedIds={compareIds}
          onToggleId={handleToggleCompareId}
          onFocusArea={handleFocusFromCompare}
        />
      ) : (
        <>
          <main className="mt-4 grid flex-1 grid-cols-1 gap-5 lg:grid-cols-[minmax(0,1fr)_340px]">
            <div className="flex flex-col gap-3">
              <div
                ref={stageRef}
                className="ld-stage h-[64vh] min-h-[360px] w-full rounded-md border border-border"
                aria-label="3D level design sketch. Drag to orbit or look around. Click or tap a spot to leave a note."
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
      )}
    </div>
  );
}
