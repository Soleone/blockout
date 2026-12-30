# Unreal Export

Exports a Blockout area JSON (`areas/<name>.json`) into an Unreal Engine level as playable greybox actors with collision, moving interactives, lighting, and a `PlayerStart` at the entrance.

Nothing in the exporter depends on a specific game: static shapes use Unreal's built-in `/Engine/BasicShapes/Cube` and `/Engine/BasicShapes/Cone`, moving interactives default to the bundled game-agnostic `LevelDesignRuntime` plugin (`unreal/LevelDesignRuntime`), and any game can override classes with `--classes <mapping.json>`.

## Usage

```bash
pnpm export-unreal areas/sunken-bell.json --project /mnt/d/workspace/unreal/TestGame
```

Options:
- `--project <dir|file.uproject>`: target Unreal project (required unless `--dry-run`).
- `--map <assetPath>`: output level path (defaults to `/Game/LevelDesign/Lvl_<PascalAreaId>`).
- `--classes <file.json>`: optional JSON mapping piece/interactive kinds to game-specific Unreal classes and properties.
- `--manifest <file.json>`: write the intermediate Unreal manifest to a specific path.
- `--ue <path>`: path to `UnrealEditor-Cmd.exe` (defaults to `unrealExe` in `~/.config/supplydrop/config.json`).
- `--preview` launches Unreal and reports proposed changes and conflicts without saving the map.
- `--dry-run`: generate the manifest and print the summary without launching Unreal.

The CLI automatically reserves the target project through `gpu run --needs 0 --project <Name>` and fails cleanly if `UnrealEditor.exe` is already open on that project.

## Updating a map

Start with a fresh map name for older exports. Preview the saved level before applying a revision.

```bash
pnpm export-unreal areas/sunken-bell.json --project /mnt/d/workspace/unreal/TestGame --map /Game/LevelDesign/Lvl_BlockoutCheck --preview
```

Omit `--preview` to apply. Each run checks again. Any conflict stops the entire update before actor changes. Restore the reported edits if unwanted, or use a new map name to keep both versions.

Deleting by class would erase hand-placed props. A tag alone cannot tell whether someone moved a generated actor. Blockout therefore compares the sketch and the live actors with a per-map snapshot under `Saved/LevelDesign/<map path>.baseline.json`. Keep it with the map. Missing snapshots block updates. A new map creates its own snapshot.

Unchanged actors keep their identities. Changed actors and switches targeting replaced doors are rebuilt. Removed pieces lose only their generated actors. The snapshot checks labels, object paths, classes, folders, tags, transforms, static meshes, materials, collision profiles and light intensity. Other property edits, including custom Blueprint values, can be lost when a generated actor is replaced. World game mode is set only on creation. Use independent actors for manual additions.

## Coordinates and orientation

Area files use right-handed Y-up metres (`+X` east, `+Y` up, `+Z` south).
Unreal uses left-handed Z-up centimetres (`+X` forward, `+Y` right, `+Z` up).

`toUnrealCoords([x, y, z]) = [x * 100, z * 100, y * 100]` has determinant `-1`, which maps right-handed to left-handed without mirroring:
- Area `+X` (east) -> Unreal `+X`
- Area `+Z` (south) -> Unreal `+Y`
- Area `+Y` (up) -> Unreal `+Z`

Standing at The Sunken Bell's entrance facing east (`yaw = 0`, `+X`), left is `-Y` (north), so the raised drawbridge and west stairs appear ahead on the left just as in the browser sketch.

## What gets created

