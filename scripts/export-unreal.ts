#!/usr/bin/env node
import { spawn } from "node:child_process";
import { existsSync, rmSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { basename, dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import type { Area } from "../src/area/types.ts";
import { buildUnrealManifest, type UnrealClassMap } from "../src/area/unreal.ts";

const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const importScript = resolve(repoRoot, "scripts/unreal/import_area.py");

function toPascal(id: string): string {
  return id
    .split(/[^a-zA-Z0-9]+/)
    .filter(Boolean)
    .map((part) => part[0].toUpperCase() + part.slice(1))
    .join("");
}

function parseArgs(argv: string[]) {
  let areaPath = "";
  let projectPath = "";
  let mapPath = "";
  let manifestPath = "";
  let classesPath = "";
  let ueCmd = "";
  let dryRun = false;
  let preview = false;

  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === "--project" && argv[i + 1]) {
      projectPath = argv[++i];
    } else if (arg === "--map" && argv[i + 1]) {
      mapPath = argv[++i];
    } else if (arg === "--manifest" && argv[i + 1]) {
      manifestPath = argv[++i];
    } else if (arg === "--classes" && argv[i + 1]) {
      classesPath = argv[++i];
    } else if (arg === "--ue" && argv[i + 1]) {
      ueCmd = argv[++i];
    } else if (arg === "--preview") {
      preview = true;
    } else if (arg === "--dry-run") {
      dryRun = true;
    } else if (!arg.startsWith("-") && !areaPath) {
      areaPath = arg;
    } else {
      throw new Error(`Unknown or incomplete argument: ${arg}`);
    }
  }

  if (!areaPath || (!projectPath && !dryRun)) {
    console.error(
      "Usage: pnpm export-unreal <area.json> --project <ue-project-dir|file.uproject> [--map /Game/LevelDesign/Lvl_<Name>] [--classes <class-map.json>] [--manifest <file.json>] [--ue <UnrealEditor-Cmd.exe>] [--dry-run | --preview]",
    );
    process.exit(2);
  }
  return { areaPath, projectPath, mapPath, manifestPath, classesPath, ueCmd, dryRun, preview };
}

function resolveUproject(inputPath: string): {
  uproject: string;
  projectDir: string;
  name: string;
} {
  const full = resolve(inputPath);
  if (full.endsWith(".uproject") && existsSync(full)) {
    const projectDir = dirname(full);
    return { uproject: full, projectDir, name: basename(projectDir) };
  }
  const match = readdirSync(full).find((f) => f.endsWith(".uproject"));
  if (!match) {
    throw new Error(`No .uproject file found in ${full}`);
  }
  return { uproject: join(full, match), projectDir: full, name: basename(full) };
}

function resolveUnrealCmd(explicitPath: string): string {
  if (explicitPath) return explicitPath;
  const configPath = join(homedir(), ".config", "supplydrop", "config.json");
  if (existsSync(configPath)) {
    const cfg = JSON.parse(readFileSync(configPath, "utf8")) as { unrealExe?: string };
    if (cfg.unrealExe) {
      const cmdExe = cfg.unrealExe.replace(/UnrealEditor\.exe$/i, "UnrealEditor-Cmd.exe");
      if (existsSync(cmdExe)) return cmdExe;
    }
  }
  throw new Error(
    "Could not find UnrealEditor-Cmd.exe (pass --ue or set unrealExe in ~/.config/supplydrop/config.json)",
  );
}

function execCapture(
  cmd: string,
  args: string[],
  cwd?: string,
): Promise<{ code: number; stdout: string; stderr: string }> {
  return new Promise((res) => {
    const child = spawn(cmd, args, { cwd, stdio: ["ignore", "pipe", "pipe"] });
    let stdout = "";
    let stderr = "";
    child.stdout.on("data", (d) => (stdout += String(d)));
    child.stderr.on("data", (d) => (stderr += String(d)));
    child.on("close", (code) => res({ code: code ?? 1, stdout, stderr }));
  });
}

async function toWindowsPath(linuxPath: string, forwardSlashes = false): Promise<string> {
  const res = await execCapture("wslpath", [forwardSlashes ? "-m" : "-w", linuxPath]);
  if (res.code !== 0) throw new Error(`wslpath failed for ${linuxPath}: ${res.stderr}`);
  return res.stdout.trim();
}

async function isProjectEditorRunning(uprojectFile: string): Promise<boolean> {
  const name = basename(uprojectFile);
  const ps = `Get-CimInstance Win32_Process -Filter "Name = 'UnrealEditor.exe'" | Where-Object { $_.CommandLine -like '*${name}*' } | Select-Object -ExpandProperty ProcessId`;
  const res = await execCapture("powershell.exe", ["-NoProfile", "-Command", ps], "/mnt/c");
  return /\d/.test(res.stdout);
}

