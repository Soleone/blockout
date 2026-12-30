"""Compare the last saved export with both Unreal and the incoming sketch."""


def sources(manifest):
    area = manifest["areaId"]
    classes = manifest["classes"]
    items = {}

    def add(label, source):
        if label in items:
            raise ValueError(f"Duplicate export label: {label}")
        items[label] = source

    for suffix in ("sun", "skylight", "atmosphere"):
        add(f"{area}_{suffix}", [suffix])
    start = manifest["playerStart"]
    add(start["label"], ["start", start])
    for group in ("actors", "doors", "lifts", "ladders", "stairs", "lights", "switches"):
        for item in manifest[group]:
            kind = item.get("kind", "stairs" if group == "stairs" else group.rstrip("s"))
            binding = classes.get(kind) or classes.get(group.rstrip("s"))
            # Rebuild switches with their targets so object references stay valid.
            links = item.get("actions", []) + item.get("needs", [])
            add(item["label"], [group, item, binding, [items.get(link["target"]) for link in links]])
    return items


def plan_changes(previous, current, incoming):
    changes = {"add": [], "replace": [], "remove": [], "keep": [], "conflicts": []}
    for label, old in previous.items():
        if old["state"] != current.get(label):
            changes["conflicts"].append(f"{label}: edited, renamed or missing in Unreal")
        elif label not in incoming:
            changes["remove"].append(label)
        elif old["source"] != incoming[label]:
            changes["replace"].append(label)
        else:
            changes["keep"].append(label)
    for label in sorted(incoming.keys() - previous.keys()):
        if label in current:
            changes["conflicts"].append(f"{label}: label already in use")
        else:
            changes["add"].append(label)
    return changes
