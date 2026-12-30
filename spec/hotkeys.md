# Hotkeys

Keyboard shortcuts cover navigation, variant management, storyboard beats, and 3D viewer controls, and tooltips surface them next to every corresponding control.

| Rule               | When                                                                      | Then                                                                                                                                                                                                     |
| ------------------ | ------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `hotkeys.navigate` | Pressing `G` followed by `S`, `W`, `L`, `G`, or `U`, or pressing `?`      | Navigates to Storyboards, World, Levels, Manage games, or up one level, or opens the keyboard shortcuts reference                                                                                        |
| `hotkeys.actions`  | Pressing a page or viewer shortcut outside text fields                    | Runs the active view's action (`N`, `C`, `[`/`]`, `Shift+L`, `Shift+D`, `V`, `F`, `L`, `H`, `P`, `M`, `J`/`K`, `1`-`9`, `R`, `Shift+E`, `Cmd/Ctrl+Z`) without conflicting with 3D `W A S D Q E` movement |
| `hotkeys.editable` | Typing inside an input, textarea, select, contentEditable, or open dialog | Single-key and chord shortcuts are ignored so text entry and modal controls work normally                                                                                                                |
| `hotkeys.tooltips` | Hovering or focusing navigation and action controls                       | Tooltips show the action label alongside its formatted `<Kbd>` shortcut keys, and controls expose `aria-keyshortcuts`                                                                                    |
