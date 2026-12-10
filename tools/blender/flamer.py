# The flamethrower ("Patio Heater", fire part two unit 4), modelled by script in Blender and exported as .glb.
#
#   "C:/Program Files/Blender Foundation/Blender 5.2/blender.exe" --factory-startup --python tools/blender/flamer.py --python-expr "import bpy; bpy.ops.wm.quit_blender()" [-- --render]
#   (with its window showing, never --background: the owner watches the screen)
#
# Writes public/models/flamer.glb (this script writes a .glb: after an export run `node tools/models/check.mjs flamer.glb`,
# which must print OK) with two nodes, each in the GAME's frame (x = her left, y = up, z = forward), passed through B()
# into Blender's Z-up frame so the glTF exporter's Y-up conversion lands it back where it started:
#   flamer_wand  the wand, held as ent/weapons.ts holds every weapon: the rear grip (her right hand) at the origin, the
#                barrel along +Z. Safety-yellow valve body, a steel fuel tube, a front grip on a clamp, a ribbed
#                heat shroud with black hazard bands, a brass nozzle, and under it the pilot igniter (a thin tube ending in a
#                brass cup: the pilot flame burns at PILOT below). The hose fitting drops from the back (HOSE_WAND).
#   flamer_tank  the back pack: origin on the middle of her upper back, the pack behind her (-Z). Two red fuel cylinders
#                with domed ends, hazard clamp bands and cream label bands, a blue-grey propellant bottle between them, a
#                brass manifold with valve wheels and a pressure gauge on top, a steel backboard and two shoulder straps.
#                The hose leaves the bottom of the right-hand cylinder (HOSE_TANK); the flexible hose between the two is
#                drawn by the game (src/ent/flamer.ts), since the two halves move apart.
# Three materials per node (metal, paint, rubber), so three draw calls each; colour is per vertex (COLOR_0).
# With -- --render, a preview still goes to scratch/fire6/flamer_blender.png.

import bpy, bmesh, os, sys, math, json
from math import sin, cos, pi, tau
from mathutils import Vector, Matrix

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
OUT = os.path.join(ROOT, 'public', 'models', 'flamer.glb')
ARGS = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else []

# Where things meet (game frame), mirrored in src/ent/flamer.ts.
PILOT = (0.0, -0.05, 0.676)
HOSE_WAND = (0.0, -0.085, -0.2)
HOSE_TANK = (-0.12, -0.43, -0.07)

YELLOW, BLACK, RED, CREAM, BLUE = 0xe8b21a, 0x16171a, 0xb8321f, 0xe6dcc0, 0x45627e
STEEL, DARKSTEEL, BRASS, CHROME = 0x8d939a, 0x3a3e44, 0xb58a3a, 0xc9ced2
WEB = 0x2b2a27

MATS = ('metal', 'paint', 'rubber')


def srgb(hexv):
    """The colour layer is linear float: hex sRGB to linear."""
    out = []
    for s in (16, 8, 0):
        c = ((hexv >> s) & 255) / 255
        out.append(c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4)
    return out + [1.0]


def B(p):
    """Game frame (x, y up, z forward) to Blender's (x, -z, y)."""
    return Vector((p[0], -p[2], p[1]))


