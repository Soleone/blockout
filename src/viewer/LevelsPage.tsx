import { PlaythroughReview } from "./PlaythroughReview.tsx";
import type { Playthrough } from "./playthrough.ts";
import {
  BookOpen,
  Camera,
  Download,
  FolderOpen,
  Footprints,
  Lock,
  Maximize2,
  Minimize2,
  Pause,
  Play,
  Plus,
} from "lucide-react";
import { useCallback, useEffect, useEffectEvent, useMemo, useRef, useState } from "react";

import { ConnectionList } from "./ConnectionsPanel.tsx";
import {
  loadAreaFromDisk,
  loadNotes,
  revertNoteOnDisk,
  saveAreaToDisk,
  saveNoteImage,
  saveNotes,
  type StorageMode,
} from "@/annotations/api.ts";
import { NotesPanel } from "@/annotations/NotesPanel.tsx";
import type { AreaNote, NoteCamera, NotesFile } from "@/annotations/types.ts";
import { checkArea } from "@/area/checks.ts";
import { exportAreaHtml } from "@/area/exportHtml.ts";
import { DEFAULT_PLAYER, type Area, type Stop } from "@/area/types.ts";
import { InlineEdit } from "@/components/InlineEdit.tsx";
import { BeatDot } from "@/story/BeatDot.tsx";
import { stopSlot } from "@/story/palette.ts";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { ButtonGroup } from "@/components/ui/button-group";
import { Input } from "@/components/ui/input";
import { useHotkey, useNumberHotkeys } from "@/hotkeys/HotkeysProvider.tsx";
import { HotkeyTooltip } from "@/hotkeys/HotkeyTooltip.tsx";
import { useMultiplayer } from "@/multiplayer/session.tsx";
import type { StorySummary } from "@/story/types.ts";
import { getBundledArea, listBundledAreas, loadAreaById } from "@/viewer/catalog.ts";
import { NearbyHud } from "./NearbyHud.tsx";
import type { Nearby } from "./nearby.ts";
import { PieceEditor } from "./PieceEditor.tsx";
import { RouteProfile } from "./RouteProfile.tsx";
import type { Visit } from "./DesignReadout.tsx";
import { GeometryChecks } from "./GeometryChecks.tsx";
import { ReviewPanel } from "./ReviewPanel.tsx";
import { CompareView } from "@/viewer/CompareView.tsx";
import { stopPoseFromWalkCamera } from "@/viewer/cameraMath.ts";
import {
  createAreaViewer,
  type AreaViewer,
  type SpotPick,
  type ViewerState,
} from "@/viewer/scene.ts";
import {
  createLevel,
  keepSketch,
  duplicateLevelVariant,
  pickLevelVariant,
  unpickLevelVariant,
  updateLevel,
} from "@/workspace/api.ts";
import { promisesFor } from "@/world/promises.ts";
import { useWorld } from "@/world/useWorld.ts";
import { gamePlayer, type AppRoute, type Game, type LevelGroup } from "@/workspace/types.ts";
import { IndexCard, IndexGrid, IndexHeader, type IndexCardState } from "@/workspace/IndexCard.tsx";
import { VariantMenu } from "@/workspace/VariantMenu.tsx";
import { LevelPreview, useLevelPreview } from "./LevelPreview.tsx";
import { CameraModeToggle, LabelsToggle, LightToggle, SecretsToggle } from "./ViewerControls.tsx";

type LevelRoute = Extract<AppRoute, { section: "levels" }>;

function nextNoteId(notes: AreaNote[]): string {
  const used = new Set(notes.map((n) => n.id));
  let i = notes.length + 1;
  while (used.has(`n-${i}`)) i++;
  return `n-${i}`;
}

function LevelIndexCard({
  level,
  linkedStoryTitle,
  onOpen,
}: {
  level: LevelGroup;
  linkedStoryTitle?: string;
  onOpen: () => void;
}) {
  const pickedVariant = level.variants.find((v) => v.id === level.picked);
  const previewVariantId = pickedVariant?.id ?? level.variants[0]?.id;
  const area = useLevelPreview(previewVariantId);

  const state: IndexCardState = pickedVariant
    ? { kind: "locked", label: pickedVariant.label }
    : level.variants.length > 1
      ? { kind: "exploring", count: level.variants.length }
      : { kind: "draft" };

  const stopCount = area?.stops.length ?? 0;
  const pieceCount = area?.pieces.length ?? 0;
  const hasMeta = stopCount > 0 || pieceCount > 0 || Boolean(linkedStoryTitle);

  return (
    <IndexCard
      title={level.title}
      brief={level.brief}
      state={state}
      preview={<LevelPreview area={area} />}
      meta={
        hasMeta ? (
          <>
            {stopCount > 0 ? (
              <span>
                {stopCount} {stopCount === 1 ? "stop" : "stops"}
              </span>
            ) : null}
            {pieceCount > 0 ? (
              <span>
                {pieceCount} {pieceCount === 1 ? "piece" : "pieces"}
              </span>
            ) : null}
            {linkedStoryTitle ? (
              <span className="inline-flex min-w-0 items-center gap-1">
                <BookOpen className="size-3.5 shrink-0" />
                <span className="truncate">{linkedStoryTitle}</span>
              </span>
            ) : null}
          </>
        ) : undefined
      }
      onClick={onOpen}
    />
  );
}

