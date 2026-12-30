import { execFileSync, execSync } from "node:child_process";
import {
  copyFileSync,
  cpSync,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  rmdirSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const SERVER_DEPS = ["@soleone/agent-host", "@soleone/interactives", "three", "zod"];
const BACKEND_SRC_DIRS = [
  "agent",
  "annotations",
  "area",
  "history",
  "server",
  "story",
  "workspace",
  "world",
];

const NON_RUNTIME_DIRS = new Set([".bin", "docs", "test", "tests"]);
const NON_RUNTIME_EXT =
  /\.(?:d\.[cm]?ts|[cm]?ts|map|md|markdown|hpp?|c(?:c|pp)?|cmake|npmignore|eslintrc(?:\.[^.]+)?|prettierrc(?:\.[^.]+)?|editorconfig|ya?ml)$/;
const NON_RUNTIME_NAMES = new Set([
  "binding.gyp",
  "changelog",
  "history",
  "authors",
  "contributors",
]);

function isNonRuntimeFile(name: string): boolean {
  const lower = name.toLowerCase();
  if (NON_RUNTIME_NAMES.has(lower) || NON_RUNTIME_EXT.test(lower)) return true;
  return lower.endsWith(".txt") && !lower.includes("license") && !lower.includes("notice");
}

function walkManifestDeps(manifestPath: string, queue: string[], keep: Set<string>): void {
  if (!existsSync(manifestPath)) return;
  const manifest = JSON.parse(readFileSync(manifestPath, "utf8")) as {
    dependencies?: Record<string, string>;
    optionalDependencies?: Record<string, string>;
  };
  for (const field of ["dependencies", "optionalDependencies"] as const) {
    for (const dep of Object.keys(manifest[field] ?? {})) {
      if (!keep.has(dep)) queue.push(dep);
    }
  }
}

function walkNestedNodeModules(dir: string, queue: string[], keep: Set<string>): void {
  const nested = join(dir, "node_modules");
  if (!existsSync(nested)) return;
  for (const entry of readdirSync(nested, { withFileTypes: true })) {
    if (!entry.isDirectory() || entry.name.startsWith(".")) continue;
    const sub = join(nested, entry.name);
    if (entry.name.startsWith("@")) {
      for (const pkg of readdirSync(sub, { withFileTypes: true })) {
        if (!pkg.isDirectory()) continue;
        const pkgDir = join(sub, pkg.name);
        walkManifestDeps(join(pkgDir, "package.json"), queue, keep);
        walkNestedNodeModules(pkgDir, queue, keep);
      }
    } else {
      walkManifestDeps(join(sub, "package.json"), queue, keep);
      walkNestedNodeModules(sub, queue, keep);
    }
  }
}

function reachablePackages(nodeModules: string, roots: string[]): Set<string> {
  const keep = new Set<string>();
  const queue = [...roots];
  while (queue.length > 0) {
    const name = queue.shift();
    if (!name || keep.has(name)) continue;
    const dir = join(nodeModules, name);
    if (!existsSync(dir)) continue;
    keep.add(name);
    walkManifestDeps(join(dir, "package.json"), queue, keep);
    walkNestedNodeModules(dir, queue, keep);
  }
  return keep;
}

function pruneDirectory(dir: string): void {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) {
      if (NON_RUNTIME_DIRS.has(entry.name)) {
        rmSync(full, { recursive: true, force: true });
        continue;
      }
      pruneDirectory(full);
      if (readdirSync(full).length === 0) rmdirSync(full);
    } else if (isNonRuntimeFile(entry.name)) {
      rmSync(full, { force: true });
    }
  }
}

// NSIS extracts and uninstalls files one by one; keeping only server runtime deps and pruning
// TypeScript/map/doc files keeps the Windows installer small and fast.
export function pruneBackendNodeModules(backend: string): void {
  const nodeModules = join(backend, "node_modules");
  if (!existsSync(nodeModules)) return;
  const keep = reachablePackages(nodeModules, SERVER_DEPS);
  for (const entry of readdirSync(nodeModules)) {
    if (entry.startsWith(".")) continue;
    if (entry.startsWith("@")) {
      const scopeDir = join(nodeModules, entry);
      for (const sub of readdirSync(scopeDir)) {
        if (!keep.has(`${entry}/${sub}`)) {
          rmSync(join(scopeDir, sub), { recursive: true, force: true });
        }
      }
      if (readdirSync(scopeDir).length === 0) rmdirSync(scopeDir);
    } else if (!keep.has(entry)) {
      rmSync(join(nodeModules, entry), { recursive: true, force: true });
    }
  }
  for (const rel of [".bin", ".modules.yaml", ".pnpm-workspace-state-v1.json"]) {
    rmSync(join(nodeModules, rel), { recursive: true, force: true });
  }
  pruneDirectory(nodeModules);
}

export function copyBackendSource(sourceRoot: string, backend: string): void {
  for (const dir of BACKEND_SRC_DIRS) {
    cpSync(join(sourceRoot, "src", dir), join(backend, "src", dir), {
      recursive: true,
      filter: (src) => !/\.tsx$|\.test\.ts$/i.test(src),
    });
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  if (process.platform !== "win32" || process.arch !== "x64") {
    throw new Error("Build the installer on Windows x64.");
  }
  process.chdir(fileURLToPath(new URL("..", import.meta.url)));
  const backend = "src-tauri/backend";
  rmSync(backend, { recursive: true, force: true });
  mkdirSync(backend, { recursive: true });
  for (const file of ["package.json", "pnpm-workspace.yaml", "pnpm-lock.yaml", "LICENSE"]) {
    if (existsSync(file)) copyFileSync(file, `${backend}/${file}`);
  }
  cpSync("patches", `${backend}/patches`, { recursive: true });
  execSync(
    `pnpm --dir ${backend} --config.node-linker=hoisted install --prod --frozen-lockfile --ignore-scripts`,
    { stdio: "inherit" },
  );
  pruneBackendNodeModules(backend);

  cpSync("dist", `${backend}/dist`, { recursive: true });
  if (existsSync("areas")) cpSync("areas", `${backend}/areas`, { recursive: true });
  copyBackendSource(".", backend);

  for (const file of ["pnpm-lock.yaml", "pnpm-workspace.yaml", "patches"]) {
    rmSync(`${backend}/${file}`, { recursive: true, force: true });
  }

  copyFileSync(process.execPath, `${backend}/node.exe`);
  const license = join(dirname(process.execPath), "LICENSE");
  if (existsSync(license)) {
    copyFileSync(license, `${backend}/NODE-LICENSE.txt`);
  } else {
    const response = await fetch(
      `https://raw.githubusercontent.com/nodejs/node/${process.version}/LICENSE`,
      { signal: AbortSignal.timeout(30_000) },
    );
    if (!response.ok) throw new Error(`Could not retrieve Node license: HTTP ${response.status}`);
    writeFileSync(`${backend}/NODE-LICENSE.txt`, await response.text());
  }

  // Test the exact runtime and backend CLI that go into the installer.
  const node = resolve(backend, "node.exe");
  execFileSync(
    node,
    [
      "--no-warnings",
      "--input-type=module",
      "-e",
      `import { agentHost } from "@soleone/agent-host"; import { z } from "zod"; if (!agentHost || !z) throw new Error("Missing runtime export");`,
    ],
    { cwd: backend, stdio: "inherit" },
  );
  execFileSync(node, ["--no-warnings", "src/server/cli.ts", "--help"], {
    cwd: backend,
    stdio: "inherit",
  });
}
