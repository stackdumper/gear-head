import '@fontsource/barlow-semi-condensed/latin-500.css';
import '@fontsource/barlow-semi-condensed/latin-600.css';
import '@fontsource/barlow-semi-condensed/latin-700.css';
import './style.css';
import * as THREE from 'three';
import RAPIER from '@dimforge/rapier3d-compat';
import type { V3 } from './math.ts';
import { ROTS, axisOf, clamp, dot, eq, qrot, smooth } from './math.ts';
import type { Part, PartSpec } from './build.ts';
import type { Mid } from './build.ts';
import { Build, cells, defOf, dirOf, liftNeeded, meshes, spec, standing } from './build.ts';
import type { Machine } from './drivetrain.ts';
import { closeness, rumble, shake, wideness } from './feel.ts';
import { figures } from './power.ts';
import { turning } from './direction.ts';
import { driving as through, forwardOf, oneWays } from './freewheel.ts';
import type { Coupling } from './couplings.ts';
import { couplings, fitCouplings } from './couplings.ts';
import { MirrorLine } from './mirrorline.ts';
import { Drive, compile, sheared } from './drivetrain.ts';
import { unlike } from './diffs.ts';
import type { View } from './meshes.ts';
import { LENS, alignTeeth, holeAxis, makeView, showClutch, showFreewheel, thumbnails } from './meshes.ts';
import type { Hit, Ray, Tool } from './placement.ts';
import { carry, pick, propose, stretch } from './placement.ts';
import { kinOf } from './blocks.ts';
import { grown, inHand as handSize, keepSize, shapeOf, sizeText, span } from './body.ts';
import type { Carried } from './placement.ts';
import type { Category } from './parts.ts';
import { boxCard, boxFacts } from './boxcard.ts';
import { packCard } from './packcard.ts';
import type { BoxFacts } from './boxcard.ts';
import { PARTS, PART_LIST, called, isDiff, isShift, sizesOf, swapsOf } from './parts.ts';
import type { Input } from './sim.ts';
import { GRAVITY, H, Sim, hubPivot, idle } from './sim.ts';
import { Scenery, skylight } from './scenery.ts';
import { Weld, loose as plain, weldWorld } from './weld.ts';
import { Puffs } from './puffs.ts';
import { Quality } from './quality.ts';
import { Sound } from './audio.ts';
import { CATS, UI, h as el, sizeRows, trayOf, turnPad } from './ui.ts';
import { EXAMPLES } from './examples.ts';
import { COGS, GOAL, JOBS, floorAt, frame as origin, groundAt } from './world.ts';
import { setWorld, world as world_ } from './land.ts';
import { placesIn, reached } from './places.ts';
import { soil } from './footing.ts';
import { Atlas, MOST, placeOf } from './atlas.ts';
import { Errands } from './errands.ts';
import { ErrandCard } from './errandcard.ts';
import { Neighbours } from './neighbours.ts';
import type { Grip } from './chain.ts';
import { chainEnds, chainOn, chainStat, gripAt, isChain, mirrorChain, proposeChain, teethOf } from './chain.ts';
import { KITS, kitOf, kitParts, proposeKit } from './kits.ts';
import { ChainView, fitChain, swell } from './chainview.ts';
import type { Tied } from './track.ts';
import { halfOf, isTrack, mirrorTrack, proposeTrack, retie, rollRadius, rollersOf, tiedTo, widthBlocked } from './track.ts';
import { fitTrack, runTracks } from './trackview.ts';
import { stuckStraight, trackFacts, trackNote } from './tracktalk.ts';
import { Guide } from './guide.ts';
import { Lap, RINGS, RingRun, clockText } from './course.ts';
import type { Records } from './records.ts';
import { PAR, Tracker, board, enter, sameWay, verdict } from './records.ts';
import { GhostView } from './ghostview.ts';
import { Bumps } from './bumps.ts';
import { BreakView } from './breakview.ts';
import { CourseView } from './courseview.ts';
import { PondLife } from './pondlife.ts';
import type { PadButton, PadState } from './pad.ts';
import { readPad } from './pad.ts';
import { SHOCK_PUSH, isShock } from './shock.ts';
import { isDriveshaft, isLink, proposeSpan, spanHolds, spanReach, spanStud, spanTool } from './link.ts';
import { layLinks } from './linkview.ts';
import { layBends } from './ujointview.ts';
import { noseUp, setDown, stuckOn, whatItMoves, whyStill } from './rescue.ts';
import { join, needChain, notTouching } from './join.ts';
import { Outside, clearer, drag, lookAt, onward, pan, tilt, zoom } from './benchview.ts';
import { Below } from './below.ts';
import { Double } from './groupview.ts';
import { Rings } from './joinview.ts';
import { DriveWays } from './waysview.ts';
import { Keys } from './keys.ts';
import { Moving } from './moving.ts';
import type { Turn } from './turning.ts';
import { looksSame, pinFor, sides, turnOfKey, turnOnce } from './turning.ts';
import { TurnArrows } from './turnview.ts';
import { Settings } from './switches.ts';
import type { Broken } from './strain.ts';
import { Strain, WARN } from './strain.ts';
import { STEPS, toughen } from './toughness.ts';
import { ToughView } from './toughview.ts';
import { StrainView, shadeOf } from './strainview.ts';
import { LooseView } from './looseview.ts';
import { Readouts } from './readouts.ts';
import { pivotOf } from './group.ts';
import type { Hint } from './controls.ts';
import { jointHints, seized, wayBack } from './controls.ts';

const store = <T>(k: string, d: T): T => { try { return JSON.parse(localStorage.getItem(`gearhead.${k}`) ?? 'null') ?? d; } catch { return d; } };
const keep = (k: string, v: unknown) => { try { localStorage.setItem(`gearhead.${k}`, JSON.stringify(v)); } catch { /* storage full or blocked: play on */ } };

{ // a shared link brings its world along
  const asked = Number(new URLSearchParams(location.search).get('world')), ok = (n: unknown): n is number => typeof n === 'number' && Number.isInteger(n) && n >= 1 && n <= MOST; if (ok(asked)) { keep('world', asked); history.replaceState(null, '', location.pathname); }
  const n = store<unknown>('world', 1); setWorld(ok(n) ? n : 1);
}
await RAPIER.init();
const app = document.getElementById('app')!;
const thumbs = thumbnails([...PART_LIST, ...KITS].map(p => p.id), trayOf('frame').map(p => p.id), id => PARTS[id]?.shape ? spec(id, [0, 0, 0], 0, { color: 3 }) : kitOf(id) ? kitParts(kitOf(id)!) : spec(id, [0, 0, 0], 0, { n: id === 'beam' || id === 'axle' ? 5 : PARTS[id].stretch ? 3 : 1, color: id === 'panel' ? 3 : id === 'wedge' ? 2 : id === 'balloon' ? 6 : 0 }), id => { if (trayOf(cat).some(p => p.id === id)) refreshTools(); if (guide.on && guide.missing[0]?.id === id) guide.refresh(); });

// ---- renderer --------------------------------------------------------------------------------
const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
/** Two dots a point is as sharp as anyone can see, and on a very large screen a little less is still plenty. */
const full = () => Math.min(devicePixelRatio, 2, Math.max(1, Math.sqrt(8e6 / (innerWidth * innerHeight)))), quality = new Quality(full);
renderer.shadowMap.autoUpdate = false; renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFShadowMap;
renderer.toneMapping = THREE.NeutralToneMapping; renderer.toneMappingExposure = 1;
renderer.domElement.className = 'view'; renderer.domElement.tabIndex = 0; app.append(renderer.domElement);
const canvas = renderer.domElement, scene = new THREE.Scene(), camera = new THREE.PerspectiveCamera(42, 1, 0.4, 9000);
const scenery = new Scenery(scene), course = new CourseView(scene), pond = new PondLife(scene), lap = new Lap(), rings = new RingRun();
let sim = new Sim(RAPIER);
const settings: Settings = new Settings((k, v) => keep(k, v), (k, d) => store<unknown>(k, d), () => heed());
function heed() { sim.help = settings.steer; sim.level = settings.level; if (driving && sim.m) tense(); }
const sound = new Sound();
const resize = () => { renderer.setPixelRatio(quality.share * full()); renderer.setSize(innerWidth, innerHeight); camera.aspect = innerWidth / innerHeight; camera.updateProjectionMatrix(); };
addEventListener('resize', resize); resize();

// ---- state -----------------------------------------------------------------------------------
const build = new Build();
const bench = new THREE.Group(); scene.add(bench); bench.add(scenery.grid); scenery.grid.position.y = 0.02;
let machine: Machine = compile([]), drive = new Drive(machine), seen = -1, lift = 0;
let views = new Map<number, View>(), benchAngle: number[] = [], bodyGroups: THREE.Group[] = [];
let driving = false, mirror = store('mirror', true), testing = false, cat: Category = 'frame', selected: number | null = null;
let linkFrom: Grip | null = null, linkDrag = false, linkFresh = false, band: ChainView | null = null; // the chain tool
let held: (Carried & { move: boolean; twin: boolean; color: number; links: Part[]; tied: Tied[] }) | null = null; // a part picked up from the bench, to move or copy
let shockFrom: V3 | null = null, loose: { key: string; group: THREE.Group } | null = null, hints: Hint[] = []; // the tool for shocks, links and drive shafts, and the keys shown while driving
const tool: Tool = { id: '', n: 5, color: 0, turn: 0 }, lengths: Record<string, number> = {}, sizes: Record<string, [number, number, number]> = {};
const found = new Set<number>(store<number[]>('cogs', [])), feats = new Set<string>(store<string[]>('feats', []));
const saves: Record<string, string> = store('saves', {});
const errands = new Errands(store<unknown>('errands', [])), neighbours = new Neighbours(scene); errands.begin(sim);
const headlights = [0, 1].map(() => { const l = new THREE.SpotLight('#ffdcb0', 0, 46, 0.55, 0.6, 1.1); scene.add(l, l.target); return l; });
const lamplight: THREE.Light[] = []; scene.traverse(o => { if (o instanceof THREE.SpotLight || o instanceof THREE.PointLight) { lamplight.push(o); o.visible = false; } }); // every light costs every pixel, so by day they are not there at all
/** The pictures the graphics card makes for itself: the painted ground and the sky that shines on the parts. */
const paint = () => { const pm = new THREE.PMREMGenerator(renderer); scene.environment = pm.fromScene(skylight(), 0.02).texture; pm.dispose(); scenery.ground.paint(renderer); };
paint(); canvas.addEventListener('webglcontextrestored', paint); // they are gone after the card was reset, by sleep for example
const hull = new Weld(), puffs = new Puffs(scene), broken = new BreakView(scene, scenery), world = weldWorld(scene); scene.add(hull.mesh); scene.matrixWorldAutoUpdate = false; // the machine on the bench, and everything in the meadow

/** Small feats, in the order they are suggested, each with a nudge for the bench. */
const FEATS: [string, string, string][] = [
  ['roll', 'Roll off the bench under your own power', 'Press Space to go out, then drive over any edge of the deck.'],
  ['build', 'Build a machine step by step', 'Every machine in the Garage has a booklet to build it from.'],
  ['strike', 'Knock over every skittle', 'Anything that rolls will do. A wide front catches more of them.'],
  ['lap', 'Drive a full lap of the lane', 'Go through the arch and follow the lane round. Your gears decide the time.'],
  ['crates', 'Topple the crate tower', 'It needs a good shove: a heavy machine, or a fast one.'],
  ['summit', 'Park on the summit', 'Too steep for most. Try a small gear driving a big one, or an engine on all four wheels.'],
  ['goal', 'Push the red ball between the posts', 'A flat, wide front keeps the ball from rolling away.'],
  ['air', 'Get all wheels off the ground for a moment', 'Take the wooden jump beside the lane as fast as you can.'],
  ['fast', 'Reach 25 studs per second', 'A stronger engine, or a big gear driving a small one, turns the wheels faster.'],
  ['fly', 'Fly fifteen studs above the grass', 'Balloons will do it. So will wings, once they move fast enough.'],
  ['rings', 'Fly through all eight rings in one outing', 'It takes something that can both climb and turn.'],
];
/** Something worth building for: the first feat still open, then the cogs, then a better lap. */
function idea(): { name: string; text: string } | null {
  const f = FEATS.find(([k]) => !feats.has(k)); if (f) return { name: f[1], text: f[2] };
  const c = COGS.findIndex((_, i) => !found.has(i)); if (c >= 0) return { name: 'Find a golden cog', text: `There is one here: ${COGS[c].hint.charAt(0).toLowerCase()}${COGS[c].hint.slice(1)}.` };
  const [n, t] = PAR.at(-1)!, best = Math.min(...Object.values(records).map(r => r.time), Infinity); return best > t ? { name: `Beat the ${n}`, text: `It laps the lane in ${clockText(t)}. Can something of yours go faster?` } : null;
}
let bestLap = store<number | null>('lap', null); const records = store<Records>('laps', {}), tracker = new Tracker(), ghost = new GhostView(scene), bumps = new Bumps(); let chased: Records[string] | null = null, hover = 0;

