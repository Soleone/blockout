import { type FormEvent, type RefObject, useState } from "react";
import {
  Check,
  ChevronDown,
  ChevronRight,
  Copy,
  MapPin,
  RefreshCw,
  RotateCcw,
  Trash2,
  X,
} from "lucide-react";
import type { Area } from "@/area/types.ts";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { HotkeyTooltip } from "@/hotkeys/HotkeyTooltip.tsx";
import type { SpotPick } from "@/viewer/scene.ts";
import { resolveNoteAssetUrl, type StorageMode } from "./api.ts";
import { formatNotesAsText } from "./patch.ts";
import type { AreaNote } from "./types.ts";

interface NotesPanelProps {
  area: Area;
  notes: AreaNote[];
  selectedNoteId: string | null;
  storageMode: StorageMode;
  busyNoteId: string | null;
  draftPick: SpotPick | null;
  draftText: string;
  draftInputRef: RefObject<HTMLInputElement | null>;
  onDraftTextChange: (value: string) => void;
  onSaveDraft: (e: FormEvent) => void;
  onCancelDraft: () => void;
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
  draftPick,
  draftText,
  draftInputRef,
  onDraftTextChange,
  onSaveDraft,
  onCancelDraft,
  onSelectNote,
  onAnswerQuestion,
  onRevertNote,
  onDeleteNote,
  onReload,
}: NotesPanelProps) {
  const [copied, setCopied] = useState(false);
  const [answerDraft, setAnswerDraft] = useState("");
  const [showResolved, setShowResolved] = useState(false);

  const pieceIds = new Set([
    ...area.pieces.map((p) => p.id),
    ...area.interactives.map((i) => i.id),
  ]);

  const indexedNotes = notes.map((note, idx) => ({ note, idx }));
  const openNotes = indexedNotes.filter(({ note }) => note.status !== "done");
  const resolvedNotes = indexedNotes.filter(({ note }) => note.status === "done");
  const resolvedExpanded =
    showResolved || resolvedNotes.some(({ note }) => note.id === selectedNoteId);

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
    <div className="flex flex-col gap-3 rounded-lg border border-chart-2/35 bg-card/70 p-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-1.5 min-w-0">
          <span className="size-2 shrink-0 rounded-full bg-chart-2" />
          <p className="truncate text-xs text-muted-foreground">
            {storageMode === "local"
              ? `${area.id}.notes.json`
              : "Saved in browser. Copy notes to share."}
          </p>
        </div>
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
              {copied ? "Copied" : "Copy"}
            </Button>
          </HotkeyTooltip>
        </div>
      </div>

      {draftPick ? (
        <form
          className="space-y-2.5 rounded-md border border-chart-2/45 bg-background/90 p-2.5 shadow-xs"
          onSubmit={onSaveDraft}
          onKeyDown={(e) => {
            if (e.key === "Escape") onCancelDraft();
          }}
        >
          <div className="flex items-start gap-2.5">
            <img
              src={draftPick.beforeImage}
              alt="Captured view"
              className="h-11 w-16 shrink-0 rounded border border-border object-cover"
            />
            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-1 text-xs font-medium text-foreground">
                <MapPin className="size-3 shrink-0 text-chart-2" />
                <span className="truncate">{draftPick.pieceId ?? "Pinned spot"}</span>
              </div>
              <div className="mt-0.5 font-mono text-2xs text-muted-foreground">
                [{draftPick.point.join(", ")}]
              </div>
            </div>
            <Button
              type="button"
              variant="ghost"
              size="icon-xs"
              aria-label="Cancel note"
              onClick={onCancelDraft}
            >
              <X className="size-3.5" />
            </Button>
          </div>
          <div className="flex items-center gap-1.5">
            <Input
              ref={draftInputRef}
              type="text"
              value={draftText}
              onChange={(e) => onDraftTextChange(e.target.value)}
              placeholder="Note for this spot..."
            />
            <Button type="submit" size="sm" disabled={!draftText.trim()}>
              Save
            </Button>
          </div>
          <p className="text-2xs text-muted-foreground">Enter to save · Esc to cancel</p>
        </form>
      ) : null}

      {notes.length === 0 && !draftPick ? (
        <p className="py-3 text-xs text-muted-foreground">
          Click any spot on the 3D view to drop a note here.
        </p>
      ) : notes.length === 0 ? null : (
        <div className="space-y-2">
          {openNotes.length === 0 ? (
            <p className="py-1 text-xs text-muted-foreground">No open notes.</p>
          ) : (
            <ol className="divide-y divide-border border-t border-border/80">
              {openNotes.map(({ note, idx }) => {
                const active = note.id === selectedNoteId;
                const pieceMissing = Boolean(note.pieceId && !pieceIds.has(note.pieceId));
                const beforeUrl = resolveNoteAssetUrl(area.id, note.beforeImage);
                const afterUrl = resolveNoteAssetUrl(area.id, note.afterImage);
                const statusClass =
                  note.status === "question" ? "text-destructive" : "text-chart-2";

                return (
                  <li key={note.id} className="py-2.5">
                    <button
                      type="button"
                      className="block w-full text-left"
                      onClick={() => onSelectNote(note)}
                    >
                      <div className="flex items-baseline justify-between gap-2">
                        <span className={`text-xs font-semibold ${statusClass}`}>
                          N{idx + 1} · {note.status}
                          {note.author ? ` · ${note.author}` : ""}
                        </span>
                        <span className="truncate font-mono text-2xs text-muted-foreground">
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
                                <figcaption className="text-xs text-muted-foreground">
                                  After
                                </figcaption>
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

          {resolvedNotes.length > 0 ? (
            <div className="border-t border-border/80 pt-2">
              <button
                type="button"
                className="flex w-full items-center gap-1 text-xs font-medium text-muted-foreground hover:text-foreground"
                onClick={() => setShowResolved((v) => !v)}
              >
                {resolvedExpanded ? (
                  <ChevronDown className="size-3.5" />
                ) : (
                  <ChevronRight className="size-3.5" />
                )}
                Resolved ({resolvedNotes.length})
              </button>
              {resolvedExpanded ? (
                <ol className="mt-1 divide-y divide-border">
                  {resolvedNotes.map(({ note, idx }) => {
                    const active = note.id === selectedNoteId;
                    const pieceMissing = Boolean(note.pieceId && !pieceIds.has(note.pieceId));
                    const beforeUrl = resolveNoteAssetUrl(area.id, note.beforeImage);
                    const afterUrl = resolveNoteAssetUrl(area.id, note.afterImage);

                    return (
                      <li key={note.id} className="py-2">
                        <button
                          type="button"
                          className="block w-full text-left"
                          onClick={() => onSelectNote(note)}
                        >
                          <div className="flex items-baseline justify-between gap-2">
                            <span className="text-xs font-semibold text-muted-foreground">
                              N{idx + 1} · done
                              {note.author ? ` · ${note.author}` : ""}
                            </span>
                            <span className="truncate font-mono text-2xs text-muted-foreground">
                              {note.pieceId
                                ? `${note.pieceId}${pieceMissing ? " (removed)" : ""}`
                                : `[${note.point.join(", ")}]`}
                            </span>
                          </div>
                          <p className="mt-1 text-sm text-muted-foreground">{note.text}</p>
                        </button>

                        {active ? (
                          <div className="mt-2 space-y-2.5">
                            {note.reply ? (
                              <div className="rounded-md border border-border bg-muted/50 px-2.5 py-2 text-xs text-foreground">
                                <span className="font-semibold">Changed: </span>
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
                                    <figcaption className="text-xs text-muted-foreground">
                                      After
                                    </figcaption>
                                    <img
                                      src={afterUrl}
                                      alt={`After view for note ${idx + 1}`}
                                      className="aspect-video w-full rounded border border-border object-cover"
                                    />
                                  </figure>
                                ) : null}
                              </div>
                            ) : null}

                            <div className="flex flex-wrap items-center gap-1.5">
                              {note.patchFile && storageMode === "local" ? (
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
              ) : null}
            </div>
          ) : null}
        </div>
      )}
    </div>
  );
}
