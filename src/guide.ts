import * as THREE from 'three';
import type { Motion, Part, PartSpec } from './build.ts';
import { Build, cells, defOf, moved } from './build.ts';
import type { Step } from './booklet.ts';
import { instructions, progress } from './booklet.ts';
import { sizeText } from './body.ts';
import { chainEnds, isChain } from './chain.ts';
import { fitChain } from './chainview.ts';
import { isTrack } from './track.ts';
import { fitTrack } from './trackview.ts';
import { makeView } from './meshes.ts';
import { h } from './ui.ts';

/** The page of the instruction booklet, and the glowing parts on the bench that show where things go. */
export class Guide {
  name = ''; json = ''; /** the machine on the bench that this booklet belongs to */ era = 0; missing: PartSpec[] = [];
  private steps: Step[] = []; private step = -1; /** the same machine in the other places it has stood, for when undo takes it back there */ private places: { json: string; steps: Step[] }[] = [];
  private ghosts: { spec: PartSpec; group: THREE.Object3D }[] = []; private build: Build; private bench: THREE.Object3D;
  private count = h('div', { className: 'lab text-muted' }); private call = h('div', { className: 'flex items-center gap-10 rounded-btn border-2 border-ink bg-page py-4 pr-11 pl-6 text-xl leading-head font-semibold' }); private text = h('p', { className: 'mt-8 mb-10 min-h-[2.7em] in-[.stuck]:font-semibold in-[.stuck]:text-alarm' }); private bar = h('i', { className: 'block h-full bg-yellow transition-[width]' });
  private card: HTMLElement; private thumbs: Record<string, string>;
  private near = new THREE.MeshStandardMaterial({ color: '#ffdf6e', emissive: '#ffae00', emissiveIntensity: 0.5, transparent: true, opacity: 0.8 });
  private through = new THREE.MeshBasicMaterial({ color: '#ffc22e', transparent: true, opacity: 0.2, depthTest: false, depthWrite: false });

  constructor(root: HTMLElement, bench: THREE.Object3D, build: Build, thumbs: Record<string, string>, on: { place(): void; leave(): void }) {
    this.build = build; this.bench = bench; this.thumbs = thumbs;
    const button = (f: () => void, ...kids: (Node | string)[]) => h('button', { className: 'btn', onclick: (e: Event) => { (e.currentTarget as HTMLElement).blur(); f(); } }, ...kids);
    this.card = h('div', { className: 'sheet page top-62 left-14 w-268 bg-paper px-13 pt-11 pb-13 max-desk:top-104 max-desk:w-226', hidden: true, role: 'status' }, this.count, h('div', { className: 'mt-4 mb-9 h-7 overflow-hidden rounded-bar border-[1.5px] border-ink' }, this.bar), this.call, this.text,
      h('div', { className: 'row' }, button(on.place, h('kbd', { className: 'mr-3' }, 'Enter'), ' Place it for me'), button(on.leave, 'Stop')));
    root.append(this.card);
  }
  /** moved since it was last kept */ shifted = false;
  /** Everything this booklet is working towards. */
  get goal() { return this.steps.flatMap(s => s.parts); }
  get on() { return this.steps.length > 0; }
  start(name: string, json: string, parts: PartSpec[]) { this.stop(); this.era = this.build.era; this.name = name; this.json = json; this.steps = instructions(parts); this.step = -1; this.places = [{ json, steps: this.steps }]; }
  /** The whole machine was moved, so what is still to come goes along. */
  moved(m: Motion) {
    if (!this.on) return; const b = new Build(); b.load(this.json); b.parts = b.parts.map(p => moved(p, m)); if (b.parts.some(p => cells(p).some(c => c[1] < 0))) return;
    const json = b.serialize(), steps = this.steps.map(s => ({ ...s, parts: s.parts.map(p => moved(p, m)) })); this.places = [{ json, steps }, ...this.places.filter(p => p.json !== json)].slice(0, 60); this.json = json; this.steps = steps; this.shifted = true;
  }
  stop() { this.places = []; this.steps = []; this.missing = []; this.clear(); this.card.hidden = true; }
  private clear() { for (const g of this.ghosts) g.group.removeFromParent(); this.ghosts = []; }

