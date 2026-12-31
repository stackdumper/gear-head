import type { V3 } from './math.ts';
import { ROTS, apply, cross, dot, eq, key, mul } from './math.ts';
import type { PartSpec } from './build.ts';
import { cells, defOf, quarter } from './build.ts';
import type { PartDef } from './parts.ts';
import { form } from './body.ts';
import { orientations, signature } from './parts.ts';

/**
 * Turning things the way the player sees them: spin them round like a turntable, tip them towards you, roll them over to the
 * right. Every one of them has a way back. A turn that would change nothing is never offered.
 */
export type Turn = 'spin' | 'tip' | 'roll';
export const TURNS: { turn: Turn; key: string; name: string; there: string; back: string }[] = [
  { turn: 'spin', key: 'R', name: 'Spin', there: 'Spin it round', back: 'Spin it back' },
  { turn: 'tip', key: 'T', name: 'Tip', there: 'Tip it towards you', back: 'Tip it away from you' },
  { turn: 'roll', key: 'V', name: 'Roll', there: 'Roll it to the right', back: 'Roll it to the left' },
];
export const turnOfKey = (k: string): Turn | null => TURNS.find(t => t.key.toLowerCase() === k)?.turn ?? null;

/** The sides of the bench nearest to the viewer and to their right hand, for a camera that has gone round by `yaw`. */
export function sides(yaw: number): { near: V3; right: V3 } {
  const c = Math.cos(yaw), s = Math.sin(yaw), near: V3 = Math.abs(c) > Math.abs(s) ? [Math.sign(c), 0, 0] : [0, 0, Math.sign(s)]; return { near, right: [near[2] + 0, 0, -near[0] + 0] };
}
/** What to turn about, a quarter at a time and anticlockwise when seen from its end. */
export function pinFor(turn: Turn, yaw: number, back = false): V3 {
  const { near, right } = sides(yaw), up: V3 = [0, 1, 0], a = turn === 'spin' ? up : cross(up, turn === 'tip' ? near : right); return mul(a, back ? -1 : 1).map(v => v + 0) as V3;
}
export const turned = (rot: number, q: number): number => { const R = quarter(q), [x, y] = [0, 1].map(i => apply(R, ROTS[rot][i])); return ROTS.findIndex(r => eq(r[0], x) && eq(r[1], y)); };

/** A motor lying down looks and works the same whichever way up it is. */
const round = (def: PartDef) => !!def.engine && def.cells.every(c => !c[1] && !c[2]);
const alike = (def: PartDef, a: number, b: number) => a === b || signature(def, a) === signature(def, b) || round(def) && eq(ROTS[a][0], ROTS[b][0]);
/** This way round, if the part can stand like that at all. */
export function stand(def: PartDef, rot: number): number | null { const own = orientations(def).find(r => alike(def, r, rot)); return own === undefined ? null : round(def) ? own : rot; }
export const looksSame = (a: PartSpec, b: PartSpec) => { if (a.id === b.id && defOf(a).shape) return form(a) === form(b); if (a.id !== b.id || !alike(defOf(a), a.rot, b.rot)) return false; const has = new Set(cells(a).map(key)); return cells(b).every(c => has.has(key(c))); };

/** The first turn about this axis that makes a difference, going on to a half turn when a quarter does not. `put` says where the part ends up. */
export function turnOnce(now: PartSpec, about: V3, put: (rot: number, q: number) => PartSpec): { rot: number; q: number; part: PartSpec } | { why: string } {
  const def = defOf(now); let lies = false, held = false;
  for (let k = 1; k < 4; k++) {
    const q = quarterTurns(about, k), rot = stand(def, turned(now.rot, q)); if (rot === null) { lies = true; continue; }
    const part = put(rot, q); if (!looksSame(part, now)) return { rot, q, part }; if (!alike(def, rot, now.rot)) held = true;
  }
  return { why: lies ? `${article(def)} only stands upright. ${TURNS[0].key} spins it round` : held ? 'What it is on decides which way it lies here' : `${article(def)} looks the same turned that way` };
}
const article = (def: PartDef) => (def.id === 'seat' ? 'The driver' : `The ${/^[A-Z]-|^[A-Z0-9]{2}/.test(def.name) ? def.name : def.name.toLowerCase()}`);
/** The number of the motion that turns `k` quarters about this axis. */
export function quarterTurns(about: V3, k = 1): number {
  const go = (v: V3) => { let o = v; for (let i = 0; i < ((k % 4) + 4) % 4; i++) { const a = mul(about, dot(about, o)), c = cross(about, o); o = [a[0] + c[0] + 0, a[1] + c[1] + 0, a[2] + c[2] + 0]; } return o; };
  const x = go([1, 0, 0]), y = go([0, 1, 0]); for (let q = 0; q < 24; q++) { const R = quarter(q); if (eq(R[0], x) && eq(R[1], y)) return q; } return 0;
}
/** Can all of these be turned like this? Drivers, lamps, balloons and steering hubs stay upright. */
export function staysUp(parts: PartSpec[], q: number): string | null {
  const no = q > 3 && parts.find(p => !p.to && stand(defOf(p), turned(p.rot, q)) === null); return no ? `${article(defOf(no))} only stands upright` : null;
}
