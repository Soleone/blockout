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
import type { Area } from "../area/types.ts";
import { type HistoryKind, historyStore } from "../history/store.ts";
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

export function createAnnotationsHandler(areasDir = resolveAppPaths().areasDir) {
  const history = historyStore(areasDir);

  return async (req: IncomingMessage, res: ServerResponse): Promise<boolean> => {
    const url = new URL(req.url ?? "/", "http://localhost");
    const pathname = url.pathname;
    if (!pathname.startsWith("/api/")) return false;

    try {
      // GET /api/areas
      if (pathname === "/api/areas" && req.method === "GET") {
        if (!existsSync(areasDir)) {
          sendJson(res, 200, []);
          return true;
        }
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
        sendJson(res, 200, areas);
        return true;
      }

      // GET or PUT /api/area/:id
      const areaMatch = /^\/api\/area\/([^/]+)$/.exec(pathname);
      if (areaMatch && (req.method === "GET" || req.method === "PUT")) {
        const id = decodeURIComponent(areaMatch[1]);
        if (!isSafe(id)) {
          sendJson(res, 400, { error: "Invalid area id" });
          return true;
        }
        const filePath = join(areasDir, `${id}.json`);
        if (req.method === "GET") {
          if (!existsSync(filePath)) {
            sendJson(res, 404, { error: "Area not found" });
            return true;
          }
          res.writeHead(200, { "content-type": "application/json; charset=utf-8" });
          res.end(readFileSync(filePath, "utf8"));
          return true;
        }
        const raw = await readBody(req);
        const parsed = JSON.parse(raw) as Area;
        if (!parsed || typeof parsed !== "object" || !Array.isArray(parsed.pieces)) {
          sendJson(res, 400, { error: "Invalid area payload" });
          return true;
        }
        if (existsSync(filePath)) {
          const before = JSON.parse(readFileSync(filePath, "utf8")) as Area;
          history.record({
            kind: "area",
            targetId: id,
            author: url.searchParams.get("author") ?? undefined,
            summary: url.searchParams.get("summary") ?? "Edited level",
            before,
          });
        }
        mkdirSync(areasDir, { recursive: true });
        writeAtomic(filePath, `${JSON.stringify({ ...parsed, id }, null, 2)}\n`);
        sendJson(res, 200, { ok: true, canUndo: history.canUndo("area", id) });
        return true;
      }

      // GET or PUT /api/notes/:id
      const notesMatch = /^\/api\/notes\/([^/]+)$/.exec(pathname);
      if (notesMatch) {
        const id = decodeURIComponent(notesMatch[1]);
        if (!isSafe(id)) {
          sendJson(res, 400, { error: "Invalid area id" });
          return true;
        }
        const notesPath = join(areasDir, `${id}.notes.json`);

        if (req.method === "GET") {
          if (!existsSync(notesPath)) {
            sendJson(res, 200, { areaId: id, notes: [] } satisfies NotesFile);
            return true;
          }
          res.writeHead(200, { "content-type": "application/json; charset=utf-8" });
          res.end(readFileSync(notesPath, "utf8"));
          return true;
        }

        if (req.method === "PUT") {
          const raw = await readBody(req);
          const parsed = JSON.parse(raw) as NotesFile;
          if (!parsed || !Array.isArray(parsed.notes)) {
            sendJson(res, 400, { error: "Invalid notes payload" });
            return true;
          }
          const before: NotesFile = existsSync(notesPath)
            ? (JSON.parse(readFileSync(notesPath, "utf8")) as NotesFile)
            : { areaId: id, notes: [] };
          history.record({
            kind: "notes",
            targetId: id,
            author: url.searchParams.get("author") ?? undefined,
            summary: url.searchParams.get("summary") ?? "Updated notes",
            before,
          });
          mkdirSync(areasDir, { recursive: true });
          writeAtomic(notesPath, `${JSON.stringify(parsed, null, 2)}\n`);
          sendJson(res, 200, { ok: true, canUndo: history.canUndo("notes", id) });
          return true;
        }
      }

      // GET /api/history/:kind/:id and POST /api/history/:kind/:id/undo
      const historyMatch = /^\/api\/history\/(area|notes)\/([^/]+)(\/undo)?$/.exec(pathname);
      if (historyMatch) {
        const kind = historyMatch[1] as HistoryKind;
        const id = decodeURIComponent(historyMatch[2]);
        const isUndo = Boolean(historyMatch[3]);
        if (!isSafe(id)) {
          sendJson(res, 400, { error: "Invalid target id" });
          return true;
        }
        if (!isUndo && req.method === "GET") {
          sendJson(res, 200, { entries: history.list(kind, id) });
          return true;
        }
        if (isUndo && req.method === "POST") {
          if (!history.canUndo(kind, id)) {
            sendJson(res, 404, { error: "Nothing to undo" });
            return true;
          }
          const { entry, remaining } = history.pop(kind, id);
          const targetPath = join(areasDir, kind === "area" ? `${id}.json` : `${id}.notes.json`);
          mkdirSync(areasDir, { recursive: true });
          writeAtomic(targetPath, `${JSON.stringify(entry.before, null, 2)}\n`);
          sendJson(res, 200, { restored: entry.before, entry, remaining });
          return true;
        }
      }

      // POST /api/notes/:id/image/:filename
      const imageMatch = /^\/api\/notes\/([^/]+)\/image\/([^/]+)$/.exec(pathname);
      if (imageMatch && req.method === "POST") {
        const id = decodeURIComponent(imageMatch[1]);
        const filename = decodeURIComponent(imageMatch[2]);
        if (!isSafe(id) || !isSafe(filename)) {
          sendJson(res, 400, { error: "Invalid path segment" });
          return true;
        }
        const raw = await readBody(req);
        const { dataUrl } = JSON.parse(raw) as { dataUrl?: string };
        if (!dataUrl || !dataUrl.startsWith("data:image/png;base64,")) {
          sendJson(res, 400, { error: "Expected PNG data URL" });
          return true;
        }
        const base64 = dataUrl.slice("data:image/png;base64,".length);
        const assetDir = join(areasDir, `${id}.notes`);
        mkdirSync(assetDir, { recursive: true });
        writeAtomic(join(assetDir, filename), Buffer.from(base64, "base64"));
        sendJson(res, 200, { path: `${id}.notes/${filename}` });
        return true;
      }

      // GET /api/notes/:id/asset/:filename
      const assetMatch = /^\/api\/notes\/([^/]+)\/asset\/([^/]+)$/.exec(pathname);
      if (assetMatch && req.method === "GET") {
        const id = decodeURIComponent(assetMatch[1]);
        const filename = decodeURIComponent(assetMatch[2]);
        if (!isSafe(id) || !isSafe(filename)) {
          sendJson(res, 400, { error: "Invalid path segment" });
          return true;
        }
        const filePath = join(areasDir, `${id}.notes`, filename);
        if (!existsSync(filePath)) {
          sendJson(res, 404, { error: "Asset not found" });
          return true;
        }
        const contentType = filename.endsWith(".png")
          ? "image/png"
          : "application/json; charset=utf-8";
        res.writeHead(200, {
          "content-type": contentType,
          "cache-control": "no-store",
        });
        res.end(readFileSync(filePath));
        return true;
      }

      // POST /api/notes/:id/revert/:noteId
      const revertMatch = /^\/api\/notes\/([^/]+)\/revert\/([^/]+)$/.exec(pathname);
      if (revertMatch && req.method === "POST") {
        const id = decodeURIComponent(revertMatch[1]);
        const noteId = decodeURIComponent(revertMatch[2]);
        if (!isSafe(id) || !isSafe(noteId)) {
          sendJson(res, 400, { error: "Invalid path segment" });
          return true;
        }
        const areaPath = join(areasDir, `${id}.json`);
        const notesPath = join(areasDir, `${id}.notes.json`);
        if (!existsSync(areaPath) || !existsSync(notesPath)) {
          sendJson(res, 404, { error: "Area or notes file not found" });
          return true;
        }

        const area = JSON.parse(readFileSync(areaPath, "utf8")) as Area;
        const notesFile = JSON.parse(readFileSync(notesPath, "utf8")) as NotesFile;
        const note = notesFile.notes.find((n) => n.id === noteId);
        if (!note || !note.patchFile) {
          sendJson(res, 404, { error: "No revert patch found for this note" });
          return true;
        }

        const patchPath = join(areasDir, `${id}.notes`, basename(note.patchFile));
        if (!existsSync(patchPath)) {
          sendJson(res, 404, { error: "Patch file missing on disk" });
          return true;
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
        sendJson(res, 200, { area: revertedArea, notesFile });
        return true;
      }

      return false;
    } catch (err) {
      sendJson(res, 500, {
        error: err instanceof Error ? err.message : "Annotations API error",
      });
      return true;
    }
  };
}
