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

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from reexport import plan_changes, sources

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
                val = next((spawned_by_id.get(a["target"]) for a in item["actions"]), None)
            elif field in item:
                val = item[field]
            else:
                continue
        if isinstance(val, list) and len(val) == 3 and all(isinstance(x, (int, float)) for x in val):
            val = vec3(val)
        # "Motion.MoveSeconds" is a field of a struct, which is read and written whole.
        *outer, name = [to_ue_prop_name(part) for part in prop_name.split(".")]
        if outer:
            struct = actor.get_editor_property(outer[0])
            struct.set_editor_property(name, val)
            actor.set_editor_property(outer[0], struct)
        else:
            actor.set_editor_property(name, val)


def switch_actions(items, spawned_by_id, move_key):
    moves = {
        "open": unreal.LevelDesignMove.OPEN,
        "close": unreal.LevelDesignMove.CLOSE,
        "closed": unreal.LevelDesignMove.CLOSE,
        "toggle": unreal.LevelDesignMove.TOGGLE,
    }
    out = []
    for item in items:
        action = unreal.LevelDesignAction()
        action.set_editor_property("target", spawned_by_id[item["target"]])
        action.set_editor_property("move", moves[item[move_key]])
        out.append(action)
    return out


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


def snapshot(actor):
    transform = actor.get_actor_transform()
    state = {
        "path": actor.get_path_name(),
        "class": actor.get_class().get_path_name(),
        "folder": str(actor.get_folder_path()),
        "tags": [str(tag) for tag in actor.tags],
        "transform": [round(v, 4) for part in (transform.translation, transform.rotation, transform.scale3d)
                      for v in part.to_tuple()],
    }
    if isinstance(actor, unreal.StaticMeshActor):
        mesh = actor.static_mesh_component
        state["mesh"] = mesh.static_mesh.get_path_name() if mesh.static_mesh else None
        state["materials"] = [m.get_path_name() if m else None for m in mesh.get_materials()]
        state["collision"] = str(mesh.get_collision_profile_name())
    if isinstance(actor, unreal.Light):
        state["intensity"] = actor.light_component.get_editor_property("intensity")
    return state


