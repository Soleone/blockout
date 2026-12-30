import type { switchRules } from "./wiring.ts";
import type { Bounds, Interactive } from "./types.ts";

// Also embedded in the standalone sketch. Keep the models non-colliding like
// the Unreal switches, with the trigger centered on its authored position.
export function addSwitches(
  T: typeof import("three"),
  scene: import("three").Scene,
  interactives: Interactive[],
  rules: ReturnType<typeof switchRules>,
) {
  const switches = interactives
    .filter((i) => i.kind !== "lift" && i.kind !== "zone")
    .map((inter) => {
      if (inter.kind === "plate") {
        const reach = 2 * rules.radius(inter);
        const plate = new T.Mesh(
          new T.BoxGeometry(reach, 0.08, reach),
          new T.MeshStandardMaterial({ color: 0x908a80, emissive: 0x262320 }),
        );
        plate.position.set(...inter.at);
        scene.add(plate);
        return { inter, handle: plate, lever: false };
      }
      const lever = inter.kind === "lever";
      const base = new T.Mesh(
        lever ? new T.BoxGeometry(0.3, 0.9, 0.3) : new T.BoxGeometry(0.32, 0.16, 0.2),
        new T.MeshStandardMaterial({ color: lever ? 0x42464b : 0x777570, emissive: 0x171717 }),
      );
      base.position.set(...inter.at);
      if (lever) base.position.y += 0.45;
      const handle = new T.Mesh(
        lever ? new T.BoxGeometry(0.1, 0.85, 0.1) : new T.BoxGeometry(0.24, 0.12, 0.16),
        new T.MeshStandardMaterial({
          color: lever ? 0xe0af57 : 0x908a80,
          emissive: lever ? 0x754913 : 0x262320,
        }),
      );
      handle.position.set(...inter.at);
      if (lever) handle.position.y += 1.05;
      scene.add(base, handle);
      return { inter, handle, lever };
    });
  return (opened: ReadonlySet<string>) => {
    for (const { inter, handle, lever } of switches) {
      const sign = rules.isOn(inter, opened) ? -1 : 1;
      if (inter.kind === "plate") handle.position.y = inter.at[1] + sign * 0.03;
      else if (lever) handle.rotation.z = sign * 0.61;
      else handle.position.z = inter.at[2] + sign * 0.08;
    }
  };
}

/** Several boxes as one shape around the middle of the whole. Also embedded in the standalone sketch. */
export function boxesGeometry(T: typeof import("three"), boxes: Bounds[], whole: Bounds) {
  const position: number[] = [];
  const normal: number[] = [];
  for (const [x0, x1, y0, y1, z0, z1] of boxes) {
    const box = new T.BoxGeometry(x1 - x0, y1 - y0, z1 - z0)
      .translate(
        (x0 + x1 - whole[0] - whole[1]) / 2,
        (y0 + y1 - whole[2] - whole[3]) / 2,
        (z0 + z1 - whole[4] - whole[5]) / 2,
      )
      .toNonIndexed();
    position.push(...box.attributes.position.array);
    normal.push(...box.attributes.normal.array);
  }
  return new T.BufferGeometry()
    .setAttribute("position", new T.Float32BufferAttribute(position, 3))
    .setAttribute("normal", new T.Float32BufferAttribute(normal, 3));
}
