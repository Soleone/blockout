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

/** Formats an agent prompt with speaker attribution and recent room chat context. */
export function formatAgentContext(
  senderName: string,
  prompt: string,
  recentRoomChat: { author: string; text: string }[],
): string {
  const recent = recentRoomChat.slice(-6);
  if (recent.length === 0) return `[${senderName}]: ${prompt}`;
  const transcript = recent.map((m) => `${m.author}: ${m.text}`).join("\n");
  return `Recent room chat:\n${transcript}\n\n[${senderName}]: ${prompt}`;
}

/** Extracts speaker and prompt from a message formatted by formatAgentContext. */
export function parseAgentContext(text: string): { author: string; prompt: string } | null {
  const match = /^(?:Recent room chat:\n[\s\S]*?\n\n)?\[([^\]]+)\]:\s*([\s\S]+)$/.exec(text.trim());
  if (!match) return null;
  return { author: match[1].trim(), prompt: match[2].trim() };
}
