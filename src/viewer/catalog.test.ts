import { describe, expect, it } from "vite-plus/test";
import { defaultCompareIds, getBundledArea, listBundledAreas } from "./catalog.ts";

describe("area catalog and comparison", () => {
  it("area.compare: discovers bundled areas, excludes notes files, and groups version siblings", () => {
    const catalog = listBundledAreas();
    const ids = catalog.map((a) => a.id);

    expect(ids).toContain("sunken-bell");
    expect(ids).toContain("prison-v1");
    expect(ids).toContain("prison-v2");
    expect(ids).toContain("prison-v3");
    expect(ids.every((id) => !id.endsWith(".notes"))).toBe(true);
    expect(getBundledArea("prison-v2")?.title).toBeTruthy();

    // Selecting any version sibling defaults Compare to all siblings in that group.
    expect(defaultCompareIds("prison-v2", catalog)).toEqual([
      "prison-v1",
      "prison-v2",
      "prison-v3",
    ]);

    // From a standalone area, Compare prefers an existing version group if present.
    expect(defaultCompareIds("sunken-bell", catalog)).toEqual([
      "prison-v1",
      "prison-v2",
      "prison-v3",
    ]);

    // Without version groups, falls back to current area + next areas up to limit.
    const standalone = [
      { id: "crypt", title: "Crypt", brief: "" },
      { id: "ravine", title: "Ravine", brief: "" },
      { id: "tower", title: "Tower", brief: "" },
    ];
    expect(defaultCompareIds("ravine", standalone, 2)).toEqual(["ravine", "crypt"]);
  });
});
