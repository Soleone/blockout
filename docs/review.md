# Level review pilot

Run this for the next set of variants and one revision of the chosen draft. At that point decide which checks earned a permanent place. A completed review means someone recorded evidence. It never approves a variant, edits the level or authorizes an Unreal rebuild.

## Compare the drafts

Run `pnpm review-game <game-id>` from the checkout. Add `--json` for a machine-readable report. This uses the same data directory and variant list as the app. Use `BLOCKOUT_DATA` to point at a different workspace. A missing or unreadable variant makes the command exit unsuccessfully. Design findings stay advisory in this batch report. Use `pnpm check-area <file> --game <game-id> --no-shots` for the existing geometry exit code.

If the linked Unreal project has a BuildYard adapter, the report uses its declared movement dimensions converted from centimetres. Other values come from the game's Blockout player settings or defaults. Review the printed differences. The editor, Compare, agent and batch review use the same linked dimensions. Reload after editing the adapter. The game settings remain intact if you unlink the project. If the adapter is invalid the editor shows a warning and falls back to game settings, while the batch command reports the error. Slope limits and physics still need in-game checks.

Add `--compile` to run `buildyard compile-sketch` for each file from the linked project. This validates the installed compiler, adapter and sketch together without launching Unreal or writing a map. A failed compile makes the command exit unsuccessfully and leaves the geometry results available. Check the installed CLI version if it rejects a known adapter field. Inspect any listed placeholder interactives before playtesting. These are unbound objects tagged by the compiler.

With `--supplydrop`, the command makes one GET to the adapter's local HTTP server at `/api/projects`. It checks the project name, full project file path and reported Interactives availability. It also checks direct `/Game/` class and mesh references in the adapter on disk. An unavailable server leaves the offline review usable. A match cannot prove that any particular actor uses the plugin, that its properties bind correctly, or that a map was rebuilt. Use the game's own import pipeline and keep the generic Unreal exporter for projects that use its mapping format. The two formats have different property tokens.

## Review without leading the player

1. Ask a fresh player to predict the first destination before giving directions. Watch the first wrong turn. In Blockout, play the tour with Secrets off. Compare the same named stop across drafts. Note what first draws attention and when the player understands the route.
2. Open **Design review** under the geometry checks. Inspect failed checks first. Click a geometry label to frame its location. Use **Visit stop** for the secret or shortcut. Leave a spot note for the author and enter its ID or the observed behavior as evidence.
3. Check the actual playable build. Record the build and map, try both directions at ladders, test jumps from the edges, try bypassing gates, and time the return after each shortcut. If no build is available, keep the engine row pending.
4. Choose **Needs work** for a reproduced problem, **Intentional** for a deliberate exception, **False positive** for faulty detection, or **Looks good** for a satisfactory result. A verdict without evidence stays pending. Export before changing a draft. The browser remembers the latest review per game and variant locally, tied to the sketch, player and exact question. A new question starts pending. The JSON includes the sketch and observations. Keep it outside the workspace's areas folder.

## Decide what to lint

Run `pnpm review-evidence first.review.json second.review.json` with one final export per review session. The table counts observations by rule and distinct game/variant IDs. Identical exports count once. Separate exports of the same session at different times count separately. Revisit the cited examples before making a rule stricter.

| Candidate | What to verify |
| --- | --- |
| `route.main` | Does the draft have one main path with at least two points? |
| `stop.route` | Does a missing route or a stop over 1 m from its path drop a beat from the tour? |
| `switch.target` | Does the referenced piece have both states? |
| `exit.connection` | Can the declared exit be matched to the latest BuildYard context? Inspect conflicting sills and return links before import. |
| `opening.sightline` | Is the first stop along the main route missing a declared target? A deliberate blind reveal can be effective. |
| `bridge.bypass` | Does a single solid floor span a jump between parallel decks at the same height with at least a player's diameter of overlap? Try walking across it. Rails and walls can block the apparent bypass. |

Promote a repeatable defect only after reproducing it on independent drafts and testing an intentional counterexample. Add passing and failing fixtures, a spec rule and a useful location before changing the hard checks. Keep subjective reactions as playtest questions. Revise noisy detectors or remove them. Never automatically turn a high count into a failure threshold.
