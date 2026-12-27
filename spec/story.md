# Story

A storyboard is the journey before the levels. It holds a few drafts, each a list of moments on a side view of the place.

| Rule            | When                                                          | Then                                                                                                                                  |
| --------------- | ------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------- |
| `story.compare` | The Story page opens without a draft chosen                   | All drafts show side by side with their map, pacing and idea; opening one shows its moments, and "Pick this one" marks it as the pick |
| `story.detail`  | The user selects a moment on the map or in the list           | It opens up with its steps and what each teaches, and a link to its 3D level if it has one                                            |
| `story.change`  | Some fields of a moment are changed, or a new moment is given | Everything else stays as it was, and the new moment comes after the one named                                                         |
| `story.check`   | A change would leave a draft the page can't draw              | It is refused with what to fix, and nothing is saved                                                                                  |
| `story.undo`    | The user clicks Undo                                          | The storyboard's last change is taken back, whoever made it, up to 30 in a row                                                        |

# Agent

| Rule           | When                                              | Then                                                                                                          |
| -------------- | ------------------------------------------------- | ------------------------------------------------------------------------------------------------------------- |
| `agent.view`   | The user writes to the agent                      | It can find out which page, storyboard, draft, moment or level is open                                        |
| `agent.follow` | The agent changes a storyboard or opens something | Every open page shows it without a reload                                                                     |
| `agent.limits` | The agent works                                   | It MUST only reach the storyboards, which it can change, and the levels, which it can only read, not the disk |
