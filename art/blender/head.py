"""Head and crown of the child Murugan. Builds art/build/head.blend from an empty scene.

blender -b --factory-startup --python-exit-code 1 --python art/blender/head.py -- [--render views] [--size px] [--tilak u|lines]
Space: Z up, faces -Y, his left = +X, 1 unit = 1 app unit.
"""
import bpy, bmesh, math, os, sys, time
import numpy as np
import openvdb
from mathutils import Vector
from mathutils.geometry import delaunay_2d_cdt

ARGS = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else []
def arg(name, default=None):
    return ARGS[ARGS.index(name) + 1] if name in ARGS else default
ROOT = os.path.abspath(os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', '..'))
OUT = os.path.join(ROOT, 'art', 'build', 'head.blend')
SHOTS = os.path.join(ROOT, 'shots', 'blender')
T0 = time.time()
def log(*a): print('[head %.1fs]' % (time.time() - T0), *a, flush=True)

pi = math.pi
def srgb(h):
    c = np.array([int(h[i:i + 2], 16) / 255 for i in (1, 3, 5)])
    return np.where(c <= .04045, c / 12.92, ((c + .055) / 1.055) ** 2.4)
def to_srgb(c):
    c = np.clip(c, 0, 1)
    return np.where(c <= .0031308, c * 12.92, 1.055 * c ** (1 / 2.4) - .055)
def sstep(a, b, x):
    t = np.clip((x - a) / (b - a), 0, 1)
    return t * t * (3 - 2 * t)
def gauss(x): return np.exp(-x * x)
def smin(a, b, k):
    h = np.clip(.5 + .5 * (b - a) / k, 0, 1)
    return b + (a - b) * h - k * h * (1 - h)
def smax(a, b, k): return -smin(-a, -b, k)
def lerp(a, b, t): return a + (b - a) * t
def ellipsoid(p, c, r):
    q = p - np.array(c)
    r = np.array(r)
    k0 = np.linalg.norm(q / r, axis=-1)
    k1 = np.linalg.norm(q / (r * r), axis=-1)
    return np.where(k1 > 1e-9, k0 * (k0 - 1) / np.maximum(k1, 1e-9), -r.min())

# ---------------------------------------------------------------- face layout
HC = np.array([0, 0, 1.30])                     # centre of the spherical skin UVs
EX, EZ = .176, 1.330                            # eye centre
EA, EHU, EHL, ETILT = .073, .055, .051, .11     # opening: half width, upper, lower height, tilt
ER = .150                                       # eyeball radius
ELEAN = .42                                     # outward turn of the eyeball axis
MW, MZ, MRISE = .060, 1.150, .023               # mouth half width, centre height, corner rise
LIDT = .010
NZ = 1.246                                      # nose height
SKIN = '#FBCDB3'
CZ, CR = .050, .94                              # crown seat: raised and narrowed to the egg shaped face

def mouth_z(x):
    t = np.minimum(np.abs(x) / MW, 1.25)
    return MZ + MRISE * t ** 2.1
def eye_n():
    n = np.array([math.sin(ELEAN), -math.cos(ELEAN), .02])
    return n / np.linalg.norm(n)
EYE_C = None                                     # filled in once the surface is known

def relief(x, z):
    ax = np.abs(x)
    h = -.009 * gauss((ax - EX) / .085) * gauss((z - EZ - .008) / .060)           # sockets
    h = h + .005 * gauss((ax - .18) / .11) * gauss((z - 1.447) / .035)            # brow plane
    h = h + .013 * gauss((ax - .200) / .095) * gauss((z - 1.180) / .066)          # low full cheeks
    h = h + .005 * gauss(x / .050) * gauss((z - 1.066) / .030)                    # small chin
    h = h + .004 * gauss(x / .075) * gauss((z - MZ - .010) / .036)                # muzzle
    m = mouth_z(x)
    tp = np.clip(1 - (ax / (MW * 1.02)) ** 2, 0, 1)
    h = h + .0022 * tp * gauss((z - m - .0095) / .0085)                           # barely there lips
    h = h + .0032 * tp * gauss((z - m + .0110) / .0095)
    h = h - .0050 * sstep(MW * 1.10, MW * .85, ax) * gauss((z - m) / .0042)       # smile line
    h = h - .0045 * gauss((ax - MW - .003) / .0085) * gauss((z - MZ - MRISE - .002) / .0090)  # corner dimples
    return h

def sd_ear(p):
    q = np.stack([np.abs(p[..., 0]), p[..., 1], p[..., 2]], -1) - np.array([.366, .036, 1.360])
    a = .80                                      # turned well to the front
    ca, sa = math.cos(a), math.sin(a)
    x, y = q[..., 0] * ca - q[..., 1] * sa, q[..., 0] * sa + q[..., 1] * ca
    z = q[..., 2]
    t = .10
    y, z = y * math.cos(t) + z * math.sin(t), -y * math.sin(t) + z * math.cos(t)
    q = np.stack([x, y, z], -1)
    w = 1 - .20 * sstep(.03, -.10, z)            # narrower lobe
    e = ellipsoid(np.stack([x, y / w, z], -1), (0, 0, 0), (.034, .076, .100))
    e = smax(e, -ellipsoid(q, (.040, .004, .010), (.030, .052, .068)), .018)
    e = smin(e, ellipsoid(q, (.010, .012, .004), (.012, .012, .042)), .016)
    e = smin(e, ellipsoid(q, (.010, -.048, -.006), (.018, .015, .021)), .018)
    return smin(e, ellipsoid(q, (.004, .000, -.080), (.022, .030, .023)), .02)

def sd_head(p, ears=True, neck=True, detail=True):
    x, y, z = p[..., 0], p[..., 1], p[..., 2]
    d = ellipsoid(p, (0, .008, 1.400), (.338, .326, .310))
    d = smin(d, ellipsoid(p, (0, -.016, 1.232), (.345, .316, .198)), .09)
    d = smin(d, ellipsoid(np.stack([np.abs(x), y, z], -1), (.085, -.080, 1.158), (.165, .200, .114)), .08)   # soft full jaw
    if detail:
        d = d - relief(x, z) * sstep(.02, -.14, y)
        d = smin(d, ellipsoid(p, (0, -.334, NZ), (.0345, .0325, .0305)), .020)
        if EYE_C is not None:
            q = np.stack([np.abs(x), y, z], -1) - EYE_C
            s = np.linalg.norm(q, axis=-1) - (ER + LIDT)
            f = gauss((np.abs(x) - EX) / .100) ** 2 * gauss((z - EZ) / .088) ** 2
            d = lerp(d, smin(d, s, .03), sstep(.02, .55, f) * (y < 0))
    if ears: d = smin(d, sd_ear(p), .022)
    if neck:
        c = np.maximum(np.sqrt(x * x + y * y) - .085, z - 1.15)
        d = smin(d, c, .035)
    return d

def surf_y(x, z, f=None):
    """front surface depth for x, z arrays (sphere tracing along +y)"""
    f = f or (lambda p: sd_head(p, ears=False, neck=False))
    x, z = np.broadcast_arrays(np.asarray(x, float), np.asarray(z, float))
    y = np.full(x.shape, -.46)
    for _ in range(46):
        y = np.minimum(y + .8 * f(np.stack([x, y, z], -1)), .3)
    return y

def ball_y(x, z, extra=0.0):
    q2 = (ER + extra) ** 2 - (np.abs(x) - EYE_C[0]) ** 2 - (z - EYE_C[2]) ** 2
    return EYE_C[1] - np.sqrt(np.maximum(q2, 1e-6))

y0 = float(surf_y(EX, EZ))
EYE_C = np.array([EX, y0, EZ]) - eye_n() * (ER - .001) + np.array([0, .010, 0])
log('eye surface y', y0)

# ---------------------------------------------------------------- blink and expression fields
def lid_curves(X):
    t = np.sqrt(np.clip(1 - (X / EA) ** 2, 0, 1))
    return EHU * t ** 1.08, -EHL * t ** 1.12, -.60 * EHL * t ** 1.25

def blink_xz(x, z, upper=None):
    X = np.abs(x) - EX
    Zl = z - EZ - ETILT * X
    u, l, c = lid_curves(X)
    if upper is None: upper = Zl >= 0
    M = .034
    k = np.clip((Zl - u) / M, 0, 1); m = M / (u + M - c)
    zu = c - .0015 + (u + M - c + .0015) * ((2 - m) * k + (m - 1) * k * k)
    zu = np.where(Zl > u + M, Zl, np.where(np.abs(X) >= EA, Zl, zu))
    M2 = .022
    k = np.clip((l - Zl) / M2, 0, 1); m = M2 / (c - l + M2)
    zl = c + .001 - (c + .001 - l + M2) * ((2 - m) * k + (m - 1) * k * k)
    zl = np.where(Zl < l - M2, Zl, np.where(np.abs(X) >= EA, Zl, zl))
    return np.where(upper, zu, zl) + EZ + ETILT * X

def drape_y(x, z):
    return smin(surf_y(x, z), ball_y(x, z, LIDT * .8), .006)

def smile_d(p):
    x, z = p[..., 0], p[..., 2]
    ax, s = np.abs(x), np.sign(x)
    zc = MZ + MRISE
    far = gauss(np.maximum(ax - MW, 0) / .036); near = gauss((z - mouth_z(x)) / .034)
    t = np.minimum(ax / MW, 1); c = t * far * near; arc = (1.25 * t ** 2 - .25) * far * near    # widens as an even arc
    ch = gauss((ax - .20) / .085) * gauss((z - 1.185) / .050)
    low = gauss((ax - EX) / .080) * gauss((z - (EZ - EHL)) / .024)
    front = sstep(-.05, -.20, p[..., 1])
    d = np.zeros(p.shape)
    d[..., 0] = s * (.013 * c)
    d[..., 1] = (-.010 * ch + .0035 * c)
    d[..., 2] = (.011 * arc + .006 * ch + .009 * low)
    return d * front[..., None]

def open_d(p, lower):
    x, z = p[..., 0], p[..., 2]
    ax = np.abs(x)
    t = np.clip(1 - (ax / MW) ** 2, 0, 1) ** .62
    side = sstep(.150, .02, ax)
    fl = (1 - np.clip((mouth_z(x) - z) / .072, 0, 1)) ** 1.6
    fu = (1 - np.clip((z - mouth_z(x)) / .040, 0, 1)) ** 2
    front = sstep(-.05, -.20, p[..., 1])
    d = np.zeros(p.shape)
    d[..., 2] = np.where(lower, -.036 * t * fl - .005 * side * gauss((z - 1.070) / .035), .007 * t * fu) * front
    d[..., 1] = np.where(lower, .006 * t * fl, 0) * front
    d[..., 0] = -np.sign(x) * .010 * gauss((ax - MW) / .03) * gauss((z - mouth_z(x)) / .03) * front
    return d

# ---------------------------------------------------------------- blender helpers
bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene
COL = bpy.data.collections.new('HEAD'); scene.collection.children.link(COL)
MATS = {}

def new_object(name, V, F, uv=None, mats=(), face_mat=None, sharp=None, weld=0):
    me = bpy.data.meshes.new(name)
    me.from_pydata([tuple(v) for v in np.asarray(V, float)], [], [tuple(int(i) for i in f) for f in F])
    lay = me.uv_layers.new(name='UVMap')
    if uv is not None: lay.data.foreach_set('uv', np.asarray(uv, float).ravel())
    for m in mats: me.materials.append(MATS[m])
    if face_mat is not None: me.polygons.foreach_set('material_index', np.asarray(face_mat, dtype=np.int32))
    if weld:
        bm = bmesh.new(); bm.from_mesh(me)
        bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=weld)
        bmesh.ops.dissolve_degenerate(bm, edges=bm.edges, dist=weld * .5)
        bm.to_mesh(me); bm.free()
    me.polygons.foreach_set('use_smooth', [True] * len(me.polygons))
    if sharp: me.set_sharp_from_angle(angle=math.radians(sharp))
    me.update()
    ob = bpy.data.objects.new(name, me); COL.objects.link(ob)
    return ob

