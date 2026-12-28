"""Child Murugan: body with four extra arms, costume and the six things he holds.

Run:  blender -b --factory-startup --python-exit-code 1 --python art/blender/body.py
Out:  art/build/body.blend  (collections BODY = the two-armed everyday form, ARMS = the four
      extra arms of the blessing form, VEL, SHIELD, ANKUSHA, BOW, MACE, FLAG, plus STAGE)

Skin is one signed-distance sculpture, meshed and decimated. Cloth and jewellery are
parametric sheets and sweeps that are fitted to that same distance field, so nothing cuts
through. All maps are computed here (numpy) or baked here (position, occlusion).
Z up, character faces -Y, his left is +X.
"""
import bpy, bmesh, math, os, sys, time
import numpy as np
from mathutils import Matrix, Vector

HERE = os.path.dirname(os.path.abspath(__file__))
OUT = os.path.normpath(os.path.join(HERE, '..', 'build', 'body.blend'))
FAST = '--fast' in sys.argv            # skip the occlusion bake
T0 = time.time()
TAU = 2 * math.pi


def log(*a):
    print('[body %5.1fs]' % (time.time() - T0), *a, flush=True)


V = lambda *a: np.array(a, dtype=np.float64)


def unit(v):
    v = np.asarray(v, float)
    return v / np.maximum(np.linalg.norm(v, axis=-1, keepdims=True), 1e-12)


def sstep(a, b, x):
    t = np.clip((np.asarray(x, float) - a) / (b - a), 0, 1)
    return t * t * (3 - 2 * t)


def mix(a, b, t):
    return a + (b - a) * t


def interp(x, xs, ys):
    """smooth monotone interpolation through key values"""
    x = np.asarray(x, float)
    xs, ys = np.array(xs, float), np.array(ys, float)
    if xs[0] > xs[-1]:
        xs, ys = xs[::-1], ys[::-1]
    d = np.diff(ys) / np.diff(xs)
    m = np.concatenate([[d[0]], [2 * a * b / (a + b) if a * b > 0 else 0. for a, b in zip(d[:-1], d[1:])], [d[-1]]])
    i = np.clip(np.searchsorted(xs, x) - 1, 0, len(xs) - 2)
    h = xs[i + 1] - xs[i]
    t = np.clip((x - xs[i]) / h, 0, 1)
    return ((2 * t**3 - 3 * t**2 + 1) * ys[i] + (t**3 - 2 * t**2 + t) * h * m[i]
            + (-2 * t**3 + 3 * t**2) * ys[i + 1] + (t**3 - t**2) * h * m[i + 1])


def resample(Q, n, closed=False):
    """n evenly spaced points; a closed curve is given with its first point repeated at the end"""
    s = np.concatenate([[0], np.cumsum(np.linalg.norm(np.diff(Q, axis=0), axis=1))])
    x = np.linspace(0, s[-1], n, endpoint=not closed)
    return np.stack([np.interp(x, s, Q[:, k]) for k in range(Q.shape[1])], 1)


def catmull(pts, n, closed=False):
    P = np.array(pts, float)
    P = np.vstack([P[-1], P, P[0], P[1]]) if closed else np.vstack([2 * P[0] - P[1], P, 2 * P[-1] - P[-2]])
    out = []
    for i in range(len(P) - 3):
        t = np.linspace(0, 1, 24, endpoint=False)[:, None]
        a, b, c, d = P[i:i + 4]
        out.append(.5 * (2 * b + (c - a) * t + (2 * a - 5 * b + 4 * c - d) * t**2 + (3 * b - a - 3 * c + d) * t**3))
    out.append(P[-2][None])
    return resample(np.vstack(out), n, closed)


# ------------------------------------------------------------------ distance field

def smin(a, b, k):
    if k <= 0:
        return np.minimum(a, b)
    h = np.maximum(k - np.abs(a - b), 0) / k
    return np.minimum(a, b) - h * h * k * .25


def rcone(a, b, ra, rb):
    a, b = V(*a), V(*b)
    ba, L2 = b - a, float(np.dot(b - a, b - a))
    lo, hi = np.minimum(a - ra, b - rb), np.maximum(a + ra, b + rb)

    def f(x, y, z):
        px, py, pz = x - a[0], y - a[1], z - a[2]
        h = np.clip((px * ba[0] + py * ba[1] + pz * ba[2]) / L2, 0, 1)
        return np.sqrt((px - h * ba[0])**2 + (py - h * ba[1])**2 + (pz - h * ba[2])**2) - (ra + (rb - ra) * h)
    return f, lo, hi


def ellip(c, r, axes=None):
    c, r = V(*c), V(*r)
    M = np.eye(3) if axes is None else np.array([unit(q) for q in axes])
    R = r.max()

    def f(x, y, z):
        px, py, pz = x - c[0], y - c[1], z - c[2]
        q = [M[i][0] * px + M[i][1] * py + M[i][2] * pz for i in range(3)]
        k0 = np.sqrt(sum((q[i] / r[i])**2 for i in range(3)))
        k1 = np.sqrt(sum((q[i] / r[i]**2)**2 for i in range(3)))
        return np.where(k1 < 1e-6, -r.min(), k0 * (k0 - 1) / np.maximum(k1, 1e-6))
    return f, c - R, c + R


def chain(P, R, k=0.):
    """polyline of rounded cones as a single primitive, joints softened by k"""
    seg = [rcone(P[i], P[i + 1], R[i], R[i + 1]) for i in range(len(P) - 1)]

    def f(x, y, z):
        d = seg[0][0](x, y, z)
        for s in seg[1:]:
            d = smin(d, s[0](x, y, z), k)
        return d
    return f, np.min([s[1] for s in seg], 0), np.max([s[2] for s in seg], 0)


class Field:
    def __init__(self):
        self.ops = []

    def add(self, prim, k=.03):
        self.ops.append(('+', k, [prim], 0))

    def group(self, prims, k, kin=0.):
        self.ops.append(('+', k, prims, kin))

    def cut(self, prim, k=.01):
        self.ops.append(('-', k, [prim], 0))

    @staticmethod
    def _group(prims, kin, x, y, z):
        e = prims[0][0](x, y, z)
        for p in prims[1:]:
            e = smin(e, p[0](x, y, z), kin)
        return e

    def __call__(self, P):
        P = np.asarray(P, float)
        x, y, z = P[..., 0], P[..., 1], P[..., 2]
        d = np.full(x.shape, 1e2)
        for kind, k, prims, kin in self.ops:
            e = self._group(prims, kin, x, y, z)
            d = smin(d, e, k) if kind == '+' else -smin(-d, e, k)
        return d

    def grad(self, P, e=1e-4):
        I = np.eye(3) * e
        return unit(np.stack([self(P + I[i]) - self(P - I[i]) for i in range(3)], -1))

    def project(self, P, off, it=14):
        """slide points along the gradient to the shell at distance off"""
        P = np.array(P, float)
        for _ in range(it):
            P = P - ((self(P) - off)[..., None]) * self.grad(P) * .9
        return P

    def push(self, P, off, it=8):
        """only move points that are closer than off"""
        P = np.array(P, float)
        for _ in range(it):
            P = P + np.maximum(off - self(P), 0)[..., None] * self.grad(P)
        return P

    def march(self, o, dirs, off, t0=.03, it=30):
        t = np.full(dirs.shape[:-1], t0)
        for _ in range(it):
            t = t - (self(o + dirs * t[..., None]) - off) * .85
        return o + dirs * t[..., None]

    def mesh(self, lo, hi, vox):
        import openvdb
        lo, hi = V(*lo), V(*hi)
        n = np.ceil((hi - lo) / vox).astype(int)
        ax = [(lo[i] + vox * np.arange(n[i])).astype(np.float32) for i in range(3)]
        D = np.full(n, 1., np.float32)
        for kind, k, prims, kin in self.ops:
            m = k + 5 * vox
            a = np.min([p[1] for p in prims], 0) - m
            b = np.max([p[2] for p in prims], 0) + m
            i0 = np.clip(np.floor((a - lo) / vox).astype(int), 0, n)
            i1 = np.clip(np.ceil((b - lo) / vox).astype(int) + 1, 0, n)
            if (i1 <= i0).any():
                continue
            sl = tuple(slice(i0[i], i1[i]) for i in range(3))
            e = self._group(prims, kin, ax[0][sl[0]][:, None, None], ax[1][sl[1]][None, :, None], ax[2][sl[2]][None, None, :])
            D[sl] = smin(D[sl], e, k) if kind == '+' else -smin(-D[sl], e, k)
        b = 4 * vox
        g = openvdb.FloatGrid(b)
        g.copyFromArray(np.clip(D, -b, b).astype(np.float32))
        g.gridClass = openvdb.GridClass.LEVEL_SET
        pts, quads = g.convertToQuads(isovalue=0)
        return pts.astype(float) * vox + lo, quads


# ------------------------------------------------------------------ skeleton landmarks

HIP, KNEE, ANK = V(.11, 0, .52), V(.13, -.005, .30), V(.12, .01, .10)
POLE_R = .018
TOES = ((.092, -.139, .0205, .05), (.1235, -.146, .0138, .05), (.1475, -.139, .0130, .046),
        (.1690, -.127, .0122, .042), (.1885, -.111, .0118, .036))
# his left side; the right side is the mirror image.  shoulder, elbow, wrist
ARM = {'front': (V(.205, -.004, .932), V(.400, -.004, .800), V(.530, -.050, .680)),
       'mid': (V(.150, .040, .905), V(.425, .104, .815), V(.570, .020, .820)),
       'back': (V(.140, .040, .930), V(.415, .110, .925), V(.528, .040, 1.070))}
# held item: handle radius, handle direction in the build pose (left side), hand scale
HOLD = {(1, 'front'): (.0120, V(.72, -.20, .65), 1.), (-1, 'front'): (POLE_R, V(.13, -.03, 1), 1.),
        (1, 'mid'): (.0095, V(.06, -.02, 1), .93), (-1, 'mid'): (.0105, V(.16, -.02, 1), .93),
        (1, 'back'): (.0095, V(.02, -.04, 1), .93), (-1, 'back'): (.0125, V(.05, -.04, 1), .93)}
KNUCK = [(.081, .0345), (.086, .0118), (.083, -.0112), (.073, -.0335)]
ITEMS = {(-1, 'front'): 'VEL', (-1, 'mid'): 'ANKUSHA', (-1, 'back'): 'MACE', (1, 'front'): 'SHIELD', (1, 'mid'): 'BOW', (1, 'back'): 'FLAG'}


def hand_frame(s, k='front'):
    """wrist, forward, thumb side (= handle direction), palm normal, handle centre"""
    S = V(s, 1, 1)
    sh, el, wr = ARM[k]
    rp, u, q = HOLD[(s, k)]
    f = unit((wr - el) * S); u = unit(u * S)
    if (s, k) == (1, 'front'):
        u = unit(u - np.dot(u, f) * f)
    else:                                                  # the wrist bends so the item stands upright
        f = unit(f - np.dot(u, f) * u)
    n = np.cross(f, u) if s > 0 else np.cross(u, f)
    W = wr * S
    return W, f, u, n, W + f * .068 * q + n * (.0172 * q + rp)


def grip_paths(s, k):
    """finger and thumb centre lines wrapped round the handle: list of (points, radii)"""
    W, f, u, n, g = hand_frame(s, k)
    rp, _, q = HOLD[(s, k)]
    L = lambda a, b, c: W + (f * a + u * b + n * c) * q
    out = []
    for (a, b), r in zip(KNUCK, (.0124, .0127, .0123, .0114)):
        r = r * q
        P, R = [L(a - .008, b, 0)], [r * 1.02]
        for al, bump in ((-28, 1.05), (-2, 1.07), (28, .99), (58, .99), (86, 1.05), (114, .98), (142, .97), (168, .96), (188, .93)):
            t = math.radians(al)
            P.append(g + (f * math.cos(t) + n * math.sin(t)) * (rp + r - .0006) + u * b * .985 * q)
            R.append(r * bump)
        out.append((P, R))
    P, R = [L(.016, .024, .006)], [.0178 * q]
    wrap = ((212, .0145, .043, .0158), (176, .0150, .0515, .0146), (146, .0175, .0530, .0142), (116, .0240, .0480, .0142), (90, .0290, .0390, .0136), (70, .0305, .0300, .0120))
    if k == 'front':                                       # shorter way over the index finger, so the closing thumb stretches less
        wrap = ((196, .0140, .0400, .0155), (160, .0145, .0470, .0146), (128, .0165, .0480, .0142), (98, .0235, .0430, .0140), (72, .0265, .0350, .0125))
    for al, rad, b, r in wrap:
        t = math.radians(al)
        P.append(g + (f * math.cos(t) + n * math.sin(t)) * (rp + rad * q) + u * b * q); R.append(r * q)
    out.append((P, R))
    return out


def open_paths(s):
    """the same fingers of a front hand, relaxed and open"""
    W, f, u, n, g = hand_frame(s)
    L = lambda a, b, c: W + f * a + u * b + n * c
    out = []
    for (a, b), ln, yaw, r, cur in zip(KNUCK, (.066, .072, .067, .054), (9, 2, -5, -14), (.0122, .0124, .0120, .0110), (7, 9, 11, 13)):
        p, ya = L(a - .008, b, 0), math.radians(yaw)
        P, R = [p], [r * 1.02]
        for w, rr in ((.44, 1.0), (.32, .97), (.24, .90)):
            ca = math.radians(cur)
            p = p + ((f * math.cos(ya) + u * math.sin(ya)) * math.cos(ca) + n * math.sin(ca)) * ln * w
            P.append(p); R.append(r * rr)
            cur += 13
        out.append((P, R))
    out.append(([L(.016, .024, .006), L(.043, .050, .013), L(.066, .064, .017), L(.082, .070, .019)], [.0175, .0150, .0138, .0122]))
    return out


ARM_R = {'front': (.0585, .0560, .0440, .0480, .0405, .0345), 'mid': (.0440, .0460, .0390, .0440, .0380, .0325), 'back': (.0430, .0460, .0400, .0445, .0380, .0325)}


def arm_chain(s, k):
    """round shoulder end, full upper arm, chubby forearm"""
    sh, el, wr = (q * V(s, 1, 1) for q in ARM[k])
    return chain([sh, mix(sh, el, .5) + V(0, 0, .004), el, mix(el, wr, .36), mix(el, wr, .8), wr], ARM_R[k], .022)


