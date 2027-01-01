import { clamp } from './math.ts';
import type { Box } from './chart.ts';
import { Ground } from './chart.ts';
import { numberOf, styleOf } from './land.ts';
import { countries, worldName } from './names.ts';
import { TRAILS, lineOf, toWorld } from './park.ts';
import type { Place } from './places.ts';
import { greatNames, placeBeside, placesIn } from './places.ts';
import { HALF, ROUND, apart, beside, onto, short } from './round.ts';
import { RANGE_PLACE } from './range.ts';
import type { Dot } from './runaways.ts';
import type { UI } from './ui.ts';
import { cap, dial, h, key, letGo, point, say, steps } from './panel.ts';
import { DEFAULT, STYLES } from './styles.ts';
import { SIZE, frame } from './world.ts';

export const MOST = 999999;
/** The number typed, or null if it is not one. */
export const worldNumber = (t: string): number | null => { const n = Number(t.trim()); return t.trim() && Number.isInteger(n) && n >= 1 && n <= MOST ? n : null; };
export interface AtlasHooks { change(n: number, style: number): void; machine(): { x: number; z: number; yaw: number } | null; been(p: { id: string }): boolean; /** runaway robots: where they are, and the choice whether there are any */ robots?: { dots(box?: Box): Dot[]; near(x: number, z: number, r: number): Place[]; steps(): HTMLElement }; /** small flags that show close up: the obstacles of Cogbreaker Ridge */ marks?: () => { x: number; z: number; name: string; done: boolean }[] }

