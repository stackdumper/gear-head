import { caps, h } from './panel.ts';

/** The handbook behind the ? key: one page for each subject, and all the keys. */
export interface Chapter { id: string; name: string; says: string[] }
export const CHAPTERS: Chapter[] = [
  { id: 'start', name: 'First steps', says: [
    'New here? Open the Garage and choose “Build it step by step” on any machine.',
    'Engines have a shaft at each end. Whatever touches a shaft end-to-end turns with it, and a steel collar shows where they are joined. Axles run through beam holes, gears and wheels thread onto axles, and gears mesh when their rims touch.',
    'To build underneath, press Move machine and then Up. If you put something lower than the bench, the machine makes room by itself.',
  ] },
  { id: 'shapes', name: 'Body shapes', says: [
    'For a body, open the Body shapes tab. Drag a piece to the size you want. A slope or a corner that you put against the side of a slope takes its height and slant, so a nose or a roof closes neatly. Any slope or curve can be made of glass, for a windscreen or a canopy.',
  ] },
  { id: 'gears', name: 'Gears and chains', says: [
    'Gears that do not reach each other? Pick the chain, click one gear or shaft, then click the other. Both ends turn the same way. Click a gear to change its size, chained or not.',
    'Gears come in two families: 8T, 24T and 40T join each other, and so do 16T, 32T and 48T. A 16T with a 32T halves the speed. Between the families you need a chain.',
    'A small gear driving a big one gives less speed and more torque. If a car will not climb, gear it down. If it is too slow, gear it up.',
    'To push something in a straight line, put a Rack on a Rack guide and a gear on its teeth. For steering, lay the rack across the car, join its ends to the wheels with links, and turn the gear with a Steering motor. The kit Rack steering has it all.',
  ] },
  { id: 'engines', name: 'Engines and gearboxes', says: [
    'Power is torque times speed. Electric and steam engines pull hardest from standstill. Petrol engines need to rev, and a gearbox keeps them where they pull. More power weighs more, and tyres can only hold so much.',
    'Electric motors need no gearbox and no reverse. A Hub motor goes straight on a beam or a steering hub, with the wheel on top of it. The Hub, Fast and Twin-rotor motors run on Battery packs, which go anywhere on the machine and never run flat. All packs feed all motors. With too few, a machine still pulls away hard, but has less power at speed. Click a motor or a pack to see how much there is.',
    'A gearbox pulls hard in a low gear and goes fast in a high one, in at the yellow end and out where the arrow points. Click one on the bench to see how fast each gear gets you and how much turning force it takes. Too weak a box strips its teeth. Several boxes follow Q and E together, and an automatic shifts by itself.',
    'A Freewheel lets engines of different kinds work together. Put one behind the slower motor, arrow away from it: it helps while it can keep up, and when the car goes faster it simply stays behind.',
  ] },
  { id: 'wheels', name: 'Wheels and tracks', says: [
    'Wheels come in six sizes, and each takes five tyres: click a wheel to change them. Large ones climb more and sink less, but they are heavy and ask for low gears. Leave room beside a broad one, or it cannot steer far. Road tyres hold on roads, paddles in mud, balloons on sand and rock, and steel rolls for ever. None is good at everything.',
    'For a tank, put wheels one behind the other, pick the track and click one of them: it goes round them all. Drag from one wheel to another for a shorter one. Raise the first and last wheel and it climbs better. Add, move or take away wheels and the track follows. To turn, A and D brake the track on one side, so put a differential between the two, or give each its own motor to turn on the spot.',
    'To make suspension, put a wheel on an arm, the arm on a hinge, and a shock absorber between the arm and the frame. A servo at the end of the arm steers it. For more travel, hold the wheel with sloping links instead: two above and two below that meet at an upright beam, and a fifth to keep it straight or to steer it.',
  ] },
  { id: 'links', name: 'Links and shafts', says: [
    'Links go on at any angle: click one hole, then another. With Ends on Fixed they never turn, so one bar holds two pieces as one; the next links you place keep the ends you chose last. Across a corner they make a frame stiff. A drive shaft joins two shafts that are not in line, such as an engine in the frame and a wheel on an arm.',
  ] },
  { id: 'work', name: 'Cranes and winches', says: [
    'For work, look under Wheels & motion. A Winch pulls a stuck machine out of the mud: U hooks its rope onto what you point at, or onto the nearest strong thing in front of it, R winds in, F lets out, and U lets go. Small trees come down when you pull too hard. A Winch drum does the same with the force of your engine, geared down as far as you like. A Piston pushes with T and pulls back with G, and stays where you leave it; next to a hinge it lifts an arm. A Grabber closes on what it touches with X. For a crane, tie a Rope, from the Joints tab, between a winch and the load.',
    'For a turret or a big crane, bolt a Slewing ring down by its underside, put a Worm screw at its rim with a motor on R and F, and build on its yellow top. Motors and guns up there answer to their own keys, and batteries reach them too. Shafts do not pass through the ring, so put the motor for something on top up there as well.',
  ] },
  { id: 'guns', name: 'Guns and missiles', says: [
    'For a gun, put a Breech on the machine, pointing where it should shoot, and a Cannon barrel on its yellow ring. Enter fires. Click the Breech to choose the charge and the shell, and another key for a second gun. Aim with a Slewing ring, turntables, worm boxes and servos. Big charges kick hard: build heavy and low, or put the gun on a Recoil slide with a shock absorber behind it. A Release lets go of what it holds when you press X, for catapults and trailers. The signs beside the deck lead to the firing range, where K stands everything up again.',
    'To aim with the mouse, put a Gun sight on the gun or on its turret. While you drive, the gun follows where you look, with the motors you built, and a click fires. The cross is where you look and the ring is where the shell will land. Keys still turn a motor by hand while you hold them. Esc or Tab frees the mouse. Bullseye in the Garage shows how.',
    'For fast fire, put on a Machine gun, which is ready as it is, or an Autocannon with a Light barrel, and hold Enter. A Heavy breech with a Heavy barrel hits hardest of all, and needs a very heavy machine.',
    'For a missile, put a Release on the machine and point its yellow face the way it should fly, about 40° up, for instance on a servo. Then, in one line on that yellow face: a Solid booster, a beam and a Warhead, with a Fin on each of the four sides right at the back. X lets go and lights it. Nozzles on a car simply make it go: put them on W.',
  ] },
  { id: 'flying', name: 'Flying', says: [
    'Wings lift once they move fast enough. Put flaps at the tail and the wingtips and they steer by themselves: R and F climb and dive, A and D bank. Let go to level out and glide down. Slow and nose-high, a wing stalls: drop the nose and gain speed. Long narrow wings glide furthest.',
    'To build a drone, point three or more propellers up, each with a motor of its own, and add a Flight controller. R takes off, and it hovers by itself when you let go. W, S, A and D steer, Q and E fly sideways, F lands. Click it on the bench to see what it lifts and weighs. Dragonfly in the Garage shows how.',
    'To fly it by hand like a real racing drone, press 4 for Acro. W and S move the throttle and it stays there, the mouse is the other stick, and A and D turn the nose. Nothing levels itself: that is what makes rolls, flips and loops possible. Angle on 2 levels itself and is the one to learn with, Horizon on 3 does both, and 1 is Hold again. 5 looks out from on board, 6 has the settings, and Esc frees the mouse. On a game controller the left stick is throttle and nose, the right one rolls and pitches, and the shoulder buttons change the way to fly and the view. If you crash on your back, hold W. Swift in the Garage is made for this.',
    'Above some speed the air holds everything back, four times as hard at twice the speed. Slopes and curves at both ends let it slip past, the longer the better, and parts right behind others hide from it. The readouts (I) say whether the air or the gearing sets the top speed.',
  ] },
  { id: 'rockets', name: 'Rockets and orbit', says: [
    'For a rocket, look under Rockets. Put a Nozzle on the yellow line of the deck, drag a Fuel tank up from it, put a Nose cone on top and a Fin on each of the four sides at the bottom. Press Space, hold R, and up it goes. F closes the throttle again. It flies without fins too, but then it wobbles and leans over; with them it goes straight, and higher. The panel says how high it will go and how much it can carry. For more, take a Big nozzle and a Wide tank. All the nozzles on one piece share all the fuel on that piece. A Parachute under the nose opens by itself on the way down, or with V.',
    'For a second stage, put another nozzle and another tank on top of the first tank. The new nozzle listens to T and G: press T when the first stage is empty, and its flame burns the old stage off. A Solid booster cannot be stopped once it is lit. A longer one pushes harder and burns a little longer, a thicker one pushes much harder. It lights whatever booster or nozzle sits on its front when it has burnt out. Hold it at the side with a Release on another key and you can drop it. Click a nozzle to let it swivel: then it keeps a rocket or a hovering platform upright.',
    'The air ends at 10,000 studs. To stay up there a rocket has to go round the world, at about 320 studs a second along the ground. Climb until the highest point of your path is above the air, coast up to it, turn the nose level and burn until the lowest point is above the air too. Above 2,000 studs a slip shows your path and says what is missing. Fins do nothing up there: with a Flight controller, W, A, S and D turn the nose, and it stays where you leave it. One lap is 38,400 studs at any height. To come home, turn round and push backwards.',
  ] },
];
export const BREAKS = 'Parts give way when they carry too much: they creak and blink red first. Long arms bend, so hold them at both ends or put a fixed link across the corner. Small gears carry less than big ones. On the bench everything is whole again. You choose how much they take:';
export const ROBOTS = 'If you like company, let runaway robots roam the land. Nobody sits in them. They travel, race, haul and rest whether you look or not, and none ever comes near the meadow. Close to home they are small and harmless; the further out you go, the bigger and cleverer they get. Look for dust and smoke. The beads on a robot\'s antenna say how tough it is, from one to five. The map (M) remembers where you last saw or heard one. Watch its face: it frowns when it means you, and its eyes flash red before it shoots, so turn or brake then. Every kind has a strong side and a weak one, and most of them see a ram coming. Whoever has just jumped aside is dizzy for a moment, and that is your chance. Beat one and its number plate is yours. When your machine cannot go on, they leave you alone.';

