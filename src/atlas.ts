import { clamp } from './math.ts';
import type { Box } from './chart.ts';
import { Ground } from './chart.ts';
import { KINDS, world } from './land.ts';
import type { Place } from './places.ts';
import { placesIn } from './places.ts';
import type { UI } from './ui.ts';
import { h } from './ui.ts';
import { SIZE, frame } from './world.ts';

const NAMES: Record<typeof KINDS[number], string> = { meadow: 'Meadows', forest: 'Forest', mountains: 'Mountains', desert: 'Desert', flats: 'Salt flats', canyons: 'Canyons', lakes: 'Lakes', marsh: 'Marsh', moor: 'High moor' };
export const landName = (kind: number) => NAMES[KINDS[kind]];
export const MOST = 999999;
/** The number typed, or null if it is not one. */
export const worldNumber = (t: string): number | null => { const n = Number(t.trim()); return t.trim() && Number.isInteger(n) && n >= 1 && n <= MOST ? n : null; };
export interface AtlasHooks { change(n: number): void; machine(): { x: number; z: number; yaw: number } | null; been(p: Place): boolean }

/** Points of land across the map, and down. */
const W = 310, H = 200;
/** Which way home is and how far, the map, and the number of this world. */
export class Atlas {
  private ui: UI; private on: AtlasHooks; private span = 6000; private mid = [0, 0]; private ground = new Ground(); private map: HTMLCanvasElement | null = null; private stale = false; private drawn: number[] = []; private touched = 0;
  /** where the player wants to go */ goal: Place | null = null; private pick: Place | null = null; private way = h('i', { className: 'needle h-19 w-17 bg-gold' }); private aim = h('b', { className: 'empty:hidden' });
  private needle = h('i', { className: 'needle h-19 w-17' }); private dist = h('b', { className: 'empty:hidden' }); private to = h('span', { className: '-order-1 flex flex-[0_0_100%] items-center gap-9', hidden: true }, this.way, this.aim); private slip: HTMLElement; private tab = h('button', { className: 'btn', title: 'The map, and the number of this world', onclick: () => this.open() }, 'Map');
  constructor(ui: UI, on: AtlasHooks) {
    this.ui = ui; this.on = on; this.slip = h('button', { className: 'btn bottom-62 left-14 flex max-w-300 flex-wrap items-center gap-9 bg-page px-13 py-6 text-left text-xl font-bold tabular-nums hover:bg-white max-desk:bottom-158', hidden: true, title: 'Open the map (M)', onclick: (e: Event) => { (e.currentTarget as HTMLElement).blur(); this.open(); } }, this.needle, this.dist, this.to, h('span', { className: 'text-md font-semibold' }, 'Map ', h('kbd', {}, 'M')));
    ui.root.querySelector('.top')!.children[2].after(this.tab); ui.root.append(this.slip);
  }
  /** The slip that points home. `yaw` is how the camera looks. */
  update(driving: boolean, x: number, z: number, yaw: number) {
    this.refresh(); this.slip.hidden = !driving; if (!driving) return; const far = Math.hypot(x, z), t = far < 60 ? '' : `Home ${Math.round(far < 1000 ? far : Math.round(far / 10) * 10).toLocaleString('en')}`; if (this.dist.textContent !== t) this.dist.textContent = t; this.needle.hidden = far < 60; const { goal } = this; this.to.hidden = !goal;
    if (goal) { const d = Math.hypot(goal.x - x, goal.z - z), w = `${goal.name} ${Math.round(d < 1000 ? d : Math.round(d / 10) * 10).toLocaleString('en')}`; if (this.aim.textContent !== w) this.aim.textContent = w; this.point(this.way, goal.x - x, goal.z - z, yaw); }
    this.point(this.needle, -x, -z, yaw);
  }
  private point(o: HTMLElement, dx: number, dz: number, yaw: number) { o.style.transform = `rotate(${Math.atan2(dx * Math.sin(yaw) - dz * Math.cos(yaw), -dx * Math.cos(yaw) - dz * Math.sin(yaw))}rad)`; }
  open() {
    const m = this.on.machine(); this.mid = m ? [m.x, m.z] : [0, 0];
    const map = h('canvas', { width: 620, height: 400, className: 'map', 'aria-label': 'Map' }), zoom = (k: number) => () => { this.span = clamp(this.span * k, 1500, 24000); this.redraw(); };
    const box = h('input', { className: 'field name w-110', value: String(world()), inputMode: 'numeric', maxLength: 6, 'aria-label': 'World number', onkeydown: (e: KeyboardEvent) => { if (e.key === 'Escape') return; e.stopPropagation(); if (e.key === 'Enter') go(box.value); } }), say = h('p', { className: 'mt-8 mb-0 min-h-[1.35em] font-semibold' });
    const go = (t: string) => { const n = worldNumber(t); if (n === null) { say.textContent = `A world is a whole number from 1 to ${MOST}`; return; } this.ui.close(); if (n !== world()) this.on.change(n); };
    const card = h('div', { className: 'mt-7 mb-3 flex min-h-40 flex-wrap items-center gap-x-12 gap-y-4' }), show = () => { const p = this.pick; card.replaceChildren(...(p ? [h('b', {}, p.name), h('span', {}, this.on.been(p) ? `${p.ask}. You have been there` : p.ask), h('button', { className: 'btn ml-auto', onclick: () => { this.goal = this.goal?.id === p.id ? null : p; show(); this.redraw(); } }, this.goal?.id === p.id ? 'Stop pointing there' : 'Point the way')] : [h('span', {}, 'A flag marks a place worth going to, and each asks for a different machine. Click one')])); };
    let held: [number, number] | null = null, from = [0, 0]; map.onpointerdown = e => { held = [e.clientX, e.clientY]; from = [e.clientX, e.clientY]; map.setPointerCapture(e.pointerId); }; map.onpointermove = e => { if (!held) return; const k = this.span / map.clientWidth; this.mid = [this.mid[0] - (e.clientX - held[0]) * k, this.mid[1] - (e.clientY - held[1]) * k]; held = [e.clientX, e.clientY]; this.redraw(); }; map.onpointerup = e => { held = null; if (Math.hypot(e.clientX - from[0], e.clientY - from[1]) > 5) return; const b = map.getBoundingClientRect(), k = this.span / b.width, x = this.mid[0] + (e.clientX - b.left - b.width / 2) * k, z = this.mid[1] + (e.clientY - b.top - b.height / 2) * k, r = 22 * k; this.pick = placesIn(x - r, z - r, x + r, z + r).sort((p, q) => Math.hypot(p.x - x, p.z - z) - Math.hypot(q.x - x, q.z - z))[0] ?? null; show(); this.redraw(); }; map.onwheel = e => { e.preventDefault(); zoom(Math.exp(clamp(e.deltaY, -80, 80) * 0.004))(); };
    this.ui.modal(`World ${world()}`, h('p', {}, 'Every number is a different land round the same meadow. The same number is the same land on every computer.'), map, card,
      h('div', { className: 'row mt-7' }, h('button', { className: 'btn', onclick: zoom(0.6) }, 'Closer'), h('button', { className: 'btn', onclick: zoom(1 / 0.6) }, 'Further'), h('button', { className: 'btn', onclick: () => { this.mid = [0, 0]; this.redraw(); } }, 'Show home'), m && h('button', { className: 'btn', onclick: () => { this.mid = [m.x, m.z]; this.redraw(); } }, 'Show the machine')),
      h('h3', {}, 'Go to another world'), h('div', { className: 'row' }, box, h('button', { className: 'btn', onclick: () => go(box.value) }, 'Go'), h('button', { className: 'btn', onclick: () => go(String(1 + Math.floor(Math.random() * MOST))) }, 'Surprise me'), world() !== 1 && h('button', { className: 'btn', onclick: () => go('1') }, 'Back to world 1'), h('button', { className: 'btn', onclick: () => { const l = `${location.origin}${location.pathname}?world=${world()}`; navigator.clipboard?.writeText(l).then(() => { say.textContent = 'Link copied. Whoever opens it gets this world'; }, () => { say.textContent = l; }); } }, 'Copy a link')), say, h('p', { className: 'mt-4 mb-0 text-muted' }, 'Your machines, errands and finds stay as they are.'));
    show(); this.map = map; this.redraw();
  }
  /** The map lies over the game, and since when the hand has left it alone, in seconds. */
  get idle() { return this.map?.isConnected ? (performance.now() - this.touched) / 1000 : -1; }
  private redraw() { this.stale = true; this.touched = performance.now(); }
  /** Once a frame, however often the mouse moved: a little more of the land, and the picture if anything in it changed. */
  private refresh() {
    const { map } = this; if (!map) return; if (!map.isConnected) { this.map = null; return; }
    const k = this.span / W, b = this.box(), more = this.ground.work(b, k, 6, this.span < 15000), m = this.on.machine(), at = m ? [m.x / k, m.z / k, m.yaw * 9] : []; if (at.some((v, i) => !(Math.abs(v - this.drawn[i]) < 0.3))) this.stale = true;
    if (!more && !this.stale) return; this.stale = false; this.drawn = at; this.draw(map, b, k);
  }
  private box() { const [x, z] = this.mid, a = this.span / 2, b = (a * H) / W; return { x0: x - a, x1: x + a, z0: z - b, z1: z + b }; }
  private draw(map: HTMLCanvasElement, box: Box, k: number) {
    const c = map.getContext('2d')!, [mx, mz] = this.mid, { x0, x1, z0, z1 } = box, s = map.width / this.span, X = (x: number) => (x - mx) * s + map.width / 2, Z = (z: number) => (z - mz) * s + map.height / 2; this.ground.paint(c, box, k, s);
    const { chart } = this.ground, near = chart.around(box).flatMap(([i, j]) => chart.region(i, j) ?? []), told = new Set<string>(), step = clamp(Math.round(4 / (12 * s)), 3, 12); c.lineJoin = 'round'; c.beginPath();
    for (const r of near.flatMap(q => q.roads)) { if (told.has(r.id)) continue; told.add(r.id); const n = r.x.length - 1; c.moveTo(X(r.x[0]), Z(r.z[0])); for (let i = step; i < n; i += step) c.lineTo(X(r.x[i]), Z(r.z[i])); c.lineTo(X(r.x[n]), Z(r.z[n])); }
    for (const [w, col] of [[4, 'rgba(60,45,30,.55)'], [2, '#f3e3c0']] as [number, string][]) { c.lineWidth = w; c.strokeStyle = col; c.stroke(); }
    c.textAlign = 'center'; c.font = "700 15px 'Barlow Semi Condensed', sans-serif"; const text = (t: string, x: number, y: number, col = '#1d2a33') => { c.lineWidth = 4; c.strokeStyle = 'rgba(247,251,253,.85)'; c.strokeText(t, x, y); c.fillStyle = col; c.fillText(t, x, y); };
    if (this.span < 15000) for (const { i, j, name } of near) if (i || j) text(landName(name.kind), X(name.x), Z(name.z) - 9);
    if (this.span < 15000) for (const { place: p } of near) { if (!p || p.x < x0 || p.x > x1 || p.z < z0 || p.z > z1) continue; const x = X(p.x), z = Z(p.z), on = this.pick?.id === p.id || this.goal?.id === p.id; c.strokeStyle = '#1d2a33'; c.lineWidth = 2; c.beginPath(); c.moveTo(x, z); c.lineTo(x, z - 19); c.stroke(); c.fillStyle = this.on.been(p) ? '#58b873' : '#ffc22e'; c.beginPath(); c.moveTo(x, z - 20); c.lineTo(x + 15, z - 15); c.lineTo(x, z - 9); c.closePath(); c.fill(); c.stroke(); if (on) { c.strokeStyle = '#d9483b'; c.lineWidth = 3; c.beginPath(); c.arc(x + 3, z - 11, 17, 0, 7); c.stroke(); } if (on || this.span < 4500) text(p.name, x, z + 16); }
    c.fillStyle = '#d9483b'; c.strokeStyle = '#1d2a33'; c.lineWidth = 2; const b = Math.max(7, (SIZE / 2) * s * 0.35); c.beginPath(); c.moveTo(X(0) - b, Z(0)); c.lineTo(X(0), Z(0) - b); c.lineTo(X(0) + b, Z(0)); c.lineTo(X(0) + b, Z(0) + b); c.lineTo(X(0) - b, Z(0) + b); c.closePath(); c.fill(); c.stroke(); text('Home', X(0), Z(0) + b + 15);
    const m = this.on.machine(); if (m) { c.save(); c.translate(X(m.x), Z(m.z)); c.rotate(-m.yaw); c.fillStyle = '#ffc22e'; c.beginPath(); c.moveTo(13, 0); c.lineTo(-8, 8); c.lineTo(-4, 0); c.lineTo(-8, -8); c.closePath(); c.fill(); c.stroke(); c.restore(); }
  }
}
/** Where the machine is in the world's own numbers. */
export const placeOf = (x: number, z: number) => ({ x: x + frame.x, z: z + frame.z });
