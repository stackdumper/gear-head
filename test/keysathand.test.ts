import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { Hint } from '../src/controls.ts';
import { atHand, together } from '../src/controls.ts';

const names = (l: Hint[], most?: number) => atHand(l, most).map(o => o.keys.join('+'));

test('what every machine has, and the gears beside the speed, are left out', () => {
  assert.deepEqual(names([['W S', 'drive'], ['A D', 'steer'], ['Q E', 'gear 1 of 4'], ['L', 'strain'], ['⌫', 'set upright']]), ['W S', 'A D']);
  assert.deepEqual(names([['Q E', 'take over (Auto, 1 of 5)'], ['C', 'magnet']]), ['C']);
});
test('Q and E stay when they do something else than change gear', () => assert.deepEqual(names([['R F', 'up, down'], ['Q E', 'sideways']]), ['R F', 'Q E']));
test('never more than there is room for, and what drives, fires or lifts stays', () => {
  const all: Hint[] = [['W S', 'drive'], ['A D', 'steer'], ['Shift', 'handbrake'], ['R F', 'lift'], ['T G', 'swing'], ['Enter', 'fire'], ['C', 'magnet'], ['Tab', 'free the mouse'], ['K', 'to The Crack'], ['5', 'view'], ['6', 'settings']];
  assert.equal(atHand(all).length, 6); assert.deepEqual(names(all), ['W S', 'A D', 'R F', 'T G', 'Enter', 'C']);
});
test('keys that do the same count once, and nothing is lost when there is room', () => {
  const two: Hint[] = [['R F', 'throttle up, down'], ['T G', 'throttle up, down'], ['V', 'parachute']]; assert.deepEqual(names(two), ['R F+T G', 'V']); assert.deepEqual(atHand(two), together(two));
});
test('a machine that can do nothing shows nothing', () => assert.deepEqual(atHand([['L', 'strain'], ['⌫', 'set upright']]), []));
