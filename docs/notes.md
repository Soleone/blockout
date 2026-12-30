# Notes

## First multiplayer session, 2026-12-30

After the first session with a friend, Soleone decided:

- Guests with edit access keep and apply the agent's sketches directly. Others can ask the host.
- One "full access" switch gives everyone editing and the agent, which runs on the host's account.
- Follow and the two permissions show clearly, in the accent color, when they are on.
- Moving forward in Walk it goes where the camera looks, also up and down.

## Enemies, traps and loot, 2026-12-29

Soleone wants to place enemies, items and traps in an area and to edit the game's loot tables here. Supplydrop makes the enemies, items and traps. A lever, plate, trigger or zone can also fire a trap. Levers and what they do get a visual editor in Edit pieces, in the same step. The plan is `${DATA:-$HOME/data}/plans/game-library`, stream `gameplay`; nothing is built yet.

## Levers, doors and lifts, 2026-12-29

Soleone wants one way to say what a lever, plate or other switch does, a bit like interactions in a Figma prototype, and the real pieces from the Interactives plugin that Supplydrop also uses. The same code must not be kept in two places.

- A level says the logic: this switch opens, closes or toggles that piece, and what has to be so first. The list of what a switch can do stays short and fixed.
- The pieces come from outside. In the browser they move as the plugin's do, through the shared `@soleone/interactives` library, which Supplydrop uses too. In Unreal a class map puts the plugin's Blueprints in, and Blockout's own simple doors stay for projects without the plugin.

## Three camera modes, 2026-12-29

Soleone wants one group with three modes: **Top** (was From above), **Explore** (was Walk freely) and **Walk it**. Explore captures the mouse, so looking around needs no button held. Escape goes to Walk it.

## Viewer controls, 2026-12-29

Soleone wants the buttons that change the view grouped and icon only, a button that hides the numbers and notes for a clean map, and a button at the top right that gives the map as much of the window as possible.

## Geometry checks stay out of the way, 2026-12-29

Soleone finds the geometry checks not important enough to show all the time, and wants them concise and unified. They are now one collapsed line under the level, with a red count when some fail.

## Secret access, 2026-12-29

Soleone wants Blockout to catch secret entrances that players can bypass before pressing the switch, across all levels. A successful walk after activation alone misses this.

## Fix mistakes at the source, 2026-12-29

After reviewing the prison drafts, Soleone wants mistakes like unexplained openings and a secret brick beside the lever prevented in the framework, checks and prompts, for every level. Patching one level is not enough.

## Review pilot, 2026-12-29

Soleone wants a temporary QA phase to find what makes drafts better before tightening the design rules and lint checks. Review speed and the handoff between Blockout, the game and Supplydrop matter. The [pilot](review.md) records evidence and leaves promotion of each rule to the director.

Started 2026-12-26.

## What it is for

Level design is the hardest part to scale for a solo developer working with agents. The games it is for are about exploration: vertical, interconnected places with secrets, surprising shortcuts, landmarks and vistas, and little empty walking. Looking around is a core part of play, not a side effect of moving. Queen's Domain is the main inspiration.

The person is the director: they review, choose and adjust. Agents draft and check.

## Decided by Soleone

- The app is named Blockout. Its favicon uses gold to match the Gilt theme.
- Its own project, not part of a game or of Supplydrop. Other games should be able to use it, and maybe other people.
- Unreal Engine only for now. A game hooks into it.
- The first sketch (The Sunken Bell) is the direction to follow. It is already good enough for design decisions, review and adjustments before going to Unreal.
- Iterate quickly and cheaply, above all in tokens: good level design and 3D understanding probably need a very smart model, so its output should go into the design and not into overhead.
- Don't depend on paid image generation. A setting that ignores cost can come later.
- Notes on any spot in the scene, which tell the agent what to adjust. Changing shapes by hand (extending a path, shortening something) only if that turns out not to be quick enough.
- Sketches point out what can be interacted with, such as "this lever opens the shortcut", from the first stage.
- Compare different area versions side by side directly in the app (to pick, adjust, or mix them and test right away with notes), rather than opening separate standalone HTML files.

