# Gearhead

A small, cozy building game: beams, axles, gears, engines and wheels on a workbench, and a meadow to drive them in.

```
npm install
npm run dev      # play at the printed address
npm test         # drivetrain, placement and driving tests (no browser needed)
npm run build    # static site in dist/
```

## How it fits together

| File | What it does |
| --- | --- |
| `src/parts.ts` | The parts catalogue. Tune masses, torque and speeds here. |
| `src/build.ts` | The machine being built: what fits where, mirroring, undo, saving. |
| `src/placement.ts` | Turns a cursor position into a sensible place for a part. |
| `src/drivetrain.ts` | Works out rigid bodies, shafts and gear ratios. |
| `src/angled.ts`, `src/angledview.ts` | Gears that turn a corner: when bevels and the worm screw mesh, which way they turn, how a worm holds its load, and their shapes. |
| `src/kits.ts` | Kits: groups of ordinary parts placed with one click, and where they fit. |
| `src/chain.ts`, `src/chainview.ts` | Chains: linking two shafts, what gets in their way, and drawing the moving links. |
| `src/shock.ts`, `src/shockview.ts` | Shock absorbers: what they hold, what gets in their way, tuning, and drawing them. |
| `src/ujoint.ts`, `src/ujointview.ts` | Universal joints: where they work, which side feels the engine, and drawing them bent. |
| `src/steering.ts` | Works out which way a homemade steering servo must turn to go left. |
| `src/solver.ts`, `src/controls.ts` | Exact solving for hinged machines, and names for keys and driving hints. |
| `src/sim.ts` | Driving physics: engines, wings, propellers, suspension and turntables, on top of Rapier. Gravity is set here. The push and twist in every joint, the load on every tyre and how hard each piece was last hit are there to read (`force`, `twist`, `press`, `struck`). |
| `src/tyre.ts` | How tyres bite, slide and catch, rolling resistance, brakes, and how soft sprung hubs are. |
| `src/direction.ts` | Which way each engine turns, so W means forwards and engines on the same gears pull together. |
| `src/world.ts` | The meadow: terrain, lane, props and golden cogs. |
| `src/cargo.ts` | Magnets: what is in reach, picking up, letting go. |
| `src/errands.ts`, `src/neighbours.ts`, `src/errandcard.ts` | Delivery errands: progress, what you see in the meadow, and the slip in the corner. |
| `src/marks.ts`, `src/sites.ts`, `src/shapes.ts` | What each finished errand leaves behind, the windmill and the market hall, and small drawing helpers. |
| `src/join.ts`, `src/joinview.ts` | Help with gears: the rings that show where the gear in hand would mesh, and what to do when it would not. |
| `src/keys.ts` | Which keys are down, on any keyboard layout. |
| `src/meshes.ts`, `src/scenery.ts` | Three.js models. All geometry is generated in code. |
| `src/ground.ts`, `src/water.ts` | The painted ground, grass and flowers, the shade under the machine, and the pond. |
| `src/weld.ts` | Draws many small meshes as one: the whole machine, and the meadow by neighbourhood. New plain meshes are picked up by themselves. |
| `src/quality.ts` | Finds out once how much a slow computer can draw smoothly. |
| `src/puffs.ts` | Smoke and dust. |
| `src/portraits.ts` | Pictures of machines in the Garage, made one a frame. |
| `src/booklet.ts`, `src/guide.ts` | Turns any machine into step-by-step instructions, and shows them on the bench. |
| `src/course.ts`, `src/courseview.ts` | The lap clock, the start arch and the rings in the sky. |
| `src/pad.ts` | Game controllers. |
| `src/records.ts`, `src/ghostview.ts` | Lap times for each machine, and the duck that drives your best lap again. |
| `src/bumps.ts` | Notices things knocking together, for their sounds. |
| `src/rescue.ts` | Setting a stuck machine down on clear ground, and saying why one will not go. |
| `src/pondlife.ts` | The duck family and lily pads on the pond. |
| `src/main.ts`, `src/ui.ts`, `src/audio.ts` | Input, camera, panels and synthesised sound. |

Gears never collide with each other. Every shaft is one number (its speed), and gears, differentials and gearboxes are equations between those numbers, solved exactly together with tyre grip. That is why ratios are precise and a locked gear train is reported as jammed instead of shaking apart.

To add an example machine, add an entry to `src/examples.ts`; the tests check that every example fits together. Add `show: true` to list it with a picture among the showpieces.

To add a kit, add an entry to `KITS` in `src/kits.ts`: its parts, and the cells and sides that go against whatever is clicked. The tray, picture and tests follow by themselves.

Wings and flaps push on the air in proportion to speed squared, one stud of span at a time. Each flap works out from where it sits whether it pitches, banks or turns the machine, so tails, wingtips and fins need no setting up.

To add an errand, add an entry to `JOBS` in `src/world.ts` and its id to `OFFER` in `src/errands.ts`, which sets the order errands are offered in. Append to `JOBS`, never reorder it. New cargo needs a model in `src/neighbours.ts`, and every errand should leave a living mark in `src/marks.ts`.
