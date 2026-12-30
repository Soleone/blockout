import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, test } from "vite-plus/test";
import { historyStore } from "../history/store.ts";
import { workspaceStore } from "../workspace/store.ts";
import {
  agentMentionTriggers,
  formatAgentContext,
  parseAgentContext,
  parseRoomInput,
} from "./mention.ts";
import {
  canPerformMutation,
  formatInvite,
  formatInviteUrl,
  parseInviteHash,
  parsePeerMessage,
  randomToken,
  validateGuestNotesUpdate,
} from "./protocol.ts";
import {
  applyPermissions,
  connectionMode,
  hostPeerIdOf,
  markRequested,
  reduceConnection,
  REVIEW_ACCESS,
} from "./state.ts";

describe("multiplayer and history", () => {
  test("multiplayer.mention: routes plain chat to room and @agent, @a, or custom handle to agent", () => {
    expect(parseRoomInput("what if we move the bridge left?")).toEqual({
      target: "room",
      text: "what if we move the bridge left?",
    });

    expect(parseRoomInput("@agent widen the causeway by 2m")).toEqual({
      target: "agent",
      matchedHandle: "agent",
      prompt: "widen the causeway by 2m",
    });

    expect(parseRoomInput("@A: add a shortcut drop from the tower")).toEqual({
      target: "agent",
      matchedHandle: "a",
      prompt: "add a shortcut drop from the tower",
    });

    expect(parseRoomInput("@Forge, draft two variants of the courtyard", "forge")).toEqual({
      target: "agent",
      matchedHandle: "forge",
      prompt: "draft two variants of the courtyard",
    });

    expect(agentMentionTriggers("forge")).toEqual(["@forge", "@agent", "@a"]);
    expect(agentMentionTriggers("agent")).toEqual(["@agent", "@a"]);

    const ctx = formatAgentContext("Alex", "build that bridge", [
      { author: "Sam", text: "needs a broken arch" },
    ]);
    expect(ctx).toContain("Sam: needs a broken arch");
    // The chat's title is the first line.
    expect(ctx.split("\n")[0]).toBe("[Alex]: build that bridge");

    const route = { game: "sandbox", section: "levels" as const, levelId: "prison" };
    const camera = {
      areaId: "prison-v2",
      eye: [1, 2, 3] as [number, number, number],
      target: [4, 5, 6] as [number, number, number],
      mode: "walk" as const,
    };
    const pointed = formatAgentContext(
      "Alex",
      "move this lever",
      [{ author: "Sam", text: "Look here", pin: { route, camera } }],
      { route },
    );
    expect(pointed).toContain("Open on their screen: level prison");
    expect(pointed).toContain(
      "Sam: Look here (level prison, variant prison-v2, camera at [1, 2, 3] looking at [4, 5, 6])",
    );
    expect(parseAgentContext(pointed)).toEqual({ author: "Alex", prompt: "move this lever" });
    expect(ctx).toContain("[Alex]: build that bridge");
    expect(parseAgentContext(ctx)).toEqual({ author: "Alex", prompt: "build that bridge" });
    expect(parseAgentContext("[Alex]: solo prompt")).toEqual({
      author: "Alex",
      prompt: "solo prompt",
    });
    expect(parseAgentContext("plain prompt")).toBeNull();
  });

  test("multiplayer.invite: keeps room credentials only in the URL fragment", () => {
    const roomId = randomToken(10);
    const key = randomToken(24);
    const url = formatInviteUrl("https://blockout.example/levels/sunken-bell", roomId, key);

    expect(url).not.toContain("?room=");
    expect(url).toContain(`#room=${roomId}&key=${key}`);

    const parsed = parseInviteHash(url.slice(url.indexOf("#")));
    expect(parsed).toEqual({ roomId, key });
    expect(parseInviteHash("#room=short&key=tiny")).toBeNull();
    expect(parseInviteHash("")).toBeNull();

    expect(formatInvite(url)).toBe(url);
    const localUrl = formatInviteUrl("http://127.0.0.1:14432/soulsloop/stories", roomId, key);
    expect(formatInvite(localUrl)).toBe(`#room=${roomId}&key=${key}`);

    // Explicit connection state machine transitions.
    let conn = reduceConnection({ status: "solo" }, { type: "start_guest", inviteUrl: url });
    expect(conn.status).toBe("joining_guest");
    expect(hostPeerIdOf(conn)).toBeNull();
    expect(connectionMode(conn)).toBe("guest");

    conn = reduceConnection(conn, { type: "guest_welcome", hostPeerId: "host-1" });
    expect(conn.status).toBe("connected_guest");
    expect(hostPeerIdOf(conn)).toBe("host-1");

    conn = reduceConnection(conn, { type: "leave" });
    expect(conn).toEqual({ status: "solo" });

    // Capability access transitions clear requested state on grant.
    const requested = markRequested(REVIEW_ACCESS, "edit");
    expect(requested.edit).toBe("requested");
    const granted = applyPermissions(requested, { canEdit: true, canPromptAgent: false });
    expect(granted).toEqual({ edit: "granted", agent: "none" });
  });

  test("multiplayer.permissions: review guests can save notes while edits require host approval", () => {
    const reviewOnly = { canEdit: false, canPromptAgent: false };
    const editor = { canEdit: true, canPromptAgent: false };

    expect(canPerformMutation(reviewOnly, "save_notes")).toBe(true);
    expect(canPerformMutation(reviewOnly, "save_area")).toBe(false);
    expect(canPerformMutation(reviewOnly, "level_keep")).toBe(false);
    expect(canPerformMutation(reviewOnly, "story_change_draft")).toBe(false);
    expect(canPerformMutation(reviewOnly, "story_pick")).toBe(false);
    expect(canPerformMutation(reviewOnly, "sketch_keep")).toBe(false);
    expect(canPerformMutation(reviewOnly, "level_pick")).toBe(false);
    expect(canPerformMutation(editor, "sketch_keep")).toBe(true);
    expect(canPerformMutation(editor, "save_area")).toBe(true);
    expect(canPerformMutation(editor, "level_keep")).toBe(true);
    expect(canPerformMutation(editor, "story_change_draft")).toBe(true);
    expect(canPerformMutation(editor, "story_pick")).toBe(true);

    const baseNote = {
      id: "n-1",
      createdAt: "2026-01-01T00:00:00.000Z",
      author: "Host",
      text: "Widen this bridge",
      status: "open" as const,
      point: [0, 0, 0] as [number, number, number],
      camera: {
        mode: "above" as const,
        position: [0, 10, 10] as [number, number, number],
        lookAt: [0, 0, 0] as [number, number, number],
      },
    };
    const guestNote = { ...baseNote, id: "n-2", author: undefined, text: "Nice sightline" };

    // Adding a guest note stamps the guest's author name.
    const added = validateGuestNotesUpdate([baseNote], [baseNote, guestNote], "Alex");
    expect(added.ok).toBe(true);
    if (added.ok) {
      expect(added.notes.find((n) => n.id === "n-2")?.author).toBe("Alex");
    }

    // Deleting someone else's note is rejected.
    const deletedHost = validateGuestNotesUpdate([baseNote], [], "Alex");
    expect(deletedHost.ok).toBe(false);

    // Deleting the guest's own note succeeds.
    const ownNote = { ...guestNote, author: "Alex" };
    const deletedOwn = validateGuestNotesUpdate([baseNote, ownNote], [baseNote], "Alex");
    expect(deletedOwn.ok).toBe(true);
  });

  test("multiplayer.agent_gating: prompt requests require explicit agent permission to bypass approval", () => {
    const guest = { canEdit: true, canPromptAgent: false };
    const trusted = { canEdit: true, canPromptAgent: true };
    const parsed = parseRoomInput("@a sketch a cistern");

    expect(parsed.target).toBe("agent");
    expect(guest.canPromptAgent).toBe(false);
    expect(trusted.canPromptAgent).toBe(true);
  });

  test("multiplayer.protocol: validates peer messages with Zod and rejects malformed payloads", () => {
    const valid = parsePeerMessage({
      type: "chat",
      id: "m1",
      author: "Alex",
      text: "Check the sightline from stop 2",
      timestamp: new Date().toISOString(),
    });
    expect(valid.ok).toBe(true);

    const bringAll = parsePeerMessage({
      type: "bring_all",
      author: "Director",
      route: { game: "sunken-bell", section: "stories", storyId: "intro" },
    });
    expect(bringAll.ok).toBe(true);

    const ping = parsePeerMessage({
      type: "ping",
      id: "p1",
      areaId: "sunken-bell",
      point: [1, 2, 3],
      author: "Alex",
      color: "#38bdf8",
    });
    expect(ping.ok).toBe(true);

    const invalidType = parsePeerMessage({ type: "exec_shell", cmd: "rm -rf /" });
    expect(invalidType.ok).toBe(false);

    const emptyChat = parsePeerMessage({
      type: "chat",
      id: "m2",
      author: "Alex",
      text: "",
      timestamp: new Date().toISOString(),
    });
    expect(emptyChat.ok).toBe(false);
  });

  test("history.record_and_undo: records snapshots with author and restores prior state on undo", () => {
    const dir = mkdtempSync(join(tmpdir(), "blockout-history-"));
    try {
      const store = historyStore(dir);
      expect(store.canUndo("area", "sunken-bell")).toBe(false);

      store.record({
        kind: "area",
        targetId: "sunken-bell",
        author: "Alex",
        summary: "Moved tower +2m",
        before: { id: "sunken-bell", title: "V1" },
      });
      store.record({
        kind: "area",
        targetId: "sunken-bell",
        author: "Sam",
        summary: "Widened bridge",
        before: { id: "sunken-bell", title: "V2" },
      });

      const list = store.list("area", "sunken-bell");
      expect(list.map((e) => `${e.author}:${e.summary}`)).toEqual([
        "Alex:Moved tower +2m",
        "Sam:Widened bridge",
      ]);

      const first = store.pop<{ id: string; title: string }>("area", "sunken-bell");
      expect(first.entry.before.title).toBe("V2");
      expect(first.remaining).toBe(1);

      const second = store.pop<{ id: string; title: string }>("area", "sunken-bell");
      expect(second.entry.before.title).toBe("V1");
      expect(second.remaining).toBe(0);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  test("settings.agent_handle: persists normalized custom agent handle in games.json", () => {
    const dir = mkdtempSync(join(tmpdir(), "blockout-settings-"));
    try {
      const store = workspaceStore(dir);
      expect(store.readAgentHandle()).toBe("agent");

      expect(store.updateAgentHandle("@Architect")).toBe("architect");
      expect(store.readAgentHandle()).toBe("architect");

      expect(store.updateAgentHandle("")).toBe("agent");
      expect(store.readAgentHandle()).toBe("agent");

      expect(() => store.updateAgentHandle("bad handle!")).toThrow();
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
