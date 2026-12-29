import { existsSync } from "node:fs";
import { join, win32 } from "node:path";
import { readBuildyard } from "../src/workspace/buildyard.ts";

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

function projectKey(file: string) {
  const path = file.replace(/^\/mnt\/([a-z])\//i, "$1:/");
  return /^[a-z]:[\\/]/i.test(path) ? win32.normalize(path).toLowerCase() : path;
}

export function compareProject(projects: Project[], name: string, file: string) {
  const named = projects.filter((p) => p.name === name);
  if (!named.length) return "Project missing from Supplydrop";
  const project = named.find((p) => projectKey(p.file) === projectKey(file));
  if (!project) return "Supplydrop points to a different .uproject";
  return (
    "Project matched · Unreal " +
    (project.engine ?? "unknown") +
    " · Interactives " +
    (project.interactives ? "detected" : "not detected")
  );
}

export async function inspectProject(path: string | undefined, probe: boolean) {
  const { status, adapter, root, file, player } = readBuildyard(path);
  if (!adapter) return { status };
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
