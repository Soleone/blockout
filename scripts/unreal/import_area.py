"""
Imports a level-design UnrealManifest JSON into an empty Unreal Engine level.

Usage (headless):
  UnrealEditor-Cmd.exe <Project.uproject> -run=pythonscript \
    -script="<path>/import_area.py <manifest.json> /Game/LevelDesign/Lvl_SunkenBell" \
    -nullrhi -unattended -nosplash -nop4 -stdout
"""

import json
import os
import sys
import unreal

SHAPES = {
    "cube": "/Engine/BasicShapes/Cube.Cube",
    "cone": "/Engine/BasicShapes/Cone.Cone",
}

BASE_MATERIAL = "/Engine/BasicShapes/BasicShapeMaterial.BasicShapeMaterial"
MATERIAL_FOLDER = "/Game/LevelDesign/Materials"

MATERIAL_COLORS = {
    "stone": (0.36, 0.37, 0.40),
    "floor": (0.14, 0.18, 0.22),
    "step": (0.45, 0.44, 0.41),
    "iron": (0.12, 0.13, 0.15),
    "wood": (0.38, 0.24, 0.13),
    "bone": (0.76, 0.72, 0.60),
    "silver": (0.78, 0.82, 0.88),
    "chest": (0.62, 0.44, 0.14),
    "secret": (0.34, 0.36, 0.38),
}


def hex_to_linear_color(hex_str):
    s = hex_str.lstrip("#")
    if len(s) != 6:
        return unreal.LinearColor(1.0, 0.7, 0.35, 1.0)
    r = int(s[0:2], 16) / 255.0
    g = int(s[2:4], 16) / 255.0
    b = int(s[4:6], 16) / 255.0
    return unreal.LinearColor(r, g, b, 1.0)


def get_greybox_materials():
    base = unreal.load_asset(BASE_MATERIAL)
    if not base:
        unreal.log_warning(f"export-unreal: base material not found: {BASE_MATERIAL}")
        return {}

    asset_tools = unreal.AssetToolsHelpers.get_asset_tools()
    factory = unreal.MaterialInstanceConstantFactoryNew()
    materials = {}

    for name, (r, g, b) in MATERIAL_COLORS.items():
        asset_name = f"MI_Greybox_{name.capitalize()}"
        asset_path = f"{MATERIAL_FOLDER}/{asset_name}"
        mi = unreal.load_asset(asset_path) if unreal.EditorAssetLibrary.does_asset_exist(asset_path) else None
        if not mi:
            mi = asset_tools.create_asset(asset_name, MATERIAL_FOLDER, unreal.MaterialInstanceConstant, factory)
            if mi:
                unreal.MaterialEditingLibrary.set_material_instance_parent(mi, base)
                unreal.MaterialEditingLibrary.set_material_instance_vector_parameter_value(
                    mi, "Color", unreal.LinearColor(r, g, b, 1.0)
                )
                unreal.MaterialEditingLibrary.update_material_instance(mi)
                unreal.EditorAssetLibrary.save_loaded_asset(mi)
        materials[name] = mi or base

    return materials


def spawn_environment(actor_sub, area_id):
    folder = f"{area_id}/environment"

    sun = actor_sub.spawn_actor_from_class(
        unreal.DirectionalLight,
        unreal.Vector(0.0, 0.0, 4000.0),
        unreal.Rotator(0.0, -55.0, -35.0),
    )
    sun.set_actor_label(f"{area_id}_sun")
    sun.set_folder_path(folder)
    sun_comp = sun.get_editor_property("light_component")
    sun_comp.set_mobility(unreal.ComponentMobility.MOVABLE)
    sun_comp.set_intensity(3.5)

    sky = actor_sub.spawn_actor_from_class(unreal.SkyLight, unreal.Vector(0.0, 0.0, 4200.0))
    sky.set_actor_label(f"{area_id}_skylight")
    sky.set_folder_path(folder)
    sky_comp = sky.get_editor_property("light_component")
    sky_comp.set_mobility(unreal.ComponentMobility.MOVABLE)
    sky_comp.set_editor_property("real_time_capture", True)

    atmo = actor_sub.spawn_actor_from_class(unreal.SkyAtmosphere, unreal.Vector(0.0, 0.0, 4400.0))
    atmo.set_actor_label(f"{area_id}_atmosphere")
    atmo.set_folder_path(folder)


