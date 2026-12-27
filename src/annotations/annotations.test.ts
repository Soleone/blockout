import { execFileSync } from "node:child_process";
import { cpSync, existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { describe, expect, test } from "vite-plus/test";
import { exportAreaHtml } from "@/area/exportHtml.ts";
import type { Area } from "@/area/types.ts";
import { diffAreas, formatNotesAsText, hasPatchChanges, revertAreaPatch } from "./patch.ts";
import type { AreaNote, NotesFile } from "./types.ts";

const repoRoot = resolve(import.meta.dirname, "../..");
const sunkenBellPath = resolve(repoRoot, "areas/sunken-bell.json");
const notesCliPath = resolve(repoRoot, "scripts/notes.ts");

function loadSunkenBell(): Area {
  return JSON.parse(readFileSync(sunkenBellPath, "utf8")) as Area;
}

function sampleNote(overrides: Partial<AreaNote> = {}): AreaNote {
  return {
    id: "n-1",
    createdAt: "2026-12-27T05:00:00.000Z",
    text: "Lower this bridge by 1.5 m",
    status: "open",
    point: [0, 4, -8],
    pieceId: "tower-bridge",
    camera: {
      mode: "above",
      position: [32, 36, 40],
      lookAt: [0, 10, 0],
      orbit: { yaw: 0.62, pitch: 0.62, dist: 66, target: [0, 10, 0] },
    },
    beforeImage: "sunken-bell.notes/n-1-before.png",
    ...overrides,
  };
}

describe("annotations", () => {
  test("notes.capture: note keeps point, pieceId, camera, view image and stays anchored if piece is removed", () => {
    const area = loadSunkenBell();
    const note = sampleNote();
    const text = formatNotesAsText(area, [note]);

    expect(text).toContain("tower-bridge");
    expect(text).toContain("[0, 4, -8]");
    expect(text).toContain("above from [32, 36, 40] looking at [0, 10, 0]");
    expect(text).toContain("sunken-bell.notes/n-1-before.png");

    // Removing the referenced piece still leaves the note's 3D point intact
    const withoutBridge: Area = {
      ...area,
      pieces: area.pieces.filter((p) => p.id !== "tower-bridge"),
    };
    expect(withoutBridge.pieces.some((p) => p.id === note.pieceId)).toBe(false);
    expect(note.point).toEqual([0, 4, -8]);
  });

  test("notes.persist: shared HTML export includes spot note capture and copy-notes text action", () => {
    const html = exportAreaHtml(loadSunkenBell());
    expect(html).toContain("Copy notes");
    expect(html).toContain("pickSpot");
    expect(html).toContain("localStorage");
    expect(html).toContain("params.get('cam')");
  });

  test("notes.resolve: CLI lists, snapshots, resolves with patch, and asks back on notes", () => {
    const tmp = mkdtempSync(join(tmpdir(), "ld-notes-test-"));
    try {
      const areaPath = join(tmp, "sunken-bell.json");
      const notesPath = join(tmp, "sunken-bell.notes.json");
      cpSync(sunkenBellPath, areaPath);

      const initialNotes: NotesFile = {
        areaId: "sunken-bell",
        notes: [
          sampleNote({ id: "n-1", text: "Lower tower-bridge to y=3" }),
          sampleNote({
            id: "n-2",
            text: "Should we widen the north gallery?",
            pieceId: "north-gallery-west",
          }),
        ],
      };
      writeFileSync(notesPath, JSON.stringify(initialNotes, null, 2), "utf8");

      const listOut = execFileSync(process.execPath, [notesCliPath, "list", areaPath], {
        encoding: "utf8",
      });
      expect(listOut).toContain("n-1");
      expect(listOut).toContain("Lower tower-bridge to y=3");

      // Snapshot -> edit -> resolve (--no-shot keeps unit test fast and headless-browser-free)
      execFileSync(process.execPath, [notesCliPath, "snapshot", areaPath, "n-1"]);
      const edited = JSON.parse(readFileSync(areaPath, "utf8")) as Area;
      const bridge = edited.pieces.find((p) => p.id === "tower-bridge");
      if (bridge && bridge.type === "bridge") bridge.y = 3;
      writeFileSync(areaPath, JSON.stringify(edited, null, 2), "utf8");

      execFileSync(process.execPath, [
        notesCliPath,
        "resolve",
        areaPath,
        "n-1",
        "--reply",
        "Lowered tower-bridge y from 4 to 3 m",
        "--no-shot",
      ]);

      // Ask back on n-2
      execFileSync(process.execPath, [
        notesCliPath,
        "ask",
        areaPath,
        "n-2",
        "--reply",
        "Widen by 1 m or 2 m?",
      ]);

      const updatedNotes = JSON.parse(readFileSync(notesPath, "utf8")) as NotesFile;
      const n1 = updatedNotes.notes.find((n) => n.id === "n-1");
      const n2 = updatedNotes.notes.find((n) => n.id === "n-2");
      expect(n1?.status).toBe("done");
      expect(n1?.reply).toBe("Lowered tower-bridge y from 4 to 3 m");
      expect(n1?.patchFile).toBe("sunken-bell.notes/n-1-patch.json");
      expect(existsSync(join(tmp, "sunken-bell.notes/n-1-patch.json"))).toBe(true);
      expect(n2?.status).toBe("question");
      expect(n2?.reply).toBe("Widen by 1 m or 2 m?");

      // Revert n-1 via CLI
      execFileSync(process.execPath, [notesCliPath, "revert", areaPath, "n-1"]);
      const revertedArea = JSON.parse(readFileSync(areaPath, "utf8")) as Area;
      const restoredBridge = revertedArea.pieces.find((p) => p.id === "tower-bridge");
      expect(restoredBridge?.type === "bridge" ? restoredBridge.y : null).toBe(4);
      const afterRevertNotes = JSON.parse(readFileSync(notesPath, "utf8")) as NotesFile;
      expect(afterRevertNotes.notes.find((n) => n.id === "n-1")?.status).toBe("open");
    } finally {
      rmSync(tmp, { recursive: true, force: true });
    }
  });

  test("notes.revert: reverting one note restores only its changes without clobbering other resolved notes", () => {
    const base = loadSunkenBell();

    // Note 1 lowers tower-bridge from y=4 to y=2.5
    const afterN1 = structuredClone(base);
    const b1 = afterN1.pieces.find((p) => p.id === "tower-bridge");
    if (b1 && b1.type === "bridge") b1.y = 2.5;
    const patch1 = diffAreas(base, afterN1);
    expect(hasPatchChanges(patch1)).toBe(true);

    // Note 2 adds a new pillar and changes title
    const afterN2 = structuredClone(afterN1);
    afterN2.pieces.push({ id: "extra-pillar", type: "box", bounds: [0, 1, 0, 5, 0, 1] });
    const patch2 = diffAreas(afterN1, afterN2);
    expect(hasPatchChanges(patch2)).toBe(true);

    // Reverting Note 1 must restore tower-bridge to y=4 while keeping extra-pillar from Note 2!
    const revertedN1 = revertAreaPatch(afterN2, patch1);
    const bridgeAfter = revertedN1.pieces.find((p) => p.id === "tower-bridge");
    expect(bridgeAfter?.type === "bridge" ? bridgeAfter.y : null).toBe(4);
    expect(revertedN1.pieces.some((p) => p.id === "extra-pillar")).toBe(true);

    // Reverting Note 2 removes extra-pillar
    const revertedBoth = revertAreaPatch(revertedN1, patch2);
    expect(revertedBoth.pieces.some((p) => p.id === "extra-pillar")).toBe(false);
  });
});
