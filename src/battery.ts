import type { Part } from './build.ts';
import { cells, defOf, dirOf } from './build.ts';
import type { Machine } from './drivetrain.ts';
import type { V3 } from './math.ts';
import { add, axisOf, key } from './math.ts';
import type { Power, Rated } from './power.ts';
import { pull, rated, strongest } from './power.ts';
import { gridOf, given, shares } from './supply.ts';
import { HP } from './units.ts';

/**
 * Battery packs. A pack says how much power it can give, and nothing else: it never runs flat. All packs that hang together with
 * a motor feed it. When the motors ask for more than that, each gets the same part of what it asked for. Power is turning force
 * times speed, so pulling away costs next to nothing and only the top end is held back.
 */
export const drawsOn = (p: { id: string }) => !!defOf(p).engine?.packs;
export const givesPower = (p: { id: string }) => defOf(p).supply ?? 0;

/** Does this engine have anything to run on? */
export function alive(m: Machine, p: Part) { const g = drawsOn(p) ? gridOf(m) : null; return !g || given(g, g.groupOf(p)) > 0; }
/** Without the motors that have no pack to run on. */
export const powered = <T extends Rated>(m: Machine, engines: T[]): T[] => (gridOf(m) ? engines.filter(e => alive(m, e.part)) : engines);
/** The part of the power it asks for that each engine gets. */
function split(m: Machine, engines: Rated[], asks: number[]): number[] | null {
  const g = gridOf(m); if (!g) return null; const at = new Map(engines.map((e, i) => [e.part.uid, i])), got = shares(g, g.users.map(u => asks[at.get(u.part.uid) ?? -1] ?? 0)), out = engines.map(() => 1);
  g.users.forEach((u, k) => { const i = at.get(u.part.uid); if (i !== undefined) out[i] = got[k]; }); return out;
}

/** The power a motor would use at this speed if there were enough. */
export function wanted(e: Rated, w: number, pedal = 1) { const p = rated(e); return w > 0 ? Math.min(p.torque, Math.max(0, (p.torque / (p.speed * p.fade)) * (p.speed * pedal - w))) * w : 0; }
/**
 * What each engine can do right now, when that is less than its card says; null where the card holds. `speeds` are forwards, the way
 * it is asked to turn, and `pedal` says how far down that is. A motor that is held back gets the line that touches its share of the
 * power at this speed, so whoever solves with it sees the pull fade as it speeds up, and nothing starts to shake.
 */
export function feed(m: Machine, engines: Rated[], speeds: number[], pedal?: number[]): (Power | null)[] | null {
  if (!gridOf(m)) return null; const asks = engines.map((e, i) => (drawsOn(e.part) ? wanted(e, speeds[i], pedal?.[i] ?? 1) : 0)), got = split(m, engines, asks)!;
  return engines.map((e, i) => {
    if (!asks[i] || got[i] >= 1 || !got[i]) return null;
    const p = rated(e), w = speeds[i], t = (asks[i] / w) * got[i], slope = Math.max(t / w, (got[i] * p.torque) / (p.speed * p.fade)), top = (w + t / slope) / (pedal?.[i] ?? 1);
    return { torque: p.torque, speed: top, fade: p.torque / (slope * top), low: 1 };
  });
}
/** What each engine pushes with flat out at these speeds, packs and all. */
export function pulls(m: Machine, engines: Rated[], speeds: number[]): number[] {
  const got = split(m, engines, engines.map((e, i) => (drawsOn(e.part) ? wanted(e, speeds[i]) : 0))); return engines.map((e, i) => (alive(m, e.part) ? pull(e, speeds[i]) * (got?.[i] ?? 1) : 0));
}

