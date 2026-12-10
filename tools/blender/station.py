# The filling station (Fixes U8, Dec 10), modelled in Blender by script and exported as .glb (this header is the contract;
# this script writes public/models/station.glb and station_far.glb, check them with tools/models/check.mjs). One design, used at
# five sites (world/stationSites.ts): a 34 x 30 m concrete forecourt, a steel canopy over two pump islands with two dispensers
# each, a Level 2 post and a DC fast cabinet with their green bays, a small brick-and-glass shop with a flat roof and rooftop
# units, an air machine, an ice chest, bins and bollards, and the price pylon at the street corner. Lettering (the name, the
# prices) is drawn by the game on canvas over the blank sign faces, so one model serves every station.
#
#   "C:/Program Files/Blender Foundation/Blender 5.2/blender.exe" --factory-startup --python tools/blender/station.py
#   (with its window showing, never --background; `--stay` keeps the window open afterwards)
#
# Writes, in public/models (STATION_OUT overrides the folder for a trial):
#   station.glb      station_0 station_1 station_2 (near, street, far levels of detail)
#   station_far.glb  station_1 station_2: what phones and the low preset fetch.
# Frame (world/stationSites.ts LAYOUT has the same numbers): x along the frontage, y up (0 = the forecourt's ground; the slab's
# skirt runs 0.6 m below for sloping sites), z out of the front toward the street. Origin: the forecourt's centre.
# Vertex colour (linear) is the albedo. Its ALPHA: 0.0 ordinary, 0.20-0.35 dark glass or a screen by day, 0.55-0.65 something
# the game lights at night (canopy panels cool white, shop windows warm, screens), 0.80 the blank sign faces the game letters.
# After an export, check the files: node tools/models/check.mjs station station_far (must print OK).

import bpy, bmesh, sys, os, json, random
from math import sin, cos, pi, sqrt
from mathutils import Vector
from mathutils.bvhtree import BVHTree

