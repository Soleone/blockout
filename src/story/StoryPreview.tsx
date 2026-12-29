import { BookOpen } from "lucide-react";
import { useEffect, useState } from "react";
import { loadStory } from "./api.ts";
import { slotFill } from "./palette.ts";
import { resolveBeatSlot } from "./StoryMap.tsx";
import type { Draft, Storyboard, Way } from "./types.ts";
import { MAP } from "./types.ts";

const SCALE = 7;
const storyCache = new Map<string, Storyboard | null>();

export function useStoryPreview(storyId: string): Storyboard | null | undefined {
  const [loaded, setLoaded] = useState<{ id: string; story: Storyboard | null } | null>(null);
  const cached = storyCache.get(storyId);

  useEffect(() => {
    if (storyCache.has(storyId)) return;
    let active = true;
    void loadStory(storyId)
      .then((res) => {
        storyCache.set(storyId, res.story);
        if (active) setLoaded({ id: storyId, story: res.story });
      })
      .catch(() => {
        storyCache.set(storyId, null);
        if (active) setLoaded({ id: storyId, story: null });
      });
    return () => {
      active = false;
    };
  }, [storyId]);

  if (cached !== undefined) return cached;
  return loaded?.id === storyId ? loaded.story : undefined;
}

export function activeStoryDraft(story: Storyboard | null | undefined): Draft | undefined {
  if (!story || story.drafts.length === 0) return undefined;
  return story.drafts.find((d) => d.id === story.picked) ?? story.drafts[0];
}

const wayStrokeClass: Record<Way["kind"], string> = {
  secret: "stroke-foreground/45",
  branch: "stroke-muted-foreground/50",
  shortcut: "stroke-chart-1/80",
};

function pointsAttr(points: number[][]): string {
  return points.map(([x, y]) => `${x * SCALE},${y * SCALE}`).join(" ");
}

export function StoryPreview({ story }: { story: Storyboard | null | undefined }) {
  const draft = activeStoryDraft(story);

  if (!draft || draft.moments.length === 0) {
    return (
      <div className="ld-preview-backdrop relative flex h-full w-full items-center justify-center">
        <svg
          viewBox="0 0 320 180"
          aria-hidden="true"
          className="absolute inset-0 h-full w-full opacity-40"
        >
          <path
            d="M 28 118 Q 110 52, 168 92 T 292 66"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            strokeDasharray="4 6"
            className="text-muted-foreground"
          />
          <circle cx="28" cy="118" r="4" className="fill-primary/50" />
          <circle cx="168" cy="92" r="4" className="fill-muted-foreground/50" />
          <circle cx="292" cy="66" r="4" className="fill-primary/50" />
        </svg>
        <BookOpen className="size-7 text-muted-foreground/40" />
      </div>
    );
  }

  const places = new Map(draft.moments.map(({ id, x, y }) => [id, [x, y]]));
  const ways = draft.ways
    .map((way) => {
      const from = places.get(way.from);
      const to = places.get(way.to);
      if (!from || !to) return null;
      return { ...way, points: [from, ...(way.via ?? []), to] };
    })
    .filter((w): w is NonNullable<typeof w> => w !== null);

  const mainPoints = [...places.values()];
  const w = MAP.width * SCALE;
  const h = MAP.height * SCALE;

  return (
    <div className="ld-preview-backdrop relative h-full w-full">
      <svg
        viewBox={`-24 -24 ${w + 48} ${h + 48}`}
        preserveAspectRatio="xMidYMid slice"
        aria-hidden="true"
        className="block h-full w-full"
      >
        {/* Carved spaces */}
        {draft.spaces.map(({ name, x, y, w: sw, h: sh }) => (
          <rect
            key={`${name}-${x}-${y}`}
            x={x * SCALE}
            y={y * SCALE}
            width={sw * SCALE}
            height={sh * SCALE}
            rx={10}
            className="fill-background/75"
          />
        ))}

        {/* Secondary ways: shortcuts, branches, secrets */}
        {ways.map(({ kind, from, to, label, points }) => (
          <polyline
            key={`${kind}-${from}-${to}-${label}`}
            points={pointsAttr(points)}
            fill="none"
            strokeLinecap="round"
            strokeLinejoin="round"
            strokeWidth={kind === "shortcut" ? 7 : 3}
            strokeDasharray={kind === "secret" ? "5 9" : undefined}
            className={wayStrokeClass[kind]}
          />
        ))}

        {/* Main journey glow + line */}
        {mainPoints.length > 1 ? (
          <>
            <polyline
              points={pointsAttr(mainPoints)}
              fill="none"
              strokeLinecap="round"
              strokeLinejoin="round"
              strokeWidth={11}
              className="stroke-primary/20"
            />
            <polyline
              points={pointsAttr(mainPoints)}
              fill="none"
              strokeLinecap="round"
              strokeLinejoin="round"
              strokeWidth={3.5}
              className="stroke-primary/85"
            />
          </>
        ) : null}

        {/* Beat nodes */}
        {draft.moments.map((moment, idx) => {
          const cx = moment.x * SCALE;
          const cy = moment.y * SCALE;
          const slot = resolveBeatSlot(moment.mood, story?.tags);
          const isEndpoint = idx === 0 || idx === draft.moments.length - 1;
          return (
            <g key={moment.id}>
              {isEndpoint ? <circle cx={cx} cy={cy} r={16} className="fill-primary/15" /> : null}
              <circle
                cx={cx}
                cy={cy}
                r={isEndpoint ? 10 : 8}
                fill={slotFill(slot)}
                strokeWidth={2.5}
                className="stroke-background/90"
              />
            </g>
          );
        })}
      </svg>
    </div>
  );
}