class Part:
    def __init__(self, name):
        self.name = name
        self.bm = bmesh.new()
        self.col = self.bm.loops.layers.color.new('Col')

    def face(self, vs, color, mat, smooth=True):
        f = self.bm.faces.new(vs)
        f.material_index = MATS.index(mat)
        f.smooth = smooth
        c = srgb(color)
        for l in f.loops: l[self.col] = c
        return f

    def sweep(self, pts, radii, color, mat, seg=10, cap0=True, cap1=True, loop=False, colors=None, flat=1.0, up=None):
        """A tube along a polyline of game-frame points, radius per point (0 closes it to a point). colors: per segment."""
        n = len(pts)
        P = [Vector(p) for p in pts]
        rings = []
        prev_side = None
        for i in range(n):
            if loop:
                t = (P[(i + 1) % n] - P[(i - 1) % n])
            else:
                t = (P[min(i + 1, n - 1)] - P[max(i - 1, 0)])
            t.normalize()
            if prev_side is None:
                ref = Vector(up) if up else (Vector((0, 1, 0)) if abs(t.y) < 0.9 else Vector((1, 0, 0)))
                side = t.cross(ref).normalized()
            else:
                side = (prev_side - t * prev_side.dot(t)).normalized()
            prev_side = side
            upv = side.cross(t).normalized()
            ring = []
            for k in range(seg):
                a = k / seg * tau
                off = side * cos(a) * radii[i] + upv * sin(a) * radii[i] * flat
                ring.append(self.bm.verts.new(B(P[i] + off)))
            rings.append(ring)
        m = n if loop else n - 1
        for i in range(m):
            r0, r1 = rings[i], rings[(i + 1) % n]
            c = colors[i] if colors else color
            for k in range(seg):
                k1 = (k + 1) % seg
                self.face([r0[k], r0[k1], r1[k1], r1[k]], c, mat)
        if not loop:
            if cap0 and radii[0] > 0: self.face(list(reversed(rings[0])), color, mat, smooth=False)
            if cap1 and radii[-1] > 0: self.face(rings[-1], color, mat, smooth=False)

    def lathe(self, base, axis, prof, color, mat, seg=16, colors=None):
        """Turn a profile [(r, h)] about an axis from base (game frame)."""
        a = Vector(axis).normalized()
        pts = [tuple(Vector(base) + a * h) for _, h in prof]
        self.sweep(pts, [r for r, _ in prof], color, mat, seg=seg, colors=colors, cap0=prof[0][0] > 0, cap1=prof[-1][0] > 0)

    def torus(self, c, axis, R, r, color, mat, seg=20, tube=8):
        a = Vector(axis).normalized()
        ref = Vector((0, 1, 0)) if abs(a.y) < 0.9 else Vector((1, 0, 0))
        u = a.cross(ref).normalized(); v = a.cross(u).normalized()
        pts = [tuple(Vector(c) + (u * cos(t) + v * sin(t)) * R) for t in (k / seg * tau for k in range(seg))]
        self.sweep(pts, [r] * seg, color, mat, seg=tube, loop=True)

    def box(self, c, size, color, mat, rot=(0, 0, 0)):
        sx, sy, sz = (s / 2 for s in size)
        R = Matrix.Rotation(rot[0], 3, 'X') @ Matrix.Rotation(rot[1], 3, 'Y') @ Matrix.Rotation(rot[2], 3, 'Z')
        corners = []
        for x in (-sx, sx):
            for y in (-sy, sy):
                for z in (-sz, sz):
                    corners.append(self.bm.verts.new(B(Vector(c) + R @ Vector((x, y, z)))))
        idx = [(0, 1, 3, 2), (4, 6, 7, 5), (0, 4, 5, 1), (2, 3, 7, 6), (0, 2, 6, 4), (1, 5, 7, 3)]
        for q in idx: self.face([corners[i] for i in q], color, mat, smooth=False)

    def finish(self):
        bmesh.ops.recalc_face_normals(self.bm, faces=self.bm.faces)
        me = bpy.data.meshes.new(self.name)
        self.bm.to_mesh(me)
        self.bm.free()
        me.set_sharp_from_angle(angle=math.radians(40))
        # As 8-bit colour (the exporter then writes COLOR_0 normalised, a quarter of the float size). The exporter writes
        # COLOR_0 from the ACTIVE colour attribute: make it the active and the render one.
        src = me.color_attributes['Col']
        vals = [0.0] * (len(me.loops) * 4)
        src.data.foreach_get('color', vals)
        me.color_attributes.remove(src)
        ca = me.color_attributes.new('Col', 'BYTE_COLOR', 'CORNER')
        ca.data.foreach_set('color', vals)
        me.color_attributes.active_color = ca
        me.color_attributes.render_color_index = me.color_attributes.find('Col')
        ob = bpy.data.objects.new(self.name, me)
        bpy.context.scene.collection.objects.link(ob)
        for m in MATS: me.materials.append(material(m))
        return ob


_mats = {}


def material(kind):
    if kind in _mats: return _mats[kind]
    m = bpy.data.materials.new('flamer_' + kind)
    m.use_nodes = True
    nt = m.node_tree
    bsdf = next(n for n in nt.nodes if n.type == 'BSDF_PRINCIPLED')
    vc = nt.nodes.new('ShaderNodeVertexColor'); vc.layer_name = 'Col'
    nt.links.new(vc.outputs['Color'], bsdf.inputs['Base Color'])
    bsdf.inputs['Metallic'].default_value = {'metal': 1.0, 'paint': 0.0, 'rubber': 0.0}[kind]
    bsdf.inputs['Roughness'].default_value = {'metal': 0.32, 'paint': 0.38, 'rubber': 0.82}[kind]
    _mats[kind] = m
    return m