ROOT = os.path.normpath(os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', '..'))
OUT = os.environ.get('STATION_OUT') or os.path.join(ROOT, 'public', 'models')
FLAGS = {a for a in (sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else sys.argv) if a == '--stay'}


def lin(h):
    c = [((h >> s) & 255) / 255 for s in (16, 8, 0)]
    return tuple(x / 12.92 if x <= 0.04045 else ((x + 0.055) / 1.055) ** 2.4 for x in c)


def B(x, y, z): return (x, -z, y)


CONCRETE, CONC_DK, CURB, STEEL, STEEL_DK, WHITE, RED, BONE = 0xa9a59c, 0x8e8a82, 0xc9c4b8, 0x9aa0a6, 0x4a4f55, 0xe9e7e1, 0xb8322a, 0xf2e8cf
NAVY, YELLOW, BLACK, BRICK, MORTAR, GLASS, GREEN, RUBBER, LINE = 0x14213d, 0xe8b417, 0x1b1c1e, 0x8c4a3a, 0x9a8f84, 0x34495a, 0x2f8f5b, 0x202124, 0xeeeeea
SIGN = 0xf4f1ea
LAY = dict(islandZ=(0.0, 7.5), pumpX=(-4.5, 4.5), l2=(12.0, -2.0), dc=(12.0, 4.0), shop=(-15.0, -1.0, -14.0, -6.0, 4.2),
           canopy=(-9.5, 9.5, -3.5, 11.0, 5.2, 0.9), cols=((-7, 0), (7, 0), (-7, 7.5), (7, 7.5)), pylon=(-14.5, 12.5, 6.5))


class Mesh:
    def __init__(self, seed=1):
        self.v, self.f, self.c = [], [], []
        self.rnd = random.Random(seed)

    def face(self, pts, hex_, a=0.0, n=None, inside=None):
        p0, p1, p2 = (Vector(p) for p in pts[:3])
        cr = (p1 - p0).cross(p2 - p0)
        if cr.length < 1e-12 and len(pts) > 3: cr = (p2 - p0).cross(Vector(pts[3]) - p0)
        if inside is not None:
            cen = sum((Vector(p) for p in pts), Vector()) / len(pts)
            if cr.dot(cen - Vector(inside)) < 0: pts = pts[::-1]
        elif n is not None and cr.dot(Vector(n)) < 0: pts = pts[::-1]
        i = len(self.v)
        self.v.extend(pts)
        self.f.append(list(range(i, i + len(pts))))
        col = lin(hex_) if isinstance(hex_, int) else hex_
        self.c.append(tuple(col) + (a,))

    def box(self, x0, x1, y0, y1, z0, z1, hex_, a=0.0, skip='', fa=None):
        """fa: {face letter: (hex, alpha)} overrides for single faces (a screen on the front, a sign face)."""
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
            if k in skip: continue
            h, al = (fa or {}).get(k, (hex_, a))
            self.face(p, h, al, n)

    def quad_y(self, x0, x1, z0, z1, y, hex_, a=0.0, down=False):
        self.face([(x0, y, z0), (x1, y, z0), (x1, y, z1), (x0, y, z1)], hex_, a, (0, -1 if down else 1, 0))

    def prism(self, cx, cz, y0, y1, r, n, hex_, cap=True):
        ring = [(cx + r * cos(2 * pi * i / n + pi / n), cz + r * sin(2 * pi * i / n + pi / n)) for i in range(n)]
        ins = (cx, (y0 + y1) / 2, cz)
        for i in range(n):
            a, b = ring[i], ring[(i + 1) % n]
            self.face([(a[0], y0, a[1]), (b[0], y0, b[1]), (b[0], y1, b[1]), (a[0], y1, a[1])], hex_, 0.0, inside=ins)
        if cap: self.face([(p[0], y1, p[1]) for p in ring], hex_, 0.0, inside=ins)

    def tube(self, pts, r, n, hex_):
        """A bent tube (hoses, cables) through a list of points, n sides."""
        for i in range(len(pts) - 1):
            a, b = Vector(pts[i]), Vector(pts[i + 1])
            d = (b - a).normalized()
            u = d.orthogonal().normalized(); w = d.cross(u)
            ra = [a + (u * cos(2 * pi * k / n) + w * sin(2 * pi * k / n)) * r for k in range(n)]
            rb = [b + (u * cos(2 * pi * k / n) + w * sin(2 * pi * k / n)) * r for k in range(n)]
            mid = (a + b) / 2
            for k in range(n):
                j = (k + 1) % n
                self.face([tuple(ra[k]), tuple(ra[j]), tuple(rb[j]), tuple(rb[k])], hex_, 0.0, inside=tuple(mid))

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


def vertex_ao(ob, rays=8, reach=3.0):
    me = ob.data
    bm = bmesh.new(); bm.from_mesh(me)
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
            d = t * dx + b * dy + n * dz
            loc, nn, idx, dist = tree.ray_cast(o, d, reach)
            if loc is not None: hit += 1 - dist / reach
        k = max(0.45, 1 - 0.8 * hit / rays)
        for li in p.loop_indices:
            c = att.data[li].color
            if 0.5 < c[3] < 0.7: continue  # lamps and lit glass are not shaded
            att.data[li].color = (c[0] * k, c[1] * k, c[2] * k, c[3])


# ── The parts ─────────────────────────────────────────────────────────────────

def forecourt(m, lod):
    # The slab, its skirt for sloping ground, a darker apron along the street, painted lines.
    m.box(-17, 17, -0.6, 0.05, -15, 15, CONCRETE, skip='b')
    if lod == 2: return
    m.quad_y(-17, 17, 12.2, 15, 0.056, CONC_DK)
    # Expansion joints: a grid of thin dark strips (every 4.25 m by 3.75 m).
    if lod == 0:
        for i in range(1, 8):
            x = -17 + i * 34 / 8
            m.quad_y(x - 0.02, x + 0.02, -15, 15, 0.057, CONC_DK)
        for j in range(1, 8):
            z = -15 + j * 30 / 8
            m.quad_y(-17, 17, z - 0.02, z + 0.02, 0.057, CONC_DK)
        # Oil drips by the pumps.
        r = random.Random(7)
        for _ in range(14):
            x, z = r.uniform(-8, 8), r.choice((-2.1, 2.2, 5.3, 9.7)) + r.uniform(-0.4, 0.4)
            s = r.uniform(0.25, 0.7)
            m.quad_y(x - s, x + s, z - s * 0.6, z + s * 0.6, 0.058, 0x6d6a64)
    # Parking bays in front of the shop and the EV bays (green, with a white plug glyph's bar).
    for x in (-14, -11, -8, -5, -2):
        m.quad_y(x - 0.06, x + 0.06, -5.2, -1.0, 0.06, LINE)
    for cz in (LAY['l2'][1], LAY['dc'][1]):
        m.quad_y(12.6, 17.0, cz - 1.35, cz + 1.35, 0.059, GREEN)
        m.quad_y(12.6, 17.0, cz + 1.35, cz + 1.47, 0.061, LINE)
        m.quad_y(12.6, 17.0, cz - 1.47, cz - 1.35, 0.061, LINE)
        m.quad_y(14.4, 15.6, cz - 0.12, cz + 0.12, 0.062, LINE)


def islands(m, lod):
    for iz in LAY['islandZ']:
        m.box(-7.7, 7.7, 0.05, 0.24, iz - 0.62, iz + 0.62, CURB)
        if lod < 2:
            # Yellow nose caps and bollards at the ends.
            for sx in (-1, 1):
                m.box(sx * 7.7, sx * 8.05, 0.05, 0.24, iz - 0.62, iz + 0.62, YELLOW)
                m.prism(sx * 8.5, iz, 0.05, 1.05, 0.11, 10 if lod == 0 else 6, YELLOW)
        for px in LAY['pumpX']:
            dispenser(m, lod, px, iz)
        if lod < 2:
            # A bin and a squeegee bucket by each column.
            m.prism(-5.9, iz, 0.24, 1.15, 0.26, 10 if lod == 0 else 6, 0x3a4a44)
            if lod == 0:
                m.prism(5.9, iz, 0.24, 0.62, 0.18, 8, 0x2a6aa8)
                m.box(5.86, 5.94, 0.62, 1.1, iz - 0.02, iz + 0.02, STEEL_DK)


def dispenser(m, lod, cx, cz):
    # A modern dispenser: plinth, body with a red crown, a screen and a price strip on each face, holsters and hoses.
    m.box(cx - 0.62, cx + 0.62, 0.24, 0.42, cz - 0.38, cz + 0.38, STEEL_DK)
    if lod == 2:
        m.box(cx - 0.55, cx + 0.55, 0.42, 2.25, cz - 0.3, cz + 0.3, WHITE)
        return
    m.box(cx - 0.55, cx + 0.55, 0.42, 1.95, cz - 0.3, cz + 0.3, WHITE, fa={'f': (WHITE, 0.0), 'k': (WHITE, 0.0)})
    m.box(cx - 0.58, cx + 0.58, 1.95, 2.3, cz - 0.33, cz + 0.33, RED)
    for s in (-1, 1):
        z = cz + s * 0.301
        # Screen (lit at night), keypad, price strip (a blank sign face the game letters), and the grade buttons.
        m.face([(cx - 0.36, 1.32, z), (cx + 0.06, 1.32, z), (cx + 0.06, 1.7, z), (cx - 0.36, 1.7, z)], 0x3a6a8a, 0.58, (0, 0, s))
        m.face([(cx - 0.48, 1.76, z), (cx + 0.48, 1.76, z), (cx + 0.48, 1.9, z), (cx - 0.48, 1.9, z)], SIGN, 0.8, (0, 0, s))
        m.face([(cx + 0.12, 1.32, z), (cx + 0.42, 1.32, z), (cx + 0.42, 1.62, z), (cx + 0.12, 1.62, z)], 0x2c2f33, 0.0, (0, 0, s))
        if lod == 0:
            for k, col in enumerate((0x2c8a3c, 0xd8a22a, 0xb8322a)):
                y = 1.0 + k * 0.1
                m.box(cx - 0.3, cx - 0.1, y, y + 0.06, z - s * 0.01, z + s * 0.025, col)
            # Nozzle holsters and the hoses looping down to the ground and up again.
            for hx in (cx - 0.42, cx + 0.42):
                m.box(hx - 0.07, hx + 0.07, 0.95, 1.18, z, z + s * 0.12, BLACK)
                m.tube([(hx, 1.05, z + s * 0.12), (hx, 0.55, z + s * 0.32), (hx + 0.08 * (1 if hx > cx else -1), 0.32, z + s * 0.24),
                        (hx, 0.9, z + s * 0.02)], 0.025, 5, RUBBER)
        else:
            m.box(cx - 0.42, cx + 0.42, 0.95, 1.15, z, z + s * 0.08, BLACK)


def canopy(m, lod):
    x0, x1, z0, z1, y, d = LAY['canopy']
    # Columns in brushed steel with a concrete sleeve at the foot.
    for cx, cz in LAY['cols']:
        m.box(cx - 0.22, cx + 0.22, 0.24, y, cz - 0.22, cz + 0.22, STEEL)
        if lod < 2: m.box(cx - 0.32, cx + 0.32, 0.24, 1.0, cz - 0.32, cz + 0.32, CURB)
    # The deck: underside panels (lit at night), a red fascia with a white band all round (the name is lettered on it).
    m.box(x0, x1, y, y + d, z0, z1, STEEL_DK, skip='b' if lod < 2 else '')
    if lod < 2:
        m.quad_y(x0, x1, z0, z1, y, 0xd9dbdc, 0.0, down=True)
        e = 0.08
        m.box(x0 - e, x1 + e, y + 0.05, y + d + 0.05, z1 - 0.02, z1 + e, RED, fa={'f': (SIGN, 0.8)})
        m.box(x0 - e, x1 + e, y + 0.05, y + d + 0.05, z0 - e, z0 + 0.02, RED, fa={'k': (SIGN, 0.8)})
        m.box(x0 - e, x0 + 0.02, y + 0.05, y + d + 0.05, z0, z1, RED, fa={'l': (SIGN, 0.8)})
        m.box(x1 - 0.02, x1 + e, y + 0.05, y + d + 0.05, z0, z1, RED, fa={'r': (SIGN, 0.8)})
        # A white stripe under the lettered band, and the roof's coping.
        for (a0, a1, b0, b1) in ((x0 - e, x1 + e, z1 + e, z1 + e + 0.01), (x0 - e, x1 + e, z0 - e - 0.01, z0 - e)):
            m.box(a0, a1, y + 0.02, y + 0.12, b0, b1, WHITE)
        m.box(x0 - e, x1 + e, y + d + 0.05, y + d + 0.12, z0 - e, z1 + e, STEEL_DK, skip='b')
        # Recessed lights: two rows over each lane.
        for lz in (-2.0, 3.75, 9.5) if lod == 0 else (3.75,):
            for lx in (-6.5, -2.2, 2.2, 6.5):
                m.quad_y(lx - 0.75, lx + 0.75, lz - 0.32, lz + 0.32, y - 0.015, 0xf4f6ff, 0.6, down=True)
    else:
        m.box(x0, x1, y - 0.01, y + 0.01, z0, z1, 0xe8eaee, 0.6)


def shop(m, lod):
    x0, x1, z0, z1, h = LAY['shop']
    # Brick walls, a glass front (lit at night), a door, a sign band (lettered by the game), a parapet and rooftop units.
    m.box(x0, x1, 0.05, h, z0, z1, BRICK, skip='f' if lod < 2 else '')
    if lod == 2:
        m.box(x0 + 0.5, x1 - 0.5, 0.3, 2.6, z1, z1 + 0.02, GLASS, 0.62)
        return
    # The front: piers between big panes.
    m.box(x0, x1, 3.0, h, z1 - 0.02, z1, BRICK)
    m.box(x0 + 0.3, x1 - 0.3, 3.1, 3.9, z1, z1 + 0.06, SIGN, fa={'f': (SIGN, 0.8)})
    m.box(x0, x1, 0.05, 0.5, z1 - 0.02, z1, BRICK)
    piers = [x0, x0 + 3.2, x0 + 6.4, x0 + 9.0, x1 - 2.2, x1]
    for i in range(len(piers) - 1):
        a, b = piers[i] + 0.2, piers[i + 1] - 0.2
        door = i == 2
        m.face([(a, 0.5 if not door else 0.05, z1 - 0.1), (b, 0.5 if not door else 0.05, z1 - 0.1), (b, 3.0, z1 - 0.1), (a, 3.0, z1 - 0.1)],
               0x31414c if door else 0x3d5566, 0.62, (0, 0, 1))
        m.box(piers[i] - 0.2 if i else piers[i], piers[i] + 0.2, 0.05, 3.0, z1 - 0.12, z1, BRICK)
        if lod == 0:
            # Aluminium frames round each pane.
            m.box(a, b, 2.92, 3.0, z1 - 0.12, z1 - 0.04, STEEL)
            m.box(a, b, 0.5, 0.58, z1 - 0.12, z1 - 0.04, STEEL) if not door else m.box(a + 0.9, a + 0.98, 0.05, 2.9, z1 - 0.1, z1 - 0.03, STEEL)
    m.box(x1 - 0.2, x1, 0.05, 3.0, z1 - 0.12, z1, BRICK)
    # A canvas awning over the door.
    m.face([(x0 + 6.3, 3.0, z1), (x0 + 9.1, 3.0, z1), (x0 + 9.1, 2.6, z1 + 1.1), (x0 + 6.3, 2.6, z1 + 1.1)], RED, 0.0, (0, 1, 1))
    # Parapet, roof, rooftop units.
    m.quad_y(x0, x1, z0, z1, h - 0.3, 0x55585c)
    for (a0, a1, b0, b1) in ((x0, x1, z0, z0 + 0.25), (x0, x1, z1 - 0.25, z1), (x0, x0 + 0.25, z0, z1), (x1 - 0.25, x1, z0, z1)):
        m.box(a0, a1, h, h + 0.45, b0, b1, MORTAR)
    m.box(x0 + 2, x0 + 3.8, h - 0.3, h + 0.9, z0 + 2, z0 + 3.4, 0xb9bcbf)
    m.box(x0 + 6, x0 + 7.4, h - 0.3, h + 0.7, z0 + 2.4, z0 + 3.6, 0xb9bcbf)
    if lod == 0:
        m.prism(x0 + 2.9, z0 + 2.7, h + 0.9, h + 1.0, 0.55, 12, 0x6c6f72)
        # Ice chest and propane cage against the front, the air machine at the corner.
        m.box(x1 - 2.0, x1 - 0.4, 0.05, 1.2, z1 + 0.05, z1 + 0.85, WHITE, fa={'f': (0x2a6aa8, 0.0)})
        m.box(x0 + 0.4, x0 + 2.2, 0.05, 1.9, z1 + 0.05, z1 + 0.9, 0x9aa0a6)
        for k in range(4):
            m.prism(x0 + 0.75 + k * 0.38, z1 + 0.45, 0.1, 1.0, 0.15, 8, 0xdcdcd8)
    m.box(x1 + 0.6, x1 + 1.3, 0.05, 1.6, z1 + 0.2, z1 + 0.8, 0x2a6aa8, fa={'f': (0x3a3d40, 0.0)})


def chargers(m, lod):
    lx, lz = LAY['l2']; dx, dz = LAY['dc']
    # Level 2: a slim post with a holster and a coiled cable; DC fast: a cabinet with a screen and a heavy cable.
    m.box(lx - 0.5, lx + 0.5, 0.05, 0.2, lz - 0.5, lz + 0.5, CURB)
    m.box(lx - 0.16, lx + 0.16, 0.2, 1.6, lz - 0.13, lz + 0.13, 0xdedfdd, fa={'r': (0x2f8f5b, 0.0)})
    m.box(lx + 0.16, lx + 0.18, 1.15, 1.45, lz - 0.09, lz + 0.09, 0x3a6a8a, 0.58)
    m.box(dx - 0.6, dx + 0.6, 0.05, 0.2, dz - 0.75, dz + 0.75, CURB)
    m.box(dx - 0.35, dx + 0.35, 0.2, 2.1, dz - 0.55, dz + 0.55, 0x2b3a44, fa={'r': (0x2b3a44, 0.0)})
    m.box(dx + 0.35, dx + 0.37, 1.25, 1.75, dz - 0.32, dz + 0.32, 0x3a6a8a, 0.58)
    m.box(dx - 0.38, dx + 0.38, 2.1, 2.22, dz - 0.58, dz + 0.58, GREEN)
    if lod == 2: return
    # Bollards on the bays' corners.
    for cz in (lz, dz):
        for s in (-1, 1):
            m.prism(12.75, cz + s * 1.05, 0.05, 0.95, 0.09, 8 if lod == 0 else 5, YELLOW)
    if lod == 0:
        m.tube([(lx + 0.17, 1.1, lz + 0.05), (lx + 0.45, 0.6, lz + 0.2), (lx + 0.3, 0.35, lz - 0.1), (lx + 0.18, 0.9, lz - 0.08)], 0.02, 5, RUBBER)
        m.tube([(dx + 0.36, 1.2, dz + 0.4), (dx + 0.8, 0.5, dz + 0.55), (dx + 0.55, 0.25, dz - 0.2), (dx + 0.37, 1.05, dz - 0.45)], 0.035, 6, RUBBER)
        m.box(dx + 0.36, dx + 0.5, 1.0, 1.2, dz - 0.5, dz - 0.38, BLACK)


def pylon(m, lod):
    px, pz, h = LAY['pylon']
    # Two steel posts on a planter, a tall price cabinet (both faces lettered by the game), a red crown.
    m.box(px - 1.6, px + 1.6, 0.05, 0.5, pz - 0.6, pz + 0.6, CURB)
    if lod < 2:
        for s in (-1, 1): m.box(px + s * 1.1 - 0.12, px + s * 1.1 + 0.12, 0.5, 2.4, pz - 0.12, pz + 0.12, STEEL_DK)
        m.quad_y(px - 1.5, px + 1.5, pz - 0.5, pz + 0.5, 0.51, 0x3d5a2c)
    m.box(px - 1.35, px + 1.35, 2.4, h - 0.5, pz - 0.22, pz + 0.22, NAVY, fa={'f': (SIGN, 0.8), 'k': (SIGN, 0.8)})
    m.box(px - 1.45, px + 1.45, h - 0.5, h, pz - 0.27, pz + 0.27, RED)


def station(lod):
    m = Mesh(seed=11 + lod)
    forecourt(m, lod)
    islands(m, lod)
    canopy(m, lod)
    shop(m, lod)
    chargers(m, lod)
    pylon(m, lod)
    return m


def export(obs, path):
    bpy.ops.object.select_all(action='DESELECT')
    for ob in obs: ob.select_set(True)
    bpy.ops.export_scene.gltf(filepath=path, export_format='GLB', use_selection=True, export_yup=True, export_apply=False,
                              export_texcoords=False, export_normals=True, export_tangents=False, export_materials='NONE',
                              export_vertex_color='ACTIVE', export_all_vertex_colors=False,
                              export_active_vertex_color_when_no_material=True, export_animations=False,
                              export_skins=False, export_morph=False, export_extras=False, export_image_format='NONE')
    return round(os.path.getsize(path) / 1000)


def main():
    for ob in list(bpy.data.objects): bpy.data.objects.remove(ob)
    coll = bpy.context.scene.collection
    os.makedirs(OUT, exist_ok=True)
    allo, far, stats = [], [], {}
    for lod in (0, 1, 2):
        m = station(lod)
        ob = m.to_object(f'station_{lod}', coll)
        ob.location = (lod * 45, 0, 0)
        if lod < 2: vertex_ao(ob, rays=10 if lod == 0 else 6, reach=2.5)
        allo.append(ob)
        if lod > 0: far.append(ob)
        stats[f'station_{lod}'] = len(m.f)
        try: bpy.ops.wm.redraw_timer(type='DRAW_WIN_SWAP', iterations=1)
        except Exception: pass
    out = {'faces': stats}
    out['kB'] = export(allo, os.path.join(OUT, 'station.glb'))
    out['far_kB'] = export(far, os.path.join(OUT, 'station_far.glb'))
    print('STATION_STATS ' + json.dumps(out))
    os.makedirs(os.path.join(ROOT, 'scratch', 'fuel17'), exist_ok=True)
    with open(os.path.join(ROOT, 'scratch', 'fuel17', 'station_meta.json'), 'w') as fh: json.dump(out, fh, indent=1)


main()
if '--stay' not in FLAGS:
    sys.stdout.flush()
    os._exit(0)
