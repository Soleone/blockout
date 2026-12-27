# Unreal export

| Rule                  | When                                                  | Then                                                                                                                                                                     |
| --------------------- | ----------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `unreal.manifest`     | Building an Unreal greybox manifest from an area JSON | Static geometry, props, and lights convert to Unreal cm `(x*100, z*100, y*100)` with positive sizes, unmirrored handedness, and ID labels; stateful pieces move to doors |
| `unreal.interactives` | Exporting lifts, doors, switches, and ladders         | Lifts get a `>= 300 cm` walkable platform, drawbridges detect their 90° hinge pivot/axis, switches wire to their target door ID, and ladders use bottom-center + yaw     |
| `unreal.class-map`    | Passing a game-specific class map JSON                | Mapped kinds resolve to the game's Unreal classes and property bindings (including optional parametric stairs) without coupling the exporter to any game                 |
| `unreal.player-start` | Computing the entrance `PlayerStart` for an area      | It sits at the first main-route point, raised 96 cm above the floor to clear the default capsule, facing the next route point                                            |
| `unreal.walk-plan`    | Building an Unreal player-body walk plan from an area | Player capsule/movement limits, routes (tagging lift and ladder segments), interactives, and stairs convert to Unreal cm for headless Chaos capsule verification         |
