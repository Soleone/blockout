import type { Plugin } from "vite-plus";
import { createAgentHandler } from "./handler.ts";

/** Serves the storyboards and runs the agent beside them, while the app runs locally. */
export function agentPlugin(): Plugin {
  return {
    name: "blockout-agent",
    apply: "serve",
    configureServer(server) {
      const handler = createAgentHandler();
      server.httpServer?.on("close", () => handler.stop());
      server.middlewares.use(async (req, res, next) => {
        if (!(await handler.handle(req, res))) next();
      });
    },
  };
}
