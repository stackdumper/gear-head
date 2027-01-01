// Runs the tests, several files at once. See "Tests" in the README.
//   node test/run.mjs                     all of them
//   node test/run.mjs --quick             those that are over soon, from every file
//   node test/run.mjs --changed [files]   all tests that can notice a change in these files, or in what git says has changed
//   node test/run.mjs track gun           all tests in files whose names have one of these in them
//   --shard=2/4  only the second of four parts   --jobs=8  how many files at once   --times  write down how long each test took   --all  name every test, not only what fails
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { availableParallelism } from 'node:os';
import { dirname, join, relative, resolve } from 'node:path';
import { run } from 'node:test';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url)), here = f => join(root, f), args = process.argv.slice(2), has = n => args.includes(`--${n}`), value = n => args.find(a => a.startsWith(`--${n}=`))?.split('=')[1], words = args.filter(a => !a.startsWith('--'));
const TIMES = here('test/times.json'), every = readdirSync(here('test')).filter(f => f.endsWith('.test.ts')).sort();
/** How long each file took, and of each the tests that took more than one part in `SLOW` of the whole, in seconds: how the work is shared out, and what the quick run leaves out, but for those named in `keep`. Only for speed; a test that is not in there is simply run. Write it anew with --times after adding long tests. */
const times = existsSync(TIMES) ? JSON.parse(readFileSync(TIMES, 'utf8')) : { files: {}, slow: {} }, SLOW = 5000, weight = f => times.files[f] ?? 5;