const ui = new UI(app, {
  pickTool, category: c => { cat = c; refreshTools(); },
  color: c => { tool.color = c; const p = part(selected); if (p && defOf(p).paint) build.edit(p.uid, { color: c }); else if (moving.any) { const l = build.parts.filter(q => moving.has(q.uid) && defOf(q).paint).map(q => q.uid); if (l.length) build.edit(l, { color: c }); } else if (tool.id === '') ui.toast('Colour picked', 'Used for the next part you place'); refreshTools(); clearGhost(); },
  mirror: flipMirror, whole: () => moving.all(true), test: () => { testing = !testing; status(); },
  undo: undo, redo: redo,
  drive: toggleDrive, rename: n => { build.name = n.trim() || 'Untitled machine'; keep('bench', build.serialize()); status(); }, edit: c => { const p = part(selected), twin = p && mirror && ((defOf(p).tune && (!defOf(p).engine || c.tune !== undefined)) || defOf(p).channels) ? twinOf(p) : null; if (p && isTrack(p) && c.tune) { const why = widthBlocked(build, twin ? [p.uid, twin.uid] : [p.uid], c.tune); if (why) { sound.nope(); ui.toast('No room for a wide track', why, 4000); return; } } if (p && isTrack(p) && c.tune !== undefined) beltWide = c.tune; if (p) build.edit(twin ? [p.uid, twin.uid] : p.uid, c); },
  turn: (t, back) => { if (selected !== null) turnPlaced(t, back, true); }, remove: () => { if (selected !== null) removePart(selected); }, carry: move => { if (selected !== null) pickUp(selected, move); }, lengthen: (by, dim) => { if (selected !== null) if (shapeOf(part(selected)!)) resizeBody(selected, by, dim); else lengthen(selected, by); }, size: id => { if (selected !== null) (kinOf(id).length ? recast : swapsOf(id).length ? exchange : regear)(selected, id); }, focusNote: () => { const n = machine.notes[0]; if (n?.loose !== undefined && sways.point()) { pickTool(null); sound.click(); return; } if (n) { pickTool(null); selected = n.uid; showSelection(); } },
  clear: () => { putDown(); build.clear(); build.name = 'Untitled machine'; selected = null; status(); ui.toast('Bench cleared', 'Undo brings it back'); },
  save: (as?: string) => { const had = saves[as ?? build.name], now = build.serialize(); if (!as && had && had !== now) return false; if (as) build.name = as; saves[build.name] = build.serialize(); keep('saves', saves); status(); ui.toast('Saved', build.name); return true; }, saves: () => saves, removeSave: n => { delete saves[n]; keep('saves', saves); },
  open: j => openMachine(j), follow, share: () => btoa(String.fromCharCode(...new TextEncoder().encode(build.serialize()))),
  unshare: c => { try { openMachine(new TextDecoder().decode(Uint8Array.from(atob(c), x => x.charCodeAt(0)))); ui.close(); } catch { ui.toast('That code did not work', 'Check that all of it was pasted'); } },
  sound: () => { sound.wake(); return sound.toggle(); }, dusk: () => { scenery.duskGoal = scenery.duskGoal ? 0 : 1; },
  found: () => ({ cogs: COGS.map((c, i) => ({ hint: c.hint, done: found.has(i) })), feats: FEATS.map(([k, name, hint]) => ({ name, hint, done: feats.has(k) })), laps: board(records), idea: idea(), errands: JOBS.map(j => ({ name: j.name, done: errands.done.has(j.id) })) }),
  again: () => { errands.restart(sim); keep('errands', []); }, switches: () => settings.list(),
}, thumbs, sound.on);
const strains = new StrainView(ui.root); let strain: Strain | null = null, broke: { first: Broken; at: number; more: number; dead?: boolean } | null = null; // how hard everything is loaded, while driving
const card = new ErrandCard(ui.root, { next: () => errands.next(), back: () => sendBack(), idea });
const visited = new Set(store<string[]>('places', []).filter?.(x => typeof x === 'string') ?? []); let clockwork = 0; scenery.been = p => visited.has(`${world_()}:${p.id}`);
const atlas = new Atlas(ui, { change: changeWorld, been: p => visited.has(`${world_()}:${p.id}`), machine: () => { if (!driving) return null; const { p, q } = sim.pose(machine.main), f = qrot(q, sim.forward()); return { ...placeOf(p[0], p[2]), yaw: Math.atan2(-f[2], f[0]) }; } });
/** Another land round the same meadow. Everything on the bench and everything found stays. */
function changeWorld(n: number) { if (driving) stopDriving(); setWorld(n); keep('world', n); atlas.goal = null; scenery.renew(); ui.toast(`World ${n}`, 'A different land lies round the meadow now'); }
const guide = new Guide(ui.root, bench, build, thumbs, { place: placeStep, leave: () => { guide.stop(); keep('booklet', null); notes(); } });

const moving = new Moving(ui.root, {
  build, bench, mouse: { get x() { return mouse.x; }, get y() { return mouse.y; }, get inside() { return mouse.inside; } }, mirror: () => mirror, views: () => views, ray: () => spot(mouse), yaw: () => view.yaw, tool: () => !!tool.id, holding: () => !!held?.move,
  screen: c => { const v = P0.set(c[0], c[1] + 0.5 + bench.position.y, c[2]).project(camera); return [((v.x + 1) / 2) * innerWidth, ((1 - v.y) / 2) * innerHeight]; },
  single: () => selected, unselect: () => { selected = null; selBox.set(null); }, goal: () => guide.goal, along: m => guide.moved(m), tip: (text, bad) => ui.hover(text, mouse.x, mouse.y, bad), toast: (...t) => ui.toast(...t), sound,
  panel: kids => { if (kids) ui.panel(kids); else showSelection(); }, all: on => ui.whole(on), flipped: () => onward(view.pitch) < 0,
});
const spins = store<Record<string, number>>('spins', {});
const readouts = new Readouts(ui.root, { build, bench, scene, camera, machine: () => (driving ? sim.m! : machine), drive: () => (driving ? sim.drive! : drive), sim: () => sim, driving: () => driving, ray: () => { if (!mouse.inside || press) return null; const r = spot(mouse); return { o: [r.o[0], r.o[1] + bench.position.y + 0.5, r.o[2]], d: r.d }; }, best: () => spins, keep }, store('readouts', false));
const tough = new ToughView(ui.root, settings, step => { if (!driving && selected !== null) showSelection(); if (broke) { ui.hush(); ui.toast(`Breaking: ${STEPS.find(s => s[0] === step)![1]}`, 'From now on. Space takes this one back to the bench, whole again', 4500); } });
readouts.extra = [...settings.list().map(s => ui.toggle(...s)), tough.steps(true)]; readouts.airy = [readouts.extra[1]]; ui.benchAt.append(tough.chip()); ui.outAt.append(tough.chip()); ui.choice = () => tough.steps();
function flipMirror() { mirror = !mirror; keep('mirror', mirror); clearGhost(); status(); moving.remirror(); line.update(); if (mirror) tellLine(); }
const line = new MirrorLine(ui.root, { build, bench, on: () => mirror && !driving, ray: () => spot(mouse), under: () => pick(build, spot(mouse), false), tip: t => { clearGhost(); ui.hover(t, mouse.x, mouse.y); }, click: () => sound.click(), set: moveLine,
  screen: c => { const v = P0.set(c[0], c[1] + 0.5 + bench.position.y, c[2]).project(camera); return [((v.x + 1) / 2) * innerWidth, ((1 - v.y) / 2) * innerHeight]; } });
ui.lineAt.append(line.button);
/** Whatever is in hand is taken up again afterwards, with its other side where the line now puts it. */
function moveLine(m: Mid) {
  const h = held?.move ? held : null, was = { ...tool }; if (h) putDown();
  moving.meanwhile(() => { build.line(m); changed(); });
  const p = h && build.parts.find(q => q.id === h.like.id && q.rot === h.like.rot && q.n === h.like.n && eq(q.pos, h.like.pos)); if (p) { pickUp(p.uid, true, cells(p)[h.cell]); Object.assign(tool, was); }
  clearGhost(); status();
}
/** Said once: that the middle can be moved. */
function tellLine() { if (store('line', false)) return; keep('line', true); ui.toast('Mirror builds both sides at once', 'The yellow line is the middle. Drag it by the arrow at either end', 4600); }

const part = (uid: number | null) => build.parts.find(p => p.uid === uid) ?? null;
function openMachine(json: string) { putDown(); const old = build.parts.length > 0; build.swap(json); selected = null; pickTool(null); status(); frameBench(); if (view.pitch < 0) view.pitch = 0.42; if (old) ui.toast(build.name, 'Undo brings back what was on the bench'); }

// ---- building along with the booklet ---------------------------------------------------------
function open(name: string, json: string) { const goal = new Build(); goal.load(json); guide.start(name, json, goal.parts); return goal; }
/** Start on an empty bench with the booklet for this machine. */
function follow(name: string, json: string) {
  putDown(); build.clear(); build.name = name; selected = null; pickTool(null); status();
  const goal = open(name, json); keep('booklet', { name, json }); turnPage(); frameBench(goal.parts); view.yaw = 0.72; view.pitch = 0.5;
}
let shelved: { name: string; json: string; era: number } | null = null;
/** The bench changed: work out which step comes next, and turn the bench if its parts are round the back. */
function turnPage() {
  // Another machine came onto the bench, or this one came back: the booklet goes with its own machine.
  if (guide.on && guide.era !== build.era) { shelved = { name: guide.name, json: guide.json, era: guide.era }; guide.stop(); keep('booklet', null); }
  if (!guide.on && shelved?.era === build.era) { const { name, json } = shelved; shelved = null; open(name, json); keep('booklet', { name, json }); }
  const had = String(also()), was = guide.json, did = guide.refresh(); if (guide.on && (guide.json !== was || guide.shifted)) { guide.shifted = false; keep('booklet', { name: guide.name, json: guide.json }); } if (String(also()) !== had) refreshTools();
  if (did === 'finished') { const { name } = guide; guide.stop(); keep('booklet', null); sound.chime(); feat('build', true); ui.toast(`${name} is finished!`, 'Press Space to take it out'); notes(); }
  if (did === 'turned' && guide.side() * Math.sin(view.yaw) < 0) view.yaw = -view.yaw;
}
function putOn(parts: PartSpec[]) { if (build.place(parts.map(p => ({ ...p }))).length) sound.click(); else { sound.nope(); ui.toast('Something is in the way', 'Take it off first, then try again'); } }
function placeStep() { if (guide.on && !driving) { if (held) { putDown(); turnPage(); } if (guide.on) putOn(guide.missing); } }
const eye = new THREE.Raycaster();
/** The glowing part under the cursor, unless another kind of part is in hand. */
function guided(): PartSpec | null {
  if (!guide.on || held) return null;
  eye.setFromCamera(new THREE.Vector2((mouse.x / innerWidth) * 2 - 1, 1 - (mouse.y / innerHeight) * 2), camera);
  const p = guide.under(eye); return p && (!tool.id || tool.id === p.id) ? p : null;
}

// ---- moving and copying parts -------------------------------------------------------------------
/** Take a part into the hand: the part itself, or another one just like it. */
function pickUp(uid: number, move: boolean, at?: V3) {
  const p = part(uid); if (!p || defOf(p).layer === 'link') return;
  putDown(); const twin = mirror ? twinOf(p) : null, like: PartSpec = { ...p, pos: [...p.pos] }, color = tool.color;
  const all = build.parts, tied = move ? tiedTo(all, twin ? [uid, twin.uid] : [uid]) : []; if (move) build.remove(twin ? [uid, twin.uid] : [uid]);
  const links = move ? all.filter(q => defOf(q).layer === 'link' && !isTrack(q) && !build.parts.some(r => r.uid === q.uid)) : [];
  pickTool(p.id); tool.rot = tool.on = undefined; tool.n = p.n; tool.high = p.high; tool.wide = p.wide; tool.color = p.color; const cell = at ? cells(p).findIndex(c => eq(c, at)) : 0;
  held = { like, cell: Math.max(0, cell), move, twin: move ? !!twin : mirror, color, links, tied }; refreshTools(); sound.pop();
}
/** Let go of what is in hand. A part that was being moved goes back where it was. */
function putDown() { moving.putDown(); const was = held; held = null; if (!was) return; tool.color = was.color; if (was.move) { build.cancel(); selected = null; } tool.id = ''; clearGhost(); refreshTools(); }
function undo() { if (held?.move || moving.inHand) { putDown(); sound.pop(); return; } putDown(); if (moving.through(() => build.undo())) sound.pop(); selected = null; status(); }
function redo() { putDown(); if (moving.through(() => build.redo())) sound.click(); selected = null; status(); }
/** Chains, shock absorbers, links and drive shafts that hung on a moved part, stretched to where it went. */
function follows(h: NonNullable<typeof held>, to: PartSpec): PartSpec[] {
  // Each stud goes where the same stud of the part went, also when the part was turned. The twin does the same, mirrored.
  const mine = cells(h.like), now = cells(to), flip = (c: V3): V3 => cells(build.mirrored(spec('beam', c, 0, { n: 1 })))[0], went = (c: V3) => now[mine.findIndex(m => eq(m, c))];
  const moved = (c: V3): V3 => went(c) ?? (h.twin && went(flip(c)) ? flip(went(flip(c))) : c);
  return h.links.map(l => { const a = moved(l.pos), b = moved([l.pos[0] + l.to![0], l.pos[1] + l.to![1], l.pos[2] + l.to![2]]); return build.drawn<PartSpec>(l, { ...l, pos: a, to: [b[0] - a[0], b[1] - a[1], b[2] - a[2]] }); });
}
/** Fit the whole machine between the toolbar and the parts tray. */
function frameBench(parts: PartSpec[] = build.parts) {
  const ys = parts.flatMap(p => cells(p).map(c => c[1] + (p.id === 'balloon' ? 4 : 0))), xs = parts.flatMap(p => cells(p).map(c => Math.max(Math.abs(c[0]), Math.abs(c[2])))), top = Math.max(3, ...ys), wide = Math.max(4, ...xs);
  view.target.set(0, top * 0.42, 0); view.dist = clamp((12 + Math.max(top * 2, wide * 2.6)) * clamp(640 / (innerHeight - 262), 1, 1.22), 20, 66); // a low window has less room above the tray
}
/** Parts the tray leaves out, but that are in hand or on this page of the booklet. */
const also = () => [tool.id, ...guide.missing.map(p => p.id)].filter(id => PARTS[id]?.old);
function refreshTools() { ui.tools(cat, tool.id || null, tool.color, also()); }
function status() { ui.bench(build.name, mirror, testing, build.canUndo, build.canRedo); }
function pickTool(id: string | null) {
  putDown(); moving.letGo(); if (tool.id) { lengths[tool.id] = tool.n; if (PARTS[tool.id]?.shape) sizes[tool.id] = handSize(tool); }
  tool.id = id ?? ''; tool.turn = 0; tool.rot = id ? kept[id] : undefined; tool.on = undefined; atHit = still = null; selected = null; linkFrom = null; shockFrom = null; clearGhost(); showSelection();
  if (id) { tool.n = lengths[id] ?? PARTS[id]?.stretch?.initial ?? 1; cat = PARTS[id]?.cat ?? 'kit'; }
  const s = id ? sizes[id] : undefined; tool.high = s?.[1]; tool.wide = s?.[2]; tool.sized = false; tool.tune = undefined;
  refreshTools(); hint(); if (id && !driving) showHand();
}

