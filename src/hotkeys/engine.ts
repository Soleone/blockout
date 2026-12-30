export type HotkeyGroup =
  | "Navigation"
  | "Variants"
  | "Storyboard"
  | "World"
  | "3D Viewer"
  | "General";

export interface HotkeyBinding {
  id: string;
  /** Shortcut spec such as "g s", "shift+l", "mod+z", "v", "?", "[", "1". */
  shortcut: string;
  label: string;
  group: HotkeyGroup;
  /** Optional display override for the shortcuts dialog (e.g. "1-9"). */
  displayKeys?: string[];
  /** When false, the binding is inactive and hidden from the shortcuts dialog. */
  enabled?: boolean;
  /** Hide from the shortcuts dialog (e.g. individual 2..9 bindings grouped under 1-9). */
  hidden?: boolean;
  handler: (event: KeyboardEvent) => void;
}

interface ParsedStep {
  key: string;
  mod: boolean;
  shift: boolean;
  alt: boolean;
}

export interface ParsedShortcut {
  steps: ParsedStep[];
  /** Human-readable key labels for <Kbd>, e.g. ["G", "S"] or ["⇧", "L"]. */
  displayKeys: string[];
  /** Standard aria-keyshortcuts string. */
  ariaKeyShortcuts: string;
}

function isMacPlatform(): boolean {
  if (typeof navigator === "undefined") return false;
  return /Mac|iPhone|iPad|iPod/i.test(navigator.platform || navigator.userAgent);
}

const KEY_DISPLAY: Record<string, string> = {
  escape: "Esc",
  enter: "Enter",
  backspace: "⌫",
  arrowup: "↑",
  arrowdown: "↓",
  arrowleft: "←",
  arrowright: "→",
  " ": "Space",
};

function formatKeyLabel(key: string): string {
  const lower = key.toLowerCase();
  if (KEY_DISPLAY[lower]) return KEY_DISPLAY[lower];
  return key.length === 1 ? key.toUpperCase() : key;
}

function formatAriaKey(step: ParsedStep, mac: boolean): string {
  const parts: string[] = [];
  if (step.mod) parts.push(mac ? "Meta" : "Control");
  if (step.alt) parts.push("Alt");
  if (step.shift) parts.push("Shift");
  parts.push(step.key === " " ? "Space" : step.key);
  return parts.join("+");
}

/** Parses a shortcut spec like "g s", "shift+l", "mod+z", or "?". */
export function parseShortcut(spec: string, mac = isMacPlatform()): ParsedShortcut {
  const rawSteps = spec.trim().split(/\s+/).filter(Boolean);

  const steps: ParsedStep[] = [];
  const displayKeys: string[] = [];
  const ariaParts: string[] = [];

  for (const raw of rawSteps) {
    const tokens = raw.split("+").filter(Boolean);
    let mod = false;
    let shift = false;
    let alt = false;
    let key = "";

    for (const token of tokens) {
      const lower = token.toLowerCase();
      if (lower === "mod" || lower === "cmd" || lower === "ctrl") {
        mod = true;
      } else if (lower === "shift") {
        shift = true;
      } else if (lower === "alt" || lower === "option") {
        alt = true;
      } else {
        key = lower;
      }
    }

    const step: ParsedStep = { key, mod, shift, alt };
    steps.push(step);

    if (mod) displayKeys.push(mac ? "⌘" : "Ctrl");
    if (alt) displayKeys.push(mac ? "⌥" : "Alt");
    if (shift) displayKeys.push("⇧");
    displayKeys.push(formatKeyLabel(key));
    ariaParts.push(formatAriaKey(step, mac));
  }

  return {
    steps,
    displayKeys,
    ariaKeyShortcuts: ariaParts.join(" "),
  };
}

/** Returns true when a key event comes from an editable control or an open modal/menu. */
export function isEditableTarget(target: EventTarget | null): boolean {
  if (!target || typeof target !== "object") return false;
  const el = target as {
    isContentEditable?: boolean;
    tagName?: string;
    closest?: (selector: string) => unknown;
  };
  if (el.isContentEditable) return true;
  const tag = el.tagName?.toUpperCase();
  if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return true;
  if (
    typeof el.closest === "function" &&
    el.closest('[role="dialog"], [role="listbox"], [role="combobox"], [role="menu"]') !== null
  ) {
    return true;
  }
  return false;
}

/** Matches a KeyboardEvent against a single parsed step. */
function matchesStep(event: KeyboardEvent, step: ParsedStep, mac = isMacPlatform()): boolean {
  const eventKey = event.key.toLowerCase();
  if (eventKey !== step.key) return false;

  const hasMod = mac ? event.metaKey : event.ctrlKey;
  const hasOtherMod = mac ? event.ctrlKey : event.metaKey;
  if (hasOtherMod) return false;
  if (step.mod !== hasMod) return false;
  if (step.alt !== event.altKey) return false;

  // Characters like "?" or "!" inherently require Shift on most layouts, so don't reject them when shift isn't explicitly written.
  const isShiftedSymbol = step.key.length === 1 && !/[a-z0-9]/.test(step.key);
  if (!isShiftedSymbol && step.shift !== event.shiftKey) return false;

  return true;
}

