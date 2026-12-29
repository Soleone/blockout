import { Box, GitFork, Layers } from "lucide-react";
import { InlineEdit } from "@/components/InlineEdit.tsx";
import type { LevelGroup } from "@/workspace/types.ts";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { useHotkey, useNumberHotkeys } from "@/hotkeys/HotkeysProvider.tsx";
import { HotkeyTooltip } from "@/hotkeys/HotkeyTooltip.tsx";
import { BeatDot } from "./BeatDot.tsx";
import { type Palette, type PaletteSlot, slotFill } from "./palette.ts";
import { collectUsedTags, Pacing, resolveBeatSlot, StoryMap } from "./StoryMap.tsx";
import type { BeatTag, Draft, Moment } from "./types.ts";

/** One variant: its map, its pacing and every beat, with the selected one opened up. */
export function DraftView({
  draft,
  tags,
  globalPalette,
  gamePalette,
  selected,
  busy = false,
  onSelect,
  onOpenLevel,
  levels,
  onLinkLevel,
  onOpenSubStory,
  onExpandBeat,
  onEditDraft,
  onEditBeat,
}: {
  draft: Draft;
  tags?: BeatTag[];
  globalPalette?: Palette;
  gamePalette?: Palette;
  selected?: string;
  busy?: boolean;
  onSelect: (moment?: string) => void;
  onOpenLevel: (level: string) => void;
  levels: LevelGroup[];
  onLinkLevel: (moment: string, level: string) => void;
  onOpenSubStory?: (storyId: string) => void;
  onExpandBeat?: (beatId: string) => void;
  onEditDraft?: (edit: { title?: string; idea?: string }) => void;
  onEditBeat?: (beatId: string, edit: { title?: string; text?: string }) => void;
}) {
  const toggle = (id: string) => onSelect(id === selected ? undefined : id);
  const usedTags = collectUsedTags(draft, tags, globalPalette, gamePalette);
  const hasSecret = draft.ways.some((w) => w.kind === "secret");
  const hasShortcut = draft.ways.some((w) => w.kind === "shortcut");

  const selectedIndex = selected ? draft.moments.findIndex((m) => m.id === selected) : -1;
  const selectedMoment = selectedIndex >= 0 ? draft.moments[selectedIndex] : undefined;

  useHotkey({
    id: "story.beat.next",
    shortcut: "j",
    label: "Next beat",
    group: "Storyboard",
    enabled: draft.moments.length > 0,
    handler: () => {
      const next = selectedIndex < 0 ? 0 : (selectedIndex + 1) % draft.moments.length;
      onSelect(draft.moments[next]?.id);
    },
  });

  useHotkey({
    id: "story.beat.prev",
    shortcut: "k",
    label: "Previous beat",
    group: "Storyboard",
    enabled: draft.moments.length > 0,
    handler: () => {
      const prev = selectedIndex <= 0 ? draft.moments.length - 1 : selectedIndex - 1;
      onSelect(draft.moments[prev]?.id);
    },
  });

  useHotkey({
    id: "story.beat.clear",
    shortcut: "escape",
    label: "Close open beat",
    group: "Storyboard",
    enabled: Boolean(selected),
    handler: () => onSelect(undefined),
  });

  useHotkey({
    id: "story.beat.open",
    shortcut: "o",
    label: "Open linked level or sub-storyboard",
    group: "Storyboard",
    enabled: Boolean(selectedMoment && (selectedMoment.storyboard || selectedMoment.level)),
    handler: () => {
      if (!selectedMoment) return;
      if (selectedMoment.storyboard && onOpenSubStory) {
        onOpenSubStory(selectedMoment.storyboard);
      } else if (selectedMoment.level) {
        onOpenLevel(selectedMoment.level);
      }
    },
  });

  useNumberHotkeys({
    idPrefix: "story.beat.jump",
    label: "Jump to beat",
    group: "Storyboard",
    count: draft.moments.length,
    onSelect: (index) => {
      const target = draft.moments[index];
      if (target) onSelect(target.id);
    },
  });

  return (
    <div className="grid gap-6 xl:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
      <div className="space-y-4 self-start xl:sticky xl:top-18">
        <div className="space-y-0.5">
          <h2 className="font-heading text-lg font-semibold">
            {onEditDraft ? (
              <InlineEdit
                value={draft.title}
                required
                disabled={busy}
                ariaLabel="Edit variant title"
                onSave={(title) => onEditDraft({ title })}
              />
            ) : (
              draft.title
            )}
          </h2>
          <div className="text-sm text-muted-foreground">
            {onEditDraft ? (
              <InlineEdit
                value={draft.idea}
                multiline
                required
                disabled={busy}
                ariaLabel="Edit variant idea"
                onSave={(idea) => onEditDraft({ idea })}
              />
            ) : (
              draft.idea
            )}
          </div>
        </div>
        <StoryMap draft={draft} tags={tags} selected={selected} labels onSelect={toggle} />
        <Pacing draft={draft} tags={tags} />
        {usedTags.length > 0 || hasSecret || hasShortcut ? (
          <ul className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted-foreground">
            {usedTags.map((tag) => (
              <li key={tag.id} className="flex items-center gap-1.5">
                <BeatDot slot={tag.slot} />
                {tag.label}
              </li>
            ))}
            {hasSecret ? (
              <li className="flex items-center gap-1.5">
                <svg viewBox="0 0 20 8" aria-hidden className="h-2 w-5 shrink-0">
                  <line
                    x1="1"
                    y1="4"
                    x2="19"
                    y2="4"
                    stroke={slotFill("secret")}
                    className="[stroke-dasharray:2_4] [stroke-linecap:round] [stroke-width:2.5]"
                  />
                </svg>
                Secret way
              </li>
            ) : null}
            {hasShortcut ? (
              <li className="flex items-center gap-1.5">
                <svg viewBox="0 0 20 8" aria-hidden className="h-2 w-5 shrink-0">
                  <line
                    x1="2"
                    y1="4"
                    x2="18"
                    y2="4"
                    stroke={slotFill("success")}
                    className="[stroke-linecap:round] [stroke-width:5]"
                  />
                </svg>
                Shortcut
              </li>
            ) : null}
          </ul>
        ) : null}
        <dl className="space-y-2 text-sm">
          {draft.strength ? <Point name="Why it could be great" text={draft.strength} /> : null}
          {draft.risk ? <Point name="Watch out" text={draft.risk} /> : null}
        </dl>
      </div>
      <ol className="divide-y divide-border self-start border-y border-border">
        {draft.moments.map((moment, index) => (
          <BeatItem
            key={moment.id}
            moment={moment}
            slot={resolveBeatSlot(moment.mood, tags)}
            number={index + 1}
            open={moment.id === selected}
            busy={busy}
            onToggle={() => toggle(moment.id)}
            onOpenLevel={onOpenLevel}
            levels={levels}
            onLinkLevel={onLinkLevel}
            onOpenSubStory={onOpenSubStory}
            onExpandBeat={onExpandBeat}
            onEditBeat={onEditBeat}
          />
        ))}
      </ol>
    </div>
  );
}

