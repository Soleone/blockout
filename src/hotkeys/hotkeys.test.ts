import { describe, expect, test, vi } from "vite-plus/test";
import { createHotkeyManager, isEditableTarget, parseShortcut } from "./engine.ts";

function fakeKeyEvent(
  key: string,
  opts: {
    ctrlKey?: boolean;
    metaKey?: boolean;
    shiftKey?: boolean;
    altKey?: boolean;
    repeat?: boolean;
    target?: EventTarget | null;
  } = {},
): KeyboardEvent {
  let defaultPrevented = false;
  return {
    key,
    ctrlKey: opts.ctrlKey ?? false,
    metaKey: opts.metaKey ?? false,
    shiftKey: opts.shiftKey ?? false,
    altKey: opts.altKey ?? false,
    repeat: opts.repeat ?? false,
    target: opts.target ?? null,
    get defaultPrevented() {
      return defaultPrevented;
    },
    preventDefault() {
      defaultPrevented = true;
    },
  } as unknown as KeyboardEvent;
}

describe("hotkeys", () => {
  test("hotkeys.navigate: handles G-prefixed navigation chords, pending chord state, and Escape cancel", () => {
    vi.useFakeTimers();
    try {
      const manager = createHotkeyManager({ mac: false, chordTimeoutMs: 500 });
      const hits: string[] = [];

      manager.register({
        id: "nav.stories",
        shortcut: "g s",
        label: "Storyboards",
        group: "Navigation",
        handler: () => hits.push("stories"),
      });
      manager.register({
        id: "nav.levels",
        shortcut: "g l",
        label: "Levels",
        group: "Navigation",
        handler: () => hits.push("levels"),
      });
      manager.register({
        id: "global.help",
        shortcut: "?",
        label: "Keyboard shortcuts",
        group: "General",
        handler: () => hits.push("help"),
      });

      // Press G -> arms chord, does not fire yet
      const gEvent = fakeKeyEvent("g");
      expect(manager.handleKeyDown(gEvent)).toBe(true);
      expect(gEvent.defaultPrevented).toBe(true);
      expect(manager.getPendingChord()).toEqual({
        prefix: "G",
        options: [
          { key: "S", label: "Storyboards" },
          { key: "L", label: "Levels" },
        ],
      });
      // Referentially stable snapshot while unchanged
      expect(manager.getPendingChord()).toBe(manager.getPendingChord());

      // Press S -> completes chord and prevents default (so 3D viewer ignores S)
      const sEvent = fakeKeyEvent("s");
      expect(manager.handleKeyDown(sEvent)).toBe(true);
      expect(sEvent.defaultPrevented).toBe(true);
      expect(hits).toEqual(["stories"]);
      expect(manager.getPendingChord()).toBeNull();

      // Chord cancelled by Escape
      manager.handleKeyDown(fakeKeyEvent("g"));
      expect(manager.getPendingChord()).not.toBeNull();
      expect(manager.handleKeyDown(fakeKeyEvent("Escape"))).toBe(true);
      expect(manager.getPendingChord()).toBeNull();

      // Chord expires after timeout
      manager.handleKeyDown(fakeKeyEvent("g"));
      vi.advanceTimersByTime(600);
      expect(manager.getPendingChord()).toBeNull();

      // Shifted symbol "?" works with shiftKey=true
      expect(manager.handleKeyDown(fakeKeyEvent("?", { shiftKey: true }))).toBe(true);
      expect(hits).toEqual(["stories", "help"]);
    } finally {
      vi.useRealTimers();
    }
  });

  test("hotkeys.actions: distinguishes plain, shifted, and mod shortcuts and respects enabled flag", () => {
    const manager = createHotkeyManager({ mac: true });
    const hits: string[] = [];

    manager.register({
      id: "viewer.light",
      shortcut: "l",
      label: "Toggle light",
      group: "3D Viewer",
      handler: () => hits.push("light"),
    });
    manager.register({
      id: "variant.lock",
      shortcut: "shift+l",
      label: "Lock in variant",
      group: "Variants",
      handler: () => hits.push("lock"),
    });
    manager.register({
      id: "story.undo",
      shortcut: "mod+z",
      label: "Undo",
      group: "Storyboard",
      handler: () => hits.push("undo"),
    });
    manager.register({
      id: "disabled.action",
      shortcut: "x",
      label: "Disabled",
      group: "General",
      enabled: false,
      handler: () => hits.push("disabled"),
    });

    expect(manager.handleKeyDown(fakeKeyEvent("l"))).toBe(true);
    expect(manager.handleKeyDown(fakeKeyEvent("L", { shiftKey: true }))).toBe(true);
    expect(manager.handleKeyDown(fakeKeyEvent("z", { metaKey: true }))).toBe(true);
    // Ctrl+Z on mac should not match mod+z
    expect(manager.handleKeyDown(fakeKeyEvent("z", { ctrlKey: true }))).toBe(false);
    // Disabled binding should not match
    expect(manager.handleKeyDown(fakeKeyEvent("x"))).toBe(false);

    expect(hits).toEqual(["light", "lock", "undo"]);
  });

  test("hotkeys.editable: ignores keystrokes inside inputs, textareas, contentEditable, and dialogs", () => {
    const manager = createHotkeyManager({ mac: false });
    const fired = vi.fn();
    manager.register({
      id: "viewer.mode",
      shortcut: "v",
      label: "Toggle mode",
      group: "3D Viewer",
      handler: fired,
    });

    const inputTarget = { tagName: "INPUT" } as unknown as EventTarget;
    const textareaTarget = { tagName: "TEXTAREA" } as unknown as EventTarget;
    const editableTarget = { tagName: "DIV", isContentEditable: true } as unknown as EventTarget;
    const dialogTarget = {
      tagName: "BUTTON",
      closest: (sel: string) => (sel.includes('[role="dialog"]') ? {} : null),
    } as unknown as EventTarget;

    expect(isEditableTarget(inputTarget)).toBe(true);
    expect(isEditableTarget(textareaTarget)).toBe(true);
    expect(isEditableTarget(editableTarget)).toBe(true);
    expect(isEditableTarget(dialogTarget)).toBe(true);
    expect(
      isEditableTarget({ tagName: "BUTTON", closest: () => null } as unknown as EventTarget),
    ).toBe(false);

    expect(manager.handleKeyDown(fakeKeyEvent("v", { target: inputTarget }))).toBe(false);
    expect(manager.handleKeyDown(fakeKeyEvent("v", { target: dialogTarget }))).toBe(false);
    expect(fired).not.toHaveBeenCalled();
  });

  test("hotkeys.tooltips: formats display keys and aria-keyshortcuts for chords and modifiers", () => {
    expect(parseShortcut("g s", false)).toEqual({
      steps: [
        { key: "g", mod: false, shift: false, alt: false },
        { key: "s", mod: false, shift: false, alt: false },
      ],
      displayKeys: ["G", "S"],
      ariaKeyShortcuts: "g s",
    });

    expect(parseShortcut("shift+l", false)).toMatchObject({
      displayKeys: ["⇧", "L"],
      ariaKeyShortcuts: "Shift+l",
    });

    expect(parseShortcut("mod+z", true)).toMatchObject({
      displayKeys: ["⌘", "Z"],
      ariaKeyShortcuts: "Meta+z",
    });

    expect(parseShortcut("mod+z", false)).toMatchObject({
      displayKeys: ["Ctrl", "Z"],
      ariaKeyShortcuts: "Control+z",
    });
  });
});
