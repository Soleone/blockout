import type { PeerPermissions } from "./protocol.ts";

export type SessionMode = "solo" | "host" | "guest";

/** Explicit lifecycle state machine for a multiplayer room connection. */
export type ConnectionState =
  | { status: "solo"; error?: string }
  | { status: "starting_host" }
  | { status: "hosting"; inviteUrl: string; error?: string }
  | { status: "joining_guest"; inviteUrl: string }
  | { status: "connected_guest"; inviteUrl: string; hostPeerId: string; error?: string };

export type ConnectionEvent =
  | { type: "start_host" }
  | { type: "host_ready"; inviteUrl: string }
  | { type: "start_guest"; inviteUrl: string }
  | { type: "guest_welcome"; hostPeerId: string }
  | { type: "error"; message: string }
  | { type: "leave" };

export function reduceConnection(state: ConnectionState, event: ConnectionEvent): ConnectionState {
  switch (event.type) {
    case "start_host":
      return { status: "starting_host" };
    case "host_ready":
      return state.status === "starting_host"
        ? { status: "hosting", inviteUrl: event.inviteUrl }
        : state;
    case "start_guest":
      return { status: "joining_guest", inviteUrl: event.inviteUrl };
    case "guest_welcome":
      return state.status === "joining_guest" || state.status === "connected_guest"
        ? { status: "connected_guest", inviteUrl: state.inviteUrl, hostPeerId: event.hostPeerId }
        : state;
    case "error":
      switch (state.status) {
        case "starting_host":
        case "joining_guest":
        case "solo":
          return { status: "solo", error: event.message };
        case "hosting":
          return { ...state, error: event.message };
        case "connected_guest":
          return { ...state, error: event.message };
      }
    case "leave":
      return { status: "solo" };
  }
}

export function connectionMode(state: ConnectionState): SessionMode {
  switch (state.status) {
    case "hosting":
    case "starting_host":
      return state.status === "hosting" ? "host" : "solo";
    case "joining_guest":
    case "connected_guest":
      return "guest";
    case "solo":
      return "solo";
  }
}

export function isHostConnection(state: ConnectionState): boolean {
  return state.status === "starting_host" || state.status === "hosting";
}

export function isGuestConnection(state: ConnectionState): boolean {
  return state.status === "joining_guest" || state.status === "connected_guest";
}

export function hostPeerIdOf(state: ConnectionState): string | null {
  return state.status === "connected_guest" ? state.hostPeerId : null;
}

/** Explicit camera/route follow state machine (mutually exclusive modes). */
export type FollowState =
  | { mode: "free" }
  | { mode: "host_route" }
  | { mode: "peer_camera"; peerId: string };

/** Explicit per-capability guest access state machine. */
type AccessStatus = "none" | "requested" | "granted";

export interface CapabilityAccess {
  edit: AccessStatus;
  agent: AccessStatus;
}

export const FULL_ACCESS: CapabilityAccess = { edit: "granted", agent: "granted" };
export const REVIEW_ACCESS: CapabilityAccess = { edit: "none", agent: "none" };

export function applyPermissions(
  current: CapabilityAccess,
  perms: PeerPermissions,
): CapabilityAccess {
  return {
    edit: perms.canEdit ? "granted" : current.edit === "requested" ? "requested" : "none",
    agent: perms.canPromptAgent ? "granted" : current.agent === "requested" ? "requested" : "none",
  };
}

export function markRequested(current: CapabilityAccess, kind: "edit" | "agent"): CapabilityAccess {
  if (current[kind] === "granted") return current;
  return { ...current, [kind]: "requested" };
}