- **Static pieces**: `StaticMeshActor` per static expanded box, with `BlockAll` collision, `STATIC` mobility, positive scale (`sizeCm / 100`), tinted greybox material instances in `/Game/LevelDesign/Materials/`, and labels named after each piece ID (`<id>` when single-box, `<id>_01`..`<id>_NN` in `<areaId>/pieces/<id>` when multi-box).
- **Moving pieces (`ALevelDesignDoor`)**: any stateful box (`states: { closed, open }`), whatever its `mechanism`. Automatically detects 90° hinged drawbridges (rotating smoothly around the shared hinge edge without distortion) vs sliding doors (e.g. `secret-door`).
- **Lifts (`ALevelDesignLift`)**: `320 × 320 × 40 cm` walkable platform (wide enough to bridge cleanly to `tower`'s upper landing at `z = 1.5`). Step onto the platform to ride automatically, or press `E` to call/send.
- **Switches (`ALevelDesignSwitch`)**: levers (`drawbridge-lever`), recessed triggers (`secret-brick`), plates and zones, wired to the actors in their `Actions` and `Needs`. Press `E` near a lever or trigger. Plates and zones work when a pawn steps in. A target can be of any class with `SetOpen(bool)`, `SetMoved(bool)`, `SendTo(float)`, `Open` and `Close`, or `TriggerCollapse` and `Mend`.
- **Climbable ladders (`ALevelDesignLadder`)**: origin at bottom center with local `+X` facing the climbable side (`east=0°`, `south=90°`, `west=180°`, `north=-90°`). Press `E` near the ladder to climb with `W/S` and step off onto the upper landing.
- **Playable character (`ALevelDesignGameMode` / `ALevelDesignCharacter`)**: set on the level's WorldSettings by default so pressing Play in a blank project (like TestGame) spawns a walking, jumping, interacting first-person character matching `DEFAULT_PLAYER` (`r=35 cm, h=190 cm, eye=175 cm, step=45 cm, walk=600 cm/s, jump=90 cm`).
- **PlayerStart**: `<areaId>_start` at the first main-route point, raised 96 cm above the floor, facing the next route point.
- **Lighting**: `DirectionalLight`, `SkyLight`, and `SkyAtmosphere` in `<areaId>/environment`, plus one `PointLight` per area light in `<areaId>/lights`.

## Class mapping hook (`--classes`)

Pass a JSON file mapping any semantic kind (`lift`, `door`, `drawbridge`, `portcullis`, `trapdoor`, `crumbling-floor`, `lever`, `trigger`, `plate`, `zone`, `ladder`, `stairs`, `gameMode`) to a C++ class path (`/Script/Module.ClassName`), a Blueprint path (`/Game/...`), or `null` to disable an override. Optional `properties` map Unreal `UPROPERTY` names to literals or `"$field"` references from the manifest item. A name with a dot, such as `Motion.MoveSeconds`, sets a field of a struct. A mechanism without an entry of its own uses the one for `door`. A moving piece is placed at its closed middle or its hinge. `"placement": "base"` puts it at the middle of its sill, or of a floor's top, with local X leading through the opening:

```json
{
  "lift": {
    "class": "/Script/MyGame.MyElevator",
    "properties": {
      "TopOffset": "$travelOffset",
      "PlatformWidth": "$platformWidthCm",
      "PlatformDepth": "$platformDepthCm"
    }
  },
  "drawbridge": {
    "class": "/Script/MyGame.MyCounterweightGate",
    "properties": {
      "Width": "$widthCm",
      "Height": "$heightCm",
      "Thickness": "$thicknessCm"
    }
  },
  "ladder": {
    "class": "/Script/MyGame.MyParametricLadder",
    "properties": {
      "Height": "$heightCm",
      "Width": "$widthCm"
    }
  },
  "stairs": {
    "class": "/Script/MyGame.MyParametricStairs",
    "properties": {
      "StepCount": "$steps",
      "StepHeight": "$riserCm",
      "StepDepth": "$treadCm",
      "Width": "$widthCm"
    }
  },
  "gameMode": null
}
```

When `stairs` is mapped, each `stairs` piece is emitted as a single parametric entry instead of individual step boxes.

### The Interactives plugin

`unreal/classes/interactives.json` maps portcullises, drawbridges, crumbling floors and lifts to the Interactives plugin. Turn the plugin on in the project and export to a fresh map:

```bash
pnpm export-unreal areas/sunken-bell.json --project /mnt/d/workspace/unreal/TestGame --classes unreal/classes/interactives.json --map /Game/LevelDesign/Lvl_Plugin
```

Switches, plain doors and trapdoors stay Blockout's own. `walk-unreal` can only move Blockout's own doors and lifts, so check walks on an export without the class map, and play the one with it.

## Installing `LevelDesignRuntime` in a blank project

Copy `unreal/LevelDesignRuntime` into `<Project>/Plugins/LevelDesignRuntime` and build the editor target once. Projects that map every kind with `--classes` do not need `LevelDesignRuntime`.

Switches exported before 2026-12-29 hold a single target, which the current plugin no longer reads. Export those maps again after updating it.

## Player-body walk verification

```bash
pnpm walk-unreal areas/sunken-bell.json --project /mnt/d/workspace/unreal/TestGame
```

Boots the exported level headless in `UnrealEditor-Cmd.exe` via `-ExecCmds` (which initializes the Chaos physics scene, unlike `-run=pythonscript`) and walks every route segment and staircase (both ascending and descending) using real `SystemLibrary.capsule_trace_single` sweeps, `ImpactNormal.Z` walkable-floor checks, `StepUp` sweeps, and 60 Hz parabolic jump arcs.

Each switch is tried on its own: it must do nothing while one of its needs is not met, and leave every target as its actions say. Before a door is opened the verifier sweeps a player capsule across the closed gate and tries the alternate path found by Blockout, if any. Blockout searches between the two faces of each full-height door on its sill floor, with all doors closed. A bypass fails the check if the door or switch is tagged secret or the door uses the secret material. Ordinary gate detours appear in design review because they can be intentional shortcuts. The search uses solid boxes and player clearance. It can miss tight turns, elevation changes, jumps, climbs and paths requiring other switches. Test those in play. Reports from before this check must be regenerated.

Each route starts with its `opened` doors open, every other door closed and lifts at their starting positions. It can only use the switches Blockout allows it. The verifier checks actual switch wiring and activation. During traversal it opens verified targets at the same proximity used by Blockout, then tests collision against the moved geometry. It checks both ladder exits and moves lifts to their destination before testing the next segment.

The command returns a nonzero exit status for failed checks or an engine error. The JSON report at `Saved/LevelDesign/<area>.walk-result.json` (or `--out`) includes the loaded map, `ok`, `failures`, and each segment’s `traversal` result. Use the same area revision and map for export and verification.

These are collision and interaction checks. They do not simulate player input, animation timing, climbing the full ladder or riding a moving platform. The generic checks expect the runtime plugin’s methods. Play the level to review timing, readability and feel.

When a game's import recipe has to move, cut or add geometry to make a level work, put that change back into the area file and check it again. A fix that lives only in the recipe returns with the next export.

### Bring the result back into Blockout

```bash
pnpm check-area areas/sunken-bell.json --no-shots --walk /mnt/d/workspace/unreal/TestGame/Saved/LevelDesign/BlockoutCheck.walk.json
```

Use `--out` on `walk-unreal` to choose that report path. Pass the same `--game <id>` to both commands to use the linked BuildYard measurements. A physics failure fails the combined check even when sketch geometry passes. Blockout rejects evidence for a different sketch or player. Rerun after manual map edits because the sketch fingerprint cannot detect those.
