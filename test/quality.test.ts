import test from 'node:test';
import assert from 'node:assert/strict';
import { Quality } from '../src/quality.ts';

/** Plays 60 seconds on a computer whose frame time follows from the quality; returns every sharpness seen. */
function play(dpr: number, cost: (ratio: number, trimmed: boolean) => number) {
  const q = new Quality(() => dpr), seen = [dpr];
  for (let t = 0; t < 60;) { const gap = cost(q.share * dpr, q.trimmed); t += gap; if (q.frame(gap, false)) seen.push(q.share * dpr); }
  return { q, seen };
}
test('a good computer keeps everything', () => { const { q, seen } = play(2, () => 1 / 60); assert.deepEqual(seen, [2]); assert.equal(q.trimmed, false); });
test('a slow graphics card gets fewer pixels, going down only', () => {
  const { q, seen } = play(2, r => 0.004 + 0.011 * r * r); assert.ok(seen.every((r, i) => !i || r <= seen[i - 1] + 1e-9)); assert.ok(q.share * 2 >= 0.75 && 0.004 + 0.011 * (q.share * 2) ** 2 < 1 / 45);
});
test('a slow processor or screen does not cost sharpness', () => { for (const gap of [1 / 30, 0.05]) { const { q, seen } = play(2, () => gap); assert.equal(q.share, 1); assert.ok(seen.length <= 4); } });
test('a very slow computer ends at the floor and stays there', () => { const { q, seen } = play(1, r => 0.03 + 0.08 * r * r); assert.ok(q.trimmed); assert.ok(Math.abs(q.share - 0.75) < 0.01); assert.ok(seen.length <= 5); });
test('a pause or a hidden page is not slowness', () => { const q = new Quality(() => 2); for (let i = 0; i < 600; i++) assert.equal(q.frame(i % 2 ? 0.4 : 0.2, i % 2 === 0), false); });
