# Story

A storyboard is the journey before the levels. It holds competing variants (drafts), each a list of beats on a side view of the place. Any beat can expand into a child storyboard with its own variants.

| Rule            | When                                                      | Then                                                                                                                                               |
| --------------- | --------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------- |
| `story.compare` | A storyboard opens while exploring (no variant locked in) | All variants show side by side with their map, pacing and idea; once one is locked in, opening the storyboard goes straight to it in full screen   |
| `story.detail`  | The user selects a beat on the map or in the list         | It opens up with its steps and what each teaches, a link to its 3D level if it has one, and an option to open or expand it into a child storyboard |
| `story.nesting` | A beat is expanded into a child storyboard                | A child storyboard is created and linked from that beat, with its own variants, lock-in, and parent breadcrumb                                     |
| `story.change`  | Some fields of a beat are changed, or a new beat is given | Everything else stays as it was, and the new beat comes after the one named                                                                        |
| `story.check`   | A change would leave a draft the page can't draw          | It is refused with what to fix, and nothing is saved                                                                                               |
| `story.undo`    | The user clicks Undo                                      | The storyboard's last change is taken back, whoever made it, up to 30 in a row                                                                     |

# Agent

| Rule            | When                                                               | Then                                                                                                                                                             |
| --------------- | ------------------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `agent.view`    | The user writes to the agent                                       | It can find out which page, storyboard, draft, moment or level is open                                                                                           |
| `agent.follow`  | The agent changes a storyboard or opens something                  | Every open page shows it without a reload                                                                                                                        |
| `agent.limits`  | The agent works                                                    | It MUST only reach the storyboards, which it can change, and the levels, which it can only read, not the disk                                                    |
| `agent.preview` | The agent proposes a 3D sketch from a brief or an existing variant | A valid sketch opens for temporary review with geometry feedback. Only the director can keep it as a new level or variant. Existing files and locks stay intact. |
