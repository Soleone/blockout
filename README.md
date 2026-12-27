# Level Design

A tool for designing game levels with agents: they draft an area in one small JSON file, you review it as an interactive 3D sketch, and once approved it goes into Unreal Engine. Not tied to one game.

## Open an area in the viewer

```sh
pnpm install
pnpm dev
```

This opens **The Sunken Bell** (`areas/sunken-bell.json`) by default. Use **Open area** to load any other area JSON file, **From above / Walk it / Light / Secrets** to inspect it, **T** for themes, and **Export HTML** to save a standalone single-file page you can share.

## Check an area and save views (for agents)

Run geometry checks (sightlines, route pacing, step height, jump gaps, headroom, route obstructions) and render named views with headless Edge (offline, no GPU turn needed):

```sh
pnpm check-area areas/sunken-bell.json --out /tmp/sunken-bell-shots
```

Optional flags:

- `--export-html <file.html>` saves a shareable single-file HTML sketch.
- `--player '{"height":1.92,"walkSpeed":6,"maxStep":0.45,"maxJumpDist":5}'` overrides default player measurements.
- `--no-shots` runs only the headless checks (takes < 1 s).

## Docs

- [Area file format](docs/area-format.md): pieces, IDs, axes, and Unreal coordinate mapping
- [Notes](docs/notes.md): goals, decisions, ideas and open questions
- [Design rules](docs/design-rules.md): what makes a level good, with sources
- [Spec](spec/README.md): behavior rules verified by `vp test` and `kit check`
