import { BOUNDS, cells, defOf, dirOf, discRadius } from './build.ts';
import type { Build, Part, PartSpec } from './build.ts';
import { isChain } from './chain.ts';
import { pick } from './placement.ts';
import type { V3 } from './math.ts';
import { axisOf, clamp, smooth } from './math.ts';

/** Where the camera may go while building: what it turns round, how it is raised, lowered and brought closer, and how it stays out of the machine. */
interface Point { x: number; y: number; z: number }
export interface View { yaw: number; pitch: number; dist: number; target: Point }
/** Two corners of something that is in the camera's way, in the machine's own studs. */
export type Box = [lo: V3, hi: V3];

/** What the camera turns round stays between these heights: a little below the deck, and above the tallest machine standing on the biggest wheels. */
export const LOW = -4, HIGH = BOUNDS.y + 6, SIDE = Math.max(BOUNDS.x, BOUNDS.z) + 2, NEAR = 7, /** far enough off to see the tallest machine whole */ AFAR = BOUNDS.y * 2 + 30;
/** Room between the camera and any part, and between the camera and the floor. */
const GAP = 0.75, OVER = 0.7;
/** From straight above to straight below, short of where up would turn into down. While driving the camera hardly looks upwards. */
export const tilt = (pitch: number, driving: boolean) => clamp(pitch, driving ? -0.12 : -1.5, 1.5);
/** How the keys for further and nearer go: along the floor, but looking steeply up at the machine, further is the other way on the screen. */
export const onward = (pitch: number) => (pitch < -Math.PI / 4 ? -1 : 1);

export function aim(v: View, x: number, y: number, z: number) { v.target.x = clamp(x, -SIDE, SIDE); v.target.y = clamp(y, LOW, HIGH); v.target.z = clamp(z, -SIDE, SIDE); }
/** Sideways, up, and towards the camera along the floor. */
export function pan(v: View, right: number, up: number, near: number) { const c = Math.cos(v.yaw), s = Math.sin(v.yaw), t = v.target; aim(v, t.x + right * s + near * c, t.y + up, t.z - right * c + near * s); }
/** The picture goes along with the hand. `stud` is how many studs a pixel is worth at the middle of the picture. */
export function drag(v: View, dx: number, dy: number, stud: number) { pan(v, -dx * stud, dy * Math.cos(v.pitch) * stud, -dy * Math.sin(v.pitch) * stud); }
/** Closer or further. On the way in, whatever is under the cursor stays under it. */
export function zoom(v: View, by: number, far: number, at: V3 | null) {
  const was = v.dist, t = v.target; v.dist = clamp(was * by, NEAR, far); const k = 1 - v.dist / was; if (at && k > 0) aim(v, t.x + (at[0] - t.x) * k, t.y + (at[1] - t.y) * k, t.z + (at[2] - t.z) * k);
}

const boxOf = (cs: V3[], r: V3): Box => [0, 1].map(s => [0, 1, 2].map(i => (s ? Math.max(...cs.map(c => c[i])) + r[i] : Math.min(...cs.map(c => c[i])) - r[i]))) as unknown as Box;
/** The room a part takes up. Slanting parts are cut into short pieces; a chain is thin enough to look past. */
export function boxes(p: PartSpec): Box[] {
  if (isChain(p) || p.id === 'track') return [];
  if (p.to) { const { pos, to } = p, n = Math.ceil(Math.hypot(...to)) || 1; return Array.from({ length: n }, (_, i) => boxOf([i / n, (i + 1) / n].map(t => pos.map((v, k) => v + to[k] * t) as V3), [0.3, 0.3, 0.3])); }
  const r = discRadius(defOf(p)), a = axisOf(dirOf(p)), b = boxOf(cells(p), [0, 1, 2].map(i => (r && i !== a ? Math.max(r, 0.5) : 0.5)) as V3); if (p.id === 'balloon') { b[0][0] -= 1.6; b[0][2] -= 1.6; b[1][0] += 1.6; b[1][2] += 1.6; b[1][1] += 4; } return [b];
}
/** Go close to these parts, but no closer than it takes to see all of them. */
export function lookAt(v: View, parts: PartSpec[], rise: number) {
  const all = parts.flatMap(p => (p.to ? boxOf(cells(p), [0.5, 0.5, 0.5]) : boxes(p).flat())), [lo, hi] = boxOf(all, [0, 0, 0]);
  aim(v, (lo[0] + hi[0]) / 2, (lo[1] + hi[1]) / 2 + 0.5 + rise, (lo[2] + hi[2]) / 2); v.dist = Math.min(v.dist, Math.max(11, Math.hypot(hi[0] - lo[0], hi[1] - lo[1], hi[2] - lo[2]) * 2));
}

