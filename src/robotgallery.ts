import { invent, isInvented } from './invent.ts';
import type { Pictures } from './robotpicture.ts';
import { LEVELS } from './robotplan.ts';
import { h } from './ui.ts';

/** A number plate that was won: whose it was, its nickname and its level. */
export interface Trophy { k: string; n: string; l: number }
const SHOWN = 12;
/** Portraits of the robots you beat that nobody designed, the newest first, for the page with everything that was found. They are drawn one at a time once the page is open, so that it opens at once. */
export function gallery(plates: readonly Trophy[]): HTMLElement | null {
  const mine = plates.filter(p => isInvented(p.k)).reverse().filter((p, i, l) => l.findIndex(q => q.k === p.k && q.n === p.n) === i).slice(0, SHOWN); if (!mine.length) return null;
  const cards = mine.map(p => { const img = h('img', { className: 'block w-full', alt: '' }), name = h('figcaption', { className: 'px-9 pb-6 text-center leading-small font-semibold' }, p.n); return { p, img, name, card: h('figure', { className: 'm-0 rounded-tip bg-paper' }, img, name) }; }), root = h('div', { className: 'mt-6 grid grid-cols-[repeat(auto-fill,minmax(150px,1fr))] gap-8' }, ...cards.map(c => c.card));
  void import('./robotpicture.ts').then(m => { let pictures: Pictures | null = null, k = 0; const next = () => {
    if (k === cards.length || !root.isConnected) { pictures?.close(); return; } const { p, img, name } = cards[k++]; pictures ??= new m.Pictures(300, 210);
    try { const i = invent(p.k); img.src = pictures.take(p.k); img.alt = `Portrait of ${p.n}`; name.textContent = `${p.n}, level ${LEVELS[p.l - 1] ? p.l : i.order.level}`; } catch { img.remove(); } requestAnimationFrame(next); }; requestAnimationFrame(next); });
  return root;
}
