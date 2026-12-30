import type { Interactive } from "./types.ts";

// Also embedded in the standalone sketch. Keep the models non-colliding like
// the Unreal switches, with the trigger centered on its authored position.
export function addSwitches(
  T: typeof import("three"),
  scene: import("three").Scene,
  interactives: Interactive[],
) {
  const switches = interactives
    .filter((i) => i.kind !== "lift")
    .map((inter) => {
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
      const sign = inter.opens && opened.has(inter.opens) ? -1 : 1;
      if (lever) handle.rotation.z = sign * 0.61;
      else handle.position.z = inter.at[2] + sign * 0.08;
    }
  };
}
