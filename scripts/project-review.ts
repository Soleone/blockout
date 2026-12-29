import { existsSync, readFileSync } from "node:fs";
import { dirname, join, resolve, win32 } from "node:path";
import type { PlayerSpec } from "../src/area/types.ts";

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

export function localProjectsUrl(server: string) {
  const url = new URL(server);
  if (
    url.protocol !== "http:" ||
    !["localhost", "127.0.0.1", "[::1]"].includes(url.hostname) ||
    url.username ||
    url.password
  )
    throw new Error("Expected a local Supplydrop HTTP server");
  return new URL("/api/projects", url);
}

interface Project {
  name: string;
  file: string;
  interactives?: boolean;
  engine?: string;
}

export function compareProject(projects: Project[], name: string, file: string) {
  const project = projects.find((p) => p.name === name);
  if (!project) return "Project missing from Supplydrop";
  if (win32.normalize(project.file).toLowerCase() !== win32.normalize(file).toLowerCase())
    return "Supplydrop points to a different .uproject";
  return (
    "Project matched · Unreal " +
    (project.engine ?? "unknown") +
    " · Interactives " +
    (project.interactives ? "detected" : "not detected")
  );
}

export async function inspectProject(path: string | undefined, probe: boolean) {
  if (!path) return { status: "No Unreal project linked" };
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
  const missingAssets: string[] = [];
  for (const [kind, binding] of Object.entries(adapter.classes ?? {})) {
    for (const asset of [binding.class, binding.mesh]) {
      if (!asset?.startsWith("/Game/")) continue;
      const relative = asset.slice(6).split(".")[0];
      if (!existsSync(join(root, "Content", relative + ".uasset")))
        missingAssets.push(kind + " " + asset);
    }
  }
  let supplydrop = "Not queried";
  if (probe) {
    const { server, projectName } = adapter.supplydrop ?? {};
    if (!server || !projectName) supplydrop = "Missing adapter server or projectName";
    else
      try {
        const response = await fetch(localProjectsUrl(server), {
          redirect: "error",
          signal: AbortSignal.timeout(8000),
        });
        if (!response.ok) throw new Error("HTTP " + response.status);
        const { projects } = (await response.json()) as { projects: Project[] };
        supplydrop = compareProject(projects, projectName, file);
      } catch (error) {
        supplydrop = "Unavailable · " + String(error);
      }
  }
  return { status: "BuildYard · " + adapter.project, player, missingAssets, supplydrop };
}
