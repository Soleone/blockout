import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { expect, test } from "vite-plus/test";
import { walkRevision } from "./walk-review.ts";

test("unreal.traversal: check-area includes engine failures and rejects stale passes", () => {
  const path = resolve(import.meta.dirname, "../areas/sunken-bell.json");
  const area = JSON.parse(readFileSync(path, "utf8"));
  const dir = mkdtempSync(join(tmpdir(), "blockout-walk-"));
  const file = join(dir, "walk.json");
  function check(revision: string, failures: string[]) {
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
    return spawnSync(
      process.execPath,
      [resolve(import.meta.dirname, "check-area.ts"), path, "--no-shots", "--walk", file],
      { encoding: "utf8" },
    );
  }
  try {
    expect(check(walkRevision(area), []).status).toBe(0);
    const blocked = check(walkRevision(area), ["main[0]: blocked by prop"]);
    expect(blocked.status).toBe(1);
    expect(blocked.stdout).toContain("main[0]: blocked by prop");
    expect(check(walkRevision(area, { radius: 0.5 }), []).stderr).toContain("stale");
    expect(check(walkRevision({ ...area, lights: [] }), []).stderr).toContain("stale");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
