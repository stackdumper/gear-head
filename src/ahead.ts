import { lanes, laying } from './lanes.ts';
import type { Lanes } from './lanes.ts';
import { beyond, bring } from './landmaps.ts';
import type { Level, Strip } from './landmaps.ts';
import { planning } from './plan.ts';
import type { Plan } from './plan.ts';
import { ridgeIs } from './ridge.ts';
import type { Site } from './ridge.ts';
import { STYLES } from './styles.ts';
import { terrain } from './terrain.ts';
import { weave } from './weave.ts';

/**
 * The plan of a world takes some tenths of a second. planner.ts works it out on a thread of its own, while the game gets everything else ready and the loading screen keeps moving.
 * Where there are no such threads it is done here, a few milliseconds at a time.
 */
export interface Made { plan: Plan; lanes: Lanes }
/** What travels from one thread to the other: a plan without what cannot be copied. Both parts that are missing follow from the number and the style. */
export type Sent = { plan: Omit<Plan, 'weave' | 'style'>; lanes: Lanes };
export function whole(s: Sent, n: number, style: number): Made { const st = STYLES[style]; return { plan: { ...s.plan, style: st, weave: weave(Math.imul(n, 64) + st.salt) }, lanes: s.lanes }; }
export function parcel(n: number, style: number): Sent { const g = planning(n, STYLES[style]); for (;;) { const s = g.next(); if (s.done) { const { weave: _, style: __, ...plan } = s.value; return { plan, lanes: lanes(terrain(s.value)) }; } } }

let ridge: { id: number; site: Site | null } | null = null, others: Worker[] = [], drawn: Promise<unknown> = Promise.resolve();
/** The land of this number and style, ready for `setWorld`. */
export async function ahead(n: number, style: number): Promise<Made> {
  for (const w of others) w.terminate(); others = []; beyond.ask = null; beyond.got = [];
  try {
    const [a, ...more] = others = [0, 1, 2].map(part => new Worker(new URL('./planner.ts', import.meta.url), { type: 'module', name: `${n},${style},${part}` })), mine = others;
    // Each says nothing when it is through; the first then stays for what landview.ts asks. One that fails leaves its maps to landview.ts.
    type Word = Sent | { id: number; l: number; level: Level } | { id: number; ridge: Site | null } | Strip | null; const through = (w: Worker, plan: (s: Sent) => void, no: (e: unknown) => void) => new Promise<void>(end => { const stop = () => { if (w === a && beyond.ask) beyond.ask = null; w.terminate(); end(); }; w.onerror = e => { no(e); stop(); }; w.onmessage = e => { const m = e.data as Word; if (!m) { if (w === a && mine === others) { beyond.ask = s => w.postMessage(s); end(); } else stop(); } else if ('boxes' in m) { if (mine === others) beyond.got.push(m); } else if ('level' in m) { if (mine === others) bring(m.id, m.l, m.level); } else if ('ridge' in m) ridge = { id: m.id, site: m.ridge }; else plan(m); }; });
    return whole(await new Promise<Sent>((yes, no) => { drawn = Promise.all([through(a, s => { for (const w of more) w.postMessage(s); yes(s); }, no), ...more.map(w => through(w, () => {}, () => {}))]); }), n, style);
  } catch { for (const w of others) w.terminate(); others = []; drawn = Promise.resolve(); return slowly(n, style); }
}
/** When the land round home can be drawn at once. To be called when the world is set; whoever does not wait for it gets it all the same, only later. */
export const maps = async () => { await drawn; if (ridge) ridgeIs(ridge.id, ridge.site); };
async function slowly(n: number, style: number): Promise<Made> {
  let t = performance.now(); const pause = async () => { if (performance.now() - t < 12) return; await new Promise(r => setTimeout(r)); t = performance.now(); }, run = async <T>(g: Generator<string, T>) => { for (;;) { const s = g.next(); if (s.done) return s.value; await pause(); } };
  const plan = await run(planning(n, STYLES[style])); return { plan, lanes: await run(laying(terrain(plan))) };
}