function Point({ name, text }: { name: string; text: string }) {
  return (
    <div>
      <dt className="font-medium">{name}</dt>
      <dd className="text-muted-foreground">{text}</dd>
    </div>
  );
}

function BeatItem({
  moment,
  slot,
  number,
  open,
  busy,
  onToggle,
  onOpenLevel,
  levels,
  onLinkLevel,
  onOpenSubStory,
  onExpandBeat,
  onEditBeat,
}: {
  moment: Moment;
  slot: PaletteSlot;
  number: number;
  open: boolean;
  busy: boolean;
  onToggle: () => void;
  onOpenLevel: (level: string) => void;
  levels: LevelGroup[];
  onLinkLevel: (moment: string, level: string) => void;
  onOpenSubStory?: (storyId: string) => void;
  onExpandBeat?: (beatId: string) => void;
  onEditBeat?: (beatId: string, edit: { title?: string; text?: string }) => void;
}) {
  const { title, text, minutes, steps = [], level, storyboard } = moment;
  const linked = level && levels.some((l) => l.variants.some((v) => v.id === level));
  return (
    <li className={open ? "bg-muted/50" : undefined}>
      {open && onEditBeat ? (
        <div className="flex w-full items-start gap-3 px-2 py-3">
          <button
            type="button"
            aria-expanded
            aria-label={`Collapse ${title}`}
            className="mt-0.5 shrink-0 rounded-full outline-none focus-visible:ring-2 focus-visible:ring-ring"
            onClick={onToggle}
          >
            <BeatDot slot={slot} label={number} />
          </button>
          <div className="min-w-0 flex-1 space-y-1">
            <div className="flex items-baseline justify-between gap-3">
              <div className="flex min-w-0 flex-1 flex-wrap items-center gap-2 font-medium">
                <InlineEdit
                  value={title}
                  required
                  disabled={busy}
                  ariaLabel={`Edit title of beat ${title}`}
                  onSave={(nextTitle) => onEditBeat(moment.id, { title: nextTitle })}
                />
                {storyboard ? (
                  <Badge variant="outline">
                    <Layers data-icon="inline-start" />
                    Sub-storyboard
                  </Badge>
                ) : null}
              </div>
              <button
                type="button"
                className="shrink-0 text-xs text-muted-foreground hover:text-foreground"
                onClick={onToggle}
              >
                {steps.length ? `${steps.length} steps, ` : ""}
                {minutes} min
              </button>
            </div>
            <div className="text-sm text-muted-foreground">
              <InlineEdit
                value={text}
                multiline
                required
                disabled={busy}
                ariaLabel={`Edit description of beat ${title}`}
                onSave={(nextText) => onEditBeat(moment.id, { text: nextText })}
              />
            </div>
          </div>
        </div>
      ) : (
        <button
          type="button"
          aria-expanded={open}
          className="flex w-full gap-3 px-2 py-3 text-left outline-none focus-visible:ring-2 focus-visible:ring-ring"
          onClick={onToggle}
        >
          <BeatDot slot={slot} label={number} />
          <span className="min-w-0 flex-1">
            <span className="flex items-baseline justify-between gap-3">
              <span className="flex items-center gap-2 font-medium">
                <span>{title}</span>
                {storyboard ? (
                  <Badge variant="outline">
                    <Layers data-icon="inline-start" />
                    Sub-storyboard
                  </Badge>
                ) : null}
              </span>
              <span className="shrink-0 text-xs text-muted-foreground">
                {steps.length ? `${steps.length} steps, ` : ""}
                {minutes} min
              </span>
            </span>
            <span className="text-sm text-muted-foreground">{text}</span>
          </span>
        </button>
      )}
      {open ? (
        <div className="space-y-3 pr-2 pb-4 pl-11 text-sm">
          {steps.length ? (
            <ol className="list-decimal space-y-2 pl-4">
              {steps.map((step) => (
                <li key={step.text}>
                  {step.text}
                  {step.teaches ? (
                    <span className="block text-muted-foreground">Teaches: {step.teaches}</span>
                  ) : null}
                </li>
              ))}
            </ol>
          ) : (
            <p className="text-muted-foreground">
              No steps yet. Ask the agent to work this beat out, or expand it into a sub-storyboard.
            </p>
          )}
          <div className="flex flex-wrap items-center gap-2">
            {storyboard && onOpenSubStory ? (
              <HotkeyTooltip label="Open sub-storyboard" shortcut="o">
                <Button variant="outline" size="sm" onClick={() => onOpenSubStory(storyboard)}>
                  <GitFork data-icon="inline-start" />
                  Open sub-storyboard
                </Button>
              </HotkeyTooltip>
            ) : onExpandBeat ? (
              <HotkeyTooltip label="Create a nested storyboard for this beat">
                <Button
                  variant="outline"
                  size="sm"
                  disabled={busy}
                  onClick={() => onExpandBeat(moment.id)}
                >
                  <Layers data-icon="inline-start" />
                  Explore as sub-storyboard
                </Button>
              </HotkeyTooltip>
            ) : null}
            {levels.length || level ? (
              <select
                aria-label={`Linked 3D sketch for ${title}`}
                value={level ?? ""}
                disabled={busy}
                className="h-8 max-w-full rounded-md border bg-background px-2 text-sm"
                onChange={(e) => onLinkLevel(moment.id, e.target.value)}
              >
                <option value="">{level ? "Unlink 3D sketch" : "Link a 3D sketch…"}</option>
                {level && !linked && (
                  <option value={level} disabled>
                    Missing · {level}
                  </option>
                )}
                {levels.map((group) => (
                  <optgroup label={group.title} key={group.id}>
                    {group.variants.map((v) => (
                      <option key={v.id} value={v.id}>
                        {group.title}
                        {v.label !== group.title ? ` · ${v.label}` : ""}
                        {group.picked === v.id ? " (locked)" : ""}
                      </option>
                    ))}
                  </optgroup>
                ))}
              </select>
            ) : null}
            {linked && level ? (
              <HotkeyTooltip label="Open 3D level" shortcut={storyboard ? undefined : "o"}>
                <Button variant="outline" size="sm" onClick={() => onOpenLevel(level)}>
                  <Box data-icon="inline-start" />
                  Open 3D level
                </Button>
              </HotkeyTooltip>
            ) : null}
          </div>
        </div>
      ) : null}
    </li>
  );
}