// ---- drawing the machine ---------------------------------------------------------------------
function rebuildViews() {
  for (const v of views.values()) { v.group.removeFromParent(); v.head?.removeFromParent(); v.chain?.dispose(); v.track?.dispose(); }
  views = new Map(); const phase = alignTeeth(build.parts, machine.chains);
  for (const p of build.parts) {
    const v = makeView(p, holeAxis(p, build.axle));
    for (const s of v.spinners) s.phase = phase.get(p.uid) ?? 0;
    v.link?.fit(p, build.parts); views.set(p.uid, v); bench.add(v.group); if (v.head) bench.add(v.head);
  }
  for (const c of machine.chains) {
    const old = views.get(c.part.uid)!, chain = fitChain([c.a, c.b], phase.get(c.a.uid) ?? 0);
    old.group.removeFromParent(); bench.add(chain.group); views.set(c.part.uid, { group: chain.group, spinners: [], bobbers: [], chain });
    for (const e of [c.a, c.b]) { const k = swell(e, [c.a, c.b]); for (const s of views.get(e.uid)!.spinners) s.obj.scale.set(1, k, k); }
  }
  for (const p of build.parts) if (isTrack(p)) { const track = fitTrack(p, build.parts); views.get(p.uid)!.group.removeFromParent(); if (track) bench.add(track.group); views.set(p.uid, { group: track?.group ?? new THREE.Group(), spinners: [], bobbers: [], ...(track ? { track } : {}) }); }
  fitCouplings(couplings(build.parts), u => views.get(u));
  const uids: number[] = [], pieces = [...views].flatMap(([uid, v]) => { const l = plain(...(v.head ? [v.group, v.head] : [v.group])); for (const _ of l) uids.push(uid); return l; });
  hull.dye = strains.take(uids); hull.take(pieces); under = null;
}
const sways = new LooseView(bench);
let under: { mid: V3; half: [number, number] } | null = null;
/** The soft shade under the machine: how the main body and the wheels stand over the ground right now. */
function shadeUnder() {
  const { belly, tilt, feet } = scenery.ground; let n = 0;
  if (!under) {
    const cs = build.parts.filter(p => !defOf(p).wheel && machine.bodyOf.get(p.uid) === machine.main).flatMap(cells); if (!cs.length) { tilt.value.w = 0; return; }
    const lo = [0, 1, 2].map(i => Math.min(...cs.map(c => c[i]))), hi = [0, 1, 2].map(i => Math.max(...cs.map(c => c[i]))); under = { mid: [(lo[0] + hi[0]) / 2, lo[1], (lo[2] + hi[2]) / 2], half: [(hi[0] - lo[0]) / 2 + 1.4, (hi[2] - lo[2]) / 2 + 1.4] };
  }
  const m = (driving ? bodyGroups[machine.main] : bench).matrixWorld, e = m.elements, l = Math.hypot(e[0], e[2]) || 1, at = P0.set(...under.mid).applyMatrix4(m);
  belly.value.set(at.x, at.z, ...under.half); tilt.value.set(e[0] / l, e[2] / l, 1 - smooth(0.5, 7, at.y - floorAt(at.x, at.z)), (Math.hypot(...under.half) + 7) ** 2);
  for (const p of build.parts) { const w = defOf(p).wheel; if (!w || n > 7) continue; const q = views.get(p.uid)!.group.matrixWorld.elements; feet.value[n++].set(q[12], q[13] - w.r, q[14], 1.6 / w.r ** 2); }
  for (; n < 8; n++) feet.value[n].set(0, -99, 0, 1);
}
function notes() { const own = guide.on ? null : trackNote(machine, drive), n = guide.on ? [] : own ? [...machine.notes, own] : machine.notes; sways.show(machine, machine.notes[0] === n[0] ? machine.notes[0]?.loose : undefined); ui.notes(n[0] ? `${defOf(part(n[0].uid)!).name}: ${n[0].text}` : null, n.length - 1); }
const hint = () => ui.empty(!build.parts.length && !guide.on && !tool.id && !driving);
function changed() {
  // Raised to make room underneath, or lowered again: on the screen it starts from where it was.
  const up = build.raised - raisedSeen.by; if (up && raisedSeen.era === build.era) { lift -= up; if (shockFrom) shockFrom = [shockFrom[0], shockFrom[1] + up, shockFrom[2]]; guide.moved({ q: 0, t: [0, up, 0] }); } raisedSeen = { by: build.raised, era: build.era };
  seen = build.version; machine = compile(build.parts); drive = new Drive(machine); benchAngle = machine.nodes.map(() => 0);
  rebuildViews(); keep('bench', build.serialize()); status(); hint();
  turnPage(); notes();
  if (part(selected) === null) selected = null;
  showSelection(); ui.mode(driving, !build.parts.length, []); clearGhost(); moving.changed();
}
let raisedSeen = { by: 0, era: 0 };
/** What to say when this only fits if the machine is raised. */
const room = (parts: PartSpec[]) => (-Math.min(0, ...parts.flatMap(p => cells(p).map(c => c[1]))) - liftNeeded(build.parts) > 0.05 ? 'The machine moves up to make room' : null);
/** Run every chain round its two ends, wherever the suspension has put them. */
function runChains(angle: number[], m: Machine) {
  for (const c of m.chains) {
    const v = views.get(c.part.uid); if (!v?.chain) continue;
    v.group.visible = !(driving && c.why); if (!v.group.visible) continue;
    v.chain.lay(views.get(c.a.uid)!.group.position.toArray(), views.get(c.b.uid)!.group.position.toArray(), angle[m.shaft(c.a.uid, 0)] * v.chain.r1);
  }
}
function pose(angle: number[], m: Machine) {
  for (const p of m.parts) {
    const v = views.get(p.uid); if (!v) continue;
    for (const s of v.spinners) s.obj.rotation.x = angle[m.shaft(p.uid, s.shaft)] * s.sign + s.phase;
    for (const b of v.bobbers) b.obj.position.y = b.base + Math.sin(angle[m.shaft(p.uid, b.shaft)] + b.phase) * b.amp;
    if (v.oneway) showFreewheel(v, driving ? sim.ways!.does(p.uid) : p.tune ? 'locked' : 'rests'); else showClutch(v, !!(driving ? sim.drive! : drive).clutches.get(p.uid));
  }
}
const frame = (color: string, w = 0.03) => { const o = new THREE.Group(), m = new THREE.MeshBasicMaterial({ color }), g = new THREE.BoxGeometry(1, 1, 1); for (let i = 0; i < 12; i++) o.add(new THREE.Mesh(g, m)); o.visible = false; bench.add(o); return { o, set(p: Part | null) {
  o.visible = !!p; if (!p) return;
  const cs = isTrack(p) ? rollersOf(p, build.parts).flatMap(q => [-1, 1].map(s => q.pos.map((x, i) => x + s * (i === axisOf(dirOf(p)) ? halfOf(p) - 0.45 : rollRadius(q) - 0.25)) as V3)) : cells(p), lo = [0, 1, 2].map(i => Math.min(...cs.map(c => c[i])) - 0.54), hi = [0, 1, 2].map(i => Math.max(...cs.map(c => c[i])) + 0.54); lo[1] += 0.5; hi[1] += 0.5;
  o.children.forEach((c, k) => { const a = k >> 2, s = [w, w, w], q = [0, 0, 0], [i, j] = [0, 1, 2].filter(x => x !== a); s[a] = hi[a] - lo[a] + w; q[a] = (hi[a] + lo[a]) / 2; q[i] = k & 1 ? hi[i] : lo[i]; q[j] = k & 2 ? hi[j] : lo[j]; c.scale.set(s[0], s[1], s[2]); c.position.set(q[0], q[1], q[2]); });
} }; };
const selBox = frame('#ffc22e', 0.07), hovBox = frame('#ffffff');
function showSelection() {
  const p = part(selected); selBox.set(p); if (driving) return;
  if (!moving.any) { const box = p && defOf(p).box; ui.select(p, p && !box ? ratios(p) : [], box ? boxCard(p, factsOf(p), settings.tough) : p && packCard(machine, p)); handKey = ''; }
}
let facts: { key: string; is: BoxFacts } | null = null;
/** What a gearbox does in this machine, worked out once for every change. */
function factsOf(p: Part): BoxFacts { const key = `${build.version} ${p.uid}`; if (facts?.key !== key) facts = { key, is: boxFacts(build.parts, p) }; return facts.is; }
/** How fast does this shaft turn compared with each engine? */
function ratios(p: Part): { big: string; small: string }[] {
  if (isTrack(p)) return trackFacts(p, machine, drive);
  const run = isChain(p) && machine.chains.find(c => c.part.uid === p.uid); if (run) return [chainStat(teethOf(run.a), teethOf(run.b))];
  if (isShock(p)) return [{ big: `Holds ${(SHOCK_PUSH[p.tune ?? 0] / GRAVITY).toFixed(0)}`, small: 'units of mass at the length you built it. With more on top it sits lower' }];
  if (isLink(p)) { const l = machine.links.find(q => q.part.uid === p.uid); return !l ? [] : l.a === l.b || !machine.play(l.a, l.b) ? [{ big: 'Brace', small: 'holds its two ends firmly together' }] : [{ big: l.pin ? 'Arm' : 'Rod', small: l.pin ? 'its pins let it swing one way and keep it straight the other way' : 'its ends swivel, so it only keeps their distance' }]; }
  if (isDriveshaft(p)) return [];
  const def = defOf(p); if (!def.shafts.length || def.engine) return [];
  const out: { big: string; small: string }[] = [], i = def.joint || def.shafts.length === 1 ? 0 : 1, n = machine.shaft(p.uid, i);
  for (const e of machine.parts.filter(q => defOf(q).engine)) {
    const m = machine.shaft(e.uid, 0), r = through(machine, drive, m).effect(m), k = Math.abs(r[n] / (r[m] || 1));
    if (!r[m] || k < 1e-4) continue;
    const f = (x: number) => (x >= 10 ? x.toFixed(0) : String(+x.toFixed(2)));
    out.push(k > 0.999 && k < 1.001 ? { big: 'Same speed', small: `as the ${defOf(e).name.toLowerCase()}` } : { big: k < 1 ? `${f(1 / k)}× slower` : `${f(k)}× faster`, small: `${k < 1 ? `and ${f(1 / k)}× stronger` : `but ${f(k)}× weaker`} than the ${defOf(e).name.toLowerCase()}` });
  }
  return out.filter((s, i) => out.findIndex(t => t.big === s.big && t.small === s.small) === i).slice(0, 2);
}

// ---- ghost part --------------------------------------------------------------------------------
const joinRings = new Rings(bench), ways = new DriveWays(bench); let swapping: number | null = null, takes: string | null = null; // where a gear would mesh, and the gear a click takes instead
let ghostKey = '', ghosts: THREE.Object3D[] = [], proposal: { parts: PartSpec[]; ok: boolean; why: string | null } | null = null;
const inHand = new Double(bench, false);
/** Draw all that is in hand in its own colours, dimmed and with its edges; striped when it does not fit. */
function dress(ok: boolean) { inHand.wrap([...ghosts, ...(band?.group.visible ? [band.group] : []), ...(loose ? [loose.group] : [])]); inHand.fits(ok); }
function clearGhost() { ghosts.forEach(g => g.removeFromParent()); ghosts = []; ghostKey = ''; proposal = null; band?.dispose(); band = null; loose?.group.removeFromParent(); loose = null; inHand.hide(); ui.hover(null); hovBox.set(null); joinRings.show([]); ways.show(null); takes = swapping = null; }
/** What a click would join end to end shows on the part in hand already. */
function joinGhosts(parts: Part[], shown: Map<number, View>) { fitCouplings(couplings([...build.parts, ...parts]).filter(c => [...c.a, ...c.b].some(s => s.part.uid < 0)), u => shown.get(u), p => p.uid < 0); }
function showGhost(p: PartSpec, why: string | null, both = held ? held.twin : mirror) {
  const list = [p]; if (both) { const m = build.mirrored(p), a = cells(p), b = cells(m); if (!a.every(c => b.some(d => eq(c, d)))) list.push(m); }
  proposal = { parts: list, ok: !why, why };
  const k = JSON.stringify([list, why]) + build.version; if (k === ghostKey) return;
  ghosts.forEach(g => g.removeFromParent()); ghosts = []; ghostKey = k; const shown = new Map<number, View>();
  const phase = !why && defOf(p).gear ? alignTeeth([...build.parts, { ...p, uid: -1 }], machine.chains) : null;
  list.forEach((q, i) => {
    const bad = !!why || (i > 0 && !!build.blocked(q)); if (bad && i) return;
    const v = makeView(q, holeAxis({ ...q, uid: -1 }, build.axle)), g = new THREE.Group(); g.add(v.group); if (v.head) g.add(v.head);
    if (phase && !i) v.spinners.forEach(s => { s.obj.rotation.x = phase.get(-1) ?? 0; });
    bench.add(g); ghosts.push(g); shown.set(-1 - i, v);
  });
  if (!why) joinGhosts(list.map((q, i) => ({ ...q, uid: -1 - i })).filter(q => shown.has(q.uid)), shown);
  dress(!why);
}

/** A whole kit at once, and its mirror image when there is one. */
function showKit(h: Hit) {
  const r = proposeKit(build, tool, h, mirror), list = [...r.parts, ...r.twin], k = JSON.stringify([list, r.why]) + build.version;
  proposal = { parts: list, ok: !r.why, why: r.why }; hovBox.set(null); ui.hover(r.why ?? room(list) ?? r.say, mouse.x, mouse.y, !!r.why); if (k === ghostKey) return;
  ghosts.forEach(g => g.removeFromParent()); ghosts = []; ghostKey = k;
  const shown = new Map<number, View>(), all = [...build.parts, ...list.map((p, i) => ({ ...p, uid: -1 - i }))], axles = new Map(all.filter(p => p.id === 'axle').flatMap(p => cells(p).map(c => [String(c.map(x => x + 0)), p] as const))), phase = r.why ? null : alignTeeth(all, machine.chains);
  list.forEach((p, i) => {
    const v = makeView(p, holeAxis({ ...p, uid: -1 - i }, axles)), g = new THREE.Group(); g.add(v.group); if (v.head) g.add(v.head);
    for (const s of v.spinners) s.obj.rotation.x = phase?.get(-1 - i) ?? 0;
    bench.add(g); ghosts.push(g); shown.set(-1 - i, v);
  });
  if (!r.why) joinGhosts(list.map((q, i) => ({ ...q, uid: -1 - i })), shown);
  dress(!r.why);
}

// ---- chain tool: point at one shaft, then at another ---------------------------------------------
function linkHit() { const h = hoverHit(); return { h, r: proposeChain(build, linkFrom, h) }; }
function hoverChain() {
  const { h, r } = linkHit(), whole = r.parts.some(isChain), list = whole && mirror ? [...r.parts, ...mirrorChain(build, r.parts, build.mirrored)] : r.parts;
  proposal = whole ? { parts: list, ok: true, why: null } : null;
  const k = JSON.stringify(list) + build.version;
  if (k !== ghostKey) {
    ghosts.forEach(g => g.removeFromParent()); ghosts = []; ghostKey = k;
    const added = list.map((q, i) => ({ ...q, uid: -1 - i })), all = [...build.parts, ...added], links = added.flatMap(q => { const e = isChain(q) && chainEnds(q, all); return e ? [{ a: e[0], b: e[1] }] : []; }), phase = alignTeeth(all, [...machine.chains, ...links]);
    for (const q of added) {
      const ends = isChain(q) && chainEnds(q, all), v = ends ? null : makeView(q), g = v ? v.group : fitChain(ends as [Part, Part], phase.get((ends as [Part, Part])[0].uid)).group;
      if (v) for (const s of v.spinners) s.obj.rotation.x = phase.get(q.uid) ?? 0;
      bench.add(g); ghosts.push(g);
    }
    dress(true);
  }
  // Until the second shaft is found, a loose end of chain follows the cursor.
  const s = linkFrom && !whole ? r.start : undefined, ray = spot(mouse), t = s ? (s.cell[s.axis] - ray.o[s.axis]) / ray.d[s.axis] : -1;
  if (s && t > 0 && t < 120) {
    const a: V3 = [s.cell[0], s.cell[1] + 0.5, s.cell[2]], b: V3 = [ray.o[0] + ray.d[0] * t, ray.o[1] + ray.d[1] * t + 0.5, ray.o[2] + ray.d[2] * t], d = Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]);
    if (d > 40) for (let i = 0; i < 3; i++) b[i] = a[i] + ((b[i] - a[i]) * 40) / d;
    const kind = `${s.axis}|${s.teeth}|${s.pitch}|${!!r.why}`;
    if (band?.group.name !== kind) { band?.dispose(); band = new ChainView(s.axis, s.teeth, 8, undefined, undefined, s.pitch); band.group.name = kind; bench.add(band.group); }
    band.group.visible = d > 0.6; band.lay(a, b, 0, true); const at = `${a}|${b}|${k}`; if (band.group.userData.at !== at) { band.group.userData.at = at; dress(!r.why); }
  } else if (band) { band.dispose(); band = null; dress(!r.why); }
  hovBox.set(!whole && r.start && !r.parts.length && !linkFrom ? h?.part ?? null : null);
  ui.hover(r.why ?? r.say, mouse.x, mouse.y, !!r.why);
}
/** First click takes hold of a shaft. The second click, or letting go of a drag, makes the link. */
function linkUp(moved: boolean) {
  const fresh = linkFresh; linkFresh = linkDrag = false;
  if (fresh && !moved) { sound.click(); return; }
  updateHover();
  if (proposal?.ok) { commit(); linkFrom = null; clearGhost(); } else if (linkHit().h?.part) sound.nope();
}