interface PendingChord {
  prefix: string;
  options: { key: string; label: string }[];
}

export interface HotkeyManager {
  register: (binding: HotkeyBinding) => () => void;
  update: (binding: HotkeyBinding) => void;
  handleKeyDown: (event: KeyboardEvent) => boolean;
  getBindings: () => HotkeyBinding[];
  getPendingChord: () => PendingChord | null;
  clearChord: () => void;
  subscribe: (listener: () => void) => () => void;
}

const CHORD_TIMEOUT_MS = 900;

export function createHotkeyManager(options?: {
  mac?: boolean;
  chordTimeoutMs?: number;
}): HotkeyManager {
  const mac = options?.mac ?? isMacPlatform();
  const chordTimeoutMs = options?.chordTimeoutMs ?? CHORD_TIMEOUT_MS;

  const bindings = new Map<string, { binding: HotkeyBinding; parsed: ParsedShortcut }>();
  const listeners = new Set<() => void>();

  let pendingPrefix: string | null = null;
  let chordTimer: ReturnType<typeof setTimeout> | null = null;
  let cachedBindings: HotkeyBinding[] = [];
  let cachedChord: PendingChord | null = null;

  const activeEntries = () =>
    [...bindings.values()].filter((entry) => entry.binding.enabled !== false);

  const recomputeSnapshots = () => {
    const entries = activeEntries();
    cachedBindings = entries.map((entry) => entry.binding);

    if (!pendingPrefix) {
      cachedChord = null;
      return;
    }
    const opts: { key: string; label: string }[] = [];
    for (const { binding, parsed } of entries) {
      if (parsed.steps.length === 2 && parsed.steps[0].key === pendingPrefix) {
        opts.push({
          key: formatKeyLabel(parsed.steps[1].key),
          label: binding.label,
        });
      }
    }
    cachedChord = opts.length > 0 ? { prefix: formatKeyLabel(pendingPrefix), options: opts } : null;
  };

  const emit = () => {
    recomputeSnapshots();
    for (const listener of listeners) listener();
  };

  const clearChord = () => {
    if (chordTimer !== null) {
      clearTimeout(chordTimer);
      chordTimer = null;
    }
    if (pendingPrefix !== null) {
      pendingPrefix = null;
      emit();
    }
  };

  const getPendingChord = (): PendingChord | null => cachedChord;

  const register = (binding: HotkeyBinding) => {
    bindings.set(binding.id, { binding, parsed: parseShortcut(binding.shortcut, mac) });
    emit();
    return () => {
      bindings.delete(binding.id);
      emit();
    };
  };

  const update = (binding: HotkeyBinding) => {
    bindings.set(binding.id, { binding, parsed: parseShortcut(binding.shortcut, mac) });
    emit();
  };

  const handleKeyDown = (event: KeyboardEvent): boolean => {
    if (event.defaultPrevented || event.repeat) return false;
    if (isEditableTarget(event.target)) {
      clearChord();
      return false;
    }

    const entries = activeEntries();

    // 1. If a chord prefix is pending, try to complete it first.
    if (pendingPrefix !== null) {
      const prefix = pendingPrefix;
      clearChord();

      if (event.key === "Escape") {
        event.preventDefault();
        return true;
      }

      for (const { binding, parsed } of entries) {
        if (
          parsed.steps.length === 2 &&
          parsed.steps[0].key === prefix &&
          matchesStep(event, parsed.steps[1], mac)
        ) {
          event.preventDefault();
          binding.handler(event);
          return true;
        }
      }
      // Unmatched second key: fall through in case it's a standalone shortcut.
    }

    // 2. Check if this key starts any active two-step chord.
    const startsChord = entries.some(
      ({ parsed }) => parsed.steps.length === 2 && matchesStep(event, parsed.steps[0], mac),
    );
    if (startsChord) {
      event.preventDefault();
      pendingPrefix = event.key.toLowerCase();
      chordTimer = setTimeout(clearChord, chordTimeoutMs);
      emit();
      return true;
    }

    // 3. Check single-step bindings (most recently registered wins if two share a key).
    for (let i = entries.length - 1; i >= 0; i--) {
      const { binding, parsed } = entries[i];
      if (parsed.steps.length === 1 && matchesStep(event, parsed.steps[0], mac)) {
        event.preventDefault();
        binding.handler(event);
        return true;
      }
    }

    return false;
  };

  const getBindings = () => cachedBindings;

  const subscribe = (listener: () => void) => {
    listeners.add(listener);
    return () => {
      listeners.delete(listener);
    };
  };

  return {
    register,
    update,
    handleKeyDown,
    getBindings,
    getPendingChord,
    clearChord,
    subscribe,
  };
}
