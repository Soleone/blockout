import { Check, ChevronDown, Columns3, CopyPlus, GitFork, Lock, Unlock } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { useHotkey } from "@/hotkeys/HotkeysProvider.tsx";
import { HotkeyTooltip, ShortcutKeys } from "@/hotkeys/HotkeyTooltip.tsx";

export interface VariantOption {
  id: string;
  label: string;
}

/** Unified variant status, lock-in, and alternate-switcher used by both Storyboards and Levels. */
export function VariantMenu({
  variants,
  activeId,
  pickedId,
  compareMode,
  busy = false,
  onSelect,
  onCompare,
  onPick,
  onUnpick,
  onDuplicate,
}: {
  variants: VariantOption[];
  activeId?: string;
  pickedId?: string;
  compareMode: boolean;
  busy?: boolean;
  onSelect: (id: string) => void;
  onCompare: () => void;
  onPick: (id: string) => void;
  onUnpick: () => void;
  onDuplicate: (id: string) => void;
}) {
  const isLockedHere = !compareMode && Boolean(activeId && pickedId === activeId);
  const viewingAlternate = !compareMode && Boolean(pickedId && activeId && pickedId !== activeId);
  const canCompareToggle = compareMode ? Boolean(pickedId || variants[0]) : variants.length > 1;
  const canStepVariant = !compareMode && variants.length > 1 && Boolean(activeId);

  const stepVariant = (delta: number) => {
    if (!activeId || variants.length < 2) return;
    const idx = variants.findIndex((v) => v.id === activeId);
    if (idx === -1) return;
    const next = variants[(idx + delta + variants.length) % variants.length];
    if (next) onSelect(next.id);
  };

  useHotkey({
    id: "variant.compare",
    shortcut: "c",
    label: compareMode ? "Exit compare" : "Compare variants",
    group: "Variants",
    enabled: variants.length > 0 && canCompareToggle,
    handler: () => {
      if (compareMode) {
        const target = pickedId ?? variants[0]?.id;
        if (target) onSelect(target);
      } else {
        onCompare();
      }
    },
  });

  useHotkey({
    id: "variant.prev",
    shortcut: "[",
    label: "Previous variant",
    group: "Variants",
    enabled: canStepVariant,
    handler: () => stepVariant(-1),
  });

  useHotkey({
    id: "variant.next",
    shortcut: "]",
    label: "Next variant",
    group: "Variants",
    enabled: canStepVariant,
    handler: () => stepVariant(1),
  });

  useHotkey({
    id: "variant.lock",
    shortcut: "shift+l",
    label: "Lock in variant",
    group: "Variants",
    enabled: !compareMode && Boolean(activeId) && !isLockedHere && !busy,
    handler: () => {
      if (activeId) onPick(activeId);
    },
  });

  useHotkey({
    id: "variant.duplicate",
    shortcut: "shift+d",
    label: "Duplicate variant",
    group: "Variants",
    enabled: !compareMode && Boolean(activeId) && !busy,
    handler: () => {
      if (activeId) onDuplicate(activeId);
    },
  });

  if (variants.length === 0) return null;

  if (compareMode) {
    return (
      <div className="flex flex-wrap items-center gap-2">
        {pickedId ? (
          <HotkeyTooltip label="Return to locked variant" shortcut="c">
            <Button variant="outline" size="sm" onClick={() => onSelect(pickedId)}>
              <Lock data-icon="inline-start" />
              Back to locked
            </Button>
          </HotkeyTooltip>
        ) : null}
      </div>
    );
  }

  return (
    <div className="flex flex-wrap items-center gap-2">
      {isLockedHere ? (
        <Badge variant="secondary">
          <Lock data-icon="inline-start" />
          Locked
        </Badge>
      ) : viewingAlternate && activeId && pickedId ? (
        <>
          <Badge variant="outline">Alternate</Badge>
          <HotkeyTooltip label="Jump back to locked variant">
            <Button variant="outline" size="sm" onClick={() => onSelect(pickedId)}>
              Back to locked
            </Button>
          </HotkeyTooltip>
          <HotkeyTooltip label="Lock this variant instead" shortcut="shift+l">
            <Button size="sm" disabled={busy} onClick={() => onPick(activeId)}>
              <Lock data-icon="inline-start" />
              Lock this instead
            </Button>
          </HotkeyTooltip>
        </>
      ) : activeId ? (
        <>
          {variants.length > 1 ? (
            <HotkeyTooltip label="Compare all variants" shortcut="c">
              <Button variant="outline" size="sm" onClick={onCompare}>
                <Columns3 data-icon="inline-start" />
                Compare ({variants.length})
              </Button>
            </HotkeyTooltip>
          ) : null}
          <HotkeyTooltip label="Lock in this variant" shortcut="shift+l">
            <Button size="sm" disabled={busy} onClick={() => onPick(activeId)}>
              <Lock data-icon="inline-start" />
              Lock in
            </Button>
          </HotkeyTooltip>
        </>
      ) : null}

      <DropdownMenu>
        <HotkeyTooltip
          label="Switch or manage variants"
          keys={variants.length > 1 ? ["[", "]"] : undefined}
        >
          <DropdownMenuTrigger
            render={
              <Button variant="outline" size="sm" disabled={busy}>
                <GitFork data-icon="inline-start" />
                Variants ({variants.length})
                <ChevronDown data-icon="inline-end" />
              </Button>
            }
          />
        </HotkeyTooltip>
        <DropdownMenuContent align="end" className="min-w-56">
          <DropdownMenuGroup>
            <DropdownMenuLabel>Variants</DropdownMenuLabel>
            {variants.map((variant) => {
              const isPicked = variant.id === pickedId;
              const isCurrent = variant.id === activeId;
              return (
                <DropdownMenuItem key={variant.id} onClick={() => onSelect(variant.id)}>
                  {isPicked ? (
                    <Lock className="size-3.5 text-primary" />
                  ) : (
                    <GitFork className="size-3.5 text-muted-foreground" />
                  )}
                  <span className="min-w-0 flex-1 truncate">{variant.label}</span>
                  {isCurrent ? <Check className="size-3.5 text-muted-foreground" /> : null}
                </DropdownMenuItem>
              );
            })}
          </DropdownMenuGroup>

          <DropdownMenuSeparator />

          {variants.length > 1 ? (
            <DropdownMenuItem onClick={onCompare}>
              <Columns3 className="size-3.5" />
              <span className="flex-1">Compare all variants</span>
              <ShortcutKeys shortcut="c" />
            </DropdownMenuItem>
          ) : null}
          {activeId ? (
            <DropdownMenuItem onClick={() => onDuplicate(activeId)}>
              <CopyPlus className="size-3.5" />
              <span className="flex-1">Duplicate as new variant</span>
              <ShortcutKeys shortcut="shift+d" />
            </DropdownMenuItem>
          ) : null}
          {pickedId ? (
            <DropdownMenuItem onClick={onUnpick}>
              <Unlock className="size-3.5" />
              Unlock (return to exploring)
            </DropdownMenuItem>
          ) : null}
        </DropdownMenuContent>
      </DropdownMenu>
    </div>
  );
}
