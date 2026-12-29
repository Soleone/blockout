import { readFileSync } from "node:fs";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, test } from "vite-plus/test";
import { snapshot } from "@/area/regression.ts";
import type { Area } from "@/area/types.ts";
import { DesignReadout } from "./DesignReadout.tsx";

test("area.reveals: review controls identify each stop, target and blocker", () => {
  const area: Area = JSON.parse(readFileSync("areas/sunken-bell.json", "utf8"));
  const { review } = snapshot(area);
  const html = renderToStaticMarkup(<DesignReadout area={area} review={review} visit={() => {}} />);
  expect(html).toContain("First view");
  expect(html).toContain("Blocked by ");
  expect(html).toContain("drawbridge");
  expect(html.match(/aria-label=/g)).toHaveLength(review.landmarks.flatMap((l) => l.views).length);
});