// ---- track tool: a click lays one round all wheels in line, a drag from wheel to wheel round those between ------------------
let beltFrom: number | null = null, beltWide = 0; // the width chosen last
function hoverTrack() {
  const h = hoverHit(), from = press?.moved ? beltFrom : null, r = [beltWide, 0].map(w => proposeTrack(build, from, h, w)).find((r, i) => i || !r.why)!, list: PartSpec[] = r.part ? [r.part] : [];
  if (r.part && !r.why && mirror) { const m = mirrorTrack(build, r.part); if (m && !build.trial([r.part, m])) list.push(m); }
  proposal = r.part ? { parts: list, ok: !r.why, why: r.why } : null; const k = JSON.stringify([list, r.why]) + build.version;
  if (k !== ghostKey) { ghosts.forEach(g => g.removeFromParent()); ghosts = []; ghostKey = k; if (!list.length) inHand.hide(); for (const [i, p] of list.entries()) { const t = fitTrack({ ...p, uid: -1 - i }, build.parts); if (t) { bench.add(t.group); ghosts.push(t.group); } } if (ghosts.length) dress(!r.why); }
  hovBox.set(!r.part && h?.part && rollRadius(h.part) ? h.part : null); ui.hover(r.why ?? (r.say + (list.length > 1 ? ', on both sides' : '')), mouse.x, mouse.y, !!r.why);
}

// ---- shocks, links and drive shafts: click one end, then the other ------------------------------------------------------
function hoverShock() {
  const h = hoverHit(), stud = spanStud(build, tool.id, h), r = proposeSpan(build, tool.id, shockFrom, h);
  if (r.part) { loose?.group.removeFromParent(); loose = null; showGhost({ ...r.part, color: tool.color }, r.why); }
  else {
    ghosts.forEach(g => g.removeFromParent()); ghosts = []; ghostKey = ''; proposal = null; if (!shockFrom) inHand.hide();
    if (shockFrom) { // until the second end is found, it stretches after the cursor
      const ray = spot(mouse), from = shockFrom, t = ray.d.reduce((s, x, i) => s + x * (from[i] - ray.o[i]), 0), d = ray.d.map((x, i) => ray.o[i] + x * t - from[i]) as V3, l = Math.hypot(...d) || 1, k = clamp(l, ...spanReach(tool.id)) / l;
      const to = d.map(x => Math.round(x * k * 8) / 8) as V3, key = tool.id + String(to);
      if (loose?.key !== key) { loose?.group.removeFromParent(); loose = { key, group: makeView(spec(tool.id, from, 0, { to })).group }; bench.add(loose.group); dress(true); }
    }
  }
  const at = stud ?? shockFrom; hovBox.set(at ? { ...spec('beam', at, 0, { n: 1 }), uid: -1 } : null);
  ui.hover(r.why ?? r.say, mouse.x, mouse.y, !!r.why);
}
function shockUp(moved: boolean) {
  const fresh = linkFresh; linkFresh = linkDrag = false;
  if (fresh && !moved) { sound.click(); return; }
  updateHover();
  if (proposal?.ok) { commit(); shockFrom = null; clearGhost(); } else if (hoverHit()?.part) sound.nope();
}

// ---- camera --------------------------------------------------------------------------------------
const view = { yaw: 0.72, pitch: 0.42, dist: 26, target: new THREE.Vector3(0, 2, 0), at: new THREE.Vector3(0, 2, 0), y: 0.72, p: 0.42, d: 34, touched: -10 };
const keys = new Keys();
const spot = (o: { x: number; y: number }): Ray => {
  const v = new THREE.Vector3((o.x / innerWidth) * 2 - 1, -(o.y / innerHeight) * 2 + 1, 0.5).unproject(camera), c = camera.position, d = v.sub(c).normalize();
  return { o: [c.x, c.y - bench.position.y - 0.5, c.z], d: [d.x, d.y, d.z] };
};
const mouse = { x: 0, y: 0, inside: false };
/** An axle that fills the gap it was drawn in has its length from the gap, so the next one shouldn't copy it. */
function filled(p: PartSpec, anchor: V3) {
  if (p.id !== 'axle') return false;
  const d = dirOf(p), on = !!build.blocked({ ...p, n: p.n + 1 }), back = !!build.blocked({ ...p, n: p.n + 1, pos: [p.pos[0] - d[0], p.pos[1] - d[1], p.pos[2] - d[2]] });
  return p.n === 1 ? on && back : eq(p.pos, anchor) ? on : back;
}
let sizing: { uid: number; cell: V3; x: number; y: number } | null = null;
let press: { x: number; y: number; button: number; moved: boolean; orbit: boolean; stretch: { from: PartSpec; anchor: V3; free: boolean; side?: V3 } | null } | null = null;

function hoverHit(): Hit | null { return pick(build, spot(mouse), !!tool.id); }
function updateHover() {
  if (driving || !mouse.inside && !(still && tool.id) || ui.busy || press?.orbit) { arrows.hide(); line.away(); if (ghosts.length || hovBox.o.visible) clearGhost(); return; }
  if (!press && mouse.inside && line.hover(mouse.x, mouse.y)) { arrows.hide(); if (ghosts.length || hovBox.o.visible) clearGhost(); if (!line.dragging) ui.hover('Drag to move the mirror line', mouse.x, mouse.y); return; }
  if (moving.inHand) { arrows.hide(); hovBox.set(null); moving.hover(); return; }
  if (press?.stretch) { arrows.hide(); const p = press.moved ? stretch(press.stretch.from, press.stretch.anchor, spot(mouse), press.stretch.free, press.stretch.side) : press.stretch.from, why = build.blocked(p); showGhost(p, why); ui.hover(why ?? `${shapeOf(p) ? sizeText(p) : `Length ${p.n}`}${room([p]) ? `. ${room([p])}` : ''}`, mouse.x, mouse.y, !!why); return; }
  if (tool.id === 'chain') { arrows.hide(); hoverChain(); return; }
  if (tool.id === 'track' && !(mouse.inside && guided())) { arrows.hide(); hoverTrack(); return; }
  const g = mouse.inside ? guided() : null; if (g) { arrows.hide(); clearGhost(); ui.hover(`Put the ${called(g.id)} here`, mouse.x, mouse.y); return; }
  if (spanTool(tool.id)) { arrows.hide(); hoverShock(); return; }
  const h = mouse.inside ? hoverHit() : still;
  if (tool.id) {
    if (h && kitOf(tool.id)) { arrows.hide(); showKit(h); return; }
    const r = ghostAt(h); if (!r) { arrows.hide(); clearGhost(); return; }
    // Where nothing fits beside a box of this kind, a click swaps that one instead. Where there is room, it goes beside it as always.
    const other = !held && h?.part && h.part.id !== tool.id && swapsOf(tool.id).includes(h.part.id) ? h.part : null, on = r.why ? other : null; swapping = on?.uid ?? null;
    if (on) { arrows.hide(); joinRings.show([]); takes = null; const p = spec(tool.id, on.pos, on.rot); showGhost(p, null, false); hovBox.set(null); ways.show(p); ui.hover(`Click to swap the ${called(on.id)} for this. Everything stays fastened`, mouse.x, mouse.y); return; }
    const p = r.part, why = r.why ?? (held?.move && held.twin && build.trial([p, build.mirrored(p)]) ? 'There is no room for the one on the other side' : null); showGhost(p, why); hovBox.set(null); ui.hover(mouse.inside ? why ?? ([r.say ?? (other ? `Goes beside the ${called(other.id)}. To swap that one, press Esc, then Q or E` : isDiff(p.id) ? 'The drive goes in at yellow and comes out at orange' : defOf(p).oneway ? 'The engine goes on the yellow side. The arrow points to what it drives' : defOf(p).box ? 'The drive goes in at the yellow end and comes out where the arrow points' : shapeOf(p) ? sizeText(p) : null), room([p])].filter(t => t).join('. ') || null) : null, mouse.x, mouse.y, !!why); joinRings.show(r.rings); ways.show(p); takes = r.take; atHit = h; showTurns(p, h);
  } else { pointTurns(h); hovBox.set(h?.part ?? null); ways.show(h?.part && (isDiff(h.part.id) || defOf(h.part).oneway) ? h.part : part(selected)); const r = h?.part ? ratios(h.part)[0] : null, no = h?.part && notTouching(build, h.part), more = h?.part ? readouts.about(h.part) : ''; ui.hover(h?.part ? defOf(h.part).name + (r ? `: ${r.big.toLowerCase()}` : '') + (no ? `${r ? ', but' : ':'} ${no}` : more ? `${r ? '; ' : ': '}${more}` : '') : null, mouse.x, mouse.y); }
}
// ---- turning ------------------------------------------------------------------------------------------
const arrows = new TurnArrows(bench, ui.root), kept: Record<string, number> = {}, NONE: Record<Turn, boolean> = { spin: false, tip: false, roll: false }, MIDDLE: Hit = { t: 1, point: [0, -0.5, 0], part: null, cell: [0, -1, 0], normal: [0, 1, 0], rim: false };
let atHit: Hit | null = null, still: Hit | null = null, turnsKey = '', can = NONE, handKey = ''; // where the part in hand was last, and where it stays while a button is pressed
/** What the part in hand would do here. */
const ghostAt = (h: Hit | null, t = tool) => { const r = !h ? null : held ? carry(build, t, held, h) : propose(build, t, h); return still && !mouse.inside && r ? { part: r.part, why: r.why, say: null, rings: [], take: null } : join(build, t.id, h, spot(mouse), r, !!held); };
/** Parts that lie one way or another because of the face they are put on. A way round chosen for one face says nothing about the next. */
const faced = (id: string) => { const d = PARTS[id]; return d.layer !== 'solid' || !!(d.shape || d.joint || d.magnet || d.hub || d.air || d.shafts.length); };
/** What the tool would be after this turn, or why nothing would change. */
function tryTurn(now: PartSpec, h: Hit, turn: Turn, back: boolean): Tool | { why: string } {
  if (turn === 'spin' && defOf(now).layer === 'spin') for (let k = 1; k < 9; k++) { const t = { ...tool, turn: tool.turn + (back ? -k : k) }, p = ghostAt(h, t)?.part; if (p && !looksSame(p, now)) return t; }
  const on = held && defOf(now).layer === 'solid' && !defOf(now).hub || !faced(tool.id) ? undefined : String(h.normal.map(v => v + 0)), as = (rot: number): Tool => ({ ...tool, rot, on }), r = turnOnce(now, pinFor(turn, view.yaw, back), rot => ghostAt(h, as(rot))?.part ?? now);
  return 'why' in r ? r : as(r.rot);
}
function turnTool(turn: Turn, back: boolean) {
  if (kitOf(tool.id)) { if (turn === 'spin') { tool.turn += back ? -1 : 1; sound.click(); } else { sound.nope(); ui.toast('A kit knows which way is up', 'R tries another way round'); } return; }
  if (PARTS[tool.id].layer === 'link') { sound.nope(); ui.toast('Nothing to turn here', 'Click one end, then the other'); return; }
  const h = (mouse.inside ? hoverHit() : still) ?? atHit ?? MIDDLE; if (!mouse.inside) still = h; const now = ghostAt(h)?.part; if (!now) return; if (shapeOf(now) && !held) { keepSize(tool, now); tool.sized = true; } // it keeps the size it has just now
  const t = tryTurn(now, h, turn, back); if ('why' in t) { sound.nope(); ui.toast('Nothing to turn that way', t.why); return; }
  tool.rot = t.rot; tool.on = t.on; tool.turn = t.turn; sound.click();
}
/** The arrows round the part in hand, and the buttons that go with them. */
function showTurns(p: PartSpec, h: Hit | null) {
  const k = JSON.stringify([build.version, p, h?.cell, h?.normal, sides(view.yaw).near]); if (k !== turnsKey) { turnsKey = k; can = h ? { spin: !('why' in tryTurn(p, h, 'spin', false)), tip: !('why' in tryTurn(p, h, 'tip', false)), roll: !('why' in tryTurn(p, h, 'roll', false)) } : NONE; }
  arrows.show(p, view.yaw, can); showHand();
}
/** The panel for what is in hand. */
function showHand() {
  const def = PARTS[tool.id], kit = kitOf(tool.id); if (moving.any || !kit && (!def || def.layer === 'link')) return; const now = def?.shape ? ghosts.length && proposal ? proposal.parts[0] : { ...spec(tool.id, [0, 0, 0]), n: tool.n, high: tool.high ?? def.shape.size[0], wide: tool.wide ?? def.shape.size[1] } : null, k = tool.id + JSON.stringify([atHit && can, now && [now.n, now.high, now.wide, tool.tune]]); if (k === handKey) return; handKey = k;
  ui.panel([el('h2', {}, kit?.name ?? def.name), turnPad(turnTool, kit || !atHit ? undefined : can, kit ? ['spin'] : undefined), el('p', { className: 'more' }, kit ? 'Tries the other ways round.' : 'The arrows show the way. Shift goes back.'), ...(now && !held ? sizeRows(now, sizeTool, !!def.tune && [tool.tune ?? 0, t => { tool.tune = t; if (!mouse.inside) still ??= atHit; showHand(); }]) : [])]);
}
let spun: { uid: number; cell: V3; x: number; y: number; version: number } | null = null, rested = { uid: -1, since: 0 };
/** The part that would be turned, and the stud it goes round. */
function pivot(only = false): { p: Part; cell: V3 } | null {
  const old = spun && spun.version === build.version && (only ? spun.uid === selected : mouse.inside && spun.x === mouse.x && spun.y === mouse.y) ? part(spun.uid) : null; if (old) return { p: old, cell: spun!.cell }; // it may have turned away from under the mouse
  const h = !only && mouse.inside ? pick(build, spot(mouse), false) : null; if (h?.part) return { p: h.part, cell: h.cell };
  const p = part(selected), cs = p ? cells(p) : []; return p ? { p, cell: cs[cs.length >> 1] } : null;
}
function turnPlaced(turn: Turn, back: boolean, only = false) {
  const at = pivot(only); if (!at) { sound.nope(); ui.toast('Nothing to turn here', 'Point at a part first', 1500); return; }
  const { p, cell } = at, rise = moving.turnPart(p.uid, cell, pinFor(turn, view.yaw, back)); if (rise !== null) spun = { uid: p.uid, cell: [cell[0], cell[1] + rise, cell[2]], x: mouse.x, y: mouse.y, version: build.version };
}
/** Arrows on a part that is on the bench: the one that was clicked, or one that has been pointed at for a moment. */
function pointTurns(h: Hit | null) {
  const uid = h?.part?.uid ?? selected ?? -1; if (rested.uid !== uid) rested = { uid, since: clock }; const at = moving.any ? null : pivot();
  if (!at || defOf(at.p).layer === 'link' || at.p.uid !== selected && at.p.uid !== spun?.uid && clock - rested.since < 0.45) { arrows.hide(); return; }
  const k = JSON.stringify([build.version, at.p.uid, at.cell, sides(view.yaw).near]); if (k !== turnsKey) { turnsKey = k; const go = (t: Turn) => !('why' in Moving.look(at.p, at.cell, pinFor(t, view.yaw))); can = { spin: go('spin'), tip: go('tip'), roll: go('roll') }; }
  arrows.show(at.p, view.yaw, can);
}
function commit() {
  if (!proposal) return;
  if (swapping !== null) { const uid = swapping; clearGhost(); exchange(uid, tool.id); return; }
  if (!proposal.ok) { if (takes) { pickTool(takes); sound.pop(); } else sound.nope(); return; }
  const along = held?.move ? follows(held, proposal.parts[0]) : [], put = build.place([...proposal.parts, ...along]); if (!put.length) return;
  if (put.filter(p => p.to).length < along.length) ui.toast(`The ${called(along.find(l => !put.some(p => p.id === l.id && p.to))?.id ?? along[0].id)} came off`, 'It does not reach the new place');
  if (held?.move && held.tied.length) { const why = retie(build, held.tied, put); if (why) ui.toast('The track no longer goes round this wheel', why, 4500); held.tied = []; }
  if (!held && mirror && put.length === 2) tellLine();
  if (!held && tool.rot !== undefined && tool.on === undefined) kept[tool.id] = tool.rot;
  sound.click(); if (held?.move) { build.joinLast(); tool.color = held.color; held = null; tool.id = ''; clearGhost(); refreshTools(); }
}
const twinOf = (p: Part) => { const m = new Set(cells(build.mirrored(p)).map(String)); return build.parts.find(q => q.uid !== p.uid && q.id === p.id && cells(q).every(c => m.has(String(c)))) ?? null; };
function removePart(uid: number) {
  const p = part(uid); if (!p) return;
  const ids = [uid], twin = mirror ? twinOf(p) : null; if (twin) ids.push(twin.uid);
  if (selected !== null && ids.includes(selected)) selected = null;
  build.remove(ids); sound.pop();
}
/** Another size of gear in the same place, and what that does to its neighbours and its chain. The twin does the same. */
function regear(uid: number, id: string) {
  const p = part(uid); if (!p) return; const twin = mirror ? twinOf(p) : null, mates = () => build.parts.filter(q => meshes(part(uid)!, q)), was = mates();
  const why = build.regear(twin ? [uid, twin.uid] : [uid], id); if (why) { sound.nope(); ui.toast(`No room for the ${PARTS[id].name}`, why); return; }
  const now = mates(), names = (l: Part[]) => [...new Set(l.map(q => defOf(q).name))].join(' and the '), lost = was.filter(q => !now.includes(q)), won = now.filter(q => !was.includes(q));
  const run = chainOn(build.parts, part(uid)!), ends = run && chainEnds(run, build.parts), stat = ends && chainStat(teethOf(ends[0]), teethOf(ends[1]));
  sound.click(); if (selected !== null) showSelection();
  ui.toast(PARTS[id].name, lost.length ? `It no longer touches the ${names(lost)}${lost.some(q => needChain(part(uid)!, q)) ? '. These sizes need a chain' : ''}` : won.length ? `Now it joins the ${names(won)}` : stat ? (stat.big === 'Same speed' ? 'Both ends of the chain turn at the same speed' : `${stat.big}. ${stat.small}`) : '', lost.length ? 3600 : 2200);
}
const INSTEAD: Record<string, string> = { twospeed: 'Two gears, no reverse', gearbox: 'R and four gears', sixspeed: 'R and six gears, close together', heavybox: 'R and six gears. It takes several V12s', autobox: 'It shifts by itself. Stop and hold S for reverse' };
/** The next gearbox that fits here, in this direction. */
function nextBox(p: Part, by: number) {
  const kinds = swapsOf(p.id), at = kinds.indexOf(p.id), twin = mirror ? twinOf(p) : null; let why = '';
  for (let i = 1; i < kinds.length; i++) { const id = kinds[(at + by * i + kinds.length * i) % kinds.length], no = Build.of(build.parts).exchange(twin ? [p.uid, twin.uid] : [p.uid], id); if (!no) { exchange(p.uid, id); return; } why ||= no; }
  sound.nope(); ui.toast('No other gearbox fits here', why);
}
/** A T-box, a differential or a locking one in the place of another, or one gearbox in the place of another. The twin does the same. */
function exchange(uid: number, id: string) {
  const p = part(uid); if (!p) return; const was = p.id, twin = mirror ? twinOf(p) : null, why = build.exchange(twin ? [uid, twin.uid] : [uid], id); if (why) { sound.nope(); ui.toast(`No room for the ${PARTS[id].name}`, why); return; }
  if (isShift(id)) { sound.click(); if (selected !== null) showSelection(); ui.toast(PARTS[id].name, INSTEAD[id] ?? '', 3200); return; }
  if (defOf(p).engine) { sound.click(); if (selected !== null) showSelection(); ui.toast(PARTS[id].name, defOf({ id }).engine!.packs ? 'Faster, but with less pull. It runs on Battery packs' : 'More pull, but slower. It has its own battery', 3200); return; }
  const geared = isDiff(id), left = unlike(compile(build.parts), uid); sound.click(); if (selected !== null) showSelection();
  ui.toast(PARTS[id].name, isDiff(was) === geared ? (id === 'lockdiff' ? 'V locks it while driving' : 'Without a lock now') : `${geared ? 'Geared down 2:1 now: half the speed, twice the pull' : 'No 2:1 gearing now: twice the speed, half the pull'}${left ? '. Swap the other axles to match' : ''}`, isDiff(was) === geared ? 2200 : left ? 6000 : 4000);
}
/** Longer or shorter, at the end nearest `at`; without that, at whichever end has room. The twin does the same. */
function lengthen(uid: number, by: number, at?: V3) {
  const p = part(uid); if (!p) return; if (shapeOf(p)) { resizeBody(uid, by, 0, at); return; } const kinds = swapsOf(p.id); if (isShift(p.id)) { nextBox(p, by); return; } if (kinds.length) { exchange(uid, kinds[(kinds.indexOf(p.id) + by + kinds.length) % kinds.length]); return; } const sizes = sizesOf(p.id); if (sizes.length) { const id = sizes[sizes.indexOf(p.id) + by]; if (id) regear(uid, id); else { sound.nope(); ui.toast(`That is the ${by > 0 ? 'biggest' : 'smallest'} ${defOf(p).wheel ? 'wheel' : 'gear'}`, '', 1500); } return; }
  const twin = mirror ? twinOf(p) : null, tips = (q: PartSpec): V3[] => { const d = dirOf(q); return [q.pos, [q.pos[0] + d[0] * (q.n - 1), q.pos[1] + d[1] * (q.n - 1), q.pos[2] + d[2] * (q.n - 1)]]; }, near = at && dot([at[0] - p.pos[0], at[1] - p.pos[1], at[2] - p.pos[2]], dirOf(p)) < (p.n - 1) / 2 ? -1 : 1;
  let why: string | null = null;
  for (const end of at && p.n > 1 ? [near] : [1, -1]) {
    const ends: { uid: number; end: 1 | -1 }[] = [{ uid, end: end as 1 | -1 }];
    if (twin) { const tip = cells(build.mirrored(spec('beam', tips(p)[end > 0 ? 1 : 0], 0, { n: 1 })))[0]; ends.push({ uid: twin.uid, end: eq(tips(twin)[1], tip) ? 1 : -1 }); }
    const no = build.resize(ends, by); why ??= no; if (!no) { sound.click(); if (selected !== null) showSelection(); ui.toast(`${defOf(p).name}: ${p.n + by} long`, '', 1100); return; }
  }
  sound.nope(); ui.toast(by > 0 ? 'No longer than this' : 'No shorter than this', why ?? '');
}
/** A body piece bigger or smaller one way, at the side nearest `at`. The twin does the same. */
function resizeBody(uid: number, by: number, dim = 0, at?: V3) {
  const p = part(uid); if (!p) return; const twin = mirror ? twinOf(p) : null, { lo, hi } = span(p), d = ROTS[p.rot][dim], near = at && dot([at[0] - (lo[0] + hi[0]) / 2, at[1] - (lo[1] + hi[1]) / 2, at[2] - (lo[2] + hi[2]) / 2], d) < 0 ? -1 : 1; let why: string | null = null;
  for (const end of at && (dot(hi, d) !== dot(lo, d)) ? [near] : [1, -1]) {
    const q = grown(p, dim, by, end as 1 | -1), no: string | null = typeof q === 'string' ? q : build.become(new Map<number, PartSpec>([[uid, q], ...(twin ? [[twin.uid, build.mirrored(q)] as [number, PartSpec]] : [])])); why ??= no;
    if (!no && typeof q !== 'string') { sound.click(); if (selected !== null) showSelection(); ui.toast(`${defOf(p).name}: ${sizeText(q)}`, '', 1100); return; }
  }
  sound.nope(); ui.toast(by > 0 ? 'No bigger than this' : 'No smaller than this', why ?? '');
}
/** Another shape in the same place: a curve for a slope, a window for a plate. The twin does the same. */
function recast(uid: number, id: string) {
  const p = part(uid); if (!p) return; const twin = mirror ? twinOf(p) : null, why = build.become(new Map([p, ...(twin ? [twin] : [])].map(q => [q.uid, { ...q, id }]))); if (why) { sound.nope(); ui.toast(`No room for the ${called(id)}`, why); return; }
  sound.click(); showSelection(); ui.toast(PARTS[id].name, '', 1500);
}
/** Give the body piece in hand another size, from the one it has just now. */
function sizeTool(by: number, dim: number) {
  const h = (mouse.inside ? hoverHit() : still) ?? atHit ?? MIDDLE; if (!mouse.inside) still = h; const now = ghostAt(h)?.part; if (!now) return;
  const q = grown(now, dim, by, 1); if (typeof q === 'string') { sound.nope(); ui.toast(q, '', 1500); return; } keepSize(tool, q); tool.sized = true; sound.click(); showHand();
}
/** The part being pointed at, or else the one that was clicked. Whatever is pointed at has a white box round it. */
const aimed = () => (mouse.inside ? pick(build, spot(mouse), false)?.part?.uid : undefined) ?? selected;
function removeAimed(uid = aimed()) {
  if (held?.move) { // the part in hand is the one being looked at. It is off the bench already, so just let it go
    const { color, like } = held; held = null; tool.color = color; tool.id = ''; clearGhost(); refreshTools(); sound.pop(); ui.toast(`${defOf(like).name} removed`, 'Undo brings it back'); return;
  }
  if (uid === null) { sound.nope(); ui.toast('Nothing to remove here', 'Point at a part first', 1500); return; }
  removePart(uid); if (linkFrom && !part(linkFrom.uid)) linkFrom = null; if (shockFrom && !spanHolds(build, tool.id, shockFrom)) shockFrom = null;
}

