import { Box } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { expandArea } from "@/area/expand.ts";
import { LIT_COLORS } from "@/area/palette.ts";
import type { Area, Bounds, Vec3 } from "@/area/types.ts";
import { loadAreaById } from "./catalog.ts";

const areaCache = new Map<string, Area | null>();

export function useLevelPreview(variantId: string | undefined): Area | null | undefined {
  const [loaded, setLoaded] = useState<{ id: string; area: Area | null } | null>(null);
  const cached = variantId ? areaCache.get(variantId) : null;

  useEffect(() => {
    if (!variantId || areaCache.has(variantId)) return;
    let active = true;
    void loadAreaById(variantId)
      .then((result) => {
        areaCache.set(variantId, result);
        if (active) setLoaded({ id: variantId, area: result });
      })
      .catch(() => {
        areaCache.set(variantId, null);
        if (active) setLoaded({ id: variantId, area: null });
      });
    return () => {
      active = false;
    };
  }, [variantId]);

  if (!variantId) return null;
  if (cached !== undefined) return cached;
  return loaded?.id === variantId ? loaded.area : undefined;
}

const COS30 = 0.8660254;
const SIN30 = 0.5;

function iso(x: number, y: number, z: number): [number, number] {
  return [(x - z) * COS30, (x + z) * SIN30 - y];
}

function shadeHex(hex: string, factor: number): string {
  const clean = hex.replace("#", "");
  if (clean.length !== 6) return hex;
  const r = Math.max(0, Math.min(255, Math.round(Number.parseInt(clean.slice(0, 2), 16) * factor)));
  const g = Math.max(0, Math.min(255, Math.round(Number.parseInt(clean.slice(2, 4), 16) * factor)));
  const b = Math.max(0, Math.min(255, Math.round(Number.parseInt(clean.slice(4, 6), 16) * factor)));
  return `rgb(${r} ${g} ${b})`;
}

interface IsoBox {
  key: string;
  depth: number;
  top: string;
  right: string;
  left: string;
  topColor: string;
  rightColor: string;
  leftColor: string;
  secret: boolean;
}

function projectBox(bounds: Bounds, material: string, key: string, secret: boolean): IsoBox {
  const [x0, x1, y0, y1, z0, z1] = bounds;
  const p000 = iso(x0, y0, z0);
  const p100 = iso(x1, y0, z0);
  const p101 = iso(x1, y0, z1);
  const p001 = iso(x0, y0, z1);
  const p010 = iso(x0, y1, z0);
  const p110 = iso(x1, y1, z0);
  const p111 = iso(x1, y1, z1);
  const p011 = iso(x0, y1, z1);

  const poly = (pts: [number, number][]) =>
    pts.map(([x, y]) => `${x.toFixed(1)},${y.toFixed(1)}`).join(" ");

  const base = LIT_COLORS[material] ?? "#7d817c";
  const depth = (x0 + x1) * 0.5 + (z0 + z1) * 0.5 + (y0 + y1) * 0.65;

  // Avoid unused warning for hidden back-bottom corner.
  void p000;

  return {
    key,
    depth,
    top: poly([p010, p110, p111, p011]),
    right: poly([p100, p101, p111, p110]),
    left: poly([p001, p101, p111, p011]),
    topColor: shadeHex(base, 1.18),
    rightColor: shadeHex(base, 0.92),
    leftColor: shadeHex(base, 0.7),
    secret,
  };
}