export interface Budget { /** the most the motors could use, all flat out */ wants: number; /** what the packs give */ gives: number; motors: number; packs: number }
/** Power wanted against power there is, for the whole machine or for what hangs together with one part. Null when nothing needs packs. */
export function budget(m: Machine, engines: Rated[], of?: Part): Budget | null {
  const g = gridOf(m); if (!g) return null; const mine = (k: number) => !of || k === g.groupOf(of), users = g.users.filter(u => mine(u.group)), sources = g.sources.filter(s => mine(s.group));
  return { wants: engines.reduce((s, e) => s + (users.some(u => u.part.uid === e.part.uid) ? strongest(e) : 0), 0), gives: sources.reduce((s, x) => s + x.gives, 0), motors: users.length, packs: sources.length };
}
/** The most all engines together can give, with the packs there are. */
export function together(m: Machine, engines: Rated[]): number { const most = engines.map(strongest), got = split(m, engines, most.map((x, i) => (drawsOn(engines[i].part) ? x : 0))); return most.reduce((s, x, i) => s + x * (got?.[i] ?? 1), 0); }
/** Do the motors ask for clearly more than there is, at these speeds? */
export function short(m: Machine, engines: Rated[], speeds: number[]) { const b = budget(m, engines); return !!b && engines.reduce((s, e, i) => s + (drawsOn(e.part) ? wanted(e, speeds[i]) : 0), 0) > b.gives * 1.03; }

// ---- in words ------------------------------------------------------------------------------------------------
export const hp = (p: number) => `${Math.round(p * HP).toLocaleString('en-US')} hp`;
const PACK = () => givesPower({ id: 'battery' });
/** How many packs this much power takes. A hair short does not call for another one. */
export const packsFor = (power: number) => Math.max(1, Math.ceil(power / PACK() - 0.02));
/** For the tray: what one of these needs. */
export function needs(id: string): string { const most = strongest({ part: { id } as Part, road: true }), n = packsFor(most); return n > 1 ? `wants ${n} Battery packs` : `one Battery pack feeds ${Math.floor(PACK() / most + 0.02)}`; }

export function batteryNotes(m: Machine): Machine['notes'] {
  const c = gridOf(m), out: Machine['notes'] = [], packs = m.parts.filter(p => givesPower(p));
  if (!c) { if (packs.length && m.parts.some(p => p.id === 'emotor' || p.id === 'bigmotor')) out.push({ uid: packs[0].uid, text: 'Nothing here uses it. The E-motor and the Big E-motor have their own small battery; packs are for the Hub motor, the Fast E-motor and the Twin-rotor E-motor' }); return out; }
  const dry = m.parts.find(p => drawsOn(p) && !alive(m, p)), name = dry && defOf(dry).name;
  if (dry) out.push({ uid: dry.uid, text: packs.length ? `The ${name} has no power: no Battery pack is on the same piece. Join them, or put a pack here` : `The ${name} has no power. Put a Battery pack anywhere on the machine; it is in the Electric tab` });
  for (const p of m.parts) if (defOf(p).engine?.inWheel && wedged(m.parts, p)) { out.push({ uid: p.uid, text: 'It touches more than its hub, so the hub cannot steer or spring its wheel. Leave the studs round the motor free' }); break; }
  return out;
}

// ---- in a wheel ----------------------------------------------------------------------------------------------
const SIDES: V3[] = [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]];
const holders = (parts: Part[], p: Part) => { const near = new Set(SIDES.map(d => key(add(p.pos, d)))); return parts.filter(q => q !== p && defOf(q).layer === 'solid' && cells(q).some(c => near.has(key(c)))); };
/** Is this a Hub motor on the outer side of this hub, its shaft in line? */
const onHub = (hub: Part, p: Part) => !!defOf(p).engine?.inWheel && key(add(hub.pos, dirOf(hub))) === key(p.pos) && axisOf(dirOf(p)) === axisOf(dirOf(hub));
/** With nothing else holding it, such a motor steers and springs along with the wheel on it. */
export const rides = (parts: Part[], hub: Part, p: Part) => onHub(hub, p) && holders(parts, p).length === 1;
/** Something else holds it as well, so it does not. */
const wedged = (parts: Part[], p: Part) => { const by = holders(parts, p); return by.length > 1 && by.some(q => defOf(q).hub && onHub(q, p)); };
