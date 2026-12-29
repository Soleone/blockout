# Multiplayer and history

Serverless peer-to-peer collaboration over WebRTC (`trystero`) scoped to the active game, plus disk-backed undo history for areas and notes.

## Rules

| Rule                       | When                                                            | Then                                                                                                                                  |
| -------------------------- | --------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------- |
| `multiplayer.mention`      | A message is sent in a multiplayer room                         | Plain text stays human room chat; leading `@agent`, `@a`, or `@<customHandle>` (case-insensitive) extracts and routes an agent prompt |
| `multiplayer.invite`       | A host starts a room or a guest opens a `#room=...&key=...` URL | Room ID and high-entropy secret live only in the URL fragment, never query params, and leaving returns seamlessly to solo mode        |
| `multiplayer.permissions`  | A guest joins a room                                            | Guests start in Review mode (view, chat, own notes); piece/storyboard edits and direct agent prompting MUST be host-approved          |
| `multiplayer.agent_gating` | A guest without agent permission sends an `@agent` message      | The message posts as a pending prompt request that the host can approve with one click; guests with permission trigger immediately    |
| `multiplayer.protocol`     | Any message arrives from a peer over the DataChannel            | It is validated against the Zod protocol schema before handling; invalid or unauthorized mutations are rejected                       |
| `history.record_and_undo`  | An area or notes file is modified through the history store     | The previous snapshot with author and summary is appended to `.history/` and can be undone back to the prior state                    |
| `settings.agent_handle`    | The global agent handle is updated in settings                  | Valid slug handles persist in `games.json` and immediately become an accepted `@<handle>` trigger alongside `@agent` and `@a`         |