/** Everything that a file brings along, by its imports. */
const links = new Map(), brings = (f, seen = new Set()) => {
  if (seen.has(f)) return seen; seen.add(f); if (!links.has(f)) links.set(f, [...readFileSync(f, 'utf8').matchAll(/(?:from|import|import\()\s*'(\.[^']+)'/g)].map(m => resolve(dirname(f), m[1])).filter(existsSync)); for (const g of links.get(f)) brings(g, seen); return seen;
};
const git = (...a) => spawnSync('git', a, { cwd: root, encoding: 'utf8' }).stdout?.split('\n').filter(Boolean) ?? [];

let files = every; const quick = has('quick');
if (has('changed')) {
  const list = (words.length ? words.map(w => relative(root, resolve(w))) : [...git('diff', '--name-only', '--relative', 'HEAD'), ...git('ls-files', '--others', '--exclude-standard')]).filter(f => /^(src|test)\/.*\.(ts|json|mjs)$/.test(f) && f !== 'test/times.json'), changed = new Set(list.map(here));
  const data = list.some(f => !f.endsWith('.ts')); // what is not imported may be read by any of them
  files = every.filter(f => data || [...brings(here(`test/${f}`))].some(g => changed.has(g))); console.log(list.length ? `${list.length} files changed, and ${files.length} of ${every.length} test files can tell` : 'Nothing has changed.');
} else if (words.length) files = every.filter(f => words.some(w => f.includes(w)));

if (!files.length) process.exit(words.length ? (console.error('No such tests.'), 1) : 0);

/** What one process does: a file, or some tests of a long one. */
const jobs = Math.max(1, +(value('jobs') ?? availableParallelism())), keep = new Set(times.keep), exact = n => new RegExp(`^${n.replace(/[.*+?^${}()|[\]\\/]/g, '\\$&')}$`), least = () => { let k = 0; for (let i = 1; i < sums.length; i++) if (sums[i] < sums[k]) k = i; return k; }; let sums = [];
const [part, parts] = (value('shard') ?? '1/1').split('/').map(Number);
/** From how many seconds on a file is shared out. Every part of --shard has to come to the same answer, whatever computer it runs on, or a test might be left to another one that does not have it either. */
const LONG = Math.max(8, files.reduce((s, f) => s + weight(f), 0) / (parts > 1 ? parts * 4 : jobs) / 3), left = f => Object.keys(times.slow[f] ?? {}).filter(n => quick && !keep.has(n));
let work = files.flatMap(f => {
  const skip = left(f), slow = Object.entries(times.slow[f] ?? {}).filter(([n]) => !skip.includes(n)).sort((a, b) => b[1] - a[1]), all = Math.max(0.5, weight(f) - skip.reduce((s, n) => s + times.slow[f][n], 0)), many = Math.min(slow.length + 1, Math.ceil(all / LONG)); if (many < 2) return [{ f, skip, all }];
  sums = Array(many).fill(0); sums[0] = all - slow.reduce((s, [, t]) => s + t, 0); const lots = sums.map(() => []); for (const [n, t] of slow) { const k = least(); lots[k].push(n); sums[k] += t; }
  return lots.map((l, k) => (k ? { f, only: l, all: sums[k] } : { f, skip: [...skip, ...lots.slice(1).flat()], all: sums[0] })); // the first does everything that is not known to be in another
}).sort((a, b) => b.all - a.all);
if (parts > 1) { sums = Array(parts).fill(0); work = work.filter(w => { const k = least(); sums[k] += w.all + 0.7; return k === part - 1; }); }

process.env.NODE_OPTIONS = ['./strip.mjs', './shelf.ts'].reduce((s, f) => `${s} --import=${new URL(f, import.meta.url).href}`, process.env.NODE_OPTIONS ?? '');
process.setMaxListeners(0); const began = performance.now(), took = new Map(), failed = []; let passed = 0;
const note = d => { const f = relative(here('test'), d.file); (took.get(f) ?? took.set(f, new Map()).get(f)).set(d.name, d.details.duration_ms / 1000); }, whole = d => d.file === undefined || resolve(d.name) === d.file;
const one = w => new Promise(end => run({ files: [here(`test/${w.f}`)], concurrency: 1, ...(w.only ? { testNamePatterns: w.only.map(exact) } : w.skip.length ? { testSkipPatterns: w.skip.map(exact) } : {}) })
  .on('test:pass', d => { if (d.details.type === 'suite' || whole(d) || d.skip !== undefined) return; passed++; note(d); if (has('all')) console.log(`ok ${(d.details.duration_ms / 1000).toFixed(1).padStart(6)} s  ${d.name}`); })
  .on('test:fail', d => { if (d.details.error?.failureType === 'subtestsFailed') return; failed.push(d.name); if (!whole(d)) note(d); const e = d.details.error, why = e?.cause ?? e; console.log(`\nFAILED  ${d.name}\n        test/${w.f}${d.line ? `:${d.line}` : ''}\n        ${String(why?.stack ?? why).split('\n').slice(0, 12).join('\n        ')}`); })
  .on('test:stderr', d => process.stderr.write(d.message)).on('error', e => { failed.push(w.f); console.log(`\nFAILED  ${w.f}: ${e}`); end(); }).on('data', () => {}).on('end', end));
const queue = [...work]; await Promise.all(Array.from({ length: jobs }, async () => { for (let w; (w = queue.shift());) await one(w); }));

if (has('times')) {
  const out = { files: {}, slow: {}, keep: [...keep] }, sum = l => l.reduce((s, [, t]) => s + t, 0), all = sum([...took.values()].flatMap(l => [...l])), round = t => +t.toFixed(1);
  for (const f of [...took.keys()].sort()) { const l = [...took.get(f)], s = l.filter(([, t]) => t > all / SLOW); out.files[f] = round(sum(l)); if (s.length) out.slow[f] = Object.fromEntries(s.map(([n, t]) => [n, round(t)])); } writeFileSync(TIMES, `${JSON.stringify(out, null, 1)}\n`);
}
if (failed.length) console.log(`\n${failed.map(n => `FAILED  ${n}`).join('\n')}`);
const out = quick ? files.flatMap(left).length : 0; console.log(`${passed} passed, ${failed.length} failed${out ? `, ${out} longer ones left out` : ''}, ${((performance.now() - began) / 1000).toFixed(0)} s`); process.exitCode = failed.length || !passed ? 1 : 0;
