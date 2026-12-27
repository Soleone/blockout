# Level Design

Read [docs/notes.md](docs/notes.md) first. It separates what the user decided from what is only proposed: don't build a proposal as if it were decided. Read [docs/design-rules.md](docs/design-rules.md) before designing or reviewing an area.

- Nothing in here may depend on one game. What a game brings (player measurements, its own rules, how it builds things in Unreal) comes in from that game's side.
- Write new ideas and decisions from the user into the notes, in plain words.

# Plan

For planned work, use the `continuity` skill with `${DATA:-$HOME/data}/plans/level-design`: read `PROJECT.md` and only the assigned stream's `PLAN.md` and `STATE.md`. For "next", use the order in `PROJECT.md`. Claim before writing, save STATE before stopping, and release the claim at handoff.

## App and checks

- Built with `kit` web template (Vite+, React, Tailwind 4, shadcn base-nova, `@soleone/theme`).
- Behavior rules live in [spec/](spec/README.md) with `area.behavior` slugs; tests start with the slug.
- Don't edit vendored files in `src/components/ui`, `src/components/soleone`, or `src/components/live`.
- Run `vp check`, `vp test`, and `kit check` before finishing.
