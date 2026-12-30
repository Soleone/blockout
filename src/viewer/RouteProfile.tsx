import type { CheckReport } from "@/area/checks.ts";

export function RouteProfile({
  profile,
  progress,
  limit,
  onChange,
}: {
  profile: NonNullable<CheckReport["profile"]>;
  progress: number;
  limit: number;
  onChange: (fraction: number) => void;
}) {
  const { points, stops, longest, heightSpan } = profile;
  const total = points[points.length - 1].distance || 1;
  const min = Math.min(...points.map((p) => p.height));
  const x = (d: number) => (100 * d) / total;
  const line = points
    .map((p) => x(p.distance) + "," + (heightSpan ? 30 - (24 * (p.height - min)) / heightSpan : 18))
    .join(" ");
  return (
    <div className="min-w-52 flex-1 space-y-1 text-xs tabular-nums text-muted-foreground">
      <div className="flex flex-wrap justify-between gap-x-2">
        <span>
          {profile.walkSeconds.toFixed(1)} s on foot · {heightSpan.toFixed(1)} m vertical span
        </span>
        {longest && (
          <span className={longest.seconds > limit ? "text-destructive" : ""}>
            Longest walk {longest.seconds.toFixed(1)} s
          </span>
        )}
      </div>
      <div className="relative h-8 overflow-hidden rounded bg-muted focus-within:ring-2 focus-within:ring-ring">
        <svg
          aria-hidden="true"
          viewBox="0 0 100 36"
          preserveAspectRatio="none"
          className="absolute inset-0 size-full"
        >
          {longest && (
            <rect
              x={x(longest.from)}
              width={x(longest.to - longest.from)}
              height="36"
              className={longest.seconds > limit ? "fill-destructive/20" : "fill-primary/10"}
            />
          )}
          <polygon points={`0,36 ${line} 100,36`} className="fill-primary/10" />
          <polyline
            points={line}
            vectorEffect="non-scaling-stroke"
            fill="none"
            className="stroke-primary"
            strokeWidth="1.5"
          />
          {stops.map((s, i) => (
            <line
              key={i}
              x1={x(s.distance)}
              x2={x(s.distance)}
              y1="0"
              y2="36"
              className="stroke-foreground/30"
              vectorEffect="non-scaling-stroke"
            />
          ))}
          <line
            x1={progress * 100}
            x2={progress * 100}
            y1="0"
            y2="36"
            className="stroke-foreground"
            strokeWidth={3}
            vectorEffect="non-scaling-stroke"
          />
        </svg>
        <input
          type="range"
          min={0}
          max={1000}
          value={Math.round(progress * 1000)}
          aria-label="Position along route"
          aria-valuetext={Math.round(progress * total) + " of " + Math.round(total) + " metres"}
          className="absolute inset-0 size-full cursor-ew-resize opacity-0"
          onChange={(e) => onChange(Number(e.target.value) / 1000)}
        />
      </div>
    </div>
  );
}