/** What every key does, for the two places there are: the bench, and out of doors. */
export const KEYS: [string, [string, string][]][] = [
  ['At the bench', [
    ['Click', 'Place a part. Drag to stretch beams, axles and body pieces'],
    ['Right-click', 'Remove the part under the cursor (or press X)'],
    ['Drag', 'Look around: right-drag anywhere, or left-drag on empty space. Keep dragging up to look at the machine from below, through the deck'],
    ['Scroll', 'Zoom'],
    ['W A S D', 'Move the view on the bench'],
    ['Y H', 'Raise or lower the view. Middle-drag, or Shift and right-drag, moves it any way. O looks closely at the part under the cursor or what you chose, and O again shows the whole machine'],
    ['R', 'Spin round the part in your hand, or the one under the cursor'],
    ['T', 'Tip it towards you'],
    ['V', 'Roll it to the right. The arrows round the part show the way. Shift with R, T or V goes back'],
    ['G F', 'Move or copy the part under the cursor'],
    ['⌘A', 'Choose the whole machine, to raise, lower, slide, turn or copy it. On Windows, Ctrl A'],
    ['Shift', 'Choose several parts: click them, or drag a box round them. Once more leaves them out. Then G, F, X and the turning keys work on all of them'],
    ['U J', 'Move up or down what you chose, or the whole machine. Shift with W A S D slides it'],
    ['Q E', 'Make a beam, axle or panel shorter or longer, or a gear smaller or bigger, in your hand or under the cursor. They also swap a T-box, a Differential and a Locking differential for one another, one gearbox for another, or the Big E-motor and the Fast one, and everything stays fastened. While driving they change gear'],
    ['Shift Q E', 'Make a body piece wider or narrower. With Alt instead of Shift, higher or lower. Q and E alone change its length'],
    ['1 to 9', 'Pick from the tray. Tab switches trays'],
    ['M Z N', 'Mirror, spin test, time of day'],
    ['Yellow line', 'The middle that Mirror copies across. Drag it by an arrow at either end, or press ⇆ next to Mirror to step it, turn it or centre it. What you built stays where it is'],
    ['Space', 'Take the machine out'],
  ]],
  ['Out of doors', [
    ['W A S D', 'Drive and steer, if the machine can. What else its keys do stands in the corner while you drive'],
    ['Q E', 'Change gear, or fly sideways'],
    ['Enter', 'Fire'],
    ['V X Z', 'Out in the meadow: join or open a clutch, lock a differential or a freewheel, or put a low range box into Low. Each part has its own key, which you can change'],
    ['C', 'Out in the meadow: pick up or let go with a magnet'],
    ['J B', 'The next errand, and putting its cargo back where it was'],
    ['⌫', 'Set the machine upright'],
    ['M', 'On the move: the map, the way home and the number of this world'],
    ['L', 'Show or hide how hard every part is loaded while driving, from pale to dark red'],
    ['Space', 'Back to the bench'],
    ['Controller', 'Triggers drive, left stick steers, right stick looks around, D-pad works arms. A magnet, B handbrake, X set down upright, Y next errand. Bumpers shift, press a stick for the clutch, Start goes out and back'],
  ]],
  ['Everywhere', [
    ['I', 'Show or hide the readouts: weight, balance point, engine power, and the speed and torque of any shaft you point at. Click one to pin it while driving'],
    ['N', 'Afternoon or dusk'],
    ['P', 'Save a picture'],
    ['?', 'This handbook, or all keys of the machine you are driving'],
  ]],
];
/** Names of keys as key caps, and anything that is not a key as words. */
const named = (k: string) => (k.split(' ').every(x => x.length === 1 || ['Shift', 'Space', 'Enter', '⌘A'].includes(x)) ? caps(k) : h('b', { className: 'text-sm' }, k));
export const keyPage = (): HTMLElement[] => KEYS.map(([name, rows]) => h('section', { className: 'mb-20' }, h('h3', {}, name), h('dl', { className: 'grid grid-cols-[auto_1fr] items-baseline gap-x-14 gap-y-7 text-sm leading-small' }, ...rows.flatMap(([k, what]) => [h('dt', { className: 'text-right' }, named(k)), h('dd', {}, what)]))));
