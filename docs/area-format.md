# Area File Format

One JSON file per area is the single source of truth. The 3D viewer, the headless geometry checks, annotations, and Unreal export all read it.

## Units and axes

- **Units**: metres (`1` = `1 m`).
- **Axes** (right-handed, Y-up, matching Three.js):
  - `+X` = East
  - `+Y` = Up
  - `+Z` = South (`-Z` = North)
- **Mapping to Unreal Engine** (left-handed, Z-up, centimetres):
  - `UE.X = area.X * 100` (East)
  - `UE.Y = area.Z * 100` (South)
  - `UE.Z = area.Y * 100` (Up)

This mapping preserves orientation without mirroring (`East × Up = South` in right-handed Three.js maps to `East × South = Up` in left-handed Unreal).

## Stable IDs

Every piece, interactive, stop, and route has a unique, readable `id` (for example `tower-bridge`, `drawbridge-lever`, `goal-before-path`). Annotations attach to these IDs, sightlines can aim at them, and Unreal export names actors after them.

## Top-level fields

- `id`, `title`, `brief`: identity and short story pitch.
- `overview`: optional camera framing (`target`, `dist`, `yaw`, `pitch`).
- `pieces`: geometry made from semantic pieces (`wall`, `bridge`, `stairs`, `tower`, `room`, `ladder`, `prop`) and plain `box` pieces.
- `interactives`: levers, plates, lifts and the like (`id`, `label`, `action`, `at`, `kind`, optional `atStop`, `tag`). See [Switches and what they move](#switches-and-what-they-move).
- `routes`: named polylines of feet positions (`main`, `side`). Each is checked from its own starting state:
  - `uses`: ids of the switches the player uses on this walk. The check fails if the walk never comes within reach of one. Without `uses`, a walk uses every switch it passes, except that a main route never uses a secret one.
  - `opened`: ids of doors that are already open when the walk starts, for a return visit or after a reset. Its stops are seen and drawn in that state.
- `stops`: story/sightline beats (`id`, `name`, `text`, `at`, `look`, optional `route`, `kind`, `sees`).
- `lights`: point light positions (`id`, `at`, optional `color`, `range`).
- `views`: optional named camera views for headless screenshot checks. Stops without a view are captured as well.
- `accepted`: answers to design questions that the sketch means to keep, as `{ rule, subject, reason }`. Copy `rule` and `subject` from `check-area`. Failed checks cannot be accepted, and an answer whose question is gone is reported.

## Piece types

- `box`: `{ id, type: "box", bounds: [x0, x1, y0, y1, z0, z1] }`, or `states: { closed, open }` instead of `bounds` for a piece that moves.
- `wall`: axis-aligned vertical wall (`axis: "x" | "z"`, `u`, `y`, `v`) with `openings: [{ u, y, bars? }]`.
- `bridge`: horizontal walkway (`from: [x, z]`, `to: [x, z]`, `y`, `width`, optional `thickness`, `piers: [t...]`, `pierFloor`, `pierSize`). Moving `y` automatically adjusts the deck and every pier underneath it.
- `stairs`: `{ from: [x,y,z], to: [x,y,z], width, riser? }`.
- `tower`: hollow shaft (`at: [x,z]`, `size: [w,d]`, `y`, `wall`, `floors`, `openings`, optional `belfry`).
- `room`: hollow enclosure (`bounds`, `wall`, `openSides`, `floors` with optional `hole: [x0,x1,z0,z1]` for ladders).
- `ladder`: `{ at: [x,z], y: [y0,y1], width, facing }`.
- `prop`: `{ shape: "bell", at: [x,y,z] }`.

## Switches and what they move

A box with `states` moves between its `closed` and `open` bounds. `mechanism` says what it is: `door`, `portcullis`, `drawbridge`, `trapdoor` or `crumbling-floor`. That decides its look, its movement and its Unreal class. Without it, a box that folds down by a quarter turn is a drawbridge and any other a door. `seconds` overrides how long it takes.

An interactive's `kind` says how it is set off:

- `lever`, `trigger`: the player uses it.
- `plate`, `zone`: works by itself when the player steps in, once for each time. `radius` is its reach in metres (0.6 for a plate, 1.5 for a zone). A zone can't be seen.
- `lift`: the platform itself, which rides between `at` and `to`. The player starts it, and a switch can send it.

What a switch does, for every kind but a lift:

- `opens: "gate"`: opens one piece. Enough for most levers.
- `does: [{ target, to }]`: a list of actions, where `to` is `open`, `close` or `toggle`. The target is a box with states or a lift, whose far end counts as open.
- `needs: [{ target, is }]`: nothing happens until each target is `open` or `closed`. Someone already standing on a plate sets it off once that is so.

```json
{
  "id": "hall-plate",
  "label": "Loose slab",
  "action": "The door grinds open and the gate falls behind you.",
  "kind": "plate",
  "at": [18, 0, 0],
  "needs": [{ "target": "bridge", "is": "open" }],
  "does": [{ "target": "hall-door", "to": "open" }, { "target": "gate", "to": "close" }]
}
```

`src/area/fixtures/mechanisms.json` is a corridor with one of each.

## Comparison against the first sketch

- `sketches/sunken-bell.html` data block (`const boxes` through `beats`): **4,948 characters** (anonymous arrays, no piece IDs, no interactives, no named views, 60+ raw boxes).
- `areas/sunken-bell.json`: **~8,300 characters minified** (~35 semantic pieces replacing 60+ raw boxes). The extra ~3.3 KB comes from explicit JSON keys, stable human-readable IDs on every piece/stop/light, interactive definitions (lever, lift, hidden trigger), per-stop sightlines, and named screenshot views—none of which existed in the first sketch's data block.
- **Typical edit ("lower the tower bridge by 2 m")**:
  - Before: edit `y0` and `y1` on the bridge box AND `y1` on its pier box (3 numbers across 2 anonymous arrays).
  - Now: edit `"y": 4` to `"y": 2` on piece `tower-bridge` (1 number in 1 object; the pier shortens automatically).

## Connections and kit choices

Optional `exits` declares horizontal seams in area metres. Each exit has a unique
`id`, `at` at the bottom centre, horizontal unit vector `out: [x,z]` facing out,
positive `width` and `height`, and an optional `note` and `to: "area/exit"`.
`entryExit` selects the preferred seam for alignment. It is independent of the
route origin. An empty list describes a sealed area.

The piece editor can position exits numerically, snap them to unbarred wall
openings and map them to addresses from a BuildYard context snapshot. Save edits
as a new variant. The viewer shows declared apertures and directions. Where an
entry is mapped, it uses that one transform to show the neighboring volumes and
flag mismatches at secondary exits. The snapshot's project, map and capture time
identify the reference. Current game geometry and gameplay checks establish
whether an opening is passable.

Optional `kit` selects a catalog entry. Under `places`, a keyed place may choose
its own `kit`, override surfaces or import explicit slots and pool entries with
`mix`. Set `place` on pieces, lights or interactives to associate them. Unassigned
content uses the area's base style. An ambiguous box can declare `surface`.
The kit catalog summary is optional and contains portable choice metadata.
