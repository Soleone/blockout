# Designing an Area

Instructions for an agent turning a short brief into a checked, visually reviewed area JSON file.

Read [design-rules.md](design-rules.md) and [area-format.md](area-format.md) first. Use [areas/sunken-bell.json](../areas/sunken-bell.json) as a working reference. Never hardcode rules or measurements from one specific game. Use `--game <game-id>` for a linked workspace or `--player <json>` for standalone measurements.

## 1. Story first (before any coordinates)

Write 3 to 5 plain sentences before placing a single box:

- What this place was built for, and what happened to it.
- Why it is broken, flooded, sealed or repurposed today.
- What the player wants here, and what feeling the space should evoke.

Story comes first because it explains the geometry: why a bridge is raised, why a wall has a barred window with no door, why a drain shaft drops below the floor, or why a shortcut opens from the far side. If a room or secret has no reason to exist in the story, cut it or give it one.

If the level builds a place on the game's world map, the map decides its exits and views. Register the draft as a variant of its level and run `pnpm check-area` once before drawing: each `World map` line gives an exit's `id`, spot, facing and size in the level's own metres. The level's `[0, 0, 0]` is the middle of the place's floor. Build all of them. When the design needs something else, propose the change to the map and wait for the director's yes.

Make a short state table before drawing. Record what the player sees, what each action changes, what persists across a reset, and which exits work in each state.

## 2. Spatial graph: loop, height and secrets

Sketch the structure in plain text before writing JSON:

- **Landmark and arrival**: pinch the entrance (narrow tunnel, arch or frame), then open onto the landmark and the goal before showing the path to it.
- **Vertical loop**: plan at least 2 to 3 height levels (for example high entry, mid gallery, low floor) so the player descends or climbs, sees an earlier spot from another height, and loops back via a one-way shortcut (drawbridge, lift, kicked ladder, barred door) that compresses travel back to the start.
- **Fork**: include at least one clear choice along the way (two ways on, or a main path and a risky detour) so the area is not a single corridor.
- **Secrets (1 to 2)**: foreshadow at least one secret from the main route (a chest behind bars, a ledge overhead, a prop pointing at a wall). Place its entry in the negative space off the main path's light and framing, with a subtle visual cue and a world purpose. Never require blind wall-humping.
- **Separate routes**: trace the normal exit with optional switches untouched. Trace the optional route from a reachable fork through clue, action, feedback and reward, then back to the normal route.
- **Promise for later**: include one visible hook beyond this area (a broken aqueduct overhead, a high perch, a sealed gate) that invites a mental note for later.
- **Stops (5 to 8)**: place stops along the main and side routes so no walk between consecutive main stops exceeds ~8 s (~48 m at default 6 m/s). At every stop, decide what the player only notices if they look away from the walking direction.

## 3. Draft the area file (`areas/<id>.json`)

Write one clean JSON file following [area-format.md](area-format.md):

- **Use semantic pieces** (`wall`, `bridge`, `stairs`, `tower`, `room`, `ladder`, `prop`) rather than raw `box` clusters, so later edits change one number instead of four boxes.
- **Give every piece, interactive, stop and route a readable `id`** (for example `west-stairs`, `drawbridge-lever`, `locked-window`).
- **Tag for clarity**:
  - `tag: "near"` on outer front walls that would block the 3D overview camera.
  - `tag: "hidden"` on secret interior rooms, ladders and rewards so the viewer's Secrets toggle reveals them.
  - `tag: "secret"` on concealed doors and triggers.
- **Wire interactives cleanly**: connect moving pieces and switches with `states: { closed, open }`, `opens` and an intended `atStop`. Name the `mechanism` when it is not a plain door. Use `does` to close or toggle, `needs` for an order, and a `plate` or `zone` for what the player sets off by walking. Place a switch within 2 m of the walk that uses it. Give it a visible consequence, or a physical or audible cue leading to it.
- **Declare each walk's state**: list the switches a route needs in `uses`. A walk after a reset or on a second visit lists the doors that stayed open in `opened`, so it is checked and pictured in that state. Never stop a route short of a door to get past a check.
- **Join pieces edge to edge**: two pieces that share volume and a face plane flicker and fail. End a wall where the next one starts, and let a floor stop at the wall instead of running under it.
- **Close what looks closed**: end walls and bars where the player cannot slip past. A walk-through opening leads to a floor, or has a sill or railing.
- **Declare sightlines (`sees`) on stops**: list every visual promise (goal from stop 1, look-back to an earlier ledge, secret reward through bars, clue from two angles) by piece `id` or `[x, y, z]` so code verifies none of them are blocked.
- **Light with restraint**: place `lights` at key thresholds, landmarks and visible interior hints. Leave quiet darker zones so lit targets pull the eye. Do not light unreachable decoration as if it were a path.
- **Views**: `check-area` pictures every stop. Add `views` for the overviews (`above` with `lit: false, secrets: true`, `above-lit` with `lit: true, secrets: false`) and wherever a stop needs its own lighting.