def add_keys(ob, keys):
    ob.shape_key_add(name='Basis', from_mix=False)
    for name, V in keys.items():
        k = ob.shape_key_add(name=name, from_mix=False)
        k.data.foreach_set('co', np.asarray(V, dtype=np.float32).ravel())
        k.slider_min, k.slider_max, k.value = 0, 1, 0

def image(name, rgb, colour=True):
    """rgb: (h, w, 3) linear for colour maps, raw for data maps; row 0 is the bottom"""
    h, w = rgb.shape[:2]
    im = bpy.data.images.new(name, w, h, alpha=False, is_data=not colour)
    px = np.ones((h, w, 4), dtype=np.float32)
    px[..., :3] = to_srgb(rgb) if colour else np.clip(rgb, 0, 1)
    im.colorspace_settings.name = 'sRGB' if colour else 'Non-Color'
    im.pixels.foreach_set(px.ravel()); im.update(); im.pack()
    return im

def material(name, colour, rough=.5, metal=0, normal=None, nstr=1, coat=0, coat_r=.1, emis=None, estr=0, spec=.5):
    m = bpy.data.materials.new(name); m.use_nodes = True
    nt = m.node_tree; b = next(n for n in nt.nodes if n.type == 'BSDF_PRINCIPLED')
    def tex(im):
        t = nt.nodes.new('ShaderNodeTexImage'); t.image = im; return t
    if isinstance(colour, bpy.types.Image): nt.links.new(tex(colour).outputs[0], b.inputs['Base Color'])
    else: b.inputs['Base Color'].default_value = (*colour, 1)
    if isinstance(rough, bpy.types.Image):
        s = nt.nodes.new('ShaderNodeSeparateColor'); nt.links.new(tex(rough).outputs[0], s.inputs[0])
        nt.links.new(s.outputs[1], b.inputs['Roughness'])
    else: b.inputs['Roughness'].default_value = rough
    b.inputs['Metallic'].default_value = metal
    b.inputs['Specular IOR Level'].default_value = spec
    if normal:
        n = nt.nodes.new('ShaderNodeNormalMap'); n.inputs[0].default_value = nstr
        nt.links.new(tex(normal).outputs[0], n.inputs[1]); nt.links.new(n.outputs[0], b.inputs['Normal'])
    b.inputs['Coat Weight'].default_value = coat; b.inputs['Coat Roughness'].default_value = coat_r
    if emis is not None:
        if isinstance(emis, bpy.types.Image): nt.links.new(tex(emis).outputs[0], b.inputs['Emission Color'])
        else: b.inputs['Emission Color'].default_value = (*emis, 1)
        b.inputs['Emission Strength'].default_value = estr
    MATS[name] = m
    return m

def height_normal(h, sx, sy):
    """tangent space normal map from a height field; sx, sy = world size of the image"""
    H, W = h.shape
    gx = (np.roll(h, -1, 1) - np.roll(h, 1, 1)) * W / (2 * sx)
    gy = (np.roll(h, -1, 0) - np.roll(h, 1, 0)) * H / (2 * sy)
    n = np.stack([-gx, -gy, np.ones_like(h)], -1)
    n /= np.linalg.norm(n, axis=-1, keepdims=True)
    return n * .5 + .5

def blur(a, r):
    k = np.exp(-np.linspace(-2, 2, 2 * r + 1) ** 2); k /= k.sum()
    for ax in (0, 1):
        a = sum(np.roll(a, i - r, ax) * k[i] for i in range(2 * r + 1))
    return a

def noise(shape, cells, seed=0, octaves=3):
    """tiling smooth value noise in -1..1"""
    rng = np.random.default_rng(seed); out = np.zeros(shape); amp = 1; tot = 0
    for o in range(octaves):
        cy, cx = cells[0] * 2 ** o, cells[1] * 2 ** o
        g = rng.uniform(-1, 1, (cy, cx))
        y = np.arange(shape[0]) / shape[0] * cy; x = np.arange(shape[1]) / shape[1] * cx
        iy, ix = y.astype(int), x.astype(int); fy, fx = y - iy, x - ix
        fy, fx = (fy * fy * (3 - 2 * fy))[:, None], (fx * fx * (3 - 2 * fx))[None]
        a, b = g[np.ix_(iy % cy, ix % cx)], g[np.ix_(iy % cy, (ix + 1) % cx)]
        c, d = g[np.ix_((iy + 1) % cy, ix % cx)], g[np.ix_((iy + 1) % cy, (ix + 1) % cx)]
        out += amp * lerp(lerp(a, b, fx), lerp(c, d, fx), fy); tot += amp; amp *= .5
    return out / tot

def vdb_mesh(f, lo, hi, vox):
    lo = np.array(lo, float); n = np.ceil((np.array(hi) - lo) / vox).astype(int) + 1
    ax = [lo[i] + np.arange(n[i]) * vox for i in range(3)]
    P = np.stack(np.meshgrid(*ax, indexing='ij'), -1)
    D = np.stack([f(P[i]) for i in range(n[0])]).astype(np.float32)
    g = openvdb.FloatGrid(1.0); g.copyFromArray(D)
    V, Q = g.convertToQuads(0.0)
    return np.asarray(V, float) * vox + lo, np.asarray(Q).astype(int)

def grad(f, V, e=1e-3):
    g = np.zeros_like(V)
    for i in range(3):
        d = np.zeros(3); d[i] = e
        g[:, i] = f(V + d) - f(V - d)
    return g / np.maximum(np.linalg.norm(g, axis=1, keepdims=True), 1e-9)

def quad_edges(Q):
    return np.concatenate([Q[:, [0, 1]], Q[:, [1, 2]], Q[:, [2, 3]], Q[:, [3, 0]]])

def relax(f, V, Q, it=6):
    """even out the quads and keep every vertex on the implicit surface"""
    E = quad_edges(Q)
    for _ in range(it):
        S = np.zeros_like(V); C = np.zeros(len(V))
        np.add.at(S, E[:, 0], V[E[:, 1]]); np.add.at(C, E[:, 0], 1)
        np.add.at(S, E[:, 1], V[E[:, 0]]); np.add.at(C, E[:, 1], 1)
        n = grad(f, V)
        d = S / np.maximum(C, 1)[:, None] - V
        d -= n * (d * n).sum(1, keepdims=True)
        V = V + .5 * d
        V = V - n * f(V)[:, None] * .8
    for _ in range(3): V = V - grad(f, V) * f(V)[:, None] * .8
    return V

def orient(V, Q, f):
    c = V[Q].mean(1); n = np.cross(V[Q[:, 1]] - V[Q[:, 0]], V[Q[:, 2]] - V[Q[:, 0]])
    return Q if (n * grad(f, c)).sum(1).mean() > 0 else Q[:, ::-1]

def pieces(n, Q):
    """connected component label of every quad"""
    par = np.arange(n)
    for _ in range(800):
        old = par.copy(); m = par[Q].min(1)
        for i in range(4): np.minimum.at(par, Q[:, i], m)
        if (par == old).all(): break
    return par[Q[:, 0]]

def compact(V, Q):
    used = np.unique(Q); rm = -np.ones(len(V), int); rm[used] = np.arange(len(used))
    return V[used], rm[Q]

def in_poly(px, pz, poly):
    inside = np.zeros(px.shape, bool); n = len(poly)
    for i in range(n):
        (x1, y1), (x2, y2) = poly[i], poly[(i + 1) % n]
        c = ((y1 > pz) != (y2 > pz))
        inside ^= c & (px < (x2 - x1) * (pz - y1) / (y2 - y1 + 1e-15) + x1)
    return inside

# ---------------------------------------------------------------- hair field
def hair_groove(p):
    """soft locks: grooves that follow a gentle S from the crown to the nape"""
    th = np.arctan2(p[..., 0], p[..., 1])
    z = p[..., 2]
    a = th + .10 * np.sin((z - 1.0) * 9 + 1.3) * np.sign(th) * sstep(0, .3, np.abs(th))
    lock = np.abs(np.sin(a * 5.5 + .35 * np.sin(z * 11)))
    fine = np.abs(np.sin(a * 16.5 + .6 * np.sin(z * 8 + 2)))
    return .021 * (lock ** .7 - .7) + .0055 * (fine ** .8 - .6)

def sd_hair(p):
    x, y, z = p[..., 0], p[..., 1], p[..., 2]
    ax = np.abs(x)
    h = sd_head(p, ears=False, neck=False, detail=False)
    th = np.arctan2(x, y)
    # back mass, a soft bob that flares a little at the nape
    fl = 1 + .10 * sstep(1.40, 1.10, z)
    back = ellipsoid(np.stack([x / fl, y, z], -1), (0, .080, 1.300), (.366, .305, .400))
    curl = .022 * np.abs(np.sin(th * 5.5 + .3))
    back = smax(back, 1.045 - curl + .16 * sstep(.10, -.02, y) - z, .05)
    back = smax(back, (.062 + .05 * sstep(1.30, 1.10, z) - .045 * sstep(1.36, 1.44, z)) - y, .03)
    back = back - hair_groove(p) * sstep(1.55, 1.42, z)
    # close cap with the sideburn in front of the ear
    lift = .017 + .004 * np.sin(np.arctan2(y, ax) * 26 + z * 30)
    front = np.arctan2(ax, -y)                    # 0 at the nose, pi/2 at the ear
    line = 1.575 - .27 * sstep(.86, 1.42, front) + .004 * np.sin(front * 30)
    cap = smax(h - lift, line - z, .018)
    d = smin(cap, back, .03)
    r = np.maximum(np.hypot(x, y), 1e-6); zl = z + crown_drop(-y / r, 1.5) - CZ      # tucked under the crown band
    lim = (np.hypot(x / (.384 * CR), (y - .012) / (.359 * CR)) - 1) * .34
    return smax(d, lim - .10 * sstep(1.500, 1.425, zl), .012)

