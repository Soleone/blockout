import { Box, ChevronDown, GitFork, Layers, Lock, Unlink } from "lucide-react";
import { Button } from "@/components/ui/button";
import { ButtonGroup } from "@/components/ui/button-group";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { HotkeyTooltip } from "@/hotkeys/HotkeyTooltip.tsx";
import type { LevelGroup } from "@/workspace/types.ts";
import type { Moment } from "./types.ts";

/** What a beat leads to: its sub-storyboard and its 3D sketch. Quiet until linked, then a button that opens it. */
export function BeatLinks({
  moment,
  levels,
  busy,
  onOpenLevel,
  onLinkLevel,
  onOpenSubStory,
  onExpandBeat,
}: {
  moment: Moment;
  levels: LevelGroup[];
  busy: boolean;
  onOpenLevel: (level: string) => void;
  onLinkLevel: (moment: string, level: string) => void;
  onOpenSubStory?: (storyId: string) => void;
  onExpandBeat?: (beatId: string) => void;
}) {
  const { id, title, level, storyboard } = moment;
  const linkedGroup = levels.find((group) => group.variants.some((v) => v.id === level));
  const linkedVariant = linkedGroup?.variants.find((v) => v.id === level);

  const sketchMenu = (
    <DropdownMenuContent className="w-auto max-w-80 min-w-56">
      <DropdownMenuRadioGroup
        value={level ?? ""}
        onValueChange={(next: string) => onLinkLevel(id, next)}
      >
        {levels.map((group) => (
          <DropdownMenuGroup key={group.id}>
            <DropdownMenuLabel>{group.title}</DropdownMenuLabel>
            {group.variants.map((variant) => (
              <DropdownMenuRadioItem key={variant.id} value={variant.id} closeOnClick>
                <span className="truncate">{variant.label}</span>
                {group.picked === variant.id ? (
                  <Lock aria-label="Locked in" className="size-3 text-muted-foreground" />
                ) : null}
              </DropdownMenuRadioItem>
            ))}
          </DropdownMenuGroup>
        ))}
      </DropdownMenuRadioGroup>
      {level ? (
        <>
          {levels.length ? <DropdownMenuSeparator /> : null}
          <DropdownMenuItem onClick={() => onLinkLevel(id, "")}>
            <Unlink />
            Unlink 3D sketch
          </DropdownMenuItem>
        </>
      ) : null}
    </DropdownMenuContent>
  );

  return (
    // The negative margin lines a borderless first button's icon up with the text above it.
    <div
      className={`flex flex-wrap items-center gap-1 text-muted-foreground ${storyboard ? "" : "-ml-1.5"}`}
    >
      {storyboard && onOpenSubStory ? (
        <HotkeyTooltip label="Open sub-storyboard" shortcut="o">
          <Button variant="outline" size="sm" onClick={() => onOpenSubStory(storyboard)}>
            <GitFork data-icon="inline-start" />
            <span className="text-foreground">Open sub-storyboard</span>
          </Button>
        </HotkeyTooltip>
      ) : onExpandBeat ? (
        <HotkeyTooltip label="Create a nested storyboard for this beat">
          <Button variant="ghost" size="sm" disabled={busy} onClick={() => onExpandBeat(id)}>
            <Layers data-icon="inline-start" />
            Expand into storyboard
          </Button>
        </HotkeyTooltip>
      ) : null}
      {linkedGroup && linkedVariant ? (
        <ButtonGroup>
          <HotkeyTooltip label="Open 3D sketch" shortcut={storyboard ? undefined : "o"}>
            <Button variant="outline" size="sm" onClick={() => onOpenLevel(linkedVariant.id)}>
              <Box data-icon="inline-start" />
              <span className="max-w-56 truncate text-foreground">
                {linkedGroup.variants.length > 1 ? linkedVariant.label : linkedGroup.title}
              </span>
            </Button>
          </HotkeyTooltip>
          <DropdownMenu>
            <DropdownMenuTrigger
              render={
                <Button
                  variant="outline"
                  size="icon-sm"
                  disabled={busy}
                  aria-label={`Change 3D sketch for ${title}`}
                >
                  <ChevronDown className="size-3.5" />
                </Button>
              }
            />
            {sketchMenu}
          </DropdownMenu>
        </ButtonGroup>
      ) : levels.length || level ? (
        <DropdownMenu>
          <DropdownMenuTrigger
            render={
              <Button variant="ghost" size="sm" disabled={busy}>
                <Box data-icon="inline-start" />
                {level ? `Missing 3D sketch: ${level}` : "Link 3D sketch"}
                <ChevronDown data-icon="inline-end" />
              </Button>
            }
          />
          {sketchMenu}
        </DropdownMenu>
      ) : null}
    </div>
  );
}
