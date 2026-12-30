import { readFileSync } from "node:fs";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, test } from "vite-plus/test";
import { checkArea } from "@/area/checks.ts";
import type { Area } from "@/area/types.ts";
import { GeometryChecks } from "./GeometryChecks.tsx";

test("viewer.checks: the collapsed line counts failures and the list starts with them", () => {
  const area: Area = JSON.parse(readFileSync("areas/last-beacon.json", "utf8"));
  const report = checkArea(area);
  const render = () => renderToStaticMarkup(<GeometryChecks report={report} visit={() => {}} />);
  expect(render()).toMatch(/^<details><summary.*all \d+ passed/);

  const last = report.checks.findLast((c) => c.category !== "summary")!;
  last.ok = false;
  last.detail = "Blocked by a post";
  const html = render();
  expect(html).toMatch(/^<details><summary.*1 of \d+ failed/);
  expect(html.indexOf("Blocked by a post")).toBeLessThan(html.indexOf("Clear sightlines"));
});
