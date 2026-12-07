# The Loose Change Lodge (casino and hotel, tools/briefs/casino.md, unit 1: the site and the exterior), by script.
#
#   blender --factory-startup --python tools/blender/casino.py
#   blender --factory-startup --python tools/blender/casino.py -- --no-bake      (vertex occlusion only, no Cycles)
#   (with its window showing, never --background: the owner watches the screen. The work runs in bpy.app.timers steps
#   so the window draws between them; the window closes itself once the files are written. One GPU bake.)
#
# Writes, in public/models (BLD_OUT overrides the folder for a trial):
#   casino.glb      cs_0 (near: stone piers, the heavy timber porte-cochere and its king-post trusses, window frames,
#                   trim, timber gables over the front windows, lanterns' housings, lot lights, roof units), cs_1
#                   (street: the same outline, small parts left out), cs_2 (far: boxes and roofs); cs_lot (asphalt,
#                   paint, walks, curbs, grass: one level); cs_lit_0 and cs_lit_2 (everything that glows: the sign
#                   letters, the marquee bulbs, lanterns, lot lenses; near and far).
#   casino_far.glb  cs_2, cs_lot and cs_lit_2: the whole file the phone preset fetches.
#   casino_o.webp   ambient occlusion of cs_0 baked by Cycles (GPU) into one atlas: cs_0's only UV.
#
# Unit 2, the walk-in interior: `-- --interior` runs tools/blender/casino_interior.py's steps instead (its header lists
# casino_kit.glb, casino_kit_l.webp and src/world/casinoLayout.json). It shares this file's helpers (Mesh, text_into).
#
# Frame: src/world/casinoSite.ts (CS): x east, y up from street level, z south, origin at world (CX, CZ); the front
# wall is z = 0 facing north (-z). B() turns that into Blender's Z-up frame and the glTF exporter turns it back.
#
# Contract with src/world/casino.ts: albedo is the vertex colour (linear). Its ALPHA says what the face is, in tenths:
#   0.0 paint, trim, concrete   0.1 stacked stone   0.2 timber (pine)   0.3 standing-seam metal roof   0.4 window glass
#   0.5 lap siding   0.6 asphalt   0.7 road paint   0.8 grass and beds   0.9 the entrance glass (lit warm inside)
# cs_lit_*: the colour is the light's own; alpha 1.0 a steady light, 0.25 / 0.5 / 0.75 a marquee bulb on chase
# phase 1 / 2 / 3 (casino.ts runs the chase and turns them up at night). Nothing is smoothed.
# After an export, check the files: node tools/models/check.mjs <the .glb files written> (glTF rules + size/triangle budgets in tools/models/budgets.json; must print OK).

import bpy, bmesh, sys, os, json, random, time
from math import sin, cos, pi, radians, sqrt
from mathutils import Vector
from mathutils.bvhtree import BVHTree

