# The flame flipbook for fx/particles.ts (Dec 9, fire part two, unit 2): a real fluid fire, simulated and rendered in
# Blender, packed as eight 128 px frames for the particle atlas. Writes a PNG; it is NOT a .glb (no model check).
#
#   "C:/Program Files/Blender Foundation/Blender 5.2/blender.exe" --factory-startup --python tools/blender/flames.py --python-expr "import bpy; bpy.ops.wm.quit_blender()"
#   (add `-- --pack-only` to re-pack the frames already rendered in scratch/fire3 without simulating again; a few seconds)
#   cwebp -lossless -z 9 scratch/fire3/flames.png -o public/textures/flames.webp
#
# Window visible (never --background on the owner's laptop). One small Mantaflow fire (a ball of fuel at the foot of a
# 96-voxel domain, flame only, no smoke: the game draws its own smoke) runs 60 frames from rest in replay mode; frames
# 44..58 (every second one) are rendered in Cycles (48 samples), orthographic, from the side, on black, at 256 px (about
# 2 minutes on the laptop). Packing: the flame's own square (CROP) is cut out, a 3x3 median takes out Cycles' fireflies,
# and it is boxed down to 128. Emission-only volume leaves the film's alpha empty: brightness comes from the colour. The sheet is 4 x 2 cells, frame k at column k % 4, row k // 4, the same layout as the painted atlas:
#   red   = how bright the flame is there (the hot core white, the tips dim): the shader's detail channel;
#   green = coverage (the flame's own glow, lifted so the body is solid and the edges feather).
# The colour is the game's: the same frames serve the petrol's orange and the battery's white-blue.

import os
import sys

import bpy
import numpy as np

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '..', '..'))
OUT = os.path.join(ROOT, 'scratch', 'fire3')
FRAMES = list(range(44, 60, 2))
CELL, R = 128, 256
# The square the flame stands in, in render pixels from the top left: x0, y0, size.
CROP = (44, 84, 170)
PACK_ONLY = '--pack-only' in sys.argv
os.makedirs(OUT, exist_ok=True)

scene = bpy.context.scene


def pack():
    frames = []
    for f in FRAMES:
        img = bpy.data.images.load(os.path.join(OUT, 'flames_f%02d.png' % f))
        w, h = img.size
        px = np.array(img.pixels[:], dtype=np.float32).reshape(h, w, 4)[::-1]  # top row first
        bpy.data.images.remove(img)
        x0, y0, n = CROP
        c = px[y0:y0 + n, x0:x0 + n, :3]
        l = 0.3 * c[..., 0] + 0.55 * c[..., 1] + 0.15 * c[..., 2]
        p = np.pad(l, 1, mode='edge')
        l = np.median(np.stack([p[dy:dy + n, dx:dx + n] for dy in range(3) for dx in range(3)]), axis=0)
        # Box down to the cell (nearest source rows/columns per cell pixel, then a 2x2 mean).
        idx = (np.arange(CELL * 2) * n / (CELL * 2)).astype(int)
        l = l[idx][:, idx].reshape(CELL, 2, CELL, 2).mean(axis=(1, 3))
        frames.append(l)
    top = max(float(np.percentile(l, 99.5)) for l in frames) or 1.0
    sheet = np.zeros((CELL * 2, CELL * 4, 4), dtype=np.float32)
    sheet[..., 3] = 1.0
    for k, l in enumerate(frames):
        b = np.clip(l / top, 0, 1)
        r0, c0 = (k // 4) * CELL, (k % 4) * CELL
        sheet[r0:r0 + CELL, c0:c0 + CELL, 0] = b
        sheet[r0:r0 + CELL, c0:c0 + CELL, 1] = np.clip(np.sqrt(b) * 1.2, 0, 1)
    out = bpy.data.images.new('flames', CELL * 4, CELL * 2, alpha=False)
    out.pixels[:] = sheet[::-1].ravel()
    out.filepath_raw = os.path.join(OUT, 'flames.png')
    out.file_format = 'PNG'
    out.save()
    print('flames: wrote', out.filepath_raw, flush=True)


if PACK_ONLY:
    pack()
    raise SystemExit

for o in list(scene.objects):
    bpy.data.objects.remove(o, do_unlink=True)

# The fuel: a ball at the foot of the domain.
bpy.ops.mesh.primitive_uv_sphere_add(radius=0.2, location=(0, 0, 0.18))
fuel = bpy.context.active_object
bpy.ops.object.select_all(action='DESELECT')
fuel.select_set(True)
bpy.context.view_layer.objects.active = fuel
bpy.ops.object.quick_smoke(style='FIRE')
dom = next(o for o in scene.objects if o is not fuel and 'Fluid' in o.modifiers)
dom.location = (0, 0, 1.15)
dom.scale = (0.75, 0.75, 1.25)
ds = dom.modifiers['Fluid'].domain_settings
ds.resolution_max = 96
ds.cache_type = 'REPLAY'
ds.cache_directory = os.path.join(OUT, 'flames_cache')
ds.vorticity = 0.25
ds.flame_vorticity = 0.9
ds.flame_smoke = 0.0
ds.burning_rate = 0.85
ds.alpha = 1.2
ds.beta = 0.4
fs = fuel.modifiers['Fluid'].flow_settings
fs.flow_type = 'FIRE'
fs.flow_behavior = 'INFLOW'
fs.fuel_amount = 1.4
fs.surface_distance = 0.6
fs.use_initial_velocity = True
fs.velocity_coord = (0.0, 0.0, 0.6)
fuel.hide_render = True

# Flame only: no smoke density, the flame glowing by its temperature.
mat = dom.active_material
pv = next(n for n in mat.node_tree.nodes if n.type == 'PRINCIPLED_VOLUME')
pv.inputs['Density'].default_value = 0.0
pv.inputs['Blackbody Intensity'].default_value = 3.0

# Camera: orthographic, from the side, the domain's full height.
bpy.ops.object.camera_add(location=(0, -6, 1.15), rotation=(np.pi / 2, 0, 0))
cam = bpy.context.active_object
cam.data.type = 'ORTHO'
cam.data.ortho_scale = 2.5
scene.camera = cam
scene.world = scene.world or bpy.data.worlds.new('World')
scene.world.use_nodes = True
bg = scene.world.node_tree.nodes.get('Background')
if bg:
    bg.inputs['Strength'].default_value = 0.0

scene.render.engine = 'CYCLES'
scene.cycles.samples = 48
scene.cycles.use_denoising = False
scene.cycles.volume_step_rate = 0.5
scene.render.resolution_x = scene.render.resolution_y = R
scene.render.resolution_percentage = 100
scene.render.film_transparent = False
scene.render.image_settings.file_format = 'PNG'
scene.render.image_settings.color_mode = 'RGBA'
scene.view_settings.view_transform = 'Standard'
scene.frame_start, scene.frame_end = 1, FRAMES[-1]

for f in range(1, FRAMES[-1] + 1):
    scene.frame_set(f)
    if f in FRAMES:
        scene.render.filepath = os.path.join(OUT, 'flames_f%02d.png' % f)
        bpy.ops.render.render(write_still=True)
        print('flames: frame', f, flush=True)
pack()
