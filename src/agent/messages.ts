import type { AgentEntry, AgentPart } from "@soleone/agent-host/client";
import { type AgentMessage, type AgentTool, piStep, type PiStep } from "@/components/soleone/agent";

const step = (running: string, complete: string, subject: string): PiStep => ({
  verbs: { running, complete, error: `Failed ${running.toLowerCase()}` },
  subject: () => subject,
});

const steps: Record<string, PiStep> = {
  get_view: step("Looking at", "Looked at", "what you have open"),
  list_storyboards: step("Listing", "Listed", "storyboards and levels"),
  get_storyboard: step("Reading", "Read", "the storyboard"),
  preview_level: step("Sketching", "Sketched", "a 3D preview"),
  get_level: step("Reading", "Read", "the level"),
  check_level: step("Checking", "Checked", "the level"),
  list_notes: step("Reading", "Read", "the spot notes"),
  update_note: step("Updating", "Updated", "a spot note"),
  get_world: step("Reading", "Read", "the world map"),
  change_world: step("Changing", "Changed", "the world map"),
  create_storyboard: step("Starting", "Started", "a storyboard"),
  save_notes: step("Updating", "Updated", "the notes"),
  save_draft: {
    ...step("Drawing", "Drew", "a draft"),
    subject: ({ draft }) => {
      const title = (draft as { title?: string } | undefined)?.title;
      return title ? `“${title}”` : "a draft";
    },
  },
  change_draft: step("Changing", "Changed", "the draft"),
  remove_draft: step("Removing", "Removed", "a draft"),
  show: step("Opening", "Opened", "it on the page"),
};

/** A part still streaming can leave gaps before it. */
function textOf(content: string | AgentPart[]): string {
  if (typeof content === "string") return content;
  return content.flatMap((part) => (part?.type === "text" ? [part.text] : [])).join("\n\n");
}

/** `timestamp` is in milliseconds; messages from older chats have none. */
export type PanelMessage = AgentMessage & { timestamp?: number };

/** The conversation as the panel draws it: tool results move into the call they answer. */
export function panelMessages(entries: AgentEntry[], busy: boolean): PanelMessage[] {
  const results = new Map(
    entries.flatMap((entry) => (entry.role === "toolResult" ? [[entry.toolCallId, entry]] : [])),
  );
  return entries.flatMap((entry, index): PanelMessage[] => {
    if (entry.role === "toolResult") return [];
    const id = String(index);
    const { timestamp } = entry;
    if (entry.role === "user") {
      const parts = typeof entry.content === "string" ? [] : entry.content;
      const images = parts.flatMap((part) => (part.type === "image" ? [part] : []));
      return [{ id, role: "user", text: textOf(entry.content), images, timestamp }];
    }
    const tools = entry.content.flatMap((part): AgentTool[] => {
      if (part?.type !== "toolCall") return [];
      const result = results.get(part.id);
      // A call without a result after the run ended was cut off.
      const status = result ? (result.isError ? "error" : "complete") : busy ? "running" : "error";
      const output = result && textOf(result.content);
      const { name, arguments: args } = part;
      return [
        {
          id: part.id,
          name,
          status,
          output,
          arguments: args,
          ...piStep(part, status, output, steps),
        },
      ];
    });
    const error = entry.stopReason === "error" && `**Error:** ${entry.errorMessage}`;
    const text = [textOf(entry.content), error].filter(Boolean).join("\n\n");
    return [{ id, role: "assistant", text, tools, timestamp }];
  });
}
