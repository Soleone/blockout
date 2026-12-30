import type { LinkPromise } from "../area/promises.ts";
import type { Vec3 } from "../area/types.ts";
import type { Game } from "../workspace/types.ts";
import type { Compass, Link, LinkKind, Opening, Place, World } from "./types.ts";

const DIRECTIONS: Record<Compass, [number, number]> = {
  north: [0, -1],
  south: [0, 1],
  east: [1, 0],
  west: [-1, 0],
};
const OPPOSITE: Record<Compass, Compass> = {
  north: "south",
  south: "north",
  east: "west",
  west: "east",
};

const NAMES: Record<LinkKind, string> = {
  path: "path",
  drop: "drop",
  shortcut: "shortcut",
  secret: "secret way",
  view: "view",
};

/** The same link read from its other end. Its opening stays where it is and faces the other way. */
export function flipped({ id, from, to, opening }: Link) {
  return {
    id,
    from: to,
    to: from,
    ...(opening && { opening: { ...opening, out: OPPOSITE[opening.out] } }),
  };
}

/** A first guess to adjust: midway between the two places, facing the other one. */
export function suggestedOpening(from: Place, to: Place): Opening {
  const middle = (axis: number) => {
    const half = (place: Place) => (axis === 1 ? 0 : place.size[axis] / 2);
    const low = Math.max(from.at[axis] - half(from), to.at[axis] - half(to));
    const high = Math.min(from.at[axis] + half(from), to.at[axis] + half(to));
    return Math.round((low + high) / 2);
  };
  const dx = to.at[0] - from.at[0];
  const dz = to.at[2] - from.at[2];
  const out = Math.abs(dx) > Math.abs(dz) ? (dx > 0 ? "east" : "west") : dz > 0 ? "south" : "north";
  return { at: [middle(0), from.at[1], middle(2)], out, width: 2, height: 3 };
}

/**
 * What the map asks of a level. Its [0, 0, 0] stands at the middle of its place's floor.
 * Links without an opening ask for nothing yet.
 */
export function promisesFor({ places, links }: World, levelId?: string): LinkPromise[] {
  const place = levelId && places.find(({ level }) => level === levelId);
  if (!place) return [];
  const local = (point: Vec3) =>
    point.map((n, axis) => Number((n - place.at[axis]).toFixed(3))) as Vec3;
  return links.flatMap(({ id, kind, from, to, label, opening }): LinkPromise[] => {
    const leaving = from === place.id;
    if (!opening || (!leaving && to !== place.id) || (kind === "view" && !leaving)) return [];
    const other = places.find((each) => each.id === (leaving ? to : from))!;
    const [x, y, z] = local(other.at);
    const [w, h, d] = other.size;
    const { at, out, width, height } = opening;
    const landing = kind === "drop" && !leaving;
    const link = `${NAMES[kind]} ${kind === "view" ? "of" : landing ? "from" : "to"} ${other.title}`;
    return [
      {
        id,
        need: kind === "view" ? "view" : landing ? "landing" : "exit",
        purpose: label ? `${label}, ${link}` : link[0].toUpperCase() + link.slice(1),
        at: local(at),
        out: DIRECTIONS[leaving ? out : OPPOSITE[out]],
        width,
        height,
        beyond: [x - w / 2, x + w / 2, y, y + h, z - d / 2, z + d / 2],
      },
    ];
  });
}

export const levelOfVariant = (game: Game | undefined, variantId: string | undefined) =>
  game?.levels.find(({ variants }) => variants.some(({ id }) => id === variantId))?.id;
