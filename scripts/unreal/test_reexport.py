import unittest
from reexport import plan_changes, sources


class Reexport(unittest.TestCase):
    def test_only_update_owned_actors(self):
        """unreal.reexport preserves hand-placed actors and unchanged identities."""
        old = {key: {"state": 1, "source": 1} for key in ("floor", "lamp", "wall")}
        current = dict(floor=1, lamp=1, wall=1, prop=2)
        self.assertEqual(plan_changes(old, current, dict(floor=1, lamp=2, roof=1)),
                         dict(add=["roof"], remove=["wall"], replace=["lamp"], keep=["floor"], conflicts=[]))

    def test_conflicts(self):
        """unreal.reexport refuses edits, missing actors and unowned labels."""
        old = {key: {"state": 1, "source": 1} for key in ("floor", "lamp")}
        changes = plan_changes(old, dict(floor=2, prop=3), dict(prop=1, floor=3))
        self.assertEqual(len(changes["conflicts"]), 3)
        self.assertFalse(changes["replace"] or changes["remove"] or changes["add"])

    def test_switch_is_rewired(self):
        """unreal.reexport replaces a switch when its target changes."""
        manifest = dict(areaId="room", classes={}, playerStart=dict(label="start"), actors=[],
                        doors=[dict(label="door")], switches=[dict(label="lever", actions=[dict(target="door", to="open")])],
                        lifts=[], ladders=[], stairs=[], lights=[])
        first = sources(manifest)
        manifest["doors"] = [dict(label="door", size=2)]
        self.assertNotEqual(first["lever"], sources(manifest)["lever"])
