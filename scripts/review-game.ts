import { readFileSync } from "node:fs";
import { join } from "node:path";
import { parseArgs } from "node:util";
import { checkArea } from "../src/area/checks.ts";
import { reviewItems } from "../src/area/review.ts";
import { DEFAULT_PLAYER, type Area, type PlayerSpec } from "../src/area/types.ts";
import { resolveAppPaths } from "../src/workspace/paths.ts";
import { workspaceStore } from "../src/workspace/store.ts";
import { gamePlayer } from "../src/workspace/types.ts";
import { compileVariant, inspectProject } from "./project-review.ts";

const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: {
    compile: { type: "boolean" },
    supplydrop: { type: "boolean" },
    json: { type: "boolean" },
  },
});
const paths = resolveAppPaths();
const games = workspaceStore(paths.dataDir).configuredGames();
const game = games.find((g) => g.id === positionals[0]);
if (!game || positionals.length !== 1)
  throw new Error(
    "Usage: pnpm review-game <game> [--compile] [--supplydrop] [--json]. Games: " +
      games.map((g) => g.id).join(", "),
  );
const project = await inspectProject(game.unrealProject, !!values.supplydrop);
const viewer = { ...DEFAULT_PLAYER, ...gamePlayer(game.player) };
const player = { ...viewer, ...project.player };
const differences = (Object.keys(player) as (keyof PlayerSpec)[])
  .filter((k) => viewer[k] !== player[k])
  .map((k) => k + " " + viewer[k] + " → " + player[k]);
const variants = game.levels.flatMap((level) =>
  level.variants.map(({ id, label }) => {
    const entry = { level: level.id, id, label, picked: id === level.picked };
    try {
      if (!/^[a-z0-9_-]+$/i.test(id)) throw new Error("Invalid variant id");
      const path = join(paths.areasDir, id + ".json");
      const area = JSON.parse(readFileSync(path, "utf8")) as Area;
      if (area.id !== id) throw new Error("Area ID mismatch");
      const report = checkArea(area, player);
      const compilation = values.compile ? compileVariant(project.root, path) : undefined;
      if (compilation?.error) process.exitCode = 1;
      return {
        ...entry,
        compilation,
        walkSeconds: report.profile?.walkSeconds,
        items: reviewItems(area, report),
      };
    } catch (error) {
      process.exitCode = 1;
      return { ...entry, error: String(error) };
    }
  }),
);
if (values.json)
  console.log(JSON.stringify({ game: game.id, project, player, differences, variants }, null, 2));
else {
  console.log(game.name + " · " + project.status);
  if (project.supplydrop) console.log("Supplydrop · " + project.supplydrop);
  for (const asset of project.missingAssets ?? []) console.log("Missing asset · " + asset);
  if (differences.length)
    console.log("Game settings/defaults → BuildYard · " + differences.join(", "));
  for (const v of variants) {
    console.log("\n" + v.label + " (" + v.id + ")" + (v.picked ? " · picked" : ""));
    if ("error" in v) {
      console.log(v.error);
      continue;
    }
    console.log(
      (v.walkSeconds?.toFixed(1) ?? "?") +
        " s on foot · " +
        v.items.filter((i) => i.source === "check").length +
        " failed checks",
    );
    if (v.compilation) {
      const { error, operations, placeholders } = v.compilation;
      console.log("  BuildYard · " + (error ?? operations + " operations"));
      for (const ref of placeholders ?? []) console.log("  Placeholder interactive · " + ref);
    }
    for (const item of v.items)
      console.log("  " + item.source + " · " + item.rule + " · " + item.prompt);
  }
}
