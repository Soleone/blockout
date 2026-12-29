import { existsSync, readFileSync, statSync } from "node:fs";
import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";
import { extname, join, relative, resolve } from "node:path";
import { createAgentHandler } from "../agent/handler.ts";
import { createAnnotationsHandler } from "../annotations/handler.ts";
import { type AppPaths, resolveAppPaths } from "../workspace/paths.ts";
import { createFactoryBlueprintsHandler } from "./factoryBlueprints.ts";

const defaultRoot = resolve(import.meta.dirname, "../..");

const MIME_TYPES: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".mjs": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".webp": "image/webp",
  ".ico": "image/x-icon",
  ".woff": "font/woff",
  ".woff2": "font/woff2",
  ".txt": "text/plain; charset=utf-8",
};

function resolveStaticFile(distDir: string, pathname: string): string | null {
  let decoded: string;
  try {
    decoded = decodeURIComponent(pathname);
  } catch {
    return null;
  }
  const relPath = decoded.replace(/^\/+/, "");
  const candidate = resolve(distDir, relPath);
  const rel = relative(distDir, candidate);
  if (rel.startsWith("..") || rel.includes("\0")) return null;
  if (existsSync(candidate) && statSync(candidate).isFile()) return candidate;
  return null;
}

function serveStatic(distDir: string, req: IncomingMessage, res: ServerResponse): void {
  if (req.method !== "GET" && req.method !== "HEAD") {
    res.writeHead(405, { "content-type": "text/plain; charset=utf-8" });
    res.end("Method Not Allowed");
    return;
  }

  const url = new URL(req.url ?? "/", "http://localhost");
  if (url.pathname.startsWith("/api/")) {
    res.writeHead(404, { "content-type": "application/json; charset=utf-8" });
    res.end(JSON.stringify({ error: "Not found" }));
    return;
  }

  const direct = resolveStaticFile(distDir, url.pathname);
  const indexHtml = join(distDir, "index.html");
  const target = direct ?? (existsSync(indexHtml) ? indexHtml : null);
  if (!target) {
    res.writeHead(404, { "content-type": "text/plain; charset=utf-8" });
    res.end("Not found");
    return;
  }

  const ext = extname(target).toLowerCase();
  const contentType = MIME_TYPES[ext] ?? "application/octet-stream";
  const cacheControl =
    direct && url.pathname.startsWith("/assets/")
      ? "public, max-age=31536000, immutable"
      : "no-cache";
  const body = readFileSync(target);
  res.writeHead(200, {
    "content-type": contentType,
    "content-length": body.byteLength,
    "cache-control": cacheControl,
  });
  res.end(req.method === "HEAD" ? undefined : body);
}

export interface ServerOptions {
  host?: string;
  port?: number;
  distDir?: string;
  paths?: AppPaths;
  repoRoot?: string;
  desktop?: boolean;
  onCheckForUpdates?: () => void;
}

export interface RunningServer {
  server: Server;
  url: string;
  close: () => Promise<void>;
}

export async function startServer(options: ServerOptions = {}): Promise<RunningServer> {
  const repoRoot = options.repoRoot ?? defaultRoot;
  const distDir = options.distDir ?? join(repoRoot, "dist");
  const paths = options.paths ?? resolveAppPaths();
  const host = options.host ?? "127.0.0.1";
  const port = options.port ?? 0;

  const annotations = createAnnotationsHandler(paths.areasDir);
  const factoryBlueprints = createFactoryBlueprintsHandler(paths, repoRoot);
  const agent = createAgentHandler({
    paths,
    repoRoot,
    desktop: options.desktop,
    onCheckForUpdates: options.onCheckForUpdates,
  });

  const server = createServer(async (req, res) => {
    try {
      if (await factoryBlueprints(req, res)) return;
      if (await annotations(req, res)) return;
      if (await agent.handle(req, res)) return;
      serveStatic(distDir, req, res);
    } catch (error) {
      if (!res.headersSent) {
        res.writeHead(500, { "content-type": "application/json; charset=utf-8" });
        res.end(JSON.stringify({ error: (error as Error).message }));
      }
    }
  });

  await new Promise<void>((resolveReady, rejectReady) => {
    server.once("error", rejectReady);
    server.listen(port, host, () => {
      server.off("error", rejectReady);
      resolveReady();
    });
  });

  const addr = server.address() as AddressInfo;
  const url = `http://${host}:${addr.port}`;

  let closed = false;
  const close = () => {
    if (closed) return Promise.resolve();
    closed = true;
    agent.stop();
    return new Promise<void>((resolveClose) => {
      server.close(() => resolveClose());
      server.closeAllConnections();
    });
  };

  return { server, url, close };
}
