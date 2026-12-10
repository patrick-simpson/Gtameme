// Where the street lamps' heads are, for things that want to be lit by them at night without
// a real light per lamp (there are hundreds). ground.ts adds every lamp it places; the people
// (ent/character.ts) ask for the nearest head and light themselves with it in their shader.

const CELL = 16;
const heads: number[] = [];
const grid = new Map<number, number[]>();
const key = (i: number, j: number): number => (i + 4096) * 8192 + (j + 4096);

export const lampHeads = {
  /** Lamp n's head is at (x, y, z), the bulb's own position (n is ground.ts's halo index; a rebuild writes the same n again). */
  put(n: number, x: number, y: number, z: number): void {
    if (n * 3 < heads.length) { heads[n * 3] = x; heads[n * 3 + 1] = y; heads[n * 3 + 2] = z; return; }
    while (heads.length < n * 3) heads.push(0, -900, 0);
    heads.push(x, y, z);
    const k = key(Math.floor(x / CELL), Math.floor(z / CELL)), c = grid.get(k);
    if (c) c.push(n); else grid.set(k, [n]);
  },
  /** Lamp n was knocked down: it lights nobody. */
  out(n: number): void { if (n * 3 < heads.length) heads[n * 3 + 1] = -900; },
  get count(): number { return heads.length / 3; },
  /**
   * The lamp head nearest (x, z) on the ground, within r metres (r <= CELL): its index times 3 into
   * `heads` via out[0..2], and the horizontal distance; -1 when there is none.
   */
  nearest(x: number, z: number, r: number, out: Float32Array | number[], o = 0): number {
    const ci = Math.floor(x / CELL), cj = Math.floor(z / CELL);
    let best = r * r, at = -1;
    for (let i = ci - 1; i <= ci + 1; i++) {
      for (let j = cj - 1; j <= cj + 1; j++) {
        const c = grid.get(key(i, j));
        if (!c) continue;
        for (const n of c) {
          const dx = heads[n * 3] - x, dz = heads[n * 3 + 2] - z, d = dx * dx + dz * dz;
          if (d < best && heads[n * 3 + 1] > -800) { best = d; at = n; }
        }
      }
    }
    if (at < 0) return -1;
    out[o] = heads[at * 3]; out[o + 1] = heads[at * 3 + 1]; out[o + 2] = heads[at * 3 + 2];
    return Math.sqrt(best);
  },
};
