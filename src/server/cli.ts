import { parseArgs } from "node:util";
import { registerFactoryProvider } from "./factoryBlueprints.ts";
import { startServer } from "./index.ts";

const help = `Usage:
  blockout serve [--port 4318] [--host 127.0.0.1]
`;

const { values, positionals } = parseArgs({
  args: process.argv.slice(2),
  allowPositionals: true,
  options: {
    help: { type: "boolean", short: "h" },
    port: { type: "string" },
    host: { type: "string" },
  },
});

if (values.help || positionals.length === 0) {
  console.log(help.trim());
  process.exit(0);
}

const command = positionals[0];
if (command !== "serve") {
  console.error(`Unknown command: ${command}\n\n${help.trim()}`);
  process.exit(1);
}

const desktop = process.env.BLOCKOUT_DESKTOP === "1";
const port = values.port !== undefined ? Number(values.port) : desktop ? 0 : 4318;
if (!Number.isInteger(port) || port < 0 || port > 65535) {
  console.error(`Invalid port: ${values.port}`);
  process.exit(1);
}

const running = await startServer({
  host: values.host ?? "127.0.0.1",
  port,
  desktop,
  onCheckForUpdates: desktop
    ? () => console.log(JSON.stringify({ checkForUpdates: true }))
    : undefined,
});

registerFactoryProvider(running.url);

if (desktop) {
  console.log(JSON.stringify({ url: running.url }));
} else {
  console.error(`Blockout listening at ${running.url}`);
}

let stopping = false;
const stop = () => {
  if (stopping) return;
  stopping = true;
  void running.close().finally(() => process.exit(0));
};

for (const signal of ["SIGINT", "SIGTERM"] as const) {
  process.once(signal, stop);
}

// The desktop parent closes its pipe even if Windows cannot deliver a signal.
if (desktop) {
  process.stdin.on("end", stop).on("close", stop).on("error", stop).resume();
}
