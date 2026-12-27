# Unreal export

| Rule                  | When                                                  | Then                                                                                                                                                                   |
| --------------------- | ----------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `unreal.manifest`     | Building an Unreal greybox manifest from an area JSON | All initial-state geometry, ladders, props, and lights convert to Unreal centimetres `(x*100, z*100, y*100)` with positive sizes, unmirrored handedness, and ID labels |
| `unreal.player-start` | Computing the entrance `PlayerStart` for an area      | It sits at the first main-route point, raised 96 cm above the floor to clear the default capsule, facing the next route point                                          |
| `unreal.walk-plan`    | Building an Unreal player-body walk plan from an area | Player capsule/movement limits, routes (tagging lift and ladder segments), interactives, and stairs convert to Unreal cm for headless Chaos capsule verification       |