- Storyboards come before levels, in the same app: what the player does, from where to where, where the way splits, and the pacing. An agent quickly makes a few different drafts, Soleone picks one and goes into detail.
- An agent chat inside the app, as in Supplydrop, so these talks happen beside the storyboard and not in a coding session.
- For the SoulsLoop opening: "The same night twice", which also introduces the time loop. Open: how the cell's tutorial (journal, hammer, crate, key) changes. The questions are kept in the storyboard itself.
- For the SoulsLoop prison review: a player who finds the drain on the first night can use it to reach the ravine before the captain's trap or a rewind.
- Domain hierarchy: Game -> Storyboards and Levels -> Variants. One active game per session, navigated from an always-visible top header (game dropdown, Storyboards/Levels tabs, breadcrumbs) instead of a left sidebar, leaving full width for the 3D viewport and side-by-side comparisons. Path-based routes reflect this hierarchy.
- Index pages and creation: both Storyboards and Levels land on a consistent index showing each item's state (Draft, Exploring with variant count, or Locked) and a `+ New` button to create one.
- Variants and lock-in: competing drafts during exploration are variants (for both storyboards and levels) and open in Compare view. Once a variant is locked in, opening the storyboard or level always goes straight to that locked variant in full screen; other variants stay tucked away in a compact Variants menu (peek, compare, switch lock, unlock, or duplicate as a new variant).
- Storyboard nesting and colors: beats in a storyboard can stay lightweight (summary + optional steps) or expand into a linkable child storyboard with its own variants, lock-in, and breadcrumb trail. Beat nodes are neutral by default. There is a global beat palette with ten color slots mapped to higher-level theme tokens (previewed live from the active theme, no raw hex input) with descriptive default names and inline renaming. Each game can override individual slots' token or name, and both the director in the UI and the in-app agent can edit either palette. Storyboard tags still point to a slot.
- 3D viewer camera: From above uses OrbitControls-style mouse controls (left-drag orbit, right-drag pan, scroll zoom down to close inspection) plus WASD movement. Walk it uses first-person free-move (drag right looks right, drag up looks up; WASD/QE to step off the route at walk speed with Shift for faster; scroll to step along the route or forward/back once detached; slider or stops to snap back onto the rail). The 3D viewer defaults to lit view.
- Hotkeys and tooltips: keyboard shortcuts cover app navigation (`G S` Storyboards, `G L` Levels, `G G` Games, `G U` Up, `?` Shortcuts sheet) and page/viewer actions (`N`, `C`, `[`/`]`, `Shift+L`, `Shift+D`, `V`, `L`, `H`, `P`, `M`, `J`/`K`, `1`-`9`, `R`, `Shift+E`, `Cmd/Ctrl+Z`) without colliding with 3D WASD/QE movement; tooltips clearly surface the shortcut keys on controls.
- Local storage paths (Linux XDG): config lives in `~/.config/blockout` (`$XDG_CONFIG_HOME/blockout`) and user data (games, storyboards, areas, notes, agent state) lives in `~/.local/share/blockout` (`$XDG_DATA_HOME/blockout`), overridable via `BLOCKOUT_CONFIG`, `BLOCKOUT_DATA`, or `config.json`'s `dataDir`. Keep the app name in one constant so renaming later is trivial.
- Serverless multiplayer and history: P2P WebRTC via `trystero` (room ID + secret key in the URL fragment `#room=...&key=...`, zero backend server) scoped to the active game, with seamless switching between solo and multiplayer modes. Guests join in Review mode (free navigation, follow camera, chat, spatial notes) and can be granted Edit and Agent-prompt permissions by the host (or request them inline). One unified sidebar serves as the Agent Dock solo and the Room stream in multiplayer: plain messages are ephemeral human chat, while `@agent`, `@a`, or a customizable global `@<handle>` addresses the shared agent (with recent room messages as context). Host mutations to areas and notes record disk-backed `.history/` snapshots with author and summary so edits can be undone safely.
- Sharing from the desktop app needs no hosted version (user, 2026-12-30). The host copies only a room code, with no message around it, and the other person pastes it into their own Blockout, because a `127.0.0.1` link only works on the host's computer.

## Proposed, not decided

### Stages

1. Idea: a few lines on the story, what connects to what, and the secrets.
2. Line sketch: two or three versions, with switches, shortcuts and secrets marked. The director picks one.
3. Light and props: the same sketch with mood and key objects.
4. Painted views: an image model paints over a few angles.
5. Unreal: the approved area is built there.

### Where to sketch

Sketch in the browser with three.js, build in Unreal, and leave Blender out for now.

- Browser: opens anywhere, also on a phone, and can be shared as a link. Nothing to start or install. Screenshots for the agent's own review took about 9 s for four at once.
- Unreal: the real player, light and engine checks, so it is where an approved area gets played. It needs the editor, which several agents share, and a review happens inside it. Its mesh tools are for shaping by hand.
- Blender: strong at modelling, but it adds a program between the sketch and Unreal and has no player to walk around with.

Speed in Unreal and Blender was not measured.

### One area file

The agent writes only a small area file: shapes, route, stops with their texts, and which things open what. The viewer, the checks and the Unreal export all read that file and are written once. The Sunken Bell's shapes, route and texts are 4,948 characters, of a 20,608 character page.

Ways to make it smaller and easier to edit:
- pieces with a meaning (stairs, a room with openings, a bridge) in place of single boxes. A wall with a window takes four boxes today.
- change one place or one stop at a time, never write the whole area again

### Hooking into a game

The game provides the player's body (height, step, jump, walk speed) and its own rules. An exporter for Unreal places the pieces. SoulsLoop would be the first: it already has actors for stairs, lifts, drawbridges and ladders, and `scripts/blockout.py`, which places boxes from much the same numbers.

