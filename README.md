# Gearhead

A small, cozy building game: beams, axles, gears, engines and wheels on a workbench, and a meadow to drive them in.

```
npm install
npm run dev            # play at the printed address
npm test               # all tests: drivetrain, placement, driving, land (no browser needed)
npm run test:quick     # only those that are over at once, from every file: for in between
npm run test:changed   # all tests that can notice what git says has changed; or name files: npm run test:changed src/gun.ts
npm run build          # static site in dist/
```

## Tests

`test/run.mjs` runs several files at once, long ones in parts, and names what fails. `npm run test:quick` leaves out every test that is listed as slow in `test/times.json` and not in `keep` there; `npm run test:changed` goes by the imports. Words pick files: `npm test track gun`. After adding long tests, write the list anew with `npm test -- --times`. Every push runs all tests, shared out over four machines, and nothing is published when one fails.

Plans of worlds are kept in `.cache` from one run to the next (`test/shelf.ts`), by the text of the sources that make them. A test about the making itself asks for `fresh` ones. Tests may run in any order and next to each other, so none may count on what another one left behind, on chance (`luck`) or on the clock (`quickest`).

## How it fits together

| File | What it does |
| --- | --- |
| `src/parts.ts` | The parts catalogue. Tune masses here; what an engine gives on the road is in `src/power.ts`. |
| `src/blocks.ts`, `src/body.ts`, `src/bodyview.ts` | Body shapes, the parts that stretch in length, width and height: their list and exact shapes, how they are placed, sized, hit and met by the wind, and drawing them. |
| `src/benchsize.ts` | How big the workbench is: 61 studs long, 41 wide and 160 high to build in. The deck, its grid, the ramp, the ground round them and the camera all follow from these numbers. |
| `src/benchview.ts` | The camera at the bench: how high, low and close it may go, the close-up, and how it keeps out of the machine, and out of the ground unless the player looks up from below. |
| `src/below.ts` | The picture from under the deck: the deck and the meadow fade away, and light shines up at the machine. |
| `src/mirrorline.ts` | The yellow line that Mirror copies across: its grips, its row of buttons, and where the middle of a machine is. |
| `src/build.ts` | The machine being built: what fits where, mirroring, undo, saving. |
| `src/placement.ts` | Turns a cursor position into a sensible place for a part. |
| `src/group.ts`, `src/moving.ts`, `src/groupview.ts` | Moving, turning and copying several parts or the whole machine: what goes along and whether it fits, choosing and carrying them, and the see-through double that shows them. |
| `src/drivetrain.ts` | Works out rigid bodies, shafts and gear ratios. |
| `src/angled.ts`, `src/angledview.ts` | Gears that turn a corner: when bevels and the worm screw mesh, which way they turn, how a worm holds its load, and their shapes. |
| `src/gearparts.ts`, `src/faces.ts` | The rack, its guide, the slewing ring and the steering motor as parts; and which studs of a moving part hold on to its neighbours. |
| `src/racks.ts`, `src/helm.ts` | Racks: which gear moves which rack, how far it can go, the push at the teeth and help on the bench. Steering motors: a shaft that goes to an angle and comes back. |
| `src/gearview.ts`, `src/gearcard.ts`, `src/carried.ts` | How those four look, their figures on the bench, and the load on a ring or guide when the machine stands on its frame. |
| `src/kits.ts` | Kits: groups of ordinary parts placed with one click, and where they fit. |
| `src/chain.ts`, `src/chainview.ts` | Chains: linking two shafts, what gets in their way, and drawing the moving links. |
| `src/shock.ts`, `src/shockview.ts` | Shock absorbers: what they hold, what gets in their way, tuning, and drawing them. |
| `src/link.ts`, `src/linkview.ts` | Links (solid bars pinned or bolted on at both ends) and drive shafts, at any angle: where they may go, which links act as stiff pins and which swivel, the two-click tool, and drawing them. A link with fixed ends (`isFixed`) is no joint at all: `src/drivetrain.ts` makes one body of what it joins, and `src/strain.ts` counts it there as a bar that bends and can snap (`link` and `bar` in `LIMIT`). |
| `src/ujoint.ts`, `src/ujointview.ts` | Universal joints: where they work, which side feels the engine, and drawing them bent. |
| `src/steering.ts` | Works out which way a homemade steering servo must turn to go left. |
| `src/solver.ts`, `src/controls.ts` | Exact solving for hinged machines, and names for keys and driving hints. |
| `src/air.ts` | How the air pushes: drag of what stands in the wind and what hides behind something, wings that stall and pay for their lift, propellers with pitch and the wind behind them. |
| `src/airfacts.ts` | What the readouts say about it: lift and drag points, one sentence on balance, and the top speed with what sets it. |
| `src/sim.ts` | Driving physics: engines, wings, propellers, suspension and turntables, on top of Rapier. Gravity on the ground is set here. The push and twist in every joint, the load on every tyre and how hard each piece was last hit are there to read (`force`, `twist`, `press`, `struck`). |
| `src/tyre.ts` | How tyres bite, slide and catch, rolling resistance, brakes, and how soft sprung hubs are. |
| `src/power.ts`, `src/enginecard.ts`, `src/pace.ts` | The engines: torque and power curves, Full and Steady, which old machines get Steady filled in, air drag, how far the steering help lets wheels turn, and the card with their figures. |
| `src/supply.ts`, `src/battery.ts`, `src/packcard.ts`, `src/electricview.ts` | Electric power: the lists of sources and users and the one sum that shares power out; what that means for the motors, with its warnings and the rule for a motor inside a wheel; the card with power wanted against power given; and the looks. |
| `src/units.ts` | Horsepower, N m, RPM, kg and the unit of speed, all in one place. |
| `src/readouts.ts`, `src/flow.ts`, `src/balance.ts` | The readouts (I): speed and torque of any shaft, engine load, best RPM, weight, balance point and what each wheel carries. |
| `src/gearbox.ts`, `src/boxcard.ts` | Who shifts which gearbox and when: Q and E, the automatic, low range on its own key; one gearbox in the place of another; and the card that helps choose one. |
| `src/inbox.ts` | Axles inside boxes: which box lets an axle in, how far, how a box goes onto an axle, and what to do about a collar that sheared. |
| `src/freewheel.ts` | Freewheels: which way each one drives, when it takes hold and lets go, what the bench says about one that can never drive, and which of them count in estimates. |
| `src/wheelparts.ts`, `src/tyres.ts`, `src/wheelroom.ts`, `src/wheelmesh.ts`, `src/wheelcard.ts` | Wheels: the six sizes, what each of the five tyres does on each ground, how far a broad wheel can steer and rise before it rubs, how they look, and the card with their figures. |
| `src/track.ts`, `src/trackview.ts` | Tracks round wheels: which wheels belong to one, the shape of the loop, what is in the way, and drawing the running links. |
| `src/treads.ts`, `src/tracktalk.ts` | Tracks on the ground: grip, load, rolling and steering, with all figures in `TREAD`; and what the bench says about them. |
| `src/strain.ts`, `src/strainview.ts` | How hard every joint, gear pair, chain, link and joined shaft is loaded, what gives way and why; and the strain colours (L). All limits stand in `LIMIT`. |
| `src/toughness.ts`, `src/toughview.ts`, `src/driven.ts` | How much a machine takes: Off, Sturdy (what everybody starts with) or Realistic, what a knock counts for in each, and the buttons to choose it; and whether the engines still reach the wheels after something gave way. |
| `src/loose.ts`, `src/looseview.ts` | Finds pieces that sway on their links, says which way, and shows where a link would hold them. |
| `src/switches.ts` | The settings that are remembered. Those that are on or off stand in the readouts and in the help. |
| `src/feel.ts` | What the camera does with speed. |
| `src/direction.ts` | Which way each engine turns, so W means forwards and engines on the same gears pull together. |
| `src/world.ts` | The meadow: terrain, lane, props and golden cogs. |
| `src/styles.ts`, `src/plan.ts`, `src/terrain.ts`, `src/weave.ts` | How the land is made: three styles, the plan of a whole world with its provinces, rain, rivers, lakes and landmarks, and what the ground is like at one spot. See *The land* below. |
| `src/lanes.ts`, `src/roads.ts` | Villages and which way the roads between them run, as part of the plan; and real roads made from that when somebody comes near, with cuttings, bridges and what a bridge is made of (`piece`, `solids`, shared by physics and drawing). |
| `src/land.ts`, `src/plants.ts` | The land as the game asks for it: height, colour, country, water, roads and soft ground at any place, and where trees, rocks, poles and signs stand. Plain arithmetic only, so every computer makes the same land. `CLEAR` in `src/world.ts` is half of what every road and bridge leaves free. |
| `src/ahead.ts`, `src/planner.ts`, `src/landmaps.ts` | Makes the plan of a world on other threads while the loading screen keeps moving, then the maps that the land is drawn from, and later the new rows of those as the machine moves. |
| `src/roam.ts` | Solid ground, trees and bridges laid ahead of the machine and taken away behind it, and keeping numbers small far from home. |
| `src/landview.ts`, `src/growview.ts`, `src/trees.ts` | Drawing that land to the horizon, and what grows on it. |
| `src/atlas.ts`, `src/names.ts` | The map, the choice of a world by number and style, and the slip that points home; what the great countries are called. |
| `src/chart.ts` | The land on the map, worked out in squares of a few milliseconds a frame and kept: coarse first, then sharp. |
| `src/places.ts`, `src/placeview.ts` | Places worth going to: one in most squares of 1,920 studs, every landmark and every village. Where each stands, what it is built of, what counts as reaching it, and drawing it with its flag. |
| `src/soft.ts`, `src/mire.ts`, `src/ruts.ts` | Mud and loose sand: where the ground is soft and how deep, what it does to wheels, tracks and frames, and the ruts that stay behind. |
| `src/park.ts`, `src/byways.ts` | Boggy Hollow, the off-road ground beside the road out of the meadow, with its trails, logs, rocks and arches; and the rough tracks to the places in the wide land. |
| `src/trails.ts`, `src/trailcard.ts`, `src/trailview.ts` | Driving a marked trail against the clock, the slip that tells where to go, and the boards and arrows out there. |
| `src/ridge.ts`, `src/ridgeworks.ts` | Cogbreaker Ridge, six obstacles that strength alone does not get past: where it lies in each world, its ground, posts, ledges and boards; and the planks and the big stone, which are real bodies while a machine is near. |
| `src/ridgerun.ts`, `src/ridgecard.ts`, `src/ridgeview.ts` | Trying one of them: the clock, the records and medals, the slip that tells what the matter is, and the bridge, stone, boards and flags out there. |
| `src/stuck.ts`, `src/mudcard.ts` | What each wheel does in soft ground, why it is hard going, and the little picture of it while you drive. |
| `src/mudlook.ts`, `src/rutview.ts`, `src/muck.ts` | How mud looks, the finer ground drawn where there are ruts, and mud and sand thrown by wheels. |
| `src/breaks.ts`, `src/breakview.ts`, `src/scars.ts` | Lanterns, fences, hedges, bushes and young trees that give way when hit hard enough, by anything that moves, and what lies about afterwards. Gunfire adds up, hit by hit, so it also fells big trees and cracks rocks; whatever cannot break shows a mark. |
| `src/gunparts.ts`, `src/guns.ts`, `src/gunview.ts`, `src/guncard.ts` | Guns: the list of parts, with `STEPS` putting every family in order from light to heavy; charge, shells, recoil, loading, hits and blasts, with all figures at the top of `guns.ts`; the looks of parts, shells, fire and smoke; and the bench card and the loading bars. A heavy shell is a body like any other, the small rounds of the quick guns are only points that fly, and every gun gets back exactly the push it gives. |
| `src/mounts.ts`, `src/aim.ts`, `src/aimview.ts`, `src/sightcard.ts` | The Gun sight: which motors turn which gun, worked out once per machine and again after a break or a change of gear; aiming, which presses those motors' keys and nothing else; the mouse, the camera and the two marks; and the bench card. |
| `src/rotors.ts`, `src/copter.ts`, `src/copterview.ts` | The Flight controller: which motors lift and what each does to the machine, the best blades for them, what it lifts and why it would not fly; flying, which presses the keys of those motors and nothing else; and the bench card, the keys and the row on screen. |
| `src/freestyle.ts`, `src/propwash.ts` | Flying a copter by hand in Angle, Horizon and Acro: rates, the controller, sharing out the motors, hover throttle and getting up again; and the shaking of blades that sink into their own air. |
| `src/fpv.ts`, `src/osd.ts` | The mouse, keys and game controller as two sticks, the camera on board and the settings; and what is written in that picture. |
| `src/cooling.ts` | Racing motors need the wind of their own propeller. Without one they hold nearly all of their pull back. |
| `src/rocketparts.ts`, `src/rocketplace.ts` | Fuel tanks, nozzles, solid boosters, nose cones, parachutes, warheads and fins: the list with all their figures, `ROCKET_STEPS` putting every family in order from small to large, and how they go together on the bench. |
| `src/selflight.ts` | Nozzles that light by themselves once every motor below them is empty (`beneath`), with a wait if wanted, and the Releases that let go first. Without anything below, they wait for the boosters at their sides. A nozzle put on top of a stage starts out that way (`rocketPlace`). |
| `src/rockets.ts`, `src/rocketview.ts` | Rockets in flight: who drinks from which tank, fuel that weighs something, jets that push and heat what they hit, stages, leaks and bursting tanks, throttle, swivelling nozzles and parachutes; and how it all looks. |
| `src/thinair.ts` | What height does to air and weight. Every force that uses either takes it from here, and so do the forecasts. |
| `src/highsky.ts` | How height looks: haze, sky, stars, moon, clouds seen from above, and the land bending away. |
| `src/heights.ts`, `src/climb.ts` | Heights with a name, the words for air and weight, somebody who lives up there, and the one object that main.ts asks about all of it. |
| `src/orbit.ts`, `src/orbitcard.ts`, `src/nose.ts` | The way round the world: the path ahead of a rocket, what it lacks, when an orbit begins and ends, laps and the best of them; the slip that shows all that; and pointing the nose where fins do nothing. |
| `src/rocketfacts.ts`, `src/rocketpanel.ts`, `src/flightlog.ts` | What the bench says about a rocket: the same flight worked out on paper, stage by stage, hints, the panel with the balance point and the line of the push; and the height record. |
| `src/pads.ts`, `src/padview.ts` | Landing pads at four distances from home, found in open and level spots of each world, and how they are painted and marked. |
| `src/effects.ts`, `src/kickup.ts`, `src/dirt.ts`, `src/ripples.ts`, `src/grime.ts`, `src/wet.ts`, `src/aftermath.ts` | Dust, dirt, spray, rings on water, sparks, exhaust and mud on the machine; what each ground throws up; and what shots, blasts and falling trees stir up. They only watch the simulation. |
| `src/release.ts` | The Release: letting go of what it holds on a key, at once or a moment later, and how far that flew. |
| `src/rangeground.ts`, `src/range.ts`, `src/rangeview.ts` | The firing range: where it lies and the way there, what stands on it (`LAYOUT`), what counts as down, standing up again, and drawing it all in a few calls. |
| `src/footing.ts` | How each region feels under the tyres, and water that carries what is light for its size. |
| `src/cargo.ts` | Magnets: what is in reach, picking up, letting go. |
| `src/workparts.ts`, `src/works.ts`, `src/workview.ts`, `src/workcard.ts` | Winch, rope, piston and grabber: the list of parts with all their figures; what they hold on to, pull and push, solved together with everything else; the looks of them; and the bench card and the line above the keys. |
| `src/guest.ts` | A second machine in the player's world: a whole `Sim` of its own that shares the physics world of its host, so that one step of the engine moves both. |
| `src/robotplan.ts`, `src/robotparts.ts` | [Runaway robots](#runaway-robots): the kinds, what each is like to meet, and the levels; and what each kind is built of. |
| `src/robottrips.ts` | Where they go: crews, and the round each crew travels, found over the land bit by bit. |
| `src/robotwits.ts`, `src/robotroom.ts`, `src/robotgunner.ts`, `src/robots.ts` | How a robot decides what to do, pressing only the keys a player has; what is in its way; when it shoots and at what; and waking, sleeping, wearing down and being beaten. |
| `src/robotface.ts`, `src/robotview.ts`, `src/robotfar.ts`, `src/robottracks.ts`, `src/robotcoarse.ts`, `src/robotplate.ts` | How robots are drawn: faces that look at you, few draw calls each, one simple shape for those far off, tracks in one go, small parts with fewer triangles; and the number plate that flies over to whoever won it. |
| `src/runaways.ts`, `src/robotsaves.ts` | Everything the player sees and hears of robots: the choice Off, Peaceful or On, name tags, messages, trails on the map, the count, the kinds met and the plates won; and what of that is kept, also from older versions. |
| `src/invent.ts`, `src/inventkit.ts`, `src/inventmoves.ts`, `src/inventbodies.ts`, `src/inventtools.ts`, `src/inventbalance.ts`, `src/inventcolours.ts` | [Robots that invent themselves](#robots-that-invent-themselves): putting one together from a number; the dice and the bench; ways to move, bodies, weapons, balance and colours. |
| `src/inventread.ts`, `src/robottools.ts`, `src/inventcrew.ts` | What follows from how one is built: how it fights, what a knock costs it, its name, what is said about it and what helps; which keys it presses for its tools; and who travels together. |
| `src/robotpicture.ts`, `src/robotgallery.ts`, `src/robotsheet.ts`, `robots.html` | Portraits: of those you beat, and a page with thirty of them for whoever works on the inventor. |
| `src/stage.ts`, `src/keepup.ts` | What keeps a full scene cheap. The stage works out places only for what moved and keeps branches with nothing to draw from the renderer. `Keepup` says how many steps go into each picture, and lets time run slower on a computer that cannot keep up. |
| `src/measure.ts` | For developers: what a picture costs, see [What a robot may cost](#what-a-robot-may-cost). |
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
| `src/main.ts`, `src/ui.ts` | Input, camera and panels. |
| `src/panel.ts` | The building blocks of every panel: keys, switches, steps, sliders, meters, values, slips. See Styling. |
| `src/manual.ts` | The words of the handbook, and the list of all keys. |
| `src/audio.ts` | The one door to all sound: what the rest of the game calls when something should be heard. |
| `src/enginesound.ts`, `src/enginevoice.ts` | What each engine sounds like (`VOICE`), which engines sound as one, and playing them by revs and load. |
| `src/hearing.ts`, `src/roadsound.ts` | What there is to hear of a machine on the move, read from the simulation without ever changing it; and the noise made from that. |
| `src/undertyre.ts` | What a tyre stands on, and how each ground sounds (`GROUNDS`). |
| `src/surroundings.ts` | Wind, water, birds, frogs and crickets, by region and time of day. |
| `src/noises.ts`, `src/mixer.ts`, `src/volumeview.ts` | Drawing every short sound and loop, putting them together at one steady loudness, and the volume card. |
| `src/style.css` | The look of the interface: colours, sizes and timings, and what is used in several places. See below. |

## Sound

There are no sound files. Every sound is drawn once as a row of numbers, when it is first needed, and shared from then on. Sound begins with the first click or key and rests while the tab is hidden. The note next to the sound button opens the volumes: everything, engines, effects, surroundings and the music box.

- A new engine is heard without any work: it gets a voice that suits its kind and strength. For a voice of its own, add a line to `VOICE` in `src/enginesound.ts`, under its id.
- A new ground needs a line in `GROUNDS` in `src/undertyre.ts`. `groundUnder` says where it is; if `soil` in `src/footing.ts` gives back a `sound` with that name, that comes first.
- A new short sound is an entry in `SHOTS` in `src/noises.ts`, played with `sound.play(name)`. At most 22 sound at once, and the least important give way.
- Engines that turn as one sound as one bigger engine. That keeps a machine with nineteen of them from howling, and costs no more than one.
- `Hearing` decides what is heard and makes no sound, so it is tested like everything else. It must only ever read from the simulation.

## The land

A world is a number and a style. Together they make one number, `world()`, and everything that is kept or worked out about a world goes by that. `DEFAULT` in `src/styles.ts` is the style of new worlds and of those saved or shared without one.

`plan` works the whole world out once: provinces, ranges and sea; wind and rain, and from those which country lies where; then water, which cuts the valleys; then rivers, lakes, canyons and landmarks. `laying` in `src/lanes.ts` adds villages and roads. That takes the better part of a second, so `ahead` does it on another thread and hands the result to `setWorld`. That thread stays: `landview.ts` asks it for new rows of its maps (`beyond` in `src/landmaps.ts`), and does them itself only when the answer is late or there is no such thread. Without that, as in the tests, the plan is made when something first asks for it. After that any spot can be asked for in about a microsecond, in any order. Everything comes round after `ROUND` studs, and only `+ - * /` and square roots are used.

The first minute of driving matters most, so home is small and has company. `ring` in a style names the seven countries right round it, `near` the landmarks that stand close by, each on another side, and `close` how many of its ranges pass within a few minutes. Further out the provinces are larger and come from the `deck`. Water runs away from home on all sides, so no river comes through the meadow. `test/lively.test.ts` measures how much the ground goes up and down on the way out, in every direction, and what stands on the horizon; `SHOW=1` prints it.

- `sample(x, z, cell)` fills `at`: height, colours, `at.road`, and `at.water`, how high water stands there. Without colour it is cheaper, and `lie()` adds the country when it is needed after all: `at.w`, `at.kind`, trees, snow and ash.
- **Water has no single level.** It is wet where the ground lies below the level at that spot. `waterLevel(x, z)` gives that level, `waterAt(x, z)` the same or null where it is dry, and `wetNear` says cheaply whether there is any water about. `SEA` is only the level of the sea.
- Roads are surveyed one at a time when somebody comes near (`prepare` does it ahead of time), and come in pieces that `next` ties together. `STEEP`, `GAP` and `DIP` in `src/roads.ts` say how steep they may be and when they go on a bridge. A gorge deeper than `DEEP` and at most `CHASM` points of a road wide is crossed from rim to rim. `broad` and `WORTH` in `src/lanes.ts` say how wide a water they cross and how much effort a road is worth.

To add a country, give it a line in `SORTS` in `src/styles.ts` (how fast it rises, hills, rock ridges in `crag`, ledges in `step`, knolls and gullies in `knob`, tables, dunes, rain, warmth), put its name in the `ring` or the `deck` of a style, the latter from dry to wet, and give it words in `src/names.ts`. Its colours and trees follow from warmth and rain in `lie` and `paint` of `src/terrain.ts`. How it drives follows from the nine kinds in `KINDS`, by `soil` in `src/footing.ts`.

To add a landmark, add its name to `Mark` and a row to the `marks` of a style (how many, how far it reaches, how high), its shape where `src/terrain.ts` shapes the others, and its names and what it asks for to `MARKS` in `src/places.ts`. It gets a flag, a name on the map and, if `laying` finds a way, a road to its foot.

To add a style, add an entry to `STYLES`. Never change the order, and change an existing style only on purpose: players share worlds by number, and `test/land.test.ts` notices.

## Mud

`landAt` is the top of the ground. Where it is soft the solid ground that the physics knows (`bed` in `src/soft.ts`) lies lower, and the layer between holds things up by itself (`src/mire.ts`): a wheel goes down until enough of it presses on the mud for the load it carries, so wide, large and lightly loaded wheels stay near the top. Pushing mud aside costs pull, slipping digs, and what was dug holds nothing up. `STUFF` has the numbers for mud and for sand. Firm ground takes none of this path, so nothing changes on roads or in the meadow.

Ruts are kept in plots of ten studs, at most `MOST` of them; the ones driven over longest ago close up first. To change a trail, edit `TRAILS` in `src/park.ts`: each point has a place, a height, how deep it is soft and how far it leans. `test/mud.test.ts` drives the hardest one with a truck, a tracked machine and a road car.

## Runaway robots

Robots travel the wild country and are off until the player chooses Peaceful or On below the map (M). They go about in crews of one to three, each on a round of its own, mostly about two thousand studs long: racers along the roads, lorries from place to place, others across country with a rest here and there. The meadow, the firing range, Boggy Hollow and places with a flag on the map have none near by. The map shows those in sight, and for a while where others were last seen or heard, and which way they were heading.

A robot is an ordinary machine on ordinary physics. It can only press the keys a player has, and knows only what it can see. Crews and their rounds follow from the world number alone, so they are the same on every visit, and the same from both sides of the line where the world comes round: a place that is used as a name or to pick something goes through `onto` or `turn` in `src/round.ts`, and a difference or a distance through `short` or `apart`. Looking for a round takes many small steps, each limited by counted work (`PIECE` in `src/robottrips.ts`), so that no picture has to wait for it. Far away a robot is only a place on its round. Within `WAKES` studs it is built and driven, at most `MOST` at a time.

`LEVELS` in `src/robotplan.ts` says how much a level takes, how well it aims and how often it shoots; the distance from home picks the level. A gun follows the player, then holds still at one point while its eye blinks, then fires at that point, so turning in that moment helps. The first shots go wide. At most two go for the player at once. Whoever stands over somebody walks off again after a few seconds, and when the player lies on its side they cheer and leave. A robot that is stuck where the player can see it tries to wriggle free; it is only set down afresh out of sight.

Every kind has a weakness, which its `tip` names, and the numbers must keep that promise. `ram` is what a knock costs it on its nose, its side and its back; `thick` is the same for guns; a robot that is out of breath (`winded`, after a charge or a jump) takes half as much again. Where one side is at least three times as soft as the nose (`softSides`), that side wears a glowing grille, and a good hit there throws orange sparks. Whoever keeps ramming the hard side is told that it was not felt, and hears the tip again. Two machines that hang on each other for more than `JAMMED` seconds are rocked apart by the robot, so that nobody is held for long.

In the first ring round home, which is level 1, nobody means harm.

To add a kind:

- Write its row in `KINDS` in `src/robotplan.ts`. `says` and `tip` are what the player is told at the first meeting. `levels` are those it lives at, `often` and `crew` how many there are, `errand` and `pace` how it travels, `liveries` three colours for each of its looks. `gun`, `flies`, `skids` and `whirls` say what it has.
- `manner` is how it fights: what it does, from how far it notices somebody, and what it does when somebody comes at it. A new way to fight is a word in `Manner` and a case in `Wits.plans` in `src/robotwits.ts`.
- Write what it is built of in `FORMS` in `src/robotparts.ts`: a list of ordinary parts facing along X, where its eyes are and what it wears. Parts that do not fit say so.
- Give it a line in `RAMS` and `WAYS` in `test/robotfights.test.ts`: what one ram may leave of it, and how it is to be beaten in two minutes.

`test/robots.test.ts` then builds every look of it at every level, drives and steers it, and checks that it hits what it aims at. `test/robottrips.test.ts` looks after the rounds, and `test/robotfights.test.ts` after the fights. Chains are not drawn on robots yet.

## Robots that invent themselves

Four out of five crews are machines that nobody designed. A robot like that is a code such as `g64c.160.28tc`: its own number, then its level, its country and its job in the crew, then the number of its family. `invent(code)` in `src/invent.ts` makes the whole machine from that, the same one on every computer, so nothing about it is ever saved but the code.

It goes like this, and whoever draws a bad card starts again with the next one, about a dozen times as a rule:

1. Dice choose the size (by level), a way to get about (by country), and what it should have. A large gun needs room, so weapons are chosen before the body is.
2. The chassis is laid: axles, motors that are strong enough for what it will weigh, batteries, springs.
3. A body is drawn on top, which also says where the face goes and where there is room for weapons.
4. The weapons go on, each on the first place where it fits. One that fits nowhere is replaced.
5. It is weighed. Wheels move out if it would fall over, motors grow if it is too heavy, and weights go into the chassis where it is too light. What still does not stand well, is too weak, would hardly turn, would plough up the ground with its nose or hangs together badly is thrown away (`NEEDS`, `clears` and `nimble` in `src/inventbalance.ts`). One whose nose is only just high enough is let out, but brakes gently (`gentle`), or it would dig in and stand on its head.
6. `src/inventread.ts` looks at the finished machine and works out how it fights, what a knock costs it on each side, its name and its tip. Nothing of this is chosen: add a longer barrel and it keeps further off. When it loses a weapon, `reads` is asked again with what is left.

Who fights on the ground has exactly one soft side, and `softOf` derives it from what the machine is made of: open batteries at the back, tools that only reach ahead, a plate behind, a long chassis that turns slowly. The costs, the tip and the grille all follow from that one answer. There, a knock costs at least three times what the nose takes; from level 4 on, ramming the nose gets nowhere. `COSTS` and `HARD` hold the numbers for each level. Flyers can be hit from anywhere if they can be hit at all, and a bomb on a pole goes off when it is shot, which costs its owner most of what it has.

Everything goes through the same questions as a part that the player puts down (`Bench.put`, `Bench.must`), so the player can build every one of them. There are no trial runs while you play. All of it is a generator that stops every few milliseconds, and `laid` in `src/robottrips.ts` takes one piece at a time. A crew shares its family, so it has the same colours and the same taste in bodies. The twelve kinds in `src/robotplan.ts` are the remaining fifth. The album counts the invented ones together, under `OTHERS` in `src/robotsaves.ts`.

To see them, run `npm run dev` and open `/robots.html?from=0&many=30`. `level`, `country` and `family` hold one of these still, `codes` shows particular ones, and `turn` is the side you look from, in radians (3.6 for the back).

**A way to get about** is a function in `src/inventmoves.ts` that puts parts on the bench and returns a `Ride`: where its wheels are, which of them steer and drive, its force and pace, and where the deck is free. With wheels only, a row in `LAYOUTS` and a line in `wheeled` will do. Otherwise add it to `WAYS` in `src/invent.ts`, with the level from which it is seen, how often, how long it may be and which countries suit it, and give it some words in `ON` in `src/inventread.ts`.

**A body** is a function in `DRAWINGS` in `src/inventbodies.ts`, which returns a `Hull`: the face, flat places for weapons (best first), nose and tail. It also wants a row in `BODY` in `src/invent.ts` and names in `WHAT`. Draw with measures that vary, and ask the `Ride` how wide and high you may go: `low` between the wheels, `over` above them.

**A weapon** is a row in `TOOLS` in `src/inventtools.ts`: where it goes, from which level, for which sizes, and `lay`, which returns its parts or null. If a key works it, say which in `act`, and `src/robottools.ts` presses it at the right moment. Only one tool may use the C key. Then give it words in `TITLE` and `HAS`, and a line in `softOf` if it says something about where the machine is weak.

Afterwards look at a few sheets, and run `test/invent.test.ts` for how they are built and driven, and `test/inventfights.test.ts` for whether tips are true and every level can be beaten. About one in a hundred still turns badly or loses a piece when it is driven hard.

## Cogbreaker Ridge

The crack asks for length, the giant steps for a wheel that reaches over the edge, the slant for a low machine or a rope, the slab for a winch, the old bridge for little weight on any one plank, and the big stone for a good hold. Nothing checks how it is done: a try counts when the machine, or the stone, has been in the `goal` box for a moment, so flying, bridging and blowing things up are all fine. K puts the machine back at the board, whole, and everything there in its place.

`ridgeSite` finds the spot: beside a road, nearly always 995 to 1480 studs from home, between the landing pads and clear of all roads, tracks and places, which are chosen first and do not move. The ridge has the same shape in every world, and its rock the same grip (`ROUGH`, `SLICK`), whatever country it lies in. All in it is counted as `u` along the road, `v` away from it, and the height over its own level.

To add another obstacle:

1. Shape its ground in `rise` in `src/ridge.ts`, on a grid of 2.5 studs. The ground cannot stand upright: for a wall, put blocks in `ridgePlace`, as the giant steps do. Give `PATHS` a track that leads there, and `POSTS` whatever a rope should hold on to.
2. Add an entry to `TRIALS`: the start, the goal, what the boards say, and the kilograms and horsepower for the two medals. The boards, flag, slip, map and records follow from that. Keep the `id`: saves know it by that. If a load has to get there, say `load`; what moves belongs in `src/ridgeworks.ts`.
3. Add it to `test/ridge.test.ts`: the off-roader has to fail it with W held down, and some machine has to pass it within both medals. Then drive it. A good one shows at a glance what the matter is, and has more than one answer.

## What a robot may cost

Everything within 210 studs of the player is worked out in full, 120 times a second, whether it can be seen or not. Beyond 265 a robot sleeps: it is a place on its round, and one simple shape that costs next to nothing. Six robots awake is the most to count on: with the processor slowed four times, the six dearest kinds all fighting at once still give about 30 pictures a second, while time runs at two thirds of its speed (without robots: 0.96). Real crews are three at most, and when a computer cannot keep up, fewer are woken.

| One robot awake, mean of the six dearest | Today | Aim |
|---|---|---|
| Share of a step, on a fast desktop, in a fight | 0.27 ms | 0.25 ms |
| The same, while it only travels | 0.2 ms | 0.2 ms |
| The same in a fight, slowed four times | 1.1 ms | 0.9 ms |
| Draw calls, with shadows | 6 | 8 |
| Triangles, with shadows | 60,000 | 85,000 |

To check, run `npm run dev`, take a large machine well away from home and type `await gearhead.measure(6)` in the console, then the same in a fresh outing with `gearhead.measure(0)`. Compare `step`, `calls` and `triangles`; for a slow computer, set the processor to 4x slowdown under Performance in the developer tools. Wheels cost the most, since each feels for the ground with a dozen rays, then whatever the physics engine has to keep apart. Robots wake one at a time, because putting one together takes as long as several steps.

## Styling

The interface is styled with [Tailwind CSS](https://tailwindcss.com) v4, through its Vite plugin (`vite.config.ts`). There is no other configuration.

- Colours, text sizes, corners, timings and the one breakpoint are tokens in `@theme` at the top of `src/style.css`. Change them there. Tailwind's own theme is left out, so only these exist. One step of spacing is one pixel: `p-14` is 14px.
- The interface is one instrument: warm grey faceplates (`plate`) with off-white keys, near-black displays (`screen`) for what is live. On a display all colours turn over by themselves, so every block works on both. Orange is what is on or what to do now, red is danger, green is done. Yellow belongs to the world: where things go on the bench, and on target. What is on also has a lamp, a bar or a pressed-in key, never a colour alone.
- Build panels from `src/panel.ts`: `key`, `toggle`, `steps` and `choice`, `slider`, `fact` and `facts`, `meter`, `lamp`, `dial`, `fold`, `Slip`, and `hang` for a card that opens from a key. They bring their look, their title for icons and their behaviour with the keyboard. Their classes are in `src/style.css`; utilities on the element win over them.
- Words are in Barlow; figures, key caps and values are in the mono face, so that they line up and do not jump.
- Panels have a place: `ui.sideA` on the left for what to do, `ui.sideB` on the right for what it is, `ui.stack` over the speed for what the machine has on board. Those who stand there do not need to know where the others are.
- While driving only the few keys that matter now are shown; `atHand` in `src/controls.ts` chooses them, and `?` shows all. Seen from on board everything but the picture goes away: see `.onboard`.
- Write class names out in full, with a space or quote after each, never glued to `${`, or the build does not find them.
- `on:` styles what the code marks with the class `on`, and `max-desk:` is for windows up to 760px wide.

Gears never collide with each other. Every shaft is one number (its speed), and gears, differentials and gearboxes are equations between those numbers, solved exactly together with tyre grip. A locking differential gets one equation more while it is locked, and slips until both sides turn alike before that one counts. A freewheel is such an equation while it drives; while it runs free, it is a one-way stop between its two shafts. Forwards is the way the engine on its yellow side turns it on W, in the gear that is in now, so W always gets through and S never does. That is why ratios are precise and a locked gear train is reported as jammed instead of shaking apart.

Body shapes are Slope, Outer corner, Inner corner, Curve, Round corner, Block, Plate, Window and Tube. Each is one line in `BODY` in `src/blocks.ts`. Its `shape` names a solid with flat faces that `model` makes for any size, and the picture, collision, weight, studs, drag and what the mouse hits all come from that one solid. The length is `n`; `high` and `wide` are saved at the end of a part's row, for these parts only. The small slope (`wedge`) is an ordinary part and stays as it was.

A gearbox is one line in `parts.ts`: its `box` says which gears it has, whether it goes back, how much torque it takes at its near end (`hold`, on Realistic; Sturdy is `boxes` times as much) and who shifts it. The simulation, strain, readouts, card and swapping follow from that; only its look in `meshes.ts` is by hand.

An axle can lie in any box under Shafts & gears in line with one of its shafts (`shafts` in `parts.ts`), and is threaded onto that shaft, so there is no collar. `inside` in `src/inbox.ts` says no where it would join two shafts that must stay apart, go through a closed side, or hit the worm. A box that turns a corner has `corner`: the turning force its bevels pass on before they strip, on Realistic; Sturdy is `strength` times as much. What runs straight through does not count.

The Hub motor, the Fast E-motor and the Twin-rotor E-motor (`packs` in their entry in `src/parts.ts`) need Battery packs. Everything that hangs together shares the power of its packs: when the motors want more than there is, each gets the same part of what it asked for. Power is force times speed, so pulling away costs hardly any and only the top end suffers. A pack never runs flat, and one that breaks off takes its power along. What a pack gives is `supply` in its entry; another part that gives power needs only the same figure. The E-motor and the Big E-motor need no pack.

Every size with every tyre is a part of its own (`wheelL`, `wheelL-mud`), so old saves need no change, and the plain one is the All-terrain tyre with every factor in `src/tyres.ts` at 1. Broad wheels take two to four studs and reach outwards from the one they are put on; `midOf` is their middle. They feel the ground in three planes side by side, so they stand by themselves, and the steering and the springs stop where the tyre would touch the machine.

A track is one part between two wheels in the same plane, and takes in every wheel (and every gear that meshes with nothing) between them. In the drivetrain it only says that all of these run at one surface speed. On the ground it feels with rays all along its lower run and up both ends; a few stations gather what they find, carry the weight and pull. No link has a body of its own. On earth, sand, mud and snow a part of the grip comes from the ground the links cover and not from the weight, so wide and double tracks pay off there; that part fades where links are dragged sideways, so tanks still turn, and is missing on rock, wood and decks. A and D brake the track on the inside of the bend, or turn motors on both sides against each other.

To add an example machine, add an entry to `src/examples.ts`; the tests check that every example fits together. Add `show: true` to list it with a picture among the showpieces. Machines that players built go into `src/players.ts`, just as they were saved.

To add a kit, add an entry to `KITS` in `src/kits.ts`: its parts, and the cells and sides that go against whatever is clicked. The tray, picture and tests follow by themselves.

Wings and flaps push on the air in proportion to speed squared, one stud of span at a time. Wings that touch, or go on across the body, count as one, and long narrow ones waste less. Beyond about fifteen degrees they stall. Each flap works out from where it sits whether it pitches, banks or turns the machine, so tails, wingtips and fins need no setting up. Drag uses the density of real air at half a metre to a stud; wings and propellers bite into air some twenty times thicker, or nothing this heavy would fly at these speeds. No push of the air may add energy.

A rocket without fins goes up too, but wobbles and leans over: its jet is never quite straight (`CROOKED`, and it swirls round at `SWIRL`), and the air turns a long body further aside (`TURNS`), which the open bell of a motor at the back only partly makes up for (`BELL`). Fins outdo all of it. Nothing else holds a rocket upright, unless its nozzle is set to swivel. `RUBS` is the drag along the sides, which sets the top speed. A solid booster pushes with `thrust` plus `more` for each stud, times its thickness squared, and has `total` push times seconds in each stud (`SOLID` in `src/rocketparts.ts`). The panel flies the same forces on paper (`climb` in `src/rocketfacts.ts`), so a new force belongs in both places; `test/rockets.test.ts` compares the two.

### High up

Up to `LOW` (500 studs, more than most mountains) height changes nothing at all: every factor is exactly 1. From there the air thins by the same part for every stretch (`THIN`), and the last of it fades between `FADES` and `END`. Weight falls with the distance from the middle of a world that is `BIG` studs deep. It falls with the distance itself and not with its square, so whatever goes up comes back, however fast it was.

| Height | Air | Grip of wings, fins and blades | Weight |
| --- | --- | --- | --- |
| up to 500 | 100 % | 100 % | 100 % |
| 1,000 | 89 % | 79 % | 94 % |
| 2,500 | 55 % | 30 % | 77 % |
| 5,000 | 24 % | 6 % | 58 % |
| 7,500 | 5 % | under 1 % | 47 % |
| 10,000 | none | none | 39 % |

Wings, fins and blades lose twice as fast what drag loses once (`gripOf`), which gives planes and copters a ceiling. Engines that burn something need air too, electric ones do not, and rockets bring their own. Above `END` something that goes `roundSpeed` (346 studs/s) along the ground falls past it for ever. The bend that makes this possible only turns a speed and never adds to it. The physics engine lets nothing go faster than 400 studs/s, and the forecast knows that.

From 2,000 studs a slip in the corner shows the path of a rocket as it would be without any more push: `follow` in `src/orbit.ts` goes along it in steps, through the same air, and `turns` gives the highest and the lowest point by rule. An orbit begins when the lowest point is above `END` with the motors off, and ends when it dips below. The ground goes by at the same speed at every height, so a lap is `ROUND` (38,400 studs) for all. Fins cannot turn a rocket up there. From `HOLDS` (2,000 studs) W, A, S and D move where its nose should point (`src/nose.ts`), and a Flight controller or a nozzle that swivels holds it there. O makes time run faster above the air, and on the long way down, with the motors off: the steps are the same, there are only more of them in each picture (`Keepup`).

The world is flat. It only looks round from high up: `bow` lets every vertex sink with the square of its distance from the camera, so the land ends in a round edge and never in a cut. Every material of three.js reads it. A new shader of your own has to do the same, or its things float above the land when seen from high up.

To add an errand, add an entry to `JOBS` in `src/world.ts` and its id to `OFFER` in `src/errands.ts`, which sets the order errands are offered in. Append to `JOBS`, never reorder it. New cargo needs a model in `src/neighbours.ts`, and every errand should leave a living mark in `src/marks.ts`.

A Flight controller makes anything with three or more motors that each lift fly like a drone: R and F go up and down, W and S forwards and back, A and D turn, Q and E go sideways. Let go and it stays level, at its height and in its place. It follows every motor through gears and boxes to the propellers that point up, and leaves alone what also turns wheels or a winch. Then it works the way a real one does: where to go tells how to lean, that tells how fast to turn, and that how hard each motor has to push. `shareOut` gives every motor its part, and when they cannot do everything, staying level goes before height, and height before where the nose points. Nothing is added to the physics: the real thrust, twist, torque and weight decide. What it did not expect, such as a load on a magnet, it feels as a push and leans against. Propellers that all turn the same way twist the machine round, so when you press Space it mirrors the blades of some and sets them to Hover, unless it is told to leave them alone. Six or eight propellers can lose one and fly on; four come down. To fly by program, pass `side` with the other keys to `sim.step`, and read `sim.copter`.

Anything with a Flight controller can also be flown by hand, as real pilots fly: 2 for Angle, 3 for Horizon and 4 for Acro, and 1 goes back to Hold, which everybody starts with. The sticks then ask for a speed of turning (`rateOf`), `Freestyle.step` works out with a P, an I and a D how hard to turn it, and `shareOut` gives each motor its part. Turning goes before throttle, so it stays steady at full throttle and at none. Here too only the keys of the motors are pressed, so a heavy machine with slow propellers is sluggish in Acro, and a light one is quick. `pushAt` says how much of its push a throttle gives. The choice belongs to the player and is not saved with the machine. To fly by program, set `sim.copter.style` and pass `sticks` to `sim.step`; roll to the right, nose down and nose to the right are above zero. Prop wash is felt only when flying by hand. Swift in the Garage is made for it.

To let anything aim, not only the player, use `sim.aim`: set `sim.aim.every = true` before `spawn` to aim guns without a sight too, call `sim.aim.at(point, speed)` as the target moves, fire when `sim.aim.ready`, and call `sim.aim.rest()` to stop. The speed is optional and makes it aim ahead. Each entry of `sim.aim.mounts` says in `trouble` why it cannot aim. It needs no camera or screen.

To add something that breaks, call `breaks.put` with a stand from `src/breaks.ts`; its strength is the mass times speed it takes in one blow, and `holds` is how much gunfire it takes, all hits together. `guns.blast(at, dir, power)` sets off a blast; reach, push and what breaks all follow from `power`, and 1 is the usual shell. To change what a region asks of a machine, edit `soil` in `src/footing.ts` and its place in `src/places.ts`.
