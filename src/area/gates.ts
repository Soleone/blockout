import { isSecretSwitch } from "./routeState.ts";
import { opensOf } from "./wiring.ts";
import type { Area, ExpandedArea, PlayerSpec, Vec3 } from "./types.ts";

// Search the whole sill floor, independent of authored routes. Split at every
// floor edge and player-inflated obstacle edge so narrow gaps don't fall
// between grid samples. Side-adjacent cells share a walkable boundary.
export function gateBypasses(area: Area, expanded: ExpandedArea, player: PlayerSpec) {
  const paths = new Map<string, { path: Vec3[]; secret: boolean }>();
  const closed = expanded.boxes.filter((b) => b.solid && b.state !== "open");
  const targets = new Set(area.interactives.flatMap(opensOf));
  for (const door of closed) {
    if (door.state !== "closed" || !targets.has(door.pieceId)) continue;
    const [x0, x1, y, top, z0, z1] = door.bounds;
    if (top - y < player.height) continue;
    const r = player.radius;
    const acrossX = x1 - x0 < z1 - z0;
    const faces = [-1, 1].map((sign) => [
      (x0 + x1) / 2 + (acrossX ? sign * ((x1 - x0) / 2 + r + 0.02) : 0),
      (z0 + z1) / 2 + (acrossX ? 0 : sign * ((z1 - z0) / 2 + r + 0.02)),
    ]);
    const xs = new Set<number>(),
      zs = new Set<number>();
    const surfaces = [];
    for (const { bounds: b } of closed) {
      const floor = Math.abs(b[3] - y) < 0.001;
      if (!floor && (b[3] <= y || b[2] >= y + player.height)) continue;
      const pad = floor ? 0 : r;
      const left = b[0] - pad,
        right = b[1] + pad,
        near = b[4] - pad,
        far = b[5] + pad;
      xs.add(left).add(right);
      zs.add(near).add(far);
      surfaces.push({ left, right, near, far, floor });
    }
    const x = [...xs].sort((a, b) => a - b),
      z = [...zs].sort((a, b) => a - b);
    const width = x.length - 1;
    const grid = new Uint8Array(width * (z.length - 1));
    for (const s of surfaces) {
      const lo = x.indexOf(s.left),
        hi = x.indexOf(s.right),
        end = z.indexOf(s.far);
      for (let j = z.indexOf(s.near); j < end; j++)
        for (let i = lo; i < hi; i++) grid[j * width + i] |= s.floor ? 1 : 2;
    }
    const [start, goal] = faces.map(([px, pz]) => {
      const i = x.findIndex((v) => v > px) - 1,
        j = z.findIndex((v) => v > pz) - 1;
      return i < 0 || j < 0 || px < x[0] || pz < z[0] ? -1 : j * width + i;
    });
    if (grid[start] !== 1 || grid[goal] !== 1) continue;
    const queue = [start],
      prev = new Map([[start, -1]]);
    for (let k = 0; k < queue.length && !prev.has(goal); k++) {
      const cell = queue[k],
        col = cell % width;
      for (const next of [
        cell - width,
        cell + width,
        col > 0 ? cell - 1 : -1,
        col < width - 1 ? cell + 1 : -1,
      ]) {
        if (grid[next] !== 1 || prev.has(next)) continue;
        prev.set(next, cell);
        queue.push(next);
      }
    }
    if (!prev.has(goal)) continue;
    const path: Vec3[] = [];
    let direction = 0;
    for (let cell = goal; cell !== -1; cell = prev.get(cell)!) {
      const i = cell % width,
        j = Math.floor(cell / width);
      const point: Vec3 = [(x[i] + x[i + 1]) / 2, y, (z[j] + z[j + 1]) / 2];
      const step = cell - prev.get(cell)!;
      if (path.length && step === direction && prev.get(cell) !== -1) continue;
      path.push(point);
      direction = step;
    }
    const secret = area.interactives.some(
      (i) => opensOf(i).includes(door.pieceId) && isSecretSwitch(area, i),
    );
    // Approach the closed door from the same side as the spawn.
    const spawn = area.routes.find((route) => route.kind === "main")?.points[0];
    const axis = acrossX ? 0 : 2;
    if (spawn && spawn[axis] < (faces[0][axis] + faces[1][axis]) / 2) path.reverse();
    paths.set(door.pieceId, { path, secret });
  }
  return paths;
}