  /** Look at the bench again. Says whether a new page was turned to, or the machine is finished. */
  refresh(): 'same' | 'turned' | 'finished' {
    if (!this.on) return 'same';
    let at = progress(this.steps, this.build.parts);
    if (at.step < this.step) for (const p of this.places) { const q = progress(p.steps, this.build.parts); if (q.step > at.step) { at = q; this.steps = p.steps; this.json = p.json; } }
    const turned = at.step !== this.step; this.clear(); this.missing = at.missing; this.step = at.step;
    if (at.step >= this.steps.length) return 'finished';
    const step = this.steps[at.step], first = at.missing[0], def = defOf(first), all = [...this.build.parts, ...at.missing];
    for (const spec of at.missing) {
      const ends = isChain(spec) && chainEnds(spec, all), run = isTrack(spec) ? fitTrack({ ...spec, uid: -1 }, all as Part[]) : null, v = ends || run ? null : makeView(spec), group = new THREE.Group(); group.add(run ? run.group : ends ? fitChain(ends).group : v!.group); if (v?.head) group.add(v.head);
      const solid: THREE.Mesh[] = []; group.traverse(o => { if (o instanceof THREE.Mesh) solid.push(o); });
      for (const o of solid) {
        o.material = this.near; o.castShadow = o.receiveShadow = false; if (o instanceof THREE.InstancedMesh) continue;
        const x = new THREE.Mesh(o.geometry, this.through); x.renderOrder = 5; o.add(x);
      }
      this.bench.add(group); this.ghosts.push({ spec, group });
    }
    const why = at.missing.map(p => this.build.blocked(p)).find(w => w), long = def.stretch ? `, ${sizeText(first)}` : '';
    this.count.textContent = `${this.name}: step ${at.step + 1} of ${this.steps.length}`; this.bar.style.width = `${(at.step / this.steps.length) * 100}%`;
    this.call.replaceChildren(h('img', { className: 'size-74 max-desk:size-50', src: this.thumbs[first.id], alt: '' }), h('div', {}, h('b', { className: 'text-count' }, `${at.missing.length}×`), ` ${def.name}${long}`));
    this.text.textContent = why ? `${why}. Take away what is in the way of the glowing part.` : `${at.step && step.say ? '' : at.missing.length > 1 ? 'Click each glowing part to put it on. ' : 'Click the glowing part to put it on. '}${step.say}`;
    this.card.classList.toggle('stuck', !!why); this.card.hidden = false;
    return turned ? 'turned' : 'same';
  }
  /** The glowing part under the cursor. */
  under(ray: THREE.Raycaster): PartSpec | null {
    let best: { spec: PartSpec; t: number } | null = null;
    for (const g of this.ghosts) { const t = ray.intersectObject(g.group, true)[0]?.distance; if (t !== undefined && (!best || t < best.t)) best = { spec: g.spec, t }; }
    return best?.spec ?? null;
  }
  /** Which side of the machine the glowing parts are on: 1, -1, or 0 when it does not matter. */
  side() { const z = this.missing.flatMap(p => cells(p).map(c => c[2])); return z.length && z.every(v => v >= 1) ? 1 : z.length && z.every(v => v <= -1) ? -1 : 0; }
  show(on: boolean) { this.card.hidden = !on || !this.on; for (const g of this.ghosts) g.group.visible = on; }
  pulse(t: number) { const k = 0.5 + 0.5 * Math.sin(t * 4); this.near.emissiveIntensity = 0.4 + 0.5 * k; this.near.opacity = 0.66 + 0.24 * k; this.through.opacity = 0.12 + 0.14 * k; }
}
