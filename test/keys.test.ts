import test from 'node:test';
import assert from 'node:assert/strict';
import { Keys } from '../src/keys.ts';
const at = (key: string, code: string) => ({ key, code });

test('letters work on every layout, and moved letters stay where they are printed', () => {
  assert.equal(new Keys().name(at('ч', 'KeyX')), 'x'); assert.equal(new Keys().name(at('Ч', 'KeyX')), 'x'); assert.equal(new Keys().name(at('X', 'KeyX')), 'x');
  assert.equal(new Keys().name(at('a', 'KeyQ')), 'a'); assert.equal(new Keys().name(at('q', 'KeyX')), 'q'); assert.equal(new Keys().name(at('لا', 'KeyB')), 'b'); assert.equal(new Keys().name(at('Process', 'KeyX')), 'x');
  const dvorak = new Keys(); dvorak.name(at('o', 'KeyS')); assert.equal(dvorak.name(at("'", 'KeyQ')), "'");
  const hebrew = new Keys(); assert.equal(hebrew.name(at('/', 'KeyQ')), 'q'); hebrew.name(at('ש', 'KeyA')); assert.equal(hebrew.name(at("'", 'KeyW')), 'w');
  for (const [k, c] of [[' ', 'Space'], ['Shift', 'ShiftLeft'], ['Backspace', 'Backspace'], ['3', 'Digit3'], ['ArrowUp', 'ArrowUp']]) assert.equal(new Keys().name(at(k, c)), k.toLowerCase());
});
test('no key stays down when the layout or a modifier changes while it is held', () => {
  const k = new Keys(); k.press(at('w', 'KeyW')); assert.ok(k.has('w')); k.release(at('ц', 'KeyW')); assert.ok(!k.has('w'));
  k.press(at('W', 'KeyW')); k.release(at('w', 'KeyW')); assert.ok(!k.has('w')); k.press(at('w', 'KeyW')); k.release(at('Meta', 'MetaLeft')); assert.ok(!k.has('w'));
  k.press(at('Shift', 'ShiftLeft')); k.press(at('Shift', 'ShiftRight')); k.release(at('Shift', 'ShiftLeft')); assert.ok(k.has('shift'));
});
