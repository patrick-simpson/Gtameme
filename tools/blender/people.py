# Port Calamity's people, modelled in Blender by script and exported as .glb.
#
#   blender --factory-startup --python tools/blender/people.py --python-expr "import os; os._exit(0)" -- [f] [m] [--no-render] [--no-export] [--sheets a,b]
#   (window visible, never -b; about 25 s for both bodies without the sheets, the bakes run on the GPU)
#
# Writes public/models/person_<f|m>.glb, the two maps both bodies share, public/models/people_c.webp (colour +
# coverage) and people_n.webp (normals baked onto the heads) -- see "The maps" -- and preview sheets
# shots/blender/person_<f|m>_<sheet>.jpg.
#
# Everything is authored in the GAME's frame (x = the person's left, y = up,
# z = forward, feet at y 0) and passed through B() into Blender's Z-up frame;
# the exporter's Y-up conversion lands it back where it started.
#
# A body is not one welded skin. It is a set of closed, smooth lofts (rings of
# a superellipse stacked along a limb) and grids that run into each other the
# way a jointed doll's parts do: the upper arm ends in a ball buried in the
# sleeve, the thigh in a ball buried in the trousers, the shoe swallows the
# shin. That is deliberate. Shoulders and hips are where a welded skin collapses
# when a limb swings through 150 degrees; a ball turning inside a sleeve cannot.
# Where the surface IS continuous (knee, elbow, waist, neck) the weights cross
# the joint over a few rings, two bones a vertex, never more.
#
# THE CONTRACT with src/ent/characterAssets.ts and character.ts:
#   Material names (MATS) are parts. The game colours each from the person's
#     Look and folds away the ones that person is not wearing, which is how one
#     mesh carries every face, haircut, garment and hat.
#   COLOR_0 is baked ambient occlusion times a tint (lips, lashes, soles).
#   COLOR_0's alpha is the surface class / 16: skin, cloth, leather,
#     rubber, hair, metal, eye, plastic; +8 when the vertex keeps its own colour
#     instead of taking the part's (buttons, soles, zips).
#   TEXCOORD_0 addresses the shared maps (people_c.webp, people_n.webp; regions in ATLAS_PX). Parts without a
#     picture of their own all sit on one texel of a plain block (NEUTRAL). Since unit U7 tops, sleeves and trouser legs
#     have pictures (ctop, carm, cleg), and people_n's blue is the skin's gloss, not z (the game rebuilds z).
#   Body types are NOT in the file: character.ts shapes the bind pose from look.build (HEFT_GLSL) on every level.
#   Unit V5: 'phone' is appended at the END of MATS (and of PARTS in characterAssets.ts), so every older part keeps its
#     index; long hair carries clump cards that address the 'clump' region (alpha-tested like the rest of the hair).
#   Unit V6: 'scarf' and 'sbag' (a cross-body bag) are appended after it, the same way; the game shows them from the
#     look's seed (scarves in winter only). Clump cards also on long hair's crown, on curls and along the pony tail.
#   Morph targets m0..m4 on LOD0 are shared slots. What a slot means depends on
#     where the vertex is: on the head jaw, nose, brow, age, blink; on the eyes
#     -, -, brow, look x, look y; on a hand fist, wheel grip, weapon grip.
# Bones (19): hips spine chest neck head, shoulder_ upperarm_ forearm_ hand_
# (l, r), thigh_ shin_ foot_ (l, r). Every bone's rest frame is the world's, so
# the game needs only each joint's position, which it reads from the file.
# The leg joints sit exactly where character.ts's stride solver believes they
# are (hip 0.90, knee 0.48, ankle 0.085, 0.092 off centre): move them here and
# the feet slide there.
# After an export, check the files: node tools/models/check.mjs <the .glb files written> (glTF rules + size/triangle budgets in tools/models/budgets.json; must print OK).

import bpy, bmesh, sys, os, json
from math import sin, cos, pi, radians, sqrt, copysign, exp, acos, atan2
from mathutils import Vector, Matrix, Quaternion
from mathutils.bvhtree import BVHTree

