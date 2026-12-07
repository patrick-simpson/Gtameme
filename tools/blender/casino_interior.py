# The Loose Change Lodge, unit 2: the walk-in interior kit (tools/briefs/casino.md). Run through casino.py:
#
#   "C:/Program Files/Blender Foundation/Blender 5.2/blender.exe" --factory-startup --python tools/blender/casino.py -- --interior
#   (window showing, never --background; add --no-bake for a quick look without the Cycles light bake, --stay to keep
#   the window open). This file is exec'd inside casino.py, so it uses its helpers (Mesh, text_into, lin, export, show).
#
# Writes:
#   public/models/casino_kit.glb
#     ck_room     the shell and every one-off piece of furniture (walls, carpet, coffered ceiling, bank end caps and
#                 headers, the table pit, the cage, the bar, the keno lounge, the big wheel, the Telnet Game Room and its
#                 desks, towers, modems). Its one UV is the lightmap's ('LM').
#     ck_deco     the small pieces split off ck_room (bottles, chips, bars, letters, trims): no lightmap, lit like the props.
#     ck_lit      everything that glows (can lights, chandelier crystals, bank header letters, the back bar, the cage,
#                 the keno board, neon, LEDs). Alpha 1 steady; 0.25 / 0.5 / 0.75 chase phase 1-3; 0.1 blink.
#     ck_p_slot, ck_p_scr, ck_p_slotlit, ck_p_stool, ck_p_chair
#                 prototypes the game instances at the layout's places (cabinet; reel screen with UV 0..1; the topper,
#                 belly glass and buttons, tinted per machine; a stool; a table chair). Origin on the floor, front +z.
#     ck_crt_0..5 the six CRT faces of the Telnet Game Room (UV 0..1 each), one object each so each can get a canvas.
#     ck_board    the public board over the bar (UV 0..1), for unit 5's canvas.
#   public/models/casino_kit_l.webp   the baked light of ck_room (Cycles DIFFUSE, direct + indirect, no albedo),
#                 stored as sqrt(irradiance * scale): the game squares it.
#   src/world/casinoLayout.json       the places: prop instances, seats (id, kind, x, z, h, camera), collision boxes,
#                 patrons, the CRTs and the board. Casino frame (casinoSite.ts), y up from street level.
#
# ck_room's vertex colour is the albedo (linear); its ALPHA says what the face is, in tenths (casinoInterior.ts):
#   0.0 plain paint, plastic   0.1 casino carpet   0.2 wood   0.3 wallpaper   0.4 brass and chrome   0.5 felt
#   0.6 leather   0.7 acoustic tile   0.8 BBS carpet tile   0.9 gold leaf (the coffers)
# After an export, check the files: node tools/models/check.mjs <the .glb files written> (glTF rules + size/triangle budgets in tools/models/budgets.json; must print OK).

import numpy as np

IN = dict(x0=-27.6, x1=27.6, z0=4.0, z1=43.6)
CEIL, BEAM_Y = 4.8, 4.3
TG = dict(x0=-27.6, x1=-15.6, z0=33.6, z1=43.6, ceil=3.0, door=(-20.2, -18.6), dh=2.4)
LM_N = 2048
F = FLOOR

A_PLAIN, A_CARPET, A_WOOD, A_PAPER, A_BRASS, A_FELT, A_LEATHER, A_TILE, A_BBS, A_GOLD = [k / 10 for k in range(10)]
BRASS, CHROME, WALNUT, CHERRY, FELT_G, FELT_B, LEATH, BEIGE = 0xb08d3c, 0xc4c6cc, 0x4a2c1a, 0x6b2a1c, 0x1f6b3a, 0x1d4a7a, 0x3a1612, 0xd8cfb4

LAY = {'props': {'slot': [], 'stool': [], 'chair': []}, 'seats': [], 'solids': [], 'folk': [], 'crt': [], 'board': None,
       'cans': [], 'chand': [], 'lm': {}}
LIGHTS = []   # (kind, (x, y, z), power, colour)


def r2(v): return round(v, 3)


def place(x, z, h, y=F):
    ch, sh = cos(h), sin(h)
    return lambda lx, ly, lz: (x + lx * ch + lz * sh, y + ly, z - lx * sh + lz * ch)


def merge(m, sub, fn):
    for (pts, col) in zip(sub.f, sub.c):
        pass
    i0 = len(m.v)
    m.v.extend(fn(*p) for p in sub.v)
    m.f.extend([[i0 + k for k in f] for f in sub.f])
    m.c.extend(sub.c)


def cyl(m, cx, cz, r, y0, y1, hex_, a=0.0, n=16, top=True, bot=False, r1=None, a0=0.0, a1=2 * pi, sides=True):
    r1 = r if r1 is None else r1
    full = abs(a1 - a0 - 2 * pi) < 1e-6
    pts = [(a0 + (a1 - a0) * k / n) for k in range(n + (0 if full else 1))]
    for k in range(len(pts) - (0 if full else 1)):
        t0, t1 = pts[k], pts[(k + 1) % len(pts)]
        if sides:
            m.face([(cx + r * sin(t0), y0, cz + r * cos(t0)), (cx + r * sin(t1), y0, cz + r * cos(t1)),
                    (cx + r1 * sin(t1), y1, cz + r1 * cos(t1)), (cx + r1 * sin(t0), y1, cz + r1 * cos(t0))], hex_, a,
                   (sin((t0 + t1) / 2), 0, cos((t0 + t1) / 2)))
    if top: m.face([(cx + r1 * sin(t), y1, cz + r1 * cos(t)) for t in pts] + ([] if full else [(cx, y1, cz)]), hex_, a, (0, 1, 0))
    if bot: m.face([(cx + r * sin(t), y0, cz + r * cos(t)) for t in pts] + ([] if full else [(cx, y0, cz)]), hex_, a, (0, -1, 0))


def ring_poly(m, outer, inner, y, hex_, a, n_up=(0, 1, 0)):
    """A band between two closed outlines (same point count) at height y."""
    for k in range(len(outer)):
        k1 = (k + 1) % len(outer)
        m.face([(outer[k][0], y, outer[k][1]), (outer[k1][0], y, outer[k1][1]), (inner[k1][0], y, inner[k1][1]), (inner[k][0], y, inner[k][1])], hex_, a, n_up)


def skirt(m, outline, y0, y1, hex_, a, closed=True, out=1):
    """Vertical faces along an outline, facing away from its centroid (out=1) or toward it (out=-1)."""
    n = len(outline)
    gx = sum(p[0] for p in outline) / n; gz = sum(p[1] for p in outline) / n
    for k in range(n if closed else n - 1):
        (ax, az), (bx, bz) = outline[k], outline[(k + 1) % n]
        nx, nz = ((ax + bx) / 2 - gx) * out, ((az + bz) / 2 - gz) * out
        m.face([(ax, y0, az), (bx, y0, bz), (bx, y1, bz), (ax, y1, az)], hex_, a, (nx, 0, nz))


def seat(sid, kind, x, z, h, cam, title=''):
    LAY['seats'].append({'id': sid, 'kind': kind, 'x': r2(x), 'z': r2(z), 'h': r2(h), 'cam': [r2(v) for v in cam], **({'title': title} if title else {})})


def solid(x0, z0, x1, z1, top, bottom=0.0):
    LAY['solids'].append([r2(min(x0, x1)), r2(min(z0, z1)), r2(max(x0, x1)), r2(max(z0, z1)), r2(top), r2(bottom)])


def rrect(W, D, r, n=5):
    """A rounded rectangle, half sizes W x D, corner radius r: a simple polygon going round once."""
    pts = []
    for (cx, cz, t0) in ((W - r, D - r, 0.0), (-W + r, D - r, pi / 2), (-W + r, -D + r, pi), (W - r, -D + r, 1.5 * pi)):
        for k in range(n + 1):
            t = t0 + (pi / 2) * k / n
            pts.append((cx + r * cos(t), cz + r * sin(t)))
    return pts


def table_cam(cx, cz, x, z, back=1.0, up=2.05, ty=0.85):
    dx, dz = x - cx, z - cz
    d = max(1e-6, sqrt(dx * dx + dz * dz))
    return [x + dx / d * back, up, z + dz / d * back, cx, ty, cz]


# ── Prototypes (local: origin on the floor, front +z) ────────────────────────

def proto_slot():
    m, W = Mesh(), 0.36
    m.box(-W, W, 0, 0.8, -0.37, 0.3, 0x1b1416, A_PLAIN)
    m.box(-W, W, 0.8, 1.0, -0.37, 0.36, 0x241b1c, A_PLAIN, skip='t')
    m.face([(-W, 1.0, 0.36), (W, 1.0, 0.36), (W, 1.06, 0.12), (-W, 1.06, 0.12)], 0x2b2b31, A_PLAIN, (0, 1, 0.4))
    m.box(-W, W, 1.0, 1.82, -0.37, 0.12, 0x1c1719, A_PLAIN)
    for (x0, x1, y0, y1) in ((-0.31, 0.31, 1.1, 1.13), (-0.31, 0.31, 1.69, 1.72), (-0.31, -0.28, 1.1, 1.72), (0.28, 0.31, 1.1, 1.72)):
        m.box(x0, x1, y0, y1, 0.12, 0.14, CHROME, A_BRASS)
    m.box(-W, W, 1.82, 1.86, -0.37, 0.15, CHROME, A_BRASS)
    m.box(-0.34, 0.34, 1.86, 2.3, -0.32, 0.06, 0x121214, A_PLAIN)
    m.box(0.12, 0.3, 0.84, 0.98, 0.36, 0.38, 0x0c0c0c, A_PLAIN)
    m.box(-W - 0.01, -W + 0.02, 0.0, 1.86, 0.28, 0.31, CHROME, A_BRASS); m.box(W - 0.02, W + 0.01, 0.0, 1.86, 0.28, 0.31, CHROME, A_BRASS)
    return m


def proto_scr():
    m = Mesh()
    m.face([(-0.28, 1.13, 0.142), (0.28, 1.13, 0.142), (0.28, 1.69, 0.142), (-0.28, 1.69, 0.142)], 0xffffff, 1.0, (0, 0, 1))
    return m


def proto_slotlit():
    m = Mesh()
    m.face([(-0.32, 1.89, 0.065), (0.32, 1.89, 0.065), (0.32, 2.27, 0.065), (-0.32, 2.27, 0.065)], 0xffffff, 1.0, (0, 0, 1))
    m.face([(-0.3, 0.42, 0.305), (0.3, 0.42, 0.305), (0.3, 0.76, 0.305), (-0.3, 0.76, 0.305)], 0xd8d8d8, 1.0, (0, 0, 1))
    for k in range(5):
        x = -0.26 + k * 0.1
        m.box(x - 0.03, x + 0.03, 1.005, 1.03, 0.27, 0.32, 0xffffff, 1.0, skip='b')
    for sx in (-1, 1): m.box(sx * 0.352 - 0.006, sx * 0.352 + 0.006, 1.02, 1.8, 0.12, 0.145, 0xffffff, 1.0)
    return m


def proto_stool():
    m = Mesh()
    cyl(m, 0, 0, 0.24, 0.0, 0.03, CHROME, A_BRASS, 12)
    cyl(m, 0, 0, 0.035, 0.03, 0.66, CHROME, A_BRASS, 8, top=False)
    cyl(m, 0, 0, 0.18, 0.3, 0.32, CHROME, A_BRASS, 12, top=True, bot=True)
    cyl(m, 0, 0, 0.21, 0.66, 0.76, LEATH, A_LEATHER, 14, bot=True, r1=0.22)
    m.box(-0.19, 0.19, 0.82, 1.06, -0.24, -0.18, LEATH, A_LEATHER)
    for sx in (-0.15, 0.15): m.box(sx - 0.015, sx + 0.015, 0.74, 0.84, -0.22, -0.19, CHROME, A_BRASS)
    return m


def proto_chair():
    m = Mesh()
    m.box(-0.24, 0.24, 0.44, 0.56, -0.24, 0.22, LEATH, A_LEATHER)
    for sx in (-0.2, 0.2):
        for sz in (-0.2, 0.18): m.box(sx - 0.025, sx + 0.025, 0.0, 0.44, sz - 0.025, sz + 0.025, WALNUT, A_WOOD)
    m.box(-0.23, 0.23, 0.56, 1.02, -0.28, -0.2, LEATH, A_LEATHER)
    m.box(-0.24, 0.24, 1.0, 1.05, -0.29, -0.19, WALNUT, A_WOOD)
    return m


# ── The room ─────────────────────────────────────────────────────────────────