function LevelOverview({
  game,
  stories,
  onOpenLevel,
  onCreated,
}: {
  game: Game;
  stories: StorySummary[];
  onOpenLevel: (level: LevelGroup) => void;
  onCreated: (games: Game[], levelId: string, variantId: string) => void;
}) {
  const [creating, setCreating] = useState(false);
  const [example, setExample] = useState("");
  const [title, setTitle] = useState("");
  const [brief, setBrief] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  const { mode: mpMode } = useMultiplayer();
  const storiesById = new Map(stories.map((s) => [s.id, s]));

  useHotkey({
    id: "level.new",
    shortcut: "n",
    label: "New level",
    group: "3D Viewer",
    enabled: mpMode !== "guest",
    handler: () => setCreating((v) => !v),
  });

  async function handleCreate(e: React.FormEvent) {
    e.preventDefault();
    if (!title.trim() || busy) return;
    setBusy(true);
    setError(undefined);
    try {
      const source = getBundledArea(example);
      const result = source
        ? await keepSketch(game.id, undefined, {
            ...source,
            title: title.trim(),
            brief: brief.trim() || source.brief,
          })
        : await createLevel(game.id, title.trim(), brief.trim());
      setExample("");
      setTitle("");
      setBrief("");
      setCreating(false);
      onCreated(result.games, result.levelId, result.variantId);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not create level");
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="flex flex-col gap-6 pb-20">
      <IndexHeader
        title="Levels"
        subtitle={`3D area sketches and variant studies for ${game.name}.`}
        action={
          mpMode !== "guest" ? (
            <HotkeyTooltip label="New level" shortcut="n">
              <Button size="sm" onClick={() => setCreating((v) => !v)}>
                <Plus data-icon="inline-start" />
                New level
              </Button>
            </HotkeyTooltip>
          ) : undefined
        }
      />

      {creating ? (
        <form
          onSubmit={(e) => void handleCreate(e)}
          onKeyDown={(e) => {
            if (e.key === "Escape") {
              setCreating(false);
              setError(undefined);
            }
          }}
          className="flex flex-col gap-3 rounded-2xl bg-card p-5 shadow-sm"
        >
          <label className="flex items-center gap-2 text-sm">
            Start from
            <select
              className="rounded border bg-background p-1"
              value={example}
              onChange={(e) => {
                const source = getBundledArea(e.target.value);
                setExample(e.target.value);
                setTitle(source?.title ?? "");
                setBrief(source?.brief ?? "");
              }}
            >
              <option value="">Blank blockout</option>
              {listBundledAreas().map((a) => (
                <option value={a.id} key={a.id}>
                  {a.title}
                </option>
              ))}
            </select>
          </label>
          <div className="grid gap-3 sm:grid-cols-2">
            <Input
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="Level title (e.g. The Flooded Cistern)"
              autoFocus
            />
            <Input
              value={brief}
              onChange={(e) => setBrief(e.target.value)}
              placeholder="Short brief (optional)"
            />
          </div>
          {error ? <p className="text-xs text-destructive">{error}</p> : null}
          <div className="flex items-center gap-2">
            <Button type="submit" size="sm" disabled={!title.trim() || busy}>
              Create level
            </Button>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={() => {
                setCreating(false);
                setError(undefined);
              }}
            >
              Cancel
            </Button>
          </div>
        </form>
      ) : null}

      {game.levels.length === 0 ? (
        <p className="text-muted-foreground">
          No levels in {game.name} yet. Click New level to start a 3D blockout.
        </p>
      ) : (
        <IndexGrid>
          {game.levels.map((level) => (
            <LevelIndexCard
              key={level.id}
              level={level}
              linkedStoryTitle={
                level.storyId ? (storiesById.get(level.storyId)?.title ?? level.storyId) : undefined
              }
              onOpen={() => onOpenLevel(level)}
            />
          ))}
        </IndexGrid>
      )}
    </main>
  );
}

/** The 3D sketches of levels, grouped by level and variant inside the active game. */
export function LevelsPage({
  game,
  stories,
  route,
  changes = 0,
  onNavigate,
  onGamesChange,
}: {
  game: Game;
  stories: StorySummary[];
  route: LevelRoute;
  changes?: number;
  onNavigate: (route: AppRoute) => void;
  onGamesChange: (games: Game[]) => void;
}) {
  const level = useMemo(
    () => (route.levelId ? game.levels.find((l) => l.id === route.levelId) : undefined),
    [game.levels, route.levelId],
  );

  const { open: openWorld, failure: worldFailure } = useWorld(game.id, changes);
  const world = openWorld?.world;
  const promises = useMemo(() => world && promisesFor(world, level?.id), [world, level?.id]);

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
    const ids = level.variants.map((v) => v.id);
    return level.picked
      ? [level.picked, ...ids.filter((id) => id !== level.picked).slice(-2)]
      : ids.slice(-3);
  }, [customCompare, level]);
  const [editing, setEditing] = useState(false);
  const [showLabels, setShowLabels] = useState(true);
  const [expanded, setExpanded] = useState(false);
  const [area, setArea] = useState<Area | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [busyAction, setBusyAction] = useState(false);
  const [lastWalk, setLastWalk] = useState<{ area: Area; run: Playthrough }>();
  const [viewerState, setViewerState] = useState<ViewerState>({
    mode: "above",
    lit: true,
    secrets: true,
    playing: false,
    onFoot: false,
    selectedStop: 0,
    progress: 0,
  });

  const [nearby, setNearby] = useState<Nearby[]>([]);

  const mp = useMultiplayer();
  const {
    mode: mpMode,
    displayName,
    myPermissions,
    pendingMyRequests,
    requestAccess,
    fetchRemoteResource,
    publishPresence,
    syncVersion,
    presences,
    latestJumpCamera,
    sendPing,
    latestPing,
    sendMutation,
  } = mp;
  const canEdit = mpMode !== "guest" || myPermissions.canEdit;
  const [notes, setNotes] = useState<AreaNote[]>([]);
  const [storageMode, setStorageMode] = useState<StorageMode>("browser");
  const [selectedNoteId, setSelectedNoteId] = useState<string | null>(null);
  const [sidebarTab, setSidebarTab] = useState<"stops" | "notes">("stops");
  const sidebarTabRef = useRef(sidebarTab);
  const mpModeRef = useRef(mpMode);
  const sendPingRef = useRef(sendPing);
  useEffect(() => {
    sidebarTabRef.current = sidebarTab;
    mpModeRef.current = mpMode;
    sendPingRef.current = sendPing;
  });
  const [draftPick, setDraftPick] = useState<SpotPick | null>(null);
  const [draftText, setDraftText] = useState("");
  const [busyNoteId, setBusyNoteId] = useState<string | null>(null);

  const stageRef = useRef<HTMLDivElement | null>(null);
  const viewerRef = useRef<AreaViewer | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const draftInputRef = useRef<HTMLInputElement | null>(null);
  const pendingViewRef = useRef<{
    camera?: NoteCamera;
    selectStopIndex?: number;
    selectedStop: number;
    lit: boolean;
    secrets: boolean;
  } | null>(null);

  // The stage must never accept a note before its variant's existing notes have arrived.
  const showArea = useCallback(
    (
      next: Area,
      { notesFile, mode }: Awaited<ReturnType<typeof loadNotes>>,
      focusNoteId?: string,
    ) => {
      setDraftPick(null);
      setDraftText("");
      const focused = focusNoteId ? notesFile.notes.find((n) => n.id === focusNoteId) : undefined;
      setSelectedNoteId(focused?.id ?? null);
      setNotes(notesFile.notes);
      setStorageMode(mode);
      setSidebarTab(notesFile.notes.length ? "notes" : "stops");
      setArea(next);
      setLoadError(null);
    },
    [],
  );

  useEffect(() => {
    if (compareMode || !activeVariantId) return;
    let cancelled = false;
    const loadPair =
      mpMode === "guest"
        ? Promise.all([
            fetchRemoteResource<Area>("area", activeVariantId).catch(() =>
              loadAreaById(activeVariantId),
            ),
            fetchRemoteResource<{ areaId: string; notes: AreaNote[] }>("notes", activeVariantId)
              .then((notesFile) => ({ notesFile, mode: "local" as StorageMode }))
              .catch(() => ({
                notesFile: { areaId: activeVariantId, notes: [] },
                mode: "browser" as StorageMode,
              })),
          ])
        : Promise.all([loadAreaById(activeVariantId), loadNotes(activeVariantId)]);
    void loadPair.then(([loaded, annotations]) => {
      if (cancelled) return;
      if (loaded) showArea(loaded, annotations, route.noteId);
      else setLoadError(`Could not load variant "${activeVariantId}"`);
    });
    return () => {
      cancelled = true;
    };
  }, [
    activeVariantId,
    changes,
    compareMode,
    fetchRemoteResource,
    mpMode,
    route.noteId,
    syncVersion,
    showArea,
  ]);

  useEffect(() => {
    if (!route.noteId || !area) return;
    const target = notes.find((n) => n.id === route.noteId);
    if (!target) return;
    viewerRef.current?.applyCamera(target.camera);
  }, [area, notes, route.noteId]);

  const report = useMemo(
    () => (area ? checkArea(area, gamePlayer(game.player), promises) : null),
    [area, game.player, promises],
  );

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

  const handleClickDraft = useEffectEvent(() => {
    if (draftText.trim()) {
      draftInputRef.current?.focus();
      return;
    }
    setDraftPick(null);
    setDraftText("");
  });

  useEffect(() => {
    if (editing || compareMode || !area) return;
    const el = stageRef.current;
    if (!el) return;
    const restore = pendingViewRef.current;
    pendingViewRef.current = null;
    const viewer = createAreaViewer(el, area, {
      eyeHeight: game.player?.eyeHeight,
      initialStop: restore?.selectedStop,
      onWalk: (run) => setLastWalk({ area, run }),
      onStateChange: (next) => setViewerState(next),
      onPing: (point, altKey) => {
        if (mpModeRef.current === "solo") return false;
        if (sidebarTabRef.current === "notes" && !altKey) return false;
        sendPingRef.current(area.id, point);
        return true;
      },
      onPickSpot: (pick) => {
        setSidebarTab("notes");
        setDraftPick(pick);
        setDraftText("");
      },
      onClickDraft: handleClickDraft,
      onNearby: setNearby,
      onSelectNote: handleSelectNoteById,
    });
    if (restore) {
      viewer.setLit(restore.lit);
      viewer.setSecrets(restore.secrets);
      if (restore.selectStopIndex !== undefined) {
        viewer.selectStop(restore.selectStopIndex);
      } else if (restore.camera) {
        viewer.applyCamera(restore.camera);
      }
    }
    viewerRef.current = viewer;
    return () => {
      viewer.dispose();
      viewerRef.current = null;
    };
  }, [editing, area, compareMode, handleSelectNoteById, game.player?.eyeHeight]);

  // Re-apply pins whenever the viewer is recreated.
  useEffect(() => {
    viewerRef.current?.setNotes(notes, selectedNoteId);
    viewerRef.current?.setDraftPoint(draftPick?.point ?? null);
  }, [editing, area, notes, selectedNoteId, draftPick]);

  // Sync remote peer 3D camera markers and broadcast local camera pose while in a room.
  useEffect(() => {
    if (!area || mpMode === "solo") {
      viewerRef.current?.setPeers([]);
      return;
    }
    const markers = Object.entries(presences).flatMap(([peerId, p]) =>
      p.camera && p.camera.areaId === area.id
        ? [{ id: peerId, name: p.name, color: p.color, eye: p.camera.eye, target: p.camera.target }]
        : [],
    );
    viewerRef.current?.setPeers(markers);
  }, [area, mpMode, presences]);

  useEffect(() => {
    if (!area || editing || compareMode || mpMode === "solo") return;
    let lastKey = "";
    let lastSentAt = 0;
    const timer = window.setInterval(() => {
      const cam = viewerRef.current?.getCurrentCamera();
      if (!cam) return;
      const key = `${cam.mode}:${cam.position.join(",")}:${cam.lookAt.join(",")}`;
      const now = performance.now();
      if (key === lastKey && now - lastSentAt < 1000) return;
      lastKey = key;
      lastSentAt = now;
      publishPresence({
        areaId: area.id,
        eye: cam.position,
        target: cam.lookAt,
        mode: cam.mode,
      });
    }, 50);
    return () => window.clearInterval(timer);
  }, [area, compareMode, editing, mpMode, publishPresence]);

  useEffect(() => {
    if (!area || !latestJumpCamera) return;
    if (latestJumpCamera.pose.areaId !== area.id) return;
    const { eye, target, mode } = latestJumpCamera.pose;
    viewerRef.current?.applyCamera({ position: eye, lookAt: target, mode }, { smooth: true });
  }, [area, latestJumpCamera]);

  useEffect(() => {
    if (!area || !latestPing) return;
    if (latestPing.areaId !== area.id) return;
    viewerRef.current?.addPing(latestPing);
  }, [area, latestPing]);

  useEffect(() => {
    viewerRef.current?.setHidePins(!showLabels);
    viewerRef.current?.setConnections(showLabels);
  }, [showLabels, area, editing, compareMode]);

  const singleViewerActive = Boolean(route.levelId && !compareMode && area);

  const handleReload = useCallback(async () => {
    if (!area) return;
    const [diskArea, loaded] = await Promise.all([loadAreaFromDisk(area.id), loadNotes(area.id)]);
    if (diskArea) setArea(diskArea);
    setNotes(loaded.notesFile.notes);
    setStorageMode(loaded.mode);
  }, [area]);

  const handleExportHtml = useCallback(() => {
    if (!area) return;
    const html = exportAreaHtml(area, { player: gamePlayer(game.player), promises });
    const blob = new Blob([html], { type: "text/html;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `${area.id}.html`;
    a.click();
    URL.revokeObjectURL(url);
  }, [area, game.player, promises]);

  useHotkey({
    id: "viewer.mode",
    shortcut: "v",
    label: "Toggle Top / Walk it",
    group: "3D Viewer",
    enabled: singleViewerActive,
    handler: () => {
      viewerRef.current?.setMode(viewerState.mode === "above" ? "walk" : "above");
    },
  });

  useHotkey({
    id: "viewer.foot",
    shortcut: "f",
    label: "Explore",
    group: "3D Viewer",
    enabled: singleViewerActive && !editing && !draftPick,
    handler: () => {
      if (report) viewerRef.current?.walkFreely(report.player);
    },
  });

  useHotkey({
    id: "viewer.light",
    shortcut: "l",
    label: "Toggle light",
    group: "3D Viewer",
    enabled: singleViewerActive,
    handler: () => {
      viewerRef.current?.setLit(!viewerState.lit);
    },
  });

  useHotkey({
    id: "viewer.secrets",
    shortcut: "h",
    label: "Toggle secrets",
    group: "3D Viewer",
    enabled: singleViewerActive,
    handler: () => {
      viewerRef.current?.setSecrets(!viewerState.secrets);
    },
  });

  useHotkey({
    id: "viewer.labels",
    shortcut: "p",
    label: "Toggle labels and notes",
    group: "3D Viewer",
    enabled: singleViewerActive,
    handler: () => setShowLabels((on) => !on),
  });

  useHotkey({
    id: "viewer.expand",
    shortcut: "m",
    label: "Fill the window",
    group: "3D Viewer",
    enabled: singleViewerActive && !editing,
    handler: () => setExpanded((on) => !on),
  });

  useHotkey({
    id: "viewer.collapse",
    shortcut: "escape",
    label: "Leave the full window",
    group: "3D Viewer",
    enabled: singleViewerActive && expanded,
    handler: () => setExpanded(false),
  });

  useHotkey({
    id: "viewer.sidebar",
    shortcut: "n",
    label: "Toggle Stops / Notes panel",
    group: "3D Viewer",
    enabled: singleViewerActive,
    handler: () => {
      setSidebarTab((tab) => (tab === "stops" ? "notes" : "stops"));
    },
  });

  useHotkey({
    id: "viewer.stop.next",
    shortcut: "j",
    label: "Next stop",
    group: "3D Viewer",
    enabled: singleViewerActive && (area?.stops.length ?? 0) > 1,
    handler: () => {
      if (!area || area.stops.length === 0) return;
      const next = (viewerState.selectedStop + 1) % area.stops.length;
      viewerRef.current?.selectStop(next);
    },
  });

  useHotkey({
    id: "viewer.stop.prev",
    shortcut: "k",
    label: "Previous stop",
    group: "3D Viewer",
    enabled: singleViewerActive && (area?.stops.length ?? 0) > 1,
    handler: () => {
      if (!area || area.stops.length === 0) return;
      const prev = (viewerState.selectedStop - 1 + area.stops.length) % area.stops.length;
      viewerRef.current?.selectStop(prev);
    },
  });

  useNumberHotkeys({
    idPrefix: "viewer.stop.jump",
    label: "Jump to stop",
    group: "3D Viewer",
    count: area?.stops.length ?? 0,
    enabled: singleViewerActive,
    onSelect: (index) => {
      viewerRef.current?.selectStop(index);
    },
  });

  useHotkey({
    id: "viewer.reload",
    shortcut: "r",
    label: "Reload area and notes",
    group: "3D Viewer",
    enabled: singleViewerActive && storageMode === "local",
    handler: () => {
      void handleReload();
    },
  });

  useHotkey({
    id: "viewer.export",
    shortcut: "shift+e",
    label: "Export standalone HTML",
    group: "3D Viewer",
    enabled: singleViewerActive,
    handler: handleExportHtml,
  });

  if (!route.levelId) {
    return (
      <LevelOverview
        game={game}
        stories={stories}
        onOpenLevel={(target) =>
          onNavigate({
            game: game.id,
            section: "levels",
            levelId: target.id,
          })
        }
        onCreated={(nextGames, levelId, variantId) => {
          onGamesChange(nextGames);
          onNavigate({
            game: game.id,
            section: "levels",
            levelId,
            variantId,
          });
        }}
      />
    );
  }

  const persistNotes = async (nextNotes: AreaNote[]) => {
    if (!area) return;
    setNotes(nextNotes);
    try {
      if (mpMode === "guest") {
        await sendMutation("save_notes", area.id, { areaId: area.id, notes: nextNotes });
      } else {
        await saveNotes({ areaId: area.id, notes: nextNotes }, storageMode);
      }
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
    if (mpMode === "guest") {
      beforeImage = draftPick.beforeImage;
    } else {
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
    }

    const created: AreaNote = {
      id,
      createdAt: new Date().toISOString(),
      ...(mpMode === "guest" ? { author: displayName.trim() || "Guest" } : {}),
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
      const { area: revertedArea, notesFile } = await (mpMode === "guest"
        ? sendMutation<{ area: Area; notesFile: NotesFile }>("note_revert", area.id, { noteId })
        : revertNoteOnDisk(area.id, noteId));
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

  const visit: Visit = ({ stopId, look, point }) => {
    const viewer = viewerRef.current;
    if (!viewer || !area) return;
    if (stopId)
      viewer.selectStop(
        area.stops.findIndex((s) => s.id === stopId),
        look,
      );
    else if (point) {
      viewer.setMode("above");
      viewer.setOrbit({ target: point, dist: 12, pitch: 0.65 });
    }
    stageRef.current?.scrollIntoView({ block: "center" });
  };

  const canEditStops = Boolean(canEdit && area && (mpMode === "guest" || storageMode === "local"));

  const handleUpdateStop = async (
    stopId: string,
    patch: Partial<Pick<Stop, "name" | "text" | "at" | "look">>,
    summary: string,
    selectAfter = false,
  ) => {
    if (!area || !canEditStops) return;
    const stopIdx = area.stops.findIndex((s) => s.id === stopId);
    if (stopIdx < 0) return;
    const nextArea: Area = {
      ...area,
      stops: area.stops.map((s) => (s.id === stopId ? { ...s, ...patch } : s)),
    };
    pendingViewRef.current = {
      camera: viewerRef.current?.getCurrentCamera(),
      selectStopIndex: selectAfter ? stopIdx : undefined,
      selectedStop: stopIdx,
      lit: viewerState.lit,
      secrets: viewerState.secrets,
    };
    setArea(nextArea);
    try {
      if (mpMode === "guest") {
        await sendMutation("save_area", area.id, nextArea);
      } else {
        await saveAreaToDisk(nextArea, { summary });
      }
      setLoadError(null);
    } catch (err) {
      setLoadError(err instanceof Error ? err.message : "Could not save stop");
    }
  };

  const handleSetStopFromView = (stopId: string) => {
    const cam = viewerRef.current?.getCurrentCamera();
    if (!cam) return;
    const pose = stopPoseFromWalkCamera(cam, game.player?.eyeHeight ?? DEFAULT_PLAYER.eyeHeight);
    if (!pose) return;
    void handleUpdateStop(stopId, pose, "Updated stop view", true);
  };

  const handleOpenFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const text = await file.text();
      const parsed = JSON.parse(text) as Area;
      checkArea(parsed);
      showArea(parsed, await loadNotes(parsed.id));
    } catch (err) {
      setLoadError(err instanceof Error ? err.message : "Could not read area JSON");
    }
    e.target.value = "";
  };

  const handlePickVariant = async (variantId: string) => {
    if (!level || busyAction) return;
    setBusyAction(true);
    try {
      const nextGames = await (mpMode === "guest"
        ? sendMutation<Game[]>("level_pick", level.id, {
            gameId: game.id,
            levelId: level.id,
            variantId,
          })
        : pickLevelVariant(game.id, level.id, variantId));
      onGamesChange(nextGames);
      setLoadError(null);
      onNavigate({
        game: game.id,
        section: "levels",
        levelId: level.id,
        variantId,
      });
    } catch (err) {
      setLoadError(err instanceof Error ? err.message : "Could not lock in variant");
    } finally {
      setBusyAction(false);
    }
  };

  const handleUnpickVariant = async () => {
    if (!level || busyAction) return;
    setBusyAction(true);
    try {
      const nextGames = await (mpMode === "guest"
        ? sendMutation<Game[]>("level_unpick", level.id, { gameId: game.id, levelId: level.id })
        : unpickLevelVariant(game.id, level.id));
      onGamesChange(nextGames);
      setLoadError(null);
      onNavigate({
        game: game.id,
        section: "levels",
        levelId: level.id,
        compare: level.variants.length > 1 ? true : undefined,
      });
    } catch (err) {
      setLoadError(err instanceof Error ? err.message : "Could not unlock variant");
    } finally {
      setBusyAction(false);
    }
  };

  const handleDuplicateVariant = async (sourceId?: string) => {
    const targetId = sourceId ?? activeVariantId;
    if (!level || !targetId || busyAction) return;
    setBusyAction(true);
    try {
      const result =
        mpMode === "guest"
          ? await sendMutation<{ games: Game[]; variantId: string }>(
              "level_duplicate_variant",
              targetId,
              { gameId: game.id, levelId: level.id, sourceVariantId: targetId },
            )
          : await duplicateLevelVariant(game.id, level.id, targetId);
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

  const handleUpdateLevel = async (edit: { title?: string; brief?: string }) => {
    if (!level || busyAction) return;
    setBusyAction(true);
    try {
      const nextGames = await (mpMode === "guest"
        ? sendMutation<Game[]>("level_update", level.id, {
            gameId: game.id,
            levelId: level.id,
            ...edit,
          })
        : updateLevel(game.id, level.id, edit));
      onGamesChange(nextGames);
      setLoadError(null);
    } catch (err) {
      setLoadError(err instanceof Error ? err.message : "Could not update level");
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

  if (editing && area && level)
    return (
      <PieceEditor
        source={area}
        game={game}
        levelId={level.id}
        promises={promises}
        onClose={() => setEditing(false)}
        onSave={(games, variantId) => {
          onGamesChange(games);
          onNavigate({ game: game.id, section: "levels", levelId: level.id, variantId });
        }}
      />
    );
  const openNoteCount = notes.filter((n) => n.status !== "done").length;

  return (
    <div className="flex flex-col">
      <header className="flex flex-wrap items-start justify-between gap-4">
        <div className="min-w-0 flex-1 space-y-1">
          {level ? (
            <>
              <div className="flex flex-wrap items-center gap-2">
                <h1 className="min-w-0 font-heading text-3xl font-bold tracking-tight sm:text-4xl">
                  <InlineEdit
                    value={level.title}
                    required
                    disabled={busyAction || !canEdit}
                    ariaLabel="Edit level title"
                    onSave={(title) => void handleUpdateLevel({ title })}
                  />
                </h1>
                {compareMode ? (
                  <Badge variant="outline">Compare variants</Badge>
                ) : activeVariant && level.variants.length > 1 ? (
                  <Badge variant="outline">{activeVariant.label}</Badge>
                ) : null}
              </div>
              <div className="max-w-2xl text-sm text-muted-foreground sm:text-base">
                <InlineEdit
                  value={level.brief ?? ""}
                  multiline
                  disabled={busyAction || !canEdit}
                  placeholder="Add a description..."
                  ariaLabel="Edit level description"
                  onSave={(brief) => void handleUpdateLevel({ brief })}
                />
              </div>
            </>
          ) : (
            <>
              <h1 className="font-heading text-3xl font-bold tracking-tight sm:text-4xl">
                {area?.title ?? "Level"}
              </h1>
              <p className="max-w-2xl text-sm text-muted-foreground sm:text-base">
                {area?.brief ?? ""}
              </p>
            </>
          )}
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
          {level &&
            !compareMode &&
            area &&
            area.id === activeVariantId &&
            (canEdit ? (
              <Button size="sm" disabled={!!draftPick} onClick={() => setEditing(true)}>
                Edit pieces
              </Button>
            ) : (
              <Button
                size="sm"
                variant="outline"
                disabled={pendingMyRequests.edit}
                onClick={() => requestAccess("edit")}
              >
                <Lock data-icon="inline-start" />
                {pendingMyRequests.edit ? "Edit access requested…" : "Request edit access"}
              </Button>
            ))}
          {level ? (
            <VariantMenu
              variants={level.variants}
              activeId={activeVariantId}
              pickedId={level.picked}
              compareMode={compareMode}
              busy={busyAction}
              onSelect={(variantId) =>
                onNavigate({
                  game: game.id,
                  section: "levels",
                  levelId: level.id,
                  variantId,
                })
              }
              onCompare={() =>
                onNavigate({
                  game: game.id,
                  section: "levels",
                  levelId: level.id,
                  compare: true,
                })
              }
              onPick={(variantId) => void handlePickVariant(variantId)}
              onUnpick={() => void handleUnpickVariant()}
              onDuplicate={(variantId) => void handleDuplicateVariant(variantId)}
            />
          ) : null}
          <HotkeyTooltip label="Load an area JSON file">
            <Button variant="outline" size="sm" onClick={() => fileInputRef.current?.click()}>
              <FolderOpen data-icon="inline-start" />
              Open JSON
            </Button>
          </HotkeyTooltip>
          {!compareMode && area ? (
            <HotkeyTooltip label="Export standalone HTML" shortcut="shift+e">
              <Button variant="outline" size="sm" onClick={handleExportHtml}>
                <Download data-icon="inline-start" />
                Export HTML
              </Button>
            </HotkeyTooltip>
          ) : null}
        </div>
      </header>

      {compareMode && level ? (
        <CompareView
          player={game.player}
          world={world}
          levelOf={() => level.id}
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
          <main
            className={
              expanded
                ? "fixed inset-0 z-40 flex gap-4 bg-background p-3"
                : "mt-4 grid flex-1 grid-cols-1 gap-5 lg:grid-cols-[minmax(0,1fr)_340px]"
            }
          >
            <div
              className={`flex flex-col gap-3 ${expanded ? "min-w-0 flex-1 overflow-y-auto" : ""}`}
            >
              <div
                className={`relative ${expanded ? "min-h-[240px] flex-1" : "h-[64vh] min-h-[360px]"}`}
              >
                <div
                  ref={stageRef}
                  className="ld-stage isolate size-full rounded-md border border-border"
                  aria-label="3D level design sketch. Left-drag to orbit, right-drag or Shift-drag to pan, scroll to zoom, WASD to move. Click a spot to leave a note."
                />
                <NearbyHud area={area} notes={notes} nearby={nearby} />
                <HotkeyTooltip
                  label={expanded ? "Back to the page" : "Fill the window"}
                  shortcut="m"
                >
                  <Button
                    variant="secondary"
                    size="icon"
                    className="absolute top-2 right-2"
                    aria-label={expanded ? "Back to the page" : "Fill the window"}
                    onClick={() => setExpanded(!expanded)}
                  >
                    {expanded ? <Minimize2 /> : <Maximize2 />}
                  </Button>
                </HotkeyTooltip>
              </div>
              {!expanded &&
                report.gatePaths.map(({ door, path, secret }) => (
                  <div
                    key={door}
                    className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-border bg-muted/40 px-3 py-2 text-sm"
                  >
                    <div>
                      <strong className={secret ? "text-destructive" : undefined}>
                        {secret ? "Secret accessible before activation" : "Alternate route found"}
                      </strong>
                      <p className="text-muted-foreground">
                        You can walk around {door} while it’s closed.
                      </p>
                    </div>
                    <Button
                      size="sm"
                      variant="outline"
                      disabled={!!draftPick}
                      onClick={() => {
                        viewerRef.current?.walkFreely(report.player, path);
                        stageRef.current?.scrollIntoView({ block: "center" });
                      }}
                    >
                      <Footprints />
                      Try bypass
                    </Button>
                  </div>
                ))}
              <div className="flex flex-wrap items-end gap-2">
                <CameraModeToggle
                  mode={viewerState.onFoot ? undefined : viewerState.mode}
                  onChange={(mode) => viewerRef.current?.setMode(mode)}
                >
                  <HotkeyTooltip
                    label={
                      viewerState.onFoot
                        ? "Finish exploring"
                        : "Explore with the player's size and jump, from the selected stop"
                    }
                    shortcut={viewerState.onFoot ? "escape" : "f"}
                    side="top"
                  >
                    <Button
                      size="icon"
                      variant={viewerState.onFoot ? "default" : "outline"}
                      disabled={!!draftPick}
                      aria-label="Explore"
                      aria-pressed={viewerState.onFoot}
                      onClick={() => viewerRef.current?.walkFreely(report.player)}
                    >
                      <Footprints />
                    </Button>
                  </HotkeyTooltip>
                </CameraModeToggle>
                <HotkeyTooltip
                  label={
                    viewerState.playing ? "Pause tour" : "Play main route with a pause at each stop"
                  }
                  side="top"
                >
                  <Button
                    size="icon"
                    variant={viewerState.playing ? "default" : "outline"}
                    disabled={!!draftPick}
                    aria-label={viewerState.playing ? "Pause tour" : "Play tour"}
                    onClick={() => viewerRef.current?.toggleTour(report.player.walkSpeed)}
                  >
                    {viewerState.playing ? <Pause /> : <Play />}
                  </Button>
                </HotkeyTooltip>
                {report.profile && (
                  <RouteProfile
                    profile={report.profile}
                    limit={report.player.maxWalkBetweenStopsSec}
                    progress={viewerState.progress}
                    onChange={(t) => viewerRef.current?.setProgress(t)}
                  />
                )}
                <ButtonGroup aria-label="View">
                  <LightToggle
                    on={viewerState.lit}
                    onToggle={() => viewerRef.current?.setLit(!viewerState.lit)}
                    shortcut="l"
                  />
                  <SecretsToggle
                    on={viewerState.secrets}
                    onToggle={() => viewerRef.current?.setSecrets(!viewerState.secrets)}
                    shortcut="h"
                  />
                  <LabelsToggle
                    on={showLabels}
                    onToggle={() => setShowLabels(!showLabels)}
                    shortcut="p"
                  />
                </ButtonGroup>
              </div>
              {viewerState.onFoot ? (
                <p className="text-xs text-muted-foreground">
                  Recording movement locally · Leave Explore (Esc) to review your route and switches
                </p>
              ) : (
                lastWalk?.area === area && (
                  <PlaythroughReview
                    area={area}
                    run={lastWalk.run}
                    discard={() => setLastWalk(undefined)}
                    inspect={(frame, focus = true) => {
                      viewerRef.current?.inspectWalk(frame);
                      if (focus) stageRef.current?.scrollIntoView({ block: "center" });
                    }}
                  />
                )
              )}
              {!viewerState.onFoot && (
                <p className="text-xs text-muted-foreground">
                  {viewerState.mode === "walk"
                    ? "Drag to look · WASD / Q,E to move freely (Shift faster) · Scroll to step along route · Slider or stops snap back"
                    : "Left-drag to orbit · Right-drag or Shift+drag to pan · Scroll to zoom · WASD to move"}{" "}
                  ·{" "}
                  {mpMode !== "solo"
                    ? sidebarTab === "notes"
                      ? "Click a spot to leave a note · Alt+click to ping"
                      : "Click a spot to ping · Switch to Notes to annotate"
                    : "Click a spot to leave a note"}
                </p>
              )}
            </div>

            <aside
              className={
                !expanded
                  ? "flex flex-col gap-3"
                  : draftPick
                    ? "flex w-[340px] shrink-0 flex-col gap-3 overflow-y-auto"
                    : "hidden"
              }
            >
              <ButtonGroup aria-label="Sidebar panel">
                <HotkeyTooltip label="Stops list (J/K or 1-9)" shortcut="n">
                  <Button
                    variant={sidebarTab === "stops" ? "default" : "outline"}
                    size="sm"
                    aria-pressed={sidebarTab === "stops"}
                    onClick={() => setSidebarTab("stops")}
                  >
                    Stops ({area.stops.length})
                  </Button>
                </HotkeyTooltip>
                <HotkeyTooltip label="Spot notes" shortcut="n">
                  <Button
                    variant={sidebarTab === "notes" ? "default" : "outline"}
                    size="sm"
                    aria-pressed={sidebarTab === "notes"}
                    onClick={() => setSidebarTab("notes")}
                  >
                    <span className="size-1.5 rounded-full bg-chart-2" />
                    Notes ({openNoteCount > 0 ? `${openNoteCount} open` : notes.length})
                  </Button>
                </HotkeyTooltip>
              </ButtonGroup>

              {sidebarTab === "notes" ? (
                <NotesPanel
                  area={area}
                  notes={notes}
                  selectedNoteId={selectedNoteId}
                  storageMode={storageMode}
                  busyNoteId={busyNoteId}
                  draftPick={draftPick}
                  draftText={draftText}
                  draftInputRef={draftInputRef}
                  onDraftTextChange={setDraftText}
                  onSaveDraft={(e) => {
                    void handleSaveDraft(e);
                  }}
                  onCancelDraft={() => setDraftPick(null)}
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
                  <ol className="divide-y divide-border border-y border-border">
                    {area.stops.map((stop, idx) => {
                      const active = idx === viewerState.selectedStop;
                      return (
                        <li key={stop.id} className={active ? "bg-muted/50" : undefined}>
                          {active ? (
                            <div
                              aria-current="step"
                              className="flex w-full items-start gap-3 px-2 py-2.5 text-left"
                            >
                              <button
                                type="button"
                                aria-label={`Jump to stop ${idx + 1}`}
                                title="Jump to this stop"
                                className="rounded-full outline-none focus-visible:ring-2 focus-visible:ring-ring"
                                onClick={() => viewerRef.current?.selectStop(idx)}
                              >
                                <BeatDot slot={stopSlot(stop.kind)} label={idx + 1} />
                              </button>
                              <div className="min-w-0 flex-1">
                                <InlineEdit
                                  value={stop.name}
                                  required
                                  disabled={!canEditStops}
                                  ariaLabel={`Edit stop ${idx + 1} name`}
                                  className="font-medium text-foreground"
                                  onSave={(name) =>
                                    void handleUpdateStop(stop.id, { name }, "Renamed stop")
                                  }
                                />
                                <InlineEdit
                                  value={stop.text}
                                  multiline
                                  disabled={!canEditStops}
                                  placeholder="Add stop notes..."
                                  ariaLabel={`Edit stop ${idx + 1} description`}
                                  className="mt-1 text-sm text-muted-foreground"
                                  onSave={(text) =>
                                    void handleUpdateStop(stop.id, { text }, "Edited stop notes")
                                  }
                                />
                                {canEditStops ? (
                                  <div className="mt-2">
                                    <HotkeyTooltip
                                      label={
                                        viewerState.mode === "walk"
                                          ? "Set this stop's position and look direction from the current Walk it view"
                                          : "Switch to Walk it to set this stop's view"
                                      }
                                    >
                                      <Button
                                        variant="outline"
                                        size="xs"
                                        disabled={viewerState.mode !== "walk"}
                                        onClick={() => handleSetStopFromView(stop.id)}
                                      >
                                        <Camera className="size-3.5" />
                                        Use current view
                                      </Button>
                                    </HotkeyTooltip>
                                  </div>
                                ) : null}
                              </div>
                            </div>
                          ) : (
                            <button
                              type="button"
                              className="flex w-full items-start gap-3 px-2 py-2.5 text-left outline-none focus-visible:ring-2 focus-visible:ring-ring"
                              onClick={() => viewerRef.current?.selectStop(idx)}
                            >
                              <BeatDot slot={stopSlot(stop.kind)} label={idx + 1} />
                              <span className="min-w-0 flex-1">
                                <span className="block font-medium text-foreground">
                                  {stop.name}
                                </span>
                              </span>
                            </button>
                          )}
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
                  {area.exits?.length ? (
                    <div className="space-y-2 border-t border-border pt-3">
                      <h2 className="font-heading text-sm font-semibold uppercase tracking-wide text-muted-foreground">
                        Connections
                      </h2>
                      <ConnectionList
                        area={area}
                        focus={(id) => viewerRef.current?.focusExit(id)}
                      />
                    </div>
                  ) : null}
                </>
              )}
            </aside>
          </main>

          <section className="mt-8 border-t border-border pt-4 pb-8">
            <GeometryChecks report={report} playerSource={game.playerSource} visit={visit} />
            {worldFailure ? (
              <p role="status" className="mt-2 text-sm text-muted-foreground">
                Not checked against the world map: {worldFailure}
              </p>
            ) : null}
            <ReviewPanel
              game={game.id}
              area={area}
              report={report}
              openNotes={notes.filter((n) => n.status !== "done").length}
              visit={visit}
            />
          </section>
        </>
      ) : (
        <p className="mt-8 text-sm text-muted-foreground">Loading level...</p>
      )}
    </div>
  );
}
