import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, readdirSync, renameSync, rmSync, rmdirSync, statSync, writeFileSync } from 'node:fs';
import { deserialize, serialize } from 'node:v8';
import { numberOf, shelf, styleOf } from '../src/land.ts';
import { lanes } from '../src/lanes.ts';
import type { Lanes } from '../src/lanes.ts';
import { plan } from '../src/plan.ts';
import type { Plan } from '../src/plan.ts';
import { notes } from '../src/ridge.ts';
import type { Site } from '../src/ridge.ts';
import { STYLES } from '../src/styles.ts';
import { terrain } from '../src/terrain.ts';
import { weave } from '../src/weave.ts';

/**
 * The plan of a world takes about a second, and so does finding a place for its ridge; most test files need some of the same few dozen worlds. So each is made once and kept in `.cache`, for every process and for the next run.
 * They are kept by what the files say that make them: whoever changes one of those gets new ones. `test/run.mjs` loads this before each test file; without it everything works the same, only slower.
 * What is checked about the making itself is checked on fresh ones: see `fresh`.
 */
const root = new URL('../', import.meta.url), home = new URL('.cache/worlds/', root);
/** A folder of its own for everything that follows from these sources and what they bring along. */
function folder(kind: string, ...from: string[]) {
  const seen = new Set<string>(), hash = createHash('sha1').update(kind), read = (url: URL) => { if (seen.has(url.href)) return; seen.add(url.href); const text = readFileSync(url, 'utf8'); hash.update(text); for (const m of text.matchAll(/^(?:import|export) (?!type\b)[^'"]*?from '(\.[^']+)'/gm)) read(new URL(m[1], url)); };
  for (const f of from) read(new URL(`src/${f}.ts`, root)); const url = new URL(`${kind}-${hash.digest('hex').slice(0, 12)}/`, home); mkdirSync(url, { recursive: true }); return url;
}
const plans = folder('plans', 'plan', 'lanes', 'terrain'), ridges = folder('ridges', 'ridge');
// Those of older versions go when nobody has added to them for a day.
for (const d of readdirSync(home)) try { const url = new URL(`${d}/`, home); if (url.href !== plans.href && url.href !== ridges.href && Date.now() - statSync(url).mtimeMs > 864e5) rmSync(url, { recursive: true }); } catch { /* somebody else was quicker */ }
/** Written beside it first, so that nobody ever reads half of it. */
const save = (file: URL, what: Uint8Array | string) => { try { const own = new URL(`${file.href}.${process.pid}`); writeFileSync(own, what); renameSync(own, file); } catch { /* no room, or not allowed: then it is made again next time */ } };

type Made = { plan: Plan; lanes: Lanes }; const nap = new Int32Array(new SharedArrayBuffer(4));
const make = (n: number, style: number): Made => { const p = plan(n, STYLES[style]); return { plan: p, lanes: lanes(terrain(p)) }; };
const load = (file: URL, n: number, style: number): Made | null => { try { const o = deserialize(readFileSync(file)), st = STYLES[style]; return { plan: { ...o.plan, style: st, weave: weave(Math.imul(n, 64) + st.salt) }, lanes: o.lanes }; } catch { return null; } };
const get = (n: number, style: number) => {
  const file = new URL(`${n}-${style}`, plans), busy = new URL(`${n}-${style}.busy/`, plans); let old = load(file, n, style); if (old) return old;
  // Whoever comes first makes it; the others wait for it, but not for ever.
  let mine = false; try { mkdirSync(busy); mine = true; } catch { for (let t = 0; t < 400 && !old; t++) { Atomics.wait(nap, 0, 0, 25); old = load(file, n, style); } if (old) return old; }
  const made = make(n, style), { weave: _, style: __, to: ___, drain: ____, rain: _____, level: ______, river: _______, ...rest } = made.plan; // the last five only serve to make the others
  save(file, serialize({ plan: rest, lanes: made.lanes })); if (mine) try { rmdirSync(busy); } catch { /* gone already */ } return made;
};
const keep = (find: () => Site | null) => { const file = new URL(`${numberOf()}-${styleOf()}.json`, ridges); try { return JSON.parse(readFileSync(file, 'utf8')) as Site | null; } catch { /* not there yet */ } const s = find(); save(file, JSON.stringify(s)); return s; };
shelf.get = get; notes.keep = keep;
/** Runs this with plans and ridges that are really worked out, as the game does it. */
export function fresh<T>(what: () => T): T { shelf.get = notes.keep = null; try { return what(); } finally { shelf.get = get; notes.keep = keep; } }