# ── The wand ─────────────────────────────────────────────────────────────────

def wand():
    w = Part('flamer_wand')
    # Rear pistol grip (her right hand at the origin), raked back, with finger ridges.
    w.sweep([(0, 0.0, 0.005), (0, -0.06, -0.012), (0, -0.115, -0.03)], [0.019, 0.017, 0.018], BLACK, 'rubber', seg=10, flat=1.35)
    for k in range(3):
        y = -0.03 - k * 0.025
        w.torus((0, y, 0.004 - (y * 0.3)), (0, 1, -0.3), 0.018, 0.004, BLACK, 'rubber', seg=10, tube=4)
    w.box((0, -0.025, 0.035), (0.008, 0.03, 0.01), DARKSTEEL, 'metal', rot=(0.3, 0, 0))
    w.sweep([(0, -0.005, 0.012), (0, -0.05, 0.062), (0, -0.045, 0.012)], [0.004] * 3, DARKSTEEL, 'metal', seg=6)
    # Valve body: a yellow block over the grip, the fuel valve's red wheel on top.
    w.box((0, 0.012, -0.05), (0.052, 0.058, 0.15), YELLOW, 'paint')
    w.box((0, 0.012, -0.05), (0.056, 0.012, 0.152), BLACK, 'paint')
    w.lathe((0, 0.041, -0.06), (0, 1, 0), [(0.006, 0), (0.006, 0.02)], BRASS, 'metal', seg=8)
    w.torus((0, 0.062, -0.06), (0, 1, 0), 0.024, 0.0045, RED, 'paint', seg=16, tube=6)
    for a in (0, pi / 3, 2 * pi / 3):
        w.box((0, 0.062, -0.06), (0.046, 0.005, 0.006), RED, 'paint', rot=(0, a, 0))
    # Fuel tube from the valve to the nozzle.
    w.sweep([(0, 0.005, 0.02), (0, 0.005, 0.62)], [0.0175, 0.0175], STEEL, 'metal', seg=12)
    # Front grip on a yellow clamp band.
    w.lathe((0, 0.005, 0.285), (0, 0, 1), [(0.027, 0), (0.027, 0.045)], YELLOW, 'paint', seg=14)
    w.sweep([(0, -0.012, 0.305), (0, -0.07, 0.31), (0, -0.125, 0.318)], [0.017, 0.016, 0.0175], BLACK, 'rubber', seg=10)
    # Igniter box under the tube: a black case with a red lamp, wire to the pilot tube.
    w.box((0, -0.028, 0.17), (0.034, 0.036, 0.11), BLACK, 'rubber')
    w.box((0, -0.028, 0.226), (0.012, 0.012, 0.004), RED, 'paint')
    # Heat shroud: ribbed, safety yellow with black hazard bands.
    prof, cols = [], []
    z = 0.37
    for k in range(8):
        prof += [(0.039, z), (0.044, z + 0.012), (0.044, z + 0.018), (0.039, z + 0.03)]
        z += 0.03
    for i in range(len(prof) - 1):
        cols.append(BLACK if (i // 8) % 2 == 1 else YELLOW)
    w.lathe((0, 0.005, 0), (0, 0, 1), [(0.02, 0.36), (0.039, 0.37)] + prof[1:] + [(0.02, z + 0.005)], YELLOW, 'paint', seg=12,
            colors=[YELLOW] + cols + [YELLOW, YELLOW])
    # Brass nozzle, a lip and the dark bore.
    w.lathe((0, 0.005, 0.6), (0, 0, 1), [(0.024, 0), (0.026, 0.01), (0.019, 0.05), (0.021, 0.058), (0.021, 0.066), (0.009, 0.066), (0.009, 0.06)],
            BRASS, 'metal', seg=16)
    w.lathe((0, 0.005, 0.659), (0, 0, 1), [(0.0088, 0), (0, 0.001)], BLACK, 'rubber', seg=10)
    # Pilot igniter: a thin tube under the nozzle to a brass cup.
    w.sweep([(0, -0.012, 0.226), (0, -0.05, 0.3), (0, -0.05, 0.645)], [0.005, 0.005, 0.005], DARKSTEEL, 'metal', seg=6)
    w.lathe((0, -0.05, 0.64), (0, 0, 1), [(0.006, 0), (0.012, 0.012), (0.012, 0.03), (0.009, 0.03), (0.009, 0.026)], BRASS, 'metal', seg=10)
    w.box((0, -0.03, 0.56), (0.01, 0.04, 0.01), DARKSTEEL, 'metal')
    # Hose fitting out of the back of the valve body, brass collar.
    w.sweep([(0, -0.005, -0.12), (0, -0.03, -0.165), (0, -0.075, -0.19), HOSE_WAND], [0.014, 0.014, 0.0145, 0.0145], DARKSTEEL, 'metal', seg=10)
    w.lathe(HOSE_WAND, (0, -0.5, -0.5), [(0.018, -0.006), (0.018, 0.012)], BRASS, 'metal', seg=10)
    return w.finish()


# ── The back pack ────────────────────────────────────────────────────────────

def tank():
    t = Part('flamer_tank')
    # Backboard and its frame.
    t.box((0, -0.08, -0.035), (0.24, 0.42, 0.018), DARKSTEEL, 'metal')
    for x in (-0.13, 0.13):
        t.sweep([(x, 0.15, -0.04), (x, -0.32, -0.04)], [0.011, 0.011], DARKSTEEL, 'metal', seg=8)
    t.sweep([(-0.13, -0.32, -0.04), (0.13, -0.32, -0.04)], [0.011, 0.011], DARKSTEEL, 'metal', seg=8)
    # Two fuel cylinders with domed ends; cream label band; black clamp bands with hazard yellow buckles.
    R = 0.086
    for x in (-0.1, 0.1):
        prof = [(0, -0.36)]
        for k in range(1, 5): a = k / 4 * pi / 2; prof.append((R * sin(a), -0.36 + 0.06 * (1 - cos(a))))
        prof += [(R, -0.06), (R, 0.04)]
        for k in range(0, 5): a = k / 4 * pi / 2; prof.append((R * cos(a) if k < 4 else 0, 0.2 + 0.06 * sin(a)))
        cols = [RED] * (len(prof) - 1)
        cols[5] = CREAM
        t.lathe((x, 0, -0.135), (0, 1, 0), prof, RED, 'paint', seg=14, colors=cols)
        for y in (0.13, -0.24):
            t.torus((x, y, -0.135), (0, 1, 0), R + 0.004, 0.006, BLACK, 'rubber', seg=14, tube=4)
        t.box((x, 0.2 + 0.075, -0.135), (0.02, 0.03, 0.02), BRASS, 'metal')
        t.torus((x, 0.3, -0.135), (0, 1, 0), 0.022, 0.0045, RED, 'paint', seg=14, tube=5)
    for y in (0.13, -0.24):
        t.box((0, y, -0.05), (0.05, 0.03, 0.02), YELLOW, 'paint')
    # Propellant bottle between them, behind: blue-grey, with its own valve.
    prof = [(0, -0.2)]
    for k in range(1, 6): a = k / 6 * pi; prof.append((0.064 * sin(a), -0.2 + 0.064 * (1 - cos(a)) * 1.8))
    prof.append((0.0, -0.2 + 0.064 * 2 * 1.8))
    t.lathe((0, 0, -0.235), (0, 1, 0), prof, BLUE, 'paint', seg=12)
    t.lathe((0, 0.03, -0.235), (0, 1, 0), [(0.012, 0), (0.012, 0.04)], BRASS, 'metal', seg=8)
    # Manifold: a brass pipe across the tops into the regulator and its gauge (white face, black rim, red needle).
    t.sweep([(-0.1, 0.29, -0.135), (-0.05, 0.31, -0.16), (0.05, 0.31, -0.16), (0.1, 0.29, -0.135)], [0.011] * 4, BRASS, 'metal', seg=8)
    t.sweep([(0, 0.07, -0.235), (0, 0.2, -0.235), (0, 0.31, -0.16)], [0.009] * 3, BRASS, 'metal', seg=8)
    t.lathe((0, 0.33, -0.2), (0, 0.3, -1), [(0.034, 0), (0.034, 0.022)], BLACK, 'rubber', seg=16)
    t.lathe((0, 0.33, -0.2), (0, 0.3, -1), [(0.029, 0.0225), (0, 0.0226)], CREAM, 'paint', seg=16)
    t.box((0.008, 0.344, -0.222), (0.03, 0.003, 0.003), RED, 'paint', rot=(0.29, 0, 0.6))
    # Hose outlet from the bottom of the right-hand cylinder (her right: -x).
    t.sweep([(-0.1, -0.36, -0.135), (-0.105, -0.4, -0.12), HOSE_TANK], [0.014, 0.014, 0.0145], DARKSTEEL, 'metal', seg=10)
    t.lathe(HOSE_TANK, (-0.1, -0.3, 0.9), [(0.019, -0.008), (0.019, 0.01)], BRASS, 'metal', seg=10)
    # Shoulder straps over to the front, flat webbing, a buckle each.
    for x in (-0.095, 0.095):
        t.sweep([(x, 0.15, -0.03), (x * 1.08, 0.26, -0.005), (x * 1.12, 0.29, 0.07), (x * 1.08, 0.24, 0.16), (x, 0.1, 0.2), (x, -0.06, 0.2)],
                [0.022] * 6, WEB, 'rubber', seg=8, flat=0.28, up=(0, 0, 1))
        t.box((x, 0.04, 0.205), (0.05, 0.035, 0.012), YELLOW, 'paint', rot=(0.06, 0, 0))
    return t.finish()


def render(obs):
    sc = bpy.context.scene
    sc.render.engine = 'BLENDER_EEVEE'
    sc.render.resolution_x, sc.render.resolution_y = 1100, 700
    wo = bpy.data.worlds.new('w'); sc.world = wo
    wo.use_nodes = True
    wo.node_tree.nodes['Background'].inputs['Color'].default_value = (0.32, 0.34, 0.38, 1)
    for ob in obs: ob.location = Vector((0, 0, 0))
    obs[0].location = Vector((0.45, 0.25, 1.15))
    obs[1].location = Vector((0, 0, 1.1))
    for (loc, en) in (((2.5, -2.0, 3.0), 600), ((-3, 1.5, 2.0), 250)):
        ld = bpy.data.lights.new('l', 'AREA'); ld.energy = en; ld.size = 2
        lo = bpy.data.objects.new('l', ld); lo.location = Vector(loc); sc.collection.objects.link(lo)
        lo.rotation_euler = (Vector((0.2, 0, 1.1)) - lo.location).to_track_quat('-Z', 'Y').to_euler()
    cd = bpy.data.cameras.new('c'); cd.lens = 55
    co = bpy.data.objects.new('c', cd); sc.collection.objects.link(co); sc.camera = co
    co.location = Vector((1.15, -1.25, 1.45))
    co.rotation_euler = (Vector((0.2, 0.05, 1.1)) - co.location).to_track_quat('-Z', 'Y').to_euler()
    out = os.path.join(ROOT, 'scratch', 'fire6', 'flamer_blender.png')
    os.makedirs(os.path.dirname(out), exist_ok=True)
    sc.render.filepath = out
    bpy.ops.render.render(write_still=True)
    for ob in obs: ob.location = Vector((0, 0, 0))


def export(obs, path):
    bpy.ops.object.select_all(action='DESELECT')
    for o in obs: o.select_set(True)
    bpy.context.view_layer.objects.active = obs[0]
    bpy.ops.export_scene.gltf(filepath=path, export_format='GLB', use_selection=True, export_yup=True, export_apply=False,
                              export_texcoords=False, export_normals=True, export_tangents=False, export_materials='EXPORT',
                              export_vertex_color='ACTIVE', export_all_vertex_colors=False,
                              export_active_vertex_color_when_no_material=True, export_animations=False,
                              export_skins=False, export_morph=False, export_extras=False)
    return round(os.path.getsize(path) / 1000, 1)


def _ctx():
    kw = {}; wm = bpy.context.window_manager
    win = wm.windows[0] if wm and len(wm.windows) else None
    if win:
        kw['window'] = win; kw['screen'] = win.screen
        area = next((a for a in win.screen.areas if a.type == 'VIEW_3D'), None)
        if area:
            kw['area'] = area
            reg = next((r for r in area.regions if r.type == 'WINDOW'), None)
            if reg: kw['region'] = reg
    return bpy.context.temp_override(**kw)


def main():
    for o in list(bpy.data.objects): bpy.data.objects.remove(o, do_unlink=True)
    obs = [wand(), tank()]
    stats = {o.name: sum(len(p.vertices) - 2 for p in o.data.polygons) for o in obs}
    stats['flamer.glb kB'] = export(obs, OUT)
    if '--render' in ARGS: render(obs)
    print('STATS ' + json.dumps(stats))


if __name__ == '__main__':
    bpy.ops.wm.read_factory_settings(use_empty=True)
    try:
        with _ctx():
            main()
    except Exception:
        import traceback
        traceback.print_exc()
        print('FAILED')
