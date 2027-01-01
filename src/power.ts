import type { Part } from './build.ts';
import { defOf } from './build.ts';
import { clamp } from './math.ts';
import { stifled } from './cooling.ts';
import { HP, KG, NM } from './units.ts';

/**
 * What an engine gives. Set to Full it revs right out and gives all it has, whatever it turns. Set to Steady it runs at a slow,
 * even speed, for cranes, winches and mills. The player chooses, and the engine's card shows the figures of what was chosen.
 */
export interface Power { torque: number; speed: number; /** part of its speed range, at the top, over which the pull fades to nothing */ fade: number; /** part of its pull that it has from a standstill */ low: number }
const ROAD: Record<string, Power> = {
  emotor: { torque: 180, speed: 70, fade: 0.5, low: 1 }, // everything at once, and no more after half speed
  bigmotor: { torque: 650, speed: 62, fade: 0.6, low: 1 },
  hubmotor: { torque: 150, speed: 48, fade: 0.6, low: 1 },
  fastmotor: { torque: 570, speed: 126, fade: 0.6, low: 1 }, // still pulls at the speed where a V12 is done
  twinmotor: { torque: 3300, speed: 48, fade: 0.6, low: 1 },
  racemotor: { torque: 300, speed: 190, fade: 0.6, low: 1 }, // little pull, and no end to its revs
  single: { torque: 24, speed: 85, fade: 0.2, low: 0.55 }, // small ones have to rev
  petrol: { torque: 205, speed: 75, fade: 0.2, low: 0.8 },
  four: { torque: 320, speed: 78, fade: 0.22, low: 0.7 },
  v8: { torque: 620, speed: 80, fade: 0.25, low: 0.8 }, // big ones pull from low down
  v12: { torque: 1340, speed: 88, fade: 0.2, low: 0.5 }, // and this one waits for its turbos
  steam: { torque: 1100, speed: 16, fade: 1, low: 1 }, // pulls hardest standing still
};
export interface Rated { part: Part; /** set to Full? */ road: boolean }
export function rated(e: Rated): Power {
  const s = defOf(e.part).engine!; if (s.fan && stifled.has(e.part)) { const p = e.road ? ROAD[e.part.id] : s; return { torque: p.torque * s.fan, speed: p.speed, fade: e.road ? ROAD[e.part.id].fade : 1, low: 1 }; } return (e.road && ROAD[e.part.id]) || { torque: s.torque, speed: s.speed, fade: s.reversible ? 1 : 0.35, low: 1 };
}
/** The most it can push at this speed: engines that burn something have to rev before they pull. */
export const reach = (p: Power, w: number) => p.torque * (p.low + (1 - p.low) * clamp(w / (p.speed * 0.45), 0, 1));
/** What it pushes with flat out at this speed. */
export const pull = (e: Rated, w: number) => { const p = rated(e); return Math.max(0, Math.min(reach(p, w), (p.torque / (p.speed * p.fade)) * (p.speed - w))); };

/** The most power it can give in the job it has. */
export function strongest(e: Rated) { const p = rated(e); let most = 0; for (let k = 1; k <= 40; k++) { const w = (p.speed * k) / 40; most = Math.max(most, pull(e, w) * w); } return most; }

/** The furthest it helps to turn the wheels at this speed, in radians: the bend the tyres can just hold with this wheelbase, and a little more to make them bite. Beyond it they would only slide. */
export const steerLimit = (v: number, wheelbase: number, grip: number) => Math.atan((wheelbase * grip) / Math.max(v * v, 1)) + clamp(1.7 / v, 0.03, 0.16);
/** Fast wheels are also harder to swing round. */
export const steerPace = (v: number) => 1 / (1 + v * 0.02);

export interface Figures { hp: number; nm: number; rpm: number; kg: number }
export function figures(id: string, full = true): Figures {
  const e: Rated = { part: { id } as Part, road: full }, p = rated(e); let hp = 0, nm = 0;
  for (let w = 0; w <= p.speed; w += p.speed / 100) { const t = pull(e, w); nm = Math.max(nm, t * NM); hp = Math.max(hp, t * w * HP); }
  const near = (x: number, n: number) => Math.round(x / n) * n; return { hp: Math.round(hp), nm: near(nm, 10), rpm: near((p.speed * 60) / (2 * Math.PI), 10), kg: Math.round(defOf({ id }).mass * KG) };
}
/** Torque and power over the whole range of speeds, each as a part of its own most. */
export function curves(id: string, full = true, steps = 40): { torque: number[]; power: number[] } {
  const e: Rated = { part: { id } as Part, road: full }, top = rated(e).speed, t = Array.from({ length: steps + 1 }, (_, i) => pull(e, (top * i) / steps)), p = t.map((x, i) => x * i), a = Math.max(...t), b = Math.max(...p);
  return { torque: t.map(x => x / a), power: p.map(x => x / b) };
}
