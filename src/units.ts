/** One stud is half a metre and one unit of mass 25 kg, so a unit of turning force is 6.25 N m. Everything the player reads goes through here. */
export const NM = 6.25, HP = 6.25 / 745.7, KG = 25, RPM = 60 / (2 * Math.PI);
const thousands = (n: number) => Math.round(n).toLocaleString('en-US');
/** Rounded so that the last digits do not flicker. */
const calm = (n: number) => { const k = n >= 10000 ? 100 : n >= 1000 ? 10 : 1; return Math.round(n / k) * k; };
export const rpm = (w: number) => `${thousands(calm(Math.abs(w) * RPM))} RPM`;
export const torque = (t: number) => `${thousands(calm(Math.abs(t) * NM))} N m`;
export const power = (p: number) => { const x = Math.abs(p) * HP; return `${x < 9.95 ? x.toFixed(1) : thousands(x)} hp`; };
export const weight = (m: number) => `${thousands(m * KG)} kg`;
/** A push in a straight line: a unit of it is 12.5 newtons. */
export const push = (f: number) => `${thousands(calm(f * 12.5))} N`;
/** Driving speed. To show km/h instead, set `each` to 1.8 and `name` to km/h: nothing else needs to change. */
export const SPEED = { each: 1, name: 'studs/s' };
