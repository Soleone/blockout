import type { Plugin } from "vite-plus";
import { resolveAppPaths } from "../workspace/paths.ts";
import { createAnnotationsHandler } from "./handler.ts";

export function annotationsPlugin(areasDir = resolveAppPaths().areasDir): Plugin {
  return {
    name: "blockout-annotations",
    configureServer(server) {
      const handle = createAnnotationsHandler(areasDir);
      server.middlewares.use(async (req, res, next) => {
        if (!(await handle(req, res))) next();
      });
    },
  };
}
