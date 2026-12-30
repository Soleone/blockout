import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import type { IncomingMessage, ServerResponse } from "node:http";
import { homedir } from "node:os";
import { basename, join } from "node:path";
import type { AppPaths } from "../workspace/paths.ts";

export function registerFactoryProvider(url: string): void {
  try {
    const dir = join(
      process.env.XDG_CONFIG_HOME || join(homedir(), ".config"),
      "factory",
      "providers.d",
    );
    mkdirSync(dir, { recursive: true });
    writeFileSync(
      join(dir, "blockout.json"),
      `${JSON.stringify({ id: "blockout", url }, null, 2)}\n`,
    );
  } catch {
    /* best effort */
  }
}

interface BlueprintParameter {
  label: string;
  kind: "single" | "multiple" | "text";
  required: boolean;
  options: string[];
  defaults: string[];
}

function choiceOrText(label: string, options: string[], required = false): BlueprintParameter {
  const unique = [...new Set(options.filter(Boolean))];
  if (unique.length >= 2) {
    return { label, kind: "single", required, options: unique, defaults: [] };
  }
  return {
    label,
    kind: "text",
    required,
    options: [],
    defaults: unique.length === 1 ? [unique[0]] : [],
  };
}

function readGames(paths: AppPaths): string[] {
  if (!existsSync(paths.gamesFile)) return [];
  try {
    const parsed = JSON.parse(readFileSync(paths.gamesFile, "utf8")) as {
      games?: { id?: string; name?: string }[];
    };
    return (parsed.games ?? []).map((game) => game.name || game.id || "").filter(Boolean);
  } catch {
    return [];
  }
}

function readAreas(paths: AppPaths): string[] {
  if (!existsSync(paths.areasDir)) return [];
  try {
    return readdirSync(paths.areasDir)
      .filter((file) => file.endsWith(".json") && !file.endsWith(".notes.json"))
      .sort()
      .map((file) => basename(file, ".json"));
  } catch {
    return [];
  }
}

function readBody(req: IncomingMessage): Promise<string> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    req.on("data", (chunk: Buffer) => chunks.push(chunk));
    req.on("end", () => resolve(Buffer.concat(chunks).toString("utf8")));
    req.on("error", reject);
  });
}

function sendJson(res: ServerResponse, status: number, body: unknown): void {
  res.writeHead(status, { "content-type": "application/json; charset=utf-8" });
  res.end(JSON.stringify(body));
}

const first = (parameters: Record<string, string[]> | undefined, label: string) =>
  parameters?.[label]?.[0]?.trim() || "";

export function createFactoryBlueprintsHandler(paths: AppPaths, repoRoot: string) {
  const checkStep = (area: string) => `From \`${repoRoot}\` run:
   \`\`\`sh
   pnpm check-area ${area} --strict --out <scratch-shot-directory>
   \`\`\`
   It must end in PASS. Fix every FAIL. For each ASK, change the sketch, or accept it with a reason the director can judge. Confirm the Player line names the right game. Open every picture, because the checks cannot tell what a player notices.`;

  return async (req: IncomingMessage, res: ServerResponse): Promise<boolean> => {
    const url = new URL(req.url ?? "/", "http://localhost");
    if (req.method === "GET" && url.pathname === "/api/factory/blueprints") {
      const games = readGames(paths);
      const areas = readAreas(paths);
      sendJson(res, 200, {
        blueprints: [
          {
            name: "draft-area",
            description: "Draft a 3D level blockout JSON and verify geometry checks",
            attention: "decide",
            finder: "none",
            onRequest: true,
            parameters: [
              { label: "Brief", kind: "text", required: true, options: [], defaults: [] },
              choiceOrText("Game", games),
              { label: "Area ID", kind: "text", required: false, options: [], defaults: [] },
            ],
          },
          {
            name: "revise-area",
            description: "Revise an existing Blockout level variant from notes or direction",
            attention: "decide",
            finder: "none",
            onRequest: true,
            parameters: [
              choiceOrText("Area", areas, true),
              { label: "Direction", kind: "text", required: true, options: [], defaults: [] },
            ],
          },
          {
            name: "draft-storyboard",
            description: "Draft or expand a storyboard in Blockout",
            attention: "decide",
            finder: "none",
            onRequest: true,
            parameters: [
              { label: "Brief", kind: "text", required: true, options: [], defaults: [] },
              choiceOrText("Game", games),
            ],
          },
        ],
      });
      return true;
    }

    if (req.method === "POST" && url.pathname === "/api/factory/prompt") {
      const body = JSON.parse(await readBody(req)) as {
        blueprint?: string;
        parameters?: Record<string, string[]>;
      };
      const blueprint = body.blueprint ?? "";
      const params = body.parameters ?? {};

      if (blueprint === "draft-area") {
        const brief = first(params, "Brief");
        const game = first(params, "Game");
        const areaId = first(params, "Area ID");
        sendJson(res, 200, {
          prompt: `# Blockout: draft area

Draft a new 3D level blockout in Blockout (\`${paths.dataDir}\`).

- Brief: ${brief}
${game ? `- Game: ${game}\n` : ""}${areaId ? `- Area ID: ${areaId}\n` : ""}
## Task

1. Follow \`${join(repoRoot, "docs/designing-an-area.md")}\`, including the state table, route design and eye-level review.
2. Write the new area JSON under \`${paths.areasDir}\` and register it in \`${paths.gamesFile}\`. If its level builds a place on the world map (\`${paths.worldsDir}\`), add it as a variant of that level first, because the map decides the exits and views.
3. ${checkStep("<area-json-path>")}
4. Report the area id, file path, check results and accepted reasons in \`factory result\`.
`,
        });
        return true;
      }

      if (blueprint === "revise-area") {
        const area = first(params, "Area");
        const direction = first(params, "Direction");
        sendJson(res, 200, {
          prompt: `# Blockout: revise area ${area}

Revise the Blockout level \`${area}\` under \`${paths.areasDir}\` as a new variant (never overwrite the original).

- Area: \`${join(paths.areasDir, `${area}.json`)}\`
- Notes (if present): \`${join(paths.areasDir, `${area}.notes.json`)}\`
- Direction: ${direction}

## Task

1. Read the area and open spot notes. Follow \`${join(repoRoot, "docs/designing-an-area.md")}\` for the changed routes, states and views.
2. Fix every World map failure in the level, never by changing the map. Preserve named exit IDs and the selected kit. Use any worldContext as a dated reference and keep proposed destinations separate from verified game links. Save the revised variant under \`${paths.areasDir}\` and add it to the level's variants in \`${paths.gamesFile}\`.
3. ${checkStep("<variant-json-path>")}
4. Report the new variant id, what changed and the accepted reasons in \`factory result\`.
`,
        });
        return true;
      }

      if (blueprint === "draft-storyboard") {
        const brief = first(params, "Brief");
        const game = first(params, "Game");
        sendJson(res, 200, {
          prompt: `# Blockout: draft storyboard

Draft or expand a storyboard under \`${paths.storiesDir}\` and link it in \`${paths.gamesFile}\`.

- Brief: ${brief}
${game ? `- Game: ${game}\n` : ""}
## Task

1. Inspect \`${paths.gamesFile}\` and existing storyboards in \`${paths.storiesDir}\` to match the schema.
2. Write the storyboard beats with clear player goals, pacing, and transitions.
3. Report the storyboard file path and summary in \`factory result\`.
`,
        });
        return true;
      }

      sendJson(res, 404, { error: `Unknown Blockout blueprint: ${blueprint}` });
      return true;
    }

    return false;
  };
}
