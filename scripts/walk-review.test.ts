import { spawn } from "node:child_process";
import { text } from "node:stream/consumers";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { expect, test } from "vite-plus/test";
import { walkRevision } from "./walk-review.ts";

// These tests start whole programs, which takes seconds on a busy machine.
const SLOW = 30_000;

async function checkArea(...args: string[]) {
  const child = spawn(process.execPath, [
    resolve(import.meta.dirname, "check-area.ts"),
    "--no-shots",
    ...args,
  ]);
  const status = new Promise<number | null>((done, fail) => {
    child.on("error", fail);
    child.on("close", done);
  });
  const [stdout, stderr] = await Promise.all([text(child.stdout), text(child.stderr)]);
  return { status: await status, stdout, stderr };
}

test(
  "unreal.traversal: check-area includes engine failures and rejects stale passes",
  { timeout: SLOW },
  async () => {
    const path = resolve(import.meta.dirname, "../areas/sunken-bell.json");
    const area = JSON.parse(readFileSync(path, "utf8"));
    const dir = mkdtempSync(join(tmpdir(), "blockout-walk-"));
    function check(name: string, revision: string, failures: string[]) {
      const file = join(dir, `${name}.json`);
      writeFileSync(
        file,
        JSON.stringify({
          mapPath: "/Game/Test",
          areaId: area.id,
          revision,
          failures,
          ok: !failures.length,
        }),
      );
      return checkArea(path, "--walk", file);
    }
    try {
      const [passed, blocked, otherPlayer, otherArea] = await Promise.all([
        check("passed", walkRevision(area), []),
        check("blocked", walkRevision(area), ["main[0]: blocked by prop"]),
        check("other-player", walkRevision(area, { radius: 0.5 }), []),
        check("other-area", walkRevision({ ...area, lights: [] }), []),
      ]);
      expect(passed.status).toBe(0);
      expect(blocked.status).toBe(1);
      expect(blocked.stdout).toContain("main[0]: blocked by prop");
      expect(otherPlayer.stderr).toContain("stale");
      expect(otherArea.stderr).toContain("stale");
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  },
);

test(
  "area.accepted: strict checks fail on an unanswered question and pass with a reason",
  { timeout: SLOW },
  async () => {
    const path = resolve(import.meta.dirname, "../areas/last-beacon.json");
    const area = JSON.parse(readFileSync(path, "utf8"));
    const dir = mkdtempSync(join(tmpdir(), "blockout-strict-"));
    const check = (name: string, sketch: object, ...flags: string[]) => {
      const file = join(dir, `${name}.json`);
      writeFileSync(file, JSON.stringify(sketch));
      return checkArea(file, ...flags);
    };
    try {
      const { accepted: _accepted, ...unanswered } = area;
      const [answered, strict, advisory] = await Promise.all([
        check("answered", area, "--strict"),
        check("strict", unanswered, "--strict"),
        check("advisory", unanswered),
      ]);
      expect(answered.status).toBe(0);
      expect(strict.status).toBe(1);
      expect(strict.stdout).toContain("[ASK] view.exposure · portcullis");
      expect(advisory.status).toBe(0);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  },
);

test("unreal.traversal: locate impacts in sketch metres and use route starts for missing floors", async () => {
  const { failurePoint, readWalk } = await import("../src/area/walkEvidence.ts");
  const area = JSON.parse(
    readFileSync(resolve(import.meta.dirname, "../areas/sunken-bell.json"), "utf8"),
  );
  expect(
    failurePoint(area, "main[0]: blocked by prop at (-2075, 1150, 1800) after 210/700 cm"),
  ).toEqual([-20.75, 18, 11.5]);
  expect(failurePoint(area, "main[0]: no walkable floor")).toEqual(area.routes[0].points[0]);
  expect(failurePoint(area, "switch: can walk around closed gate at (-950, -1160, 0)")).toEqual([
    -9.5, 0, -11.6,
  ]);
  expect(failurePoint(area, "other[0]: blocked")).toBeUndefined();
  const revision = walkRevision(area);
  const report = {
    revision,
    areaId: area.id,
    mapPath: "/Game/Test",
    ok: true,
    failures: ["main[0]: blocked"],
  };
  expect(() => readWalk(report, area, revision)).toThrow("Invalid");
  expect(() => readWalk({ ...report, ok: false, areaId: "other" }, area, revision)).toThrow(
    "stale",
  );
});

test("unreal.traversal: compare coverage by route and reject different player sizes", async () => {
  const { compareWalk } = await import("../src/area/walkEvidence.ts");
  const route = (id: string) => ({ id, segments: [{ traversal: { ok: true } }] });
  const report = {
    mapPath: "/Game/Test",
    areaId: "a",
    revision: "v1",
    ok: true,
    failures: [],
    playerSpec: { radiusCm: 35 },
    routes: [route("main")],
  };
  const diff = compareWalk({ ...report, routes: [route("side"), route("main")] }, report);
  expect(diff.rows.find((r) => r.id === "side")?.after).toBeUndefined();
  expect(diff.rows.find((r) => r.id === "main")?.after).toEqual({ total: 1, failed: 0 });
  expect(() => compareWalk({ ...report, playerSpec: { radiusCm: 34 } }, report)).toThrow(
    "measurements",
  );
});
