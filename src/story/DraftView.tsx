import { Box } from "lucide-react";
import { Button } from "@/components/ui/button";
import { moodFill, Pacing, StoryMap } from "./StoryMap.tsx";
import type { Draft, Moment, Mood } from "./types.ts";

const moodNames: Record<Mood, string> = {
  quiet: "Quiet",
  look: "Look and figure out",
  fight: "Fight",
  wonder: "Wow",
};

function MoodDot({ mood, label }: { mood: Mood; label?: number }) {
  return (
    <svg viewBox="0 0 24 24" aria-hidden className={label ? "size-6 shrink-0" : "size-3 shrink-0"}>
      <circle cx="12" cy="12" r="12" className={moodFill[mood]} />
      {label ? (
        <text x="12" y="17" textAnchor="middle" className="fill-background text-sm font-semibold">
          {label}
        </text>
      ) : null}
    </svg>
  );
}

/** One draft: its map, its pacing and every moment, with the selected one opened up. */
export function DraftView({
  draft,
  selected,
  onSelect,
  onOpenLevel,
}: {
  draft: Draft;
  selected?: string;
  onSelect: (moment?: string) => void;
  onOpenLevel: (level: string) => void;
}) {
  const toggle = (id: string) => onSelect(id === selected ? undefined : id);
  return (
    <div className="grid gap-6 xl:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
      <div className="space-y-4 self-start xl:sticky xl:top-5">
        <StoryMap draft={draft} selected={selected} labels onSelect={toggle} />
        <Pacing draft={draft} />
        <ul className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted-foreground">
          {(Object.keys(moodNames) as Mood[]).map((mood) => (
            <li key={mood} className="flex items-center gap-1.5">
              <MoodDot mood={mood} />
              {moodNames[mood]}
            </li>
          ))}
          <li>Dotted: secret way</li>
          <li>Green: shortcut</li>
        </ul>
        <dl className="space-y-2 text-sm">
          {draft.strength ? <Point name="Why it could be great" text={draft.strength} /> : null}
          {draft.risk ? <Point name="Watch out" text={draft.risk} /> : null}
        </dl>
      </div>
      <ol className="divide-y divide-border self-start border-y border-border">
        {draft.moments.map((moment, index) => (
          <MomentItem
            key={moment.id}
            moment={moment}
            number={index + 1}
            open={moment.id === selected}
            onToggle={() => toggle(moment.id)}
            onOpenLevel={onOpenLevel}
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

function MomentItem({
  moment,
  number,
  open,
  onToggle,
  onOpenLevel,
}: {
  moment: Moment;
  number: number;
  open: boolean;
  onToggle: () => void;
  onOpenLevel: (level: string) => void;
}) {
  const { title, text, mood, minutes, steps = [], level } = moment;
  return (
    <li className={open ? "bg-muted/50" : undefined}>
      <button
        type="button"
        aria-expanded={open}
        className="flex w-full gap-3 px-2 py-3 text-left outline-none focus-visible:ring-2 focus-visible:ring-ring"
        onClick={onToggle}
      >
        <MoodDot mood={mood} label={number} />
        <span className="min-w-0 flex-1">
          <span className="flex items-baseline justify-between gap-3">
            <span className="font-medium">{title}</span>
            <span className="shrink-0 text-xs text-muted-foreground">
              {steps.length ? `${steps.length} steps, ` : ""}
              {minutes} min
            </span>
          </span>
          <span className="text-sm text-muted-foreground">{text}</span>
        </span>
      </button>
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
              No details yet. Ask the agent to work this moment out.
            </p>
          )}
          {level ? (
            <Button variant="outline" size="sm" onClick={() => onOpenLevel(level)}>
              <Box data-icon="inline-start" />
              Open the level
            </Button>
          ) : null}
        </div>
      ) : null}
    </li>
  );
}
