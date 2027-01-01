import { parcel, whole } from './ahead.ts';
import type { Sent } from './ahead.ts';
import { world } from './land.ts';
import { answer, homeMaps } from './landmaps.ts';
import type { Strip } from './landmaps.ts';
import { readyHollow } from './park.ts';
import { readyRidge, ridgeSite } from './ridge.ts';
/**
 * The other threads of ahead.ts. The first makes the plan, which everything waits for, and hands it to the game, which passes it on to the others.
 * Then all of them make the maps to draw the land round home from: the fine ones the first, the wide ones the last. The first also says where Cogbreaker Ridge lies, which takes a while to find, and it stays
 * to work out the new rows of the maps while the machine moves.
 */
const here = self as unknown as { name: string; onmessage: (e: MessageEvent<Sent | Strip>) => void; postMessage(m: unknown, over?: Transferable[]): void };
// What to do stands in the name of the thread, because the first message only comes when the game has a moment to send it.
const [n, style, part] = here.name.split(',').map(Number);
const go = (s: Sent) => {
  for (const m of homeMaps(n, style, whole(s, n, style), [[0], [1, 2, 3], [4, 5, 6]][part])) { if (!part && !m.l) here.postMessage({ ridge: ridgeSite(), id: world() }); here.postMessage(m, [m.level.h.buffer, m.level.soil.buffer, m.level.stone.buffer] as ArrayBuffer[]); }
  here.postMessage(null); if (!part) here.onmessage = e => { const s = answer(e.data as Strip); here.postMessage(s, [s.h!.buffer, s.c!.buffer] as ArrayBuffer[]); };
};
if (part) { here.onmessage = e => go(e.data as Sent); readyHollow(); readyRidge(); } else { const s = parcel(n, style); here.postMessage(s); go(s); }
