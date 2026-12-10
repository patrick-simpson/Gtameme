# The fire sheet for fx/particles.ts (Dec 9, fire part two, unit 2b "make the fire look photographic"): three real fluid
# sims, simulated in Mantaflow and rendered in Cycles, packed into one flipbook sheet. Writes PNGs; it is NOT a .glb (no
# model check).
#
#   "C:/Program Files/Blender Foundation/Blender 5.2/blender.exe" --factory-startup --python tools/blender/flames.py --python-expr "import bpy; bpy.ops.wm.quit_blender()"
#   add `-- --only flame` (or smoke, jet) to redo one sim; `-- --pack-only` re-packs the frames already in scratch/fire4.
#   cwebp -q 88 -m 6 scratch/fire4/fire_sheet.png -o public/textures/fire.webp        (high: 2048 x 1280, 256 px cells)
#   cwebp -q 85 -m 6 scratch/fire4/fire_sheet_low.png -o public/textures/fire_low.webp (q=low: 1024 x 640, 128 px cells)
#
# Window visible (never --background on the owner's laptop). GPU (OptiX) when there is one. One render at a time.
#
#   flame  16 frames, rows 0-1. A fire on an IRREGULAR patch of fuel (a subdivided plane with holes, broken up again by a
#          cloud texture on the emission), so the foot is a ragged bed of flame and not a glowing ball; vorticity high; a
#          128-voxel domain; flame only (no smoke: the smoke is its own pass); Cycles 128 spp, emission-only volume, the
#          real blackbody temperature. Cell: red = brightness (core white, tips dim), green = coverage.
#   smoke  16 frames, rows 2-3. One puff of smoke (a burst from a ball, then left to billow and roll), lit by a high sun
#          and a dim sky, rendered with alpha. Each frame is cut out around the puff itself (the game grows the sprite).
#          Cell: red = how lit the smoke is there (its top bright, its belly dark), green = its alpha.
#   jet     8 frames, row 4. A battery cell venting: a hot gas jet blown out sideways from a small hole. Horizontal, the
#          vent at the cell's left edge. Cell: as the flame.
# The game supplies the colour (petrol orange, battery white-blue, oily black or grey smoke) and the light.

import os
import sys

import bpy
import numpy as np

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '..', '..'))
OUT = os.path.join(ROOT, 'scratch', 'fire4')
ARGS = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else []
PACK_ONLY = '--pack-only' in ARGS
ONLY = ARGS[ARGS.index('--only') + 1] if '--only' in ARGS else None
CELL, COLS, ROWS = 256, 8, 5
os.makedirs(OUT, exist_ok=True)

SIMS = {
    'flame': dict(frames=list(range(41, 73, 2)), res=640, spp=128),
    'smoke': dict(frames=list(range(14, 78, 4)), res=448, spp=128),
    'jet': dict(frames=list(range(22, 38, 2)), res=512, spp=96),
}
scene = bpy.context.scene


def log(*a):
    print('fire:', *a, flush=True)


def gpu():
    try:
        prefs = bpy.context.preferences.addons['cycles'].preferences
        for kind in ('OPTIX', 'CUDA', 'HIP', 'ONEAPI'):
            try:
                prefs.compute_device_type = kind
            except TypeError:
                continue
            prefs.get_devices()
            devs = [d for d in prefs.devices if d.type == kind]
            if devs:
                for d in prefs.devices:
                    d.use = d.type == kind
                scene.cycles.device = 'GPU'
                log('device', kind, [d.name for d in devs])
                return
    except Exception as e:  # noqa: BLE001
        log('no GPU', e)
    scene.cycles.device = 'CPU'


def clear():
    for o in list(scene.objects):
        bpy.data.objects.remove(o, do_unlink=True)


def patch(name, sx, sy, holes, seed, z=0.06):
    """A ragged patch of fuel: a grid of quads with some taken out, the rest jittered."""
    import bmesh
    rng = np.random.default_rng(seed)
    me = bpy.data.meshes.new(name)
    bm = bmesh.new()
    bmesh.ops.create_grid(bm, x_segments=10, y_segments=6, size=1.0)
    for v in bm.verts:
        v.co.x *= sx
        v.co.y *= sy
        v.co.z = rng.uniform(-0.03, 0.05)
    kill = [f for f in bm.faces if rng.random() < holes]
    bmesh.ops.delete(bm, geom=kill, context='FACES')
    bm.to_mesh(me)
    bm.free()
    ob = bpy.data.objects.new(name, me)
    scene.collection.objects.link(ob)
    ob.location = (0, 0, z)
    return ob


