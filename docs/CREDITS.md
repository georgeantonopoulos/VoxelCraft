# Credits

Animal bodies start from models their authors gave to the public domain (CC0) on
OpenGameArt. The coats, extra bones, gaits, flight and behaviour are made here
(`scripts/creatures/`, `src/features/creatures/`).

| In the game | Model | Author | Licence |
| --- | --- | --- | --- |
| Doe | opengameart.org/content/deer-female | Čestmír Dammer (cdmir) | CC0 |
| Stag | opengameart.org/content/old-deer-male | Čestmír Dammer (cdmir) | CC0 |
| Hare | opengameart.org/content/rabbit-0 | Čestmír Dammer (cdmir) | CC0 |
| Fish | opengameart.org/content/fish-animated | Čestmír Dammer (cdmir) | CC0 |
| Pike | opengameart.org/content/esox-animated-fish | Čestmír Dammer (cdmir) | CC0 |
| Boar | opengameart.org/content/boar | Teh_Bucket | CC0 |
| Fox, wolf | opengameart.org/content/3d-wolf (reshaped and repainted, `scripts/creatures/fox_rig.py`, `wolf_rig.py`) | NewDLC | CC0 |
| Butterflies | opengameart.org/content/butterfly-animated | Čestmír Dammer (cdmir) | CC0 |
| Bird | opengameart.org/content/bird-yellow-billed-shrike | pistachio | CC0 |

Ground, bark, stone and wood start from photo scans on Poly Haven (polyhaven.com, CC0).
Who made which scan, the typefaces and the libraries are listed in `src/ui/credits.ts`,
which is also what the game shows (title screen and Settings, Credits). Add to that list
when something new is used: `src/tests/credits.test.ts` fails otherwise. Licence texts of
the libraries: `public/licences.txt`, written by `node scripts/licences.mjs`.