### Next to Supplydrop

A companion app: this one designs the place, Supplydrop finds or makes what goes in it. An approved sketch could hand over its list of props. Stay separate, so either works alone.

## The first sketch

`sketches/sunken-bell.html`, one file, a throwaway test. The area, viewer and checks are still mixed together in it.

- Its sightline checks found two real mistakes: a roof hid the landmark and a window bar blocked a view.
- It moves the eye along a fixed route. It is not playable.
- It checks what a stop can see, the distance between stops and the round trip. It does not check that every jump, step or doorway works.
- Shapes are straight boxes. Curves, rock and outdoor ground are untested.

## Painted views, first test

2026-12-27, sketch on the left, painting on the right: [from above](../sketches/painted/from-above.jpg), [eye level](../sketches/painted/eye-level.jpg). FLUX.2 klein 4B on the local GPU, through Supplydrop's `mesh/image.py`: about 2 s a picture after 105 s of loading, 9.2 GB of video memory at its peak. Ask `gpu run` for 12 GB, not 16.

- From above it kept nearly everything, but turned the raised drawbridge into a barred window.
- At eye level it painted a different level: the causeway you stand on is gone, and a finished bridge stands where the gap should be. That gives away the shortcut.
- So a painting is for mood only. The sketch says what is where.
- To try next: name what each shape is and where it sits, more detail in the sketch before painting, or a model that follows depth.

Prompt, seed 0: "Repaint this plain 3D blockout as a finished environment concept painting for a dark fantasy game. Keep the exact camera, composition, and the position and size of every wall, walkway, stair, pillar, tower, window and opening. Turn the plain boxes into worn, mossy old masonry with chipped edges, stone arches under the walkways, a heavy wooden drawbridge raised against the tower, a large bronze bell hanging in the open belfry, iron bars on the lit window, dark rippling water on the floor. Cold moonlight from above, small warm torches, light mist. No people, no text."

## Open questions

- After using notes on a real area: is anything still faster to change by hand?
- After Unreal, which is the source: the sketch or the level? Going back and forth is the hard part.
- Which model designs best for its price? Give the same brief to several and compare.
- Free walking with a controller? The app and the exported page have it with keyboard and mouse.

## Review priorities, 2026-12-27

Soleone wants a balance between quickly going from a storyboard to 3D drafts and revisions, making the sketches look better, and designing better reveals, secrets and shortcuts.

## Manual editing, 2026-12-27

Soleone wants functionality for people who are not confident drawing. Make it possible to adjust a sketch directly without drawing freehand. This work is about editing tools, not authoring more levels.

- Dimension values in the piece editor can be clicked to type a number directly, in addition to the `+`/`-` step buttons.
- Stops can be renamed, have their text edited inline, or have their position and look direction updated from the current Walk it view.

## Integration priorities, 2026-12-29

Soleone wants Blockout to work better with Supplydrop and BuildYard and to catch more level design problems before a draft goes into Unreal. Keep game settings and bindings on the game side.

## Design review, 2026-12-29

Soleone wants route and discovery analysis, visual storytelling review and automatic checks for regressions between variants. Give the director concrete places to inspect and keep creative decisions in their hands.

## Walking a level before Unreal, 2026-12-29

Soleone asked for a walkable version of a level, not a camera on a route. Soleone then asked for it inside the app too. The level viewer (`F`) and an exported page have **Walk freely**: the game's body size, step and jump, closed doors that block, switches that open them, and a way back to the start with the doors left as they are. The player can also skip an ordinary switch, so checks now ask about that too, not only about secret ones.

## Connecting areas, 2026-12-29

Soleone felt there was no real way to connect areas and build out a larger world.

Decided: each game gets a World map of rough places and the links between them, next to Storyboards and Levels. When a level and the map disagree, the map wins: a draft can propose a change to the map, and Soleone approves it.

Decided next: the links are binding. Every variant of a level needs the exits and views the map promises, at the agreed spot and size.

How it works now, chosen while building it: a link binds once it has an opening, so rough links can stay rough. A level's [0, 0, 0] is the middle of its place's floor. A missing or wrong exit is a failed check, not a question a draft can answer away.

For now: SoulsLoop's prison gate follows the picked draft, high on the north side. It is a placeholder until Soleone has reviewed the drafts and the World map.

Proposed next: the locked variants stand together in 3D, with checks for exits that don't meet, overlaps, long empty walks and shortcuts that save nothing.

Also open: storyboard beats pointing to places on the map, and reading places from an existing Unreal level inside the app.

## Redo, 2026-12-29

Soleone wants redo wherever there is undo, after pressing Undo too often and losing the whole world map.

## Stops and notes while walking, 2026-12-29

Soleone wants stops and notes better linked to Walk it and Explore: they show on screen when you come near, and open when you are very close. In Explore, F leaves a note 1 m in front of where you look.

The distances (8 m to show, 2 m to open) are a first guess, not decided.