def add_hand(F, s, k):
    """palm, pads and fingers. The front pair is sculpted open and closed later by a shape key"""
    rp, _, q = HOLD[(s, k)]
    W, f, u, n, g = hand_frame(s, k)
    L = lambda a, b, c: W + (f * a + u * b + n * c) * q
    sc = lambda *r: tuple(x * q for x in r)
    F.group([rcone(L(.004, b * .50, 0), L(a - .006, b, -.001), .0215 * q, .0165 * q) for a, b in KNUCK], .024 if (s, k) == (1, 'front') else .040, .022)
    F.add(ellip(L(.036, .021, .010), sc(.031, .019, .0150), (f, u, n)), .014)
    F.add(ellip(L(.040, -.024, .008), sc(.033, .0165, .0140), (f, u, n)), .014)
    if k == 'front':
        F.group([chain(*c, .004) for c in open_paths(s)], .010)
    else:
        c = [chain(P, R, .003) for P, R in grip_paths(s, k)]
        F.group(c[:4], .008, .0030)
        F.group(c[4:], .006)
        F.cut(rcone(g - u * .2, g + u * .2, rp + .0003, rp + .0003), .0015)


def crease(F, c, ax, R, r, k):
    """a soft baby fold pressed in around a limb"""
    ax = unit(ax)

    def f(x, y, z):
        px, py, pz = x - c[0], y - c[1], z - c[2]
        h = px * ax[0] + py * ax[1] + pz * ax[2]
        q = np.sqrt(np.maximum(px * px + py * py + pz * pz - h * h, 0))
        return np.sqrt((q - R)**2 + h * h) - r
    F.cut((f, c - R - r, c + R + r), k)


def arm_field(s, k):
    """one extra arm as its own closed sculpture"""
    F = Field()
    F.add(arm_chain(s, k), 0)
    add_hand(F, s, k)
    return F


def build_field():
    F = Field()
    # torso: ribs, belly, hips, seat
    F.add(ellip((0, .006, .845), (.178, .138, .160)))
    F.add(ellip((0, -.008, .700), (.188, .156, .145)), .07)
    F.add(ellip((0, -.056, .715), (.138, .132, .108)), .05)
    F.add(ellip((0, .012, .560), (.180, .148, .120)), .06)
    for s in (1, -1):
        F.add(ellip((s * .078, .066, .535), (.092, .092, .090)), .05)
        F.add(ellip((s * .078, -.074, .872), (.080, .058, .060)), .05)       # soft chest
        F.add(ellip((s * .085, .078, .885), (.074, .054, .080)), .05)        # shoulder blades
        F.add(rcone((s * .040, .008, .938), (s * .185, .002, .926), .060, .060), .05)
    F.add(rcone((0, .008, .930), (0, .004, 1.13), .088, .083), .040)         # neck
    F.arm = {}
    for s in (1, -1):
        S = V(s, 1, 1)
        F.add(ellip(ARM['front'][0] * S + V(s * .008, 0, -.002), (.066, .066, .064)), .05)
        for k, rad in ARM_R.items():
            c = arm_chain(s, k)
            A = F.arm[(s, k)] = Field(); A.add(c, 0)
            if k == 'front':
                F.add(c, .042)
        # legs
        hp, kn, an = HIP * S, KNEE * S, ANK * S
        F.add(chain([hp, mix(hp, kn, .5), kn], [.090, .082, .069]), .05)
        F.add(chain([kn, V(s * .129, .012, .225), V(s * .122, .010, .125), an], [.066, .0680, .052, .049]), .03)
        F.add(ellip(kn + V(0, -.040, 0), (.046, .040, .044)), .04)
        # feet
        F.add(ellip((s * .119, .036, .043), (.045, .046, .046)), .035)
        F.add(rcone((s * .120, .000, .066), (s * .130, -.074, .036), .046, .035), .03)
        F.add(ellip((s * .134, -.080, .031), (.060, .044, .030)), .03)
        toes = []
        for x, y, r, L in TOES:
            fan = (x - .125) * .55
            tip, base = V(s * x, y, r + .001), V(s * (x - fan * L), y + L, r + .009)
            toes.append(chain([base, mix(base, tip, .55) + V(0, 0, .002), tip], [r * .86, r * .88, r]))
        F.group(toes, .012)
    for s in (1, -1):
        add_hand(F, s, 'front')
    # navel, baby creases at wrist and ankle
    F.cut(ellip((0, -.194, .728), (.0080, .015, .0105)), .016)

    for s in (1, -1):
        S = V(s, 1, 1)
        sh, el, wr = ARM['front']
        if s > 0:                                          # his right wrist is bent, the open one has a baby fold
            crease(F, mix(el, wr, .97) * S, (wr - el) * S, .0385, .0026, .012)
        crease(F, V(s * .1205, .010, .118), V(0, 0, 1), .0565, .0030, .014)
    # sole
    F.cut((lambda x, y, z: z - .0015 + 0 * x, V(-.3, -.3, -.1), V(.3, .2, .01)), .010)
    return F


# ------------------------------------------------------------------ mesh builder

class Build:
    def __init__(self, name):
        self.name, self.v, self.f, self.uv, self.m, self.mats, self.n = name, [], [], [], [], [], 0

    def raw(self, verts, faces, uvs, mat):
        """uvs: one (u, v) per face corner"""
        if mat not in self.mats:
            self.mats.append(mat)
        k = self.mats.index(mat)
        self.v.append(np.asarray(verts, float))
        for fc, uv in zip(faces, uvs):
            self.f.append(tuple(int(i) + self.n for i in fc)); self.uv.append(uv); self.m.append(k)
        self.n += len(verts)

    def grid(self, P, UV, mat, cu=False, cv=False, flip=False):
        """P (nu, nv, 3). UV has one extra row/column on closed axes."""
        nu, nv = P.shape[:2]
        F, U = [], []
        for i in range(nu if cu else nu - 1):
            for j in range(nv if cv else nv - 1):
                i1, j1 = (i + 1) % nu, (j + 1) % nv
                fc = [i * nv + j, i1 * nv + j, i1 * nv + j1, i * nv + j1]
                uv = [tuple(UV[i, j]), tuple(UV[i + 1, j]), tuple(UV[i + 1, j + 1]), tuple(UV[i, j + 1])]
                F.append(fc[::-1] if flip else fc); U.append(uv[::-1] if flip else uv)
        self.raw(P.reshape(-1, 3), F, U, mat)

    def obj(self, coll, weld=2e-6, sharp=None):
        me = bpy.data.meshes.new(self.name)
        me.from_pydata(np.vstack(self.v).tolist(), [], self.f)
        ul = me.uv_layers.new(name='UVMap')
        ul.data.foreach_set('uv', np.array([c for q in self.uv for c in q], np.float32).ravel())
        me.polygons.foreach_set('material_index', self.m)
        for m in self.mats:
            me.materials.append(MAT[m])
        bm = bmesh.new(); bm.from_mesh(me)
        bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=weld)
        bmesh.ops.dissolve_degenerate(bm, edges=bm.edges, dist=1e-7)
        bm.to_mesh(me); bm.free()
        me.polygons.foreach_set('use_smooth', [True] * len(me.polygons))
        if sharp:
            me.set_sharp_from_angle(angle=math.radians(sharp))
        me.validate(); me.update()
        o = bpy.data.objects.new(self.name, me)
        coll.objects.link(o)
        return o


def mesh2(a, b):
    return np.stack(np.meshgrid(a, b, indexing='ij'), -1)


def grid_normals(P, cu=False, out=None):
    du = np.roll(P, -1, 0) - np.roll(P, 1, 0) if cu else np.gradient(P, axis=0)
    N = unit(np.cross(du, np.gradient(P, axis=1)))
    if out is not None and np.mean(np.sum(N * out, -1)) < 0:
        N = -N
    return N


def frames(P, closed, up=None):
    """tangent, normal (given, or transported), side"""
    T = unit(np.roll(P, -1, 0) - np.roll(P, 1, 0)) if closed else unit(np.gradient(P, axis=0))
    if up is None:
        a = V(0, 0, 1) if abs(T[0][2]) < .9 else V(1, 0, 0)
        n = unit(a - np.dot(a, T[0]) * T[0]); N = [n]
        for i in range(1, len(P)):
            n = unit(n - np.dot(n, T[i]) * T[i]); N.append(n)
        N = np.array(N)
    else:
        N = unit(up - np.sum(up * T, -1, keepdims=True) * T)
    return T, N, np.cross(T, N)


def sweep(B, P, prof, mat, up, vr=(.31, .47), ulen=1., scale=None, cp=True):
    """closed ring: profile points (side, out) carried along P; vr = atlas rows, ulen = u per unit length"""
    T, N, S = frames(P, True, up)
    prof = np.array(prof, float)
    sc = np.ones(len(P)) if scale is None else np.asarray(scale, float)
    G = P[:, None] + S[:, None] * (prof[None, :, 0] * sc[:, None])[..., None] + N[:, None] * (prof[None, :, 1] * sc[:, None])[..., None]
    L = np.concatenate([[0], np.cumsum(np.linalg.norm(np.diff(np.vstack([P, P[:1]]), axis=0), axis=1))])
    u = L / L[-1] * max(1, round(L[-1] * ulen))
    q = np.vstack([prof, prof[:1]]) if cp else prof
    d = np.concatenate([[0], np.cumsum(np.linalg.norm(np.diff(q, axis=0), axis=1))]); d /= d[-1]
    # face winding outward: compare with the profile normal
    k = len(prof) // 2
    a = np.cross(G[1, k] - G[0, k], G[0, k] - G[0, k - 1])
    o = G[0, k] - G[0].mean(0) if cp else N[0]
    B.grid(G, mesh2(u, mix(vr[0], vr[1], d)), mat, cu=True, cv=cp, flip=np.dot(a, o) < 0)
    return G


def circ(r, n, sx=1., sy=1.):
    a = np.linspace(0, TAU, n, endpoint=False)
    return np.stack([np.cos(a) * r * sx, np.sin(a) * r * sy], 1)


def lathe(B, prof, n, mat, M=None, vr=(.31, .47), ureps=2, flute=None):
    """prof (r, z) bottom to top around local Z"""
    prof = np.array(prof, float)
    a = np.linspace(0, TAU, n, endpoint=False)
    r = prof[None, :, 0] * np.ones((n, 1))
    if flute:
        k, amp, z0, z1 = flute
        w = ((prof[:, 1] >= z0) & (prof[:, 1] <= z1)).astype(float)
        r = r * (1 + amp * w * (np.abs(np.cos(a * k / 2))[:, None] - .5))
    P = np.stack([r * np.cos(a)[:, None], r * np.sin(a)[:, None], np.repeat(prof[None, :, 1], n, 0)], -1)
    d = np.concatenate([[0], np.cumsum(np.linalg.norm(np.diff(prof, axis=0), axis=1))]); d /= d[-1]
    if M is not None:
        P = P @ M[1].T + M[0]
    B.grid(P, mesh2(np.linspace(0, ureps, n + 1), mix(vr[0], vr[1], d)), mat, cu=True)


def basis(c, z, x=None):
    """placement whose local Z is z"""
    z = unit(z)
    x = V(0, 0, 1) if x is None else np.asarray(x, float)
    if abs(np.dot(unit(x), z)) > .98:
        x = V(1, 0, 0)
    x = unit(x - np.dot(x, z) * z)
    return np.asarray(c, float), np.stack([x, np.cross(z, x), z], 1)


def ball(B, c, r, mat='gold', seg=8, rings=5, M=None):
    a = np.linspace(-math.pi / 2, math.pi / 2, rings + 1)
    prof = np.stack([np.maximum(np.cos(a), 1e-5) * r, np.sin(a) * r], 1)
    lathe(B, prof, seg, mat, (np.asarray(c, float), np.eye(3) if M is None else M), ureps=1)


def cabochon(B, c, z, x, rx, ry, h, bez=.22, n=20, petals=0, bed=.0):
    """domed gem in a gold bezel with an optional petal ring"""
    o, R = basis(c, z, x)
    a = np.linspace(0, math.pi / 2, 6)
    lathe(B, [(math.cos(t) * .98 if t < 1.57 else 1e-4, math.sin(t)) for t in a], n, 'ruby',
          (o + R[:, 2] * h * .25, R @ np.diag([rx, ry, h])), vr=(0, 1), ureps=1)
    b = 1 + bez
    lathe(B, [(b + .10, -bed), (b + .10, .25), (b, .62), (1.02, .66), (.94, .40)], n, 'gold', (o, R @ np.diag([rx, ry, h * .75])), ureps=2)
    if petals:
        k = petals * 6
        t = np.linspace(0, TAU, k, endpoint=False)
        sc = b + .16 + .34 * np.abs(np.sin(t * petals / 2))**.75
        P = np.stack([np.stack([mix(b, sc, q) * np.cos(t) * rx, mix(b, sc, q) * np.sin(t) * ry, np.full(k, z_ * h)], -1)
                      for q, z_ in ((0, .30), (.55, .42), (.93, .18), (1.0, -.4 - bed))], 1)
        B.grid(P @ R.T + o, mesh2(np.linspace(0, 3, k + 1), np.linspace(.32, .46, 4)), 'gold', cu=True)


def lip(P, N, t, end=True, depth=2):
    """extra rows that fold a cloth edge back under itself"""
    e, i1, i2 = (P[:, -1], -1 - depth, -1) if end else (P[:, 0], depth, 0)
    d = unit(e - (P[:, -2] if end else P[:, 1]))
    n = N[:, i2]
    rows = np.stack([e + d * t * .35 - n * t * .5, e - n * t, P[:, i1] - N[:, i1] * t], 1)
    return rows if end else rows[:, ::-1]


# ------------------------------------------------------------------ images

def blur(A, s):
    """gaussian via fft (periodic)"""
    fy, fx = np.fft.fftfreq(A.shape[0]), np.fft.rfftfreq(A.shape[1])
    return np.fft.irfft2(np.fft.rfft2(A) * np.exp(-2 * (math.pi * s)**2 * (fy[:, None]**2 + fx[None]**2)), A.shape)


def normal_map(H):
    """height in pixels -> tangent-space normal, +Y up"""
    dx = (np.roll(H, -1, 1) - np.roll(H, 1, 1)) * .5
    dy = (np.roll(H, -1, 0) - np.roll(H, 1, 0)) * .5
    dy[0], dy[-1] = 0, 0
    return unit(np.stack([-dx, -dy, np.ones_like(H)], -1)) * .5 + .5


def image(name, A, data=False):
    h, w = A.shape[:2]
    if name in bpy.data.images:
        bpy.data.images.remove(bpy.data.images[name])
    im = bpy.data.images.new(name, w, h, alpha=False, is_data=data)
    px = np.ones((h, w, 4), np.float32)
    px[..., :3] = np.clip(A if A.ndim == 3 else A[..., None], 0, 1)
    im.pixels.foreach_set(px.ravel())
    im.update(); im.pack()
    return im


def hexc(h):
    return np.array([int(h[i:i + 2], 16) / 255 for i in (1, 3, 5)])


def orm(rough, metal):
    r, m = np.broadcast_arrays(rough, metal)
    return np.stack([np.ones(r.shape), r, m], -1)


def noise(h, w, s, seed):
    n = blur(np.random.default_rng(seed).standard_normal((h, w)), s)
    return n / n.std()