/** Points of land across the map, and down. */
const W = 310, H = 200;
/** Which way home is and how far, the map, and the number of this world. */
export class Atlas {
  private ui: UI; private on: AtlasHooks; private span = 6000; private mid = [0, 0]; private ground = new Ground(); private map: HTMLCanvasElement | null = null; private stale = false; private drawn: number[] = []; private touched = 0;
  /** where the player wants to go */ goal: Place | null = null; private pick: Place | null = null; private way = dial('small'); private aim = h('span', { className: 'max-w-170 truncate' }); private there = h('b', { className: 'val' });
  private home = dial('small'); private dist = h('b', { className: 'val' }); private back = h('span', { className: 'flex items-center gap-7' }, this.home.e, 'Home', this.dist); private to = h('span', { className: 'flex items-center gap-7 border-l border-hair pl-10', hidden: true }, this.way.e, this.aim, this.there);
  constructor(ui: UI, on: AtlasHooks) {
    this.ui = ui; this.on = on; const title = 'The map, and the number of this world'; ui.mapAt.append(key('Map', title, () => this.open()));
    ui.nav.prepend(h('button', { type: 'button', className: 'btn gap-10', title: `${title} (M)`, onclick: (e: Event) => { letGo(e); this.open(); } }, h('span', { className: 'flex items-center gap-7' }, 'Map', cap('M')), this.back, this.to));
  }
  /** The slip that points home. `yaw` is how the camera looks. */
  update(driving: boolean, x: number, z: number, yaw: number) {
    this.refresh(); if (!driving) return; const far = apart(x, z, 0, 0), studs = (d: number) => Math.round(d < 1000 ? d : Math.round(d / 10) * 10).toLocaleString('en'); this.back.hidden = far < 60; if (far >= 60) { say(this.dist, studs(far)); point(this.home.needle, short(-x), short(-z), yaw); }
    if (this.goal?.kind === -1 && apart(x, z, this.goal.x, this.goal.z) < this.goal.r) this.goal = null; const { goal } = this; this.to.hidden = !goal;
    if (goal) { say(this.aim, goal.name); say(this.there, studs(apart(x, z, goal.x, goal.z))); point(this.way.needle, short(goal.x - x), short(goal.z - z), yaw); }
  }
  open() {
    const m = this.on.machine(); this.mid = m ? [m.x, m.z] : [0, 0];
    const map = h('canvas', { width: 930, height: 600, className: 'map', 'aria-label': 'Map' }), zoom = (k: number) => () => { this.span = clamp(this.span * k, 1500, ROUND); this.redraw(); }, to = (x: number, z: number) => () => { this.mid = [x, z]; this.redraw(); };
    const box = h('input', { className: 'field name w-90 font-mono', value: String(numberOf()), inputMode: 'numeric', maxLength: 6, 'aria-label': 'World number', onkeydown: (e: KeyboardEvent) => { if (e.key === 'Escape') return; e.stopPropagation(); if (e.key === 'Enter') go(box.value); } }), told = h('p', { className: 'says font-semibold break-words select-text not-empty:mt-8', role: 'status' });
    let style = styleOf(); const hint = h('p', { className: 'says mt-6 min-h-[2.6em] text-label' }), look = () => { hint.textContent = `${STYLES[style].tells}.${style === styleOf() ? '' : ' Press Go to see it'}`; }, kinds = steps('Kind of land', STYLES.map((s, i) => [i, s.name] as const), () => style, i => { style = i; look(); }); look();
    const go = (t: string) => { const n = worldNumber(t); if (n === null) { told.textContent = `A world is a whole number from 1 to ${MOST}`; return; } this.ui.close(); if (n !== numberOf() || style !== styleOf()) this.on.change(n, style); };
    const card = h('div', { className: 'mt-10 flex min-h-58 items-center gap-14' }), show = () => { const p = this.pick, on = this.goal?.id === p?.id; card.replaceChildren(...(p ? [h('div', { className: 'flex-1' }, h('b', { className: 'block text-lg leading-tight' }, p.name), h('p', { className: 'says mt-2' }, p.kind !== -1 && this.on.been(p) && p !== RANGE_PLACE ? `${p.ask}. You have been there` : p.ask)), key(on ? 'Stop pointing there' : 'Point the way', '', () => { this.goal = on ? null : p; show(); this.redraw(); }, { className: `shrink-0 ${on ? '' : 'main'}` })] : [h('p', { className: 'says text-label' }, 'A flag marks a place worth going to, and each asks for a different machine. Click one to read about it.')])); };
    let held: [number, number] | null = null, from = [0, 0]; map.onpointerdown = e => { held = [e.clientX, e.clientY]; from = [e.clientX, e.clientY]; map.setPointerCapture(e.pointerId); }; map.onpointermove = e => { if (!held) return; const k = this.span / map.clientWidth; this.mid = [this.mid[0] - (e.clientX - held[0]) * k, this.mid[1] - (e.clientY - held[1]) * k]; held = [e.clientX, e.clientY]; this.redraw(); }; map.onpointerup = e => { held = null; if (Math.hypot(e.clientX - from[0], e.clientY - from[1]) > 5) return; const b = map.getBoundingClientRect(), k = this.span / b.width, x = this.mid[0] + (e.clientX - b.left - b.width / 2) * k, z = this.mid[1] + (e.clientY - b.top - b.height / 2) * k, r = 20 * k; this.pick = [...placesIn(x - r, z - r, x + r, z + r), ...(this.on.robots?.near(onto(x), onto(z), r) ?? []), ...(apart(x, z, RANGE_PLACE.x, RANGE_PLACE.z) < r ? [RANGE_PLACE] : [])].sort((p, q) => apart(x, z, p.x, p.z) - apart(x, z, q.x, q.z))[0] ?? null; show(); this.redraw(); }; map.onwheel = e => { e.preventDefault(); zoom(Math.exp(clamp(e.deltaY, -80, 80) * 0.004))(); };
    const part = (name: string, ...kids: (Node | false)[]) => h('section', {}, h('h3', {}, name), ...kids), other = numberOf() !== 1 || styleOf() !== DEFAULT;
    this.ui.modal(worldName(), { wide: 1180 }, h('div', { className: 'grid grid-cols-[minmax(0,1fr)_286px] gap-22 max-desk:grid-cols-1' },
      h('div', {}, h('div', { className: 'relative mx-auto max-w-[calc((100vh-250px)*1.55)]' }, map, h('div', { className: 'plate strip absolute top-10 left-10' }, key('Closer', '', zoom(0.6), { bare: true, icon: 'more' }), key('Further', '', zoom(1 / 0.6), { bare: true, icon: 'less' }), h('hr'), key('Home', 'Show home', to(0, 0)), m && key('Machine', 'Show the machine', to(m.x, m.z)))), card),
      h('div', { className: '[&_section+section]:mt-20' }, part('Go to another world', h('div', { className: 'flex gap-5' }, box, key('Go', '', () => go(box.value), { className: 'main' }), key('Surprise me', 'Any number at all', () => go(String(1 + Math.floor(Math.random() * MOST))), { className: 'flex-1' })), h('div', { className: 'mt-10' }, kinds.e), hint,
          h('div', { className: 'row mt-4' }, other && key('Back to world 1', '', () => { style = DEFAULT; go('1'); }), key('Copy a link', 'Whoever opens it gets this world', () => { const l = `${location.origin}${location.pathname}?world=${numberOf()}&style=${styleOf()}`; navigator.clipboard?.writeText(l).then(() => { told.textContent = 'Link copied. Whoever opens it gets this world'; }, () => { told.textContent = l; }); })), told),
        !!this.on.robots && part('Runaway robots', this.on.robots.steps()),
        part('About these worlds', h('p', { className: 'says text-label' }, `Every number is a different land round the same meadow, and the same on every computer. Your machines, errands and finds stay as they are. It is a round world: go straight on, and after ${ROUND.toLocaleString('en')} studs you are home again.`)))));
    show(); this.map = map; this.redraw();
  }
  /** The map lies over the game, and since when the hand has left it alone, in seconds. */
  get idle() { return this.map?.isConnected ? (performance.now() - this.touched) / 1000 : -1; }
  private redraw() { this.stale = true; this.touched = performance.now(); }
  /** Once a frame, however often the mouse moved: a little more of the land, and the picture if anything in it changed. */
  private refresh() {
    const { map } = this; if (!map) return; if (!map.isConnected) { this.map = null; return; }
    const k = this.span / W, b = this.box(), more = this.ground.work(b, k, 6, this.span < 15000), m = this.on.machine(), at = [...(m ? [m.x / k, m.z / k, m.yaw * 9] : []), ...this.heads(b).flatMap(d => [d.x / k, d.z / k, d.look.length])]; if (at.length !== this.drawn.length) this.stale = true; if (at.some((v, i) => !(Math.abs(v - this.drawn[i]) < 0.3))) this.stale = true;
    if (!more && !this.stale) return; this.stale = false; this.drawn = at; this.draw(map, b, k);
  }
  /** The robots in this part of the map. They know only the one true range. */
  private heads(b: Box): Dot[] { const dx = onto((b.x0 + b.x1) / 2) - (b.x0 + b.x1) / 2, dz = onto((b.z0 + b.z1) / 2) - (b.z0 + b.z1) / 2; return this.on.robots?.dots({ x0: b.x0 + dx, x1: b.x1 + dx, z0: b.z0 + dz, z1: b.z1 + dz }) ?? []; }
  private box() { const [x, z] = this.mid, a = this.span / 2, b = (a * H) / W; return { x0: x - a, x1: x + a, z0: z - b, z1: z + b }; }
  private draw(map: HTMLCanvasElement, box: Box, k: number) {
    const c = map.getContext('2d')!, [mx, mz] = this.mid, { x0, x1, z0, z1 } = box, s = map.width / this.span, X = (x: number) => (x - mx) * s + map.width / 2, Z = (z: number) => (z - mz) * s + map.height / 2; this.ground.paint(c, box, k, s);
    /** Things there is only one of show where they are nearest to the middle of the map, and there alone. */
    const A = (x: number) => X(beside(x, mx)), B = (z: number) => Z(beside(z, mz)), hx = beside(0, mx), hz = beside(0, mz);
    const { chart } = this.ground, near = chart.around(box).flatMap(([i, j]) => chart.region(i, j) ?? []), told = new Set<string>(), step = clamp(Math.round(4 / (12 * s)), 3, 12); c.lineJoin = 'round'; c.beginPath();
    for (const r of near.flatMap(q => q.roads)) { if (told.has(r.id)) continue; told.add(r.id); const n = r.x.length - 1; c.moveTo(X(r.x[0]), Z(r.z[0])); for (let i = step; i < n; i += step) c.lineTo(X(r.x[i]), Z(r.z[i])); c.lineTo(X(r.x[n]), Z(r.z[n])); }
    for (const [w, col] of [[4, 'rgba(60,45,30,.55)'], [2, '#f3e3c0']] as [number, string][]) { c.lineWidth = w; c.strokeStyle = col; c.stroke(); }
    if (this.span < 4500) TRAILS.forEach((t, i) => { const L = lineOf(i); c.beginPath(); for (let k = 0; k < L.u.length; k += 3) { const [x, z] = toWorld(L.u[k], L.v[k]); if (k) c.lineTo(X(x + hx), Z(z + hz)); else c.moveTo(X(x + hx), Z(z + hz)); } for (const [w, col] of [[4, 'rgba(29,42,51,.6)'], [2, t.color]] as [number, string][]) { c.lineWidth = w; c.strokeStyle = col; c.stroke(); } });
    if (this.span < 4500) for (const m of this.on.marks?.() ?? []) { const x = A(m.x), z = B(m.z), d = this.span < 2000 ? 1 : 0.7; c.strokeStyle = '#1d2a33'; c.lineWidth = 1.5; c.fillStyle = m.done ? '#58b873' : '#f7ecd2'; c.beginPath(); c.moveTo(x, z + 5 * d); c.lineTo(x, z - 9 * d); c.lineTo(x + 9 * d, z - 5.5 * d); c.lineTo(x, z - 2 * d); c.fill(); c.stroke(); }
    const names: [x: number, y: number, wide: number][] = []; c.textAlign = 'center'; c.font = "700 15px 'Barlow Semi Condensed', sans-serif"; const text = (t: string, x: number, y: number, col = '#1d2a33') => { c.lineWidth = 4; c.strokeStyle = 'rgba(247,251,253,.85)'; c.strokeText(t, x, y); c.fillStyle = col; c.fillText(t, x, y); };
    if (this.span >= 15000) for (const q of greatNames()) { const x = A(q.x), z = B(q.z); if (x < 0 || x > map.width || z < 0 || z > map.height) continue; if (q.village) { c.fillStyle = '#fbf3df'; c.strokeStyle = '#1d2a33'; c.lineWidth = 1.5; c.beginPath(); c.arc(x, z, 3, 0, 7); c.fill(); c.stroke(); continue; } c.fillStyle = this.on.been(q) ? '#58b873' : '#ffc22e'; c.strokeStyle = '#1d2a33'; c.lineWidth = 1.5; c.beginPath(); c.moveTo(x, z - 7); c.lineTo(x + 7, z + 5); c.lineTo(x - 7, z + 5); c.closePath(); c.fill(); c.stroke(); c.font = "700 12px 'Barlow Semi Condensed', sans-serif"; names.push([x, z + 12, c.measureText(q.name).width], [x, z, 16]); text(q.name, x, z + 17); c.font = "700 15px 'Barlow Semi Condensed', sans-serif"; }
    { // the great countries, in wide letters, where no other name is in the way
      c.font = "italic 700 17px 'Barlow Semi Condensed', sans-serif"; c.letterSpacing = '2px';
      for (const q of countries()) { const wide = c.measureText(q.name).width, x = A(q.x), z = B(q.z); if (x < -40 || x > map.width + 40 || z < -10 || z > map.height + 10) continue; const u = clamp(x, wide / 2 + 6, map.width - wide / 2 - 6), low = [0, 20, -20, 40, -40].map(d => clamp(z + d, 18, map.height - 8)).find(y => !names.some(([a, b, w]) => Math.abs(a - u) < (w + wide) / 2 + 4 && Math.abs(b - y) < 17)); if (low === undefined) continue; names.push([u, low, wide]); text(q.name, u, low, q.sea ? '#1f4f7c' : '#4a3a24'); }
      c.letterSpacing = '0px'; c.font = "700 15px 'Barlow Semi Condensed', sans-serif"; }
    if (this.span < 15000) for (const p of [...chart.flags(box), placeBeside(RANGE_PLACE, mx, mz)]) { if (p.x < x0 || p.x > x1 || p.z < z0 || p.z > z1) continue; const x = X(p.x), z = Z(p.z), on = this.pick?.id === p.id || this.goal?.id === p.id; c.strokeStyle = '#1d2a33'; c.lineWidth = 2; c.beginPath(); c.moveTo(x, z); c.lineTo(x, z - 19); c.stroke(); c.fillStyle = this.on.been(p) ? '#58b873' : '#ffc22e'; c.beginPath(); c.moveTo(x, z - 20); c.lineTo(x + 15, z - 15); c.lineTo(x, z - 9); c.closePath(); c.fill(); c.stroke(); if (on) { c.strokeStyle = '#d9483b'; c.lineWidth = 3; c.beginPath(); c.arc(x + 3, z - 11, 17, 0, 7); c.stroke(); } if (on || this.span < 4500 || p.village || p.mark) text(p.name, x, z + 16); }
    // As far from home as anybody can get: from here on every way leads back.
    { const fx = mx - onto(mx - HALF), fz = mz - onto(mz - HALF), px = X(fx), pz = Z(fz), say = 'Halfway round'; c.save(); c.setLineDash([9, 8]);
      for (const [w, col] of [[4, 'rgba(29,42,51,.45)'], [2, '#fbf8f0']] as [number, string][]) { c.lineWidth = w; c.strokeStyle = col; c.beginPath(); if (px > 0 && px < map.width) { c.moveTo(px, 0); c.lineTo(px, map.height); } if (pz > 0 && pz < map.height) { c.moveTo(0, pz); c.lineTo(map.width, pz); } c.stroke(); } c.setLineDash([]);
      if (px > 0 && px < map.width) { c.save(); c.translate(px - 7, map.height - 12); c.rotate(-Math.PI / 2); c.textAlign = 'left'; text(say, 0, 0); c.restore(); } if (pz > 0 && pz < map.height) { c.textAlign = 'left'; text(say, 12, pz - 7); } c.restore(); }
    c.fillStyle = '#d9483b'; c.strokeStyle = '#1d2a33'; c.lineWidth = 2; const b = Math.max(7, (SIZE / 2) * s * 0.35); c.beginPath(); c.moveTo(X(hx) - b, Z(hz)); c.lineTo(X(hx), Z(hz) - b); c.lineTo(X(hx) + b, Z(hz)); c.lineTo(X(hx) + b, Z(hz) + b); c.lineTo(X(hx) - b, Z(hz) + b); c.closePath(); c.fill(); c.stroke(); text('Home', X(hx), Z(hz) + b + 15);
    for (const d of this.heads(box)) {
      const x = A(d.x), z = B(d.z), was = d.look === 'was', e = was ? 0.8 : 1, on = !!d.id && (this.pick?.id === d.id || this.goal?.id === d.id); c.globalAlpha = was ? 0.85 - 0.5 * (d.age ?? 0) : 1; c.fillStyle = d.look === 'beaten' ? '#9ba5aa' : d.css ?? '#63d6c4'; c.strokeStyle = d.look === 'cross' ? '#d9483b' : '#1d2a33'; c.lineWidth = d.look === 'cross' ? 3.5 : 2;
      c.beginPath(); c.moveTo(x, z - 7 * e); c.lineTo(x, z - 13 * e); c.rect(x - 8 * e, z - 7 * e, 16 * e, 13 * e); c.fill(); c.stroke(); c.fillStyle = '#1d2a33'; c.fillRect(x - 5 * e, z - 3 * e, 3 * e, 4 * e); c.fillRect(x + 2 * e, z - 3 * e, 3 * e, 4 * e); if (on) { c.strokeStyle = '#d9483b'; c.lineWidth = 3; c.beginPath(); c.arc(x, z - 2, 17, 0, 7); c.stroke(); } if (!was || on || this.span < 3200) text(d.name, x, z + 20 * e); c.globalAlpha = 1;
    }
    const m = this.on.machine(); if (m) { c.save(); c.translate(A(m.x), B(m.z)); c.rotate(-m.yaw); c.fillStyle = '#ffc22e'; c.beginPath(); c.moveTo(13, 0); c.lineTo(-8, 8); c.lineTo(-4, 0); c.lineTo(-8, -8); c.closePath(); c.fill(); c.stroke(); c.restore(); }
  }
}
/** Where the machine is in the world's own numbers. */
export const placeOf = (x: number, z: number) => ({ x: x + frame.x, z: z + frame.z });
