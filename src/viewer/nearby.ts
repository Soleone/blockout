import type { AreaNote } from "@/annotations/types.ts";
import type { Stop, Vec3 } from "@/area/types.ts";

const NEAR_METRES = 8;
const CLOSE_METRES = 2;
const MAX_ITEMS = 4;

export interface Nearby {
  kind: "stop" | "note";
  id: string;
  metres: number;
  /** Close enough to read its text, not only its name. */
  close: boolean;
}

/** The nearest stops and unresolved notes around a player, nearest first. */
export function findNearby(
  eye: Vec3,
  eyeHeight: number,
  stops: Stop[],
  notes: AreaNote[],
): Nearby[] {
  // Measured from the whole body, so a spot at the feet is as close as one at eye level.
  const distance = ([x, y, z]: Vec3) =>
    Math.hypot(x - eye[0], y - Math.max(eye[1] - eyeHeight, Math.min(eye[1], y)), z - eye[2]);
  return [
    ...stops.map((stop) => ({ kind: "stop" as const, id: stop.id, metres: distance(stop.at) })),
    ...notes
      .filter((note) => note.status !== "done")
      .map((note) => ({ kind: "note" as const, id: note.id, metres: distance(note.point) })),
  ]
    .filter(({ metres }) => metres <= NEAR_METRES)
    .sort((a, b) => a.metres - b.metres)
    .slice(0, MAX_ITEMS)
    .map((item) => ({
      ...item,
      metres: Math.round(item.metres),
      close: item.metres <= CLOSE_METRES,
    }));
}