def make_fluid(emitter, style):
    bpy.ops.object.select_all(action='DESELECT')
    emitter.select_set(True)
    bpy.context.view_layer.objects.active = emitter
    bpy.ops.object.quick_smoke(style=style)
    dom = next(o for o in scene.objects if o is not emitter and 'Fluid' in o.modifiers)
    return dom, dom.modifiers['Fluid'].domain_settings, emitter.modifiers['Fluid'].flow_settings


def cloud_texture(scale):
    tex = bpy.data.textures.new('fuelnoise', type='CLOUDS')
    tex.noise_scale = scale
    tex.noise_depth = 3
    tex.contrast = 1.6
    return tex


def camera(z, ortho, x=0.0):
    bpy.ops.object.camera_add(location=(x, -8, z), rotation=(np.pi / 2, 0, 0))
    cam = bpy.context.active_object
    cam.data.type = 'ORTHO'
    cam.data.ortho_scale = ortho
    scene.camera = cam


def world(strength, colour=(1, 1, 1)):
    scene.world = scene.world or bpy.data.worlds.new('World')
    scene.world.use_nodes = True
    bg = scene.world.node_tree.nodes.get('Background')
    if bg:
        bg.inputs['Strength'].default_value = strength
        bg.inputs['Color'].default_value = (*colour, 1)


def render_settings(cfg, transparent):
    scene.render.engine = 'CYCLES'
    gpu()
    scene.cycles.samples = cfg['spp']
    scene.cycles.use_denoising = True
    scene.cycles.volume_step_rate = 0.5
    scene.cycles.volume_bounces = 2
    scene.render.resolution_x = scene.render.resolution_y = cfg['res']
    scene.render.resolution_percentage = 100
    scene.render.film_transparent = transparent
    scene.render.image_settings.file_format = 'PNG'
    scene.render.image_settings.color_mode = 'RGBA'
    scene.render.image_settings.color_depth = '16'
    scene.view_settings.view_transform = 'Standard'
    scene.view_settings.look = 'None'
    scene.frame_start, scene.frame_end = 1, cfg['frames'][-1]


def run(name, cfg):
    for f in range(1, cfg['frames'][-1] + 1):
        scene.frame_set(f)
        if f in cfg['frames']:
            scene.render.filepath = os.path.join(OUT, '%s_f%02d.png' % (name, f))
            bpy.ops.render.render(write_still=True)
            log(name, 'frame', f)


def flame_volume(dom, blackbody, density=0.0):
    mat = dom.active_material
    pv = next(n for n in mat.node_tree.nodes if n.type == 'PRINCIPLED_VOLUME')
    pv.inputs['Density'].default_value = density
    pv.inputs['Blackbody Intensity'].default_value = blackbody
    return pv


def sim_flame(cfg):
    clear()
    fuel = patch('fuel', 0.32, 0.2, 0.35, 7)
    dom, ds, fs = make_fluid(fuel, 'FIRE')
    dom.location = (0, 0, 1.55)
    dom.scale = (0.85, 0.85, 1.6)
    ds.resolution_max = 128
    ds.cache_type = 'REPLAY'
    ds.cache_directory = os.path.join(OUT, 'cache_flame')
    ds.vorticity = 0.45
    ds.flame_vorticity = 1.6
    ds.flame_smoke = 0.0
    ds.burning_rate = 0.32
    ds.flame_ignition = 1.2
    ds.flame_max_temp = 3.2
    ds.alpha = 1.0
    ds.beta = 1.6
    fs.flow_type = 'FIRE'
    fs.flow_behavior = 'INFLOW'
    fs.flow_source = 'MESH'
    fs.surface_distance = 0.09
    fs.fuel_amount = 2.6
    fs.temperature = 1.4
    fs.use_initial_velocity = True
    fs.velocity_coord = (0.0, 0.0, 1.1)
    fs.use_texture = True
    fs.noise_texture = cloud_texture(0.25)
    fs.texture_size = 1.0
    fuel.hide_render = True
    flame_volume(dom, 4.0)
    camera(1.55, 3.5)
    world(0.0)
    render_settings(cfg, False)
    run('flame', cfg)


