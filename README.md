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
| `src/parts.ts` | The parts catalogue. Tune masses here; what an engine gives on the road is in `src/power.ts`. |
| `src/blocks.ts`, `src/body.ts`, `src/bodyview.ts` | Body shapes, the parts that stretch in length, width and height: their list and exact shapes, how they are placed, sized, hit and met by the wind, and drawing them. |
| `src/benchview.ts` | The camera at the bench: how high, low and close it may go, the close-up, and how it keeps out of the machine, and out of the ground unless the player looks up from below. |
| `src/below.ts` | The picture from under the deck: the deck and the meadow fade away, and light shines up at the machine. |
| `src/mirrorline.ts` | The yellow line that Mirror copies across: its grips, its row of buttons, and where the middle of a machine is. |
| `src/build.ts` | The machine being built: what fits where, mirroring, undo, saving. |
| `src/placement.ts` | Turns a cursor position into a sensible place for a part. |
| `src/group.ts`, `src/moving.ts`, `src/groupview.ts` | Moving, turning and copying several parts or the whole machine: what goes along and whether it fits, choosing and carrying them, and the see-through double that shows them. |
| `src/drivetrain.ts` | Works out rigid bodies, shafts and gear ratios. |
| `src/angled.ts`, `src/angledview.ts` | Gears that turn a corner: when bevels and the worm screw mesh, which way they turn, how a worm holds its load, and their shapes. |
| `src/kits.ts` | Kits: groups of ordinary parts placed with one click, and where they fit. |
| `src/chain.ts`, `src/chainview.ts` | Chains: linking two shafts, what gets in their way, and drawing the moving links. |
| `src/shock.ts`, `src/shockview.ts` | Shock absorbers: what they hold, what gets in their way, tuning, and drawing them. |
| `src/link.ts`, `src/linkview.ts` | Links (solid bars pinned at both ends) and drive shafts, at any angle: where they may go, which links act as stiff pins and which swivel, the two-click tool, and drawing them. |
| `src/ujoint.ts`, `src/ujointview.ts` | Universal joints: where they work, which side feels the engine, and drawing them bent. |
| `src/steering.ts` | Works out which way a homemade steering servo must turn to go left. |
| `src/solver.ts`, `src/controls.ts` | Exact solving for hinged machines, and names for keys and driving hints. |
| `src/air.ts` | How the air pushes: drag of what stands in the wind and what hides behind something, wings that stall and pay for their lift, propellers with pitch and the wind behind them. |
| `src/airfacts.ts` | What the readouts say about it: lift and drag points, one sentence on balance, and the top speed with what sets it. |
| `src/sim.ts` | Driving physics: engines, wings, propellers, suspension and turntables, on top of Rapier. Gravity is set here. The push and twist in every joint, the load on every tyre and how hard each piece was last hit are there to read (`force`, `twist`, `press`, `struck`). |
| `src/tyre.ts` | How tyres bite, slide and catch, rolling resistance, brakes, and how soft sprung hubs are. |
| `src/power.ts`, `src/enginecard.ts`, `src/pace.ts` | The engines: torque and power curves, Full and Steady, which old machines get Steady filled in, air drag, how far the steering help lets wheels turn, and the card with their figures. |
| `src/supply.ts`, `src/battery.ts`, `src/packcard.ts`, `src/electricview.ts` | Electric power: the lists of sources and users and the one sum that shares power out; what that means for the motors, with its warnings and the rule for a motor inside a wheel; the card with power wanted against power given; and the looks. |
| `src/units.ts` | Horsepower, N m, RPM, kg and the unit of speed, all in one place. |
| `src/readouts.ts`, `src/flow.ts`, `src/balance.ts` | The readouts (I): speed and torque of any shaft, engine load, best RPM, weight, balance point and what each wheel carries. |
| `src/gearbox.ts`, `src/boxcard.ts` | Who shifts which gearbox and when: Q and E, the automatic, low range on its own key; one gearbox in the place of another; and the card that helps choose one. |
| `src/freewheel.ts` | Freewheels: which way each one drives, when it takes hold and lets go, what the bench says about one that can never drive, and which of them count in estimates. |
| `src/track.ts`, `src/trackview.ts` | Tracks round wheels: which wheels belong to one, the shape of the loop, what is in the way, and drawing the running links. |
| `src/treads.ts`, `src/tracktalk.ts` | Tracks on the ground: grip, load, rolling and steering, with all figures in `TREAD`; and what the bench says about them. |
| `src/strain.ts`, `src/strainview.ts` | How hard every joint, gear pair, chain, link and joined shaft is loaded, what gives way and why; and the strain colours (L). All limits stand in `LIMIT`. |
| `src/toughness.ts`, `src/toughview.ts`, `src/driven.ts` | How much a machine takes: Off, Sturdy (what everybody starts with) or Realistic, what a knock counts for in each, and the buttons to choose it; and whether the engines still reach the wheels after something gave way. |
| `src/loose.ts`, `src/looseview.ts` | Finds pieces that sway on their links, says which way, and shows where a link would hold them. |
| `src/switches.ts` | The settings that are remembered. Those that are on or off stand in the readouts and in the help. |
| `src/feel.ts` | What the camera does with speed. |
| `src/direction.ts` | Which way each engine turns, so W means forwards and engines on the same gears pull together. |
| `src/world.ts` | The meadow: terrain, lane, props and golden cogs. |
| `src/land.ts`, `src/plants.ts` | The land beyond the meadow, made from the world number: hills, regions, rivers, roads and bridges, and where trees, rocks and poles stand. Plain arithmetic only, so every computer makes the same land. `CLEAR` in `src/world.ts` is half of what every road and bridge leaves free; what a bridge is made of (`piece`, `solids`) is shared by physics and drawing. |
| `src/roam.ts` | Solid ground, trees and bridges laid ahead of the machine and taken away behind it, and keeping numbers small far from home. |
| `src/landview.ts`, `src/growview.ts`, `src/trees.ts` | Drawing that land to the horizon, and what grows on it. |
| `src/atlas.ts` | The map, the world number, and the slip that points home. |
| `src/chart.ts` | The land on the map, worked out in squares of a few milliseconds a frame and kept: coarse first, then sharp. |
| `src/places.ts`, `src/placeview.ts` | One place worth going to in every region: where it stands, what it is built of, what counts as reaching it, and drawing it with its flag. |
| `src/breaks.ts`, `src/breakview.ts` | Lanterns, fences, hedges, bushes and young trees that give way when hit hard enough, by anything that moves, and what lies about afterwards. |
| `src/footing.ts` | How each region feels under the tyres, and water that carries what is light for its size. |
| `src/cargo.ts` | Magnets: what is in reach, picking up, letting go. |
| `src/errands.ts`, `src/neighbours.ts`, `src/errandcard.ts` | Delivery errands: progress, what you see in the meadow, and the slip in the corner. |
| `src/marks.ts`, `src/sites.ts`, `src/shapes.ts` | What each finished errand leaves behind, the windmill and the market hall, and small drawing helpers. |
| `src/outline.ts` | The edges round whatever is in hand. The dimmed, see-through double itself is in `src/groupview.ts`. |
| `src/couplings.ts` | The steel shaft and collar shown where two shaft ends meet. What joins is decided in `src/drivetrain.ts`. |
| `src/join.ts`, `src/joinview.ts` | Help with gears: the rings that show where the gear in hand would mesh, and what to do when it would not. |
| `src/turning.ts`, `src/turnview.ts` | Turning on every axis as seen from the camera (R, T, V, and Shift to go back), and the arrows that show it. |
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
| `src/style.css` | The look of the interface: colours, sizes and timings, and what is used in several places. See below. |

