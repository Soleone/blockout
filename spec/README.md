# level-design specification

TODO: two or three sentences on what the app is.

This spec says what the app does. It doesn't say how it is built, what is proven where, or why every decision was made; that lives in docs/.

## Reading a rule

Behavior is written as rules in tables:

| Rule         | When                              | Then                   |
| ------------ | --------------------------------- | ---------------------- |
| `theme.open` | `T` anywhere outside a text field | The theme picker opens |

- **Rule** is a stable slug, `area.behavior`. Tests start their title with it (`test("theme.open: ...")`), so `rg theme.open` finds the rule, the test and usually the code.
- **When** is the situation or input. **Then** is the observable result, in plain present tense.
- **MUST** appears only where a rule could be misread as optional.
- A `> Why:` line follows a rule only when the reason isn't obvious.

Rules live in one file per area, listed here. This README only explains the format; `kit check` reads the area files, and fails without rules, on a duplicate or unknown slug, and when there are tests but none cite a rule.

## Areas

| Area                          | Covers                                    |
| ----------------------------- | ----------------------------------------- |
| [Annotations](annotations.md) | Spot notes, agent workflow, before/after  |
| [Area](area.md)               | Area format, headless checks, HTML export |
| [Theme](theme.md)             | Picking a theme                           |
| [Unreal](unreal.md)           | Exporting areas to Unreal Engine          |

## Glossary

| Term | Meaning |
| ---- | ------- |
