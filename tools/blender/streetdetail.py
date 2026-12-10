# Photorealism unit 8 (streets and buildings): the city's shared close-up detail sheet.
#
#   "C:/Program Files/Blender Foundation/Blender 5.2/blender.exe" --factory-startup --python tools/blender/streetdetail.py --python-expr "import os; os._exit(0)"
#
# Window visible (never -b). Writes scratch/town11/detail_raw.png (1024^2, 8-bit RGBA, linear data); then
# `node tools/blender/streetdetail-pack.mjs` turns it into public/textures/detail.webp. No .glb is written.
#
# One tileable square, about 1.6 m of ground at its finest use, read in world space by world/urbanDetail.ts:
#   R, G  normal x, y of the aggregate: stones in a binder, pits, a fine grit (tangent space, 0.5 = flat)
#   B     albedo of the aggregate: pale and dark stones against the binder (0.5 = no change)
#   A     a soft blotch field (stains, damp, patching, tone), much coarser, used at 1/16 scale for the macro tone
# Seamless by construction: every procedural is 4D noise or Voronoi on a torus, (cos u, sin u, cos v, sin v) * r.
import bpy, math, os
import numpy as np

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '..', '..'))
OUT = os.path.join(ROOT, 'scratch', 'town11')
os.makedirs(OUT, exist_ok=True)
N = 1024

sc = bpy.context.scene
for o in list(bpy.data.objects): bpy.data.objects.remove(o, do_unlink=True)
sc.render.engine = 'CYCLES'
try:
    sc.cycles.device = 'GPU'
    bpy.context.preferences.addons['cycles'].preferences.get_devices()
except Exception: pass
sc.cycles.samples = 4
sc.cycles.use_denoising = False
sc.render.resolution_x = sc.render.resolution_y = N
sc.render.resolution_percentage = 100
sc.render.filter_size = 0.01  # one sample per pixel centre: data, not a picture
sc.view_settings.view_transform = 'Standard'
sc.view_settings.look = 'None'
sc.render.image_settings.file_format = 'OPEN_EXR'
sc.render.image_settings.color_depth = '32'

bpy.ops.mesh.primitive_plane_add(size=6)
plane = bpy.context.active_object
cam_data = bpy.data.cameras.new('c'); cam_data.type = 'ORTHO'; cam_data.ortho_scale = 2
cam = bpy.data.objects.new('c', cam_data); sc.collection.objects.link(cam); cam.location = (0, 0, 5); sc.camera = cam

m = bpy.data.materials.new('detail'); m.use_nodes = True
nt = m.node_tree; nt.nodes.clear()
N_ = nt.nodes.new; L = nt.links.new
out = N_('ShaderNodeOutputMaterial')
tc = N_('ShaderNodeTexCoord')
# Object coordinates on an oversized plane: the camera's square is exactly x, y in [-1, 1], so u = (x + 1) / 2 runs one
# full period edge to edge and the border pixels never sample off the mesh (a UV plane left a seam there).
uvm = N_('ShaderNodeVectorMath'); uvm.operation = 'MULTIPLY_ADD'; L(tc.outputs['Object'], uvm.inputs[0])
uvm.inputs[1].default_value = (0.5, 0.5, 0.5); uvm.inputs[2].default_value = (0.5, 0.5, 0.5)
sep = N_('ShaderNodeSeparateXYZ'); L(uvm.outputs[0], sep.inputs[0])

def torus(radius):
    """UV -> 4D point on a torus: (cos u, sin u, cos v) as the vector and sin v as w, scaled by radius."""
    def tw(sock, fn):
        a = N_('ShaderNodeMath'); a.operation = 'MULTIPLY'; L(sock, a.inputs[0]); a.inputs[1].default_value = 2 * math.pi
        b = N_('ShaderNodeMath'); b.operation = fn; L(a.outputs[0], b.inputs[0])
        c = N_('ShaderNodeMath'); c.operation = 'MULTIPLY'; L(b.outputs[0], c.inputs[0]); c.inputs[1].default_value = radius
        return c.outputs[0]
    cu, su, cv, sv = tw(sep.outputs['X'], 'COSINE'), tw(sep.outputs['X'], 'SINE'), tw(sep.outputs['Y'], 'COSINE'), tw(sep.outputs['Y'], 'SINE')
    v = N_('ShaderNodeCombineXYZ'); L(cu, v.inputs[0]); L(su, v.inputs[1]); L(cv, v.inputs[2])
    return v.outputs[0], sv

