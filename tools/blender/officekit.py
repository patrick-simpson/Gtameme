# SpeedScan office kit (round 3, unit 5): the furniture that dresses the tower's code-built floors (12, 20, 28, 34) and
# the potted plants of the lobby and floor 42, modelled by script, every piece UV-packed into ONE shared atlas whose
# texels carry the albedo, the pattern (carpet tiles, ceiling grid, screens, whiteboard, poster) and the light: Cycles
# bakes each piece standing on a floor under an even white sky, so contact shadows and occlusion (AO) and the
# top/side/underside fall-off are in the picture. The game draws it unlit (MeshBasicMaterial), like the floors' own boxes.
#
#   "C:/Program Files/Blender Foundation/Blender 5.2/blender.exe" --factory-startup --python tools/blender/officekit.py --python-expr "import bpy; bpy.ops.wm.quit_blender()"
#   (window showing, never --background; one heavy GPU job at a time)
#
# Writes public/models/officekit.glb (BLD_OUT overrides the folder): one mesh per piece (k_desk, k_chair, ...), positions
# and UVs only, the atlas embedded as a JPEG. Frame: the game's (y up, x east, z south); each piece stands on y 0 at its
# origin and FACES +z (a desk's sitter is on +z, a cabinet's drawers open to +z, wall pieces hang on the plane z 0).
# src/world/officeKit.ts is the other side of this contract (piece names, sizes for collision).
# After an export, check the files: node tools/models/check.mjs <the .glb files written> (glTF rules + size/triangle budgets in tools/models/budgets.json; must print OK).

import bpy, bmesh, os, sys, math, random, time