// Once a name has been typed and the mouse is back at work on the bench, the keys belong to the bench again.
let typedAt = 0, roamed = 0; for (const type of ['focusin', 'input']) document.addEventListener(type, () => { typedAt = performance.now() + (type === 'input' ? 0 : 2500); roamed = 0; });
function leaveName(by: number) { const e = document.activeElement; if (!(e instanceof HTMLInputElement) || ui.busy || performance.now() - typedAt < 1000) return; roamed += by; if (roamed > 60) e.blur(); }

canvas.addEventListener('contextmenu', e => e.preventDefault());
canvas.addEventListener('pointerdown', e => {
  sound.wake(); canvas.setPointerCapture(e.pointerId); canvas.focus(); Object.assign(mouse, { x: e.clientX, y: e.clientY, inside: true });
  press = { x: e.clientX, y: e.clientY, button: e.button, moved: false, orbit: false, stretch: null };
  if (!driving && (line.down(e) || moving.down(e))) { press = null; return; }
  if (e.button === 0 && !driving && tool.id === 'chain') {
    const h = hoverHit(), g = gripAt(build, h); linkDrag = !!g; linkFresh = false;
    if (linkFrom && !part(linkFrom.uid)) linkFrom = null;
    if (g && !linkFrom && !proposeChain(build, null, h).why) { linkFrom = g; linkFresh = true; }
  } else if (e.button === 0 && !driving && tool.id === 'track') { const p = guided() ? null : hoverHit()?.part; beltFrom = p && rollRadius(p) ? p.uid : null; linkDrag = beltFrom !== null;
  } else if (e.button === 0 && !driving && spanTool(tool.id) && !guided()) {
    const stud = spanStud(build, tool.id, hoverHit()); linkDrag = !!stud; linkFresh = false;
    if (shockFrom && !spanHolds(build, tool.id, shockFrom)) shockFrom = null;
    if (stud && !shockFrom) { shockFrom = [...stud]; linkFresh = true; }
  } else if (e.button === 0 && !driving && tool.id && !held && !kitOf(tool.id) && !guided()) { const h = hoverHit(); if (h) { let { part: p, why } = propose(build, tool, h); if (why && PARTS[tool.id].stretch) ({ part: p, why } = propose(build, { ...tool, n: 1, high: 1, wide: 1, sized: true }, h)); if (!why && defOf(p).stretch) { const cs = cells(p), near = cs.find(c => eq(c, h.cell)) ?? cs.find(c => eq(c, [h.cell[0] + h.normal[0], h.cell[1] + h.normal[1], h.cell[2] + h.normal[2]])) ?? p.pos; press.stretch = { from: p, anchor: near, free: p.id === 'beam' || p.id === 'axle' && !h.part, side: h.normal }; } } }
});
canvas.addEventListener('pointermove', e => {
  still = null; const dx = e.clientX - mouse.x, dy = e.clientY - mouse.y; leaveName(Math.hypot(dx, dy)); Object.assign(mouse, { x: e.clientX, y: e.clientY, inside: true });
  if (line.move(e) || moving.over(e) || !press) return;
  if (!press.moved && Math.hypot(e.clientX - press.x, e.clientY - press.y) > 5) { press.moved = true; press.orbit = !press.stretch && !(linkDrag && press.button === 0); }
  if (press.orbit) { view.touched = clock; if (press.button === 1 || e.shiftKey) { if (!driving) drag(view, dx, dy, view.dist * 2 * Math.tan(camera.fov * Math.PI / 360) / innerHeight); } else { view.yaw += dx * 0.0062; view.pitch = tilt(view.pitch + dy * 0.0052, driving); if (driving) ride = view.pitch; } }
});
canvas.addEventListener('pointerup', e => {
  const p = press; press = null; if (driving && p && !p.moved && p.button === 0) readouts.pin(); if (line.up() || moving.up(e) || !p || driving) return;
  Object.assign(mouse, { x: e.clientX, y: e.clientY });
  if (moving.inHand) { if (!p.moved) { if (p.button === 0) moving.drop(); else if (p.button === 2) moving.putDown(); } return; }
  const g = p.button === 0 && !p.moved ? guided() : null;
  if (g) { linkFrom = shockFrom = null; putOn([g]); }
  else if (p.button === 0 && tool.id === 'chain') { if (!p.orbit) linkUp(p.moved); }
  else if (p.button === 0 && tool.id === 'track') { if (!p.orbit) { press = p; hoverTrack(); press = null; if (proposal?.ok) { commit(); clearGhost(); } else if (hoverHit()?.part) sound.nope(); beltFrom = null; } linkDrag = false; }
  else if (p.button === 0 && spanTool(tool.id)) { if (!p.orbit) shockUp(p.moved); }
  else if (p.button === 0 && tool.id && (!p.moved || p.stretch)) { press = { ...p }; updateHover(); press = null; if (p.stretch && p.moved && proposal?.ok && !filled(proposal.parts[0], p.stretch.anchor)) { const q = proposal.parts[0]; tool.n = q.n; if (shapeOf(q)) { keepSize(tool, q); tool.sized = true; } } commit(); }
  else if (p.button === 0 && !p.moved) { const h = hoverHit(); moving.letGo(); selected = h?.part?.uid ?? null; showSelection(); } else if (p.button === 2 && !p.moved) { const h = pick(build, spot(mouse), false); if (h?.part || held?.move) removeAimed(h?.part?.uid); }
});
canvas.addEventListener('pointercancel', () => { press = null; line.stop(); moving.stop(); });
canvas.addEventListener('pointerleave', () => { if (!press) mouse.inside = false; });
canvas.addEventListener('wheel', e => { e.preventDefault(); const h = driving ? null : pick(build, spot(mouse), false); zoom(view, Math.exp(clamp(e.deltaY, -80, 80) * 0.0028), 130, h?.part ? [h.cell[0], h.cell[1] + 0.5 + bench.position.y, h.cell[2]] : null); }, { passive: false });
const wholeView = () => frameBench(guide.on ? guide.goal : undefined);
/** Close to the part under the cursor or what is chosen, and with the same key back to all of it. */
function closeUp() {
  const at = mouse.inside ? pick(build, spot(mouse), false)?.part?.uid : undefined, some = at !== undefined && !moving.has(at) ? [at] : moving.any ? build.parts.filter(p => moving.has(p.uid)).map(p => p.uid) : at !== undefined ? [at] : selected !== null ? [selected] : [], key = some.join(), b = near;
  near = null; if (!some.length || b && b.at.equals(view.target) && (b.key === key || b.x === mouse.x && b.y === mouse.y)) { wholeView(); if (b?.pitch !== undefined && view.pitch < 0) view.pitch = b.pitch; return; }
  const parts = build.parts.filter(p => some.includes(p.uid)), was = view.pitch; lookAt(view, parts, bench.position.y); view.pitch = clearer(build, view, parts, bench.position.y); near = { pitch: view.pitch === was ? undefined : was, key, x: mouse.x, y: mouse.y, at: view.target.clone() };
}
let near: { /** before it went below to see the part */ pitch?: number; key: string; x: number; y: number; at: THREE.Vector3 } | null = null; const outside = new Outside();
const below = new Below({ scene, hemi: scenery.hemi, lines: [scenery.grid.material as THREE.Material, line.paint], ...scenery.heaven, keep: () => [bench, hull.mesh, readouts.marker, ...bodyGroups] }); // the picture from under the deck

