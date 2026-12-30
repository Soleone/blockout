import { z } from "zod";
import type { AreaNote } from "@/annotations/types.ts";
import type { StoryEvent } from "@/story/types.ts";

const Vec3Schema = z.tuple([z.number(), z.number(), z.number()]);

const PeerPermissionsSchema = z.object({
  canEdit: z.boolean(),
  canPromptAgent: z.boolean(),
});
export type PeerPermissions = z.infer<typeof PeerPermissionsSchema>;

const CameraPoseSchema = z.object({
  areaId: z.string(),
  eye: Vec3Schema,
  target: Vec3Schema,
  mode: z.enum(["above", "walk"]),
});
export type CameraPose = z.infer<typeof CameraPoseSchema>;

const PeerRouteSchema = z.object({
  game: z.string(),
  section: z.enum(["stories", "world", "levels"]),
  storyId: z.string().optional(),
  levelId: z.string().optional(),
  variantId: z.string().optional(),
  compare: z.boolean().optional(),
  momentId: z.string().optional(),
});
const PeerPresenceSchema = z.object({
  name: z.string().min(1).max(40),
  color: z.string().min(3).max(20),
  route: PeerRouteSchema.optional(),
  camera: CameraPoseSchema.optional(),
});
export type PeerPresence = z.infer<typeof PeerPresenceSchema>;

const PeerViewSchema = z.object({
  route: PeerRouteSchema,
  camera: CameraPoseSchema.optional(),
});
/** What someone is looking at. */
export type PeerView = z.infer<typeof PeerViewSchema>;

const ChatPinSchema = PeerViewSchema.extend({ label: z.string().max(80) });
export type ChatPin = z.infer<typeof ChatPinSchema>;

const PeerInfoSchema = z.object({
  peerId: z.string(),
  name: z.string(),
  color: z.string(),
  role: z.enum(["host", "guest"]),
  permissions: PeerPermissionsSchema,
});
export type PeerInfo = z.infer<typeof PeerInfoSchema>;

const ChatSchema = z.object({
  type: z.literal("chat"),
  id: z.string().max(64),
  author: z.string().min(1).max(40),
  text: z.string().min(1).max(4000),
  timestamp: z.string(),
  pin: ChatPinSchema.optional(),
});

const ActivitySchema = z.object({
  type: z.literal("activity"),
  id: z.string().max(64),
  author: z.string().min(1).max(40),
  summary: z.string().min(1).max(200),
  timestamp: z.string(),
  undoKind: z.enum(["area", "notes", "story", "world"]).optional(),
  targetId: z.string().max(120).optional(),
});

/** An unsaved 3D proposal from the agent. The host holds the list for the whole room. */
export type Sketch = Extract<StoryEvent, { type: "sketch" }>;
const SketchesSchema = z.array(z.custom<Sketch>((value) => typeof value === "object"));

const PeerMessageSchema = z.discriminatedUnion("type", [
  z.object({
    type: z.literal("hello"),
    name: z.string().min(1).max(40),
  }),
  z.object({
    type: z.literal("welcome"),
    game: z.unknown(),
    stories: z.array(z.unknown()),
    globalPalette: z.record(
      z.string(),
      z.object({
        token: z.string().optional(),
        name: z.string().optional(),
      }),
    ),
    agentHandle: z.string(),
    hostRoute: PeerRouteSchema.optional(),
    allowAllEdit: z.boolean(),
    permissions: PeerPermissionsSchema,
    peers: z.array(PeerInfoSchema),
    agentState: z.unknown().optional(),
    // Version 0.5.0 doesn't send these two.
    sketches: SketchesSchema.default([]),
    history: z.array(z.discriminatedUnion("type", [ChatSchema, ActivitySchema])).default([]),
  }),
  z.object({ type: z.literal("sketches"), sketches: SketchesSchema }),
  z.object({
    type: z.literal("request_keep"),
    sketchId: z.string().max(64),
    levelId: z.string().max(120).optional(),
  }),
  z.object({
    type: z.literal("bring_all"),
    author: z.string().min(1).max(40),
    route: PeerRouteSchema,
    camera: CameraPoseSchema.optional(),
  }),
  z.object({
    type: z.literal("ping"),
    id: z.string().max(64),
    areaId: z.string().min(1).max(120),
    point: Vec3Schema,
    author: z.string().min(1).max(40),
    color: z.string().min(3).max(20),
  }),
  z.object({
    type: z.literal("peers"),
    peers: z.array(PeerInfoSchema),
    allowAllEdit: z.boolean(),
    agentHandle: z.string(),
  }),
  ChatSchema,
  ActivitySchema,
  z.object({
    type: z.literal("request_access"),
    kind: z.enum(["edit", "agent"]),
    author: z.string().min(1).max(40),
  }),
  z.object({
    type: z.literal("agent_prompt"),
    id: z.string().max(64),
    author: z.string().min(1).max(40),
    prompt: z.string().min(1).max(4000),
    timestamp: z.string(),
    view: PeerViewSchema.optional(),
  }),
  z.object({
    type: z.literal("agent_prompt_status"),
    id: z.string().max(64),
    peerId: z.string(),
    author: z.string().min(1).max(40),
    prompt: z.string().min(1).max(4000),
    timestamp: z.string(),
    status: z.enum(["pending", "approved", "dismissed"]),
  }),
  z.object({
    type: z.literal("agent_state"),
    state: z.unknown(),
    event: z.unknown().optional(),
  }),
  z.object({
    type: z.literal("fetch_resource"),
    requestId: z.string().max(64),
    kind: z.enum(["area", "notes", "story", "world"]),
    id: z.string().min(1).max(120),
  }),
  z.object({
    type: z.literal("resource_data"),
    requestId: z.string().max(64),
    kind: z.enum(["area", "notes", "story", "world"]),
    id: z.string().min(1).max(120),
    data: z.unknown().optional(),
    error: z.string().optional(),
  }),
  z.object({
    type: z.literal("mutate"),
    requestId: z.string().max(64),
    action: z.enum([
      "save_notes",
      "save_area",
      "level_keep",
      "story_update",
      "story_change_draft",
      "story_pick",
      "story_unpick",
      "story_duplicate",
      "story_expand_beat",
      "story_link_level",
      "story_undo",
      "story_redo",
      "level_duplicate_variant",
      "level_pick",
      "level_unpick",
      "level_update",
      "level_story",
      "sketch_keep",
      "sketch_apply",
      "sketch_discard",
      "note_revert",
      "world_change",
      "world_undo",
      "world_redo",
      "history_undo",
    ]),
    targetId: z.string().min(1).max(120),
    payload: z.unknown(),
  }),
  z.object({
    type: z.literal("mutate_result"),
    requestId: z.string().max(64),
    ok: z.boolean(),
    data: z.unknown().optional(),
    error: z.string().optional(),
  }),
  z.object({
    type: z.literal("sync_update"),
    kind: z.enum(["game", "area", "notes", "story", "world"]),
    id: z.string().optional(),
    data: z.unknown(),
  }),
]);

