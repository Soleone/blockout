#!/usr/bin/env node
import { spawn } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { gameMeasurements, walkRevision } from "./walk-review.ts";
import { checkArea } from "../src/area/checks.ts";
import { exportAreaHtml } from "../src/area/exportHtml.ts";
import type { Area, NamedView, PlayerSpec } from "../src/area/types.ts";

const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), "..");

function options() {
  const { values, positionals } = parseArgs({
    allowPositionals: true,
    options: {
      out: { type: "string" },
      "export-html": { type: "string" },
      "no-shots": { type: "boolean" },
      player: { type: "string" },
      walk: { type: "string" },
      game: { type: "string" },
    },
  });
  if (positionals.length !== 1 || (values.game !== undefined && values.player !== undefined))
    throw new Error(
      "Usage: pnpm check-area <area.json> [--out <shots-dir>] [--export-html <file.html>] [--game <id> | --player <json>] [--walk <report.json>] [--no-shots]",
    );
  let player: Partial<PlayerSpec> | undefined;
  if (values.game !== undefined) {
    player = gameMeasurements(values.game);
  } else if (values.player !== undefined) player = JSON.parse(values.player);
  return {
    walk: values.walk,
    areaPath: positionals[0],
    outDir: values.out,
    exportHtmlPath: values["export-html"],
    noShots: values["no-shots"],
    player,
  };
}

function findBrowser(): { bin: string; viaWsl: boolean } | null {
  const nativeWindows = process.platform === "win32";
  if (process.env.CHROME_BIN && existsSync(process.env.CHROME_BIN)) {
    return {
      bin: process.env.CHROME_BIN,
      viaWsl: !nativeWindows && process.env.CHROME_BIN.endsWith(".exe"),
    };
  }
  if (nativeWindows) {
    for (const base of [
      process.env["ProgramFiles(x86)"],
      process.env.ProgramFiles,
      process.env.LOCALAPPDATA,
    ]) {
      if (!base) continue;
      for (const app of [
        "Microsoft/Edge/Application/msedge.exe",
        "Google/Chrome/Application/chrome.exe",
      ]) {
        const bin = join(base, app);
        if (existsSync(bin)) return { bin, viaWsl: false };
      }
    }
    return null;
  }
  const winCandidates = [
    "/mnt/c/Program Files (x86)/Microsoft/Edge/Application/msedge.exe",
    "/mnt/c/Program Files/Microsoft/Edge/Application/msedge.exe",
  ];
  for (const p of winCandidates) {
    if (existsSync(p)) return { bin: p, viaWsl: true };
  }
  const linuxCandidates = [
    "/usr/bin/chromium",
    "/usr/bin/chromium-browser",
    "/usr/bin/google-chrome",
  ];
  for (const p of linuxCandidates) {
    if (existsSync(p)) return { bin: p, viaWsl: false };
  }
  return null;
}

function execCapture(
  cmd: string,
  args: string[],
): Promise<{ code: number; stdout: string; stderr: string }> {
  return new Promise((res, reject) => {
    const child = spawn(cmd, args, { stdio: ["ignore", "pipe", "pipe"] });
    child.on("error", reject);
    let stdout = "";
    let stderr = "";
    child.stdout.on("data", (d) => (stdout += String(d)));
    child.stderr.on("data", (d) => (stderr += String(d)));
    child.on("close", (code) => res({ code: code ?? 1, stdout, stderr }));
  });
}

async function toWindowsPath(linuxPath: string): Promise<string> {
  const res = await execCapture("wslpath", ["-w", linuxPath]);
  return res.stdout.trim();
}

function defaultViews(area: Area): NamedView[] {
  if (area.views && area.views.length > 0) return area.views;
  const views: NamedView[] = [
    { id: "above", mode: "above", lit: false, secrets: true },
    { id: "above-lit", mode: "above", lit: true, secrets: false },
  ];
  for (const stop of area.stops.slice(0, 2)) {
    views.push({ id: stop.id, mode: "walk", stop: stop.id, lit: false });
  }
  return views;
}

