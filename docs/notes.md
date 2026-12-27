# Notes

Started 2026-12-26.

## What it is for

Level design is the hardest part to scale for a solo developer working with agents. The games it is for are about exploration: vertical, interconnected places with secrets, surprising shortcuts, landmarks and vistas, and little empty walking. Looking around is a core part of play, not a side effect of moving. Queen's Domain is the main inspiration.

The person is the director: they review, choose and adjust. Agents draft and check.

## Decided by Soleone

- Its own project, not part of a game or of Supplydrop. Other games should be able to use it, and maybe other people.
- Unreal Engine only for now. A game hooks into it.
- The first sketch (The Sunken Bell) is the direction to follow. It is already good enough for design decisions, review and adjustments before going to Unreal.
- Iterate quickly and cheaply, above all in tokens: good level design and 3D understanding probably need a very smart model, so its output should go into the design and not into overhead.
- Don't depend on paid image generation. A setting that ignores cost can come later.
- Sketches point out what can be interacted with, such as "this lever opens the shortcut", from the first stage.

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

## Open questions

- Can the director change the sketch directly (drag a wall, leave a note on a spot), or only tell the agent?
- After Unreal, which is the source: the sketch or the level? Going back and forth is the hard part.
- How do several areas and the shortcuts between them show up together?
- Which model designs best for its price? Give the same brief to several and compare.
- Free walking in the browser, with jumping and a controller?