def sim_jet(cfg):
    clear()
    # The vent and the first half metre of the jet: a thin rod lying along x, all of it blowing outward.
    bpy.ops.mesh.primitive_cylinder_add(radius=0.07, depth=0.7, location=(-1.3, 0, 0.35), rotation=(0, np.pi / 2, 0))
    vent = bpy.context.active_object
    dom, ds, fs = make_fluid(vent, 'FIRE')
    dom.location = (0, 0, 0.7)
    dom.scale = (1.8, 0.6, 0.7)
    ds.resolution_max = 160
    ds.cache_type = 'REPLAY'
    ds.cache_directory = os.path.join(OUT, 'cache_jet')
    ds.vorticity = 0.5
    ds.flame_vorticity = 1.2
    ds.flame_smoke = 0.0
    ds.burning_rate = 0.22
    ds.alpha = 1.0
    ds.beta = 0.2
    fs.flow_type = 'FIRE'
    fs.flow_behavior = 'INFLOW'
    fs.surface_distance = 0.08
    fs.fuel_amount = 3.5
    fs.temperature = 2.0
    fs.use_initial_velocity = True
    fs.velocity_coord = (10.0, 0.0, 0.3)
    fs.velocity_factor = 1.0
    vent.hide_render = True
    flame_volume(dom, 4.0)
    camera(0.7, 3.7)
    world(0.0)
    render_settings(cfg, False)
    run('jet', cfg)


def sim_smoke(cfg):
    clear()
    bpy.ops.mesh.primitive_ico_sphere_add(radius=0.42, subdivisions=3, location=(0, 0, 0.6))
    ball = bpy.context.active_object
    dom, ds, fs = make_fluid(ball, 'SMOKE')
    dom.location = (0, 0, 1.7)
    dom.scale = (1.3, 1.3, 1.7)
    ds.resolution_max = 128
    ds.cache_type = 'REPLAY'
    ds.cache_directory = os.path.join(OUT, 'cache_smoke')
    ds.vorticity = 1.1
    ds.alpha = 0.3
    ds.beta = 1.0
    fs.flow_type = 'SMOKE'
    fs.flow_behavior = 'INFLOW'
    fs.surface_distance = 0.15
    fs.density = 1.0
    fs.temperature = 1.5
    fs.use_initial_velocity = True
    fs.velocity_coord = (0.0, 0.0, 2.2)
    fs.use_texture = True
    fs.noise_texture = cloud_texture(0.3)
    # A burst: the ball breathes for a few frames, then is taken out of the domain.
    ball.keyframe_insert('location', frame=14)
    ball.location = (0, 0, -20)
    ball.keyframe_insert('location', frame=15)
    ball.hide_render = True
    mat = dom.active_material
    pv = next(n for n in mat.node_tree.nodes if n.type == 'PRINCIPLED_VOLUME')
    pv.inputs['Density'].default_value = 45.0
    pv.inputs['Color'].default_value = (0.8, 0.8, 0.8, 1)
    pv.inputs['Anisotropy'].default_value = 0.25
    pv.inputs['Blackbody Intensity'].default_value = 0.0
    if 'Emission Strength' in pv.inputs:
        pv.inputs['Emission Strength'].default_value = 0.0
    bpy.ops.object.light_add(type='SUN', rotation=(np.radians(-25), 0, np.radians(15)))
    sun = bpy.context.active_object
    sun.data.energy = 4.0
    sun.data.angle = np.radians(3)
    camera(1.7, 3.8)
    world(0.18, (0.6, 0.7, 0.9))
    render_settings(cfg, True)
    run('smoke', cfg)


# ── Packing ──────────────────────────────────────────────────────────────────

def load(path):
    img = bpy.data.images.load(path)
    w, h = img.size
    px = np.array(img.pixels[:], dtype=np.float32).reshape(h, w, 4)[::-1].copy()  # top row first
    bpy.data.images.remove(img)
    return px


def median3(l):
    h, w = l.shape
    p = np.pad(l, 1, mode='edge')
    return np.median(np.stack([p[dy:dy + h, dx:dx + w] for dy in range(3) for dx in range(3)]), axis=0)


def resize(a, n):
    """Area-average a square array down (or nearest up) to n x n."""
    m = a.shape[0]
    idx = (np.arange(n * 2) * m / (n * 2)).astype(int)
    return a[idx][:, idx].reshape(n, 2, n, 2).mean(axis=(1, 3))


def bbox(mask, pad):
    ys, xs = np.nonzero(mask)
    if len(xs) == 0:
        return 0, 0, mask.shape[0]
    x0, x1, y0, y1 = xs.min(), xs.max(), ys.min(), ys.max()
    n = int(max(x1 - x0, y1 - y0) * (1 + pad)) + 2
    return int((x0 + x1) / 2 - n / 2), int((y0 + y1) / 2 - n / 2), n


