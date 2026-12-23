# Hyperreal renderer: plan and state

Goal (2026-12-23): the game should look photographic, still run in the
browser. Look targets are Codex (gpt-image-2) re-renders of in-game captures:
`node scripts/hyperreal/make-targets.mjs shots|targets` -> `output/refs`, `output/targets`.

Gameplay, world generation, physics and saves stay as they are. What changes is
everything between the world data and the pixel.

| # | Part | What | State |
|---|------|------|-------|
| 1 | Light | Physically based sky -> environment light + reflections, sun/sky ratio, automatic exposure, 3 shadow cascades | todo |
| 2 | Air | One aerial-perspective + height fog function for every material (replaces ~5 private fogs) | todo |
| 3 | Ground | Photo-scanned PBR layers (CC0) instead of synthesised ones | todo |
| 4 | Far land | Real terrain and forests out to kilometres instead of fog at 80 m | todo |
| 5 | Grass | Multi-species blades + scanned plants and flowers | todo |
| 6 | Trees | Scanned bark and leaves, denser crowns, light through leaves | todo |
| 7 | Water | Refraction, screen-space reflection, real sky reflection | todo |
| 8 | Image | Temporal anti-aliasing, contact shadows, film response | todo |
| 9 | Things | Wood, stone, tools, cabin, creatures, cave, rain, night | todo |
| 10 | Speed | Frame budget per preset, compressed textures, load time | todo |

Every step: same scene, same seed, before/after next to the target, `npm run scene -- all`.
