import { expect, test } from "vite-plus/test";
import {
  normalizePalette,
  PALETTE_SLOTS,
  paletteStyle,
  resolveSlotName,
  resolveSlotToken,
  SLOT_DEFAULTS,
  stopSlot,
  THEME_TOKENS,
} from "./palette.ts";
import { collectUsedTags, resolveBeatSlot } from "./StoryMap.tsx";
import type { Draft } from "./types.ts";

test("story.palette: uses ten slots with theme tokens and keeps legacy and custom tag mappings", () => {
  expect(PALETTE_SLOTS).toHaveLength(10);
  for (const slot of PALETTE_SLOTS) {
    expect(THEME_TOKENS[SLOT_DEFAULTS[slot].token]).toBeDefined();
    expect(SLOT_DEFAULTS[slot].name.length).toBeGreaterThan(0);
  }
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
  expect(stopSlot("main")).toBe("neutral");
  expect(stopSlot("shortcut")).toBe("success");
  expect(stopSlot("secret")).toBe("secret");
});

test("story.palette: game tokens and names override matching slots and inherit the rest", () => {
  const global = {
    secret: { token: "cyan" as const, name: "Hidden" },
    danger: { token: "orange" as const },
  };
  const game = {
    secret: { token: "accent" as const, name: "Lore" },
  };
  expect(paletteStyle(global, game)).toMatchObject({
    "--beat-fill-secret": THEME_TOKENS.accent.fill,
    "--beat-ink-secret": THEME_TOKENS.accent.ink,
    "--beat-fill-danger": THEME_TOKENS.orange.fill,
    "--beat-ink-danger": THEME_TOKENS.orange.ink,
  });
  expect(paletteStyle(global, {})).toMatchObject({
    "--beat-fill-secret": THEME_TOKENS.cyan.fill,
    "--beat-ink-secret": THEME_TOKENS.cyan.ink,
  });
  expect(resolveSlotToken("secret", global, game)).toBe("accent");
  expect(resolveSlotToken("danger", global, game)).toBe("orange");
  expect(resolveSlotName("secret", global, game)).toBe("Lore");
  expect(resolveSlotName("secret", global, {})).toBe("Hidden");
  expect(resolveSlotName("teal", global, game)).toBe(SLOT_DEFAULTS.teal.name);

  // Legacy hex entries are ignored on normalization while valid tokens survive.
  expect(normalizePalette({ secret: "#a78bfa", look: "green", teal: { name: "Climb" } })).toEqual({
    look: { token: "green" },
    teal: { name: "Climb" },
  });
});

test("story.palette: legend uses renamed slot names while preserving custom tag labels", () => {
  const draft: Draft = {
    id: "d1",
    title: "Draft 1",
    idea: "Idea",
    spaces: [],
    ways: [],
    moments: [
      { id: "m1", title: "A", text: "a", mood: "fight", minutes: 1, x: 10, y: 10 },
      { id: "m2", title: "B", text: "b", mood: "teal", minutes: 1, x: 20, y: 10 },
      { id: "m3", title: "C", text: "c", mood: "boss", minutes: 1, x: 30, y: 10 },
      { id: "m4", title: "D", text: "d", mood: "mystery", minutes: 1, x: 40, y: 10 },
    ],
  };
  const used = collectUsedTags(
    draft,
    [{ id: "boss", label: "Boss fight", color: "danger" }],
    { danger: { name: "Combat" } },
    { teal: { name: "Parkour" } },
  );
  expect(used).toEqual([
    { id: "fight", label: "Combat", slot: "danger" },
    { id: "teal", label: "Parkour", slot: "teal" },
    { id: "boss", label: "Boss fight", slot: "danger" },
    { id: "mystery", label: "mystery", slot: "neutral" },
  ]);
});
