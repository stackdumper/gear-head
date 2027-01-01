import { at, landAt, sample } from './land.ts';
import type { GroundName } from './undertyre.ts';
import { groundUnder } from './undertyre.ts';
import { frame } from './world.ts';

/** What each ground gives off under a wheel or a track. A new ground needs a line here, or it behaves like grass. */
export interface Dirt {
  /** dust: its colour, how much, and the speed at which it begins */ dust: string; much: number; from: number;
  /** what is thrown: colours, how much, how large, and whether it comes away by just rolling through */ lumps: string[]; many: number; size: number; sticks: number;
  /** leaves torn off, and wet drops among it */ leaf?: string; drops?: string;
}
export const DIRT: Record<GroundName, Dirt> = {
  deck: { dust: '#efeae0', much: 0.3, from: 99, lumps: ['#cdb48c'], many: 0, size: 0.2, sticks: 0 },
  planks: { dust: '#ddcfb2', much: 0.35, from: 14, lumps: ['#b59a72'], many: 0.1, size: 0.2, sticks: 0 },
  road: { dust: '#ecddbd', much: 0.8, from: 4, lumps: ['#8f6d45', '#b08c5e'], many: 0.5, size: 0.34, sticks: 0.12 },
  grass: { dust: '#d3c89f', much: 0.3, from: 13, lumps: ['#5f4629', '#76552f', '#6f8a3f'], many: 0.8, size: 0.42, sticks: 0.12, leaf: '#86a84a' },
  sand: { dust: '#f6e2b6', much: 1.1, from: 3, lumps: ['#d9b271', '#efd6a2'], many: 1.1, size: 0.26, sticks: 0.35 },
  gravel: { dust: '#cdc7ad', much: 0.5, from: 5, lumps: ['#8b867e', '#a59e8e', '#6b5d48'], many: 0.8, size: 0.32, sticks: 0.2 },
  salt: { dust: '#f7f3ea', much: 0.9, from: 4, lumps: ['#ffffff', '#ded8ca'], many: 0.5, size: 0.28, sticks: 0.12 },
  snow: { dust: '#ffffff', much: 0.9, from: 2, lumps: ['#ffffff', '#e2ebf3'], many: 1, size: 0.42, sticks: 0.45 },
  marsh: { dust: '#a39a76', much: 0, from: 99, lumps: ['#4a3d22', '#5f5a30'], many: 0.9, size: 0.42, sticks: 0.4, leaf: '#8b9a4c', drops: '#8d8a68' },
  mud: { dust: '#6b5239', much: 0, from: 99, lumps: ['#35251a', '#4d3623', '#2a1d13'], many: 1.7, size: 0.5, sticks: 1, drops: '#6a4f37' },
};
/** What the ground looks like here. `groundUnder` calls all high land gravel, but much of it is green, and steep rock shows through whatever grows there. */
export function groundSeen(x: number, y: number, z: number): GroundName {
  const name = groundUnder(x, y, z); if (name !== 'gravel') return name; const X = x + frame.x, Z = z + frame.z; if (Math.hypot(landAt(X + 1, Z) - landAt(X - 1, Z), landAt(X, Z + 1) - landAt(X, Z - 1)) > 1.6) return name;
  sample(X, Z, 2.5); return at.g > at.r ? 'grass' : name;
}
