# Unreal Export

Exports a level-design area JSON (`areas/<name>.json`) into an Unreal Engine level as playable greybox actors with collision, moving interactives, lighting, and a `PlayerStart` at the entrance.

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
- `--dry-run`: generate the manifest and print the summary without launching Unreal.

The CLI automatically reserves the target project through `gpu run --needs 0 --project <Name>` and fails cleanly if `UnrealEditor.exe` is already open on that project.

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
- **Doors & drawbridges (`ALevelDesignDoor`)**: any stateful box (`states: { closed, open }`). Automatically detects 90° hinged drawbridges (rotating smoothly around the shared hinge edge without distortion) vs sliding doors (e.g. `secret-door`).
- **Lifts (`ALevelDesignLift`)**: `320 × 320 × 40 cm` walkable platform (wide enough to bridge cleanly to `tower`'s upper landing at `z = 1.5`). Step onto the platform to ride automatically, or press `E` to call/send.
- **Switches (`ALevelDesignSwitch`)**: levers (`drawbridge-lever`) and recessed triggers (`secret-brick`), wired directly to their target door actor. Press `E` nearby to activate.
- **Climbable ladders (`ALevelDesignLadder`)**: origin at bottom center with local `+X` facing the climbable side (`east=0°`, `south=90°`, `west=180°`, `north=-90°`). Press `E` near the ladder to climb with `W/S` and step off onto the upper landing.
- **Playable character (`ALevelDesignGameMode` / `ALevelDesignCharacter`)**: set on the level's WorldSettings by default so pressing Play in a blank project (like TestGame) spawns a walking, jumping, interacting first-person character matching `DEFAULT_PLAYER` (`r=35 cm, h=190 cm, eye=175 cm, step=45 cm, walk=600 cm/s, jump=90 cm`).
- **PlayerStart**: `<areaId>_start` at the first main-route point, raised 96 cm above the floor, facing the next route point.
- **Lighting**: `DirectionalLight`, `SkyLight`, and `SkyAtmosphere` in `<areaId>/environment`, plus one `PointLight` per area light in `<areaId>/lights`.

## Class mapping hook (`--classes`)

Pass a JSON file mapping any semantic kind (`lift`, `door`, `drawbridge`, `lever`, `trigger`, `ladder`, `stairs`, `gameMode`) to a C++ class path (`/Script/Module.ClassName`), a Blueprint path (`/Game/...`), or `null` to disable an override. Optional `properties` map Unreal `UPROPERTY` names to literals or `"$field"` references from the manifest item:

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

## Installing `LevelDesignRuntime` in a blank project

Copy `unreal/LevelDesignRuntime` into `<Project>/Plugins/LevelDesignRuntime` and build the editor target once. Projects that supply their own `--classes` mapping do not need `LevelDesignRuntime`.

## Player-body walk verification

```bash
pnpm walk-unreal areas/sunken-bell.json --project /mnt/d/workspace/unreal/TestGame
```

Boots the exported level headless in `UnrealEditor-Cmd.exe` via `-ExecCmds` (which initializes the Chaos physics scene, unlike `-run=pythonscript`) and walks every route segment and staircase (both ascending and descending) using real `SystemLibrary.capsule_trace_single` sweeps, `ImpactNormal.Z` walkable-floor checks, `StepUp` sweeps, and 60 Hz parabolic jump arcs.

### The Sunken Bell: Unreal walk vs foundation `checkArea`

Foundation's `pnpm check-area areas/sunken-bell.json` reported **ALL PASS**. Walking `/Game/LevelDesign/Lvl_SunkenBell` in Unreal with the `DEFAULT_PLAYER` capsule (`r=35 cm, h=190 cm, step=45 cm, walk=600 cm/s, jumpH=90 cm`, slightly stricter than Unreal's default `ACharacter` at `r=34 cm, h=176 cm, step=45 cm, walk=600 cm/s, jumpZ=420 cm/s, slope=44.77°`) confirmed:

- **Passing in Unreal**: `PlayerStart` grounding and clearance; all 3 staircases (`west-stairs`, `east-stairs`, `water-stairs`, 40 cm risers) both ascending and descending; `entrance-arch` (3.0 × 3.5 m), `tower` east doorway (2.0 × 2.6 m), and `tower` south doorway (2.0 × 2.6 m); the 3 m north gallery jump (cleared with a 491.8 cm arc onto `north-gallery-east_01`); stepping over `rubble-ne` (35 cm) and `skeleton` (30 cm); and the 6 m drawbridge gap failing to jump when closed (hitting `causeway_01` at `y = 965 cm`), matching the design brief.
- **Step 3 moving interactives**: `tower-lift` (`320 × 320 cm` platform), `drawbridge` (90° hinge), `drawbridge-lever`, `secret-door` (sliding), `secret-brick`, and `secret-ladder` (climbable) are now spawned as playable `LevelDesignRuntime` actors.
- **Real discrepancies where foundation `checkArea` was wrong or incomplete**:
  1. **Missing ground floor in `secret-room` (`side` segment 7)**: `cistern-floor` ends at `z = -18`, `secret-doorway` cuts `north-wall` down to `y = 0`, and `secret-room` only declares an upper floor at `y = 12`. Walking past `secret-doorway` drops the player straight into the void. `checkArea` missed this because `isLadderSegment` resets `gapStart = null` without verifying the player had ground to land on before the ladder.
  2. **Ladder top ends over an open floor hole (`side` segments 8–9)**: `secret-ladder` ends at `[4.7, 12, -20]`, inside `secret-room`'s upper floor hole `[3.4, 5.6, -20.6, -19]` (0.9 m from solid floor at `x = 5.6`). `checkArea` missed this because it skips ladder endpoints and then treats the unsupported start of segment 9 as a jumpable 0.55 m gap even with no takeoff floor.
  3. **Virtual lift platform size**: `checkArea` hardcodes a 1.6 m radius virtual floor around lift endpoints (`hasSupport`), masking the fact that `tower`'s upper floor starts at `z = 1.5` (requiring the Step 3 lift platform to be at least ~3 m wide to leave no gap).
  4. **Simplified collision model**: `checkArea` shrinks body radius to `0.85 * radius` (29.75 cm vs 35 cm), ignores `ladders` for collision, never checks `PlayerStart` fit, never walks stairs upward, and never checks headroom along parabolic jump arcs.