def write_json(path, data):
    with open(path + ".tmp", "w", encoding="utf-8") as f:
        json.dump(data, f, indent=2)
    os.replace(path + ".tmp", path)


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

    preview = "preview" in sys.argv[3:]
    baseline = os.path.join(unreal.Paths.project_saved_dir(), "LevelDesign", rel_map + ".baseline.json")
    incoming = sources(manifest)
    previous = {}
    existing = {}
    conflicts = []
    exists = os.path.exists(map_file)
    if exists:
        if not level_sub.load_level(map_path):
            raise RuntimeError(f"Could not load existing level at {map_path}")
        if not os.path.isfile(baseline):
            conflicts.append("Existing map has no baseline. Export to a fresh --map.")
        else:
            with open(baseline, encoding="utf-8") as f:
                saved = json.load(f)
            if saved["areaId"] != area_id or saved["mapPath"] != map_path:
                conflicts.append("Map belongs to another export")
            previous = saved["actors"]
        for actor in actor_sub.get_all_level_actors():
            label = actor.get_actor_label()
            if label in incoming or label in previous:
                if label in existing:
                    conflicts.append(f"{label}: duplicate Unreal label")
                existing[label] = actor
    current = {label: snapshot(actor) for label, actor in existing.items()}
    changes = plan_changes(previous, current, incoming)
    changes["conflicts"].extend(conflicts)
    result_path = manifest_path + ".result.json"
    if preview or changes["conflicts"]:
        write_json(result_path, {"mapPath": map_path, "changes": changes})
        return
    if not exists and not level_sub.new_level(map_path):
        raise RuntimeError(f"Could not create new level at {map_path}")
    for label in changes["remove"] + changes["replace"]:
        if not actor_sub.destroy_actor(existing[label]):
            raise RuntimeError(f"Could not remove {label}")
    keep = set(changes["keep"])

    # Apply optional WorldSettings GameMode override so TestGame plays as a walking character
    gm_binding = classes.get("gameMode")
    if not exists and gm_binding and gm_binding.get("class"):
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
    if not exists:
        spawn_environment(actor_sub, area_id)

    spawned_by_id = {}
    # 1. Static geometry & props
    for item in manifest["actors"]:
        if item["label"] in keep:
            spawned_by_id[item["pieceId"]] = existing[item["label"]]
            continue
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

    # 2. Moving doors & drawbridges
    for door in manifest.get("doors", []):
        if door["label"] in keep:
            spawned_by_id[door["pieceId"]] = existing[door["label"]]
            continue
        binding = classes.get(door["kind"]) or classes.get("door")
        cls_path = binding.get("class") if binding else None
        cls = load_actor_class(cls_path)
        mat = materials.get(door.get("material", "stone"))

        if cls:
            loc = door["hingePivot"] if door["mode"] == "hinge" and door.get("hingePivot") else door["closedCenter"]
            yaw = 0.0
            if binding.get("placement") == "base":
                loc, yaw = door["baseAt"], float(door["baseYaw"])
            actor = actor_sub.spawn_actor_from_class(cls, vec3(loc), unreal.Rotator(0.0, 0.0, yaw))
            if is_builtin_class(cls_path, "LevelDesignDoor"):
                actor.set_editor_property("move_duration", float(door["seconds"]))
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

    # 3. Lifts
    for lift in manifest.get("lifts", []):
        if lift["label"] in keep:
            spawned_by_id[lift["id"]] = existing[lift["label"]]
            continue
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
        else:
            unreal.log_warning(f"export-unreal: lift class not found ({cls_path}); skipping {lift['label']}")

    # 4. Switches (levers & triggers) — spawned after doors so TargetActor can be wired directly
    for sw in manifest.get("switches", []):
        if sw["label"] in keep:
            spawned_by_id[sw["id"]] = existing[sw["label"]]
            continue
        binding = classes.get(sw["kind"])
        cls_path = binding.get("class") if binding else None
        cls = load_actor_class(cls_path)
        mat = materials.get(sw.get("material", "iron"))

        if cls:
            actor = actor_sub.spawn_actor_from_class(cls, vec3(sw["at"]), unreal.Rotator(0.0, 0.0, 0.0))
            if is_builtin_class(cls_path, "LevelDesignSwitch"):
                actor.set_editor_property("prompt_label", sw.get("promptLabel", sw["label"]))
                actor.set_editor_property("is_trigger", sw["kind"] == "trigger")
                actor.set_editor_property("step_on", sw["kind"] in ("plate", "zone"))
                actor.set_editor_property("invisible", sw["kind"] == "zone")
                if "radiusCm" in sw:
                    actor.set_editor_property("radius", float(sw["radiusCm"]))
                actor.set_editor_property("actions", switch_actions(sw["actions"], spawned_by_id, "to"))
                actor.set_editor_property("needs", switch_actions(sw["needs"], spawned_by_id, "is"))
                if mat:
                    actor.set_editor_property("switch_material", mat)
                actor.rebuild()
            apply_mapped_properties(actor, binding, sw, spawned_by_id)
            actor.set_actor_label(sw["label"])
            actor.set_folder_path(sw["folder"])
            tag_exported(actor)
            spawned_by_id[sw["id"]] = actor
        else:
            unreal.log_warning(f"export-unreal: switch class not found ({cls_path}); skipping {sw['label']}")

    # 5. Climbable ladders
    for lad in manifest.get("ladders", []):
        if lad["label"] in keep:
            spawned_by_id[lad["pieceId"]] = existing[lad["label"]]
            continue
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
        else:
            unreal.log_warning(f"export-unreal: ladder class not found ({cls_path}); falling back to StaticMeshActor for {lad['label']}")
            center = [lad["at"][0], lad["at"][1], lad["at"][2] + lad["heightCm"] / 2.0]
            actor = spawn_fallback_box(actor_sub, center, [lad["widthCm"], 16.0, lad["heightCm"]], lad["label"], lad["folder"], meshes, mat)
            spawned_by_id[lad["pieceId"]] = actor

    # 6. Optional parametric stairs (when classes.stairs is mapped by a game)
    for st in manifest.get("stairs", []):
        if st["label"] in keep:
            spawned_by_id[st["pieceId"]] = existing[st["label"]]
            continue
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

    # 7. PlayerStart
    ps = manifest["playerStart"]
    px, py, pz = ps["at"]
    if ps["label"] not in keep:
        start_actor = actor_sub.spawn_actor_from_class(
            unreal.PlayerStart,
            unreal.Vector(float(px), float(py), float(pz)),
            unreal.Rotator(0.0, 0.0, float(ps["yaw"])),
        )
        start_actor.set_actor_label(ps["label"])
        start_actor.set_folder_path(ps["folder"])
        tag_exported(start_actor)

    # 8. Lights
    for light in manifest.get("lights", []):
        if light["label"] in keep:
            continue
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

    actors = {}
    for actor in actor_sub.get_all_level_actors():
        label = actor.get_actor_label()
        if label in incoming:
            if label in actors or EXPORT_TAG not in map(str, actor.tags):
                raise RuntimeError(f"Ambiguous ownership: {label}")
            actors[label] = {"state": snapshot(actor), "source": incoming[label]}
    if actors.keys() != incoming.keys():
        raise RuntimeError(f"Missing exported actors: {incoming.keys() - actors.keys()}")
    os.makedirs(os.path.dirname(baseline), exist_ok=True)
    if not level_sub.save_current_level():
        raise RuntimeError(f"Failed to save level {map_path}")
    write_json(baseline, {"mapPath": map_path, "areaId": area_id, "actors": actors})
    write_json(result_path, {"mapPath": map_path, "changes": changes})


if __name__ == "__main__":
    main()
