import type { ReactElement } from "react";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/soleone/tooltip/tooltip";
import { Kbd, KbdGroup } from "@/components/ui/kbd";
import { parseShortcut } from "./engine.ts";

/** Renders a formatted keyboard shortcut as one or more <Kbd> caps. */
export function ShortcutKeys({ shortcut, keys }: { shortcut?: string; keys?: string[] }) {
  const display = keys ?? (shortcut ? parseShortcut(shortcut).displayKeys : []);
  if (display.length === 0) return null;
  return (
    <KbdGroup>
      {display.map((key, idx) => (
        <Kbd key={`${key}-${idx}`}>{key}</Kbd>
      ))}
    </KbdGroup>
  );
}

/** Wraps an interactive control in a tooltip that displays its label and keyboard shortcut. */
export function HotkeyTooltip({
  label,
  shortcut,
  keys,
  side = "bottom",
  children,
}: {
  label: string;
  shortcut?: string;
  keys?: string[];
  side?: "top" | "bottom" | "left" | "right";
  children: ReactElement;
}) {
  const parsed = shortcut ? parseShortcut(shortcut) : undefined;
  const display = keys ?? parsed?.displayKeys ?? [];

  return (
    <Tooltip>
      <TooltipTrigger aria-keyshortcuts={parsed?.ariaKeyShortcuts} render={children} />
      <TooltipContent side={side}>
        <span>{label}</span>
        {display.length > 0 ? <ShortcutKeys keys={display} /> : null}
      </TooltipContent>
    </Tooltip>
  );
}