/** Which way Q and E size a body piece: length, with Alt its height, with Shift its width. */
const dimOf = (e: KeyboardEvent) => (e.altKey ? 1 : e.shiftKey ? 2 : 0);
addEventListener('keydown', e => {
  if (e.key === 'Escape' && ui.busy) { ui.close(); return; }
  const typing = e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement; if (typing || ui.busy) return;
  const k = keys.name(e); sound.wake();
  if (e.metaKey || e.ctrlKey) { if (k === 'z' && !driving) { e.preventDefault(); if (e.shiftKey) redo(); else undo(); } else if (k === 'y' && !driving) { e.preventDefault(); redo(); } else if (k === 'a' && !driving) { e.preventDefault(); if (!e.repeat) moving.all(); } return; }
  if ([' ', 'tab', 'arrowup', 'arrowdown', 'arrowleft', 'arrowright'].includes(k)) e.preventDefault();
  if (!e.repeat && k === ' ') { toggleDrive(); return; }
  if (!e.repeat && k === 'p') { photo(); return; }
  if (!e.repeat && k === 'i') { readouts.toggle(); return; }
  if (!e.repeat && k === 'l') { settings.set('colours', !settings.colours); [...document.querySelectorAll('.switch'), ...readouts.extra].forEach(x => x.dispatchEvent(new Event('look'))); if (!driving) ui.toast(settings.colours ? 'Strain colours on' : 'Strain colours off', settings.colours ? 'They show how hard each part is loaded while you drive' : ''); return; }
  if (!e.repeat && k === 'n') scenery.duskGoal = scenery.duskGoal ? 0 : 1;
  if (driving) { if (!e.repeat) { if (k === 'e' || k === 'q') { changeGear(k === 'e' ? 1 : -1); } if (k === 'backspace') rescue(); if (k === 'c') grab(); if (k === 'j') errands.next(); if (k === 'm') { atlas.open(); return; } if (k === 'b') sendBack(); if (k === 'v' || k === 'x' || k === 'z') clutch(k); } keys.press(e); return; }
  if (moving.key(k, e)) return;
  keys.press(e);
  if (k === 'escape') { if (linkFrom || shockFrom) { linkFrom = shockFrom = null; clearGhost(); } else if (tool.id) pickTool(null); else { selected = null; showSelection(); } }
  else if (k === 'enter' && guide.on) { e.preventDefault(); placeStep(); }
  else if ((k === 'g' || k === 'f') && !held) { const uid = aimed(), h = mouse.inside ? pick(build, spot(mouse), false) : null; if (uid !== null) pickUp(uid, k === 'g', h?.part?.uid === uid ? h.cell : undefined); }
  else if (turnOfKey(k)) { if (!e.repeat) { if (tool.id) turnTool(turnOfKey(k)!, e.shiftKey); else turnPlaced(turnOfKey(k)!, e.shiftKey); } } else if (k === 'm') flipMirror(); else if (k === 'z') { testing = !testing; status(); }
  else if (k === 'o') { if (!e.repeat) closeUp(); } else if (k === 'home') wholeView();
  else if (k === 'x' || k === 'backspace' || k === 'delete') { if (!e.repeat) removeAimed(); }
  else if ((k === 'q' || k === 'e') && !tool.id) {
    // A part that shrinks away from under a mouse that has not moved is still the one that is meant.
    if (!sizing || sizing.x !== mouse.x || sizing.y !== mouse.y || !part(sizing.uid)) { const h = pick(build, spot(mouse), false); sizing = h?.part ? { uid: h.part.uid, cell: h.cell, x: mouse.x, y: mouse.y } : null; }
    const uid = selected ?? sizing?.uid; if (uid !== undefined) { const at = sizing?.uid === uid ? sizing.cell : undefined; if (dimOf(e) && shapeOf(part(uid)!)) resizeBody(uid, k === 'e' ? 1 : -1, dimOf(e), at); else lengthen(uid, k === 'e' ? 1 : -1, at); }
  }
  else if ((k === 'q' || k === 'e') && PARTS[tool.id]?.shape) { e.preventDefault(); sizeTool(k === 'e' ? 1 : -1, dimOf(e)); }
  else if (k === 'q' || k === 'e') { const s = PARTS[tool.id]?.stretch, sizes = held || !tool.id || !PARTS[tool.id] ? [] : sizesOf(tool.id), kinds = held ? [] : swapsOf(tool.id), next = kinds.length ? kinds[(kinds.indexOf(tool.id) + (k === 'e' ? 1 : kinds.length - 1)) % kinds.length] : sizes[sizes.indexOf(tool.id) + (k === 'e' ? 1 : -1)]; if (next) { const { rot, on } = tool; pickTool(next); tool.rot = rot; tool.on = on; } if (s) tool.n = clamp(tool.n + (k === 'e' ? 1 : -1), s.min, s.max); }
  else if (k === 'tab') { const i = CATS.findIndex(c => c[0] === cat); cat = CATS[(i + (e.shiftKey ? CATS.length - 1 : 1)) % CATS.length][0]; refreshTools(); }
  else if (/^[1-9]$/.test(k)) { const p = trayOf(cat, also())[+k - 1]; if (p) pickTool(p.id); }
});
addEventListener('keyup', e => keys.release(e));
addEventListener('blur', () => keys.clear());
addEventListener('beforeunload', () => { putDown(); keep('spins', spins); keep('bench', build.serialize()); });

// ---- driving -------------------------------------------------------------------------------------
function toggleDrive() {
  tough.close(); if (driving) { stopDriving(); return; }
  if (!build.parts.length) return;
  putDown(); moving.letGo(); if (seen !== build.version) changed();
  lap.reset(); tracker.reset(); bumps.reset(); dropped = null; rings.reset(); guide.show(false); clearGhost(); arrows.hide(); selected = null; showSelection(); driving = true; parked = { yaw: view.yaw, pitch: view.pitch, dist: view.dist, at: view.target.clone() }; view.pitch = ride; airtime = 0; moved = false; started = clock; straining = 0; told = whirl = false;
  sim.free(); sim = new Sim(RAPIER); heed(); errands.begin(sim); sim.onRecentre = recentred; sim.spawn(machine, [0, standing(build.parts) + 0.03, 0]);
  sways.o.visible = false; strains.clear(); mount(); strain = null; broke = null; tense();
  scenery.grid.visible = false; sound.wake(); sound.engines(sim.engines);
  const ch = new Set(sim.engines.map(e => e.part.channel)), c: [string, string][] = [];
  if (ch.has('drive')) c.push(['W S', sim.engines.some(e => e.part.channel === 'drive' && !defOf(e.part).engine!.reversible) ? 'throttle, brake' : sim.wheels.length || build.parts.some(p => defOf(p).prop) ? 'drive' : 'turn']);
  if (build.parts.some(p => p.id === 'steer') || sim.engines.some(e => e.side) || machine.tracks.some(t => !t.why)) c.push(['A D', 'steer']); else if (sim.flaps.length) c.push(['A D', 'bank and turn']);
  if (sim.flaps.length) c.push(['R F', 'climb, dive']);
  (['a', 'b', 'c'] as const).forEach((x, i) => { if (ch.has(x)) c.push([['R F', 'T G', 'Y H'][i], [...new Set(sim.engines.filter(e => e.part.channel === x).map(e => whatItMoves(sim, e.node)))].join(' and ')]); });
  if (sim.grip.magnets.length) c.push(['C', 'magnet']);
  if (sim.wheels.length) c.push(['Shift', 'handbrake']);
  gearSaid = sim.shifter.shown()?.says ?? ''; hints = jointHints(sim, c); hints.push(['L', 'strain'], ['⌫', 'set upright']); ui.mode(true, false, hints); readouts.reset();
}
/** Give every piece of the machine a place of its own in the scene, at the start and after something came off. */
function mount() {
  bodyGroups.forEach(g => g.removeFromParent()); bodyGroups = machine.bodies.map(() => { const g = new THREE.Group(); scene.add(g); return g; });
  for (const p of build.parts) {
    const v = views.get(p.uid)!, j = machine.joints.find(q => q.part.uid === p.uid);
    bodyGroups[machine.bodyOf.get(p.uid)!].add(v.group); if (v.head) bodyGroups[j ? j.b : machine.bodyOf.get(p.uid)!].add(v.head);
  }
  for (const p of [...machine.shocks, ...machine.links, ...machine.drives]) scene.add(views.get(p.part.uid)!.group); // stretched between two bodies, so they belong to neither
}
/** Keep an eye on what every part carries, for as long as something wants to know. */
function tense() {
  const want = settings.breaks || settings.colours; strains.all = settings.colours;
  if (want) { if (strain) sim.loads ??= []; else strain = new Strain(sim, build.parts); toughen(strain, settings.tough); strain.wake(); }
  else if (strain) { sim.loads = null; strains.clear(); if (!readouts.on) sim.turned = null; }
  readouts.needed = want;
}
/** One step of the simulation, and whatever gave way in it. */
function advance(input: Input) {
  sim.step(input); if (!readouts.needed) return; const b = strain!.after(); if (!b) return;
  machine = sim.m!; remount(); sound.snap(); for (let i = 0; i < 7; i++) puffs.add(P0.set(...b.at), i % 2 ? '#8d979e' : '#efe6d4', 0.5 + Math.random() * 0.4, 0.75, 1.6, 4.5);
  const dead = b.what.endsWith('lost its drive') || broke?.dead; if (broke) broke.dead = dead; if (broke && clock - broke.at < 6) { broke.more++; ui.toast(broke.first.what, `${broke.first.why}. ${broke.more > 1 ? `${broke.more} more things` : 'One more thing'} gave way after it`, 9000, tough.steps()); return; }
  const first = !store('broke', false); keep('broke', true); broke = { first: b, at: clock, more: 0, dead }; ui.toast(b.what, `${b.why}. ${first ? 'Nothing is lost: on the bench it is whole again' : 'Space takes it back to the bench, whole again'}`, first ? 14000 : 9000, tough.steps());
}
/** Draw what is left as the pieces it is in now: collars that sheared are gone, and a snapped link hangs from one end. */
function remount() {
  mount(); const { cuts } = strain!;
  for (const v of views.values()) v.group.traverse(o => { const c = o.userData.joins as Coupling | undefined; if (c && cuts.has(sheared(c.cell, c.a[0].axis))) o.visible = false; });
  for (const p of build.parts) { const v = views.get(p.uid)!; if (!cuts.has(`off:${p.uid}`)) continue; if (v.chain || v.track) { v.group.visible = false; continue; } const o: V3 = [p.pos[0], p.pos[1] + 0.5, p.pos[2]]; v.link?.lay(o, [o[0] + p.to![0] * 0.45, o[1] + p.to![1] * 0.45, o[2] + p.to![2] * 0.45]); }
  for (const g of bodyGroups) g.updateMatrixWorld(true); under = null; readouts.reset();
}
/** A differential lock was still slipping a moment ago. */
let catching = false;
/** Joins or opens the clutches on this key. */
function clutch(key: 'v' | 'x' | 'z') {
  const stuck = seized(sim); if (!sim.toggleClutch(key).length) { refused(); return; }
  sound.shift(); catching = sim.closing.size > 0; retell();
  if (!stuck && seized(sim)) ui.toast('Everything locked up', `${sim.closing.size ? 'The lock' : 'The clutch'} now joins gears that fight each other. Press ${key.toUpperCase()} to open it again`);
}
/** Q and E while driving. */
function changeGear(d: number) {
  const stuck = seized(sim); if (!sim.shift(d)) { refused(); return; }
  sound.shift(); if (!stuck && seized(sim)) ui.toast('Everything locked up', `In this gear the gearboxes fight each other. Press ${d > 0 ? 'Q' : 'E'} to go back`);
}
/** Say why a box would not change gear, if there is a reason. */
function refused() { const { why } = sim.shifter; if (!why) return; sim.shifter.why = ''; sound.nope(); ui.toast(why, '', 1800); }
const retell = () => { hints = jointHints(sim, hints); ui.mode(true, false, hints); }; let gearSaid = '';
/** The gear that is in, among the key hints and for the ear when the box shifted by itself. */
function gearNews() {
  const g = sim.shifter.shown(), now = g?.says ?? ''; if (now === gearSaid) return g; const was = gearSaid; gearSaid = now;
  if (driving) { if (g?.self && was && was.split(',')[1] !== now.split(',')[1] && sim.shifter.mine === 0) sound.shift(); retell(); } return g;
}
/** Everything is counted from a nearer point now, so that numbers stay exact far from home. Nothing seems to move. */
function recentred(x: number, z: number) { view.at.x += x; view.at.z += z; view.target.x += x; view.target.z += z; puffs.shift(x, z); rescued = { ...rescued, x: rescued.x + x, z: rescued.z + z }; }
function stopDriving() {
  sways.o.visible = sways.bars.length > 0; driving = false; ui.hush(); if (broke) { const { what } = broke.first; machine = compile(build.parts); ui.toast('Everything is whole again', what, 4500); } strain = null; broke = null; readouts.needed = false; readouts.shared = null; strains.clear();
  sound.engines([]); bodyGroups.forEach(g => g.removeFromParent()); bodyGroups = []; puffs.clear();
  sim.free(); sim = new Sim(RAPIER); errands.begin(sim); card.hide(); scenery.grid.visible = true; const away = Math.hypot(view.at.x, view.at.z) > 200; view.target.copy(parked.at); view.dist = parked.dist; if (away) view.at.copy(view.target); keys.clear(); view.pitch = parked.pitch; view.yaw = parked.yaw + Math.round((view.yaw - parked.yaw) / (Math.PI * 2)) * Math.PI * 2; // the short way round
  rebuildViews(); ui.mode(false, !build.parts.length, []); guide.show(true); notes(); readouts.reset(); if (readouts.dirty) { readouts.dirty = false; keep('spins', spins); }
}
/** For the spin test: with freewheels in the machine every engine has to turn its own way, and those that never pass drive stay behind. */
let spinning: { of: Machine; D: Drive; way: Map<number, number> } | null = null;
function turnsNow() { if (spinning?.of !== machine) spinning = { of: machine, D: through(machine, drive), way: new Map(oneWays(machine).length ? turning(machine, drive, forwardOf(machine), [0, 0, 0]).map(t => [t.part.uid, t.sign]) : []) }; return spinning.D; }
let ride = 0.2, lifted = 0, raise = 0, up = 0; // how steeply to look at a machine on the move; a drag changes it for good
let parked = { yaw: 0.72, pitch: 0.42, dist: 26, at: new THREE.Vector3(0, 2, 0) }; // how the bench was being looked at
let rescued = { at: -99, x: 0, z: 0 };
/** Set the machine down the right way up, somewhere it can drive on from. */
function rescue() {
  const pose = sim.pose(machine.main), mid = pivotOf(build.parts), off: V3 = Math.hypot(...mid) > 4 ? [mid[0], 0, mid[2]] : [0, 0, 0], o = qrot(pose.q, off), m = { q: pose.q, p: [pose.p[0] + o[0], pose.p[1], pose.p[2] + o[2]] as V3 }; // a machine that was built or moved off to one side is set down by its middle
  const f = qrot(m.q, sim.forward()), gear = sim.gear, face = sim.forward(), turn = Math.atan2(-face[2], face[0]);
  const wide = Math.max(...build.parts.flatMap(p => cells(p).map(c => Math.hypot(c[0] - off[0], c[2] - off[2]))), 2) + 1.2, again = clock - rescued.at < 12 && Math.hypot(m.p[0] - rescued.x, m.p[2] - rescued.z) < 14;
  const bench = sim.flaps.length > 0 && !origin.x && !origin.z && Math.hypot(m.p[0], m.p[2]) < 330, to = bench ? { x: 0, z: 0, yaw: turn } : setDown(m.p, Math.atan2(-f[2], f[0]), wide, again || sim.flaps.length > 0, sim); rescued = { at: clock, x: to.x, z: to.z };
  let y = -99; for (let i = -4; i <= 4; i += 2) for (let k = -4; k <= 4; k += 2) { const x = to.x + i, z = to.z + k; y = Math.max(y, Math.abs(x) < 17.5 && Math.abs(z) < 14.5 ? 0 : groundAt(x, z)); }
  const yaw = to.yaw - turn, back = qrot([0, Math.sin(yaw / 2), 0, Math.cos(yaw / 2)], off); sim.respawn([to.x - back[0], y + standing(build.parts) + 0.6, to.z - back[2]], yaw); sim.shift(gear - sim.gear); sound.engines(sim.engines); straining = 0;
  if (bench) ui.toast('Back on the bench', 'Ready to take off again'); else if (sim.flaps.length) ui.toast('Set down on the road', 'A clear run to take off from'); else if (again) ui.toast('Back on the road');
}
let pad: PadState | null = null;
addEventListener('gamepadconnected', e => { if ((e as GamepadEvent).gamepad.mapping === 'standard') ui.toast('Controller ready', 'Start takes the machine out. The ? button lists the rest'); });
/** Buttons and camera stick of a game controller. */
function gamepad(dt: number) {
  const now = pad = readPad(navigator.getGamepads?.() ?? []); if (!now || ui.busy) return;
  const has = (b: PadButton) => now.pressed.has(b), { look } = now;
  if (look[0] || look[1]) { view.touched = clock; view.yaw += look[0] * dt * 2.4; view.pitch = tilt(view.pitch + look[1] * dt * 1.6, driving); if (driving) ride = view.pitch; }
  if (has('go')) toggleDrive(); if (!driving) return;
  if (has('magnet')) grab(); if (has('upright')) rescue(); if (has('errand')) errands.next(); if (has('clutch')) clutch(machine.parts.some(p => p.channel === 'v') ? 'v' : machine.parts.find(p => defOf(p).box?.by === 'low' || defOf(p).oneway)?.channel as 'x' ?? 'v');
  if (has('up') || has('down')) changeGear(has('up') ? 1 : -1);
}
function read(): Input {
  const on = (...k: string[]) => (k.some(x => keys.has(x)) ? 1 : 0), i = idle();
  i.drive = on('w', 'arrowup') - on('s', 'arrowdown'); i.steer = on('a', 'arrowleft') - on('d', 'arrowright');
  i.a = on('r') - on('f'); i.b = on('t') - on('g'); i.c = on('y') - on('h'); i.brake = !!on('shift');
  if (pad) { i.drive = clamp(i.drive + pad.drive, -1, 1); i.steer = clamp(i.steer + pad.steer, -1, 1); i.a = clamp(i.a + pad.a + (sim.flaps.length ? pad.lift : 0), -1, 1); i.b = clamp(i.b + pad.b, -1, 1); i.brake ||= pad.brake; }
  return i;
}

