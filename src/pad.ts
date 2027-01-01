/** A game controller, read once a frame. Buttons fire once per press. */
export interface PadState { drive: number; steer: number; lift: number; a: number; b: number; brake: boolean; look: [number, number]; /** both sticks as they are, left and then right, for flying by hand */ raw?: [number, number, number, number]; pressed: Set<PadButton> }
export type PadButton = 'magnet' | 'upright' | 'errand' | 'down' | 'up' | 'go' | 'clutch';
const BUTTONS: [number, PadButton][] = [[0, 'magnet'], [2, 'upright'], [3, 'errand'], [4, 'down'], [5, 'up'], [9, 'go'], [10, 'clutch'], [11, 'clutch']];
const dead = (v = 0) => (Math.abs(v) < 0.14 ? 0 : (v - Math.sign(v) * 0.14) / 0.86);
let before = new Set<number>();

export function readPad(pads: (Pick<Gamepad, 'mapping' | 'axes' | 'buttons'> | null)[]): PadState | null {
  const p = pads.find(q => q && q.mapping === 'standard'); if (!p) { before.clear(); return null; }
  const v = (i: number) => p.buttons[i]?.value ?? 0, now = new Set(BUTTONS.filter(([i]) => p.buttons[i]?.pressed).map(([i]) => i)), pressed = new Set(BUTTONS.filter(([i]) => now.has(i) && !before.has(i)).map(([, n]) => n)); before = now;
  return { drive: v(7) - v(6), steer: -dead(p.axes[0]) + 0, lift: dead(p.axes[1]), a: v(12) - v(13), b: v(15) - v(14), brake: v(1) > 0.5, look: [dead(p.axes[2]), dead(p.axes[3])], raw: [0, 1, 2, 3].map(i => p.axes[i] ?? 0) as [number, number, number, number], pressed };
}
