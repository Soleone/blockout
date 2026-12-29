#!/usr/bin/env node
import { spawn } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { checkArea } from "../src/area/checks.ts";
import { exportAreaHtml } from "../src/area/exportHtml.ts";
import type { Area, NamedView, PlayerSpec } from "../src/area/types.ts";

const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), "..");

function parseArgs(argv: string[]) {
  let areaPath = "";
  let outDir = "";
  let exportHtmlPath = "";
  let playerJson = "";
  let noShots = false;

  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === "--out" && argv[i + 1]) {
      outDir = argv[++i];
    } else if (arg === "--export-html" && argv[i + 1]) {
      exportHtmlPath = argv[++i];
    } else if (arg === "--player" && argv[i + 1]) {
      playerJson = argv[++i];
    } else if (arg === "--no-shots") {
      noShots = true;
    } else if (!arg.startsWith("-") && !areaPath) {
      areaPath = arg;
    }
  }

  if (!areaPath) {
    console.error(
      "Usage: pnpm check-area <area.json> [--out <shots-dir>] [--export-html <file.html>] [--player <json>] [--no-shots]",
    );
    process.exit(2);
  }
  return { areaPath, outDir, exportHtmlPath, playerJson, noShots };
}

function findBrowser(): { bin: string; isWindows: boolean } | null {
  if (process.env.CHROME_BIN && existsSync(process.env.CHROME_BIN)) {
    return { bin: process.env.CHROME_BIN, isWindows: process.env.CHROME_BIN.endsWith(".exe") };
  }
  const winCandidates = [
    "/mnt/c/Program Files (x86)/Microsoft/Edge/Application/msedge.exe",
    "/mnt/c/Program Files/Microsoft/Edge/Application/msedge.exe",
  ];
  for (const p of winCandidates) {
    if (existsSync(p)) return { bin: p, isWindows: true };
  }
  const linuxCandidates = [
    "/usr/bin/chromium",
    "/usr/bin/chromium-browser",
    "/usr/bin/google-chrome",
  ];
  for (const p of linuxCandidates) {
    if (existsSync(p)) return { bin: p, isWindows: false };
  }
  return null;
}

function execCapture(
  cmd: string,
  args: string[],
): Promise<{ code: number; stdout: string; stderr: string }> {
  return new Promise((res) => {
    const child = spawn(cmd, args, { stdio: ["ignore", "pipe", "pipe"] });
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
  const html = exportAreaHtml(area, { player, threeModuleUrl: "/three/three.module.js" });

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

  const views = defaultViews(area);
  const runId = `ld-shots-${Date.now()}-${process.pid}`;
  // For Windows Edge under WSL, keep user-data-dir on C:\Temp or Windows temp so Edge never hits UNC lock issues
  const profileBase = browser.isWindows ? `/mnt/c/Windows/Temp/${runId}` : join(tmpdir(), runId);
  mkdirSync(profileBase, { recursive: true });

  const saved: string[] = [];
  try {
    await Promise.all(
      views.map(async (view) => {
        const shotPath = resolve(outDir, `${view.id}.png`);
        const profDir = join(profileBase, view.id);
        mkdirSync(profDir, { recursive: true });

        const argShot = browser.isWindows ? await toWindowsPath(shotPath) : shotPath;
        const argProf = browser.isWindows ? await toWindowsPath(profDir) : profDir;
        const url = `${baseUrl}/sketch.html?shot=1&pins=0&view=${encodeURIComponent(view.id)}`;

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
  } finally {
    server.close();
    rmSync(profileBase, { recursive: true, force: true });
  }

  return saved;
}

async function main() {
  const t0 = Date.now();
  const { areaPath, outDir, exportHtmlPath, playerJson, noShots } = parseArgs(
    process.argv.slice(2),
  );
  const area = JSON.parse(readFileSync(resolve(areaPath), "utf8")) as Area;
  const player = playerJson ? (JSON.parse(playerJson) as Partial<PlayerSpec>) : undefined;

  const report = checkArea(area, player);
  console.log(`\nArea: ${area.title} (${area.id})`);
  console.log(
    `Player: ${report.player.height} m tall, ${report.player.walkSpeed} m/s, ${report.player.maxStep} m step, ${report.player.maxJumpDist} m jump\n`,
  );
  for (const c of report.checks) {
    const status = c.warning ? "WARN" : c.ok ? "PASS" : "FAIL";
    console.log(`  [${status}] ${c.label}: ${c.detail}`);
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

  console.log(
    `\nResult: ${report.ok ? "PASS" : "FAIL"} (${((Date.now() - t0) / 1000).toFixed(1)} s)`,
  );
  process.exit(report.ok ? 0 : 1);
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : err);
  process.exit(1);
});
