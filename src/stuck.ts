import type { Channel } from './build.ts';
import { defOf, midOf } from './build.ts';
import { KEY_NAMES } from './controls.ts';
import { LOW } from './gearbox.ts';
import type { Sim } from './sim.ts';

/** One wheel or track as the driver should know it. `x` runs forwards and `z` to the right, in studs on the machine. */
export interface Foot { x: number; z: number; long: number; wide: number; track: boolean; /** how deep it is in, and as a part of its size */ deep: number; full: number; spins: boolean; hangs: boolean; carries: boolean }
/** What each wheel and track is doing on soft ground. */
export function feetOf(sim: Sim): Foot[] {
  const f = sim.forward(), out: Foot[] = [], put = (p: [number, number, number], q: Omit<Foot, 'x' | 'z'>) => out.push({ x: p[0] * f[0] + p[2] * f[2], z: p[2] * f[0] - p[0] * f[2], ...q }), rests = sim.bodies.map((_, i) => sim.m!.bodies[i]);
  for (const w of sim.wheels) { if (w.track) continue; const s = sim.mire.state.get(w.part.uid), home = midOf(w.part), deep = w.grounded && s ? s.z : 0; if (!rests[w.body]) continue; put([home[0], home[1], home[2]], { long: w.r * 2, wide: defOf(w.part).wheel!.w, track: false, deep, full: Math.min(1, deep / w.r), spins: w.grounded && w.slip > 2.5, hangs: !w.grounded || w.press < 6, carries: true }); }
  for (const t of sim.treads.list) { const at = t.track.on.map(p => p.pos), xs = at.map(p => p[0] * f[0] + p[2] * f[2]), z = at.reduce((s, p) => s + p[2] * f[0] - p[0] * f[2], 0) / at.length, a = Math.min(...xs), b = Math.max(...xs); out.push({ x: (a + b) / 2, z, long: b - a + 2 * t.r, wide: 1.6, track: true, deep: t.sunk, full: Math.min(1, t.sunk / 1.5), spins: t.load > 5 && t.slip > 2.5, hangs: t.load < 6, carries: true }); }
  return out;
}
const where = (f: Foot, all: Foot[]) => { const xs = all.map(q => q.x), mid = (Math.min(...xs) + Math.max(...xs)) / 2, lone = Math.max(...xs) - Math.min(...xs) < 1; return `${lone ? '' : f.x > mid + 0.5 ? 'front ' : f.x < mid - 0.5 ? 'rear ' : 'middle '}${f.z > 0.5 ? 'right ' : f.z < -0.5 ? 'left ' : ''}${f.track ? 'track' : 'wheel'}`; };

/** Why it is hard going, and what would help: one plain line, or nothing on firm ground. `gas` is how far the pedal is down, `speed` how fast the machine goes. */
export function mudSays(sim: Sim, feet: Foot[], gas: number, speed: number): { text: string; bad: boolean } | null {
  const deep = Math.max(0, ...feet.map(f => f.deep)), lying = sim.mire.lying; if (deep < 0.12 && lying < 10) return null;
  const parts = sim.m!.parts, spun = feet.filter(f => f.spins), still = feet.filter(f => !f.spins && !f.hangs), open = parts.filter(p => defOf(p).lock && !sim.locks(p)), low = parts.filter(p => defOf(p).box?.by === 'low' && sim.drive!.gears.get(p.uid) !== LOW), slow = speed < 1.2, sand = [...sim.mire.state.values()].some(s => s.sand && s.z > 0.1), stuff = sand ? 'sand' : 'mud', key = (k: Channel) => KEY_NAMES[k];
  if (slow && gas && sim.works.free.length) return { text: sim.works.hooked.length ? 'The rope is on. Wind it in to pull yourself out' : 'Stuck? Turn the winch towards a tree or a rock, and U hooks the rope on', bad: true };
  if (slow && lying > 60 && gas) return { text: `The frame lies on the ${stuff}. Try backwards. Bigger wheels carry it higher`, bad: true };
  if (gas && spun.length && still.length && slow) { const one = spun.length === 1 ? `The ${where(spun[0], feet)} spins and takes all the drive` : `${spun.length} wheels spin and the others get nothing`; return { text: open.length ? `${one}. Lock the differentials with ${key(open[0].channel)}` : sim.wheels.length > 2 && !parts.some(p => defOf(p).lock) ? `${one}. A differential you can lock would help` : `${one}. Try backwards, then another line`, bad: true }; }
  if (gas && spun.length && slow) return { text: low.length ? `Spinning only digs deeper. Low range (${key(low[0].channel)}) turns the wheels gently` : `Spinning only digs deeper. Ease off, or back out the way you came`, bad: true };
  if (gas && slow && sim.engines.some(e => e.road && Math.abs(e.speed) < 2 && e.load > 0.8)) return { text: low.length ? `Too heavy going for this gear. ${key(low[0].channel)} is low range` : 'Too heavy going for this engine. A lower gear gives more pull', bad: true };
  if (slow && !gas) return { text: `Standing in ${stuff}, ${deep.toFixed(1)} studs deep`, bad: false };
  if (spun.length) return { text: `Wheels spin: ease off a little, or they dig themselves in`, bad: false };
  return { text: deep > 0.9 ? 'Deep. Keep it rolling, and do not stop here' : sand ? 'Loose sand. Keep it rolling' : 'Soft ground. Keep it rolling', bad: false };
}
