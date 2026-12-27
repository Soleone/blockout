#!/usr/bin/env node
import { spawn } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { basename, dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import {
  diffAreas,
  formatNotesAsText,
  hasPatchChanges,
  revertAreaPatch,
} from "../src/annotations/patch.ts";
import type { AreaNote, AreaPatch, NoteCamera, NotesFile } from "../src/annotations/types.ts";
import { exportAreaHtml } from "../src/area/exportHtml.ts";
import type { Area } from "../src/area/types.ts";

const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), "..");

function writeAtomic(filePath: string, content: string): void {
  const tmp = `${filePath}.tmp-${process.pid}-${Date.now()}`;
  writeFileSync(tmp, content, "utf8");
  renameSync(tmp, filePath);
}

function pathsForArea(areaArg: string) {
  const areaPath = resolve(areaArg);
  const dir = dirname(areaPath);
  const stem = basename(areaPath, ".json");
  return {
    areaPath,
    notesPath: join(dir, `${stem}.notes.json`),
    assetsDir: join(dir, `${stem}.notes`),
    assetsRelDir: `${stem}.notes`,
  };
}

function loadArea(areaPath: string): Area {
  return JSON.parse(readFileSync(areaPath, "utf8")) as Area;
}

function loadNotesFile(notesPath: string, areaId: string): NotesFile {
  if (!existsSync(notesPath)) return { areaId, notes: [] };
  return JSON.parse(readFileSync(notesPath, "utf8")) as NotesFile;
}