export type PeerMessage = z.infer<typeof PeerMessageSchema>;
export type PeerPing = Omit<Extract<PeerMessage, { type: "ping" }>, "type">;

export function parsePeerMessage(
  raw: unknown,
): { ok: true; message: PeerMessage } | { ok: false; error: string } {
  const result = PeerMessageSchema.safeParse(raw);
  if (!result.success) {
    return { ok: false, error: result.error.issues[0]?.message ?? "Invalid peer message" };
  }
  return { ok: true, message: result.data };
}

export function parsePeerPresence(raw: unknown): PeerPresence | null {
  const result = PeerPresenceSchema.safeParse(raw);
  return result.success ? result.data : null;
}

const INVITE_CHARS = "abcdefghijklmnopqrstuvwxyz0123456789";

export function randomToken(length: number): string {
  const bytes = new Uint8Array(length);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, (b) => INVITE_CHARS[b % INVITE_CHARS.length]).join("");
}

/** Encodes room credentials solely in the URL fragment so they never hit HTTP logs. */
export function formatInviteUrl(baseUrl: string, roomId: string, key: string): string {
  const cleanBase = baseUrl.split("#")[0];
  return `${cleanBase}#room=${encodeURIComponent(roomId)}&key=${encodeURIComponent(key)}`;
}

const LOOPBACK_HOSTS = ["127.0.0.1", "localhost", "[::1]"];

/** A loopback link opens nothing on the guest's computer, so they join from their own Blockout. */
export function isLocalInvite(inviteUrl: string): boolean {
  return LOOPBACK_HOSTS.includes(new URL(inviteUrl).hostname);
}

/** What the host copies for a guest: the link, or only the room code when the link is local. */
export function formatInvite(inviteUrl: string): string {
  return isLocalInvite(inviteUrl) ? new URL(inviteUrl).hash : inviteUrl;
}

export function parseInviteHash(hash: string): { roomId: string; key: string } | null {
  const raw = hash.startsWith("#") ? hash.slice(1) : hash;
  if (!raw.includes("room=")) return null;
  const params = new URLSearchParams(raw);
  const roomId = params.get("room")?.trim();
  const key = params.get("key")?.trim();
  if (!roomId || !key || roomId.length < 6 || key.length < 12) return null;
  return { roomId, key };
}

/** Checks whether a peer with the given permissions is allowed to execute a mutation action. */
export function canPerformMutation(
  permissions: PeerPermissions,
  action: Extract<PeerMessage, { type: "mutate" }>["action"],
): boolean {
  if (action === "save_notes") return true;
  return permissions.canEdit;
}

/** Stamps new guest notes with their author and blocks deleting notes authored by others. */
export function validateGuestNotesUpdate(
  existing: AreaNote[],
  incoming: AreaNote[],
  guestAuthor: string,
): { ok: true; notes: AreaNote[] } | { ok: false; error: string } {
  const incomingIds = new Set(incoming.map((n) => n.id));
  for (const prev of existing) {
    if (!incomingIds.has(prev.id) && prev.author !== guestAuthor) {
      return { ok: false, error: "Guests can only delete their own notes" };
    }
  }
  const existingById = new Map(existing.map((n) => [n.id, n]));
  const notes = incoming.map((note) => {
    const prev = existingById.get(note.id);
    if (!prev) return { ...note, author: guestAuthor };
    return prev.author ? { ...note, author: prev.author } : note;
  });
  return { ok: true, notes };
}