function buildIsoScene(area: Area) {
  const expanded = expandArea(area);
  const visible = expanded.boxes.filter(
    (b) => b.state !== "open" && b.tag !== "near" && b.solid !== false,
  );
  if (visible.length === 0) return null;

  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;

  const include = (pt: Vec3) => {
    const [sx, sy] = iso(pt[0], pt[1], pt[2]);
    if (sx < minX) minX = sx;
    if (sx > maxX) maxX = sx;
    if (sy < minY) minY = sy;
    if (sy > maxY) maxY = sy;
  };

  const boxes = visible.map((b, idx) => {
    const [x0, x1, y0, y1, z0, z1] = b.bounds;
    include([x0, y0, z0]);
    include([x1, y0, z0]);
    include([x1, y0, z1]);
    include([x0, y0, z1]);
    include([x0, y1, z0]);
    include([x1, y1, z0]);
    include([x1, y1, z1]);
    include([x0, y1, z1]);
    return projectBox(b.bounds, b.material, `${b.pieceId}-${idx}`, b.tag === "secret");
  });

  boxes.sort((a, b) => a.depth - b.depth);

  const mainRoute = area.routes.find((r) => r.kind === "main") ?? area.routes[0];
  const routePoints = mainRoute
    ? mainRoute.points
        .map((pt) => {
          const [sx, sy] = iso(pt[0], pt[1] + 0.6, pt[2]);
          return `${sx.toFixed(1)},${sy.toFixed(1)}`;
        })
        .join(" ")
    : "";

  const stops = area.stops.map((st) => {
    const [sx, sy] = iso(st.at[0], st.at[1] + 1, st.at[2]);
    return { id: st.id, kind: st.kind, x: sx, y: sy };
  });

  const width = Math.max(10, maxX - minX);
  const height = Math.max(10, maxY - minY);
  const padX = width * 0.14;
  const padY = height * 0.18;

  return {
    viewBox: `${(minX - padX).toFixed(1)} ${(minY - padY).toFixed(1)} ${(width + padX * 2).toFixed(1)} ${(height + padY * 2).toFixed(1)}`,
    strokeW: Math.max(0.15, Math.min(0.6, width * 0.004)),
    routeW: Math.max(0.45, Math.min(1.6, width * 0.015)),
    stopR: Math.max(0.7, Math.min(2.2, width * 0.022)),
    boxes,
    routePoints,
    stops,
  };
}

export function LevelPreview({ area }: { area: Area | null | undefined }) {
  const scene = useMemo(() => (area ? buildIsoScene(area) : null), [area]);

  if (!scene) {
    return (
      <div className="ld-preview-backdrop relative flex h-full w-full items-center justify-center">
        <svg
          viewBox="0 0 320 180"
          aria-hidden="true"
          className="absolute inset-0 h-full w-full opacity-35"
        >
          <polygon
            points="160,36 226,74 160,112 94,74"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.5"
            className="text-muted-foreground"
          />
          <polygon
            points="94,74 160,112 160,148 94,110"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.5"
            className="text-muted-foreground"
          />
          <polygon
            points="226,74 160,112 160,148 226,110"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.5"
            className="text-muted-foreground"
          />
        </svg>
        <Box className="size-7 text-muted-foreground/40" />
      </div>
    );
  }

  return (
    <div className="ld-preview-backdrop relative h-full w-full">
      <svg
        viewBox={scene.viewBox}
        preserveAspectRatio="xMidYMid meet"
        aria-hidden="true"
        className="block h-full w-full"
      >
        {scene.boxes.map((box) => (
          <g
            key={box.key}
            opacity={box.secret ? 0.55 : 0.96}
            strokeWidth={scene.strokeW}
            strokeLinejoin="round"
            className="stroke-foreground/20"
          >
            <polygon points={box.left} fill={box.leftColor} />
            <polygon points={box.right} fill={box.rightColor} />
            <polygon points={box.top} fill={box.topColor} />
          </g>
        ))}

        {scene.routePoints ? (
          <>
            <polyline
              points={scene.routePoints}
              fill="none"
              strokeLinecap="round"
              strokeLinejoin="round"
              strokeWidth={scene.routeW * 2.6}
              className="stroke-primary/25"
            />
            <polyline
              points={scene.routePoints}
              fill="none"
              strokeLinecap="round"
              strokeLinejoin="round"
              strokeWidth={scene.routeW}
              className="stroke-primary"
            />
          </>
        ) : null}

        {scene.stops.map((st) => (
          <circle
            key={st.id}
            cx={st.x}
            cy={st.y}
            r={scene.stopR}
            strokeWidth={scene.strokeW * 1.4}
            className={
              st.kind === "secret"
                ? "fill-destructive stroke-background"
                : st.kind === "shortcut"
                  ? "fill-chart-1 stroke-background"
                  : "fill-primary stroke-background"
            }
          />
        ))}
      </svg>
    </div>
  );
}
