// In-page half of tools/world/ghostwalls.mjs (injected as a script tag; needs the Vite dev server for groundAt).
// Collects the triangles the renderer would draw near a region (traverseVisible, instanced meshes per instance,
// skinned/points/lines/invisible materials skipped) into a 4 m grid, then shoots short rays at every collision solid's
// faces: a face sample is "covered" if something drawn is within ~0.35 m outside to ~1 m inside the face.
/* global window */
window.__ghostProbe = (() => {
  const H = window.__game, G = H.game;
  let groundAt = null, setHint = null, terrainAt = null;
  const C = 4, WATER_Y = -0.8;
  let cells = new Map();
  let tri = new Float32Array(9 * 65536), triAbove = new Uint8Array(65536), nTri = 0;
  let stamp = new Uint32Array(65536), sid = 1;
  const ck = (cx, cz) => (cx + 4096) * 8192 + (cz + 4096);

  async function init() { const m = await import('/src/world/plan.ts'); groundAt = m.groundAt; setHint = m.setGroundHint; terrainAt = m.terrainAt; }

  function pushTri(a, above) {
    if (nTri >= triAbove.length) {
      const n = triAbove.length * 2;
      const t2 = new Float32Array(9 * n); t2.set(tri); tri = t2;
      const a2 = new Uint8Array(n); a2.set(triAbove); triAbove = a2;
      stamp = new Uint32Array(n);
    }
    tri.set(a, nTri * 9); triAbove[nTri] = above ? 1 : 0;
    return nTri++;
  }

  function mul(a, b, o) { // column-major 4x4: o = a*b
    for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++)
      o[c * 4 + r] = a[r] * b[c * 4] + a[4 + r] * b[c * 4 + 1] + a[8 + r] * b[c * 4 + 2] + a[12 + r] * b[c * 4 + 3];
    return o;
  }
  const maxScale = (m) => Math.sqrt(Math.max(m[0] * m[0] + m[1] * m[1] + m[2] * m[2], m[4] * m[4] + m[5] * m[5] + m[6] * m[6], m[8] * m[8] + m[9] * m[9] + m[10] * m[10]));

  function invisibleMat(m) {
    const arr = Array.isArray(m) ? m : [m];
    return arr.every((x) => !x || x.visible === false || x.colorWrite === false || (x.transparent && x.opacity < 0.05));
  }

  /** Gather drawn triangles overlapping the rect (x0,z0,x1,z1). */
  function collect(x0, z0, x1, z1) {
    cells = new Map(); nTri = 0;
    const cam = G.camera, tmp = new Float32Array(16), sv = [];
    const ab = new Float32Array(9);
    const stats = { meshes: 0, inst: 0 };
    G.scene.traverseVisible((o) => {
      if (!o.isMesh || o.isSkinnedMesh || !o.geometry?.attributes?.position) return;
      if (!o.layers.test(cam.layers) || invisibleMat(o.material)) return;
      const geo = o.geometry;
      if (!geo.boundingSphere) geo.computeBoundingSphere();
      const bs = geo.boundingSphere; if (!bs || !isFinite(bs.radius)) return;
      const pos = geo.attributes.position, idx = geo.index;
      const mw = o.matrixWorld.elements;
      const n = o.isInstancedMesh ? o.count : 1;
      const im = o.isInstancedMesh ? o.instanceMatrix.array : null;
      stats.meshes++;
      const nv = pos.count;
      let wv = null;
      for (let i = 0; i < n; i++) {
        const M = im ? mul(mw, im.subarray(i * 16, i * 16 + 16), tmp) : mw;
        const s = maxScale(M); if (s < 1e-4) continue;
        const cx = M[0] * bs.center.x + M[4] * bs.center.y + M[8] * bs.center.z + M[12];
        const cz = M[2] * bs.center.x + M[6] * bs.center.y + M[10] * bs.center.z + M[14];
        const r = bs.radius * s;
        if (cx + r < x0 || cx - r > x1 || cz + r < z0 || cz - r > z1) continue;
        stats.inst++;
        if (!wv || wv.length < nv * 3) wv = new Float32Array(nv * 3);
        for (let v = 0; v < nv; v++) {
          const px = pos.getX(v), py = pos.getY(v), pz = pos.getZ(v);
          wv[v * 3] = M[0] * px + M[4] * py + M[8] * pz + M[12];
          wv[v * 3 + 1] = M[1] * px + M[5] * py + M[9] * pz + M[13];
          wv[v * 3 + 2] = M[2] * px + M[6] * py + M[10] * pz + M[14];
        }
        const nt = idx ? idx.count / 3 : nv / 3;
        const dr = geo.drawRange, t0 = Math.floor((dr?.start ?? 0) / 3), t1 = Math.min(nt, isFinite(dr?.count) ? t0 + Math.floor(dr.count / 3) : nt);
        for (let t = t0; t < t1; t++) {
          const a = idx ? idx.getX(t * 3) : t * 3, b = idx ? idx.getX(t * 3 + 1) : t * 3 + 1, c = idx ? idx.getX(t * 3 + 2) : t * 3 + 2;
          const ax = wv[a * 3], az = wv[a * 3 + 2], bx = wv[b * 3], bz = wv[b * 3 + 2], cxx = wv[c * 3], czz = wv[c * 3 + 2];
          const tx0 = Math.min(ax, bx, cxx), tx1 = Math.max(ax, bx, cxx), tz0 = Math.min(az, bz, czz), tz1 = Math.max(az, bz, czz);
          if (tx1 < x0 || tx0 > x1 || tz1 < z0 || tz0 > z1) continue;
          // Near-flat triangles (a floor, a road, a roof) never stop anyone walking level, so a level ray grazing one
          // is not "something there"; everything else is (walls, posts, slopes).
          const ay = wv[a * 3 + 1], by = wv[b * 3 + 1], cy = wv[c * 3 + 1];
          const e1x = bx - ax, e1y = by - ay, e1z = bz - az, e2x = cxx - ax, e2y = cy - ay, e2z = czz - az;
          const nx = e1y * e2z - e1z * e2y, ny = e1z * e2x - e1x * e2z, nz = e1x * e2y - e1y * e2x;
          const up = Math.abs(ny) < 0.95 * Math.hypot(nx, ny, nz);
          ab[0] = ax; ab[1] = wv[a * 3 + 1]; ab[2] = az; ab[3] = bx; ab[4] = wv[b * 3 + 1]; ab[5] = bz; ab[6] = cxx; ab[7] = wv[c * 3 + 1]; ab[8] = czz;
          const id = pushTri(ab, up);
          const gx0 = Math.floor(Math.max(tx0, x0) / C), gx1 = Math.floor(Math.min(tx1, x1) / C), gz0 = Math.floor(Math.max(tz0, z0) / C), gz1 = Math.floor(Math.min(tz1, z1) / C);
          for (let gx = gx0; gx <= gx1; gx++) for (let gz = gz0; gz <= gz1; gz++) {
            const k = ck(gx, gz); let l = cells.get(k); if (!l) cells.set(k, (l = [])); l.push(id);
          }
        }
      }
    });
    stats.tris = nTri; void sv;
    return stats;
  }

  /** Nearest drawn hit along a short ray, or Infinity. needAbove: ignore the ground itself. */
  function ray(ox, oy, oz, dx, dy, dz, len, needAbove) {
    sid++; if (sid > 4e9) { sid = 1; stamp.fill(0); }
    const ex = ox + dx * len, ez = oz + dz * len;
    let best = Infinity;
    for (let gx = Math.floor(Math.min(ox, ex) / C); gx <= Math.floor(Math.max(ox, ex) / C); gx++)
      for (let gz = Math.floor(Math.min(oz, ez) / C); gz <= Math.floor(Math.max(oz, ez) / C); gz++) {
        const l = cells.get(ck(gx, gz)); if (!l) continue;
        for (const id of l) {
          if (stamp[id] === sid) continue; stamp[id] = sid;
          if (needAbove && !triAbove[id]) continue;
          const o = id * 9;
          const e1x = tri[o + 3] - tri[o], e1y = tri[o + 4] - tri[o + 1], e1z = tri[o + 5] - tri[o + 2];
          const e2x = tri[o + 6] - tri[o], e2y = tri[o + 7] - tri[o + 1], e2z = tri[o + 8] - tri[o + 2];
          const px = dy * e2z - dz * e2y, py = dz * e2x - dx * e2z, pz = dx * e2y - dy * e2x;
          const det = e1x * px + e1y * py + e1z * pz;
          if (Math.abs(det) < 1e-9) continue;
          const inv = 1 / det, sx = ox - tri[o], sy = oy - tri[o + 1], sz = oz - tri[o + 2];
          const u = (sx * px + sy * py + sz * pz) * inv; if (u < 0 || u > 1) continue;
          const qx = sy * e1z - sz * e1y, qy = sz * e1x - sx * e1z, qz = sx * e1y - sy * e1x;
          const v = (dx * qx + dy * qy + dz * qz) * inv; if (v < 0 || u + v > 1) continue;
          const t = (e2x * qx + e2y * qy + e2z * qz) * inv;
          if (t >= 0 && t <= len && t < best) best = t;
        }
      }
    return best;
  }

  /** What a person stands on here: the ground, the water's surface, or the top of a box (decks, docks, floors) under `below`. */
  function floorAt(x, z, below, skip) {
    let f = groundAt(x, z);
    if (f < WATER_Y) f = WATER_Y - 0.4; // open water: swimmers and boats are at the surface, not on the bed
    G.col.forBoxes(x, z, 0.01, (o) => { if (o !== skip && x >= o.x0 && x <= o.x1 && z >= o.z0 && z <= o.z1 && o.y1 <= below && o.y1 > f) f = o.y1; });
    return f;
  }

  const OUT = 0.35, IN = 1.0, REACH = 0.6; // stand 0.35 m out; anything drawn from 0.6 m out to 1 m in counts
  function heights(b, base) {
    const lo = Math.max(base, b.y0), top = b.y1 - 0.05;
    const hs = [];
    for (const d of [0.25, 0.5, 1.0, 1.6]) if (lo + d < top) hs.push(lo + d);
    if (!hs.length && top - Math.max(base, b.y0) > 0.3) hs.push((lo + top) / 2);
    return hs;
  }

  /**
   * Probe one box. Returns {n, hit, miss:[reachable uncovered origins], over, od, om}. A missed sample is looked at again
   * with a ray through the whole box: if that finds something drawn deeper than 1 m in, the box stands out past what is
   * drawn there (a wedge of solid outside the footprint, e.g. an axis box round a slightly turned building). over counts
   * the face positions like that, od is the deepest overhang in metres and om the first such sample.
   */
  function probeBox(b) {
    const col = G.col;
    let n = 0, hit = 0, over = 0, od = 0, om = null; const miss = [];
    if (!(b.y1 > b.y0) || b.y1 < -100) return { n, hit, miss, over, od, om };
    const w = b.x1 - b.x0, d = b.z1 - b.z0;
    const faces = [
      [b.x0, b.z0, b.x0, b.z1, -1, 0, w], [b.x1, b.z0, b.x1, b.z1, 1, 0, w],
      [b.x0, b.z0, b.x1, b.z0, 0, -1, d], [b.x0, b.z1, b.x1, b.z1, 0, 1, d],
    ];
    for (const [ax, az, bx, bz, nx, nz, depth] of faces) {
      const L = Math.hypot(bx - ax, bz - az), m = Math.max(1, Math.min(40, Math.round(L / 1.5)));
      for (let i = 0; i < m; i++) {
        const f = (i + 0.5) / m, fx = ax + (bx - ax) * f, fz = az + (bz - az) * f;
        const ox = fx + nx * OUT, oz = fz + nz * OUT;
        const base = floorAt(ox, oz, b.y1 - 0.3, b);
        let posOver = 0;
        for (const y of heights(b, base)) {
          if (col.pointBlocked(ox, oz, y)) continue; // inside a neighbour: nobody stands there
          n++;
          const len = REACH + Math.min(IN, depth + 0.3);
          // A body is 0.7 m wide: covered if anything drawn is in front of it, not only at its middle (a gap narrower
          // than a person between two drawn things is not a doorway).
          const tx = -nz * 0.3, tz = nx * 0.3, sx = fx + nx * REACH, sz = fz + nz * REACH;
          if (ray(sx, y, sz, -nx, 0, -nz, len, true) < Infinity || ray(sx + tx, y, sz + tz, -nx, 0, -nz, len, true) < Infinity || ray(sx - tx, y, sz - tz, -nx, 0, -nz, len, true) < Infinity) hit++;
          else {
            miss.push([+ox.toFixed(2), +y.toFixed(2), +oz.toFixed(2), nx, nz]);
            const deep = REACH + Math.min(12, depth + 0.3);
            const t = Math.min(ray(sx, y, sz, -nx, 0, -nz, deep, true), ray(sx + tx, y, sz + tz, -nx, 0, -nz, deep, true), ray(sx - tx, y, sz - tz, -nx, 0, -nz, deep, true));
            if (t < Infinity && t - REACH > IN) { posOver = Math.max(posOver, t - REACH); if (!om) om = [+ox.toFixed(2), +y.toFixed(2), +oz.toFixed(2), nx, nz]; }
          }
        }
        if (posOver) { over++; od = Math.max(od, +posOver.toFixed(2)); }
      }
    }
    return { n, hit, miss, over, od, om };
  }

  function probeProp(p) {
    let n = 0, hit = 0; const miss = [];
    if (!p.alive) return { n, hit, miss };
    const base = Math.max(...[0, 2, 4, 6].map((k) => floorAt(p.x + Math.cos(k * Math.PI / 4) * (p.r + OUT), p.z + Math.sin(k * Math.PI / 4) * (p.r + OUT), p.h - 0.3, null)));
    // On a slope the highest floor round the prop sits a few cm above the ground the prop stands on, which moved every
    // sample of a thin-framed bench off its seat (0.45 m) and between its back slats (the bench at -555,-2529 on Dithers Hill:
    // drawn and standing, 0 of 24 samples hit). Sample from the prop's own foot too (p.h minus its height is that floor).
    const own = floorAt(p.x, p.z, p.h - 0.3, null);
    const hs = [base + 0.25, base + 0.45, base + 0.7, base + 1.2];
    if (own < base - 0.02) hs.push(own + 0.25, own + 0.45, own + 0.7, own + 1.2);
    for (let i = hs.length - 1; i >= 0; i--) if (hs[i] >= p.h - 0.05) hs.splice(i, 1);
    // A low prop with something higher beside it (a kerb, a planter): a few heights across what is left of it, not one
    // (one height could fall between a bench's back slats).
    if (!hs.length && p.h - base > 0.3) hs.push(base + (p.h - base) * 0.3, (base + p.h) / 2, p.h - 0.1);
    for (let k = 0; k < 8; k++) {
      const a = (k / 8) * Math.PI * 2, dx = Math.cos(a), dz = Math.sin(a);
      const ox = p.x + dx * (p.r + OUT), oz = p.z + dz * (p.r + OUT);
      for (const y of hs) {
        n++;
        if (ray(p.x + dx * (p.r + REACH), y, p.z + dz * (p.r + REACH), -dx, 0, -dz, p.r + REACH + 0.3, true) < Infinity) hit++;
        else miss.push([+ox.toFixed(2), +y.toFixed(2), +oz.toFixed(2), dx, dz]);
      }
    }
    return { n, hit, miss };
  }

  /** Ground that a car or a person cannot climb (> 0.7 m step) with nothing drawn in front. */
  function groundWalls(x0, z0, x1, z1, step) {
    const out = [], col = G.col;
    for (let x = x0 + step / 2; x < x1; x += step) for (let z = z0 + step / 2; z < z1; z += step) {
      // As a car down here sees it (vehicle.ts sets the hint to its own height): a deck overhead is not ground.
      setHint(terrainAt(x, z) + 0.3);
      const g0 = groundAt(x, z);
      setHint(g0);
      if (g0 < -0.6 || col.pointBlocked(x, z, g0 + 0.5)) { setHint(); continue; }
      for (let k = 0; k < 8; k++) {
        const a = (k / 8) * Math.PI * 2, dx = Math.cos(a), dz = Math.sin(a);
        const qx = x + dx * 1.5, qz = z + dz * 1.5, g1 = groundAt(qx, qz);
        if (g1 - g0 <= 0.7) continue;
        if (col.pointBlocked(qx, qz, g1 - 0.1)) continue;
        // Anything drawn ahead between knee and the higher ground counts (the ground's own rise included).
        let seen = false;
        for (const y of [g0 + 0.35, g0 + 0.65]) if (ray(x, y, z, dx, 0, dz, 2.2, false) < Infinity) seen = true;
        if (!seen) out.push([+x.toFixed(1), +g0.toFixed(2), +z.toFixed(1), +(g1 - g0).toFixed(2), k]);
      }
      setHint();
    }
    return out;
  }

  function solids() {
    const col = G.col;
    return {
      boxes: col.allBoxes.map((b, i) => ({ i, x: (b.x0 + b.x1) / 2, z: (b.z0 + b.z1) / 2, src: b.src ?? '?' })),
      props: (col.allProps ?? []).map((p, i) => ({ i, x: p.x, z: p.z, src: (p.src ?? '?') + ' [' + p.kind + ']' })),
    };
  }
  function box(i) { const b = G.col.allBoxes[i]; return { x0: b.x0, z0: b.z0, x1: b.x1, z1: b.z1, y0: b.y0, y1: b.y1, src: b.src }; }
  function prop(i) { const p = G.col.allProps[i]; return { x: p.x, z: p.z, r: p.r, h: p.h, kind: p.kind, alive: p.alive, src: p.src }; }

  return {
    init, collect, ray, solids, box, prop, groundWalls,
    probeBoxes: (ids) => ids.map((i) => ({ i, ...probeBox(G.col.allBoxes[i]) })),
    probeProps: (ids) => ids.map((i) => ({ i, ...probeProp(G.col.allProps[i]) })),
  };
})();