def half(A):
    return (A[::2, ::2] + A[1::2, ::2] + A[::2, 1::2] + A[1::2, 1::2]) / 4


MAT = {}


def material(name, color, rough, metal, images=None):
    m = bpy.data.materials.get(name) or bpy.data.materials.new(name)
    m.use_nodes = True
    nt = m.node_tree
    nt.nodes.clear()
    out = nt.nodes.new('ShaderNodeOutputMaterial'); out.location = (400, 0)
    p = nt.nodes.new('ShaderNodeBsdfPrincipled'); p.location = (100, 0)
    nt.links.new(p.outputs[0], out.inputs[0])
    lin = np.where(color <= .04045, color / 12.92, ((color + .055) / 1.055)**2.4)
    p.inputs['Base Color'].default_value = (*lin, 1)
    m.diffuse_color = (*lin, 1)
    p.inputs['Roughness'].default_value = rough
    p.inputs['Metallic'].default_value = metal
    im = images or {}

    def tex(i, y):
        t = nt.nodes.new('ShaderNodeTexImage'); t.image = i; t.location = (-500, y)
        return t.outputs[0]
    if 'color' in im:
        nt.links.new(tex(im['color'], 300), p.inputs['Base Color'])
    if 'orm' in im:
        s = nt.nodes.new('ShaderNodeSeparateColor'); s.location = (-200, 0)
        nt.links.new(tex(im['orm'], 0), s.inputs[0])
        nt.links.new(s.outputs[1], p.inputs['Roughness'])
        nt.links.new(s.outputs[2], p.inputs['Metallic'])
    if 'normal' in im:
        n = nt.nodes.new('ShaderNodeNormalMap'); n.location = (-200, -300)
        nt.links.new(tex(im['normal'], -300), n.inputs[1])
        nt.links.new(n.outputs[0], p.inputs['Normal'])
    if name == 'skin':
        p.inputs['Coat Weight'].default_value, p.inputs['Coat Roughness'].default_value = SKIN_COAT, SKIN_COAT_R
        g = hexc(SKIN_GLOW[0])
        p.inputs['Emission Color'].default_value = (*((g + .055) / 1.055)**2.4, 1)
        p.inputs['Emission Strength'].default_value = SKIN_GLOW[1]
    MAT[name] = m
    return m


# atlas rows of the gold sheet
SCROLL, BEADS, ROPE, PLAIN = (.004, .196), (.204, .248), (.254, .298), (.31, .47)


def seg_d(x, y, a, b, ra, rb):
    ax, ay = b[0] - a[0], b[1] - a[1]
    h = np.clip(((x - a[0]) * ax + (y - a[1]) * ay) / (ax * ax + ay * ay + 1e-12), 0, 1)
    return np.hypot(x - a[0] - h * ax, y - a[1] - h * ay) - (ra + (rb - ra) * h)


def stroke(x, y, pts, radii):
    P = catmull(pts, 14)
    R = np.interp(np.linspace(0, 1, 14), np.linspace(0, 1, len(radii)), radii)
    return np.min([seg_d(x, y, P[i], P[i + 1], R[i], R[i + 1]) for i in range(13)], 0)


