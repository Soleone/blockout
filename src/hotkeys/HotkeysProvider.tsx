import { Keyboard } from "lucide-react";
import {
  createContext,
  type ReactNode,
  useContext,
  useEffect,
  useEffectEvent,
  useMemo,
  useState,
  useSyncExternalStore,
} from "react";
import { Kbd, KbdGroup } from "@/components/ui/kbd";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetFooter,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import {
  createHotkeyManager,
  type HotkeyBinding,
  type HotkeyGroup,
  type HotkeyManager,
  parseShortcut,
} from "./engine.ts";
import { ShortcutKeys } from "./HotkeyTooltip.tsx";

interface HotkeysContextValue {
  manager: HotkeyManager;
  helpOpen: boolean;
  setHelpOpen: (open: boolean) => void;
}

const HotkeysContext = createContext<HotkeysContextValue | null>(null);

const GROUP_ORDER: HotkeyGroup[] = ["Navigation", "Variants", "Storyboard", "3D Viewer", "General"];

interface StaticShortcut {
  id: string;
  label: string;
  group: HotkeyGroup;
  shortcut?: string;
  displayKeys?: string[];
}

const STATIC_SHORTCUTS: StaticShortcut[] = [
  { id: "static.theme", label: "Theme picker", group: "General", shortcut: "t" },
  { id: "static.agent", label: "Toggle agent sidebar", group: "General", shortcut: "mod+b" },
  {
    id: "static.viewer.wasd",
    label: "Move camera (3D viewer)",
    group: "3D Viewer",
    displayKeys: ["W", "A", "S", "D"],
  },
  {
    id: "static.viewer.qe",
    label: "Move camera up / down (3D viewer)",
    group: "3D Viewer",
    displayKeys: ["Q", "E"],
  },
];

export function HotkeysProvider({ children }: { children: ReactNode }) {
  const [manager] = useState(() => createHotkeyManager());
  const [helpOpen, setHelpOpen] = useState(false);

  // Register the global "?" shortcut to toggle the keyboard shortcuts sheet.
  useEffect(() => {
    return manager.register({
      id: "global.help",
      shortcut: "?",
      label: "Keyboard shortcuts",
      group: "General",
      handler: () => setHelpOpen((prev) => !prev),
    });
  }, [manager]);

  // Listen at the window level; capture=false so local inputs/dialogs run first if needed.
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (helpOpen) {
        if (event.key === "Escape") {
          event.preventDefault();
          setHelpOpen(false);
        }
        return;
      }
      manager.handleKeyDown(event);
    };
    const onBlur = () => manager.clearChord();
    window.addEventListener("keydown", onKeyDown);
    window.addEventListener("blur", onBlur);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("blur", onBlur);
    };
  }, [manager, helpOpen]);

  const value = useMemo(() => ({ manager, helpOpen, setHelpOpen }), [manager, helpOpen]);

  return (
    <HotkeysContext value={value}>
      {children}
      <ChordIndicator manager={manager} />
      <ShortcutsDialog manager={manager} open={helpOpen} onOpenChange={setHelpOpen} />
    </HotkeysContext>
  );
}

/** Registers a keyboard shortcut while the calling component is mounted and enabled. */
export function useHotkey({
  id,
  shortcut,
  label,
  group,
  displayKeys,
  enabled = true,
  hidden = false,
  handler,
}: HotkeyBinding) {
  const ctx = useContext(HotkeysContext);
  const onTrigger = useEffectEvent(handler);
  const displayKeySig = displayKeys?.join("\0");

  useEffect(() => {
    if (!ctx) return;
    return ctx.manager.register({
      id,
      shortcut,
      label,
      group,
      displayKeys: displayKeySig ? displayKeySig.split("\0") : undefined,
      enabled,
      hidden,
      handler: (event) => onTrigger(event),
    });
  }, [ctx, id, shortcut, label, group, enabled, hidden, displayKeySig]);
}

