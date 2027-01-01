import { kindOf } from './robotplan.ts';
import type { KindName } from './robotplan.ts';
import { Pictures } from './robotpicture.ts';
import { codeOf, invent } from './invent.ts';

/** The page robots.html, for whoever works on the inventor: many of them side by side, all to the same scale. `?from=0&many=30&level=3&country=2&family=5&codes=…&zoom=1`. */
const q = new URLSearchParams(location.search), num = (k: string, normal: number) => Number(q.get(k) ?? normal), sheet = document.querySelector('#sheet')!, pictures = new Pictures(num('w', 420), num('h', 300)), from = num('from', 0);
const codes = q.get('codes')?.split(',') ?? Array.from({ length: num('many', 30) }, (_, k) => { const s = from + k; return codeOf({ seed: s * 7919 + 13, level: num('level', 0) || 1 + (s * 7 + 3) % 5, country: q.has('country') ? num('country', 0) : (s * 5 + 1) % 9, family: q.has('family') ? num('family', 0) : s * 104729 + 7, role: q.has('family') ? k % 5 : 0 }); });
if (q.has('cols')) (sheet as HTMLElement).style.gridTemplateColumns = `repeat(${num('cols', 6)},1fr)`;
for (const [k, code] of codes.entries()) {
  const e = document.createElement('figure'), img = new Image(), cap = document.createElement('figcaption'), note = document.createElement('small'); try { const i = invent(code); img.src = pictures.take(code, { across: q.has('fit') ? 0 : num('across', 30), turn: num('turn', 0.62) }); cap.textContent = `${q.has('codes') ? k : from + k} ${kindOf({ kind: code as KindName }).name}`; note.textContent = `L${i.order.level} ${i.way} ${i.body} ${i.tools.map(t => t.id).join('+')} ${Math.round(i.mass)}`; } catch (x) { cap.textContent = `${from + k} ${String(x).slice(0, 120)}`; }
  cap.append(note); e.append(img, cap); sheet.append(e);
}
document.title = 'ready';
