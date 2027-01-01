/** Three characters for the land of plan.ts. They are made from the same steps, and differ in what those are asked for: how much sea and where, which countries, how the heights are cut, and what landmarks there are. */
export type Sort = 'plains' | 'downs' | 'forest' | 'moor' | 'lakeland' | 'marsh' | 'canyon' | 'mesa' | 'dunes' | 'salt' | 'steppe' | 'ash' | 'jungle';
export type Mark = 'volcano' | 'crater' | 'table' | 'horn' | 'needles' | 'atoll' | 'caldera' | 'stacks';
export interface Style {
  name: string; tells: string; salt: number; /** provinces along one side of the world */ side: number;
  /** how many provinces lie under the sea, which hang together; or, for `isles`, that every province is land of its own with sea around */ sea: number; isles: boolean; /** how ragged the coasts are */ ragged: number;
  /** long ranges of mountains: through how many provinces each runs */ ranges: number[]; /** height and width of them, and the steepest slope in the large */ tall: number; broad: number; steep: number;
  /** countries from the driest to the wettest */ deck: Sort[]; /** how deep canyons are cut, how high mesas stand, how high cliffs are at the coast */ canyon: number; mesa: number; cliff: number; /** higher ground keeps breaking off in steps */ steps: number;
  lakes: number; hills: number; marks: [Mark, number, number, number][]; /** warmer or colder than usual, wetter or drier */ warm: number; wet: number;
}
/** The style of a new world, and of every world that was saved or shared without one. */
export const DEFAULT = 1;
/** For `marks`: what, how many, how far it reaches and how high it is. */
export const STYLES: Style[] = [
  { name: 'Grand and natural', tells: 'Long ranges, wide valleys, great rivers and lakes', salt: 11, side: 4, sea: 4, isles: false, ragged: 1, ranges: [4, 3], tall: 1, broad: 2900, steep: 0.56, deck: ['dunes', 'mesa', 'canyon', 'steppe', 'plains', 'downs', 'lakeland', 'moor', 'forest', 'marsh'], canyon: 105, mesa: 70, cliff: 26, steps: 0, lakes: 30, hills: 1, warm: 0.02, wet: 0.1, marks: [['volcano', 1, 2100, 430], ['horn', 2, 1300, 400], ['crater', 1, 900, 60], ['caldera', 1, 2000, 250]] },
  { name: 'Bold frontier', tells: 'Canyons, tables and spires: every horizon has a landmark', salt: 12, side: 4, sea: 2, isles: false, ragged: 0.8, ranges: [3, 2], tall: 1.5, broad: 2100, steep: 0.86, deck: ['salt', 'dunes', 'mesa', 'canyon', 'ash', 'mesa', 'steppe', 'canyon', 'downs', 'forest', 'moor'], canyon: 190, mesa: 150, cliff: 60, steps: 1, lakes: 14, hills: 0.9, warm: 0.1, wet: -0.06, marks: [['table', 4, 1000, 290], ['volcano', 2, 2300, 680], ['needles', 4, 900, 120], ['crater', 2, 1250, 95], ['horn', 2, 1250, 620], ['caldera', 1, 2100, 360]] },
  { name: 'Archipelago', tells: 'A sea full of islands, no two alike', salt: 13, side: 5, sea: 0, isles: true, ragged: 1.5, ranges: [2, 1, 1, 2], tall: 1, broad: 1700, steep: 0.66, deck: ['dunes', 'mesa', 'canyon', 'steppe', 'plains', 'downs', 'moor', 'lakeland', 'jungle', 'forest', 'jungle', 'marsh'], canyon: 110, mesa: 85, cliff: 70, steps: 0.35, lakes: 12, hills: 1, warm: 0.14, wet: 0.08, marks: [['volcano', 4, 1800, 470], ['atoll', 6, 1000, 9], ['stacks', 7, 800, 75], ['table', 1, 900, 230], ['caldera', 2, 1700, 210]] },
];
/** What a country asks of the plan: how fast it rises (1 is a range of mountains), hills, plateau, dunes, tables, flatness, red rock, ash, bog, and how much wetter or warmer it is than the wind alone makes it. */
export const SORTS: Record<Sort, { rise: number; hills: number; plateau?: number; dune?: number; mesa?: number; red?: number; ash?: number; bog?: number; wet?: number; warm?: number; cliff?: number; lakes?: number }> = {
  plains: { rise: 0.045, hills: 0.75 }, downs: { rise: 0.11, hills: 1.5 }, forest: { rise: 0.2, hills: 1.25, wet: 0.16 }, moor: { rise: 0.3, hills: 1, wet: 0.06, warm: -0.16, cliff: 0.6 }, lakeland: { rise: 0.15, hills: 0.8, wet: 0.12, lakes: 1 }, marsh: { rise: 0.012, hills: 0.1, wet: 0.24, bog: 1 },
  canyon: { rise: 0.05, hills: 0.35, plateau: 1, red: 1, wet: -0.14, warm: 0.1, cliff: 0.5 }, mesa: { rise: 0.04, hills: 0.25, mesa: 1, red: 1, wet: -0.22, warm: 0.12 }, dunes: { rise: 0.03, hills: 0.3, dune: 1, wet: -0.3, warm: 0.2 }, salt: { rise: 0.004, hills: 0.02, wet: -0.3, warm: 0.1 },
  steppe: { rise: 0.08, hills: 0.7, wet: -0.1, warm: 0.04 }, ash: { rise: 0.24, hills: 0.8, ash: 1, wet: -0.08 }, jungle: { rise: 0.36, hills: 0.9, wet: 0.2, warm: 0.14, cliff: 0.5 },
};