async function captureShots(
  area: Area,
  outDir: string,
  player?: Partial<PlayerSpec>,
): Promise<string[]> {
  const browser = findBrowser();
  if (!browser) {
    throw new Error(
      "No headless browser found (checked Windows Edge and Linux Chromium; set CHROME_BIN)",
    );
  }

  mkdirSync(outDir, { recursive: true });
  const threeDir = join(repoRoot, "node_modules", "three", "build");
  const threeModule = readFileSync(join(threeDir, "three.module.js"));
  const threeCore = readFileSync(join(threeDir, "three.core.js"));
  const views = defaultViews(area);
  for (const view of views) {
    if (!/^[a-z0-9_-]+$/i.test(view.id)) throw new Error("Invalid view ID: " + view.id);
  }
  const html = exportAreaHtml(
    { ...area, views },
    { player, threeModuleUrl: "/three/three.module.js" },
  );

  const server = createServer((req, res) => {
    const urlPath = (req.url ?? "/").split("?")[0];
    if (urlPath === "/three/three.module.js") {
      res.writeHead(200, { "content-type": "text/javascript; charset=utf-8" });
      res.end(threeModule);
    } else if (urlPath === "/three/three.core.js") {
      res.writeHead(200, { "content-type": "text/javascript; charset=utf-8" });
      res.end(threeCore);
    } else {
      res.writeHead(200, { "content-type": "text/html; charset=utf-8" });
      res.end(html);
    }
  });

  await new Promise<void>((res) => server.listen(0, "127.0.0.1", () => res()));
  const address = server.address();
  if (!address || typeof address === "string") {
    server.close();
    throw new Error("Failed to bind local screenshot server");
  }
  const baseUrl = `http://127.0.0.1:${address.port}`;
  const viewUrl = (view: NamedView) =>
    `${baseUrl}/sketch.html?shot=1&pins=0&view=${encodeURIComponent(view.id)}`;
  const saved: string[] = [];

  // Reuse one browser and page. Wait for the viewer to render instead of sleeping per shot.
  if (!browser.viaWsl) {
    try {
      const { chromium } = await import("playwright-core");
      const instance = await chromium.launch({
        executablePath: browser.bin,
        args: ["--use-angle=swiftshader", "--enable-unsafe-swiftshader"],
      });
      try {
        const page = await instance.newPage({ viewport: { width: 1280, height: 720 } });
        page.setDefaultTimeout(15000);
        const errors: string[] = [];
        page.on("pageerror", (error) => errors.push(error.message));
        for (const view of views) {
          await page.goto(viewUrl(view));
          if (errors.length) throw new Error(errors.join("\n"));
          await page.locator("#stage canvas").waitFor();
          const path = resolve(outDir, view.id + ".png");
          await page.screenshot({ path });
          saved.push(path);
        }
      } finally {
        await instance.close();
      }
      return saved;
    } finally {
      server.close();
    }
  }

  const runId = `ld-shots-${Date.now()}-${process.pid}`;
  // For Windows Edge under WSL, keep user-data-dir on C:\Temp or Windows temp so Edge never hits UNC lock issues
  const profileBase = `/mnt/c/Windows/Temp/${runId}`;

  try {
    mkdirSync(profileBase, { recursive: true });
    const results = await Promise.allSettled(
      views.map(async (view) => {
        const shotPath = resolve(outDir, `${view.id}.png`);
        const profDir = join(profileBase, view.id);
        mkdirSync(profDir, { recursive: true });

        const argShot = await toWindowsPath(shotPath);
        const argProf = await toWindowsPath(profDir);
        const url = viewUrl(view);

        const res = await execCapture(browser.bin, [
          "--headless=new",
          "--disable-gpu-sandbox",
          "--use-gl=angle",
          "--use-angle=swiftshader",
          "--enable-unsafe-swiftshader",
          "--hide-scrollbars",
          "--window-size=1280,720",
          "--virtual-time-budget=2500",
          `--user-data-dir=${argProf}`,
          `--screenshot=${argShot}`,
          url,
        ]);

        if (res.code !== 0 || !existsSync(shotPath)) {
          throw new Error(
            `Screenshot failed for view "${view.id}" (exit ${res.code}): ${res.stderr.slice(0, 300)}`,
          );
        }
        saved.push(shotPath);
      }),
    );
    for (const result of results) if (result.status === "rejected") throw result.reason;
  } finally {
    server.close();
    try {
      rmSync(profileBase, { recursive: true, force: true, maxRetries: 5 });
    } catch {
      console.warn("Could not remove browser profile directory " + profileBase);
    }
  }

  return saved;
}

async function main() {
  const t0 = Date.now();
  const { areaPath, outDir, exportHtmlPath, player, noShots, walk } = options();
  const area = JSON.parse(readFileSync(resolve(areaPath), "utf8")) as Area;

  const report = checkArea(area, player);
  console.log(`\nArea: ${area.title} (${area.id})`);
  console.log(
    `Player: ${report.player.height} m tall, ${report.player.radius} m radius, ${report.player.walkSpeed} m/s, ${report.player.maxStep} m step, ${report.player.maxJumpDist} m jump\n`,
  );
  for (const c of report.checks) {
    console.log(`  [${c.ok ? "PASS" : "FAIL"}] ${c.label}: ${c.detail}`);
  }

  let ok = report.ok;
  if (walk) {
    const evidence = JSON.parse(readFileSync(resolve(walk), "utf8"));
    if (
      evidence.revision !== walkRevision(area, player) ||
      !Array.isArray(evidence.failures) ||
      evidence.ok !== (evidence.failures.length === 0)
    ) {
      throw new Error(
        "Unreal report is invalid or stale. Repeat walk-unreal for this sketch and player.",
      );
    }
    console.log(`Unreal ${evidence.mapPath}: ${evidence.ok ? "PASS" : "FAIL"}`);
    for (const failure of evidence.failures) console.log(`  [FAIL] ${failure}`);
    ok &&= evidence.ok;
  }

  if (exportHtmlPath) {
    const dest = resolve(exportHtmlPath);
    mkdirSync(dirname(dest), { recursive: true });
    writeFileSync(dest, exportAreaHtml(area, { player }), "utf8");
    console.log(`\nExported single-file HTML: ${dest}`);
  }

  if (!noShots && outDir) {
    const shots = await captureShots(area, resolve(outDir), player);
    console.log(`\nSaved ${shots.length} view(s) in ${((Date.now() - t0) / 1000).toFixed(1)} s:`);
    for (const s of shots) console.log(`  ${s}`);
  }

  console.log(`\nResult: ${ok ? "PASS" : "FAIL"} (${((Date.now() - t0) / 1000).toFixed(1)} s)`);
  process.exit(ok ? 0 : 1);
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : err);
  process.exit(1);
});
