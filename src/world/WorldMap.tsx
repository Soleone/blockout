import { useRef, useState } from "react";
import { type PaletteSlot, slotFill } from "@/story/palette.ts";
import {
  type Link,
  LINK_KINDS,
  type LinkKind,
  type Place,
  type World,
  type WorldChange,
} from "./types.ts";

type Side = "above" | "side";
type Dragged = { place: Place; corner: boolean } | { link: Link };

const WIDTH = 1000;
const MAX_HEIGHT = 520;
const PADDING = 10;
const MIN_WIDTH = 60;

const linkLook: Record<LinkKind, { name: string; slot: PaletteSlot; line: string }> = {
  path: { name: "Path", slot: "neutral", line: "[stroke-width:3]" },
  drop: { name: "One-way drop", slot: "teal", line: "[stroke-width:3]" },
  shortcut: { name: "Shortcut", slot: "success", line: "[stroke-width:6]" },
  secret: { name: "Secret", slot: "secret", line: "[stroke-dasharray:3_8] [stroke-width:3]" },
  view: { name: "View", slot: "look", line: "[stroke-dasharray:10_6] [stroke-width:1.5]" },
};
export const linkName = (kind: LinkKind) => linkLook[kind].name;

/** Links that work differently from each end get an arrow. */
export const isDirected = (kind: LinkKind) => kind !== "path" && kind !== "secret";

/** The rectangle a place covers in one view, in metres, with the page's Y pointing down. */
function rectOf({ at: [x, y, z], size: [w, h, d] }: Place, side: Side) {
  return side === "above"
    ? { x: x - w / 2, y: z - d / 2, w, h: d }
    : { x: x - w / 2, y: -y - h, w, h };
}

function frameOf(places: Place[], side: Side) {
  const across = places.map((place) => rectOf(place, "above"));
  const down = places.map((place) => rectOf(place, side));
  const left = Math.min(...across.map(({ x }) => x)) - PADDING;
  const right = Math.max(...across.map(({ x, w }) => x + w)) + PADDING;
  const top = Math.min(...down.map(({ y }) => y)) - PADDING;
  const height = Math.max(...down.map(({ y, h }) => y + h)) + PADDING - top;
  return { left, right, top, height };
}

function shifted([x, y, z]: Place["at"], side: Side, dx: number, down: number): Place["at"] {
  return side === "above" ? [x + dx, y, z + down] : [x + dx, y - down, z];
}

function changeOf(dragged: Dragged): WorldChange {
  if ("link" in dragged) {
    return { links: [{ id: dragged.link.id, opening: dragged.link.opening }] };
  }
  const { id, at, size } = dragged.place;
  return { places: [{ id, at, size }] };
}

/** Moves a place, or pulls the corner opposite the one that stays put. */
function movedPlace(place: Place, side: Side, corner: boolean, dx: number, down: number): Place {
  const [x, y, z] = place.at;
  const [w, h, d] = place.size;
  if (!corner) {
    return { ...place, at: shifted(place.at, side, dx, down) };
  }
  const nextW = Math.max(1, w + dx);
  const nextX = x + (nextW - w) / 2;
  if (side === "side") {
    return { ...place, at: [nextX, y, z], size: [nextW, Math.max(1, h - down), d] };
  }
  const nextD = Math.max(1, d + down);
  return { ...place, at: [nextX, y, z + (nextD - d) / 2], size: [nextW, h, nextD] };
}

/** A link runs through its opening. Without one, links between the same places fan out. */
function curveOf(
  link: Link,
  links: Link[],
  centre: (id: string) => [number, number],
  opening?: [number, number],
) {
  const pair = (each: Link) => [each.from, each.to].sort().join(" ");
  const siblings = links.filter((each) => pair(each) === pair(link));
  const bend = (siblings.indexOf(link) - (siblings.length - 1) / 2) * 44;
  const [first, second] = [link.from, link.to].sort().map(centre);
  const length = Math.hypot(second[0] - first[0], second[1] - first[1]) || 1;
  const middle = opening ?? [
    (first[0] + second[0]) / 2 - ((second[1] - first[1]) / length) * bend,
    (first[1] + second[1]) / 2 + ((second[0] - first[0]) / length) * bend,
  ];
  const from = centre(link.from);
  const to = centre(link.to);
  // The control point that makes the curve pass through `middle`.
  const control = [2 * middle[0] - (from[0] + to[0]) / 2, 2 * middle[1] - (from[1] + to[1]) / 2];
  return {
    path: `M${from.join(",")} Q${control.join(",")} ${to.join(",")}`,
    middle,
    angle: (Math.atan2(to[1] - from[1], to[0] - from[0]) * 180) / Math.PI,
  };
}

