"""
Imports a level-design UnrealManifest JSON into an Unreal Engine level,
including generic moving interactives (lift, door/drawbridge, switch, ladder)
and optional game-specific class mappings.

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
EXPORT_TAG = "LevelDesignExported"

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


def vec3(v):
    return unreal.Vector(float(v[0]), float(v[1]), float(v[2]))


def tag_exported(actor):
    tags = list(actor.tags)
    if EXPORT_TAG not in [str(t) for t in tags]:
        tags.append(unreal.Name(EXPORT_TAG))
        actor.tags = tags


def load_actor_class(class_path):
    if not class_path:
        return None
    if class_path.startswith("/Game/"):
        cls = unreal.EditorAssetLibrary.load_blueprint_class(class_path)
        if cls:
            return cls
    return unreal.load_class(None, class_path)


def is_builtin_class(class_path, name):
    return class_path == f"/Script/LevelDesignRuntime.{name}"


def to_ue_prop_name(name):
    """Converts C++ UPROPERTY names (e.g. TopOffset, bStartOpen) to Unreal Python snake_case."""
    if "_" in name and name == name.lower():
        return name
    s = name[1:] if len(name) > 1 and name[0] == "b" and name[1].isupper() else name
    out = []
    for i, ch in enumerate(s):
        if ch.isupper() and i > 0 and (s[i - 1].islower() or (i + 1 < len(s) and s[i + 1].islower())):
            out.append("_")
        out.append(ch.lower())
    return "".join(out)


def apply_mapped_properties(actor, binding, item, spawned_by_id):
    props = (binding or {}).get("properties") or {}
    for prop_name, raw_val in props.items():
        val = raw_val
        if isinstance(raw_val, str) and raw_val.startswith("$"):
            field = raw_val[1:]
            if field == "targetActor":
                val = spawned_by_id.get(item.get("opens"))
            elif field in item:
                val = item[field]
            else:
                continue
        if isinstance(val, list) and len(val) == 3 and all(isinstance(x, (int, float)) for x in val):
            val = vec3(val)
        actor.set_editor_property(to_ue_prop_name(prop_name), val)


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
    tag_exported(sun)
    sun_comp = sun.get_editor_property("light_component")
    sun_comp.set_mobility(unreal.ComponentMobility.MOVABLE)
    sun_comp.set_intensity(3.5)

    sky = actor_sub.spawn_actor_from_class(unreal.SkyLight, unreal.Vector(0.0, 0.0, 4200.0))
    sky.set_actor_label(f"{area_id}_skylight")
    sky.set_folder_path(folder)
    tag_exported(sky)
    sky_comp = sky.get_editor_property("light_component")
    sky_comp.set_mobility(unreal.ComponentMobility.MOVABLE)
    sky_comp.set_editor_property("real_time_capture", True)

    atmo = actor_sub.spawn_actor_from_class(unreal.SkyAtmosphere, unreal.Vector(0.0, 0.0, 4400.0))
    atmo.set_actor_label(f"{area_id}_atmosphere")
    atmo.set_folder_path(folder)
    tag_exported(atmo)


def spawn_fallback_box(actor_sub, center, size, label, folder, meshes, mat):
    actor = actor_sub.spawn_actor_from_class(
        unreal.StaticMeshActor,
        vec3(center),
        unreal.Rotator(0.0, 0.0, 0.0),
    )
    comp = actor.get_editor_property("static_mesh_component")
    comp.set_mobility(unreal.ComponentMobility.STATIC)
    comp.set_static_mesh(meshes["cube"])
    if mat:
        comp.set_material(0, mat)
    comp.set_collision_profile_name("BlockAll")
    actor.set_actor_scale3d(unreal.Vector(size[0] / 100.0, size[1] / 100.0, size[2] / 100.0))
    actor.set_actor_label(label)
    actor.set_folder_path(folder)
    tag_exported(actor)
    return actor


def main():
    if len(sys.argv) < 3:
        raise RuntimeError("Usage: import_area.py <manifest.json> <map_asset_path>")

    manifest_path = sys.argv[1]
    map_path = sys.argv[2]

    with open(manifest_path, "r", encoding="utf-8") as f:
        manifest = json.load(f)

    area_id = manifest["areaId"]
    classes = manifest.get("classes", {})
    level_sub = unreal.get_editor_subsystem(unreal.LevelEditorSubsystem)
    actor_sub = unreal.get_editor_subsystem(unreal.EditorActorSubsystem)
    world_sub = unreal.get_editor_subsystem(unreal.UnrealEditorSubsystem)

    rel_map = map_path[len("/Game/"):] if map_path.startswith("/Game/") else map_path.lstrip("/")
    map_file = os.path.join(unreal.Paths.project_content_dir(), f"{rel_map}.umap")

    if os.path.exists(map_file):
        if not level_sub.load_level(map_path):
            raise RuntimeError(f"Could not load existing level at {map_path}")
        for existing in list(actor_sub.get_all_level_actors()):
            has_tag = any(str(t) == EXPORT_TAG for t in existing.tags)
            if has_tag or isinstance(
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

    # Apply optional WorldSettings GameMode override so TestGame plays as a walking character
    gm_binding = classes.get("gameMode")
    if gm_binding and gm_binding.get("class"):
        gm_cls = load_actor_class(gm_binding["class"])
        if gm_cls:
            world = world_sub.get_editor_world()
            if world:
                ws = world.get_world_settings()
                if ws:
                    ws.set_editor_property("default_game_mode", gm_cls)
        else:
            unreal.log_warning(f"export-unreal: gameMode class not found: {gm_binding['class']}")

    meshes = {}
    for key, path in SHAPES.items():
        mesh = unreal.load_asset(path)
        if not mesh:
            raise RuntimeError(f"Missing engine shape mesh: {path}")
        meshes[key] = mesh

    materials = get_greybox_materials()
    spawn_environment(actor_sub, area_id)

    spawned_by_id = {}
    spawned_boxes = 0
    min_pt = [float("inf"), float("inf"), float("inf")]
    max_pt = [float("-inf"), float("-inf"), float("-inf")]

    def track_bounds(center, size):
        for i in range(3):
            min_pt[i] = min(min_pt[i], center[i] - size[i] / 2.0)
            max_pt[i] = max(max_pt[i], center[i] + size[i] / 2.0)

    # 1. Static geometry & props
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
        tag_exported(actor)

        spawned_by_id[item["pieceId"]] = actor
        spawned_boxes += 1
        track_bounds((cx, cy, cz), (sx, sy, sz))

    # 2. Moving doors & drawbridges
    spawned_doors = 0
    for door in manifest.get("doors", []):
        binding = classes.get(door["kind"]) or classes.get("door")
        cls_path = binding.get("class") if binding else None
        cls = load_actor_class(cls_path)
        mat = materials.get(door.get("material", "stone"))

        if cls:
            loc = door["hingePivot"] if door["mode"] == "hinge" and door.get("hingePivot") else door["closedCenter"]
            actor = actor_sub.spawn_actor_from_class(cls, vec3(loc), unreal.Rotator(0.0, 0.0, 0.0))
            if is_builtin_class(cls_path, "LevelDesignDoor"):
                is_hinge = door["mode"] == "hinge" and bool(door.get("hingePivot"))
                actor.set_editor_property("hinge_mode", is_hinge)
                actor.set_editor_property("closed_size", vec3(door["closedSize"]))
                actor.set_editor_property("open_size", vec3(door["openSize"]))
                if is_hinge:
                    cc, hp = door["closedCenter"], door["hingePivot"]
                    actor.set_editor_property(
                        "closed_mesh_offset",
                        unreal.Vector(cc[0] - hp[0], cc[1] - hp[1], cc[2] - hp[2]),
                    )
                    actor.set_editor_property("hinge_axis", vec3(door["hingeAxis"]))
                    actor.set_editor_property("hinge_angle_deg", float(door["hingeAngleDeg"]))
                else:
                    cc, oc = door["closedCenter"], door["openCenter"]
                    actor.set_editor_property(
                        "open_offset",
                        unreal.Vector(oc[0] - cc[0], oc[1] - cc[1], oc[2] - cc[2]),
                    )
                if mat:
                    actor.set_editor_property("door_material", mat)
                actor.rebuild()
            apply_mapped_properties(actor, binding, door, spawned_by_id)
            actor.set_actor_label(door["label"])
            actor.set_folder_path(door["folder"])
            tag_exported(actor)
        else:
            unreal.log_warning(f"export-unreal: door class not found ({cls_path}); falling back to StaticMeshActor for {door['label']}")
            actor = spawn_fallback_box(actor_sub, door["closedCenter"], door["closedSize"], door["label"], door["folder"], meshes, mat)

        spawned_by_id[door["pieceId"]] = actor
        spawned_doors += 1
        track_bounds(door["closedCenter"], door["closedSize"])

    # 3. Lifts
    spawned_lifts = 0
    for lift in manifest.get("lifts", []):
        binding = classes.get("lift")
        cls_path = binding.get("class") if binding else None
        cls = load_actor_class(cls_path)
        mat = materials.get(lift.get("material", "step"))

        if cls:
            actor = actor_sub.spawn_actor_from_class(cls, vec3(lift["start"]), unreal.Rotator(0.0, 0.0, 0.0))
            if is_builtin_class(cls_path, "LevelDesignLift"):
                actor.set_editor_property("travel_offset", vec3(lift["travelOffset"]))
                actor.set_editor_property("platform_size", vec3(lift["platformSize"]))
                actor.set_editor_property("travel_speed", float(lift.get("travelSpeedCmS", 350.0)))
                if mat:
                    actor.set_editor_property("platform_material", mat)
                actor.rebuild()
            apply_mapped_properties(actor, binding, lift, spawned_by_id)
            actor.set_actor_label(lift["label"])
            actor.set_folder_path(lift["folder"])
            tag_exported(actor)
            spawned_by_id[lift["id"]] = actor
            spawned_lifts += 1
        else:
            unreal.log_warning(f"export-unreal: lift class not found ({cls_path}); skipping {lift['label']}")

    # 4. Switches (levers & triggers) — spawned after doors so TargetActor can be wired directly
    spawned_switches = 0
    for sw in manifest.get("switches", []):
        binding = classes.get(sw["kind"])
        cls_path = binding.get("class") if binding else None
        cls = load_actor_class(cls_path)
        mat = materials.get(sw.get("material", "iron"))

        if cls:
            actor = actor_sub.spawn_actor_from_class(cls, vec3(sw["at"]), unreal.Rotator(0.0, 0.0, 0.0))
            if is_builtin_class(cls_path, "LevelDesignSwitch"):
                actor.set_editor_property("prompt_label", sw.get("promptLabel", sw["label"]))
                actor.set_editor_property("is_trigger", sw["kind"] == "trigger")
                target = spawned_by_id.get(sw.get("opens"))
                if target:
                    actor.set_editor_property("target_actor", target)
                if sw.get("opens"):
                    actor.set_editor_property("target_actor_label", sw["opens"])
                if mat:
                    actor.set_editor_property("switch_material", mat)
                actor.rebuild()
            apply_mapped_properties(actor, binding, sw, spawned_by_id)
            actor.set_actor_label(sw["label"])
            actor.set_folder_path(sw["folder"])
            tag_exported(actor)
            spawned_by_id[sw["id"]] = actor
            spawned_switches += 1
        else:
            unreal.log_warning(f"export-unreal: switch class not found ({cls_path}); skipping {sw['label']}")

    # 5. Climbable ladders
    spawned_ladders = 0
    for lad in manifest.get("ladders", []):
        binding = classes.get("ladder")
        cls_path = binding.get("class") if binding else None
        cls = load_actor_class(cls_path)
        mat = materials.get(lad.get("material", "wood"))

        if cls:
            actor = actor_sub.spawn_actor_from_class(
                cls,
                vec3(lad["at"]),
                unreal.Rotator(0.0, 0.0, float(lad["yaw"])),
            )
            if is_builtin_class(cls_path, "LevelDesignLadder"):
                actor.set_editor_property("height", float(lad["heightCm"]))
                actor.set_editor_property("width", float(lad["widthCm"]))
                if mat:
                    actor.set_editor_property("ladder_material", mat)
                actor.rebuild()
            apply_mapped_properties(actor, binding, lad, spawned_by_id)
            actor.set_actor_label(lad["label"])
            actor.set_folder_path(lad["folder"])
            tag_exported(actor)
            spawned_by_id[lad["pieceId"]] = actor
            spawned_ladders += 1
        else:
            unreal.log_warning(f"export-unreal: ladder class not found ({cls_path}); falling back to StaticMeshActor for {lad['label']}")
            center = [lad["at"][0], lad["at"][1], lad["at"][2] + lad["heightCm"] / 2.0]
            actor = spawn_fallback_box(actor_sub, center, [lad["widthCm"], 16.0, lad["heightCm"]], lad["label"], lad["folder"], meshes, mat)
            spawned_by_id[lad["pieceId"]] = actor
            spawned_ladders += 1

    # 6. Optional parametric stairs (when classes.stairs is mapped by a game)
    spawned_stairs = 0
    for st in manifest.get("stairs", []):
        binding = classes.get("stairs")
        cls_path = binding.get("class") if binding else None
        cls = load_actor_class(cls_path)
        if not cls:
            raise RuntimeError(f"Mapped stairs class not found: {cls_path}")
        actor = actor_sub.spawn_actor_from_class(
            cls,
            vec3(st["at"]),
            unreal.Rotator(0.0, 0.0, float(st["yaw"])),
        )
        apply_mapped_properties(actor, binding, st, spawned_by_id)
        actor.set_actor_label(st["label"])
        actor.set_folder_path(st["folder"])
        tag_exported(actor)
        spawned_by_id[st["pieceId"]] = actor
        spawned_stairs += 1

    # 7. PlayerStart
    ps = manifest["playerStart"]
    px, py, pz = ps["at"]
    start_actor = actor_sub.spawn_actor_from_class(
        unreal.PlayerStart,
        unreal.Vector(float(px), float(py), float(pz)),
        unreal.Rotator(0.0, 0.0, float(ps["yaw"])),
    )
    start_actor.set_actor_label(ps["label"])
    start_actor.set_folder_path(ps["folder"])
    tag_exported(start_actor)

    # 8. Lights
    spawned_lights = 0
    for light in manifest.get("lights", []):
        lx, ly, lz = light["at"]
        la = actor_sub.spawn_actor_from_class(
            unreal.PointLight,
            unreal.Vector(float(lx), float(ly), float(lz)),
        )
        la.set_actor_label(light["label"])
        la.set_folder_path(light["folder"])
        tag_exported(la)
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
    player_starts = [a for a in all_actors if isinstance(a, unreal.PlayerStart)]
    sky_lights = [a for a in all_actors if isinstance(a, unreal.SkyLight)]
    if len(player_starts) != 1:
        raise RuntimeError(f"Expected 1 PlayerStart, found {len(player_starts)}")
    if len(sky_lights) != 1:
        raise RuntimeError(f"Expected 1 SkyLight, found {len(sky_lights)}")

    span = [round(max_pt[i] - min_pt[i], 1) for i in range(3)]
    result = {
        "mapPath": map_path,
        "areaId": area_id,
        "actors": spawned_boxes,
        "doors": spawned_doors,
        "lifts": spawned_lifts,
        "switches": spawned_switches,
        "ladders": spawned_ladders,
        "stairs": spawned_stairs,
        "lights": spawned_lights,
        "spanCm": span,
        "playerStart": {"at": [px, py, pz], "yaw": ps["yaw"]},
    }
    with open(f"{manifest_path}.result.json", "w", encoding="utf-8") as f:
        json.dump(result, f, indent=2)
    unreal.log(
        f"export-unreal: saved {map_path} | area={area_id} | static={spawned_boxes} | "
        f"doors={spawned_doors} | lifts={spawned_lifts} | switches={spawned_switches} | "
        f"ladders={spawned_ladders} | stairs={spawned_stairs} | lights={spawned_lights} | span_cm={span}"
    )


if __name__ == "__main__":
    main()