# ---------------------------------------------------------------- head mesh
def uv_dir(V):
    d = V - HC
    th = np.arctan2(d[:, 0], -d[:, 1]) / pi
    el = np.arctan2(d[:, 2], np.hypot(d[:, 0], d[:, 1])) / pi + .5
    return np.stack([.5 + .5 * th * 2.5 / (1 + 1.5 * np.abs(th)), el], -1)

NA, NM = 44, 48
def eye_ring(d, side=1):
    a = np.arange(NA) / NA * 2 * pi
    X = EA * np.cos(a); u, l, _ = lid_curves(X)
    Z = np.where(np.sin(a) >= 0, u, l) + ETILT * X
    nx = np.cos(a) * (.8 if d < 0 else 1)
    return np.stack([side * (EX + X + d * nx), EZ + Z + d * np.sin(a)], -1), np.sin(a) >= -1e-9

def mouth_ring(d):
    a = np.arange(NM) / NM * 2 * pi
    X = (MW + d * .9) * np.cos(a); s = np.sin(a)
    return np.stack([X, mouth_z(np.clip(X, -MW * 1.1, MW * 1.1)) + d * np.sign(s) * np.abs(s) ** .85], -1), s >= -1e-9

def build_head():
    f = sd_head
    V, Q = vdb_mesh(f, (-.5, -.45, .93), (.5, .45, 1.78), .0125)
    V = relax(f, V, Q, 8); Q = orient(V, Q, f)
    # open neck, no surface below the crown or hidden inside the hair
    keep = (V[:, 2] > .981) & (V[:, 2] < 1.63) & ~(sd_hair(V) < -.028)
    front = (V[:, 1] < -.06) & (np.abs(V[:, 0]) < .300) & (V[:, 2] > 1.064) & (V[:, 2] < EZ + .118)
    front &= grad(f, V)[:, 1] < -.34
    keep &= ~front
    Q = Q[keep[Q].all(1)]
    lab = pieces(len(V), Q); Q = Q[lab == np.bincount(lab).argmax()]
    V, Q = compact(V, Q)
    seen = set(map(tuple, quad_edges(Q).tolist())); bd = {a: b for a, b in seen if (b, a) not in seen}
    loops = []
    while bd:
        s, b = bd.popitem(); lp = [s]
        while b != s and b in bd: lp.append(b); b = bd.pop(b)
        loops.append(lp)
    cen = [(V[l].mean(0), l) for l in loops]
    for c, l in cen:
        if c[2] < 1.0:                            # clean ring at the neck
            V[l, 2] = .980; V[l, :2] *= (.085 / np.hypot(V[l, 0], V[l, 1]))[:, None]
    face_loop = max((c for c in cen if c[0][1] < -.1 and c[0][2] < 1.35), key=lambda c: len(c[1]))[1]
    log('loops', [(len(l), c.round(2).tolist()) for c, l in cen])
    outer = V[face_loop][:, [0, 2]]

    verts = [V]; faces = [tuple(q) for q in Q]; off = len(V)
    tag = [np.zeros(len(V), int)]                 # 1 upper lid, 2 lower lid, 3/5 above, 4/6 below the lip line
    uvp = [V]                                     # position used for the texture lookup
    cdt = []
    def strip(a0, b0, N, flip):
        for i in range(N):
            j = (i + 1) % N
            q = (a0 + i, a0 + j, b0 + j, b0 + i)
            faces.append(q[::-1] if flip else q)
    # lids: rings on the skin, then a rolled edge that dives behind the eyeball surface
    for side in (1, -1):
        for k, (d, dep) in enumerate([(.027, 0), (.0215, 0), (.0165, 0), (.012, 0), (.008, 0), (.004, 0), (.0012, .0006),
                                      (-.0010, .0026), (-.0022, .0062), (-.0026, .0125), (-.001, .024)]):
            xz, up = eye_ring(d, side)
            y = surf_y(xz[:, 0], xz[:, 1])
            verts.append(np.stack([xz[:, 0], y + dep, xz[:, 1]], -1)); tag.append(np.where(up, 1, 2))
            uvp.append(np.stack([xz[:, 0], y, xz[:, 1]], -1))
            if k == 0: cdt.append((np.arange(off, off + NA), xz))
            else: strip(off - NA, off, NA, side < 0)
            off += NA
    pocket = []
    for k, (d, dep) in enumerate([(.034, 0), (.027, 0), (.0205, 0), (.0150, 0), (.0105, 0), (.0068, 0), (.0038, 0), (.0016, .0003),
                                  (.0004, .0024), (.0003, .008), (-.004, .020), (-.014, .034)]):
        xz, up = mouth_ring(d)
        P = np.stack([xz[:, 0], surf_y(xz[:, 0], xz[:, 1]) + dep, xz[:, 1]], -1)
        verts.append(P); tag.append(np.where(up, 3, 4)); uvp.append(P)
        if k == 0: cdt.append((np.arange(off, off + NM), xz))
        else: strip(off - NM, off, NM, False)
        if dep >= .008: pocket.append(np.arange(off, off + NM))
        off += NM
    last = np.arange(off - NM, off)               # back wall of the mouth
    faces.append((last[1], last[NM - 1], last[0])[::-1])
    for i in range(1, NM // 2 - 1): faces.append((last[i], last[i + 1], last[NM - i - 1], last[NM - i]))
    faces.append((last[NM // 2 - 1], last[NM // 2], last[NM // 2 + 1]))
    # fill between the loops with an even point set
    sp = .0098
    gx, gz = np.meshgrid(np.arange(-41, 42) * sp, np.arange(1.0, 1.54, sp * .866))
    gx = (gx + (np.arange(gx.shape[0]) % 2)[:, None] * sp * .5).ravel(); gz = gz.ravel()
    ok = in_poly(gx, gz, outer)
    for l in cdt: ok &= ~in_poly(gx, gz, l[1])
    for l in [outer] + [l[1] for l in cdt]:
        seg = np.concatenate([l, (l + np.roll(l, -1, 0)) / 2])
        ok &= np.sqrt(((np.stack([gx, gz], -1)[:, None] - seg[None]) ** 2).sum(-1)).min(1) > sp * .62
    fx, fz = gx[ok], gz[ok]
    P = np.stack([fx, surf_y(fx, fz), fz], -1)
    verts.append(P); tag.append(np.where(fz >= mouth_z(fx), 5, 6)); uvp.append(P)
    ids, co, ed = [], [], []
    for l, c in [(face_loop, outer)] + cdt:
        n0 = len(ids); ids += list(l); co += [tuple(q) for q in c]
        ed += [(n0 + i, n0 + (i + 1) % len(l)) for i in range(len(l))]
    ids += list(range(off, off + len(P))); co += list(zip(fx, fz)); off += len(P)
    r = delaunay_2d_cdt([Vector(c) for c in co], ed, [], 0, 1e-7, True)
    c2 = np.array([tuple(v) for v in r[0]]); tri = np.array([list(t) for t in r[2]]); orig = [o[0] if o else -1 for o in r[3]]
    A = c2[tri]; m = A.mean(1)
    ok = in_poly(m[:, 0], m[:, 1], outer)
    for l in cdt: ok &= ~in_poly(m[:, 0], m[:, 1], l[1])
    e1, e2 = A[:, 1] - A[:, 0], A[:, 2] - A[:, 0]; area = e1[:, 0] * e2[:, 1] - e1[:, 1] * e2[:, 0]
    for t, o, ar in zip(tri, ok, area):
        if not o or abs(ar) < 1e-10: continue
        t = tuple(ids[orig[i]] for i in t)        # counter clockwise in x,z faces -y
        faces.append(t if ar > 0 else t[::-1])
    V = np.concatenate(verts); tag = np.concatenate(tag); uvp = np.concatenate(uvp)

    uv = uv_dir(uvp); pk = np.zeros(len(V), bool)
    for l in pocket: pk[l] = True
    loopuv = []
    for q in faces:
        q = list(q); u = uv[q].copy()
        if pk[q].all(): u = np.array([[.5, .02]] * len(q)) + (V[q][:, [0, 2]] - [0, 1.12]) * .05
        elif np.ptp(u[:, 0]) > .5: u[u[:, 0] < .5, 0] += 1
        loopuv.append(u)

    # shape keys
    keys = {}; B = V.copy(); X = np.abs(V[:, 0]) - EX
    idx = np.where((V[:, 1] < -.1) & (np.abs(X) < EA) & (np.abs(V[:, 2] - EZ) < .14))[0]
    up = np.where(tag[idx] == 1, True, np.where(tag[idx] == 2, False, V[idx, 2] - EZ - ETILT * X[idx] >= 0))
    z2 = blink_xz(V[idx, 0], V[idx, 2], up)
    depth = V[idx, 1] - surf_y(V[idx, 0], V[idx, 2])
    B[idx, 2] = z2; B[idx, 1] = drape_y(V[idx, 0], z2) + depth - np.where(up & (tag[idx] == 1), .0008, 0)
    moved = np.abs(z2 - V[idx, 2]) < 1e-9
    B[idx[moved]] = V[idx[moved]]
    keys['blink'] = B
    keys['smile'] = V + smile_d(V)
    low = np.where((tag == 4) | (tag == 6), True, np.where((tag == 3) | (tag == 5), False, V[:, 2] < mouth_z(V[:, 0])))
    keys['mouth_open'] = V + open_d(V, low)
    ob = new_object('head', V, faces, np.concatenate(loopuv), ['skin'])
    add_keys(ob, keys)
    return ob

# ---------------------------------------------------------------- skin texture
def sd_drop(x, z, r, h):
    """tilak: round base, long pointed top"""
    t = np.clip(z / h, 0, 1)
    w = r * np.sqrt(np.clip(1 - np.clip(-z / r, 0, 1) ** 2, 0, 1)) * np.where(z > 0, (1 - t) ** .8 * (1 + .25 * np.sin(t * pi)), 1)
    return np.abs(x) - w + np.where((z > h) | (z < -r), 1, 0)

def skin_textures(N=2048):
    M = 640
    u = (np.arange(M) + .5) / M
    s = 2 * u - 1; th = s / (2.5 - 1.5 * np.abs(s)) * pi
    el = (u - .5) * pi
    D = np.stack([np.cos(el)[:, None] * np.sin(th)[None], -np.cos(el)[:, None] * np.cos(th)[None],
                  np.repeat(np.sin(el)[:, None], M, 1)], -1)
    t = np.full((M, M), .60)
    f = lambda p: sd_head(p, ears=False, neck=False)
    for _ in range(36): t = t - .8 * f(HC + D * t[..., None])
    P = HC + D * t[..., None]
    g = (np.arange(N) + .5) / N * M - .5          # bilinear upsample of the smooth position map
    i0 = np.clip(np.floor(g).astype(int), 0, M - 2); fr = g - i0
    A = P[i0] * (1 - fr)[:, None, None] + P[i0 + 1] * fr[:, None, None]
    P = A[:, i0] * (1 - fr)[None, :, None] + A[:, i0 + 1] * fr[None, :, None]
    x, y, z = P[..., 0], P[..., 1], P[..., 2]; ax = np.abs(x)
    fr = sstep(-.02, -.12, y)
    C = np.broadcast_to(srgb(SKIN), P.shape).copy()
    def mix(col, a):
        nonlocal C
        C = C * (1 - a[..., None]) + np.asarray(col) * a[..., None]
    n = noise((N, N), (14, 20), 3, 3)
    C = C * (1 + .010 * n[..., None] * np.array([.6, 1, 1.2]))
    mix(srgb('#FFDCC8'), .50 * gauss(ax / .20) * gauss((z - 1.40) / .12) * fr)                  # light brow
    mix(srgb('#FF86A0'), .84 * np.exp(-(((ax - .238) / .104) ** 2 + ((z - 1.192) / .076) ** 2) ** 1.1) * fr)   # airbrushed rose cheeks
    mix(srgb('#F98E86'), .40 * gauss(x / .036) * gauss((z - NZ) / .030) * fr)                   # nose
    mix(srgb('#FFB9A0'), .60 * sstep(1.13, 1.03, z))                 # chin
    mix(srgb('#F58C86'), .60 * sstep(.320, .345, ax) * gauss((z - 1.32) / .13) * sstep(-.12, -.02, y))      # ears
    X = ax - EX; Zl = z - EZ - ETILT * X
    uu, ll, _ = lid_curves(X); inx = sstep(EA + .010, EA - .010, np.abs(X))
    mix(srgb('#EE9A8A'), .35 * inx * gauss((Zl - uu - .010) / .014) * fr)
    mix(srgb('#D98474'), .30 * inx * gauss((Zl - ll) / .0045) * fr)
    mix(srgb('#A8503F'), .55 * inx * gauss((Zl - uu) / .0055) * fr)
    m = mouth_z(x); tp = np.clip(1 - (ax / MW) ** 2, 0, 1)
    mix(srgb('#EE7F7C'), .38 * tp ** .6 * gauss((z - m + .003) / .0085) * fr)                    # a breath of colour, no painted lips
    mix(srgb('#BE3540'), .92 * sstep(MW * 1.10, MW * .96, ax) * gauss((z - m) / (.0016 + .0014 * tp)) * fr)
    mix(srgb('#E27A74'), .30 * gauss((ax - MW - .003) / .008) * gauss((z - MZ - MRISE - .002) / .008) * fr)
    def cov(d): return sstep(.0009, -.0009, d)
    ash = np.zeros(x.shape)
    if arg('--tilak', 'u') == 'lines':            # three ash lines behind the red drop
        for k, hw in enumerate((.070, .076, .070)):
            zc = 1.440 + .0190 * k - .010 * (ax / .10) ** 2
            ash = np.maximum(ash, cov(np.hypot(np.maximum(ax - hw, 0), z - zc) - (.0056 - .0010 * np.minimum(ax / hw, 1) ** 2)))
        dz, dr, dh = 1.447, .0150, .060; dot = np.zeros(x.shape)
    else:                                         # white U holding the drop, red dot below
        zb, ro = 1.464, .0385                      # centre of the bend, middle of the stroke
        sw = .0062 + .0024 * sstep(zb + .06, zb - .04, z)
        d = np.where(z < zb, np.abs(np.hypot(ax, (z - zb) * .92) - ro), np.abs(ax - ro - .05 * np.maximum(z - zb, 0)))
        ash = cov(d - sw) * sstep(1.548, 1.546, z)
        dz, dr, dh = 1.458, .0170, .074
        dot = cov(np.hypot(x, z - 1.392) - .0160) * fr
    ash = ash * fr
    mix(srgb('#FFFDFA'), .97 * ash)
    drop = np.maximum(cov(sd_drop(x, z - dz, dr, dh)) * fr, dot)
    mix(srgb('#DC1631'), drop)
    mix(srgb('#F4506A'), drop * .55 * np.maximum(gauss((x + .004) / .006) * gauss((z - dz - .004) / .012), gauss((x + .004) / .005) * gauss((z - 1.396) / .005)))
    C[:int(N * .05)] = srgb('#6E1B1E')            # mouth interior swatch, under the neck where nothing else maps
    R = .36 + .015 * n
    R = lerp(R, .30, tp * gauss((z - m) / .010) * fr); R = lerp(R, .50, ash * (1 - drop)); R = lerp(R, .38, drop)
    R -= .07 * gauss(x / .03) * gauss((z - NZ) / .025) * fr
    R = np.stack([np.ones_like(R), R, np.zeros_like(R)], -1)[::2, ::2]
    material('skin', image('skin_color', C), image('skin_rough', R, False), coat=.22, coat_r=.24, emis=srgb('#FF9C7C'), estr=.07)

# ---------------------------------------------------------------- eyes
def build_eyes():
    N = 1024
    g = (np.arange(N) + .5) / N * 2 - 1
    X, Z = np.meshgrid(g, g); EXT = .165          # half size of the painted disc in units
    x, z = X * EXT, Z * EXT; r = np.hypot(x, z); a = np.arctan2(z, x)
    C = np.broadcast_to(srgb('#FBF6F1'), (N, N, 3)).copy()
    def mix(col, al):
        nonlocal C
        C = C * (1 - al[..., None]) + np.asarray(col) * al[..., None]
    mix(srgb('#F2C3B6'), .45 * sstep(.062, .085, r))
    mix(srgb('#B9A6A4'), .55 * sstep(.020, .062, z))                       # lid shadow
    ri = .0525; aa = .0011
    iris = sstep(aa * 1.6, -aa * 1.6, r - ri); t = np.clip(r / ri, 0, 1)
    fib = .5 + .5 * np.sin(a * 58 + 3 * np.sin(a * 7) + 2 * np.sin(a * 13)) * np.sin(t * 9 + 2 * np.sin(a * 11))
    low = sstep(.045, -.045, z)
    col = lerp(srgb('#0B0504'), srgb('#1E0B07'), (low * t)[..., None])                              # nearly black
    col = lerp(col, srgb('#8A3420'), ((.35 + .65 * low) * gauss((t - .88) / .085) * (.75 + .25 * fib))[..., None])   # thin warm rim
    col = lerp(col, srgb('#220A06'), sstep(.93, 1.0, t)[..., None] * .8)
    C = lerp(C, col, iris[..., None])
    E = np.zeros((N, N, 3))
    for cx, cz, rx, rz, s, soft in ((-.0150, .0205, .0145, .0135, .95, .30), (.0190, -.0205, .0046, .0046, .75, .15)):
        al = sstep(1 + soft, 1 - soft, np.hypot((x - cx) / rx, (z - cz) / rz)) * s
        mix((1, 1, 1), al); E = np.maximum(E, al[..., None] * .85)
    material('eye', image('eye_color', C), .30, coat=0, spec=.10, emis=image('eye_glint', E), estr=.6)
    MA, MR = 40, 13; amax = .66
    for side, nm in ((1, 'eye_L'), (-1, 'eye_R')):
        n = eye_n() * [side, 1, 1]; c = EYE_C * [side, 1, 1]
        rx = np.cross([0, 0, 1.], n); rx /= np.linalg.norm(rx); rz = np.cross(n, rx)
        V = [c + n * ER]
        for i in range(1, MR + 1):
            q = amax * i / MR
            for j in range(MA):
                b = 2 * pi * j / MA
                V.append(c + ER * (n * math.cos(q) + math.sin(q) * (rx * math.cos(b) + rz * math.sin(b))))
        V = np.array(V)
        F = [(0, 1 + j, 1 + (j + 1) % MA) for j in range(MA)]
        for i in range(MR - 1):
            for j in range(MA):
                p, q = 1 + i * MA + j, 1 + i * MA + (j + 1) % MA
                F.append((p, p + MA, q + MA, q))
        fc = V[list(F[0])]
        if np.cross(fc[1] - fc[0], fc[2] - fc[0]) @ n < 0: F = [f[::-1] for f in F]
        # paint is projected along the gaze and centred in the opening
        gx, gz = side * (EX - .015), EZ + .001
        uv = np.stack([V[:, 0] - gx, V[:, 2] - gz], -1) / EXT * .5 + .5
        uv = uv[np.concatenate([list(f) for f in F])]
        ob = new_object(nm, V - c, F, uv, ['eye']); ob.location = c
        add_keys(ob, {'blink': V - c - n * .011})

# ---------------------------------------------------------------- lashes and brows
def sweep(c, off, widths, thick, prof=7):
    """raised strip on the face: centers (n,2) in x,z; lens shaped section"""
    n = len(c)
    t = np.gradient(c, axis=0); t /= np.linalg.norm(t, axis=1, keepdims=True)
    nrm = np.stack([-t[:, 1], t[:, 0]], -1)
    a = pi * np.arange(prof) / (prof - 1)
    o = -np.cos(a)[None] * np.asarray(widths)[:, None] + np.asarray(off)[:, None]
    V = c[:, None] + nrm[:, None] * o[..., None]
    S = np.sin(a)[None].clip(0) ** .75 * np.asarray(thick)[:, None]
    return V.reshape(-1, 2), S.ravel(), n, prof

def strip_faces(n, p):
    F = [(i * p + j, i * p + j + 1, (i + 1) * p + j + 1, (i + 1) * p + j) for i in range(n - 1) for j in range(p - 1)]
    return F + [tuple(e * p + j for j in range(p)) for e in (0, n - 1)]

def finish_strip(parts, name, mat):
    Vs, Fs, UVs, K, off = [], [], [], {}, 0
    for V, F, uv, keys in parts:
        f = [q for q in F if len(q) == 4]; Q = np.array(f)
        ny = np.cross(V[Q[:, 1]] - V[Q[:, 0]], V[Q[:, 2]] - V[Q[:, 0]])[:, 1].sum()
        Fs += [tuple(i + off for i in (q if ny < 0 else q[::-1])) for q in f]
        Vs.append(V); UVs.append(uv); off += len(V)
        for k, v in keys.items(): K.setdefault(k, []).append(v)
    uv = np.concatenate(UVs)
    ob = new_object(name, np.concatenate(Vs), Fs, uv[np.concatenate([list(f) for f in Fs])], [mat])
    add_keys(ob, {k: np.concatenate(v) for k, v in K.items()})
    return ob

def build_lashes():
    parts = []; lid = []
    for side in (1, -1):
        def put(c, w, th, off, root=None):
            V2, S, n, p = sweep(c * [side, 1], np.asarray(off) * side, w, th)
            V = np.stack([V2[:, 0], drape_y(V2[:, 0], V2[:, 1]) - S + .0012, V2[:, 1]], -1)
            ci = np.repeat(np.arange(n), p); B = V.copy()
            dz = blink_xz(c[:, 0], c[:, 1], np.ones(n, bool)) - c[:, 1]
            dz[-9:] -= .012 * np.linspace(0, 1, 9)                     # the wing settles with the lid
            if root is None:
              for _ in range(10): dz[1:-1] = .25 * dz[:-2] + .5 * dz[1:-1] + .25 * dz[2:]
            if root is None: lid.append(dz); B[:, 2] += dz[ci]
            else: B[:, 2] = c[0, 1] + lid[-1][root] - (V[:, 2] - c[0, 1]) * .45      # points fold down with the lid
            B[:, 1] = drape_y(B[:, 0], B[:, 2]) - S + .0006
            uv = np.stack([ci / (n - 1), np.tile(np.arange(p) / (p - 1), n)], -1)
            parts.append((V, strip_faces(n, p), uv, {'blink': B, 'smile': V + smile_d(V) * [0, 1, .5], 'mouth_open': V}))
        # lid line with the wing grown out of the outer corner
        a = np.linspace(pi * .97, .12, 30); X = EA * np.cos(a); u, _, _ = lid_curves(X)
        c = np.stack([EX + X, EZ + u + ETILT * X], -1)
        t = np.linspace(0, 1, 12)[1:]; e = c[-1]
        c = np.concatenate([c, np.stack([e[0] + .003 + .040 * t - .004 * t ** 3, e[1] - .002 + .002 * t + .029 * t ** 2.4], -1)])
        s = np.concatenate([[0], np.cumsum(np.linalg.norm(np.diff(c, axis=0), axis=1))]); s /= s[-1]
        q = np.linspace(0, 1, 40); c = np.stack([np.interp(q, s, c[:, 0]), np.interp(q, s, c[:, 1])], -1)
        for _ in range(2): c[1:-1] = .25 * c[:-2] + .5 * c[1:-1] + .25 * c[2:]
        w = np.maximum((.0018 + .0072 * sstep(0, .50, q)) * np.clip((1 - q) / .30, 0, 1) ** .60 * (1 + .15 * gauss((q - .70) / .12)), .0003)
        th = np.maximum((.0035 + .0045 * sstep(0, .5, q)) * np.clip((1 - q) / .12, 0, 1) ** .6, .0004)
        put(c, w, th, w * .60)
        for x0, L, ang in ((.58, .034, .72), (.70, .034, .50)):        # two short chunky points that follow the lid
            i = int(x0 * 39); t = np.linspace(0, 1, 9)
            cc = c[i] + np.outer(t * L, [math.cos(ang), math.sin(ang)]) + np.outer(t ** 2 * .006, [-.3, 1])
            put(cc, np.maximum(.0068 * (1 - t) ** .80, .0003), np.maximum(.0062 * (1 - t) ** .6, .0004), np.zeros(9), i)
    finish_strip(parts, 'lashes', 'lash')
    parts = []
    for side in (1, -1):
        t = .5 - .5 * np.cos(np.linspace(0, pi, 26))        # dense ends for a round shape
        P0, P1, P2, P3 = map(np.array, ((.096, 1.432), (.135, 1.466), (.215, 1.472), (.268, 1.424)))
        c = ((1 - t) ** 3)[:, None] * P0 + (3 * t * (1 - t) ** 2)[:, None] * P1 + (3 * t * t * (1 - t))[:, None] * P2 + (t ** 3)[:, None] * P3
        w = np.maximum(.0225 * np.sqrt(np.clip(1 - np.clip(1 - t / .15, 0, 1) ** 2, 0, 1)) * (1 - .10 * t) * np.sqrt(np.clip(1 - np.clip((t - .35) / .65, 0, 1) ** 2, 0, 1)) ** 1.1, .0006)
        V2, S, n, p = sweep(c * [side, 1], np.zeros(26), w, .0125 * np.sqrt(np.clip(w / .0225, 0, 1)), 9)
        V = np.stack([V2[:, 0], surf_y(V2[:, 0], V2[:, 1]) - S + .0022, V2[:, 1]], -1)
        uv = np.stack([np.repeat(t, p), np.tile(np.arange(p) / (p - 1), n)], -1)
        def shift(dz):
            W = V.copy(); W[:, 2] += dz; W[:, 1] = surf_y(W[:, 0], W[:, 2]) - S + .0022; return W
        parts.append((V, strip_faces(n, p), uv, {'blink': shift(-.004), 'smile': shift(.006), 'mouth_open': V}))
    finish_strip(parts, 'brows', 'lash')

# ---------------------------------------------------------------- hair
def hair_textures(N=1024):
    u = (np.arange(N) + .5) / N; U, Z = np.meshgrid(u, u)
    w = noise((N, N), (3, 6), 5, 2) * .012
    h = np.zeros((N, N)); rng = np.random.default_rng(2)
    for f_, a in ((46, .5), (92, .3), (170, .2)):
        h += a * np.abs(np.sin((U + w) * f_ * pi + rng.uniform(0, 6)))
    h += .25 * noise((N, N), (2, 180), 8, 2)
    C = lerp(srgb('#120B0B'), srgb('#3A2622'), np.clip(h * .8, 0, 1)[..., None])
    R = .36 + .10 * (1 - np.clip(h, 0, 1))
    material('hair', image('hair_color', C), image('hair_rough', np.stack([R * 0 + 1, R, R * 0], -1), False),
             normal=image('hair_normal', height_normal(h * .0032, 2.4, .6), False), nstr=.8, coat=.25, coat_r=.25)
    U, W = np.meshgrid((np.arange(512) + .5) / 512, (np.arange(512) + .5) / 512)
    g = .5 * np.abs(np.sin((W * 9 + U * 3 + .35 * np.sin(U * 2 * pi)) * pi)) + .3 * np.abs(np.sin((W * 17 + U * 5) * pi)) + .2 * noise((512, 512), (40, 5), 4, 2)
    material('lash', srgb('#170D0C'), .40, normal=image('lash_normal', height_normal(g * .0030, .19, .043), False), nstr=.35)

def build_hair():
    V, Q = vdb_mesh(sd_hair, (-.52, -.45, .92), (.52, .52, 1.80), .0155)
    V = relax(sd_hair, V, Q, 4); Q = orient(V, Q, sd_hair)
    hid = (sd_head(V, ears=False) < -.012) | (V[:, 2] > 1.63)
    Q = Q[~hid[Q].all(1)]
    lab = pieces(len(V), Q); Q = Q[np.bincount(lab)[lab] > 200]
    V, Q = compact(V, Q)
    u = np.arctan2(V[:, 0], -V[:, 1] + .05) / (2 * pi) + .5; v = (V[:, 2] - .98) / .65
    uv = np.stack([u, v], -1)[Q]
    wrap = np.ptp(uv[..., 0], axis=1) > .5
    uv[wrap, :, 0] += (uv[wrap, :, 0] < .5)
    return new_object('hair', V, Q, uv.reshape(-1, 2), ['hair'])

# ---------------------------------------------------------------- crown
# gold atlas rows (v ranges). The first three tile along u; the last is a cavity ramp:
# v low = deep recess, v high = polished edge, so every ornament picks its own occlusion.
A_BAND, A_DOME, A_RING, A_RAMP = (.004, .296), (.304, .596), (.604, .716), (.75, .99)
MOTIFS = 20                                      # scroll lobes around the band
BAND_H = .088
CROWN_TIP = float(arg('--tip', '2.12'))          # shared landmark; a higher value stretches only what is above the band
def lift(z): return np.where(z > 1.64, 1.64 + (z - 1.64) * (CROWN_TIP - CZ - 1.64) / .38, z)

def polyline_dist(X, Y, pts):
    d = np.full(X.shape, 9.0)
    for i in range(len(pts) - 1):
        a, b = pts[i], pts[i + 1]; ab = b - a; l2 = max(ab @ ab, 1e-12)
        c0, c1 = np.searchsorted(X[0], [min(a[0], b[0]) - .02, max(a[0], b[0]) + .02])
        if c1 <= c0: continue
        x, y = X[:, c0:c1] - a[0], Y[:, c0:c1] - a[1]
        t = np.clip((x * ab[0] + y * ab[1]) / l2, 0, 1)
        d[:, c0:c1] = np.minimum(d[:, c0:c1], np.hypot(x - t * ab[0], y - t * ab[1]))
    return d

def filigree(W, H, P, HT):
    """scrolling vine: a wave with a spiral and leaves in every lobe; two lobes make one period"""
    w2 = W // 2
    X, Y = np.meshgrid((np.arange(w2) + .5) / w2 * 2 * P, (np.arange(H) + .5) / H * HT - HT / 2)
    h = np.zeros(X.shape)
    def ridge(d, r, a): return a * np.sqrt(np.clip(1 - (d / r) ** 2, 0, 1))
    A = HT * .34
    for o in (-2 * P, 0, 2 * P):
        for sg, k in ((1, 0), (-1, 1)):
            # stem crest at x = kP on the side sg, spiral hangs from it into the lobe
            cx, cy = o + k * P, -sg * HT * .06
            xs = np.linspace(-.5 * P, .5 * P, 40)
            h = np.maximum(h, ridge(polyline_dist(X, Y, np.stack([cx + xs, sg * A * np.cos(pi * xs / P)], -1)), .0064, 1))
            t = np.linspace(0, 1, 70); R = HT * .30 * (1 - t) ** .8 + .004; a = sg * (pi * .80 - t * pi * 3.0)
            h = np.maximum(h, ridge(polyline_dist(X, Y, np.stack([cx + R * np.cos(a), cy + R * np.sin(a)], -1)), .0054, .92))
            h = np.maximum(h, 1.15 * np.sqrt(np.clip(1 - ((X - cx) ** 2 + (Y - cy) ** 2) / .0100 ** 2, 0, 1)))
            for ox, oy, ang, L, wd in ((.40, .04, .55, .040, .0092), (.44, .00, 1.35, .036, .0085), (-.40, .04, pi - .55, .034, .0085), (.02, -.31, -.10, .030, .0070), (-.02, -.31, pi + .10, .030, .0070)):
                aa = ang * sg; bx, by = cx + ox * P, sg * oy * HT
                u = (X - bx) * math.cos(aa) + (Y - by) * math.sin(aa); v = -(X - bx) * math.sin(aa) + (Y - by) * math.cos(aa)
                tt = np.clip(u / L, 0, 1); q = np.abs(v) / (1.40 * wd * np.sin(pi * tt ** .75).clip(0) ** .8 + 1e-5)
                h = np.maximum(h, np.where((u > 0) & (u < L), .95 * np.clip(1 - q * q, 0, 1) ** .5 * (1 - .5 * gauss(v / .0013)), 0))
    s = 2 * P / 24
    dots = np.clip(1 - ((X / s % 1 - .5) ** 2 + (Y / s % 1 - .5) ** 2) / .12, 0, 1) * .12
    return np.concatenate([np.maximum(h, dots)] * 2, 1)

GOLD = {}
def gold_textures(N=2048):
    cav = np.ones((N, N)); rough = np.full((N, N), .24); nrm = np.zeros((N, N, 3)); nrm[...] = (.5, .5, 1)
    def rows(r): return int(round(r[0] * N)), int(round(r[1] * N))
    a, b = rows(A_BAND); P = 2.42 / MOTIFS        # filigree band
    f = filigree(N, b - a, P, BAND_H); amp = .0080; low = blur(f, 22)
    nrm[a:b] = height_normal((f - .85 * low) * amp, 4 * P, BAND_H)
    cav[a:b] = np.clip(.30 + .80 * f - .22 * blur(f, 16), 0, 1); rough[a:b] = .42 - .22 * np.clip(f, 0, 1)
    GOLD['band'] = low * amp
    a, b = rows((.30, .60)); rough[a:b] = .33      # satin dome
    a, b = rows(A_RING); X, Y = np.meshgrid((np.arange(N) + .5) / N, (np.arange(b - a) + .5) / (b - a))
    q = np.abs(np.sin(pi * (X * 14 + Y * .9))) ** .6                                             # twisted rope
    nrm[a:b] = height_normal(q * .0050, .30, .040); cav[a:b] = .12 + .88 * q
    a, b = rows((.74, 1.0)); cav[a:b] = np.linspace(0, 1, b - a)[:, None]
    rough[a:b] = np.linspace(.42, .20, b - a)[:, None]
    n = noise((N, N), (24, 24), 11, 3); rough = rough + .03 * n
    deep, mid, hi = srgb('#6E2C06'), srgb('#DE9430'), srgb('#FFCF74')
    t = cav[..., None]
    C = np.where(t < .5, lerp(deep, mid, sstep(0, .5, t)), lerp(mid, hi, sstep(.4, 1.05, t)))
    a, b = rows((.30, .60)); C[a:b] = srgb('#F3BE63') * (1 + .03 * n[a:b, :, None])
    yy = (np.arange(b - a) + .5)[:, None, None] / (b - a)
    C[a:b] = lerp(C[a:b], mid, .75 * gauss(yy / .10) + .75 * gauss((1 - yy) / .08))
    material('gold', image('gold_color', C), image('gold_rough', np.stack([cav, rough, np.ones_like(cav)], -1), False), 1,
             normal=image('gold_normal', nrm, False))
    M = 256; X, Y = np.meshgrid(*[(np.arange(M) + .5) / M * 2 - 1] * 2); r = np.hypot(X, Y)
    C = np.broadcast_to(srgb('#C40D2A'), (M, M, 3)).copy()
    def mix(c, al):
        nonlocal C
        C = C * (1 - al[..., None]) + srgb(c) * al[..., None]
    mix('#FF3F55', .85 * gauss((r - .55) / .32) * sstep(.35, -.7, Y)); mix('#6A0516', .80 * sstep(.66, 1.0, r)); mix('#8C0820', .45 * gauss(np.hypot(X, Y - .3) / .35))
    im = image('ruby_color', C)
    material('ruby', im, .10, coat=1, coat_r=.03, emis=im, estr=.12)

def tile_sample(h, u, v):
    H, W = h.shape
    x = (u % 1) * W - .5; y = np.clip(v * H - .5, 0, H - 1.001)
    x0, y0 = np.floor(x).astype(int), np.floor(y).astype(int); fx, fy = x - x0, y - y0
    a = lerp(h[y0, x0 % W], h[y0, (x0 + 1) % W], fx); b = lerp(h[y0 + 1, x0 % W], h[y0 + 1, (x0 + 1) % W], fx)
    return lerp(a, b, fy)

def ramp_v(s): return A_RAMP[0] + (A_RAMP[1] - A_RAMP[0]) * np.clip(s, .03, 1)

class Builder:
    """collects surface patches; every patch is turned outward from a reference point"""
    def __init__(s): s.V, s.F, s.UV, s.n = [], [], [], 0
    def add(s, V, F, uv, ref=None):
        V = np.asarray(V, float); uv = np.asarray(uv, float)
        ref = V.mean(0) if ref is None else np.asarray(ref, float)
        tot = 0
        for k in (3, 4):
            Q = np.array([f for f in F if len(f) == k])
            if len(Q):
                n = np.cross(V[Q[:, 1]] - V[Q[:, 0]], V[Q[:, 2]] - V[Q[:, 0]])
                if k == 4: n = n + np.cross(V[Q[:, 2]] - V[Q[:, 0]], V[Q[:, 3]] - V[Q[:, 0]])
                tot += (n * (V[Q].mean(1) - ref)).sum()
        for f in F:
            f = f if tot >= 0 else f[::-1]
            s.F.append(tuple(i + s.n for i in f)); s.UV.append(uv[list(f)])
        s.V.append(V); s.n += len(V)
    def grid(s, P, uv, ref=None):
        m, n = P.shape[:2]
        F = [(i * n + j, (i + 1) * n + j, (i + 1) * n + j + 1, i * n + j + 1) for i in range(m - 1) for j in range(n - 1)]
        s.add(P.reshape(-1, 3), F, np.broadcast_to(uv, (m, n, 2)).reshape(-1, 2), ref)
    def lathe(s, prof, seg, place, shade=None, lobes=None, ref=None):
        """prof (k,2) r,h; place(th, r, h) -> points; cavity from the profile itself"""
        prof = np.asarray(prof, float); k = len(prof)
        th = np.linspace(0, 2 * pi, seg + 1); R = np.repeat(prof[None, :, 0], seg + 1, 0); Z = np.repeat(prof[None, :, 1], seg + 1, 0)
        if lobes is not None: R = R * lobes(th[:, None], np.linspace(0, 1, k)[None])
        P = place(np.repeat(th[:, None], k, 1), R, Z); P[-1] = P[0]
        if shade is None:
            pad = np.pad(prof, ((3, 3), (0, 0)), 'edge'); c = (pad[:-6] + pad[6:] + pad[1:-5] + pad[5:-1]) / 4
            tn = np.gradient(prof, axis=0); nn = np.stack([tn[:, 1], -tn[:, 0]], -1); nn /= np.linalg.norm(nn, axis=1, keepdims=True) + 1e-9
            shade = np.clip(.74 + ((prof - c) * nn).sum(1) * 60, .12, 1)
        s_ = np.broadcast_to(shade, R.shape)
        if lobes is not None: s_ = np.clip(s_ + (R / np.maximum(prof[None, :, 0], 1e-6) - 1) * 9, .1, 1)
        s.grid(P, np.stack([np.abs((th / pi * 2) % 2 - 1)[:, None] * np.ones(k), ramp_v(s_)], -1), ref)
    def ball(s, c, r, seg=8, rings=5, shade=.85):
        a = np.linspace(0, pi, rings); prof = np.stack([np.sin(a), -np.cos(a)], -1)
        s.lathe(prof, seg, lambda th, R, Z: np.asarray(c) + r * np.stack([R * np.sin(th), -R * np.cos(th), Z], -1), np.linspace(shade - .4, shade + .12, rings))
    def tube(s, path, rad, seg=8, shade=.8, closed=False):
        p = np.asarray(path, float); n = len(p); rad = np.broadcast_to(rad, n)
        t = (np.roll(p, -1, 0) - np.roll(p, 1, 0)) if closed else np.gradient(p, axis=0)
        t /= np.linalg.norm(t, axis=1, keepdims=True); up = np.array([.13, .2, .97]); N = []
        for i in range(n):
            q = up - t[i] * (up @ t[i]); q /= np.linalg.norm(q); N.append(q); up = q
        N = np.array(N); B = np.cross(t, N); a = np.linspace(0, 2 * pi, seg + 1)
        P = p[:, None] + rad[:, None, None] * (N[:, None] * np.cos(a)[None, :, None] + B[:, None] * np.sin(a)[None, :, None]); P[:, -1] = P[:, 0]
        if closed: P = np.concatenate([P, P[:1]])
        m = len(P)
        s.grid(P, np.stack([np.linspace(0, 1, m)[:, None] * np.ones(seg + 1), np.full((m, seg + 1), ramp_v(shade))], -1))
    def make(s, name, mats, sharp=80, origin=None, seat=True):
        V = np.concatenate(s.V); o = np.zeros(3) if origin is None else np.asarray(origin, float)
        if seat:
            V = V * [CR, CR, 1] + [0, 0, CZ]
            if origin is not None: o = o * [CR, CR, 1] + [0, 0, CZ]
        ob = new_object(name, V - o, s.F, np.concatenate(s.UV), mats, sharp=sharp, weld=2e-5); ob.location = o
        return ob

def spline(pts, n):
    p = np.asarray(pts, float); s = np.concatenate([[0], np.cumsum(np.sqrt(np.linalg.norm(np.diff(p, axis=0), axis=1)))])
    q = np.concatenate([2 * p[:1] - p[1:2], p, 2 * p[-1:] - p[-2:-1]]); out = []
    for v in np.linspace(0, s[-1], n):
        i = min(np.searchsorted(s, v, 'right') - 1, len(p) - 2); t = (v - s[i]) / (s[i + 1] - s[i])
        a, b, c, d = q[i], q[i + 1], q[i + 2], q[i + 3]
        out.append(.5 * (2 * b + (c - a) * t + (2 * a - 5 * b + 4 * c - d) * t * t + (3 * b - a - 3 * c + d) * t ** 3))
    return np.array(out)

def crown_drop(c, z):
    """how far the crown dips at a bearing (c = cos of the angle from the front): arched brow, low by the ears"""
    th = np.arccos(np.clip(c, -1, 1))
    return .098 * sstep(.10, 1.35, th) * sstep(1.84, 1.60, z)
def crown_pt(th, r, z):
    return np.stack([r * np.sin(th), -r * np.cos(th) * .935 + .012, lift(z) - crown_drop(np.cos(th), z)], -1)

def oval(a, drop):
    """unit outline; drop > 0 pulls the top into a point"""
    s = np.clip(np.sin(a), 0, 1)
    return np.cos(a) * (1 - drop * s ** 1.5), np.sin(a) * (1 + .30 * drop * s ** 2)
def cabochon(b, frame, c, rx, rz, h, seg=20, rings=6, drop=0, w=0):
    """domed gem in a local frame (right, up, out)"""
    a = np.linspace(0, 2 * pi, seg + 1); q = np.linspace(0, 1, rings + 1)[::-1]; ox, oz = oval(a, drop)
    P = frame(c[0] + rx * q[:, None] * ox, c[1] + rz * q[:, None] * oz, w + h * np.sqrt(np.clip(1 - q ** 2.3, 0, 1))[:, None] * np.ones(seg + 1)); P[:, -1] = P[:, 0]
    b.grid(P, np.stack([.5 + .49 * q[:, None] * np.cos(a), .5 + .49 * q[:, None] * np.sin(a)], -1), frame(c[0], c[1], np.array(-.5)))
def ring_path(frame, c, rx, rz, w, n, drop=0):
    ox, oz = oval(np.arange(n) / n * 2 * pi, drop)
    return frame(c[0] + rx * ox, c[1] + rz * oz, np.full(n, w))
def boss(b, frame, c, rx, rz, w, h, shade, seg=32):
    """plain domed backing plate"""
    a = np.linspace(0, 2 * pi, seg + 1); q = np.linspace(1, 0, 5)[:, None]
    P = frame(c[0] + rx * q * np.cos(a), c[1] + rz * q * np.sin(a), w + h * np.sqrt(1 - q ** 2) * np.ones_like(a)); P[:, -1] = P[:, 0]
    b.grid(P, np.stack([.5 + .4 * q * np.cos(a), np.full((5, seg + 1), ramp_v(shade))], -1), frame(c[0], c[1], np.array(-.5)))
def petal(b, frame, root, ang, L, W, w0, curl, hgt, nl=8, nw=7):
    t = np.linspace(0, 1, nl)[:, None]; s = np.linspace(-1, 1, nw)[None]
    wd = W * np.sin(np.clip(t * .86 + .14, 0, 1) * pi).clip(0) ** .50 * (1 - .15 * t); wd[-1] = 0
    along = L * t * np.ones_like(s); across = wd * s
    up = w0 + curl * t ** 2 + hgt * np.clip(1 - np.abs(s) ** 2.4, 0, 1) ** .6 * np.sin(np.clip(t * .8 + .2, 0, 1) * pi).clip(0) ** .5 - .30 * hgt * gauss(s / .22) * (1 - t)
    ca, sa = math.cos(ang), math.sin(ang)
    P = frame(root[0] + along * ca - across * sa, root[1] + along * sa + across * ca, up)
    sh = .26 + .75 * t ** .7 - .25 * gauss(s / .2) * (1 - t) - .28 * np.abs(s) ** 4 + .06
    b.grid(P, np.stack([.5 + .4 * s * np.ones_like(t), ramp_v(sh)], -1), frame(root[0] + L * .5 * ca, root[1] + L * .5 * sa, np.array(-.6)))
def local_frame(O, N, up=(0, 0, 1)):
    O, N = np.asarray(O, float), np.asarray(N, float); N = N / np.linalg.norm(N)
    X = np.cross(np.asarray(up, float), N); X /= np.linalg.norm(X); T = np.cross(N, X)
    return lambda u, v, w: O + np.asarray(u)[..., None] * X + np.asarray(v)[..., None] * T + np.asarray(w)[..., None] * N

EAR_HOOK = (.386, .020, 1.259)
def build_crown():
    gold_textures()
    b, g = Builder(), Builder(); C0 = (0, .012, 1.55)
    def turned(prof, seg, uv_fn, ref=C0):
        th = np.linspace(0, 2 * pi, seg + 1); k = len(prof); prof = np.asarray(prof)
        P = crown_pt(np.repeat(th[:, None], k, 1), np.repeat(prof[None, :, 0], seg + 1, 0), np.repeat(prof[None, :, 1], seg + 1, 0)); P[-1] = P[0]
        b.grid(P, uv_fn(th, k), ref)
    def ramp_uv(sh): return lambda th, k: np.stack([np.abs((th / pi * 2) % 2 - 1)[:, None] * np.ones(k), np.repeat(ramp_v(np.asarray(sh, float) * np.ones(k))[None], len(th), 0)], -1)
    def arc(r, z, rad, k, sq=1.0, e=1.0):
        a = np.linspace(-pi / 2 - e, pi / 2 + e, k); return np.stack([r + rad * np.cos(a), z + rad * sq * np.sin(a)], -1)
    # inner wall and slim plain rim
    turned([(.372, 1.60), (.374, 1.53), (.380, 1.501), (.390, 1.499)], 96, ramp_uv([.03, .06, .2, .45]), (0, .012, 9))
    turned(np.concatenate([[(.388, 1.499)], arc(.3915, 1.5065, .0085, 7)]), 128, ramp_uv(np.concatenate([[.45], .35 + .6 * np.sin(np.linspace(.1, 3.0, 7))])))
    # rope mouldings below and above the band
    for r, z, rad in ((.3935, 1.5225, .0098), (.3925, 1.6275, .0098)):
        turned(arc(r, z, rad, 7), 120, lambda th, k: np.stack([np.repeat(th[:, None], k, 1) / (2 * pi) * 8, np.repeat(np.linspace(*A_RING, k)[None], len(th), 0)], -1))
    turned(arc(.3840, 1.6390, .0070, 6), 128, ramp_uv(.35 + .6 * np.sin(np.linspace(.1, 3.0, 6))))
    # band with displaced filigree
    n = 320; th = np.linspace(0, 2 * pi, n + 1); v = np.linspace(0, 1, 10)
    U, W = np.meshgrid(th / (2 * pi) * MOTIFS / 4, v, indexing='ij'); TH = np.repeat(th[:, None], len(v), 1)
    P = crown_pt(TH, .3875 + .0050 * np.sin(W * pi) + tile_sample(GOLD['band'], U, W), 1.531 + BAND_H * W); P[-1] = P[0]
    b.grid(P, np.stack([U, A_BAND[0] + (A_BAND[1] - A_BAND[0]) * W], -1), C0)
    # tall smooth satin dome
    dp = spline([(.388, 1.635), (.374, 1.640), (.368, 1.660), (.358, 1.705), (.334, 1.752), (.296, 1.795), (.246, 1.828), (.194, 1.848), (.158, 1.854)], 19)
    turned(dp, 112, lambda th, k: np.stack([np.repeat(th[:, None], k, 1) / (2 * pi) * 2, np.repeat(np.linspace(*A_DOME, k)[None], len(th), 0)], -1))
    # cushion collar, step, lid, onion finial
    ax = lambda th, R, Z: np.stack([R * np.sin(th), -R * np.cos(th) * .955 + .012, lift(Z)], -1)
    b.lathe(spline([(.172, 1.844), (.157, 1.850), (.152, 1.857), (.160, 1.863), (.176, 1.868), (.186, 1.879), (.187, 1.892), (.179, 1.904), (.163, 1.910), (.140, 1.911), (.122, 1.912),
                    (.116, 1.916), (.120, 1.921), (.119, 1.927), (.108, 1.931), (.082, 1.933), (.050, 1.934)], 46), 88, ax)
    b.lathe(spline([(.050, 1.931), (.042, 1.936), (.045, 1.941), (.058, 1.946), (.066, 1.955), (.065, 1.966), (.054, 1.979), (.038, 1.991), (.024, 2.002), (.013, 2.011), (.0001, 2.020)], 28), 40, ax)

    # ---- crest: pointed ruby in a beaded bezel, radiating rays, round ruby below
    fr = local_frame((0, -.362, 1.512), (0, -.985, .172)); C, LO = (0, .134), (0, .032)
    boss(b, fr, C, .066, .080, .014, .010, .10)
    for k in range(17):
        f = -.50 + (pi + 1.0) * k / 16; t = max(math.sin(f), 0)
        petal(b, fr, (.036 * math.cos(f), C[1] + .048 * math.sin(f)), f, .058 + .036 * t ** 1.5, .0158, .010, .010, .012)
    for k in range(16):
        f = -.50 + (pi + 1.0) * (k + .5) / 16; t = max(math.sin(f), 0)
        petal(b, fr, (.034 * math.cos(f), C[1] + .046 * math.sin(f)), f, .034 + .016 * t, .0112, .019, .007, .008, 6, 5)
    b.tube(ring_path(fr, C, .0385, .0480, .027, 40, .42), .0060, 7, .95, True)
    for p in ring_path(fr, C, .0490, .0585, .0245, 36, .36): b.ball(p, .0043, 7, 5)
    cabochon(g, fr, C, .0360, .0455, .024, 28, 7, .42, .022)
    boss(b, fr, LO, .036, .036, .012, .010, .12)
    b.tube(ring_path(fr, LO, .0238, .0238, .022, 26), .0048, 6, .95, True)
    for p in ring_path(fr, LO, .0315, .0315, .019, 24): b.ball(p, .0039, 7, 5)
    cabochon(g, fr, LO, .0222, .0222, .016, 22, 6, 0, .018)
    # oval medallion on the back band
    bk = crown_pt(np.array(pi), .398, 1.575); f = local_frame(bk, (0, 1, 0))
    boss(b, f, (0, 0), .040, .056, -.004, .008, .16)
    b.tube(ring_path(f, (0, 0), .040, .056, .002, 36), .0065, 7, .92, True)
    for p in ring_path(f, (0, 0), .0300, .0445, .0045, 26): b.ball(p, .0039, 7, 5)
    boss(b, f, (0, 0), .0215, .0350, .002, .013, .92, 24)

    # ---- pleated halo: one arc from ear to ear that disappears behind the collar
    ribs = 15
    for s in (1, -1):
        na, nr = ribs * 6 + 1, 7
        t = np.linspace(0, 1, na); q = np.linspace(0, 1, nr); p0, p1 = -.36, 1.24; phi = p0 + t * (p1 - p0)
        val = np.abs(np.sin(pi * t * ribs)) ** .6         # 0 in the valley, 1 on the rib
        def at(p, q, y=0.0):
            e = np.interp(p, [p0, p0 + .25, .8, p1], [.72, 1, 1, .72])
            aa = .366 + .158 * q * e; bb = .294 + .124 * q * e
            return np.stack([s * aa * np.cos(p), .100 + .125 * q * e + y, lift(1.555 + bb * np.sin(p))], -1)
        Q = q[None] * (1 - .17 * (1 - val[:, None]) ** 2 * q[None] ** 2)
        PH = np.repeat(phi[:, None], nr, 1); rel = .015 * (val[:, None] - .5) * (.40 + .60 * q[None])
        front, back = at(PH, Q, -rel - .004), at(PH, Q, rel + .004)
        loop = np.concatenate([front, back[:, ::-1], front[:, :1]], 1); m = loop.shape[1] - 1
        sh = .14 + .76 * val[:, None] ** 1.2 + .10 * q[None]; sh = np.concatenate([sh, sh[:, ::-1], sh[:, :1]], 1)
        b.grid(loop, np.stack([np.repeat(t[:, None], m + 1, 1), ramp_v(sh)], -1))
        for e in (0, -1):
            b.add(loop[e, :m], [(i, i + 1, m - 2 - i, m - 1 - i) for i in range(nr - 1)], np.full((m, 2), .85), loop[len(loop) // 2].mean(0))
        p = np.linspace(p0 - .03, p1 + .1, 44)
        for y, rad, qq, sh in ((-.004, .0150, .02, .92), (-.0135, .0052, .19, .88), (.0125, .0052, .19, .88)): b.tube(at(p, np.full(44, qq), y), rad, 7, sh)
    b.make('crown', ['gold']); g.make('crown_gems', ['ruby'], sharp=None)

    # ---- tassel plates and earrings, separate so they can swing
    for s, nm in ((1, 'L'), (-1, 'R')):
        t = Builder(); an = 1.22; O = crown_pt(np.array(s * an), .400, 1.578); nr_ = np.array([s * math.sin(an), -math.cos(an), 0.])
        f = local_frame(O, nr_); side = np.cross([0, 0, 1.], nr_)
        def pl(th, R, Z): return O + nr_ * (.006 + .50 * R * np.cos(th))[..., None] + side * (R * np.sin(th))[..., None] + np.array([0, 0, 1.]) * Z[..., None]
        flute = lambda th, v: 1 + .17 * (np.abs(np.cos(th * 7)) ** .6 - .7) * sstep(0, .10, v)
        # fluted bell plate, with a collar and a leaf cap above
        t.lathe(spline([(.0001, -.186), (.030, -.186), (.0455, -.182), (.0475, -.172), (.0445, -.140), (.0405, -.095), (.036, -.060), (.031, -.046)], 12), 70, pl, np.concatenate([[.1, .2], np.linspace(.62, .74, 10)]), flute)
        t.lathe(spline([(.030, -.050), (.037, -.047), (.040, -.041), (.037, -.035), (.030, -.032), (.034, -.026), (.034, -.016), (.027, -.004), (.015, .010), (.007, .020), (.0001, .028)], 22), 26, pl)
        for k in range(16):
            a = 2 * pi * k / 16; t.ball(O + nr_ * (.006 + .5 * .044 * math.cos(a)) + side * .044 * math.sin(a) + [0, 0, -.190], .0078, 6, 5)
        for k in range(18):
            a = 2 * pi * k / 18; t.ball(O + nr_ * (.006 + .5 * .0385 * math.cos(a)) + side * .0385 * math.sin(a) + [0, 0, -.0535], .0040, 6, 5)
        t.V = [O + (v - O) * [1, 1, 1.10] + [0, 0, .030] for v in t.V]          # long, narrow drop
        t.make('tassel_' + nm, ['gold'], origin=O + [0, 0, .030])

        e = Builder(); H = np.array([s * EAR_HOOK[0], EAR_HOOK[1], EAR_HOOK[2]])
        a = np.linspace(0, 2 * pi, 21)[:-1]
        e.tube(H + np.stack([.35 * .013 * np.sin(a) * s, .013 * np.sin(a), -.011 + .013 * np.cos(a)], -1), .0032, 6, .9, True)
        c = H + [0, 0, -.024]; pe = lambda th, R, Z: np.stack([c[0] + R * np.sin(th), c[1] - R * np.cos(th), c[2] + Z], -1)
        e.lathe(spline([(.0001, 0), (.010, -.002), (.0190, -.012), (.0210, -.020), (.0185, -.030), (.009, -.038), (.007, -.040), (.011, -.043), (.011, -.046), (.008, -.048), (.013, -.052),
                        (.023, -.061), (.030, -.073), (.035, -.089), (.0405, -.095), (.0415, -.100), (.038, -.104), (.031, -.102), (.019, -.088), (.0001, -.081)], 40), 26, pe)
        for i in range(20):
            a = 2 * pi * i / 20; e.ball(c + [.0345 * math.sin(a), -.0345 * math.cos(a), -.0825], .0034, 6, 5)
        e.ball(c + [0, 0, -.106], .0110, 10, 7)
        e.V = [H + (v - H) * .90 for v in e.V]
        e.make('earring_' + nm, ['gold'], origin=H, seat=False)

# ---------------------------------------------------------------- studio, kept outside the HEAD collection
VIEWS = {'ref': ((.37, -3.0, 1.45), (0, 0, 1.468), .951), 'front': ((0, -4.2, 1.50), (0, 0, 1.56), 1.26), 'q': ((-2.3, -3.5, 1.62), (0, 0, 1.55), 1.26),
         'side': ((4.2, -.1, 1.55), (0, .03, 1.55), 1.26), 'back': ((.5, 4.2, 1.7), (0, 0, 1.55), 1.26),
         'back34': ((3.1, 2.9, 1.7), (0, 0, 1.55), 1.26),
         'face': ((0, -4.2, 1.30), (0, 0, 1.29), .72), 'faceq': ((1.5, -3.9, 1.30), (.02, 0, 1.29), .72),
         'eye': ((.5, -4, 1.34), (.17, 0, 1.31), .30), 'mouth': ((.6, -4, 1.12), (0, 0, 1.14), .26),
         'crest': ((.5, -4, 1.7), (0, 0, 1.63), .42), 'ear': ((3.6, -2.2, 1.45), (.35, 0, 1.33), .60)}
def aim(cam, v):
    loc, tgt, span = VIEWS[v]
    cam.location = loc; d = Vector(tgt) - Vector(loc); cam.rotation_euler = d.to_track_quat('-Z', 'Y').to_euler()
    cam.data.angle = 2 * math.atan(span / 2 / d.length)

def studio():
    sc = bpy.data.collections.new('STUDIO'); scene.collection.children.link(sc)
    w = bpy.data.worlds.new('studio'); scene.world = w; w.use_nodes = True; nt = w.node_tree
    bg = next(n for n in nt.nodes if n.type == 'BACKGROUND'); N = nt.nodes.new
    tc = N('ShaderNodeTexCoord'); sp = N('ShaderNodeSeparateXYZ'); cr = N('ShaderNodeValToRGB'); mr = N('ShaderNodeMapRange')
    mr.inputs[1].default_value, mr.inputs[2].default_value = -1, 1
    nt.links.new(tc.outputs['Generated'], sp.inputs[0]); nt.links.new(sp.outputs[2], mr.inputs[0]); nt.links.new(mr.outputs[0], cr.inputs[0])
    e = cr.color_ramp.elements; e[0].position, e[0].color = 0, (.05, .04, .04, 1); e[1].position, e[1].color = 1, (1.0, .97, .93, 1)
    for p, c in ((.42, (.10, .085, .08, 1)), (.52, (.42, .38, .36, 1)), (.70, (.75, .72, .70, 1))):
        q = cr.color_ramp.elements.new(p); q.color = c
    lp = N('ShaderNodeLightPath'); mx = N('ShaderNodeMix'); mx.data_type = 'RGBA'
    ma = next(s for s in mx.inputs if s.name == 'A' and s.type == 'RGBA'); mb = next(s for s in mx.inputs if s.name == 'B' and s.type == 'RGBA')
    nt.links.new(lp.outputs['Is Camera Ray'], mx.inputs[0]); nt.links.new(cr.outputs[0], ma)
    mb.default_value = (.045, .047, .052, 1)
    nt.links.new(next(s for s in mx.outputs if s.type == 'RGBA'), bg.inputs[0])
    bg.inputs[1].default_value = .75
    for loc, size, en, col in (((-1.4, -2.7, 2.6), 2.0, 44, (1, .96, .92)), ((1.9, -2.4, 1.5), 2.0, 26, (1, .97, .96)), ((0, -2.8, .6), 2.2, 22, (1, .92, .88)),
                               ((1.2, 2.4, 2.6), 1.4, 40, (1, .93, .84)), ((-2.2, 1.6, 1.8), 1.4, 9, (.9, .95, 1))):
        l = bpy.data.lights.new('studio', 'AREA'); l.energy = en; l.size = size; l.color = col
        o = bpy.data.objects.new('studio_light', l); sc.objects.link(o); o.location = loc
        o.rotation_euler = (Vector((0, 0, 1.4)) - Vector(loc)).to_track_quat('-Z', 'Y').to_euler()
    cam = bpy.data.objects.new('studio_camera', bpy.data.cameras.new('studio_camera')); sc.objects.link(cam); scene.camera = cam
    aim(cam, 'q')
    scene.view_settings.view_transform = 'Standard'
    scene.render.engine = 'BLENDER_EEVEE'; scene.render.resolution_x = scene.render.resolution_y = 1000
    for scr in bpy.data.screens:                  # opens in the lit camera view
        for a in scr.areas:
            for s in a.spaces:
                if s.type == 'VIEW_3D':
                    s.shading.type = 'RENDERED'
                    if s.region_3d: s.region_3d.view_perspective = 'CAMERA'

def save():
    """write beside the target, then swap, so readers never see half a file"""
    os.makedirs(os.path.dirname(OUT), exist_ok=True)
    tmp = OUT.replace('.blend', '.tmp.blend')
    bpy.context.preferences.filepaths.save_version = 0
    bpy.ops.wm.save_as_mainfile(filepath=tmp, compress=True, copy=True)
    for i in range(20):
        try: os.replace(tmp, OUT); break
        except PermissionError: time.sleep(.5)
    else: raise RuntimeError('head.blend is locked')
    log('saved')

def render(names, size):
    os.makedirs(SHOTS, exist_ok=True)
    p = bpy.context.preferences.addons['cycles'].preferences; p.compute_device_type = 'OPTIX'; p.get_devices()
    for d in p.devices: d.use = d.type == 'OPTIX'
    scene.render.engine = 'CYCLES'; scene.cycles.device = 'GPU'; scene.cycles.samples = 64; scene.cycles.use_denoising = True
    scene.cycles.max_bounces = 5
    for l in bpy.data.lights: l.cycles.max_bounces = 5
    keyed = [o.data.shape_keys for o in COL.objects if o.data and o.data.shape_keys]
    for nm in names:                              # view[:key:value][:pxN]
        parts = nm.split(':')
        for sk in keyed:
            for b in sk.key_blocks[1:]: b.value = 0
            if len(parts) > 2 and parts[1] in sk.key_blocks: sk.key_blocks[parts[1]].value = float(parts[2])
        aim(scene.camera, parts[0])
        px = int(parts[-1][2:]) if parts[-1].startswith('px') else size
        scene.render.resolution_x = scene.render.resolution_y = px
        scene.render.filepath = os.path.join(SHOTS, 'head-' + nm.replace(':', '-') + arg('--suffix', '') + '.png'); bpy.ops.render.render(write_still=True)
        log('render', nm)

# ---------------------------------------------------------------- build
skin_textures(); log('skin')
build_head(); build_eyes(); hair_textures(); build_lashes(); log('face'); build_hair(); build_crown()
tot = 0
for o in COL.objects:
    n = sum(len(p.vertices) - 2 for p in o.data.polygons); tot += n
    log('%-12s %6d tris  mats %s  keys %s' % (o.name, n, [m.name for m in o.data.materials],
        [k.name for k in o.data.shape_keys.key_blocks[1:]] if o.data.shape_keys else []))
log('TOTAL', tot)
studio()
if '--no-save' not in ARGS: save()
if arg('--render'): render(arg('--render').split(','), int(arg("--size", "800")))
