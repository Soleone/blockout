"""
Walks an exported Unreal level using real Chaos capsule sweeps for a player body.

Usage (headless editor boot so Chaos physics is initialized):
  UnrealEditor-Cmd.exe <Project.uproject> /Game/LevelDesign/Lvl_SunkenBell \
    -ExecCmds="py <path>/walk_area.py <plan.json> <result.json>" \
    -nullrhi -unattended -nosplash -nop4 -stdout
"""

import json
import math
import sys
import unreal

GRAVITY_CM_S2 = 980.0
WALKABLE_FLOOR_Z = math.cos(math.radians(44.765))  # Unreal default WalkableFloorAngle
STEP_INCREMENT_CM = 15.0
JUMP_DT = 1.0 / 60.0
GROUND_SNAP_EPS = 2.0


def hit_info(hit):
    if not hit:
        return None
    t = hit.to_tuple()
    # HitResult tuple: blocking_hit(0), initial_overlap(1), time(2), distance(3),
    # location(4), impact_point(5), normal(6), impact_normal(7), phys_mat(8), hit_actor(9)
    actor = t[9]
    label = actor.get_actor_label() if actor else "unknown"
    return {
        "blocking": bool(t[0]),
        "initialOverlap": bool(t[1]),
        "time": float(t[2]),
        "location": [round(t[4].x, 1), round(t[4].y, 1), round(t[4].z, 1)],
        "impactPoint": [round(t[5].x, 1), round(t[5].y, 1), round(t[5].z, 1)],
        "normal": [round(t[6].x, 3), round(t[6].y, 3), round(t[6].z, 3)],
        "impactNormal": [round(t[7].x, 3), round(t[7].y, 3), round(t[7].z, 3)],
        "actor": label,
    }


def cap_trace(world, start, end, radius, half_height, ignore):
    hit = unreal.SystemLibrary.capsule_trace_single(
        world,
        unreal.Vector(float(start[0]), float(start[1]), float(start[2])),
        unreal.Vector(float(end[0]), float(end[1]), float(end[2])),
        float(radius),
        float(half_height),
        unreal.TraceTypeQuery.ECC_VISIBILITY,
        False,
        ignore,
        unreal.DrawDebugTrace.NONE,
        True,
    )
    return hit_info(hit)


def find_floor(world, x, y, foot_z, radius, half_height, max_down, ignore):
    """Sweeps the player capsule straight down to find walkable ground beneath foot_z.

    Starts slightly above foot_z (clamped by any ceiling) so a curved capsule edge
    near a stair riser does not false-trigger initialOverlap, and checks ImpactNormal.Z
    just like UCharacterMovementComponent::IsWalkable.
    """
    base_z = foot_z + half_height + GROUND_SNAP_EPS
    lift_cm = 12.0
    up_h = cap_trace(world, (x, y, base_z), (x, y, base_z + lift_cm), radius, half_height, ignore)
    start_z = (up_h["location"][2] - 1.0) if (up_h and up_h["blocking"] and not up_h["initialOverlap"]) else (base_z + lift_cm)
    end_z = foot_z + half_height - max_down
    h = cap_trace(world, (x, y, start_z), (x, y, end_z), radius, half_height, ignore)
    if not h or h["initialOverlap"]:
        return None
    if h["impactNormal"][2] < WALKABLE_FLOOR_Z:
        return None
    return {
        "footZ": round(h["location"][2] - half_height, 1),
        "actor": h["actor"],
        "normalZ": h["impactNormal"][2],
    }


def check_standable(world, x, y, foot_z, radius, half_height, ignore):
    """Checks if the player capsule fits without overlap and has headroom above foot_z."""
    center_z = foot_z + half_height + GROUND_SNAP_EPS
    # Tiny vertical trace detects initial overlap at center_z
    h = cap_trace(world, (x, y, center_z), (x, y, center_z + 1.0), radius, half_height, ignore)
    if h and h["blocking"]:
        return False, h["actor"]
    return True, None


