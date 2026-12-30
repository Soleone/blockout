import { bodySweepBounds, delta, rayHitBox } from "./checks.ts";
import type { ReviewItem } from "./review.ts";
import type { Area, ExpandedBox, PlayerSpec, Vec3 } from "./types.ts";

/** Wall openings that read as an exit onto a drop, and bars the player can slip through or around. */
export function wallOpenings(area: Area, boxes: ExpandedBox[], player: PlayerSpec): ReviewItem[] {
  const items: ReviewItem[] = [];
  const add = (rule: string, subject: string, prompt: string, point: Vec3) =>
    items.push({ source: "candidate", rule, subject, prompt, point });
  for (const wall of area.pieces) {
    if (wall.type !== "wall") continue;
    let reportedBarEnd = false;
    for (const opening of wall.openings ?? []) {
      const span = opening.u[1] - opening.u[0];
      const radius = player.radius;
      if (span <= 2 * radius || opening.y[1] - opening.y[0] < player.height) continue;
      const sill = opening.y[0];
      const point = (u: number, v: number): Vec3 =>
        wall.axis === "x" ? [u, sill, v] : [v, sill, u];
      const middle = (opening.u[0] + opening.u[1]) / 2;
      const center = point(middle, (wall.v[0] + wall.v[1]) / 2);
      const label = opening.id ? `${wall.id}/${opening.id}` : wall.id;
      const entry = (u: number) => point(u, wall.v[0] - radius - 0.01);
      const exit = (u: number) => point(u, wall.v[1] + radius + 0.01);
      const floorBelow = ([x, y, z]: Vec3) => {
        let top = -Infinity;
        for (const { bounds: b } of boxes) {
          if (x >= b[0] && x <= b[1] && z >= b[4] && z <= b[5] && b[3] <= y + player.maxStep) {
            top = Math.max(top, b[3]);
          }
        }
        return top;
      };
      const isClear = (from: Vec3, to: Vec3) =>
        !boxes.some(
          (box) =>
            rayHitBox(from, delta(to, from), bodySweepBounds(box.bounds, player), 0, 1) !== null,
        );
      if (opening.bars && opening.bars > 0) {
        const gap = span / (opening.bars + 1) - 0.05;
        if (gap >= 2 * radius) {
          add(
            "bars.gap",
            label,
            `${label} has a ${gap.toFixed(2)} m gap between its bars, wide enough to walk through. Add bars or make it a door.`,
            center,
          );
        }
        if (reportedBarEnd) continue;
        const endGap = [wall.u[0] - radius - 0.01, wall.u[1] + radius + 0.01].find((u) => {
          const a = entry(u);
          const b = exit(u);
          return Math.min(floorBelow(a), floorBelow(b)) >= sill - player.maxStep && isClear(a, b);
        });
        if (endGap !== undefined) {
          reportedBarEnd = true;
          add(
            "bars.around",
            wall.id,
            `The player can walk around the end of ${wall.id} past its bars. Close the row or say why it stays open.`,
            entry(endGap),
          );
        }
        continue;
      }
      const from = entry(middle);
      const to = exit(middle);
      const low = Math.min(floorBelow(from), floorBelow(to));
      const high = Math.max(floorBelow(from), floorBelow(to));
      if (high < sill - player.maxStep || low >= sill - player.maxStep || !isClear(from, to))
        continue;
      const drop = Number.isFinite(low)
        ? `a ${(sill - low).toFixed(2)} m drop`
        : "no receiving surface";
      add(
        "opening.drop",
        label,
        `${label} is a walk-through opening onto ${drop}. Where does the player think it leads? Add a railing, a sill or a landing if it is not an exit.`,
        center,
      );
    }
  }
  return items;
}