ROOT = os.path.normpath(os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', '..'))
OUT = os.environ.get('BLD_OUT') or os.path.join(ROOT, 'public', 'models')
ARGS = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else []
FLAGS = {a for a in ARGS if a.startswith('--')}
AO_N = 2048

# In step with src/world/casinoSite.ts.
BLOCK = dict(x0=-33.5, x1=53.5, z0=-30.5, z1=50.5)
FLOOR = 0.18
CURB = 0.16
HALL = dict(x0=-28.0, x1=28.0, z0=0.0, z1=44.0, eave=7.0)
HOTEL = dict(x0=28.0, x1=50.0, z0=-12.0, z1=40.0, eave=14.4)
PORTE = dict(x0=-7.0, x1=7.0, z0=-16.0, z1=0.0, eave=7.4, ridge=15.2)
PIERS = [(-6, -1.6), (6, -1.6), (-6, -14.4), (6, -14.4)]
PIER = 1.5
DOOR = dict(x0=-2.6, x1=2.6, h=3.2)
VEST = dict(x0=-4.0, x1=4.0, z1=4.0)
SIGN = dict(x=-28.5, z=-26.5)
LAMPS = [(-20, -29.7), (17.5, -29.7), (40, -29.7), (-31.8, -13.75), (52, -20)]

# Colours (sRGB hex).
STONE, STONE_D, CAPSTONE = 0x9c9182, 0x7d7366, 0x8f8b84
PINE, PINE_D, STEEL = 0xc58b52, 0x8f5d33, 0x26272a
SIDING, TRIM, SOFFIT = 0xd3d2ae, 0xece7d6, 0xe2dcc8
ROOF, ROOF_D, MEMB = 0x2f4a3a, 0x24392d, 0x6b6d6e
GLASS, CONC, ASPH, GRASS, PAINT = 0x2b3a44, 0xbdb8ad, 0x3c3d3f, 0x4f6b35, 0xe9e6dc
GOLD, WARM, RED, WHITE = 0xffc65a, 0xfff0c8, 0xd9312b, 0xfff6e8

A_PAINT, A_STONE, A_WOOD, A_ROOF, A_GLASS, A_SIDING, A_ASPH, A_LINE, A_GRASS, A_LOBBY = 0.0, 0.1, 0.2, 0.3, 0.4, 0.5, 0.6, 0.7, 0.8, 0.9


def lin(hex_):
    c = [((hex_ >> s) & 255) / 255 for s in (16, 8, 0)]
    return tuple(x / 12.92 if x <= 0.04045 else ((x + 0.055) / 1.055) ** 2.4 for x in c)


def shade(hex_, k):
    r, g, b = [min(255, int(((hex_ >> s) & 255) * k)) for s in (16, 8, 0)]
    return (r << 16) | (g << 8) | b


def B(x, y, z):
    return (x, -z, y)


class Mesh:
    def __init__(self):
        self.v, self.f, self.c = [], [], []

    def face(self, pts, hex_, a=0.0, n=None):
        if n is not None and len(pts) >= 3:
            cr = Vector((0.0, 0.0, 0.0))
            for k in range(len(pts)):
                p, q = Vector(pts[k]), Vector(pts[(k + 1) % len(pts)])
                cr += Vector(((p.y - q.y) * (p.z + q.z), (p.z - q.z) * (p.x + q.x), (p.x - q.x) * (p.y + q.y)))
            if cr.dot(Vector(n)) < 0: pts = pts[::-1]
        i = len(self.v)
        self.v.extend(pts)
        self.f.append(list(range(i, i + len(pts))))
        self.c.append((lin(hex_) if isinstance(hex_, int) else hex_) + (a,))

    def box(self, x0, x1, y0, y1, z0, z1, hex_, a=0.0, skip=''):
        if x1 < x0: x0, x1 = x1, x0
        if y1 < y0: y0, y1 = y1, y0
        if z1 < z0: z0, z1 = z1, z0
        F = {
            'f': ([(x0, y0, z1), (x1, y0, z1), (x1, y1, z1), (x0, y1, z1)], (0, 0, 1)),
            'k': ([(x1, y0, z0), (x0, y0, z0), (x0, y1, z0), (x1, y1, z0)], (0, 0, -1)),
            'l': ([(x0, y0, z0), (x0, y0, z1), (x0, y1, z1), (x0, y1, z0)], (-1, 0, 0)),
            'r': ([(x1, y0, z1), (x1, y0, z0), (x1, y1, z0), (x1, y1, z1)], (1, 0, 0)),
            't': ([(x0, y1, z1), (x1, y1, z1), (x1, y1, z0), (x0, y1, z0)], (0, 1, 0)),
            'b': ([(x0, y0, z0), (x1, y0, z0), (x1, y0, z1), (x0, y0, z1)], (0, -1, 0)),
        }
        for k, (p, n) in F.items():
            if k not in skip: self.face(p, hex_, a, n)

    def beam(self, p0, p1, w, d, hex_, a=A_WOOD, up=(0, 1, 0), ends=True):
        """A square-cut member from p0 to p1, w wide (sideways) and d deep (toward `up`)."""
        p0, p1 = Vector(p0), Vector(p1)
        ax = (p1 - p0).normalized()
        u = Vector(up); u = (u - ax * u.dot(ax)).normalized()
        s = ax.cross(u).normalized()
        cs = [(-1, -1), (1, -1), (1, 1), (-1, 1)]
        ring = lambda p: [p + s * (w / 2 * a_) + u * (d / 2 * b_) for a_, b_ in cs]
        r0, r1 = ring(p0), ring(p1)
        for k in range(4):
            a0, a1 = r0[k], r0[(k + 1) % 4]; b0, b1 = r1[k], r1[(k + 1) % 4]
            mid = (a0 + a1) / 2 - p0
            self.face([tuple(a0), tuple(a1), tuple(b1), tuple(b0)], hex_, a, tuple(mid))
        if ends:
            self.face([tuple(v) for v in r0], hex_, a, tuple(-ax))
            self.face([tuple(v) for v in r1], hex_, a, tuple(ax))

    def frustum(self, cx, cz, r0, r1, y0, y1, hex_, a, top=True):
        """A square tapering pier, half-widths r0 at y0 to r1 at y1."""
        c0 = [(cx - r0, cz - r0), (cx + r0, cz - r0), (cx + r0, cz + r0), (cx - r0, cz + r0)]
        c1 = [(cx - r1, cz - r1), (cx + r1, cz - r1), (cx + r1, cz + r1), (cx - r1, cz + r1)]
        for k in range(4):
            (ax, az), (bx, bz) = c0[k], c0[(k + 1) % 4]
            (dx, dz), (ex, ez) = c1[k], c1[(k + 1) % 4]
            self.face([(ax, y0, az), (bx, y0, bz), (ex, y1, ez), (dx, y1, dz)], hex_, a, ((ax + bx) / 2 - cx, 0, (az + bz) / 2 - cz))
        if top: self.face([(x, y1, z) for x, z in c1], hex_, a, (0, 1, 0))

    def to_object(self, name, coll):
        me = bpy.data.meshes.new(name)
        me.from_pydata([B(*p) for p in self.v], [], self.f)
        me.update()
        att = me.color_attributes.new('Col', 'FLOAT_COLOR', 'CORNER')
        flat = []
        for poly, col in zip(me.polygons, self.c):
            for _ in range(poly.loop_total): flat.extend(col)
        att.data.foreach_set('color', flat)
        me.color_attributes.active_color = att
        ob = bpy.data.objects.new(name, me)
        coll.objects.link(ob)
        return ob


def _font():
    for f in ('ariblk.ttf', 'arialbd.ttf'):
        p = os.path.join('C:/Windows/Fonts', f)
        if os.path.exists(p): return bpy.data.fonts.load(p)
    return None


FONT = None


def text_into(m, s, height, maxw, place, face_hex, side_hex, a=0.0, extrude=0.04, res=2):
    """Extruded letters into m. place(tx, ty, tz) maps text space (x right, y up, z toward the reader, centred) into
    the casino frame; cap height `height`, at most `maxw` wide."""
    global FONT
    if FONT is None: FONT = _font()
    cu = bpy.data.curves.new('txt', 'FONT'); cu.body = s
    if FONT: cu.font = FONT
    cu.size = 1.0; cu.extrude = extrude; cu.resolution_u = res; cu.align_x = 'CENTER'; cu.align_y = 'CENTER'
    ob = bpy.data.objects.new('txt', cu); bpy.context.scene.collection.objects.link(ob)
    dg = bpy.context.evaluated_depsgraph_get(); eo = ob.evaluated_get(dg); me = eo.to_mesh()
    xs = [v.co.x for v in me.vertices]; ys = [v.co.y for v in me.vertices]
    k = min(height / max(1e-6, max(ys) - min(ys)), maxw / max(1e-6, max(xs) - min(xs)))
    cx, cy = (max(xs) + min(xs)) / 2, (max(ys) + min(ys)) / 2
    for p in me.polygons:
        pts = [me.vertices[i].co for i in p.vertices]
        m.face([place((v.x - cx) * k, (v.y - cy) * k, v.z) for v in pts], face_hex if abs(p.normal.z) > 0.7 else side_hex, a)
    eo.to_mesh_clear(); bpy.data.objects.remove(ob); bpy.data.curves.remove(cu)


# ── Pieces ───────────────────────────────────────────────────────────────────

def wall_bands(lod):
    """Horizontal bands of a lodge wall: stone wainscot, lap siding, a trim board under the eave."""
    return [(FLOOR, 1.3, STONE, A_STONE), (1.3, 1.42, TRIM, A_PAINT)] if lod < 2 else [(FLOOR, 1.3, STONE, A_STONE)]


def wall_z(m, z, x0, x1, y0, y1, nz, lod, holes=()):
    """A wall in the plane z, facing nz, with rectangular holes (x0, x1, y0, y1) cut out (as strips around them)."""
    xs = sorted({x0, x1} | {h[0] for h in holes} | {h[1] for h in holes})
    for a, b in zip(xs, xs[1:]):
        hs = [h for h in holes if h[0] <= a + 1e-6 and h[1] >= b - 1e-6]
        spans, y = [], y0
        for h in sorted(hs, key=lambda h: h[2]): spans.append((y, h[2])); y = h[3]
        spans.append((y, y1))
        for s0, s1 in spans:
            if s1 - s0 > 1e-4: band_z(m, z, a, b, s0, s1, nz, lod)


def band_z(m, z, a, b, s0, s1, nz, lod):
    for y0, y1, col, al in wall_bands(lod) + [(1.42 if lod < 2 else 1.3, 99, SIDING, A_SIDING)]:
        lo, hi = max(y0, s0), min(y1, s1)
        if hi - lo > 1e-4: m.face([(a, lo, z), (b, lo, z), (b, hi, z), (a, hi, z)], col, al, (0, 0, nz))


def wall_x(m, x, z0, z1, y0, y1, nx, lod, holes=()):
    zs = sorted({z0, z1} | {h[0] for h in holes} | {h[1] for h in holes})
    for a, b in zip(zs, zs[1:]):
        hs = [h for h in holes if h[0] <= a + 1e-6 and h[1] >= b - 1e-6]
        spans, y = [], y0
        for h in sorted(hs, key=lambda h: h[2]): spans.append((y, h[2])); y = h[3]
        spans.append((y, y1))
        for s0, s1 in spans:
            if s1 - s0 > 1e-4:
                for yy0, yy1, col, al in wall_bands(lod) + [(1.42 if lod < 2 else 1.3, 99, SIDING, A_SIDING)]:
                    lo, hi = max(yy0, s0), min(yy1, s1)
                    if hi - lo > 1e-4: m.face([(x, lo, a), (x, lo, b), (x, hi, b), (x, hi, a)], col, al, (nx, 0, 0))


def window_z(m, x0, x1, y0, y1, z, nz, lod, glass_a=A_GLASS, mull=0):
    """Glass set 0.12 back from the wall plane z (wall faces nz), white frame, sill, reveals."""
    zi = z - nz * 0.12
    m.face([(x0, y0, zi), (x1, y0, zi), (x1, y1, zi), (x0, y1, zi)], GLASS, glass_a, (0, 0, nz))
    if lod >= 2: return
    for (a, b) in ((x0, x0), (x1, x1)): m.face([(a, y0, z), (a, y0, zi), (a, y1, zi), (a, y1, z)], TRIM, 0.0, (1 if a == x0 else -1, 0, 0))
    m.face([(x0, y1, z), (x1, y1, z), (x1, y1, zi), (x0, y1, zi)], TRIM, 0.0, (0, -1, 0))
    if lod == 0:
        f = 0.09
        m.box(x0 - f, x1 + f, y1, y1 + f, min(z, z + nz * 0.04), max(z, z + nz * 0.04), TRIM)
        m.box(x0 - f, x0, y0, y1, min(z, z + nz * 0.04), max(z, z + nz * 0.04), TRIM, skip='tb')
        m.box(x1, x1 + f, y0, y1, min(z, z + nz * 0.04), max(z, z + nz * 0.04), TRIM, skip='tb')
        m.box(x0 - 0.12, x1 + 0.12, y0 - 0.08, y0, min(z - nz * 0.1, z + nz * 0.08), max(z - nz * 0.1, z + nz * 0.08), TRIM)
        for k in range(1, mull + 1):
            xm = x0 + (x1 - x0) * k / (mull + 1)
            m.box(xm - 0.04, xm + 0.04, y0, y1, min(zi, zi + nz * 0.05), max(zi, zi + nz * 0.05), TRIM, skip='tb')
        ym = y0 + (y1 - y0) * 0.62
        m.box(x0, x1, ym - 0.035, ym + 0.035, min(zi, zi + nz * 0.05), max(zi, zi + nz * 0.05), TRIM)


def window_x(m, z0, z1, y0, y1, x, nx, lod, glass_a=A_GLASS):
    xi = x - nx * 0.12
    m.face([(xi, y0, z0), (xi, y0, z1), (xi, y1, z1), (xi, y1, z0)], GLASS, glass_a, (nx, 0, 0))
    if lod >= 2: return
    for c in (z0, z1): m.face([(x, y0, c), (xi, y0, c), (xi, y1, c), (x, y1, c)], TRIM, 0.0, (0, 0, 1 if c == z0 else -1))
    m.face([(x, y1, z0), (x, y1, z1), (xi, y1, z1), (xi, y1, z0)], TRIM, 0.0, (0, -1, 0))
    if lod == 0:
        f = 0.09
        xa, xb = min(x, x + nx * 0.04), max(x, x + nx * 0.04)
        m.box(xa, xb, y1, y1 + f, z0 - f, z1 + f, TRIM)
        m.box(xa, xb, y0, y1, z0 - f, z0, TRIM, skip='tb'); m.box(xa, xb, y0, y1, z1, z1 + f, TRIM, skip='tb')
        m.box(min(x - nx * 0.1, x + nx * 0.08), max(x - nx * 0.1, x + nx * 0.08), y0 - 0.08, y0, z0 - 0.12, z1 + 0.12, TRIM)
        ym = y0 + (y1 - y0) * 0.62
        m.box(min(xi, xi + nx * 0.05), max(xi, xi + nx * 0.05), ym - 0.035, ym + 0.035, z0, z1, TRIM)


def gable_roof_z(m, x0, x1, z0, z1, ye, ridge, lod, ov=0.9, front=True, back=True, infill=SIDING, infill_a=A_SIDING):
    """A gable roof over x0..x1 (ridge along z, from z0 to z1), eave at ye at the walls, ridge height `ridge`.
    Roof planes overhang ov at the eaves and the gable ends; the gable-end triangles are walled with `infill`."""
    xm = (x0 + x1) / 2; hw = (x1 - x0) / 2
    k = (ridge - ye) / hw
    ex0, ex1, ey = x0 - ov, x1 + ov, ye - ov * k
    za, zb = z0 - ov, z1 + ov
    t = 0.22
    for (ex, nx) in ((ex0, -1), (ex1, 1)):
        m.face([(ex, ey, za), (ex, ey, zb), (xm, ridge, zb), (xm, ridge, za)], ROOF, A_ROOF, (nx * k, 1, 0))
        if lod < 2:
            m.face([(ex, ey - t, za), (ex, ey - t, zb), (xm, ridge - t, zb), (xm, ridge - t, za)], SOFFIT if infill != PINE else PINE, A_WOOD if infill == PINE else A_PAINT, (-nx * k, -1, 0))
            m.face([(ex, ey - t, za), (ex, ey - t, zb), (ex, ey, zb), (ex, ey, za)], TRIM, 0.0, (nx, 0, 0))
    for (zz, nz, on) in ((z0, -1, front), (z1, 1, back)):
        if on: m.face([(x0, ye, zz), (x1, ye, zz), (xm, ridge, zz)], infill, infill_a, (0, 0, nz))
        if lod < 2:
            ze = za if nz < 0 else zb
            for (ex, sx) in ((ex0, -1), (ex1, 1)):
                # Barge boards on the overhang, and the rake's underside.
                m.beam((ex, ey - t / 2, ze), (xm, ridge - t / 2 + 0.05, ze), t + 0.18, 0.12, TRIM if infill != PINE else PINE, A_PAINT if infill != PINE else A_WOOD, up=(0, 0, nz), ends=False)
    if lod < 2:
        m.box(xm - 0.12, xm + 0.12, ridge - 0.02, ridge + 0.14, za, zb, ROOF_D, A_ROOF, skip='b')


def king_truss(m, xm, hw, ye, ridge, z, lod, member=0.28, depth=0.32):
    """A heavy timber king-post truss in the plane z: tie beam, principal rafters, king post, two struts, black plates."""
    k = (ridge - ye) / hw
    m.beam((xm - hw, ye, z), (xm + hw, ye, z), depth, member + 0.06, PINE, up=(0, 1, 0))
    for s in (-1, 1):
        m.beam((xm + s * hw, ye + 0.1, z), (xm, ridge - 0.05, z), depth, member, PINE, up=(0, 1, 0))
    m.beam((xm, ye, z), (xm, ridge - 0.1, z), depth, member, PINE, up=(0, 0, 1))
    if lod == 0:
        for s in (-1, 1):
            m.beam((xm + s * 0.12, ye + (ridge - ye) * 0.18, z), (xm + s * hw * 0.52, ye + (ridge - ye) * 0.52 * (1 - 0.0) - 0.05 + 0.0 * k, z), depth * 0.9, member * 0.8, PINE_D, up=(0, 1, 0))
        # Black steel plates at the heel joints and the king post's foot.
        for px, py in ((xm - hw + 0.5, ye + 0.15), (xm + hw - 0.5, ye + 0.15), (xm, ye + 0.3)):
            for sz in (-1, 1):
                zz = z + sz * (depth / 2 + 0.012)
                m.face([(px - 0.42, py - 0.32, zz), (px + 0.42, py - 0.32, zz), (px + 0.42, py + 0.32, zz), (px - 0.42, py + 0.32, zz)], STEEL, 0.0, (0, 0, sz))


def hip_flat(m, x0, x1, z0, z1, ye, rise, slope, lod, ov=1.0):
    """A truncated hip: four planes from the eave (overhang ov) up `rise` at `slope`, then a flat membrane top."""
    ey = ye - ov * slope
    i = ov + rise / slope
    o = [(x0 - ov, z0 - ov), (x1 + ov, z0 - ov), (x1 + ov, z1 + ov), (x0 - ov, z1 + ov)]
    t = [(x0 - ov + i, z0 - ov + i), (x1 + ov - i, z0 - ov + i), (x1 + ov - i, z1 + ov - i), (x0 - ov + i, z1 + ov - i)]
    ty = ey + (i) * slope
    ns = [(0, slope, -1), (1, slope, 0), (0, slope, 1), (-1, slope, 0)]
    for k in range(4):
        a, b = o[k], o[(k + 1) % 4]; c, d = t[(k + 1) % 4], t[k]
        m.face([(a[0], ey, a[1]), (b[0], ey, b[1]), (c[0], ty, c[1]), (d[0], ty, d[1])], ROOF, A_ROOF, ns[k])
        if lod < 2:
            m.face([(a[0], ey - 0.25, a[1]), (b[0], ey - 0.25, b[1]), (b[0], ey, b[1]), (a[0], ey, a[1])], TRIM, 0.0, (ns[k][0], 0, ns[k][2]))
            # Soffit under the overhang.
            ia = (a[0] + (1 if a[0] < (x0 + x1) / 2 else -1) * ov, a[1] + (1 if a[1] < (z0 + z1) / 2 else -1) * ov)
            ib = (b[0] + (1 if b[0] < (x0 + x1) / 2 else -1) * ov, b[1] + (1 if b[1] < (z0 + z1) / 2 else -1) * ov)
            m.face([(a[0], ey - 0.25, a[1]), (b[0], ey - 0.25, b[1]), (ib[0], ye - 0.25, ib[1]), (ia[0], ye - 0.25, ia[1])], SOFFIT, 0.0, (0, -1, 0))
        if lod == 0:
            # Hip caps.
            m.beam((a[0], ey + 0.06, a[1]), (d[0], ty + 0.06, d[1]), 0.22, 0.1, ROOF_D, A_ROOF, up=(0, 1, 0))
    m.face([(p[0], ty - 0.02, p[1]) for p in t], MEMB, 0.0, (0, 1, 0))
    return ty, t


# ── The building ─────────────────────────────────────────────────────────────

def hall(m, lod):
    H = HALL; x0, x1, z0, z1, ye = H['x0'], H['x1'], H['z0'], H['z1'], H['eave']
    # Plinth.
    m.box(x0 - 0.25, x1 + 0.25, CURB, FLOOR, z0 - 0.25, z1 + 0.25, CONC, 0.0, skip='b')
    # Front wall: the doorway, French windows in pairs, big windows under the two timber gables.
    wins = []
    for cx in (-24.5, -21.0, -11.5, -8.5, 8.5, 11.5, 21.0, 24.5): wins.append((cx - 0.8, cx + 0.8, 1.45, 3.6))
    for cx in (-16.0, 16.0): wins.append((cx - 2.0, cx + 2.0, 1.45, 4.8))
    holes = [(DOOR['x0'], DOOR['x1'], FLOOR, DOOR['h'])] + wins
    wall_z(m, z0, x0, x1, FLOOR, ye, -1, lod, holes)
    for (a, b, c, d) in wins: window_z(m, a, b, c, d, z0, -1, lod, A_GLASS, mull=2 if b - a > 3 else 1)
    # Back wall with a service door and a roll-up door; the west end with three windows; the east end beyond the hotel.
    wall_z(m, z1, x0, x1, FLOOR, ye, 1, lod, [(14, 18, FLOOR, 4.0), (8, 9.1, FLOOR, 2.4)])
    m.face([(14, FLOOR, z1 + 0.02), (18, FLOOR, z1 + 0.02), (18, 4.0, z1 + 0.02), (14, 4.0, z1 + 0.02)], 0xb9b7ae, 0.0, (0, 0, 1))
    m.face([(8, FLOOR, z1 + 0.02), (9.1, FLOOR, z1 + 0.02), (9.1, 2.4, z1 + 0.02), (8, 2.4, z1 + 0.02)], 0x6e7469, 0.0, (0, 0, 1))
    if lod == 0:
        for k in range(8): m.box(14, 18, 0.6 + k * 0.45, 0.63 + k * 0.45, z1 + 0.02, z1 + 0.05, 0x9a988f, skip='b')
    ww = [(zc - 0.8, zc + 0.8, 1.45, 3.6) for zc in (8, 20, 32)]
    wall_x(m, x0, z0, z1, FLOOR, ye, -1, lod, ww)
    for (a, b, c, d) in ww: window_x(m, a, b, c, d, x0, -1, lod)
    wall_x(m, x1, HOTEL['z1'], z1, FLOOR, ye, 1, lod)
    # The vestibule behind the doorway: side walls, ceiling, the inner glass doors lit from the gaming floor.
    V = VEST
    if lod < 2:
        m.face([(V['x0'], FLOOR, z0), (V['x0'], FLOOR, V['z1']), (V['x0'], 3.4, V['z1']), (V['x0'], 3.4, z0)], 0xcfc6b0, 0.0, (1, 0, 0))
        m.face([(V['x1'], FLOOR, z0), (V['x1'], FLOOR, V['z1']), (V['x1'], 3.4, V['z1']), (V['x1'], 3.4, z0)], 0xcfc6b0, 0.0, (-1, 0, 0))
        m.face([(V['x0'], 3.4, z0), (V['x1'], 3.4, z0), (V['x1'], 3.4, V['z1']), (V['x0'], 3.4, V['z1'])], 0xd8d0bc, 0.0, (0, -1, 0))
        m.face([(V['x0'], FLOOR + 0.01, z0), (V['x1'], FLOOR + 0.01, z0), (V['x1'], FLOOR + 0.01, V['z1']), (V['x0'], FLOOR + 0.01, V['z1'])], 0x5a2a2a, 0.0, (0, 1, 0))
        for xa, xb in ((V['x0'], DOOR['x0']), (DOOR['x1'], V['x1'])):
            m.face([(xa, FLOOR, z0 + 0.02), (xb, FLOOR, z0 + 0.02), (xb, 3.4, z0 + 0.02), (xa, 3.4, z0 + 0.02)], 0xcfc6b0, 0.0, (0, 0, 1))
        m.face([(DOOR['x0'], DOOR['h'], z0), (DOOR['x1'], DOOR['h'], z0), (DOOR['x1'], DOOR['h'], z0 + 0.3), (DOOR['x0'], DOOR['h'], z0 + 0.3)], TRIM, 0.0, (0, -1, 0))
        m.face([(DOOR['x0'], 3.4, z0 + 0.02), (DOOR['x1'], 3.4, z0 + 0.02), (DOOR['x1'], DOOR['h'], z0 + 0.02), (DOOR['x0'], DOOR['h'], z0 + 0.02)], 0xcfc6b0, 0.0, (0, 0, 1))
    m.face([(V['x0'], FLOOR, V['z1']), (V['x1'], FLOOR, V['z1']), (V['x1'], 3.4, V['z1']), (V['x0'], 3.4, V['z1'])], 0xffd9a0, A_LOBBY, (0, 0, -1))
    if lod == 0:
        for xm in (-3.0, -1.5, 0.0, 1.5, 3.0): m.box(xm - 0.05, xm + 0.05, FLOOR, 3.4, V['z1'] - 0.08, V['z1'], 0x2a2724, skip='tb')
        m.box(V['x0'], V['x1'], 2.6, 2.7, V['z1'] - 0.08, V['z1'], 0x2a2724)
        # Door frames in the doorway: bronze jambs and a transom.
        for xj in (DOOR['x0'], DOOR['x1']): m.box(xj - 0.07, xj + 0.07, FLOOR, DOOR['h'], z0 - 0.05, z0 + 0.12, 0x2a2724)
        m.box(DOOR['x0'], DOOR['x1'], DOOR['h'] - 0.12, DOOR['h'], z0 - 0.05, z0 + 0.12, 0x2a2724)
    # The roof: a truncated hip, green standing seam; units on the flat top.
    ty, top = hip_flat(m, x0, x1, z0, z1, ye, 3.6, 0.42, lod)
    if lod < 2:
        rnd = random.Random(7)
        for _ in range(6 if lod == 0 else 3):
            ux, uz = rnd.uniform(-16, 14), rnd.uniform(14, 30)
            m.box(ux, ux + 3.0, ty, ty + 1.5, uz, uz + 2.0, 0xb4b5b0, skip='b')
            if lod == 0: m.box(ux + 0.4, ux + 2.6, ty + 1.5, ty + 1.62, uz + 0.3, uz + 1.7, 0x8e908c, skip='b')
    # Two timber gables over the big front windows (king-post trusses over glass, as the real lodge has).
    for cx in (-16.0, 16.0):
        gx0, gx1, ge, gr = cx - 2.9, cx + 2.9, ye - 0.3, ye + 3.6
        gable_roof_z(m, gx0, gx1, z0 - 1.6, z0 + 2.5, ge, gr, lod, ov=0.5, back=False, infill=SIDING if lod < 2 else SIDING)
        if lod < 2:
            # Side cheeks down to the wall.
            for sx in (gx0, gx1):
                m.face([(sx, ge, z0 - 1.6), (sx, ge, z0), (sx, ge + 0.01, z0), (sx, ge + 0.01, z0 - 1.6)], SIDING, A_SIDING, (1 if sx > cx else -1, 0, 0))
            king_truss(m, cx, 2.9, ge, gr - 0.35, z0 - 1.75, lod, member=0.22, depth=0.24)
            for sx in (gx0 + 0.15, gx1 - 0.15):
                m.beam((sx, FLOOR + 0.0, z0 - 1.7), (sx, ge, z0 - 1.7), 0.26, 0.26, PINE, up=(0, 0, 1))
                if lod == 0: m.box(sx - 0.3, sx + 0.3, CURB, 0.9, z0 - 2.0, z0 - 1.4, STONE, A_STONE)


def hotel(m, lod):
    H = HOTEL; x0, x1, z0, z1, ye = H['x0'], H['x1'], H['z0'], H['z1'], H['eave']
    m.box(x0 - 0.25, x1 + 0.25, CURB, FLOOR, z0 - 0.25, z1 + 0.25, CONC, 0.0, skip='b')
    G = 4.6       # ground floor (lobby, restaurant) in stone to its top
    floors = [G, G + 3.3, G + 6.6]
    def rooms_z(z, nz):
        holes, ws = [], []
        for k in range(5):
            cx = x0 + 2.2 + k * 4.4
            for fy in floors: ws.append((cx - 0.8, cx + 0.8, fy + 0.85, fy + 2.45))
        return ws
    def rooms_x(x, nx):
        ws = []
        zc = z0 + 2.0
        while zc < z1 - 1.0:
            if not (x == x0 and zc < HALL['z0'] + 1e-6 and False):
                for fy in floors: ws.append((zc - 0.75, zc + 0.75, fy + 0.85, fy + 2.45))
            zc += 3.6
        return ws
    # North end (toward the street): the hotel door under a timber canopy, lobby windows, rooms above.
    nw = rooms_z(z0, -1)
    lob = [(30.0, 34.0, 1.2, 3.8), (44.0, 48.0, 1.2, 3.8)]
    door = (36.5, 41.5, FLOOR, 3.4)
    def stone_wall_z(z, nz, holes):
        # Stone to the top of the ground floor, siding above (bands by height).
        xs = sorted({x0, x1} | {h[0] for h in holes} | {h[1] for h in holes})
        for a, b in zip(xs, xs[1:]):
            hs = sorted([h for h in holes if h[0] <= a + 1e-6 and h[1] >= b - 1e-6], key=lambda h: h[2])
            y = FLOOR; spans = []
            for h in hs: spans.append((y, h[2])); y = h[3]
            spans.append((y, ye))
            for s0, s1 in spans:
                for y0b, y1b, col, al in ((FLOOR, G, STONE, A_STONE), (G, G + 0.2, TRIM, 0.0), (G + 0.2, ye, SIDING, A_SIDING)):
                    lo, hi = max(y0b, s0), min(y1b, s1)
                    if hi - lo > 1e-4: m.face([(a, lo, z), (b, lo, z), (b, hi, z), (a, hi, z)], col, al, (0, 0, nz))
    def stone_wall_x(x, nx, holes):
        zs = sorted({z0, z1} | {h[0] for h in holes} | {h[1] for h in holes})
        for a, b in zip(zs, zs[1:]):
            hs = sorted([h for h in holes if h[0] <= a + 1e-6 and h[1] >= b - 1e-6], key=lambda h: h[2])
            y = FLOOR; spans = []
            for h in hs: spans.append((y, h[2])); y = h[3]
            spans.append((y, ye))
            for s0, s1 in spans:
                for y0b, y1b, col, al in ((FLOOR, G, STONE, A_STONE), (G, G + 0.2, TRIM, 0.0), (G + 0.2, ye, SIDING, A_SIDING)):
                    lo, hi = max(y0b, s0), min(y1b, s1)
                    if hi - lo > 1e-4: m.face([(x, lo, a), (x, lo, b), (x, hi, b), (x, hi, a)], col, al, (nx, 0, 0))
    stone_wall_z(z0, -1, nw + lob + [door])
    for w in nw: window_z(m, *w, z0, -1, lod)
    for w in lob: window_z(m, *w, z0, -1, lod, A_LOBBY if False else A_GLASS, mull=2)
    m.face([(door[0], FLOOR, z0 + 0.15), (door[1], FLOOR, z0 + 0.15), (door[1], door[3], z0 + 0.15), (door[0], door[3], z0 + 0.15)], 0xffd9a0, A_LOBBY, (0, 0, -1))
    if lod < 2:
        for xa in (door[0], door[1]): m.face([(xa, FLOOR, z0), (xa, FLOOR, z0 + 0.15), (xa, door[3], z0 + 0.15), (xa, door[3], z0)], STONE_D, A_STONE, (1 if xa == door[0] else -1, 0, 0))
        m.face([(door[0], door[3], z0), (door[1], door[3], z0), (door[1], door[3], z0 + 0.15), (door[0], door[3], z0 + 0.15)], TRIM, 0.0, (0, -1, 0))
    if lod == 0:
        for xm in (37.75, 39.0, 40.25): m.box(xm - 0.05, xm + 0.05, FLOOR, door[3], z0 + 0.08, z0 + 0.15, 0x2a2724, skip='tb')
    # Canopy over the hotel door: timber posts on stone bases, a small gable.
    gable_roof_z(m, 35.5, 42.5, z0 - 4.5, z0, 4.2, 6.6, lod, ov=0.4, back=False, infill=PINE, infill_a=A_WOOD)
    for px in (35.8, 42.2):
        m.box(px - 0.4, px + 0.4, CURB, 1.2, z0 - 4.6, z0 - 3.8, STONE, A_STONE)
        if lod < 2: m.beam((px, 1.2, z0 - 4.2), (px, 4.2, z0 - 4.2), 0.3, 0.3, PINE, up=(0, 0, 1))
    if lod < 2: king_truss(m, 39.0, 3.5, 4.2, 6.3, z0 - 4.6, lod, member=0.2, depth=0.22)
    # South end, long sides.
    stone_wall_z(z1, 1, rooms_z(z1, 1))
    for w in rooms_z(z1, 1): window_z(m, *w, z1, 1, lod)
    wE = rooms_x(x1, 1) + [(zc - 1.6, zc + 1.6, 1.2, 3.8) for zc in (2.0, 12.0, 22.0)]
    stone_wall_x(x1, 1, wE)
    for w in wE: window_x(m, *w, x1, 1, lod)
    # The west side faces the gaming hall's roof: rooms only above the hall's eave, glass at the ground floor's front.
    wW = [w for w in rooms_x(x0, -1) if w[2] > HALL['eave'] or w[1] < HALL['z0']]
    stone_wall_x(x0, -1, wW)
    for w in wW: window_x(m, *w, x0, -1, lod)
    # Balconies on the upper floors: a timber deck on brackets, a railing of posts and rails (the near level has the posts).
    if lod < 2:
        def balcony_x(zc, fy, x, nx):
            xa, xb = sorted((x, x + nx * 1.15))
            m.box(xa, xb, fy - 0.05, fy + 0.1, zc - 1.0, zc + 1.0, PINE_D, A_WOOD)
            xr = x + nx * 1.1
            m.box(min(xr, xr - nx * 0.06), max(xr, xr - nx * 0.06), fy + 0.95, fy + 1.02, zc - 1.0, zc + 1.0, PINE, A_WOOD)
            for zz in (zc - 0.97, zc + 0.97): m.box(xa, xb, fy + 0.95, fy + 1.02, zz - 0.03, zz + 0.03, PINE, A_WOOD)
            m.face([(xr - nx * 0.03, fy + 0.1, zc - 0.97), (xr - nx * 0.03, fy + 0.1, zc + 0.97), (xr - nx * 0.03, fy + 0.95, zc + 0.97), (xr - nx * 0.03, fy + 0.95, zc - 0.97)], PINE_D, A_WOOD, (nx, 0, 0))
            if lod == 0:
                for zz in (zc - 0.7, zc + 0.7): m.beam((x, fy - 0.6, zz), (x + nx * 0.9, fy - 0.05, zz), 0.1, 0.1, PINE_D, A_WOOD, up=(0, 1, 0), ends=False)
        def balcony_z(xc, fy, z, nz):
            za_, zb_ = sorted((z, z + nz * 1.15))
            m.box(xc - 1.0, xc + 1.0, fy - 0.05, fy + 0.1, za_, zb_, PINE_D, A_WOOD)
            zr = z + nz * 1.1
            m.box(xc - 1.0, xc + 1.0, fy + 0.95, fy + 1.02, min(zr, zr - nz * 0.06), max(zr, zr - nz * 0.06), PINE, A_WOOD)
            for xx in (xc - 0.97, xc + 0.97): m.box(xx - 0.03, xx + 0.03, fy + 0.95, fy + 1.02, za_, zb_, PINE, A_WOOD)
            m.face([(xc - 0.97, fy + 0.1, zr - nz * 0.03), (xc + 0.97, fy + 0.1, zr - nz * 0.03), (xc + 0.97, fy + 0.95, zr - nz * 0.03), (xc - 0.97, fy + 0.95, zr - nz * 0.03)], PINE_D, A_WOOD, (0, 0, nz))
            if lod == 0:
                for xx in (xc - 0.7, xc + 0.7): m.beam((xx, fy - 0.6, z), (xx, fy - 0.05, z + nz * 0.9), 0.1, 0.1, PINE_D, A_WOOD, up=(0, 1, 0), ends=False)
        for fy in floors[1:]:
            zc = z0 + 2.0
            while zc < z1 - 1.0:
                balcony_x(zc, fy, x1, 1); zc += 3.6
            for k in range(5):
                cx = x0 + 2.2 + k * 4.4
                balcony_z(cx, fy, z1, 1)
                if k not in (2,): balcony_z(cx, fy, z0, -1)
    # Trim bands at the floor lines.
    if lod < 2:
        for fy in floors[1:]:
            m.box(x0 - 0.05, x1 + 0.05, fy - 0.06, fy + 0.06, z0 - 0.05, z0, TRIM, skip='b')
            m.box(x0 - 0.05, x1 + 0.05, fy - 0.06, fy + 0.06, z1, z1 + 0.05, TRIM, skip='b')
            m.box(x1, x1 + 0.05, fy - 0.06, fy + 0.06, z0, z1, TRIM, skip='b')
    # Gable roof, ridge north-south, its north gable with a big timber truss facing the street.
    ridge = ye + 5.6
    gable_roof_z(m, x0, x1, z0, z1, ye, ridge, lod, ov=1.0)
    if lod < 2:
        king_truss(m, (x0 + x1) / 2, (x1 - x0) / 2 - 0.2, ye + 0.05, ridge - 0.5, z0 - 0.35, lod, member=0.3, depth=0.3)
        # A round window in each gable.
        for zz, nz in ((z0, -1), (z1, 1)):
            m.face([(37.9, ye + 1.4, zz + nz * 0.02), (40.1, ye + 1.4, zz + nz * 0.02), (40.1, ye + 3.1, zz + nz * 0.02), (37.9, ye + 3.1, zz + nz * 0.02)], GLASS, A_GLASS, (0, 0, nz))


def porte(m, lod):
    P = PORTE; ye, rg = P['eave'], P['ridge']
    za, zb = P['z0'] - 0.9, P['z1']
    hw = 8.3                     # half-span of the roof at the eave line
    ey = ye - 0.6
    k = (rg - ey) / hw
    # Stone piers (tapered), cap stones, timber posts with black steel straps.
    for (px, pz) in PIERS:
        m.frustum(px, pz, PIER / 2 + 0.12, PIER / 2 - 0.05, CURB, 5.0, STONE, A_STONE, top=False)
        if lod < 2:
            m.box(px - 0.88, px + 0.88, 0.12 + 0.0, 0.5, pz - 0.88, pz + 0.88, STONE_D, A_STONE, skip='b') if lod == 0 else None
            m.box(px - 0.92, px + 0.92, 5.0, 5.28, pz - 0.92, pz + 0.92, CAPSTONE, 0.0, skip='b')
            m.box(px - 0.3, px + 0.3, 5.28, ye - 0.25, pz - 0.3, pz + 0.3, PINE, A_WOOD, skip='b')
            if lod == 0:
                for yy in (5.45, ye - 0.6):
                    m.box(px - 0.32, px + 0.32, yy, yy + 0.18, pz - 0.32, pz + 0.32, STEEL, 0.0)
        else:
            m.box(px - 0.3, px + 0.3, 5.0, ye, pz - 0.3, pz + 0.3, PINE, A_WOOD, skip='b')
    # Beams: two along z over the piers, ties across x.
    for sx in (-6.0, 6.0): m.beam((sx, ye - 0.05, za + 0.5), (sx, ye - 0.05, zb), 0.42, 0.6, PINE, up=(0, 1, 0))
    for zz in (PIERS[0][1], PIERS[2][1]): m.beam((-hw + 0.6, ye - 0.05, zz), (hw - 0.6, ye - 0.05, zz), 0.42, 0.6, PINE, up=(0, 1, 0))
    # The roof: green metal on top, a timber ceiling under it, deep timber fascia on the rakes.
    t = 0.3
    for (sx) in (-1, 1):
        e = sx * hw
        m.face([(e, ey, za), (e, ey, zb), (0, rg, zb), (0, rg, za)], ROOF, A_ROOF, (sx * k, 1, 0))
        m.face([(e, ey - t, za), (e, ey - t, zb), (0, rg - t, zb), (0, rg - t, za)], PINE, A_WOOD, (-sx * k, -1, 0))
        m.face([(e, ey - t, za), (e, ey - t, zb), (e, ey, zb), (e, ey, za)], PINE_D, A_WOOD, (sx, 0, 0))
        m.beam((e, ey - t / 2, za - 0.05), (0, rg - t / 2 + 0.1, za - 0.05), t + 0.35, 0.2, PINE_D, A_WOOD, up=(0, 0, -1))
        if lod == 0:
            # Purlins under the ceiling, rafter tails at the eave.
            for f in (0.25, 0.5, 0.75):
                px, py = e * (1 - f), ey + (rg - ey) * f - t - 0.12
                m.beam((px, py, za + 0.3), (px, py, zb), 0.22, 0.24, PINE_D, up=(-sx * k, -1, 0) and (0, 1, 0))
    m.box(-0.14, 0.14, rg - 0.05, rg + 0.14, za, zb, ROOF_D, A_ROOF, skip='b')
    m.face([(-hw, ey, zb), (hw, ey, zb), (0, rg, zb)], SIDING, A_SIDING, (0, 0, 1))
    # Trusses: two open king-post trusses (front and over the back piers), more inside when near.
    for zz in ([za + 0.45, P['z0'] + 1.6, -8.0, PIERS[0][1]] if lod == 0 else [za + 0.45, PIERS[0][1]] if lod == 1 else []):
        king_truss(m, 0, hw - 0.9, ye + 0.05, rg - 0.9, zz, lod, member=0.34, depth=0.34)
    if lod == 0:
        # Fan struts in the open front gable, as on the real entry: a sunburst of short members.
        for a in range(5):
            th = radians(30 + a * 30)
            p0 = (0, ye + 1.3, za + 0.45); p1 = (cos(th) * 3.2, ye + 1.3 + sin(th) * 3.0, za + 0.45)
            if abs(p1[0]) > 0.3: m.beam(p0, p1, 0.18, 0.18, PINE_D, up=(0, 0, 1))
        # Lanterns' housings on the piers' outer faces (their glass is in cs_lit).
        for (px, pz) in PIERS:
            fz = pz - 0.78 if pz < -8 else pz + 0.78
            fx = px + (0.78 if px > 0 else -0.78)
            for (lx, lz, nx, nz) in ((px, pz - 0.73, 0, -1), (fx, pz, 1 if px > 0 else -1, 0)):
                if pz > -8 and nz == -1: continue
                m.box(lx - 0.22 + (nx * 0.25), lx + 0.22 + (nx * 0.25), 3.25, 3.35, lz - 0.22 + nz * 0.25, lz + 0.22 + nz * 0.25, STEEL)
                m.box(lx - 0.24 + (nx * 0.25), lx + 0.24 + (nx * 0.25), 4.05, 4.15, lz - 0.24 + nz * 0.25, lz + 0.24 + nz * 0.25, STEEL)
    # The sign under the front gable: a dark green board in a timber frame (its letters and bulbs are in cs_lit).
    sz = za + 0.2
    m.box(-3.4, 3.4, 7.75, 10.25, sz - 0.12, sz + 0.12, 0x1d3a2a)
    m.box(-3.55, 3.55, 10.25, 10.45, sz - 0.16, sz + 0.16, PINE_D, A_WOOD)
    m.box(-3.55, 3.55, 7.55, 7.75, sz - 0.16, sz + 0.16, PINE_D, A_WOOD)
    m.box(-2.6, 2.6, 7.0, 7.75, sz - 0.1, sz + 0.1, 0x8c1d1a)
    # The coin over the sign: a gold disc, edge-on thickness.
    n = 20
    pts = [(cos(2 * pi * i / n) * 0.85, 11.35 + sin(2 * pi * i / n) * 0.85) for i in range(n)]
    for zz, nz in ((sz - 0.1, -1), (sz + 0.1, 1)): m.face([(x, y, zz) for x, y in pts], 0xc99a2e, 0.0, (0, 0, nz))
    if lod < 2:
        for i in range(n):
            (ax, ay), (bx, by) = pts[i], pts[(i + 1) % n]
            m.face([(ax, ay, sz - 0.1), (bx, by, sz - 0.1), (bx, by, sz + 0.1), (ax, ay, sz + 0.1)], 0xa77d22, 0.0, ((ax + bx) / 2, (ay + by) / 2 - 11.35, 0))


def pylon(m, lod):
    """The roadside sign: stone base and columns, a dark green cabinet in a timber frame, a gable cap, a reader board."""
    cx, cz = SIGN['x'], SIGN['z']
    m.box(cx - 2.6, cx + 2.6, CURB, 1.9, cz - 0.9, cz + 0.9, STONE, A_STONE, skip='b')
    m.box(cx - 2.75, cx + 2.75, 1.9, 2.1, cz - 1.0, cz + 1.0, CAPSTONE, 0.0, skip='b')
    for sx in (-1, 1):
        m.frustum(cx + sx * 3.7, cz, 0.62, 0.5, CURB, 10.3, STONE, A_STONE)
        if lod < 2: m.box(cx + sx * 3.7 - 0.62, cx + sx * 3.7 + 0.62, 10.3, 10.5, cz - 0.62, cz + 0.62, CAPSTONE, 0.0, skip='b')
    m.box(cx - 3.2, cx + 3.2, 4.3, 9.5, cz - 0.4, cz + 0.4, 0x1d3a2a)
    if lod < 2:
        for yy in (9.5, 4.1): m.box(cx - 3.3, cx + 3.3, yy, yy + 0.2, cz - 0.48, cz + 0.48, PINE_D, A_WOOD)
        m.box(cx - 3.0, cx + 3.0, 2.4, 3.95, cz - 0.25, cz + 0.25, 0x141414)
        m.box(cx - 3.1, cx + 3.1, 3.95, 4.1, cz - 0.3, cz + 0.3, STEEL)
        m.box(cx - 3.1, cx + 3.1, 2.25, 2.4, cz - 0.3, cz + 0.3, STEEL)
    # Gable cap.
    ye, rg, hw = 10.5, 12.9, 4.6
    for sx in (-1, 1):
        m.face([(cx + sx * hw, ye, cz - 1.0), (cx + sx * hw, ye, cz + 1.0), (cx, rg, cz + 1.0), (cx, rg, cz - 1.0)], ROOF, A_ROOF, (sx, 1.6, 0))
        if lod < 2: m.face([(cx + sx * hw, ye - 0.2, cz - 1.0), (cx + sx * hw, ye - 0.2, cz + 1.0), (cx, rg - 0.2, cz + 1.0), (cx, rg - 0.2, cz - 1.0)], PINE, A_WOOD, (-sx, -1.6, 0))
    for zz, nz in ((cz - 0.7, -1), (cz + 0.7, 1)):
        m.face([(cx - hw + 0.4, ye - 0.05, zz), (cx + hw - 0.4, ye - 0.05, zz), (cx, rg - 0.3, zz)], PINE, A_WOOD, (0, 0, nz))
        if lod < 2: king_truss(m, cx, hw - 0.3, ye, rg - 0.15, cz + nz * 1.0, lod, member=0.2, depth=0.2)
    m.box(cx - 3.2, cx + 3.2, 9.7, ye, cz - 0.7, cz + 0.7, PINE_D, A_WOOD, skip='b')


def lamps(m, lod):
    for (lx, lz) in LAMPS:
        m.box(lx - 0.35, lx + 0.35, CURB, 0.8, lz - 0.35, lz + 0.35, CONC, 0.0, skip='b')
        m.box(lx - 0.09, lx + 0.09, 0.8, 9.0, lz - 0.09, lz + 0.09, 0x2d2b28, skip='b')
        m.box(lx - 0.9, lx + 0.9, 8.85, 8.95, lz - 0.05, lz + 0.05, 0x2d2b28)
        for hx in (-1.15, 1.15): m.box(lx + hx - 0.4, lx + hx + 0.4, 8.8, 9.05, lz - 0.26, lz + 0.26, 0x2d2b28, skip='b')


def build(lod):
    m = Mesh()
    hall(m, lod); hotel(m, lod); porte(m, lod); pylon(m, lod); sign_frame(m, lod)
    if lod < 2: lamps(m, lod)
    return m


def lit(lod):
    """Everything that glows. Alpha 1.0 steady; 0.25 / 0.5 / 0.75 a marquee bulb on chase phase 1 / 2 / 3."""
    m = Mesh()
    cx, cz = SIGN['x'], SIGN['z']
    for nz in (-1, 1):
        zf = cz + nz * 0.4
        pl = lambda x, y, z, nz=nz, zf=zf: (cx + nz * x, y, zf + nz * (0.005 + z * 0.5))
        text_into(m, 'LOOSE', 1.1, 4.7, lambda x, y, z, pl=pl: pl(x, 8.45 + y, z), GOLD, shade(GOLD, 0.7), 1.0, 0.05 if lod == 0 else 0.0, 2 if lod == 0 else 1)
        text_into(m, 'CHANGE', 1.1, 4.9, lambda x, y, z, pl=pl: pl(x, 6.9 + y, z), GOLD, shade(GOLD, 0.7), 1.0, 0.05 if lod == 0 else 0.0, 2 if lod == 0 else 1)
        # The red band and its words.
        m.face([pl(-2.9, 4.65, 0.01), pl(2.9, 4.65, 0.01), pl(2.9, 5.85, 0.01), pl(-2.9, 5.85, 0.01)], RED, 1.0, (0, 0, nz))
        text_into(m, 'CASINO  \u2022  HOTEL', 0.62, 5.2, lambda x, y, z, pl=pl: pl(x, 5.25 + y, 0.02 + z), WHITE, WHITE, 1.0, 0.0, 1)
        if lod >= 2: continue
        if lod == 0:
            text_into(m, 'SLOTS  TABLES  KENO', 0.42, 5.4, lambda x, y, z, nz=nz: (cx + nz * x, 3.45 + y, cz + nz * (0.255 + z * 0.3)), 0xffa526, 0xffa526, 1.0, 0.0, 1)
            text_into(m, 'LOOSEST SLOTS ON THE ISLAND', 0.3, 5.6, lambda x, y, z, nz=nz: (cx + nz * x, 2.85 + y, cz + nz * (0.255 + z * 0.3)), 0xffa526, 0xffa526, 1.0, 0.0, 1)
        # Marquee bulbs round the cabinet.
        bulbs = []
        x = -3.0
        while x <= 3.0 + 1e-6: bulbs.append((x, 9.3)); bulbs.append((x, 4.5)); x += 0.3
        y = 4.8
        while y < 9.2: bulbs.append((-3.0, y)); bulbs.append((3.0, y)); y += 0.3
        bulbs.sort(key=lambda p: (p[1] > 6.9, p[0] if p[1] > 6.9 else -p[0]))
        r = 0.07 if lod == 0 else 0.1
        for i, (bx, by) in enumerate(bulbs if lod == 0 else bulbs[::2]):
            a = 0.25 * (1 + i % 3)
            m.box(cx - nz * bx - r, cx - nz * bx + r, by - r, by + r, zf + nz * 0.0 - r * 0.5 + nz * r * 0.5, zf + nz * r * 1.5, WARM, a, skip='k' if nz > 0 else 'f')
    roofline(m, lod)
    # Porte-cochere sign: name, ribbon word, its bulbs, the coin's cent sign; lanterns; soffit lights.
    sz = PORTE['z0'] - 0.9 + 0.2 - 0.12
    pp = lambda x, y, z: (-x, y, sz - 0.01 - z * 0.5)
    text_into(m, 'LOOSE CHANGE', 0.9, 6.0, lambda x, y, z: pp(x, 9.15 + y, z), GOLD, shade(GOLD, 0.7), 1.0, 0.03 if lod == 0 else 0.0, 2 if lod == 0 else 1)
    text_into(m, 'LODGE', 0.38, 3.0, lambda x, y, z: pp(x, 8.2 + y, z), WARM, WARM, 1.0, 0.0, 1)
    text_into(m, 'CASINO', 0.48, 4.6, lambda x, y, z: (-x, 7.37 + y, sz + 0.005 - z * 0.5), WHITE, WHITE, 1.0, 0.0, 1)
    text_into(m, '\u00a2', 1.1, 1.0, lambda x, y, z: (-x, 11.35 + y, sz + 0.005 - z * 0.5), 0xffe7a0, 0xffe7a0, 1.0, 0.0, 1)
    if lod == 0:
        i = 0
        x = -3.3
        while x <= 3.3 + 1e-6:
            for by in (10.35, 7.65):
                m.box(x - 0.06, x + 0.06, by - 0.06, by + 0.06, sz - 0.16, sz - 0.04, WARM, 0.25 * (1 + i % 3)); i += 1
            x += 0.3
        for (px, pz) in PIERS:
            fx = px + (0.78 if px > 0 else -0.78)
            for (lx, lz, nx, nz) in ((px, pz - 0.73, 0, -1), (fx, pz, 1 if px > 0 else -1, 0)):
                if pz > -8 and nz == -1: continue
                m.box(lx - 0.18 + nx * 0.25, lx + 0.18 + nx * 0.25, 3.35, 4.05, lz - 0.18 + nz * 0.25, lz + 0.18 + nz * 0.25, 0xffcf8a, 1.0)
        # Down lights in the timber ceiling, along both slopes.
        hw = 8.3; ey = PORTE['eave'] - 0.6; rg = PORTE['ridge']
        for zz in (-13.0, -10.0, -7.0, -4.0):
            for sx in (-1, 1):
                f = 0.42
                px, py = sx * hw * (1 - f), ey + (rg - ey) * f - 0.31
                m.box(px - 0.12, px + 0.12, py - 0.05, py, zz - 0.12, zz + 0.12, 0xfff1d6, 1.0, skip='t')
        # Lot light lenses and the hotel canopy light.
        for (lx, lz) in LAMPS:
            for hx in (-1.15, 1.15): m.face([(lx + hx - 0.34, 8.79, lz - 0.2), (lx + hx + 0.34, 8.79, lz - 0.2), (lx + hx + 0.34, 8.79, lz + 0.2), (lx + hx - 0.34, 8.79, lz + 0.2)], 0xfff4e0, 1.0, (0, -1, 0))
    return m


def bulb_line(m, p0, p1, step, r, z_out, phase0=0, nz=-1, lod=0):
    """Marquee bulbs from p0 to p1 (x, y, z), every `step`, chase phases in turn; z_out pushes them toward the viewer."""
    L = sqrt(sum((b - a) ** 2 for a, b in zip(p0, p1)))
    n = max(1, int(L / step))
    for k in range(n + 1):
        t = k / n
        x, y, z = (p0[i] + (p1[i] - p0[i]) * t for i in range(3))
        z += z_out
        keep = ('f' if nz > 0 else 'k') + ('lr' if lod == 0 else '')
        m.box(x - r, x + r, y - r, y + r, z - r, z + r, WARM, 0.25 * (1 + (k + phase0) % 3), skip=''.join(c for c in 'fklrtb' if c not in keep))


def roofline(m, lod):
    """Presence after dark and from afar: bulbs along the hall's front eave, up the rakes of the hotel's north gable and
    the porte-cochere's gable, and a rooftop sign with lit letters on the hall's west roof (both faces)."""
    r, st = (0.07, 0.42) if lod == 0 else (0.13, 0.84)
    H = HALL
    ey = H['eave'] - 1.0 * 0.42 - 0.12
    for (a, b) in ((-29.0, -19.6), (-12.4, -8.8), (8.8, 12.4), (19.6, 29.0)):
        bulb_line(m, (a, ey, H['z0'] - 1.0), (b, ey, H['z0'] - 1.0), st, r, -0.1, lod=lod)
    # The hotel's north gable (ov 1.0 round its gable roof).
    O = HOTEL; hw = (O['x1'] - O['x0']) / 2; xm = (O['x0'] + O['x1']) / 2; rg = O['eave'] + 5.6
    k = (rg - O['eave']) / hw
    ze = O['z0'] - 1.0 - 0.08
    for ex in (O['x0'] - 1.0, O['x1'] + 1.0):
        bulb_line(m, (ex, O['eave'] - k - 0.11, ze), (xm, rg - 0.06, ze), st, r, -0.02, lod=lod)
    bulb_line(m, (O['x0'] - 1.0, O['eave'] - k - 0.11, ze), (O['x1'] + 1.0, O['eave'] - k - 0.11, ze), st * 1.2, r, -0.02, lod=lod)
    # The porte-cochere's gable (its roof: half-span 8.3 at ey = eave - 0.6, ridge, front at z0 - 0.9).
    P = PORTE; pey = P['eave'] - 0.6; pz = P['z0'] - 0.9 - 0.1
    for sx in (-1, 1):
        bulb_line(m, (sx * 8.3, pey - 0.1, pz), (0, P['ridge'] - 0.12, pz), st, r, -0.02, phase0=1, lod=lod)
    # The rooftop sign: a steel frame on the hall's flat top, gold letters both ways, a bulb strip under them.
    cx, cz, y0 = -10.5, 10.2, 10.6
    W, y1, y2 = 8.4, 12.0, 14.9
    for nz in (-1, 1):
        zf = cz + nz * 0.16
        place = lambda x, y, z, nz=nz, zf=zf: (cx + nz * x, y, zf + nz * (0.01 + z * 0.4))
        text_into(m, 'LOOSE CHANGE', 2.2, 2 * W - 0.6, lambda x, y, z: place(x, (y1 + y2) / 2 + 0.1 + y, z), GOLD, shade(GOLD, 0.7), 1.0, 0.0, 1)
        bulb_line(m, (cx - W, y1 - 0.25, zf), (cx + W, y1 - 0.25, zf), st, r, nz * 0.06, nz=nz, lod=lod)
        bulb_line(m, (cx - W, y2 + 0.25, zf), (cx + W, y2 + 0.25, zf), st, r, nz * 0.06, phase0=1, nz=nz, lod=lod)


def sign_frame(m, lod):
    """The rooftop sign's frame and backer (dark, so the letters read by day)."""
    cx, cz, y0 = -10.5, 10.2, 10.6
    W, y1, y2 = 8.4, 12.0, 14.9
    m.box(cx - W - 0.2, cx + W + 0.2, y1 - 0.5, y2 + 0.5, cz - 0.15, cz + 0.15, 0x1a1c1e)
    for k in range(5):
        x = cx - W + k * (2 * W) / 4
        m.box(x - 0.12, x + 0.12, y0 - 0.1, y1 - 0.5, cz - 0.12, cz + 0.12, STEEL)
        if lod < 2:
            m.beam((x, y0, cz - 1.6), (x, y1 - 0.5, cz - 0.12), 0.1, 0.1, STEEL, 0.0, up=(0, 0, 1))
            m.beam((x, y0, cz + 1.6), (x, y1 - 0.5, cz + 0.12), 0.1, 0.1, STEEL, 0.0, up=(0, 0, 1))


def lot():
    """Asphalt over the block, white stall lines, walks with curbs, grass strips and beds."""
    m = Mesh()
    X0, X1, Z0, Z1 = BLOCK['x0'], BLOCK['x1'], BLOCK['z0'], BLOCK['z1']
    y = CURB + 0.005
    m.face([(X0, y, Z0), (X1, y, Z0), (X1, y, Z1), (X0, y, Z1)], ASPH, A_ASPH, (0, 1, 0))
    # Stall lines (rows in step with casinoSite.ts casinoStalls).
    rows = [(-23, -8, -29.0, -23.5), (-30, -8, -16.5, -11.0), (8, 27, -29.0, -23.5), (8, 27, -16.5, -11.0), (29, 52, -29.0, -23.5)]
    for (x0, x1, za, zb) in rows:
        n = int((x1 - x0) / 2.7)
        for k in range(n + 1):
            x = x0 + k * 2.7
            m.face([(x - 0.06, y + 0.01, za + 0.3), (x + 0.06, y + 0.01, za + 0.3), (x + 0.06, y + 0.01, zb - 0.1), (x - 0.06, y + 0.01, zb - 0.1)], PAINT, A_LINE, (0, 1, 0))
    # Crosswalk from the drop-off to the door.
    for k in range(-3, 4):
        x = k * 0.9
        m.face([(x - 0.25, y + 0.01, -11.0), (x + 0.25, y + 0.01, -11.0), (x + 0.25, y + 0.01, -4.6), (x - 0.25, y + 0.01, -4.6)], PAINT, A_LINE, (0, 1, 0))
    # Raised walks (curb height): along the hall front, round the hotel's door, the islands the piers stand on.
    def walk(x0, x1, z0, z1, top=CURB + 0.025, col=CONC, a=0.0):
        m.box(x0, x1, y, top, z0, z1, col, a, skip='b')
    walk(-29.0, 28.0, -4.0, 0.0)
    for (a, b) in ((-27.8, -25.5), (-20.0, -18.9), (-13.1, -12.5), (-7.5, -6.9), (6.9, 7.5), (12.5, 13.1), (18.9, 20.0), (25.5, 27.8)):
        walk(a, b, -1.35, -0.25, CURB + 0.06, 0x4a3426, A_GRASS)
    walk(28.0, 51.0, -16.5, -12.0)
    for sx in (-1, 1): walk(min(sx * 5.25, sx * 7.8), max(sx * 5.25, sx * 7.8), -16.5, -4.0)
    # Grass: the street edge (gap for the drive), the west strip, east strip, behind the hotel; beds before the hall.
    g = CURB + 0.03
    for (x0, x1, z0, z1) in ((X0, -7.0, Z0, -29.0), (7.0, X1, Z0, -29.0), (X0, -29.0, -4.0, Z1), (X0, -23.0, Z0, -23.5), (50.0, X1, -12.0, Z1), (-29.0, 28.0, 44.0 + 0.3, 45.6), (28.0, 51.0, 40.3, 41.8)):
        walk(x0, x1, z0, z1, g, GRASS, A_GRASS)
    return m


# ── Occlusion ────────────────────────────────────────────────────────────────

def vertex_ao(ob, rays=10, reach=3.0):
    me = ob.data
    bm = bmesh.new(); bm.from_mesh(me)
    bmesh.ops.create_grid(bm, x_segments=1, y_segments=1, size=120, matrix=__import__('mathutils').Matrix.Translation((10, -10, 0.1)))
    tree = BVHTree.FromBMesh(bm); bm.free()
    rnd = random.Random(5)
    dirs = []
    for i in range(rays):
        u, v = (i + 0.5) / rays, rnd.random()
        r = sqrt(u); a = 2 * pi * v
        dirs.append((r * cos(a), r * sin(a), sqrt(max(0, 1 - u))))
    att = me.color_attributes['Col']
    for p in me.polygons:
        n = p.normal
        t = n.orthogonal().normalized(); b = n.cross(t)
        o = p.center + n * 0.02
        hit = 0.0
        for dx, dy, dz in dirs:
            loc, nn, idx, dist = tree.ray_cast(o, t * dx + b * dy + n * dz, reach)
            if loc is not None: hit += 1 - dist / reach
        k = max(0.4, 1 - 0.8 * hit / rays)
        for li in p.loop_indices:
            c = att.data[li].color
            att.data[li].color = (c[0] * k, c[1] * k, c[2] * k, c[3])


def cycles_gpu(sc):
    sc.render.engine = 'CYCLES'
    try:
        pr = bpy.context.preferences.addons['cycles'].preferences
        for t in ('OPTIX', 'CUDA'):
            try:
                pr.compute_device_type = t; pr.get_devices()
                if any(d.type == t for d in pr.devices):
                    for d in pr.devices: d.use = d.type == t
                    sc.cycles.device = 'GPU'; return t
            except Exception: pass
    except Exception: pass
    sc.cycles.device = 'CPU'; return 'CPU'


def bake_ao(ob, others):
    """Cycles AO of cs_0 (with the lot under it) into casino_o.webp; the atlas becomes cs_0's only UV."""
    sc = bpy.context.scene
    dev = cycles_gpu(sc)
    sc.cycles.samples = 64
    try: sc.cycles.use_denoising = False
    except Exception: pass
    w = bpy.data.worlds.new('bakeworld'); sc.world = w
    try: w.light_settings.distance = 4.0
    except Exception: pass
    img = bpy.data.images.new('casino_o', AO_N, AO_N, alpha=False); img.generated_color = (1, 1, 1, 1)
    img.colorspace_settings.name = 'Non-Color'
    mat = bpy.data.materials.new('cs'); mat.use_nodes = True
    nt = mat.node_tree; nd = nt.nodes.new('ShaderNodeTexImage'); nd.image = img
    for x in nt.nodes: x.select = False
    nd.select = True; nt.nodes.active = nd
    bsdf = next(x for x in nt.nodes if x.type == 'BSDF_PRINCIPLED')
    nt.links.new(nd.outputs['Color'], bsdf.inputs['Base Color'])
    ob.data.materials.clear(); ob.data.materials.append(mat)
    while ob.data.uv_layers: ob.data.uv_layers.remove(ob.data.uv_layers[0])
    ob.data.uv_layers.new(name='AO')
    bpy.ops.object.select_all(action='DESELECT'); ob.select_set(True); bpy.context.view_layer.objects.active = ob
    bpy.ops.object.mode_set(mode='EDIT'); bpy.ops.mesh.select_all(action='SELECT')
    bpy.ops.uv.smart_project(angle_limit=radians(66), island_margin=0.002)
    try: bpy.ops.uv.pack_islands(rotate=True, margin_method='FRACTION', margin=0.002, shape_method='CONCAVE')
    except TypeError: bpy.ops.uv.pack_islands(rotate=True, margin=0.002)
    bpy.ops.object.mode_set(mode='OBJECT')
    for o2 in bpy.data.objects: o2.hide_render = not (o2 is ob or o2 in others)
    bpy.ops.object.select_all(action='DESELECT'); ob.select_set(True); bpy.context.view_layer.objects.active = ob
    t0 = time.time()
    bpy.ops.object.bake(type='AO', margin=4, use_clear=True)
    for o2 in bpy.data.objects: o2.hide_render = False
    p = os.path.join(OUT, 'casino_o.webp')
    img.filepath_raw = p; img.file_format = 'WEBP'; img.save(quality=82)
    return {'device': dev, 'bake_s': round(time.time() - t0, 1), 'ao_kB': round(os.path.getsize(p) / 1000)}


def export(obs, path):
    bpy.ops.object.select_all(action='DESELECT')
    for ob in obs: ob.select_set(True)
    bpy.ops.export_scene.gltf(filepath=path, export_format='GLB', use_selection=True, export_yup=True, export_apply=False,
                              export_texcoords=True, export_normals=True, export_tangents=False, export_materials='EXPORT',
                              export_vertex_color='ACTIVE', export_all_vertex_colors=False,
                              export_active_vertex_color_when_no_material=True, export_animations=False,
                              export_skins=False, export_morph=False, export_extras=False, export_image_format='NONE')
    return round(os.path.getsize(path) / 1000)


def show(obs=None):
    try:
        for area in bpy.context.screen.areas:
            if area.type == 'VIEW_3D':
                sp = area.spaces.active
                sp.shading.type = 'SOLID'; sp.shading.color_type = 'VERTEX'
                sp.clip_end = 3000
                with bpy.context.temp_override(area=area, region=[r for r in area.regions if r.type == 'WINDOW'][0]):
                    bpy.ops.view3d.view_all()
        bpy.ops.wm.redraw_timer(type='DRAW_WIN_SWAP', iterations=1)
    except Exception as e:
        print('CS_VIEW', e)


# ── The run, in timer steps so the window draws between them ─────────────────

S = {'obs': {}, 'out': {'faces': {}}, 'step': 0}


def step_build():
    for ob in list(bpy.data.objects): bpy.data.objects.remove(ob)
    coll = bpy.context.scene.collection
    os.makedirs(OUT, exist_ok=True)
    parts = {f'cs_{l}': build(l) for l in (0, 1, 2)}
    parts['cs_lot'] = lot()
    parts['cs_lit_0'] = lit(0); parts['cs_lit_2'] = lit(2)
    for name, m in parts.items():
        S['obs'][name] = m.to_object(name, coll); S['out']['faces'][name] = len(m.f)
    show()


def step_ao():
    o = S['obs']
    for n in ('cs_1', 'cs_2', 'cs_lot'): vertex_ao(o[n])
    if '--no-bake' in FLAGS: vertex_ao(o['cs_0'])
    show()


def step_bake():
    if '--no-bake' in FLAGS: return
    o = S['obs']
    for n in ('cs_1', 'cs_2'): o[n].hide_render = True
    S['out'].update(bake_ao(o['cs_0'], [o['cs_lot']]))


def step_export():
    o = S['obs']
    S['out']['casino_kB'] = export([o[n] for n in ('cs_0', 'cs_1', 'cs_2', 'cs_lot', 'cs_lit_0', 'cs_lit_2')], os.path.join(OUT, 'casino.glb'))
    S['out']['casino_far_kB'] = export([o[n] for n in ('cs_2', 'cs_lot', 'cs_lit_2')], os.path.join(OUT, 'casino_far.glb'))
    # Lay the levels out side by side for whoever watches the window.
    o['cs_1'].location = (110, 0, 0); o['cs_2'].location = (220, 0, 0)
    show()
    print('CS_STATS ' + json.dumps(S['out']))
    with open(os.path.join(ROOT, 'scratch', 'casino', 'cs_stats.json'), 'w') as fh: json.dump(S['out'], fh, indent=1)


STEPS = [step_build, step_ao, step_bake, step_export]
if '--interior' in FLAGS:
    exec(open(os.path.join(os.path.dirname(os.path.abspath(__file__)), 'casino_interior.py'), encoding='utf-8').read())
    STEPS = INTERIOR_STEPS


def tick():
    try:
        STEPS[S['step']]()
    except Exception:
        import traceback; traceback.print_exc()
        with open(os.path.join(ROOT, 'scratch', 'casino', 'cs_error.txt'), 'w') as fh: fh.write(traceback.format_exc())
        sys.stdout.flush(); os._exit(1)
    S['step'] += 1
    if S['step'] >= len(STEPS):
        if '--stay' not in FLAGS:
            sys.stdout.flush(); os._exit(0)
        return None
    return 0.5


os.makedirs(os.path.join(ROOT, 'scratch', 'casino'), exist_ok=True)
bpy.app.timers.register(tick, first_interval=1.0)
