import { Pencil } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { cn } from "@/lib/utils";

interface InlineEditProps {
  value: string;
  onSave: (next: string) => void | Promise<void>;
  ariaLabel: string;
  placeholder?: string;
  multiline?: boolean;
  required?: boolean;
  disabled?: boolean;
  className?: string;
  inputClassName?: string;
}

/**
 * Click-to-edit inline text field. Single-line commits on Enter or blur;
 * multiline commits on Cmd/Ctrl+Enter or blur. Escape cancels.
 */
export function InlineEdit({
  value,
  onSave,
  ariaLabel,
  placeholder = "Click to edit...",
  multiline = false,
  required = false,
  disabled = false,
  className,
  inputClassName,
}: InlineEditProps) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(value);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const cancelledRef = useRef(false);

  useEffect(() => {
    if (!editing) return;
    if (multiline) {
      const el = textareaRef.current;
      if (el) {
        el.focus();
        el.setSelectionRange(el.value.length, el.value.length);
        el.style.height = "auto";
        el.style.height = `${el.scrollHeight}px`;
      }
    } else {
      const el = inputRef.current;
      if (el) {
        el.focus();
        el.setSelectionRange(el.value.length, el.value.length);
      }
    }
  }, [editing, multiline]);

  function startEditing(e: React.MouseEvent | React.KeyboardEvent) {
    e.stopPropagation();
    if (disabled) return;
    cancelledRef.current = false;
    setDraft(value);
    setEditing(true);
  }

  function cancel() {
    cancelledRef.current = true;
    setDraft(value);
    setEditing(false);
  }

  function commit() {
    if (cancelledRef.current) {
      cancelledRef.current = false;
      return;
    }
    setEditing(false);
    const trimmed = draft.trim();
    if (required && !trimmed) {
      setDraft(value);
      return;
    }
    if (trimmed === value.trim()) return;
    void onSave(trimmed);
  }

  if (editing) {
    const sharedInputClass = cn(
      "w-full rounded-md border border-ring bg-background px-2 py-0.5 text-foreground outline-none ring-2 ring-ring/30",
      className,
      inputClassName,
    );

    if (multiline) {
      return (
        <textarea
          ref={textareaRef}
          rows={2}
          aria-label={ariaLabel}
          value={draft}
          placeholder={placeholder}
          className={cn(sharedInputClass, "resize-none leading-normal")}
          onClick={(e) => e.stopPropagation()}
          onChange={(e) => {
            setDraft(e.target.value);
            e.target.style.height = "auto";
            e.target.style.height = `${e.target.scrollHeight}px`;
          }}
          onBlur={commit}
          onKeyDown={(e) => {
            e.stopPropagation();
            if (e.key === "Escape") {
              e.preventDefault();
              cancel();
            } else if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) {
              e.preventDefault();
              e.currentTarget.blur();
            }
          }}
        />
      );
    }

    return (
      <input
        ref={inputRef}
        type="text"
        aria-label={ariaLabel}
        value={draft}
        placeholder={placeholder}
        className={sharedInputClass}
        onClick={(e) => e.stopPropagation()}
        onChange={(e) => setDraft(e.target.value)}
        onBlur={commit}
        onKeyDown={(e) => {
          e.stopPropagation();
          if (e.key === "Escape") {
            e.preventDefault();
            cancel();
          } else if (e.key === "Enter") {
            e.preventDefault();
            e.currentTarget.blur();
          }
        }}
      />
    );
  }

  const isEmpty = !value.trim();

  return (
    <button
      type="button"
      disabled={disabled}
      aria-label={ariaLabel}
      title="Click to edit"
      onClick={startEditing}
      className={cn(
        // Compensate for -mx-1.5 (0.75rem total) so border-box max-width matches
        // the parent width instead of squeezing shrink-to-fit titles into wrapping.
        "group/inline -mx-1.5 inline-flex max-w-[calc(100%+0.75rem)] items-baseline gap-1.5 rounded-md px-1.5 py-0.5 text-left outline-none transition-colors hover:bg-muted/60 focus-visible:ring-2 focus-visible:ring-ring disabled:pointer-events-none disabled:opacity-60",
        multiline && "w-full whitespace-pre-wrap",
        className,
      )}
    >
      <span className={cn("min-w-0", isEmpty && "italic text-muted-foreground/70")}>
        {isEmpty ? placeholder : value}
      </span>
      <Pencil
        aria-hidden
        className={cn(
          "size-3.5 shrink-0 text-muted-foreground transition-opacity",
          isEmpty
            ? "opacity-50 group-hover/inline:opacity-90"
            : "opacity-0 group-hover/inline:opacity-70",
        )}
      />
    </button>
  );
}
