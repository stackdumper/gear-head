/**
 * The land comes round again: whoever goes `ROUND` studs along x or along z stands where they began. This file knows nothing of what the land looks like, only how far one trip round is.
 *
 * There is one true range, from -HALF up to HALF, and home is in the middle of it. Whatever is kept, compared or used as a name (a place, a robot's home, a tree that was knocked over) goes by its place in there: `onto`.
 * While something is on its way its numbers may run on past the end, so that nothing ever jumps; the land answers to those just as well. Distances and directions always go the short way: `short`, `apart`, `beside`.
 */
export const /** One trip round the world: 2π times 6000, to the nearest length that all the grids fit into (75, 128, 160, 480 and 640 studs). */ ROUND = 38400, HALF = ROUND / 2;
/** The same place in the one true range. */
export const onto = (v: number) => (v >= -HALF && v < HALF ? v : v - Math.floor((v + HALF) / ROUND) * ROUND);
/** A difference between two places along one axis, the short way round: never more than half a trip. */
export const short = onto;
/** How far apart two places are, and the way from the first to the second. */
export const apart = (x: number, z: number, u: number, w: number) => Math.hypot(short(u - x), short(w - z));
/** The same place as `v`, in the numbers that are nearest to `by`. */
export const beside = (v: number, by: number) => v + Math.round((by - v) / ROUND) * ROUND;
/** The same for things that are counted instead of measured: number `i` of `n` that go once round, from -n/2 up to n/2. */
export const turn = (i: number, n: number) => { const h = n / 2; return i >= -h && i < h ? i : i - n * Math.floor((i + h) / n); };

/**
 * Places can be counted from another point all of a sudden, and one trip round less: see `Roam.recentre`. For whatever keeps a picture of the land around it, and must not notice,
 * this is the same point in numbers that run on. Ask `go` once a frame, before anything else, and use `x` and `z` in place of `frame`.
 */
export class Onward {
  x = 0; z = 0;
  go(x: number, z: number) { this.x = beside(x, this.x); this.z = beside(z, this.z); return this; }
  /** Begin again in the one true range, when everything is going to be drawn afresh anyway. */
  reset(x: number, z: number) { this.x = x; this.z = z; }
}
/** A grid for things that are sown over the land: about `size` studs apart, and just so much that a whole number of them goes once round. */
export const grid = (size: number) => { const many = Math.round(ROUND / size); return { many, size: ROUND / many }; };
