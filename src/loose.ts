import type { Part } from './build.ts';
import { BODY } from './blocks.ts';
import { cells, defOf, dirOf, spec } from './build.ts';
import type { Joint, Machine } from './drivetrain.ts';
import { compile } from './drivetrain.ts';
import type { Freedom, LinkHold } from './link.ts';
import { LINK_MAX, LINK_MIN, isLink, linkBlocked } from './link.ts';
import type { V3 } from './math.ts';
import { add, cross, dot, len, mul, norm, sub } from './math.ts';
import { called } from './parts.ts';

/** Pieces that hang on links and can still move in a way nobody wants: which one it is, which way it goes, and what would hold it. */
const bony = new Set(['beam', 'panel', 'wedge', 'axle', ...BODY.map(p => p.id)]), middle = (b: Part[]): V3 => { const cs = b.filter(p => defOf(p).layer === 'solid').flatMap(cells); return mul(cs.reduce((s, c) => add(s, c), [0, 0, 0] as V3), 1 / (cs.length || 1)); };
const wheels = (b: Part[]) => b.filter(p => defOf(p).wheel);
/** The part by which a piece is known best: a gearbox or an engine rather than one of its beams. */
const face = (b: Part[]): Part => { const l = b.filter(p => defOf(p).layer === 'solid'); return l.find(p => !bony.has(p.id)) ?? l.sort((p, q) => q.n - p.n)[0] ?? b[0]; };

function says(free: Freedom, parts: Part[], bodies: Part[][], main: number, i: number): string {
  const m = free.motion(main, i, middle(bodies[i])), seat = parts.find(p => p.id === 'seat'), f: V3 = seat ? dirOf(seat) : [1, 0, 0], side = cross(f, [0, 1, 0]); if (!m) return 'can still move';
  if (len(m.goes) < 0.25) return 'can still twist round'; const n = norm(m.goes), l = [Math.abs(dot(n, side)), Math.abs(dot(n, f)), Math.abs(n[1])], top = l.indexOf(Math.max(...l));
  return ['can still sway sideways', 'can still sway forwards and back', 'can still move up and down'][top];
}

export function looseEnds(parts: Part[], bodies: Part[][], main: number, joints: Joint[], links: LinkHold[], shocks: Machine['shocks'], free: Freedom, linked: number[]): Machine['notes'] {
  const out: Machine['notes'] = [], told = new Set<number>(), jointed = (i: number) => joints.some(j => j.a === i || j.b === i);
  const tell = (i: number, why: string) => { if (told.has(i)) return; told.add(i); const p = face(bodies[i]); out.push({ uid: p.uid, loose: i, text: `The piece with this ${called(p.id)} ${says(free, parts, bodies, main, i)}${why}. Slanting links to the frame would hold it, where the yellow lines are` }); };
  bodies.forEach((b, i) => {
    if (i === main || linked[i] !== linked[main] || !links.some(l => l.a === i || l.b === i)) return;
    // A wheel should go up and down, an axle with a wheel at each end may tilt as well, and more than that is a mess. Two side by side are as good as one.
    const w = wheels(b), n = w.some(p => w.some(q => [0, 1, 2].reduce((s, k) => s + Math.abs(p.pos[k] - q.pos[k]), 0) > 3)) ? 2 : Math.min(1, w.length);
    if (n) {
      if (free.loose(main, i) <= n) return; // what it hangs on may be the loose one, and then holding that is the cure
      const next = [...new Set(links.flatMap(l => (l.a === i ? [l.b] : l.b === i ? [l.a] : [])))].filter(k => k !== main && !wheels(bodies[k]).length && !jointed(k) && free.loose(main, k) > 0);
      if (next.length) for (const k of next) tell(k, ', and the wheels go with it'); else out.push({ uid: w[0].uid, loose: i, text: `The piece with this ${called(w[0].id)} can still flop about. One more link, not in line with the others, would steady it` });
      return;
    }
    const s = shocks.find(s => s.a === i || s.b === i); // a tower that a spring leans on has to stand still
    if (s && !jointed(i) && free.sways(main, i, s.a === i ? s.part.pos : add(s.part.pos, s.part.to!))) tell(i, ', and a shock absorber pushes on it');
  });
  return out;
}

export interface Bar { pos: V3; to: V3 }
/** Where another link, or one on either side, would hold that piece best: short, slanting ways from it to the frame. Empty when nothing helps. */
export function brace(m: Machine, i: number): Bar[] {
  const { free, main, bodies, parts } = m; if (!free || !bodies[i] || wheels(bodies[i]).length) return []; const mid = middle(bodies[i]), was = free.loose(main, i), f = free.motion(main, i, mid); if (!f) return [];
  const solid = (b: Part[]) => b.filter(p => defOf(p).layer === 'solid' && !defOf(p).joint), out: (Bar & { k: number })[] = [], seat = parts.find(p => p.id === 'seat'), ax = seat && dirOf(seat)[2] ? 0 : 2;
  for (const p of solid(bodies[i])) for (const c of cells(p)) { const v = add(f.goes, cross(f.turns, sub(c, mid))); for (const q of solid(bodies[main])) for (const e of cells(q)) { const to = sub(e, c), l = len(to); if (l < Math.max(LINK_MIN, 2) || l > Math.min(LINK_MAX, 8)) continue; const pull = Math.abs(dot(v, to)) / l, k = Math.min(pull, 0.45) + Math.min(0.6, Math.abs(to[2 - ax]) / l) - l * 0.03 - ((c[ax] - mid[ax]) * (e[ax] - mid[ax]) > 0 ? 0 : 0.4); if (pull > 0.08) out.push({ pos: c, to, k }); } }
  out.sort((a, b) => b.k - a.k); let tries = 0, tested = 0, best: Bar[] = [], least = was;
  // Another link can change how the others hold, so the likeliest ones are tried out in full: alone, and with one like it on the other side.
  for (const { pos, to } of out) {
    if (tries++ > 300 || tested > 9 || !least) break; const flip = (v: V3, c: number): V3 => v.map((x, k) => (k === ax ? 2 * c - x : x)) as V3, one: Bar = { pos, to }, two: Bar = { pos: flip(pos, mid[ax]), to: flip(to, 0) }, fits = (b: Bar) => !linkBlocked(parts, spec('link', b.pos, 0, { to: b.to })); if (!fits(one)) continue; tested++;
    for (const l of [[one], ...((pos[ax] - mid[ax]) * (pos[ax] + to[ax] - mid[ax]) > 0 && fits(two) ? [[one, two]] : [])]) { const t = compile([...parts, ...l.map((b, k) => ({ ...spec('link', b.pos, 0, { to: b.to }), uid: -1 - k }))]), left = t.free?.loose(t.main, t.bodyOf.get(bodies[i][0].uid)!) ?? 0; if (left < least) { least = left; best = l; } }
  }
  return best;
}
export const looseParts = (m: Machine, i: number) => (m.bodies[i] ?? []).filter(p => !isLink(p) && p.id !== 'shock').map(p => p.uid);
