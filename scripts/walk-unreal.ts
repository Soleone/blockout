#!/usr/bin/env node
import { spawn } from "node:child_process";
import {
  renameSync,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  writeFileSync,
} from "node:fs";
import { homedir } from "node:os";
import { basename, dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { gameMeasurements, walkRevision } from "./walk-review.ts";
import { checkArea } from "../src/area/checks.ts";
import type { Area } from "../src/area/types.ts";
import { buildWalkPlan } from "../src/area/unreal.ts";

const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const walkScript = resolve(repoRoot, "scripts/unreal/walk_area.py");

function toPascal(id: string): string {
  return id
    .split(/[^a-zA-Z0-9]+/)
    .filter(Boolean)
    .map((part) => part[0].toUpperCase() + part.slice(1))
    .join("");
}

function parseArgs(argv: string[]) {
  let game = "";
  let areaPath = "";
  let projectPath = "";
  let mapPath = "";
  let ueCmd = "";
  let outPath = "";

  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === "--game" && argv[i + 1]) {
      game = argv[++i];
    } else if (arg === "--project" && argv[i + 1]) {
      projectPath = argv[++i];
    } else if (arg === "--map" && argv[i + 1]) {
      mapPath = argv[++i];
    } else if (arg === "--ue" && argv[i + 1]) {
      ueCmd = argv[++i];
    } else if (arg === "--out" && argv[i + 1]) {
      outPath = argv[++i];
    } else if (!arg.startsWith("-") && !areaPath) {
      areaPath = arg;
    } else throw new Error(`Unknown or incomplete argument: ${arg}`);
  }

  if (!areaPath || !projectPath) {
    console.error(
      "Usage: pnpm walk-unreal <area.json> --project <ue-project-dir|file.uproject> [--map /Game/LevelDesign/Lvl_<Name>] [--game <id>] [--out <report.json>] [--ue <UnrealEditor-Cmd.exe>]",
    );
    process.exit(2);
  }
  return { game, areaPath, projectPath, mapPath, ueCmd, outPath };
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
  if (!match) throw new Error(`No .uproject file found in ${full}`);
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
  const project = resolveUproject(args.projectPath);
  const ueCmd = resolveUnrealCmd(args.ueCmd);
  const mapPath = args.mapPath || `/Game/LevelDesign/Lvl_${toPascal(area.id)}`;

  if (await isProjectEditorRunning(project.uproject)) {
    throw new Error(
      `UnrealEditor.exe is currently open on ${basename(project.uproject)}. Close it before headless walk verification.`,
    );
  }

  const player = args.game ? gameMeasurements(args.game) : undefined;
  const plan = { ...buildWalkPlan(area, player), revision: walkRevision(area, player) };
  const workDir = join(project.projectDir, "Saved", "LevelDesign");
  mkdirSync(workDir, { recursive: true });
  const planFile = join(workDir, `${area.id}.walk-plan.json`);
  const resultFile = args.outPath
    ? resolve(args.outPath)
    : join(workDir, `${area.id}.walk-result.json`);
  mkdirSync(dirname(resultFile), { recursive: true });
  writeFileSync(planFile, JSON.stringify(plan, null, 2), "utf8");

  const ueCmdWin = await toWindowsPath(ueCmd);
  const uprojectWin = await toWindowsPath(project.uproject);
  const scriptWin = await toWindowsPath(walkScript, true);
  const planWin = await toWindowsPath(planFile, true);
  const pending = `${resultFile}.${crypto.randomUUID()}.tmp`;
  const resultWin = await toWindowsPath(pending, true);

  const psCmd = `& '${ueCmdWin}' '${uprojectWin}' '${mapPath}' -ExecCmds='py ${scriptWin} ${planWin} ${resultWin}' -nullrhi -unattended -nosplash -nop4 -stdout; exit $LASTEXITCODE`;

  console.log(`Walking ${area.title} in ${project.name} (${mapPath})...`);
  const res = await execCapture(
    "gpu",
    [
      "run",
      "--needs",
      "0",
      "--project",
      project.name,
      "--why",
      `walk-unreal ${area.id}`,
      "--",
      "powershell.exe",
      "-NoProfile",
      "-Command",
      psCmd,
    ],
    "/mnt/c",
  );

  const logFile = join(project.projectDir, "Saved", "Logs", "level-design-walk.log");
  writeFileSync(
    logFile,
    res.stdout + (res.stderr ? `\n--- STDERR ---\n${res.stderr}` : ""),
    "utf8",
  );

  if (res.code !== 0 || !existsSync(pending)) {
    console.error(`Unreal walk failed (exit ${res.code}). See ${logFile}`);
    process.exit(1);
  }

  const report = JSON.parse(readFileSync(pending, "utf8"));
  if (report.mapPath !== mapPath || report.areaId !== area.id || report.revision !== plan.revision)
    throw new Error("Unreal loaded a different map or area");
  renameSync(pending, resultFile);
  const foundation = checkArea(area, player);

  console.log("");
  console.log(`=== Unreal Walk vs Foundation checkArea: ${area.title} ===`);
  console.log(
    `PlayerSpec: r=${report.playerSpec.radiusCm} cm, h=${report.playerSpec.heightCm} cm, step=${report.playerSpec.maxStepCm} cm, walk=${report.playerSpec.walkSpeedCmS} cm/s, jumpH=${report.playerSpec.maxJumpHeightCm} cm`,
  );
  console.log(
    `UE Default ACharacter: r=${report.ueDefaultCharacter.radiusCm} cm, h=${report.ueDefaultCharacter.heightCm} cm, step=${report.ueDefaultCharacter.maxStepCm} cm, walk=${report.ueDefaultCharacter.walkSpeedCmS} cm/s, jumpZ=${report.ueDefaultCharacter.jumpZVelocityCmS} cm/s, slope=${report.ueDefaultCharacter.walkableFloorAngleDeg} deg`,
  );
  console.log(
    `PlayerStart: ${report.playerStart.ok ? "PASS" : "FAIL"} (floor Z=${report.playerStart.floorZ} on ${report.playerStart.floorActor}, fits=${report.playerStart.fitsWithoutOverlap})`,
  );
  console.log(`Foundation checkArea: ${foundation.ok ? "ALL PASS" : "HAS FAILURES"}`);

  if (report.interactives) {
    const ic = report.interactives;
    console.log(`\nInteractives (GameMode: ${ic.gameMode ?? "none"}):`);
    for (const l of ic.lifts ?? []) {
      console.log(
        `  lift ${l.id}: ${l.ok ? "PASS" : "FAIL"} (bottom=${l.bottomFloor?.footZ ?? "none"}, top=${l.topFloor?.footZ ?? "none"}, topExitWalk=${l.topExitWalkOk})`,
      );
    }
    for (const sw of ic.switches ?? []) {
      if (sw.closedBypass && sw.ok)
        console.warn(`  Review alternate path around closed ${sw.opens}`);
      console.log(
        `  switch ${sw.id} -> ${sw.opens}: ${sw.ok ? "PASS" : "FAIL"} (wired=${sw.wired}, open after=${sw.doorOpened}${sw.waitsForNeeds === false ? ", works before what it needs" : ""})`,
      );
    }
    for (const lad of ic.ladders ?? []) {
      console.log(
        `  ladder ${lad.id}: ${lad.ok ? "PASS" : "FAIL"} (bottomExitFloor=${lad.bottomExitFloor?.actor ?? "none"}, topExitFloor=${lad.topExitFloor?.actor ?? "none"} Z=${lad.topExitFloor?.footZ ?? "none"})`,
      );
    }
  }

  console.log("\nStairs (both directions):");
  for (const st of report.stairs) {
    console.log(
      `  ${st.id} (${st.steps} steps, riser ${st.riserCm} cm): ascend=${st.ascendOk ? "PASS" : "FAIL"} (max ${st.ascendMaxStepCm} cm), descend=${st.descendOk ? "PASS" : "FAIL"} (max ${st.descendMaxDropCm} cm)`,
    );
    for (const iss of [...st.ascendIssues, ...st.descendIssues]) {
      console.log(`    ! ${iss}`);
    }
  }

  for (const route of report.routes) {
    console.log(`\nRoute: ${route.id} (${route.kind})`);
    for (const seg of route.segments) {
      const tag = `[${String(seg.index).padStart(2, "0")}]`;
      const traversal = seg.traversal;
      const status = traversal.ok ? "PASS" : "FAIL";
      const extras: string[] = [];
      if (traversal.maxStepUpCm > 0) extras.push(`maxStep=${traversal.maxStepUpCm}cm`);
      if (traversal.jumps?.length) {
        extras.push(
          traversal.jumps
            .map((j: { ok: boolean; distCm?: number; actor?: string }) =>
              j.ok ? `jump ${j.distCm}cm -> ${j.actor}` : "jump FAIL",
            )
            .join(", "),
        );
      }
      console.log(
        `  ${tag} ${status} ${seg.kind} ${seg.interactiveId ?? ""} ${seg.from.join(",")} -> ${seg.to.join(",")}${extras.length ? ` [${extras.join("; ")}]` : ""}`,
      );
    }
  }
  for (const failure of report.failures) console.error(`FAIL ${failure}`);
  if (!report.ok) process.exitCode = 1;

  console.log(`\nReport JSON: ${resultFile}`);
  console.log(`Done in ${((Date.now() - t0) / 1000).toFixed(1)} s.`);
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : err);
  process.exit(1);
});
