"""Joins the sculpted parts, rigs, skins and exports Murugan.
blender -b --factory-startup --python-exit-code 1 --python art/blender/rig.py [-- --mannequin]
Out: art/build/murugan.glb and the same bytes as src/murugan-model.js"""
import base64, json, math, os, sys
import bpy, bmesh
import numpy as np
from mathutils import Matrix, Vector

ROOT = os.path.abspath(os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', '..'))
BUILD = os.path.join(ROOT, 'art', 'build')
ARGS = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else []
FAKE = '--mannequin' in ARGS
OUT_JS = os.path.join(ROOT, 'src', 'murugan-model.js')

bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene

# ---------------------------------------------------------------- landmarks (Z up, facing -Y, his left = +X)
SHO, ELB, WRI = Vector((.23, 0, .96)), Vector((.40, 0, .80)), Vector((.53, -.05, .68))
HIP, KNE, ANK = Vector((.11, 0, .52)), Vector((.13, 0, .30)), Vector((.12, 0, .10))
NECK_Z = 1.02
# three arms a side: '' front, 'M' middle, 'B' back; shoulder, elbow, wrist on his left
ARMS = {'': (SHO, ELB, WRI), 'M': (Vector((.215, .05, .93)), Vector((.42, .08, .80)), Vector((.57, .02, .82))), 'B': (Vector((.20, .08, .98)), Vector((.40, .11, .93)), Vector((.50, .04, 1.08)))}
ITEMS = {'SHIELD': ('shield', 'handL'), 'ANKUSHA': ('ankusha', 'handMR'), 'BOW': ('bow', 'handML'), 'MACE': ('mace', 'handBR')} # rigid, each on its own node
COLS = ('HEAD', 'BODY', 'VEL', 'FLAG', *ITEMS)
mir = lambda v, s: Vector((v.x * s, v.y, v.z))

def smooth(a, b, x):
    t = np.clip((x - a) / (b - a), 0, 1)
    return t * t * (3 - 2 * t)

# ---------------------------------------------------------------- parts
def append(blend, names):
    with bpy.data.libraries.load(blend, link=False) as (src, dst):
        dst.collections = [n for n in names if n in src.collections]
        missing = [n for n in names if n not in src.collections]
    for c in dst.collections:
        scene.collection.children.link(c)
    if missing: print('RIG missing collections', blend, missing)

def material(name, rgb, metal=0., rough=.5):
    m = bpy.data.materials.get(name) or bpy.data.materials.new(name)
    m.use_nodes = True
    b = next(n for n in m.node_tree.nodes if n.type == 'BSDF_PRINCIPLED')
    b.inputs['Base Color'].default_value = (*[(c / 255) ** 2.2 for c in rgb], 1)
    b.inputs['Metallic'].default_value, b.inputs['Roughness'].default_value = metal, rough
    return m

def mannequin():
    """Plain stand-in built to the landmarks: proves rig, export and animation."""
    cols = {n: bpy.data.collections.new(n) for n in COLS}
    for c in cols.values(): scene.collection.children.link(c)
    skin, gold = material('skin', (240, 180, 140)), material('gold', (250, 180, 50), 1, .25)
    red, blue, eye = material('silk_red', (190, 20, 30)), material('silk_blue', (20, 50, 180)), material('eye', (30, 12, 8), 0, .1)
    img = bpy.data.images.new('proof', 64, 64)
    img.pixels = [v for i in range(64 * 64) for v in ((1, .7, .5, 1) if (i // 8 + i // 512) % 2 else (.9, .6, .42, 1))]; img.pack()
    t = skin.node_tree.nodes.new('ShaderNodeTexImage'); t.image = img
    skin.node_tree.links.new(t.outputs[0], next(n for n in skin.node_tree.nodes if n.type == 'BSDF_PRINCIPLED').inputs['Base Color'])

    def put(ob, col, mat):
        for c in list(ob.users_collection): c.objects.unlink(ob)
        cols[col].objects.link(ob); ob.data.materials.clear(); ob.data.materials.append(mat)
        for p in ob.data.polygons: p.use_smooth = True
        bpy.context.view_layer.objects.active = ob
        bpy.ops.object.select_all(action='DESELECT'); ob.select_set(True)
        bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
        return ob
    def sph(name, c, r, col, mat, seg=32):
        bpy.ops.mesh.primitive_uv_sphere_add(segments=seg, ring_count=seg // 2, location=c); o = bpy.context.object; o.name = name
        o.scale = r if hasattr(r, '__len__') else (r, r, r); return put(o, col, mat)
    def limb(name, pts, col, mat, n=24, k=8):
        """tube through (point, radius) pairs"""
        bm = bmesh.new(); rings = []
        P = [Vector(p) for p, _ in pts]
        for i in range(len(P) - 1):
            for j in range(k + (i == len(P) - 2)):
                t = j / k; q = P[i].lerp(P[i + 1], t); r = pts[i][1] + (pts[i + 1][1] - pts[i][1]) * t
                d = (P[min(i + 1 + (t > .5), len(P) - 1)] - P[max(i - (t < .5), 0)]).normalized()
                x = d.cross(Vector((0, 1, 0.01))).normalized(); y = d.cross(x)
                rings.append([bm.verts.new(q + x * r * math.cos(a) + y * r * math.sin(a)) for a in [m / n * math.tau for m in range(n)]])
        for a, b in zip(rings, rings[1:]):
            for m in range(n): bm.faces.new((a[m], a[(m + 1) % n], b[(m + 1) % n], b[m]))
        uv = bm.loops.layers.uv.new('UVMap')
        for f in bm.faces:
            for l in f.loops: l[uv].uv = (l.vert.co.x * 2 % 1, l.vert.co.z * 2 % 1)
        bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
        me = bpy.data.meshes.new(name); bm.to_mesh(me); bm.free(); o = bpy.data.objects.new(name, me); scene.collection.objects.link(o); return put(o, col, mat)

    h = sph('head_skin', (0, 0, 1.34), (.40, .36, .32), 'HEAD', skin, 48)
    h.shape_key_add(name='Basis')
    for key, fn in {'blink': lambda c: Vector((0, .02, 0)) if abs(c.z - 1.30) < .06 and c.y < -.2 else Vector(),
                    'smile': lambda c: Vector((0, 0, .03)) if abs(c.z - 1.15) < .05 and .04 < abs(c.x) < .14 and c.y < 0 else Vector(),
                    'mouth_open': lambda c: Vector((0, 0, -.03)) if 1.08 < c.z < 1.15 and abs(c.x) < .08 and c.y < 0 else Vector()}.items():
        sk = h.shape_key_add(name=key)
        for v in sk.data: v.co = v.co + fn(v.co)
    limb('head_neck', [((0, 0, 1.12), .09), ((0, 0, .98), .085)], 'HEAD', skin)
    sph('crown', (0, 0, 1.62), (.36, .33, .26), 'HEAD', gold); sph('crown_tip', (0, 0, 1.92), (.05, .05, .10), 'HEAD', gold)
    for s in (-1, 1): sph('eye_' + 'RL'[s > 0], (s * .15, -.31, 1.30), (.055, .03, .055), 'HEAD', eye); sph('earring_' + 'RL'[s > 0], (s * .41, 0, 1.17), .035, 'HEAD', gold, 16)
    limb('body_skin', [((0, 0, .50), .16), ((0, 0, .66), .20), ((0, 0, .86), .21), ((0, 0, .97), .15), ((0, 0, 1.06), .085)], 'BODY', skin)
    for s in (-1, 1):
        n = 'RL'[s > 0]
        for a, (S, E, W) in ARMS.items():
            nm = {'': 'skin_arm_', 'M': 'arm_mid_', 'B': 'arm_back_'}[a] + n
            limb(nm, [(mir(S, s), .060), (mir(E, s), .048), (mir(W, s), .036)], 'BODY', skin)
            sph(nm + '_hand', mir(W + (W - E).normalized() * .05, s), (.045, .045, .05), 'BODY', skin, 16)
        limb('leg_' + n, [(mir(HIP, s), .12), (mir(KNE, s), .10), (mir(ANK, s), .06)], 'BODY', red)
        sph('foot_' + n, (s * .13, -.05, .045), (.055, .11, .045), 'BODY', skin, 16)
    limb('sash', [((.15, -.12, .66), .02), ((.17, -.05, .97), .02), ((.17, .12, .92), .02), ((.17, .2, .55), .03)], 'BODY', blue, 10)
    limb('centre_fall', [((0, -.2, .64), .05), ((0, -.22, .30), .05)], 'BODY', blue, 10)
    g = mir(WRI + (WRI - ELB).normalized() * .07, -1)
    limb('vel_shaft', [((g.x, g.y, 0), .014), ((g.x, g.y, 1.45), .014)], 'VEL', gold, 10); sph('vel_blade', (g.x, g.y, 1.60), (.10, .02, .19), 'VEL', gold)
    fist = lambda a, s: mir(ARMS[a][2] + (ARMS[a][2] - ARMS[a][1]).normalized() * .05, s)
    q = fist('B', 1); limb('flag_pole', [((q.x, q.y, q.z - .15), .01), ((q.x, q.y, q.z + .55), .01)], 'FLAG', gold, 8)
    bm = bmesh.new(); bmesh.ops.create_grid(bm, x_segments=12, y_segments=4, size=.5); me = bpy.data.meshes.new('flag'); bm.to_mesh(me); bm.free()
    f = bpy.data.objects.new('flag_pennant', me); scene.collection.objects.link(f); f.scale = (.28, .18, 1); f.rotation_euler = (math.pi / 2, 0, 0); f.location = (q.x + .14, q.y, q.z + .44); put(f, 'FLAG', red)
    q = fist('', 1); sph('shield', (q.x, q.y - .07, q.z), (.13, .02, .13), 'SHIELD', gold)
    q = fist('M', 1); limb('bow', [((q.x + .05, q.y, q.z + .25), .008), ((q.x, q.y, q.z), .012), ((q.x + .05, q.y, q.z - .25), .008)], 'BOW', gold)
    q = fist('M', -1); limb('ankusha', [((q.x, q.y, q.z - .1), .01), ((q.x, q.y, q.z + .2), .01), ((q.x - .1, q.y, q.z + .22), .01)], 'ANKUSHA', gold)
    q = fist('B', -1); limb('mace', [((q.x, q.y, q.z - .06), .012), ((q.x, q.y, q.z + .14), .012)], 'MACE', gold); sph('mace_head', (q.x, q.y, q.z + .18), .06, 'MACE', gold, 16)

real = {c: f for f, cs in (('head.blend', ['HEAD']), ('body.blend', [c for c in COLS if c != 'HEAD'])) for c in cs if not FAKE and os.path.exists(os.path.join(BUILD, f))}
if len(real) < len(COLS): # stand-ins for whatever is not sculpted yet
    mannequin()
    for c in real:
        for o in list(bpy.data.collections[c].objects): bpy.data.objects.remove(o)
        bpy.data.collections.remove(bpy.data.collections[c])
    print('RIG stand-ins used; sculpted:', sorted(real))
for f in sorted(set(real.values())): append(os.path.join(BUILD, f), [c for c in real if real[c] == f] + (['ARMS'] if f == 'body.blend' else []))
if 'ARMS' in bpy.data.collections: # the four blessing arms are kept with the body from here on
    for o in list(bpy.data.collections['ARMS'].objects): bpy.data.collections['BODY'].objects.link(o); bpy.data.collections['ARMS'].objects.unlink(o)

bpy.context.view_layer.update()

def meshes(col):
    c = bpy.data.collections.get(col)
    return [o for o in c.all_objects if o.type == 'MESH' and not o.hide_render] if c else []

def activate(ob, *more):
    bpy.ops.object.select_all(action='DESELECT')
    for o in (ob, *more): o.select_set(True)
    bpy.context.view_layer.objects.active = ob

is_eye = lambda o: bool(o.data.materials) and all(m and m.name.split('.')[0] == 'eye' for m in o.data.materials)
ORIGIN = {}
EYES = {} # eyeballs turn about their own centres
for name in COLS:
    for o in meshes(name):
        ORIGIN[o.name] = o.matrix_world.translation.copy()
        if is_eye(o): c = o.matrix_world.translation.copy(); EYES['L' if c.x > 0 else 'R'] = c
        if o.data.users > 1: o.data = o.data.copy()
        if o.modifiers and not o.data.shape_keys:
            activate(o); bpy.ops.object.convert(target='MESH')
        mw = o.matrix_world.copy(); o.parent = None; o.matrix_world = Matrix(); o.data.transform(mw, shape_keys=True)
        if mw.determinant() < 0: o.data.flip_normals()

# ---------------------------------------------------------------- armature: every bone points up, so each joint rests unrotated in glTF
BONES = {'hips': (None, (0, 0, .54)), 'spine': ('hips', (0, 0, .66)), 'chest': ('spine', (0, 0, .80)), 'neck': ('chest', (0, .01, NECK_Z)), 'head': ('neck', (0, .02, 1.10)),
         'necklace': ('chest', (0, -.13, .98)), 'sash': ('chest', (.17, .17, .88)), 'sashEnd': ('sash', (.17, .20, .72)), 'fall': ('hips', (0, -.18, .64)), 'fallEnd': ('fall', (0, -.21, .48)),
         }
for s, n in ((1, 'L'), (-1, 'R')):
    BONES.update({'upperLeg' + n: ('hips', mir(HIP, s)), 'lowerLeg' + n: ('upperLeg' + n, mir(KNE, s)), 'foot' + n: ('lowerLeg' + n, mir(ANK, s)),
                  'eye' + n: ('head', (s * .15, -.20, 1.30)), 'earring' + n: ('head', (s * .386, .020, 1.259))})
    for a, (S, E, W) in ARMS.items():
        BONES.update({'upperArm' + a + n: ('chest', mir(S, s)), 'lowerArm' + a + n: ('upperArm' + a + n, mir(E, s)), 'hand' + a + n: ('lowerArm' + a + n, mir(W, s))})
def points(o): return np.array([v.co[:] for v in o.data.vertices])
cloth = [o for o in meshes('FLAG') if not any(k in o.name.lower() for k in ('pole', 'staff'))]
staff = [o for o in meshes('FLAG') if o not in cloth]
Cp = np.concatenate([points(o) for o in cloth]); Sp = np.concatenate([points(o) for o in staff]) if staff else Cp
FLAG_X = (Cp[:, 0].min(), Cp[:, 0].max()); hinge = Cp[Cp[:, 0] < FLAG_X[0] + .02].mean(0); far = Cp[Cp[:, 0] > FLAG_X[1] - .02].mean(0)
gz = ARMS['B'][2].z; near = Sp[np.abs(Sp[:, 2] - gz) < .12]; base = near.mean(0) if len(near) else Sp.mean(0)
fo = next((ORIGIN[o.name] for o in staff if ORIGIN[o.name].length > .3), None)
if fo and (fo - ARMS['B'][2]).length < .2: base = fo
BONES.update({'pole': ('handBL', tuple(base)), 'flag': ('pole', tuple(hinge)), 'flagEnd': ('flag', tuple(hinge * .55 + far * .45))})

# ---------------------------------------------------------------- neck seam
NECK_R = .135 # inside this radius it is neck, outside it is shoulder
def cut(ob, z, keep_above):
    bm = bmesh.new(); bm.from_mesh(ob.data)
    bmesh.ops.bisect_plane(bm, geom=list(bm.verts) + list(bm.edges) + list(bm.faces), plane_co=(0, 0, z), plane_no=(0, 0, 1), dist=1e-5)
    # only the stub of the neck beyond the cut goes, not the shoulders or the chin
    far = [v for v in bm.verts if v.co.xy.length < NECK_R + .012 and abs(v.co.z - z) < .16 and ((v.co.z < z - 1e-4) if keep_above else (z + 1e-4 < v.co.z))]
    bmesh.ops.delete(bm, geom=far, context='VERTS')
    bm.to_mesh(ob.data); bm.free()

def rim(bm, z):
    """longest open edge loop lying on the plane, ordered"""
    es = [e for e in bm.edges if e.is_boundary and all(abs(v.co.z - z) < 1e-3 and v.co.xy.length < NECK_R for v in e.verts)]
    near = {}
    for e in es:
        for v in e.verts: near.setdefault(v, []).append(e)
    best, done = [], set()
    for e in es:
        if e in done: continue
        loop, start, v = [], e.verts[0], e.verts[0]
        while e and e not in done:
            done.add(e); loop.append(v); v = e.other_vert(v); e = next((q for q in near[v] if q not in done), None)
        if v is start and len(loop) > len(best): best = loop
    return best

def skin_at(col, z):
    """the skin object whose surface forms the neck"""
    best, score = None, 0
    for o in meshes(col):
        if not any(m and m.name.startswith('skin') for m in o.data.materials): continue
        n = sum(1 for v in o.data.vertices if abs(v.co.z - z) < .04 and .05 < v.co.xy.length < .13)
        if n > score: best, score = o, n
    return best

def drop_crumbs(ob):
    """stray specks left over from sculpting: islands with almost no surface"""
    bm = bmesh.new(); bm.from_mesh(ob.data); bm.verts.ensure_lookup_table(); seen, bad = set(), []
    for v in bm.verts:
        if v in seen: continue
        st, isl = [v], []; seen.add(v)
        while st:
            a = st.pop(); isl.append(a)
            for e in a.link_edges:
                b = e.other_vert(a)
                if b not in seen: seen.add(b); st.append(b)
        if len(isl) < 60: bad += isl
    if bad: print('RIG crumbs removed from', ob.name, len(bad)); bmesh.ops.delete(bm, geom=bad, context='VERTS'); bm.to_mesh(ob.data); ob.data.update()
    bm.free()

def ring_size(ob, z):
    bm = bmesh.new(); bm.from_mesh(ob.data)
    bmesh.ops.bisect_plane(bm, geom=list(bm.verts) + list(bm.edges) + list(bm.faces), plane_co=(0, 0, z), plane_no=(0, 0, 1), dist=1e-5, clear_inner=True)
    n = len(rim(bm, z)); bm.free(); return n
def clean_ring(ob, z): return ring_size(ob, z) > 11

def join_neck():
    h, b = skin_at('HEAD', NECK_Z), skin_at('BODY', NECK_Z)
    if not h or not b: print('RIG no neck to join', h, b); return
    drop_crumbs(b); top = low = None
    global NECK_R
    for NECK_R in (.135, .150, .165, .180): # widen the search until both necks are one clean ring, clear of jaw and shoulders
        zs = [round(z, 3) for z in np.arange(.985, 1.061, .004)]
        hz, bz = [z for z in zs if clean_ring(h, z)], [z for z in zs if clean_ring(b, z)]
        pairs = [(abs(t - l - .011), -l, t, l) for t in hz for l in bz if t - l > .003]
        if pairs: _, _, top, low = min(pairs); break
    if top is None: print('RIG no clean neck height', hz, bz); return
    print('RIG neck cut at', low, top, 'radius', NECK_R)
    cut(h, top, True); cut(b, low, False)
    bh = bmesh.new(); bh.from_mesh(h.data); ring_h = [v.co.copy() for v in rim(bh, top)]; bh.free()
    bm = bmesh.new(); bm.from_mesh(b.data); ring_b = rim(bm, low)
    if len(ring_h) < 6 or len(ring_b) < 6: print('RIG neck rings not closed', len(ring_h), len(ring_b)); bm.free(); return
    uv = bm.loops.layers.uv.active; src = {v: v.link_loops[0][uv].uv.copy() for v in ring_b} if uv else {}
    mat = ring_b[0].link_faces[0].material_index
    new = [bm.verts.new(p) for p in ring_h]; edges = [bm.edges.new((new[i], new[(i + 1) % len(new)])) for i in range(len(new))]
    rb = set(ring_b); old = [e for e in bm.edges if e.is_boundary and e.verts[0] in rb and e.verts[1] in rb]
    faces = bmesh.ops.bridge_loops(bm, edges=old + edges)['faces']
    for f in faces:
        f.smooth = True; f.material_index = mat
        own = next((l.vert for l in f.loops if l.vert in src), None) or min(src, key=lambda v: (v.co.xy - f.calc_center_median().xy).length)
        for l in f.loops:
            if uv: l[uv].uv = src[own] # one skin tone per facet: never stretched across a texture seam
    ref = ring_b[0].link_faces[0]; bmesh.ops.recalc_face_normals(bm, faces=list(bm.faces) if len(faces) else [])
    bm.to_mesh(b.data); bm.free(); b.data.update(); h.data.update()
    # one shared normal per seam vertex
    nb, nh = [v.normal.copy() for v in b.data.vertices], [v.normal.copy() for v in h.data.vertices]
    key = lambda p: (round(p.x, 5), round(p.y, 5), round(p.z, 5)); at = {key(v.co): v.index for v in h.data.vertices if abs(v.co.z - top) < 1e-3}; n = 0
    for v in b.data.vertices:
        i = at.get(key(v.co))
        if i is not None: m = (nb[v.index] + nh[i]).normalized(); nb[v.index] = m; nh[i] = m; n += 1
    b.data.normals_split_custom_set_from_vertices(nb); h.data.normals_split_custom_set_from_vertices(nh)
    print('RIG neck joined: ring', len(ring_h), 'to', len(ring_b), 'shared vertices', n)

def match_skin():
    """bring the body's painted skin to the tone of the face where they meet"""
    def tone(o, zone):
        im = next((n.image for m in o.data.materials if m for n in m.node_tree.nodes if n.type == 'TEX_IMAGE' and 'color' in n.image.name.lower()), None)
        if not im: return None, None
        w, h = im.size; px = np.empty(w * h * 4, np.float32); im.pixels.foreach_get(px); px = px.reshape(h, w, 4)[..., :3]; uv = o.data.uv_layers.active.data
        got = [px[int(uv[l].uv.y * (h - 1)) % h, int(uv[l].uv.x * (w - 1)) % w] for p in o.data.polygons if zone(p.center) for l in p.loop_indices[:1]]
        return im, np.median(np.array(got), 0) if got else None
    h, b = skin_at('HEAD', NECK_Z + .03), skin_at('BODY', NECK_Z)
    if not h or not b: return
    hi, ht = tone(h, lambda c: c.z < 1.16 and c.y < .1); bi, bt = tone(b, lambda c: .78 < c.z < .97 and abs(c.x) < .30)
    if ht is None or bt is None: return
    lin = lambda c: np.asarray(c, float) ** 2.2
    k = np.clip(lin(ht) / np.maximum(lin(bt), 1e-3), .75, 1.35); w, hgt = bi.size; px = np.empty(w * hgt * 4, np.float32); bi.pixels.foreach_get(px)
    px = px.reshape(-1, 4); px[:, :3] = np.clip(px[:, :3] * (k ** (1 / 2.2)).astype(np.float32), 0, 1); bi.pixels.foreach_set(px.ravel()); bi.update(); bi.pack()
    print('RIG skin tone: face', np.round(ht, 3), 'body', np.round(bt, 3), 'gain', np.round(k, 3))

join_neck()
if not FAKE: match_skin()

# ---------------------------------------------------------------- weights
U2 = (WRI - ELB).normalized()
CH = {a: [np.array(p) for p in c] for a, c in ARMS.items()}
def seg(q, a, b):
    t = np.clip((q - a) @ (b - a) / ((b - a) @ (b - a)), 0, 1); return np.linalg.norm(q - a - t[:, None] * (b - a), axis=1)

def base_weights(P, only='', whole=False, hem=(.42, .57)):
    """body position -> weight per bone"""
    W = {}
    def put(n, w): W[n] = W.get(n, 0) + w
    x, y, z = P.T; ax = np.abs(x); q = np.stack([ax, y, z], 1); left = x > 0
    line = np.interp(z, [.5, .7, .87, 1.03], [.33, .30, .235, .195]); soft = np.interp(z, [.80, .88], [.008, .045])
    arm = np.ones(len(P)) if whole else smooth(-soft, soft, ax - line)
    K = np.tile([float(a == only) for a in CH], (len(q), 1))
    for j, (a, (S, E, Wr)) in enumerate(CH.items()):
        u1 = (E - S) / np.linalg.norm(E - S); u2 = (Wr - E) / np.linalg.norm(Wr - E); bi = u1 + u2; bi /= np.linalg.norm(bi)
        lower = smooth(-.042, .042, (q - E) @ bi); hand = smooth(-.018, .022, (q - Wr) @ u2) * (lower > .5)
        for n, m in (('L', left), ('R', ~left)):
            k = arm * K[:, j] * m; put('upperArm' + a + n, k * (1 - lower)); put('lowerArm' + a + n, k * lower * (1 - hand)); put('hand' + a + n, k * lower * hand)
    t = 1 - arm; leg = 1 - smooth(*hem, z); shin = 1 - smooth(.25, .35, z); foot = 1 - smooth(.075, .125, z); sl = smooth(-.035, .035, x)
    for n, m in (('L', sl), ('R', 1 - sl)):
        put('upperLeg' + n, t * leg * m * (1 - shin)); put('lowerLeg' + n, t * leg * m * shin * (1 - foot)); put('foot' + n, t * leg * m * foot)
    u = t * (1 - leg); a, b, c, d = smooth(.58, .72, z), smooth(.74, .88, z), smooth(.985, 1.055, z), smooth(1.055, 1.125, z)
    put('hips', u * (1 - a)); put('spine', u * a * (1 - b)); put('chest', u * b * (1 - c)); put('neck', u * c * (1 - d)); put('head', u * c * d)
    return W

def islands(me):
    n = len(me.vertices); e = np.empty(len(me.edges) * 2, np.int64); me.edges.foreach_get('vertices', e); e = e.reshape(-1, 2); lab = np.arange(n)
    while True:
        m = np.minimum(lab[e[:, 0]], lab[e[:, 1]]); new = lab.copy(); np.minimum.at(new, e[:, 0], m); np.minimum.at(new, e[:, 1], m); new = new[new]
        if (new == lab).all(): return lab
        lab = new

RIGID = ('gold', 'ruby', 'eye', 'lash', 'hair', 'extra')
def weights(ob, col):
    me = ob.data; P = np.empty(len(me.vertices) * 3); me.vertices.foreach_get('co', P); P = P.reshape(-1, 3); nm = ob.name.lower(); has = lambda *k: any(s in nm for s in k)
    x, y, z = P.T; one = np.ones(len(P)); Q = P.copy()
    lab = islands(me)
    if (me.materials and me.materials[0] and me.materials[0].name.split('.')[0] in RIGID) or has('ring', 'gem', 'bead', 'bell', 'nail'):
        for l in np.unique(lab): # small hard pieces move as one
            m = lab == l; ext = np.ptp(P[m], 0)
            if ext.max() < .17: Q[m] = (P[m].min(0) + P[m].max(0)) / 2
    if col == 'HEAD':
        if has('earring', 'jhumka', 'eardrop'):
            return {'earringL': (x > 0) * one, 'earringR': (x <= 0) * one}
        if is_eye(ob): return {'eyeL': (x > 0) * one, 'eyeR': (x <= 0) * one}
        if ob is NECK_HEAD: d = smooth(1.055, 1.125, z); c = smooth(.985, 1.055, z); return {'chest': 1 - c, 'neck': c * (1 - d), 'head': c * d}
        return {'head': one}
    if col == 'FLAG':
        if ob not in cloth: return {'pole': one}
        k = smooth(.1, .95, (x - FLAG_X[0]) / (FLAG_X[1] - FLAG_X[0])); return {'flag': 1 - k, 'flagEnd': k}
    extra = next((k for t, k in (('_mid', 'M'), ('_back', 'B')) if t in nm), '') # the four that unfold when he blesses
    W = base_weights(Q, extra, bool(extra), (.47, .61) if has('dhoti', 'drape') else (.42, .57))
    if nm.startswith('skin') and not extra: # let the weights flow over the surface so the three shoulders share the shoulder blade evenly
        n = len(P); e = np.empty(len(me.edges) * 2, np.int64); me.edges.foreach_get('vertices', e); e = e.reshape(-1, 2); deg = np.bincount(e.ravel(), minlength=n).clip(1)
        names = list(W); M = np.stack([np.broadcast_to(W[k], n) for k in names], 1).astype(float)
        zone = (smooth(.10, .16, np.abs(x)) * (1 - smooth(.33, .40, np.abs(x))) * smooth(.76, .84, z))[:, None]
        for _ in range(30):
            S = np.stack([np.bincount(e[:, 0], M[e[:, 1], j], n) + np.bincount(e[:, 1], M[e[:, 0], j], n) for j in range(M.shape[1])], 1) / deg[:, None]
            M += (S - M) * .6 * zone
        W = {k: M[:, j] for j, k in enumerate(names)}
    def over(bone, k):
        for n in W: W[n] = W[n] * (1 - k)
        W[bone] = W.get(bone, 0) + k
    if has('necklace', 'pendant', 'mala', 'chain', 'collar'):
        W = {'chest': one.copy()}; over('necklace', 1 - smooth(.80, .95, Q[:, 2]))
    if has('sash', 'angavastram', 'shawl'):
        for n in list(W):
            if 'Arm' in n or 'hand' in n: a = W.pop(n); W['chest'] = W.get('chest', 0) + a
        back = smooth(.08, .14, y); over('sash', back * (1 - smooth(.78, .92, z))); over('sashEnd', back * (1 - smooth(.60, .76, z)))
    if has('fall', 'panel', 'centre', 'center'):
        W = {'hips': one.copy()}; over('fall', 1 - smooth(.55, .66, z)); over('fallEnd', 1 - smooth(.36, .54, z))
    if has('belt', 'waist', 'swag', 'drape', 'hipband'):
        for n in list(W):
            if 'Arm' in n or 'hand' in n: a = W.pop(n); W['hips'] = W.get('hips', 0) + a
    if has('drape', 'swag'): # behind him the drape stays with the seat
        k = .55 * smooth(.02, .14, y)
        for n in W: W[n] = W[n] * (1 - k)
        W['hips'] = W['hips'] + k
    return W

NECK_HEAD = skin_at('HEAD', NECK_Z + .02)

for n, c in EYES.items():
    if c.length > .5: BONES['eye' + n] = ('head', tuple(c))
arm_data = bpy.data.armatures.new('rig'); rig = bpy.data.objects.new('rig', arm_data); scene.collection.objects.link(rig)
activate(rig); bpy.ops.object.mode_set(mode='EDIT')
for n, (p, h) in BONES.items():
    b = arm_data.edit_bones.new(n); b.head = h; b.tail = Vector(h) + Vector((0, 0, .05)); b.align_roll((0, -1, 0)); b.use_connect = False
    if p: b.parent = arm_data.edit_bones[p]
bpy.ops.object.mode_set(mode='OBJECT')

# plain materials with the same name become one; textured ones stay as sculpted
def textured(m): return m.use_nodes and any(n.type == 'TEX_IMAGE' for n in m.node_tree.nodes)
canon = {}
for m in sorted(bpy.data.materials, key=lambda m: m.name):
    if not textured(m): canon.setdefault(m.name.split('.')[0], m)
LIGHTER = {'hair': .64, 'arm_mid_L': .75, 'arm_mid_R': .75, 'arm_back_L': .75, 'arm_back_R': .75, 'belt': .72, 'waistband': .5, 'flag_pennant': .8, 'bow': .7, 'shield': .8, 'mace': .85, 'anklet_L': .75, 'anklet_R': .75, 'sacred_thread': .45, 'dhoti': .68, 'necklace_1': .85, 'necklace_2': .85, 'tassel_L': .7, 'tassel_R': .7, 'earring_L': .8, 'earring_R': .8, 'vel': .8}
for col in COLS:
    for o in meshes(col):
        if o.name in LIGHTER and not o.data.shape_keys:
            activate(o); m = o.modifiers.new('lighter', 'DECIMATE'); m.ratio = LIGHTER[o.name]; bpy.ops.object.modifier_apply(modifier=m.name)
# Leg bones relative to the hips in the two seated poses (axes, then position; y up), read back from the running figure
SEATED = {'lap': {'upperLegL': [0.686, 0.1498, -0.712, -0.6949, -0.1553, -0.7022, -0.2157, 0.9765, -0.0024, 0.11, -0.02, 0], 'lowerLegL': [0.595, 0.1766, -0.7841, -0.5218, 0.8269, -0.2096, 0.6114, 0.5338, 0.5841, 0.2766, 0.0172, 0.1402], 'upperLegR': [0.686, -0.1498, 0.712, 0.6949, -0.1553, -0.7022, 0.2157, 0.9765, -0.0024, -0.11, -0.02, 0], 'lowerLegR': [0.595, -0.1766, 0.7841, 0.5218, 0.8269, -0.2096, -0.6114, 0.5338, 0.5841, -0.2766, 0.0172, 0.1402]},
          'cross': {'upperLegL': [0.5187, -0.8141, -0.261, -0.4973, -0.0389, -0.8667, 0.6955, 0.5794, -0.425, 0.11, -0.02, 0], 'lowerLegL': [0.5119, -0.7861, -0.3465, 0.7959, 0.5857, -0.1529, 0.3231, -0.1975, 0.9255, 0.2298, -0.0277, 0.1855], 'upperLegR': [0.5487, 0.7536, 0.3619, 0.5261, 0.0252, -0.8501, -0.6497, 0.6568, -0.3826, -0.11, -0.02, 0], 'lowerLegR': [0.5401, 0.7201, 0.4356, -0.8125, 0.5811, 0.0467, -0.2195, -0.3792, 0.8989, -0.2367, -0.0406, 0.1798]}}
def lay_over_lap(drape, dhoti):
    """shape keys that spread the waist drape over the raised thighs instead of losing it in the crease of the hip"""
    from mathutils.bvhtree import BVHTree
    up = lambda P: np.stack([P[:, 0], P[:, 2], -P[:, 1]], 1)
    def skinning(o, pose):
        n = len(o.data.vertices); M = np.zeros((n, 3, 4)); g = {v.index: v.name for v in o.vertex_groups}; S = {}
        for b in g.values():
            rest = np.array([BONES[b][1][0], BONES[b][1][2], -BONES[b][1][1]], float); hip = np.array([0, BONES['hips'][1][2], 0], float)
            if b in pose: a = np.array(pose[b]); R = a[:9].reshape(3, 3).T; S[b] = np.hstack([R, (a[9:] + hip - R @ rest)[:, None]])
            else: S[b] = np.hstack([np.eye(3), np.zeros((3, 1))])
        for v in o.data.vertices:
            for e in v.groups: M[v.index] += e.weight * S[g[e.group]]
        return M
    P0, D0 = up(points(drape)), up(points(dhoti)); polys = [tuple(p.vertices) for p in dhoti.data.polygons]
    rest_tree = BVHTree.FromPolygons([tuple(p) for p in D0], polys); away = np.array([rest_tree.find_nearest(Vector(p))[3] or 0 for p in P0]).clip(.004, .026)
    az = np.arctan2(P0[:, 0], P0[:, 2]); top = np.abs(P0[:, 1] - .640) < .012; order = np.argsort(az[top]); r0 = np.interp(az, az[top][order], np.hypot(P0[top, 0], P0[top, 2])[order], period=math.tau)
    e = np.empty(len(drape.data.edges) * 2, np.int64); drape.data.edges.foreach_get('vertices', e); e = e.reshape(-1, 2); deg = np.bincount(e.ravel(), minlength=len(P0)).clip(1)
    drape.shape_key_add(name='Basis', from_mix=False)
    for key, pose in SEATED.items():
        M = skinning(dhoti, pose); tree = BVHTree.FromPolygons([tuple(p) for p in np.einsum('nij,nj->ni', M, np.c_[D0, np.ones(len(D0))])], polys)
        def ground(x, z):
            hit = tree.ray_cast(Vector((x, .80, z)), Vector((0, -1, 0)))[0]; return min(hit.y, .652 if key == 'lap' else .74) if hit else None
        T = P0.copy(); front = smooth(-.10, .00, P0[:, 2])
        for i, p in enumerate(P0):
            s = .640 - p[1]
            if s <= 0 or front[i] == 0: continue
            dx, dz = math.sin(az[i]), math.cos(az[i]); rr = r0[i] - .012; h = .640; run = 0
            while run < s:
                step = min(.006, s - run + 1e-4); g = ground(dx * (rr + step), dz * (rr + step)); g = h - step * 2.5 if g is None else max(g, h - step * 2.5)
                run += math.hypot(step, min(0, g - h) if g < h else (min(g - h, step * 5) * .5 if key == 'cross' else 0)); rr += step; h = min(g, h + step * (.5 if key == 'lap' else 5))
            T[i] = np.array([dx * rr, h + away[i], dz * rr]) * front[i] + p * (1 - front[i])
        if key == 'cross': T[:, 1] += .012 * front * smooth(0, .05, .640 - P0[:, 1])
        d = T - P0
        for _ in range(10): d += (np.stack([np.bincount(e[:, 0], d[e[:, 1], j], len(d)) + np.bincount(e[:, 1], d[e[:, 0], j], len(d)) for j in range(3)], 1) / deg[:, None] - d) * .5
        T = P0 + d
        for again in range(3): # lift whatever the cloth still sinks into, then ease the folds
            L = np.zeros(len(P0))
            for i in np.nonzero(front > .3)[0]:
                g = ground(T[i, 0], T[i, 2])
                if g is not None and P0[i, 1] < .625: L[i] = max(0, g + away[i] * .9 - T[i, 1])
            if again < 2:
                for _ in range(6): L = np.maximum(L, (np.bincount(e[:, 0], L[e[:, 1]], len(L)) + np.bincount(e[:, 1], L[e[:, 0]], len(L))) / deg * .97)
            T[:, 1] += L
        W = skinning(drape, pose); K = np.array([np.linalg.solve(w[:, :3], t - w[:, 3]) if abs(np.linalg.det(w[:, :3])) > .02 else p for w, t, p in zip(W, T, P0)])
        far = np.linalg.norm(K - P0, axis=1) > .6; K[far] = P0[far]; print('RIG', key, 'drape points beyond reach', int(far.sum()))
        sk = drape.shape_key_add(name=key, from_mix=False); sk.data.foreach_set('co', np.stack([K[:, 0], -K[:, 2], K[:, 1]], 1).astype(np.float32).ravel())

soft_parts, keyed, hidden = [], [], {}
for col in ('HEAD', 'BODY', 'FLAG'):
    for o in meshes(col):
        for sl in o.material_slots:
            if sl.material and not textured(sl.material): sl.material = canon[sl.material.name.split('.')[0]]
        W = weights(o, col); names = list(W); M = np.stack([np.broadcast_to(W[n], len(o.data.vertices)) for n in names], 1).copy()
        if M.shape[1] > 4: drop = np.argsort(M, 1)[:, :-4]; np.put_along_axis(M, drop, 0, 1)
        M[M < .004] = 0; M /= np.maximum(M.sum(1, keepdims=True), 1e-9); o.vertex_groups.clear()
        for j, n in enumerate(names):
            g = None
            for i in np.nonzero(M[:, j])[0]:
                g = g or o.vertex_groups.new(name=n); g.add([int(i)], float(M[i, j]), 'REPLACE')
        if o.data.uv_layers: o.data.uv_layers.active.name = 'UVMap'
        else: o.data.uv_layers.new(name='UVMap'); print('RIG no UVs on', o.name)
        part = next((k for t, k in (('_mid', 'arm_mid_'), ('_back', 'arm_back_')) if t in o.name), None) if col == 'BODY' else None
        tag = 'flag_item' if col == 'FLAG' else part and part + ('L' if points(o)[:, 0].mean() > 0 else 'R')
        (hidden.setdefault(tag, []) if tag else keyed if o.data.shape_keys else soft_parts).append(o)

dr, dh = bpy.data.objects.get('waist_drape'), bpy.data.objects.get('dhoti')
if dr and dh and not FAKE: lay_over_lap(dr, dh); soft_parts.remove(dr); keyed.append(dr)

def fuse(obs, name):
    if not obs: return None
    activate(obs[0], *obs[1:])
    if len(obs) > 1: bpy.ops.object.join()
    o = bpy.context.view_layer.objects.active; o.name = o.data.name = name; return o
body = fuse(soft_parts, 'figure')
vel = fuse(meshes('VEL'), 'vel')
hidden = [fuse(v, k) for k, v in hidden.items()]
items, held = [], {}
for col, (name, holder) in ITEMS.items():
    held[name] = next((ORIGIN[o.name] for o in meshes(col) if ORIGIN.get(o.name, Vector()).length > .3), None) or mir(ARMS[holder[4:-1]][2], 1 if holder[-1] == 'L' else -1)
    o = fuse(meshes(col), name)
    if not o: continue
    a, n = holder[4:-1], holder[-1]; w = mir(ARMS[a][2], 1 if n == 'L' else -1); c = held.get(name)
    o.data.transform(Matrix.Translation(-c)); o.location = c - w; items.append(o) # placed relative to the hand joint that carries it
for i, o in enumerate(keyed): o.name = o.data.name = 'face_' + str(i)
for o in [body, *hidden, *keyed]:
    if o: o.parent = rig; o.modifiers.new('rig', 'ARMATURE').object = rig

# ---------------------------------------------------------------- the vel hangs from its own node, origin at the butt, straight up
VP = np.array([v.co[:] for v in vel.data.vertices]); lo, hi = VP[VP[:, 2] < VP[:, 2].min() + .03].mean(0), VP[VP[:, 2] > VP[:, 2].max() - .03].mean(0)
ge = (bpy.data.objects.get('grip_front_R') or bpy.data.objects.get('grip_R')); axis = ge.matrix_world.to_3x3().col[2].normalized() if ge else Vector(hi - lo).normalized(); butt = Vector(lo); butt.z = VP[:, 2].min(); tilt = axis.rotation_difference(Vector((0, 0, 1)))
vel.data.transform(tilt.to_matrix().to_4x4() @ Matrix.Translation(-butt)); vel.location = (0, 0, 0)
palm = mir(WRI + U2 * .075, -1); grip = butt + axis * (palm - butt).dot(axis)
y_up = lambda v: [round(v[0], 5), round(v[2], 5), round(-v[1], 5)]
height = max((tilt @ (Vector(p) - butt)).z for p in VP)
info = {'velLength': round(height, 4), 'velAxis': y_up(axis), 'grip': y_up(grip), 'gripAt': round((grip - butt).length, 4), 'palmGap': round((grip - palm).length, 4)}

# ---------------------------------------------------------------- export
SIZE = {'skin_color': 2048, 'eye_color': 1024, 'gold_normal': 1536, 'silk_blue_normal': 1536} # everything else 1024 at most
for im in bpy.data.images:
    w, h = im.size; top = SIZE.get(im.name.split('.')[0], 1024)
    if max(w, h) > top: im.scale(round(w * top / max(w, h)), round(h * top / max(w, h))); im.update(); im.pack()
pe = bpy.data.objects.get('palm_L') # the open left palm: centre, and the way it faces
info['palm'] = y_up(pe.matrix_world.translation if pe else mir(WRI + U2 * .075, 1)); info['palmN'] = y_up(pe.matrix_world.to_3x3().col[2].normalized() if pe else Vector((-.67, 0, -.73)))
pr = bpy.data.objects.get('palm_R') # finger direction and palm of both open hands
info['fingerL'] = y_up(-pe.matrix_world.to_3x3().col[1].normalized() if pe else U2)
info['open_R'] = [y_up(pr.matrix_world.translation), y_up(pr.matrix_world.to_3x3().col[1].normalized()), y_up(pr.matrix_world.to_3x3().col[2].normalized())] if pr else [y_up(mir(WRI + U2 * .075, -1)), y_up(mir(U2, -1)), y_up(Vector((.67, 0, -.73)))]
tris = 0
for o in [body, vel, *items, *hidden, *keyed]:
    o.data.calc_loop_triangles(); tris += len(o.data.loop_triangles)
    wide = [v.co[:] for v in o.data.vertices if abs(v.co.x) > .85 and o is not vel and o not in items]
    if wide: print('RIG far out', o.name, len(wide), [round(c, 2) for c in wide[0]])
info['holders'] = {n: h for n, h in ITEMS.values()}; info['arms'] = {a: [y_up(p) for p in c] for a, c in ARMS.items()}
info['triangles'] = tris; info['materials'] = sorted({m.name for o in [body, vel, *items, *hidden, *keyed] for m in o.data.materials if m})
info['keys'] = sorted({k.name for o in keyed for k in o.data.shape_keys.key_blocks[1:]})
glb = os.path.join(BUILD, 'mannequin.glb' if FAKE else 'murugan.glb')
bpy.ops.object.select_all(action='DESELECT')
for o in [rig, body, vel, *items, *hidden, *keyed]: o.hide_set(False); o.select_set(True)
bpy.ops.export_scene.gltf(filepath=glb, export_format='GLB', use_selection=True, export_yup=True, export_animations=False, export_image_format='WEBP', export_image_quality=92, export_skins=True, export_morph=True,
                          export_morph_normal=True, export_influence_nb=4, export_rest_position_armature=True, export_apply=False)
data = open(glb, 'rb').read(); info['bytes'] = len(data)
with open(OUT_JS, 'w', newline='\n') as f:
    f.write('// Generated by art/blender/rig.py: the rigged figure (binary glTF, base64) and its measurements.\n')
    f.write('export const info = ' + json.dumps(info) + ';\nexport default \'' + base64.b64encode(data).decode() + '\';\n')
print('RIG', json.dumps(info))