/** Registers digit shortcuts 1..min(count, 9) and groups them as a single 1-9 row in the help dialog. */
export function useNumberHotkeys({
  idPrefix,
  label,
  group,
  count,
  enabled = true,
  onSelect,
}: {
  idPrefix: string;
  label: string;
  group: HotkeyGroup;
  count: number;
  enabled?: boolean;
  onSelect: (index: number) => void;
}) {
  const ctx = useContext(HotkeysContext);
  const handleSelect = useEffectEvent(onSelect);
  const max = Math.min(count, 9);

  useEffect(() => {
    if (!ctx || !enabled || max <= 0) return;
    const unsubs: (() => void)[] = [];
    for (let i = 0; i < max; i++) {
      unsubs.push(
        ctx.manager.register({
          id: `${idPrefix}.${i + 1}`,
          shortcut: String(i + 1),
          label,
          group,
          displayKeys: max > 1 ? [`1–${max}`] : ["1"],
          hidden: i > 0,
          handler: () => handleSelect(i),
        }),
      );
    }
    return () => {
      for (const unsub of unsubs) unsub();
    };
  }, [ctx, idPrefix, label, group, enabled, max]);
}

export function useHotkeysDialog() {
  const ctx = useContext(HotkeysContext);
  if (!ctx) {
    throw new Error("useHotkeysDialog must be used inside <HotkeysProvider>");
  }
  return { open: ctx.helpOpen, setOpen: ctx.setHelpOpen };
}

function ChordIndicator({ manager }: { manager: HotkeyManager }) {
  const chord = useSyncExternalStore(
    manager.subscribe,
    () => manager.getPendingChord(),
    () => null,
  );
  if (!chord) return null;

  return (
    <div
      role="status"
      aria-live="polite"
      className="fixed bottom-6 left-6 z-40 flex flex-wrap items-center gap-2 rounded-lg border border-border bg-popover px-3 py-2 text-xs text-popover-foreground shadow-lg"
    >
      <Kbd>{chord.prefix}</Kbd>
      <span className="text-muted-foreground">then</span>
      {chord.options.map((opt) => (
        <span key={`${opt.key}-${opt.label}`} className="inline-flex items-center gap-1">
          <Kbd>{opt.key}</Kbd>
          <span className="text-muted-foreground">{opt.label}</span>
        </span>
      ))}
    </div>
  );
}

function ShortcutsDialog({
  manager,
  open,
  onOpenChange,
}: {
  manager: HotkeyManager;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const live = useSyncExternalStore(
    manager.subscribe,
    () => manager.getBindings(),
    () => [],
  );

  const grouped = useMemo(() => {
    const items: { id: string; label: string; group: HotkeyGroup; keys: string[] }[] = [];

    for (const binding of live) {
      if (binding.hidden) continue;
      items.push({
        id: binding.id,
        label: binding.label,
        group: binding.group,
        keys: binding.displayKeys ?? parseShortcut(binding.shortcut).displayKeys,
      });
    }

    for (const item of STATIC_SHORTCUTS) {
      items.push({
        id: item.id,
        label: item.label,
        group: item.group,
        keys: item.displayKeys ?? (item.shortcut ? parseShortcut(item.shortcut).displayKeys : []),
      });
    }

    return GROUP_ORDER.map((group) => ({
      group,
      items: items.filter((item) => item.group === group),
    })).filter((section) => section.items.length > 0);
  }, [live]);

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent side="right" className="sm:max-w-md">
        <SheetHeader>
          <SheetTitle>
            <span className="inline-flex items-center gap-2">
              <Keyboard className="size-4 text-muted-foreground" />
              Keyboard shortcuts
            </span>
          </SheetTitle>
          <SheetDescription>Shortcuts shown reflect the current view.</SheetDescription>
        </SheetHeader>

        <div className="flex flex-1 flex-col gap-5 overflow-y-auto px-4 pb-4">
          {grouped.map(({ group, items }) => (
            <section key={group} className="space-y-2">
              <h3 className="text-xs font-medium tracking-wider text-muted-foreground uppercase">
                {group}
              </h3>
              <ul className="space-y-1.5">
                {items.map((item) => (
                  <li key={item.id} className="flex items-center justify-between gap-3 text-sm">
                    <span className="truncate text-foreground">{item.label}</span>
                    <ShortcutKeys keys={item.keys} />
                  </li>
                ))}
              </ul>
            </section>
          ))}
        </div>

        <SheetFooter>
          <div className="flex items-center justify-between border-t border-border pt-3 text-xs text-muted-foreground">
            <span>Disabled while typing in inputs</span>
            <span className="inline-flex items-center gap-1">
              <KbdGroup>
                <Kbd>Esc</Kbd>
              </KbdGroup>
              to close
            </span>
          </div>
        </SheetFooter>
      </SheetContent>
    </Sheet>
  );
}