def cut(a, x0, y0, n):
    h, w = a.shape[:2]
    out = np.zeros((n, n) + a.shape[2:], dtype=a.dtype)
    sx0, sy0, sx1, sy1 = max(x0, 0), max(y0, 0), min(x0 + n, w), min(y0 + n, h)
    out[sy0 - y0:sy1 - y0, sx0 - x0:sx1 - x0] = a[sy0:sy1, sx0:sx1]
    return out


def pack_glow(name, mode):
    """Flame or jet: luminance; one crop for all frames (the flame's own size matters)."""
    fr = [load(os.path.join(OUT, '%s_f%02d.png' % (name, f))) for f in SIMS[name]['frames']]
    lum = [median3(0.3 * p[..., 0] + 0.55 * p[..., 1] + 0.15 * p[..., 2]) for p in fr]
    top = max(float(np.percentile(l, 99.7)) for l in lum) or 1.0
    union = np.max(np.stack(lum), axis=0) > top * 0.02
    x0, y0, n = bbox(union, 0.04)
    if mode == 'flame':
        # The foot of the flame sits on the cell's bottom edge.
        ys = np.nonzero(union)[0]
        y0 = int(ys.max()) - n + 2
    else:
        # The vent at the cell's left edge.
        xs = np.nonzero(union)[1]
        x0 = int(xs.min()) - 1
    cells = []
    for l in lum:
        b = np.clip(resize(cut(l, x0, y0, n), CELL) / top, 0, 1)
        cells.append(np.stack([b, np.clip(np.sqrt(b) * 1.25, 0, 1)], -1))
    log(name, 'crop', x0, y0, n, 'top', round(top, 3))
    return cells


def pack_smoke():
    cells = []
    for f in SIMS['smoke']['frames']:
        p = load(os.path.join(OUT, 'smoke_f%02d.png' % f))
        a = p[..., 3]
        x0, y0, n = bbox(a > 0.03, 0.08)
        a = cut(a, x0, y0, n)
        # Straight alpha in the file: the colour is the smoke's own shade wherever it is there at all.
        c = cut(0.3 * p[..., 0] + 0.55 * p[..., 1] + 0.15 * p[..., 2], x0, y0, n)
        al = resize(a, CELL)
        sh = resize(c * a, CELL) / np.maximum(al, 1e-3)
        cells.append((sh, al))
    hi = max(float(np.percentile(s[al > 0.2], 98)) if (al > 0.2).any() else 1 for s, al in cells) or 1.0
    out = []
    for sh, al in cells:
        out.append(np.stack([np.clip(sh / hi, 0, 1) * (al > 0.004), np.clip(al * 1.05, 0, 1)], -1))
    log('smoke shade top', round(hi, 3))
    return out


def save(sheet, path):
    h, w = sheet.shape[:2]
    rgba = np.zeros((h, w, 4), dtype=np.float32)
    rgba[..., :2] = sheet
    rgba[..., 3] = 1
    out = bpy.data.images.new(os.path.basename(path), w, h, alpha=False)
    out.pixels[:] = rgba[::-1].ravel()
    out.filepath_raw = path
    out.file_format = 'PNG'
    out.save()
    bpy.data.images.remove(out)
    log('wrote', path, w, h)


def pack():
    sheet = np.zeros((CELL * ROWS, CELL * COLS, 2), dtype=np.float32)
    k = 0
    for c in pack_glow('flame', 'flame') + pack_smoke() + pack_glow('jet', 'jet'):
        r0, c0 = (k // COLS) * CELL, (k % COLS) * CELL
        sheet[r0:r0 + CELL, c0:c0 + CELL] = c
        k += 1
    save(sheet, os.path.join(OUT, 'fire_sheet.png'))
    low = sheet.reshape(CELL * ROWS // 2, 2, CELL * COLS // 2, 2, 2).mean(axis=(1, 3))
    save(low, os.path.join(OUT, 'fire_sheet_low.png'))


if not PACK_ONLY:
    for name, fn in (('flame', sim_flame), ('smoke', sim_smoke), ('jet', sim_jet)):
        if ONLY in (None, name):
            fn(SIMS[name])
try:
    pack()
except Exception as e:  # noqa: BLE001  (a sim not rendered yet: pack later with --pack-only)
    log('pack skipped:', e)
