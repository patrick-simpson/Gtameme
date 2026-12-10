# The effects sheet for fx/particles.ts (Dec 10, fire part two, unit 6 "make all the other effects photographic"): the
# sibling of flames.py. Real fluid sims, simulated in Mantaflow and rendered in Cycles, packed into one flipbook sheet.
# Writes PNGs; it is NOT a .glb (no model check).
#
#   "C:/Program Files/Blender Foundation/Blender 5.2/blender.exe" --factory-startup --python tools/blender/effects.py --python-expr "import os; os._exit(0)"
#   add `-- --only blast` (or steam, dust) to redo one sim; `-- --pack-only` re-packs the frames already in scratch/fx6.
#   cwebp -q 86 -m 6 scratch/fx6/fx_sheet.png -o public/textures/fx.webp          (high: 2048 x 1536, 256 px cells)
#   cwebp -q 82 -m 6 scratch/fx6/fx_sheet_low.png -o public/textures/fx_low.webp  (q=low: 1024 x 768, 128 px cells)
#
# Window visible (never --background on the owner's laptop). GPU (OptiX) when there is one. One render at a time.
# (bpy.ops.wm.quit_blender() can hang after a long render here: quit with os._exit(0).)
#
#   blast  ONE explosion sim (a ball of fuel thrown outward for three frames, burning, its smoke left to roll up), rendered
#          twice per frame:
#     fireball  16 frames, rows 0-1: emission only (density 0, real blackbody temperature) on black. One crop for all
#               frames, centred, so the ball's growth is in the frames. Cell: red = brightness, green = coverage.
#     bsmoke    16 frames, rows 2-3: the same sim's smoke, later and longer, lit by a high sun and a dim sky, alpha. Each
#               frame cut out round the cloud itself (the game grows the sprite). Cell: red = how lit, green = alpha.
#   steam   8 frames, row 4: a thin, fast-rising wisp of water vapour, forward-scattering (the game fades it out).
#   dust    8 frames, row 5: a low burst thrown out sideways along the ground and settling: tyre smoke, kicked-up dust,
#           the ring of dust a blast drives out along the road.
# The game supplies the colour (orange fireball, black or grey smoke, white steam, brown dust) and the light.

import os
import sys

import bpy
import numpy as np

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '..', '..'))
OUT = os.path.join(ROOT, 'scratch', 'fx6')
ARGS = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else []
PACK_ONLY = '--pack-only' in ARGS
ONLY = ARGS[ARGS.index('--only') + 1] if '--only' in ARGS else None
FIRE_ONLY = '--fire-only' in ARGS  # blast: redo the fireball frames only
CELL, COLS, ROWS = 256, 8, 6
os.makedirs(OUT, exist_ok=True)
os.chdir(OUT)  # Mantaflow's noise writes waveletNoiseTile.bin (25 MB) into the working folder: keep it out of the repo root

FIRE_FR = list(range(3, 19))             # 16 frames of the fireball (it has burnt out by frame 20)
SMOKE_FR = list(range(8, 72, 4))         # 16 frames of its smoke
SIMS = {
    'blast': dict(frames=sorted(set(FIRE_FR + SMOKE_FR)), res=640, spp=96),
    'steam': dict(frames=list(range(8, 48, 5)), res=448, spp=96),
    'dust': dict(frames=list(range(6, 54, 6)), res=448, spp=96),
}
scene = bpy.context.scene


def log(*a):
    print('fx:', *a, flush=True)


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


def make_fluid(emitter, style):
    bpy.ops.object.select_all(action='DESELECT')
    emitter.select_set(True)
    bpy.context.view_layer.objects.active = emitter
    bpy.ops.object.quick_smoke(style=style)
    dom = next(o for o in scene.objects if o is not emitter and 'Fluid' in o.modifiers)
    return dom, dom.modifiers['Fluid'].domain_settings, emitter.modifiers['Fluid'].flow_settings


def cloud_texture(scale):
    tex = bpy.data.textures.new('fxnoise', type='CLOUDS')
    tex.noise_scale = scale
    tex.noise_depth = 3
    tex.contrast = 1.6
    return tex


def camera(z, ortho, x=0.0):
    bpy.ops.object.camera_add(location=(x, -10, z), rotation=(np.pi / 2, 0, 0))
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


def sun(energy=4.0):
    bpy.ops.object.light_add(type='SUN', rotation=(np.radians(-25), 0, np.radians(15)))
    s = bpy.context.active_object
    s.data.energy = energy
    s.data.angle = np.radians(3)
    return s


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


def volume(dom):
    mat = dom.active_material
    return next(n for n in mat.node_tree.nodes if n.type == 'PRINCIPLED_VOLUME')


def smoke_look(pv, density, colour, aniso):
    pv.inputs['Density'].default_value = density
    pv.inputs['Color'].default_value = (colour, colour, colour, 1)
    pv.inputs['Anisotropy'].default_value = aniso
    pv.inputs['Blackbody Intensity'].default_value = 0.0
    if 'Emission Strength' in pv.inputs:
        pv.inputs['Emission Strength'].default_value = 0.0


