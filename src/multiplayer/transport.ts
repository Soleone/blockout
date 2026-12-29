import type { JsonValue } from "trystero";
import {
  type PeerMessage,
  type PeerPresence,
  parsePeerMessage,
  parsePeerPresence,
} from "./protocol.ts";

const APP_ID = "blockout-p2p-v1";

export interface RoomTransport {
  readonly selfId: string;
  sendMessage: (msg: PeerMessage, targetPeerId?: string) => void;
  sendPresence: (presence: PeerPresence, targetPeerId?: string) => void;
  leave: () => void;
}

export interface ConnectRoomOptions {
  roomId: string;
  key: string;
  onPeerJoin: (peerId: string) => void;
  onPeerLeave: (peerId: string) => void;
  onMessage: (msg: PeerMessage, peerId: string) => void;
  onPresence: (presence: PeerPresence, peerId: string) => void;
}

/**
 * Connects to a serverless WebRTC room via trystero's public Nostr signaling relays.
 * Dynamically imported so solo mode loads zero P2P code.
 */
export async function connectRoom(options: ConnectRoomOptions): Promise<RoomTransport> {
  const { joinRoom } = await import("trystero");
  const room = joinRoom({ appId: APP_ID, password: options.key }, options.roomId);
  const self = await room.getSelf();

  const msgAction = room.makeAction<JsonValue>("msg");
  const presenceAction = room.makeAction<JsonValue>("presence");

  room.onPeerJoin((ctx) => options.onPeerJoin(ctx.peerId));
  room.onPeerLeave((ctx) => options.onPeerLeave(ctx.peerId));

  msgAction.onMessage((data, ctx) => {
    const parsed = parsePeerMessage(data);
    if (parsed.ok) options.onMessage(parsed.message, ctx.peerId);
  });

  presenceAction.onMessage((data, ctx) => {
    const presence = parsePeerPresence(data);
    if (presence) options.onPresence(presence, ctx.peerId);
  });

  return {
    selfId: self.peerId,
    sendMessage: (msg, targetPeerId) => {
      void msgAction.send(
        msg as unknown as JsonValue,
        targetPeerId ? { target: targetPeerId } : undefined,
      );
    },
    sendPresence: (presence, targetPeerId) => {
      void presenceAction.send(
        presence as unknown as JsonValue,
        targetPeerId ? { target: targetPeerId } : undefined,
      );
    },
    leave: () => {
      void room.leave();
    },
  };
}
