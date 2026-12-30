import { z } from "zod";

export const LINK_KINDS = ["path", "drop", "shortcut", "secret", "view"] as const;
export type LinkKind = (typeof LINK_KINDS)[number];

const slug = z.string().regex(/^[a-z0-9]+(-[a-z0-9]+)*$/, "must be lowercase words with dashes");
const metres = z.number().finite();
const extent = metres.positive();

const place = z.strictObject({
  id: slug,
  title: z.string().trim().min(1),
  brief: z.string().optional(),
  /** Centre of the floor in metres, Y up, as in an area file. */
  at: z.tuple([metres, metres, metres]),
  /** Width along X, height, depth along Z. */
  size: z.tuple([extent, extent, extent]),
  /** The level group that builds this place. */
  level: slug.optional(),
});
export type Place = z.infer<typeof place>;

export const COMPASS = ["north", "east", "south", "west"] as const;
export type Compass = (typeof COMPASS)[number];

const opening = z.strictObject({
  /** Bottom centre in world metres. A drop falls from here. */
  at: z.tuple([metres, metres, metres]),
  /** Where the player faces when leaving `from`. North is -Z, east is +X. */
  out: z.enum(COMPASS),
  width: extent,
  height: extent,
});
export type Opening = z.infer<typeof opening>;

const link = z.strictObject({
  id: slug,
  /** A drop falls towards `to`, a shortcut is opened at `from`, and a view looks from `from`. */
  kind: z.enum(LINK_KINDS),
  from: slug,
  to: slug,
  label: z.string().optional(),
  /** The doorway or window. Once it is set, the levels on the link have to have it. */
  opening: opening.optional(),
});
export type Link = z.infer<typeof link>;

/** Where a game's places sit and what joins them. A level fits the map, not the other way round. */
export const world = z.strictObject({ places: z.array(place), links: z.array(link) });
export type World = z.infer<typeof world>;

/** A known id changes only the fields given, and null clears an optional one. A new id is added. */
export const worldChange = z.strictObject({
  places: z
    .array(
      place.partial().extend({
        id: slug,
        brief: z.string().nullish(),
        level: slug.nullish(),
      }),
    )
    .optional(),
  links: z
    .array(
      link.partial().extend({ id: slug, label: z.string().nullish(), opening: opening.nullish() }),
    )
    .optional(),
  removePlaces: z.array(slug).optional(),
  removeLinks: z.array(slug).optional(),
});
export type WorldChange = z.infer<typeof worldChange>;

export interface OpenWorld {
  world: World;
  canUndo: boolean;
  canRedo: boolean;
}
