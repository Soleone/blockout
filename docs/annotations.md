# Annotations (Notes on Spots)

Notes let the director click or tap any spot in the 3D viewer (from above or while walking) and leave a short instruction for an agent. Dragging still orbits or looks around; only a short click/tap on geometry opens the note bar.

## Files beside the area

For an area at `areas/<id>.json`:

- `areas/<id>.notes.json`: compact JSON with `{ areaId, notes }` (no base64 blobs, so reading it costs very few tokens).
- `areas/<id>.notes/<noteId>-before.png`: the view captured when the director left the note.
- `areas/<id>.notes/<noteId>-after.png`: the same camera view rendered after the agent's edit.
- `areas/<id>.notes/<noteId>-patch.json`: per-note diff of changed pieces/stops/routes/interactives/lights, used by **Put it back** to revert one note without clobbering others.

Each note keeps: `id`, `createdAt`, `text`, `status` (`open` | `done` | `question`), `point` (`[x, y, z]`), optional `pieceId`, `camera` (`mode`, `position`, `lookAt`, plus `orbit` or `walk`), and optional `beforeImage`, `afterImage`, `reply`, `patchFile`. Because the pin is positioned from `point`, it still shows at the right spot even if `pieceId` is later renamed or removed.

## Agent workflow: working notes off

1. List open notes:
   ```bash
   pnpm notes list areas/<id>.json
   ```
   Read `beforeImage` only if the text, `pieceId`, and `point` are not enough to understand the request.
2. For each open note:
   - If the request is unclear or needs a director decision, ask back in the note:
     ```bash
     pnpm notes ask areas/<id>.json <noteId> --reply "Short question?"
     ```
   - Otherwise, snapshot the area before editing so **Put it back** works cleanly per note:
     ```bash
     pnpm notes snapshot areas/<id>.json <noteId>
     ```
   - Edit `areas/<id>.json` to address the note.
   - Run the geometry checks (fast, no browser):
     ```bash
     pnpm check-area areas/<id>.json --no-shots
     ```
     Fix any broken sightline, step, gap, headroom, or obstruction before finishing.
   - Mark the note done with a one-line summary (this writes the per-note patch and renders the after-view PNG from the note's exact camera):
     ```bash
     pnpm notes resolve areas/<id>.json <noteId> --reply "Lowered tower-bridge y from 4 to 2.5 m"
     ```
     Pass `--no-shot` only if no headless browser is available.
3. In the browser app, click **Reload** in the Notes panel to see the updated geometry, before/after pictures, replies, and **Put it back** buttons.

## Shared standalone HTML pages

Exported single-file HTML sketches (`Export HTML` or `pnpm check-area ... --export-html`) have no local server and cannot write files directly to disk (and iOS Safari does not support the File System Access API). On a shared page:

- Clicking or tapping a spot still drops a note with `pieceId`, `point`, and `camera`, stored in `localStorage` for that area.
- **Copy notes** copies all notes as compact plain text ready to paste to an agent.
