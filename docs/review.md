# Level review pilot

Run this for the next set of variants and one revision of the chosen draft. At that point decide which checks earned a permanent place. A completed review means someone recorded evidence. It never approves a variant, edits the level or authorizes an Unreal rebuild.

## Compare the drafts

Run `pnpm review-game <game-id>` from the checkout. Add `--json` for a machine-readable report. This uses the same data directory and variant list as the app. Use `BLOCKOUT_DATA` to point at a different workspace. A missing or unreadable variant makes the command exit unsuccessfully. Design findings stay advisory in this batch report. Use `pnpm check-area <file> --no-shots` for the geometry exit code. Agents hand over with `--strict`, which also fails while a design question has neither a fix nor a reason in the sketch's `accepted` list. A reason answers the question for the check. Your own verdict in Design review stays separate.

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
| `opening.drop` | Is a player-sized wall opening onto a drop a deliberate way down, or does it look like an exit? |
| `bars.gap` · `bars.around` | Can the player slip between the bars or walk around the end of the row? |
| `switch.skip` | Can the player get past a door on the main route while it is closed, by jumping over it, dropping past it or going around? Every other ordinary door is open. A shortcut back towards the start is not asked about. |
| `secret.beside` | Is a secret switch in plain reach of the main path? A tutorial secret can be. |
| `secret.reach` | Can the player walk, drop, jump, climb or ride to a secret with its switch untouched? The search opens ordinary doors, moves on a 0.2 m grid and jumps in eight directions. |
| `opening.frame` | Is a promise at the first stop outside the 16:9 view the player starts with? |
| `accepted.stale` | Did a revision remove the finding a reason was written for? |
| `bridge.bypass` | Does a single solid floor span a jump between parallel decks at the same height with at least a player's diameter of overlap? Try walking across it. Rails and walls can block the apparent bypass. |

Promote a repeatable defect only after reproducing it on independent drafts and testing an intentional counterexample. Add passing and failing fixtures, a spec rule and a useful location before changing the hard checks. Keep subjective reactions as playtest questions. Revise noisy detectors or remove them. Never automatically turn a high count into a failure threshold.

## Read the design before revising

Open **Design review** below the geometry checks. **Route choices** compares each drawn side path with the main path. Click a route to frame its start or a stop to visit it. A spur has one endpoint within 1 m of the main path. A rejoining path has two. Times exclude ladder and lift travel, waiting, combat and unlocking. They assume the route is traversable. Check geometry failures first.

- `route.link` asks how to reach a path with no direct main-path endpoint. It may connect through another side route.
- `route.payoff` asks what distinguishes a path without a marked stop or interaction. Look for an unmarked reward, a better view or a safer alternative.
- `route.shortcut` asks about a rejoining path with a switch or shortcut stop that saves less than two seconds on foot. The threshold is a review prompt.
- `route.bypass` flags a switch between the fork and rejoin when the branch does not activate its target. A closed gate may prevent the skip. Try both directions before changing the design.

**Reveals along the main path** traces every named sightline target from each on-route main stop in walking order. Select a cell to aim at that target. Hover over a blocked cell to identify the blocker. First view and Returns mark the first clear ray and first reappearance after occlusion. The rays use the player's eye height and closed solid geometry. A clear ray says nothing about camera framing, attention or lighting. Coordinate-only targets remain in the normal sightline checks.

- `view.exposure` asks whether four consecutive clear stops help orientation or weaken a reveal.
- `view.foreshadow` asks what hints at a secret when its named target is blocked from every main stop.

## Compare a revision

In **Compare**, choose **Compare changes against** and expand the change summary under another variant. The locked variant is the default when selected, otherwise the first selection is the baseline. The same comparison works on unsaved agent revisions beside their source. Preserve route, stop and target IDs across revisions. Reordered sightlines still match. Removed routes, stops and sightline declarations count as coverage changes. A changed view outside a declared sightline may be a deliberate reveal.

Run `pnpm review-game <game-id> --against <variant-id> --json` for that level's variants, including branch times, blockers and changes. The agent's `check_level` accepts the same optional `against` ID. Source-based previews compare automatically. Neither workflow changes the lock or saves a draft.

## Revise from a playtest

In Design review, load the current walk-unreal JSON. The sketch and player dimensions must match. Locate a finding to frame its collision point or route start. **Draft revision request** adds the observations to the agent composer for review. Sending it requests a temporary preview. Keep the original for comparison.

Run the revised sketch through the same export and walk pipeline in a separate map. Load its report first, then choose the earlier walk. Compare failed segments and coverage by route ID. A missing route is lost coverage. Segment counts can increase when a revision adds waypoints. Both runs must use the same player measurements. A report cannot detect subsequent manual changes in Unreal.

During the pilot, inspect turns over gaps or drops. A short straight jump can be feasible even when a sharp turn at the same height needs a landing. This is an advisory. Confirm it with a capsule sweep and a playthrough before tightening the rule.
