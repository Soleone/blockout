# Workspace

Games group storyboards and levels. Both storyboards and levels start with competing variants, then one variant is locked in and iterated on in full screen.

| Rule                 | When                                                                      | Then                                                                                                                                                   |
| -------------------- | ------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `workspace.games`    | A game is created, updated, or selected                                   | The active game scopes the visible storyboards and levels without hardcoding any game in app code                                                      |
| `workspace.routes`   | Navigating between games, storyboards, levels, variants, or compare views | Clean path-based routes (`/<game>/stories/...`, `/<game>/levels/...`) reflect the open item, including compare views, and support browser back/forward |
| `workspace.variants` | Comparing, locking in, unlocking, or duplicating a storyboard or level    | Exploring items open in compare view; locked-in items open directly to the locked variant in full screen with alternates tucked in a compact menu      |
| `workspace.create`   | Creating a new storyboard or level from its index                         | The new item is saved to disk, registered under the active game, and opened immediately                                                                |
| `viewer.camera`      | Dragging, scrolling, or pressing WASD in the 3D level viewer              | Left-drag orbits, right-drag or Shift+drag pans, wheel zooms down to close inspection, and WASD moves without breaking spot clicks                     |