## Styling

The interface is styled with [Tailwind CSS](https://tailwindcss.com) v4, through its Vite plugin (`vite.config.ts`). There is no other configuration.

- Colours, text sizes, corners, timings and the one breakpoint are tokens in `@theme` at the top of `src/style.css`. Change them there. Tailwind's own theme is left out, so only these exist. One step of spacing is one pixel: `p-14` is 14px.
- An element gets its look where it is made: `h('div', { className: 'flex gap-8' })`. Write class names out in full, with a space or quote after each, never glued to `${`, or the build does not find them.
- What is used in several places or has parts of its own (`btn`, `sheet`, `row`, `part`, `card`, `switch`, key caps) is a short class in `src/style.css`. Utilities on the element win over it. A button with a background of its own needs its own `hover:` too.
- `on:` styles what the code marks with the class `on`, and `max-desk:` is for windows up to 760px wide.

Gears never collide with each other. Every shaft is one number (its speed), and gears, differentials and gearboxes are equations between those numbers, solved exactly together with tyre grip. A locking differential gets one equation more while it is locked, and slips until both sides turn alike before that one counts. A freewheel is such an equation while it drives; while it runs free, it is a one-way stop between its two shafts. Forwards is the way the engine on its yellow side turns it on W, in the gear that is in now, so W always gets through and S never does. That is why ratios are precise and a locked gear train is reported as jammed instead of shaking apart.

Body shapes are Slope, Outer corner, Inner corner, Curve, Round corner, Block, Plate, Window and Tube. Each is one line in `BODY` in `src/blocks.ts`. Its `shape` names a solid with flat faces that `model` makes for any size, and the picture, collision, weight, studs, drag and what the mouse hits all come from that one solid. The length is `n`; `high` and `wide` are saved at the end of a part's row, for these parts only. The small slope (`wedge`) is an ordinary part and stays as it was.

A gearbox is one line in `parts.ts`: its `box` says which gears it has, whether it goes back, how much torque it takes at its near end (`hold`, on Realistic; Sturdy is `boxes` times as much) and who shifts it. The simulation, strain, readouts, card and swapping follow from that; only its look in `meshes.ts` is by hand.

The Hub motor, the Fast E-motor and the Twin-rotor E-motor (`packs` in their entry in `src/parts.ts`) need Battery packs. Everything that hangs together shares the power of its packs: when the motors want more than there is, each gets the same part of what it asked for. Power is force times speed, so pulling away costs hardly any and only the top end suffers. A pack never runs flat, and one that breaks off takes its power along. What a pack gives is `supply` in its entry; another part that gives power needs only the same figure. The E-motor and the Big E-motor need no pack.

A track is one part between two wheels in the same plane, and takes in every wheel (and every gear that meshes with nothing) between them. In the drivetrain it only says that all of these run at one surface speed. On the ground it feels with rays all along its lower run and up both ends; a few stations gather what they find, carry the weight and pull. No link has a body of its own. A and D brake the track on the inside of the bend, or turn motors on both sides against each other.

To add an example machine, add an entry to `src/examples.ts`; the tests check that every example fits together. Add `show: true` to list it with a picture among the showpieces. Machines that players built go into `src/players.ts`, just as they were saved.

To add a kit, add an entry to `KITS` in `src/kits.ts`: its parts, and the cells and sides that go against whatever is clicked. The tray, picture and tests follow by themselves.

Wings and flaps push on the air in proportion to speed squared, one stud of span at a time. Wings that touch, or go on across the body, count as one, and long narrow ones waste less. Beyond about fifteen degrees they stall. Each flap works out from where it sits whether it pitches, banks or turns the machine, so tails, wingtips and fins need no setting up. Drag uses the density of real air at half a metre to a stud; wings and propellers bite into air some twenty times thicker, or nothing this heavy would fly at these speeds. No push of the air may add energy.

To add an errand, add an entry to `JOBS` in `src/world.ts` and its id to `OFFER` in `src/errands.ts`, which sets the order errands are offered in. Append to `JOBS`, never reorder it. New cargo needs a model in `src/neighbours.ts`, and every errand should leave a living mark in `src/marks.ts`.

To add something that breaks, call `breaks.put` with a stand from `src/breaks.ts`; its strength is the mass times speed it takes in one blow. To change what a region asks of a machine, edit `soil` in `src/footing.ts` and its place in `src/places.ts`.
