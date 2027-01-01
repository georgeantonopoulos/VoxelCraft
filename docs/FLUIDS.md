# Water, fire and gas

What was looked at before writing it, what was taken, and why the code is our own.

## The question

Fluids that answer to what happens in them, for a few milliseconds a frame in a browser, on WebGPU and on the WebGL 2
fallback, in a world that is dug, built on and walked through.

## Water

| Way | What it is good at | Why (not) |
| --- | --- | --- |
| Full 3D (particles, FLIP) | pouring, breaking | far too dear for a lake; nothing of ours pours |
| Shallow water | floods, currents | waves of every length run at one speed: a stone's ring looks wrong |
| [iWave, Tessendorf](https://jtessen.people.clemson.edu/reports/papers_files/Interactive_Water_Surfaces.pdf) | wakes and rings of real speed, one small kernel per cell | **the model for ours**, with depth added |
| [Water interaction in Frostbite, Ottosson](https://media.contentapi.ea.com/content/dam/eacom/frostbite/files/water-interaction-ottosson-bjorn.pdf) | the same idea in a shipped engine | confirmed the direction (skimmed, not read in full) |

Ours: a height map of 384 x 384 over 24 m that goes with the player, stepped on the graphics chip. Measured wave speeds
lie between 0.80 and 1.27 of the real ones over the lengths one sees. Splashes are thrown drops, not simulated water.

## Fire and gas

| Way | What it is good at | Why (not) |
| --- | --- | --- |
| Cards with noise (`TorchFlame`; three-fire is of this kind) | cheap, crisp | cannot lean, part, or gather under a roof |
| Finished solvers for three.js | quick start | the ones found were flat (2D) or needed WebGPU; none knows a dug world |
| [GPU Gems 3, chapter 30](https://developer.nvidia.com/gpugems/gpugems3/part-v-physics-simulation/chapter-30-real-time-simulation-and-rendering-3d-fluids) | smoke, fire, solids in a grid of cells | **the model for ours** |
| [Horvath and Geiger](https://history.siggraph.org/?p=108799) | film fire: coarse gas, fine detail added after | the split was taken over: coarse cells, detail torn in the picture |

Ours: 48 x 112 x 48 cells of 4 cm. Carry along, push up by heat, give the small eddies back (vorticity confinement),
five steps to the pressure from where the last frame left it, take the pressure out, burn. Drawn by walking each line of
sight through the box. Smoke is lit by sky, sun and the fire below it.

Photographs aimed at (Wikimedia Commons, looked at only): "Campfire and sparks in Anttoora", "FIRE 01", "A simple
campfire", "Kaberneeme campfire site", "Feu de camp - 20150802".

## Cost (1280 wide, M1 Max)

- Water: about 0.5 ms a frame while something stirs, nothing when calm.
- Fire: about 2 ms beside a campfire, half the steps beyond 7 m, nothing beyond 16 m.

## Left out, and what could come

- A box round the torch in the hand: standing still no better than the card, walking a blowtorch.
- Kiln flames and torches on walls are cards still.
- Several fires at once: only the nearest is worked out.
- Fire does not spread to grass or builds. That is a rule of the game, not a limit of the solver.