ROOT = os.path.normpath(os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', '..'))
MATS = ['head', 'body', 'arm', 'leg', 'eyewhite', 'iris', 'brow',
        'tee', 'shirt', 'hoodie', 'jacket', 'coverall', 'dress',
        'trousers', 'jeans', 'shorts', 'skirt', 'sneakers', 'boots',
        'hair_crop', 'hair_part', 'hair_long', 'hair_tail', 'hair_bun', 'hair_curls', 'hair_afro', 'hair_bald', 'beard', 'stubble',
        'cap', 'peak_f', 'peak_b', 'beanie', 'brimhat', 'glasses', 'bag', 'belt', 'phone', 'scarf', 'sbag']
MI = {n: i for i, n in enumerate(MATS)}
# Which of a person's choices a part belongs to. Parts of one slot never see each other's shadow.
SLOT = {n: ('top' if n in ('tee', 'shirt', 'hoodie', 'jacket', 'coverall', 'dress') else
            'bottom' if n in ('trousers', 'jeans', 'shorts', 'skirt') else
            'shoes' if n in ('sneakers', 'boots') else
            'hair' if n.startswith('hair') else
            'hat' if n in ('cap', 'peak_f', 'peak_b', 'beanie', 'brimhat') else n) for n in MATS}
OCCLUDERS = ('head', 'body', 'tee', 'trousers', 'sneakers')
SKIN_C, CLOTH, LEATHER, RUBBER, HAIR_C, METAL, EYE_C, PLASTIC, FIXED = 0, 1, 2, 3, 4, 5, 6, 7, 8
CLS = {n: (SKIN_C if n in ('head', 'body', 'arm', 'leg') else EYE_C if n in ('eyewhite', 'iris') else
           HAIR_C if SLOT[n] == 'hair' or n in ('brow', 'beard', 'stubble') else
           LEATHER if n in ('boots', 'belt', 'bag', 'sbag') else PLASTIC if n in ('glasses', 'phone') else CLOTH) for n in MATS}
# Preview colours only; the game supplies its own.
SKIN, HAIR, TOP, BOT = (0.50, 0.27, 0.17), (0.03, 0.015, 0.01), (0.012, 0.02, 0.05), (0.03, 0.05, 0.11)
PREVIEW = {n: (SKIN if CLS[n] == SKIN_C else HAIR if CLS[n] == HAIR_C else TOP if SLOT[n] == 'top' else BOT if SLOT[n] == 'bottom' else
               (0.75, 0.1, 0.03) if SLOT[n] == 'hat' else (0.05, 0.03, 0.02)) for n in MATS}
PREVIEW.update(eyewhite=(0.8, 0.78, 0.74), iris=(0.10, 0.05, 0.02), sneakers=(0.6, 0.6, 0.58), glasses=(0.01, 0.01, 0.01))

HIP_Y, KNEE_Y, ANKLE_Y, HIP_X = 0.90, 0.48, 0.085, 0.092
UPPER, FORE = 0.28, 0.24

BODY = {
    'm': dict(
        sh=0.185, sh_y=1.378, arm=1.0, leg=1.0, neck=0.056, head=1.0, hand=1.0, foot=1.0,
        face=dict(jaw=0.25, nose=0.15, brow=0.3, lip=0.0),
        # y, half width, front depth, back depth, centre z
        pants=[(0.80, 0.100, 0.085, 0.090, -0.005), (0.84, 0.158, 0.100, 0.105, -0.006), (0.90, 0.170, 0.105, 0.112, -0.008),
               (0.96, 0.163, 0.105, 0.100, -0.006), (1.00, 0.152, 0.102, 0.092, -0.004)],
        shirt=[(0.885, 0.178, 0.113, 0.118, -0.008), (0.94, 0.171, 0.112, 0.108, -0.006), (1.04, 0.150, 0.108, 0.094, -0.002),
               (1.14, 0.152, 0.112, 0.098, 0.0), (1.24, 0.160, 0.120, 0.104, 0.004), (1.33, 0.170, 0.114, 0.108, 0.0),
               (1.375, 0.180, 0.104, 0.102, -0.004), (1.412, 0.184, 0.090, 0.094, -0.006), (1.436, 0.160, 0.078, 0.086, -0.008), (1.453, 0.112, 0.068, 0.078, -0.009), (1.467, 0.068, 0.062, 0.068, -0.010)]),
    'f': dict(
        sh=0.160, sh_y=1.372, arm=0.92, leg=0.98, neck=0.052, head=0.965, hand=0.9, foot=0.92,
        face=dict(jaw=-0.7, nose=-0.6, brow=-0.8, lip=1.0),
        pants=[(0.80, 0.100, 0.080, 0.090, -0.005), (0.84, 0.160, 0.097, 0.108, -0.008), (0.90, 0.175, 0.101, 0.118, -0.010),
               (0.96, 0.158, 0.097, 0.100, -0.007), (1.01, 0.134, 0.090, 0.086, -0.004)],
        shirt=[(0.885, 0.183, 0.110, 0.125, -0.010), (0.94, 0.170, 0.106, 0.110, -0.007), (1.05, 0.128, 0.094, 0.086, -0.003),
               (1.14, 0.134, 0.100, 0.090, 0.0), (1.25, 0.146, 0.128, 0.096, 0.004), (1.31, 0.152, 0.118, 0.100, 0.002),
               (1.365, 0.157, 0.098, 0.094, -0.004), (1.405, 0.160, 0.084, 0.088, -0.006), (1.430, 0.138, 0.072, 0.080, -0.008), (1.448, 0.098, 0.064, 0.072, -0.009), (1.464, 0.060, 0.056, 0.062, -0.010)]),
}
# What a morph slot adds to the model's parameters (see the contract above).
SLOTS = [dict(jaw=1.0, fist=1.0), dict(nose=1.0, wheel=1.0), dict(brow=1.0, gun=1.0), dict(age=1.0, lookx=1.0), dict(blink=1.0, looky=1.0)]
F0 = dict(jaw=0.0, nose=0.0, brow=0.0, lip=0.0, age=0.0, blink=0.0, lookx=0.0, looky=0.0, smile=0.0, fist=0.0, wheel=0.0, gun=0.0)

# The skull, chin to crown: y, half width, front depth, back depth, centre z.
HEAD = [(1.534, 0.022, 0.026, 0.030, 0.052), (1.540, 0.035, 0.042, 0.040, 0.047), (1.548, 0.045, 0.048, 0.050, 0.040), (1.566, 0.0565, 0.060, 0.072, 0.028),
        (1.590, 0.065, 0.074, 0.088, 0.016), (1.620, 0.0685, 0.082, 0.096, 0.010), (1.650, 0.071, 0.084, 0.100, 0.008),
        (1.680, 0.074, 0.088, 0.102, 0.008), (1.710, 0.072, 0.085, 0.099, 0.008), (1.730, 0.063, 0.074, 0.089, 0.007),
        (1.745, 0.047, 0.055, 0.068, 0.005), (1.753, 0.027, 0.032, 0.040, 0.004)]
def cr(y):
    """The cranium above the brow, stretched: the eyes belong halfway up a head."""
    return y if y < 1.68 else 1.68 + (y - 1.68) * 1.30


HEAD = [(cr(y), rx * 1.06, zf, zb, cz) for y, rx, zf, zb, cz in HEAD]
HEAD_Y = 1.56   # the head's pivot, and the level its sizes scale about
HN = 2.15       # the skull's superellipse exponent
EX, EY, ER, EA = 0.0315, 1.6555, 0.0155, 0.0125   # eye: off centre, height, the ball's radius, half the opening's width


def B(x, y, z):
    return Vector((x, -z, y))


def lerp(a, b, t):
    return a + (b - a) * t


def clamp(t, a=0.0, b=1.0):
    return max(a, min(b, t))


def smooth(t):
    t = clamp(t)
    return t * t * (3 - 2 * t)


def G2(x, x0, w):
    return exp(-((x - x0) / w) ** 2)


def two(a, b, t):
    """Weights across a joint: bone a at t = 0, bone b at t = 1."""
    t = clamp(t)
    return {a: 1.0} if t <= 0 else {b: 1.0} if t >= 1 else {a: 1 - t, b: t}


def rgb(t):
    return (t, t, t) if isinstance(t, (int, float)) else tuple(t)


# ── The atlas ────────────────────────────────────────────────────────────────
# One layout for both bodies and every level of detail, in 1/1024ths. A loft
# that names no rectangle lands on the neutral texel at the origin.

ATLAS_N = 1024
# Texels, Blender's way up (row 0 at the bottom). Both bodies share the one pair of maps (people_c.webp colour,
# people_n.webp normals): a head of each kind at each detail, and the hair, brow, lash and iris pictures everyone
# shares. Everything else points at the middle of a 64-texel block of plain texture (white, opaque, flat), and a
# part whose UVs do not move never leaves mip level 0, so it reads exactly that.
NEUTRAL = (32 / ATLAS_N, 32 / ATLAS_N)
ATLAS_PX = {'head0_m': (72, 8, 448, 448), 'head0_f': (528, 8, 448, 448),
            'head1_m': (8, 464, 224, 224), 'head1_f': (240, 464, 224, 224),
            'hair': (472, 464, 512, 256), 'hairend': (8, 728, 256, 128),
            'brow': (272, 728, 128, 64), 'lash': (408, 728, 128, 32), 'iris': (544, 728, 128, 128),
            'beard': (680, 728, 256, 128), 'hairline': (8, 864, 512, 64),
            # Unit U7: the garments' relief (seams, hem stitching, folds where cloth bunches) and its occlusion, one picture
            # per garment family shared by every garment of it: tops round the torso, sleeves round the arm, trouser legs.
            'ctop': (528, 864, 240, 152), 'cleg': (776, 864, 240, 152), 'carm': (8, 936, 256, 80),
            # Unit V5: clumps of long hair for the hair cards, along x root to tip, two variants stacked across y.
            'clump': (276, 800, 256, 56)}
ATLAS = {k: (x / ATLAS_N, y / ATLAS_N, w / ATLAS_N, h / ATLAS_N) for k, (x, y, w, h) in ATLAS_PX.items()}
# The head's UVs: u round the skull (the face gets 60% of the width), v up it, the same for every level of detail.
HV0, HV1 = 1.52, 1.79


def head_uv(a, y):
    s = (a - pi / 2 + pi) % (2 * pi) - pi
    t = s / pi
    w = t * 0.6 / 0.42 if abs(t) <= 0.42 else copysign(0.6 + (abs(t) - 0.42) * 0.4 / 0.58, t)
    return (0.5 + 0.5 * w, clamp((y - HV0) / (HV1 - HV0)))


# ── The loft ─────────────────────────────────────────────────────────────────

def S(y, rx, zf=None, zb=None, cz=0.0, cx=0.0, **kw):
    """A horizontal ring: half width rx along x, depth zf ahead of the centre and zb behind."""
    zf = rx if zf is None else zf
    return dict(c=Vector((cx, y, cz)), rx=rx, zf=zf, zb=zf if zb is None else zb, u=Vector((1, 0, 0)), v=Vector((0, 0, 1)), **kw)


def Z(z, rx, up, dn, cy, cx=0.0, **kw):
    """An upright ring facing along z (shoes, cap brims): half width rx, `up` above the centre and `dn` below."""
    return dict(c=Vector((cx, cy, z)), rx=rx, zf=up, zb=dn, u=Vector((1, 0, 0)), v=Vector((0, 1, 0)), **kw)


def thin(secs, tol=0.007):
    """Drop every ring a straight line between its kept neighbours already describes."""
    def near(a, b, s, t):
        if s['rx'] == 0: return False
        if abs(lerp(a['rx'], b['rx'], t) - s['rx']) > tol or abs(lerp(a['zf'], b['zf'], t) - s['zf']) > tol: return False
        if abs(lerp(a['zb'], b['zb'], t) - s['zb']) > tol or (a['c'].lerp(b['c'], t) - s['c']).length > tol: return False
        wa, wb, ws = a.get('w'), b.get('w'), s.get('w')
        if callable(wa) or callable(wb) or callable(ws): return True
        for k in set(wa) | set(wb) | set(ws):
            if abs(lerp(wa.get(k, 0), wb.get(k, 0), t) - ws.get(k, 0)) > 0.3: return False
        return True
    out = [secs[0]]; i = 1
    while i < len(secs):
        j = i
        # Reach as far ahead as every skipped ring still allows.
        while j + 1 < len(secs):
            a, b = out[-1], secs[j + 1]; L = (b['c'] - a['c']).length
            if L < 1e-6 or not all(near(a, b, secs[k], (secs[k]['c'] - a['c']).length / L) for k in range(i, j + 1)): break
            j += 1
        out.append(secs[j]); i = j + 1
    return out


def ring_pt(sec, a, disp=None, inset=0.0):
    """The point at angle a round ring `sec` (pushed along its radius by disp, pulled `inset` in toward the centre)."""
    cs, sn = cos(a), sin(a); e = 2.0 / sec.get('n', 2.0)
    px = copysign(abs(cs) ** e, cs) * sec['rx']
    pz = copysign(abs(sn) ** e, sn) * (sec['zf'] if sn >= 0 else sec['zb'])
    if (disp or inset) and sec['rx'] != 0:
        d = (disp(a, sec) if disp else 0.0) - inset; r = sqrt(px * px + pz * pz) or 1.0
        px *= 1 + d / r; pz *= 1 + d / r
    return sec['c'] + sec['u'] * px + sec['v'] * pz


def near_segs(n):
    """Up close a limb is rounder than it was drawn: a quarter more sides on anything with ten or more."""
    return n if n < 10 else int(n * 1.25 / 2 + 0.5) * 2


class Model:
    def __init__(s, lod, kind='m'):
        s.lod = lod; s.kind = kind; s.V = []; s.W = []; s.T = []; s.C = []; s.F = []; s.FM = []; s.FUV = []

    def grid(s, rows, mat, closed=True, cls=None, uv=None, us=None, vs=None, keep=None, orient=None, min_lod=2, wrap_u=True):
        """Rows of (position, weights, tint[, uv]); a row of one is a pole. `keep(j, k)` drops the face after row j, column k.
        A fourth item is that vertex's place in the region `uv` names (0..1 each way); without it the region is
        addressed by row and column. `wrap_u`: the seam of a closed grid closes at u = 1, not back at 0."""
        if s.lod > min_lod: return
        c = CLS[mat] if cls is None else cls
        base = len(s.V); idx = []; luv = {}
        for r in rows:
            ids = []
            for e in r:
                p, w, t = e[0], e[1], e[2]
                if len(e) > 3: luv[len(s.V)] = e[3]
                ids.append(len(s.V)); s.V.append(p); s.W.append(dict(w)); s.T.append(rgb(t)); s.C.append(c(p) if callable(c) else c)
            idx.append(ids)
        n = max(len(r) for r in rows); nu = n if closed else n - 1
        us = us or [k / nu for k in range(nu + 1)]; vs = vs or [j / (len(rows) - 1) for j in range(len(rows))]
        X, Y, Wd, Ht = ATLAS.get(uv, (NEUTRAL[0], NEUTRAL[1], 0.0, 0.0))
        if Wd:
            # 0 and 1 land on the outer texels' centres, never on the region's edge (where filtering reads the neighbour).
            e = 0.5 / ATLAS_N; X += e; Y += e; Wd -= 2 * e; Ht -= 2 * e
        def L(i, wrap=False):
            u, v = luv[i]
            return (u + (1.0 if wrap else 0.0), v)
        faces = []
        for j in range(len(rows) - 1):
            r0, r1 = idx[j], idx[j + 1]
            for k in range(nu):
                k2 = (k + 1) % n if closed else k + 1
                if (keep and not keep(j, k)) or (len(r0) == 1 and len(r1) == 1): continue
                if luv:
                    wr = closed and wrap_u and k2 == 0
                    if len(r0) == 1:
                        a, b = L(r1[k]), L(r1[k2], wr); f = (r0[0], r1[k2], r1[k]); t = (((a[0] + b[0]) / 2, L(r0[0])[1]), b, a)
                    elif len(r1) == 1:
                        a, b = L(r0[k]), L(r0[k2], wr); f = (r0[k], r0[k2], r1[0]); t = (a, b, ((a[0] + b[0]) / 2, L(r1[0])[1]))
                    else:
                        f = (r0[k], r0[k2], r1[k2], r1[k]); t = (L(r0[k]), L(r0[k2], wr), L(r1[k2], wr), L(r1[k]))
                    faces.append((f, tuple((X + a * Wd, Y + b * Ht) for a, b in t)))
                    continue
                um = (us[k] + us[k + 1]) / 2
                if len(r0) == 1: f = (r0[0], r1[k2], r1[k]); t = ((um, vs[j]), (us[k + 1], vs[j + 1]), (us[k], vs[j + 1]))
                elif len(r1) == 1: f = (r0[k], r0[k2], r1[0]); t = ((us[k], vs[j]), (us[k + 1], vs[j]), (um, vs[j + 1]))
                else: f = (r0[k], r0[k2], r1[k2], r1[k]); t = ((us[k], vs[j]), (us[k + 1], vs[j]), (us[k + 1], vs[j + 1]), (us[k], vs[j + 1]))
                faces.append((f, tuple((X + a * Wd, Y + b * Ht) for a, b in t)))
        if not faces: return
        # Wind outward: the same test for closed lofts and open shells.
        cen = orient or sum((s.V[i] for i in range(base, len(s.V))), Vector()) / (len(s.V) - base); vol = 0.0
        for f, _ in faces:
            p = [s.V[i] for i in f]
            vol += ((p[1] - p[0]).cross(p[2] - p[0])).dot(sum(p, Vector()) / len(p) - cen)
        for f, t in faces:
            s.F.append(f if vol >= 0 else f[::-1]); s.FUV.append(t if vol >= 0 else t[::-1]); s.FM.append(MI[mat])

    def tube(s, secs, segs, mat, w=None, keep=None, disp=None, tint=1.0, lod_segs=None, min_lod=2, cls=None, uv=None, seam=-pi / 2, orient=None, uvf=None, post=None,
             span=None, facing=0.0):
        """Loft the rings in order. A ring with rx 0 is a pole. `keep(y, a)` drops faces; `disp(a, sec)` pushes a vertex along its radius.
        `uvf(f, sec)` places a vertex in region `uv`: f runs 0..1 round the ring from the seam, sec['sv'] 0..1 along the loft.
        `post(p, a, sec)` moves a finished vertex anywhere (a hem that slopes, a sole whose toe springs up)."""
        if s.lod > min_lod: return
        if uvf:
            L = [0.0]
            for a, b in zip(secs, secs[1:]): L.append(L[-1] + (b['c'] - a['c']).length)
            secs = [dict(x, sv=l / (L[-1] or 1.0)) for x, l in zip(secs, L)]
        if s.lod == 0:
            segs = near_segs(segs)
        else:
            # The middle distance keeps three quarters of the roundness of anything big; the far crowd is prisms.
            segs = max(lod_segs or 0, (segs * 3 // 4) if segs >= 12 else max(5, segs // 2)) if s.lod == 1 else (lod_segs or max(5, segs // 2))
            # The far crowd: a body is a handful of prisms.
            if s.lod == 2: segs = max(4, segs * 2 // 3)
            secs = thin([dict(x, w=x.get('w', w)) for x in secs], 0.004 if s.lod == 1 else 0.02)
        rows = []
        for sec in secs:
            ww = sec.get('w', w); row = []
            if sec['rx'] == 0: angs = [(seam, 0.0)]
            elif span:
                # An open garment (a jacket's front): the columns run between the opening's two edges, which may differ
                # ring by ring, and `facing` turns each edge back inside so the cut edge has a thickness.
                a0, a1 = span(sec); angs = [(a0 + (a1 - a0) * k / segs, 0.0) for k in range(segs + 1)]
                if facing: angs = [(a0, facing)] + angs + [(a1, facing)]
            else: angs = [(seam + 2 * pi * k / segs, 0.0) for k in range(segs)]
            for k, (a, ins) in enumerate(angs):
                p = ring_pt(sec, a, disp, ins)
                if post: p = post(p, a, sec)
                tt = sec.get('t', tint)
                fu = 0.5 if sec['rx'] == 0 else (a - seam) / (2 * pi) if span else k / segs
                row.append((p, ww(a, p) if callable(ww) else ww, tt(p) if callable(tt) else tt) + ((uvf(fu, sec),) if uvf else ()))
            rows.append(row)
        kp = None
        if keep and not span:
            kp = lambda j, k: keep((secs[j]['c'].y + secs[j + 1]['c'].y) / 2, seam + 2 * pi * (k + 0.5) / segs)
        s.grid(rows, mat, not span, cls, uv, None, [x['tv'] for x in secs] if 'tv' in secs[0] else None, kp, orient, min_lod)

    def ball(s, c, r, mat, w, segs=8, rings=4, tint=1.0, min_lod=0):
        """An ellipsoid: r is (x, y, z) radii."""
        secs = [S(c[1] - r[1], 0, 0, 0, c[2], c[0])]
        for i in range(1, rings):
            t = pi * i / rings
            secs.append(S(c[1] - r[1] * cos(t), r[0] * sin(t), r[2] * sin(t), None, c[2], c[0]))
        secs.append(S(c[1] + r[1], 0, 0, 0, c[2], c[0]))
        s.tube(secs, segs, mat, w, tint=tint, min_lod=min_lod)

    def scale_from(s, i0, pivot, k):
        for i in range(i0, len(s.V)): s.V[i] = pivot + (s.V[i] - pivot) * k


# ── The head ─────────────────────────────────────────────────────────────────
# The face is one grid over the skull's rings, pushed in and out by a field of
# features, with its columns and rows crowded where the features are. All of it
# is a function of the face parameters F, so a morph target is simply the same
# head built with one parameter moved.

DENSE = 2   # rings per skull ring over the forehead's height on the near hair (4 tried in unit U7: not needed once the shell dives under the skin)


def head_at(y, k=1.0):
    """Interpolated skull ring at height y (scaled by k about the pivot)."""
    H = [(HEAD_Y + (h[0] - HEAD_Y) * k, h[1] * k, h[2] * k, h[3] * k, h[4] * k) for h in HEAD] if k != 1.0 else HEAD
    for a, b in zip(H, H[1:]):
        if y <= b[0] or b is H[-1]:
            t = clamp((y - a[0]) / (b[0] - a[0]))
            return [lerp(a[i], b[i], t) for i in range(5)]


def face_z(x, y, k):
    """Depth of the bare skull's front at (x, y)."""
    _, rx, zf, _, cz = head_at(y, k)
    return cz + zf * sqrt(max(0.0, 1 - (x / rx) ** 2))


def ang_of_x(x, y):
    """The angle round the skull's ring at height y whose point is x off centre (front half)."""
    a = acos(clamp(abs(x) / head_at(y)[1]) ** (HN / 2))
    return a if x >= 0 else pi - a


def eye_c(F, side):
    a = ang_of_x(EX, EY); _, rx, zf, _, cz = head_at(EY)
    z = cz + zf * sin(a) ** (2 / HN)
    return Vector((side * EX, EY, z - (0.0068 + 0.0016 * F['brow']) - ER))


def feat(F, ax, y, lod):
    """How far the face stands out of the skull at (|x|, y), and its tint there."""
    nose, jaw, brow, age, lipf = F['nose'], F['jaw'], F['brow'], F['age'], F['lip']
    # Unit U7: firmer planes. The brow is a ledge (soft above, a sharp edge over the eye), the cheekbone a ridge with a
    # flat plane falling away under it, the chin squarer; the jaw's corner and edge are added in face_point.
    d = (0.0033 + 0.0022 * brow) * (G2(y, 1.681, 0.010) if y > 1.681 else G2(y, 1.681, 0.0058)) * (0.45 + 0.55 * smooth((ax - 0.006) / 0.012)) * (1 - smooth((ax - 0.050) / 0.02))
    sock = G2(y, 1.657, 0.011) * G2(ax, 0.032, 0.018)
    d -= (0.0050 + 0.0020 * brow + 0.0012 * age) * sock
    d += 0.0056 * (G2(y, 1.628, 0.016) if y > 1.628 else G2(y, 1.628, 0.010)) * G2(ax, 0.052, 0.016)   # cheekbones
    d -= (0.0012 + 0.0028 * age) * G2(y, 1.600, 0.013) * G2(ax, 0.046, 0.014)  # and the plane under them
    d += 0.0030 * age * G2(y, 1.561, 0.012) * G2(ax, 0.040, 0.012)               # jowls
    d -= 0.0015 * G2(y, 1.695, 0.02) * smooth((ax - 0.060) / 0.012)              # temples
    t = [1.0, 1.0, 1.0]
    if 1.598 < y < 1.684:
        ns = 1 + 0.30 * nose
        if y >= 1.6135: h = (0.0020 + 0.0225 * (1 - clamp((y - 1.6135) / 0.0625) ** 0.85)) * smooth((1.684 - y) / 0.012)
        else: h = lerp(0.0245, 0.0032, smooth((1.6135 - y) / 0.008))
        w = lerp(0.0100, 0.0058, clamp((y - 1.612) / 0.05)) * (1 + 0.25 * nose)
        d += h * ns * (0.8 * exp(-((ax / w) ** 2) * 1.1) + 0.2 * exp(-((ax / (2.4 * w)) ** 2)))
        d += 0.0074 * ns * G2(y, 1.6105, 0.0055) * G2(ax, 0.0130 * (1 + 0.25 * nose), 0.0048)   # the wings
        nos = G2(y, 1.6062, 0.0022) * G2(ax, 0.0068, 0.0030)
        d -= 0.0045 * nos
        # (The nostrils', lips' and eyes' colours are painted in the head's texture now: see paint_head.)
    d += 0.0022 * G2(y, 1.588, 0.017) * G2(ax, 0.0, 0.027)                       # the teeth behind the mouth
    mw = 0.0245
    ends = 1 - smooth((ax - (mw - 0.007)) / 0.007)
    up = G2(y, 1.5884, 0.0030) * ends * (1 - 0.22 * G2(ax, 0.0, 0.004))
    lo = G2(y, 1.5782, 0.0036) * (1 - smooth((ax - 0.011) / 0.010))
    line = G2(y, 1.5836 + 0.0012 * F['smile'] * smooth(ax / mw), 0.0014) * (1 - smooth((ax - mw) / 0.004))
    d += (0.0034 + 0.0012 * lipf - 0.0009 * age) * up + (0.0041 + 0.0014 * lipf - 0.0009 * age) * lo - 0.0040 * line
    d -= 0.0011 * G2(ax, 0.0, 0.0028) * smooth((y - 1.5915) / 0.003) * (1 - smooth((y - 1.603) / 0.003))   # philtrum
    d -= 0.0022 * G2(y, 1.5665, 0.005) * G2(ax, 0.0, 0.016)
    d += (0.0050 + 0.0020 * jaw) * G2(y, 1.549, 0.009) * exp(-(ax / (0.017 + 0.0045 * jaw)) ** 4)          # chin, squared off
    return d, t


def face_point(F, a, y, t=None, tag=None, lod=0, off=0.0):
    """A point of the face: angle a round the skull at height y. t is where an eye column lies across its eye (-1 inner corner, 1 outer)."""
    tint = None
    if t is not None and lod == 0:
        o = (1 - t * t) ** 0.8 if abs(t) < 1 else 0.0
        if tag in ('lo', 'mid', 'up'):
            ec = EY + 0.0008 * t
            ylo = ec - 0.0039 * o; yup = lerp(ec + 0.0052 * o, ylo + 0.0003, F['blink'])
            ya = ylo if tag == 'lo' else yup if tag == 'up' else (ylo + yup) / 2
            y = lerp(ya, y, smooth((abs(t) - 1) / 0.6))
            if o > 0: tint = (0.30, 0.24, 0.22) if tag == 'up' else (0.82, 0.78, 0.78)
        elif tag == 'crease':
            y -= 0.0032 * F['blink'] * o
    _, rx, zf, zb, cz = head_at(y)
    cs, sn = cos(a), sin(a); e = 2 / HN
    x = copysign(abs(cs) ** e, cs) * rx
    z = copysign(abs(sn) ** e, sn) * (zf if sn >= 0 else zb)
    x *= 1 + 0.09 * F['jaw'] * smooth((1.615 - y) / 0.045)
    r = sqrt(x * x + z * z) or 1.0
    f = smooth(sn / 0.3) if sn > 0 else 0.0
    d, tn = feat(F, abs(x), y, lod) if f > 0 else (0.0, (1.0, 1.0, 1.0))
    d = d * f + off
    # The jaw's corner, out at the side where the face's features do not reach, and the shadowed edge under the jaw line.
    if sn > -0.3:
        d += (0.0030 + 0.0016 * F['jaw']) * G2(y, 1.573, 0.010) * G2(sn, 0.22, 0.30)
        d -= (0.0022 + 0.0008 * F['jaw']) * G2(y, 1.546, 0.006) * G2(sn, 0.45, 0.35)
    x += d * x / r; z += d * z / r + cz
    if f > 0 and lod == 0:
        E = eye_c(F, 1 if x > 0 else -1)
        q = sqrt(((x - E.x) / 0.0150) ** 2 + ((y - E.y) / 0.0096) ** 2)
        if q < 1.8:
            R1 = ER + 0.0011 + off
            zs = E.z + sqrt(max(R1 * R1 - (x - E.x) ** 2 - (y - E.y) ** 2, (0.3 * R1) ** 2))
            z = lerp(z, zs, 1 - smooth((q - 1) / 0.8))
    return Vector((x, y, z)), tint or tuple(lerp(1.0, c, f) for c in tn)


def face_xy(F, x, y, off=0.0, lod=0):
    return face_point(F, ang_of_x(x, y), y, lod=lod, off=off)[0]


FRONT_X = [0.0, 0.004, 0.008, 0.013, 0.019, 0.0232, 0.0273, 0.0315, 0.0357, 0.0398, 0.044, 0.050, 0.056, 0.062, 0.068, 0.073]
FACE_ROWS = [(1.534, 0), (1.540, 0), (1.546, 0), (1.553, 0), (1.560, 0), (1.566, 0), (1.572, 0), (1.5775, 0), (1.5815, 0), (1.5836, 0), (1.5857, 0),
             (1.5885, 0), (1.592, 0), (1.597, 0), (1.602, 0), (1.6045, 0), (1.607, 0), (1.6095, 0), (1.612, 0), (1.616, 0), (1.622, 0), (1.630, 0),
             (1.640, 0), (1.647, 0), (1.6515, 'lo'), (1.6555, 'mid'), (1.6595, 'up'), (1.665, 'crease'), (1.672, 0), (1.679, 0), (1.686, 0),
             (1.695, 0), (1.705, 0), (1.715, 0), (1.725, 0), (1.734, 0), (1.741, 0), (1.747, 0), (1.752, 0)]
COARSE2_ROWS = [(y, 0) for y in (1.534, 1.560, 1.600, 1.645, 1.690, 1.730, 1.750)]
COARSE_ROWS = [(y, 0) for y in (1.534, 1.549, 1.566, 1.584, 1.598, 1.612, 1.632, 1.656, 1.681, 1.705, 1.728, 1.746)]


def head_cols():
    ang = lambda x: ang_of_x(x, EY)
    step = (ang(FRONT_X[-1]) + pi / 2) / 9
    plus = [(-pi / 2 + j * step, None) for j in range(9)]
    tt = lambda x: (x - EX) / EA if abs(x - EX) / EA <= 1.6 else None
    fp = [(ang(x), tt(x)) for x in reversed(FRONT_X[1:])]
    fm = [(pi - ang(x), tt(x)) for x in FRONT_X[1:]]
    return plus + fp + [(pi / 2, None)] + fm + [(pi - a, None) for a, _ in reversed(plus[1:])]


def build_head(M, F, lod):
    HW = {'head': 1.0}
    nc = 14 if lod == 1 else 8
    cols = head_cols() if lod == 0 else [(-pi / 2 + 2 * pi * k / nc, None) for k in range(nc)]
    rws = FACE_ROWS if lod == 0 else COARSE_ROWS if lod == 1 else COARSE2_ROWS
    rows = [[(Vector((0, 1.528, HEAD[0][4] - 0.004)), HW, 1.0, (0.5, head_uv(0, 1.528)[1]))]]
    for y, tag in rws:
        row = []; y = cr(y)
        for a, t in cols:
            p, tn = face_point(F, a, y, t, tag, lod); row.append((p, HW, tn, head_uv(a, p.y)))
        rows.append(row)
    rows.append([(Vector((0, cr(1.758), HEAD[-1][4])), HW, 1.0, (0.5, 1.0))])
    tags = [None] + [t for _, t in rws]
    inside = [t is not None and abs(t) <= 1.0001 for _, t in cols]
    n = len(cols)
    def keep(j, k):
        return not (tags[j] in ('lo', 'mid') and inside[k] and inside[(k + 1) % n])
    # Each level has its own picture of the same layout: the normals are baked against that level's own surface.
    M.grid(rows, 'head', keep=keep if lod == 0 else None, uv=f'head{min(lod, 1)}_{M.kind}')
    for s in (1, -1):
        if lod == 2: break
        build_ear(M, s, lod)
        if lod == 0: build_eye(M, F, s)
        # Eyebrow: a card lying on the brow ridge, thick at the nose and thinning outward; its texture is hairs, its edge soft.
        nb = 9 if lod == 0 else 3; rows = []
        for j in range(3):
            row = []
            for i in range(nb):
                q = i / (nb - 1); x = 0.0075 + 0.048 * q
                yc = 1.6735 + 0.0048 * sin(pi * q ** 0.75) * (1 - 0.3 * q) - 0.0012 * F['brow'] - 0.001 * F['age']
                hw = (0.0062 - 0.0036 * q) * (1.0 if j != 1 else 0.0)
                row.append((face_xy(F, s * x, yc - 0.001 + (j - 1) * hw, 0.0011 + (0.0007 if j == 1 else 0.0), lod), HW, 1.0, (q, j / 2)))
            rows.append(row)
        M.grid(rows, 'brow', closed=False, orient=Vector((0, 1.65, 0)), uv='brow', wrap_u=False)
        if lod == 0: build_lashes(M, F, s)


def build_ear(M, s, lod):
    HW = {'head': 1.0}; cy, cz = 1.642, -0.010
    def side_x(y, z):
        _, rx, zf, zb, c0 = head_at(y)
        return rx * (1 - clamp(abs(z - c0) / (zf if z > c0 else zb)) ** HN) ** (1 / HN)
    def pt(r, th, back=0.0, sc=1.0, fwd=0.0):
        # Taller than wide, wider at the top, a narrow lobe; the rear edge stands off the head.
        y = cy + 0.031 * r * sc * sin(th); z = cz - 0.002 + fwd + 0.0165 * (1 + 0.18 * sin(th)) * r * sc * cos(th)
        flare = 0.0035 + 0.0100 * clamp((cz + 0.014 - z) / 0.030)
        h = 0.0030 * G2(r, 0.94, 0.09) - 0.0012 * G2(r, 0.74, 0.07) + 0.0022 * G2(r, 0.52, 0.09) * smooth(0.5 - cos(th)) - 0.0055 * G2(r, 0.18, 0.24)
        x = side_x(y, z) + (flare + h - back if sc == 1.0 else -0.002)
        k = lerp(1.0, 0.62, G2(r, 0.15, 0.25))
        return Vector((s * x, y, z)), HW, (k, k * 0.93, k * 0.91)
    nth = 14 if lod == 0 else 6
    rr = [0.30, 0.55, 0.76, 0.93, 1.0] if lod == 0 else [0.6, 1.0]
    rows = [[pt(0, 0)]] + [[pt(r, 2 * pi * k / nth) for k in range(nth)] for r in rr]
    rows.append([pt(0.97, 2 * pi * k / nth, 0.0045) for k in range(nth)])
    rows.append([pt(1.0, 2 * pi * k / nth, sc=0.5, fwd=0.005) for k in range(nth)])
    M.grid(rows, 'head')


def build_eye(M, F, s):
    HW = {'head': 1.0}; E = eye_c(F, s)
    def sph(phi, th, r, rot=None):
        v = Vector((sin(phi) * cos(th), sin(phi) * sin(th), cos(phi))) * r
        return E + (rot @ v if rot else v)
    ring = lambda p, t, r=ER, rot=None: [(sph(radians(p), 2 * pi * k / 16, r, rot), HW, t) for k in range(16)]
    M.grid([[(sph(0, 0, ER), HW, 1.0)]] + [ring(p, 1.0 - 0.3 * (p / 56) ** 2) for p in (10, 22, 34, 45, 56)], 'eyewhite', min_lod=0)
    # The iris rides just proud of the white and turns with the look. Its tint paints the pupil and the dark rim.
    rot = Matrix.Rotation(F['lookx'] * 0.35, 3, 'Y') @ Matrix.Rotation(-F['looky'] * 0.30, 3, 'X')
    R = ER + 0.00035
    # Its picture (pupil, fibres, the dark ring at its rim) is projected straight on, so the rings carry no tint of their own.
    def iring(p):
        r = sin(radians(p)) / sin(radians(22.0))
        return [(sph(radians(p), 2 * pi * k / 16, R, rot), HW, 1.0, (0.5 + 0.5 * r * cos(2 * pi * k / 16), 0.5 + 0.5 * r * sin(2 * pi * k / 16))) for k in range(16)]
    M.grid([[(sph(0, 0, R, rot), HW, 1.0, (0.5, 0.5))]] + [iring(p) for p in (3.0, 6.3, 7.6, 11.0, 15.0, 20.5, 22.0)], 'iris', min_lod=0, uv='iris', wrap_u=False)


def build_lashes(M, F, s):
    """Upper lashes: a card along the lid's edge, curling out and up, its texture a row of lashes. Built from F like
    the lid, so the blink slot carries it down with the lid."""
    HW = {'head': 1.0}; E = eye_c(F, s); n = 9; rows = [[], []]
    for i in range(n):
        t = -1.0 + 2.0 * i / (n - 1)
        x = EX + t * EA * 1.02
        p, _ = face_point(F, ang_of_x(x, EY), EY, max(-0.985, min(0.985, t)), 'up', 0)
        p = Vector((s * abs(p.x), p.y, p.z))
        out = (p - E); out.x = 0.0; out = out.normalized()
        o = (1 - t * t) ** 0.5
        L = 0.0035 + 0.0030 * o
        rows[0].append((p - out * 0.0004, HW, 0.4, (i / (n - 1), 0.0)))
        rows[1].append((p + out * L * 0.55 + Vector((0, 0.45 * L, 0.55 * L)), HW, 0.4, (i / (n - 1), 1.0)))
    M.grid(rows, 'brow', closed=False, orient=E + Vector((0, 0.03, -0.01)), uv='lash', min_lod=0, wrap_u=False)


# ── A person ─────────────────────────────────────────────────────────────────

def joints(G):
    sx, sy = G['sh'], G['sh_y']
    J = {'hips': ((0, HIP_Y, 0), None), 'spine': ((0, 1.02, 0), 'hips'), 'chest': ((0, 1.20, 0), 'spine'),
         'neck': ((0, 1.47, -0.008), 'chest'), 'head': ((0, HEAD_Y, 0.0), 'neck')}
    for n, s in (('l', 1), ('r', -1)):
        J['shoulder_' + n] = ((s * 0.04, sy + 0.02, -0.01), 'chest')
        J['upperarm_' + n] = ((s * sx, sy, -0.01), 'shoulder_' + n)
        J['forearm_' + n] = ((s * sx, sy - UPPER, -0.01), 'upperarm_' + n)
        J['hand_' + n] = ((s * sx, sy - UPPER - FORE, -0.01), 'forearm_' + n)
        J['thigh_' + n] = ((s * HIP_X, HIP_Y, 0), 'hips')
        J['shin_' + n] = ((s * HIP_X, KNEE_Y, 0), 'thigh_' + n)
        J['foot_' + n] = ((s * HIP_X, ANKLE_Y, 0), 'shin_' + n)
    return J


def at(rows, y):
    """A list of (y, a, b, ...) rings read at height y; the list may run up or down."""
    if rows[0][0] > rows[-1][0]: rows = rows[::-1]
    if y <= rows[0][0]: return list(rows[0][1:])
    for a, b in zip(rows, rows[1:]):
        if y <= b[0]:
            t = (y - a[0]) / (b[0] - a[0])
            return [lerp(a[i], b[i], t) for i in range(1, len(a))]
    return list(rows[-1][1:])


# The bare arm, shoulder to wrist: distance down from the joint, half width, half depth.
ARM = [(-0.033, 0.022, 0.022), (-0.018, 0.037, 0.039), (0.010, 0.046, 0.049), (0.06, 0.047, 0.050), (0.12, 0.046, 0.049), (0.20, 0.045, 0.048),
       (0.245, 0.042, 0.044), (0.265, 0.041, 0.043), (0.28, 0.041, 0.043), (0.295, 0.042, 0.043), (0.315, 0.043, 0.045), (0.36, 0.043, 0.047),
       (0.44, 0.035, 0.039), (0.50, 0.027, 0.033), (0.53, 0.023, 0.031)]
# The bare arm as anatomy, not a tube (d, half width, front, back): the deltoid's cap, biceps in front and triceps behind,
# the elbow's narrow waist with its point behind, the forearm's muscle swelling just below it, a flat wrist.
ARM_BARE = [(0.06, 0.047, 0.047, 0.049), (0.10, 0.044, 0.046, 0.046), (0.15, 0.040, 0.049, 0.046), (0.20, 0.039, 0.048, 0.045),
            (0.235, 0.038, 0.043, 0.043), (0.262, 0.036, 0.038, 0.041), (0.28, 0.037, 0.036, 0.044), (0.30, 0.041, 0.040, 0.042),
            (0.325, 0.044, 0.044, 0.041), (0.36, 0.042, 0.043, 0.039), (0.40, 0.036, 0.037, 0.034), (0.44, 0.030, 0.032, 0.030),
            (0.475, 0.024, 0.029, 0.028), (0.50, 0.021, 0.029, 0.028), (0.53, 0.020, 0.029, 0.028)]
# A trouser leg, crotch to hem, and the bare leg inside it: y, half width, front, back, centre z.
TROUSER = [(0.925, 0.055, 0.066, 0.070, 0.0), (0.88, 0.078, 0.090, 0.097, -0.004), (0.82, 0.084, 0.092, 0.096, -0.004), (0.70, 0.082, 0.089, 0.087, 0.0),
           (0.60, 0.074, 0.080, 0.075, 0.0), (0.545, 0.068, 0.073, 0.068, 0.0), (0.52, 0.066, 0.071, 0.066, 0.0), (0.50, 0.065, 0.071, 0.064, 0.0),
           (0.48, 0.064, 0.071, 0.063, 0.0), (0.46, 0.064, 0.069, 0.063, 0.0), (0.44, 0.063, 0.067, 0.065, 0.0), (0.37, 0.063, 0.061, 0.071, 0.0),
           (0.30, 0.060, 0.059, 0.067, 0.0), (0.20, 0.056, 0.057, 0.060, 0.0), (0.105, 0.055, 0.058, 0.058, 0.0)]
BARE = [(0.84, 0.074, 0.084, 0.088, -0.004), (0.70, 0.074, 0.081, 0.079, 0.0), (0.60, 0.066, 0.072, 0.067, 0.0), (0.56, 0.058, 0.063, 0.060, 0.0),
        (0.52, 0.053, 0.059, 0.054, 0.0), (0.50, 0.052, 0.060, 0.052, 0.0), (0.48, 0.051, 0.060, 0.051, 0.0), (0.46, 0.050, 0.057, 0.052, 0.0),
        (0.44, 0.049, 0.053, 0.056, 0.0), (0.37, 0.056, 0.050, 0.072, 0.0), (0.30, 0.052, 0.047, 0.066, 0.0), (0.20, 0.041, 0.042, 0.048, 0.0),
        (0.13, 0.035, 0.037, 0.040, 0.0), (0.07, 0.035, 0.037, 0.040, 0.0)]
# Finger: offset along the palm's width, length of the first bone, radius, how far down the palm it starts.
FINGERS = [(0.029, 0.040, 0.0082, 0.090), (0.010, 0.045, 0.0085, 0.094), (-0.009, 0.041, 0.0080, 0.092), (-0.027, 0.032, 0.0070, 0.086)]


def streak(p):
    """Hair is not one flat colour: strands catch the light in turn."""
    return 0.80 + 0.20 * sin(atan2(p.x, p.z + 0.01) * 23.0 + p.y * 40.0) ** 2


def build_hand(M, G, F, s, n, lod):
    hd = 'hand_' + n; W = {hd: 1.0}; k = G['hand']
    wx, wy, wz = s * G['sh'], G['sh_y'] - UPPER - FORE, -0.01
    inx = -s   # toward the body: the way the palm faces and the fingers close
    if lod == 2:
        # The far crowd: a mitten, palm inward, fingers curling toward the leg. (The middle distance has fingers: unit U7.)
        def Hn(d, rx, rz, curl=0.0, fz=0.0):
            return S(wy - d * k, rx * k, rz * k, None, wz + fz * k, wx - s * curl * k)
        M.tube([Hn(-0.015, 0.021, 0.029), Hn(0.02, 0.019, 0.037, 0, 0.003), Hn(0.055, 0.017, 0.043, 0.001, 0.005), Hn(0.085, 0.015, 0.042, 0.004, 0.007),
                Hn(0.125, 0.012, 0.038, 0.012, 0.009), Hn(0.160, 0.010, 0.030, 0.022, 0.010), Hn(0.178, 0, 0, 0.028, 0.010)], 8, 'body', W, lod_segs=5)
        return
    fist, wheel, gun = F['fist'], F['wheel'], F['gun']
    def Pm(d, th, wd, fz=0.0):
        return S(wy - d * k, th * k, wd * k, None, wz + fz * k, wx, n=2.8)
    M.tube([Pm(-0.022, 0.019, 0.026), Pm(0.0, 0.0165, 0.0275), Pm(0.028, 0.0135, 0.036, 0.003), Pm(0.058, 0.0125, 0.041, 0.004),
            Pm(0.086, 0.0105, 0.0395, 0.004), Pm(0.097, 0.0065, 0.036, 0.004), Pm(0.099, 0, 0, 0.004)], 8, 'body', W, min_lod=1, lod_segs=6)

    def loft(pts, r0, r1, flat=1.0, nail=None):
        """A finger along a bent line: one ring a knuckle, turned to split the bend."""
        secs = []
        for i, p in enumerate(pts):
            a = pts[i] - pts[i - 1] if i else pts[1] - pts[0]
            b = pts[i + 1] - pts[i] if i + 1 < len(pts) else a
            d = (a.normalized() + b.normalized()).normalized()
            v = d.cross(Vector((inx, 0, 0)))
            v = v.normalized() if v.length > 1e-4 else Vector((0, 0, 1))
            u = v.cross(d).normalized()
            r = lerp(r0, r1, i / (len(pts) - 1)) * k
            # Knuckles are a touch thicker than the bones between them.
            if 0 < i < len(pts) - 1: r *= 1.06
            secs.append(dict(c=p.copy(), rx=r * flat, zf=r, zb=r, u=u, v=v))
        tip = pts[-1] + (pts[-1] - pts[-2]).normalized() * r1 * k * 0.8
        secs.append(dict(c=tip, rx=0, zf=0, zb=0, u=Vector((1, 0, 0)), v=Vector((0, 0, 1))))
        # The middle distance: the same fingers as five-sided prisms (no morphs there, so they keep the resting curl).
        M.tube(secs, 8, 'body', W, min_lod=1, tint=nail or 1.0, lod_segs=4)
        # A nail: a flat pale pad on the back of the last bone.
        if len(pts) > 3 and lod == 0:
            a = (pts[-1] - pts[-2]).normalized(); q = pts[-1] - a * r1 * k * 0.9
            nv = a.cross(Vector((inx, 0, 0))); nv = nv.normalized() if nv.length > 1e-4 else Vector((0, 0, 1))
            nb = nv.cross(a).normalized()
            # Which way is the back of the finger: away from the palm side, i.e. the sign that points to -inx at rest.
            M.ball(tuple(q + a * r1 * k * 0.55 - nb * (1 if nb.x * inx < 0 else -1) * r1 * k * 0.55), (r1 * k * 0.62, r1 * k * 0.62, r1 * k * 0.62), 'body', W, 6, 4, min_lod=0, tint=(1.0, 0.86, 0.82))

    for fi, (fz, L1, r, bd) in enumerate(FINGERS):
        # Unit V6: a hand at rest is curled, more toward the little finger (it was nearly flat, which at walking distance
        # read as a stiff open claw). The grips end where they always did: each joint goes from the rest to its target.
        rel, b1, b2 = 0.42 + 0.10 * fi, 0.72 + 0.08 * fi, 0.42 + 0.05 * fi
        trig = fi == 0
        c = [rel + fist * (1.45 - rel) + wheel * (1.0 - rel) + gun * ((0.30 if trig else 1.4) - rel),
             b1 + fist * (1.65 - b1) + wheel * (1.27 - b1) + gun * ((0.87 if trig else 1.52) - b1),
             b2 + fist * (1.12 - b2) + wheel * (0.82 - b2) + gun * ((0.57 if trig else 1.02) - b2)]
        p = Vector((wx + inx * 0.002 * k, wy - bd * k, wz + (fz + 0.004) * k)); th = 0.0
        pts = [p + Vector((0, 0.008 * k, 0)), p.copy()]
        for L, cc in zip((L1, L1 * 0.62, L1 * 0.52), c):
            th += cc
            p = p + Vector((inx * sin(th), -cos(th), 0)) * L * k
            pts.append(p.copy())
        loft(pts, r, r * 0.80)
    # Thumb: off the front of the palm, forward and down; across the fingers when they close.
    g = max(fist, wheel, gun)
    p = Vector((wx + inx * 0.005 * k, wy - 0.034 * k, wz + 0.027 * k))
    # Unit V6: at rest the thumb stands off the front of the palm and curls in toward the bent index finger, its tip by
    # the finger's middle joint (it pointed straight down and forward like a finger; at 5 m that read as a claw). A
    # little thicker, so it still reads there. The grips undo the rest offsets.
    r0 = 1.0 - g
    d1 = Vector((inx * (0.25 + 0.45 * g + 0.05 * r0), -0.72, 0.62 - 0.25 * g - 0.04 * r0)).normalized()
    d2 = Vector((inx * (0.30 + 0.75 * fist + 0.55 * wheel + 0.5 * gun + 0.32 * r0), -0.80 + 0.25 * g + 0.06 * r0, 0.50 - 0.75 * fist - 0.5 * wheel - 0.35 * gun - 0.30 * r0)).normalized()
    d3 = Vector((inx * (0.30 + 0.9 * fist + 0.8 * wheel + 0.6 * gun + 0.60 * r0), -0.85 + 0.3 * g + 0.12 * r0, 0.42 - 1.0 * fist - 0.8 * wheel - 0.5 * gun - 0.48 * r0)).normalized()
    pts = [p - d1 * 0.012 * k, p.copy(), p + d1 * 0.034 * k]
    pts.append(pts[-1] + d2 * 0.028 * k); pts.append(pts[-1] + d3 * 0.022 * k)
    loft(pts, 0.0115, 0.0085)


def person(G, lod, F):
    M = Model(lod, G.get('kind', 'm'))
    hk = G['head']
    F = {k: v + G['face'].get(k, 0.0) for k, v in F.items()}
    HW = {'head': 1.0}
    def hy(y): return HEAD_Y + (y - HEAD_Y) * hk

    build_head(M, F, lod)
    if lod < 2:
        build_face_extras(M, F, lod)
    M.scale_from(0, Vector((0, HEAD_Y, 0)), hk)

    P, T, nk = G['pants'], G['shirt'], G['neck']

    def torso_w(y):
        def w(a, p):
            base = two('hips', 'spine', (y - 0.96) / 0.12) if y < 1.14 else two('spine', 'chest', (y - 1.14) / 0.12)
            # The outer corners of the shoulder line ride the collar bones.
            t = clamp((y - 1.30) / 0.07) * clamp((abs(p.x) - 0.07) / 0.07) * 0.7
            return {'chest': 1 - t, 'shoulder_l' if p.x > 0 else 'shoulder_r': t} if t > 0.02 else base
        return w

    def front(x, y, ease=0.0):
        """Where the chest's surface is at (x, y), for things sewn onto it."""
        rx, zf, zb, cz = at(T, y)
        return cz + (zf + ease) * max(0.0, 1 - (abs(x) / (rx + ease)) ** 2.3) ** (1 / 2.3)

    kind = M.kind

    def anat_top(a, y, ease):
        """What every top lies over (unit U7): chest, shoulder blades, the groove of the spine, the small of the back.
        A loose garment bridges the hollows instead of following them."""
        cs, sn = cos(a), sin(a); fr = max(0.0, sn); bk = max(0.0, -sn); ax = abs(cs)
        tight = clamp(1 - ease / 0.025)
        d = 0.0
        if kind == 'm':
            # Pectorals: a plane with a lower edge, not a barrel.
            pec = G2(y, 1.275, 0.050) if y > 1.255 else G2(y, 1.275, 0.020)
            d += 0.0065 * pec * fr ** 1.5 * G2(ax, 0.40, 0.32)
            d -= 0.0025 * G2(y, 1.205, 0.022) * fr * tight
        else:
            bust = G2(y, 1.255, 0.055) if y > 1.235 else G2(y, 1.255, 0.024)
            d += 0.0045 * bust * fr * G2(ax, 0.42, 0.26)
            d -= 0.0040 * bust * fr * G2(ax, 0.0, 0.14) * tight
        d += 0.0055 * G2(y, 1.320, 0.055) * bk * G2(ax, 0.45, 0.22)
        d -= 0.0025 * G2(ax, 0.0, 0.10) * bk * smooth((1.40 - y) / 0.25) * tight
        d -= 0.0045 * G2(y, 1.035, 0.065) * bk ** 1.5
        # The waist's sides: the obliques pinch in above the hip bones.
        d -= 0.0030 * G2(y, 1.07, 0.06) * ax ** 2 * tight
        return d

    def anat_leg(a, y, s, bare):
        """A leg's shape round its own axis (unit U7): where it leaves the buttock, the front of the thigh, the kneecap with
        a hollow either side, the calf's inner head fuller and lower than the outer, the ankle bones. Cloth shows less."""
        cs, sn = cos(a), sin(a); fr = max(0.0, sn); bk = max(0.0, -sn); inner = max(0.0, -cs * s); outer = max(0.0, cs * s)
        k = 1.0 if bare else 0.35
        d = (0.006 if kind == 'm' else 0.009) * G2(y, 0.835, 0.030) * bk ** 1.5 * (0.4 + 0.6 * outer + 0.3 * inner)
        d += 0.0030 * G2(y, 0.66, 0.08) * fr * (0.5 + 0.5 * outer) + 0.0020 * G2(y, 0.74, 0.07) * inner
        d += k * (0.0060 * G2(y, 0.492, 0.020) * fr ** 3 - 0.0022 * G2(y, 0.470, 0.020) * fr * (1 - fr) * 3.0 - 0.0015 * G2(y, 0.47, 0.03) * bk)
        d += (0.0050 if bare else 0.0015) * G2(y, 0.375 - 0.025 * inner, 0.050) * bk * (0.5 + 0.7 * inner)
        d -= (0.0025 if bare else 0.0) * G2(y, 0.24, 0.04) * bk   # the Achilles tendon narrows above the heel
        if bare: d += 0.0030 * G2(y, 0.090 + 0.008 * inner, 0.010) * (inner + outer) ** 2
        return d

    def glutes(a, y):
        """The seat's shape (unit U7): two buttocks, fuller on the woman, with the fold beneath them."""
        bk = max(0.0, -sin(a)); ax = abs(cos(a))
        g = G2(y, 0.880, 0.060) if y > 0.880 else G2(y, 0.880, 0.034)
        return (0.008 if kind == 'm' else 0.013) * g * bk ** 1.2 * G2(ax, 0.45, 0.32) - 0.0015 * g * bk ** 4

    TS = {}   # each top's (ease, flare, disp): where its surface is, for things sewn onto it

    def fl_at(y, hemin):
        # How much of a top's flare stands at height y: it hangs straight from the chest, and (unit V6) a tee's or shirt's
        # hem settles back onto the hips instead of standing out like a skirt's (`hemin` of the flare is left at the hem).
        return clamp((1.20 - y) / 0.25) * (1 - (1 - hemin) * smooth((0.985 - y) / 0.10))

    def tsec(y, ease, flare, hemin=1.0):
        rx, zf, zb, cz = at(T, y)
        e = ease * (1.0 if y < 1.40 else 0.55) + flare * fl_at(y, hemin)
        return S(y, rx + e, zf + e, zb + e, cz, n=2.3 if y < 1.42 else 2.0)

    def surf(mat, x, y, ease=None):
        """The point of top `mat`'s front at (x, y), folds and all, and its angle round the body."""
        e0, flare, disp, hemin = TS[mat]; sec = tsec(y, e0 if ease is None else ease, flare, hemin)
        a = acos(clamp(abs(x) / sec['rx']) ** (sec['n'] / 2)); a = a if x >= 0 else pi - a
        return ring_pt(sec, a, disp), a

    def torso(mat, ease, hem, keep=None, neck=0.008, hem_ring=None, flare=0.0, min_lod=2, opening=None, hemin=1.0):
        """A top's body: hem to neck, `ease` of air between cloth and skin. `opening(y)`: half the angle of an open front."""
        b = hem_ring or [v + (ease + flare * fl_at(hem, hemin) if i < 3 else 0) for i, v in enumerate(at(T, hem))]
        secs = [S(hem + 0.004, b[0] - 0.014, b[1] - 0.014, b[2] - 0.014, b[3], n=2.3, w=torso_w(hem), t=0.55)] if lod < 2 else []
        secs.append(S(hem, b[0], b[1], b[2], b[3], n=2.3, w=torso_w(hem), t=0.9))
        for y, rx, zf, zb, cz in T:
            if y < hem + 0.02: continue
            e = ease * (1.0 if y < 1.40 else 0.55)
            # Cloth hangs from the chest and shoulders rather than following the waist in.
            e += flare * fl_at(y, hemin)
            secs.append(S(y, rx + e, zf + e, zb + e, cz, n=2.3 if y < 1.42 else 2.0, w=torso_w(y)))
        ty = T[-1][0]
        secs.append(S(ty + 0.006, nk + neck, None, None, T[-1][4], w={'chest': 1.0}))
        secs.append(S(ty + 0.003, nk - 0.004, None, None, T[-1][4], w={'chest': 1.0}, t=0.55))
        def folds(a, sec):
            # Cloth is never smooth: slack gathers in diagonal creases round the waist, and drapes in soft vertical ones below the chest.
            y = sec['c'].y
            if lod or y < hem + 0.025: return 0.0
            low = smooth((1.17 - y) / 0.20)
            return ease * 0.0 + (0.0042 * sin(a * 6.0 + y * 36.0) + 0.0030 * sin(a * 11.0 - y * 9.0)) * low + 0.0016 * sin(a * 5.0 + y * 52.0) * smooth((1.40 - y) / 0.25)
        disp = lambda a, sec: folds(a, sec) + anat_top(a, sec['c'].y, ease + flare)
        TS[mat] = (ease, flare, disp, hemin)
        span = (lambda sec: (pi / 2 + opening(sec['c'].y), pi / 2 + 2 * pi - opening(sec['c'].y))) if opening else None
        # Its picture (seams, hem stitching, folds) runs round from the front; v from its own hem to the neck.
        M.tube(secs, 16, mat, keep=keep, min_lod=min_lod, disp=disp, seam=pi / 2, span=span, facing=0.007 if opening else 0.0,
               uv='ctop', uvf=lambda f, sec: (f, clamp((sec['c'].y - hem) / (1.48 - hem))))
        return disp

    def lapels(mat, ease, flare, opening, disp, y0=1.165, y1=1.445, wmax=0.052):
        """A jacket's lapels: folded back from the opening's edges onto the chest, wide at the top, gone at the button."""
        if lod > 1: return
        ny = 8 if lod == 0 else 3
        for sg in (1, -1):
            rows = []
            for j in range(ny + 1):
                y = lerp(y0, y1, j / ny)
                sec = tsec(y, ease, flare); cz = sec['c'].z
                g = opening(y); ae = pi / 2 - sg * g
                wd = wmax * smooth((y - y0) / 0.20) * (1 - 0.55 * smooth((y - 1.405) / 0.035))
                da = wd / max(sec['zf'], 0.05)
                row = []
                for c, (fa, lift, t) in enumerate(((0.0, 0.0022, 0.80), (0.35, 0.0050, 1.0), (1.0, 0.0050, 0.95), (1.0, 0.0008, 0.65))):
                    a = ae - sg * da * fa
                    p = ring_pt(sec, a, disp)
                    rd = Vector((p.x, 0.0, p.z - cz)); rd = rd.normalized() if rd.length > 1e-6 else Vector((0, 0, 1))
                    p = p + rd * lift
                    row.append((p, torso_w(y)(a, p), t))
                rows.append(row)
            M.grid(rows, mat, closed=False, orient=Vector((0, 1.30, -0.30)), min_lod=1)

    def collar(mat, out=0.030, high=0.030, gap=0.30, point=0.0):
        """A turned-down collar: up the neck, folded, lying on the shoulders, open at the throat by exactly `gap` each
        side (it was cut a whole face at a time); its fall runs down into `point`s at the front."""
        if lod > 1: return
        cz = -0.014
        secs = [S(1.462, nk + 0.004, None, None, cz, w={'chest': 1.0}, t=0.7), S(1.462 + high, nk + 0.007, None, None, cz - 0.003, w={'chest': 0.5, 'neck': 0.5}),
                S(1.464 + high, nk + 0.012, None, None, cz - 0.003, w={'chest': 0.5, 'neck': 0.5}),
                S(1.470, nk + out, nk + out + 0.008, nk + out - 0.004, cz, w={'chest': 1.0}), S(1.466, nk + out - 0.004, nk + out + 0.004, nk + out - 0.008, cz, w={'chest': 1.0}, t=0.6)]
        nc = 22 if lod == 0 else 12
        a0, a1 = pi / 2 + gap, pi / 2 + 2 * pi - gap
        rows = []
        for i, sec in enumerate(secs):
            row = []
            for k in range(nc + 1):
                a = lerp(a0, a1, k / nc)
                p = ring_pt(sec, a)
                if i >= 3 and point:
                    # Toward each end the fall reaches down the chest to a point.
                    t = smooth(1 - min(a - a0, a1 - a) / 0.45) ** 1.5
                    rd = Vector((p.x, 0.0, p.z - cz)).normalized()
                    p = p + Vector((0, -point * t, 0)) + rd * (0.012 * t)
                row.append((p, sec['w'], sec.get('t', 1.0)))
            rows.append(row)
        M.grid(rows, mat, closed=False, orient=Vector((0, 1.47, cz)), min_lod=1)

    def patch(mat, x0, x1, y0, y1, ease, lift=0.004, tint=0.86, nx=3, ny=3, cls=None, flap=0.0):
        """A pocket, a zip: a piece of the chest's surface lifted off it."""
        rows = []
        for j in range(ny + 1):
            y = lerp(y0, y1, j / ny); row = []
            for i in range(nx + 1):
                x = lerp(x0, x1, i / nx)
                edge = min(i, nx - i, j, ny - j) == 0
                tt = tint if isinstance(tint, tuple) else tint * (0.86 if edge else 1.0) * (0.8 if flap and abs(y - (y1 - flap)) < 0.012 else 1.0)
                lz = lift * 0.4 if edge else lift
                # On a top whose surface is known (folds, chest and all), sit on it; else on the plain chest.
                p = surf(mat, x, y)[0] + Vector((0, 0, lz)) if mat in TS else Vector((x, y, front(x, y, ease) + lz))
                row.append((p, torso_w(y)(0, p), tt))
            rows.append(row)
        M.grid(rows, mat, closed=False, cls=cls, orient=Vector((0, (y0 + y1) / 2, -1)), min_lod=0)

    # ── Tops ──
    # Unit V5: tops hang from the chest and shoulder blades instead of following the waist in (a tee was skin-tight
    # with ease 0; at walking distance that read as a painted body), and a jacket's skirt stands out over the hips.
    torso('tee', 0.004, 0.885, flare=0.013, hemin=0.25)
    torso('shirt', 0.006, 0.862, flare=0.016, hemin=0.45)
    collar('shirt', gap=0.26, point=0.030)
    for i in range(6):
        y = 0.90 + i * 0.098
        M.ball((0, y, surf('shirt', 0, y)[0].z + 0.001), (0.0055, 0.0055, 0.003), 'shirt', torso_w(y)(0, Vector((0, y, 0))), 6, 3, tint=(0.80, 0.78, 0.70), min_lod=0)
    patch('shirt', 0.045, 0.110, 1.235, 1.315, 0.007, 0.003, 0.97)
    torso('hoodie', 0.016, 0.868, flare=0.014, neck=0.016)
    # Its rib at the hem, the pouch on the belly and the hood lying on the back.
    M.tube([S(0.862, at(T, 0.885)[0] + 0.020, at(T, 0.885)[1] + 0.020, at(T, 0.885)[2] + 0.020, -0.008, n=2.3, w={'hips': 1.0}, t=0.8),
            S(0.900, at(T, 0.90)[0] + 0.034, at(T, 0.90)[1] + 0.034, at(T, 0.90)[2] + 0.034, -0.008, n=2.3, w={'hips': 1.0}, t=0.9)], 16, 'hoodie', min_lod=1)
    patch('hoodie', -0.105, 0.105, 0.925, 1.045, 0.031, 0.006, 0.88, nx=6, ny=2)
    # The hood, worn down (unit U7; it was a lump on the back): a rim of doubled cloth lying round the neck, higher and
    # fuller behind, and the hood itself hanging flat down the back to its point, a seam down its middle.
    def back_z(y, ease):
        rx, zf, zb, cz = at(T, y)
        return cz - zb - ease * (1.0 if y < 1.40 else 0.55) - 0.0055 * G2(y, 1.320, 0.055) * 0.5
    nr = 18 if lod == 0 else 10; rim = []
    for i in range(nr + 1):
        ph = 2 * pi * i / nr; bk = max(0.0, -sin(ph)) ** 1.3
        R = nk + 0.034 + 0.014 * bk
        c = Vector((R * cos(ph), 1.446 + 0.040 * bk - 0.006 * max(0.0, sin(ph)), -0.012 + R * sin(ph) * (1.0 + 0.25 * bk)))
        rd = Vector((cos(ph), 0.0, sin(ph)))
        r = 0.010 + 0.007 * bk
        rim.append(dict(c=c, rx=r, zf=r * 1.2, zb=r * 0.8, u=rd, v=Vector((0, 1, 0)), w={'chest': 1.0}, t=0.92))
    M.tube(rim, 8, 'hoodie', {'chest': 1.0}, lod_segs=5, min_lod=1, orient=Vector((0, 1.47, -0.012)))
    hood = [(1.272, 0.0, 0.0, 0.0), (1.285, 0.034, 0.006, 0.010), (1.305, 0.068, 0.008, 0.016), (1.345, 0.098, 0.009, 0.022),
            (1.395, 0.112, 0.010, 0.027), (1.440, 0.110, 0.011, 0.030), (1.475, 0.092, 0.012, 0.028), (1.492, 0.0, 0.0, 0.0)]
    M.tube([S(y, rx, zf, zb, back_z(min(y, 1.46), 0.016) - zf - 0.002, w={'chest': 1.0}, t=0.9 if y < 1.30 else 1.0) for y, rx, zf, zb in hood],
           10, 'hoodie', {'chest': 1.0}, lod_segs=6, disp=lambda a, sec: 0.0025 * G2(a, -pi / 2, 0.10) if lod == 0 else 0.0)
    # The drawstrings, out of the rim's front and down the chest, each with its tip.
    for sg in (1, -1):
        secs = []
        for j in range(6):
            y = lerp(1.446, 1.305 + 0.012 * (sg > 0), j / 5)
            x = sg * (0.026 + 0.004 * j / 5)
            r = 0.0026 if j < 5 else 0.0032
            secs.append(S(y, r, None, None, surf('hoodie', x, y)[0].z + 0.004, x, w=torso_w(y)(0, Vector((x, y, 0))), t=1.0 if j < 4 else 0.75))
        secs.append(S(secs[-1]['c'].y - 0.004, 0, 0, 0, secs[-1]['c'].z, secs[-1]['c'].x, w=secs[-1]['w']))
        M.tube(secs, 4, 'hoodie', min_lod=0)
    jopen = lambda y: 0.17 + 0.36 * smooth((y - 1.16) / 0.30)
    jdisp = torso('jacket', 0.018, 0.842, flare=0.027, neck=0.018, opening=jopen)
    lapels('jacket', 0.018, 0.027, jopen, jdisp)
    collar('jacket', 0.040, 0.034, jopen(1.462) - 0.02, point=0.018)
    # Flapped pockets at the hips.
    for sg in (1, -1):
        patch('jacket', sg * 0.058, sg * 0.132, 0.905, 0.950, 0.018 + 0.027, 0.0035, 0.92, nx=3, ny=2, flap=0.022)
    # Coveralls: one piece, so the body runs into the trousers' seat; belt, zip and two flapped chest pockets.
    pr = at(P, 0.955)
    torso('coverall', 0.011, 0.955, hem_ring=[pr[0] + 0.006, pr[1] + 0.006, pr[2] + 0.006, pr[3]], flare=0.006)
    collar('coverall', 0.034, 0.028, 0.36)
    patch('coverall', -0.0065, 0.0065, 0.97, 1.452, 0.012, 0.0035, (0.16, 0.155, 0.14), nx=1, ny=10, cls=PLASTIC + FIXED)
    for sg in (1, -1):
        patch('coverall', sg * 0.050, sg * 0.122, 1.225, 1.318, 0.012, 0.0045, 1.0, flap=0.026)
    by = at(T, 1.0)
    M.tube([S(0.984, by[0] + 0.010, by[1] + 0.010, by[2] + 0.010, by[3], n=2.3, w=torso_w(1.0), t=0.7), S(0.986, by[0] + 0.019, by[1] + 0.019, by[2] + 0.019, by[3], n=2.3, w=torso_w(1.0)),
            S(1.022, by[0] + 0.019, by[1] + 0.019, by[2] + 0.019, by[3], n=2.3, w=torso_w(1.0)), S(1.024, by[0] + 0.010, by[1] + 0.010, by[2] + 0.010, by[3], n=2.3, w=torso_w(1.0), t=0.7)],
           16, 'belt', min_lod=1)
    M.ball((0, 1.004, by[3] + by[1] + 0.020), (0.024, 0.019, 0.006), 'belt', torso_w(1.0)(0, Vector((0, 1, 0))), 6, 4, tint=(0.50, 0.47, 0.38), min_lod=0)
    # Dress: fitted to the waist, then a skirt to the knee.
    torso('dress', 0.003, 0.99, neck=0.022)

    def skirt(mat, top, hem, wide, min_lod=2):
        """Hangs from the hips; each side follows its own thigh so a stride does not come through it."""
        def w(y):
            def f(a, p):
                t = clamp((0.93 - y) / 0.25) * 0.85 * smooth(abs(p.x) / 0.03)
                return {'hips': 1 - t, 'thigh_l' if p.x > 0 else 'thigh_r': t} if t > 0.02 else {'hips': 1.0}
            return f
        t0 = at(P, top)
        secs = [S(top + 0.003, t0[0] - 0.006, t0[1] - 0.006, t0[2] - 0.006, t0[3], n=2.3, w=w(top), t=0.6), S(top, t0[0] + 0.005, t0[1] + 0.005, t0[2] + 0.005, t0[3], n=2.3, w=w(top))]
        hp = at(P, 0.90)
        secs.append(S(0.90, hp[0] + 0.010, hp[1] + 0.012, hp[2] + 0.010, hp[3], n=2.2, w=w(0.90)))
        n = 5
        for i in range(1, n + 1):
            q = i / n; y = lerp(0.90, hem, q)
            secs.append(S(y, hp[0] + 0.010 + wide * q, hp[1] + 0.012 + wide * 0.6 * q, hp[2] + 0.010 + wide * 0.7 * q, hp[3] * (1 - q), n=2.1, w=w(y), t=1.0 if i < n else 0.9))
        secs.append(S(hem + 0.004, hp[0] + wide - 0.02, hp[1] + wide * 0.6 - 0.02, hp[2] + wide * 0.7 - 0.02, 0, n=2.1, w=w(hem), t=0.45))
        # Unit V5: cloth hanging off the hips falls in soft flutes that deepen toward the hem (a smooth cone read as a
        # lampshade at walking distance), a little uneven so no two look stamped.
        def flute(a, sec):
            if lod > 1: return 0.0
            q = clamp((0.90 - sec['c'].y) / (0.90 - hem)) ** 1.4
            return q * fl * (0.75 * sin(a * 6.0 + 0.6) + 0.25 * sin(a * 11.0 + 2.1)) + q * fl * 0.5
        M.tube(secs, 20, mat, min_lod=min_lod, disp=lambda a, sec: glutes(a, sec['c'].y) * 0.8 + flute(a, sec))
    fl = 0.0075
    skirt('dress', 1.00, 0.50, 0.050)
    fl = 0.0050
    skirt('skirt', 1.005, 0.58, 0.028)

    # ── Seats ──
    def crotch(a, y):
        """Unit V6: between the legs the seat's front draws back and in shadow, the way cloth runs into the crotch seam;
        it was a smooth pale panel bridging the thighs (the 'beige patch' on pale trousers at walking distance)."""
        fr = max(0.0, sin(a)); mid = G2(cos(a), 0.0, 0.40)
        return -0.050 * fr ** 1.5 * mid * smooth((0.865 - y) / 0.065)
    def seat_tint(p):
        mid = G2(p.x, 0.0, 0.045); low = smooth((0.885 - p.y) / 0.075)
        return 1.0 - 0.40 * mid * low * (0.5 + 0.5 * smooth(p.z / 0.03))
    def seat(mat, ease=0.0):
        secs = [S(0.775, 0, 0, 0, P[0][4])] + [S(y, rx + ease, zf + ease, zb + ease, cz, n=2.3) for y, rx, zf, zb, cz in P] + [S(P[-1][0] + 0.005, 0, 0, 0, 0)]
        M.tube(secs, 16, mat, {'hips': 1.0}, disp=lambda a, sec: glutes(a, sec['c'].y) + crotch(a, sec['c'].y), tint=seat_tint)
    seat('trousers'); seat('jeans', -0.002); seat('shorts', 0.002)

    # Neck.
    secs = [S(1.44, nk + 0.004, nk + 0.002, nk + 0.010, -0.016, w={'chest': 1.0}), S(1.47, nk, nk - 0.002, nk + 0.006, -0.018, w={'chest': 0.5, 'neck': 0.5}),
            S(1.50, nk - 0.002, nk - 0.008, nk + 0.002, -0.021, w={'neck': 1.0}), S(1.535, nk - 0.002, nk - 0.010, nk + 0.004, -0.021, w={'neck': 0.5, 'head': 0.5}),
            S(1.580, nk, nk - 0.004, nk + 0.010, -0.018, w={'head': 1.0})]
    M.tube(secs, 10, 'head')
    # The collar bones and the hollow of the throat, for open necks.
    M.tube([S(1.36, 0.10, 0.085, 0.06, 0.0, w={'chest': 1.0}), S(1.40, 0.105, 0.078, 0.07, -0.004, w={'chest': 1.0}), S(1.44, 0.085, 0.060, 0.07, -0.010, w={'chest': 1.0}),
            S(1.462, nk + 0.012, nk + 0.008, nk + 0.014, -0.014, w={'chest': 1.0})], 10, 'head', min_lod=1)

    # ── Hair ── A shell over the skull whose edge dives under the skin at the hairline.
    def shell(mat, off, line, top=1.0, hang=None, lo=1.56, rise=1.0, bump=None, until=None, tint=streak, segs=20, min_lod=2, fuzz=0.0, layer=False):
        """`fuzz` (near level only): a second, looser shell this far outside the first, a little lower at the hairline,
        whose texture is locks of hair with gaps between them (alpha-tested): the outline breaks up into strands
        and the hairline goes soft instead of ending in a cut edge. `layer` marks that second shell."""
        if fuzz and lod == 0:
            # Its edge starts a little above the hairline and tucks under the solid shell, so no step shows on the forehead.
            shell(mat, off + fuzz, lambda a: line(a) + 0.010, top, hang, lo, rise, bump, until, tint, max(14, segs * 4 // 5), 0, layer=True)
        crown0 = HEAD[-1][0]
        # The fuzz layer's picture is locks of hair; the shell's own is solid hair that thins into separate hairs over its
        # last centimetre above the hairline, so the line is soft, not the staircase the faces cut. (Hats: no picture.)
        # The locks' v counts from the layer's own lower edge (unit U7: it counted from the ear, so the edge over the
        # forehead was cut mid-lock and showed as a row of ticks); their picture thins them out over the first part.
        uvf = (lambda f, sec: (f, clamp((sec['hy'] - line(-pi / 2 + 2 * pi * f) + 0.004) / (crown0 + 0.01 - lo)))) if layer else \
              (lambda f, sec: (f, clamp((sec['hy'] - line(-pi / 2 + 2 * pi * f)) / 0.009)) if sec['hy'] < 5 and not (hang and (sec['hy'] < hang + 0.012 or sin(-pi / 2 + 2 * pi * f) < 0.45)) else (f, 1.0)) \
              if mat.startswith('hair') else None
        # (Where hair hangs clear of the head there is no skin behind its edge, so it does not thin out there: the band
        # showed the street through it as a pale stripe down the side of long hair.)
        ramp = max(0.022, off * 1.1)
        if lod == 0 and mat != 'cap': segs = segs * 3 // 2 // 2 * 2
        n_eff = near_segs(segs) if lod == 0 else max(10, segs * 3 // 4) if lod == 1 else 6
        def has(yu, a):
            # Up close the faces are dropped well below the hairline (the shell is buried there by disp), so the edge you see is
            # where the shell crosses the skin, a smooth curve, not the outline of the grid.
            return yu > line(a) - (-0.004 if layer else 0.016 if lod == 0 and mat != 'cap' else 0.004) and (until is None or yu < until(a))
        def d(a, sec):
            # A vertex on the rim (any face round it missing) sits just under the skin, so no shell ever shows its inside.
            da = pi / n_eff
            if not all(has((sec['hy'] + yn) / 2, a + sa * da) for yn in (sec['yp'], sec['yn']) for sa in (-1, 1)): return -0.003
            o = off * (bump(a, sec['hy']) if bump else 1.0) * sec['hz']
            # Squared above the line: hair lies flat on the skin at the hairline and only then rises to its volume, so the
            # thinning band at the line has skin right under it, not a lit gap.
            # (Unit U7: every cut dives under the skin below its line, thick ones too: their faces' edge, cut face by face,
            # showed as a staircase where the shell stayed within 2 mm of the skin.)
            q = clamp((sec['hy'] - line(a)) / ramp, -0.5, 1.0)
            return o * (q * q if q > 0 else q)
        secs = []; crown = HEAD[-1][0]
        hs = [h for h in HEAD if h[0] >= lo]
        if lod == 0 and mat != 'cap':
            # Up close the hairline is cut face by face, so give the shell twice the rings: the steps along it halve.
            # Unit U7: four times over the forehead's height, where a hairline runs nearly level and a ring 13 mm from the
            # next drew it as a straight cut.
            hs = [q for a, b in zip(hs, hs[1:]) for n in ((DENSE,) if 1.69 <= a[0] < 1.78 and mat.startswith('hair') else (2,)) for q in
                  [tuple(lerp(a[i], b[i], t / n) for i in range(5)) for t in range(n)]] + hs[-1:]
        for i, h in enumerate(hs):
            y, rx, zf, zb, cz = head_at(hy(max(h[0], hang) if hang else h[0]), hk)
            yy = hy(h[0]); yy = hy(lo) + (yy - hy(lo)) * rise
            # Over the crown the hair's depth is upward, not outward.
            t = clamp((h[0] - 1.67) / (crown - 1.67))
            # The lift over the crown is applied in lift() below, faded in from the hairline like the depth: lifted as a
            # whole ring (as it was) the front of a big cut stood off the forehead (the afro's floating front edge).
            secs.append(S(yy, rx, zf, zb, cz, hy=h[0], hz=1 - 0.4 * t * t, n=2.15, lift=off * t ** 1.5 * top,
                          yp=hs[i - 1][0] if i else h[0] - 0.03, yn=hs[i + 1][0] if i + 1 < len(hs) else crown + 0.01))
        secs.append(S(secs[-1]['c'].y + 0.004 * hk + 0.12 * off, 0, 0, 0, secs[-1]['c'].z, hy=9.0, hz=1.0, lift=off * top))
        L0 = line(pi / 2) - 0.006   # measured from one level all round, so the crown rises evenly, not in lobes
        def lift(p, a, sec):
            q = clamp((min(sec['hy'], crown) - L0) / (ramp * 0.6))
            return p + Vector((0, sec['lift'] * q * q, 0))
        def keep(y, a):
            # The ring pair this face lies between, by height.
            for s0, s1 in zip(secs, secs[1:]):
                if min(s0['c'].y, s1['c'].y) - 1e-6 <= y <= max(s0['c'].y, s1['c'].y) + 1e-6:
                    return has((s0['hy'] + min(s1['hy'], crown + 0.01)) / 2, a)
            return True
        M.tube(secs, segs, mat, HW, keep=keep, disp=d, lod_segs=10, tint=tint, min_lod=min_lod, uv=('hair' if layer else 'hairline') if uvf else None, uvf=uvf, post=lift)
    # No hairline is a straight line: it recedes at the temples, dips a little in the middle, and wanders.
    nat = lambda a: (0.007 * (G2(a, pi / 2 - 0.42, 0.17) + G2(a, pi / 2 + 0.42, 0.17)) - 0.003 * G2(a, pi / 2, 0.12)
                     + 0.0015 * sin(a * 23.0) + 0.001 * sin(a * 41.0 + 1.0)) * smooth(sin(a) / 0.5)
    crop = lambda a: (lerp(1.662, 1.738, smooth(sin(a) / 0.85)) if sin(a) > 0 else lerp(1.662, 1.598, smooth(-sin(a) / 0.8))) + nat(a)
    # Long hair's line (unit U7; it was flat across the whole forehead): a small widow's peak, rounded temples, then
    # down in front of the ears.
    # Unit V5: no widow's peak (with the dip in nat() it cut a notch either side of the middle, a hard V at play distance):
    # one soft arc, a little higher toward rounded temples.
    bob_front = lambda a: 1.728 + 0.0045 * (G2(a, pi / 2 - 0.62, 0.30) + G2(a, pi / 2 + 0.62, 0.30))
    # Down the sides it drops within a column or two: a long line across the grid showed as a staircase at the temple,
    # a drop that steep is the curtain's front edge, cut clean along a column.
    bob = lambda a: lerp(1.555, bob_front(a), smooth((sin(a) - 0.30) / 0.22)) + 0.3 * (nat(a) + 0.003 * G2(a, pi / 2, 0.12))
    clump = lambda a, y: 1.0 + 0.16 * sin(a * 13.0 + y * 55.0) * sin(a * 5.0 - y * 31.0)
    for hm in ('hair_crop', 'hair_tail', 'hair_bun'): shell(hm, 0.013, crop, lo=1.59, bump=clump, fuzz=0.0025)
    # Side part: more of it, swept across from the left of the crown and falling toward the right brow.
    shell('hair_part', 0.022, lambda a: crop(a) - 0.014 * G2(a, 1.05, 0.5), lo=1.59, bump=lambda a, y: (0.75 + 0.55 * smooth((cos(a - 2.2) + 0.2) / 1.2)) * clump(a, y), fuzz=0.003)
    shell('hair_long', 0.020, bob, hang=1.64, bump=clump, fuzz=0.003)
    # ...and the rest of it down the back to the shoulder blades.
    M.tube([S(1.60, 0.078, 0.020, 0.050, -0.052, w=HW), S(1.54, 0.088, 0.026, 0.050, -0.062, w=HW), S(1.47, 0.094, 0.030, 0.044, -0.082, w={'head': 0.5, 'chest': 0.5}),
            S(1.40, 0.090, 0.026, 0.036, -0.098, w={'chest': 1.0}), S(1.345, 0.070, 0.016, 0.022, -0.104, w={'chest': 1.0}), S(1.33, 0, 0, 0, -0.104, w={'chest': 1.0})],
           10, 'hair_long', tint=streak, lod_segs=6, uv='hairend', uvf=lambda f, sec: (f, sec['sv']))
    # Unit V5: clumps. Long hair was a shell and a curtain with a straight cut along the bottom, which at walking distance
    # read as a helmet with flaps. Cards of locks (the hair ends' picture: solid at the root, locks of uneven length at
    # the tip, alpha-tested) lie over the sides and back from the crown's shoulder down past the shell's edge, each
    # narrower toward its tip, a little further out the lower it hangs (hair falls away from the neck onto the
    # shoulders), lengths uneven, so the outline and the bottom edge break into clumps.
    def long_cards():
        hang, off = 1.64, 0.020
        back = [(1.60, 0.078, 0.020, 0.050, -0.052), (1.54, 0.088, 0.026, 0.050, -0.062), (1.47, 0.094, 0.030, 0.044, -0.082),
                (1.40, 0.090, 0.026, 0.036, -0.098), (1.345, 0.070, 0.016, 0.022, -0.104)]
        def surf_pt(a, y):
            hy0, rx, zf, zb, cz = head_at(hy(max(y, hang)), hk)
            p = ring_pt(S(hy(y), rx, zf, zb, cz, n=2.15), a, lambda a_, s_: off * 0.9)
            if y < 1.60 and sin(a) < 0.2:
                # Down the back the hair lies on the hanging part (the tube above): take whichever is further out.
                r = at(back, max(y, 1.345)); q = ring_pt(S(hy(y), r[0], r[1], r[2], r[3]), a, lambda a_, s_: 0.002)
                c = Vector((0, hy(y), -0.03))
                if (q - c).length > (p - c).length: p = q
            return p
        n = 26 if lod == 0 else 11
        R = 6 if lod == 0 else 3
        for k in range(n):
            a0 = -pi / 2 + (k / (n - 1) - 0.5) * 2 * 1.92 + 0.035 * sin(k * 7.3)
            side = abs(cos(a0))
            # Ends: just below the jaw at the front of the sides, between the shoulder blades behind; never all one length.
            y1 = lerp(1.335, 1.515, side ** 1.5) + 0.020 * sin(k * 3.7 + 1.1) + 0.012 * sin(k * 8.9)
            y0 = lerp(1.735, 1.700, side) - 0.012 * (k % 2)
            w0 = (0.036 if lod == 0 else 0.050) * (1.0 + 0.15 * sin(k * 5.1))
            vb = 0.5 * (k % 2)
            rows = []
            for j in range(R + 1):
                t = j / R; y = lerp(y0, y1, t)
                c = surf_pt(a0, y)
                # Outward from the head's axis, flattened onto the horizontal.
                o = Vector((c.x, 0, c.z + 0.03)); o = o.normalized() if o.length > 1e-6 else Vector((0, 0, -1))
                tan = Vector((-o.z, 0, o.x))
                c = c + o * (0.002 + 0.002 * (k % 2) + 0.008 * smooth((1.60 - y) / 0.22) * (0.4 + 0.6 * side) + 0.002 * t)
                wd = w0 * (1.0 - 0.45 * t ** 1.3)
                wt = {'head': 1.0} if y > 1.50 else {'head': 0.5, 'chest': 0.5} if y > 1.43 else {'chest': 1.0}
                cols = 2 if lod == 0 else 1
                row = []
                for i in range(cols + 1):
                    f = i / cols
                    # The middle of a clump stands a little proud of its edges, so it reads as a bundle, not a ribbon.
                    pr = (0.003 if lod == 0 else 0.0) * (1 - abs(f - 0.5) * 2)
                    row.append((c + tan * (wd * (f - 0.5)) + o * pr, wt, streak(c), (t, vb + 0.5 * f)))
                rows.append(row)
            M.grid(rows, 'hair_long', closed=False, uv='clump', orient=Vector((0, (y0 + y1) / 2, -0.03)), min_lod=1)
    long_cards()

    # Unit V6: more clump cards, where V5 left a smooth shell. One card: a strip along `pts`, facing out along `outs`,
    # narrowing toward its tip, the locks' picture root (u 0) to tip (u 1).
    def card(mat, pts, outs, w0, vb, wt=None, cols=2, tw=0.45, prf=0.003):
        R = len(pts) - 1; rows = []
        for j, (c, o) in enumerate(zip(pts, outs)):
            t = j / R
            al = (pts[min(j + 1, R)] - pts[max(j - 1, 0)]).normalized()
            tan = o.cross(al); tan = tan.normalized() if tan.length > 1e-6 else Vector((1, 0, 0))
            wd = w0 * (1.0 - tw * t ** 1.3)
            ww = wt(c) if wt else HW
            row = []
            nc = cols if lod == 0 else 1
            for i in range(nc + 1):
                f = i / nc
                pr = (prf if lod == 0 else 0.0) * (1 - abs(f - 0.5) * 2)
                row.append((c + tan * (wd * (f - 0.5)) + o * pr, ww, streak(c), (t, vb + 0.5 * f)))
            rows.append(row)
        mid = pts[len(pts) // 2]
        M.grid(rows, mat, closed=False, uv='clump', orient=mid - outs[len(pts) // 2] * 0.05, min_lod=1)

    HC = Vector((0, hy(1.655), -0.005))
    def on_skull(a, y, off):
        """A point `off` out from the skull at angle a round it and height y (head frame, before scaling), and which way is out."""
        _, rx, zf, zb, cz = head_at(hy(y), hk)
        q = ring_pt(S(hy(y), rx, zf, zb, cz, n=2.15), a)
        o = (q - HC); o = o.normalized() if o.length > 1e-6 else Vector((0, 1, 0))
        return q + o * off, o

    def crown_cards():
        # Long hair's crown (and the bob, which is long hair in the game): locks from the whorl down over the top of the
        # head, each arching a little off the shell, so the top is not one smooth cap.
        n = 16 if lod == 0 else 7
        R = 4 if lod == 0 else 2
        for k in range(n):
            a = -pi / 2 + 2 * pi * k / n + 0.08 * sin(k * 5.3)
            fr = max(0.0, sin(a))
            y0 = 1.772 - 0.004 * (k % 2)
            y1 = lerp(1.700, 1.742, fr) + 0.006 * sin(k * 2.7)
            pts, outs = [], []
            for j in range(R + 1):
                t = j / R; y = lerp(y0, y1, t)
                c, o = on_skull(a, y, 0.021 + 0.0045 * sin(pi * t) + 0.0015 * (k % 3))
                pts.append(c); outs.append(o)
            card('hair_long', pts, outs, (0.040 if lod == 0 else 0.060) * (1 + 0.12 * sin(k * 4.1)), 0.5 * (k % 2), tw=0.35)
    crown_cards()
    shell('hair_curls', 0.030, lambda a: crop(a) - 0.008, lo=1.59, bump=lambda a, y: 1.0 + 0.32 * sin(a * 9.0) * sin(y * 150.0), segs=24, fuzz=0.005)
    # Unit V6: curls as clumps that stand out of the shell and fall a little, so the outline is tufts, not a smooth helmet.
    def curl_cards():
        n = 40 if lod == 0 else 16
        for k in range(n):
            a = -pi / 2 + k * 2.39996 + 0.2 * sin(k)
            lo_ = crop(a) - 0.002
            y = lerp(lo_ + 0.006, 1.768, ((k + 0.5) / n) ** 0.8)
            if sin(a) > 0.35 and y < lo_ + 0.018: y = lo_ + 0.018
            c0, o = on_skull(a, min(y, 1.766), 0.024)
            down = Vector((0, -1, 0)); down = (down - o * down.dot(o)); down = down.normalized() if down.length > 1e-4 else Vector((0, 0, -1))
            d = (o * 0.75 + down * 0.65).normalized()
            L = 0.034 * (1 + 0.2 * sin(k * 3.3))
            R = 2
            pts = [c0 + d * (L * j / R) + down * (0.004 * (j / R) ** 2) for j in range(R + 1)]
            card('hair_curls', pts, [o] * (R + 1), 0.026 * (1 + 0.15 * sin(k * 2.1)), 0.5 * (k % 2), tw=0.5, prf=0.002)
    curl_cards()
    shell('hair_afro', 0.062, lambda a: crop(a) - 0.004, lo=1.59, top=1.0, bump=lambda a, y: (1.0 + 0.10 * sin(a * 7.0 + y * 90.0)) * (0.55 + 0.45 * smooth((y - 1.60) / 0.07)), segs=24, fuzz=0.006)
    # Balding: what is left round the sides and back.
    shell('hair_bald', 0.008, crop, lo=1.59, until=lambda a: 1.712 if sin(a) < 0.25 else 1.60, fuzz=0.002)
    # Pony tail and bun.
    # Unit V6: the tail's core a little slimmer, with clumps of locks round it from the band down, longer than the core
    # and uneven, so it ends in a brush of strands instead of a rounded point.
    tail = [(1.745, 0.0, -0.085), (1.725, 0.021, -0.108), (1.66, 0.026, -0.128), (1.58, 0.022, -0.135), (1.50, 0.014, -0.128), (1.45, 0.0, -0.122)]
    M.tube([S(hy(y), r, None, None, z) if r else S(hy(y), 0, 0, 0, z) for y, r, z in tail], 8, 'hair_tail', HW, lod_segs=5, tint=streak,
           uv='hairend', uvf=lambda f, sec: (f, sec['sv']))
    def tail_cards():
        n = 8 if lod == 0 else 4
        R = 5 if lod == 0 else 2
        ry = [(q[0], q[1]) for q in tail[::-1]]; rz = [(q[0], q[2]) for q in tail[::-1]]
        for k in range(n):
            ph = 2 * pi * k / n + 0.3 * sin(k * 2.3)
            o = Vector((cos(ph), 0, sin(ph)))
            y0 = 1.712 - 0.01 * (k % 2); y1 = 1.415 + 0.025 * sin(k * 3.1) + 0.012 * (k % 3)
            pts, outs = [], []
            for j in range(R + 1):
                t = j / R; y = lerp(y0, y1, t)
                r = at(ry, max(y, 1.45))[0]
                z = at(rz, max(min(y, 1.745), 1.45))[0]
                spread = 0.85 * r + 0.004 + 0.016 * smooth((1.52 - y) / 0.10)
                pts.append(Vector((0, hy(y), z)) + o * spread); outs.append(o)
            card('hair_tail', pts, outs, 0.030 * (1 + 0.15 * sin(k * 1.7)), 0.5 * (k % 2), tw=0.55, prf=0.002)
    tail_cards()
    M.ball((0, hy(1.755), -0.088), (0.042, 0.04, 0.042), 'hair_bun', HW, 8, 5, min_lod=1)
    # ── Hats ── Cap: a taller shell over the hair, and a brim for each way round it can be worn.
    # Hats sit 4 mm further out than they did: the hair's fuzz layer (unit U6) must stay under them.
    shell('cap', 0.025, lambda a: 1.688, lo=1.65, rise=1.04, tint=1.0)
    for mat, sg in (('peak_f', 1), ('peak_b', -1)):
        z0 = face_z(0, hy(1.70), hk) if sg > 0 else -(head_at(hy(1.70), hk)[3] - head_at(hy(1.70), hk)[4])
        zs = [(-0.03, 0.082, 0.0), (0.03, 0.076, -0.007), (0.075, 0.060, -0.017), (0.098, 0.034, -0.023)]
        secs = [Z(z0 + sg * dz, rx * hk, 0.004, 0.004, hy(1.702) + dy) for dz, rx, dy in zs] + [Z(z0 + sg * 0.106, 0, 0, 0, hy(1.702) - 0.026)]
        M.tube([Z(z0 - sg * 0.035, 0, 0, 0, hy(1.702))] + secs, 8, mat, HW, lod_segs=6)
    # Beanie: pulled down over the ears at the back, with its cuff turned up.
    bline = lambda a: lerp(1.640, 1.690, smooth((sin(a) + 0.2) / 1.0))
    shell('beanie', 0.021, bline, lo=1.59, rise=1.03, tint=lambda p: 0.86 + 0.14 * sin(atan2(p.x, p.z) * 30.0) ** 2)
    shell('beanie', 0.028, bline, lo=1.59, rise=1.0, until=lambda a: bline(a) + 0.040, tint=0.9, min_lod=1)
    # Brimmed hat: a crown and a brim all the way round.
    shell('brimhat', 0.024, lambda a: 1.690, lo=1.65, rise=1.12, top=0.5, tint=1.0)
    _, rx, zf, zb, cz = head_at(hy(1.695), hk)
    M.tube([S(hy(1.700), rx + 0.020, zf + 0.020, zb + 0.020, cz), S(hy(1.692), rx + 0.078, zf + 0.085, zb + 0.075, cz), S(hy(1.687), rx + 0.078, zf + 0.085, zb + 0.075, cz, t=0.8),
            S(hy(1.692), rx + 0.010, zf + 0.010, zb + 0.010, cz, t=0.6)], 16, 'brimhat', HW, lod_segs=8)
    # A band round the crown, in its own colour.
    M.tube([S(hy(1.702), rx + 0.0265, zf + 0.0265, zb + 0.0265, cz), S(hy(1.720), rx + 0.0262, zf + 0.0262, zb + 0.0262, cz)], 16, 'brimhat', HW, tint=(0.03, 0.025, 0.02), cls=CLOTH + FIXED, min_lod=0)

    # ── Backpack ──
    M.tube([S(1.075, 0, 0, 0, -0.165), S(1.085, 0.095, 0.040, 0.045, -0.165, n=3.5), S(1.12, 0.125, 0.052, 0.062, -0.165, n=3.5), S(1.33, 0.120, 0.050, 0.060, -0.162, n=3.5),
            S(1.40, 0.098, 0.044, 0.046, -0.152, n=3.0), S(1.415, 0, 0, 0, -0.150)], 10, 'bag', {'chest': 1.0}, lod_segs=6)
    M.tube([S(1.11, 0.090, 0.012, 0.010, -0.222, n=3.5, t=0.8), S(1.21, 0.090, 0.016, 0.010, -0.224, n=3.5, t=0.8), S(1.215, 0, 0, 0, -0.224)], 8, 'bag', {'chest': 1.0}, min_lod=0)
    for sg in (1, -1):
        secs = []
        for i in range(13):
            th = 2 * pi * i / 12
            c = Vector((sg * 0.108, 1.303 + 0.158 * sin(th), -0.012 + 0.140 * cos(th)))
            rad = Vector((0, sin(th), cos(th)))
            secs.append(dict(c=c, rx=0.017, zf=0.004, zb=0.004, u=Vector((1, 0, 0)), v=rad, n=3.0, w={'chest': 1.0}, t=0.85))
        M.tube(secs, 4, 'bag', {'chest': 1.0}, min_lod=1, lod_segs=4, orient=Vector((sg * 0.108, 1.303, -0.012)))

    # ── Unit V6: a winter scarf and a cross-body bag (shown from the look's seed: see character.ts) ──
    # The scarf: a thick band wound round the neck over any collar, fuller behind, its two ends hanging down the chest.
    nr = 18 if lod == 0 else 10 if lod == 1 else 7; ring = []
    for i in range(nr + 1):
        ph = 2 * pi * i / nr; bk = max(0.0, -sin(ph)) ** 1.2; fr = max(0.0, sin(ph))
        R = nk + 0.033 + 0.006 * bk
        c = Vector((R * cos(ph), 1.452 + 0.022 * bk - 0.004 * fr, -0.012 + R * sin(ph) * (1.0 + 0.18 * bk)))
        rd = Vector((cos(ph), 0.0, sin(ph)))
        ring.append(dict(c=c, rx=0.017 + 0.003 * bk, zf=0.026, zb=0.021, u=rd, v=Vector((0, 1, 0)), w={'chest': 1.0}, t=0.95 if i % 2 else 1.0))
    M.tube(ring, 8, 'scarf', {'chest': 1.0}, lod_segs=5, orient=Vector((0, 1.46, -0.012)))
    for x0, y1, wd in ((0.030, 1.215, 0.032), (0.062, 1.285, 0.030)):
        secs = []
        ny = 6 if lod == 0 else 3
        for j in range(ny + 1):
            y = lerp(1.430, y1, j / ny); x = x0 + 0.010 * j / ny
            secs.append(S(y, wd * (1 - 0.06 * j / ny), 0.006, 0.006, front(x, y, 0.024) + 0.002, x, n=3.0, w=torso_w(y)(0, Vector((x, y, 0))), t=0.92 if j == ny else 1.0))
        secs.insert(0, S(1.438, 0, 0, 0, secs[0]['c'].z, x0, w=secs[0]['w']))
        secs.append(S(y1 - 0.003, 0, 0, 0, secs[-1]['c'].z, secs[-1]['c'].x, w=secs[-1]['w']))
        M.tube(secs, 6, 'scarf', min_lod=1, lod_segs=4)
    # The cross-body bag: a soft flat bag riding behind the right hip, its strap from it round the right side, up across
    # the chest to the left shoulder and down the back to the bag again: the diagonal that says "bag" from across a street.
    bz, by_, bx = -0.155, 0.955, -0.078
    M.tube([S(by_ - 0.088, 0, 0, 0, bz, bx), S(by_ - 0.085, 0.092, 0.024, 0.026, bz, bx, n=3.4, t=0.85), S(by_ - 0.07, 0.100, 0.028, 0.030, bz, bx, n=3.6),
            S(by_ + 0.06, 0.098, 0.027, 0.029, bz, bx, n=3.6), S(by_ + 0.083, 0.090, 0.020, 0.022, bz, bx, n=3.4, t=0.85), S(by_ + 0.086, 0, 0, 0, bz, bx)],
           10, 'sbag', {'hips': 1.0}, lod_segs=6)
    def strap_pt(a, y, e=0.011):
        rx, zf, zb, cz = at(T, y)
        q = ring_pt(S(y, rx + e, zf + e, zb + e, cz, n=2.3), a, lambda a_, s_: anat_top(a_, y, 0.004))
        c = Vector((0, y - 0.30 * smooth((y - 1.40) / 0.06), cz))
        n_ = q - c; n_ = n_.normalized() if n_.length > 1e-6 else Vector((0, 1, 0))
        return q, n_
    path = [(-2.72, 1.040), (-2.95, 1.052), (2.95, 1.070), (2.62, 1.110), (2.30, 1.170), (1.98, 1.235), (1.66, 1.300), (1.30, 1.360),
            (0.92, 1.410), (0.50, 1.442), (0.05, 1.455), (-0.42, 1.442), (-0.80, 1.400), (-1.10, 1.330), (-1.32, 1.240), (-1.48, 1.150), (-1.58, 1.060)]
    if lod > 0: path = path[::2]
    pts = [strap_pt(a, y) for a, y in path]
    secs = []
    for i, (q, n_) in enumerate(pts):
        al = (pts[min(i + 1, len(pts) - 1)][0] - pts[max(i - 1, 0)][0]).normalized()
        u = n_.cross(al).normalized()
        secs.append(dict(c=q + n_ * 0.003, rx=0.016, zf=0.0025, zb=0.0025, u=u, v=n_, n=4.0, w=torso_w(q.y)(0, q)))
    # Both ends run down into the bag's top.
    secs.insert(0, dict(secs[0], c=Vector((bx - 0.080, by_ + 0.070, bz))))
    secs.append(dict(secs[-1], c=Vector((bx + 0.075, by_ + 0.070, bz))))
    M.tube(secs, 4, 'sbag', min_lod=1, lod_segs=4)

    for n, s in (('l', 1), ('r', -1)):
        # Arm. d runs down from the shoulder joint.
        ua, fa, hd = 'upperarm_' + n, 'forearm_' + n, 'hand_' + n
        sx, sy, k = s * G['sh'], G['sh_y'], G['arm']
        def aw(d): return two(ua, fa, (d - UPPER + 0.035) / 0.07)
        def A(d, r, rz=None, grow=0.0, **kw):
            return S(sy - d, r * k + grow, (rz or r) * k + grow, None, -0.01, sx, w=aw(d), **kw)
        def sleeve(mat, ease, end, cuff=0.0, wr=0.0, rib=0.0, min_lod=2, bell=0.0, over=0.0):
            """Shoulder to `end`; `wr` is how deep the cloth folds at the elbow, `cuff` a band at the wrist.
            `bell` (unit V5): the sleeve opens out toward its end the way cloth hangs off the arm (a tee's sleeve stands
            well clear of the arm; long sleeves widen down the forearm before the cuff gathers them)."""
            secs = [A(-0.040 - ease * 0.5, 0)]
            bl = lambda d: bell * smooth(clamp((d - 0.02) / max(end - 0.05, 0.05)))
            for i, (d, r, rz) in enumerate(ARM):
                if d >= end - 0.008: break
                g = ease + bl(d) + (wr * (1.0 if i % 2 else -0.35) if 0.24 < d < 0.33 else 0.0)
                # `over`: room for the tee's open sleeve under a jacket's (it showed through as a dark band).
                if over: g = max(g, over * (1 - smooth((d - 0.16) / 0.06)))
                # Long sleeves hang loose at the forearm, then gather.
                if d > 0.34: g += ease * 0.12
                secs.append(A(d, r, rz, g))
            r, rz = at(ARM, end)
            if cuff or rib:
                secs.append(A(end - 0.034, r, rz, ease * (0.4 if rib else 1.2) + cuff + bl(end - 0.034) * 0.6)); secs.append(A(end - 0.002, r, rz, ease * 0.4 + cuff, t=0.9))
            else:
                secs.append(A(end, r, rz, ease + bell))
            secs.append(A(end + 0.002, r - 0.008, rz - 0.008, 0.0 if cuff or rib else bell * 0.7, t=0.5))
            M.tube(secs, 10, mat, min_lod=min_lod, uv='carm', uvf=lambda f, sec: (f, clamp((sy - sec['c'].y + 0.04) / 0.57)))
        sleeve('tee', 0.008, 0.152, bell=0.013)
        sleeve('dress', 0.005, 0.085, bell=0.010)
        sleeve('shirt', 0.008, 0.505, cuff=0.005, wr=0.004, bell=0.006)
        sleeve('hoodie', 0.016, 0.510, rib=1.0, cuff=0.006, wr=0.005, bell=0.004)
        sleeve('jacket', 0.017, 0.515, cuff=0.004, wr=0.005, bell=0.005, over=0.027)
        sleeve('coverall', 0.012, 0.500, cuff=0.004, wr=0.005)
        M.tube([S(sy - d, r * k, zf * k, zb * k, -0.01, sx, w=aw(d)) for d, r, zf, zb in ARM_BARE], 12, 'arm')
        build_hand(M, G, F, s, n, lod)
        if n == 'r':
            # Unit V5: a phone in the right hand (the game shows it on about one townsperson in five and raises that arm
            # to read it). In the bind pose it hangs in the fingers, screen forward, so with the elbow bent ~110 degrees
            # its screen faces the eyes. A dark glass face on a thin case with a slightly paler edge.
            hx, hy_, hz = s * G['sh'] + 0.004, sy - UPPER - FORE - 0.062 * G['hand'], -0.01 + 0.032
            pw, ph, pt = 0.035, 0.072, 0.0042
            M.tube([S(hy_ + ph + 0.001, 0, 0, 0, hz, hx), S(hy_ + ph, pw - 0.004, pt - 0.001, None, hz, hx, n=6, t=0.8),
                    S(hy_ + ph - 0.004, pw, pt, None, hz, hx, n=8, t=0.85), S(hy_ - ph + 0.004, pw, pt, None, hz, hx, n=8, t=0.85),
                    S(hy_ - ph, pw - 0.004, pt - 0.001, None, hz, hx, n=6, t=0.8), S(hy_ - ph - 0.001, 0, 0, 0, hz, hx)],
                   8, 'phone', {'hand_r': 1.0}, min_lod=1, lod_segs=6)

        # Leg.
        th_, sh_, ft = 'thigh_' + n, 'shin_' + n, 'foot_' + n
        lx, k = s * HIP_X, G['leg']
        def lw(y): return two(th_, sh_, (KNEE_Y + 0.04 - y) / 0.08)
        def Lg(y, rx, zf, zb, grow=0.0, cz=0.0, **kw):
            return S(y, rx * k + grow, zf * k + grow, zb * k + grow, cz, lx, w=lw(y), **kw)
        def fall(y, rx, zf, zb, hang):
            """Unit V5: below the knee a trouser leg falls straight from the knee to the shoe instead of following the calf
            in like tights; `hang` is how much (1 = a straight leg as wide at the hem as at the knee)."""
            if not hang or y > 0.60: return rx, zf, zb
            q = hang * smooth((0.60 - y) / 0.10)
            return max(rx, lerp(rx, 0.068, q)), max(zf, lerp(zf, 0.071, q)), max(zb, lerp(zb, 0.072, q))
        def leg(mat, ease, hem, slim=0.0, cuff=0.0, wr=0.003, flare=0.0, min_lod=2, hang=0.0):
            """Crotch to hem. `slim` pulls the lower leg in toward the calf; `wr` folds the cloth at the knee and over the shoe."""
            secs = [Lg(0.945, 0, 0, 0)]
            for i, (y, rx, zf, zb, cz) in enumerate(TROUSER):
                if y <= hem + 0.008: break
                if y < 0.545 and slim:
                    b = at(BARE, y); rx, zf, zb = lerp(rx, b[0] + 0.006, slim), lerp(zf, b[1] + 0.006, slim), lerp(zb, b[2] + 0.006, slim)
                rx, zf, zb = fall(y, rx, zf, zb, hang)
                g = ease + (wr * (1.0 if i % 2 else -0.4) if 0.45 < y < 0.53 else 0.0)
                secs.append(Lg(y, rx, zf, zb, g, cz))
            rx, zf, zb, cz = at(TROUSER, hem)
            if slim and hem < 0.545:
                b = at(BARE, hem); rx, zf, zb = lerp(rx, b[0] + 0.006, slim), lerp(zf, b[1] + 0.006, slim), lerp(zb, b[2] + 0.006, slim)
            rx, zf, zb = fall(hem, rx, zf, zb, hang)
            if hem < 0.2:
                # The break: the cloth's weight folds it once across the front where it meets the shoe.
                secs.append(Lg(hem + 0.056, rx, zf - 0.002, zb, ease, cz, hm=0.4))
            if cuff:
                secs.append(Lg(hem + 0.042, rx, zf, zb, ease + cuff, cz, t=0.92, hm=0.55))
            if hem < 0.2:
                secs.append(Lg(hem + 0.030, rx, zf + 0.005, zb, ease + wr * 1.4 + cuff, cz, hm=0.7))
            secs.append(Lg(hem, rx, zf + (0.003 if hem < 0.2 else 0.0), zb + (0.005 if hem < 0.2 else 0.0), ease + flare + cuff, cz, t=0.9, hm=1.0))
            secs.append(Lg(hem + 0.003, rx - 0.016, zf - 0.016, zb - 0.016, 0.0, cz, t=0.45, hm=1.0))
            def slope(p, a, sec):
                # A long hem rests on the shoe's instep in front and hangs lower behind, over the heel.
                h = sec.get('hm', 0.0)
                if not h or hem > 0.2: return p
                return p + Vector((0, h * lerp(-0.026, -0.008, (sin(a) + 1) / 2), 0))
            M.tube(secs, 12, mat, min_lod=min_lod, post=slope, disp=lambda a, sec: anat_leg(a, sec['c'].y, s, False),
                   uv='cleg', uvf=lambda f, sec: (f, clamp((sec['c'].y - 0.06) / 0.89)))
        leg('trousers', 0.0, 0.100, hang=1.0)
        leg('jeans', -0.002, 0.108, slim=0.55, cuff=0.004, wr=0.004, hang=0.45)
        leg('shorts', 0.004, 0.555, flare=0.008, wr=0.0)
        M.tube([Lg(y, rx, zf, zb, 0.0, cz) for y, rx, zf, zb, cz in BARE], 12, 'leg', disp=lambda a, sec, s=s: anat_leg(a, sec['c'].y, s, True))
        # Shoes, heel to toe. A sneaker's sole is pale rubber whatever the upper is; a boot has a dark one and a shaft up the shin.
        fk = G['foot']
        last = [(-0.066, 0.028, 0.040, 0.050), (-0.045, 0.038, 0.014, 0.090), (0.0, 0.044, 0.014, 0.100), (0.045, 0.048, 0.013, 0.078), (0.095, 0.051, 0.013, 0.060),
                (0.145, 0.049, 0.012, 0.050), (0.180, 0.036, 0.012, 0.040)]
        # Unit U7: the upper sits ON a sole of its own (a sneaker's thick pale midsole with a darker tread; a boot's dark
        # sole with a welt standing out round it and a stacked heel), and the toe springs up off the ground.
        spring = lambda p, a, sec: p + Vector((0, 0.009 * smooth((p.z - 0.115 * fk) / (0.085 * fk)), 0))
        wid = lambda z: at([(q[0], q[1]) for q in last], z / fk)[0] * fk
        for mat, sole, upper, grow, toe, sh, heel, welt in (('sneakers', (0.74, 0.73, 0.68), CLOTH, 0.0, 0.0, 0.026, 0.0, 0.003),
                                                            ('boots', (0.022, 0.020, 0.018), LEATHER, 0.003, 0.008, 0.017, 0.013, 0.006)):
            if lod == 2:
                secs = [Z(-0.074 * fk - grow, 0, 0, 0, 0.035, lx)]
                for z, rx, cy, top in last:
                    tp = top + (toe if z > 0.04 else 0.0)
                    secs.append(Z(z * fk, rx * fk + grow, tp - cy, cy - 0.001, cy, lx, n=2.6))
                secs.append(Z(0.193 * fk + grow, 0, 0, 0, 0.018, lx))
                M.tube(secs, 10, mat, {ft: 1.0}, tint=lambda p, c=sole: c if p.y < 0.017 else 1.0, lod_segs=6,
                       cls=lambda p, u=upper: RUBBER + FIXED if p.y < 0.017 else u)
                continue
            hz = lambda z: sh + (heel if z < -0.012 else 0.0)
            # The upper: from just inside the sole's top to the instep; a rounder, lower toe box.
            secs = [Z(-0.071 * fk - grow, 0, 0, 0, hz(-0.07) + 0.022, lx)]
            for z, rx, cy, top in last:
                b = hz(z * fk) - 0.004; tp = top + (toe if z > 0.04 else 0.0) + (heel if z < 0 else 0.0) * 0.6
                c0 = b + 0.012
                secs.append(Z(z * fk, rx * fk + grow, max(0.006, tp - c0), 0.012, c0, lx, n=2.6 if z < 0.12 else 2.3))
            secs.append(Z(0.189 * fk + grow, 0, 0, 0, sh + 0.012, lx))
            M.tube(secs, 10, mat, {ft: 1.0}, lod_segs=6, post=spring, cls=upper)
            # The sole: a slab a little wider than the upper, square-edged, rounded at heel and toe.
            zs = [-0.078, -0.070, -0.050, -0.0125, -0.0115, 0.02, 0.06, 0.10, 0.14, 0.170, 0.188, 0.197]
            ss = []
            for z in zs:
                zz = z * fk; end = min(zz - zs[0] * fk, zs[-1] * fk - zz)
                rnd = sqrt(clamp(end / 0.014)) if end < 0.014 else 1.0
                rx = (wid(clamp(zz, -0.066 * fk, 0.180 * fk)) + grow + welt) * (0.35 + 0.65 * rnd)
                h = hz(zz) * (0.55 + 0.45 * rnd)
                ss.append(Z(zz, rx, h / 2, h / 2, h / 2, lx, n=3.4))
            M.tube([Z(zs[0] * fk - 0.002, 0, 0, 0, hz(-0.08) * 0.3, lx)] + ss + [Z(zs[-1] * fk + 0.002, 0, 0, 0, sh * 0.3, lx)], 8, mat, {ft: 1.0},
                   lod_segs=6, post=spring, cls=RUBBER + FIXED,
                   tint=lambda p, c=sole, m=mat: tuple(x * (0.55 if m == 'sneakers' and p.y < 0.0075 else 1.0) for x in c))
        b0 = at(BARE, 0.215)
        M.tube([Lg(0.06, 0.047, 0.050, 0.052, t=0.8), Lg(0.13, 0.046, 0.048, 0.051), Lg(0.205, b0[0] + 0.010, b0[1] + 0.010, b0[2] + 0.010),
                Lg(0.222, b0[0] + 0.013, b0[1] + 0.013, b0[2] + 0.013, t=0.9), Lg(0.218, b0[0], b0[1], b0[2], t=0.5)], 10, 'boots', {sh_: 1.0}, lod_segs=5)
    return M


def build_face_extras(M, F, lod):
    """Things that sit on the face and must move with it when it changes: beard, stubble, glasses. Built before the head is scaled."""
    HW = {'head': 1.0}
    def on(x, y, off):
        rx = head_at(y)[1] * 0.985
        return face_xy(F, max(-rx, min(rx, x)), y, off, lod)
    def region(x, y):
        """How much beard there is at a spot: 0 none, 1 full."""
        # Every edge is a smooth ramp two to three of the grid's faces wide: the map turns the ramp into hairs thinning out,
        # and a ramp one face wide (as it was) shows the grid as a staircase.
        ax = abs(x)
        mouth = smooth((0.0235 - ax) / 0.004) * smooth((y - 1.5735) / 0.003) * smooth((1.5925 - y) / 0.003)
        must = clamp((1.6035 - y) / 0.010) * smooth((0.029 - ax) / 0.011) * smooth((y - 1.588) / 0.003)          # moustache
        side = smooth((ax - 0.012) / 0.026)
        top = 1.586 + 0.050 * smooth((ax - 0.032) / 0.03)                      # up the jaw toward the sideburn
        jaw = smooth((top - y) / 0.028) * lerp(1.0, side, smooth((y - 1.566) / 0.018))
        r = max(jaw, must) * (1 - mouth)
        return r if r > 0.03 else 0.0
    nc = 14
    cols = [c for c in (head_cols() if lod == 0 else [(-pi / 2 + 2 * pi * k / nc, None) for k in range(nc)]) if -0.05 < c[0] < pi + 0.05]
    rws = [r for r in (FACE_ROWS if lod == 0 else COARSE_ROWS) if r[0] < 1.645]
    for mat, off, lift in (('beard', 0.0070, 1.0), ('stubble', 0.0012, 0.0)):
        rows = []; R = []
        for y, tag in rws:
            row = []; rr = []
            for a, t in cols:
                p0, _ = face_point(F, a, y, t, tag, lod)
                r = region(p0.x, y); rr.append(r)
                o = off * (1.0 + 0.5 * G2(y, 1.545, 0.012) * G2(p0.x, 0, 0.03)) if lift else off
                pt, _ = face_point(F, a, y, t, tag, lod, off=lerp(-0.0040 if lift else -0.0008, o, smooth(r / 0.85)))
                # v is how much beard grows here, so the picture can thin it into separate hairs toward its edges.
                row.append((pt, HW, 0.86 + 0.14 * sin(p0.x * 900 + y * 700) ** 2, (clamp((p0.x + 0.075) / 0.15), clamp(r))))
            rows.append(row); R.append(rr)
        M.grid(rows, mat, closed=False, keep=lambda j, k, R=R: max(R[j][k], R[j][k + 1], R[j + 1][k], R[j + 1][k + 1]) > 0.0,
               orient=Vector((0, 1.58, -0.2)), min_lod=1 if lift else 0, uv='beard', wrap_u=False)
    # Glasses: two rims, a bridge, and arms back to the ears.
    for s in (1, -1):
        E = eye_c(F, s); cx = s * (EX + 0.0015); z0 = E.z + ER + 0.0105
        ring = lambda rx, ry, dz, t: [(Vector((cx + rx * cos(2 * pi * i / 12), EY - 0.001 + ry * sin(2 * pi * i / 12), z0 + dz - 0.004 * (cos(2 * pi * i / 12) * s > 0.5))), HW, t) for i in range(12)]
        M.grid([ring(0.0185, 0.0140, -0.002, 0.7), ring(0.0185, 0.0140, 0.0, 1.0), ring(0.0222, 0.0175, 0.0, 1.0), ring(0.0222, 0.0175, -0.002, 0.7)], 'glasses', orient=Vector((cx, EY, z0 - 0.3)), min_lod=1)
        M.tube([Z(z0 - 0.004, 0.0013, 0.0022, 0.0022, EY + 0.003, s * (EX + 0.0225)), Z(z0 - 0.03, 0.0013, 0.0022, 0.0022, EY + 0.004, s * 0.066), Z(-0.012, 0.0013, 0.0022, 0.0022, EY + 0.002, s * 0.0795)],
               4, 'glasses', HW, min_lod=0)
    zb = eye_c(F, 1).z + ER + 0.0105
    M.grid([[(Vector((x, EY + 0.006, zb + 0.001 - 0.0)), HW, 1.0) for x in (-0.011, 0.0, 0.011)], [(Vector((x, EY + 0.002, zb + 0.001)), HW, 1.0) for x in (-0.011, 0.0, 0.011)]],
           'glasses', closed=False, orient=Vector((0, EY, zb - 0.3)), min_lod=0)


# ── The maps ─────────────────────────────────────────────────────────────────
# people_c.webp: RGB multiplies the part's colour (1 = as the palette says), A is coverage on hair, brows and lashes
#   (alpha-tested in the game) and, on the head, 0 where the texel IS the colour (the eye painted on the far heads,
#   whose skin runs over the eye; on the near head that spot is a hole with a real eyeball behind it).
# people_n.webp: tangent-space normals, baked onto each head from a subdivided copy of the near head carrying the
#   skin's relief (pores, the creases of the lids, under the eyes, beside the nose, across the brow, the lips' lines).
# Pictures are painted in each region's own coordinates with numpy; rows run up, as Blender keeps them.

def _np():
    import numpy as np
    return np


def vnoise(h, w, cy, cx, seed):
    """Smooth value noise of h by w texels, cells cy by cx texels."""
    np = _np(); rng = np.random.default_rng(seed)
    g = rng.random((int(h / cy) + 3, int(w / cx) + 3))
    y = np.arange(h) / cy; x = np.arange(w) / cx
    y0 = y.astype(int); x0 = x.astype(int)
    fy = y - y0; fx = x - x0; fy = (fy * fy * (3 - 2 * fy))[:, None]; fx = (fx * fx * (3 - 2 * fx))[None, :]
    a = g[np.ix_(y0, x0)]; b = g[np.ix_(y0, x0 + 1)]; c = g[np.ix_(y0 + 1, x0)]; d = g[np.ix_(y0 + 1, x0 + 1)]
    return (a * (1 - fx) + b * fx) * (1 - fy) + (c * (1 - fx) + d * fx) * fy


def _G(x, x0, w):
    return _np().exp(-((x - x0) / w) ** 2)


def _sm(t):
    t = _np().clip(t, 0.0, 1.0)
    return t * t * (3 - 2 * t)


def paint_head(kind, w, h):
    """The skin's colour and relief over a head region: (rgb multiplier, alpha, height 0..1)."""
    np = _np(); F = dict(F0, **BODY[kind]['face'])
    j, i = np.mgrid[0:h, 0:w]
    u = (i + 0.5) / w; v = (j + 0.5) / h
    wv = 2 * u - 1; aw = np.abs(wv)
    t = np.where(aw <= 0.6, wv * 0.42 / 0.6, np.sign(wv) * (0.42 + (aw - 0.6) * 0.58 / 0.4))
    a = pi / 2 + t * pi
    y = HV0 + v * (HV1 - HV0)
    rx = np.interp(y, [q[0] for q in HEAD], [q[1] for q in HEAD])
    ca = np.cos(a); sa = np.sin(a)
    ax = np.abs(ca) ** (2 / HN) * rx
    front = _sm(sa / 0.3)
    rgb = np.ones((h, w, 3)); al = np.ones((h, w)); H = np.full((h, w), 0.5)
    sc = w / 448.0   # noise cells scale with the region, so both levels carry the same pattern
    def tint(mask, col, k=1.0):
        for c in range(3): rgb[:, :, c] *= 1 + (col[c] - 1) * np.clip(mask * k, 0, 1)
    # Skin is never one colour: a blotchy mottle, finer grain, a little more red in places.
    m1 = vnoise(h, w, 14 * sc, 14 * sc, 11); m2 = vnoise(h, w, 3 * sc, 3 * sc, 12); m3 = vnoise(h, w, 30 * sc, 30 * sc, 13)
    rgb *= (1 + 0.06 * (m1 - 0.5) + 0.04 * (m2 - 0.5))[:, :, None]
    tint(front * (m3 - 0.35), (1.0, 0.93, 0.92), 0.9)
    # Cheeks, the nose's tip and wings, the chin a little redder; the scalp a touch paler.
    tint(_G(y, 1.620, 0.020) * _G(ax, 0.046, 0.017) * front, (1.0, 0.87, 0.85), 0.55)
    tint(_G(y, 1.611, 0.012) * _G(ax, 0.0, 0.011) * front, (1.0, 0.90, 0.88), 0.6)
    tint(_G(y, 1.550, 0.010) * _G(ax, 0.0, 0.018) * front, (1.0, 0.93, 0.92), 0.5)
    # Nostrils.
    tint(_G(y, 1.6062, 0.0024) * _G(ax, 0.0068, 0.0032) * front, (0.25, 0.2, 0.2), 0.85)
    # Lips: a vermilion with a border, a cupid's bow, the dark line where they meet.
    mw = 0.0245 * (1 + 0.15 * F['lip'])
    e = np.clip(1 - (ax / mw) ** 2, 0, 1)
    ytop = 1.5836 + (0.0050 + 0.0008 * F['lip'] - 0.0009 * _G(ax, 0, 0.0028) + 0.0005 * _G(ax, 0.0055, 0.003)) * e ** 0.5
    ybot = 1.5836 - (0.0066 + 0.0012 * F['lip']) * np.clip(1 - (ax / (mw * 0.86)) ** 2, 0, 1) ** 0.6
    lip = np.clip(np.minimum((ytop - y) / 0.0006, (y - ybot) / 0.0006) + 0.5, 0, 1) * np.clip((mw - ax) / 0.0012, 0, 1) * front
    tint(lip, (0.74, 0.46, 0.47) if kind == 'f' else (0.82, 0.58, 0.57))
    tint(_G(y, 1.5836, 0.0005) * (ax < mw) * front, (0.35, 0.25, 0.25), 0.8)
    # Eyes: the lash lines, the crease of the lid, the shadow under the brow, the darker skin under the eye.
    tt = (ax - EX) / EA; o = np.clip(1 - tt * tt, 0, 1) ** 0.8
    yup = EY + 0.0008 * tt + 0.0052 * o; ylo = EY + 0.0008 * tt - 0.0039 * o
    ins = (np.abs(tt) < 1) & (y < yup) & (y > ylo) & (sa > 0)
    edge = _sm((1.12 - np.abs(tt)) / 0.12) * front
    tint(_G(y - yup, 0.0003, 0.0008) * edge, (0.18, 0.15, 0.14), 0.85 if kind == 'f' else 0.7)
    tint(_G(y - ylo, -0.0003, 0.0005) * _sm((1 - np.abs(tt)) / 0.2) * front, (0.45, 0.38, 0.36), 0.5)
    crease = _G(y, yup + 0.0040 * o + 0.0018, 0.0016) * _sm((1.25 - np.abs(tt)) / 0.3) * front
    tint(crease, (0.88, 0.83, 0.83), 0.6)
    tint(((y > yup) & (y < yup + 0.0045 * o + 0.0018)) * edge, (0.96, 0.90, 0.90), 0.8)
    tint(_G(y, EY - 0.0095, 0.0045) * _G(ax, EX + 0.003, 0.013) * front, (0.93, 0.89, 0.91), 0.6)
    tint(_G(ax, EX - EA - 0.001, 0.0018) * _G(y, EY, 0.0018) * front, (0.95, 0.62, 0.62), 0.6)
    # The far heads' eye, painted where the near head has a hole: white, a brown iris, the pupil, lid shadow on top.
    rI = np.hypot(ax - EX, y - (EY + 0.0004))
    white = np.dstack([np.full((h, w), 0.58), np.full((h, w), 0.54), np.full((h, w), 0.50)])
    white *= (0.55 + 0.45 * _sm((yup - y) / 0.003) * _sm(1 - np.abs(tt)))[:, :, None]
    iris = np.clip((0.0058 - rI) / 0.0006, 0, 1); pupil = np.clip((0.0022 - rI) / 0.0005, 0, 1)
    eye = white * (1 - iris[:, :, None]) + np.array([0.07, 0.045, 0.03]) * iris[:, :, None]
    eye = eye * (1 - pupil[:, :, None]) + 0.008 * pupil[:, :, None]
    rgb = np.where(ins[:, :, None], eye, rgb); al = np.where(ins, 0.0, al)
    # Brows' shadow: skin under the hair is a little darker, and on the far heads (no brow card) it is the brow.
    q = (ax - 0.0075) / 0.048
    yc = 1.6735 + 0.0048 * np.sin(pi * np.clip(q, 0, 1) ** 0.75) * (1 - 0.3 * q) - 0.0012 * F['brow'] - 0.001
    hw = 0.0048 - 0.0030 * np.clip(q, 0, 1)
    tint(_sm(q / 0.08) * _sm((1.05 - q) / 0.15) * np.clip((hw - np.abs(y - yc)) / 0.0015 + 0.5, 0, 1) * front, (0.72, 0.68, 0.66), 0.7)
    if kind == 'm':
        # A shaved man's jaw and lip are blue-grey where the beard would be.
        beard = _sm((1.600 - y) / 0.014) * front * (1 - lip) * (1 - _sm((ax - 0.058) / 0.012)) * (1 - _sm((1.545 - y) / 0.03) * 0.3)
        tint(beard, (0.90, 0.91, 0.95), 0.8)
    # Relief: pores (unit U7: deeper, and pitted rather than a smooth ripple: skin is not plastic), then the creases.
    pore = vnoise(h, w, 1.4 * sc, 1.4 * sc, 21)
    H += 0.10 * (pore - 0.5) - 0.10 * np.clip((0.32 - pore) / 0.12, 0, 1) * (0.4 + 0.6 * front) + 0.07 * (vnoise(h, w, 4 * sc, 4 * sc, 22) - 0.5)
    # Gloss (the normal map's blue): rougher in the pores and over the cheeks, glossier on the lips, the nose's tip and
    # the lids, a faint mottle everywhere.
    gl = 0.5 + 0.06 * (vnoise(h, w, 9 * sc, 9 * sc, 24) - 0.5) - 0.22 * np.clip((0.40 - pore) / 0.2, 0, 1)
    gl += 0.20 * lip + 0.12 * _G(y, 1.612, 0.010) * _G(ax, 0.0, 0.010) * front - 0.06 * _G(y, 1.620, 0.02) * _G(ax, 0.046, 0.017) * front
    gl += 0.08 * _G(y, EY + 0.004, 0.004) * _sm((1.2 - np.abs(tt)) / 0.3) * front
    p1, p2 = np.array([0.0175, 1.6055]), np.array([0.0305, 1.5800])
    dv = p2 - p1; s = np.clip(((ax - p1[0]) * dv[0] + (y - p1[1]) * dv[1]) / dv.dot(dv), 0, 1)
    dd = np.hypot(ax - (p1[0] + s * dv[0]), y - (p1[1] + s * dv[1]))
    H -= 0.40 * _G(dd, 0, 0.0012) * front * (1 - 0.6 * s)
    H -= 0.55 * crease
    H -= 0.25 * _G(y, ylo - 0.0060 * o - 0.0022, 0.0011) * _sm((1.2 - np.abs(tt)) / 0.4) * front
    for yl in (1.700, 1.712, 1.724):
        H -= 0.10 * _G(y, yl + 0.004 * (ax / 0.04) ** 2, 0.0007) * _sm((0.045 - ax) / 0.012) * front
    H -= 0.14 * lip * (0.5 + 0.5 * np.cos(2 * pi * ax / 0.0015))
    for ang in (-0.45, 0.0, 0.45):
        c0 = np.array([EX + EA + 0.003, EY + 0.0005]); dn = np.array([cos(ang), sin(ang)])
        rel_x, rel_y = ax - c0[0], y - c0[1]
        along = rel_x * dn[0] + rel_y * dn[1]; perp = np.abs(-rel_x * dn[1] + rel_y * dn[0])
        H -= 0.12 * _G(perp, 0, 0.0005) * ((along > 0) & (along < 0.010)) * (1 - along / 0.010) * front
    H += 0.10 * _G(ax, 0.0042, 0.0012) * ((y > 1.5905) & (y < 1.603)) * front
    return rgb, al, np.clip(H, 0, 1), np.clip(gl, 0.05, 0.95)


def _strokes(w, h, n, seed, draw, ss=3):
    """Rasterise n strokes with ss x ss supersampling; draw(rng, k) -> (list of (x, y) in 0..1, width in texels)."""
    np = _np(); rng = np.random.default_rng(seed)
    W, H = w * ss, h * ss; buf = np.zeros((H, W))
    for k in range(n):
        pts, wd = draw(rng, k)
        for (x0, y0), (x1, y1) in zip(pts, pts[1:]):
            for f in np.linspace(0, 1, 6):
                x = (x0 + (x1 - x0) * f) * W; y = (y0 + (y1 - y0) * f) * H
                r = max(0.5, wd * ss / 2)
                ya, yb, xa, xb = int(max(0, y - r)), int(min(H, y + r + 1)), int(max(0, x - r)), int(min(W, x + r + 1))
                if ya < yb and xa < xb: buf[ya:yb, xa:xb] = 1.0
    return buf.reshape(h, ss, w, ss).mean(axis=(1, 3))


def paint_shared():
    """Hair, hair ends, brows, lashes, iris: (name -> (rgb, alpha))."""
    np = _np(); out = {}
    # Hair: locks running down the head, with gaps between them. Coverage about 60%.
    w, h = ATLAS_PX['hair'][2:]
    n1 = vnoise(h, w, 40, 2.6, 31); n2 = vnoise(h, w, 18, 1.3, 32); n3 = vnoise(h, w, 60, 9, 33)
    # About 80% covered: wider gaps showed the sky and buildings behind as a pale fringe round the outline.
    a = np.maximum(np.clip((n1 * 0.8 + n3 * 0.35 - 0.36) * 9, 0, 1), np.clip((n2 - 0.52) * 9, 0, 1))
    # Unit U7: v starts at the layer's own lower edge (about 0.09), so the locks taper in over the first two centimetres,
    # each at its own height, instead of being cut off in a row.
    vv = ((np.arange(h) + 0.5) / h)[:, None]
    a *= np.clip((vv - 0.085 - 0.10 * vnoise(1, w, 1, 2.2, 38)[0][None, :]) / 0.05, 0, 1)
    out['hair'] = (np.repeat((0.80 + 0.20 * n2 * (0.7 + 0.3 * n1))[:, :, None], 3, 2), a)
    # Hair ends: down the length (v 0 at the root, 1 at the tip) solid, then locks of uneven length.
    w, h = ATLAS_PX['hairend'][2:]
    v = ((np.arange(h) + 0.5) / h)[:, None]
    ln = 0.70 + 0.28 * vnoise(1, w, 1, 3.0, 34)[0][None, :] + 0.05 * (vnoise(1, w, 1, 1.0, 35)[0][None, :] - 0.5)
    a = np.clip((ln - v) / 0.02, 0, 1) * np.clip((vnoise(h, w, 30, 2.5, 36) - 0.25 + (0.75 - v) * 2) * 6, 0, 1)
    out['hairend'] = (np.repeat((0.82 + 0.18 * vnoise(h, w, 25, 1.5, 37))[:, :, None], 3, 2), np.clip(a, 0, 1))
    # Brows: hairs that rise at the inner end and lie flat toward the tail, sparse at the edges.
    w, h = ATLAS_PX['brow'][2:]
    def brow(rng, k):
        u0 = rng.random() ** 0.9; v0 = 0.5 + (rng.random() - 0.5) * (0.62 - 0.25 * u0)
        ang = radians(lerp(75, 12, min(1, u0 / 0.55))) + (rng.random() - 0.5) * 0.4
        L = lerp(0.20, 0.10, u0)                  # of the card's length: about 7..5 mm
        dx, dy = cos(ang) * L * 0.27, sin(ang) * L * 1.6   # the card is 48 mm long and about 12 mm tall
        bend = 0.25 * L
        return [(u0, v0 - dy * 0.4), (u0 + dx * 0.5, v0 + dy * 0.1), (u0 + dx + bend * 0.1, v0 + dy * 0.6 - bend * 0.3)], 0.9 if u0 < 0.8 else 0.7
    a = _strokes(w, h, 420, 41, brow)
    a *= _sm(np.linspace(1, 0, w) / 0.10)[None, :]
    out['brow'] = (np.full((h, w, 3), 1.0), np.clip(a * 1.3, 0, 1))
    # Lashes: from the lid's edge (v 0) curling up, longest in the middle, a little clumped.
    w, h = ATLAS_PX['lash'][2:]
    def lash(rng, k):
        u0 = (k + rng.random()) / 90.0
        L = (0.55 + 0.45 * sqrt(max(0.0, 1 - (2 * u0 - 1) ** 2))) * (0.75 + 0.25 * rng.random())
        dr = (u0 - 0.5) * 0.10
        return [(u0, 0.0), (u0 + dr * 0.4, 0.5 * L), (u0 + dr, 0.95 * L)], 1.3
    out['lash'] = (np.full((h, w, 3), 1.0), np.clip(_strokes(w, h, 90, 42, lash) * 1.4, 0, 1))
    # Beard and stubble: v is how much grows there (1 in the middle of it), so the hairs thin out toward its edge.
    w, h = ATLAS_PX['beard'][2:]
    v = ((np.arange(h) + 0.5) / h)[:, None]
    nb = vnoise(h, w, 4, 1.3, 51) * 0.7 + vnoise(h, w, 12, 3.0, 52) * 0.3
    # Clumps a few millimetres across decide where the edge wanders; the fine strands only fray it.
    nc = vnoise(h, w, 9, 6, 53)
    a = np.clip((nb * 0.85 + nc * 0.15 - (1 - v) * 0.9 - 0.02 + 0.6 * v ** 4) * 5, 0, 1)
    out['beard'] = (np.repeat((0.62 + 0.30 * nb * (0.6 + 0.4 * nc))[:, :, None], 3, 2), a)
    # The hairline: v 0 at the line, 1 a centimetre above it; hairs thin out toward 0.
    w, h = ATLAS_PX['hairline'][2:]
    v = ((np.arange(h) + 0.5) / h)[:, None]
    nb = vnoise(h, w, 2.2, 1.2, 61) * 0.75 + vnoise(h, w, 6, 3.0, 62) * 0.25
    # Unit U7: an uneven soft edge of fine hairs, not long single strands (they showed as a row of ticks on the forehead).
    nf = vnoise(h, w, 1.3, 1.1, 63); nc2 = vnoise(h, w, 5, 9, 64)
    out['hairline'] = (np.repeat((0.80 + 0.20 * nb)[:, :, None], 3, 2), np.clip(((v - 0.34) + 0.34 * (nf - 0.5) + 0.22 * (nc2 - 0.5)) * 7 + 0.5, 0, 1))
    # Iris: the pupil, fibres running out from it, a paler ring part way, a dark rim; the palette gives its colour.
    w, h = ATLAS_PX['iris'][2:]
    jj, ii = np.mgrid[0:h, 0:w]
    x = (ii + 0.5) / w * 2 - 1; y = (jj + 0.5) / h * 2 - 1; r = np.hypot(x, y); th = np.arctan2(y, x)
    fib = vnoise(h, w, 2.0, 2.0, 43)
    ang = (np.sin(th * 47 + 3 * fib) * 0.5 + 0.5) * 0.5 + 0.5 * (np.sin(th * 23 - 2 * fib) * 0.5 + 0.5)
    val = 0.62 + 0.38 * ang * _sm((r - 0.3) / 0.2)
    val *= 1 + 0.25 * _G(r, 0.50, 0.06)
    val *= 1 - 0.55 * _sm((r - 0.82) / 0.14)
    val = np.where(r < 0.29, 0.03, val) * np.where(r > 1.0, 0.6, 1.0)
    col = np.stack([val * 1.0, val * 0.96, val * 0.86], -1)
    out['iris'] = (np.clip(col, 0, 1), np.ones((h, w)))
    # Unit V5: clumps for long hair's cards. Along x root (0) to tip (1), across y two variants of 28 rows. Each is a bundle
    # of strands, full at the root, narrowing to a point, its strands ending at uneven lengths, with gaps between them.
    w, h = ATLAS_PX['clump'][2:]
    t = ((np.arange(w) + 0.5) / w)[None, :]
    a = np.zeros((h, w)); band = h // 2
    for k in range(2):
        c = ((np.arange(band) + 0.5) / band * 2 - 1)[:, None]
        wob = 0.10 * (vnoise(1, w, 1, 40, 60 + k)[0][None, :] - 0.5)
        hw = 0.88 * (1 - 0.85 * t ** 1.15)
        sn = vnoise(band, w, 2.2, 90, 62 + k)          # strands: fine across, long along
        body = np.clip((hw - np.abs(c - wob) + 0.16 * (sn - 0.5)) * 9, 0, 1)
        ln = 0.80 + 0.20 * vnoise(band, 1, 3, 1, 64 + k)[:, :1] - 0.30 * np.abs(c) ** 2
        tip = np.clip((ln - t) / 0.04, 0, 1)
        gaps = np.clip((sn - 0.22 - 0.40 * t) * 6 + (1 - t) ** 3, 0, 1)
        a[k * band:(k + 1) * band] = body * tip * gaps
    out['clump'] = (np.repeat((0.78 + 0.22 * vnoise(h, w, 2.5, 60, 66))[:, :, None], 3, 2), np.clip(a, 0, 1))
    return out


def paint_cloth():
    """The garments' pictures (unit U7): region -> (rgb, alpha, normal rgb). A relief in metres over each family's own
    unwrap (seams standing up with a groove either side, hem stitching, the folds cloth makes where it bunches or is
    dragged), turned into tangent-space normals by its slopes, and an occlusion from it (a fold's valley and a seam's
    groove see less sky) that darkens the colour. Every picture is symmetric left to right, so both arms and both legs
    share one."""
    np = _np(); out = {}

    def ridge(dist, w):
        return np.exp(-(dist / w) ** 2)

    def finish(h, mx, my, ao_k):
        # Normals from the slopes (texel sizes mx, my in metres, u and v as the UVs run), then occlusion from how far
        # each texel lies below the blurred relief round it.
        gy, gx = np.gradient(h, my, mx)
        nrm = np.dstack([-gx, -gy, np.ones_like(h)]); nrm /= np.linalg.norm(nrm, axis=2, keepdims=True)
        from math import ceil
        k = 5; pad = np.pad(h, k, mode='wrap'); bl = np.zeros_like(h)
        for dy in range(-k, k + 1):
            for dx in range(-k, k + 1):
                bl += pad[k + dy:k + dy + h.shape[0], k + dx:k + dx + h.shape[1]]
        bl /= (2 * k + 1) ** 2
        ao = np.clip(1 - np.maximum(bl - h, 0) * ao_k, 0.55, 1.0)
        return np.repeat(ao[:, :, None], 3, 2), np.ones(h.shape), nrm * 0.5 + 0.5

    def grid(reg):
        w, h = ATLAS_PX[reg][2:]
        j, i = np.mgrid[0:h, 0:w]
        return (i + 0.5) / w, (j + 0.5) / h, w, h

    # Tops: u round from the front (0 front, 0.25 the right side, 0.5 the back), v from the hem (0) to the neck (1),
    # about 0.6 m. Circumference about 0.85 m.
    u, v, w, hh = grid('ctop'); C, L = 0.85, 0.60
    sd = np.minimum(np.abs(u - 0.25), np.abs(u - 0.75)) * C               # metres from the nearest side seam
    fb = np.minimum(u, 1 - u) * C                                         # metres from the front's middle
    bb = np.abs(u - 0.5) * C                                              # ...and the back's
    y = v * L
    hgt = 0.0007 * ridge(sd, 0.0022) - 0.00045 * ridge(np.abs(sd - 0.004), 0.0015)
    hgt -= 0.00045 * ridge(np.abs(y - 0.016), 0.0016) * (0.6 + 0.4 * (np.sin(u * C / 0.004 * 2 * pi) > 0))     # hem stitching
    hgt -= 0.0003 * ridge(np.abs(y - 0.004), 0.002)
    # Drag folds from each armpit, down and in toward the middle, front and back.
    for mid in (0.0, 0.5):
        for sg in (1, -1):
            uu = (u - mid + 0.5) % 1.0 - 0.5                                # -0.5..0.5 about this face's middle
            xs = sg * uu * C                                                # metres out toward this side
            for k, (y0, ang, amp) in enumerate(((0.46, 0.55, 0.0024), (0.40, 0.62, 0.0018), (0.52, 0.48, 0.0012))):
                # a line from the armpit (x 0.20, y y0) running down and in at angle ang
                px, py = xs - 0.20, y - y0
                along = -(px * np.cos(ang) + py * np.sin(ang)); perp = -px * np.sin(ang) + py * np.cos(ang)
                env = np.clip(along / 0.03, 0, 1) * np.clip(1 - along / 0.17, 0, 1) * (xs > 0.02)
                hgt += amp * ridge(perp, 0.009) * env * (0.7 if mid else 1.0)
    # Waist: soft horizontal folds round the sides where the cloth gathers above the hips.
    side = ridge(sd, 0.10)
    hgt += 0.0014 * np.sin(y / 0.032 * 2 * pi + 1.3 * np.sin(u * 40)) * side * ridge(y - 0.16, 0.08)
    hgt += 0.0009 * (vnoise(hh, w, 18, 14, 71) - 0.5)
    out['ctop'] = finish(hgt, C / w, L / hh, 90.0)

    # Sleeves: u round from the back (0.5 the inside of the elbow), v from the shoulder (0) to the wrist (1), 0.57 m.
    u, v, w, hh = grid('carm'); C, L = 0.28, 0.57
    sd = np.minimum(np.abs(u - 0.25), np.abs(u - 0.75)) * C
    y = v * L
    hgt = 0.0005 * ridge(sd, 0.002) - 0.0003 * ridge(np.abs(sd - 0.0035), 0.0013)
    hgt -= 0.0003 * ridge(np.abs(y - 0.045), 0.003)                         # the shoulder seam
    # The inside of the elbow: cloth bunched in a fan of short ridges; behind, a couple of soft ones.
    ins = ridge(np.minimum(np.abs(u - 0.5), 1 - np.abs(u - 0.5)) * C, 0.05)
    hgt += 0.0022 * np.sin((y - 0.31) / 0.022 * 2 * pi + 2.5 * (u - 0.5)) * ridge(y - 0.31, 0.045) * ins
    hgt += 0.0012 * np.sin((y - 0.31) / 0.035 * 2 * pi) * ridge(y - 0.30, 0.05) * (1 - ins)
    # Gathers above the cuff, running along the arm.
    hgt += 0.0010 * np.sin(u * 2 * pi * 9) * ridge(y - 0.50, 0.03)
    hgt += 0.0008 * (vnoise(hh, w, 10, 16, 72) - 0.5)
    out['carm'] = finish(hgt, C / w, L / hh, 90.0)

    # Trouser legs: u round from the back (0.5 the front), v from just below the hem (0.06 m) to the crotch (0.95 m).
    u, v, w, hh = grid('cleg'); C, L = 0.42, 0.89
    sd = np.minimum(np.abs(u - 0.25), np.abs(u - 0.75)) * C
    y = 0.06 + v * L
    hgt = 0.0008 * ridge(sd, 0.0025) - 0.0005 * ridge(np.abs(sd - 0.0045), 0.0015) - 0.0003 * ridge(np.abs(sd + 0.0045 - 0.009), 0.0012)
    hgt -= 0.0005 * ridge(np.abs(y - 0.122), 0.0025) * (0.6 + 0.4 * (np.sin(u * C / 0.004 * 2 * pi) > 0))     # hem stitching
    back = ridge(np.minimum(u, 1 - u) * C, 0.06); front = ridge(np.abs(u - 0.5) * C, 0.07)
    # Behind the knee: the bunching of a bent leg, left in the cloth.
    hgt += 0.0020 * np.sin((y - 0.49) / 0.020 * 2 * pi) * ridge(y - 0.49, 0.035) * back
    hgt += 0.0008 * np.sin((y - 0.50) / 0.030 * 2 * pi) * ridge(y - 0.52, 0.04) * front
    # Whiskers: short creases fanning out from the crotch across the front of the thighs.
    for sg in (1, -1):
        uu = ((u - 0.5) * sg) * C
        for k in range(4):
            ang = 0.25 + 0.12 * k; y0 = 0.86 - 0.025 * k
            px, py = uu - 0.03, y - y0
            along = px * np.cos(ang) - py * np.sin(ang); perp = px * np.sin(ang) + py * np.cos(ang)
            hgt += 0.0012 * ridge(perp, 0.004) * np.clip(along / 0.01, 0, 1) * np.clip(1 - along / 0.08, 0, 1)
    # The break: ripples stacked where the leg meets the shoe, deepest in front.
    hgt += 0.0016 * np.sin((y - 0.13) / 0.028 * 2 * pi) * ridge(y - 0.15, 0.05) * (0.4 + 0.6 * front)
    hgt += 0.0010 * (vnoise(hh, w, 14, 12, 73) - 0.5)
    out['cleg'] = finish(hgt, C / w, L / hh, 90.0)
    return out


def _img(name, pix, alpha):
    np = _np(); h, w = pix.shape[:2]
    im = bpy.data.images.new(name, w, h, alpha=alpha, float_buffer=False)
    im.colorspace_settings.name = 'Non-Color'
    im.pixels.foreach_set(np.ascontiguousarray(pix, dtype=np.float32).ravel())
    return im


def _read(im):
    np = _np(); w, h = im.size
    px = np.empty(w * h * 4, np.float32); im.pixels.foreach_get(px)
    return px.reshape(h, w, 4)


def _bake_setup():
    sc = bpy.context.scene
    sc.render.engine = 'CYCLES'
    sc.cycles.device = 'CPU'
    try:
        cp = bpy.context.preferences.addons['cycles'].preferences
        for typ in ('OPTIX', 'CUDA'):
            try: cp.compute_device_type = typ
            except Exception: continue
            cp.get_devices()
            gpus = [d for d in cp.devices if d.type == typ]
            for d in cp.devices: d.use = d.type == typ
            if gpus: sc.cycles.device = 'GPU'; break
    except Exception as ex: print('bake on CPU:', ex)
    try: sc.cycles.use_denoising = False
    except Exception: pass
    w = bpy.data.worlds.new('bakeworld'); sc.world = w
    try: w.light_settings.distance = 0.05
    except Exception: pass
    return sc


def bake_heads(kind, bodies, height):
    """Normals (from a subdivided near head with the relief on it) and occlusion onto both levels' heads: region -> (normal rgb, ao)."""
    np = _np(); sc = _bake_setup(); out = {}
    for b in bodies: b.hide_render = True
    HI = _img('hgt', np.dstack([np.full((ATLAS_N, ATLAS_N, 3), 0.5), np.ones((ATLAS_N, ATLAS_N))]), False)
    hp = _read(HI)
    x, y, w, h = ATLAS_PX[f'head0_{kind}']
    hp[y:y + h, x:x + w, :3] = height[:, :, None]
    HI.pixels.foreach_set(hp.ravel()); HI.update()

    def dup(src, pick):
        d = src.copy(); d.data = src.data.copy(); sc.collection.objects.link(d)
        d.shape_key_clear()
        for m in list(d.modifiers): d.modifiers.remove(m)
        d.parent = None; d.matrix_world = src.matrix_world.copy()
        bm = bmesh.new(); bm.from_mesh(d.data); uvl = bm.loops.layers.uv.get('uv')
        dead = [f for f in bm.faces if not pick(MATS[f.material_index], [l[uvl].uv for l in f.loops])]
        bmesh.ops.delete(bm, geom=dead, context='FACES'); bm.to_mesh(d.data); bm.free()
        d.hide_render = False
        return d

    def in_rect(uvs, reg):
        X, Y, W, Hh = ATLAS[reg]
        return all(X - 1e-4 <= p.x <= X + W + 1e-4 and Y - 1e-4 <= p.y <= Y + Hh + 1e-4 for p in uvs)
    high = dup(bodies[0], lambda m, uvs: m in ('head', 'eyewhite', 'iris') and (m != 'head' or in_rect(uvs, f'head0_{kind}')))
    sd = high.modifiers.new('sub', 'SUBSURF'); sd.levels = 2; sd.render_levels = 2
    hm = bpy.data.materials.new('bake_high'); hm.use_nodes = True; nt = hm.node_tree
    bsdf = next(n for n in nt.nodes if n.type == 'BSDF_PRINCIPLED')
    tx = nt.nodes.new('ShaderNodeTexImage'); tx.image = HI; tx.interpolation = 'Cubic'
    uvn = nt.nodes.new('ShaderNodeUVMap'); uvn.uv_map = 'uv'; nt.links.new(uvn.outputs[0], tx.inputs[0])
    bp = nt.nodes.new('ShaderNodeBump'); bp.inputs['Distance'].default_value = 0.0006; bp.inputs['Strength'].default_value = 1.0
    nt.links.new(tx.outputs['Color'], bp.inputs['Height']); nt.links.new(bp.outputs['Normal'], bsdf.inputs['Normal'])
    for i in range(len(high.material_slots)): high.material_slots[i].link = 'OBJECT'; high.material_slots[i].material = hm
    hmat = bpy.data.materials['head']
    for lod in (0, 1):
        reg = f'head{lod}_{kind}'
        low = dup(bodies[lod], lambda m, uvs: m == 'head' and in_rect(uvs, reg))
        occl = dup(bodies[lod], lambda m, uvs: (m == 'head' and not in_rect(uvs, reg)) or m in ('body', 'arm', 'eyewhite', 'iris', 'brow', 'tee', 'trousers', 'sneakers'))
        res = []
        for typ in ('NORMAL', 'AO'):
            img = bpy.data.images.new(f'bake_{typ}', ATLAS_N, ATLAS_N, alpha=False, float_buffer=True)
            img.colorspace_settings.name = 'Non-Color'
            img.generated_color = (0.5, 0.5, 1.0, 1.0) if typ == 'NORMAL' else (1.0, 1.0, 1.0, 1.0)
            nd = hmat.node_tree.nodes.get('bake_target') or hmat.node_tree.nodes.new('ShaderNodeTexImage')
            nd.name = 'bake_target'; nd.image = img
            for q in hmat.node_tree.nodes: q.select = False
            nd.select = True; hmat.node_tree.nodes.active = nd
            bpy.ops.object.select_all(action='DESELECT')
            low.select_set(True); bpy.context.view_layer.objects.active = low
            if typ == 'NORMAL':
                high.hide_render = False; occl.hide_render = True; high.select_set(True)
                sc.cycles.samples = 4
                bpy.ops.object.bake(type='NORMAL', normal_space='TANGENT', use_selected_to_active=True,
                                    cage_extrusion=0.003 if lod == 0 else 0.012, max_ray_distance=0.012 if lod == 0 else 0.035, margin=4, use_clear=False)
            else:
                high.hide_render = True; occl.hide_render = False
                sc.cycles.samples = 160
                bpy.ops.object.bake(type='AO', use_selected_to_active=False, margin=4, use_clear=False)
            px = _read(img); x, y, w, h = ATLAS_PX[reg]
            res.append(px[y:y + h, x:x + w].copy())
            bpy.data.images.remove(img)
        out[reg] = (res[0][:, :, :3], res[1][:, :, 0])
        bpy.data.objects.remove(low); bpy.data.objects.remove(occl)
    bpy.data.objects.remove(high); bpy.data.images.remove(HI)
    for b in bodies: b.hide_render = False
    return out


ATLAS_DONE = {}


def write_atlas(kind, baked):
    """Paint this kind's heads, put the shared pictures in, keep the other kind's heads from the files on disk
    (or from this same run), and save both maps."""
    np = _np()
    c = np.ones((ATLAS_N, ATLAS_N, 4)); n = np.ones((ATLAS_N, ATLAS_N, 4)); n[:, :, :2] = 0.5
    cpath, npath = (os.path.join(ROOT, 'public', 'models', f'people_{t}.webp') for t in ('c', 'n'))
    other = 'f' if kind == 'm' else 'm'
    for path, arr in ((cpath, c), (npath, n)):
        if other in ATLAS_DONE or not os.path.exists(path): continue
        try:
            im = bpy.data.images.load(path); im.colorspace_settings.name = 'Non-Color'
            if tuple(im.size) == (ATLAS_N, ATLAS_N):
                px = _read(im)
                for lod in (0, 1):
                    x, y, w, h = ATLAS_PX[f'head{lod}_{other}']
                    arr[y:y + h, x:x + w] = px[y:y + h, x:x + w]
            bpy.data.images.remove(im)
        except Exception as ex: print('atlas: could not keep', other, ex)
    for k in ATLAS_DONE:
        for reg, (cc, nn) in ATLAS_DONE[k].items():
            x, y, w, h = ATLAS_PX[reg]; c[y:y + h, x:x + w] = cc; n[y:y + h, x:x + w, :3] = nn
    mine = {}
    for lod in (0, 1):
        reg = f'head{lod}_{kind}'; x, y, w, h = ATLAS_PX[reg]
        rgb, al, _, _ = paint_head(kind, w, h)
        nrm, ao = baked[reg]
        # The vertices carry the broad occlusion already; the map adds the fine part (folds, nostrils, the lips' corners).
        cc = np.dstack([np.clip(rgb * (0.62 + 0.38 * ao[:, :, None]), 0, 1), al])
        mine[reg] = (cc, nrm)
        c[y:y + h, x:x + w] = cc; n[y:y + h, x:x + w, :3] = nrm
    ATLAS_DONE[kind] = mine
    for reg, (rgb, al) in paint_shared().items():
        x, y, w, h = ATLAS_PX[reg]
        c[y:y + h, x:x + w, :3] = rgb; c[y:y + h, x:x + w, 3] = al
    for reg, (rgb, al, nrm) in paint_cloth().items():
        x, y, w, h = ATLAS_PX[reg]
        c[y:y + h, x:x + w, :3] = rgb; c[y:y + h, x:x + w, 3] = al; n[y:y + h, x:x + w, :3] = nrm
    # Unit U7: the normal map's blue is not needed (the game rebuilds z from red and green), so it carries the skin's
    # gloss instead: 0.5 = as the shader says, above glossier (lips, the nose's tip), below rougher (pores, cheeks).
    n[:, :, 2] = 0.5
    for k in BODY:
        for lod in (0, 1):
            reg = f'head{lod}_{k}'; x, y, w, h = ATLAS_PX[reg]
            n[y:y + h, x:x + w, 2] = paint_head(k, w, h)[3]
    # Each region's edge texels run on 4 texels into the gap round it, so filtering and the first mips never read a neighbour.
    for x, y, w, h in ATLAS_PX.values():
        for arr in (c, n):
            arr[y - 4:y, x:x + w] = arr[y, x:x + w]; arr[y + h:y + h + 4, x:x + w] = arr[y + h - 1, x:x + w]
            arr[y - 4:y + h + 4, x - 4:x] = arr[y - 4:y + h + 4, x:x + 1]; arr[y - 4:y + h + 4, x + w:x + w + 4] = arr[y - 4:y + h + 4, x + w - 1:x + w]
    c[0:64, 0:64] = 1.0; n[0:64, 0:64, :3] = 0.5; n[0:64, 0:64, 3:] = 1.0
    sizes = {}
    # The far heads' normals and gloss are softened: pores there are under a texel and only cost bytes (unit U7).
    for k in BODY:
        x, y, w, h = ATLAS_PX[f'head1_{k}']
        r = n[y - 2:y + h + 2, x - 2:x + w + 2, :3].copy(); acc = np.zeros_like(r)
        for dy, dx, wt in ((0, 0, 4), (1, 0, 2), (-1, 0, 2), (0, 1, 2), (0, -1, 2), (1, 1, 1), (1, -1, 1), (-1, 1, 1), (-1, -1, 1)):
            acc += np.roll(np.roll(r, dy, 0), dx, 1) * wt
        n[y:y + h, x:x + w, :3] = (acc / 16)[2:-2, 2:-2]
    # Normals at 85: the head and cloth relief survive it, and the file is about half the size it is at 92.
    for name, arr, path, alpha, q in (('people_c', c, cpath, True, 92), ('people_n', n, npath, False, 85)):
        im = _img(name, arr, alpha)
        im.filepath_raw = path; im.file_format = 'WEBP'
        im.save(quality=q)
        sizes[name + '_kB'] = round(os.path.getsize(path) / 1000)
    return sizes


def preview_maps():
    """Let the preview sheets wear the maps too (after the export, so the .glb never carries them)."""
    cim = bpy.data.images.get('people_c') or bpy.data.images.load(os.path.join(ROOT, 'public', 'models', 'people_c.webp'))
    nim = bpy.data.images.get('people_n') or bpy.data.images.load(os.path.join(ROOT, 'public', 'models', 'people_n.webp'))
    for im in (cim, nim): im.colorspace_settings.name = 'Non-Color'
    for n in MATS:
        m = bpy.data.materials[n]; nt = m.node_tree
        bsdf = next((x for x in nt.nodes if x.type == 'BSDF_PRINCIPLED'), None)
        mul = next((x for x in nt.nodes if x.type == 'VECT_MATH'), None)
        if bsdf is None or mul is None: continue
        uvn = nt.nodes.new('ShaderNodeUVMap'); uvn.uv_map = 'uv'
        tx = nt.nodes.new('ShaderNodeTexImage'); tx.image = cim; nt.links.new(uvn.outputs[0], tx.inputs[0])
        m2 = nt.nodes.new('ShaderNodeVectorMath'); m2.operation = 'MULTIPLY'
        nt.links.new(mul.outputs[0], m2.inputs[0]); nt.links.new(tx.outputs['Color'], m2.inputs[1])
        if n == 'head':
            mix = nt.nodes.new('ShaderNodeMix'); mix.data_type = 'RGBA'
            inv = nt.nodes.new('ShaderNodeMath'); inv.operation = 'SUBTRACT'; inv.inputs[0].default_value = 1.0
            nt.links.new(tx.outputs['Alpha'], inv.inputs[1]); nt.links.new(inv.outputs[0], mix.inputs['Factor'])
            nt.links.new(m2.outputs[0], mix.inputs['A']); nt.links.new(tx.outputs['Color'], mix.inputs['B'])
            nt.links.new(mix.outputs['Result'], bsdf.inputs['Base Color'])
        else:
            nt.links.new(m2.outputs[0], bsdf.inputs['Base Color'])
        # Every part takes the normal map (unit U7: the garments have relief too; parts with no picture read it flat).
        tn = nt.nodes.new('ShaderNodeTexImage'); tn.image = nim; nt.links.new(uvn.outputs[0], tn.inputs[0])
        nm = nt.nodes.new('ShaderNodeNormalMap'); nm.uv_map = 'uv'
        # Blue carries gloss (unit U7), so z is put back as 1 the way the game rebuilds it from red and green.
        sep = nt.nodes.new('ShaderNodeSeparateColor'); com = nt.nodes.new('ShaderNodeCombineColor')
        nt.links.new(tn.outputs['Color'], sep.inputs[0]); nt.links.new(sep.outputs[0], com.inputs[0]); nt.links.new(sep.outputs[1], com.inputs[1])
        com.inputs[2].default_value = 1.0
        nt.links.new(com.outputs[0], nm.inputs['Color']); nt.links.new(nm.outputs['Normal'], bsdf.inputs['Normal'])
        if CLS[n] == HAIR_C:
            gt = nt.nodes.new('ShaderNodeMath'); gt.operation = 'GREATER_THAN'; gt.inputs[1].default_value = 0.5
            nt.links.new(tx.outputs['Alpha'], gt.inputs[0]); nt.links.new(gt.outputs[0], bsdf.inputs['Alpha'])
            for attr, val in (('surface_render_method', 'DITHERED'), ('blend_method', 'CLIP')):
                try: setattr(m, attr, val)
                except Exception: pass


# ── Into Blender ─────────────────────────────────────────────────────────────

DIRS = []
for i in range(24):
    zz = 0.15 + 0.85 * (i + 0.5) / 24; rr = sqrt(1 - zz * zz); aa = i * 2.39996
    DIRS.append((rr * cos(aa), rr * sin(aa), zz))


def occlusion(bm, M):
    """Per vertex, against the part itself and a default outfit. Arms and the rest ignore each other: in the bind pose the arm hangs against a hip it never touches in the game."""
    armv = [any('arm' in k or 'hand' in k for k in w) for w in M.W]
    faces = {}; nv = len(bm.verts); vpart = [None] * nv
    for f in bm.faces:
        ids = [v.index for v in f.verts]; n = MATS[f.material_index]
        faces.setdefault(n, []).append(ids)
        for i in ids: vpart[i] = n
    V = [v.co.copy() for v in bm.verts] + [Vector((-9, -9, 0)), Vector((9, -9, 0)), Vector((9, 9, 0)), Vector((-9, 9, 0))]
    trees = {}
    def tree(part, cls):
        if (part, cls) not in trees:
            who = {part} | {o for o in OCCLUDERS if SLOT[o] != SLOT[part] and not (part in ('leg', 'arm') and SLOT[o] in ('top', 'bottom'))}
            F = [f for q in who for f in faces.get(q, []) if all(armv[i] == cls for i in f)]
            F.append([nv + i for i in range(4)])
            trees[(part, cls)] = BVHTree.FromPolygons(V, F)
        return trees[(part, cls)]
    # Unit V5: the arms and the body DO shade each other where they always hang close (the torso's sides under the arms,
    # the inside of the upper arm): the game holds them 2-6 cm apart, which is still most of the sky. Without it a tee's
    # sides and a sleeve's inside were as bright as its front, and a figure at walking distance looked flat-lit. The
    # cross term is softer and fades out down the hip, where the hand swings clear.
    xtrees = {}
    def xtree(part, cls):
        if (part, cls) not in xtrees:
            who = {o for o in OCCLUDERS + ('arm', 'tee') if SLOT[o] != SLOT[part] or o == part}
            F = [f for q in who for f in faces.get(q, []) if all(armv[i] != cls for i in f)]
            xtrees[(part, cls)] = BVHTree.FromPolygons(V, F) if F else None
        return xtrees[(part, cls)]
    ao = []
    for v in bm.verts:
        p = vpart[v.index]
        if p is None: ao.append(1.0); continue
        n = v.normal; t = n.orthogonal().normalized(); b = n.cross(t); o = v.co + n * 0.003; occ = 0.0; tr = tree(p, armv[v.index])
        # (Only the body is shaded by the arms: an arm's own vertices start inside a flared top in the bind pose.)
        xt = xtree(p, armv[v.index]) if CLS[p] in (SKIN_C, CLOTH) and p != 'head' and not armv[v.index] and v.co.z > 0.86 else None
        # (Not over the shoulder's top, where the sleeve's cap lies on the body's shoulder and would black it out.)
        xw = 0.55 * clamp((v.co.z - 0.90) / 0.16) * clamp((1.335 - v.co.z) / 0.05) if xt else 0.0
        for dx, dy, dz in DIRS:
            dr = t * dx + b * dy + n * dz
            hit = tr.ray_cast(o, dr, 0.16)
            h = 1 - hit[3] / 0.16 if hit[0] is not None else 0.0
            if xw > 0:
                hx = xt.ray_cast(o, dr, 0.20)
                if hx[0] is not None: h = max(h, xw * (1 - hx[3] / 0.20))
            occ += h
        a = 0.45 + 0.55 * max(0.0, 1 - occ / len(DIRS) * 1.3)
        # The head's own map carries its fine occlusion, so its vertices keep only the broad part of theirs.
        ao.append(max(a, 0.85) if CLS[p] == EYE_C else 0.25 + 0.75 * a if p == 'head' else a)
    return ao


def to_blender(M, name, arm_ob, D=None):
    bm = bmesh.new()
    uvl = bm.loops.layers.uv.new('uv'); col = bm.loops.layers.color.new('Col'); cl = bm.verts.layers.float.new('_cls')
    vs = [bm.verts.new(B(*p)) for p in M.V]
    for v, c in zip(vs, M.C): v[cl] = c / 16.0
    for f, m, t in zip(M.F, M.FM, M.FUV):
        try: face = bm.faces.new([vs[i] for i in f])
        except ValueError: continue
        face.material_index = m; face.smooth = True
        for l, uv in zip(face.loops, t): l[uvl].uv = uv
    bm.verts.index_update(); bm.normal_update()
    ao = occlusion(bm, M)
    me = bpy.data.meshes.new(name)
    for n in MATS: me.materials.append(bpy.data.materials[n])
    for f in bm.faces:
        for l in f.loops:
            a = ao[l.vert.index]; t = M.T[l.vert.index]; l[col] = (a * t[0], a * t[1], a * t[2], M.C[l.vert.index] / 16.0)
    bm.to_mesh(me); bm.free()
    me.polygons.foreach_set('use_smooth', [True] * len(me.polygons)); me.update()
    me.color_attributes.active_color = me.color_attributes['Col']
    me.color_attributes.render_color_index = me.color_attributes.find('Col')
    ob = bpy.data.objects.new(name, me); bpy.context.scene.collection.objects.link(ob)
    for bone in arm_ob.data.bones: ob.vertex_groups.new(name=bone.name)
    for i, w in enumerate(M.W):
        for k, x in w.items():
            if x > 0: ob.vertex_groups[k].add([i], x, 'REPLACE')
    if D:
        ob.shape_key_add(name='Basis', from_mix=False)
        for k, dk in enumerate(D):
            kb = ob.shape_key_add(name=f'm{k}', from_mix=False); kb.slider_min = -2.0; kb.slider_max = 2.0; kb.value = 0.0
            kb.data.foreach_set('co', [c for v, d in zip(M.V, dk) for c in B(*(v + d))])
    ob.parent = arm_ob
    ob.modifiers.new('arm', 'ARMATURE').object = arm_ob
    return ob


def armature(J):
    ad = bpy.data.armatures.new('rig'); ob = bpy.data.objects.new('rig', ad)
    bpy.context.scene.collection.objects.link(ob)
    bpy.context.view_layer.objects.active = ob
    bpy.ops.object.mode_set(mode='EDIT')
    for n, (p, par) in J.items():
        b = ad.edit_bones.new(n); b.head = B(*p); b.tail = B(*p) + Vector((0, 0, 0.06)); b.roll = 0
        if par: b.parent = ad.edit_bones[par]
    bpy.ops.object.mode_set(mode='OBJECT')
    return ob


def make_materials():
    for n in MATS:
        m = bpy.data.materials.new(n)
        try: m.use_nodes = True
        except Exception: pass
        nt = m.node_tree
        bsdf = next((x for x in nt.nodes if x.type == 'BSDF_PRINCIPLED'), None)
        if bsdf is None: continue
        at = nt.nodes.new('ShaderNodeAttribute'); at.attribute_name = 'Col'
        mul = nt.nodes.new('ShaderNodeVectorMath'); mul.operation = 'MULTIPLY'
        mul.inputs[1].default_value = PREVIEW[n]
        nt.links.new(at.outputs['Color'], mul.inputs[0]); nt.links.new(mul.outputs[0], bsdf.inputs['Base Color'])
        bsdf.inputs['Roughness'].default_value = {SKIN_C: 0.5, EYE_C: 0.08, HAIR_C: 0.6, LEATHER: 0.5}.get(CLS[n], 0.85)
        m.use_backface_culling = True


def pose(arm_ob, P):
    """P: bone -> (axis in the game's frame, angle). Rotations are about the rest frame's axes, parent first."""
    for pb in arm_ob.pose.bones:
        pb.rotation_mode = 'QUATERNION'; pb.rotation_quaternion = (1, 0, 0, 0)
        if pb.name in P:
            R0 = pb.bone.matrix_local.to_3x3(); q = Matrix.Identity(3)
            for ax, ang in P[pb.name]:
                q = q @ Quaternion(B(*ax), ang).to_matrix()
            pb.rotation_quaternion = (R0.inverted() @ q @ R0).to_quaternion()
    bpy.context.view_layer.update()


REST = {'upperarm_l': [((0, 0, 1), 0.12)], 'upperarm_r': [((0, 0, 1), -0.12)], 'forearm_l': [((1, 0, 0), -0.2)], 'forearm_r': [((1, 0, 0), -0.2)]}
BEND = {'upperarm_l': [((1, 0, 0), -1.3)], 'forearm_l': [((1, 0, 0), -1.5)], 'upperarm_r': [((0, 0, 1), -1.45)], 'forearm_r': [((1, 0, 0), -0.6)],
        'thigh_l': [((1, 0, 0), -1.15)], 'shin_l': [((1, 0, 0), 1.5)], 'thigh_r': [((1, 0, 0), 0.3)], 'shin_r': [((1, 0, 0), 0.5)],
        'chest': [((0, 1, 0), 0.3)], 'spine': [((1, 0, 0), 0.15)], 'head': [((0, 1, 0), -0.5)], 'shoulder_r': [((0, 0, 1), -0.25)]}
BASE_SHOW = {'head', 'body', 'eyewhite', 'iris', 'brow'}
STAGE = None


def stage():
    """Lights, floor and camera for the preview sheets, once."""
    global STAGE
    if STAGE: return STAGE
    sc = bpy.context.scene
    sc.render.engine = 'BLENDER_EEVEE'
    try: sc.eevee.taa_render_samples = 24
    except Exception: pass
    w = bpy.data.worlds.new('w'); sc.world = w
    try: w.use_nodes = True
    except Exception: pass
    bg = next(n for n in w.node_tree.nodes if n.type == 'BACKGROUND')
    bg.inputs['Color'].default_value = (0.55, 0.62, 0.72, 1); bg.inputs['Strength'].default_value = 0.9
    sun = bpy.data.lights.new('sun', 'SUN'); sun.energy = 3.5; sun.angle = radians(3)
    so = bpy.data.objects.new('sun', sun); sc.collection.objects.link(so); so.rotation_euler = (radians(52), 0, radians(40))
    gm = bpy.data.materials.new('ground')
    try: gm.use_nodes = True
    except Exception: pass
    next(n for n in gm.node_tree.nodes if n.type == 'BSDF_PRINCIPLED').inputs['Base Color'].default_value = (0.2, 0.2, 0.21, 1)
    bm = bmesh.new(); bmesh.ops.create_grid(bm, x_segments=1, y_segments=1, size=30)
    gme = bpy.data.meshes.new('ground'); bm.to_mesh(gme); bm.free(); gme.materials.append(gm)
    sc.collection.objects.link(bpy.data.objects.new('ground', gme))
    tgt = bpy.data.objects.new('tgt', None); sc.collection.objects.link(tgt)
    cam = bpy.data.cameras.new('cam')
    co = bpy.data.objects.new('cam', cam); sc.collection.objects.link(co); sc.camera = co
    c = co.constraints.new('TRACK_TO'); c.target = tgt; c.track_axis = 'TRACK_NEGATIVE_Z'; c.up_axis = 'UP_Y'
    STAGE = (sc, co, cam, tgt)
    return STAGE


def void():
    m = bpy.data.materials.get('void')
    if m: return m
    m = bpy.data.materials.new('void')
    try: m.use_nodes = True
    except Exception: pass
    nt = m.node_tree
    for n in list(nt.nodes):
        if n.type != 'OUTPUT_MATERIAL': nt.nodes.remove(n)
    tr = nt.nodes.new('ShaderNodeBsdfTransparent')
    nt.links.new(tr.outputs[0], next(n for n in nt.nodes if n.type == 'OUTPUT_MATERIAL').inputs['Surface'])
    return m


def sheet(kind, name, arm_ob, obs, shots, W, H, ncols):
    """Each shot: dict(lod, cam, tgt, lens, pose, show (part names), keys (morph slot -> weight))."""
    import numpy as np
    sc, co, cam, tgt = stage()
    sc.render.resolution_x, sc.render.resolution_y = W, H
    os.makedirs(os.path.join(ROOT, 'shots', 'blender'), exist_ok=True)
    nrows = (len(shots) + ncols - 1) // ncols
    out = np.zeros((H * nrows, W * ncols, 4), dtype=np.float32)
    for ob in obs: ob.hide_render = True
    for i, sh in enumerate(shots):
        pose(arm_ob, sh.get('pose', REST))
        co.location = B(*sh['cam']); tgt.location = B(*sh.get('tgt', (0, 0.9, 0))); cam.lens = sh.get('lens', 70)
        src = obs[sh.get('lod', 0)]
        # Hiding a part is done on a copy with those faces removed.
        tmp = src.copy(); tmp.data = src.data.copy(); sc.collection.objects.link(tmp)
        show = BASE_SHOW | set(sh['show'])
        # A part is hidden by swapping its material for a clear one. (Deleting faces through bmesh scrambles the shape keys.)
        for mi, n in enumerate(MATS):
            if n not in show: tmp.data.materials[mi] = void()
        tmp.hide_render = False
        if tmp.data.shape_keys:
            for k, v in sh.get('keys', {}).items(): tmp.data.shape_keys.key_blocks[f'm{k}'].value = v
        path = os.path.join(ROOT, 'shots', 'blender', f'_person_{i}.png')
        sc.render.filepath = path
        bpy.ops.render.render(write_still=True)
        img = bpy.data.images.load(path); px = np.array(img.pixels[:], dtype=np.float32).reshape(H, W, 4)
        r, c = divmod(i, ncols)
        out[(nrows - 1 - r) * H:(nrows - r) * H, c * W:(c + 1) * W] = px
        bpy.data.images.remove(img); os.remove(path)
        bpy.data.objects.remove(tmp)
    im = bpy.data.images.new('sheet', W * ncols, H * nrows)
    im.pixels.foreach_set(out.ravel())
    im.filepath_raw = os.path.join(ROOT, 'shots', 'blender', f'person_{kind}_{name}.jpg'); im.file_format = 'JPEG'
    im.save(); bpy.data.images.remove(im)
    pose(arm_ob, {})


DESS = ['coverall', 'trousers', 'belt', 'boots', 'hair_tail', 'cap', 'peak_f']
OUTFITS = [DESS,
           ['tee', 'arm', 'jeans', 'sneakers', 'hair_long', 'sbag'],
           ['dress', 'arm', 'leg', 'sneakers', 'hair_bun', 'glasses'],
           ['hoodie', 'shorts', 'leg', 'sneakers', 'hair_curls', 'bag'],
           ['jacket', 'tee', 'skirt', 'leg', 'boots', 'hair_crop', 'beanie', 'scarf'],
           ['shirt', 'trousers', 'boots', 'hair_afro', 'stubble'],
           ['shirt', 'jeans', 'sneakers', 'hair_bald', 'beard', 'brimhat', 'glasses'],
           ['tee', 'arm', 'shorts', 'leg', 'sneakers', 'hair_part', 'bag']]


def sheets(kind, G, arm_ob, obs, which):
    hk = G['head']; ey = HEAD_Y + (1.640 - HEAD_Y) * hk
    out = {}
    wear = ['tee', 'arm', 'trousers', 'sneakers']
    # Four faces from one head: the game mixes these per person.
    faces = [{}, {0: 0.8, 1: 0.5, 2: 0.7}, {0: -0.8, 1: -0.6, 2: -0.4, 4: 1.0}, {0: 0.3, 1: 0.9, 2: 0.2, 3: 1.0}]
    hairs = [['hair_tail'], ['hair_long' if kind == 'f' else 'hair_part'], ['hair_curls', 'stubble'], ['hair_bald', 'beard'] if kind == 'm' else ['hair_afro', 'glasses']]
    out['faces'] = ([dict(cam=(0.0, ey, 0.95), tgt=(0, ey, 0.02), lens=85, show=wear + h, keys=k) for k, h in zip(faces, hairs)] +
                    [dict(cam=(0.62, ey + 0.02, 0.72), tgt=(0, ey, 0.02), lens=85, show=wear + h, keys=k) for k, h in zip(faces, hairs)] +
                    [dict(cam=(0.95, ey, 0.02), tgt=(0, ey, 0.02), lens=85, show=wear + h, keys=k) for k, h in zip(faces[:2], hairs)] +
                    [dict(cam=(0.0, ey + 0.015, 0.9), tgt=(0.02, ey + 0.015, 0.02), lens=400, show=wear, keys={}),
                     dict(cam=(0.5, ey + 0.015, 0.75), tgt=(0.02, ey + 0.015, 0.02), lens=400, show=wear, keys={})], 400, 460, 4)
    out['body'] = ([dict(cam=(0.0, 1.0, 4.9), show=DESS), dict(cam=(4.9, 1.0, 0.0), show=DESS), dict(cam=(-2.6, 1.5, -4.0), show=DESS),
                    dict(cam=(3.0, 1.3, 3.9), pose=BEND, show=DESS), dict(cam=(1.6, 1.0, 4.6), lod=1, show=DESS), dict(cam=(1.6, 1.0, 4.6), lod=2, show=DESS)], 350, 760, 6)
    out['wardrobe'] = ([dict(cam=(1.9, 1.15, 4.5), show=o) for o in OUTFITS[1:5]] + [dict(cam=(-2.2, 1.3, -4.2), show=OUTFITS[3]), dict(cam=(1.9, 1.15, 4.5), show=OUTFITS[5])] +
                       [dict(cam=(1.9, 1.15, 4.5), show=o) for o in OUTFITS[6:]], 380, 760, 4)
    hx, hyy = G['sh'], G['sh_y'] - UPPER - FORE - 0.07
    hv = lambda c, k={}: dict(cam=(hx + c[0], hyy + c[1], c[2]), tgt=(hx, hyy, 0.0), lens=300, show=['arm'], pose={}, keys=k)
    out['hands'] = [hv((1.5, 0, 0)), hv((0, 0, 1.5)), hv((-1.5, 0, 0)), hv((-1.0, -0.2, 1.0)),
                    hv((-1.0, 0, 1.0), {0: 1.0}), hv((-1.0, 0, 1.0), {1: 1.0}), hv((-1.0, 0, 1.0), {2: 1.0}), hv((1.0, 0.3, 1.0), {0: 1.0}),
                    dict(hv((1.5, 0, 0)), lod=1), dict(hv((0, 0, 1.5)), lod=1), dict(hv((-1.0, -0.2, 1.0)), lod=1), dict(hv((-1.0, -0.2, 1.0)), lod=2)], 380, 380, 4
    for n in which:
        if n in out: sheet(kind, n, arm_ob, obs, *out[n])


def build(kind, do_render=True, do_export=True, which=('faces', 'body', 'wardrobe', 'hands')):
    G = dict(BODY[kind], kind=kind)
    global STAGE
    STAGE = None
    make_materials()
    arm_ob = armature(joints(G))
    bodies = []; stats = {}
    for lod in (0, 1, 2):
        M = person(G, lod, F0)
        D = None
        if lod == 0:
            D = [[b - a for a, b in zip(M.V, person(G, 0, {**F0, **sl}).V)] for sl in SLOTS]
            stats['morphed'] = [sum(1 for d in dk if d.length > 1e-7) for dk in D]
        ob = to_blender(M, f'LOD{lod}', arm_ob, D)
        bodies.append(ob)
        by = {}
        for p in ob.data.polygons: by[MATS[p.material_index]] = by.get(MATS[p.material_index], 0) + len(p.vertices) - 2
        stats[f'LOD{lod}'] = sum(by.values())
        stats[f'worn{lod}'] = sum(v for k, v in by.items() if k in BASE_SHOW or k in DESS)
        if lod == 0: stats['parts'] = by
    ys = [v.co.z for v in bodies[0].data.vertices]
    stats['feet_to_crown'] = [round(min(ys), 3), round(max(ys), 3)]
    if do_export:
        import time; t0 = time.time()
        baked = bake_heads(kind, bodies, paint_head(kind, *ATLAS_PX[f'head0_{kind}'][2:])[2])
        stats['tris_lod'] = [sum(len(p.vertices) - 2 for p in b.data.polygons) for b in bodies]
        stats.update(write_atlas(kind, baked)); stats['bake_s'] = round(time.time() - t0, 1)
        out = os.path.join(ROOT, 'public', 'models'); os.makedirs(out, exist_ok=True)
        path = os.path.join(out, f'person_{kind}.glb')
        bpy.ops.object.select_all(action='DESELECT')
        arm_ob.select_set(True)
        for b in bodies: b.select_set(True)
        bpy.ops.export_scene.gltf(filepath=path, export_format='GLB', use_selection=True, export_yup=True, export_apply=False,
                                  export_texcoords=True, export_normals=True, export_tangents=False, export_materials='EXPORT',
                                  export_vertex_color='ACTIVE', export_all_vertex_colors=False, export_attributes=False,
                                  export_active_vertex_color_when_no_material=True, export_animations=False,
                                  export_skins=True, export_morph=True, export_morph_normal=False, export_try_sparse_sk=True, export_try_omit_sparse_sk=True,
                                  export_extras=False)
        stats['kB'] = round(os.path.getsize(path) / 1000)
        import struct
        with open(path, 'rb') as fh:
            fh.seek(12); n, _ = struct.unpack('<II', fh.read(8)); g = json.loads(fh.read(n))
        stats['nodes'] = len(g['nodes']); stats['joints'] = len(g['skins'][0]['joints']) if g.get('skins') else 0
        pr = g['meshes'][0]['primitives'][0]
        stats['attrs'] = sorted(pr['attributes']); stats['targets'] = len(pr.get('targets', []))
    print('STATS ' + json.dumps({kind: stats}))
    if do_render:
        try: preview_maps()
        except Exception as ex: print('preview maps:', ex)
        sheets(kind, G, arm_ob, bodies, which)


def _ctx():
    """With Blender's window showing (never -b on the laptop), operators poll false from a start-up script unless told
    which window and 3D view they run in. Without a window this overrides nothing."""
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


if __name__ == '__main__':
    argv = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else []
    kinds = [a for a in argv if not a.startswith('--') and a in BODY] or list(BODY)
    which = argv[argv.index('--sheets') + 1].split(',') if '--sheets' in argv else ('faces', 'body', 'wardrobe', 'hands')
    for k in kinds:
        bpy.ops.wm.read_factory_settings(use_empty=True)
        with _ctx(): build(k, '--no-render' not in argv, '--no-export' not in argv, which)