export function WorldLegend({ links }: { links: Link[] }) {
  const used = LINK_KINDS.filter((kind) => links.some((link) => link.kind === kind));
  return (
    <ul className="flex flex-wrap gap-4 text-xs text-muted-foreground">
      {used.map((kind) => (
        <li key={kind} className="flex items-center gap-2">
          <svg aria-hidden viewBox="0 0 32 8" className="h-2 w-8">
            <path
              d="M2,4 H30"
              stroke={slotFill(linkLook[kind].slot)}
              className={`fill-none [stroke-linecap:round] ${linkLook[kind].line}`}
            />
          </svg>
          {linkLook[kind].name}
        </li>
      ))}
    </ul>
  );
}

/** The world seen from one direction. Both views share a horizontal scale, so they line up. */
export function WorldMap({
  world,
  side,
  selected,
  editable,
  onSelect,
  onChange,
}: {
  world: World;
  side: Side;
  selected?: string;
  editable: boolean;
  onSelect: (id?: string) => void;
  onChange: (change: WorldChange) => void;
}) {
  const svg = useRef<SVGSVGElement>(null);
  const [drag, setDrag] = useState<{
    from: Dragged;
    startX: number;
    startY: number;
    next: Dragged;
  }>();

  // Framed on the saved world, so the map doesn't rescale under the pointer.
  const frame = frameOf(world.places, side);
  const above = frameOf(world.places, "above");
  const spanX = Math.max(
    above.right - above.left,
    MIN_WIDTH,
    (Math.max(above.height, frameOf(world.places, "side").height) * WIDTH) / MAX_HEIGHT,
  );
  const scale = WIDTH / spanX;
  const left = (above.left + above.right - spanX) / 2;
  const toPage = (x: number, y: number): [number, number] => [
    (x - left) * scale,
    (y - frame.top) * scale,
  ];
  const height = frame.height * scale;

  const moving = drag?.next;
  const places = world.places.map((place) =>
    moving && "place" in moving && moving.place.id === place.id ? moving.place : place,
  );
  const links = world.links.map((link) =>
    moving && "link" in moving && moving.link.id === link.id ? moving.link : link,
  );
  const boxes = new Map(
    places.map((place) => {
      const rect = rectOf(place, side);
      const [x, y] = toPage(rect.x, rect.y);
      return [place.id, { x, y, w: rect.w * scale, h: rect.h * scale }];
    }),
  );
  const centre = (id: string): [number, number] => {
    const { x, y, w, h } = boxes.get(id)!;
    return [x + w / 2, y + h / 2];
  };

  function start(event: React.PointerEvent, from: Dragged) {
    event.stopPropagation();
    if ("place" in from) onSelect(from.place.id);
    if (!editable || event.button !== 0) return;
    svg.current!.setPointerCapture(event.pointerId);
    setDrag({ from, startX: event.clientX, startY: event.clientY, next: from });
  }

  function move(event: React.PointerEvent) {
    if (!drag) return;
    const metresPerPixel = 1 / (svg.current!.getScreenCTM()!.a * scale);
    const dx = Math.round((event.clientX - drag.startX) * metresPerPixel);
    const down = Math.round((event.clientY - drag.startY) * metresPerPixel);
    const { from } = drag;
    if ("place" in from) {
      const place = movedPlace(from.place, side, from.corner, dx, down);
      setDrag({ ...drag, next: { ...from, place } });
    } else {
      const opening = from.link.opening!;
      const at = shifted(opening.at, side, dx, down);
      setDrag({ ...drag, next: { link: { ...from.link, opening: { ...opening, at } } } });
    }
  }

  function finish() {
    if (!drag) return;
    setDrag(undefined);
    if (JSON.stringify(drag.next) !== JSON.stringify(drag.from)) onChange(changeOf(drag.next));
  }

  const gridStep = [5, 10, 25, 50, 100, 250, 500, 1000].find((step) => step * scale >= 40) ?? 2500;
  const gridId = `world-grid-${side}`;
  const [gridX, gridY] = toPage(0, 0);

  return (
    <figure className="space-y-1.5">
      <figcaption className="flex justify-between text-xs text-muted-foreground">
        <span>{side === "above" ? "From above" : "From the side"}</span>
        <span>One square is {gridStep} m</span>
      </figcaption>
      <svg
        ref={svg}
        viewBox={`0 0 ${WIDTH} ${height}`}
        role="group"
        aria-label={side === "above" ? "World from above" : "World from the side"}
        className="block w-full touch-none rounded-md bg-muted select-none"
        onPointerDown={() => onSelect(undefined)}
        onPointerMove={move}
        onPointerUp={finish}
        onPointerCancel={() => setDrag(undefined)}
      >
        <defs>
          <pattern
            id={gridId}
            x={gridX}
            y={gridY}
            width={gridStep * scale}
            height={gridStep * scale}
            patternUnits="userSpaceOnUse"
          >
            <path
              d={`M${gridStep * scale},0 H0 V${gridStep * scale}`}
              className="fill-none stroke-border"
            />
          </pattern>
        </defs>
        <rect width={WIDTH} height={height} fill={`url(#${gridId})`} />
        {places.map((place) => {
          const { x, y, w, h } = boxes.get(place.id)!;
          const active = place.id === selected;
          return (
            <rect
              key={place.id}
              x={x}
              y={y}
              width={w}
              height={h}
              rx={3}
              role="button"
              tabIndex={0}
              aria-label={place.title}
              aria-pressed={active}
              onPointerDown={(event) => start(event, { place, corner: false })}
              onKeyDown={(event) => {
                if (event.key === "Enter" || event.key === " ") {
                  event.preventDefault();
                  onSelect(place.id);
                }
              }}
              className={`outline-none focus-visible:stroke-ring ${place.level ? "fill-card/80" : "fill-background/60 [stroke-dasharray:6_5]"} ${active ? "stroke-primary [stroke-width:3]" : "stroke-muted-foreground [stroke-width:1.5]"} ${editable ? "cursor-move" : "cursor-pointer"}`}
            />
          );
        })}
        {links.map((link) => {
          const { opening } = link;
          const spot =
            opening && toPage(opening.at[0], side === "above" ? opening.at[2] : -opening.at[1]);
          const { path, middle, angle } = curveOf(link, links, centre, spot);
          const { slot, line } = linkLook[link.kind];
          const colour = slotFill(slot);
          return (
            <g key={link.id} className="pointer-events-none">
              <path
                d={path}
                stroke={colour}
                className={`fill-none [stroke-linecap:round] ${line}`}
              />
              {[link.from, link.to].map((id) => {
                const [x, y] = centre(id);
                return <circle key={id} cx={x} cy={y} r={4} fill={colour} />;
              })}
              {spot ? (
                <rect
                  x={spot[0] - 8}
                  y={spot[1] - 8}
                  width={16}
                  height={16}
                  rx={3}
                  stroke={colour}
                  onPointerDown={(event) => start(event, { link })}
                  className={`fill-card [stroke-width:3] ${editable ? "pointer-events-auto cursor-move" : ""}`}
                >
                  <title>Opening</title>
                </rect>
              ) : null}
              {isDirected(link.kind) ? (
                <path
                  d="M-8,-8 L9,0 L-8,8 Z"
                  fill={colour}
                  transform={`translate(${middle.join(",")}) rotate(${angle})${spot ? " scale(0.6)" : ""}`}
                />
              ) : null}
              {link.label ? (
                <text
                  x={middle[0]}
                  y={middle[1] - 12}
                  textAnchor="middle"
                  className="fill-foreground stroke-background text-xs [paint-order:stroke] [stroke-width:4]"
                >
                  {link.label}
                </text>
              ) : null}
            </g>
          );
        })}
        {places.map(({ id, title }) => {
          const { x, y } = boxes.get(id)!;
          return (
            <text
              key={id}
              x={x + 8}
              y={y + 18}
              className="pointer-events-none fill-foreground stroke-background text-sm font-medium [paint-order:stroke] [stroke-width:4]"
            >
              {title}
            </text>
          );
        })}
        {places
          .filter(({ id }) => editable && id === selected)
          .map((place) => {
            const { x, y, w, h } = boxes.get(place.id)!;
            return (
              <rect
                key={place.id}
                x={x + w - 7}
                y={(side === "above" ? y + h : y) - 7}
                width={14}
                height={14}
                rx={3}
                onPointerDown={(event) => start(event, { place, corner: true })}
                className={`fill-primary ${side === "above" ? "cursor-nwse-resize" : "cursor-nesw-resize"}`}
              >
                <title>Drag to resize</title>
              </rect>
            );
          })}
      </svg>
    </figure>
  );
}
