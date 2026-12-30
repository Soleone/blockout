# Blockout

A tool for designing game levels with agents. It starts with a storyboard: what the player does, where they go and how it feels. Then agents draft an area in one small JSON file, you review it as an interactive 3D sketch, and once approved it goes into Unreal Engine. Not tied to one game.

## Work on the story

```sh
pnpm install
pnpm dev
```

The **Story** page shows a storyboard's drafts side by side. Open one to see its moments, and open a moment to see it step by step. The **Agent** button opens a chat that sees what you have open: tell it an idea, ask for three drafts, or have it work out a moment. It keeps your ideas and open questions in the notes, and **Undo** takes back its changes one by one.

It uses the sign-in of Claude Code or Pi on this computer. It can change storyboards and read levels and their open spot notes. Ask it to “sketch this moment in 3D” or “show a revision based on my notes”. Compare the temporary sketches, choose a destination and click **Keep sketch** to save a new level or variant. The agent cannot overwrite a level or lock a choice. Reloading drops unsaved previews. To link a saved sketch, open the storyboard beat and choose its variant under **Link a 3D sketch**. Click **Open 3D level** to return to that exact draft. Storyboard Undo reverses a link change.

## Where data is stored

User data stays outside the repo so the tool stays clean and shareable:

- **Config:** `~/.config/blockout/config.json` (respects `XDG_CONFIG_HOME`, or override with `BLOCKOUT_CONFIG`). Supports `{ "dataDir": "/path/to/designs" }`.
- **User data:** `~/.local/share/blockout` (respects `XDG_DATA_HOME`, `config.json`'s `dataDir`, or override with `BLOCKOUT_DATA`). Holds `games.json`, `storyboards/`, `areas/`, and `agent/`.

On first run, if `games.json` does not exist yet in the data folder, the app seeds a generic **Sandbox** game with **The Sunken Bell** and **The Last Beacon**. In an existing workspace, use **Levels → New level → Start from** to copy either example without changing existing designs.

## Open an area in the viewer

```sh
pnpm install
pnpm dev
```

Open a sketch from **Levels**. Use **Open JSON** to load any other area JSON file, **From above / Walk it / Light / Secrets** to inspect it, **Walk freely** to walk it with the player's size and jump, **T** for themes, and **Export HTML** to save a standalone single-file page you can share.

Choose **Edit pieces** on a saved variant. Try **North up**, select a piece in the scene or list and use the step buttons to move or resize it. To add geometry, choose a platform, wall, staircase or pillar and click a surface. For stairs, click the starting surface, choose **Fit to landing**, then click the destination platform. The steps meet its nearest edge and top height. Stairs and bridges turn around their start. Use **Show original** to compare, or Ctrl/Cmd+Z to undo and Shift+Ctrl/Cmd+Z to redo. Routes and stops stay fixed. Review the live checks and **Save as new variant** to keep the result. Reopening the editor in the same tab restores unsaved geometry as one undoable change if the source is unchanged and session storage is available.

## Check an area and save views (for agents)

Run geometry checks (sightlines, route pacing, step height, jump gaps, headroom, route obstructions) and render named views with headless Edge (offline, no GPU turn needed):

```sh
pnpm check-area areas/sunken-bell.json --out /tmp/sunken-bell-shots
```

Optional flags:

- `--export-html <file.html>` saves a shareable single-file HTML sketch. **Walk freely** in it walks the level with the player's size and jump.
- `--player '{"height":1.92,"walkSpeed":6,"maxStep":0.45,"maxJumpDist":5}'` overrides default player measurements.
- `--no-shots` runs only the headless checks (takes < 1 s).

## Docs

- [Area file format](docs/area-format.md): pieces, IDs, axes, and Unreal coordinate mapping
- [Notes](docs/notes.md): goals, decisions, ideas and open questions
- [Design rules](docs/design-rules.md): what makes a level good, with sources
- [Spec](spec/README.md): behavior rules verified by `vp test` and `kit check`

## Review a route

Open **Design review** below the geometry checks to record evidence and export a review. Run `pnpm review-game <game-id> --compile --supplydrop` to compile all saved variants offline, review them with the linked BuildYard measurements and check the local Supplydrop project. See the [QA pilot](docs/review.md) for how to compare results and refine the rules.

Click a numbered pin or stop to see its framing at eye height. **Play tour** follows the main route, pausing briefly at each stop. Click the scene to pause and leave a spot note. Select a side-route stop separately. Scrub the elevation profile to move along the main route. Vertical marks are stops, and the shaded stretch is the longest walk between them, including the approach and exit. Walking time excludes lifts and ladders. Click a sightline in the checks to look at its target, or click a failed traversal check to center the overview there.

In Compare, choosing a stop visits the same stop ID in each draft. A draft without that ID keeps its previous position and says so. Select an open note to compare all drafts from the recorded camera. When revising, the agent can change individual pieces by ID and compare the result against the saved source.

A game's optional `player` in `games.json` overrides the default measurements in metres and seconds. Use `height`, `eyeHeight`, `radius`, `walkSpeed`, `maxStep`, `maxJumpDist`, `maxJumpHeight` and `maxWalkBetweenStopsSec`. The older `maxJump` field is treated as horizontal distance unless `maxJumpDist` is present.

Use **Design review** to inspect detours and trace when landmarks disappear and return. In **Compare**, select a baseline to see new failures, fixes and lost coverage. The [review guide](docs/review.md) explains the measurements and how to compare revisions from the CLI.