function findBrowser(): { bin: string; isWindows: boolean } | null {
  if (process.env.CHROME_BIN && existsSync(process.env.CHROME_BIN)) {
    return { bin: process.env.CHROME_BIN, isWindows: process.env.CHROME_BIN.endsWith(".exe") };
  }
  for (const p of [
    "/mnt/c/Program Files (x86)/Microsoft/Edge/Application/msedge.exe",
    "/mnt/c/Program Files/Microsoft/Edge/Application/msedge.exe",
  ]) {
    if (existsSync(p)) return { bin: p, isWindows: true };
  }
  for (const p of ["/usr/bin/chromium", "/usr/bin/chromium-browser", "/usr/bin/google-chrome"]) {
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

async function captureCameraShot(
  area: Area,
  camera: NoteCamera,
  outPath: string,
): Promise<boolean> {
  const browser = findBrowser();
  if (!browser) return false;

  mkdirSync(dirname(outPath), { recursive: true });
  const threeDir = join(repoRoot, "node_modules", "three", "build");
  const threeModule = readFileSync(join(threeDir, "three.module.js"));
  const threeCore = readFileSync(join(threeDir, "three.core.js"));
  const html = exportAreaHtml(area, { threeModuleUrl: "/three/three.module.js" });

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
    return false;
  }

  const runId = `ld-note-shot-${Date.now()}-${process.pid}`;
  const profileDir = browser.isWindows ? `/mnt/c/Windows/Temp/${runId}` : join(tmpdir(), runId);
  mkdirSync(profileDir, { recursive: true });

  try {
    const argShot = browser.isWindows ? await toWindowsPath(outPath) : outPath;
    const argProf = browser.isWindows ? await toWindowsPath(profileDir) : profileDir;
    const camParam = encodeURIComponent(JSON.stringify(camera));
    const url = `http://127.0.0.1:${address.port}/sketch.html?shot=1&pins=0&cam=${camParam}`;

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
    return res.code === 0 && existsSync(outPath);
  } finally {
    server.close();
    rmSync(profileDir, { recursive: true, force: true });
  }
}

function usage(): never {
  console.error(`Usage:
  pnpm notes list <area.json> [--all]
  pnpm notes snapshot <area.json> <noteId>
  pnpm notes resolve <area.json> <noteId> --reply "<one line>" [--no-shot]
  pnpm notes ask <area.json> <noteId> --reply "<question>"
  pnpm notes revert <area.json> <noteId>`);
  process.exit(2);
}

function getFlag(args: string[], name: string): string | undefined {
  const idx = args.indexOf(name);
  if (idx >= 0 && args[idx + 1]) return args[idx + 1];
  return undefined;
}

function findNote(notesFile: NotesFile, noteId: string): AreaNote {
  const note = notesFile.notes.find((n) => n.id === noteId);
  if (!note) {
    console.error(`Note "${noteId}" not found.`);
    process.exit(1);
  }
  return note;
}

async function main() {
  const [cmd, areaArg, ...rest] = process.argv.slice(2);
  if (!cmd || !areaArg) usage();

  const { areaPath, notesPath, assetsDir, assetsRelDir } = pathsForArea(areaArg);
  const area = loadArea(areaPath);
  const notesFile = loadNotesFile(notesPath, area.id);

  if (cmd === "list") {
    const showAll = rest.includes("--all");
    const filtered = showAll ? notesFile.notes : notesFile.notes.filter((n) => n.status !== "done");
    console.log(formatNotesAsText(area, filtered));
    return;
  }

  const noteId = rest[0];
  if (!noteId || noteId.startsWith("-")) usage();

  if (cmd === "snapshot") {
    findNote(notesFile, noteId);
    mkdirSync(assetsDir, { recursive: true });
    const snapPath = join(assetsDir, `${noteId}-before.area.json`);
    writeAtomic(snapPath, `${JSON.stringify(area, null, 2)}\n`);
    console.log(`Saved pre-edit snapshot: ${snapPath}`);
    return;
  }

  if (cmd === "ask") {
    const reply = getFlag(rest, "--reply");
    if (!reply) usage();
    const note = findNote(notesFile, noteId);
    note.status = "question";
    note.reply = reply;
    writeAtomic(notesPath, `${JSON.stringify(notesFile, null, 2)}\n`);
    console.log(`Marked ${noteId} as question.`);
    return;
  }

  if (cmd === "resolve") {
    const reply = getFlag(rest, "--reply");
    if (!reply) usage();
    const noShot = rest.includes("--no-shot");
    const note = findNote(notesFile, noteId);

    mkdirSync(assetsDir, { recursive: true });
    const snapPath = join(assetsDir, `${noteId}-before.area.json`);
    if (existsSync(snapPath)) {
      const beforeArea = JSON.parse(readFileSync(snapPath, "utf8")) as Area;
      const patch = diffAreas(beforeArea, area);
      if (hasPatchChanges(patch)) {
        const patchFilename = `${noteId}-patch.json`;
        writeAtomic(join(assetsDir, patchFilename), `${JSON.stringify(patch, null, 2)}\n`);
        note.patchFile = `${assetsRelDir}/${patchFilename}`;
      }
      rmSync(snapPath, { force: true });
    }

    if (!noShot) {
      const afterFilename = `${noteId}-after.png`;
      const ok = await captureCameraShot(area, note.camera, join(assetsDir, afterFilename));
      if (ok) {
        note.afterImage = `${assetsRelDir}/${afterFilename}`;
      }
    }

    note.status = "done";
    note.reply = reply;
    note.resolvedAt = new Date().toISOString();
    writeAtomic(notesPath, `${JSON.stringify(notesFile, null, 2)}\n`);
    console.log(
      `Resolved ${noteId}${note.patchFile ? ` (patch: ${note.patchFile})` : ""}${note.afterImage ? ` (after: ${note.afterImage})` : ""}`,
    );
    return;
  }

  if (cmd === "revert") {
    const note = findNote(notesFile, noteId);
    if (!note.patchFile) {
      console.error(`Note "${noteId}" has no revert patch.`);
      process.exit(1);
    }
    const patchPath = join(assetsDir, basename(note.patchFile));
    const patch = JSON.parse(readFileSync(patchPath, "utf8")) as AreaPatch;
    const reverted = revertAreaPatch(area, patch);

    note.status = "open";
    delete note.reply;
    delete note.resolvedAt;
    delete note.afterImage;
    delete note.patchFile;

    writeAtomic(areaPath, `${JSON.stringify(reverted, null, 2)}\n`);
    writeAtomic(notesPath, `${JSON.stringify(notesFile, null, 2)}\n`);
    console.log(`Reverted ${noteId} and reopened it.`);
    return;
  }

  usage();
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : err);
  process.exit(1);
});
