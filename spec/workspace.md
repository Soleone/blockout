# Workspace

Games group storyboards and levels. Both storyboards and levels start with competing variants, then one variant is picked and iterated on.

| Rule                 | When                                                                      | Then                                                                                                                               |
| -------------------- | ------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------- |
| `workspace.games`    | A game is created, updated, or selected                                   | The active game scopes the visible storyboards and levels without hardcoding any game in app code                                  |
| `workspace.routes`   | Navigating between games, storyboards, levels, variants, or compare views | Clean path-based routes (`/<game>/stories/...`, `/<game>/levels/...`) reflect the open item and support browser back/forward       |
| `workspace.variants` | Comparing, picking, or duplicating a storyboard or level variant          | Variants stay grouped under their parent item, picking marks the active variant, and duplicating creates a new editable variant    |
| `viewer.camera`      | Dragging, scrolling, or pressing WASD in the 3D level viewer              | Left-drag orbits, right-drag or Shift+drag pans, wheel zooms down to close inspection, and WASD moves without breaking spot clicks |