def gold_maps(N=2048):
    H = np.zeros((N, N))
    U, W = np.meshgrid((np.arange(N) + .5) / N, (np.arange(N) + .5) / N)
    up = lambda d, w: np.clip(.5 - d / w, 0, 1)          # soft raised edge
    g = lambda d, w: np.exp(-(d / w)**2)
    # scroll band: a vine with leaves and rosettes, 5 repeats
    r = slice(0, int(.2 * N))
    y = (W[r] - .1) / .1
    ph = (U[r] * 5) % 1.
    x = (ph - .5) * 4                                    # unit cell 4 wide, 2 high
    vine = np.abs(y - .42 * np.sin(ph * TAU)) / np.sqrt(1 + (.42 * TAU / 4 * np.cos(ph * TAU))**2) - .055
    h = up(vine, .10)
    for sx in (-1, 1):
        for k in (-1, 0, 1):
            xx = x - k * 4
            c = (sx * 1.0, sx * .30)
            rr = np.hypot(xx - c[0], y - c[1]); an = np.arctan2(y - c[1], xx - c[0])
            pet = rr - .27 * (.72 + .28 * np.abs(np.cos(an * 3)))
            h = np.maximum(h, up(pet, .12) * (.55 + .45 * up(.10 - rr, .08)))
            h = np.maximum(h, up(rr - .085, .08) * 1.15)
            for dx, dy, ang, ln in ((.62, .28, .9, .26), (-.62, .28, 2.2, .26), (0, -.78, 0, .20), (.55, -.45, -.5, .20), (-.55, -.45, 3.6, .20)):
                ca, sa = math.cos(ang * sx), math.sin(ang * sx)
                px, py = xx - c[0] - dx, y - c[1] - sx * dy
                lx, ly = px * ca + py * sa, -px * sa + py * ca
                t = np.clip(lx / ln, -1, 1)
                leaf = np.abs(ly) - .105 * (1 - t * t) + np.maximum(np.abs(lx) - ln, 0)
                h = np.maximum(h, up(leaf, .08) * (.9 - .35 * up(np.abs(ly) - .012, .03)))
    h = np.maximum(h * (np.abs(y) < .87), up(np.abs(np.abs(y) - .92) - .045, .05))
    H[r] = h * 9 + noise(N, N, 1.6, 3)[r] * .3 * (1 - h)
    # beads
    r = slice(int(.2 * N), int(.25 * N))
    x = ((U[r] * 20) % 1 - .5) * 2; y = (W[r] - .225) / .025
    H[r] = np.sqrt(np.clip(1 - (x / .92)**2 - (y / .92)**2, 0, 1)) * 34
    # rope
    r = slice(int(.25 * N), int(.30 * N))
    y = (W[r] - .275) / .025
    H[r] = np.abs(np.sin((U[r] * 24 + y * .5) * math.pi))**.7 * 16
    # plain: faint hammered surface
    r = slice(int(.30 * N), int(.5 * N))
    H[r] = noise(N, N, 18, 5)[r] * .22
    # blade: u = side to side, v = root to tip
    s0, s1 = slice(N // 2, N), slice(0, N // 2)
    ax = np.abs(U[s0, s1] / .5 * 2 - 1); t = (W[s0, s1] - .5) / .5
    h = -g(ax - .90, .014)
    q = ((t * 60) % 1 - .5) / 60
    d = np.hypot((ax - .735) * .31, q) / .0062
    h += np.sqrt(np.clip(1 - d * d, 0, 1)) * 1.2 * sstep(.05, .08, t) * (1 - sstep(.88, .92, t))
    H[s0, s1] = h * 7
    # medallion: petals and rings around the centre
    s1 = slice(N // 2, N)
    x, y = (U[s0, s1] - .75) * 4, (W[s0, s1] - .75) * 4
    rr, an = np.hypot(x, y), np.arctan2(y, x)
    pet = np.abs(np.sin(an * 8))
    h = np.sqrt(pet) * sstep(.42, .5, rr) * (1 - sstep(.80, .86, rr)) * 1.2
    h -= g(pet - 1.0, .06) * (rr > .5) * (rr < .74) * .7
    h += g(rr - .92, .03) * 1.2
    H[s0, s1] = h * 11
    H += noise(N, N, 1.0, 8) * .035
    cav = np.clip((blur(H, 7) - H) / 9, 0, 1)            # recesses hold a darker patina
    hi = np.clip((H - blur(H, 5)) / 9, 0, 1)
    base, dark, lite = hexc('#F5C152'), hexc('#94500F'), hexc('#FFDF92')
    C = base + (dark - base) * (cav[..., None]**.8) * .85
    C = C + (lite - C) * hi[..., None] * .6
    R = np.clip(.235 + cav * .30 - hi * .05 + noise(N, N, 9, 9) * .008, .12, .8)
    return {'color': image('gold_color', half(C)), 'normal': image('gold_normal', normal_map(blur(H, .7)), True),
            'orm': image('gold_orm', half(orm(R, np.ones_like(R))), True)}


def trim_maps(w=1024, h=256):
    """zari border: raised gold embroidery on a woven gold ground, u along, v across"""
    X, Y = np.meshgrid((np.arange(w) + .5) / w, (np.arange(h) + .5) / h)
    up = lambda d, s: np.clip(.5 - d / s, 0, 1)
    y = Y * 2 - 1
    H = np.sin(X * w * TAU / 8 + np.floor(Y * h / 4) * math.pi) * .35 + np.sin(Y * h * TAU / 4) * .25
    x = ((X * 8) % 1 - .5) * 2
    dia = np.abs(x) * .9 + np.abs(y) / .50 - 1.0
    m = np.maximum(up(np.abs(dia + .05) - .10, .10), up(np.hypot(x * .5, y) - .17, .10))
    m = np.maximum(m, up(np.hypot(np.abs(np.abs(x) - 1) * .5, y) - .16, .08))
    m = np.maximum(m, up(np.abs(np.abs(y) - .74) - .10, .08) * (.65 + .35 * np.abs(np.sin(X * TAU * 32 + np.sign(y) * Y * 9))))
    H = H * (1 - m) + m * (5.5 + .6 * np.sin((X * w + Y * h) * TAU / 7))
    cav = np.clip((blur(H, 4) - H) / 5, 0, 1)
    C = hexc('#F5C04E') * (1 - .42 * cav[..., None]) * (1 - .10 * (1 - m[..., None]))
    return {'color': image('trim_gold_color', C), 'normal': image('trim_gold_normal', normal_map(H * .55), True),
            'orm': image('trim_gold_orm', orm(np.clip(.36 + .22 * (1 - m), 0, 1), .92), True)}


def silk(name, w, h, base, sx, sy, seed, motifs, ao=None, mr=.011):
    """woven silk with small gold brocade flowers. sx, sy: world size of the whole sheet"""
    X, Y = np.meshgrid((np.arange(w) + .5) / w * sx, (np.arange(h) + .5) / h * sy)
    ppu, q = w / sx, h / sy
    xi, yi = np.arange(w)[None], np.arange(h)[:, None]
    slub = np.random.default_rng(seed).standard_normal((h, w))       # thread slubs along the weft
    slub = np.fft.irfft2(np.fft.rfft2(slub) * np.exp(-2 * (math.pi * 14 * np.fft.rfftfreq(w)[None])**2), (h, w))
    slub /= slub.std()
    H = np.sin((xi + yi) * TAU / 6.0) * .09 + slub * .11
    lum = noise(h, w, 40, seed + 1) * .012 + slub * .012
    col = base * (1 + lum[..., None] * 2)
    M = np.zeros((h, w))
    for u0, u1, v0, v1, pitch in motifs:                  # staggered rows
        for j, cy in enumerate(np.arange(v0 + pitch / 2, v1, pitch * .5)):
            for cx in np.arange(u0 + pitch / 2, u1, pitch) + (pitch / 2 if j % 2 else 0):
                if cx > u1 - mr:
                    continue
                i0, i1 = int(max((cx - mr * 1.4) * ppu, 0)), int(min((cx + mr * 1.4) * ppu, w)) + 1
                j0, j1 = int(max((cy - mr * 1.4) * q, 0)), int(min((cy + mr * 1.4) * q, h)) + 1
                x, y = (X[j0:j1, i0:i1] - cx) / mr, (Y[j0:j1, i0:i1] - cy) / mr
                r, a = np.hypot(x, y), np.arctan2(y, x)
                d = np.minimum(r - (.40 + .58 * np.abs(np.cos(a * 2))**1.5), r - .30)
                ring = np.abs(r - .30) - .05
                m = np.clip(.5 - d * mr * ppu, 0, 1) * (1 - .8 * np.clip(.5 - ring * mr * ppu, 0, 1))
                M[j0:j1, i0:i1] = np.maximum(M[j0:j1, i0:i1], m)
    H = H * (1 - M) + M * (1.6 + .5 * np.sin((xi - yi) * TAU / 5))
    G, M3 = hexc('#F3C04E'), M[..., None]
    col = col * (1 - M3) + G * M3
    if ao is not None:                                    # occlusion falls to a deeper silk colour, not black
        A = np.clip(ao, 0, 1)[..., None]
        col = col * A + (base * base * .55 * (1 - M3) + G * .45 * M3) * (1 - A)
    return {'color': image(name + '_color', col), 'normal': image(name + '_normal', normal_map(H * .8), True),
            'orm': image(name + '_orm', half(orm(np.clip(.40 + slub * .02 - M * .06, 0, 1), M * .85)), True)}


# ------------------------------------------------------------------ costume

RED = hexc('#C3102B')
BLUE = hexc('#1637BE')
SKIN = hexc('#FBCDB3')                                      # these five match the head's skin material
SKIN_ROUGH, SKIN_COAT, SKIN_COAT_R, SKIN_GLOW = .36, .22, .24, ('#FF9C7C', .07)
NECK = hexc('#FDC1A8')                                      # the head's tone under the chin
RED_SX, RED_SY = .78, .56
BLU_SX, BLU_SY = 1.44, .72                                  # blue atlas world size, 2:1
Z_TOP, Z_HEM = .674, .150


def dhoti_section(z):
    """leg cloth section: centre x, centre y, half-width, half-depth (whole hips at the top)"""
    k = 1 - sstep(.36, .56, z)
    zl = [.145, .165, .19, .23, .32, .42, .52]
    a = mix(interp(z, [.50, .56, .62, .674], [.230, .226, .212, .200]), interp(z, zl, [.069, .072, .092, .105, .109, .114, .120]), k)
    b = mix(interp(z, [.50, .56, .62, .674], [.196, .195, .187, .178]), interp(z, zl, [.071, .074, .094, .109, .118, .136, .164]), k)
    return .125 * k, mix(-.004, interp(z, [.14, .30, .5], [.010, .004, .002]), k), a, b


def fold(x, sharp=.62):
    """rounded crest, creased valley, period 1, range 0..1"""
    return np.abs(np.sin(np.asarray(x) * math.pi))**sharp


def dhoti_points(nth, zs):
    """one (his left) leg: theta from the front (-Y) turning to +X"""
    th = np.linspace(0, TAU, nth, endpoint=False) + math.pi
    P = np.zeros((nth, len(zs), 3))
    dx, dy = np.sin(th), -np.cos(th)
    w = th - math.pi
    for j, z in enumerate(zs):
        cx, cy, a, b = dhoti_section(z)
        ox = max(cx, .118)                                            # ray origin inside this leg
        ex = ox - cx
        A = (dx / a)**2 + (dy / b)**2; Bq = 2 * ex * dx / a**2; C = (ex / a)**2 - 1
        t = (-Bq + np.sqrt(np.maximum(Bq * Bq - 4 * A * C, 0))) / (2 * A)
        gap = .0025 + .006 * (1 - sstep(.28, .46, z))                 # inner plane, rounded into the ellipse
        tp = np.where(dx < -1e-3, (gap - ox) / np.minimum(dx, -1e-3), 9.)
        r = np.minimum(smin(t, tp, .05), tp)
        out = sstep(.012, .05, ox + dx * r)                           # no folds on the inner seam
        hang = sstep(.160, .195, z)
        gather = 1 - sstep(.18, .40, z)
        # pleats fall from the front waist, sweep round the thigh and gather at the ankle
        sweep_ = 1.9 * sstep(.17, .56, z) * np.cos(w * .5)**2 * np.sign(np.pi - w) + .30 * np.sin(2 * w + 1.1 + z * 6)
        dep = .62 + .38 * np.sin(2 * w + .6)**2
        r = r + (fold(w / TAU * 11 + sweep_, .8) - .60) * out * hang * dep * mix(.0240, .0250, gather) * (1 - .6 * sstep(.52, .64, z))
        # slack rings where the cloth breaks over the cuff
        r = r + np.sin((z - .17) * 75 + 1.6 * np.sin(2 * w) + 2.2 * np.sin(w + 1)) * np.exp(-((z - .225) / .040)**2) * .0050 * out
        r = r + (1 - sstep(.160, .185, z)) * (fold(w / TAU * 22, .8) - .5) * .0032
        P[:, j] = np.stack([ox + dx * r, cy + dy * r, np.full(nth, z)], -1)
    P[..., 2] -= (sstep(.172, .205, zs) * (1 - sstep(.205, .31, zs)))[None] * .010 * (1 + .5 * np.sin(5 * th))[:, None]
    return P


def make_dhoti(F, coll):
    B = Build('dhoti')
    nth, nc = 82, 4
    zs = np.concatenate([[Z_HEM, Z_HEM + .004, .165, .177, .181], np.linspace(.187, .27, 11), np.linspace(.283, .56, 17), np.linspace(.59, Z_TOP, 4)])
    P = dhoti_points(nth, zs)
    lim = hip_radius(np.arctan2(P[..., 0], -P[..., 1] - .004), P[..., 2]) - .004      # stay under the drape and belt
    k = np.where(P[..., 2] > .50, np.minimum(1, lim / np.hypot(P[..., 0], P[..., 1] + .004)), 1)
    P = np.stack([P[..., 0] * k, (P[..., 1] + .004) * k - .004, P[..., 2]], -1)
    Q = F.push(P, .005)
    P = np.where((P[..., 0] > .035)[..., None], Q, P)
    P[..., 0] = np.maximum(P[..., 0], .0015)
    N = grid_normals(P, True, P * V(1, 1, 0) - V(.125, 0, 0))
    P[:, 1:4] += N[:, 1:4] * .0045                                    # raised cuff band
    c = P[:, 0].mean(0)
    inner = np.stack([F.push(mix(P[:, 0], c, .30), .0015) + V(0, 0, .010), mix(P[:, 0], c, .06) + V(0, 0, .001)], 1)
    for s in (1, -1):
        S = V(s, 1, 1)
        rows = np.concatenate([inner, P[:, :nc + 1]], 1) * S
        B.grid(rows, mesh2(np.linspace(0, 5, nth + 1), [0, .02, .05, .10, .5, .93, 1.]), 'trim_gold', cu=True, flip=s < 0)
        B.grid(P[:, nc:] * S, mesh2(np.linspace(0, 1, nth + 1), (zs[nc:] - Z_HEM) / RED_SY), 'silk_red', cu=True, flip=s < 0)
    return B.obj(coll), P


WAIST = None                                               # body radius at the belt line, filled in by fit_waist


def fit_waist(F):
    global WAIST
    a = np.linspace(0, TAU, 181)
    P = F.march(V(0, -.004, .655), np.stack([np.sin(a), -np.cos(a), 0 * a], -1), .009, .1)
    WAIST = (a, np.hypot(P[:, 0], P[:, 1] + .004))


def hip_radius(th, z):
    """outer hip shell (whole hips), theta from the front toward +X"""
    z = np.maximum(z, .40)
    a0 = interp(z, [.40, .50, .56, .62, .674], [.236, .235, .229, .214, .200])
    b0 = interp(z, [.40, .50, .56, .62, .674], [.198, .200, .198, .189, .178])
    r = 1 / np.sqrt((np.sin(th) / a0)**2 + (np.cos(th) / b0)**2)
    return mix(r, np.interp(np.mod(th, TAU), *WAIST), sstep(.585, .645, z))


def make_drape(coll):
    B = Build('waist_drape')
    nth, nv, nb = 150, 21, 3
    th = np.linspace(0, TAU, nth, endpoint=False)
    d = np.degrees(np.minimum(th, TAU - th))                           # 0 front .. 180 back
    low = interp(d, [0, 14, 38, 72, 104, 140, 180], [.440, .412, .372, .438, .492, .440, .404])
    t = np.concatenate([np.linspace(0, .87, nv - nb), np.linspace(.885, 1, nb + 1)])
    P = np.zeros((nth, len(t), 3))
    front = 1 - sstep(80, 122, d)
    kn = np.exp(-((d - 104) / 26)**2)                                  # hip knots the swags hang from
    for j, q in enumerate(t):
        z = mix(.668, low, q)
        ph_f = q * 4.6 + .9 * sstep(0, 95, d) - .15 * np.sin(np.radians(d) * 3)
        ph_b = q * 4.2 + .9 * (1 - sstep(108, 180, d))
        env = sstep(.02, .22, q) * (1 - .55 * sstep(.90, 1, q))
        h = mix(fold(ph_b, .8), fold(ph_f, .8), front) - .45
        vert = fold(np.radians(d) / TAU * 34 + q * .6, .8) - .5
        r = hip_radius(th, z) + .0105 + h * .0150 * env * (1 - .45 * kn) + vert * .0075 * kn * env + .007 * q * (1 - kn * .6)
        P[:, j] = np.stack([np.sin(th) * r, -np.cos(th) * r - .004, z], -1)
    N = grid_normals(P, True, P * V(1, 1, 0))
    b0 = len(t) - nb - 1
    P[:, b0 + 1:] += N[:, b0 + 1:] * .0022
    B.grid(P[:, :b0 + 1], mesh2(np.linspace(0, 1, nth + 1), .40 - .39 * t[:b0 + 1]), 'silk_blue', cu=True, flip=True)
    rows = np.concatenate([P[:, b0:], lip(P, N, .0085, True, 3)], 1)
    B.grid(rows, mesh2(np.linspace(0, 16, nth + 1), np.concatenate([np.linspace(1, .03, nb + 1), [.02, .01, 0]])), 'trim_gold', cu=True, flip=True)
    return B.obj(coll), P


def make_fall(coll, D, W):
    """pleated centre panel hanging from the belt"""
    B = Build('centre_fall')
    pts = np.vstack([(D * V(s, 1, 1)).reshape(-1, 3) for s in (1, -1)] + [W.reshape(-1, 3)])
    nu, nv, nb, side, t = 37, 34, 3, 3, .007
    z = np.concatenate([np.linspace(.652, .190, nv - nb), np.linspace(.184, .158, nb + 1)])
    hw = interp(z, [.158, .30, .45, .60, .652], [.080, .067, .056, .050, .048])
    yf = np.array([pts[(np.abs(pts[:, 2] - q) < .012) & (np.abs(pts[:, 0]) < w + .012)][:, 1].min(initial=0.) for q, w in zip(z, hw)])
    for j in range(1, len(z)):                                        # leaves the belly and eases back toward the legs
        yf[j] = min(yf[j], yf[j - 1] + .45 * (z[j - 1] - z[j]))
    yf = np.minimum(yf, np.convolve(np.pad(yf, 3, 'edge'), np.ones(7) / 7, 'valid')) - .013
    x = np.linspace(-1, 1, nu); ax = np.abs(x)
    P = np.zeros((nu, len(z), 3))
    for j, q in enumerate(z):
        k = 1 - sstep(.28, .62, q)
        pl = fold(ax * 3.0 + .5, .7) * mix(.0055, .0125, k)           # flat centre with stacked side pleats
        yy = yf[j] - pl + (.009 + .011 * k) * ax**2 + .0036 * k * np.sin(x * 4.2 + q * 9)
        P[:, j] = np.stack([x * hw[j] * (1 + .02 * np.sin(q * 30) * k), yy, q - .020 * (1 - ax) * (1 - sstep(.158, .30, q))], -1)
    N = grid_normals(P, False, np.broadcast_to(V(0, -1, 0), P.shape))
    b0 = len(z) - nb - 1
    X_ = P.copy()
    m = np.zeros(P.shape[:2], bool); m[:, b0 + 1:] = True; m[:side, :] = True; m[-side:, :] = True
    X_[m] += N[m] * .0018
    uvb = mesh2(.67 + (x + 1) / 2 * .22, .02 + (z[0] - z) / BLU_SX)[..., ::-1]
    B.grid(X_[side:nu - side, :b0 + 1], uvb[side:nu - side, :b0 + 1], 'silk_blue', flip=True)
    ln = (z[0] - z) * 9
    for a in (slice(0, side + 1), slice(nu - side - 1, nu)):
        B.grid(X_[a, :b0 + 1], mesh2(np.linspace(0, 1, side + 1), ln[:b0 + 1])[..., ::-1], 'trim_gold', flip=True)
    B.grid(X_[:, b0:], mesh2(np.linspace(0, 2, nu), np.linspace(1, 0, nb + 1)), 'trim_gold', flip=True)
    K = P - N * t                                                     # back face, joined all round the edge
    B.grid(K, uvb * V(1, .30) + V(0, .705), 'silk_blue')
    nz = len(z)
    rim = np.array([(0, j) for j in range(nz)] + [(i, nz - 1) for i in range(1, nu)] + [(nu - 1, j) for j in range(nz - 2, -1, -1)])
    B.grid(np.stack([X_[rim[:, 0], rim[:, 1]], K[rim[:, 0], rim[:, 1]]], 1), mesh2(np.linspace(0, 9, len(rim)), (0, .06)), 'trim_gold', flip=True)
    return B.obj(coll), X_


def neck_curve(F, n, half_, off):
    """drape a closed curve given by its left half, from the nape to the front centre"""
    g = [V(*p) for p in half_]
    Q = F.project(catmull(g + [p * V(-1, 1, 1) for p in g[-2:0:-1]], n, True), off, 20)
    for _ in range(8):
        Q = (np.roll(Q, 1, 0) + 2 * Q + np.roll(Q, -1, 0)) / 4
        Q = F.project(resample(np.vstack([Q, Q[:1]]), n, True), off, 5)
    N = F.grad(Q)
    for _ in range(4):
        N = unit(np.roll(N, 1, 0) + 2 * N + np.roll(N, -1, 0))
    return Q, N


def make_necklaces(F, coll):
    mid = lambda Q: int(np.argmin(np.abs(Q[:, 0]) + (Q[:, 1] > 0)))
    # 1: short broad collar: engraved band between two ropes, hanging drops, one ruby pendant
    B = Build('necklace_1')
    Q1, N1 = neck_curve(F, 100, [(0, .105, .985), (.072, .070, 1.008), (.098, .005, 1.012), (.094, -.060, .985), (.068, -.112, .940), (.034, -.135, .912), (0, -.140, .903)], .0045)
    sweep(B, Q1, [(-.0100, -.003), (-.0100, .0030), (-.0078, .0046), (.0078, .0046), (.0100, .0030), (.0100, -.003)], 'gold', N1, SCROLL, 9., cp=False)
    T, N, S = frames(Q1, True, N1)
    for s in (-1, 1):
        sweep(B, Q1 + S * s * .0115 + N * .002, circ(.0036, 7), 'gold', N1, ROPE, 9)
    i = mid(Q1)
    for k in range(-15, 16, 3):
        if k:
            j = (i + k) % len(Q1)
            d = S[j] * np.sign(S[j][2]) * -1
            ball(B, F.project(Q1[j] + d * .0205, .0055), .0052)
            ball(B, F.project(Q1[j] + d * .0150, .0055), .0028, seg=6, rings=4)
    dn = unit(V(0, 0, -1) + N[i][2] * N[i])
    c = F.project(Q1[i] + dn * .029, .0035)
    n = F.grad(c[None])[0]
    cabochon(B, c, n, dn, .0165, .0140, .0125, bez=.26, n=22, petals=12, bed=.35)
    ball(B, F.project(c + dn * .0305, .006), .0052)
    o1 = B.obj(coll, sharp=48)
    # 2: long strand of beads and spacers with a large ruby drop
    B = Build('necklace_2')
    Q2, N2 = neck_curve(F, 132, [(0, .112, .965), (.080, .078, .992), (.114, .005, 1.000), (.114, -.080, .955), (.100, -.130, .885), (.070, -.160, .825), (.034, -.180, .793), (0, -.185, .783)], .0056)
    T, N, S = frames(Q2, True, N2)
    sweep(B, Q2, circ(.0028, 6), 'gold', N2, ROPE, 10)
    for k in range(0, len(Q2), 2):
        M = np.stack([S[k], -N[k], T[k]], 1)
        M[:, 1] *= np.sign(np.linalg.det(M))
        if k % 8 == 0:
            lathe(B, [(.0030, -.0052), (.0078, -.0030), (.0086, 0), (.0078, .0030), (.0030, .0052)], 10, 'gold', (Q2[k] + N[k] * .0012, M), ROPE, 1)
        else:
            ball(B, Q2[k], .0051, seg=7, rings=4, M=M)
    i = mid(Q2)
    c = F.project(Q2[i] + V(0, 0, -.026), .0040)
    n = F.grad(c[None])[0]
    dn = unit(V(0, 0, -1) + n[2] * n)
    cabochon(B, c, n, dn, .0200, .0165, .0145, bez=.26, n=24, petals=14, bed=.35)
    x = np.cross(dn, n)
    for dv, dx, off, r in ((-.030, 0, .006, .0050), (.0345, 0, .007, .0066), (.0445, 0, .007, .0036), (.024, .020, .0055, .0046), (.024, -.020, .0055, .0046)):
        ball(B, F.project(c + dn * dv + x * dx, off), r)
    return o1, B.obj(coll, sharp=48), Q1, Q2


def make_thread(F, coll):
    """sacred thread: three cotton strands, left shoulder to right hip"""
    B = Build('sacred_thread')
    C = catmull([(.142, -.03, 1.01), (.120, -.12, .95), (.055, -.17, .87), (-.045, -.19, .78), (-.140, -.15, .700), (-.200, -.05, .670),
                 (-.190, .07, .690), (-.110, .16, .770), (-.010, .17, .860), (.085, .13, .945), (.135, .05, 1.0)], 110, True)
    Q0 = F.project(C, .0040)
    N0 = F.grad(Q0); T, N, S = frames(Q0, True, N0)
    for k in range(3):
        a = np.linspace(0, TAU * 9, 110, endpoint=False) + k * TAU / 3
        sweep(B, Q0 + S * (np.cos(a) * .0030)[:, None] + N * (np.sin(a) * .0014)[:, None], circ(.0025, 4), 'thread', N0, (0, 1), 12)
    return B.obj(coll)


def make_sash(F, coll, curves):
    """folded shoulder cloth, laid on the body plus the necklaces it covers"""
    B = Build('sash')
    G = Field(); G.ops = list(F.ops)
    for Q in curves:                                                  # only the stretch on his left side
        n = len(Q)
        for i in range(0, n, 3):
            if Q[i, 0] > .02 and Q[(i + 3) % n, 0] > .02:
                G.add(rcone(Q[i], Q[(i + 3) % n], .0085, .0085), .02)
    nl, nw, nb = 84, 21, 4
    C = G.project(catmull([(.108, -.190, .640), (.122, -.185, .720), (.136, -.170, .800), (.136, -.150, .880), (.128, -.105, .955), (.118, -.030, 1.005),
                           (.106, .045, .995), (.086, .110, .940), (.060, .160, .860), (.000, .172, .780), (-.066, .172, .705), (-.110, .165, .645)], nl), .010)
    for _ in range(4):
        C[1:-1] = (C[:-2] + C[1:-1] * 2 + C[2:]) / 4
        C = G.project(resample(C, nl), .010)
    T = unit(np.gradient(C, axis=0)); N = G.grad(C)
    for _ in range(6):
        N[1:-1] = unit(N[:-2] + N[1:-1] * 2 + N[2:])
    S = unit(np.cross(T, N))
    s = np.linspace(0, 1, nl)
    hw = interp(s, [0, .12, .32, .50, .70, 1], [.046, .050, .044, .042, .050, .055])
    w = np.concatenate([[-1, -.93, -.85, -.78], np.linspace(-.72, .72, nw - 2 * nb), [.78, .85, .93, 1]])
    endk = 1 - sstep(0, .07, s) * (1 - sstep(.93, 1, s))
    P = C[:, None] + S[:, None] * (hw[:, None] * w[None])[..., None]
    for it in range(3):
        P = G.project(P, .010, 8)
        for i in range(nl):                                           # keep strips evenly spread
            L = np.concatenate([[0], np.cumsum(np.linalg.norm(np.diff(P[i], axis=0), axis=1))]); L /= L[-1]
            P[i] = np.stack([np.interp((w + 1) / 2, L, P[i][:, k]) for k in range(3)], 1)
        P[1:-1] = (P[:-2] + 2 * P[1:-1] + P[2:]) / 4
    P = G.project(P, .010, 8)
    N = G.grad(P)
    inner = 1 - sstep(.66, .80, np.abs(w))[None]
    pl = fold((w[None] + 1) * 1.75 + .14 * np.sin(s * 9)[:, None] + .25, .75)
    lift = pl * .0105 * inner * (1 - .75 * endk[:, None]) + .003 * (1 - inner) + .0016 * np.sin(s * 40 + 2)[:, None] * inner
    P = P + N * (lift - endk[:, None] * .0045)[..., None]
    Nn = grid_normals(P, False, N)
    lf, rt = lip(P, Nn, .0075, False), lip(P, Nn, .0075, True)
    fl = np.sum(np.cross(P[11, 10] - P[10, 10], P[10, 11] - P[10, 10]) * N[10, 10]) < 0
    u = np.linspace(.01, .99, nl) * 1.12 / BLU_SX
    B.grid(P[:, nb - 1:nw - nb + 1], mesh2(u, .43 + (w[nb - 1:nw - nb + 1] + 1) / 2 * .20), 'silk_blue', flip=fl)
    B.grid(np.concatenate([lf, P[:, :nb]], 1), mesh2(s * 12, [0, .01, .02, .03, .35, .7, 1.]), 'trim_gold', flip=fl)
    B.grid(np.concatenate([P[:, -nb:], rt], 1), mesh2(s * 12, [1., .7, .35, .03, .02, .01, 0]), 'trim_gold', flip=fl)
    return B.obj(coll)


def make_waistband(F, coll, sash):
    """red silk band wound round the waist above the belt; it holds the lower ends of the sash"""
    B = Build('waistband')
    n, m = 120, 13
    th = np.linspace(0, TAU, n, endpoint=False)
    D = np.stack([np.sin(th), -np.cos(th), 0 * th], -1)
    zs = np.linspace(.664, .716, m)
    sv = verts(sash.data); sv = sv[(sv[:, 2] > .645) & (sv[:, 2] < .725)]
    ang, sr = np.mod(np.arctan2(sv[:, 0], -sv[:, 1] - .004), TAU), np.hypot(sv[:, 0], sv[:, 1] + .004)
    over = np.array([max([0.] + sr[np.abs(np.mod(ang - a + math.pi, TAU) - math.pi) < .07].tolist()) for a in th]) + .0035
    P = np.zeros((n, m, 3))
    for j, z in enumerate(zs):
        q = F.march(V(0, -.004, z), D, .0075, .1)
        r = -smin(-np.hypot(q[:, 0], q[:, 1] + .004), -over, .012)
        for _ in range(3):
            r = np.maximum(r, (np.roll(r, 1) + r + np.roll(r, -1)) / 3)
        q = j / (m - 1); c = max(math.sin(math.pi * q), 0)**.55
        r = r + (.0060 + (fold(q * 3 + .10 * np.sin(3 * th) + .06 * np.sin(7 * th + 1), .8) - .5) * .0042) * c
        P[:, j] = np.stack([np.sin(th) * r, -np.cos(th) * r - .004, np.full(n, z)], -1)
    N = grid_normals(P, True, D[:, None] * np.ones((1, m, 1)))
    G = np.concatenate([P, lip(P, N, .012, True, 2)], 1)
    B.grid(G, mesh2(np.linspace(0, 1, n + 1), np.linspace(.945, .995, G.shape[1])), 'silk_red', cu=True)
    return B.obj(coll)


def make_belt(coll):
    B = Build('belt')
    n = 120
    th = np.linspace(0, TAU, n, endpoint=False)
    N = unit(np.stack([np.sin(th) / .23**2, -np.cos(th) / .195**2, 0 * th], -1))

    def ring(z, off):
        r = hip_radius(th, np.full(n, z)) + .0105 + off
        return np.stack([np.sin(th) * r, -np.cos(th) * r - .004, z - .004 * np.cos(th)], 1)
    P = ring(.641, .012)
    G = np.stack([ring(z, o) for z, o in ((.618, .0125), (.630, .0125), (.641, .0120), (.652, .0110), (.664, .0100))], 1)
    B.grid(G, mesh2(np.linspace(0, 6, n + 1), np.linspace(*SCROLL, 5)), 'gold', cu=True)
    for z, o, q in ((.6155, .0125, .0062), (.6655, .0085, .0062)):
        sweep(B, ring(z, o), circ(q, 9), 'gold', N, ROPE, 8)
    G = np.stack([ring(.6690, .0085), ring(.6690, -.030)], 1)         # and the upper edge
    B.grid(G, mesh2(np.linspace(0, 6, n + 1), np.linspace(*PLAIN, 2)), 'gold', cu=True)
    G = np.stack([ring(.6100, .0125), ring(.6100, -.006)], 1)         # closes the lower edge against the cloth
    B.grid(G, mesh2(np.linspace(0, 6, n + 1), np.linspace(*PLAIN, 2)), 'gold', cu=True, flip=True)
    low = ring(.6060, .0150)
    for i in range(0, n, 5):                                          # bell drops around the lower rim
        if abs((math.degrees(th[i]) + 180) % 360 - 180) < 24:
            continue
        c = low[i] + V(0, 0, -.006)
        lathe(B, [(.0018, -.0072), (.0060, -.0075), (.0072, -.0065), (.0060, -.002), (.0040, .0055), (.0015, .008)], 8, 'gold', basis(c, (0, 0, 1)), ureps=1)
        ball(B, c + V(0, 0, -.0095), .0030, seg=6, rings=4)
    # buckle: domed oval plate, petal ring, ruby cabochon
    z, x = V(0, -1, .06), V(1, 0, 0)
    o, R = basis(V(0, P[0][1] - .008, .640), z, x)
    a = np.linspace(0, TAU, 72, endpoint=False)
    lob = 1 + .055 * (np.abs(np.cos(a * 9))**.7)
    prof = [(1.0, -.012), (1.03, .000), (1.0, .0055), (.93, .0070), (.88, .0045), (.84, .0045), (.62, .0105), (.50, .0125)]
    G = np.stack([np.stack([np.cos(a) * q * (lob if q > .9 else 1) * .060, np.sin(a) * q * (lob if q > .9 else 1) * .066, np.full(72, h)], -1) for q, h in prof], 1) @ R.T + o
    aa = np.linspace(0, TAU, 73)
    UV = np.stack([np.stack([.75 + .235 * q * np.cos(aa), .75 + .235 * q * np.sin(aa)], -1) for q, h in prof], 1)
    B.grid(G, UV, 'gold', cu=True)
    cabochon(B, o + R[:, 2] * .0105, z, x, .0245, .0320, .0190, bez=.18, n=32)
    for t in np.linspace(0, TAU, 24, endpoint=False):
        ball(B, o + R @ V(math.cos(t) * .0530, math.sin(t) * .0585, .0062), .0040, seg=7, rings=4)
    return B.obj(coll, sharp=50)


def ring_path(F, c, ax, off, n):
    o, R = basis(c, ax, V(0, -1, 0))
    a = np.linspace(0, TAU, n, endpoint=False)
    d = np.cos(a)[:, None] * R[:, 0] + np.sin(a)[:, None] * R[:, 1]
    return F.march(o, d, off), d


def make_jewels(F, coll, extra):
    for s, tag in ((1, 'L'), (-1, 'R')):
        S = V(s, 1, 1)
        for k, (sh, el, wr) in ARM.items():
            A = F.arm[(s, k)]; nm = k + '_' + tag
            front = k == 'front'
            # armlet: rounded band, with engraving and a ruby medallion on the front pair
            B = Build('armlet_' + nm)
            ax = unit((el - sh) * S)
            P, d = ring_path(A, mix(sh, el, {'front': .60, 'mid': .72, 'back': .66}[k]) * S, ax, .0030, 56 if front else 40)
            if front:
                sweep(B, P, [(-.0085, .0015), (.0085, .0015)], 'gold', d, SCROLL, 9.5, cp=False)
                T, N, Sd = frames(P, True, d)
                for q in (-1, 1):
                    sweep(B, P + Sd * q * .0112 + N * .001, circ(.0044, 8), 'gold', d, PLAIN, 6)
                i = int(np.argmin(P[:, 1] - .35 * s * P[:, 0]))
                cabochon(B, P[i] + N[i] * .003, N[i], ax, .0150, .0118, .0115, bez=.26, n=18, petals=10, bed=.4)
            else:
                sweep(B, P, [(-.0110, -.002), (-.0105, .0030), (-.0070, .0062), (0, .0074), (.0070, .0062), (.0105, .0030), (.0110, -.002)], 'gold', d, PLAIN, 6, cp=False)
            B.obj(coll if front else extra, sharp=55)
            # one plain rounded bangle
            B = Build('bangle_' + nm)
            P, d = ring_path(A, mix(el, wr, .74) * S, (wr - el) * S, .0062, 44)
            sweep(B, P, circ(.0092, 12, 1.08, 1), 'gold', d, PLAIN, 6)
            B.obj(coll if front else extra)
        # anklet: heavy ring, thin ring and little bells
        B = Build('anklet_' + tag)
        c = V(s * .1215, .010, .134)
        P, d = ring_path(F, c, V(0, 0, 1), .0058, 60)
        sweep(B, P, circ(.0074, 10, 1.1, 1), 'gold', d, ROPE, 6)
        P2, d2 = ring_path(F, c - V(0, 0, .0165), V(0, 0, 1), .0040, 48)
        sweep(B, P2, circ(.0046, 7), 'gold', d2, PLAIN, 6)
        for i in range(0, 48, 3):
            ball(B, P2[i] + d2[i] * .0035 + V(0, 0, -.0085), .0056)
        B.obj(coll, sharp=48)


# ------------------------------------------------------------------ vel and flag

def ring_prof(z, r0, r1, h):
    """a turned bead moulding"""
    return [(r0 + (r1 - r0) * math.cos(t), z + h * .5 * math.sin(t)) for t in np.linspace(-math.pi / 2, math.pi / 2, 5)]


def place(o, s, k):
    """object space: local Z along the handle, local -Y to the front, origin at the grip"""
    W, f, u, n, g = hand_frame(s, k)
    y = -n if (s, k) == (1, 'front') else V(0, 1, 0)
    y = unit(y - np.dot(y, u) * u); x = np.cross(y, u)
    o.matrix_world = Matrix([[x[i], y[i], u[i], g[i]] for i in range(3)] + [[0, 0, 0, 1]])
    return o


def tube(B, P, R, n, vr, ulen=8., mat='gold'):
    """open tube with its own radius at every point"""
    P, R = np.asarray(P, float), np.asarray(R, float)
    T, N, S = frames(P, False)
    a = np.linspace(0, TAU, n, endpoint=False)
    G = P[:, None] + (N[:, None] * np.cos(a)[None, :, None] + S[:, None] * np.sin(a)[None, :, None]) * R[:, None, None]
    L = np.concatenate([[0], np.cumsum(np.linalg.norm(np.diff(P, axis=0), axis=1))]) * ulen
    B.grid(G.transpose(1, 0, 2), mesh2(np.linspace(*vr, n + 1), L)[..., ::-1], mat, cu=True)


def make_shield(coll):
    B = Build('shield')
    y0, k = -.052, .128                                               # plate sits in front of the knuckles
    M = basis((0, y0, 0), (0, -1, 0), (0, 0, 1))
    lathe(B, [(k, -.004), (k + .004, .001), (k + .0035, .007), (k - .002, .0100), (k - .009, .0085), (k - .013, .0055)], 64, 'gold', M, ROPE, 3)
    lathe(B, [(k - .013, .0055), (.098, .0125), (.080, .0170), (.0745, .0178)], 64, 'gold', M, PLAIN, 3)
    lathe(B, [(.0745, .0178), (.0735, .0235), (.0700, .0262), (.0640, .0262), (.0600, .0240)], 64, 'gold', M, PLAIN, 3)
    lathe(B, [(.0600, .0240), (.0480, .0285), (.0455, .0335), (.0400, .0385), (.0300, .0425), (.0160, .0450), (.0002, .0458)], 48, 'gold', M, PLAIN, 2)
    lathe(B, [(.0002, .0040), (.060, .0030), (.100, -.0010), (k, -.004)], 48, 'gold', (M[0], M[1] @ np.diag([1, 1, 1.])), PLAIN, 2)
    for a in np.linspace(0, TAU, 28, endpoint=False):                 # studs round the field
        ball(B, V(math.cos(a) * .1055, y0 - .0106, math.sin(a) * .1055), .0044, seg=7, rings=4)
    z = np.array([-.066, -.066, -.060, -.052, -.030, 0, .030, .052, .060, .066, .066])
    y = np.array([y0 + .004, -.034, -.014, -.003, 0, 0, 0, -.003, -.014, -.034, y0 + .004])
    tube(B, resample(np.stack([0 * z, y, z], 1), 30), np.full(30, HOLD[(1, 'front')][0]), 10, PLAIN)
    return place(B.obj(coll, sharp=40), 1, 'front')


def make_ankusha(coll):
    B = Build('ankusha')
    P = catmull([(0, 0, -.075), (0, 0, -.03), (0, 0, .04), (.006, 0, .088), (.002, 0, .130), (-.022, 0, .166), (-.062, 0, .180), (-.102, 0, .163),
                 (-.121, 0, .124), (-.108, 0, .086), (-.076, 0, .070)], 64)
    t = np.linspace(0, 1, 64)
    tube(B, P, interp(t, [0, .30, .42, .60, .82, .96, 1], [.0105, .0105, .0098, .0120, .0100, .0050, .0002]), 12, PLAIN, 6)
    for z in (-.064, .056):
        lathe(B, [(.0100, z - .009)] + ring_prof(z, .0125, .0170, .012) + [(.0100, z + .009)], 18, 'gold')
    lathe(B, [(.0002, -.104), (.0120, -.102), (.0175, -.097), (.0165, -.090), (.0115, -.082), (.0100, -.074)], 18, 'gold')
    return place(B.obj(coll, sharp=45), -1, 'mid')


def make_bow(coll):
    B = Build('bow')
    h = [(.000, 0, .0), (.001, 0, .050), (.014, 0, .112), (.044, 0, .168), (.088, 0, .206), (.136, 0, .220)]
    P = catmull([(x, y, -z) for x, y, z in h[:0:-1]] + h, 81)
    t = np.abs(np.linspace(-1, 1, 81))
    tube(B, P, interp(t, [0, .2, .28, .6, 1], [.0095, .0095, .0088, .0092, .0066]), 12, PLAIN, 6)
    for sg in (1, -1):
        e = P[-1] if sg > 0 else P[0]; d = unit(P[-1] - P[-3] if sg > 0 else P[0] - P[2])
        lathe(B, [(.0066, -.008), (.0120, -.005), (.0120, .000), (.0085, .004), (.0110, .012), (.0165, .022), (.0205, .030), (.0205, .034), (.0150, .036), (.0100, .033), (.0002, .032)], 20, 'gold', basis(e, d, (0, 1, 0)))
        ball(B, e + d * .038, .0070)
        for q in (.055, .125):
            i = int(np.argmin(np.abs(P[:, 2] - sg * q)))
            lathe(B, [(.0085, -.007)] + ring_prof(0, .0105, .0148, .009) + [(.0085, .007)], 16, 'gold', basis(P[i], P[i + 1] - P[i - 1], (0, 1, 0)))
    return place(B.obj(coll, sharp=45), 1, 'mid')


def make_mace(coll):
    B = Build('mace')
    r = HOLD[(-1, 'back')][0]
    prof = [(.0002, -.092), (.0110, -.090), (.0175, -.083), (.0190, -.076), (.0150, -.068), (r, -.063), (r, .052)]
    prof += ring_prof(.060, r, .0215, .012) + [(.0150, .068)] + ring_prof(.076, .0180, .0290, .012) + [(.0200, .084), (.0240, .088)]
    lathe(B, prof, 20, 'gold')
    a = np.linspace(-1.15, 1.32, 13)                                  # ribbed melon head
    lathe(B, [(.0620 * math.cos(t)**.8 + .004, .132 + .047 * math.sin(t)) for t in a], 84, 'gold', vr=PLAIN, ureps=3, flute=(14, .20, .09, .176))
    lathe(B, [(.0240, .1755), (.0250, .1800), (.0180, .1845), (.0110, .1870), (.0130, .1930), (.0100, .2010), (.0002, .2070)], 18, 'gold')
    return place(B.obj(coll, sharp=45), -1, 'back')


def make_vel(coll):
    B = Build('vel')
    r = POLE_R
    # local Z along the pole, origin at the grip
    prof = [(.0002, -.655), (.010, -.651), (.0165, -.639), (.021, -.624), (.0165, -.611), (.0195, -.606)]
    prof += ring_prof(-.595, .0190, .0250, .014) + [(r, -.585)]
    for z in (-.30, .235):
        prof += [(r, z - .022)] + ring_prof(z - .014, r, .0225, .009) + ring_prof(z, .0195, .0262, .015) + ring_prof(z + .014, r, .0225, .009) + [(r, z + .022)]
    prof += [(r, .560)] + ring_prof(.570, r, .0250, .012) + [(.0190, .578), (.0205, .590)]
    prof += ring_prof(.606, .0250, .0350, .020) + [(.0215, .620), (.0200, .630)]
    lathe(B, prof, 20, 'gold', ureps=1)
    # fluted lotus bulb and collar under the blade
    lathe(B, [(.0200, .626), (.0330, .632), (.0440, .646), (.0465, .660), (.0400, .674), (.0270, .684), (.0225, .690)], 48, 'gold', flute=(12, .16, .631, .675))
    lathe(B, [(.0215, .686)] + ring_prof(.695, .0240, .0330, .012) + [(.0220, .703), (.0245, .716), (.0210, .728), (.0150, .735)], 24, 'gold')
    for sg in (1, -1):
        cabochon(B, V(0, sg * -.0215, .7135), V(0, -sg, 0), V(0, 0, 1), .0105, .0088, .0085, bez=.26, n=16, bed=.6)
    # blade: broad leaf, stepped bevel, raised inner leaf
    z0, H, nt = .722, .338, 46
    t = mix(.5 - .5 * np.cos(np.linspace(0, 1, nt) * math.pi), np.linspace(0, 1, nt), .55)
    w = interp(t, [0, .05, .13, .23, .33, .45, .57, .69, .81, .91, 1], [.021, .047, .080, .1020, .1060, .0965, .0755, .0510, .0290, .0135, .0004])
    rho = np.array([-1, -.95, -.86, -.80, -.67, -.62, -.42, -.2, 0, .2, .42, .62, .67, .80, .86, .95, 1.])
    prf = np.interp(np.abs(rho), [0, .20, .42, .62, .67, .80, .86, .95, 1], [1.0, .97, .87, .68, .42, .40, .50, .27, .07])
    th = .0260 * np.minimum(1, w / .040)**.8
    face = lambda sg: np.stack([w[None] * rho[:, None], -sg * (th[None] * prf[:, None]), np.repeat((z0 + t * H)[None], len(rho), 0)], -1)
    A, C = face(1), face(-1)
    UV = mesh2((rho + 1) / 4, .502 + t * .496)
    B.grid(A, UV, 'gold'); B.grid(C, UV, 'gold', flip=True)
    B.grid(np.stack([A[0], C[0]]), mesh2((0, .02), np.linspace(*PLAIN, nt)), 'gold', flip=True)
    B.grid(np.stack([A[-1], C[-1]]), mesh2((0, .02), np.linspace(*PLAIN, nt)), 'gold')
    B.grid(np.stack([A[:, 0], C[:, 0]]), mesh2((0, .02), np.linspace(*PLAIN, len(rho))), 'gold')
    o = B.obj(coll, sharp=32)
    return place(o, -1, 'front')


FLAG_TOP, PEN_Z = .540, .192                                # pole top, pennant centre below it
PEN_L, PEN_H = .540, .330
EMB_S, EMB_X, EMB_Y = .1480, .196, .003                      # emblem scale and place on the pennant


def rooster(x, y):
    """original emblem, a proud rooster facing the pole; unit frame about -1..1.
    Returns the outline distance and the distance to the engraved grooves."""
    d = smin(np.hypot((x - .02) / 1.22, (y + .12) / .92) - .30, np.hypot(x + .20, (y + .02) * .92) - .27, .14)   # body, full breast
    d = smin(d, stroke(x, y, [(-.24, .05), (-.36, .28), (-.38, .46)], [.22, .150, .135]), .08)      # neck
    d = smin(d, np.hypot(x + .395, y - .50) - .145, .04)                                            # head
    d = np.minimum(d, seg_d(x, y, (-.48, .50), (-.690, .435), .075, .010))                          # beak
    for cx, cy, r in ((-.510, .660, .072), (-.400, .715, .084), (-.285, .665, .074)):               # comb
        d = np.minimum(d, np.hypot(x - cx, (y - cy) * .85) - r)
    d = np.minimum(d, np.hypot((x + .485) * 1.2, y - .310) - .075)                                  # wattle
    tails = [([(.16, .02), (.22, .44), (.42, .72), (.66, .74)], [.13, .110, .080, .016]),           # sickle feathers
             ([(.20, -.02), (.42, .34), (.68, .50), (.90, .36)], [.14, .110, .085, .016]),
             ([(.22, -.10), (.50, .14), (.74, .16), (.88, -.06)], [.14, .100, .075, .016])]
    for p, r in tails:
        d = np.minimum(d, stroke(x, y, p, r))
    for lx, bx in ((-.13, -.02), (.12, .10)):                                                       # legs and toes
        d = np.minimum(d, seg_d(x, y, (lx, -.30), (lx + bx * .5, -.52), .110, .052))
        d = np.minimum(d, seg_d(x, y, (lx + bx * .5, -.52), (lx + bx * .5, -.74), .046, .042))
        for tx in (-.16, .11):
            d = np.minimum(d, seg_d(x, y, (lx + bx * .5, -.74), (lx + bx * .5 + tx, -.80), .044, .022))
    g = np.abs(stroke(x, y, [(-.10, .04), (.10, .00), (.30, -.16)], [.12, .16, .02])) - .013        # wing
    for q in (.04, .17):
        g = np.minimum(g, stroke(x, y, [(-.02 + q, -.02 - q * .4), (.12 + q * .8, -.10 - q * .3)], [.013, .008]))
    for a in ([(.24, .16), (.34, .50), (.60, .66)], [(.34, .08), (.56, .32), (.84, .30)]):          # gaps between feathers
        g = np.minimum(g, stroke(x, y, a, [.012, .022, .012]))
    g = np.minimum(g, stroke(x, y, [(-.46, .20), (-.30, .16), (-.14, .22)], [.010, .013, .008]))    # hackle
    return d, np.minimum(g, np.hypot(x + .430, y - .530) - .036)                                    # eye


def pennant_edge(u):
    """half-height factor along the length"""
    return 1 - .16 * u


def flag_maps(w=1024, h=512):
    X, Y = np.meshgrid((np.arange(w) + .5) / w, (np.arange(h) + .5) / h)
    s, px = EMB_S, PEN_L / w
    d, g = rooster((X * PEN_L - EMB_X) / s, ((Y - .5) * PEN_H * pennant_edge(X) - EMB_Y) / s)
    d, g = d * s, g * s
    M = np.clip(.5 - d / px, 0, 1)
    gr = np.clip(.5 - g / px, 0, 1) * (d < -.0015)
    xi, yi = np.arange(w)[None], np.arange(h)[:, None]
    H = np.sin((xi + yi) * TAU / 6) * .2 + noise(h, w, 2, 4) * .12
    H = H * (1 - M) + (np.sqrt(np.clip(-d / .006, 0, 1)) * 5) * M - gr * 6 * M
    H = blur(H, .8)
    cav = np.clip((blur(H, 6) - H) / 6, 0, 1)
    M3 = M[..., None]
    C = hexc('#C8102C') * (1 + noise(h, w, 30, 6)[..., None] * .015) * (1 - M3) + hexc('#FFD75A') * M3
    C = C * (1 - .55 * cav[..., None]) * (1 - .45 * (gr * M)[..., None])
    return {'color': image('flag_color', C), 'normal': image('flag_normal', normal_map(H * .7), True),
            'orm': image('flag_orm', half(orm(.44 - .12 * M, M * .38)), True)}


def pennant(u, v):
    """cloth centre surface in flag space; u along the length (0..1 of PEN_L), v -1..1"""
    wv = (.016 * np.sin(u * 7.4 - .3 + v * .35) + .005 * np.sin(u * 15 + v)) * sstep(0, .30, u)
    return np.stack([.0055 + u * PEN_L, wv, FLAG_TOP - PEN_Z + v * PEN_H / 2 * pennant_edge(u)], -1)


def make_flag(coll):
    r, top = HOLD[(1, 'back')][0], FLAG_TOP
    B = Build('flag_pole')
    prof = [(.0002, -.150), (.008, -.147), (.0145, -.138), (.0150, -.130), (.0100, -.120)] + ring_prof(-.112, r, .0145, .009)
    for z in (.075, top - PEN_Z - PEN_H / 2 - .014):
        prof += [(r, z - .008)] + ring_prof(z, r, .0148, .010) + [(r, z + .008)]
    prof += [(r, top - .022)] + ring_prof(top - .014, r, .0160, .010)
    lathe(B, prof, 16, 'gold', ureps=1)
    ball(B, (0, 0, top + .006), .0185, seg=16, rings=10)
    ball(B, (0, 0, top + .027), .0060)
    o = place(B.obj(coll, sharp=40), 1, 'back')
    B = Build('flag_pennant')
    nu, nv, t = 34, 13, .0026
    v = np.linspace(-1, 1, nv); v[1], v[-2] = -.905, .905
    u = np.linspace(0, 1, nu)[:, None] * (.74 + .26 * np.abs(v)**.9)[None]      # swallow tail
    vv = np.broadcast_to(v, u.shape)
    P = pennant(u, vv); UV = np.stack([u, (vv + 1) / 2], -1)
    N = grid_normals(P, False, np.broadcast_to(V(0, -1, 0), P.shape))
    inn = (slice(0, nu - 1), slice(1, nv - 1))
    for sg in (1, -1):
        Q = P + N * t * sg
        fl = sg < 0
        B.grid(Q[inn], UV[inn], 'flag', flip=fl)
        E_ = Q + N * sg * .0012
        g = np.linspace(0, 5, nu)
        B.grid(E_[:, :2], mesh2(g, (0, 1)), 'trim_gold', flip=fl)
        B.grid(E_[:, -2:], mesh2(g, (1, 0)), 'trim_gold', flip=fl)
        B.grid(E_[nu - 2:, 1:nv - 1], mesh2((1, 0), np.linspace(0, 3, nv - 2))[..., ::-1], 'trim_gold', flip=fl)
    rim = np.array([(i, 0) for i in range(nu)] + [(nu - 1, j) for j in range(1, nv)] + [(i, nv - 1) for i in range(nu - 2, -1, -1)])
    A, Nr = P[rim[:, 0], rim[:, 1]], N[rim[:, 0], rim[:, 1]]
    B.grid(np.stack([A + Nr * (t + .0012), A - Nr * (t + .0012)], 1), mesh2(np.linspace(0, 12, len(rim)), (0, .06)), 'trim_gold', flip=True)
    # emblem: a solid cushion raised off the cloth on both sides, cut to the outline
    h = .0052
    gx, gy = np.arange(-.80 * EMB_S, 1.0 * EMB_S, h), np.arange(-.90 * EMB_S, .88 * EMB_S, h)
    X, Y = np.meshgrid(gx, gy, indexing='ij')
    fd = lambda X, Y: rooster(X / EMB_S, Y / EMB_S)[0] * EMB_S
    D = fd(X, Y)
    cell = np.minimum.reduce([D[:-1, :-1], D[1:, :-1], D[1:, 1:], D[:-1, 1:]]) < -.0004
    full = np.zeros(D.shape, int)
    for a in (0, 1):
        for b in (0, 1):
            full[a:a + cell.shape[0], b:b + cell.shape[1]] += cell
    use, edge = full > 0, (full > 0) & (full < 4)
    for _ in range(12):                                               # pull the border onto the outline
        d = fd(X, Y); e = 1e-4
        gX, gY = (fd(X + e, Y) - d) / e, (fd(X, Y + e) - d) / e
        l = np.maximum(gX**2 + gY**2, .2)
        X, Y = np.where(edge, X - np.clip(d, -h, h) * gX / l * .7, X), np.where(edge, Y - np.clip(d, -h, h) * gY / l * .7, Y)
    d = np.where(edge, 0, np.minimum(fd(X, Y), 0))
    ht = .0080 * np.sqrt(np.clip(1 - (1 - np.clip(-d / .010, 0, 1))**2, 0, 1))
    uu = (X + EMB_X) / PEN_L
    vv = (Y + EMB_Y) / (PEN_H / 2 * pennant_edge(uu))
    C = pennant(uu, vv)
    e = 1e-3
    Nn = unit(np.cross(pennant(uu, vv + e) - C, pennant(uu + e, vv) - C))
    Nn = Nn * -np.sign(Nn[..., 1:2])                                  # toward the front
    idx = -np.ones(D.shape, int); idx[use] = np.arange(use.sum())
    uv = np.stack([uu, (vv + 1) / 2], -1)
    pad = np.pad(cell, 1); ci, cj = cell.shape
    for sg in (1, -1):
        top_ = C + Nn * (sg * (t + .0006 + ht))[..., None]
        quads, uvs = [], []
        for i, j in zip(*np.where(cell)):
            c = [(i, j), (i + 1, j), (i + 1, j + 1), (i, j + 1)][::sg]
            quads.append([idx[q] for q in c]); uvs.append([tuple(uv[q]) for q in c])
        B.raw(top_[use], quads, uvs, 'flag')
        for (qi, qj), w0, w1 in (((0, -1), (0, 0), (1, 0)), ((0, 1), (1, 1), (0, 1)), ((-1, 0), (0, 1), (0, 0)), ((1, 0), (1, 0), (1, 1))):
            for i, j in zip(*np.where(cell & ~pad[1 + qi:1 + qi + ci, 1 + qj:1 + qj + cj])):      # short wall down to the cloth
                a, b = (i + w0[0], j + w0[1]), (i + w1[0], j + w1[1])
                vs = [top_[a], top_[b], C[b] + Nn[b] * sg * t * .5, C[a] + Nn[a] * sg * t * .5]
                fc = [3, 2, 1, 0][::sg]
                qv = [tuple(uv[a]), tuple(uv[b]), tuple(uv[b]), tuple(uv[a])]
                B.raw(vs, [fc], [[qv[x] for x in fc]], 'flag')
    # sleeve round the pole
    z0, z1 = FLAG_TOP - PEN_Z - PEN_H / 2, FLAG_TOP - PEN_Z + PEN_H / 2
    lathe(B, [(r + .0002, z0 - .001), (r + .0036, z0), (r + .0036, z1), (r + .0002, z1 + .001)], 14, 'trim_gold', vr=(0, 1), ureps=1)
    return o, place(B.obj(coll, sharp=50), 1, 'back')


# ------------------------------------------------------------------ skin mesh and paint

def verts(me):
    co = np.zeros(len(me.vertices) * 3); me.vertices.foreach_get('co', co)
    return co.reshape(-1, 3)


def make_skin(F, coll, name='skin_body', target=dict(hidden=2200, rest=11000, foot=4400, hand=8200), uv=(0, 1, 0, .745)):
    """mesh the sculpture. uv: this part's rectangle in the shared skin sheet"""
    whole = name == 'skin_body'
    if whole:
        lo, hi = V(-.74, -.26, -.012), V(.74, .24, 1.12)
    else:
        lo = np.min([p[1] for o_ in F.ops if o_[0] == '+' for p in o_[2]], 0) - .012
        hi = np.max([p[2] for o_ in F.ops if o_[0] == '+' for p in o_[2]], 0) + .012
    P, Q = F.mesh(lo, hi, .0030 if whole else .0024)
    me = bpy.data.meshes.new(name)
    me.from_pydata(P.tolist(), [], Q.tolist())
    o = bpy.data.objects.new(name, me); coll.objects.link(o)
    bm = bmesh.new(); bm.from_mesh(me)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    ok = {v for v in bm.verts if whole and v.co.z > .98 and math.hypot(v.co.x, v.co.y) < .125}       # only the neck, not the raised arms
    neck = list(ok) + [e for e in bm.edges if all(v in ok for v in e.verts)] + [f for f in bm.faces if all(v in ok for v in f.verts)]
    bmesh.ops.bisect_plane(bm, geom=neck, plane_co=(0, 0, 1.06), plane_no=(0, 0, 1), clear_outer=True)
    seen, best = set(), []                                  # keep the one connected surface
    for v in bm.verts:
        if v in seen:
            continue
        st, isl = [v], []
        seen.add(v)
        while st:
            a = st.pop(); isl.append(a)
            for e in a.link_edges:
                b = e.other_vert(a)
                if b not in seen:
                    seen.add(b); st.append(b)
        if len(isl) > len(best):
            best = isl
    keep = set(best)
    bmesh.ops.delete(bm, geom=[v for v in bm.verts if v not in keep], context='VERTS')
    for _ in range(3):
        bmesh.ops.smooth_vert(bm, verts=[v for v in bm.verts if not v.is_boundary], factor=.5, use_axis_x=True, use_axis_y=True, use_axis_z=True)
    bm.to_mesh(me); bm.free()
    raw = tris(o)
    log('skin raw tris', raw)
    # decimate region by region: hands and feet stay fine, thighs under the dhoti go coarse
    def regions(co):
        hand = np.min([np.linalg.norm(co - hand_frame(*k)[4], axis=1) for k in HOLD], 0) < .085
        hid = whole & (co[:, 2] > .24) & (co[:, 2] < .58) & (np.abs(co[:, 0]) < .30)
        foot = whole & (co[:, 2] < .09)
        return {'hand': hand, 'hidden': hid & ~hand, 'foot': foot, 'rest': ~(hand | hid | foot)}
    bpy.context.view_layer.objects.active = o
    o.select_set(True)
    for part, goal in target.items():
        me = o.data
        mask = regions(verts(me))[part]
        T = np.array([q.vertices[:] for q in me.polygons if len(q.vertices) == 4])
        n = int(mask[T].all(1).sum()) * 2 if part == next(iter(target)) else sum(mask[list(q.vertices)].all() * (len(q.vertices) - 2) for q in me.polygons)
        if n <= goal:
            continue
        vg = o.vertex_groups.new(name='dec')
        vg.add(np.where(mask)[0].tolist(), 1., 'REPLACE')
        m = o.modifiers.new('d', 'DECIMATE'); m.vertex_group = 'dec'; m.vertex_group_factor = 1000.
        m.ratio = (tris(o) - n + goal) / tris(o); m.use_collapse_triangulate = True
        bpy.ops.object.modifier_apply(modifier='d')
        o.vertex_groups.clear()
    me = o.data
    co = verts(me)                                          # settle points back on the sculpted surface
    neck = (co[:, 2] > 1.0595) & (np.hypot(co[:, 0], co[:, 1]) < .12)
    q = co - (F(co) * .8)[:, None] * F.grad(co)
    q[neck, 2] = 1.06
    me.vertices.foreach_set('co', q.ravel()); me.update()
    me.polygons.foreach_set('use_smooth', [True] * len(me.polygons))
    me.materials.append(MAT['skin'])
    bpy.ops.object.mode_set(mode='EDIT'); bpy.ops.mesh.select_all(action='SELECT')
    bpy.ops.uv.smart_project(angle_limit=math.radians(70), island_margin=.003, area_weight=.3)
    bpy.ops.object.mode_set(mode='OBJECT')
    ul = me.uv_layers[0]; ul.name = 'UVMap'
    c = np.zeros(len(me.loops) * 2); ul.data.foreach_get('uv', c); c = c.reshape(-1, 2)
    c = np.stack([uv[0] + .003 + c[:, 0] * (uv[1] - uv[0] - .006), uv[2] + .003 + c[:, 1] * (uv[3] - uv[2] - .006)], 1)
    ul.data.foreach_set('uv', c.ravel())
    o.select_set(False)
    c = np.array([sum((me.vertices[i].co for i in q.vertices), Vector()) / 3 for q in me.polygons])
    log(name, tris(o), {k: int(q.sum()) for k, q in regions(c).items()})
    # normals straight from the sculpture so decimation never shows
    me.normals_split_custom_set_from_vertices(F.grad(verts(me), 1.5e-3).tolist())
    return o


def add_open_hands(o):
    """Basis = both front hands closed on their handles; keys open_L and open_R = the relaxed palms they were sculpted in"""
    me = o.data
    X0 = verts(me); X1 = X0.copy(); nears = {}
    dot = lambda a, b: np.sum(a * b, -1, keepdims=True)
    nb = [[] for _ in X0]
    for e in me.edges:
        a, b = e.vertices; nb[a].append(b); nb[b].append(a)
    for s in (1, -1):
        W, f, u, n, g = hand_frame(s)
        best = np.full(len(X0), 9.)
        near = nears[s] = np.linalg.norm(X0 - W - f * .08, axis=1) < .13
        side = lambda T: unit(u - dot(T, u) * T)
        for i, ((A, Ra), (Bp, Rb)) in enumerate(zip(open_paths(s), grip_paths(s, 'front'))):
            A = resample(np.array(A), 600); La = np.linalg.norm(np.diff(A, axis=0), axis=1).sum()
            Q = catmull(Bp, 4000); Lq = np.linalg.norm(np.diff(Q, axis=0), axis=1).sum()
            Lb = min(Lq, La * (1.22 if i < 4 else 1.80))
            Q = resample(Q[:max(3, int(4000 * Lb / Lq))], 600)
            Ta, Tb = unit(np.gradient(A, axis=0)), unit(np.gradient(Q, axis=0))
            for _ in range(900):                            # soft joints in both frames
                Ta[1:-1] = (Ta[:-2] + 2 * Ta[1:-1] + Ta[2:]) / 4
                Tb[1:-1] = (Tb[:-2] + 2 * Tb[1:-1] + Tb[2:]) / 4
            Ta, Tb = unit(Ta), unit(Tb)
            j, dm = np.zeros(len(X0), int), np.full(len(X0), 9.)
            d = np.linalg.norm(X0[near][:, None] - A[None], axis=2)
            j[near], dm[near] = d.argmin(1), d.min(1)
            sel = near & (dm < best) & (dm < (.0165 if i < 4 else .0200))
            k = j[sel]
            Sa, Sb = side(Ta)[k], side(Tb)[k]
            q = X0[sel] - A[k]
            Y = Q[k] + Sb * dot(q, Sa) + np.cross(Tb[k], Sb) * dot(q, np.cross(Ta[k], Sa)) + Tb[k] * np.clip(dot(q, Ta[k]), -.012, .012)
            w = sstep(20, 170 if i < 4 else 240, k)[:, None]
            X1[sel] = X0[sel] * (1 - w) + Y * w
            best[sel] = dm[sel]
        hit = np.where(near)[0]
        for _ in range(4):                                  # relax the displacement over webs and knuckles
            D = X1 - X0; X2 = X1.copy()
            for i in hit:
                X2[i] = X0[i] + D[i] * .5 + D[nb[i]].mean(0) * .5
            X1 = X2
        rp = HOLD[(s, 'front')][0] + .0004                  # nothing enters the handle
        q = X1 - g; h = q @ u; rad = q - h[:, None] * u; l = np.linalg.norm(rad, axis=1)
        m = near & (l < rp) & (np.abs(h) < .07)
        X1[m] = (g + h[:, None] * u + rad / np.maximum(l, 1e-6)[:, None] * rp)[m]
    N = np.zeros(len(me.loops) * 3); me.corner_normals.foreach_get('vector', N); N = N.reshape(-1, 3)
    vi = np.zeros(len(me.loops), int); me.loops.foreach_get('vertex_index', vi)
    o.shape_key_add(name='Basis', from_mix=False)
    for s, name in ((1, 'open_L'), (-1, 'open_R')):
        key = o.shape_key_add(name=name, from_mix=False)
        key.data.foreach_set('co', np.where(nears[s][:, None], X0, X1).ravel()); key.value = 0
    me.shape_keys.key_blocks['Basis'].data.foreach_set('co', X1.ravel())
    me.vertices.foreach_set('co', X1.ravel()); me.update()
    N[(nears[1] | nears[-1])[vi]] = 0                       # zero = automatic normals, which stay right in both shapes
    me.normals_split_custom_set(N.tolist())


def bake(objs, targets, kind, size, samples=48, dist=.10):
    """bake into one float image per material name in targets; other materials go to a dummy"""
    sc = bpy.context.scene
    sc.render.engine = 'CYCLES'
    sc.cycles.samples = samples
    sc.cycles.use_denoising = False
    sc.world.light_settings.distance = dist
    imgs, nodes = {}, []
    dummy = bpy.data.images.new('_dummy', 8, 8, float_buffer=True)
    for name, m in MAT.items():
        im = dummy
        if name in targets:
            im = imgs[name] = bpy.data.images.new('_bake_' + name, *size, float_buffer=True, is_data=True)
            im.generated_color = (1, 1, 1, 1)
        nt = m.node_tree
        n = nt.nodes.new('ShaderNodeTexImage'); n.image = im
        nt.nodes.active = n
        out = old = None
        extra = [n]
        if kind == 'EMIT':
            g, e = nt.nodes.new('ShaderNodeNewGeometry'), nt.nodes.new('ShaderNodeEmission')
            out = next(q for q in nt.nodes if q.type == 'OUTPUT_MATERIAL')
            old = out.inputs[0].links[0].from_socket
            nt.links.new(g.outputs['Position'], e.inputs[0]); nt.links.new(e.outputs[0], out.inputs[0])
            extra += [g, e]
        nodes.append((nt, extra, out, old))
    for o in objs:
        bpy.ops.object.select_all(action='DESELECT')
        o.select_set(True); bpy.context.view_layer.objects.active = o
        bpy.ops.object.bake(type=kind, margin=10, use_clear=False)
        o.select_set(False)
    for nt, extra, out, old in nodes:
        if out:
            nt.links.new(old, out.inputs[0])
        for q in extra:
            nt.nodes.remove(q)
    res = {}
    for k, im in imgs.items():
        a = np.zeros(size[0] * size[1] * 4, np.float32); im.pixels.foreach_get(a)
        res[k] = a.reshape(size[1], size[0], 4)[..., :3].astype(float)
        bpy.data.images.remove(im)
    bpy.data.images.remove(dummy)
    return res


def skin_maps(parts, ao, size=2048):
    pos = bake(parts, ['skin'], 'EMIT', (size, size), 1)['skin']
    ok = np.abs(pos - 1).max(-1) > 1e-6
    P = pos.reshape(-1, 3)
    col = np.ones((size * size, 3)) * SKIN
    g = lambda c, r: np.exp(-np.sum(((P - V(*c)) / np.broadcast_to(r, 3))**2, -1))
    b = np.zeros(len(P))
    for s in (1, -1):
        S = V(s, 1, 1)
        spots = [((s * .13, -.07, .30), .05, .30), ((s * .13, -.145, .010), (.075, .034, .026), .42), ((s * .12, .080, .025), .035, .35)]
        for sh, el, wr in ARM.values():
            spots.append((el * S + V(s * .02, .025, -.02), .040, .40))
        for c, r, k in spots:
            b = np.maximum(b, k * g(c, r))
        for a in ARM:
            W, f, u, n, gc = hand_frame(s, a)
            h = (P - W) @ f
            k = np.linalg.norm(P - W - f * .07, axis=1) < .12
            b = np.maximum(b, k * (.14 + .34 * sstep(.075, .150, h) if a == 'front' else .30 * sstep(.03, .09, h)))
    b = np.maximum(b, .30 * g((0, -.19, .70), (.08, .06, .07)))
    b = np.maximum(b, .45 * g((0, -.185, .728), .013))
    col = col + (hexc('#F98E86') - col) * b[:, None]
    lit = .35 * sstep(.75, .9, P[:, 2]) * (1 - sstep(.96, 1.02, P[:, 2])) * sstep(.02, -.06, P[:, 1]) * (1 - sstep(.10, .22, np.abs(P[:, 0])))
    col = col + (hexc('#FFDCC8') - col) * lit[:, None]
    for s in (1, -1):                                       # toe nails
        for x, y, r, _ in TOES:
            d = unit(V(s * (x - .125) * .55, -1, .15)); up = unit(V(0, 0, 1) - d[2] * d); sd = np.cross(d, up)
            q = P - V(s * x, y, r + .001)
            rr = np.hypot((q @ sd) / (r * .52), (q @ d - r * .34) / (r * .50))
            near = (np.abs(q).max(1) < r * 1.6) & (q @ up > 0)
            col = col + (hexc('#FFDACE') - col) * (near * (1 - sstep(.92, 1.04, rr)) * .85)[:, None]
            col = col + (hexc('#E88C80') - col) * (near * np.exp(-((rr - 1.08) / .09)**2) * .45)[:, None]
    for s in (1, -1):                                       # soft palm lines on the hands that open
        W, f, u, n, gc = hand_frame(s)
        q = P - W; a, c, e = q @ f, q @ u, q @ n
        i = np.where((e > .006) & (a > 0) & (a < .09) & (np.abs(c) < .06))[0]
        for pts in ([(.064, .030), (.052, .012), (.050, -.012), (.060, -.034)], [(.062, .032), (.044, .018), (.026, .008), (.012, .006)], [(.070, .012), (.064, -.010), (.066, -.030)]):
            ln = np.exp(-(np.maximum(stroke(a[i], c[i], pts, [.0002, .0005, .0002]), 0) / .0009)**2)
            col[i] = col[i] + (hexc('#E28C7C') - col[i]) * (ln * .30)[:, None]
    neck = (sstep(.985, 1.035, P[:, 2]) * (1 - sstep(.105, .135, np.hypot(P[:, 0], P[:, 1]))))[:, None]
    col = col + (NECK - col) * neck                         # meets the head without a step
    col, neck = col.reshape(size, size, 3), neck.reshape(size, size, 1)
    if ao is not None:
        A = mix(1, np.clip(ao[..., :1], 0, 1), .80)
        A = mix(A, 1, neck)
        col = col * A + (col**2.0 * hexc('#DC8068')) * (1 - A)
    return image('skin_color', np.where(ok[..., None], col, SKIN))


# ------------------------------------------------------------------ stage

def make_stage(sc):
    """camera, soft studio lights and a gradient world, so the file looks right when opened"""
    c = bpy.data.collections.new('STAGE'); sc.collection.children.link(c)
    w = sc.world; w.use_nodes = True
    nt = w.node_tree; N, L = nt.nodes, nt.links
    N.clear()
    out, mx = N.new('ShaderNodeOutputWorld'), N.new('ShaderNodeMixShader')
    b1, b2, lp = N.new('ShaderNodeBackground'), N.new('ShaderNodeBackground'), N.new('ShaderNodeLightPath')
    tc, sp, mr, cr = N.new('ShaderNodeTexCoord'), N.new('ShaderNodeSeparateXYZ'), N.new('ShaderNodeMapRange'), N.new('ShaderNodeValToRGB')
    mr.inputs[1].default_value = -1
    L.new(tc.outputs['Generated'], sp.inputs[0]); L.new(sp.outputs[2], mr.inputs[0]); L.new(mr.outputs[0], cr.inputs[0]); L.new(cr.outputs[0], b1.inputs[0])
    e = cr.color_ramp.elements
    e[0].color, e[1].color = (.05, .035, .03, 1), (1.0, 1.0, 1.05, 1)
    for p, q in ((.42, (.10, .08, .07, 1)), (.52, (.32, .29, .28, 1)), (.7, (.75, .72, .70, 1))):
        e.new(p).color = q
    b1.inputs[1].default_value = .75
    b2.inputs[0].default_value = (.075, .078, .085, 1)
    L.new(lp.outputs['Is Camera Ray'], mx.inputs[0]); L.new(b1.outputs[0], mx.inputs[1]); L.new(b2.outputs[0], mx.inputs[2]); L.new(mx.outputs[0], out.inputs[0])

    def aim(o, loc, to):
        o.location = loc; o.rotation_euler = (Vector(to) - Vector(loc)).to_track_quat('-Z', 'Y').to_euler(); c.objects.link(o)
    for i, (loc, size, pw, col) in enumerate((((-2.2, -3, 2.8), 1.4, 95, (1, .96, .9)), ((2.8, -2, 1.4), 1.6, 40, (.9, .95, 1)), ((1.5, 3, 2.6), 1.2, 90, (1, 1, 1)), ((-2.5, 2.5, 1.5), 1.0, 50, (1, 1, 1)))):
        l = bpy.data.lights.new('studio_%d' % i, 'AREA'); l.size, l.energy, l.color = size, pw, col
        o = bpy.data.objects.new(l.name, l); o.visible_camera = False; aim(o, loc, (0, 0, .85))
    cam = bpy.data.objects.new('camera', bpy.data.cameras.new('camera')); cam.data.lens = 85
    aim(cam, (-1.9, -4.9, 1.25), (0, 0, .87)); sc.camera = cam
    sc.render.resolution_x, sc.render.resolution_y = 1000, 1100
    vt = [q.identifier for q in sc.view_settings.bl_rna.properties['view_transform'].enum_items]
    sc.view_settings.view_transform = 'Khronos PBR Neutral' if 'Khronos PBR Neutral' in vt else 'Standard'


# ------------------------------------------------------------------ assemble

def tris(o):
    return sum(len(p.vertices) - 2 for p in o.data.polygons)


def save():
    """write beside the target, then swap, so a reader never sees half a file"""
    os.makedirs(os.path.dirname(OUT), exist_ok=True)
    tmp = OUT[:-6] + '.tmp.blend'
    bpy.context.preferences.filepaths.save_version = 0
    bpy.ops.wm.save_as_mainfile(filepath=tmp, compress=True, copy=True)
    keep = {o.name: tris(o) for o in bpy.data.objects if o.type == 'MESH'}
    bpy.ops.wm.open_mainfile(filepath=tmp)
    got = {o.name: tris(o) for o in bpy.data.objects if o.type == 'MESH'}
    assert got == keep, 'saved file differs'
    sk = verts(bpy.data.objects['skin_body'].data)
    size = sk.max(0) - sk.min(0)
    assert len(sk) > 8000 and 1.05 < size[2] < 1.07 and 1.15 < size[0] < 1.45, ('skin is damaged', len(sk), size)
    for i in range(20):
        try:
            os.replace(tmp, OUT)
            break
        except PermissionError:
            time.sleep(.5)
    else:
        raise RuntimeError('body.blend is locked by another program')
    log('saved', OUT, os.path.getsize(OUT) // 1024, 'KB')


def main():
    bpy.ops.wm.read_factory_settings(use_empty=True)
    sc = bpy.context.scene
    sc.world = bpy.data.worlds.new('studio')
    try:
        pr = bpy.context.preferences.addons['cycles'].preferences
        pr.compute_device_type = 'OPTIX'; pr.get_devices()
        for d in pr.devices:
            d.use = d.type == 'OPTIX'
        sc.render.engine = 'CYCLES'; sc.cycles.device = 'GPU'
    except Exception as e:
        log('gpu unavailable, using cpu', e)
    col = {}
    for n in ['BODY', 'ARMS'] + list(ITEMS.values()):
        col[n] = bpy.data.collections.new(n); sc.collection.children.link(col[n])
    material('skin', SKIN, SKIN_ROUGH, 0.)
    material('gold', hexc('#F5C152'), .26, 1., gold_maps())
    material('ruby', hexc('#D0072E'), .07, .0)
    material('trim_gold', hexc('#F5C04E'), .4, .9, trim_maps())
    material('thread', hexc('#F6EBD2'), .62, 0.)
    material('silk_red', RED, .4, 0.)
    material('silk_blue', BLUE, .4, 0.)
    material('flag', hexc('#C8102C'), .45, 0., flag_maps())
    log('maps')
    F = build_field()
    B = col['BODY']
    fit_waist(F)
    skin = make_skin(F, B)
    arms = []
    for i, (s, k) in enumerate(((-1, 'mid'), (1, 'mid'), (-1, 'back'), (1, 'back'))):
        A = arm_field(s, k)
        arms.append(make_skin(A, col['ARMS'], 'arm_%s_%s' % (k, 'L' if s > 0 else 'R'), dict(rest=1500, hand=3700), (i * .25, i * .25 + .25, .75, 1)))
        root = ARM[k][0] * V(s, 1, 1)
        log('arm root depth inside the body: centre %.3f, radius %.3f' % (-F(root), ARM_R[k][0]))
    dh, D = make_dhoti(F, B)
    dr, W = make_drape(B)
    fa, C = make_fall(B, D, W)
    n1, n2, Q1, Q2 = make_necklaces(F, B)
    make_thread(F, B)
    sa = make_sash(F, B, (Q1, Q2))
    make_belt(B)
    make_jewels(F, B, col['ARMS'])
    make_waistband(F, B, sa)
    log('costume')
    for fn, n in ((make_vel, 'VEL'), (make_shield, 'SHIELD'), (make_ankusha, 'ANKUSHA'), (make_bow, 'BOW'), (make_mace, 'MACE')):
        fn(col[n])
    make_flag(col['FLAG'])
    log('props')
    ao_r = ao_b = ao_s = None
    props = [o for n in list(ITEMS.values()) + ['ARMS'] for o in col[n].objects]
    if not FAST:
        for o in props:
            o.hide_render = True
        ao_r = blur(bake([dh], ['silk_red'], 'AO', (1024, 1024), 96, .07)['silk_red'][..., 0], 1.2)
        ao_b = blur(bake([dr, fa, sa], ['silk_blue'], 'AO', (2048, 1024), 96, .07)['silk_blue'][..., 0], 1.2)
        ao_s = bake([skin], ['skin'], 'AO', (2048, 2048), 96, .09)['skin']
        for o in col['ARMS'].objects:
            o.hide_render = False
        ao_s = np.minimum(ao_s, bake(arms, ['skin'], 'AO', (2048, 2048), 96, .06)['skin'])
        for o in props:
            o.hide_render = False
        log('occlusion')
    material('silk_red', RED, .4, 0., silk('silk_red', 1024, 1024, RED, RED_SX, RED_SY, 11, [(0, RED_SX, .06, .500, .070)], ao_r, .0080))
    material('silk_blue', BLUE, .4, 0., silk('silk_blue', 2048, 1024, BLUE, BLU_SX, BLU_SY, 21,
             [(0, BLU_SX, .04, .285, .048), (.03, .70, .485, .640, .044), (0, 1.14, .325, .435, .046)], ao_b, .0064))
    material('skin', SKIN, SKIN_ROUGH, 0., {'color': skin_maps([skin] + arms, ao_s)})
    log('silk and skin maps')
    add_open_hands(skin)
    # anchors for the rig: one per grip (handle along local Z) and the open palms (local Z out of the palm)
    for (s, k), n in ITEMS.items():
        e = bpy.data.objects.new('grip_%s_%s' % (k, 'L' if s > 0 else 'R'), None); e.empty_display_size = .05; B.objects.link(e)
        place(e, s, k); e['item'] = n
        for j, p in zip(('shoulder', 'elbow', 'wrist'), ARM[k]):
            e[j] = [float(x) for x in p * V(s, 1, 1)]
    for s, tag in ((1, 'L'), (-1, 'R')):
        w_, f, u, n, gc = hand_frame(s)
        c, k = w_ + f * .055 + n * .022, np.cross(n, u)
        e = bpy.data.objects.new('palm_' + tag, None); e.empty_display_size = .05; B.objects.link(e)
        e.matrix_world = Matrix([[u[i], k[i], n[i], c[i]] for i in range(3)] + [[0, 0, 0, 1]])
    for im in list(bpy.data.images):
        if im.users == 0:
            bpy.data.images.remove(im)
    for n in col:
        t = {o.name: tris(o) for o in col[n].objects if o.type == 'MESH'}
        log(n, sum(t.values()), t)
    for o in B.objects:
        if o.type == 'MESH' and o != skin:
            d = F(verts(o.data))
            log('clearance %-14s min %.4f  buried %d of %d' % (o.name, d.min(), (d < -.001).sum(), len(d)))
    # held items against skin, costume and each other
    bpy.context.view_layer.update()
    from mathutils.bvhtree import BVHTree
    trees = {o.name: BVHTree.FromPolygons([o.matrix_world @ v.co for v in o.data.vertices], [tuple(p.vertices) for p in o.data.polygons])
             for c in col.values() for o in c.objects if o.type == 'MESH'}
    for n in ITEMS.values():
        for o in col[n].objects:
            hit = {b: len(trees[o.name].overlap(t)) for b, t in trees.items() if b != o.name}
            log('touch', o.name, {k: q for k, q in hit.items() if q})
    make_stage(sc)
    sc.cycles.samples = 64; sc.cycles.use_denoising = True
    save()


main()
