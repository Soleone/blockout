import { copyFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join, resolve } from "node:path";

/** Single place to change when the app is renamed. */
const APP_NAME = "level-design";

interface AppConfig {
  dataDir?: string;
}

export interface AppPaths {
  configDir: string;
  configFile: string;
  dataDir: string;
  gamesFile: string;
  storiesDir: string;
  areasDir: string;
  agentDir: string;
}

function expandHome(value: string, home: string): string {
  if (value === "~") return home;
  if (value.startsWith("~/")) return join(home, value.slice(2));
  return resolve(value);
}

function readConfig(configFile: string): AppConfig {
  if (!existsSync(configFile)) return {};
  const parsed = JSON.parse(readFileSync(configFile, "utf8")) as unknown;
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    throw new Error(`Invalid config in ${configFile}: expected a JSON object`);
  }
  const { dataDir } = parsed as { dataDir?: unknown };
  if (dataDir !== undefined && typeof dataDir !== "string") {
    throw new Error(`Invalid config in ${configFile}: dataDir must be a string`);
  }
  return { dataDir };
}

/**
 * Resolves XDG-compliant config and data folders:
 * - Config: LEVEL_DESIGN_CONFIG, or $XDG_CONFIG_HOME/level-design, or ~/.config/level-design
 * - Data:   LEVEL_DESIGN_DATA, or config.json's dataDir, or $XDG_DATA_HOME/level-design, or ~/.local/share/level-design
 */
export function resolveAppPaths(
  env: NodeJS.ProcessEnv = process.env,
  home: string = homedir(),
): AppPaths {
  const configBase = env.XDG_CONFIG_HOME?.trim() || join(home, ".config");
  const configDir = env.LEVEL_DESIGN_CONFIG?.trim()
    ? expandHome(env.LEVEL_DESIGN_CONFIG.trim(), home)
    : join(configBase, APP_NAME);
  const configFile = join(configDir, "config.json");
  const config = readConfig(configFile);

  const dataBase = env.XDG_DATA_HOME?.trim() || join(home, ".local", "share");
  const rawDataDir = env.LEVEL_DESIGN_DATA?.trim() || config.dataDir?.trim();
  const dataDir = rawDataDir ? expandHome(rawDataDir, home) : join(dataBase, APP_NAME);

  return {
    configDir,
    configFile,
    dataDir,
    gamesFile: join(dataDir, "games.json"),
    storiesDir: join(dataDir, "storyboards"),
    areasDir: join(dataDir, "areas"),
    agentDir: join(dataDir, "agent"),
  };
}

/** Creates the user data folders and seeds the generic Sandbox example on first run. */
export function ensureWorkspace(paths: AppPaths, repoRoot: string): void {
  mkdirSync(paths.storiesDir, { recursive: true });
  mkdirSync(paths.areasDir, { recursive: true });
  mkdirSync(paths.agentDir, { recursive: true });

  if (existsSync(paths.gamesFile)) return;

  const sampleAreaSrc = join(repoRoot, "areas", "sunken-bell.json");
  const sampleAreaDest = join(paths.areasDir, "sunken-bell.json");
  const levels = [];
  if (existsSync(sampleAreaSrc)) {
    if (!existsSync(sampleAreaDest)) copyFileSync(sampleAreaSrc, sampleAreaDest);
    levels.push({
      id: "sunken-bell",
      title: "The Sunken Bell",
      brief: "Cistern blockout with early landmark sightline and drawbridge shortcut.",
      variants: [{ id: "sunken-bell", label: "Original sketch" }],
      picked: "sunken-bell",
    });
  }

  writeFileSync(
    paths.gamesFile,
    `${JSON.stringify(
      {
        games: [
          {
            id: "sandbox",
            name: "Sandbox",
            description: "Standalone reference sketches and experiments.",
            stories: [],
            levels,
          },
        ],
      },
      null,
      2,
    )}\n`,
  );
}