def noise(radius, detail, rough, seed):
    v, w = torus(radius)
    n = N_('ShaderNodeTexNoise'); n.noise_dimensions = '4D'
    L(v, n.inputs['Vector']); L(w, n.inputs['W'])
    n.inputs['Scale'].default_value = 1.0; n.inputs['Detail'].default_value = detail; n.inputs['Roughness'].default_value = rough
    # A seed is an offset along w: same torus, a different slice of the noise.
    add = N_('ShaderNodeMath'); add.operation = 'ADD'; L(w, add.inputs[0]); add.inputs[1].default_value = seed * 7.13
    L(add.outputs[0], n.inputs['W'])
    return n.outputs['Fac']

def voronoi(radius, feature, out_name, seed, rand=1.0):
    v, w = torus(radius)
    add = N_('ShaderNodeMath'); add.operation = 'ADD'; L(w, add.inputs[0]); add.inputs[1].default_value = seed * 5.31
    vo = N_('ShaderNodeTexVoronoi'); vo.voronoi_dimensions = '4D'; vo.feature = feature
    vo.inputs['Scale'].default_value = 1.0; vo.inputs['Randomness'].default_value = rand
    L(v, vo.inputs['Vector']); L(add.outputs[0], vo.inputs['W'])
    return vo.outputs[out_name]

# Three passes through one emission: height, stone albedo, the coarse blotch field.
STONES_R = 26.0   # torus radius: about 26 * 2pi / 1.3 ~ 120 stones across the tile
f1 = voronoi(STONES_R, 'F1', 'Distance', 1)
f2 = voronoi(STONES_R, 'F2', 'Distance', 1)
col = voronoi(STONES_R, 'F1', 'Color', 1)
grit = noise(70.0, 6.0, 0.62, 2)
pits = noise(16.0, 3.0, 0.5, 3)
blot = noise(1.1, 5.0, 0.58, 4)
blot2 = noise(2.6, 4.0, 0.55, 5)

def emit(sock):
    em = N_('ShaderNodeEmission'); L(sock, em.inputs['Color']); L(em.outputs[0], out.inputs['Surface'])

def pass_value(name, sock):
    emit(sock)
    sc.render.filepath = os.path.join(OUT, name + '.exr')
    bpy.ops.render.render(write_still=True)
    img = bpy.data.images.load(sc.render.filepath, check_existing=False)
    a = np.array(img.pixels[:], dtype=np.float32).reshape(N, N, 4)[:, :, 0].copy()
    bpy.data.images.remove(img)
    return a

plane.data.materials.append(m)
# Height: stones are domes (edge distance F2 - F1), binder between them low, pits and grit on top.
edge = N_('ShaderNodeMath'); edge.operation = 'SUBTRACT'; L(f2, edge.inputs[0]); L(f1, edge.inputs[1])
H_edge = pass_value('d_edge', edge.outputs[0])
H_grit = pass_value('d_grit', grit)
H_pits = pass_value('d_pits', pits)
sepc = N_('ShaderNodeSeparateColor'); L(col, sepc.inputs[0])
C_stone = pass_value('d_col', sepc.outputs[0])
B1 = pass_value('d_blot', blot)
B2 = pass_value('d_blot2', blot2)

# Assemble in numpy (rows run down in Blender's pixel order from the bottom; the tile is periodic so it does not matter).
stone = np.clip((H_edge - 0.05) / 0.25, 0, 1) ** 0.6           # 0 binder .. 1 stone crown
height = 0.55 * stone + 0.3 * (H_grit - 0.5) - 0.5 * np.clip(0.36 - H_pits, 0, 1)
gx = (np.roll(height, -1, 1) - np.roll(height, 1, 1)) * 0.5
gy = (np.roll(height, -1, 0) - np.roll(height, 1, 0)) * 0.5
k = 9.0
nx, ny = -gx * k, -gy * k
inv = 1.0 / np.sqrt(nx * nx + ny * ny + 1.0)
R = 0.5 + 0.5 * nx * inv
G = 0.5 + 0.5 * ny * inv
# Stone albedo: a third of the stones pale (quartz, granite), a few dark, the binder a shade darker than the mean.
pale = (C_stone > 0.66).astype(np.float32); dark = (C_stone < 0.12).astype(np.float32)
B = 0.5 + stone * (0.30 * pale - 0.22 * dark + 0.06 * (C_stone - 0.5)) - 0.07 * (1 - stone) + 0.12 * (H_grit - 0.5)
A = np.clip(0.5 + 1.6 * (0.65 * (B1 - 0.5) + 0.35 * (B2 - 0.5)), 0, 1)
rgba = np.stack([R, G, np.clip(B, 0, 1), A], -1).astype(np.float32)

img = bpy.data.images.new('detail_raw', N, N, alpha=True, float_buffer=False)
img.colorspace_settings.name = 'Non-Color'
img.pixels = rgba.ravel()
img.filepath_raw = os.path.join(OUT, 'detail_raw.png'); img.file_format = 'PNG'
img.save()
print('streetdetail: wrote', img.filepath_raw, 'B mean', float(B.mean()), 'A mean', float(A.mean()))
