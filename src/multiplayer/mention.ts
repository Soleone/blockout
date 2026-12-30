import type { PeerView } from "./protocol.ts";

export type ParsedRoomInput =
  | { target: "agent"; prompt: string; matchedHandle: string }
  | { target: "room"; text: string };

function escapeRegex(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/** Returns the accepted @triggers in display order (custom handle first, then @agent and @a). */
export function agentMentionTriggers(customHandle?: string): string[] {
  const clean = customHandle?.trim().replace(/^@+/, "").toLowerCase();
  const handles = ["agent", "a"];
  if (clean && !handles.includes(clean)) handles.unshift(clean);
  return handles.map((h) => `@${h}`);
}

/**
 * Splits a multiplayer composer message into either human room chat or an agent prompt.
 * Matches leading @agent, @a, or @<customHandle> (case-insensitive).
 */
export function parseRoomInput(raw: string, customHandle?: string): ParsedRoomInput {
  const trimmed = raw.trim();
  const triggers = agentMentionTriggers(customHandle).map((t) => escapeRegex(t.slice(1)));
  const pattern = new RegExp(`^@(${triggers.join("|")})(?:[:,]?\\s+)([\\s\\S]+)$`, "i");
  const match = pattern.exec(trimmed);
  if (!match) return { target: "room", text: trimmed };
  return {
    target: "agent",
    matchedHandle: match[1].toLowerCase(),
    prompt: match[2].trim(),
  };
}

/** Says what someone has open, with the ids the agent's tools take. */
function describeView({ route, camera }: PeerView): string {
  const ids = [
    ["storyboard", "storyId"],
    ["level", "levelId"],
    ["variant", "variantId"],
    ["moment", "momentId"],
  ] as const;
  // A locked level opens without its variant in the route; the camera knows it.
  const shown = { ...route, variantId: route.variantId ?? camera?.areaId };
  const open = ids.flatMap(([name, key]) => (shown[key] ? [`${name} ${shown[key]}`] : []));
  const at = camera
    ? `, camera at [${camera.eye.join(", ")}] looking at [${camera.target.join(", ")}]`
    : "";
  return `${open.join(", ") || route.section}${at}`;
}

interface ChatLine {
  author: string;
  text: string;
  pin?: PeerView;
}

/**
 * An agent prompt with its speaker, what a guest has open, and the last room messages. The prompt comes first because
 * the chat's title is its first line.
 */
export function formatAgentContext(
  senderName: string,
  prompt: string,
  recentRoomChat: ChatLine[],
  guestView?: PeerView,
): string {
  const parts = [`[${senderName}]: ${prompt}`];
  if (guestView) parts.push(`Open on their screen: ${describeView(guestView)}`);
  const recent = recentRoomChat
    .slice(-6)
    .map(({ author, text, pin }) => `${author}: ${text}${pin ? ` (${describeView(pin)})` : ""}`);
  if (recent.length > 0) parts.push(`Recent room chat:\n${recent.join("\n")}`);
  return parts.join("\n\n");
}

/** Extracts speaker and prompt from a message formatted by formatAgentContext. */
export function parseAgentContext(text: string): { author: string; prompt: string } | null {
  const match =
    /^\[([^\]]+)\]: ([\s\S]+?)(?:\n\n(?:Open on their screen: |Recent room chat:\n)[\s\S]*)?$/.exec(
      text.trim(),
    );
  if (!match) return null;
  return { author: match[1].trim(), prompt: match[2].trim() };
}