def simulate_jump(world, start_x, start_y, start_foot_z, dx, dy, player, ignore):
    """Simulates a 60 Hz parabolic jump arc with Unreal gravity and capsule sweeps."""
    r = player["radiusCm"]
    hh = player["halfHeightCm"]
    speed = player["walkSpeedCmS"]
    jump_z = math.sqrt(2.0 * GRAVITY_CM_S2 * player["maxJumpHeightCm"])

    x, y = start_x, start_y
    z = start_foot_z + hh + GROUND_SNAP_EPS
    vz = jump_z
    max_t = 2.0
    t = 0.0
    peak_z = z - hh
    blocked_by = None

    while t < max_t:
        t += JUMP_DT
        nx = x + dx * speed * JUMP_DT
        ny = y + dy * speed * JUMP_DT
        nvz = vz - GRAVITY_CM_S2 * JUMP_DT
        nz = z + vz * JUMP_DT - 0.5 * GRAVITY_CM_S2 * JUMP_DT * JUMP_DT

        h = cap_trace(world, (x, y, z), (nx, ny, nz), r, hh, ignore)
        if h and h["blocking"]:
            loc = h["location"]
            if h["impactNormal"][2] >= WALKABLE_FLOOR_Z and nvz <= 0:
                landed_foot_z = round(loc[2] - hh, 1)
                dist = round(math.hypot(loc[0] - start_x, loc[1] - start_y), 1)
                return {
                    "ok": True,
                    "landedAt": [round(loc[0], 1), round(loc[1], 1), landed_foot_z],
                    "actor": h["actor"],
                    "distCm": dist,
                    "peakGainCm": round(peak_z - start_foot_z, 1),
                    "riseCm": round(landed_foot_z - start_foot_z, 1),
                }
            # Hit a wall or ceiling mid-jump
            blocked_by = h["actor"]
            # If ceiling hit while rising, cancel upward velocity and continue falling
            if h["normal"][2] < -0.5 and vz > 0:
                x, y, z = loc[0], loc[1], loc[2] - 1.0
                vz = 0.0
                continue
            return {
                "ok": False,
                "reason": f"hit {h['actor']} mid-jump at {loc}",
                "actor": h["actor"],
                "at": loc,
            }

        x, y, z = nx, ny, nz
        vz = nvz
        if z - hh > peak_z:
            peak_z = z - hh
        if z - hh < start_foot_z - 2500.0:
            break

    return {
        "ok": False,
        "reason": f"fell into void after {round(math.hypot(x - start_x, y - start_y), 1)} cm",
        "actor": blocked_by,
        "at": [round(x, 1), round(y, 1), round(z - hh, 1)],
    }