// ---- errands ---------------------------------------------------------------------------------------
let dropped: { index: number; at: number } | null = null;
function grab() {
  const g = errands.goal(sim), carried = g && g.stage !== 'collect' ? g : null;
  const did = sim.grip.toggle(); if (did === 'released' && carried) dropped = { index: carried.index, at: clock };
  if (did === 'held') sound.click(); else if (did === 'released') sound.pop();
  else if (sim.grip.magnets.length) { sound.nope(); ui.toast('Nothing in reach', 'The magnet lights up yellow when it can grab something'); } else ui.toast('No magnet on this machine', 'Add one from Wheels & motion');
}
function sendBack() { const g = errands.goal(sim); if (!g?.away) return; errands.sendHome(sim, g.index); sound.pop(); ui.toast(`The ${g.job.item} is back where it started`); }
function runErrands(dt: number) {
  for (const n of errands.update(dt, sim)) {
    const j = JOBS[n.index];
    if (n.kind === 'delivered') { keep('errands', [...errands.done]); neighbours.cheer(n.index); sound.chime(); ui.toast(errands.finished ? 'Every errand done!' : `Delivered: ${j.item}`, j.thanks); }
    if (n.kind === 'returned') ui.toast(`The ${j.item} got lost`, 'It is back where it started');
  }
  // Let go close by, but it did not count: say so once it has come to rest.
  if (dropped && clock - dropped.at > 2.5) {
    const g = errands.goal(sim), { index } = dropped; dropped = null;
    if (g?.index === index && g.stage === 'collect') { const at = sim.propPose(g.job.prop).p; if (Math.hypot(at[0] - g.job.to[0], at[2] - g.job.to[2]) < g.job.r + 9) ui.toast('Not quite there', `Pick the ${g.job.item} up again, stop inside the ring and let go`, 4500); }
  }
  if (sim.grip.slipped) { sim.grip.slipped = false; sound.pop(); ui.toast('The magnet lost its grip', 'Something was in the way'); }
}

let airtime = 0, moved = false, started = 0, straining = 0, told = false, toldAt = 0, whirl = false, light = 0, bent = 0, lightAt = -99;
/** Steering with the front wheels in the air does nothing, which is hard to see from behind. */
function noseLight(dt: number, input: Input) {
  bent = input.steer ? bent + dt : 0; if (bent > 0.6 && clock - lightAt >= 25) { const s = stuckStraight(sim); if (s) { lightAt = clock; ui.toast(s.what, s.why, 6000); } }
  light = input.steer && noseUp(sim) ? light + dt : 0; if (light < 1.5 || clock - lightAt < 25) return;
  lightAt = clock; light = 0; ui.toast('It cannot steer like this', 'The front wheels are in the air. Ballast on the nose would hold them down', 6000);
}
/** The wings are about to let go, or have. */
let stalledAt = -99;
function mushing(high: number) {
  if (!sim.flaps.length || high < 3 || sim.wheels.some(w => w.grounded) || sim.air.near < 0.85) return; sound.stall(sim.air.near); if (sim.air.stalled < 0.25 || clock - stalledAt < 14) return;
  stalledAt = clock; ui.toast('Stalled: the wings have let go', 'Let the nose drop with F, gain speed, then pull up gently', 5000);
}
/** S turns the motors back, but a freewheel does not pass that on. */
let coasting = 0, coastSaid = -99;
function unlocked(dt: number, input: Input, speed: number) {
  coasting = input.drive < 0 && speed < 1 ? coasting + dt : 0; if (coasting < 0.7) return; const why = clock - coastSaid < 12 ? null : wayBack(sim); if (why) { coastSaid = clock; ui.toast('It does not go backwards', why, 6000); told = true; toldAt = clock; }
}
/** When W does nothing, say why: once, and again if it moved in between. */
function nudge(dt: number, input: Input, speed: number) {
  if (!sim.wheels.length && !sim.flaps.length && !build.parts.some(p => defOf(p).prop) && (whirl || sim.engines.some(e => Math.abs(e.speed) > 0.5))) { whirl = true; return; } // a windmill or a big wheel is meant to stay put
  straining = input.drive && (speed < (broke?.dead ? 6 : 0.5) || speed < 3 && stuckOn(sim)) ? straining + dt : 0; if (told && speed > 3 && clock - toldAt > 20) told = false; if (straining < 1.8 || told) return;
  told = true; toldAt = clock; ui.toast('It is not going anywhere', broke?.dead ? 'What broke joined the engine to the wheels. Space takes it back to the bench, whole again' : whyStill(machine, sim), 6000);
}
/** Which lap the ghost drives: this machine's best, or else the best of all, if it went the same way round. */
function chase() {
  const v = sim.bodies[machine.main].linvel(), b = records[build.name] ?? Object.values(records).sort((a, c) => a.time - c.time)[0]; chased = b && sameWay(b, v.x, v.z) ? b : null;
}
/** Laps of the lane and rings in the sky. */
function race(dt: number, at: V3) {
  const high = at[1] - groundAt(at[0], at[2]) > 5; hover = lap.running && (sim.wheels.length ? sim.wheels.every(w => !w.grounded) : high) ? hover + dt : 0;
  if (hover > 2.5) { hover = 0; lap.reset(); ui.toast('Lap stopped', 'Laps are for wheels. Jumps are fine, flying is not'); } // a jump lasts about a second
  const e = !lap.running && high ? null : lap.update(dt, at[0], at[2]); // flying over the arch does not count
  if (e?.kind === 'start') { tracker.reset(); chase(); sound.shift(); if (!feats.has('lap')) ui.toast('Off you go!', 'Follow the lane all the way round, back to the arch'); }
  if (e?.kind === 'left') ui.toast('Lap stopped', 'You left the lane. Drive through the arch to start again');
  if (e?.kind === 'lap') {
    const first = !Object.keys(records).length, said = verdict(records, build.name, e.time); if (enter(records, build.name, e.time, tracker.path)) keep('laps', records); tracker.reset(); chase();
    if (bestLap === null || e.time < bestLap) { bestLap = e.time; keep('lap', bestLap); }
    feat('lap', true); sound.chime(); ui.toast(`Lap: ${clockText(e.time)}`, first ? 'Go round again and race the white duck: it drives your best lap' : said, 5000);
  }
  if (lap.running) tracker.add(lap.time, at); ui.clock(lap.running ? lap.time : null, records[build.name]?.time ?? bestLap);
  const r = rings.update(at);
  if (r >= 0) { sound.ring(rings.hit.size); if (rings.hit.size === RINGS.length) { feat('rings', true); ui.toast('Through every ring!', 'What a pilot'); } else ui.toast(`Ring ${rings.hit.size} of ${RINGS.length}`); }
}
function feat(k: string, quiet = false) { if (feats.has(k)) return; feats.add(k); keep('feats', [...feats]); if (quiet) return; ui.toast(FEATS.find(f => f[0] === k)![1], 'Small feat, well done'); sound.chime(); }
/** Places far out: being there is all it takes. */
function arrive(at: V3, speed: number) {
  if (clockwork++ % 6) return; const { x, z } = placeOf(at[0], at[2]);
  for (const p of placesIn(x - 40, z - 40, x + 40, z + 40)) if (!scenery.been(p) && reached(p, x, at[1], z, speed)) {
    visited.add(`${world_()}:${p.id}`); keep('places', [...visited]); sound.chime(); if (atlas.goal?.id === p.id) atlas.goal = null;
    ui.toast(p.id === '0,0' ? 'Out on the open road' : `You reached ${p.name[0].toLowerCase()}${p.name.slice(1)}`, p.id === '0,0' ? 'Every land out here has one place with a flag. The map (M) shows them all' : 'Its flag is green now', 4500);
  }
}
function discover(dt: number, at: V3, speed: number) {
  arrive(at, speed);
  COGS.forEach((c, i) => {
    const near = !found.has(i) && sim.bodies.some((_, b) => { const p = sim.pose(b).p; return machine.bodies[b].some(q => { const w = qrot(sim.pose(b).q, [q.pos[0], q.pos[1] + 0.5, q.pos[2]]); return Math.hypot(w[0] + p[0] - c.pos[0], w[1] + p[1] - c.pos[1], w[2] + p[2] - c.pos[2]) < 2.3; }); });
    if (near) { found.add(i); keep('cogs', [...found]); ui.toast(found.size === COGS.length ? 'Every golden cog found!' : 'Golden cog found', c.hint); sound.chime(); }
    scenery.cogs[i].visible = !found.has(i);
  });
  if (Math.hypot(at[0], at[2]) > 5) moved = true;
  if (moved && Math.hypot(at[0], at[2]) > 26) feat('roll');
  if (speed > 25) feat('fast');
  airtime = sim.wheels.length && sim.wheels.every(w => !w.grounded) && clock - started > 2 && sim.bodies[machine.main].isMoving() && speed > 3 ? airtime + dt : 0; if (airtime > 0.7) feat('air');
  if (Math.hypot(at[0] + 4, at[2] + 52) < 5 && speed < 1) feat('summit');
  if (at[1] - groundAt(at[0], at[2]) > 15) feat('fly');
  const down = (kind: string, test: (up: number, dy: number) => boolean) => sim.props.filter(p => p.def.kind === kind).every(p => { const t = p.body!.translation(), r = p.body!.rotation(), up = qrot([r.x, r.y, r.z, r.w], [0, 1, 0])[1]; return test(up, t.y - p.def.pos[1]); });
  if (clock - started > 1) { if (down('pin', up => up < 0.7)) feat('strike'); const top = sim.props.filter(p => p.def.kind === 'crate').at(-1)!; if (top.body!.translation().y < top.def.pos[1] - 2) feat('crates'); }
  const ball = sim.props.find(p => p.def.kind === 'ball')!.body!.translation(); if (Math.abs(ball.x - GOAL.x) < 1.5 && Math.abs(ball.z - GOAL.z) < GOAL.half) feat('goal');
}

