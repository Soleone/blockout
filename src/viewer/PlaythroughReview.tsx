import { useMemo, useState } from "react";
import type { Area } from "@/area/types.ts";
import { isSecretSwitch } from "@/area/routeState.ts";
import { opensOf } from "@/area/wiring.ts";
import { Button } from "@/components/ui/button";
import type { Playthrough, WalkFrame } from "./playthrough.ts";

function clock(seconds: number) {
  return Math.floor(seconds / 60) + ":" + String(Math.floor(seconds % 60)).padStart(2, "0");
}

export function PlaythroughReview({
  area,
  run,
  inspect,
  discard,
}: {
  area: Area;
  run: Playthrough;
  inspect: (frame: WalkFrame, focus?: boolean) => void;
  discard: () => void;
}) {
  const { frames } = run;
  const [index, setIndex] = useState(0);
  const frame = frames[index];
  const map = useMemo(() => {
    const points = [...area.routes.flatMap((r) => r.points), ...frames.map((f) => f.feet)];
    let left = Infinity,
      right = -Infinity,
      top = Infinity,
      bottom = -Infinity;
    for (const [x, , z] of points) {
      left = Math.min(left, x);
      right = Math.max(right, x);
      top = Math.min(top, z);
      bottom = Math.max(bottom, z);
    }
    const width = Math.max(8, right - left),
      height = Math.max(8, bottom - top);
    const unit = Math.max(width, height) / 100;
    const used = new Set(frames.map((f) => f.used));
    return {
      unit,
      view: [left - 4 * unit, top - 4 * unit, width + 8 * unit, height + 8 * unit].join(" "),
      path: frames
        .map(({ feet, cut }, i) => (cut || !i ? "M" : "L") + feet[0] + " " + feet[2])
        .join(" "),
      events: frames.flatMap((f, i) => (f.event ? [{ label: f.event, time: f.time, i }] : [])),
      missed: area.interactives.filter(
        (i) =>
          opensOf(i).length &&
          isSecretSwitch(area, i) &&
          !used.has(i.id) &&
          !opensOf(i).some((door) => frames[0].opened.includes(door)),
      ),
    };
  }, [area, frames]);
  return (
    <section aria-label="Last walk" className="rounded-md border border-border p-3 text-sm">
      <div className="flex flex-wrap items-center gap-3">
        <strong>Last walk</strong>
        <span className="text-muted-foreground tabular-nums">
          {clock(frames.at(-1)!.time)} · {run.distance.toFixed(1)} m horizontal
          {run.capped ? " · Recording limit reached" : ""}
        </span>
        <Button size="sm" variant="ghost" className="ml-auto" onClick={discard}>
          Clear
        </Button>
      </div>
      <div className="mt-2 grid gap-3 sm:grid-cols-2">
        <div>
          <svg
            className="h-44 w-full rounded bg-muted/50"
            role="img"
            aria-label="Your walk over dashed planned routes, viewed from above"
            viewBox={map.view}
          >
            {area.routes.map((r) => (
              <polyline
                key={r.id}
                fill="none"
                stroke="currentColor"
                opacity=".4"
                strokeWidth={map.unit * 0.7}
                strokeDasharray={map.unit * 2}
                points={r.points.map((p) => p[0] + "," + p[2]).join(" ")}
              />
            ))}
            <path
              d={map.path}
              fill="none"
              stroke="currentColor"
              strokeWidth={map.unit}
              strokeLinejoin="round"
            />
            <circle
              cx={frame.feet[0]}
              cy={frame.feet[2]}
              r={map.unit * 2.8}
              className="fill-primary stroke-background"
              strokeWidth={map.unit}
            />
          </svg>
          <p className="mt-1 text-xs text-muted-foreground">Solid walk · Dashed planned routes</p>
        </div>
        <div>
          <div className="flex items-center justify-between gap-2">
            <span className="tabular-nums">
              {clock(frame.time)} · {frame.feet[1].toFixed(1)} m elevation
            </span>
            <Button variant="outline" size="sm" onClick={() => inspect(frame)}>
              View here
            </Button>
          </div>
          <input
            className="my-2 w-full accent-primary"
            type="range"
            aria-label="Walk timeline"
            min={0}
            max={frames.length - 1}
            value={index}
            onChange={(e) => {
              const i = e.currentTarget.valueAsNumber;
              setIndex(i);
              inspect(frames[i], false);
            }}
          />
          <div className="max-h-32 overflow-auto">
            {map.events.map((e) => (
              <button
                key={e.i}
                className="flex w-full gap-3 rounded px-2 py-1 text-left hover:bg-muted aria-pressed:bg-muted"
                aria-pressed={index === e.i}
                onClick={() => {
                  setIndex(e.i);
                  inspect(frames[e.i]);
                }}
              >
                <span className="text-muted-foreground tabular-nums">{clock(e.time)}</span>
                {e.label}
              </button>
            ))}
          </div>
        </div>
      </div>
      {map.missed.length > 0 && (
        <p className="mt-2">
          Secret switches unused in this walk · {map.missed.map((i) => i.label).join(", ")}
        </p>
      )}
    </section>
  );
}