ROOT = os.path.normpath(os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', '..'))
OUT = os.environ.get('BLD_OUT') or os.path.join(ROOT, 'public', 'models')
ATLAS = int(os.environ.get('KIT_ATLAS', '2048'))
SAMPLES = int(os.environ.get('KIT_SAMPLES', '256'))
random.seed(7)

# Patterns (face attribute 'pat', read by the bake material).
PLAIN, CARPET, CEIL, SCREEN, BOARD, WOOD, FABRIC, POSTER = 0, 1, 2, 3, 4, 5, 6, 7


def lin(h):
    c = [((h >> s) & 255) / 255 for s in (16, 8, 0)]
    return tuple(x / 12.92 if x <= 0.04045 else ((x + 0.055) / 1.055) ** 2.4 for x in c)


def B(x, y, z):
    return (x, -z, y)


class P:
    """A piece: faces with their own corners, an albedo and a pattern per face."""

    def __init__(self):
        self.v, self.f, self.c, self.p = [], [], [], []

    def face(self, pts, col, pat=PLAIN):
        i = len(self.v)
        self.v.extend(pts); self.f.append(list(range(i, i + len(pts))))
        self.c.append(lin(col) if isinstance(col, int) else col); self.p.append(pat)

    def box(self, x0, x1, y0, y1, z0, z1, col, pat=PLAIN, skip='', front=None, fpat=None):
        x0, x1 = min(x0, x1), max(x0, x1); y0, y1 = min(y0, y1), max(y0, y1); z0, z1 = min(z0, z1), max(z0, z1)
        F = {
            'f': [(x0, y0, z1), (x1, y0, z1), (x1, y1, z1), (x0, y1, z1)],
            'k': [(x1, y0, z0), (x0, y0, z0), (x0, y1, z0), (x1, y1, z0)],
            'l': [(x0, y0, z0), (x0, y0, z1), (x0, y1, z1), (x0, y1, z0)],
            'r': [(x1, y0, z1), (x1, y0, z0), (x1, y1, z0), (x1, y1, z1)],
            't': [(x0, y1, z1), (x1, y1, z1), (x1, y1, z0), (x0, y1, z0)],
            'b': [(x0, y0, z0), (x1, y0, z0), (x1, y0, z1), (x0, y0, z1)],
        }
        for k, pts in F.items():
            if k in skip: continue
            if k == 'f' and front is not None: self.face(pts, front, fpat if fpat is not None else pat)
            else: self.face(pts, col, pat)

    def cyl(self, cx, cz, r, y0, y1, col, n=10, caps='t', r1=None, pat=PLAIN):
        r1 = r if r1 is None else r1
        for i in range(n):
            a0, a1 = 2 * math.pi * i / n, 2 * math.pi * (i + 1) / n
            self.face([(cx + r * math.cos(a0), y0, cz - r * math.sin(a0)), (cx + r * math.cos(a1), y0, cz - r * math.sin(a1)),
                       (cx + r1 * math.cos(a1), y1, cz - r1 * math.sin(a1)), (cx + r1 * math.cos(a0), y1, cz - r1 * math.sin(a0))], col, pat)
        if 't' in caps: self.face([(cx + r1 * math.cos(2 * math.pi * i / n), y1, cz - r1 * math.sin(2 * math.pi * i / n)) for i in range(n)], col, pat)

    def leaf(self, x, y, z, a, tilt, L, W, col):
        """A leaf blade from (x, y, z) heading a (radians round y), rising by tilt, drooping at the tip; both sides."""
        dx, dz = math.cos(a), -math.sin(a)
        px, pz = -dz * W / 2, dx * W / 2
        mid = (x + dx * L * 0.5, y + L * 0.5 * math.sin(tilt), z + dz * L * 0.5)
        tip = (x + dx * L, y + L * math.sin(tilt) * 0.55, z + dz * L)
        q = [(x, y, z), (mid[0] + px, mid[1], mid[2] + pz), tip, (mid[0] - px, mid[1], mid[2] - pz)]
        self.face(q, col); self.face(q[::-1], tuple(c * 0.8 for c in (lin(col) if isinstance(col, int) else col)))

    def obj(self, name, coll):
        me = bpy.data.meshes.new(name)
        me.from_pydata([B(*p) for p in self.v], [], self.f)
        me.update()
        alb = me.color_attributes.new('albedo', 'FLOAT_COLOR', 'CORNER')
        flat = []
        for poly in me.polygons:
            c = self.c[poly.index]
            for _ in range(poly.loop_total): flat.extend((c[0], c[1], c[2], 1.0))
        alb.data.foreach_set('color', flat)
        pa = me.attributes.new('pat', 'FLOAT', 'FACE'); pa.data.foreach_set('value', [float(x) for x in self.p])
        ob = bpy.data.objects.new(name, me)
        coll.objects.link(ob)
        return ob


WHITE, GREY, DARK, STEEL, BLACK = 0xe6e4df, 0x9a9fa4, 0x34383d, 0xb4b9be, 0x1b1d20
OAK, LIME, GREEN, CARD = 0xb08a5e, 0x84cc16, 0x2f7a3a, 0xc7a46a


def desk():
    p = P()
    p.box(-0.8, 0.8, 0.72, 0.75, -0.4, 0.4, 0xd9cdb8, WOOD)
    for x in (-0.78, 0.74): p.box(x, x + 0.04, 0, 0.72, -0.37, 0.37, 0x8d9297)
    p.box(-0.74, 0.74, 0.32, 0.7, -0.37, -0.35, 0x8d9297)
    # Monitor on an arm, keyboard, mouse, a mug, papers.
    p.box(-0.1, 0.1, 0.75, 0.765, -0.32, -0.18, DARK); p.box(-0.02, 0.02, 0.765, 1.0, -0.27, -0.23, DARK)
    p.box(-0.31, 0.31, 0.94, 1.31, -0.26, -0.22, BLACK, front=0x5b7fa6, fpat=SCREEN)
    p.box(-0.22, 0.22, 0.75, 0.765, 0.02, 0.17, 0x2b2e33); p.box(0.3, 0.36, 0.75, 0.77, 0.06, 0.14, 0x2b2e33)
    p.cyl(-0.5, 0.0, 0.04, 0.75, 0.85, [0xe8453c, 0xf2f2f2, 0x2f7de1][random.randrange(3)], n=8)
    p.box(0.45, 0.66, 0.75, 0.765, -0.25, 0.05, 0xf4f4f0)
    return p


def chair(col=0x2b3038):
    p = P()
    for i in range(5):
        a = i * 2 * math.pi / 5
        p.box(-0.02, 0.02, 0.04, 0.07, -0.02, 0.02, DARK)
        x, z = math.cos(a) * 0.3, -math.sin(a) * 0.3
        p.face([(0, 0.07, 0), (x, 0.05, z), (x, 0.08, z), (0, 0.1, 0)], DARK)
        p.cyl(x, z, 0.03, 0, 0.05, BLACK, n=6)
    p.cyl(0, 0, 0.03, 0.08, 0.44, STEEL, n=8, caps='')
    p.box(-0.25, 0.25, 0.44, 0.52, -0.24, 0.24, col, FABRIC)
    p.box(-0.23, 0.23, 0.58, 1.05, 0.24, 0.3, col, FABRIC)
    p.box(-0.03, 0.03, 0.46, 0.6, 0.26, 0.3, DARK)
    for x in (-0.27, 0.23): p.box(x, x + 0.04, 0.52, 0.66, -0.1, 0.14, DARK)
    return p


def part():
    p = P()
    p.box(-0.8, 0.8, 0.75, 1.24, -0.02, 0.02, 0x6f8a72, FABRIC)
    p.box(-0.8, 0.8, 1.24, 1.26, -0.025, 0.025, STEEL)
    return p


def wall():
    p = P()
    p.box(-0.8, 0.8, 0.06, 1.5, -0.03, 0.03, 0x7e8f9a, FABRIC)
    p.box(-0.8, 0.8, 1.5, 1.53, -0.035, 0.035, STEEL)
    for x in (-0.7, 0.7): p.box(x - 0.03, x + 0.03, 0, 0.06, -0.2, 0.2, DARK)
    return p


def cab():
    p = P()
    p.box(-0.235, 0.235, 0, 1.32, -0.31, 0.31, 0x8b9196)
    for i in range(4):
        y = 0.05 + i * 0.32
        p.box(-0.22, 0.22, y, y + 0.3, 0.31, 0.32, 0x9da3a8)
        p.box(-0.08, 0.08, y + 0.2, y + 0.23, 0.32, 0.345, STEEL)
        p.box(-0.05, 0.05, y + 0.24, y + 0.27, 0.32, 0.325, 0xf4f4f0)
    return p


def plant(big=False):
    p = P()
    s = 1.35 if big else 1.0
    p.cyl(0, 0, 0.2 * s, 0, 0.42 * s, 0xe9e6df, n=12, caps='', r1=0.24 * s)
    p.cyl(0, 0, 0.23 * s, 0.4 * s, 0.4 * s, 0x3b2f25, n=12)
    for i in range(46 if big else 34):
        a = random.uniform(0, 2 * math.pi)
        h = 0.42 * s + random.uniform(0, 0.75) * s
        r = random.uniform(0, 0.05) * s
        p.box(math.cos(a) * r - 0.006, math.cos(a) * r + 0.006, 0.4 * s, h, -math.sin(a) * r - 0.006, -math.sin(a) * r + 0.006, 0x4f6b2a)
        L = random.uniform(0.22, 0.4) * s
        p.leaf(math.cos(a) * r, h, -math.sin(a) * r, a, random.uniform(-0.3, 0.6), L, random.uniform(0.07, 0.11) * s,
               random.choice([0x3f7a2e, 0x4b8a34, 0x2f6a28, 0x5b9a3c]))
    return p


def printer():
    p = P()
    p.box(-0.3, 0.3, 0, 0.55, -0.3, 0.3, 0x5a5f66)
    p.box(-0.28, 0.28, 0.55, 1.0, -0.27, 0.27, 0xe9e9e6)
    p.box(-0.26, 0.26, 0.72, 0.74, 0.27, 0.3, 0x9aa0a6)
    p.box(-0.29, 0.29, 1.0, 1.06, -0.28, 0.28, 0xd5d6d3)
    p.box(-0.18, 0.06, 1.0, 1.03, 0.2, 0.3, BLACK, front=0x3d8fd0, fpat=SCREEN)
    p.box(-0.2, 0.2, 0.84, 0.86, 0.27, 0.36, 0xf7f7f4)
    for i in range(3): p.box(-0.25, 0.25, 0.08 + i * 0.15, 0.1 + i * 0.15, 0.3, 0.31, 0x2b2e33)
    return p


def cardp():
    """Two ID card printers (the owner's Fargo, simplified, in SpeedScan's green) on a bench, cards in the hoppers."""
    p = P()
    p.box(-0.7, 0.7, 0.72, 0.76, -0.3, 0.3, 0xd8dcdf)
    for x in (-0.66, 0.62): p.box(x, x + 0.04, 0, 0.72, -0.28, 0.28, 0x6b7177)
    p.box(-0.62, 0.62, 0.15, 0.18, -0.28, 0.28, 0x6b7177)
    for i, cx in enumerate((-0.33, 0.33)):
        p.box(cx - 0.14, cx + 0.14, 0.76, 0.98, -0.24, 0.16, 0xf1f2f0)
        p.box(cx - 0.141, cx + 0.141, 0.86, 0.9, -0.241, 0.161, LIME)
        p.box(cx - 0.1, cx + 0.1, 0.98, 1.03, -0.22, -0.04, 0x2b2e33)
        p.box(cx - 0.05, cx + 0.05, 0.92, 0.95, 0.16, 0.165, BLACK, front=0x7bd14a, fpat=SCREEN)
        p.box(cx - 0.06, cx + 0.06, 0.76, 0.8, 0.16, 0.26, 0x2b2e33)
        for k in range(4): p.box(cx - 0.044, cx + 0.044, 0.8 + k * 0.004, 0.803 + k * 0.004, 0.18, 0.234, [0xe8453c, 0x2f7de1, 0xf2c230, 0xffffff][(k + i) % 4])
        for k in range(6): p.box(cx - 0.044, cx + 0.044, 1.03 + k * 0.004, 1.033 + k * 0.004, -0.19, -0.136, 0xffffff)
    for k in range(5): p.box(0.02 + k * 0.05, 0.06 + k * 0.05, 0.76, 0.8 + (k % 3) * 0.02, 0.12, 0.17, [0xe8453c, 0x2f7de1, 0xf2c230, 0x3aa65c, 0xffffff][k])
    return p


def board():
    p = P()
    p.box(-0.9, 0.9, 0.9, 2.0, 0, 0.025, STEEL, front=0xf6f7f5, fpat=BOARD)
    p.box(-0.9, 0.9, 0.86, 0.9, 0, 0.07, STEEL)
    for i, c in enumerate((0x2f5fd0, 0xd03a2f, 0x1b1d20)): p.box(-0.5 + i * 0.16, -0.38 + i * 0.16, 0.9, 0.915, 0.03, 0.045, c)
    return p


def poster():
    p = P()
    p.box(-0.42, 0.42, 1.1, 2.24, 0, 0.02, BLACK)
    p.box(-0.39, 0.39, 1.13, 2.21, 0.02, 0.022, 0x1f2a1c, front=0x84cc16, fpat=POSTER)
    return p


def kitchen():
    p = P()
    W = 3.0
    p.box(-W / 2, W / 2 - 0.75, 0.1, 0.87, 0, 0.58, 0xf0eee8)
    p.box(-W / 2, W / 2 - 0.75, 0, 0.1, 0, 0.53, 0x2b2e33)
    for i in range(3):
        x = -W / 2 + 0.05 + i * 0.75
        p.box(x, x + 0.7, 0.12, 0.85, 0.58, 0.59, 0xe6e3dc)
        p.box(x + 0.3, x + 0.4, 0.75, 0.77, 0.59, 0.61, STEEL)
    p.box(-W / 2, W / 2 - 0.75, 0.87, 0.91, 0, 0.62, 0x3a3d40)
    p.box(-0.55, -0.05, 0.88, 0.911, 0.1, 0.5, 0x8e959b)
    p.cyl(-0.3, 0.08, 0.015, 0.91, 1.15, STEEL, n=6)
    p.box(-W / 2, W / 2 - 0.75, 0.91, 1.45, 0, 0.01, 0xd8e2e6, CEIL)
    p.box(-W / 2, W / 2 - 0.75, 1.45, 2.15, 0, 0.36, 0xf0eee8)
    for i in range(3): p.box(-W / 2 + 0.05 + i * 0.75, -W / 2 + 0.75 + i * 0.75, 1.47, 2.13, 0.36, 0.37, 0xe6e3dc)
    p.box(W / 2 - 0.72, W / 2, 0, 2.05, 0, 0.66, 0xdfe1e2)
    p.box(W / 2 - 0.7, W / 2 - 0.02, 1.25, 1.27, 0.66, 0.67, 0xb4b9be)
    p.box(W / 2 - 0.66, W / 2 - 0.62, 0.7, 1.15, 0.67, 0.71, STEEL); p.box(W / 2 - 0.66, W / 2 - 0.62, 1.35, 1.8, 0.67, 0.71, STEEL)
    p.box(0.25, 0.75, 0.91, 1.2, 0.05, 0.42, 0x2b2e33, front=0x1b1d20)
    p.box(-1.3, -1.0, 0.91, 1.3, 0.08, 0.4, BLACK); p.box(-1.25, -1.05, 1.1, 1.14, 0.4, 0.41, 0xff5a2a)
    for k in range(3): p.cyl(-0.85 + k * 0.1, 0.4, 0.04, 0.91, 1.0, [0xe8453c, 0xffffff, 0x84cc16][k], n=8)
    return p


def gframe():
    p = P()
    p.box(-0.03, 0.03, 0, 2.7, -0.03, 0.03, 0x2b3036)
    p.box(0, 1.2, 2.66, 2.72, -0.03, 0.03, 0x2b3036)
    p.box(0, 1.2, 0, 0.06, -0.03, 0.03, 0x2b3036)
    p.box(0.03, 1.17, 1.1, 1.22, -0.012, 0.012, 0xdfe6ea)
    return p


def mtable():
    p = P()
    p.box(-1.2, 1.2, 0.72, 0.76, -0.55, 0.55, 0xd9cdb8, WOOD)
    for x in (-0.8, 0.8): p.box(x - 0.08, x + 0.08, 0, 0.72, -0.25, 0.25, 0x5a5f66); p.box(x - 0.3, x + 0.3, 0, 0.03, -0.35, 0.35, 0x5a5f66)
    p.box(-0.12, 0.12, 0.76, 0.8, -0.12, 0.12, BLACK)
    p.box(0.4, 0.72, 0.76, 0.775, 0.0, 0.22, 0x9aa0a6); p.box(0.4, 0.72, 0.775, 0.98, 0.0, 0.012, BLACK, front=0x5b7fa6, fpat=SCREEN)
    p.box(-0.7, -0.4, 0.76, 0.77, -0.1, 0.15, 0xf4f4f0)
    return p


def ceil():
    p = P()
    p.face([(-1.2, 0, -1.2), (1.2, 0, -1.2), (1.2, 0, 1.2), (-1.2, 0, 1.2)], 0xe3e3df, CEIL)
    return p


def carpet():
    p = P()
    p.face([(-1.2, 0, 1.2), (1.2, 0, 1.2), (1.2, 0, -1.2), (-1.2, 0, -1.2)], 0x55606b, CARPET)
    return p


def boxes():
    p = P()
    for (x, z, y, w, d, h) in ((0, 0, 0, 0.6, 0.45, 0.4), (0.62, 0.05, 0, 0.55, 0.45, 0.42), (0.3, 0.02, 0.4, 0.6, 0.42, 0.38), (0.05, 0.5, 0, 0.5, 0.4, 0.35)):
        p.box(x - w / 2, x + w / 2, y, y + h, z - d / 2, z + d / 2, CARD)
        p.box(x - w / 2, x + w / 2, y + h - 0.1, y + h - 0.05, z - d / 2 - 0.002, z + d / 2 + 0.002, 0x9a7a48)
    return p


def bin_():
    p = P()
    p.cyl(0, 0, 0.15, 0, 0.36, 0x3c4045, n=10, caps='', r1=0.17)
    p.cyl(0, 0, 0.14, 0.04, 0.04, 0x1b1d20, n=10)
    return p


def cooler():
    p = P()
    p.box(-0.16, 0.16, 0, 1.0, -0.16, 0.16, 0xeceae4)
    p.box(-0.1, 0.1, 0.78, 0.8, 0.16, 0.2, 0x2f7de1)
    p.cyl(0, 0, 0.14, 1.0, 1.42, (0.45, 0.62, 0.8), n=12)
    return p


PIECES = {
    'k_desk': desk, 'k_chair': chair, 'k_part': part, 'k_wall': wall, 'k_cab': cab, 'k_plant': plant,
    'k_plantbig': lambda: plant(True), 'k_printer': printer, 'k_cardp': cardp, 'k_board': board, 'k_poster': poster,
    'k_kitchen': kitchen, 'k_gframe': gframe, 'k_mtable': mtable, 'k_ceil': ceil, 'k_carpet': carpet, 'k_boxes': boxes,
    'k_bin': bin_, 'k_cooler': cooler,
}
WALLED = {'k_board', 'k_poster', 'k_kitchen'}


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


def sock(node, ident, out=False):
    for s in (node.outputs if out else node.inputs):
        if s.identifier == ident: return s
    raise KeyError(ident)


def bake_material(img):
    m = bpy.data.materials.new('kit_bake'); m.use_nodes = True
    nt = m.node_tree; nt.nodes.clear(); N = nt.nodes.new; L = nt.links.new
    alb = N('ShaderNodeAttribute'); alb.attribute_name = 'albedo'
    pat = N('ShaderNodeAttribute'); pat.attribute_name = 'pat'
    tc = N('ShaderNodeTexCoord')
    sep = N('ShaderNodeSeparateXYZ'); L(tc.outputs['Object'], sep.inputs[0])
    vn = N("ShaderNodeCombineXYZ"); L(sep.outputs["X"], vn.inputs["X"]); L(sep.outputs["Z"], vn.inputs["Y"]); vert = vn.outputs[0]
    flat = tc.outputs['Object']

    def tint(col_out, k):
        mm = N('ShaderNodeMix'); mm.data_type = 'RGBA'; mm.blend_type = 'MULTIPLY'
        sock(mm, 'Factor_Float').default_value = k
        L(alb.outputs['Color'], sock(mm, 'A_Color')); L(col_out, sock(mm, 'B_Color'))
        return sock(mm, 'Result_Color', True)

    def brick(vec, w, h, c1, c2, mortar, ms, off=0.0):
        b = N('ShaderNodeTexBrick'); b.offset = off
        L(vec, b.inputs['Vector']); b.inputs['Scale'].default_value = 1.0
        b.inputs['Brick Width'].default_value = w; b.inputs['Row Height'].default_value = h
        b.inputs['Color1'].default_value = c1 + (1,); b.inputs['Color2'].default_value = c2 + (1,)
        b.inputs['Mortar'].default_value = mortar + (1,); b.inputs['Mortar Size'].default_value = ms
        b.inputs['Mortar Smooth'].default_value = 0.2
        return b.outputs['Color']

    def noise(vec, scale, lo, hi):
        n = N('ShaderNodeTexNoise'); L(vec, n.inputs['Vector']); n.inputs['Scale'].default_value = scale; n.inputs['Detail'].default_value = 6
        r = N('ShaderNodeMapRange'); L(n.outputs['Fac'], r.inputs['Value']); r.inputs['To Min'].default_value = lo; r.inputs['To Max'].default_value = hi
        return r.outputs['Result']

    def mulf(c, f):
        mm = N('ShaderNodeMix'); mm.data_type = 'RGBA'; mm.blend_type = 'MULTIPLY'; sock(mm, 'Factor_Float').default_value = 1
        L(c, sock(mm, 'A_Color'))
        cc = N('ShaderNodeCombineColor'); L(f, cc.inputs[0]); L(f, cc.inputs[1]); L(f, cc.inputs[2])
        L(cc.outputs[0], sock(mm, 'B_Color'))
        return sock(mm, 'Result_Color', True)

    pats = {}
    # Carpet tiles 0.5 m, every other one a touch lighter (quarter-turned pile), fine fleck.
    pats[CARPET] = mulf(tint(brick(flat, 0.5, 0.5, (0.95, 0.95, 0.95), (1.12, 1.12, 1.12), (0.55, 0.55, 0.55), 0.004), 1), noise(flat, 160, 0.82, 1.12))
    # Ceiling: 0.6 m tiles in a white T-bar grid, the tiles finely fissured.
    pats[CEIL] = mulf(brick(flat, 0.6, 0.6, (0.86, 0.86, 0.84), (0.84, 0.84, 0.82), (0.97, 0.97, 0.97), 0.02), noise(flat, 90, 0.9, 1.05))
    # Screens: rows of a UI on the face's own colour.
    pats[SCREEN] = tint(brick(vert, 0.21, 0.04, (1.0, 1.0, 1.0), (0.55, 0.6, 0.7), (0.25, 0.28, 0.32), 0.012, 0.3), 1)
    # Whiteboard: white with faint marker strokes and ghosting.
    wv = N('ShaderNodeTexWave'); L(vert, wv.inputs['Vector']); wv.inputs['Scale'].default_value = 3.0; wv.inputs['Distortion'].default_value = 9; wv.inputs['Detail'].default_value = 3
    rr = N('ShaderNodeValToRGB'); L(wv.outputs['Fac'], rr.inputs[0])
    rr.color_ramp.elements[0].position = 0.0; rr.color_ramp.elements[0].color = (0.2, 0.3, 0.75, 1)
    rr.color_ramp.elements[1].position = 0.06; rr.color_ramp.elements[1].color = (0.96, 0.97, 0.96, 1)
    pats[BOARD] = rr.outputs['Color']
    # Wood (desk tops): long soft grain.
    wd = N('ShaderNodeTexWave'); L(flat, wd.inputs['Vector']); wd.inputs['Scale'].default_value = 1.2; wd.inputs['Distortion'].default_value = 4
    rw = N('ShaderNodeMapRange'); L(wd.outputs['Fac'], rw.inputs['Value']); rw.inputs['To Min'].default_value = 0.88; rw.inputs['To Max'].default_value = 1.05
    pats[WOOD] = mulf(alb.outputs['Color'], rw.outputs['Result'])
    pats[FABRIC] = mulf(alb.outputs['Color'], noise(flat, 220, 0.85, 1.08))
    # Poster: SpeedScan's lime to green, a dark band with "type" in it.
    pb = brick(vert, 0.9, 0.12, (0.25, 0.6, 0.02), (0.04, 0.3, 0.06), (0.02, 0.05, 0.02), 0.01)
    pats[POSTER] = pb
    cur = alb.outputs['Color']
    for k, out in pats.items():
        cmp = N('ShaderNodeMath'); cmp.operation = 'COMPARE'; L(pat.outputs['Fac'], cmp.inputs[0]); cmp.inputs[1].default_value = k; cmp.inputs[2].default_value = 0.5
        mm = N('ShaderNodeMix'); mm.data_type = 'RGBA'
        L(cmp.outputs[0], sock(mm, 'Factor_Float')); L(cur, sock(mm, 'A_Color')); L(out, sock(mm, 'B_Color'))
        cur = sock(mm, 'Result_Color', True)
    df = N('ShaderNodeBsdfDiffuse'); o = N('ShaderNodeOutputMaterial')
    L(cur, df.inputs['Color']); L(df.outputs[0], o.inputs[0])
    it = N('ShaderNodeTexImage'); it.image = img
    nt.nodes.active = it
    return m


def show():
    try:
        for area in bpy.context.screen.areas:
            if area.type == 'VIEW_3D':
                sp = area.spaces.active
                sp.shading.type = 'MATERIAL'
                with bpy.context.temp_override(area=area, region=[r for r in area.regions if r.type == 'WINDOW'][0]):
                    bpy.ops.view3d.view_all()
        bpy.ops.wm.redraw_timer(type='DRAW_WIN_SWAP', iterations=1)
    except Exception as e:
        print('KIT_VIEW', e)


def main():
    t0 = time.time()
    for ob in list(bpy.data.objects): bpy.data.objects.remove(ob)
    sc = bpy.context.scene; coll = sc.collection
    img = bpy.data.images.new('officekit_atlas', ATLAS, ATLAS, alpha=False)
    img.colorspace_settings.name = 'sRGB'
    mat = bake_material(img)
    obs = []
    for i, (name, fn) in enumerate(PIECES.items()):
        ob = fn().obj(name, coll)
        ob.data.materials.append(mat)
        gx, gz = (i % 5) * 5.0, (i // 5) * 5.0
        ob.location = B(gx, 3.0 if name == 'k_ceil' else 0.0, gz)
        obs.append(ob)
        if name in WALLED:
            w = P(); w.box(gx - 2, gx + 2, 0, 3, gz - 0.2, gz, 0xd9d9d6); wo = w.obj(name + '_wall', coll)
    # The floor everything stands on (not exported), mid grey: the light it sends up is the room's.
    fl = P(); fl.face([(-5, 0, 25), (30, 0, 25), (30, 0, -5), (-5, 0, -5)], 0x8a8a86); fo = fl.obj('kit_floor', coll)
    gm = bpy.data.materials.new('kit_env'); gm.use_nodes = True
    nt = gm.node_tree; nt.nodes.clear(); a = nt.nodes.new('ShaderNodeAttribute'); a.attribute_name = 'albedo'
    d = nt.nodes.new('ShaderNodeBsdfDiffuse'); o = nt.nodes.new('ShaderNodeOutputMaterial')
    nt.links.new(a.outputs['Color'], d.inputs['Color']); nt.links.new(d.outputs[0], o.inputs[0])
    for ob in coll.objects:
        if ob not in obs: ob.data.materials.append(gm)
    w = bpy.data.worlds.new('kit_sky'); w.use_nodes = True; sc.world = w
    bg = w.node_tree.nodes.get('Background'); bg.inputs[0].default_value = (1, 1, 1, 1); bg.inputs[1].default_value = 1.0
    # One atlas: unwrap every piece, pack all the islands together.
    bpy.ops.object.select_all(action='DESELECT')
    for ob in obs: ob.select_set(True)
    bpy.context.view_layer.objects.active = obs[0]
    for ob in obs: ob.data.uv_layers.new(name='UVMap')
    bpy.ops.object.mode_set(mode='EDIT')
    bpy.ops.mesh.select_all(action='SELECT')
    bpy.ops.uv.smart_project(angle_limit=math.radians(50), island_margin=0.004, scale_to_bounds=False)
    bpy.ops.uv.select_all(action='SELECT')
    bpy.ops.uv.pack_islands(rotate=True, margin=0.004)
    bpy.ops.object.mode_set(mode='OBJECT')
    print('KIT_BUILT', len(obs), sum(len(o.data.polygons) for o in obs), round(time.time() - t0, 1), flush=True)
    show()
    dev = cycles_gpu(sc)
    sc.cycles.samples = SAMPLES; sc.cycles.use_denoising = False
    sc.render.bake.margin = 8; sc.render.bake.use_clear = True; sc.render.bake.target = 'IMAGE_TEXTURES'
    sc.render.bake.use_pass_direct = True; sc.render.bake.use_pass_indirect = True; sc.render.bake.use_pass_color = True
    t1 = time.time()
    bpy.ops.object.bake(type='DIFFUSE', pass_filter={'DIRECT', 'INDIRECT', 'COLOR'}, margin=8, use_clear=True)
    print('KIT_BAKED', dev, round(time.time() - t1, 1), flush=True)
    os.makedirs(OUT, exist_ok=True)
    png = os.path.join(ROOT, 'scratch', 'art5', 'officekit_atlas.png')
    os.makedirs(os.path.dirname(png), exist_ok=True)
    img.filepath_raw = png; img.file_format = 'PNG'; img.save()
    # Export: a plain material with the atlas, positions and UVs only.
    em = bpy.data.materials.new('officekit'); em.use_nodes = True
    bs = em.node_tree.nodes.get('Principled BSDF'); ti = em.node_tree.nodes.new('ShaderNodeTexImage'); ti.image = img
    em.node_tree.links.new(ti.outputs['Color'], bs.inputs['Base Color'])
    for ob in obs:
        ob.data.materials.clear(); ob.data.materials.append(em)
        for k in [c.name for c in ob.data.color_attributes]: ob.data.color_attributes.remove(ob.data.color_attributes[k])
        ob.location = (0, 0, 0)
    bpy.ops.object.select_all(action='DESELECT')
    for ob in obs: ob.select_set(True)
    path = os.path.join(OUT, 'officekit.glb')
    bpy.ops.export_scene.gltf(filepath=path, export_format='GLB', use_selection=True, export_yup=True, export_apply=False,
                              export_texcoords=True, export_normals=False, export_tangents=False, export_materials='EXPORT',
                              export_image_format='JPEG', export_jpeg_quality=88, export_animations=False, export_skins=False,
                              export_morph=False, export_extras=False)
    print('KIT_DONE', round(os.path.getsize(path) / 1000), 'kB', round(time.time() - t0, 1), 's', flush=True)
    show()


try:
    main()
except Exception:
    import traceback; traceback.print_exc(); print('KIT_FAIL', flush=True)