// ---- smoke ----------------------------------------------------------------------------------------
let puffClock = 0;
function smoke(dt: number) {
  puffClock += dt;
  if (driving && puffClock > 0.09) {
    puffClock = 0; dust();
    for (const e of sim.engines) { const v = views.get(e.part.uid); if (v?.smoke && Math.random() < 0.25 + e.load * 0.75) puffs.add(v.group.localToWorld(P0.set(...v.smoke)), '#f6f1ea', 1.3, 0.6, 1.8, 0.6); }
  }
  puffs.update(dt, 1 - scenery.dusk * 0.55);
}
/** Fast or spinning wheels kick up a little dust, except on the deck. */
function dust() {
  for (const w of sim.wheels) {
    if (!w.grounded || Math.random() > clamp((speedNow - 6) / 22, 0, 0.7) + (w.slip > 3 ? 0.4 : 0)) continue;
    const b = sim.pose(w.body), at = qrot(b.q, w.centre), x = b.p[0] + at[0], z = b.p[2] + at[2]; if (Math.abs(x) < 17.5 && Math.abs(z) < 14.5) continue;
    puffs.add(P0.set(x, b.p[1] + at[1] - w.r + 0.6, z), soil(x, b.p[1] + at[1] - w.r, z).dust, 0.8, 0.5, 1.1, 1.4);
  }
}

// ---- main loop -------------------------------------------------------------------------------------
let clock = 0, last = performance.now(), debt = 0;
const Q0 = new THREE.Quaternion(), Q1 = new THREE.Quaternion(), P0 = new THREE.Vector3(), M = new THREE.Matrix4(), T = new THREE.Matrix4(), UP = new THREE.Vector3(0, 1, 0);
function drawDriving(alpha: number) {
  bodyGroups.forEach((g, i) => { const a = sim.prev[i], b = sim.pose(i); g.position.set(...a.p).lerp(P0.set(...b.p), alpha); g.quaternion.copy(Q0.set(...a.q)).slerp(Q1.set(...b.q), alpha); });
  pose(sim.angle, machine);
  for (const k of sim.shocks) {
    const end = (i: number, l: V3): V3 => { const g = bodyGroups[i]; return P0.set(...l).applyQuaternion(g.quaternion).add(g.position).toArray(); };
    views.get(k.s.part.uid)?.shock?.lay(end(k.s.a, k.la), end(k.s.b, k.lb));
  }
  layLinks(machine, views, sim.angle, bodyGroups);
  layBends(machine, views, bodyGroups, scene);
  // Steering and suspension move the hub-mounted parts; the physics only knows where the tyre touches.
  for (const w of sim.wheels) if (w.hub) for (const [uid, hub] of machine.hubOf) if (hub === w.hub) {
    const v = views.get(uid)!, p = part(uid)!, pv = hubPivot(w.hub), a = sim.steer * w.steerSign;
    const home = makeHome(p);
    M.makeTranslation(pv[0], pv[1] + w.lift, pv[2]).multiply(T.makeRotationAxis(UP, a)).multiply(T.makeTranslation(-pv[0], -pv[1], -pv[2])).multiply(home);
    M.decompose(v.group.position, v.group.quaternion, v.group.scale);
  }
  for (const f of sim.flaps) { const o = views.get(f.part.uid)?.flap; if (o) o.rotation.x = -f.tip * dot(ROTS[f.part.rot][2], sim.forward()); }
  runChains(sim.angle, machine); runTracks(machine, views, sim.angle, bodyGroups, sim.treads.list, u => { const l = strain?.of(u) ?? 0; return strain && (strains.all || l >= WARN && !strain.quiet) ? shadeOf(l) : null; });
  const lean = clamp(-sim.steer * 0.35, -0.2, 0.2);
  for (const v of views.values()) if (v.duck) { v.duck.rotation.x += (lean - v.duck.rotation.x) * 0.1; v.duck.position.y = -0.1 + Math.abs(Math.sin(clock * 9)) * 0.02 * Math.min(1, speedNow / 6); }
}
const homes = new WeakMap<Part, THREE.Matrix4>();
function makeHome(p: Part) { let m = homes.get(p); if (!m) { const v = makeView(p); v.group.updateMatrix(); homes.set(p, m = v.group.matrix.clone()); } return m; }
let speedNow = 0;

/** On a slow computer, draw less rather than fewer frames. */
function settle(gap: number) { if (!quality.frame(gap, document.hidden || atlas.idle >= 0)) return; if (quality.trimmed) { scenery.trim(); renderer.shadowMap.needsUpdate = true; } resize(); }
let drawn = 0, shown = 0, unseen = 0;
/** One frame. The shadows are drawn again when the machine or the light moved, and for the rest of the meadow only now and then. */
function draw() {
  scene.updateMatrixWorld(); const moved = hull.sync(), slid = scenery.slid; for (const w of world) { if (scenery.atHome) w.sync(); else w.mesh.visible = false; } shadeUnder();
  const dark = scenery.dusk > 0.02; if (lamplight[0].visible !== dark) for (const l of lamplight) l.visible = dark;
  // Lamps need shaders of their own. Making them ahead of time, while nothing much happens, saves a hitch at the first dusk.
  if (++drawn === 90 && !dark) { for (const l of lamplight) l.visible = true; renderer.compileAsync(scene, camera).catch(() => {}); for (const l of lamplight) l.visible = false; }
  if (moved || slid || drawn < 4 || drawn % (driving ? 2 : 4) === 0) renderer.shadowMap.needsUpdate = true;
  below.render(renderer, camera);
}
function tick(now: number) {
  settle((now - last) / 1000); const dt = Math.min(0.05, (now - last) / 1000); last = now; clock += dt; gamepad(dt); guide.pulse(clock);
  line.update();
  if (!driving) {
    if (seen !== build.version) changed();
    lift += (liftNeeded(build.parts) - lift) * Math.min(1, dt * 9); bench.position.y = lift;
    if (testing && drive.dof) {
      const w = machine.nodes.map(() => 0);
      for (const p of machine.parts) if (defOf(p).engine) { const n = machine.shaft(p.uid, 0), e = turnsNow().effect(n); if (Math.abs(e[n]) > 1e-9) e.forEach((x, i) => { w[i] += (x / e[n]) * 2.2 * (spinning!.way.get(p.uid) ?? 1); }); }
      w.forEach((x, i) => { benchAngle[i] += clamp(x, -9, 9) * dt; });
    }
    sways.update(clock, strains.dye, strains.who); pose(benchAngle, machine); layLinks(machine, views, benchAngle, null); runChains(benchAngle, machine); if (testing) runTracks(machine, views, benchAngle, null); if (testing) moving.spin(); updateHover();
    const v = view.dist * 0.75 * dt, on = (k: string, a: string) => (keys.has(k) || keys.has(a) ? 1 : 0);
    if (!ui.busy) pan(view, (on('d', 'arrowright') - on('a', 'arrowleft')) * v, (on('y', 'pageup') - on('h', 'pagedown')) * v, (on('s', 'arrowdown') - on('w', 'arrowup')) * v * onward(view.pitch));
  } else {
    debt = Math.min(debt + dt, 0.06); const asked = ui.busy ? idle() : read(), input = asked;
    while (debt >= H) { advance(input); debt -= H; }
    if (readouts.needed) { readouts.shared = strain!.flow; const load = strains.update(strain!, dt, clock, camera); if (load >= WARN && !strain!.quiet) sound.creak(load); }
    sim.alpha = debt / H; runErrands(dt);
    drawDriving(debt / H);
    const b = sim.bodies[machine.main], vel = b.linvel(), c = b.worldCom(); speedNow = Math.hypot(vel.x, vel.y, vel.z); if (speedNow < 0.4) speedNow = 0;
    if (c.y < groundAt(c.x, c.z) - 25) rescue();
    view.target.set(c.x, c.y + 0.6, c.z);
    if (clock - view.touched > 2.2 && speedNow > 3 && !press) { const f = qrot(sim.pose(machine.main).q, sim.forward()), want = Math.atan2(-f[2], -f[0]); view.yaw += Math.atan2(Math.sin(want - view.yaw), Math.cos(want - view.yaw)) * Math.min(1, dt * 1.5); }
    discover(dt, [c.x, c.y, c.z], speedNow); race(dt, [c.x, c.y, c.z]); unlocked(dt, input, speedNow); nudge(dt, input, speedNow); noseLight(dt, input); mushing(c.y - groundAt(c.x, c.z)); sound.drive(sim.engines); if (sim.treads.list.length) sound.clatter(Math.max(...sim.treads.list.map(t => Math.abs(t.speed))), dt); ui.drive(speedNow, gearNews(), found.size, COGS.length, `, errands ${errands.done.size}/${JOBS.length}`); if (origin.x || origin.z || Math.hypot(c.x, c.z) > 600) card.hide(); else card.update(sim, errands, [c.x, c.z], view.y);
  }
  { const p = placeOf(view.at.x, view.at.z); atlas.update(driving, p.x, p.z, view.y); }
  if (driving) for (const b of bumps.update(dt, sim)) sound.knock(b.kind, b.force, Math.hypot(b.at[0] - view.at.x, b.at[2] - view.at.z));
  ghost.update(dt, clock, driving && lap.running ? chased : null, lap.time, [view.at.x, view.at.z]);
  smoke(dt); sound.ambient();

  const s = 1 - Math.exp(-dt * 11), wide = driving ? wideness(speedNow) : 42; // speed opens the view
  if (Math.abs(wide - camera.fov) > 0.01) { camera.fov += (wide - camera.fov) * Math.min(1, dt * 2.2); camera.updateProjectionMatrix(); }
  view.at.lerp(view.target, driving ? 1 - Math.exp(-dt * 9) : s); view.y += (view.yaw - view.y) * s; view.p += (view.pitch - view.p) * s; view.d += (view.dist * (driving ? closeness(speedNow) : 1) - view.d) * s;
  camera.position.set(view.at.x + Math.cos(view.y) * Math.cos(view.p) * view.d, view.at.y + Math.sin(view.p) * view.d, view.at.z + Math.sin(view.y) * Math.cos(view.p) * view.d);
  const onDeck = Math.abs(camera.position.x) < 18 && Math.abs(camera.position.z) < 15; outside.update(camera.position, { yaw: view.y, pitch: view.p, dist: view.d }, dt, driving ? null : build, bench.position.y, onDeck ? 0 : groundAt(camera.position.x, camera.position.z)); below.update(outside.below, dt);
  // A hill between the machine and the camera pushes the camera up until it can see over.
  let need = 0; if (driving) for (let i = 1; i < 12; i++) { const t = i / 12, x = view.at.x + (camera.position.x - view.at.x) * t, z = view.at.z + (camera.position.z - view.at.z) * t; need = Math.max(need, (floorAt(x, z) + 0.8 - view.at.y - (camera.position.y - view.at.y) * t) / t); }
  lifted += (Math.min(need, 40) - lifted) * Math.min(1, dt * (need > lifted ? 14 : 3)); camera.position.y += lifted;
  // On the bench the tray covers the bottom, so the picture moves up into the space above it.
  const free = driving ? 0 : Math.min(ui.trayHeight() * 0.36, innerHeight * 0.14); up += (free - up) * Math.min(1, dt * 6); if (Math.abs(up) > 0.5) camera.setViewOffset(innerWidth, innerHeight, 0, up, innerWidth, innerHeight); else if (camera.view) camera.clearViewOffset();
  raise += ((driving ? view.d * 0.1 : 0) - raise) * Math.min(1, dt * 5); camera.lookAt(view.at.x, view.at.y + raise, view.at.z); // on the move, more of the view is ahead
  if (driving) shake(camera, speedNow, sim.wheels.some(w => w.grounded), rumble(sim.engines, id => figures(id).hp * (PARTS[id].engine!.packs ? 0.3 : 1)), clock, dt);

  LENS.emissiveIntensity = 0.5 + scenery.glow * 0.8;
  const lamps = build.parts.filter(p => p.id === 'lamp').slice(0, 2);
  headlights.forEach((l, i) => { const p = lamps[i], v = p && views.get(p.uid); l.intensity = v ? smooth(0.2, 1, scenery.dusk) * 135 : 0; if (v) { v.group.updateWorldMatrix(true, false); l.position.copy(v.group.localToWorld(P0.set(0.5, 0.1, 0))); l.target.position.copy(v.group.localToWorld(P0.set(12, -1.6, 0))); l.target.updateMatrixWorld(); } });
  broken.update(sim.breaks, puffs, s => sound.crack(s.kind, s.force, Math.hypot(s.at[0] - view.at.x, s.at[2] - view.at.z))); if (scenery.ground.stale && scenery.dusk > 0) scenery.ground.paint(renderer);
  // Behind the open map a look now and then is enough, and none while it is being dragged.
  unseen = Math.min(0.1, unseen + dt); if (atlas.idle < 0 || atlas.idle > 0.3 && ++shown % 6 === 0) { look(unseen); unseen = 0; }
  if (catching && !sim.closing.size) { catching = false; if (driving) { hints = jointHints(sim, hints); ui.mode(true, false, hints); } }
  readouts.tick(dt); if (drawn === 1) document.getElementById('hello')?.classList.add('gone');
  requestAnimationFrame(tick);
}
/** Everything that only matters to the eye. */
function look(dt: number) {
  scenery.update(dt, clock, view.at, sim, camera.position.distanceTo(view.at), camera); course.update(dt, clock, rings.hit, scenery.dusk); pond.update(dt, clock, driving ? [view.at.x, view.at.z] : null);
  neighbours.update(dt, clock, sim, errands, driving, uid => views.get(uid), camera.position, scenery.glow, scenery.dusk);
  arrows.follow(camera, innerHeight - ui.trayHeight()); draw();
}

/** Save the view as a picture, without panels or helper lines. */
function photo() {
  const hidden = [scenery.grid, sways.o, selBox.o, hovBox.o, joinRings.o, ways.o, arrows.o, readouts.marker, ...moving.objects, ...line.objects, ...inHand.objects].filter(o => o.visible); hidden.forEach(o => { o.visible = false; }); guide.show(false);
  const ratio = renderer.getPixelRatio(); renderer.setPixelRatio(Math.max(ratio, 2)); below.render(renderer, camera); const url = renderer.domElement.toDataURL('image/png'); renderer.setPixelRatio(ratio);
  hidden.forEach(o => { o.visible = true; }); guide.show(!driving); below.render(renderer, camera);
  const a = document.createElement('a'); a.href = url; a.download = `${build.name.replace(/[^\w -]+/g, '').trim() || 'machine'}.png`; a.click(); sound.shift(); ui.flash(); ui.toast('Picture saved', 'Look in your downloads');
}

// ---- begin -------------------------------------------------------------------------------------------
try { build.load(store<string>('bench', '') || EXAMPLES[0].json()); } catch { build.load(EXAMPLES[0].json()); }
try { const b = store<{ name: string; json: string } | null>('booklet', null); if (b) open(b.name, b.json); } catch { keep('booklet', null); }
refreshTools(); status(); frameBench(); ui.mode(false, false, []);
if (!store('welcomed', false)) { keep('welcomed', true); ui.toast('Welcome to the bench', 'Press Space to take the buggy out. The Garage has more, and shows how to build them'); }
requestAnimationFrame(tick);
if (import.meta.env.DEV) Object.assign(window, { gearhead: { settings, get strain() { return strain; }, guide, moving, lap, rings, follow, get held() { return held; }, errands, build, view, get sim() { return sim; }, get machine() { return machine; }, scenery, renderer, pickTool, openMachine, get driving() { return driving; }, get proposal() { return proposal; }, bench, camera, below } });
