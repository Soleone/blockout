# Unreal Export

Exports a level-design area JSON (`areas/<name>.json`) into an empty Unreal Engine level as plain greybox actors with collision, lighting, and a `PlayerStart` at the entrance.

Nothing in the exporter depends on a specific game: it uses only Unreal's built-in engine shapes (`/Engine/BasicShapes/Cube`, `/Engine/BasicShapes/Cone`) and `BasicShapeMaterial` instances.

## Usage

```bash
pnpm export-unreal areas/sunken-bell.json --project /mnt/d/workspace/unreal/TestGame
```

Options:
- `--project <dir|file.uproject>`: target Unreal project (required unless `--dry-run`).
- `--map <assetPath>`: output level path (defaults to `/Game/LevelDesign/Lvl_<PascalAreaId>`).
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

- **Pieces**: `StaticMeshActor` per expanded box (initial/closed state only for stateful pieces), with `BlockAll` collision, `STATIC` mobility, positive scale (`sizeCm / 100`), tinted greybox material instances in `/Game/LevelDesign/Materials/`, and labels named after each piece ID (`<id>` when single-box, `<id>_01`..`<id>_NN` in `<areaId>/pieces/<id>` when multi-box).
- **PlayerStart**: `<areaId>_start` at the first main-route point, raised 96 cm above the floor to clear the default capsule, facing the next route point.
- **Lighting**: `DirectionalLight`, `SkyLight`, and `SkyAtmosphere` in `<areaId>/environment`, plus one `PointLight` per area light in `<areaId>/lights`.