def walk_segment(world, seg, player, ignore_actors):
    """Walks a single route segment using step-up, drop-down, and jump capsule sweeps."""
    r = player["radiusCm"]
    hh = player["halfHeightCm"]
    max_step = player["maxStepCm"]

    fx, fy, fz = seg["from"]
    tx, ty, tz = seg["to"]
    total_xy = math.hypot(tx - fx, ty - fy)
    if total_xy < 1.0:
        return {"ok": True, "kind": "walk", "distCm": 0, "stepsUp": [], "jumps": [], "drops": [], "issues": []}

    dx = (tx - fx) / total_xy
    dy = (ty - fy) / total_xy

    # Ground at segment start
    start_floor = find_floor(world, fx, fy, fz, r, hh, max_step + 40.0, ignore_actors)
    if not start_floor:
        return {
            "ok": False,
            "kind": "walk",
            "distCm": round(total_xy, 1),
            "stepsUp": [],
            "jumps": [],
            "drops": [],
            "issues": [f"no walkable floor at segment start ({fx:.0f}, {fy:.0f}, {fz:.0f})"],
        }

    cur_x, cur_y = fx, fy
    cur_z = start_floor["footZ"]
    traveled = 0.0
    steps_up = []
    jumps = []
    drops = []
    issues = []

    fit_ok, fit_actor = check_standable(world, cur_x, cur_y, cur_z, r, hh, ignore_actors)
    if not fit_ok:
        issues.append(f"capsule overlaps {fit_actor} at start ({cur_x:.0f}, {cur_y:.0f}, {cur_z:.0f})")
        return {"ok": False, "kind": "walk", "distCm": round(total_xy, 1), "stepsUp": steps_up, "jumps": jumps, "drops": drops, "issues": issues}

    while traveled < total_xy - 1.0:
        step_dist = min(STEP_INCREMENT_CM, total_xy - traveled)
        nx = cur_x + dx * step_dist
        ny = cur_y + dy * step_dist
        cz = cur_z + hh + GROUND_SNAP_EPS

        # 1. Try horizontal capsule sweep at current height
        h = cap_trace(world, (cur_x, cur_y, cz), (nx, ny, cz), r, hh, ignore_actors)
        if h and h["blocking"]:
            # 2. Try Unreal CharacterMovement-style StepUp (up max_step, forward, down)
            up_hit = cap_trace(world, (cur_x, cur_y, cz), (cur_x, cur_y, cz + max_step), r, hh, ignore_actors)
            up_z = (up_hit["location"][2] - 1.0) if (up_hit and up_hit["blocking"]) else (cz + max_step)
            avail_up = up_z - cz
            if avail_up > 1.0:
                fwd_hit = cap_trace(world, (cur_x, cur_y, up_z), (nx, ny, up_z), r, hh, ignore_actors)
            else:
                fwd_hit = {"blocking": True, "actor": up_hit["actor"] if up_hit else h["actor"]}

            if not fwd_hit or not fwd_hit["blocking"]:
                land = find_floor(world, nx, ny, up_z - hh, r, hh, max_step + 10.0, ignore_actors)
                if land and (land["footZ"] - cur_z) <= max_step + 1.0:
                    gain = round(land["footZ"] - cur_z, 1)
                    if gain > 1.0:
                        steps_up.append({"at": [round(nx, 1), round(ny, 1), land["footZ"]], "heightCm": gain, "actor": land["actor"]})
                    cur_x, cur_y, cur_z = nx, ny, land["footZ"]
                    traveled += step_dist
                    continue

            issues.append(
                f"blocked by {h['actor']} at ({nx:.0f}, {ny:.0f}, {cur_z:.0f}) after {traveled:.0f}/{total_xy:.0f} cm"
            )
            break

        # 3. Horizontal move was clear; find floor below (nx, ny)
        fl = find_floor(world, nx, ny, cur_z, r, hh, max_step + 20.0, ignore_actors)
        if fl:
            drop = round(cur_z - fl["footZ"], 1)
            if drop > 1.0:
                drops.append({"at": [round(nx, 1), round(ny, 1), fl["footZ"]], "dropCm": drop, "actor": fl["actor"]})
            cur_x, cur_y, cur_z = nx, ny, fl["footZ"]
            traveled += step_dist
            continue

        # 4. No floor within step-down: check if there is a safe drop right below or if we need to jump a gap
        deep_fl = find_floor(world, nx, ny, cur_z, r, hh, 600.0, ignore_actors)
        # If target is at roughly the same Z (or higher), attempt a jump across the gap!
        if tz >= cur_z - 50.0:
            j = simulate_jump(world, cur_x, cur_y, cur_z, dx, dy, player, ignore_actors)
            jumps.append({"from": [round(cur_x, 1), round(cur_y, 1), cur_z], **j})
            if j["ok"]:
                lx, ly, lz = j["landedAt"]
                prog = (lx - fx) * dx + (ly - fy) * dy
                if prog <= traveled + 5.0:
                    issues.append(f"jump did not advance past gap at ({cur_x:.0f}, {cur_y:.0f}, {cur_z:.0f})")
                    break
                cur_x, cur_y, cur_z = lx, ly, lz
                traveled = min(total_xy, prog)
                continue
            else:
                issues.append(f"jump failed at ({cur_x:.0f}, {cur_y:.0f}, {cur_z:.0f}): {j['reason']}")
                break
        elif deep_fl:
            drop = round(cur_z - deep_fl["footZ"], 1)
            drops.append({"at": [round(nx, 1), round(ny, 1), deep_fl["footZ"]], "dropCm": drop, "actor": deep_fl["actor"]})
            cur_x, cur_y, cur_z = nx, ny, deep_fl["footZ"]
            traveled += step_dist
            continue
        else:
            issues.append(f"walked off into void at ({nx:.0f}, {ny:.0f}, {cur_z:.0f})")
            break

    # Check end Z alignment (within 60 cm of planned target Z)
    if not issues and abs(cur_z - tz) > 60.0:
        issues.append(f"ended at Z={cur_z:.0f} cm instead of planned Z={tz:.0f} cm")

    return {
        "ok": len(issues) == 0,
        "kind": "walk",
        "from": seg["from"],
        "to": seg["to"],
        "distCm": round(total_xy, 1),
        "endAt": [round(cur_x, 1), round(cur_y, 1), round(cur_z, 1)],
        "maxStepUpCm": max((s["heightCm"] for s in steps_up), default=0.0),
        "stepsUpCount": len(steps_up),
        "jumps": jumps,
        "maxDropCm": max((d["dropCm"] for d in drops), default=0.0),
        "issues": issues,
    }