def shoot(name, f):
    scene.render.filepath = os.path.join(OUT, '%s_f%02d.png' % (name, f))
    bpy.ops.render.render(write_still=True)
    log(name, 'frame', f)


def sim_blast(cfg):
    clear()
    bpy.ops.mesh.primitive_ico_sphere_add(radius=0.4, subdivisions=3, location=(0, 0, 0.55))
    ball = bpy.context.active_object
    dom, ds, fs = make_fluid(ball, 'BOTH')
    dom.location = (0, 0, 3.0)
    dom.scale = (2.6, 2.6, 3.2)
    ds.resolution_max = 144
    ds.time_scale = 1.6  # Mantaflow's gas moves in cell units: slow for a domain this size without it
    ds.cache_type = 'REPLAY'
    ds.cache_directory = os.path.join(OUT, 'cache_blast')
    ds.use_noise = True
    ds.noise_scale = 2
    ds.noise_strength = 1.3
    ds.vorticity = 0.9
    ds.flame_vorticity = 2.0
    ds.flame_smoke = 2.5
    ds.flame_smoke_color = (0.12, 0.11, 0.1)
    ds.burning_rate = 0.28
    ds.flame_ignition = 1.05
    ds.flame_max_temp = 4.0
    ds.alpha = 0.5
    ds.beta = 2.2
    fs.flow_type = 'BOTH'
    fs.flow_behavior = 'INFLOW'
    fs.surface_distance = 0.3
    fs.fuel_amount = 6.0
    fs.density = 0.5
    fs.temperature = 4.0
    fs.use_initial_velocity = True
    fs.velocity_normal = 12.0
    fs.velocity_coord = (0.0, 0.0, 3.0)
    fs.use_texture = True
    fs.noise_texture = cloud_texture(0.22)
    # A burst: five frames of fuel thrown out, then the ball is taken out of the domain.
    ball.keyframe_insert('location', frame=5)
    ball.location = (0, 0, -30)
    ball.keyframe_insert('location', frame=6)
    ball.hide_render = True
    pv = volume(dom)
    s = sun()
    camera(3.0, 6.8)
    render_settings(cfg, False)
    for f in range(1, (FIRE_FR if FIRE_ONLY else cfg['frames'])[-1] + 1):
        scene.frame_set(f)
        if f in FIRE_FR:
            # The fireball: what glows, nothing else.
            pv.inputs['Density'].default_value = 0.0
            pv.inputs['Blackbody Intensity'].default_value = 4.0
            s.hide_render = True
            world(0.0)
            scene.render.film_transparent = False
            shoot('fireball', f)
        if f in SMOKE_FR and not FIRE_ONLY:
            smoke_look(pv, 26.0, 0.7, 0.3)
            s.hide_render = False
            world(0.18, (0.6, 0.7, 0.9))
            scene.render.film_transparent = True
            shoot('bsmoke', f)


def sim_puff(cfg, name, emitter, setup, look, ortho, camz):
    dom, ds, fs = make_fluid(emitter, 'SMOKE')
    setup(dom, ds, fs)
    ds.cache_type = 'REPLAY'
    ds.cache_directory = os.path.join(OUT, 'cache_' + name)
    emitter.hide_render = True
    look(volume(dom))
    sun()
    camera(camz, ortho)
    world(0.18, (0.6, 0.7, 0.9))
    render_settings(cfg, True)
    for f in range(1, cfg['frames'][-1] + 1):
        scene.frame_set(f)
        if f in cfg['frames']:
            shoot(name, f)


def sim_steam(cfg):
    clear()
    bpy.ops.mesh.primitive_ico_sphere_add(radius=0.22, subdivisions=2, location=(0, 0, 0.35))
    ball = bpy.context.active_object

    def setup(dom, ds, fs):
        dom.location = (0, 0, 2.8)
        dom.scale = (2.2, 2.2, 3.0)
        ds.resolution_max = 128
        ds.time_scale = 1.5
        ds.vorticity = 1.8
        ds.alpha = -0.2
        ds.beta = 3.0
        ds.use_noise = True
        ds.noise_scale = 2
        ds.noise_strength = 1.0
        fs.flow_type = 'SMOKE'
        fs.flow_behavior = 'INFLOW'
        fs.surface_distance = 0.12
        fs.density = 0.8
        fs.temperature = 3.5
        fs.use_initial_velocity = True
        fs.velocity_coord = (0.0, 0.0, 3.0)
        fs.use_texture = True
        fs.noise_texture = cloud_texture(0.12)
        ball.keyframe_insert('location', frame=7)
        ball.location = (0, 0, -20)
        ball.keyframe_insert('location', frame=8)

    sim_puff(cfg, 'steam', ball, setup, lambda pv: smoke_look(pv, 40.0, 0.95, 0.55), 6.2, 2.8)