async function main() {
  const t0 = Date.now();
  const args = parseArgs(process.argv.slice(2));
  const area = JSON.parse(readFileSync(resolve(args.areaPath), "utf8")) as Area;
  const classMap = args.classesPath
    ? (JSON.parse(readFileSync(resolve(args.classesPath), "utf8")) as UnrealClassMap)
    : undefined;
  const manifest = buildUnrealManifest(area, { classMap });
  const mapPath = args.mapPath || `/Game/LevelDesign/Lvl_${toPascal(area.id)}`;

  if (!/^\/Game\/(?:[A-Za-z0-9_]+\/)*[A-Za-z0-9_]+$/.test(mapPath))
    throw new Error("Invalid Unreal map path");
  if (args.dryRun) {
    if (args.manifestPath) {
      const dest = resolve(args.manifestPath);
      mkdirSync(dirname(dest), { recursive: true });
      writeFileSync(dest, JSON.stringify(manifest, null, 2), "utf8");
    }
    console.log(
      `Dry run: ${area.title} (${area.id}) -> ${mapPath} | ${manifest.actors.length} static, ${manifest.doors.length} doors, ${manifest.lifts.length} lifts, ${manifest.switches.length} switches, ${manifest.ladders.length} ladders, ${manifest.stairs.length} stairs, ${manifest.lights.length} lights | start (${manifest.playerStart.at.join(", ")}) yaw ${manifest.playerStart.yaw}`,
    );
    return;
  }

  const project = resolveUproject(args.projectPath);
  const ueCmd = resolveUnrealCmd(args.ueCmd);

  if (await isProjectEditorRunning(project.uproject)) {
    throw new Error(
      `UnrealEditor.exe is currently open on ${basename(project.uproject)}. Close it before headless export.`,
    );
  }

  const manifestFile = args.manifestPath
    ? resolve(args.manifestPath)
    : join(project.projectDir, "Saved", "LevelDesign", `${area.id}.manifest.json`);
  mkdirSync(dirname(manifestFile), { recursive: true });
  writeFileSync(manifestFile, JSON.stringify(manifest, null, 2), "utf8");

  const ueCmdWin = await toWindowsPath(ueCmd);
  const uprojectWin = await toWindowsPath(project.uproject);
  const scriptWin = await toWindowsPath(importScript, true);
  const manifestWin = await toWindowsPath(manifestFile, true);

  rmSync(`${manifestFile}.result.json`, { force: true });
  const psCmd = `& '${ueCmdWin}' '${uprojectWin}' -run=pythonscript -script='${scriptWin} ${manifestWin} ${mapPath}${args.preview ? " preview" : ""}' -LogCmds="LogPython Log" -nullrhi -unattended -nosplash -nop4 -stdout; exit $LASTEXITCODE`;

  console.log(`Exporting ${area.title} -> ${project.name} (${mapPath})...`);
  const res = await execCapture(
    "gpu",
    [
      "run",
      "--needs",
      "0",
      "--project",
      project.name,
      "--why",
      `export-unreal ${area.id}`,
      "--",
      "powershell.exe",
      "-NoProfile",
      "-Command",
      psCmd,
    ],
    "/mnt/c",
  );

  const logDir = join(project.projectDir, "Saved", "Logs");
  mkdirSync(logDir, { recursive: true });
  const logFile = join(logDir, "level-design-export.log");
  writeFileSync(
    logFile,
    res.stdout + (res.stderr ? `\n--- STDERR ---\n${res.stderr}` : ""),
    "utf8",
  );

  const lines = res.stdout.split(/\r?\n/);
  const errorLines = lines.filter((l) => /LogPython: Error|Traceback|RuntimeError:/.test(l));
  const resultFile = `${manifestFile}.result.json`;

  if (res.code !== 0 || errorLines.length > 0 || !existsSync(resultFile)) {
    console.error(`Unreal export failed (exit ${res.code}). See ${logFile}`);
    for (const l of errorLines.slice(-20)) console.error(l);
    process.exit(1);
  }

  const { mapPath: target, changes } = JSON.parse(readFileSync(resultFile, "utf8"));
  console.log(
    `${args.preview ? "Preview" : changes.conflicts.length ? "Blocked" : "Saved"} ${target}: ${changes.add.length} added, ${changes.replace.length} replaced, ${changes.remove.length} removed, ${changes.keep.length} unchanged`,
  );
  for (const action of ["add", "replace", "remove", "conflicts"]) {
    if (changes[action].length) console.log(`${action}: ${changes[action].join(", ")}`);
  }
  if (changes.conflicts.length) process.exitCode = 1;
  console.log(`Done in ${((Date.now() - t0) / 1000).toFixed(1)} s.`);
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : err);
  process.exit(1);
});