def shell(m, lit):
    x0, x1, z0, z1 = IN['x0'], IN['x1'], IN['z0'], IN['z1']
    # Carpet (the telnet room has its own floor).
    T = TG
    for (a, b, c, d) in ((x0, T['x1'], z0, T['z0']), (T['x1'], x1, z0, z1)):
        m.face([(a, F + 0.012, c), (b, F + 0.012, c), (b, F + 0.012, d), (a, F + 0.012, d)], 0xffffff, A_CARPET, (0, 1, 0))
    # Walls: wainscot, a brass chair rail, wallpaper, a crown under the beams.
    def wall(ax, az, bx, bz, nx, nz, y1=CEIL, holes=()):
        yb = [(F, 1.05, WALNUT, A_WOOD), (1.05, 1.11, BRASS, A_BRASS), (1.11, 4.05, 0x7a1a22, A_PAPER), (4.05, 4.2, 0xd8c79a, A_PLAIN), (4.2, y1, 0xcfc0a0, A_PLAIN)]
        L = sqrt((bx - ax) ** 2 + (bz - az) ** 2)
        cuts = sorted(holes)
        for (ya, yb_, col, a) in yb:
            spans, s0 = [], 0.0
            for (h0, h1, hy) in cuts:
                if ya < hy: spans.append((s0, h0)); s0 = h1
            spans.append((s0, L))
            for (s, e) in spans:
                if e - s < 1e-3: continue
                p = lambda t, y: (ax + (bx - ax) * t / L, y, az + (bz - az) * t / L)
                m.face([p(s, ya), p(e, ya), p(e, yb_), p(s, yb_)], col, a, (nx, 0, nz))
            for (h0, h1, hy) in cuts:
                if ya < hy < yb_:
                    p = lambda t, y: (ax + (bx - ax) * t / L, y, az + (bz - az) * t / L)
                    m.face([p(h0, hy), p(h1, hy), p(h1, yb_), p(h0, yb_)], col, a, (nx, 0, nz))
    wall(x0, z0, x1, z0, 0, 1, holes=[(x0 * -1 - 4.0, x0 * -1 + 4.0, 3.4)])
    wall(x0, z1, x0, z0, 1, 0)
    wall(x1, z0, x1, z1, -1, 0)
    wall(x1, z1, x0, z1, 0, -1)
    # A runner over the vestibule's floor, and the doorway's head to the vestibule (its ceiling is at 3.4) and the jambs' returns.
    m.face([(-4.0, 3.4, z0), (4.0, 3.4, z0), (4.0, 3.4, z0 - 0.3), (-4.0, 3.4, z0 - 0.3)], 0xd8d0bc, A_PLAIN, (0, -1, 0))
    m.face([(-2.6, F + 0.035, 0.05), (2.6, F + 0.035, 0.05), (2.6, F + 0.035, z0), (-2.6, F + 0.035, z0)], 0xb06070, A_CARPET, (0, 1, 0))
    # The coffered ceiling: beams on a 4.6 x 4.4 m grid, a gold-leaf tray in each bay, four cans per bay.
    nx_, nz_ = 12, 9
    bw = 0.25
    xs = [x0 + (x1 - x0) * k / nx_ for k in range(nx_ + 1)]
    zs = [z0 + (z1 - z0) * k / nz_ for k in range(nz_ + 1)]
    for i in range(nx_):
        for j in range(nz_):
            a, b, c, d = xs[i] + bw, xs[i + 1] - bw, zs[j] + bw, zs[j + 1] - bw
            # Step up into the tray: a cove band, then the gold ceiling.
            e = 0.32
            m.face([(a, CEIL - 0.22, c), (b, CEIL - 0.22, c), (b, CEIL - 0.22, d), (a, CEIL - 0.22, d)], 0xe8dcc0, A_PLAIN, (0, -1, 0)) if False else None
            for (p0, p1, nn) in (((a, c), (b, c), (0, 0, 1)), ((b, c), (b, d), (-1, 0, 0)), ((b, d), (a, d), (0, 0, -1)), ((a, d), (a, c), (1, 0, 0))):
                m.face([(p0[0], BEAM_Y, p0[1]), (p1[0], BEAM_Y, p1[1]), (p1[0], CEIL - 0.2, p1[1]), (p0[0], CEIL - 0.2, p0[1])], 0xe4d6b4, A_PLAIN, nn)
            ins = [(a + e, c + e), (b - e, c + e), (b - e, d - e), (a + e, d - e)]
            outl = [(a, c), (b, c), (b, d), (a, d)]
            ring_poly(m, outl, ins, CEIL - 0.2, 0xe4d6b4, A_PLAIN, (0, -1, 0))
            skirt(m, ins, CEIL - 0.2, CEIL, 0x9a7a3a, A_GOLD, out=-1)
            m.face([(ins[0][0], CEIL, ins[0][1]), (ins[1][0], CEIL, ins[1][1]), (ins[2][0], CEIL, ins[2][1]), (ins[3][0], CEIL, ins[3][1])], 0xa88a4e, A_GOLD, (0, -1, 0))
            if T['x0'] - 0.1 <= a and b <= T['x1'] + 2.5 and c >= T['z0'] - 2.5: continue
            for fx in (0.3, 0.7):
                for fz in (0.3, 0.7):
                    cx_, cz_ = a + (b - a) * fx, c + (d - c) * fz
                    cyl(m, cx_, cz_, 0.16, CEIL - 0.21, CEIL - 0.2, 0xe9e6e0, A_PLAIN, 10, top=False, bot=True)
                    cyl(lit, cx_, cz_, 0.1, CEIL - 0.215, CEIL - 0.214, 0xfff1d8, 1.0, 10, top=False, bot=True, sides=False)
                    LAY['cans'].append([r2(cx_), r2(cz_)])
                    LIGHTS.append(('spot', (cx_, CEIL - 0.25, cz_), 34.0, (1.0, 0.86, 0.68)))
    # Beam soffits (one face per beam line, under the bays' edges).
    for x in xs:
        a, b = max(x0, x - bw), min(x1, x + bw)
        m.face([(a, BEAM_Y, z0), (b, BEAM_Y, z0), (b, BEAM_Y, z1), (a, BEAM_Y, z1)], 0x5a3420, A_WOOD, (0, -1, 0))
    for z in zs:
        a, b = max(z0, z - bw), min(z1, z + bw)
        m.face([(x0, BEAM_Y - 0.002, a), (x1, BEAM_Y - 0.002, a), (x1, BEAM_Y - 0.002, b), (x0, BEAM_Y - 0.002, b)], 0x5a3420, A_WOOD, (0, -1, 0))
    # The walls' top band between the beams and the trays is the wall's own; the beams meet the walls at BEAM_Y.


def chandelier(m, lit, x, z, r=1.0):
    """Where a crystal chandelier hangs (the game instances ck_p_chand there, scaled by r) and its light for the bake."""
    y = BEAM_Y - 0.15
    LAY['chand'].append([r2(x), r2(z), r2(r)])
    LIGHTS.append(('point', (x, y - 1.1, z), 260.0 * r, (1.0, 0.85, 0.62)))


A_CRYSTAL = 0.93   # ck_p_chand: a cut-glass drop (casinoInterior.ts sparkles it); 1.0 a lamp; 0.4 brass


def crystal(m, cx, cy, cz, rw, rh, rot=0.0, n=4, col=0xf4f8ff, a=A_CRYSTAL, top=None):
    """A cut drop: a bipyramid, n sides round the girdle, rw wide, rh above and below (top overrides the upper half)."""
    up = rh if top is None else top
    ring = [(cx + rw * cos(rot + 2 * pi * k / n), cy, cz + rw * sin(rot + 2 * pi * k / n)) for k in range(n)]
    T, Bt = (cx, cy + up, cz), (cx, cy - rh, cz)
    for k in range(n):
        p, q = ring[k], ring[(k + 1) % n]
        mx, mz = (p[0] + q[0]) / 2 - cx, (p[2] + q[2]) / 2 - cz
        m.face([p, q, T], col, a, (mx, rw * rw / max(up, 1e-3), mz))
        m.face([q, p, Bt], col, a, (mx, -rw * rw / max(rh, 1e-3), mz))


