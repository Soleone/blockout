import { useState } from "react";
import { Check, Copy, RefreshCw, RotateCcw, Trash2 } from "lucide-react";
import type { Area } from "@/area/types.ts";
import { Button } from "@/components/ui/button";
import { HotkeyTooltip } from "@/hotkeys/HotkeyTooltip.tsx";
import { resolveNoteAssetUrl, type StorageMode } from "./api.ts";
import { formatNotesAsText } from "./patch.ts";
import type { AreaNote } from "./types.ts";

interface NotesPanelProps {
  area: Area;
  notes: AreaNote[];
  selectedNoteId: string | null;
  storageMode: StorageMode;
  busyNoteId: string | null;
  onSelectNote: (note: AreaNote) => void;
  onAnswerQuestion: (noteId: string, answer: string) => void;
  onRevertNote: (noteId: string) => void;
  onDeleteNote: (noteId: string) => void;
  onReload: () => void;
}

export function NotesPanel({
  area,
  notes,
  selectedNoteId,
  storageMode,
  busyNoteId,
  onSelectNote,
  onAnswerQuestion,
  onRevertNote,
  onDeleteNote,
  onReload,
}: NotesPanelProps) {
  const [copied, setCopied] = useState(false);
  const [answerDraft, setAnswerDraft] = useState("");

  const pieceIds = new Set([
    ...area.pieces.map((p) => p.id),
    ...area.interactives.map((i) => i.id),
  ]);

  const handleCopy = async () => {
    const text = formatNotesAsText(area, notes);
    try {
      await navigator.clipboard.writeText(text);
    } catch {
      const ta = document.createElement("textarea");
      ta.value = text;
      document.body.append(ta);
      ta.select();
      document.execCommand("copy");
      ta.remove();
    }
    setCopied(true);
    setTimeout(() => setCopied(false), 1800);
  };

  return (
    <div className="flex flex-col gap-3 border-t border-border pt-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-xs text-muted-foreground">
          {storageMode === "local"
            ? `Saved to ${area.id}.notes.json`
            : "Saved in browser. Copy notes to share."}
        </p>
        <div className="flex items-center gap-1.5">
          {storageMode === "local" ? (
            <HotkeyTooltip label="Reload area and notes from disk" shortcut="r">
              <Button variant="outline" size="xs" onClick={onReload}>
                <RefreshCw className="size-3.5" />
                Reload
              </Button>
            </HotkeyTooltip>
          ) : null}
          <HotkeyTooltip label="Copy notes as plain text">
            <Button
              variant="outline"
              size="xs"
              disabled={notes.length === 0}
              onClick={() => {
                void handleCopy();
              }}
            >
              {copied ? <Check className="size-3.5" /> : <Copy className="size-3.5" />}
              {copied ? "Copied" : "Copy notes"}
            </Button>
          </HotkeyTooltip>
        </div>
      </div>

      {notes.length === 0 ? (
        <p className="py-4 text-sm text-muted-foreground">
          Click or tap any spot on the sketch (from above or while walking) to leave a note.
        </p>
      ) : (
        <ol className="divide-y divide-border border-t border-border">
          {notes.map((note, idx) => {
            const active = note.id === selectedNoteId;
            const pieceMissing = Boolean(note.pieceId && !pieceIds.has(note.pieceId));
            const beforeUrl = resolveNoteAssetUrl(area.id, note.beforeImage);
            const afterUrl = resolveNoteAssetUrl(area.id, note.afterImage);
            const statusClass =
              note.status === "question"
                ? "text-destructive"
                : note.status === "done"
                  ? "text-muted-foreground"
                  : "text-primary";

            return (
              <li key={note.id} className="py-2.5">
                <button
                  type="button"
                  className="block w-full text-left"
                  onClick={() => onSelectNote(note)}
                >
                  <div className="flex items-baseline justify-between gap-2">
                    <span className={`text-sm font-medium ${statusClass}`}>
                      N{idx + 1} · {note.status}
                    </span>
                    <span className="truncate text-xs text-muted-foreground">
                      {note.pieceId
                        ? `${note.pieceId}${pieceMissing ? " (removed)" : ""}`
                        : `[${note.point.join(", ")}]`}
                    </span>
                  </div>
                  <p className="mt-1 text-sm text-foreground">{note.text}</p>
                </button>

                {active ? (
                  <div className="mt-2 space-y-2.5">
                    {note.reply ? (
                      <div className="rounded-md border border-border bg-muted/50 px-2.5 py-2 text-xs text-foreground">
                        <span className="font-semibold">
                          {note.status === "question" ? "Question: " : "Changed: "}
                        </span>
                        {note.reply}
                      </div>
                    ) : null}

                    {beforeUrl || afterUrl ? (
                      <div className="grid grid-cols-2 gap-2">
                        {beforeUrl ? (
                          <figure className="space-y-1">
                            <figcaption className="text-xs text-muted-foreground">
                              Before
                            </figcaption>
                            <img
                              src={beforeUrl}
                              alt={`Before view for note ${idx + 1}`}
                              className="aspect-video w-full rounded border border-border object-cover"
                            />
                          </figure>
                        ) : null}
                        {afterUrl ? (
                          <figure className="space-y-1">
                            <figcaption className="text-xs text-muted-foreground">After</figcaption>
                            <img
                              src={afterUrl}
                              alt={`After view for note ${idx + 1}`}
                              className="aspect-video w-full rounded border border-border object-cover"
                            />
                          </figure>
                        ) : null}
                      </div>
                    ) : null}

                    {note.status === "question" ? (
                      <form
                        className="flex gap-1.5"
                        onSubmit={(e) => {
                          e.preventDefault();
                          const trimmed = answerDraft.trim();
                          if (!trimmed) return;
                          onAnswerQuestion(note.id, trimmed);
                          setAnswerDraft("");
                        }}
                      >
                        <input
                          type="text"
                          value={answerDraft}
                          onChange={(e) => setAnswerDraft(e.target.value)}
                          placeholder="Reply and reopen..."
                          className="h-8 min-w-0 flex-1 rounded-md border border-input bg-background px-2 text-xs text-foreground"
                        />
                        <Button type="submit" size="xs">
                          Reply
                        </Button>
                      </form>
                    ) : null}

                    <div className="flex flex-wrap items-center gap-1.5">
                      {note.status === "done" && note.patchFile && storageMode === "local" ? (
                        <Button
                          variant="outline"
                          size="xs"
                          disabled={busyNoteId === note.id}
                          onClick={() => onRevertNote(note.id)}
                        >
                          <RotateCcw className="size-3.5" />
                          Put it back
                        </Button>
                      ) : null}
                      <Button
                        variant="ghost"
                        size="xs"
                        disabled={busyNoteId === note.id}
                        onClick={() => onDeleteNote(note.id)}
                      >
                        <Trash2 className="size-3.5" />
                        Delete
                      </Button>
                    </div>
                  </div>
                ) : null}
              </li>
            );
          })}
        </ol>
      )}
    </div>
  );
}
