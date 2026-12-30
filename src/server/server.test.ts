import { execFileSync, spawn } from "node:child_process";
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { afterEach, describe, expect, it } from "vite-plus/test";
import { copyBackendSource, pruneBackendNodeModules } from "../../scripts/prepare-desktop.ts";
import { resolveAppPaths } from "../workspace/paths.ts";
import { startServer } from "./index.ts";

const repoRoot = resolve(import.meta.dirname, "../..");
const tempDirs: string[] = [];

function makeTempDir(prefix: string): string {
  const dir = mkdtempSync(join(tmpdir(), prefix));
  tempDirs.push(dir);
  return dir;
}

afterEach(() => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop();
    if (dir) rmSync(dir, { recursive: true, force: true });
  }
});

describe("desktop server", () => {
  it("serves API routes, static files, and SPA fallback", async () => {
    const dataDir = makeTempDir("ld-server-data-");
    const distDir = makeTempDir("ld-server-dist-");
    writeFileSync(join(distDir, "index.html"), "<!doctype html><html><body>SPA</body></html>");
    mkdirSync(join(distDir, "assets"), { recursive: true });
    writeFileSync(join(distDir, "assets", "app.js"), "console.log('ok');");

    let checkedUpdates = false;
    const paths = resolveAppPaths({ BLOCKOUT_DATA: dataDir });
    const running = await startServer({
      distDir,
      paths,
      repoRoot,
      desktop: true,
      onCheckForUpdates: () => {
        checkedUpdates = true;
      },
    });

    try {
      const infoRes = await fetch(`${running.url}/api/app/info`);
      expect(infoRes.status).toBe(200);
      const info = (await infoRes.json()) as { version: string; desktop: boolean };
      expect(info.desktop).toBe(true);
      expect(typeof info.version).toBe("string");

      const updateRes = await fetch(`${running.url}/api/app/update`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: "{}",
      });
      expect(updateRes.status).toBe(200);
      expect(checkedUpdates).toBe(true);

      const assetRes = await fetch(`${running.url}/assets/app.js`);
      expect(assetRes.status).toBe(200);
      expect(assetRes.headers.get("content-type")).toContain("text/javascript");
      expect(await assetRes.text()).toContain("console.log");

      const spaRes = await fetch(`${running.url}/sandbox/stories/opening`);
      expect(spaRes.status).toBe(200);
      expect(await spaRes.text()).toContain("SPA");

      const missingApi = await fetch(`${running.url}/api/does-not-exist`);
      expect(missingApi.status).toBe(404);
    } finally {
      await running.close();
    }
  });

  it("desktop backend prints loopback URL and exits cleanly when stdin closes", async () => {
    const dataDir = makeTempDir("ld-cli-data-");
    const child = spawn(process.execPath, ["--no-warnings", "src/server/cli.ts", "serve"], {
      cwd: repoRoot,
      env: { ...process.env, BLOCKOUT_DESKTOP: "1", BLOCKOUT_DATA: dataDir },
      stdio: ["pipe", "pipe", "pipe"],
    });

    const firstLine = await new Promise<string>((resolveLine, rejectLine) => {
      let buf = "";
      child.stdout.on("data", (chunk: Buffer) => {
        buf += chunk.toString("utf8");
        const nl = buf.indexOf("\n");
        if (nl >= 0) resolveLine(buf.slice(0, nl));
      });
      child.once("error", rejectLine);
      child.once("exit", (code) => rejectLine(new Error(`Exited early with code ${code}`)));
    });

    const payload = JSON.parse(firstLine) as { url: string };
    expect(payload.url).toMatch(/^http:\/\/127\.0\.0\.1:\d+$/);

    const exitCode = await new Promise<number | null>((resolveExit) => {
      child.once("exit", (code) => resolveExit(code));
      child.stdin.end();
    });
    expect(exitCode).toBe(0);
  });

  it("pruneBackendNodeModules keeps server deps and drops frontend deps", () => {
    const backend = makeTempDir("ld-prune-");
    const nm = join(backend, "node_modules");
    mkdirSync(join(nm, "@soleone", "agent-host", "tests"), { recursive: true });
    writeFileSync(
      join(nm, "@soleone", "agent-host", "package.json"),
      JSON.stringify({ name: "@soleone/agent-host", dependencies: { helper: "1.0.0" } }),
    );
    writeFileSync(join(nm, "@soleone", "agent-host", "index.js"), "export {};");
    writeFileSync(join(nm, "@soleone", "agent-host", "index.d.ts"), "export {};");
    writeFileSync(join(nm, "@soleone", "agent-host", "tests", "a.js"), "");

    mkdirSync(join(nm, "helper"), { recursive: true });
    writeFileSync(join(nm, "helper", "package.json"), JSON.stringify({ name: "helper" }));
    writeFileSync(join(nm, "helper", "index.js"), "export {};");

    mkdirSync(join(nm, "react"), { recursive: true });
    writeFileSync(join(nm, "react", "package.json"), JSON.stringify({ name: "react" }));
    writeFileSync(join(nm, "react", "index.js"), "export {};");

    pruneBackendNodeModules(backend);

    expect(existsSync(join(nm, "@soleone", "agent-host", "index.js"))).toBe(true);
    expect(existsSync(join(nm, "@soleone", "agent-host", "index.d.ts"))).toBe(false);
    expect(existsSync(join(nm, "@soleone", "agent-host", "tests"))).toBe(false);
    expect(existsSync(join(nm, "helper", "index.js"))).toBe(true);
    expect(existsSync(join(nm, "react"))).toBe(false);
  });

  it("copyBackendSource includes every module required by the backend CLI", () => {
    const backend = makeTempDir("ld-backend-src-");
    copyFileSync(join(repoRoot, "package.json"), join(backend, "package.json"));
    symlinkSync(join(repoRoot, "node_modules"), join(backend, "node_modules"), "junction");
    copyBackendSource(repoRoot, backend);

    const output = execFileSync(
      process.execPath,
      ["--no-warnings", "src/server/cli.ts", "--help"],
      {
        cwd: backend,
        encoding: "utf8",
      },
    );
    expect(output).toContain("serve");
  });

  it("exposes Factory blueprint provider endpoints with live games and areas", async () => {
    const dataDir = makeTempDir("ld-factory-data-");
    const distDir = makeTempDir("ld-factory-dist-");
    writeFileSync(join(distDir, "index.html"), "<!doctype html><html><body>SPA</body></html>");
    mkdirSync(join(dataDir, "areas"), { recursive: true });
    writeFileSync(join(dataDir, "areas", "harbor.json"), JSON.stringify({ id: "harbor" }));
    writeFileSync(join(dataDir, "areas", "citadel.json"), JSON.stringify({ id: "citadel" }));
    writeFileSync(
      join(dataDir, "games.json"),
      JSON.stringify({
        games: [
          { id: "pirates", name: "Pirates" },
          { id: "dungeon", name: "Dungeon" },
        ],
      }),
    );

    const paths = resolveAppPaths({ BLOCKOUT_DATA: dataDir });
    const running = await startServer({ distDir, paths, repoRoot });
    try {
      const bpRes = await fetch(`${running.url}/api/factory/blueprints`);
      expect(bpRes.status).toBe(200);
      const { blueprints } = (await bpRes.json()) as {
        blueprints: {
          name: string;
          parameters: { label: string; kind: string; options: string[] }[];
        }[];
      };
      expect(blueprints.map((each) => each.name)).toEqual([
        "draft-area",
        "revise-area",
        "draft-storyboard",
      ]);
      const gameParam = blueprints[0].parameters.find((param) => param.label === "Game")!;
      expect(gameParam.kind).toBe("single");
      expect(gameParam.options).toEqual(["Pirates", "Dungeon"]);
      const areaParam = blueprints[1].parameters.find((param) => param.label === "Area")!;
      expect(areaParam.kind).toBe("single");
      expect(areaParam.options).toEqual(["citadel", "harbor"]);

      const promptRes = await fetch(`${running.url}/api/factory/prompt`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          blueprint: "draft-area",
          parameters: { Brief: ["Flooded lighthouse approach"], Game: ["Pirates"] },
        }),
      });
      expect(promptRes.status).toBe(200);
      const { prompt } = (await promptRes.json()) as { prompt: string };
      expect(prompt).toContain("Flooded lighthouse approach");
      expect(prompt).toContain("Pirates");
      expect(prompt).toMatch(/pnpm check-area \S+ --strict --out/);
      expect(prompt).toContain("designing-an-area.md");
    } finally {
      await running.close();
    }
  });

  it("sync-desktop-version validates stable semver", () => {
    execFileSync(process.execPath, ["scripts/sync-desktop-version.ts", "--check", "0.1.0"], {
      cwd: repoRoot,
    });
    expect(() =>
      execFileSync(process.execPath, ["scripts/sync-desktop-version.ts", "--check", "0.1.0-rc.1"], {
        cwd: repoRoot,
        stdio: "pipe",
      }),
    ).toThrow();
  });
});
