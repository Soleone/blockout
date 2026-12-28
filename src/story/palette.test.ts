import { expect, test } from "vite-plus/test";
import { PALETTE_SLOTS, paletteStyle } from "./palette.ts";
import { resolveBeatSlot } from "./StoryMap.tsx";

test("story.palette: uses ten slots and keeps legacy and custom tag mappings", () => {
  expect(PALETTE_SLOTS).toHaveLength(10);
  expect(resolveBeatSlot("quiet")).toBe("neutral");
  expect(resolveBeatSlot("fight")).toBe("danger");
  expect(resolveBeatSlot("look")).toBe("look");
  expect(resolveBeatSlot("wonder")).toBe("wonder");
  expect(resolveBeatSlot("secret")).toBe("secret");
  expect(resolveBeatSlot("unknown")).toBe("neutral");
  expect(resolveBeatSlot()).toBe("neutral");
  expect(resolveBeatSlot("secret", [{ id: "secret", label: "Hidden", color: "success" }])).toBe(
    "success",
  );
});

test("story.palette: game colors override matching slots and inherit the rest", () => {
  const global = { secret: "#ffffff", danger: "#000000" };
  expect(paletteStyle(global, { secret: "#333333" })).toMatchObject({
    "--beat-fill-secret": "#333333",
    "--beat-ink-secret": "#fff",
    "--beat-fill-danger": "#000000",
  });
  expect(paletteStyle(global, {})).toMatchObject({
    "--beat-fill-secret": "#ffffff",
    "--beat-ink-secret": "#000",
  });
});
