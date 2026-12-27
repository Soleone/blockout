# Design rules

Collected 2026-12-26 and expanded 2026-12-27 from articles, talks and write-ups.

Tags mark what code can verify:
- `[checked]`: verified today by `pnpm check-area` (`src/area/checks.ts`).
- `[checkable]`: can be verified by code if added to `foundation`'s checks.
- Untagged: judged visually from stop screenshots or in play.

## Eric Berger, Queen's Domain

The game's level designer. He made Unreal Tournament maps as a teenager and got a level design contract at Gearbox at 19. Paraphrased from the [Polygon interview (reprint, itself edited)](https://se7en.ws/how-queens-domains-two-person-team-reimagined-an-rpg-legacy-from-a-basement/?lang=en) and the [PlayStation Blog](https://blog.playstation.com/2026/12/02/how-the-design-of-queens-domain-created-a-vast-secret-filled-world/).

- Start from what the game is about and what players want to do in it.
- The composition of spaces matters more than detail. Simple low-poly art makes unique, hand-authored spaces affordable instead of repeating modular kits.
- Moving through a space should be interesting in itself.
- Landmarks and light draw attention to what matters. Don't light a place players can't reach as if they could.
- If players can get somewhere odd, don't block it: put a fitting reward there.
- Buildings should be enterable. Too many facades feel fake.
- Make places players take a mental note of and come back to: show distant perches and broken bridges early, before the player has the movement ability to cross them. `[checked]` (sightline to an unreachable target)
- Offer several ways at once. The appeal is choosing. `[checkable]` (branching routes)
- Let players skip ahead. A well near the start drops into a late-game area.
- Navigate without minimaps or quest markers: let architecture, sightlines and short notes carry orientation.
- Teach how to spot secrets with unusual environmental beacons (skeletons in odd situations point at early ones).
- Being able to miss something is what gives finding it meaning (Bradley Boothe, the other developer).

## David Shaver

From [blockmesh tips](https://80.lv/articles/blockmesh-tips-from-david-shaver/) and an [interview on navigation](https://80.lv/articles/dealing-with-navigation-players-behavior/).

- Know the time of day, the story moment and the player's abilities before blocking out.
- A landmark is visible from far away and several angles, and gets closer as the player progresses. `[checked]` (sightline from multiple stops)
- Pinch the space just before a reveal.
- Frame what matters with the shapes around it. Lines such as pipes and roads point at it.
- Openings pull players in.
- The same kind of thing always behaves the same way. What can't be climbed shouldn't look climbable.
- Add breadcrumbs late: early ones hide problems in the layout.
- Leave quiet areas, so landmarks stand out.
- One new ability should open several places.

## Brian Upton

From a [write-up of his GDC 2007 talk](https://gamedeveloper.com/game-platforms/post-gdc-i-rainbow-six-i-s-upton-talks-landscaping-game-worlds).

- Think in landmarks, paths, edges, nodes and districts.
- Each edge crossed (door, corner) brings something new: a view, an ambush, a look back.
- A path nobody thinks of as linking two places is wasted.
- The walk to a place should be about as long as the place is big.
- Common failures: corridors that all look alike, open ground without paths, rooms that open straight into each other without anticipation, corners where nothing happens, a main way that is easy to miss.

## Dan Taylor, Ten Principles for Good Level Design

From his GDC 2013 talk *Ten Principles for Good Level Design* (GDC Vault), adapted from Dieter Rams' industrial design principles. No fixed order.

1. Fun to navigate: movement, layout and sightlines should flow naturally on their own. `[checked]` (steps, gaps, headroom, obstructions)
2. Does not rely on words: communicate purpose and history through space and light before text.
3. Tells you what to do, never how to do it: make the goal obvious and leave the route or method to the player. `[checked]` (goal sightline from start)
4. Constantly teaches: introduce a mechanic or cue safely before testing or hiding it.
5. Surprising: break expectations, pacing or framing so the space stays alive.
6. Empowers the player: make the player feel clever and capable rather than funnelled or micromanaged.
7. Easy, medium and hard: offer risk-reward branches and shortcuts so players tune their own challenge. `[checkable]` (side routes)
8. Efficient: reuse space, sightlines and structure cleanly instead of padding with empty walking. `[checked]` (walk time between stops)
9. Creates emotion: work backward from the feeling you want (dread, relief, curiosity, awe).
10. Driven by mechanics: build geometry around the player's real body, jump, climb and tools. `[checked]` (player measurements)

## Mark Brown, Boss Keys on Dark Souls

From *Boss Keys: The World Design of Dark Souls* (Game Maker's Toolkit, YouTube).

- Stack areas vertically on top of one another so separate places sit right above or below each other and connect by lifts, shafts and drops. `[checkable]` (route elevation span)
- Open shortcuts backwards: show a locked gate or raised bridge early, make the player fight around a loop, then unlock it from the far side to compress travel and deliver relief. `[checkable]` (loopback distance and shortcut trigger)
- Loop back to familiar anchors instead of chaining linear corridors, so players build a single mental map without early fast travel. `[checkable]` (route returns near an earlier stop)
- Use cross-area sightlines: let the player spot a future zone from early on, or look back at where they came from across a gap. `[checked]` (sightline across space)

## Placing secrets

From John Romero's *Doom* design rules (documented on [eev.ee](https://eev.ee/blog/2016/09/15/the-secret-of-dooms-level-design/) and GDC retrospectives), Steve Lee's GDC talk *An Approach to Holistic Level Design* (*Dishonored 2*) and YouTube breakdowns, and GDC *Level Design in a Day* talks on foreshadowing.

- Show before you touch (foreshadowing): let the player see a reward, room or ledge through bars or across a gap before they can reach it, turning a dead end into a 3D puzzle. `[checked]` (sightline from main route to secret target)
- Use the horseshoe: show a prize early, then route the player around a loop so arriving at it clicks the 3D layout together (Romero).
- If the player can see outside or into a space, they should be able to get there (Romero).
- Hide entries in negative space off the main path's light and framing, but leave a subtle break (odd shadow, misplaced prop, ledge, sound) so discovery rewards observation, never blind wall-humping.
- Give hidden spaces a world purpose (maintenance shaft, smuggler's cache, old drain) so spatial logic invites players to look there (Lee).
- Block out secrets during layout, not after art, so sightlines, vertical links and risk-reward pacing are structural (Lee).
- Teach a secret interaction on a visible spot before hiding it behind a subtle cue.
- Match the reward to the friction: harder detours or leaps deserve a real payoff (shortcut, strong item, vista or lore).
- Use contrast (tight/open, dark/lit) to make hidden thresholds and quiet sanctuaries stand out from the main flow (Romero).

## Our own, to test

- Every stop has something you only find by looking away from where you are walking. `[checkable]` (stop `look` vector diverges from route forward direction)
- Show the goal before the way to it. `[checked]` (stop 1 sightline to goal/shortcut)
- Let the player see the same place again from another height. `[checked]` (sightline back to an earlier stop or piece at a different Y)
- A window into a room without a visible door is a promise that there is one. `[checked]` (sightline through barred opening to interior target)
- No more than about 8 s of walking before something new. `[checked]` (`maxWalkBetweenStopsSec`)