def main():
    if len(sys.argv) < 3:
        raise RuntimeError("Usage: import_area.py <manifest.json> <map_asset_path>")

    manifest_path = sys.argv[1]
    map_path = sys.argv[2]

    with open(manifest_path, "r", encoding="utf-8") as f:
        manifest = json.load(f)

    area_id = manifest["areaId"]
    level_sub = unreal.get_editor_subsystem(unreal.LevelEditorSubsystem)
    actor_sub = unreal.get_editor_subsystem(unreal.EditorActorSubsystem)

    rel_map = map_path[len("/Game/"):] if map_path.startswith("/Game/") else map_path.lstrip("/")
    map_file = os.path.join(unreal.Paths.project_content_dir(), f"{rel_map}.umap")

    if os.path.exists(map_file):
        if not level_sub.load_level(map_path):
            raise RuntimeError(f"Could not load existing level at {map_path}")
        for existing in list(actor_sub.get_all_level_actors()):
            if isinstance(
                existing,
                (
                    unreal.StaticMeshActor,
                    unreal.PlayerStart,
                    unreal.Light,
                    unreal.SkyLight,
                    unreal.SkyAtmosphere,
                ),
            ):
                actor_sub.destroy_actor(existing)
    else:
        if not level_sub.new_level(map_path):
            raise RuntimeError(f"Could not create new level at {map_path}")

    meshes = {}
    for key, path in SHAPES.items():
        mesh = unreal.load_asset(path)
        if not mesh:
            raise RuntimeError(f"Missing engine shape mesh: {path}")
        meshes[key] = mesh

    materials = get_greybox_materials()
    spawn_environment(actor_sub, area_id)

    spawned_boxes = 0
    min_pt = [float("inf"), float("inf"), float("inf")]
    max_pt = [float("-inf"), float("-inf"), float("-inf")]

    for item in manifest["actors"]:
        cx, cy, cz = item["center"]
        sx, sy, sz = item["size"]
        if sx <= 0 or sy <= 0 or sz <= 0:
            raise RuntimeError(f"Non-positive size on {item['label']}: {item['size']}")

        actor = actor_sub.spawn_actor_from_class(
            unreal.StaticMeshActor,
            unreal.Vector(float(cx), float(cy), float(cz)),
            unreal.Rotator(0.0, 0.0, 0.0),
        )
        comp = actor.get_editor_property("static_mesh_component")
        comp.set_mobility(unreal.ComponentMobility.STATIC)
        comp.set_static_mesh(meshes[item["shape"]])
        mat = materials.get(item.get("material", "stone"))
        if mat:
            comp.set_material(0, mat)
        comp.set_collision_profile_name("BlockAll")
        actor.set_actor_scale3d(unreal.Vector(sx / 100.0, sy / 100.0, sz / 100.0))
        actor.set_actor_label(item["label"])
        actor.set_folder_path(item["folder"])

        spawned_boxes += 1
        min_pt[0] = min(min_pt[0], cx - sx / 2.0)
        min_pt[1] = min(min_pt[1], cy - sy / 2.0)
        min_pt[2] = min(min_pt[2], cz - sz / 2.0)
        max_pt[0] = max(max_pt[0], cx + sx / 2.0)
        max_pt[1] = max(max_pt[1], cy + sy / 2.0)
        max_pt[2] = max(max_pt[2], cz + sz / 2.0)

    ps = manifest["playerStart"]
    px, py, pz = ps["at"]
    start_actor = actor_sub.spawn_actor_from_class(
        unreal.PlayerStart,
        unreal.Vector(float(px), float(py), float(pz)),
        unreal.Rotator(0.0, 0.0, float(ps["yaw"])),
    )
    start_actor.set_actor_label(ps["label"])
    start_actor.set_folder_path(ps["folder"])

    spawned_lights = 0
    for light in manifest.get("lights", []):
        lx, ly, lz = light["at"]
        la = actor_sub.spawn_actor_from_class(
            unreal.PointLight,
            unreal.Vector(float(lx), float(ly), float(lz)),
        )
        la.set_actor_label(light["label"])
        la.set_folder_path(light["folder"])
        lc = la.get_editor_property("point_light_component")
        lc.set_mobility(unreal.ComponentMobility.STATIC)
        lc.set_light_color(hex_to_linear_color(light.get("color", "#ffaa55")))
        lc.set_attenuation_radius(float(light.get("rangeCm", 1200.0)))
        lc.set_intensity(800.0)
        spawned_lights += 1

    if not level_sub.save_current_level():
        raise RuntimeError(f"Failed to save level {map_path}")

    # Verify spawned actors in the saved world
    all_actors = actor_sub.get_all_level_actors()
    static_meshes = [a for a in all_actors if isinstance(a, unreal.StaticMeshActor)]
    player_starts = [a for a in all_actors if isinstance(a, unreal.PlayerStart)]
    sky_lights = [a for a in all_actors if isinstance(a, unreal.SkyLight)]
    if len(static_meshes) != spawned_boxes:
        raise RuntimeError(f"Expected {spawned_boxes} StaticMeshActors, found {len(static_meshes)}")
    if len(player_starts) != 1:
        raise RuntimeError(f"Expected 1 PlayerStart, found {len(player_starts)}")
    if len(sky_lights) != 1:
        raise RuntimeError(f"Expected 1 SkyLight, found {len(sky_lights)}")
    for a in static_meshes:
        comp = a.get_editor_property("static_mesh_component")
        if comp.get_collision_profile_name() != "BlockAll":
            raise RuntimeError(f"Actor {a.get_actor_label()} missing BlockAll collision")
        scale = a.get_actor_scale3d()
        if scale.x <= 0 or scale.y <= 0 or scale.z <= 0:
            raise RuntimeError(f"Actor {a.get_actor_label()} has non-positive scale {scale}")

    span = [round(max_pt[i] - min_pt[i], 1) for i in range(3)]
    result = {
        "mapPath": map_path,
        "areaId": area_id,
        "actors": spawned_boxes,
        "lights": spawned_lights,
        "spanCm": span,
        "playerStart": {"at": [px, py, pz], "yaw": ps["yaw"]},
    }
    with open(f"{manifest_path}.result.json", "w", encoding="utf-8") as f:
        json.dump(result, f, indent=2)
    unreal.log(
        f"export-unreal: saved {map_path} | area={area_id} | actors={spawned_boxes} | "
        f"lights={spawned_lights} | span_cm={span} | player_start=({px}, {py}, {pz}) yaw={ps['yaw']}"
    )


if __name__ == "__main__":
    main()
