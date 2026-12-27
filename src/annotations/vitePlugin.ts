import {
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  renameSync,
  writeFileSync,
} from "node:fs";
import type { IncomingMessage, ServerResponse } from "node:http";
import { basename, join } from "node:path";
import type { Plugin } from "vite-plus";
import type { Area } from "../area/types.ts";
import { resolveAppPaths } from "../workspace/paths.ts";
import { revertAreaPatch } from "./patch.ts";
import type { AreaPatch, NotesFile } from "./types.ts";

const SAFE_SEGMENT = /^[a-zA-Z0-9._-]+$/;

function isSafe(segment: string): boolean {
  return SAFE_SEGMENT.test(segment) && !segment.includes("..");
}

function writeAtomic(filePath: string, content: string | Buffer): void {
  const tmp = `${filePath}.tmp-${process.pid}-${Date.now()}`;
  writeFileSync(tmp, content);
  renameSync(tmp, filePath);
}

function readBody(req: IncomingMessage): Promise<string> {
  return new Promise((res, rej) => {
    const chunks: Buffer[] = [];
    req.on("data", (chunk: Buffer) => chunks.push(chunk));
    req.on("end", () => res(Buffer.concat(chunks).toString("utf8")));
    req.on("error", rej);
  });
}

function sendJson(res: ServerResponse, status: number, body: unknown): void {
  res.writeHead(status, { "content-type": "application/json; charset=utf-8" });
  res.end(JSON.stringify(body));
}

