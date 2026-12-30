import { renderToStaticMarkup } from "react-dom/server";
import { expect, test } from "vite-plus/test";
import type { Area } from "@/area/types.ts";
import { recordWalk } from "./playthrough.ts";
import { PlaythroughReview } from "./PlaythroughReview.tsx";

test("area.playthrough: keep switch state and instant events without counting teleports", () => {
  const { sample, run } = recordWalk(1000);
  const doors = new Set<string>();
  sample(1000, [0, 0, 0], 0, 0, doors, "Start");
  sample(1010, [1, 0, 0], 0, 0, doors);
  doors.add("door");
  sample(1020, [3, 0, 4], 2, 1, doors, "Lever", false, "switch");
  doors.clear();
  sample(1030, [0, 0, 0], 0, 0, doors, "Retry", true);
  expect(run.frames).toHaveLength(3);
  expect(run.frames[0].opened).toEqual([]);
  expect(run.frames[1]).toMatchObject({ yaw: 2, pitch: 1, opened: ["door"], time: 0.02 });
  expect(run.distance).toBe(5);
  const area: Area = {
    id: "test",
    title: "Test",
    brief: "",
    pieces: [],
    routes: [],
    stops: [],
    lights: [],
    interactives: ["switch", "hidden"].map((id) => ({
      id,
      kind: "trigger",
      label: id + " brick",
      at: [0, 0, 0],
      action: "Open",
      opens: id + "-door",
      tag: "secret",
    })),
  };
  const html = renderToStaticMarkup(
    <PlaythroughReview area={area} run={run} inspect={() => {}} discard={() => {}} />,
  );
  expect(html).toContain("M0 0 L3 4 M0 0");
  expect(html).toContain("hidden brick");
  expect(html).not.toContain("switch brick");
  expect(html).toContain("Retry");
});