def sim_dust(cfg):
    clear()
    bpy.ops.mesh.primitive_cylinder_add(radius=0.35, depth=0.12, location=(0, 0, 0.12))
    disc = bpy.context.active_object

    def setup(dom, ds, fs):
        dom.location = (0, 0, 0.9)
        dom.scale = (2.4, 2.4, 1.0)
        ds.resolution_max = 144
        ds.time_scale = 2.5
        ds.vorticity = 1.2
        ds.alpha = 0.15
        ds.beta = 0.25
        fs.flow_type = 'SMOKE'
        fs.flow_behavior = 'INFLOW'
        fs.surface_distance = 0.1
        fs.density = 1.0
        fs.temperature = 0.4
        fs.use_initial_velocity = True
        fs.velocity_normal = 5.0
        fs.velocity_coord = (0.0, 0.0, 0.5)
        fs.use_texture = True
        fs.noise_texture = cloud_texture(0.2)
        disc.keyframe_insert('location', frame=4)
        disc.location = (0, 0, -20)
        disc.keyframe_insert('location', frame=5)

    sim_puff(cfg, 'dust', disc, setup, lambda pv: smoke_look(pv, 30.0, 0.8, 0.2), 4.9, 0.9)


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


def edge_fade(n):
    """1 inside, 0 at the cell's rim: nothing is ever cut off by the cell's square edge."""
    r = np.abs((np.arange(n) + 0.5) / n * 2 - 1)
    e = np.clip((1 - r) / 0.08, 0, 1)
    return np.minimum.outer(e, e)


def pack_glow(name, frames):
    """The fireball: luminance; one crop for all frames, centred (the ball's own growth matters)."""
    fr = [load(os.path.join(OUT, '%s_f%02d.png' % (name, f))) for f in frames]
    lum = [median3(0.3 * p[..., 0] + 0.55 * p[..., 1] + 0.15 * p[..., 2]) for p in fr]
    top = max(float(np.percentile(l, 99.7)) for l in lum) or 1.0
    union = np.max(np.stack(lum), axis=0) > top * 0.015
    x0, y0, n = bbox(union, 0.06)
    fade = edge_fade(CELL)
    cells = []
    for l in lum:
        b = np.clip(resize(cut(l, x0, y0, n), CELL) / top, 0, 1) * fade
        cells.append(np.stack([b, np.clip(np.sqrt(b) * 1.25, 0, 1)], -1))
    log(name, 'crop', x0, y0, n, 'top', round(top, 3))
    return cells


def pack_smoke(name, frames, gain=False):
    """gain: lift the run's alpha so its densest part is nearly opaque (thin sims: steam, dust); the game sets the strength."""
    cells = []
    fade = edge_fade(CELL)
    for f in frames:
        p = load(os.path.join(OUT, '%s_f%02d.png' % (name, f)))
        a = p[..., 3]
        x0, y0, n = bbox(a > 0.03, 0.08)
        a = cut(a, x0, y0, n)
        c = cut(0.3 * p[..., 0] + 0.55 * p[..., 1] + 0.15 * p[..., 2], x0, y0, n)
        al = resize(a, CELL) * fade
        sh = resize(c * a, CELL) / np.maximum(resize(a, CELL), 1e-3)
        cells.append((sh, al))
    if gain:
        # Frame by frame: a thin cloud stays readable as it spreads; the game fades it out over the particle's life.
        gs = [min(4.0, 0.85 / max(float(np.percentile(al, 99.5)), 1e-3)) for _, al in cells]
        cells = [(sh, np.clip(al * g, 0, 1)) for (sh, al), g in zip(cells, gs)]
        log(name, 'alpha gains', [round(g, 2) for g in gs])
    hi = max(float(np.percentile(s[al > 0.2], 98)) if (al > 0.2).any() else 1 for s, al in cells) or 1.0
    out = []
    for sh, al in cells:
        # A thin sim's frames each take their own top (its first frames' few dense specks would leave the rest dim).
        h = (float(np.percentile(sh[al > 0.1], 97)) if (al > 0.1).any() else hi) if gain else hi
        out.append(np.stack([np.clip(sh / max(h, 1e-3), 0, 1) * (al > 0.004), np.clip(al * 1.05, 0, 1)], -1))
    log(name, 'shade top', round(hi, 3))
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
    runs = (pack_glow('fireball', FIRE_FR) + pack_smoke('bsmoke', SMOKE_FR) + pack_smoke('steam', SIMS['steam']['frames'], True)
            + pack_smoke('dust', SIMS['dust']['frames'], True))
    for c in runs:
        r0, c0 = (k // COLS) * CELL, (k % COLS) * CELL
        sheet[r0:r0 + CELL, c0:c0 + CELL] = c
        k += 1
    save(sheet, os.path.join(OUT, 'fx_sheet.png'))
    low = sheet.reshape(CELL * ROWS // 2, 2, CELL * COLS // 2, 2, 2).mean(axis=(1, 3))
    save(low, os.path.join(OUT, 'fx_sheet_low.png'))


if not PACK_ONLY:
    for name, fn in (('blast', sim_blast), ('steam', sim_steam), ('dust', sim_dust)):
        if ONLY is None or name in ONLY.split(','):
            fn(SIMS[name])
try:
    pack()
except Exception as e:  # noqa: BLE001  (a sim not rendered yet: pack later with --pack-only)
    log('pack skipped:', e)
