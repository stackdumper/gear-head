/**
 * What a tyre is made for. Every figure is a part of what the all-terrain tyre does, which is the one all wheels had before there was a choice: with
 * that one nothing in here makes a difference. None of them is best everywhere: what grips on rock is worn and slow on a road, what floats
 * over mud wallows in bends, and what is hard enough to roll for ever gives nothing when it hits a stone.
 */
export type TyreKind = 'all' | 'road' | 'mud' | 'balloon' | 'steel';
/** What lies under a wheel, as far as a tyre cares. */
export type Surface = 'hard' | 'earth' | 'rock' | 'gravel' | 'grass' | 'sand' | 'snow' | 'wet' | 'slick';
/** In deep mud or loose sand, for mire.ts: how much it holds by itself and by what sticks to its lugs, how fast slipping digs, and what it takes to turn in it. */
export interface Wading { hold: number; stick: number; dig: number; churn: number }
export interface Tyre {
  name: string; /** the word for it in the name of a wheel */ word: string; says: string; best: string; worst: string;
  /** weight; all of it has to be spun up too */ mass: number;
  /** grip on each kind of ground */ holds: Record<Surface, number>;
  /** what rolling costs on hard ground, and what every stud a second adds to that, as a part of the load */ roll: number; fast: number;
  /** ground it covers for its size: soft ones squash flat, hard ones stand on an edge */ foot: number;
  mud: Wading; sand: Wading;
  /** bounces a second on a bare axle and on a sprung hub, how soon they die down, and how far it gives */ bounce: number; hub: number; damp: number; reach: number;
  /** how far aside it has to point before it pushes sideways */ wallow: number;
  /** what it carries in water, and how well it paddles */ float: number; row: number;
  /** how it sounds: the hum of its tread, and the clatter */ hum: number; grit: number;
}
const same = (x: number): Record<Surface, number> => ({ hard: x, earth: x, rock: x, gravel: x, grass: x, sand: x, snow: x, wet: x, slick: x }), plain: Wading = { hold: 1, stick: 1, dig: 1, churn: 1 };
export const TYRES: Record<TyreKind, Tyre> = {
  all: { name: 'All-terrain', word: '', says: 'Good at everything and best at nothing.', best: 'a bit of everything', worst: 'nothing in particular',
    mass: 1, holds: same(1), roll: 1, fast: 0, foot: 1, mud: plain, sand: plain, bounce: 1, hub: 1, damp: 1, reach: 1, wallow: 1, float: 1, row: 1, hum: 1, grit: 0 },
  road: { name: 'Road', word: 'road', says: 'Smooth, light and quick, and it holds a road like nothing else. In mud it only polishes.', best: 'roads, decks and salt', worst: 'mud, snow and wet grass',
    mass: 0.82, holds: { hard: 1.2, earth: 1.15, rock: 0.95, gravel: 0.86, grass: 0.82, sand: 0.8, snow: 0.66, wet: 0.66, slick: 1 }, roll: 0.65, fast: 0, foot: 0.95, mud: { hold: 0.66, stick: 0.45, dig: 1.15, churn: 0.9 }, sand: { hold: 0.84, stick: 1, dig: 1.1, churn: 0.95 },
    bounce: 1.1, hub: 1.05, damp: 1, reach: 0.8, wallow: 0.7, float: 1, row: 0.5, hum: 0.7, grit: -0.05 },
  mud: { name: 'Mud paddles', word: 'mud', says: 'Tall paddles that dig in and pull where others spin. On a road they squirm, hum and eat power.', best: 'mud, marsh and snow', worst: 'roads and rock, above all at speed',
    mass: 1.25, holds: { hard: 0.8, earth: 0.9, rock: 0.84, gravel: 1.04, grass: 1.08, sand: 1.1, snow: 1.16, wet: 1.35, slick: 0.85 }, roll: 2, fast: 0.0009, foot: 1, mud: { hold: 1.3, stick: 1.9, dig: 1.3, churn: 1.1 }, sand: { hold: 1.14, stick: 1, dig: 1.5, churn: 1.1 },
    bounce: 0.95, hub: 1, damp: 1, reach: 1, wallow: 1.4, float: 1, row: 2.2, hum: 1.7, grit: 0.05 },
  balloon: { name: 'Balloon', word: 'balloon', says: 'Light, soft and half empty. It lies flat on the ground, so it hardly sinks and wraps round rocks, but it bounces and wallows, and squashing it costs power.', best: 'loose sand, rock and water', worst: 'fast bends on a road',
    mass: 0.6, holds: { hard: 0.9, earth: 0.93, rock: 1.16, gravel: 1.05, grass: 1, sand: 1.12, snow: 1.08, wet: 1.08, slick: 1 }, roll: 1.8, fast: 0.0013, foot: 1.7, mud: { hold: 0.95, stick: 0.8, dig: 0.5, churn: 1 }, sand: { hold: 1.1, stick: 1, dig: 0.45, churn: 1 },
    bounce: 0.62, hub: 0.86, damp: 0.45, reach: 1.7, wallow: 2.4, float: 1.5, row: 0.8, hum: 0.6, grit: -0.05 },
  steel: { name: 'Steel', word: 'steel', says: 'Bare metal with cleats. Nothing rolls easier on firm ground and nothing bites better into grass, but it skates on rock, sinks like a stone and passes every bump on to the frame.', best: 'grass, and rolling far on little power', worst: 'rock, decks, loose sand and bumps',
    mass: 2.1, holds: { hard: 0.55, earth: 0.86, rock: 0.55, gravel: 0.82, grass: 1.2, sand: 0.85, snow: 1.05, wet: 0.95, slick: 0.6 }, roll: 0.3, fast: 0, foot: 0.7, mud: { hold: 1.05, stick: 1.1, dig: 1.6, churn: 0.9 }, sand: { hold: 0.9, stick: 1, dig: 1.7, churn: 0.9 },
    bounce: 1.7, hub: 1.12, damp: 0.6, reach: 0.4, wallow: 0.6, float: 0.15, row: 1.3, hum: 1.2, grit: 0.3 },
};
/** The order they are offered in. */
export const KINDS = Object.keys(TYRES) as TyreKind[];

const SURFACE: Record<string, Surface> = { deck: 'hard', planks: 'hard', salt: 'hard', road: 'earth', gravel: 'gravel', grass: 'grass', sand: 'sand', snow: 'snow', ice: 'snow', marsh: 'wet', mud: 'wet', water: 'wet', rock: 'rock' };
/** What a tyre makes of a ground that `groundSeen` names. One it has never heard of is earth. */
export const surfaceOf = (ground: string): Surface => SURFACE[ground] ?? 'earth';

/** How a wheel springs on a bare axle, by its size: larger tyres hold more air, so they give further and more slowly. Up to the old big wheel they are all alike. */
export const give = (r: number) => { const k = Math.max(0, r - 2.25); return { bounce: 1 / (1 + 0.11 * k), reach: 1 + 0.32 * k }; };
