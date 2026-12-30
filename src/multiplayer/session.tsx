import {
  createContext,
  type ReactNode,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { revertNoteOnDisk, saveAreaToDisk } from "@/annotations/api.ts";
import type { AreaNote, NotesFile } from "@/annotations/types.ts";
import { normalizePalette, type Palette } from "@/story/palette.ts";
import type { StoryEvent, StorySummary } from "@/story/types.ts";
import { keepSketch } from "@/workspace/api.ts";
import type { AppRoute, Game } from "@/workspace/types.ts";
import { changeWorld, redoWorld, undoWorld } from "@/world/api.ts";
import type { WorldChange } from "@/world/types.ts";
import { formatAgentContext, parseRoomInput } from "./mention.ts";
import {
  type CameraPose,
  type ChatPin,
  canPerformMutation,
  formatInviteUrl,
  type PeerInfo,
  type PeerMessage,
  type PeerPermissions,
  type PeerPing,
  type PeerPresence,
  type PeerView,
  parseInviteHash,
  randomToken,
  type Sketch,
  validateGuestNotesUpdate,
} from "./protocol.ts";
import { connectRoom, type RoomTransport } from "./transport.ts";
import {
  applyPermissions,
  type CapabilityAccess,
  type ConnectionEvent,
  type ConnectionState,
  connectionMode,
  type FollowState,
  FULL_ACCESS,
  hostPeerIdOf,
  isGuestConnection,
  isHostConnection,
  markRequested,
  reduceConnection,
  REVIEW_ACCESS,
  type SessionMode,
} from "./state.ts";

export type RoomFeedItem =
  | {
      kind: "chat";
      id: string;
      author: string;
      text: string;
      timestamp: string;
      pin?: ChatPin;
    }
  | {
      kind: "activity";
      id: string;
      author: string;
      summary: string;
      timestamp: string;
      undoKind?: "area" | "notes" | "story" | "world";
      targetId?: string;
    }
  | {
      kind: "access_request";
      id: string;
      peerId: string;
      author: string;
      requestKind: "edit" | "agent";
      timestamp: string;
      resolved?: boolean;
    }
  | {
      kind: "prompt_request";
      id: string;
      peerId: string;
      author: string;
      prompt: string;
      timestamp: string;
      view?: PeerView;
      status: "pending" | "approved" | "dismissed";
    }
  | {
      kind: "keep_request";
      id: string;
      author: string;
      sketchId: string;
      title: string;
      levelId?: string;
      timestamp: string;
      resolved?: boolean;
    };

type Mutation = Extract<PeerMessage, { type: "mutate" }>["action"];

interface MutationResult {
  data: unknown;
  summary: string;
  syncKind: "area" | "notes" | "story" | "world" | "game";
  undoKind?: "area" | "notes" | "story" | "world";
  /** What was changed, when it isn't the mutation's own target. */
  changedId?: string;
}

const PEER_COLORS = ["#f59e0b", "#38bdf8", "#a78bfa", "#34d399", "#fb7185", "#f97316"];
const NAME_STORAGE_KEY = "blockout:displayName";

function loadDisplayName(): string {
  try {
    return localStorage.getItem(NAME_STORAGE_KEY)?.trim() || "";
  } catch {
    return "";
  }
}

function colorFor(seed: string): string {
  let hash = 0;
  for (let i = 0; i < seed.length; i++) hash = (hash * 31 + seed.charCodeAt(i)) | 0;
  return PEER_COLORS[Math.abs(hash) % PEER_COLORS.length];
}

/** The variant whose camera belongs to a route, or none while comparing or away from a level. */
function openVariantOf(route: AppRoute, game: Game): string | undefined {
  if (route.section !== "levels" || route.compare) return undefined;
  const level = game.levels.find((l) => l.id === route.levelId);
  const only = level?.variants.length === 1 ? level.variants[0].id : undefined;
  return route.variantId ?? level?.picked ?? only;
}

function sameRoute(a?: AppRoute | null, b?: AppRoute | null): boolean {
  if (!a || !b) return false;
  if (a.game !== b.game || a.section !== b.section) return false;
  if (a.section === "levels" && b.section === "levels") {
    return (
      a.levelId === b.levelId &&
      a.variantId === b.variantId &&
      Boolean(a.compare) === Boolean(b.compare)
    );
  }
  if (a.section === "stories" && b.section === "stories") {
    return (
      a.storyId === b.storyId &&
      a.variantId === b.variantId &&
      Boolean(a.compare) === Boolean(b.compare) &&
      a.momentId === b.momentId
    );
  }
  return a.section === "world";
}

export interface MultiplayerContextValue {
  mode: SessionMode;
  connecting: boolean;
  error: string | null;
  displayName: string;
  setDisplayName: (name: string) => void;
  inviteUrl: string | null;
  agentHandle: string;
  peers: PeerInfo[];
  presences: Record<string, PeerPresence>;
  followingPeerId: string | null;
  setFollowingPeerId: (peerId: string | null) => void;
  followingHostRoute: boolean;
  rejoinHostRoute: () => void;
  bringEveryoneHere: () => void;
  /** Everyone may edit and use the agent. */
  fullAccess: boolean;
  myPermissions: PeerPermissions;
  pendingMyRequests: { edit: boolean; agent: boolean };
  roomFeed: RoomFeedItem[];
  remoteAgentState: unknown;
  syncVersion: number;
  startHosting: () => Promise<void>;
  joinRoomByUrl: (urlOrHash: string) => Promise<void>;
  leaveSession: () => void;
  setPeerPermission: (peerId: string, patch: Partial<PeerPermissions>) => void;
  dismissAccessRequest: (id: string) => void;
  setFullAccess: (allow: boolean) => void;
  requestAccess: (kind: "edit" | "agent") => void;
  sendRoomInput: (raw: string, options?: { forceAgent?: boolean; pin?: ChatPin }) => void;
  /** Posts a link to exactly what this person sees. */
  pinView: () => void;
  approvePromptRequest: (id: string) => void;
  dismissPromptRequest: (id: string) => void;
  publishPresence: (camera?: CameraPose) => void;
  publishAgentState: (state: unknown, event?: StoryEvent) => void;
  registerHostAgentPrompter: (fn: ((text: string) => Promise<boolean>) | null) => void;
  fetchRemoteResource: <T>(kind: "area" | "notes" | "story" | "world", id: string) => Promise<T>;
  sendMutation: <T = unknown>(action: Mutation, targetId: string, payload: unknown) => Promise<T>;
  /** The room's unsaved sketches, or this person's own when alone. */
  sketches: Sketch[];
  /** Keeps, applies or discards an unsaved sketch, through the host when a guest does it. */
  settleSketch: <T = unknown>(
    action: "sketch_keep" | "sketch_apply" | "sketch_discard",
    id: string,
    payload?: { levelId?: string },
  ) => Promise<T>;
  requestKeep: (sketch: Sketch, levelId?: string) => void;
  answerKeepRequest: (id: string, keep: boolean) => Promise<void>;
  undoActivity: (kind: "area" | "notes" | "story" | "world", targetId: string) => Promise<void>;
  jumpToPin: (pin: ChatPin) => void;
  latestJumpCamera: { pose: CameraPose; seq: number } | null;
  sendPing: (areaId: string, point: [number, number, number]) => void;
  latestPing: PeerPing | null;
}

const MultiplayerContext = createContext<MultiplayerContextValue | null>(null);

export function useMultiplayer(): MultiplayerContextValue {
  const ctx = useContext(MultiplayerContext);
  if (!ctx) throw new Error("useMultiplayer must be used inside MultiplayerProvider");
  return ctx;
}

interface ProviderProps {
  activeGame: Game;
  stories: StorySummary[];
  globalPalette: Palette;
  agentHandle: string;
  route: AppRoute;
  onNavigate: (route: AppRoute) => void;
  onRemoteGame: (
    game: Game,
    stories: StorySummary[],
    palette: Palette,
    agentHandle: string,
  ) => void;
  onLeaveRemoteGame: () => void;
  onRemoteAgentEvent: (event: StoryEvent) => void;
  onBumpChanges: () => void;
  sketches: Sketch[];
  onRoomSketches: (sketches: Sketch[]) => void;
  onSketchSettled: (id: string) => void;
  children: ReactNode;
}

export function MultiplayerProvider({
  activeGame,
  stories,
  globalPalette,
  agentHandle,
  route,
  onNavigate,
  onRemoteGame,
  onLeaveRemoteGame,
  onRemoteAgentEvent,
  onBumpChanges,
  sketches,
  onRoomSketches,
  onSketchSettled,
  children,
}: ProviderProps) {
  const [connection, setConnection] = useState<ConnectionState>({ status: "solo" });
  const [followState, setFollowState] = useState<FollowState>({ mode: "free" });
  const [access, setAccess] = useState<CapabilityAccess>(FULL_ACCESS);
  const [displayName, setDisplayNameState] = useState(() => loadDisplayName() || "Director");
  const [roomAgentHandle, setRoomAgentHandle] = useState(agentHandle);
  const [peers, setPeers] = useState<PeerInfo[]>([]);
  const [presences, setPresences] = useState<Record<string, PeerPresence>>({});
  const [fullAccess, setFullAccessState] = useState(false);
  const [roomFeed, setRoomFeed] = useState<RoomFeedItem[]>([]);
  const [remoteAgentState, setRemoteAgentState] = useState<unknown>(null);
  const [syncVersion, setSyncVersion] = useState(0);
  const [latestJumpCamera, setLatestJumpCamera] = useState<{
    pose: CameraPose;
    seq: number;
  } | null>(null);
  const [latestPing, setLatestPing] = useState<PeerPing | null>(null);

  const transportRef = useRef<RoomTransport | null>(null);
  const sessionSeqRef = useRef(0);
  const connectionRef = useRef<ConnectionState>(connection);
  const followRef = useRef<FollowState>(followState);
  const peersRef = useRef<PeerInfo[]>(peers);
  const fullAccessRef = useRef(fullAccess);
  const sketchesRef = useRef(sketches);
  const latestAgentStateRef = useRef<unknown>(null);
  const hostPrompterRef = useRef<((text: string) => Promise<boolean>) | null>(null);
  const routeRef = useRef(route);
  const gameRef = useRef(activeGame);
  const storiesRef = useRef(stories);
  const paletteRef = useRef(globalPalette);
  const agentHandleRef = useRef(agentHandle);
  const nameRef = useRef(displayName);
  const feedRef = useRef(roomFeed);
  const pendingRequests = useRef(
    new Map<string, { resolve: (v: unknown) => void; reject: (e: Error) => void }>(),
  );
  const hostReadyWaiters = useRef<
    Array<{ resolve: (peerId: string) => void; reject: (e: Error) => void }>
  >([]);
  const lastSyncedRouteRef = useRef<AppRoute | null>(null);
  const latestLocalCameraRef = useRef<CameraPose | null>(null);

  const dispatchConnection = useCallback((event: ConnectionEvent) => {
    const next = reduceConnection(connectionRef.current, event);
    connectionRef.current = next;
    setConnection(next);
  }, []);

  const updateFollow = useCallback((next: FollowState) => {
    followRef.current = next;
    setFollowState(next);
  }, []);

  const mode = connectionMode(connection);
  const connecting = connection.status === "starting_host" || connection.status === "joining_guest";
  const inviteUrl = "inviteUrl" in connection ? connection.inviteUrl : null;
  const error = "error" in connection && connection.error ? connection.error : null;
  const followingPeerId = followState.mode === "peer_camera" ? followState.peerId : null;
  const followingHostRoute = followState.mode === "host_route";
  const myPermissions = useMemo<PeerPermissions>(
    () => ({
      canEdit: access.edit === "granted",
      canPromptAgent: access.agent === "granted",
    }),
    [access],
  );
  const pendingMyRequests = useMemo(
    () => ({
      edit: access.edit === "requested",
      agent: access.agent === "requested",
    }),
    [access],
  );

  const setFollowingPeerId = useCallback(
    (peerId: string | null) => {
      updateFollow(peerId ? { mode: "peer_camera", peerId } : { mode: "free" });
    },
    [updateFollow],
  );

  useEffect(() => {
    peersRef.current = peers;
    fullAccessRef.current = fullAccess;
    sketchesRef.current = sketches;
    routeRef.current = route;
    gameRef.current = activeGame;
    storiesRef.current = stories;
    paletteRef.current = globalPalette;
    agentHandleRef.current = agentHandle;
    nameRef.current = displayName;
    feedRef.current = roomFeed;
  });

  const broadcastPeers = useCallback((nextPeers: PeerInfo[], nextFullAccess: boolean) => {
    transportRef.current?.sendMessage({
      type: "peers",
      peers: nextPeers,
      allowAllEdit: nextFullAccess,
      agentHandle: agentHandleRef.current,
    });
  }, []);

  /** The host's list of people is the one everyone shows, and edits are signed with its names. */
  const renamePeer = useCallback(
    (peerId: string, name: string) => {
      const known = peersRef.current.find((p) => p.peerId === peerId);
      if (!isHostConnection(connectionRef.current) || !known || known.name === name) return;
      const nextPeers = peersRef.current.map((p) => (p.peerId === peerId ? { ...p, name } : p));
      peersRef.current = nextPeers;
      setPeers(nextPeers);
      broadcastPeers(nextPeers, fullAccessRef.current);
    },
    [broadcastPeers],
  );

  const handleRemotePresence = useCallback(
    (presence: PeerPresence, peerId: string) => {
      setPresences((prev) => ({ ...prev, [peerId]: presence }));
      renamePeer(peerId, presence.name);
      const follow = followRef.current;
      const followCamera = follow.mode === "peer_camera" && follow.peerId === peerId;
      const followRoute =
        followCamera ||
        (follow.mode === "host_route" && hostPeerIdOf(connectionRef.current) === peerId);
      if (!followRoute) return;
      if (presence.route) {
        const nextRoute = presence.route as AppRoute;
        if (!sameRoute(nextRoute, routeRef.current)) {
          lastSyncedRouteRef.current = nextRoute;
          onNavigate(nextRoute);
        }
      }
      if (followCamera && presence.camera) {
        const cam = presence.camera;
        setLatestJumpCamera((prev) => ({ pose: cam, seq: (prev?.seq ?? 0) + 1 }));
      }
    },
    [onNavigate, renamePeer],
  );

  const selfName = useCallback(
    () =>
      nameRef.current.trim() || (isHostConnection(connectionRef.current) ? "Director" : "Guest"),
    [],
  );

  /** What this person is looking at, down to the camera while a single level is open. */
  const currentView = useCallback((): PeerView => {
    const camera = latestLocalCameraRef.current;
    const matches = camera?.areaId === openVariantOf(routeRef.current, gameRef.current);
    return { route: routeRef.current, camera: camera && matches ? camera : undefined };
  }, []);

  const publishPresence = useCallback(
    (camera?: CameraPose) => {
      const transport = transportRef.current;
      if (!transport) return;
      if (camera) latestLocalCameraRef.current = camera;
      transport.sendPresence({
        name: selfName(),
        color: colorFor(transport.selfId),
        route: routeRef.current,
        camera,
      });
    },
    [selfName],
  );

  const setDisplayName = useCallback(
    (next: string) => {
      const clean = next.slice(0, 40);
      setDisplayNameState(clean);
      nameRef.current = clean;
      const transport = transportRef.current;
      if (transport) {
        publishPresence();
        renamePeer(transport.selfId, selfName());
      }
      try {
        localStorage.setItem(NAME_STORAGE_KEY, clean.trim());
      } catch {
        // Ignore storage errors.
      }
    },
    [publishPresence, renamePeer, selfName],
  );

  const appendFeed = useCallback((item: RoomFeedItem) => {
    setRoomFeed((prev) => [...prev.slice(-120), item]);
  }, []);

  const executeHostMutation = useCallback(
    async (
      author: string,
      action: Mutation,
      targetId: string,
      payload: unknown,
      isGuest = false,
    ): Promise<MutationResult> => {
      // The room shares one game; the host's others stay private.
      const sharedGames = <T extends { games?: Game[] }>(body: T): T =>
        isGuest
          ? { ...body, games: body.games?.filter(({ id }) => id === gameRef.current.id) }
          : body;
      const qs = (summary: string) =>
        `author=${encodeURIComponent(author)}&summary=${encodeURIComponent(summary)}`;

      switch (action) {
        case "save_notes": {
          let nextPayload = payload as NotesFile;
          if (isGuest) {
            const existingRes = await fetch(`/api/notes/${encodeURIComponent(targetId)}`, {
              cache: "no-store",
            });
            const existingNotes: AreaNote[] = existingRes.ok
              ? (((await existingRes.json()) as NotesFile).notes ?? [])
              : [];
            const checked = validateGuestNotesUpdate(
              existingNotes,
              nextPayload.notes ?? [],
              author,
            );
            if (!checked.ok) throw new Error(checked.error);
            nextPayload = { areaId: targetId, notes: checked.notes };
          }
          const summary = "Updated notes";
          const res = await fetch(`/api/notes/${encodeURIComponent(targetId)}?${qs(summary)}`, {
            method: "PUT",
            headers: { "content-type": "application/json" },
            body: JSON.stringify(nextPayload),
          });
          if (!res.ok) throw new Error(`Failed to save notes (${res.status})`);
          return { data: nextPayload, summary, syncKind: "notes", undoKind: "notes" };
        }
        case "save_area": {
          const summary = "Edited level pieces";
          const res = await fetch(`/api/area/${encodeURIComponent(targetId)}?${qs(summary)}`, {
            method: "PUT",
            headers: { "content-type": "application/json" },
            body: JSON.stringify(payload),
          });
          if (!res.ok) throw new Error(`Failed to save level (${res.status})`);
          return { data: payload, summary, syncKind: "area", undoKind: "area" };
        }
        case "level_keep": {
          const res = await fetch("/api/level/keep", {
            method: "POST",
            headers: { "content-type": "application/json" },
            body: JSON.stringify(payload),
          });
          const body = (await res.json()) as { games?: Game[]; error?: string };
          if (!res.ok) throw new Error(body.error ?? `Save variant failed (${res.status})`);
          return {
            data: sharedGames(body),
            summary: "Saved edited level variant",
            syncKind: "game",
          };
        }
        case "story_update":
        case "story_change_draft":
        case "story_pick":
        case "story_unpick":
        case "story_duplicate":
        case "story_expand_beat":
        case "story_link_level":
        case "story_undo":
        case "story_redo": {
          const pathMap: Record<string, string> = {
            story_update: "/api/story/update",
            story_change_draft: "/api/story/change-draft",
            story_pick: "/api/story/pick",
            story_unpick: "/api/story/unpick",
            story_duplicate: "/api/story/duplicate",
            story_expand_beat: "/api/story/expand-beat",
            story_link_level: "/api/story/link-level",
            story_undo: "/api/story/undo",
            story_redo: "/api/story/redo",
          };
          const res = await fetch(`${pathMap[action]}?id=${encodeURIComponent(targetId)}`, {
            method: "POST",
            headers: { "content-type": "application/json" },
            body: JSON.stringify(payload ?? {}),
          });
          const body = (await res.json()) as { error?: string };
          if (!res.ok) throw new Error(body.error ?? `Story edit failed (${res.status})`);
          const stepped = { story_undo: "Undid", story_redo: "Redid" }[action as string];
          return {
            data: body,
            summary: stepped ? `${stepped} storyboard edit` : "Edited storyboard",
            syncKind: "story",
            undoKind: stepped ? undefined : "story",
          };
        }
        case "world_change":
        case "world_undo":
        case "world_redo": {
          const step = { world_undo: undoWorld, world_redo: redoWorld }[action as string];
          const data = step
            ? await step(targetId)
            : await changeWorld(targetId, payload as WorldChange);
          return {
            data,
            summary: !step
              ? "Edited the world map"
              : `${action === "world_undo" ? "Undid" : "Redid"} world edit`,
            syncKind: "world",
            undoKind: step ? undefined : "world",
          };
        }
        case "level_duplicate_variant": {
          const res = await fetch("/api/level/duplicate", {
            method: "POST",
            headers: { "content-type": "application/json" },
            body: JSON.stringify(payload),
          });
          const body = (await res.json()) as { games?: Game[]; error?: string };
          if (!res.ok) throw new Error(body.error ?? `Duplicate failed (${res.status})`);
          return { data: sharedGames(body), summary: "Duplicated level variant", syncKind: "game" };
        }
        case "level_pick":
        case "level_unpick":
        case "level_update":
        case "level_story": {
          const [path, summary] = {
            level_pick: ["pick", "Locked in a level variant"],
            level_unpick: ["unpick", "Unlocked a level"],
            level_update: ["update", "Edited a level's title or description"],
            level_story: ["story", "Changed a level's storyboard"],
          }[action];
          const res = await fetch(`/api/level/${path}`, {
            method: "POST",
            headers: { "content-type": "application/json" },
            body: JSON.stringify(payload),
          });
          const body = (await res.json()) as Game[] | { error?: string };
          if (!Array.isArray(body)) throw new Error(body.error ?? `Level edit failed`);
          return { data: sharedGames({ games: body }).games, summary, syncKind: "game" };
        }
        case "note_revert": {
          const { noteId } = payload as { noteId: string };
          const data = await revertNoteOnDisk(targetId, noteId);
          return { data, summary: "Reverted a note's changes", syncKind: "area" };
        }
        case "sketch_keep":
        case "sketch_apply":
        case "sketch_discard": {
          const sketch = sketchesRef.current.find(({ area }) => area.id === targetId);
          if (!sketch) throw new Error("Someone already kept or discarded this sketch");
          const { area, game, source } = sketch;
          let result: MutationResult = {
            data: null,
            summary: `Discarded “${area.title}”`,
            syncKind: "game",
          };
          if (action === "sketch_keep") {
            const { levelId } = (payload ?? {}) as { levelId?: string };
            const kept = await keepSketch(game, levelId, area);
            result = { data: sharedGames(kept), summary: `Kept “${area.title}”`, syncKind: "game" };
          } else if (action === "sketch_apply") {
            if (!source) throw new Error("This sketch has no source to change");
            const summary = `Applied “${area.title}”`;
            await saveAreaToDisk({ ...area, id: source }, { summary, author });
            result = {
              data: null,
              summary,
              syncKind: "area",
              undoKind: "area",
              changedId: source,
            };
          }
          onSketchSettled(targetId);
          return result;
        }
        case "history_undo": {
          const { kind } = (payload ?? {}) as { kind?: "area" | "notes" };
          const k = kind === "notes" ? "notes" : "area";
          const res = await fetch(`/api/history/${k}/${encodeURIComponent(targetId)}/undo`, {
            method: "POST",
            headers: { "content-type": "application/json" },
            body: "{}",
          });
          const body = (await res.json()) as { restored?: unknown; error?: string };
          if (!res.ok) throw new Error(body.error ?? `Undo failed (${res.status})`);
          return { data: body.restored, summary: `Undid ${k} change`, syncKind: k };
        }
      }
    },
    [onSketchSettled],
  );

  /** Tells the room about a change the host made, for itself or for a guest. */
  const announceMutation = useCallback(
    (author: string, targetId: string, result: MutationResult) => {
      const activity: PeerMessage = {
        type: "activity",
        id: randomToken(8),
        author,
        summary: result.summary.slice(0, 200),
        timestamp: new Date().toISOString(),
        undoKind: result.undoKind,
        targetId: result.changedId ?? targetId,
      };
      const transport = transportRef.current;
      if (transport) {
        appendFeed({ kind: "activity", ...activity });
        transport.sendMessage(activity);
        transport.sendMessage({
          type: "sync_update",
          kind: result.syncKind,
          id: targetId,
          data: null,
        });
      }
      setSyncVersion((v) => v + 1);
      onBumpChanges();
    },
    [appendFeed, onBumpChanges],
  );

  /** Runs an agent prompt on the host, with what the room was just talking about. */
  const promptHostAgent = useCallback((author: string, prompt: string, view?: PeerView) => {
    const recentChat = feedRef.current.filter((item) => item.kind === "chat");
    void hostPrompterRef.current?.(formatAgentContext(author, prompt, recentChat, view));
  }, []);

  const handleMessage = useCallback(
    async (msg: PeerMessage, peerId: string) => {
      const transport = transportRef.current;
      if (!transport) return;

      if (msg.type === "ping") {
        setLatestPing({
          id: msg.id,
          areaId: msg.areaId,
          point: msg.point,
          author: msg.author,
          color: msg.color,
        });
        return;
      }

      if (msg.type === "bring_all") {
        const sender = peersRef.current.find((p) => p.peerId === peerId);
        if (sender && sender.role !== "host" && !sender.permissions.canEdit) return;
        const nextRoute = msg.route as AppRoute;
        lastSyncedRouteRef.current = nextRoute;
        if (hostPeerIdOf(connectionRef.current) === peerId) {
          updateFollow({ mode: "host_route" });
        }
        onNavigate(nextRoute);
        if (msg.camera) {
          const cam = msg.camera;
          setLatestJumpCamera((prev) => ({ pose: cam, seq: (prev?.seq ?? 0) + 1 }));
        }
        appendFeed({
          kind: "activity",
          id: randomToken(8),
          author: msg.author,
          summary: "brought everyone to their view",
          timestamp: new Date().toISOString(),
        });
        return;
      }

      if (isHostConnection(connectionRef.current)) {
        switch (msg.type) {
          case "hello": {
            const guestPermissions: PeerPermissions = {
              canEdit: fullAccessRef.current,
              canPromptAgent: fullAccessRef.current,
            };
            const guestInfo: PeerInfo = {
              peerId,
              name: msg.name,
              color: colorFor(peerId),
              role: "guest",
              permissions: guestPermissions,
            };
            const nextPeers = [...peersRef.current.filter((p) => p.peerId !== peerId), guestInfo];
            setPeers(nextPeers);
            transport.sendMessage(
              {
                type: "welcome",
                game: gameRef.current,
                stories: storiesRef.current,
                globalPalette: paletteRef.current,
                agentHandle: agentHandleRef.current,
                hostRoute: routeRef.current,
                allowAllEdit: fullAccessRef.current,
                permissions: guestPermissions,
                peers: nextPeers,
                agentState: latestAgentStateRef.current ?? undefined,
                sketches: sketchesRef.current,
                history: feedRef.current
                  .filter((item) => item.kind === "chat" || item.kind === "activity")
                  .map((item) =>
                    item.kind === "chat"
                      ? { ...item, type: "chat" }
                      : { ...item, type: "activity" },
                  ),
              },
              peerId,
            );
            broadcastPeers(nextPeers, fullAccessRef.current);
            appendFeed({
              kind: "activity",
              id: randomToken(8),
              author: msg.name,
              summary: "joined the room",
              timestamp: new Date().toISOString(),
            });
            return;
          }
          case "chat": {
            appendFeed({ kind: "chat", ...msg });
            return;
          }
          case "request_access": {
            appendFeed({
              kind: "access_request",
              id: randomToken(8),
              peerId,
              author: msg.author,
              requestKind: msg.kind,
              timestamp: new Date().toISOString(),
            });
            return;
          }
          case "agent_prompt": {
            const peer = peersRef.current.find((p) => p.peerId === peerId);
            const allowed = Boolean(peer?.permissions.canPromptAgent);
            const status = allowed ? "approved" : "pending";
            const statusMsg: PeerMessage = {
              type: "agent_prompt_status",
              id: msg.id,
              peerId,
              author: msg.author,
              prompt: msg.prompt,
              timestamp: msg.timestamp,
              status,
            };
            appendFeed({ kind: "prompt_request", ...statusMsg, view: msg.view });
            transport.sendMessage(statusMsg);
            if (allowed) promptHostAgent(msg.author, msg.prompt, msg.view);
            return;
          }
          case "request_keep": {
            const sketch = sketchesRef.current.find(({ area }) => area.id === msg.sketchId);
            if (!sketch) return;
            appendFeed({
              kind: "keep_request",
              id: randomToken(8),
              author: peersRef.current.find((p) => p.peerId === peerId)?.name ?? "Guest",
              sketchId: msg.sketchId,
              title: sketch.area.title,
              levelId: msg.levelId,
              timestamp: new Date().toISOString(),
            });
            return;
          }
          case "fetch_resource": {
            try {
              const url =
                msg.kind === "area"
                  ? `/api/area/${encodeURIComponent(msg.id)}`
                  : msg.kind === "notes"
                    ? `/api/notes/${encodeURIComponent(msg.id)}`
                    : `/api/${msg.kind}?id=${encodeURIComponent(msg.id)}`;
              const res = await fetch(url, { cache: "no-store" });
              if (!res.ok) throw new Error(`Resource ${msg.kind}/${msg.id} not found`);
              const data = await res.json();
              transport.sendMessage(
                {
                  type: "resource_data",
                  requestId: msg.requestId,
                  kind: msg.kind,
                  id: msg.id,
                  data,
                },
                peerId,
              );
            } catch (err) {
              transport.sendMessage(
                {
                  type: "resource_data",
                  requestId: msg.requestId,
                  kind: msg.kind,
                  id: msg.id,
                  error: err instanceof Error ? err.message : "Failed to load resource",
                },
                peerId,
              );
            }
            return;
          }
          case "mutate": {
            const peer = peersRef.current.find((p) => p.peerId === peerId);
            const perms = peer?.permissions ?? { canEdit: false, canPromptAgent: false };
            if (!canPerformMutation(perms, msg.action)) {
              transport.sendMessage(
                {
                  type: "mutate_result",
                  requestId: msg.requestId,
                  ok: false,
                  error: "Edit access is required. Request edit access from the host.",
                },
                peerId,
              );
              return;
            }
            try {
              const author = peer?.name ?? "Guest";
              const result = await executeHostMutation(
                author,
                msg.action,
                msg.targetId,
                msg.payload,
                true,
              );
              transport.sendMessage(
                { type: "mutate_result", requestId: msg.requestId, ok: true, data: result.data },
                peerId,
              );
              announceMutation(author, msg.targetId, result);
            } catch (err) {
              transport.sendMessage(
                {
                  type: "mutate_result",
                  requestId: msg.requestId,
                  ok: false,
                  error: err instanceof Error ? err.message : "Mutation failed",
                },
                peerId,
              );
            }
            return;
          }
        }
        return;
      }

      if (isGuestConnection(connectionRef.current)) {
        switch (msg.type) {
          case "welcome": {
            dispatchConnection({ type: "guest_welcome", hostPeerId: peerId });
            const waiters = hostReadyWaiters.current.splice(0);
            for (const waiter of waiters) waiter.resolve(peerId);
            setAccess((prev) => applyPermissions(prev, msg.permissions));
            setFullAccessState(msg.allowAllEdit);
            setPeers(msg.peers);
            setRoomAgentHandle(msg.agentHandle);
            if (msg.agentState !== undefined) setRemoteAgentState(msg.agentState);
            onRoomSketches(msg.sketches);
            setRoomFeed((prev) => {
              const seen = new Set(prev.map((item) => item.id));
              const earlier = msg.history
                .filter((item) => !seen.has(item.id))
                .map((item): RoomFeedItem =>
                  item.type === "chat" ? { kind: "chat", ...item } : { kind: "activity", ...item },
                );
              return [...earlier, ...prev];
            });
            onRemoteGame(
              msg.game as Game,
              msg.stories as StorySummary[],
              normalizePalette(msg.globalPalette),
              msg.agentHandle,
            );
            updateFollow({ mode: "host_route" });
            if (msg.hostRoute) {
              const targetRoute = msg.hostRoute as AppRoute;
              lastSyncedRouteRef.current = targetRoute;
              onNavigate(targetRoute);
            }
            setSyncVersion((v) => v + 1);
            return;
          }
          case "peers": {
            setPeers(msg.peers);
            setFullAccessState(msg.allowAllEdit);
            setRoomAgentHandle(msg.agentHandle);
            const me = msg.peers.find((p) => p.peerId === transport.selfId);
            if (me) setAccess((prev) => applyPermissions(prev, me.permissions));
            return;
          }
          case "chat": {
            appendFeed({ kind: "chat", ...msg });
            return;
          }
          case "activity": {
            appendFeed({ kind: "activity", ...msg });
            return;
          }
          case "agent_prompt_status": {
            setRoomFeed((prev) => {
              const exists = prev.some((i) => i.kind === "prompt_request" && i.id === msg.id);
              if (exists) {
                return prev.map((i) =>
                  i.kind === "prompt_request" && i.id === msg.id ? { ...i, status: msg.status } : i,
                );
              }
              return [...prev.slice(-120), { kind: "prompt_request", ...msg }];
            });
            return;
          }
          case "agent_state": {
            setRemoteAgentState(msg.state);
            const event = msg.event as StoryEvent | undefined;
            // The host shares its list of sketches itself.
            if (event && event.type !== "sketch") onRemoteAgentEvent(event);
            return;
          }
          case "sketches": {
            onRoomSketches(msg.sketches);
            return;
          }
          case "resource_data": {
            const pending = pendingRequests.current.get(msg.requestId);
            if (!pending) return;
            pendingRequests.current.delete(msg.requestId);
            if (msg.error) pending.reject(new Error(msg.error));
            else pending.resolve(msg.data);
            return;
          }
          case "mutate_result": {
            const pending = pendingRequests.current.get(msg.requestId);
            if (!pending) return;
            pendingRequests.current.delete(msg.requestId);
            if (!msg.ok) pending.reject(new Error(msg.error ?? "Edit rejected by host"));
            else pending.resolve(msg.data);
            return;
          }
          case "sync_update": {
            if (msg.kind === "game" && msg.data && typeof msg.data === "object") {
              const payload = msg.data as {
                game?: Game;
                stories?: StorySummary[];
                globalPalette?: Palette;
                agentHandle?: string;
              };
              if (payload.game) {
                onRemoteGame(
                  payload.game,
                  payload.stories ?? storiesRef.current,
                  payload.globalPalette ?? paletteRef.current,
                  payload.agentHandle ?? agentHandleRef.current,
                );
              }
            }
            setSyncVersion((v) => v + 1);
            onBumpChanges();
            return;
          }
        }
      }
    },
    [
      announceMutation,
      appendFeed,
      broadcastPeers,
      dispatchConnection,
      executeHostMutation,
      onBumpChanges,
      onNavigate,
      onRemoteAgentEvent,
      onRemoteGame,
      onRoomSketches,
      promptHostAgent,
      updateFollow,
    ],
  );

  const resetSession = useCallback(() => {
    sessionSeqRef.current += 1;
    dispatchConnection({ type: "leave" });
    transportRef.current?.leave();
    transportRef.current = null;
    for (const waiter of hostReadyWaiters.current.splice(0)) {
      waiter.reject(new Error("Left multiplayer session"));
    }
    for (const [, pending] of pendingRequests.current) {
      pending.reject(new Error("Left multiplayer session"));
    }
    pendingRequests.current.clear();
    setPeers([]);
    setPresences({});
    updateFollow({ mode: "free" });
    lastSyncedRouteRef.current = null;
    latestLocalCameraRef.current = null;
    setLatestPing(null);
    setRoomFeed([]);
    setRemoteAgentState(null);
    setAccess(FULL_ACCESS);
    setRoomAgentHandle(agentHandleRef.current);
  }, [dispatchConnection, updateFollow]);

  const leaveSession = useCallback(() => {
    const wasGuest = isGuestConnection(connectionRef.current);
    resetSession();
    if (window.location.hash.includes("room=")) {
      window.history.replaceState(null, "", `${window.location.pathname}${window.location.search}`);
    }
    if (wasGuest) onLeaveRemoteGame();
  }, [onLeaveRemoteGame, resetSession]);

  const startHosting = useCallback(async () => {
    if (transportRef.current || connectionRef.current.status !== "solo") leaveSession();
    const seq = ++sessionSeqRef.current;
    const roomId = randomToken(10);
    const key = randomToken(24);
    dispatchConnection({ type: "start_host" });
    try {
      const transport = await connectRoom({
        roomId,
        key,
        onPeerJoin: () => {
          // Guest sends "hello" on join.
        },
        onPeerLeave: (peerId) => {
          if (seq !== sessionSeqRef.current) return;
          const leaving = peersRef.current.find((p) => p.peerId === peerId);
          const next = peersRef.current.filter((p) => p.peerId !== peerId);
          setPeers(next);
          setPresences((prev) => {
            const copy = { ...prev };
            delete copy[peerId];
            return copy;
          });
          broadcastPeers(next, fullAccessRef.current);
          if (leaving) {
            appendFeed({
              kind: "activity",
              id: randomToken(8),
              author: leaving.name,
              summary: "left the room",
              timestamp: new Date().toISOString(),
            });
          }
        },
        onMessage: (msg, peerId) => {
          if (seq !== sessionSeqRef.current) return;
          void handleMessage(msg, peerId);
        },
        onPresence: (presence, peerId) => {
          if (seq !== sessionSeqRef.current) return;
          handleRemotePresence(presence, peerId);
        },
        onError: (msg) => {
          if (seq !== sessionSeqRef.current) return;
          dispatchConnection({ type: "error", message: msg });
        },
      });
      if (seq !== sessionSeqRef.current) {
        transport.leave();
        return;
      }
      transportRef.current = transport;
      const hostInfo: PeerInfo = {
        peerId: transport.selfId,
        name: nameRef.current.trim() || "Director",
        color: colorFor(transport.selfId),
        role: "host",
        permissions: { canEdit: true, canPromptAgent: true },
      };
      setPeers([hostInfo]);
      setAccess(FULL_ACCESS);
      dispatchConnection({
        type: "host_ready",
        inviteUrl: formatInviteUrl(window.location.href, roomId, key),
      });
    } catch (err) {
      if (seq !== sessionSeqRef.current) return;
      dispatchConnection({
        type: "error",
        message: err instanceof Error ? err.message : "Could not start room",
      });
    }
  }, [
    appendFeed,
    broadcastPeers,
    dispatchConnection,
    handleMessage,
    handleRemotePresence,
    leaveSession,
  ]);

  const joinRoomByUrl = useCallback(
    async (urlOrHash: string) => {
      const hashPart = urlOrHash.includes("#")
        ? urlOrHash.slice(urlOrHash.indexOf("#"))
        : urlOrHash;
      const invite = parseInviteHash(hashPart);
      if (!invite) {
        dispatchConnection({
          type: "error",
          message: "That isn't a valid room code. Copy it again and retry.",
        });
        return;
      }
      if (transportRef.current || connectionRef.current.status !== "solo") resetSession();
      const seq = ++sessionSeqRef.current;
      const guestName = loadDisplayName() || "Guest";
      if (nameRef.current === "Director") setDisplayName(guestName);
      const nextInviteUrl = formatInviteUrl(window.location.href, invite.roomId, invite.key);
      dispatchConnection({ type: "start_guest", inviteUrl: nextInviteUrl });
      setAccess(REVIEW_ACCESS);
      try {
        const transport = await connectRoom({
          roomId: invite.roomId,
          key: invite.key,
          onPeerJoin: (peerId, activeTransport) => {
            if (seq !== sessionSeqRef.current) return;
            activeTransport.sendMessage(
              { type: "hello", name: (nameRef.current.trim() || guestName).slice(0, 40) },
              peerId,
            );
          },
          onPeerLeave: (peerId) => {
            if (seq !== sessionSeqRef.current) return;
            setPresences((prev) => {
              const copy = { ...prev };
              delete copy[peerId];
              return copy;
            });
            if (peerId === hostPeerIdOf(connectionRef.current)) {
              dispatchConnection({ type: "error", message: "Host ended the session" });
            }
          },
          onMessage: (msg, peerId) => {
            if (seq !== sessionSeqRef.current) return;
            void handleMessage(msg, peerId);
          },
          onPresence: (presence, peerId) => {
            if (seq !== sessionSeqRef.current) return;
            handleRemotePresence(presence, peerId);
          },
          onError: (msg) => {
            if (seq !== sessionSeqRef.current) return;
            dispatchConnection({ type: "error", message: msg });
          },
        });
        if (seq !== sessionSeqRef.current) {
          transport.leave();
          return;
        }
        transportRef.current = transport;
      } catch (err) {
        if (seq !== sessionSeqRef.current) return;
        dispatchConnection({
          type: "error",
          message: err instanceof Error ? err.message : "Could not join room",
        });
      }
    },
    [dispatchConnection, handleMessage, handleRemotePresence, resetSession, setDisplayName],
  );

  const joinRoomByUrlRef = useRef(joinRoomByUrl);
  useEffect(() => {
    joinRoomByUrlRef.current = joinRoomByUrl;
  });

  // Auto-join on mount or when the invite hash changes (#room=...&key=...), and clean up only on unmount.
  useEffect(() => {
    const hash = window.location.hash;
    const timer = hash.includes("room=")
      ? window.setTimeout(() => {
          void joinRoomByUrlRef.current(hash);
        }, 0)
      : null;
    const onHashChange = () => {
      const nextHash = window.location.hash;
      const nextInvite = parseInviteHash(nextHash);
      if (!nextInvite) return;
      const currentUrl =
        "inviteUrl" in connectionRef.current ? connectionRef.current.inviteUrl : null;
      const currentInvite = currentUrl
        ? parseInviteHash(currentUrl.slice(currentUrl.indexOf("#")))
        : null;
      if (
        currentInvite &&
        currentInvite.roomId === nextInvite.roomId &&
        currentInvite.key === nextInvite.key
      ) {
        return;
      }
      void joinRoomByUrlRef.current(nextHash);
    };
    window.addEventListener("hashchange", onHashChange);
    return () => {
      if (timer !== null) window.clearTimeout(timer);
      window.removeEventListener("hashchange", onHashChange);
      sessionSeqRef.current += 1;
      transportRef.current?.leave();
      transportRef.current = null;
    };
  }, []);

  const setPeerPermission = useCallback(
    (peerId: string, patch: Partial<PeerPermissions>) => {
      if (!isHostConnection(connectionRef.current)) return;
      const nextPeers = peersRef.current.map((p) =>
        p.peerId === peerId ? { ...p, permissions: { ...p.permissions, ...patch } } : p,
      );
      setPeers(nextPeers);
      setRoomFeed((prev) =>
        prev.map((item) =>
          item.kind === "access_request" &&
          item.peerId === peerId &&
          ((item.requestKind === "edit" && patch.canEdit) ||
            (item.requestKind === "agent" && patch.canPromptAgent))
            ? { ...item, resolved: true }
            : item,
        ),
      );
      broadcastPeers(nextPeers, fullAccessRef.current);
    },
    [broadcastPeers],
  );

  const dismissAccessRequest = useCallback((id: string) => {
    setRoomFeed((prev) =>
      prev.map((item) =>
        item.kind === "access_request" && item.id === id ? { ...item, resolved: true } : item,
      ),
    );
  }, []);

  const setFullAccess = useCallback(
    (allow: boolean) => {
      if (!isHostConnection(connectionRef.current)) return;
      setFullAccessState(allow);
      const nextPeers = peersRef.current.map((p) =>
        p.role === "guest" ? { ...p, permissions: { canEdit: allow, canPromptAgent: allow } } : p,
      );
      setPeers(nextPeers);
      if (allow) {
        setRoomFeed((prev) =>
          prev.map((item) => (item.kind === "access_request" ? { ...item, resolved: true } : item)),
        );
      }
      broadcastPeers(nextPeers, allow);
    },
    [broadcastPeers],
  );

  const waitForHost = useCallback((): Promise<string> => {
    const existing = hostPeerIdOf(connectionRef.current);
    if (existing) return Promise.resolve(existing);
    if (!isGuestConnection(connectionRef.current)) {
      return Promise.reject(new Error("Not connected to host"));
    }
    return new Promise<string>((resolve, reject) => {
      const waiter = {
        resolve: (peerId: string) => {
          window.clearTimeout(timer);
          resolve(peerId);
        },
        reject: (err: Error) => {
          window.clearTimeout(timer);
          reject(err);
        },
      };
      const timer = window.setTimeout(() => {
        const idx = hostReadyWaiters.current.indexOf(waiter);
        if (idx >= 0) hostReadyWaiters.current.splice(idx, 1);
        reject(new Error("Timed out connecting to host"));
      }, 10000);
      hostReadyWaiters.current.push(waiter);
    });
  }, []);

  const requestAccess = useCallback(
    (kind: "edit" | "agent") => {
      if (!isGuestConnection(connectionRef.current)) return;
      const author = nameRef.current.trim() || "Guest";
      setAccess((prev) => markRequested(prev, kind));
      appendFeed({
        kind: "activity",
        id: randomToken(8),
        author,
        summary: kind === "edit" ? "requested edit access" : "requested agent access",
        timestamp: new Date().toISOString(),
      });
      const sendTo = (hostId: string) => {
        transportRef.current?.sendMessage({ type: "request_access", kind, author }, hostId);
      };
      const hostId = hostPeerIdOf(connectionRef.current);
      if (hostId) {
        sendTo(hostId);
      } else {
        void waitForHost()
          .then(sendTo)
          .catch(() => {});
      }
    },
    [appendFeed, waitForHost],
  );

  const sendRoomInput = useCallback(
    (raw: string, options?: { forceAgent?: boolean; pin?: ChatPin }) => {
      const trimmed = raw.trim();
      if (!trimmed || !transportRef.current) return;
      const isHost = isHostConnection(connectionRef.current);
      const author = nameRef.current.trim() || (isHost ? "Director" : "Guest");
      const parsed = options?.forceAgent
        ? { target: "agent" as const, prompt: trimmed, matchedHandle: roomAgentHandle }
        : parseRoomInput(trimmed, roomAgentHandle);

      if (parsed.target === "room") {
        const msg: PeerMessage = {
          type: "chat",
          id: randomToken(8),
          author,
          text: parsed.text,
          timestamp: new Date().toISOString(),
          pin: options?.pin,
        };
        appendFeed({ kind: "chat", ...msg });
        if (!isHost && !hostPeerIdOf(connectionRef.current)) {
          // Queue until the WebRTC handshake with the host completes so early messages aren't dropped.
          void waitForHost()
            .then(() => transportRef.current?.sendMessage(msg))
            .catch(() => {});
        } else {
          transportRef.current.sendMessage(msg);
        }
        return;
      }

      const id = randomToken(8);
      const timestamp = new Date().toISOString();
      if (isHost) {
        promptHostAgent(author, parsed.prompt);
        return;
      }

      const sendPrompt = (hostId: string) => {
        transportRef.current?.sendMessage(
          {
            type: "agent_prompt",
            id,
            author,
            prompt: parsed.prompt,
            timestamp,
            view: currentView(),
          },
          hostId,
        );
      };
      const hostId = hostPeerIdOf(connectionRef.current);
      if (hostId) {
        sendPrompt(hostId);
      } else {
        void waitForHost()
          .then(sendPrompt)
          .catch(() => {});
      }
    },
    [appendFeed, currentView, promptHostAgent, roomAgentHandle, waitForHost],
  );

  const pinView = useCallback(() => {
    const view = currentView();
    const game = gameRef.current;
    const { section, levelId, storyId } = view.route;
    const title = {
      world: "World",
      levels: game.levels.find((l) => l.id === levelId)?.title ?? "Levels",
      stories: storiesRef.current.find((story) => story.id === storyId)?.title ?? "Storyboards",
    }[section];
    sendRoomInput("Look here", { pin: { ...view, label: title.slice(0, 80) } });
  }, [currentView, sendRoomInput]);

  const approvePromptRequest = useCallback(
    (id: string) => {
      if (!isHostConnection(connectionRef.current)) return;
      const target = feedRef.current.find(
        (i): i is Extract<RoomFeedItem, { kind: "prompt_request" }> =>
          i.kind === "prompt_request" && i.id === id,
      );
      if (!target || target.status !== "pending") return;
      setRoomFeed((prev) =>
        prev.map((i) =>
          i.kind === "prompt_request" && i.id === id ? { ...i, status: "approved" } : i,
        ),
      );
      transportRef.current?.sendMessage({
        type: "agent_prompt_status",
        id: target.id,
        peerId: target.peerId,
        author: target.author,
        prompt: target.prompt,
        timestamp: target.timestamp,
        status: "approved",
      });
      promptHostAgent(target.author, target.prompt, target.view);
    },
    [promptHostAgent],
  );

  const dismissPromptRequest = useCallback((id: string) => {
    if (!isHostConnection(connectionRef.current)) return;
    const target = feedRef.current.find(
      (i): i is Extract<RoomFeedItem, { kind: "prompt_request" }> =>
        i.kind === "prompt_request" && i.id === id,
    );
    if (!target) return;
    setRoomFeed((prev) =>
      prev.map((i) =>
        i.kind === "prompt_request" && i.id === id ? { ...i, status: "dismissed" } : i,
      ),
    );
    transportRef.current?.sendMessage({
      type: "agent_prompt_status",
      id: target.id,
      peerId: target.peerId,
      author: target.author,
      prompt: target.prompt,
      timestamp: target.timestamp,
      status: "dismissed",
    });
  }, []);

  // Broadcast route changes automatically while in a session, and detach auto-follow if a guest navigates manually.
  useEffect(() => {
    if (mode !== "solo") publishPresence();
    if (
      mode === "guest" &&
      followRef.current.mode === "host_route" &&
      lastSyncedRouteRef.current &&
      !sameRoute(route, lastSyncedRouteRef.current)
    ) {
      followRef.current = { mode: "free" };
      const timer = window.setTimeout(() => setFollowState({ mode: "free" }), 0);
      return () => window.clearTimeout(timer);
    }
  }, [mode, route, publishPresence]);

  const rejoinHostRoute = useCallback(() => {
    if (!isGuestConnection(connectionRef.current)) return;
    updateFollow({ mode: "host_route" });
    const hostId = hostPeerIdOf(connectionRef.current);
    const hostRoute = hostId ? (presences[hostId]?.route as AppRoute | undefined) : undefined;
    if (hostRoute && !sameRoute(hostRoute, routeRef.current)) {
      lastSyncedRouteRef.current = hostRoute;
      onNavigate(hostRoute);
    }
  }, [onNavigate, presences, updateFollow]);

  const bringEveryoneHere = useCallback(() => {
    const transport = transportRef.current;
    if (!transport || connectionRef.current.status === "solo") return;
    const author = selfName();
    transport.sendMessage({ type: "bring_all", author, ...currentView() });
    appendFeed({
      kind: "activity",
      id: randomToken(8),
      author,
      summary: "brought everyone to their view",
      timestamp: new Date().toISOString(),
    });
  }, [appendFeed, currentView, selfName]);

  // Keep guests synced when the host's active game, stories, palette, or agent handle change.
  useEffect(() => {
    if (mode !== "host" || !transportRef.current) return;
    transportRef.current.sendMessage({
      type: "sync_update",
      kind: "game",
      data: {
        game: activeGame,
        stories,
        globalPalette,
        agentHandle,
      },
    });
  }, [mode, activeGame, stories, globalPalette, agentHandle]);

  useEffect(() => {
    if (mode === "host") transportRef.current?.sendMessage({ type: "sketches", sketches });
  }, [mode, sketches]);

  const publishAgentState = useCallback((state: unknown, event?: StoryEvent) => {
    latestAgentStateRef.current = state;
    if (!isHostConnection(connectionRef.current)) return;
    transportRef.current?.sendMessage({ type: "agent_state", state, event });
  }, []);

  const registerHostAgentPrompter = useCallback(
    (fn: ((text: string) => Promise<boolean>) | null) => {
      hostPrompterRef.current = fn;
    },
    [],
  );

  const fetchRemoteResource = useCallback(
    async <T,>(kind: "area" | "notes" | "story" | "world", id: string): Promise<T> => {
      const hostId = await waitForHost();
      return new Promise<T>((resolve, reject) => {
        if (!transportRef.current) {
          reject(new Error("Not connected to host"));
          return;
        }
        const requestId = randomToken(10);
        pendingRequests.current.set(requestId, {
          resolve: resolve as (v: unknown) => void,
          reject,
        });
        transportRef.current.sendMessage({ type: "fetch_resource", requestId, kind, id }, hostId);
      });
    },
    [waitForHost],
  );

  const sendMutation = useCallback(
    async <T = unknown,>(action: Mutation, targetId: string, payload: unknown): Promise<T> => {
      const hostId = await waitForHost();
      return new Promise<T>((resolve, reject) => {
        if (!transportRef.current) {
          reject(new Error("Not connected to host"));
          return;
        }
        const requestId = randomToken(10);
        pendingRequests.current.set(requestId, {
          resolve: resolve as (v: unknown) => void,
          reject,
        });
        transportRef.current.sendMessage(
          { type: "mutate", requestId, action, targetId, payload },
          hostId,
        );
      });
    },
    [waitForHost],
  );

  const settleSketch = useCallback(
    async <T = unknown,>(
      action: "sketch_keep" | "sketch_apply" | "sketch_discard",
      id: string,
      payload?: { levelId?: string },
    ): Promise<T> => {
      if (isGuestConnection(connectionRef.current)) return sendMutation<T>(action, id, payload);
      const author = selfName();
      const result = await executeHostMutation(author, action, id, payload);
      announceMutation(author, id, result);
      return result.data as T;
    },
    [announceMutation, executeHostMutation, selfName, sendMutation],
  );

  const requestKeep = useCallback(
    (sketch: Sketch, levelId?: string) => {
      const hostId = hostPeerIdOf(connectionRef.current);
      if (!hostId) return;
      transportRef.current?.sendMessage(
        { type: "request_keep", sketchId: sketch.area.id, levelId },
        hostId,
      );
      appendFeed({
        kind: "activity",
        id: randomToken(8),
        author: selfName(),
        summary: `asked the host to keep “${sketch.area.title}”`,
        timestamp: new Date().toISOString(),
      });
    },
    [appendFeed, selfName],
  );

  const answerKeepRequest = useCallback(
    async (id: string, keep: boolean) => {
      const request = feedRef.current.find((i) => i.kind === "keep_request" && i.id === id);
      if (request?.kind !== "keep_request") return;
      if (keep) {
        try {
          await settleSketch("sketch_keep", request.sketchId, { levelId: request.levelId });
        } catch (err) {
          appendFeed({
            kind: "activity",
            id: randomToken(8),
            author: selfName(),
            summary: `could not keep “${request.title}”: ${(err as Error).message}`,
            timestamp: new Date().toISOString(),
          });
          return;
        }
      }
      setRoomFeed((prev) =>
        prev.map((i) => (i.kind === "keep_request" && i.id === id ? { ...i, resolved: true } : i)),
      );
    },
    [appendFeed, selfName, settleSketch],
  );

  const undoActivity = useCallback(
    async (kind: "area" | "notes" | "story" | "world", targetId: string) => {
      const ownUndo = kind === "story" || kind === "world";
      const action = ownUndo ? (`${kind}_undo` as const) : "history_undo";
      const payload = ownUndo ? {} : { kind };
      if (isGuestConnection(connectionRef.current)) {
        await sendMutation(action, targetId, payload);
        return;
      }
      const result = await executeHostMutation(
        nameRef.current.trim() || "Director",
        action,
        targetId,
        payload,
      );
      if (transportRef.current) {
        transportRef.current.sendMessage({
          type: "sync_update",
          kind: result.syncKind,
          id: targetId,
          data: result.data,
        });
      }
      setSyncVersion((v) => v + 1);
      onBumpChanges();
    },
    [executeHostMutation, onBumpChanges, sendMutation],
  );

  const jumpToPin = useCallback(
    (pin: ChatPin) => {
      onNavigate(pin.route as AppRoute);
      if (pin.camera) {
        setLatestJumpCamera((prev) => ({ pose: pin.camera!, seq: (prev?.seq ?? 0) + 1 }));
      }
    },
    [onNavigate],
  );

  const sendPing = useCallback((areaId: string, point: [number, number, number]) => {
    const transport = transportRef.current;
    if (!transport || connectionRef.current.status === "solo") return;
    const ping: PeerPing = {
      id: randomToken(8),
      areaId,
      point,
      author:
        nameRef.current.trim() || (isHostConnection(connectionRef.current) ? "Director" : "Guest"),
      color: colorFor(transport.selfId),
    };
    setLatestPing(ping);
    transport.sendMessage({ type: "ping", ...ping });
  }, []);

  const value = useMemo<MultiplayerContextValue>(
    () => ({
      mode,
      connecting,
      error,
      displayName,
      setDisplayName,
      inviteUrl,
      agentHandle: mode === "guest" ? roomAgentHandle : agentHandle,
      peers,
      presences,
      followingPeerId,
      setFollowingPeerId,
      followingHostRoute,
      rejoinHostRoute,
      bringEveryoneHere,
      fullAccess,
      myPermissions,
      pendingMyRequests,
      roomFeed,
      remoteAgentState,
      syncVersion,
      startHosting,
      joinRoomByUrl,
      leaveSession,
      setPeerPermission,
      dismissAccessRequest,
      setFullAccess,
      requestAccess,
      sendRoomInput,
      pinView,
      approvePromptRequest,
      dismissPromptRequest,
      publishPresence,
      publishAgentState,
      registerHostAgentPrompter,
      fetchRemoteResource,
      sendMutation,
      sketches,
      settleSketch,
      requestKeep,
      answerKeepRequest,
      undoActivity,
      jumpToPin,
      latestJumpCamera,
      sendPing,
      latestPing,
    }),
    [
      mode,
      connecting,
      error,
      displayName,
      setDisplayName,
      inviteUrl,
      agentHandle,
      roomAgentHandle,
      peers,
      presences,
      followingPeerId,
      setFollowingPeerId,
      followingHostRoute,
      rejoinHostRoute,
      bringEveryoneHere,
      fullAccess,
      myPermissions,
      pendingMyRequests,
      roomFeed,
      remoteAgentState,
      syncVersion,
      startHosting,
      joinRoomByUrl,
      leaveSession,
      setPeerPermission,
      dismissAccessRequest,
      setFullAccess,
      requestAccess,
      sendRoomInput,
      pinView,
      approvePromptRequest,
      dismissPromptRequest,
      publishPresence,
      publishAgentState,
      registerHostAgentPrompter,
      fetchRemoteResource,
      sendMutation,
      sketches,
      settleSketch,
      requestKeep,
      answerKeepRequest,
      undoActivity,
      jumpToPin,
      latestJumpCamera,
      sendPing,
      latestPing,
    ],
  );

  return <MultiplayerContext.Provider value={value}>{children}</MultiplayerContext.Provider>;
}
