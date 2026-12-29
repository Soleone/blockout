import {
  isPaletteSlot,
  type Palette,
  type PaletteSlot,
  resolveSlotName,
  slotFill,
  slotInk,
} from "./palette.ts";
import type { BeatTag, Draft, Moment, Way } from "./types.ts";
import { MAP } from "./types.ts";

/** Drawn at 7 units a step, so text and circles have whole sizes. */
const SCALE = 7;

const legacyMoodSlot = new Map<string, PaletteSlot>([
  ["quiet", "neutral"],
  ["fight", "danger"],
]);

export function resolveBeatSlot(mood?: string, tags?: BeatTag[]): PaletteSlot {
  if (!mood) return "neutral";
  const custom = tags?.find((t) => t.id === mood)?.color;
  if (custom && isPaletteSlot(custom)) return custom;
  const legacy = legacyMoodSlot.get(mood);
  if (legacy) return legacy;
  return isPaletteSlot(mood) ? mood : "neutral";
}

export function collectUsedTags(
  draft: Draft,
  tags?: BeatTag[],
  globalPalette?: Palette,
  gamePalette?: Palette,
): { id: string; label: string; slot: PaletteSlot }[] {
  const seen = new Set<string>();
  const result: { id: string; label: string; slot: PaletteSlot }[] = [];
  for (const moment of draft.moments) {
    if (!moment.mood || seen.has(moment.mood)) continue;
    seen.add(moment.mood);
    const custom = tags?.find((t) => t.id === moment.mood);
    const slot = resolveBeatSlot(moment.mood, tags);
    const isNamedSlot = isPaletteSlot(moment.mood) || legacyMoodSlot.has(moment.mood);
    result.push({
      id: moment.mood,
      label:
        custom?.label ??
        (isNamedSlot ? resolveSlotName(slot, globalPalette, gamePalette) : moment.mood),
      slot,
    });
  }
  return result;
}

const wayStrokeClass: Record<Way["kind"], string> = {
  secret: "[stroke-dasharray:3_7] [stroke-width:2.5]",
  branch: "stroke-muted-foreground [stroke-width:2.5]",
  shortcut: "[stroke-width:8]",
};

function wayStrokeColor(kind: Way["kind"]): string | undefined {
  if (kind === "secret") return slotFill("secret");
  if (kind === "shortcut") return slotFill("success");
  return undefined;
}

const line = (points: number[][]) => points.map(([x, y]) => `${x * SCALE},${y * SCALE}`).join(" ");

/** Where a way's label goes: the middle of its longest stretch. */
function middle(points: number[][]): [number, number] {
  const stretches = points.slice(1).map(([x, y], index) => {
    const [fromX, fromY] = points[index];
    return { length: Math.hypot(x - fromX, y - fromY), x: (x + fromX) / 2, y: (y + fromY) / 2 };
  });
  const longest = stretches.reduce((best, each) => (each.length > best.length ? each : best));
  return [longest.x, longest.y];
}

/** A draft as a side view: rock, the spaces in it, the way through and the ways off it. */
export function StoryMap({
  draft,
  tags,
  selected,
  labels = false,
  onSelect,
}: {
  draft: Draft;
  tags?: BeatTag[];
  selected?: string;
  labels?: boolean;
  onSelect?: (moment: string) => void;
}) {
  const places = new Map(draft.moments.map(({ id, x, y }) => [id, [x, y]]));
  const ways = draft.ways.map((way) => ({
    ...way,
    points: [places.get(way.from)!, ...(way.via ?? []), places.get(way.to)!],
  }));
  return (
    <svg
      viewBox={`0 0 ${MAP.width * SCALE} ${MAP.height * SCALE}`}
      role="img"
      aria-label={`Side view of ${draft.title}`}
      className="block w-full rounded-md bg-muted"
    >
      {draft.spaces.map(({ name, x, y, w, h }) => (
        <rect
          key={`${name}-${x}-${y}`}
          x={x * SCALE}
          y={y * SCALE}
          width={w * SCALE}
          height={h * SCALE}
          className="fill-background"
        />
      ))}
      {ways.map(({ kind, from, to, label, points }) => (
        <polyline
          key={`${kind}-${from}-${to}-${label}`}
          points={line(points)}
          stroke={wayStrokeColor(kind)}
          className={`fill-none [stroke-linecap:round] [stroke-linejoin:round] ${wayStrokeClass[kind]}`}
        />
      ))}
      <polyline
        points={line([...places.values()])}
        className="fill-none stroke-foreground [stroke-linejoin:round] [stroke-width:2.5]"
      />
      {labels
        ? draft.spaces.map(({ name, x, y }) => (
            <text
              key={`${name}-${x}-${y}`}
              x={x * SCALE + 10}
              y={y * SCALE + 20}
              className="fill-muted-foreground text-sm"
            >
              {name}
            </text>
          ))
        : null}
      {labels
        ? ways.map(({ kind, label, from, to, points }) => {
            const [x, y] = middle(points);
            return (
              <text
                key={`${kind}-${from}-${to}-${label}`}
                x={x * SCALE}
                y={y * SCALE - 9}
                textAnchor="middle"
                className="fill-foreground stroke-background text-sm font-medium [paint-order:stroke] [stroke-width:5]"
              >
                {label}
              </text>
            );
          })
        : null}
      {draft.moments.map(({ id, title, mood, x, y }, index) => {
        const slot = resolveBeatSlot(mood, tags);
        // The list beside the map does the same for the keyboard.
        return (
          <g
            key={id}
            className={onSelect ? "cursor-pointer" : undefined}
            onClick={onSelect && (() => onSelect(id))}
          >
            <title>{title}</title>
            <circle
              cx={x * SCALE}
              cy={y * SCALE}
              r={selected === id ? 20 : 15}
              fill={slotFill(slot)}
              className={`[stroke-width:3] ${selected === id ? "stroke-foreground" : "stroke-background"}`}
            />
            <text
              x={x * SCALE}
              y={y * SCALE + 5}
              textAnchor="middle"
              fill={slotInk(slot)}
              className="text-sm font-semibold"
            >
              {index + 1}
            </text>
          </g>
        );
      })}
    </svg>
  );
}

/** How long each beat takes, optionally colored by tag. */
export function Pacing({ draft, tags }: { draft: Draft; tags?: BeatTag[] }) {
  const sum = (moments: Moment[]) => moments.reduce((all, { minutes }) => all + minutes, 0);
  const total = sum(draft.moments);
  return (
    <figure className="space-y-1">
      <figcaption className="text-xs text-muted-foreground">
        About {Math.round(total)} minutes (guessed)
      </figcaption>
      <svg
        viewBox="0 0 700 16"
        preserveAspectRatio="none"
        role="img"
        aria-label={draft.moments
          .map(({ title, mood }) => (mood ? `${title}: ${mood}` : title))
          .join(", ")}
        className="block h-4 w-full"
      >
        {draft.moments.map(({ id, title, mood, minutes }, index) => {
          const x = (sum(draft.moments.slice(0, index)) / total) * 700;
          return (
            <rect
              key={id}
              x={x}
              width={Math.max((minutes / total) * 700 - 2, 1)}
              height={16}
              fill={slotFill(resolveBeatSlot(mood, tags))}
            >
              <title>{title}</title>
            </rect>
          );
        })}
      </svg>
    </figure>
  );
}