Example `views` pattern:
```json
"views": [
  { "id": "above", "label": "Overview", "mode": "above", "lit": false, "secrets": true },
  { "id": "above-lit", "label": "Overview (lit)", "mode": "above", "lit": true, "secrets": false },
  { "id": "stop-1", "label": "Stop 1 name", "mode": "walk", "stop": "stop-1-id", "lit": false },
  { "id": "stop-2", "label": "Stop 2 name", "mode": "walk", "stop": "stop-2-id", "lit": true }
]
```

## 4. Run headless checks and render every stop

Run the checker and save screenshots to a scratch folder (never commit screenshots into the repo unless asked):

```sh
pnpm check-area areas/<id>.json --game <game-id> --strict --out /tmp/<id>-shots
```

Add `--player '{"height":...,"walkSpeed":...,"maxStep":...,"maxJumpDist":...}'` when designing for a game with custom player measurements.

Fix every `[FAIL]` check before doing visual critique:
- Blocked sightlines: widen an opening, move a roof/bar, or adjust stop height.
- Longest walk > 8 s: tighten geometry or add a meaningful beat between stops.
- Step risers, jump gaps, headroom, obstructions: adjust piece coordinates or route points so every route is physically walkable.

Then answer every `[ASK]`. These are the things a player would trip over: an arch that opens onto a drop, a cell row you can walk around, a gate the player can jump past without its lever, a secret beside the path or reachable without its switch, a shortcut that saves nothing. Change the sketch when the question has no good answer. When it does, add it to `accepted` with the design reason, for example `{ "rule": "opening.drop", "subject": "gallery-wall/arch", "reason": "Unrailed on purpose. The drop is the fast way down for a player who dares." }`. "Intentional" on its own is not a reason. With `--strict` the command fails until every question is answered.

## 5. Look at every picture, criticise, fix

Open every rendered PNG (`above.png`, `above-lit.png` and every stop image) and inspect it as a first-time player who does not know the layout.

Check each view against these questions:
1. **Overview (`above`, `above-lit`)**: Is the silhouette readable at a glance? Do the height tiers, landmark, loop and secret pocket make spatial sense? Does any `near` wall obscure the interior?
2. **Arrival stop**: Does the entrance pinch and frame the goal before the path? Is the landmark unmistakable?
3. **Every stop**: What is the eye drawn to first? Is the `sees` target actually clear and prominent in the frame, not a tiny sliver at the edge? Does looking away from the path pay off?
4. **Verticality and look-backs**: Can you see where you were or where you are going at another height?
5. **Secrets**: Does the foreshadowing read as a promise without giving away the hidden entrance?
6. **Lighting (`lit: true`)**: Do lights guide toward real destinations and leave quiet contrast elsewhere?
7. **Openings and interactions**: Check both sides of entrances and the ends of barriers at player height. Decide where each opening leads or what it is for. Inspect every interaction from the approach with captions and pins off, then look for what changed from the use position.

Write down concrete defects (for example "stop 3's view of the bridge is clipped by the north pier" or "the east landing feels flat and empty"). Fix only the affected pieces, stops or lights, re-run `pnpm check-area`, and re-inspect the changed views. Where another agent is available, give it only the stop pictures in walking order, without the file, the brief or the stop texts. Ask where it would go, what each opening leads to and what the switch did. Treat a wrong guess as a defect in the space. Stop after 2 to 3 critique passes once all checks pass and every view reads cleanly.

## 6. Multiple versions for review

When the director asks for 2 or 3 versions of one brief:
- Vary the **core spatial idea and story twist**, not just prop placement or dimensions (for example: a vertical shaft around a central tower vs. a split chasm with a swinging bridge vs. a terraced ruin with a flooded undercroft).
- Save each version as its own file (`areas/<slug>-v1.json`, `areas/<slug>-v2.json`, `areas/<slug>-v3.json`) and verify each with `pnpm check-area`.
- Present them side by side with a 2-sentence pitch, footprint/height/walk-time numbers, and how each handles the landmark, shortcut and secret, so the director can pick one or combine ideas.

## Before handing over a draft

Run `pnpm review-game <game-id> --compile --supplydrop` for a linked BuildYard project. Resolve compiler errors, check missing assets and placeholder interactives, and confirm the intended project matched. Inspect any unverified exit against a fresh world context. Keep the [review evidence](review.md) with the decision.

Walk the opening without labels. Record what the player saw first, which route they chose, and what changed when they returned. Test whether a detour can bypass its intended challenge. Time the shortcut in both directions. Leave any untested gameplay claims pending until a playable build exists.