/** How far to go from `p` along `d` until no box is within reach. */
export function wayOut(p: V3, d: V3, all: Box[], gap = GAP): number {
  const spans: [number, number][] = [];
  for (const [lo, hi] of all) {
    let from = 0, to = Infinity;
    for (let i = 0; i < 3; i++) { const a = lo[i] - gap - p[i], b = hi[i] + gap - p[i]; if (Math.abs(d[i]) < 1e-6) { if (a >= 0 || b <= 0) to = -1; } else { from = Math.max(from, Math.min(a / d[i], b / d[i])); to = Math.min(to, Math.max(a / d[i], b / d[i])); } if (to <= from) break; }
    if (to > from) spans.push([from, to]);
  }
  let t = 0; for (const [a, b] of spans.sort((x, y) => x[0] - y[0])) { if (a > t + 1e-6) break; t = Math.max(t, b); } return t;
}
/** Keeps the camera outside the parts, and above the floor unless the player looks up from below: then it goes through, and `below` says so. It gives way outwards, quickly but without a jump. */
export class Outside {
  private all: Box[] = []; private seen = -1; private extra = 0; private sunk = 0; below = false;
  update(cam: Point, { yaw, pitch, dist }: Pick<View, 'yaw' | 'pitch' | 'dist'>, dt: number, build: { version: number; parts: Part[] } | null, rise: number, floor = 0) {
    const s = Math.sin(pitch), c = Math.cos(pitch), d: V3 = [Math.cos(yaw) * c, s, Math.sin(yaw) * c], least = floor + OVER; let need = 0;
    // Level or looking down it stays above. The further it looks up, the deeper it may go, also when it turns round a point under the deck.
    if (build) { cam.y = Math.max(cam.y, least + Math.min(0, s * dist) + (LOW - OVER) * smooth(0, 0.5, -pitch)); this.sunk = Math.max(0, least - cam.y); }
    else { this.sunk *= Math.exp(-dt * 9); if (this.sunk < 1e-3) this.sunk = 0; cam.y = Math.max(cam.y, least - this.sunk); } // driving off while looking from below
    if (build) { if (build.version !== this.seen) { this.seen = build.version; this.all = build.parts.flatMap(boxes); } need = wayOut([cam.x, cam.y - rise - 0.5, cam.z], d, this.all); }
    this.extra += (need - this.extra) * Math.min(1, dt * 16); if (this.extra < 1e-3) this.extra = 0; cam.x += d[0] * this.extra; cam.y += d[1] * this.extra; cam.z += d[2] * this.extra;
    const high = cam.y - floor; this.below = high < (this.below ? 0.6 : 0.3);
  }
}
/** From where to look at these parts: from here when they can be seen, or else from below when they show much better there. */
export function clearer(build: Build, v: View, parts: PartSpec[], rise: number): number {
  const eyes = (pitch: number) => { const c = Math.cos(pitch) * v.dist, o: V3 = [v.target.x + Math.cos(v.yaw) * c, v.target.y + Math.sin(pitch) * v.dist - rise - 0.5, v.target.z + Math.sin(v.yaw) * c]; let seen = 0, all = 0;
    for (const p of parts) for (const m of cells(p)) for (const x of [-0.3, 0, 0.3]) for (const y of [-0.3, 0, 0.3]) for (const z of [-0.3, 0, 0.3]) { const d: V3 = [m[0] + x - o[0], m[1] + y - o[1], m[2] + z - o[2]], l = Math.hypot(...d), h = pick(build, { o, d: [d[0] / l, d[1] / l, d[2] / l] }, false); all++; if (h?.part && parts.includes(h.part)) seen++; } return seen / (all || 1); };
  const now = eyes(v.pitch); if (now > 0.3 || v.pitch < 0) return v.pitch; let best = { pitch: v.pitch, seen: Math.max(0.2, now * 2) }; for (const pitch of [-0.5, -0.9, -1.3]) { const seen = eyes(pitch); if (seen > best.seen) best = { pitch, seen }; } return best.pitch;
}
