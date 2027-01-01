import type { Soil } from './footing.ts';
import { soil } from './footing.ts';
import { DECK_HALF, DESERT, FLATS, CANYONS, MARSH, MOUNTAINS, ROAD_HALF, at, lie, sample } from './land.ts';
import { DECK, POND, SIZE, exitAt, frame, groundAt, linkAt, roadAt } from './world.ts';
import { softAt, spot } from './soft.ts';

/**
 * How each ground sounds under a tyre. A new one needs a line here, and a rule in `groundUnder` that says where it is. Or `soil` in footing.ts
 * says so by itself: whatever it gives back as `sound` is looked up here first.
 */
export interface Ground {
  /** the deep part of rolling, and how high it goes */ hum: number; humTo: number;
  /** the rush on top: how much, and where */ hiss: number; hissAt: number;
  /** stones and grains that fly */ grit: number;
  /** a sliding tyre squeals on what is hard and tears at what is soft */ squeal: number; scrape: number; scrapeAt: number;
}
export const GROUNDS: Record<string, Ground> = {
  deck: { hum: 0.7, humTo: 330, hiss: 0.16, hissAt: 1100, grit: 0, squeal: 0.8, scrape: 0.25, scrapeAt: 900 },
  planks: { hum: 1, humTo: 270, hiss: 0.2, hissAt: 850, grit: 0.05, squeal: 0.6, scrape: 0.35, scrapeAt: 800 },
  road: { hum: 0.75, humTo: 300, hiss: 0.42, hissAt: 1500, grit: 0.16, squeal: 0.42, scrape: 0.8, scrapeAt: 1250 }, // hard-packed earth
  grass: { hum: 0.62, humTo: 210, hiss: 0.36, hissAt: 2600, grit: 0.02, squeal: 0, scrape: 0.8, scrapeAt: 900 },
  sand: { hum: 0.4, humTo: 170, hiss: 0.85, hissAt: 3600, grit: 0.1, squeal: 0, scrape: 1, scrapeAt: 2700 },
  gravel: { hum: 0.7, humTo: 260, hiss: 0.4, hissAt: 1900, grit: 0.62, squeal: 0, scrape: 1, scrapeAt: 1600 },
  salt: { hum: 0.7, humTo: 380, hiss: 0.5, hissAt: 2100, grit: 0.28, squeal: 0.55, scrape: 0.5, scrapeAt: 1800 },
  snow: { hum: 0.5, humTo: 150, hiss: 0.4, hissAt: 1300, grit: 0.12, squeal: 0, scrape: 0.7, scrapeAt: 1100 },
  marsh: { hum: 0.55, humTo: 190, hiss: 0.7, hissAt: 1000, grit: 0, squeal: 0, scrape: 1, scrapeAt: 620 },
  mud: { hum: 0.6, humTo: 170, hiss: 0.75, hissAt: 780, grit: 0, squeal: 0, scrape: 1, scrapeAt: 520 },
  water: { hum: 0.3, humTo: 220, hiss: 1, hissAt: 2300, grit: 0, squeal: 0, scrape: 0.8, scrapeAt: 1700 },
};
export type GroundName = string;
/** What lies under a tyre that touches at `x`, `y`, `z`, as the physics counts them. */
export function groundUnder(x: number, y: number, z: number): GroundName {
  const said = (soil(x, y, z) as Soil & { sound?: string }).sound; if (said && GROUNDS[said]) return said;
  if (!frame.x && !frame.z && Math.max(Math.abs(x), Math.abs(z)) < SIZE / 2) {
    if (Math.abs(x) < DECK.hx + 0.6 && Math.abs(z) < DECK.hz + 0.6 && Math.abs(y) < 1.5) return 'deck'; if (Math.hypot(x - POND.x, z - POND.z) < POND.r && y < POND.level) return 'water'; if (y > groundAt(x, z) + 0.4) return 'planks';
    if (roadAt(x, z).d < 4.6 || linkAt(x, z) < 4.6) return 'road'; const e = exitAt(x, z); return e.d < e.half ? 'road' : 'grass';
  }
  const deep = softAt(x + frame.x, z + frame.z), loose = spot.sand, h = sample(x + frame.x, z + frame.z, 2.5, false), { w } = at; if (at.span < DECK_HALF && y > at.deck - 0.6 || y > h + 1.2) return 'planks'; if (h < at.water - 0.2) return 'water'; if (deep > 0.25) return loose ? 'sand' : 'mud'; if (at.road < ROAD_HALF) return 'road'; lie(); if (at.snow > 0.5) return 'snow'; if (at.ash > 0.5) return 'gravel';
  if (w[DESERT] > 0.5) return 'sand'; if (w[MARSH] > 0.45) return 'marsh'; if (w[FLATS] > 0.5) return 'salt'; if (w[MOUNTAINS] + w[CANYONS] > 0.5) return 'gravel'; return h < at.water + 1.6 ? 'sand' : 'grass';
}
