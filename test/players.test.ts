import test from 'node:test';
import assert from 'node:assert/strict';
import { Build } from '../src/build.ts';
import { compile } from '../src/drivetrain.ts';
import { PLAYERS } from '../src/players.ts';

test('machines built by players open whole, keep their name and have nothing to complain about', () => {
  for (const { name, json } of PLAYERS) { const b = new Build(); b.load(json()); assert.equal(b.name, name); assert.equal(b.parts.length, JSON.parse(json()).parts.length); assert.deepEqual(compile(b.parts).notes, []); }
});
