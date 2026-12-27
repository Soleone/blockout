import { describe, expect, it } from "vite-plus/test";
import { defaultCompareIds, getBundledArea, listBundledAreas } from "./catalog.ts";

describe("area catalog and comparison", () => {
  it("area.compare: discovers bundled areas, excludes notes files, and groups version siblings", () => {
    const catalog = listBundledAreas();
    const ids = catalog.map((a) => a.id);

    expect(ids).toContain("sunken-bell");
    expect(ids.every((id) => !id.endsWith(".notes"))).toBe(true);
    expect(getBundledArea("sunken-bell")?.title).toBeTruthy();

    const withVersions = [
      { id: "hall-v1", title: "Hall V1", brief: "" },
      { id: "hall-v2", title: "Hall V2", brief: "" },
      { id: "hall-v3", title: "Hall V3", brief: "" },
      { id: "sunken-bell", title: "The Sunken Bell", brief: "" },
    ];

    // Selecting any version sibling defaults Compare to all siblings in that group.
    expect(defaultCompareIds("hall-v2", withVersions)).toEqual(["hall-v1", "hall-v2", "hall-v3"]);

    // From a standalone area, Compare prefers an existing version group if present.
    expect(defaultCompareIds("sunken-bell", withVersions)).toEqual([
      "hall-v1",
      "hall-v2",
      "hall-v3",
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
