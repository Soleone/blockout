import { existsSync, readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import type { PlayerSpec } from "../area/types.ts";

interface Adapter {
  project: string;
  player?: Record<string, number>;
  supplydrop?: { server?: string; projectName?: string };
  classes?: Record<string, { class?: string; mesh?: string }>;
}

export function projectPlayer(player: Adapter["player"] = {}): Partial<PlayerSpec> {
  const result: Partial<PlayerSpec> = {};
  const fields = {
    height: "heightCm",
    radius: "radiusCm",
    eyeHeight: "eyeHeightCm",
    maxStep: "maxStepCm",
    maxJumpHeight: "jumpHeightCm",
    maxJumpDist: "maxJumpDistCm",
    walkSpeed: "walkSpeedCmS",
  } as const;
  for (const key of Object.keys(fields) as (keyof typeof fields)[]) {
    const value = player[fields[key]];
    if (value === undefined) continue;
    if (!Number.isFinite(value) || value < 0 || (!value && !key.startsWith("max")))
      throw new Error("Invalid BuildYard player." + fields[key]);
    result[key] = value / 100;
  }
  return result;
}

/** A project linked from the Windows app is on a mounted drive when read from WSL. */
export function localPath(path: string, platform: string = process.platform): string {
  const drive = platform === "linux" && /^([a-z]):[\\/]/i.exec(path);
  if (!drive) return path;
  return `/mnt/${drive[1].toLowerCase()}/${path.slice(3).replaceAll("\\", "/")}`;
}

export function readBuildyard(linked?: string) {
  if (!linked) return { status: "No Unreal project linked" };
  const path = localPath(linked);
  const explicit = path.toLowerCase().endsWith(".uproject");
  const root = resolve(explicit ? dirname(path) : path);
  const config = join(root, "buildyard.json");
  if (!existsSync(config)) return { status: "No accessible buildyard.json" };
  const adapter = JSON.parse(readFileSync(config, "utf8")) as Adapter;
  const file = resolve(root, adapter.project);
  if (
    (explicit && resolve(path) !== file) ||
    !file.toLowerCase().endsWith(".uproject") ||
    !existsSync(file)
  )
    throw new Error("BuildYard project missing or mismatched");
  const player = projectPlayer(adapter.player);
  return { status: "BuildYard · " + adapter.project, player, adapter, root, file };
}