export function annotationsPlugin(areasDir = resolveAppPaths().areasDir): Plugin {
  return {
    name: "level-design-annotations",
    configureServer(server) {
      server.middlewares.use(async (req, res, next) => {
        const url = new URL(req.url ?? "/", "http://localhost");
        const pathname = url.pathname;
        if (!pathname.startsWith("/api/")) {
          next();
          return;
        }

        try {
          // GET /api/areas
          if (pathname === "/api/areas" && req.method === "GET") {
            if (!existsSync(areasDir)) return sendJson(res, 200, []);
            const areas = readdirSync(areasDir)
              .filter((f) => f.endsWith(".json") && !f.endsWith(".notes.json"))
              .sort()
              .flatMap((file) => {
                try {
                  const parsed = JSON.parse(readFileSync(join(areasDir, file), "utf8")) as Area;
                  if (!parsed?.id || !parsed?.title) return [];
                  return [{ id: parsed.id, title: parsed.title, brief: parsed.brief ?? "" }];
                } catch {
                  return [];
                }
              });
            return sendJson(res, 200, areas);
          }

          // GET /api/area/:id
          const areaMatch = /^\/api\/area\/([^/]+)$/.exec(pathname);
          if (areaMatch && req.method === "GET") {
            const id = decodeURIComponent(areaMatch[1]);
            if (!isSafe(id)) return sendJson(res, 400, { error: "Invalid area id" });
            const filePath = join(areasDir, `${id}.json`);
            if (!existsSync(filePath)) return sendJson(res, 404, { error: "Area not found" });
            res.writeHead(200, { "content-type": "application/json; charset=utf-8" });
            res.end(readFileSync(filePath, "utf8"));
            return;
          }

          // GET or PUT /api/notes/:id
          const notesMatch = /^\/api\/notes\/([^/]+)$/.exec(pathname);
          if (notesMatch) {
            const id = decodeURIComponent(notesMatch[1]);
            if (!isSafe(id)) return sendJson(res, 400, { error: "Invalid area id" });
            const notesPath = join(areasDir, `${id}.notes.json`);

            if (req.method === "GET") {
              if (!existsSync(notesPath)) {
                return sendJson(res, 200, { areaId: id, notes: [] } satisfies NotesFile);
              }
              res.writeHead(200, { "content-type": "application/json; charset=utf-8" });
              res.end(readFileSync(notesPath, "utf8"));
              return;
            }

            if (req.method === "PUT") {
              const raw = await readBody(req);
              const parsed = JSON.parse(raw) as NotesFile;
              if (!parsed || !Array.isArray(parsed.notes)) {
                return sendJson(res, 400, { error: "Invalid notes payload" });
              }
              mkdirSync(areasDir, { recursive: true });
              writeAtomic(notesPath, `${JSON.stringify(parsed, null, 2)}\n`);
              return sendJson(res, 200, { ok: true });
            }
          }

          // POST /api/notes/:id/image/:filename
          const imageMatch = /^\/api\/notes\/([^/]+)\/image\/([^/]+)$/.exec(pathname);
          if (imageMatch && req.method === "POST") {
            const id = decodeURIComponent(imageMatch[1]);
            const filename = decodeURIComponent(imageMatch[2]);
            if (!isSafe(id) || !isSafe(filename)) {
              return sendJson(res, 400, { error: "Invalid path segment" });
            }
            const raw = await readBody(req);
            const { dataUrl } = JSON.parse(raw) as { dataUrl?: string };
            if (!dataUrl || !dataUrl.startsWith("data:image/png;base64,")) {
              return sendJson(res, 400, { error: "Expected PNG data URL" });
            }
            const base64 = dataUrl.slice("data:image/png;base64,".length);
            const assetDir = join(areasDir, `${id}.notes`);
            mkdirSync(assetDir, { recursive: true });
            writeAtomic(join(assetDir, filename), Buffer.from(base64, "base64"));
            return sendJson(res, 200, { path: `${id}.notes/${filename}` });
          }

          // GET /api/notes/:id/asset/:filename
          const assetMatch = /^\/api\/notes\/([^/]+)\/asset\/([^/]+)$/.exec(pathname);
          if (assetMatch && req.method === "GET") {
            const id = decodeURIComponent(assetMatch[1]);
            const filename = decodeURIComponent(assetMatch[2]);
            if (!isSafe(id) || !isSafe(filename)) {
              return sendJson(res, 400, { error: "Invalid path segment" });
            }
            const filePath = join(areasDir, `${id}.notes`, filename);
            if (!existsSync(filePath)) return sendJson(res, 404, { error: "Asset not found" });
            const contentType = filename.endsWith(".png")
              ? "image/png"
              : "application/json; charset=utf-8";
            res.writeHead(200, {
              "content-type": contentType,
              "cache-control": "no-store",
            });
            res.end(readFileSync(filePath));
            return;
          }

          // POST /api/notes/:id/revert/:noteId
          const revertMatch = /^\/api\/notes\/([^/]+)\/revert\/([^/]+)$/.exec(pathname);
          if (revertMatch && req.method === "POST") {
            const id = decodeURIComponent(revertMatch[1]);
            const noteId = decodeURIComponent(revertMatch[2]);
            if (!isSafe(id) || !isSafe(noteId)) {
              return sendJson(res, 400, { error: "Invalid path segment" });
            }
            const areaPath = join(areasDir, `${id}.json`);
            const notesPath = join(areasDir, `${id}.notes.json`);
            if (!existsSync(areaPath) || !existsSync(notesPath)) {
              return sendJson(res, 404, { error: "Area or notes file not found" });
            }

            const area = JSON.parse(readFileSync(areaPath, "utf8")) as Area;
            const notesFile = JSON.parse(readFileSync(notesPath, "utf8")) as NotesFile;
            const note = notesFile.notes.find((n) => n.id === noteId);
            if (!note || !note.patchFile) {
              return sendJson(res, 404, { error: "No revert patch found for this note" });
            }

            const patchPath = join(areasDir, `${id}.notes`, basename(note.patchFile));
            if (!existsSync(patchPath)) {
              return sendJson(res, 404, { error: "Patch file missing on disk" });
            }
            const patch = JSON.parse(readFileSync(patchPath, "utf8")) as AreaPatch;
            const revertedArea = revertAreaPatch(area, patch);

            note.status = "open";
            delete note.reply;
            delete note.resolvedAt;
            delete note.afterImage;
            delete note.patchFile;

            writeAtomic(areaPath, `${JSON.stringify(revertedArea, null, 2)}\n`);
            writeAtomic(notesPath, `${JSON.stringify(notesFile, null, 2)}\n`);
            return sendJson(res, 200, { area: revertedArea, notesFile });
          }

          next();
        } catch (err) {
          sendJson(res, 500, {
            error: err instanceof Error ? err.message : "Annotations API error",
          });
        }
      });
    },
  };
}