def main():
    world_sub = unreal.get_editor_subsystem(unreal.UnrealEditorSubsystem)
    actor_sub = unreal.get_editor_subsystem(unreal.EditorActorSubsystem)
    world = world_sub.get_editor_world()

    try:
        if len(sys.argv) < 3:
            raise RuntimeError("Usage: walk_area.py <plan.json> <result.json>")

        plan_path = sys.argv[1]
        result_path = sys.argv[2]

        with open(plan_path, "r", encoding="utf-8") as f:
            plan = json.load(f)

        player = plan["player"]
        r = player["radiusCm"]
        hh = player["halfHeightCm"]

        all_actors = actor_sub.get_all_level_actors()
        by_label = {a.get_actor_label(): a for a in all_actors}

        # Read Unreal's default ACharacter body for comparison
        ch = actor_sub.spawn_actor_from_class(unreal.Character, unreal.Vector(0, 0, 10000), unreal.Rotator(0, 0, 0))
        ue_default_body = {}
        if ch:
            cap = ch.capsule_component
            mov = ch.character_movement
            ue_default_body = {
                "radiusCm": round(float(cap.get_unscaled_capsule_radius()), 1),
                "halfHeightCm": round(float(cap.get_unscaled_capsule_half_height()), 1),
                "heightCm": round(float(cap.get_unscaled_capsule_half_height()) * 2.0, 1),
                "maxStepCm": round(float(mov.max_step_height), 1),
                "walkSpeedCmS": round(float(mov.max_walk_speed), 1),
                "jumpZVelocityCmS": round(float(mov.jump_z_velocity), 1),
                "walkableFloorAngleDeg": round(float(mov.get_walkable_floor_angle()), 2),
            }
            actor_sub.destroy_actor(ch)

        # 1. Verify PlayerStart grounding and clearance
        ps = plan["playerStart"]
        ps_x, ps_y, ps_z = ps["at"]
        ps_floor = find_floor(world, ps_x, ps_y, ps_z - hh, r, hh, 150.0, [])
        ps_fit_ok, ps_fit_actor = check_standable(world, ps_x, ps_y, ps_floor["footZ"] if ps_floor else ps_z - hh, r, hh, [])
        player_start_check = {
            "at": ps["at"],
            "floorZ": ps_floor["footZ"] if ps_floor else None,
            "floorActor": ps_floor["actor"] if ps_floor else None,
            "fitsWithoutOverlap": ps_fit_ok,
            "overlapActor": ps_fit_actor,
            "ok": (ps_floor is not None) and ps_fit_ok,
        }

        # 2. Walk every route in TWO modes:
        #    - "asExported": literal static level as saved today (closed doors/drawbridge)
        #    - "doorsOpened": ignoring triggered doors (secret-door, drawbridge) to inspect what lies behind them
        interactive_pieces = [inter["opens"] for inter in plan.get("interactives", []) if inter.get("opens")]
        opened_ignore = [by_label[pid] for pid in interactive_pieces if pid in by_label]

        route_results = []
        for route in plan["routes"]:
            seg_reports = []
            for idx, seg in enumerate(route["segments"]):
                if seg["kind"] in ("lift", "ladder"):
                    # Verify whether start and end landings actually have walkable floor in Unreal
                    fx, fy, fz = seg["from"]
                    tx, ty, tz = seg["to"]
                    from_fl = find_floor(world, fx, fy, fz, r, hh, 80.0, opened_ignore)
                    to_fl = find_floor(world, tx, ty, tz, r, hh, 80.0, opened_ignore)
                    seg_reports.append({
                        "index": idx,
                        "kind": seg["kind"],
                        "interactiveId": seg.get("interactiveId"),
                        "from": seg["from"],
                        "to": seg["to"],
                        "asExported": {
                            "ok": False,
                            "issues": [f"{seg['kind']} ({seg.get('interactiveId')}) is static/not interactive yet (Step 3)"],
                        },
                        "landingCheck": {
                            "fromFloor": from_fl,
                            "toFloor": to_fl,
                        },
                    })
                    continue

                res_as_is = walk_segment(world, seg, player, [])
                res_opened = walk_segment(world, seg, player, opened_ignore) if not res_as_is["ok"] else res_as_is
                seg_reports.append({
                    "index": idx,
                    "kind": "walk",
                    "from": seg["from"],
                    "to": seg["to"],
                    "asExported": res_as_is,
                    "withDoorsIgnored": res_opened,
                })

            route_results.append({
                "id": route["id"],
                "kind": route["kind"],
                "segments": seg_reports,
            })

        # 3. Also test ascending EVERY staircase (bottom -> top)
        stair_checks = []
        for st in plan.get("stairs", []):
            # Start 40 cm before bottom step? Walk directly bottom -> top
            asc = walk_segment(world, {"from": st["bottom"], "to": st["top"], "kind": "walk"}, player, [])
            desc = walk_segment(world, {"from": st["top"], "to": st["bottom"], "kind": "walk"}, player, [])
            stair_checks.append({
                "id": st["id"],
                "riserCm": st["riserCm"],
                "steps": st["steps"],
                "ascendOk": asc["ok"],
                "ascendMaxStepCm": asc.get("maxStepUpCm", 0.0),
                "ascendIssues": asc.get("issues", []),
                "descendOk": desc["ok"],
                "descendMaxDropCm": desc.get("maxDropCm", 0.0),
                "descendIssues": desc.get("issues", []),
            })

        # 4. Verify Step 3 moving interactives in live Chaos physics (without saving the level)
        interactives_check = {}
        ws = world.get_world_settings() if world else None
        gm = ws.get_editor_property("default_game_mode") if ws else None
        interactives_check["gameMode"] = gm.get_name() if gm else None

        # 4a. Lifts: check floor at bottom, move to top, walk off onto upper landing
        lift_checks = []
        for inter in plan.get("interactives", []):
            if inter["kind"] != "lift" or not inter.get("to"):
                continue
            actor = by_label.get(inter["id"])
            if not actor or not hasattr(actor, "set_alpha_immediate"):
                lift_checks.append({"id": inter["id"], "ok": False, "issue": "not a playable lift actor"})
                continue
            sx, sy, sz = inter["at"]
            ex, ey, ez = inter["to"]
            actor.set_alpha_immediate(0.0)
            bottom_fl = find_floor(world, sx, sy, sz, r, hh, 80.0, [])
            actor.set_alpha_immediate(1.0)
            top_fl = find_floor(world, ex, ey, ez, r, hh, 80.0, [])
            # Find next walk segment leaving the lift top
            exit_walk = None
            for route in plan["routes"]:
                for seg in route["segments"]:
                    if seg["kind"] == "walk" and math.hypot(seg["from"][0] - ex, seg["from"][1] - ey) < 50.0 and abs(seg["from"][2] - ez) < 50.0:
                        exit_walk = walk_segment(world, seg, player, [])
                        break
            actor.set_alpha_immediate(0.0)
            lift_checks.append({
                "id": inter["id"],
                "bottomFloor": bottom_fl,
                "topFloor": top_fl,
                "topExitWalkOk": exit_walk["ok"] if exit_walk else None,
                "topExitIssues": exit_walk["issues"] if exit_walk else [],
                "ok": (bottom_fl is not None) and (top_fl is not None) and (exit_walk is None or exit_walk["ok"]),
            })
        interactives_check["lifts"] = lift_checks

        # 4b. Switches & doors: verify wiring, activate switch, open door, walk through/across
        switch_checks = []
        for inter in plan.get("interactives", []):
            if inter["kind"] not in ("lever", "trigger"):
                continue
            sw = by_label.get(inter["id"])
            target_id = inter.get("opens")
            door = by_label.get(target_id) if target_id else None
            if not sw or not hasattr(sw, "activate") or not door or not hasattr(door, "set_open_immediate"):
                switch_checks.append({"id": inter["id"], "opens": target_id, "ok": False, "issue": "missing playable switch or door"})
                continue
            wired = sw.get_editor_property("target_actor") == door
            was_closed = not door.is_open()
            activated = bool(sw.activate())
            now_open = bool(door.is_open())
            door.set_open_immediate(True)
            # Check if a walk segment crosses this door (e.g. drawbridge shortcut)
            cross_walk = None
            if target_id == "drawbridge":
                for route in plan["routes"]:
                    for seg in route["segments"]:
                        if seg["kind"] == "walk" and abs(seg["from"][0]) < 50 and abs(seg["to"][0]) < 50 and seg["from"][1] < 400 and seg["to"][1] > 1000:
                            cross_walk = walk_segment(world, seg, player, [])
                            break
            elif target_id == "secret-door":
                # Check doorway clearance right through north-wall opening
                doorway_ok, doorway_blocker = check_standable(world, 475.0, -1845.0, 0.0, r, hh, [])
                cross_walk = {"ok": doorway_ok, "issues": [] if doorway_ok else [f"blocked by {doorway_blocker}"]}
            door.set_open_immediate(False)
            switch_checks.append({
                "id": inter["id"],
                "opens": target_id,
                "wired": wired,
                "wasClosed": was_closed,
                "activated": activated,
                "doorOpened": now_open,
                "walkAfterOpenOk": cross_walk["ok"] if cross_walk else None,
                "walkAfterOpenIssues": cross_walk["issues"] if cross_walk else [],
                "ok": wired and was_closed and activated and now_open and (cross_walk is None or cross_walk["ok"]),
            })
        interactives_check["switches"] = switch_checks

        # 4c. Climbable ladders: verify actor and top exit floor
        ladder_checks = []
        for route in plan["routes"]:
            for seg in route["segments"]:
                if seg["kind"] != "ladder":
                    continue
                lid = seg.get("interactiveId")
                lad = by_label.get(lid) if lid else None
                if not lad or not hasattr(lad, "get_top_exit_location"):
                    ladder_checks.append({"id": lid, "ok": False, "issue": "not a playable ladder actor"})
                    continue
                top_exit = lad.get_top_exit_location()
                top_fl = find_floor(world, top_exit.x, top_exit.y, top_exit.z - hh, r, hh, 150.0, [])
                ladder_checks.append({
                    "id": lid,
                    "topExit": [round(top_exit.x, 1), round(top_exit.y, 1), round(top_exit.z, 1)],
                    "topExitFloor": top_fl,
                    "ok": top_fl is not None,
                })
        interactives_check["ladders"] = ladder_checks

        result = {
            "areaId": plan["areaId"],
            "playerSpec": player,
            "ueDefaultCharacter": ue_default_body,
            "playerStart": player_start_check,
            "interactives": interactives_check,
            "routes": route_results,
            "stairs": stair_checks,
        }
        with open(result_path, "w", encoding="utf-8") as f:
            json.dump(result, f, indent=2)
        unreal.log(f"walk-unreal: wrote report to {result_path}")
    finally:
        unreal.SystemLibrary.execute_console_command(world, "QUIT_EDITOR")


if __name__ == "__main__":
    main()
