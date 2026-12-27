# Annotations

| Rule            | When                                                                         | Then                                                                                                                                  |
| --------------- | ---------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------- |
| `notes.capture` | The user clicks or taps a spot on the 3D sketch without dragging             | The note stores the text, piece ID, 3D point, camera pose, and view image, and still renders at its point if the piece is removed     |
| `notes.persist` | Notes are saved in the local app or copied from a shared HTML page           | Locally they write to `<id>.notes.json` with separate view PNGs beside the area file; shared pages keep them in browser and copy text |
| `notes.resolve` | An agent resolves or asks back on a note via the notes CLI                   | Resolving records a one-line reply and per-note diff patch (plus optional after-view PNG); asking marks the note as `question`        |
| `notes.revert`  | The user clicks "Put it back" or runs `pnpm notes revert` on a resolved note | Only the items changed by that note are restored without clobbering other resolved notes, and the note reopens as `open`              |
| `notes.compare` | A saved variant has an open spot note in Compare                             | Selecting the note shows its recorded world camera in each sketch, even after a route edit. Scrubbing returns to each route.          |