def proto_chand():
    """A crystal chandelier, r = 1, hanging from its origin (y down): a brass stem and crown, three tiers of hoops hung
    with strands of cut drops, candle lamps round the lowest hoop, a cluster of crystal round a glowing core, a finial."""
    m = Mesh()
    rnd = random.Random(7)
    cyl(m, 0, 0, 0.12, 0.42, 0.45, BRASS, A_BRASS, 12, top=False, bot=True)          # ceiling rose
    cyl(m, 0, 0, 0.022, -0.9, 0.42, BRASS, A_BRASS, 6, top=False)                     # stem
    cyl(m, 0, 0, 0.1, -0.95, -0.88, BRASS, A_BRASS, 10, bot=True)                    # crown
    tiers = ((1.0, -1.25, 0.13), (0.7, -1.05, 0.12), (0.42, -0.86, 0.11))
    for (rr, yy, step) in tiers:
        cyl(m, 0, 0, rr, yy - 0.025, yy, BRASS, A_BRASS, 28, top=False)               # the hoop
        cyl(m, 0, 0, rr - 0.012, yy - 0.025, yy, BRASS, A_BRASS, 28, top=False)
        for k in range(3):                                                             # arms back to the stem
            t = 2 * pi * (k + rr) / 3
            m.beam((0, yy + 0.18, 0), (rr * sin(t), yy - 0.01, rr * cos(t)), 0.018, 0.018, BRASS, A_BRASS)
        n = max(10, int(2 * pi * rr / step))
        for k in range(n):
            t = 2 * pi * (k + 0.5 * (rr < 0.5)) / n
            px, pz = rr * sin(t), rr * cos(t)
            long_ = 3 if k % 2 == 0 else 2
            yc = yy - 0.05
            for j in range(long_):
                w = 0.022 if j < long_ - 1 else 0.032
                crystal(m, px, yc - w, pz, w, w * (1.0 if j < long_ - 1 else 2.2), rot=rnd.random() * pi, n=4, top=w)
                yc -= w * (2.0 if j < long_ - 1 else 3.2) + 0.012
    # Swags: beads in a shallow loop between neighbouring strands on the outer hoop.
    rr, yy = 1.0, -1.25
    for k in range(12):
        t0, t1 = 2 * pi * k / 12, 2 * pi * (k + 1) / 12
        for j in range(1, 7):
            u = j / 7
            t = t0 + (t1 - t0) * u
            sag = 0.16 * sin(pi * u)
            crystal(m, rr * 1.01 * sin(t), yy - 0.03 - sag, rr * 1.01 * cos(t), 0.012, 0.012, rot=t, n=4)
    # Candle lamps on the outer hoop: a white sleeve and a warm flame bulb (lamps, alpha 1).
    for k in range(8):
        t = 2 * pi * (k + 0.5) / 8
        px, pz = 0.86 * sin(t), 0.86 * cos(t)
        cyl(m, px, pz, 0.03, -1.25, -1.07, BRASS, A_BRASS, 8, top=True, bot=True, r1=0.045)
        cyl(m, px, pz, 0.018, -1.07, -0.97, 0xfbf3e2, 1.0, 8, top=True)
        crystal(m, px, -0.93, pz, 0.022, 0.03, rot=t, n=6, col=0xffd7a0, a=1.0, top=0.05)
    # The core: a glowing column wrapped in a cluster of larger cut crystal, then a finial drop.
    cyl(m, 0, 0, 0.05, -1.45, -0.95, 0xffe4b8, 1.0, 10, bot=True)
    for k in range(18):
        t = 2 * pi * k / 6 + (k // 6) * 0.5
        yk = -1.0 - (k // 6) * 0.15
        crystal(m, 0.1 * sin(t), yk, 0.1 * cos(t), 0.045, 0.07, rot=t, n=6)
    crystal(m, 0, -1.55, 0, 0.07, 0.13, rot=0.3, n=8, top=0.06)
    crystal(m, 0, -1.78, 0, 0.035, 0.075, rot=0.1, n=6)
    return m


BANK_NAMES = ['PENNY PALACE', 'LUCKY LINT', 'JACKPOT JUNCTION', 'TIN CAN TREASURE', 'WILD WALLET', 'DOUBLE DIME',
              'NICKEL NIGHTS', 'BOTTLE CAP BONANZA', 'QUARTER MOON', 'PIGGY BANK']
TOP_COLS = [0xff3b3b, 0xffb020, 0x37d0ff, 0xb45cff, 0x3bff7a, 0xff5cc8, 0xffe14a, 0xff7a2a, 0x5c8bff, 0x2affd8]


def slot_bank(m, lit, cx, cz, n, kind, tag, bank_i):
    pitch = 0.78
    L = n * pitch
    col = TOP_COLS[bank_i % len(TOP_COLS)] if kind == 'slots' else 0x4a7dff
    name = BANK_NAMES[bank_i % len(BANK_NAMES)] if kind == 'slots' else 'VIDEO POKER'
    for side in (-1, 1):
        h = 0.0 if side > 0 else pi
        for i in range(n):
            x = cx - L / 2 + (i + 0.5) * pitch
            z = cz + side * 0.375
            tile = (bank_i * 3 + i) % 7 if kind == 'slots' else 7
            LAY['props']['slot'].append([r2(x), r2(z), r2(h), tile, col])
            zs = cz + side * 1.33
            LAY['props']['stool'].append([r2(x), r2(zs), r2(h + pi)])
            sid = f'{tag}-{"s" if side > 0 else "n"}{i + 1}'
            seat(sid, kind, x, zs, h + pi, [x + 0.45 * side, 2.15, zs + side * 1.25, x, 1.38, z + side * 0.1], f'{name} #{i + 1}' if kind == 'slots' else f'Video poker #{i + 1}')
    # End caps, a spine between the toppers, the bank's lit header on both faces.
    for sx in (-1, 1):
        ex = cx + sx * (L / 2 + 0.09)
        m.box(ex - 0.09, ex + 0.09, F, F + 2.35, cz - 0.78, cz + 0.78, 0x2a1418, A_PLAIN)
        m.box(ex - 0.1, ex + 0.1, F + 1.1, F + 1.14, cz - 0.79, cz + 0.79, BRASS, A_BRASS)
    m.box(cx - L / 2, cx + L / 2, F + 2.3, F + 2.42, cz - 0.08, cz + 0.08, 0x1a1416, A_PLAIN)
    m.box(cx - L / 2 - 0.18, cx + L / 2 + 0.18, F + 2.42, F + 2.86, cz - 0.16, cz + 0.16, 0x160f12, A_PLAIN)
    for side in (-1, 1):
        zf = cz + side * 0.165
        text_into(lit, name, 0.26, L * 0.9, lambda x, y, z, side=side, zf=zf: (cx + side * x, F + 2.64 + y, zf + side * z * 0.4), col, col, 1.0, 0.0, 1)
        for k in range(int(L / 0.18)):
            bx = cx - L / 2 + 0.09 + k * 0.18
            for by in (F + 2.45, F + 2.83):
                zq = zf + side * 0.006
                lit.face([(bx - 0.025, by - 0.025, zq), (bx + 0.025, by - 0.025, zq), (bx + 0.025, by + 0.025, zq), (bx - 0.025, by + 0.025, zq)], 0xfff1c8, 0.25 * (1 + k % 3), (0, 0, side))
    solid(cx - L / 2 - 0.2, cz - 0.8, cx + L / 2 + 0.2, cz + 0.8, 2.9)
    LIGHTS.append(('area', (cx, F + 2.95, cz), 18.0 * n / 7, tuple(lin(col))))


def felt_top(m, outline, y, felt, rail_w=0.12):
    """Felt inside an outline, a padded leather rail round it, a wood apron down to y - 0.2."""
    n = len(outline)
    cx = sum(p[0] for p in outline) / n; cz = sum(p[1] for p in outline) / n
    inner = []
    for (x, z) in outline:
        dx, dz = cx - x, cz - z; d = max(1e-6, sqrt(dx * dx + dz * dz))
        inner.append((x + dx / d * rail_w, z + dz / d * rail_w))
    m.face([(x, y, z) for (x, z) in inner], felt, A_FELT, (0, 1, 0))
    ring_poly(m, outline, inner, y + 0.07, LEATH, A_LEATHER)
    skirt(m, inner, y, y + 0.07, LEATH, A_LEATHER, out=-1)
    skirt(m, outline, y - 0.2, y + 0.07, WALNUT, A_WOOD)
    return inner


def halfmoon(m, lit, x, z, h, R, n_seats, kind, tag, felt=FELT_G, title=''):
    sub, sl = Mesh(), Mesh()
    zc = -0.45
    arc = [(R * sin(t), zc + R * cos(t)) for t in [(-pi / 2 + pi * k / 24) for k in range(25)]]
    outline = arc + [(-R, zc - 0.05)][:0]
    felt_top(sub, outline[::-1], 0.78, felt)
    sub.box(-0.3, 0.3, 0.0, 0.58, zc + 0.1, zc + 0.6, WALNUT, A_WOOD)
    # Dealer's chip rack and the shoe; betting circles on the felt.
    sub.box(-0.45, 0.45, 0.78, 0.83, zc + 0.04, zc + 0.24, 0x2a2a2a, A_PLAIN)
    for k in range(10):
        cc = [0xd02020, 0x1d8a2a, 0x202020, 0x2050c0, 0xe0e0e0][k % 5]
        sub.box(-0.42 + k * 0.085, -0.36 + k * 0.085, 0.83, 0.86, zc + 0.07, zc + 0.21, cc, A_PLAIN)
    sub.box(0.55, 0.75, 0.78, 0.9, zc + 0.12, zc + 0.32, 0xb42020, A_PLAIN)
    fn = place(x, z, h)
    seats_out = []
    for k in range(n_seats):
        t = -pi / 2 * 0.72 + pi * 0.72 * k / max(1, n_seats - 1)
        bx, bz = (R - 0.32) * sin(t), zc + (R - 0.32) * cos(t)
        cyl(sub, bx, bz, 0.11, 0.781, 0.785, 0xd8d8b8 if kind != 'baccarat' else 0xe0c060, A_FELT, 14, sides=False)
        cxl, czl = (R + 0.42) * sin(t), zc + (R + 0.42) * cos(t)
        wx, _, wz = fn(cxl, 0, czl)
        hh = h + t + pi
        LAY['props']['chair'].append([r2(wx), r2(wz), r2(hh)])
        sid = f'{tag}-{k + 1}'
        tcx, _, tcz = fn(0, 0, zc + 0.35)
        seat(sid, kind, wx, wz, hh, table_cam(tcx, tcz, wx, wz, 1.5, 2.75, 0.7), title)
        seats_out.append((sid, wx, wz, hh))
    merge(m, sub, fn)
    # The dealer: standing behind the straight side.
    dx, _, dz = fn(0, 0, zc - 0.55)
    LAY['folk'].append({'x': r2(dx), 'z': r2(dz), 'h': r2(h), 'pose': 'stand', 'role': 'dealer'})
    # Solid: the table's box round the arc.
    pts = [fn(px, 0, pz) for (px, pz) in outline] + [fn(-R, 0, zc - 0.1), fn(R, 0, zc - 0.1)]
    solid(min(p[0] for p in pts), min(p[2] for p in pts), max(p[0] for p in pts), max(p[2] for p in pts), 0.95)
    # A lamp over each table.
    LIGHTS.append(('point', fn(0, 2.6, zc + 0.4), 70.0, (1.0, 0.9, 0.75)))
    return seats_out


def roulette(m, lit, x, z, h):
    sub = Mesh()
    pts = [(x_ + 0.18, z_) for (x_, z_) in rrect(1.17, 0.6, 0.2)]
    felt_top(sub, [(p[0], p[1]) for p in pts], 0.78, FELT_G)
    # The number layout: 3 x 12, red and black; the zeros green.
    reds = {1, 3, 5, 7, 9, 12, 14, 16, 18, 19, 21, 23, 25, 27, 30, 32, 34, 36}
    for c in range(12):
        for r in range(3):
            nn = c * 3 + (3 - r)
            x0, z0 = -0.35 + c * 0.11, -0.3 + r * 0.17
            sub.face([(x0 + 0.005, 0.782, z0 + 0.005), (x0 + 0.105, 0.782, z0 + 0.005), (x0 + 0.105, 0.782, z0 + 0.165), (x0 + 0.005, 0.782, z0 + 0.165)][::-1], 0xb81c1c if nn in reds else 0x111111, A_FELT, (0, 1, 0))
    sub.face([(-0.5, 0.782, -0.3), (-0.36, 0.782, -0.3), (-0.36, 0.782, 0.21), (-0.5, 0.782, 0.21)][::-1], 0x0d7a2a, A_FELT, (0, 1, 0))
    for k in range(3):
        sub.face([(-0.35 + k * 0.44, 0.782, 0.23), (0.08 + k * 0.44, 0.782, 0.23), (0.08 + k * 0.44, 0.782, 0.34), (-0.35 + k * 0.44, 0.782, 0.34)][::-1], 0x1f6b3a if k % 2 else 0x247a44, A_FELT, (0, 1, 0))
    # The wheel at the west end: wooden bowl, the pocket ring, the chrome turret.
    wx = -1.45
    sub.box(wx - 0.5, wx + 0.5, 0.0, 0.78, -0.5, 0.5, WALNUT, A_WOOD)
    cyl(sub, wx, 0, 0.5, 0.78, 0.92, CHERRY, A_WOOD, 28, top=False)
    cyl(sub, wx, 0, 0.5, 0.92, 0.92, CHERRY, A_WOOD, 28, top=True, sides=False, r1=0.5)
    for k in range(38):
        t0, t1 = 2 * pi * k / 38, 2 * pi * (k + 1) / 38
        colr = 0x0d7a2a if k in (0, 19) else (0xb81c1c if k % 2 else 0x111111)
        for (ra, rb, yy) in ((0.42, 0.3, 0.925),):
            sub.face([(wx + ra * sin(t0), yy, ra * cos(t0)), (wx + ra * sin(t1), yy, ra * cos(t1)), (wx + rb * sin(t1), yy - 0.02, rb * cos(t1)), (wx + rb * sin(t0), yy - 0.02, rb * cos(t0))], colr, A_PLAIN, (0, 1, 0))
    cyl(sub, wx, 0, 0.3, 0.9, 0.96, 0x8a6a3a, A_BRASS, 20, r1=0.12)
    cyl(sub, wx, 0, 0.03, 0.96, 1.06, CHROME, A_BRASS, 8)
    for k in range(4):
        t = pi / 2 * k
        sub.box(wx + 0.12 * sin(t) - 0.012, wx + 0.12 * sin(t) + 0.012, 1.02, 1.035, 0.12 * cos(t) - 0.012, 0.12 * cos(t) + 0.012, CHROME, A_BRASS)
    sub.box(-0.4, 1.1, 0.0, 0.58, -0.25, 0.25, WALNUT, A_WOOD)
    fn = place(x, z, h)
    merge(m, sub, fn)
    for k, lx in enumerate((-0.2, 0.35, 0.9)):
        wx2, _, wz2 = fn(lx, 0, 1.05)
        LAY['props']['chair'].append([r2(wx2), r2(wz2), r2(h + pi)])
        tcx, _, tcz = fn(0.2, 0, 0)
        tx2, _, tz2 = fn(-0.5, 0, 0)
        seat(f'roul-{k + 1}', 'roulette', wx2, wz2, h + pi, table_cam(tx2, tz2, wx2, wz2, 1.5, 2.8, 0.7), 'American roulette')
    dx, _, dz = fn(-0.3, 0, -1.0)
    LAY['folk'].append({'x': r2(dx), 'z': r2(dz), 'h': r2(h), 'pose': 'stand', 'role': 'dealer'})
    pts = [fn(px, 0, pz) for (px, pz) in ((-1.95, -0.6), (1.35, -0.6), (1.35, 0.6), (-1.95, 0.6))]
    solid(min(p[0] for p in pts), min(p[2] for p in pts), max(p[0] for p in pts), max(p[2] for p in pts), 1.0)
    LIGHTS.append(('point', fn(0, 2.6, 0), 80.0, (1.0, 0.9, 0.75)))


def craps(m, lit, x, z, h):
    sub = Mesh()
    W, D = 1.9, 0.85
    outline = rrect(W, D, 0.35)
    sub.face([(px, 0.64, pz) for (px, pz) in outline[::-1]], FELT_G, A_FELT, (0, 1, 0))
    inner = [(px * 0.97, pz * 0.93) for (px, pz) in outline]
    skirt(sub, outline, 0.64, 0.98, 0x2c5c34, A_FELT, out=-1)
    ring_poly(sub, [(px * 1.06, pz * 1.12) for (px, pz) in outline], outline, 0.98, LEATH, A_LEATHER)
    skirt(sub, [(px * 1.06, pz * 1.12) for (px, pz) in outline], 0.55, 0.98, WALNUT, A_WOOD)
    sub.box(-1.4, 1.4, 0.0, 0.55, -0.5, 0.5, WALNUT, A_WOOD)
    # Pass line and field markings.
    for (a, b, c, d, col) in ((-1.6, 1.6, 0.48, 0.56, 0xf0f0e0), (-0.9, 0.9, -0.1, 0.25, 0x2a7a44), (-1.6, -1.3, -0.5, 0.5, 0x2a7a44), (1.3, 1.6, -0.5, 0.5, 0x2a7a44)):
        sub.face([(a, 0.642, c), (b, 0.642, c), (b, 0.642, d), (a, 0.642, d)][::-1], col, A_FELT, (0, 1, 0))
    fn = place(x, z, h)
    merge(m, sub, fn)
    for k, lx in enumerate((-1.1, -0.35, 0.4, 1.15)):
        wx2, _, wz2 = fn(lx, 0, 1.4)
        tcx, _, tcz = fn(lx * 0.5, 0, 0)
        seat(f'craps-{k + 1}', 'craps', wx2, wz2, h + pi, [wx2 + (wx2 - tcx) * 0.5, 2.3, wz2 + (wz2 - tcz) * 0.7, tcx, 0.7, tcz], 'Craps')
    for lx in (-0.5, 0.5):
        dx, _, dz = fn(lx, 0, -1.25)
        LAY['folk'].append({'x': r2(dx), 'z': r2(dz), 'h': r2(h), 'pose': 'stand', 'role': 'dealer'})
    pts = [fn(px, 0, pz) for (px, pz) in ((-W * 1.06, -D * 1.12), (W * 1.06, -D * 1.12), (W * 1.06, D * 1.12), (-W * 1.06, D * 1.12))]
    solid(min(p[0] for p in pts), min(p[2] for p in pts), max(p[0] for p in pts), max(p[2] for p in pts), 1.05)
    LIGHTS.append(('point', fn(0, 2.6, 0), 90.0, (1.0, 0.9, 0.75)))


def poker(m, lit, x, z, h):
    sub = Mesh()
    outline = [(1.4 * sin(2 * pi * k / 32), 0.75 * cos(2 * pi * k / 32)) for k in range(32)][::-1]
    felt_top(sub, outline, 0.78, FELT_B)
    sub.box(-0.5, 0.5, 0.0, 0.58, -0.3, 0.3, WALNUT, A_WOOD)
    fn = place(x, z, h)
    merge(m, sub, fn)
    for k in range(8):
        t = 2 * pi * (k + 0.5) / 8
        wx2, _, wz2 = fn(1.85 * sin(t), 0, 1.15 * cos(t))
        LAY['props']['chair'].append([r2(wx2), r2(wz2), r2(h + t + pi)])
    pts = [fn(px, 0, pz) for (px, pz) in outline]
    solid(min(p[0] for p in pts), min(p[2] for p in pts), max(p[0] for p in pts), max(p[2] for p in pts), 0.95)
    LIGHTS.append(('point', fn(0, 2.6, 0), 70.0, (1.0, 0.9, 0.75)))
    # A private game in progress: chips in front of each place, five cards on the board, the pot, a dealer button.
    d = Mesh(); rnd = random.Random(52); T = 0.781
    for k in range(8):
        t = 2 * pi * (k + 0.5) / 8
        bx, bz = 1.02 * sin(t), 0.52 * cos(t)
        for j in range(1 + rnd.randrange(3)):
            col = [0xc8202a, 0x23874a, 0x1c1c1c, 0x2050c0, 0xe8e4da][rnd.randrange(5)]
            ox, oz = bx + 0.06 * j * cos(t), bz - 0.06 * j * sin(t)
            hgt = 0.012 * (2 + rnd.randrange(6))
            cyl(d, ox, oz, 0.02, T, T + hgt, col, A_PLAIN, 10)
        for c in range(2):                                                   # her two cards, face down
            cx_, cz_ = 0.78 * sin(t) + c * 0.05 * cos(t), 0.38 * cos(t) - c * 0.05 * sin(t)
            d.box(cx_ - 0.03, cx_ + 0.03, T, T + 0.002, cz_ - 0.045, cz_ + 0.045, 0x9c1a1f, A_PLAIN)
    for c in range(5):                                                       # the board
        cx_ = -0.26 + c * 0.13
        d.box(cx_ - 0.045, cx_ + 0.045, T, T + 0.002, -0.07, 0.07, 0xf6f1e4, A_PLAIN)
        d.box(cx_ - 0.02, cx_ + 0.02, T + 0.002, T + 0.003, -0.03, 0.03, [0xc01820, 0x111111][c % 2], A_PLAIN)
    for j in range(6):                                                       # the pot
        cyl(d, 0.05 * cos(j * 1.1), 0.18 + 0.05 * sin(j * 1.1), 0.02, T, T + 0.012 * (2 + j % 4), [0xc8202a, 0x23874a, 0x1c1c1c][j % 3], A_PLAIN, 10)
    cyl(d, -0.5, 0.25, 0.035, T, T + 0.01, 0xf8f8f8, A_PLAIN, 12)               # dealer button
    d.box(0.95, 1.05, T, T + 0.13, -0.05, 0.05, 0x1a1a1a, A_PLAIN)            # placard stand
    d.face([(0.88, T + 0.1, 0.051), (1.12, T + 0.1, 0.051), (1.12, T + 0.25, 0.051), (0.88, T + 0.25, 0.051)], BRASS, A_BRASS, (0, 0, 1))
    text_into(d, 'PRIVATE GAME', 0.03, 0.22, lambda x, y, z: (1.0 + x, T + 0.19 + y, 0.053 + z * 0.1), 0x2a1a0a, 0x2a1a0a, A_PLAIN, 0.0, 1)
    text_into(d, "HOLD'EM", 0.04, 0.2, lambda x, y, z: (1.0 + x, T + 0.14 + y, 0.053 + z * 0.1), 0x2a1a0a, 0x2a1a0a, A_PLAIN, 0.0, 1)
    merge(m, d, fn)
    chairs = LAY['props']['chair'][-8:]
    for n, k in enumerate((0, 2, 4, 5, 7)):                                   # the player's places (Texas Hold'em, game/casino/poker.ts)
        qx, qz, qh = chairs[k]
        ux, uz = qx - x, qz - z
        ul = (ux * ux + uz * uz) ** 0.5
        seat(f'pk-{n + 1}', 'poker', qx, qz, qh, [qx + ux / ul, 2.75, qz + uz / ul, x, 0.7, z], "Texas Hold'em")
    dx, _, dz = fn(0, 0, -1.2)
    LAY['folk'].append({'x': r2(dx), 'z': r2(dz), 'h': r2(h), 'pose': 'stand', 'role': 'dealer'})
    for k in (1, 3, 6):
        cx_, cz_, ch_ = chairs[k]
        LAY['folk'].append({'x': cx_, 'z': cz_, 'h': ch_, 'pose': 'sit', 'y': 0.56, 'role': 'patron'})


def big_wheel(m, lit, x, z, h):
    sub, sl = Mesh(), Mesh()
    yc, R = 2.55, 1.25
    cols = [0xf2c230, 0x2a8ad8, 0xd83a3a, 0x3ab85a, 0xa25ad8, 0xf28a30]
    n = 54
    for k in range(n):
        t0, t1 = 2 * pi * k / n, 2 * pi * (k + 1) / n
        sub.face([(0, yc, 0.12), (R * sin(t0), yc + R * cos(t0), 0.12), (R * sin(t1), yc + R * cos(t1), 0.12)], cols[(k * 7) % 6] if k else 0x111111, A_PLAIN, (0, 0, 1))
        sub.face([(R * 0.98 * sin(t0), yc + R * 0.98 * cos(t0), 0.125), (R * 0.98 * sin(t0) + 0.012 * cos(t0), yc + R * 0.98 * cos(t0) - 0.012 * sin(t0), 0.125), (0.012 * cos(t0), yc - 0.012 * sin(t0), 0.125), (0, yc, 0.125)], 0xd8d8d8, A_BRASS, (0, 0, 1))
    for k in range(48):
        t0, t1 = 2 * pi * k / 48, 2 * pi * (k + 1) / 48
        for (ra, rb, zz) in ((R, R + 0.12, 0.13),):
            sub.face([(ra * sin(t0), yc + ra * cos(t0), zz), (rb * sin(t0), yc + rb * cos(t0), zz), (rb * sin(t1), yc + rb * cos(t1), zz), (ra * sin(t1), yc + ra * cos(t1), zz)][::-1], BRASS, A_BRASS, (0, 0, 1))
        sub.face([(R * sin(t0), yc + R * cos(t0), 0.0), (R * sin(t1), yc + R * cos(t1), 0.0), (R * sin(t1), yc + R * cos(t1), 0.13), (R * sin(t0), yc + R * cos(t0), 0.13)], 0x2a2420, A_PLAIN, (sin(t0), cos(t0), 0))
        tt = (t0 + t1) / 2
        bx, by = (R + 0.06) * sin(tt), yc + (R + 0.06) * cos(tt)
        sl.box(bx - 0.025, bx + 0.025, by - 0.025, by + 0.025, 0.13, 0.16, 0xfff1c8, 0.25 * (1 + k % 3))
    cyl(sub, 0, 0, 0.13, 0, 0, BRASS, A_BRASS, 1, top=False, sides=False)
    sub.box(-0.12, 0.12, yc - 0.12, yc + 0.12, 0.12, 0.2, BRASS, A_BRASS)
    sub.box(-0.18, 0.18, 0.0, yc - 1.1, -0.3, -0.05, 0x2a2420, A_PLAIN)
    sub.box(-0.9, 0.9, 0.0, 0.12, -0.5, 0.3, 0x2a2420, A_PLAIN)
    sl.face([(-0.12, yc + R + 0.35, 0.18), (0.12, yc + R + 0.35, 0.18), (0.0, yc + R + 0.05, 0.18)], 0xff3030, 1.0, (0, 0, 1))
    sub.box(-0.9, 0.9, 0.12, 0.98, -0.45, 0.35, 0x3a1a14, A_WOOD)
    sub.box(-0.95, 0.95, 0.98, 1.03, -0.5, 0.4, BRASS, A_BRASS)
    fn = place(x, z, h)
    merge(m, sub, fn); merge(lit, sl, fn)
    text_into(lit, 'BIG WHEEL', 0.3, 1.6, lambda tx, ty, tz: fn(tx, yc + R + 0.62 + ty, 0.15 + tz * 0.3), 0xffd040, 0xffd040, 1.0, 0.0, 1)
    sx, _, sz = fn(0, 0, 1.9)
    seat('wheel-1', 'wheel', sx, sz, h + pi, [fn(0, 0, 3.6)[0], 1.9, fn(0, 0, 3.6)[2], fn(0, 0, 0)[0], 2.4, fn(0, 0, 0)[2]], 'The Big Wheel')
    dx, _, dz = fn(1.3, 0, 0.6)
    LAY['folk'].append({'x': r2(dx), 'z': r2(dz), 'h': r2(h), 'pose': 'stand', 'role': 'dealer'})
    pts = [fn(px, 0, pz) for (px, pz) in ((-1.0, -0.55), (1.0, -0.55), (1.0, 0.45), (-1.0, 0.45))]
    solid(min(p[0] for p in pts), min(p[2] for p in pts), max(p[0] for p in pts), max(p[2] for p in pts), 4.0)
    LIGHTS.append(('point', fn(0, yc, 1.6), 90.0, (1.0, 0.85, 0.6)))


def cage(m, lit):
    x0, x1, z0, z1 = 23.6, IN['x1'], 26.0, 37.0
    m.box(x0, x0 + 0.5, F, F + 1.1, z0, z1, CHERRY, A_WOOD, skip='b')
    m.box(x0 - 0.05, x0 + 0.55, F + 1.1, F + 1.15, z0, z1, 0x2a2420, A_PLAIN)
    for zz in (z0, z1):
        m.box(x0, x1, F, F + 3.2, zz - 0.15, zz + 0.15, 0x3a1a14, A_WOOD)
    m.box(x0, x0 + 0.5, F + 2.65, F + 3.3, z0, z1, 0x3a1a14, A_WOOD)
    m.box(x0 - 0.06, x0, F + 2.6, F + 2.66, z0, z1, BRASS, A_BRASS)
    windows = [28.2, 30.7, 33.2, 35.7]
    zz = z0 + 0.25
    while zz < z1 - 0.2:
        if not any(abs(zz - w) < 0.55 for w in windows):
            m.box(x0 + 0.2, x0 + 0.23, F + 1.15, F + 2.6, zz - 0.012, zz + 0.012, BRASS, A_BRASS)
        zz += 0.13
    for w in windows:
        m.box(x0 + 0.18, x0 + 0.25, F + 1.15, F + 1.2, w - 0.55, w + 0.55, BRASS, A_BRASS)
        m.box(x0 + 0.18, x0 + 0.25, F + 2.0, F + 2.05, w - 0.55, w + 0.55, BRASS, A_BRASS)
        LAY['folk'].append({'x': r2(x0 + 1.1), 'z': r2(w), 'h': r2(-pi / 2), 'pose': 'stand', 'role': 'cashier'} if w in (28.2, 33.2) else None) if w in (28.2, 33.2) else None
    LAY['folk'] = [f for f in LAY['folk'] if f]
    lit.face([(x1 - 0.02, F + 0.9, z0 + 0.2), (x1 - 0.02, F + 0.9, z1 - 0.2), (x1 - 0.02, F + 3.1, z1 - 0.2), (x1 - 0.02, F + 3.1, z0 + 0.2)], 0xb89060, 1.0, (-1, 0, 0))
    text_into(lit, 'CASHIER', 0.42, 3.2, lambda x, y, z: (x0 - 0.01 - z * 0.3, F + 2.97 + y, (z0 + z1) / 2 + x), 0xffd27a, 0xffd27a, 1.0, 0.0, 1)
    solid(x0, z0 - 0.15, x1, z1 + 0.15, 3.5)
    LIGHTS.append(('area', (x0 + 1.5, F + 2.9, (z0 + z1) / 2), 140.0, (1.0, 0.85, 0.65)))


def bar(m, lit):
    x0, x1, zf, zb = -12.0, 8.0, 38.6, 39.4
    m.box(x0, x1, F, F + 1.02, zf, zb, CHERRY, A_WOOD, skip='b')
    for xx in [x0 + 0.6 * k for k in range(int((x1 - x0) / 0.6) + 1)]:
        m.box(xx - 0.02, xx + 0.02, F + 0.1, F + 0.95, zf - 0.02, zf, 0x3a1a14, A_WOOD)
    m.box(x0 - 0.1, x1 + 0.1, F + 1.02, F + 1.1, zf - 0.12, zb + 0.05, 0x1c1a1a, A_BRASS)
    m.box(x0, x1, F + 0.18, F + 0.22, zf - 0.32, zf - 0.28, BRASS, A_BRASS)
    for xx in range(int(x0), int(x1) + 1, 2):
        m.box(xx - 0.02, xx + 0.02, F, F + 0.2, zf - 0.32, zf - 0.28, BRASS, A_BRASS)
    # The back bar: cabinets, lit shelves of bottles, a mirror band.
    zw = IN['z1']
    m.box(x0, x1, F, F + 0.95, zw - 0.6, zw, CHERRY, A_WOOD, skip='b')
    m.box(x0 - 0.05, x1 + 0.05, F + 0.95, F + 1.0, zw - 0.65, zw, 0x1c1a1a, A_BRASS)
    lit.face([(x0, F + 1.0, zw - 0.02), (x1, F + 1.0, zw - 0.02), (x1, F + 2.25, zw - 0.02), (x0, F + 2.25, zw - 0.02)][::-1], 0xd89a50, 1.0, (0, 0, -1))
    rnd = random.Random(11)
    bcols = [0x3a6a2a, 0x7a4a1a, 0xd0c8b0, 0x2a3a6a, 0x8a2a1a, 0xc89a3a, 0x1a1a1a]
    for sy in (F + 1.0, F + 1.45, F + 1.9):
        m.box(x0, x1, sy - 0.03, sy, zw - 0.35, zw - 0.02, 0x9a7a4a, A_BRASS)
        xx = x0 + 0.1
        while xx < x1 - 0.1:
            w = rnd.uniform(0.06, 0.09); hh = rnd.uniform(0.25, 0.36)
            c = bcols[rnd.randrange(len(bcols))]
            m.box(xx, xx + w, sy, sy + hh * 0.7, zw - 0.25, zw - 0.25 + w, c, A_PLAIN)
            m.box(xx + w * 0.3, xx + w * 0.7, sy + hh * 0.7, sy + hh, zw - 0.25 + w * 0.3, zw - 0.25 + w * 0.7, c, A_PLAIN)
            xx += w + rnd.uniform(0.02, 0.08)
    m.box(x0, x1, F + 2.25, F + 2.4, zw - 0.4, zw, 0x3a1a14, A_WOOD)
    for k in range(int((x1 - x0) / 1.0)):
        sx = x0 + 0.5 + k * 1.0
        LAY['props']['stool'].append([r2(sx), r2(zf - 0.55), 0.0])
        if k % 5 == 2:
            LAY['folk'].append({'x': r2(sx), 'z': r2(zf - 0.55), 'h': 0.0, 'pose': 'sit', 'y': 0.76, 'role': 'patron'})
    LAY['folk'].append({'x': -3.0, 'z': 40.6, 'h': r2(pi), 'pose': 'stand', 'role': 'bartender'})
    for px in (-9.0, -4.5, 0.0, 4.5):
        cyl(m, px, 39.0, 0.012, 3.0, BEAM_Y, 0x222222, A_PLAIN, 4, top=False)
        cyl(m, px, 39.0, 0.22, 2.75, 3.0, 0x7a1a12, A_PLAIN, 14, r1=0.06, bot=False)
        cyl(lit, px, 39.0, 0.2, 2.749, 2.75, 0xffd8a0, 1.0, 14, sides=False, top=False, bot=True)
        LIGHTS.append(('point', (px, 2.6, 39.0), 45.0, (1.0, 0.8, 0.55)))
    solid(x0 - 0.1, zf - 0.12, x1 + 0.1, zb + 0.05, 1.15)
    solid(x0, zw - 0.65, x1, zw, 2.4)
    # The public board above the back bar: a brass frame; the screen is its own object.
    bx0, bx1, by0, by1 = -7.0, 3.0, F + 2.55, F + 3.95
    for (a, b, c, d) in ((bx0 - 0.12, bx1 + 0.12, by0 - 0.12, by0), (bx0 - 0.12, bx1 + 0.12, by1, by1 + 0.12), (bx0 - 0.12, bx0, by0, by1), (bx1, bx1 + 0.12, by0, by1)):
        m.box(a, b, c, d, zw - 0.12, zw, BRASS, A_BRASS)
    LAY['board'] = {'x0': bx0, 'x1': bx1, 'y0': r2(by0), 'y1': r2(by1), 'z': r2(zw - 0.06)}
    seat('board', 'board', -2.0, 36.6, 0.0, [-2.0, 1.85, 35.2, -2.0, 3.1, 43.5], 'The board')


def keno(m, lit):
    zw = IN['z1']
    kx0, kx1, ky0, ky1 = 15.5, 22.5, F + 1.8, F + 3.7
    m.box(kx0 - 0.15, kx1 + 0.15, ky0 - 0.15, ky1 + 0.15, zw - 0.1, zw, 0x161214, A_PLAIN)
    lit.face([(kx0, ky0, zw - 0.105), (kx1, ky0, zw - 0.105), (kx1, ky1, zw - 0.105), (kx0, ky1, zw - 0.105)][::-1], 0x101820, 1.0, (0, 0, -1))
    rnd = random.Random(80)
    hot = set(rnd.sample(range(80), 20))
    for k in range(80):
        r, c = k // 10, k % 10
        x = kx0 + 0.6 + c * 0.6; y = ky1 - 0.45 - r * 0.18
        if r >= 4: y -= 0.12
        lit.face([(x - 0.2, y - 0.06, zw - 0.11), (x + 0.2, y - 0.06, zw - 0.11), (x + 0.2, y + 0.06, zw - 0.11), (x - 0.2, y + 0.06, zw - 0.11)][::-1], 0xffd040 if k in hot else 0x30384a, 1.0, (0, 0, -1))
    text_into(lit, 'KENO', 0.28, 2.0, lambda x, y, z: (19.0 - x, ky1 - 0.1 + y, zw - 0.11 - z * 0.3), 0xff5050, 0xff5050, 1.0, 0.0, 1)
    for k, kx in enumerate((16.0, 17.6, 19.2, 20.8)):
        LAY['props']['chair'].append([kx, 39.6, 0.0])
        m.box(kx - 0.35, kx + 0.35, F + 0.7, F + 0.74, 40.0, 40.5, CHERRY, A_WOOD)
        m.box(kx - 0.03, kx + 0.03, F, F + 0.7, 40.2, 40.3, 0x222222, A_PLAIN)
        seat(f'keno-{k + 1}', 'keno', kx, 39.6, 0.0, [kx - 0.2, 1.8, 38.2, 19.0, 2.6, zw], 'Keno lounge')
        solid(kx - 0.35, 40.0, kx + 0.35, 40.5, 0.76)
    solid(kx0 - 0.15, zw - 0.1, kx1 + 0.15, zw, 4.0)


POSTERS = {
    'LIGHT CYCLES': (['............', '.g...g...g..', '....cccc....', '....c..c....', 'gggcc..cgggg', '...c...c....',
                      '...c...cccc.', '.g.c.g...gc.', '...C......c.', '....ooooo.c.', '....o...o.C.', 'gggggo..oggg',
                      '.....o..o...', '.....O..O...'],
                     {'.': 0x05060c, 'g': 0x16305a, 'c': 0x2ee6ff, 'C': 0xd8fbff, 'o': 0xff8a1a, 'O': 0xffe0b0}, 0x05060c, 0x2ee6ff),
    'BATTLESHIP': (['nnnnnnnnnnnn', 'nwnnnnnnwnnn', 'nnnnrnnnnnnn', 'nnnnnnnnnWnn', 'nnnsnnnnnnnn', 'nnsssnnnnnnn',
                    'nnsssssssnnn', 'nssssssssssn', 'nwwwwwwwwwwn', 'nnnnwnnnnwnn', 'nnWnnnnnrnnn', 'nnnnnnnnnnnn'],
                   {'n': 0x0e2a55, 'w': 0x2f63a8, 's': 0x9aa3ad, 'r': 0xe52b2b, 'W': 0xf2f2f2}, 0x0e2a55, 0xf2f2f2),
    'CONNECT FOUR': (['bbbbbbbbb', 'bkkkkkkkb', 'bkkkykkkb', 'bkkkrykkb', 'bkkyrrkkb', 'bkyrryrkb', 'byrryyryb', 'bbbbbbbbb'],
                     {'b': 0x1d4fc4, 'k': 0x0a0f1e, 'r': 0xe0262b, 'y': 0xffd21f}, 0xfff6dc, 0x1d4fc4),
    "LIAR'S DICE": (['............', '.wwww..wwww.', '.wkww..wwkw.', '.wwww..wkww.', '.wwkw..wwww.', '.wwww..kwww.',
                     '............', '...rrrrrr...', '..rrrrrrrr..', '..r.rr.rrr..', '...rrrrrr...', '............'],
                    {'.': 0x2a0b3a, 'w': 0xf4f0e6, 'k': 0x111111, 'r': 0xb3141b}, 0x2a0b3a, 0xffcf3a),
}


def poster(m, title, ox, oy, oz, rx, rz, nx, nz, w=0.62, h=0.9):
    """A pixel-art game poster on a wall: frame, a run-length image of vertex-coloured squares, the title under it.
    (ox, oy, oz) is its bottom centre, (rx, rz) its right, (nx, nz) the way it faces."""
    rows, pal, bg, tc = POSTERS[title]
    P = lambda u, v, o: (ox + rx * u + nx * o, oy + v, oz + rz * u + nz * o)
    m.face([P(-w / 2 - 0.02, -0.02, 0.004), P(w / 2 + 0.02, -0.02, 0.004), P(w / 2 + 0.02, h + 0.02, 0.004), P(-w / 2 - 0.02, h + 0.02, 0.004)], 0x111111, A_PLAIN, (nx, 0, nz))
    m.face([P(-w / 2, 0, 0.008), P(w / 2, 0, 0.008), P(w / 2, h, 0.008), P(-w / 2, h, 0.008)], bg, A_PLAIN, (nx, 0, nz))
    cols, nrows = len(rows[0]), len(rows)
    side = min((w - 0.06) / cols, (h * 0.78 - 0.04) / nrows)
    u0, v0 = -cols * side / 2, h - 0.03 - nrows * side
    for j, row in enumerate(rows):
        i = 0
        while i < cols:
            ch = row[i]; k = i
            while k < cols and row[k] == ch: k += 1
            if pal.get(ch, bg) != bg:
                a_, b_ = u0 + i * side, u0 + k * side
                y1 = v0 + (nrows - j) * side; y0 = y1 - side
                m.face([P(a_, y0, 0.011), P(b_, y0, 0.011), P(b_, y1, 0.011), P(a_, y1, 0.011)], pal[ch], A_PLAIN, (nx, 0, nz))
            i = k
    text_into(m, title, 0.07, w * 0.86, lambda x, y, z: P(x, v0 * 0.5 + y, 0.013 + z), tc, tc, A_PLAIN, 0.0, 1)


def tgr_clutter(m, lit, fn, k, rnd):
    """What lives on a BBS regular's desk: mouse and mat, floppies, a mug, a manual or a pizza box, sticky notes,
    an external modem on the tower with its LEDs, and the cables down the back."""
    d, dl = Mesh(), Mesh()
    T = 0.76
    d.box(0.24, 0.5, T, T + 0.004, 0.16, 0.4, [0x1a1a2a, 0x3a1020, 0x10301a][k % 3], A_PLAIN)              # mouse mat
    d.box(0.34, 0.4, T + 0.004, T + 0.03, 0.24, 0.33, 0xd8d0b8, A_PLAIN)                                      # mouse
    for j in range(2 + k % 4):                                                                                 # floppies
        c = [0x202020, 0x1d3f9a, 0xb01818, 0x2a7a3a, 0xe0c020][(j + k) % 5]
        x = 0.5 + 0.004 * rnd.random(); zz = -0.3 + 0.006 * rnd.random()
        d.box(x, x + 0.09, T + j * 0.0035, T + (j + 1) * 0.0035, zz, zz + 0.093, c, A_PLAIN)
    mc = [0xf2efe6, 0x1f3a7a, 0xb8321e, 0x2a2a2a, 0xe0b020, 0x3a7a3a][k % 6]                                  # mug
    cyl(d, 0.63, 0.05, 0.04, T, T + 0.1, mc, A_PLAIN, 10, bot=False)
    cyl(d, 0.63, 0.05, 0.034, T + 0.085, T + 0.086, 0x2a160a, A_PLAIN, 10, sides=False)
    d.box(0.67, 0.69, T + 0.03, T + 0.08, 0.04, 0.06, mc, A_PLAIN)
    if k == 2:                                                                                                  # pizza night
        d.box(0.2, 0.62, T, T + 0.045, -0.4, -0.02, 0xd8c8a0, A_PLAIN)
        text_into(d, 'PIZZA', 0.05, 0.25, lambda x, y, z: (0.41 + x, T + 0.046 + z * 0.1, -0.21 - y), 0xb01818, 0xb01818, A_PLAIN, 0.0, 1)
    elif k % 2 == 0:                                                                                            # a manual
        d.box(0.26, 0.47, T, T + 0.03, -0.38, -0.1, [0x1d4fc4, 0xc0201c, 0xe8e0c8][k % 3], A_PLAIN)
    else:                                                                                                       # a soda can
        cyl(d, 0.36, -0.2, 0.033, T, T + 0.12, [0xc0201c, 0x1d4fc4, 0x2a9a3a][k % 3], A_PLAIN, 10)
    for (x0, y0) in ((0.168, 1.04), (0.17, 0.98)):                                                              # sticky notes
        d.box(x0, x0 + 0.045, y0, y0 + 0.045, 0.181, 0.183, [0xfff27a, 0xffb0d0][int(y0 * 100) % 2], A_PLAIN)
    # The external modem on top of the tower, LEDs on its face.
    d.box(-0.7, -0.48, 1.2, 1.235, -0.25, 0.1, 0x2c2c30, A_PLAIN)
    for j in range(6):
        dl.box(-0.68 + j * 0.03, -0.668 + j * 0.03, 1.212, 1.222, 0.1, 0.103, [0xff3030, 0x40ff40, 0xffb020][j % 3], 0.1)
    # Cables: CRT to tower, tower down the back of the desk to the floor and off toward the wall.
    d.beam((-0.05, 0.95, -0.3), (-0.55, 0.95, -0.36), 0.014, 0.014, 0x1a1a1a, A_PLAIN, ends=False)
    d.beam((-0.6, 0.85, -0.36), (-0.6, 0.02, -0.44), 0.016, 0.016, 0x1a1a1a, A_PLAIN, ends=False)
    d.beam((-0.6, 0.02, -0.44), (0.7, 0.02, -0.5), 0.02, 0.012, 0x1a1a1a, A_PLAIN, ends=False)
    d.beam((0.0, 0.8, -0.32), (0.05, 0.02, -0.46), 0.014, 0.014, 0x2a2a2a, A_PLAIN, ends=False)
    merge(m, d, fn); merge(lit, dl, fn)


def telnet_room(m, lit, crts):
    T = TG
    x0, x1, z0, z1, ch = T['x0'], T['x1'], T['z0'], T['z1'], T['ceil']
    d0, d1 = T['door']
    # Walls: the casino face (wallpaper like the rest), the room face (1970s wood panelling), the door's reveal.
    def wall2(ax, az, bx, bz, nx, nz, door=None):
        L = sqrt((bx - ax) ** 2 + (bz - az) ** 2)
        p = lambda t, y, o: (ax + (bx - ax) * t / L + nx * o, y, az + (bz - az) * t / L + nz * o)
        spans = [(0, L)] if not door else [(0, door[0]), (door[1], L)]
        for side, (o, col, a, nn) in enumerate(((0.1, 0x7a1a22, A_PAPER, (nx, 0, nz)), (-0.1, 0x6a4a2a, A_WOOD, (-nx, 0, -nz)))):
            top = CEIL if side == 0 else ch
            for (s, e) in spans:
                m.face([p(s, F, o), p(e, F, o), p(e, top, o), p(s, top, o)], col, a, nn)
                if side == 0:
                    m.face([p(s, F, o + 0.01), p(e, F, o + 0.01), p(e, 1.05, o + 0.01), p(s, 1.05, o + 0.01)], WALNUT, A_WOOD, nn)
            if door:
                m.face([p(door[0], T['dh'], o), p(door[1], T['dh'], o), p(door[1], top, o), p(door[0], top, o)], col, a, nn)
        if door:
            for t in door:
                m.face([p(t, F, 0.1), p(t, F, -0.1), p(t, T['dh'], -0.1), p(t, T['dh'], 0.1)], 0x3a2a1a, A_WOOD, (1 if t == door[0] else -1, 0, 0) if nz else (0, 0, 1))
            m.face([p(door[0], T['dh'], 0.1), p(door[1], T['dh'], 0.1), p(door[1], T['dh'], -0.1), p(door[0], T['dh'], -0.1)], 0x3a2a1a, A_WOOD, (0, -1, 0))
    # North wall (z0) with the door, facing the casino (-z); east wall (x1) facing the casino (+x).
    wall2(x0, z0, x1, z0, 0, -1, door=(d0 - x0, d1 - x0))
    wall2(x1, z0, x1, z1, 1, 0)
    for (ax, az, bx, bz, nx, nz) in ((x0 + 0.03, z0 + 0.1, x0 + 0.03, z1 - 0.03, 1, 0), (x0 + 0.03, z1 - 0.03, x1 - 0.1, z1 - 0.03, 0, -1)):
        L = sqrt((bx - ax) ** 2 + (bz - az) ** 2)
        m.face([(ax, F, az), (bx, F, bz), (bx, ch, bz), (ax, ch, az)], 0x6a4a2a, A_WOOD, (nx, 0, nz))
    solid(x0, z0 - 0.1, d0, z0 + 0.1, CEIL); solid(d1, z0 - 0.1, x1 + 0.1, z0 + 0.1, CEIL); solid(d0, z0 - 0.1, d1, z0 + 0.1, CEIL, T['dh'])
    solid(x1 - 0.1, z0, x1 + 0.1, z1, CEIL)
    solid(x0, z0, x1, z1, CEIL + 1, ch)
    # Floor (grey-blue carpet tile) and the drop ceiling with two fluorescent troffers.
    m.face([(x0, F + 0.012, z0 + 0.1), (x1 - 0.1, F + 0.012, z0 + 0.1), (x1 - 0.1, F + 0.012, z1), (x0, F + 0.012, z1)][::-1], 0x5a6270, A_BBS, (0, 1, 0))
    m.face([(x0, ch, z0 + 0.1), (x1 - 0.1, ch, z0 + 0.1), (x1 - 0.1, ch, z1), (x0, ch, z1)], 0xd8d4c8, A_TILE, (0, -1, 0))
    for tz in (36.5, 40.8):
        lit.face([(-24.4, ch - 0.01, tz - 0.3), (-19.0, ch - 0.01, tz - 0.3), (-19.0, ch - 0.01, tz + 0.3), (-24.4, ch - 0.01, tz + 0.3)][::-1], 0xe8f0ff, 1.0, (0, -1, 0))
        LIGHTS.append(('area', (-21.7, ch - 0.05, tz), 24.0, (0.85, 0.92, 1.0)))   # dim: the screens light this room
    # Six stations: three on the west wall facing east, three on the south wall facing north.
    stations = [(-27.6 + 0.45, zc, pi / 2) for zc in (36.0, 38.6, 41.2)] + [(xc, 43.6 - 0.45, pi) for xc in (-24.0, -21.4, -18.8)]
    rnd_t = random.Random(24816)
    # Posters over the desks (west wall, facing east; south wall, facing north), a cable tray along the floor.
    for (title, zc) in (('LIGHT CYCLES', 37.3), ('BATTLESHIP', 39.9)):
        poster(m, title, x0 + 0.04, F + 1.45, zc, 0, -1, 1, 0)
    for (title, xc) in (('CONNECT FOUR', -25.3), ("LIAR'S DICE", -17.5)):
        poster(m, title, xc, F + 1.45, z1 - 0.04, -1, 0, 0, -1)
    m.box(x0 + 0.03, x0 + 0.1, F, F + 0.05, z0 + 1.0, z1 - 0.1, 0x2a2a2a, A_PLAIN)
    m.box(x0 + 0.03, x1 - 0.6, F, F + 0.05, z1 - 0.1, z1 - 0.03, 0x2a2a2a, A_PLAIN)
    # The sysop's notice by the door, on the east wall: paper, black type.
    m.box(x1 - 0.105, x1 - 0.1, F + 1.35, F + 1.95, 36.0, 36.8, 0xf6f2e6, A_PLAIN)
    for (t, yy, hh) in (('SYSOP SAYS:', 1.85, 0.07), ('NO FOOD NEAR', 1.7, 0.06), ('THE 486s', 1.6, 0.06), ('(the pizza is fine)', 1.47, 0.035)):
        text_into(m, t, hh, 0.7, lambda x, y, z, yy=yy: (x1 - 0.107 - z * 0.1, F + yy + y, 36.4 + x), 0x111111, 0x111111, A_PLAIN, 0.0, 1)
    for k, (sx, sz, h) in enumerate(stations):
        fn = place(sx, sz, h)
        d = Mesh(); dl = Mesh()
        # The desk (wood-grain laminate on steel legs), the beige 486 tower, the CRT, a keyboard.
        d.box(-0.75, 0.75, 0.72, 0.76, -0.42, 0.42, 0x8a6a48, A_WOOD)
        for lx in (-0.7, 0.7): d.box(lx - 0.03, lx + 0.03, 0.0, 0.72, -0.38, 0.38, 0x2a2a2a, A_PLAIN)
        d.box(-0.75, 0.75, 0.3, 0.72, -0.42, -0.4, 0x2a2a2a, A_PLAIN)
        d.box(-0.7, -0.48, 0.76, 1.2, -0.35, 0.12, BEIGE, A_PLAIN)
        d.box(-0.67, -0.51, 1.07, 1.12, 0.12, 0.125, 0x9a9484, A_PLAIN); d.box(-0.67, -0.51, 0.98, 1.03, 0.12, 0.125, 0x9a9484, A_PLAIN)
        dl.box(-0.53, -0.51, 0.86, 0.875, 0.12, 0.128, 0x40ff40, 1.0); dl.box(-0.53, -0.51, 0.83, 0.845, 0.12, 0.128, 0xffb020, 0.1)
        # CRT: a beige box, the tube's back tapering away, a bezel round the glass.
        d.box(-0.22, 0.22, 0.78, 1.16, -0.05, 0.18, 0xd2c9ad, A_PLAIN)
        d.box(-0.15, 0.15, 0.82, 1.1, -0.32, -0.05, 0xc8bea2, A_PLAIN)
        d.box(-0.12, 0.12, 0.76, 0.78, -0.05, 0.12, 0xc8bea2, A_PLAIN)
        d.box(-0.24, 0.24, 0.0, 0.0, 0, 0, 0, 0, skip='fklrtb')
        d.box(-0.24, 0.12, 0.765, 0.79, 0.24, 0.4, 0xd8d0b8, A_PLAIN)
        d.box(-0.22, 0.1, 0.79, 0.795, 0.26, 0.38, 0x8a8474, A_PLAIN)
        merge(m, d, fn); merge(lit, dl, fn)
        # The screen: its own object (the canvas slot), 0.32 x 0.24 m, just proud of the bezel.
        crt = Mesh()
        crt.face([(-0.165, 0.85, 0.182), (0.165, 0.85, 0.182), (0.165, 1.1, 0.182), (-0.165, 1.1, 0.182)], 0xffffff, 1.0, (0, 0, 1))
        cm = Mesh(); merge(cm, crt, fn); crts.append(cm)
        wx, _, wz = fn(0, 0, 0.182)
        LAY['crt'].append({'i': k, 'x': r2(wx), 'z': r2(wz), 'h': r2(h)})
        cx2, _, cz2 = fn(-0.1, 0, 0.95)
        LAY['props']['chair'].append([r2(cx2), r2(cz2), r2(h + pi)])
        ex, _, ez = fn(-0.5, 0, 1.8)
        tx, _, tz = fn(0, 0, 0.18)
        seat(f'tgr-{k + 1}', 'telnet', cx2, cz2, h + pi, [ex, 1.8, ez, tx, 1.15, tz], 'Telnet Game Room terminal')
        p = [fn(px, 0, pz) for (px, pz) in ((-0.75, -0.42), (0.75, -0.42), (0.75, 0.42), (-0.75, 0.42))]
        solid(min(q[0] for q in p), min(q[2] for q in p), max(q[0] for q in p), max(q[2] for q in p), 0.78)
        LIGHTS.append(('point', fn(0, 0.98, 0.35), 16.0, (0.4, 1.0, 0.45)))
        tgr_clutter(m, lit, fn, k, rnd_t)
    # A regular at the last terminal.
    LAY['folk'].append({'x': LAY['props']['chair'][-1][0], 'z': LAY['props']['chair'][-1][1], 'h': LAY['props']['chair'][-1][2], 'pose': 'sit', 'y': 0.5, 'role': 'patron', 'seat': 'tgr-6'})
    # The modem stack on a little steel rack by the door, LEDs blinking.
    mx, mz = -16.25, 41.8
    m.box(mx - 0.3, mx + 0.3, F, F + 0.7, mz - 0.25, mz + 0.25, 0x3a3a3a, A_PLAIN)
    for k in range(5):
        y = F + 0.7 + k * 0.065
        m.box(mx - 0.22, mx + 0.22, y, y + 0.055, mz - 0.16, mz + 0.16, 0x4a4a4e if k % 2 else 0x2c2c30, A_PLAIN)
        for j in range(7):
            lit.box(mx - 0.225, mx - 0.222, y + 0.02, y + 0.035, mz - 0.12 + j * 0.035, mz - 0.11 + j * 0.035, [0xff3030, 0x40ff40, 0xffb020][j % 3], 0.1)
    solid(mx - 0.3, mz - 0.25, mx + 0.3, mz + 0.25, 1.1)
    text_into(lit, 'US ROBOTICS-ISH 14.4', 0.025, 0.4, lambda x, y, z: (mx - 0.226, F + 1.04 + y, mz - x), 0xa0a0a0, 0xa0a0a0, 1.0, 0.0, 1) if False else None
    # Neon: over the door on the casino side, and inside on the north wall.
    def neon(cx, y, zf, nz, w):
        m.box(cx - w / 2 - 0.15, cx + w / 2 + 0.15, y - 0.45, y + 0.45, zf + (0.0 if nz < 0 else -0.04), zf + (0.04 if nz < 0 else 0.0), 0x0c0c10, A_PLAIN)
        text_into(lit, 'TELNET', 0.3, w, lambda x, yy, z: (cx + nz * x, y + 0.18 + yy, zf + nz * (0.05 + z * 0.2)), 0x30ff60, 0x30ff60, 1.0, 0.0, 1)
        text_into(lit, 'GAME ROOM', 0.22, w * 0.9, lambda x, yy, z: (cx + nz * x, y - 0.2 + yy, zf + nz * (0.05 + z * 0.2)), 0xff40c0, 0xff40c0, 1.0, 0.0, 1)
    neon((d0 + d1) / 2, 3.3, z0 - 0.1, -1, 2.6)
    neon(-21.4, 2.3, z1 - 0.05, -1, 2.4)
    LIGHTS.append(('point', ((d0 + d1) / 2, 3.2, z0 - 0.5), 25.0, (0.4, 1.0, 0.6)))
    LIGHTS.append(('point', (-21.4, 2.2, z1 - 0.6), 40.0, (1.0, 0.4, 0.8)))
    # The plaque by the door: brass, the address engraved.
    px0 = d1 + 0.35
    m.box(px0, px0 + 0.5, F + 1.35, F + 1.62, z0 - 0.13, z0 - 0.1, BRASS, A_BRASS)
    text_into(m, 'brosil.io', 0.07, 0.42, lambda x, y, z: (px0 + 0.25 - x, F + 1.52 + y, z0 - 0.131 - z * 0.2), 0x2a2014, 0x2a2014, A_PLAIN, 0.002, 1)
    text_into(m, 'TELNET : 24816', 0.04, 0.4, lambda x, y, z: (px0 + 0.25 - x, F + 1.42 + y, z0 - 0.131 - z * 0.2), 0x2a2014, 0x2a2014, A_PLAIN, 0.002, 1)


def patrons():
    # A few players at the machines and tables (the seats they take are not offered to the player).
    taken = ['wb0-s2', 'wb1-n5', 'wb3-s4', 'wb5-n1', 'eb0-s3', 'vp0-n2', 'bj1-2', 'bj2-4', 'bac-3']
    for sid in taken:
        s = next((q for q in LAY['seats'] if q['id'] == sid), None)
        if not s: continue
        y = 0.76 if s['kind'] in ('slots', 'videopoker') else 0.56
        LAY['folk'].append({'x': s['x'], 'z': s['z'], 'h': s['h'], 'pose': 'sit', 'y': y, 'role': 'patron', 'seat': sid})
    for (x, z, h) in ((-4.0, 12.0, 0.4), (3.0, 19.5, -2.6), (-6.5, 33.5, 1.2), (14.0, 36.0, -1.0)):
        LAY['folk'].append({'x': x, 'z': z, 'h': h, 'pose': 'stand', 'role': 'walker'})


def interior():
    room, lit, crts = Mesh(), Mesh(), []
    shell(room, lit)
    bi = 0
    for (k, cz) in enumerate((9.5, 15.5, 21.5, 27.5)):
        for (j, cx) in enumerate((-22.3, -12.7)):
            slot_bank(room, lit, cx, cz, 7, 'slots', f'wb{k * 2 + j}', bi); bi += 1
    for (k, cz) in enumerate((9.5, 15.5)):
        slot_bank(room, lit, 12.5, cz, 7, 'slots', f'eb{k}', bi); bi += 1
        slot_bank(room, lit, 21.0, cz, 6, 'videopoker', f'vp{k}', bi)
    halfmoon(room, lit, 0.0, 23.6, pi, 1.15, 5, 'blackjack', 'bj1', title='Blackjack')
    halfmoon(room, lit, 5.5, 23.6, pi, 1.15, 5, 'blackjack', 'bj2', title='Blackjack')
    roulette(room, lit, 11.8, 23.4, pi)
    craps(room, lit, 0.6, 32.0, 0.0)
    halfmoon(room, lit, 7.0, 31.6, 0.0, 1.5, 6, 'baccarat', 'bac', felt=0x7a1a1a, title='Baccarat')
    poker(room, lit, 13.2, 32.0, 0.0)
    # The pit podium.
    room.box(5.0, 7.0, F, F + 1.05, 27.2, 28.2, CHERRY, A_WOOD)
    room.box(4.95, 7.05, F + 1.05, F + 1.1, 27.15, 28.25, BRASS, A_BRASS)
    solid(5.0, 27.2, 7.0, 28.2, 1.1)
    LAY['folk'].append({'x': 6.0, 'z': 28.9, 'h': r2(pi), 'pose': 'stand', 'role': 'pitboss'})
    big_wheel(room, lit, IN['x1'] - 0.55, 21.0, -pi / 2)
    cage(room, lit)
    bar(room, lit)
    keno(room, lit)
    telnet_room(room, lit, crts)
    for (x, z, r) in ((0.0, 8.9, 1.0), (0.0, 17.7, 1.0), (3.0, 27.9, 1.3), (11.5, 27.9, 1.1), (8.6, 36.4, 0.8), (-18.4, 18.6, 0.9), (16.7, 12.5, 0.9)):
        chandelier(room, lit, x, z, r)
    patrons()
    # Collision: the hall's walls inside, the ceiling (the camera stays under the beams).
    solid(IN['x0'] - 0.4, IN['z0'], IN['x0'], IN['z1'], 11)
    solid(IN['x1'], IN['z0'], IN['x1'] + 0.4, IN['z1'], 11)
    solid(IN['x0'] - 0.4, IN['z1'], IN['x1'] + 0.4, IN['z1'] + 0.55, 11)
    solid(IN['x0'], IN['z0'] - 0.1, -4.0, IN['z0'] + 0.12, 11); solid(4.0, IN['z0'] - 0.1, IN['x1'], IN['z0'] + 0.12, 11)
    solid(-4.0, IN['z0'] - 0.1, 4.0, IN['z0'] + 0.12, 11, 3.4)
    solid(-2.7, IN['z0'] - 0.1, -1.45, IN['z0'] + 0.1, 3.4); solid(1.45, IN['z0'] - 0.1, 2.7, IN['z0'] + 0.1, 3.4)
    solid(IN['x0'], IN['z0'], IN['x1'], IN['z1'], 11, BEAM_Y)
    return room, lit, crts


# ── Bake and export ───────────────────────────────────────────────────────────

def mesh_uv(ob, fn):
    me = ob.data
    uv = me.uv_layers.new(name='UV')
    for poly in me.polygons:
        for li in poly.loop_indices:
            v = me.vertices[me.loops[li].vertex_index].co
            uv.data[li].uv = fn(v)


def mat_diffuse(name):
    m = bpy.data.materials.new(name); m.use_nodes = True
    nt = m.node_tree; b = next(x for x in nt.nodes if x.type == 'BSDF_PRINCIPLED')
    vc = nt.nodes.new('ShaderNodeVertexColor'); vc.layer_name = 'Col'
    nt.links.new(vc.outputs['Color'], b.inputs['Base Color'])
    b.inputs['Roughness'].default_value = 0.8
    return m


def mat_emit(name, strength, colour=None):
    m = bpy.data.materials.new(name); m.use_nodes = True
    nt = m.node_tree; b = next(x for x in nt.nodes if x.type == 'BSDF_PRINCIPLED')
    b.inputs['Base Color'].default_value = (0, 0, 0, 1)
    if colour is None:
        vc = nt.nodes.new('ShaderNodeVertexColor'); vc.layer_name = 'Col'
        nt.links.new(vc.outputs['Color'], b.inputs['Emission Color'])
    else:
        b.inputs['Emission Color'].default_value = colour + (1,)
    b.inputs['Emission Strength'].default_value = strength
    return m


def i_build():
    for ob in list(bpy.data.objects): bpy.data.objects.remove(ob)
    coll = bpy.context.scene.collection
    room, lit, crts = interior()
    o = S['obs']
    o['ck_room'] = room.to_object('ck_room', coll)
    o['ck_lit'] = lit.to_object('ck_lit', coll)
    protos = {'ck_p_slot': proto_slot(), 'ck_p_scr': proto_scr(), 'ck_p_slotlit': proto_slotlit(), 'ck_p_stool': proto_stool(), 'ck_p_chair': proto_chair(), 'ck_p_chand': proto_chand()}
    for n, pm in protos.items(): o[n] = pm.to_object(n, coll)
    mesh_uv(o['ck_p_scr'], lambda v: ((v.x + 0.28) / 0.56, (v.z - 1.13) / 0.56))
    for k, cm in enumerate(crts):
        o[f'ck_crt_{k}'] = cm.to_object(f'ck_crt_{k}', coll)
        vs = [v.co for v in o[f'ck_crt_{k}'].data.vertices]
        # Map each corner by its place on the face: the two lowest are v = 0, left-to-right by the face's own axis.
        h = LAY['crt'][k]['h']; ax = (cos(h), sin(h))      # local +x in Blender's (x, y) = game (x, -z)
        us = [v.x * ax[0] + v.y * ax[1] for v in vs]
        umin, umax = min(us), max(us); zmin, zmax = min(v.z for v in vs), max(v.z for v in vs)
        mesh_uv(o[f'ck_crt_{k}'], lambda v, ax=ax, umin=umin, umax=umax, zmin=zmin, zmax=zmax: ((v.x * ax[0] + v.y * ax[1] - umin) / (umax - umin), (v.z - zmin) / (zmax - zmin)))
    b = LAY['board']
    bm_ = Mesh()
    bm_.face([(b['x1'], b['y0'], b['z']), (b['x0'], b['y0'], b['z']), (b['x0'], b['y1'], b['z']), (b['x1'], b['y1'], b['z'])], 0xffffff, 1.0, (0, 0, -1))
    o['ck_board'] = bm_.to_object('ck_board', coll)
    mesh_uv(o['ck_board'], lambda v: ((b['x1'] - v.x) / (b['x1'] - b['x0']), (v.z - b['y0']) / (b['y1'] - b['y0'])))
    S['out']['faces'] = {n: len(ob.data.polygons) for n, ob in o.items()}
    S['out']['lights'] = len(LIGHTS); S['out']['seats'] = len(LAY['seats'])
    show()


def split_small(ob, min_area, coll):
    """Weld ck_room, then move every connected piece smaller than min_area (m2) into ck_deco: bottles, chips, letters,
    trims and bars would each take a lightmap island and its margin for a few texels' worth of light."""
    bm = bmesh.new(); bm.from_mesh(ob.data)
    bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=0.0004)
    bm.faces.ensure_lookup_table()
    seen, small = set(), set()
    for f in bm.faces:
        if f.index in seen: continue
        stack, comp = [f], [f]; seen.add(f.index)
        while stack:
            g = stack.pop()
            for e in g.edges:
                for h in e.link_faces:
                    if h.index not in seen: seen.add(h.index); stack.append(h); comp.append(h)
        if sum(x.calc_area() for x in comp) < min_area: small.update(x.index for x in comp)
    bd = bm.copy()
    bd.faces.ensure_lookup_table()
    bmesh.ops.delete(bd, geom=[f for f in bd.faces if f.index not in small], context='FACES')
    bmesh.ops.delete(bm, geom=[f for f in bm.faces if f.index in small], context='FACES')
    bm.to_mesh(ob.data); bm.free()
    me = bpy.data.meshes.new('ck_deco'); bd.to_mesh(me); bd.free()
    for mm in (me, ob.data):
        if 'Col' in mm.color_attributes: mm.color_attributes.active_color = mm.color_attributes['Col']; mm.color_attributes.render_color_index = mm.color_attributes.find('Col')
    deco = bpy.data.objects.new('ck_deco', me); coll.objects.link(deco)
    S['out']['deco_faces'] = len(me.polygons); S['out']['room_faces'] = len(ob.data.polygons)
    return deco


def i_scene():
    """Materials, the instanced props placed for the bake (occluders and emitters), the lights, the lightmap UV."""
    o = S['obs']; coll = bpy.context.scene.collection
    o['ck_deco'] = split_small(o['ck_room'], 0.25, coll)
    dif = mat_diffuse('ck_dif')
    for n in ('ck_room', 'ck_deco', 'ck_p_slot', 'ck_p_stool', 'ck_p_chair'): o[n].data.materials.append(dif)
    o['ck_lit'].data.materials.append(mat_emit('ck_glow', 6.0))
    o['ck_p_slotlit'].data.materials.append(mat_emit('ck_slotglow', 3.0))
    o['ck_p_chand'].data.materials.append(mat_emit('ck_chand', 1.0))   # not placed for the bake: its point light stands in
    o['ck_p_scr'].data.materials.append(mat_emit('ck_scr', 1.6, (0.35, 0.3, 0.55)))
    for k in range(6): o[f'ck_crt_{k}'].data.materials.append(mat_emit('ck_crt', 0.8, (0.1, 0.6, 0.15)))
    o['ck_board'].data.materials.append(mat_emit('ck_bd', 0.8, (0.3, 0.35, 0.5)))
    S['dupes'] = []
    for proto, names in (('slot', ('ck_p_slot', 'ck_p_scr', 'ck_p_slotlit')), ('stool', ('ck_p_stool',)), ('chair', ('ck_p_chair',))):
        for it in LAY['props'][proto]:
            for n in names:
                d = o[n].copy(); coll.objects.link(d)
                d.location = B(it[0], 0 if proto != 'slot' else 0, it[1]); d.location.z = FLOOR
                d.rotation_euler = (0, 0, it[2])
                S['dupes'].append(d)
    for (kind, p, power, col) in LIGHTS:
        if kind == 'spot':
            L = bpy.data.lights.new('can', 'SPOT'); L.spot_size = radians(85); L.spot_blend = 0.7; L.shadow_soft_size = 0.06
        elif kind == 'area':
            L = bpy.data.lights.new('area', 'AREA'); L.size = 2.5
        else:
            L = bpy.data.lights.new('pt', 'POINT'); L.shadow_soft_size = 0.25
        L.energy = power; L.color = col
        ob = bpy.data.objects.new(L.name, L); coll.objects.link(ob); ob.location = B(*p)
    # The lightmap UV of the shell.
    ob = o['ck_room']
    while ob.data.uv_layers: ob.data.uv_layers.remove(ob.data.uv_layers[0])
    ob.data.uv_layers.new(name='LM')
    bpy.ops.object.select_all(action='DESELECT'); ob.select_set(True); bpy.context.view_layer.objects.active = ob
    bpy.ops.object.mode_set(mode='EDIT'); bpy.ops.mesh.select_all(action='SELECT')
    bpy.ops.uv.smart_project(angle_limit=radians(60), island_margin=0.0015, scale_to_bounds=False)
    try: bpy.ops.uv.pack_islands(rotate=True, margin_method='FRACTION', margin=0.0015, shape_method='AABB')
    except TypeError: bpy.ops.uv.pack_islands(rotate=True, margin=0.0015)
    bpy.ops.object.mode_set(mode='OBJECT')
    show()


def i_bake():
    o = S['obs']; ob = o['ck_room']; sc = bpy.context.scene
    img = bpy.data.images.new('ck_lm', LM_N, LM_N, alpha=False, float_buffer=True); img.generated_color = (0, 0, 0, 1)
    nt = ob.data.materials[0].node_tree
    nd = nt.nodes.new('ShaderNodeTexImage'); nd.image = img
    for x in nt.nodes: x.select = False
    nd.select = True; nt.nodes.active = nd
    if '--no-bake' in FLAGS:
        img.generated_color = (0.6, 0.55, 0.5, 1)
        S['out']['lm'] = 'flat'
    else:
        dev = cycles_gpu(sc)
        sc.cycles.samples = int(os.environ.get('CK_SAMPLES', '640'))
        sc.cycles.max_bounces = 4; sc.cycles.diffuse_bounces = 3
        w = bpy.data.worlds.new('dark'); sc.world = w
        try: w.color = (0, 0, 0)
        except Exception: pass
        bpy.ops.object.select_all(action='DESELECT'); ob.select_set(True); bpy.context.view_layer.objects.active = ob
        t0 = time.time()
        bpy.ops.object.bake(type='DIFFUSE', pass_filter={'DIRECT', 'INDIRECT'}, margin=6, use_clear=True)
        S['out']['bake'] = {'device': dev, 's': round(time.time() - t0, 1), 'samples': sc.cycles.samples}
    px = np.empty(LM_N * LM_N * 4, dtype=np.float32); img.pixels.foreach_get(px)
    a = px.reshape(-1, 4)
    lum = a[:, 0] * 0.3 + a[:, 1] * 0.55 + a[:, 2] * 0.15
    lit_px = lum[lum > 1e-5]
    p99 = float(np.percentile(lit_px, 99.0)) if lit_px.size else 1.0
    scale = 0.92 / max(1e-6, p99)
    a[:, :3] = np.sqrt(np.clip(a[:, :3] * scale, 0, 1)); a[:, 3] = 1
    out = bpy.data.images.new('casino_kit_l', LM_N, LM_N, alpha=False)
    out.pixels.foreach_set(a.reshape(-1))
    p = os.path.join(OUT, 'casino_kit_l.webp')
    out.filepath_raw = p; out.file_format = 'WEBP'; out.save(quality=88)
    LAY['lm'] = {'scale': round(scale, 5), 'p99': round(p99, 5), 'enc': 'sqrt'}
    S['out']['lm_kB'] = round(os.path.getsize(p) / 1000)
    i_probe(scale)


PROBE_W, PROBE_H, PROBE_Y = 256, 184, 1.0


def i_probe(scale):
    """The light the instanced props stand in: an up-facing sheet 1 m over the floor, baked like the room (same scale and
    sqrt code) with the props themselves left out, so a stool or a slot cabinet gets the light of the place it stands
    (the game reads it by world x, z: casino_kit_p.webp, layout `probe`)."""
    if '--no-bake' in FLAGS: return
    o = S['obs']; sc = bpy.context.scene; coll = sc.collection
    x0, x1, z0, z1 = IN['x0'], IN['x1'], IN['z0'], IN['z1']
    pm = Mesh(); y = F + PROBE_Y
    pm.face([(x0, y, z0), (x1, y, z0), (x1, y, z1), (x0, y, z1)], 0xffffff, 0.0, (0, 1, 0))
    ob = pm.to_object('ck_probe', coll)
    mesh_uv(ob, lambda v: ((v.x - x0) / (x1 - x0), ((-v.y) - z0) / (z1 - z0)))
    ob.data.materials.append(mat_diffuse('ck_probe_m'))
    img = bpy.data.images.new('ck_probe', PROBE_W, PROBE_H, alpha=False, float_buffer=True)
    nt = ob.data.materials[0].node_tree
    nd = nt.nodes.new('ShaderNodeTexImage'); nd.image = img
    for x in nt.nodes: x.select = False
    nd.select = True; nt.nodes.active = nd
    hidden = []
    for d in S.get('dupes', []):
        if not d.hide_render: d.hide_render = True; hidden.append(d)
    sc.cycles.samples = 256
    bpy.ops.object.select_all(action='DESELECT'); ob.select_set(True); bpy.context.view_layer.objects.active = ob
    t0 = time.time()
    bpy.ops.object.bake(type='DIFFUSE', pass_filter={'DIRECT', 'INDIRECT'}, margin=2, use_clear=True)
    for d in hidden: d.hide_render = False
    px = np.empty(PROBE_W * PROBE_H * 4, dtype=np.float32); img.pixels.foreach_get(px)
    a = px.reshape(PROBE_H, PROBE_W, 4)[:, :, :3] * scale
    # Texels that fell inside a bank's end cap or a pillar read black: lift them toward their brightest neighbour.
    pad = np.pad(a, ((1, 1), (1, 1), (0, 0)), mode='edge')
    mx = np.max(np.stack([pad[dy:dy + PROBE_H, dx:dx + PROBE_W] for dy in range(3) for dx in range(3)]), axis=0)
    a = np.maximum(a, mx * 0.8)
    out = np.ones((PROBE_H, PROBE_W, 4), dtype=np.float32)
    out[:, :, :3] = np.sqrt(np.clip(a, 0, 1))
    im2 = bpy.data.images.new('casino_kit_p', PROBE_W, PROBE_H, alpha=False)
    im2.pixels.foreach_set(out.reshape(-1))
    p = os.path.join(OUT, 'casino_kit_p.webp')
    im2.filepath_raw = p; im2.file_format = 'WEBP'; im2.save(quality=90)
    LAY['probe'] = {'x0': x0, 'x1': x1, 'z0': z0, 'z1': z1, 'y': PROBE_Y}
    S['out']['probe'] = {'s': round(time.time() - t0, 1), 'kB': round(os.path.getsize(p) / 1000)}
    bpy.data.objects.remove(ob)


def i_export():
    o = S['obs']
    for d in S.get('dupes', []): d.hide_set(True)
    names = ['ck_room', 'ck_deco', 'ck_lit', 'ck_p_slot', 'ck_p_scr', 'ck_p_slotlit', 'ck_p_stool', 'ck_p_chair', 'ck_p_chand', 'ck_board'] + [f'ck_crt_{k}' for k in range(6)]
    S['out']['kit_kB'] = export([o[n] for n in names], os.path.join(OUT, 'casino_kit.glb'))
    lay = dict(LAY); lay.pop('cans', None)
    lay['interior'] = IN; lay['telnet'] = TG; lay['ceil'] = CEIL; lay['beam'] = BEAM_Y
    with open(os.path.join(ROOT, 'src', 'world', 'casinoLayout.json'), 'w') as fh: json.dump(lay, fh, separators=(',', ':'))
    for d in S.get('dupes', []): d.hide_set(False)
    show()
    print('CK_STATS ' + json.dumps(S['out']))
    with open(os.path.join(ROOT, 'scratch', 'casino', 'ck_stats.json'), 'w') as fh: json.dump(S['out'], fh, indent=1)


INTERIOR_STEPS = [i_build, i_scene, i_bake, i_export]
