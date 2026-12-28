// Activity props: small animated visits that keep the companion lively while the user works.
// createProps(scene) -> { start(kind, ctx), stop(), active, focus, update(dt, state) }
//
// Every activity is a timeline: `events` fire when the clock passes them and `frame` poses
// everything from the clock, so a slow frame never loses a beat. `k` (1 -> 0) is the overall
// presence: it multiplies every scale and opacity, which is how stop() fades out.
import * as THREE from 'three';
import { mergeGeometries, mergeVertices } from 'three/addons/utils/BufferGeometryUtils.js';

const { PI, sin, cos, min, max, abs, floor, exp, sqrt } = Math;
const TAU = PI * 2, STOP_TIME = 0.4;

// ---------- easing ----------
const clamp01 = x => x < 0 ? 0 : x > 1 ? 1 : x;
const lerp = (a, b, s) => a + (b - a) * s;
const ramp = (t, a, b) => { const x = clamp01((t - a) / (b - a)); return x * x * x * (x * (x * 6 - 15) + 10); };
const window4 = (t, a, b, c, d) => ramp(t, a, b) * (1 - ramp(t, c, d));
const bump = (t, a, b) => t <= a || t >= b ? 0 : sin(PI * (t - a) / (b - a)) ** 2;
const popIn = (t, a, b) => { const x = clamp01((t - a) / (b - a)) - 1; return 1 + 2.4 * x * x * x + 1.4 * x * x; };
const seeded = s => () => (s = (s * 16807) % 2147483647) / 2147483647;

// ---------- modelling helpers (build time only) ----------
const C = h => new THREE.Color(h);
const mix = (a, b, s) => a.clone().lerp(b, clamp01(s));

function paint(geo, color) {
  const p = geo.attributes.position, a = new Float32Array(p.count * 3), v = new THREE.Vector3();
  for (let i = 0; i < p.count; i++) (color.isColor ? color : color(v.fromBufferAttribute(p, i))).toArray(a, i * 3);
  return geo.setAttribute('color', new THREE.BufferAttribute(a, 3));
}
function sculpt(geo, fn) {
  const p = geo.attributes.position, v = new THREE.Vector3();
  for (let i = 0; i < p.count; i++) { fn(v.fromBufferAttribute(p, i)); p.setXYZ(i, v.x, v.y, v.z); }
  geo.computeVertexNormals();
  return geo;
}
const place = (geo, x, y, z, rx = 0, ry = 0, rz = 0) => geo.applyMatrix4(new THREE.Matrix4().compose(
  new THREE.Vector3(x, y, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, rz)), new THREE.Vector3(1, 1, 1)));
const ball = (rx, ry, rz, color, w = 16, h = 12) => paint(new THREE.SphereGeometry(1, w, h).scale(rx, ry, rz), color);
const merge = list => mergeGeometries(list);

// Tapered tube through points. radius(u) in world units, flat squeezes it across x.
function taper(points, radius, color, { seg = 20, radial = 8, flat = 1 } = {}) {
  const curve = new THREE.CatmullRomCurve3(points.map(p => new THREE.Vector3(...p)));
  const geo = new THREE.TubeGeometry(curve, seg, 1, radial), p = geo.attributes.position, c = new THREE.Vector3(), v = new THREE.Vector3();
  const col = new Float32Array(p.count * 3);
  for (let i = 0; i <= seg; i++) {
    const u = i / seg, r = max(radius(u), 0.0004); curve.getPointAt(u, c);
    const q = color.isColor ? color : color(u);
    for (let j = 0; j <= radial; j++) {
      const n = i * (radial + 1) + j;
      v.fromBufferAttribute(p, n).sub(c).multiplyScalar(r); v.x *= flat; v.add(c);
      p.setXYZ(n, v.x, v.y, v.z); q.toArray(col, n * 3);
    }
  }
  geo.computeVertexNormals();
  return geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
}
// Feather hanging along -Y from its root, facing +Z.
const feather = (len, width, a, b, thick = 0.25) => {
  const g = sculpt(new THREE.SphereGeometry(1, 9, 8), v => {
    const u = (1 - v.y) / 2, w = width * (0.75 + 0.5 * u) * (1 - 0.35 * u * u);
    v.set(v.x * w, -u * len, v.z * w * thick);
  });
  return paint(g, v => mix(a, b, -v.y / len));
};
const canvasTexture = (w, h, draw) => {
  const c = document.createElement('canvas'); c.width = w; c.height = h; draw(c.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4; return t;
};

// Soft contact shadow, shared by everything that touches the ground.
let shadowMat, shadowGeo;
function makeShadow() {
  shadowGeo ||= new THREE.PlaneGeometry(2, 2).rotateX(-PI / 2);
  shadowMat ||= new THREE.MeshBasicMaterial({
    transparent: true, depthWrite: false, toneMapped: false, color: 0x1a1420,
    map: canvasTexture(64, 64, g => {
      const r = g.createRadialGradient(32, 32, 0, 32, 32, 32);
      r.addColorStop(0, 'rgba(255,255,255,.42)'); r.addColorStop(0.5, 'rgba(255,255,255,.2)'); r.addColorStop(1, 'rgba(255,255,255,0)');
      g.fillStyle = r; g.fillRect(0, 0, 64, 64);
    }),
  });
  const m = new THREE.Mesh(shadowGeo, shadowMat); m.renderOrder = -1; return m;
}

// ---------- per-frame scratch ----------
const V1 = new THREE.Vector3(), V2 = new THREE.Vector3(), V3 = new THREE.Vector3();
const Q1 = new THREE.Quaternion(), Q2 = new THREE.Quaternion(), E1 = new THREE.Euler();
const M1 = new THREE.Matrix4(), S1 = new THREE.Vector3();
const X = new THREE.Vector3(1, 0, 0), Z = new THREE.Vector3(0, 0, 1);
const anchorPos = (obj, out, x, y, z) => obj ? obj.getWorldPosition(out) : out.set(x, y, z);
const setInst = (mesh, i, pos, rx, ry, rz, sx, order = 'XYZ') =>
  mesh.setMatrixAt(i, M1.compose(pos, Q1.setFromEuler(E1.set(rx, ry, rz, order)), S1.set(sx, sx, sx)));
function instanced(geo, mat, n) {
  const m = new THREE.InstancedMesh(geo, mat, n);
  m.frustumCulled = false; m.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  M1.makeScale(0, 0, 0); for (let i = 0; i < n; i++) m.setMatrixAt(i, M1);
  return m;
}
const solid = (o = {}) => new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.55, metalness: 0, ...o });

// Height of a dropped, bouncing object `t` seconds after release from height h.
function bounceY(t, h, g, e) {
  if (t <= 0) return h;
  const t0 = sqrt(2 * h / g);
  if (t < t0) return h - g * t * t / 2;
  t -= t0; let v = g * t0 * e;
  for (let i = 0; i < 4; i++) { const d = 2 * v / g; if (t < d) return v * t - g * t * t / 2; t -= d; v *= e; }
  return 0;
}

// ============================================================ mango
const MANGO_R = 0.125; // half thickness, for rolling

function mangoGeometry(bites) {
  const gold = C('#f58700'), blush = C('#d42c04'), lime = C('#a39a0e'), flesh = C('#ffd23a'), rind = C('#ffa400');
  const body = sculpt(new THREE.SphereGeometry(1, 72, 54), v => {
    const y = v.y, r = 1 + 0.1 * y - 0.05 * y * y; // fuller at the shoulder
    v.set(v.x * MANGO_R * r + 0.03 * (0.4 - y * y) + (y < -0.4 ? 0.035 * (y + 0.4) : 0), y * 0.168, v.z * MANGO_R * 0.92 * r);
  });
  // Each bite scoops the surface onto the inside of a sphere.
  const p = body.attributes.position, wet = new Float32Array(p.count), v = new THREE.Vector3(), d = new THREE.Vector3();
  for (const [x, y, z, r] of bites) for (let i = 0; i < p.count; i++) {
    v.fromBufferAttribute(p, i); d.set(v.x - x, v.y - y, v.z - z);
    const l = d.length(); if (l >= r) continue;
    v.addScaledVector(d, r / max(l, 1e-4) - 1); p.setXYZ(i, v.x, v.y, v.z);
    wet[i] = max(wet[i], clamp01((r - l) / r * 9));
  }
  body.computeVertexNormals();
  let i = 0;
  paint(body, q => {
    const k = wet[i++], side = clamp01(q.x / MANGO_R * 0.7 + q.y / 0.168 * 0.45 + 0.1);
    const skin = mix(mix(gold, blush, side * 0.85), lime, clamp01((-q.x / MANGO_R - 0.45) * 0.7));
    return k > 0 ? mix(rind, flesh, k) : skin;
  });
  const leafA = C('#1d6420'), leafB = C('#4f9c22');
  const leaf = (len, ry, rz) => place(feather(len, 0.034, leafA, leafB, 0.16), 0.012, 0.185, 0, 0, ry, rz);
  return merge([body, taper([[0.012, 0.15, 0], [0.014, 0.185, 0], [0.026, 0.215, 0.004]], u => 0.012 - 0.004 * u, C('#6b4423'), { seg: 6, radial: 7 }),
    leaf(0.17, 0.35, 1.95), leaf(0.13, -0.5, -1.8)]);
}

function buildMango(root) {
  const mat = new THREE.MeshPhysicalMaterial({ vertexColors: true, roughness: 0.42, clearcoat: 0.6, clearcoatRoughness: 0.15, envMapIntensity: 0.7, side: THREE.DoubleSide });
  const biteList = [[-0.13, 0.11, 0.05, 0.085], [-0.03, 0.135, 0.13, 0.085], [-0.14, 0.0, 0.08, 0.085]];
  const stages = [0, 1, 2, 3].map(n => mangoGeometry(biteList.slice(0, n)));
  const fruit = [0, 1, 2].map(() => { const m = new THREE.Mesh(stages[0], mat); root.add(m); return m; });
  const shade = [0, 1].map(() => { const m = makeShadow(); root.add(m); return m; });
  const leafMat = solid({ side: THREE.DoubleSide, roughness: 0.5 });
  const leafGeo = sculpt(new THREE.PlaneGeometry(1, 1, 4, 10), v => {
    const u = v.y + 0.5, w = 0.07 * sin(PI * min(1, u * 0.94 + 0.03)) ** 0.9;
    const x = v.x * 2; v.set(x * w, v.y * 0.3, abs(x) * 0.016 - 0.07 * (u - 0.5) ** 2);
  });
  paint(leafGeo, v => mix(C('#ffffff'), C('#b9c98a'), 1 - abs(v.x) * 30));
  const leaves = instanced(leafGeo, leafMat, 11), crumbs = instanced(ball(0.017, 0.017, 0.017, C('#ffa812'), 8, 6), mat, 18);
  root.add(leaves, crumbs);
  const rnd = seeded(77), tint = ['#2f8420', '#5aa31f', '#d99a12', '#226b22'].map(C);
  const L = [...Array(11)].map((_, i) => {
    leaves.setColorAt(i, tint[i % 4]);
    return { x: lerp(-1.5, 1.5, (i + rnd() * 0.8) / 11), z: lerp(-0.2, 1.1, rnd()), t: 0.05 + rnd() * 1.7, v: 0.85 + rnd() * 0.35, a: rnd() * TAU, w: 1.7 + rnd() };
  });
  const K = [...Array(18)].map((_, i) => ({ a: rnd() * TAU, u: 0.5 + rnd() * 0.7, s: 0.6 + rnd() * 0.7, b: floor(i / 6) }));
  // Two that get away: release time, landing spot, travel direction and distance.
  const roll = [{ t: 0.3, x: -0.95, z: 0.75, dir: -1, d: 0.85, h: 3.45 }, { t: 0.85, x: 0.95, z: 0.95, dir: 1, d: 0.75, h: 3.45 }];
  const G = 7.5, SLANT = 0.45, BITES = [3.9, 4.35, 4.8];
  const drop = 1.7, caught = 2.45, toMouth = 3.3;
  const hand = new THREE.Vector3(), mouth = new THREE.Vector3();

  return {
    dur: 6.9, events: [[1.95, 'catch'], [caught, 'caught'], [5.1, 'eaten']],
    frame(t, dt, k, ctx, target) {
      for (let i = 0; i < 2; i++) {
        const r = roll[i], m = fruit[i], T = t - r.t, fall = sqrt(2 * r.h / G), go = max(0, T - fall);
        const s = go / 2.6, dist = r.d * 1.25 * s * (1 - 0.2 * s), y = bounceY(T, r.h, G, 0.42);
        const size = k * popIn(t, r.t - 0.28, r.t + 0.05) * (1 - ramp(go, 1.9, 2.6));
        const lay = ramp(go, 0, 0.55), rad = lerp(0.168, MANGO_R, lay);
        const sq = go > 0 ? 0.2 * exp(-go * 11) * cos(go * 26) : -0.05 * clamp01(T);
        m.visible = size > 0.002;
        m.position.set(r.x + r.dir * dist * cos(SLANT), y + rad * size * (1 - sq), r.z + dist * sin(SLANT) * 0.6);
        // tip over onto its side, then roll about its long axis
        Q1.setFromAxisAngle(Z, -r.dir * dist / MANGO_R);
        Q2.setFromAxisAngle(X, lay * PI / 2);
        m.quaternion.setFromEuler(E1.set(0, -r.dir * SLANT * lay, (1 - lay) * 0.35 * sin(T * 3), 'XYZ')).multiply(Q1).multiply(Q2);
        const flat = 1 - lay; // squash only while still upright
        m.scale.set(size * (1 + sq * 0.5 * flat), size * (1 - sq * flat), size * (1 + sq * 0.5 * flat));
        const sh = shade[i], near = clamp01(1 - y / 1.4) * size;
        sh.visible = near > 0.01; sh.scale.set(0.24 * near, 1, 0.17 * near); sh.position.set(m.position.x, 0.004, m.position.z);
      }

      // The caught one: homes on the palm wherever the arm takes it.
      const m = fruit[2], bite = (t > BITES[0]) + (t > BITES[1]) + (t > BITES[2]);
      anchorPos(ctx.handL, hand, -0.6, 2.1, 0.4); hand.y += 0.12; hand.z += 0.03;
      if (ctx.mouth) mouth.copy(ctx.mouth); else mouth.set(0, 1.75, 0.35);
      mouth.y -= 0.05; mouth.z += 0.13;
      const s = clamp01((t - drop) / (caught - drop)), lift = ramp(t, toMouth, toMouth + 0.5) * (1 - 0.1 * ramp(t, 4.1, 4.7));
      V1.set(hand.x - 0.08, max(3.32, hand.y + 0.7), hand.z);
      m.position.set(lerp(V1.x, hand.x, s), lerp(V1.y, hand.y, s * s), lerp(V1.z, hand.z, s));
      const settle = t > caught ? exp(-(t - caught) * 7) * sin((t - caught) * 20) : 0;
      m.position.y -= 0.035 * settle;
      m.position.lerp(mouth, lift);
      m.position.y += 0.1 * sin(PI * clamp01((t - toMouth) / 0.5));
      let chew = 0; for (const b of BITES) chew += bump(t, b - 0.12, b + 0.16);
      m.position.z -= 0.035 * chew;
      const size = k * popIn(t, 1.15, 1.6) * (1 - 0.13 * ramp(t, BITES[0], BITES[0] + 0.2) - 0.15 * ramp(t, BITES[1], BITES[1] + 0.2)) * (1 - ramp(t, BITES[2] + 0.02, 5.1));
      m.visible = size > 0.002; m.geometry = stages[bite];
      m.rotation.set(-0.25 * lift + 0.1 * chew, 0.3 * (1 - lift), (1 - s) * 0.22 * sin(t * 6) + 0.18 * settle + 0.2 * lift);
      m.scale.set(size * (1 + 0.1 * settle), size * (1 - 0.14 * settle), size * (1 + 0.1 * settle));

      for (let i = 0; i < K.length; i++) {
        const c = K[i], T = t - BITES[c.b], a = T > 0 && T < 0.8 ? 1 - T / 0.8 : 0;
        V2.set(mouth.x + cos(c.a) * c.u * 0.3 * T, mouth.y + 0.04 + (0.55 * c.u) * T - 2.2 * T * T, mouth.z + 0.06 + abs(sin(c.a)) * 0.25 * T);
        setInst(crumbs, i, V2, 0, 0, 0, k * a * c.s);
      }
      crumbs.visible = t > BITES[0] && t < BITES[2] + 0.8; crumbs.instanceMatrix.needsUpdate = true;

      for (let i = 0; i < L.length; i++) {
        const l = L[i], T = max(0, t - l.t), land = 3.45 / l.v, u = min(T, land), air = 1 - ramp(T, land - 0.5, land);
        const ph = u * l.w * 1.6 + l.a;
        V2.set(l.x + 0.2 * sin(ph), max(0.02, 3.47 - l.v * u + 0.05 * cos(ph * 2) * air), l.z + 0.08 * cos(ph));
        const sz = k * ramp(T, 0, 0.35) * (1 - ramp(t, 5.7, 6.7)) * (1 - ramp(T, land + 0.8, land + 1.6));
        setInst(leaves, i, V2, lerp(-PI / 2 + 0.12, -0.5 + 0.7 * sin(ph + 1), air), l.a + 0.6 * sin(ph * 0.5), 0.9 * cos(ph) * air, sz, 'YXZ'); // yaw last, so it settles flat
      }
      leaves.instanceMatrix.needsUpdate = true;
      if (t < 1.35) target.copy(fruit[0].position); else target.copy(m.position);
    },
  };
}

// ============================================================ butterfly
function wingTexture() {
  return canvasTexture(512, 768, (g, W, H) => {
    // drawn for the right side: body edge at x = 0
    const fore = new Path2D('M0 380 C40 250 190 60 400 28 C490 18 512 90 486 190 C458 300 330 410 190 432 C110 440 40 430 0 400 Z');
    const hind = new Path2D('M0 392 C120 400 300 420 380 500 C440 570 400 670 310 690 C290 694 282 716 268 744 C256 762 236 756 236 734 C236 700 190 690 140 640 C70 570 20 480 0 420 Z');
    const wing = (path, cx, cy, r, stops, veins) => {
      g.save(); g.clip(path);
      const f = g.createRadialGradient(0, 400, 20, cx, cy, r);
      stops.forEach(([o, c]) => f.addColorStop(o, c)); g.fillStyle = f; g.fillRect(0, 0, W, H);
      g.strokeStyle = 'rgba(74,16,72,.75)'; g.lineWidth = 6; g.lineCap = 'round';
      for (const [x, y, bx, by] of veins) { g.beginPath(); g.moveTo(0, 398); g.quadraticCurveTo(bx, by, x, y); g.stroke(); }
      g.strokeStyle = '#3a1048'; g.lineWidth = 62; g.lineJoin = 'round'; g.stroke(path); g.restore();
      g.strokeStyle = '#2b0b38'; g.lineWidth = 7; g.stroke(path);
    };
    wing(hind, 170, 560, 330, [[0, '#ffb300'], [0.45, '#ff6a00'], [1, '#e0106c']], [[360, 540, 190, 420], [300, 660, 130, 470], [200, 670, 60, 500]]);
    wing(fore, 250, 220, 400, [[0, '#ffbe0a'], [0.35, '#ff7a00'], [0.75, '#f5145f'], [1, '#b80c94']], [[420, 60, 150, 200], [480, 170, 200, 260], [400, 310, 200, 330], [250, 420, 120, 390]]);
    const dot = (x, y, r, c) => { g.fillStyle = c; g.beginPath(); g.arc(x, y, r, 0, TAU); g.fill(); };
    for (const [x, y, r] of [[372, 50, 10], [428, 46, 12], [470, 88, 13], [478, 146, 12], [460, 206, 11], [422, 268, 10], [366, 330, 9], [300, 380, 8]]) dot(x, y, r, '#fff6e0');
    for (const [x, y] of [[392, 548], [396, 604], [362, 656], [300, 674]]) dot(x, y, 9, '#7ff0ff');
    dot(292, 578, 36, '#3a1048'); dot(292, 578, 26, '#21c4e8'); dot(292, 578, 13, '#123a8a'); dot(284, 569, 6, '#ffffff');
  });
}

function buildButterfly(root) {
  const fly = new THREE.Group(); root.add(fly);
  const mat = new THREE.MeshStandardMaterial({ map: wingTexture(), transparent: true, alphaTest: 0.35, side: THREE.DoubleSide, roughness: 0.5, envMapIntensity: 0.4, emissive: 0xffffff, emissiveIntensity: 0.1 });
  mat.emissiveMap = mat.map;
  const geo = sculpt(new THREE.PlaneGeometry(0.34, 0.5, 10, 10).translate(0.17, 0, 0), v => { v.z = 0.05 * sin(v.x / 0.34 * PI * 0.8) + 0.03 * v.y * v.y * 4; });
  const wings = [1, -1].map(s => { const h = new THREE.Group(), m = new THREE.Mesh(geo, mat); m.position.y = 0.01; h.scale.x = s; h.add(m); fly.add(h); return h; });
  const dark = C('#33163f'), plum = C('#7a3a78'), gold = C('#ffc95c');
  const antenna = s => [taper([[s * 0.012, 0.13, 0.02], [s * 0.04, 0.19, 0.035], [s * 0.085, 0.235, 0.03]], u => 0.0052 - 0.002 * u, dark, { seg: 10, radial: 6 }), place(ball(0.011, 0.011, 0.011, gold, 8, 6), s * 0.087, 0.237, 0.03)];
  fly.add(new THREE.Mesh(merge([
    paint(ball(0.021, 0.095, 0.021, dark).translate(0, -0.08, 0), v => sin(v.y * 190) > 0.25 ? gold : dark),
    place(ball(0.03, 0.05, 0.03, plum), 0, 0.045, 0), place(ball(0.03, 0.028, 0.028, dark), 0, 0.112, 0.004),
    place(ball(0.011, 0.012, 0.011, C('#ffffff'), 8, 6), 0.018, 0.118, 0.022), place(ball(0.011, 0.012, 0.011, C('#ffffff'), 8, 6), -0.018, 0.118, 0.022),
    ...antenna(1), ...antenna(-1)]), solid({ roughness: 0.45 })));

  const path = a => { const c = new THREE.CatmullRomCurve3(a.map(p => new THREE.Vector3(...p)), false, 'centripetal'); c.arcLengthDivisions = 80; c.getLengths(); return c; };
  const inn = path([[2.0, 2.2, 0.6], [1.45, 2.75, 0.9], [0.75, 2.35, 1.1], [0.3, 2.75, 1.0], [-0.55, 2.95, 0.8], [-1.35, 2.4, 0.9], [-1.1, 1.75, 1.1], [-0.35, 2.1, 1.2], [0.35, 2.75, 1.0], [0.75, 3.15, 0.6]]);
  const out = path([[0, 0, 0], [0.05, 0.28, 0.25], [-0.45, 0.15, 0.6], [-1.1, 0.35, 0.6], [-1.85, -0.05, 0.4], [-2.55, 0.3, 0.3]]);
  const LAND = 6.6, LEAVE = 9.8, END = 12.4;
  const tip = new THREE.Vector3(), perch = new THREE.Vector3(), prev = new THREE.Vector3(), vel = new THREE.Vector3();
  let phase = 0, fresh = true;

  return {
    dur: 12.5, events: [[LAND, 'land']],
    reset() { phase = 0; fresh = true; vel.set(0, 0, 0); },
    frame(t, dt, k, ctx, target) {
      anchorPos(ctx.velTip, tip, 0.7, 2.8, 0.2);
      tip.y += 0.07; tip.z += 0.06;
      if (t < LEAVE) perch.copy(tip); else perch.lerp(tip, exp(-(t - LEAVE) * 5)); // lets go of the vel as it leaves
      const rest = window4(t, LAND - 0.25, LAND + 0.5, LEAVE - 0.3, LEAVE + 0.1);
      if (t < LEAVE) {
        const u = clamp01(t / LAND);
        inn.getPointAt(lerp(u, u * u * (3 - 2 * u), 0.5), V1).lerp(perch, ramp(t, LAND - 1.5, LAND));
      } else {
        const u = clamp01((t - LEAVE) / (END - LEAVE));
        out.getPointAt(u * u * (1.6 - 0.6 * u), V1).add(perch);
      }
      // wing beats: quick bursts with short glides, very slow at rest
      const glide = 0.5 + 0.5 * sin(t * 1.9 + sin(t * 0.8) * 2);
      phase += dt * TAU * lerp(lerp(4.2, 6.2, glide), 0.42, rest);
      const beat = sin(phase), air = 1 - rest;
      const flap = lerp(0.38 + 0.72 * beat, 0.62 + 0.45 * beat, rest);
      wings[0].rotation.y = -flap; wings[1].rotation.y = flap;
      V1.y += air * (-0.035 * beat + 0.07 * sin(t * 2.7)); V1.x += air * 0.04 * sin(t * 3.7);
      fly.position.copy(V1);
      if (fresh) { prev.copy(V1); fresh = false; }
      if (dt > 0) vel.lerp(V2.copy(V1).sub(prev).divideScalar(dt), 1 - exp(-dt * 5));
      prev.copy(V1);
      const vx = max(-1.2, min(1.2, vel.x)) * air;
      // the back always leans to the viewer so the wing pattern reads
      fly.rotation.set(lerp(-0.45, -0.2, rest), 0.45 * vx, -0.5 * vx + 0.06 * sin(t * 1.3), 'YXZ');
      fly.scale.setScalar(k * 1.12 * popIn(t, 0, 0.6) * (1 - ramp(t, END - 0.75, END)));
      target.copy(V1);
    },
  };
}

// ============================================================ rooster
function buildRooster(root) {
  const bird = new THREE.Group(), trunk = new THREE.Group(), shade = makeShadow(); bird.add(trunk); root.add(bird, shade);
  const plume = solid({ roughness: 0.5, side: THREE.DoubleSide }), skin = solid({ roughness: 0.32 });
  const sheen = new THREE.MeshPhysicalMaterial({ vertexColors: true, roughness: 0.42, metalness: 0.1, clearcoat: 0.45, clearcoatRoughness: 0.3, envMapIntensity: 0.6, side: THREE.DoubleSide });
  const gold = C('#f7a312'), amber = C('#ea6f08'), orange = C('#d14e08'), bronze = C('#94320a'), brown = C('#571a08'), red = C('#e0202a'), deep = C('#a80f1c');
  const green = C('#022a1c'), teal = C('#04463a'), ink = C('#01100c'), yellow = C('#f29a0c'), shank = C('#cf6c06');
  const add = (parent, geo, mat, x = 0, y = 0, z = 0) => { const h = new THREE.Group(); h.position.set(x, y, z); h.add(new THREE.Mesh(geo, mat)); parent.add(h); return h; };

  // body: proud chest, back rising into the tail
  const body = paint(sculpt(new THREE.SphereGeometry(1, 36, 26), v => {
    const { x, y, z } = v, chest = max(0, z);
    v.set(x * 0.2 * (1 - 0.3 * max(0, -z)), 0.45 + y * 0.195 * (1 - 0.18 * max(0, -z)) + 0.05 * chest + 0.13 * max(0, -z) ** 2, z * 0.27 + 0.02 * chest);
  }), v => mix(mix(brown, bronze, (v.y - 0.26) * 7), orange, (v.y - 0.44) * 6));
  const coat = [body];
  for (let r = 0; r < 4; r++) for (let i = 0; i < 7 - (r & 1); i++) { // breast scallops
    const a = (i - (6 - (r & 1)) / 2) * 0.34, e = 0.42 - r * 0.33, ce = cos(e);
    coat.push(place(feather(0.1, 0.045, mix(bronze, amber, 0.55 - r * 0.12), mix(brown, bronze, 0.55), 0.22), sin(a) * ce * 0.2, 0.49 + sin(e) * 0.19, cos(a) * ce * 0.285 + 0.012, -0.22 + e * -0.5, a, 0));
  }
  for (let i = 0; i < 9; i++) { const a = (i - 4) * 0.33; // saddle feathers falling over the hips
    coat.push(place(feather(0.21, 0.03, gold, orange, 0.3), sin(a) * 0.12, 0.62 - abs(a) * 0.045, -0.14, 0.95 - abs(a) * 0.35, 0, a * 0.75)); }
  trunk.add(new THREE.Mesh(merge(coat), plume));

  // tail: arched sickles
  const tail = [];
  for (let i = 0; i < 11; i++) {
    const s = i - 5, a = abs(s), h = 0.47 - a * 0.045, l = 0.29 + (a % 2) * 0.045 + a * 0.012, x = s * 0.02;
    tail.push(taper([[x * 0.4, -0.02, 0.05], [x, h * 0.62, -0.05], [x * 2, h, -l * 0.48], [x * 2.9, h * 0.74, -l * 0.92], [x * 3.3, h * 0.28, -l * 1.08]],
      u => 0.05 * sin(PI * min(1, u * 0.9 + 0.1)) ** 0.7 * (1 - 0.25 * u), u => mix(mix(ink, a % 2 ? teal : green, u * 2.4), a % 2 ? green : teal, (u - 0.45) * 1.6), { seg: 22, radial: 8, flat: 0.42 }));
  }
  const tailG = add(trunk, merge(tail), sheen, 0, 0.55, -0.2);

  // neck with layered hackles; it stretches along Y for the crow
  const NECK = 0.2, neckR = y => lerp(0.155, 0.083, clamp01((y + 0.06) / (NECK + 0.06)));
  const hackle = [paint(new THREE.LatheGeometry([...Array(12)].map((_, i) => { const y = lerp(-0.1, NECK + 0.03, i / 11); return new THREE.Vector2(neckR(y) * (i ? 1 : 0.8), y); }), 24), v => mix(orange, gold, v.y * 6))];
  for (let r = 0; r < 4; r++) for (let i = 0; i < 13; i++) {
    const y = NECK + 0.02 - r * 0.062, a = (i + (r & 1) / 2) / 13 * TAU, R = neckR(y) * 0.97;
    hackle.push(place(feather(0.13 + r * 0.012, 0.03, mix(gold, amber, r * 0.25), mix(orange, bronze, r * 0.3), 0.35), sin(a) * R, y, cos(a) * R, -0.32, a, 0).toNonIndexed());
  }
  const neckGeo = merge(hackle.map(g => g.index ? g.toNonIndexed() : g));
  const neck = add(trunk, neckGeo, plume, 0, 0.55, 0.15);

  // head
  const eye = s => [place(ball(0.036, 0.04, 0.02, C('#ffe9b0')), s * 0.08, 0.075, 0.06, 0, s * 0.95, 0), place(ball(0.027, 0.032, 0.02, C('#140c0a')), s * 0.086, 0.075, 0.066, 0, s * 0.95, 0), place(ball(0.009, 0.009, 0.006, C('#ffffff'), 8, 6), s * 0.095, 0.09, 0.083)];
  const comb = [[0.085, 0.045, 0.075], [0.05, 0.06, 0.1], [0.005, 0.066, 0.115], [-0.042, 0.06, 0.1], [-0.085, 0.045, 0.07]].map(([z, r, h], i) =>
    place(paint(sculpt(new THREE.SphereGeometry(1, 14, 12), v => { const u = (v.y + 1) / 2; v.set(v.x * 0.03, v.y * h, v.z * r * 0.72 * (1.12 - 0.5 * u)); }), v => mix(deep, red, v.y * 8 + 0.6)), 0, 0.165 - abs(z) * 0.22, z, -0.32 + i * -0.12 + 0.35, 0, 0));
  const headGeo = merge([ball(0.113, 0.108, 0.113, v => mix(amber, gold, v.y * 6 + 0.6), 26, 20).translate(0, 0.06, 0),
    ...[1, -1].flatMap(s => [...eye(s), place(ball(0.05, 0.055, 0.03, red), s * 0.08, 0.055, 0.055, 0, s * 0.95, 0), place(ball(0.018, 0.026, 0.014, C('#fff3df')), s * 0.111, 0.025, 0.008, 0, s * 1.4, 0),
      place(ball(0.03, 0.056, 0.02, v => mix(red, deep, -v.y * 9)), s * 0.03, -0.06, 0.108, -0.12, 0, s * 0.16)]),
    ...comb, taper([[0, 0.06, 0.09], [0, 0.062, 0.15], [0, 0.04, 0.2], [0, 0.018, 0.215]], u => 0.04 * (1 - u) ** 0.75 + 0.002, u => mix(yellow, shank, u), { seg: 12, radial: 12 })]);
  const head = add(trunk, headGeo, skin); // follows the neck top so stretching never distorts it
  const jaw = add(head, taper([[0, 0, 0], [0, -0.002, 0.05], [0, 0.004, 0.092]], u => 0.025 * (1 - u) ** 0.8 + 0.002, shank, { seg: 8, radial: 10 }), skin, 0, 0.036, 0.095);

  // wings
  const wingGeo = s => merge([paint(sculpt(new THREE.SphereGeometry(1, 20, 14), v => { v.set(s * (v.x * 0.045 + 0.02), v.y * 0.11 - 0.05 + v.z * 0.02, v.z * 0.17 - 0.1); }), v => mix(amber, bronze, -v.z * 4.5)),
    ...[0, 1, 2, 3, 4].map(i => place(feather(0.25 - i * 0.018, 0.034, i < 2 ? amber : bronze, i < 2 ? bronze : green, 0.35), s * (0.05 - i * 0.004), 0.015 - i * 0.034, -0.12, 1.42 - i * 0.05, s * 0.06, 0)),
    ...[0, 1, 2, 3].map(i => place(feather(0.12, 0.036, gold, orange, 0.4), s * 0.057, 0.025 - i * 0.04, -0.03 - i * 0.012, 1.3, s * 0.06, 0))]);
  const wing = [1, -1].map(s => add(trunk, wingGeo(s), plume, s * 0.165, 0.53, 0.09));

  // legs: feathered thigh, scaled shank with toes
  const THIGH = 0.13, SHIN = 0.165;
  const thighGeo = paint(sculpt(new THREE.SphereGeometry(1, 16, 12), v => { const w = 0.075 * (1 + 0.35 * v.y); v.set(v.x * w, v.y * 0.105 - 0.055, v.z * w * 1.1); }), v => mix(brown, bronze, v.y * 7 + 0.9));
  const toe = a => taper([[0, -SHIN + 0.026, 0], [sin(a) * 0.05, -SHIN + 0.024, cos(a) * 0.05], [sin(a) * 0.1, -SHIN + 0.008, cos(a) * 0.1]], u => 0.019 * (1 - 0.55 * u), u => mix(yellow, shank, u * u), { seg: 8, radial: 8 });
  const shinGeo = merge([taper([[0, 0.02, 0], [0, -SHIN * 0.5, 0.004], [0, -SHIN + 0.02, 0]], u => 0.021 + 0.006 * abs(u - 0.5), u => mix(shank, yellow, u), { seg: 8, radial: 10 }), toe(0), toe(0.62), toe(-0.62), toe(PI),
    taper([[0, -0.1, -0.012], [0, -0.095, -0.05]], u => 0.011 * (1 - u) + 0.001, C('#fff0cf'), { seg: 4, radial: 6 })]);
  const legs = [1, -1].map(s => { const hip = add(bird, thighGeo, plume, s * 0.085, THIGH + SHIN, 0.01); return { hip, knee: add(hip, shinGeo, skin, 0, -THIGH, 0) }; });

  const SIZE = 0.92, STRIDE = 0.16, CROW = 3.7, Z0 = 0.8, X0 = 1.66, X1 = 1.18;
  return {
    dur: 12, events: [[CROW, 'crow']],
    frame(t, dt, k, ctx, target) {
      // walk in, stand, walk out; the legs are driven by distance so the feet never slide
      const a = clamp01(t / 2.9), b = clamp01((t - 9) / 2.8);
      const inn = a * (1.5 - 0.5 * a * a), outw = b * b * (1.5 - 0.5 * b);
      const dist = (X0 - X1) * (inn + outw), x = X0 - (X0 - X1) * (inn - outw);
      const moving = (1 - ramp(t, 2.3, 2.9)) + ramp(t, 9, 9.5);
      const crow = window4(t, CROW - 0.25, CROW + 0.2, CROW + 1.35, CROW + 1.8), wind = bump(t, CROW - 0.75, CROW);
      const quiver = crow * sin(t * 42) * 0.02;
      const peck = min(1, window4(t, 6.05, 6.35, 6.42, 6.7) + window4(t, 6.7, 6.95, 7.02, 7.35) + window4(t, 7.55, 7.85, 7.92, 8.25));
      const stoop = window4(t, 5.9, 6.3, 7.95, 8.4);
      const yaw = lerp(lerp(-PI / 2 + 0.5, -0.62, ramp(t, 2.5, 3.3)), PI / 2 - 0.5, ramp(t, 8.35, 9.2));
      const size = SIZE * k * ramp(t, 0, 1.1) * (1 - ramp(t, 10.8, 11.95));
      const step = dist / STRIDE * PI, bob = sin(step * 2) * moving, turn = bump(t, 8.35, 9.2);

      bird.position.set(x, 0, Z0); bird.rotation.y = yaw; bird.scale.setScalar(size);
      shade.position.set(x, 0.004, Z0); shade.scale.set(0.34 * size, 1, 0.24 * size);

      legs.forEach((l, i) => {
        const p = step + i * PI, swing = max(0, cos(p)) * moving + (i ? 0.5 : 0.35) * abs(sin(turn * PI)) * 0.7;
        l.hip.rotation.x = 0.31 * -sin(p) * moving - 0.5 * swing; l.knee.rotation.x = 1.0 * swing;
        l.hip.position.y = THIGH + SHIN - 0.012 * moving + 0.01 * crow;
      });
      trunk.position.y = 0.012 * bob - 0.01 * wind + 0.02 * crow + 0.004 * sin(t * 2.4);
      trunk.rotation.set(-0.06 - 0.2 * crow + 0.1 * wind + 0.42 * stoop + 0.12 * peck, 0, 0.05 * sin(step) * moving);
      trunk.position.z = 0;
      // pivot the trunk about the hips rather than the ground
      trunk.position.y += 0.3 * (1 - cos(trunk.rotation.x)); trunk.position.z -= 0.3 * sin(trunk.rotation.x);

      const lean = 0.12 + 0.13 * bob - 0.3 * crow - 0.25 * wind + 0.75 * stoop + 0.75 * peck, stretch = 1 + 0.42 * crow - 0.12 * wind + 0.5 * stoop + 0.3 * peck + quiver;
      neck.rotation.x = lean; neck.scale.set(1 - 0.08 * crow, stretch, 1 - 0.08 * crow);
      const len = NECK * stretch;
      head.position.set(0, 0.55 + len * cos(lean), 0.15 + len * sin(lean));
      const look = sin(t * 1.7) * (1 - crow) * (1 - stoop);
      head.rotation.set(-0.45 * crow + 0.2 * wind + 0.12 * stoop - 0.1 * bob + quiver, 0.22 * look * (1 - moving), 0.12 * look);
      jaw.rotation.x = 0.62 * crow + 0.06 * (1 - crow) + quiver * 2 + 0.25 * bump(t, 6.55, 6.8) + 0.25 * bump(t, 8.1, 8.35);
      const flap = crow * (0.55 + 0.3 * sin(t * 20)) + 0.9 * bump(t, CROW - 0.95, CROW - 0.15) * (0.6 + 0.4 * sin(t * 24)) + 0.04 * (1 + sin(t * 2.4));
      wing[0].rotation.set(0.2 * crow, 0, flap); wing[1].rotation.set(0.2 * crow, 0, -flap);
      tailG.rotation.set(0.1 * bob + 0.12 * crow - 0.12 * stoop + 0.02 * sin(t * 2), 0, 0.07 * sin(step + 0.6) * moving);
      target.set(x, 0.85, Z0);
    },
  };
}

// ============================================================ rain
function cloudGeometry(puffs, sx) {
  const g = new THREE.SphereGeometry(1, 72, 48); g.deleteAttribute('uv'); g.deleteAttribute('normal');
  const geo = mergeVertices(g, 1e-4);
  sculpt(geo, v => { // smooth union of puffs, seen from the middle
    v.normalize(); let sum = 0;
    for (const [x, y, z, r] of puffs) {
      const b = v.x * x + v.y * y + v.z * z, disc = b * b - (x * x + y * y + z * z) + r * r;
      sum += exp(34 * (disc > 0 ? max(0.1, b + sqrt(disc)) : 0.1));
    }
    v.multiplyScalar(Math.log(sum) / 34); v.x *= sx; if (v.y < 0) v.y *= 0.62;
  });
  const top = C('#ffffff'), low = C('#5f86cc');
  return paint(geo, v => mix(low, top, (v.y + 0.13) * 3.2));
}

const RING_VERT = `attribute vec2 aRing; varying vec2 vUv; varying vec2 vRing;
void main(){ vUv = uv * 2. - 1.; vRing = aRing; gl_Position = projectionMatrix * modelViewMatrix * instanceMatrix * vec4(position, 1.); }`;
const RING_FRAG = `uniform float uK; varying vec2 vUv; varying vec2 vRing;
void main(){ float r = length(vUv), w = mix(.3, .1, vRing.x), d = abs(r - .8) / w; float a = exp(-d * d * 2.) * vRing.y * uK * smoothstep(1., .93, r);
gl_FragColor = vec4(mix(vec3(.10,.38,.80), vec3(.45,.75,1.), smoothstep(.3, 1., 1. - d)), a); 
#include <colorspace_fragment>
}`;
const BOW_VERT = `varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }`;
const BOW_FRAG = `uniform float uReveal, uK; varying vec2 vUv;
vec3 hue(float x){ x = clamp(x, 0., 1.) * 5.;
vec3 c = mix(vec3(.90,.10,.14), vec3(.96,.36,.04), smoothstep(0., 1., x)); c = mix(c, vec3(.97,.74,.06), smoothstep(1., 2., x));
c = mix(c, vec3(.16,.62,.24), smoothstep(2., 3., x)); c = mix(c, vec3(.06,.38,.86), smoothstep(3., 4., x)); return mix(c, vec3(.36,.14,.68), smoothstep(4., 5., x)); }
void main(){ vec3 c = hue((.9 - vUv.y) / .8);
float edge = smoothstep(0., .16, vUv.y) * smoothstep(1., .84, vUv.y), feet = smoothstep(0., .22, vUv.x) * smoothstep(1., .78, vUv.x);
float sweep = smoothstep(vUv.x, vUv.x + .25, uReveal * 1.25);
gl_FragColor = vec4(c, edge * feet * sweep * uK * .42);
#include <colorspace_fragment>
}`;

function buildRain(root) {
  const mat = solid({ roughness: 0.95, emissive: 0xa9c2ee, emissiveIntensity: 0.2 });
  const big = new THREE.Mesh(cloudGeometry([[0, 0, 0, 0.17], [-0.19, 0.055, 0.03, 0.135], [0.2, 0.05, 0.03, 0.13], [-0.36, -0.035, 0.02, 0.105], [0.37, -0.035, 0.02, 0.1], [0.02, 0.135, 0, 0.15], [-0.1, -0.03, 0.17, 0.115], [0.12, -0.03, 0.17, 0.11], [-0.25, -0.04, 0.1, 0.1], [0.27, -0.04, 0.1, 0.1], [0, 0, -0.12, 0.15]], 1.85), mat);
  const small = new THREE.Mesh(cloudGeometry([[0, 0.02, 0, 0.15], [-0.13, -0.01, 0.02, 0.11], [0.13, 0, 0.02, 0.12], [0.03, 0.08, 0, 0.11]], 1.5), mat);
  const N = 84, dropMat = new THREE.MeshPhysicalMaterial({ color: 0x1273dd, roughness: 0.25, envMapIntensity: 0.6, emissive: 0x0a55c0, emissiveIntensity: 0.4 });
  const drops = instanced(sculpt(new THREE.SphereGeometry(1, 10, 10), v => { const w = v.y > 0 ? (1 - v.y) ** 0.75 * (1 + v.y * 0.9) : sqrt(max(0, 1 - v.y * v.y)); const l = Math.hypot(v.x, v.z) || 1; v.set(v.x / l * w * 0.022, v.y * (v.y > 0 ? 0.1 : 0.024), v.z / l * w * 0.022); }), dropMat, N);
  const beads = instanced(new THREE.SphereGeometry(0.014, 8, 6), dropMat, N * 3);
  const ringGeo = new THREE.PlaneGeometry(2, 2).rotateX(-PI / 2), ringAttr = new THREE.InstancedBufferAttribute(new Float32Array(N * 2), 2);
  ringAttr.setUsage(THREE.DynamicDrawUsage); ringGeo.setAttribute('aRing', ringAttr);
  const uni = { uK: { value: 1 } }, bowUni = { uK: { value: 0 }, uReveal: { value: 0 } };
  const flat = { transparent: true, depthWrite: false, side: THREE.DoubleSide };
  const rings = instanced(ringGeo, new THREE.ShaderMaterial({ ...flat, uniforms: uni, vertexShader: RING_VERT, fragmentShader: RING_FRAG }), N);
  // arch that frames the pair: ellipse band, uv.x along, uv.y across
  const bowGeo = new THREE.PlaneGeometry(1, 1, 80, 6), bp = bowGeo.attributes.position, bu = bowGeo.attributes.uv;
  for (let i = 0; i < bp.count; i++) { const a = PI * (1 - bu.getX(i)), w = bu.getY(i) * 0.4; const c = cos(a); bp.setXYZ(i, Math.sign(c) * abs(c) ** 0.9 * (1.3 + w), sin(a) ** 0.9 * (2.3 + w), 0); }
  const bow = new THREE.Mesh(bowGeo, new THREE.ShaderMaterial({ ...flat, uniforms: bowUni, vertexShader: BOW_VERT, fragmentShader: BOW_FRAG }));
  bow.position.set(0, 0.12, 0.75); bow.renderOrder = 3;
  root.add(big, small, drops, beads, rings, bow);

  const rnd = seeded(4242), D = [...Array(N)].map(() => ({ x: 0, z: 0, y0: 0, t0: 0, sp: 0, hit: -9, a: 0, live: false }));
  const RAIN0 = 1.7, RAIN1 = 8.4, FALL = 3.6, cx = new THREE.Vector3();
  const spawn = (d, t) => { const r = sqrt(rnd()), a = rnd() * TAU; d.x = cx.x + cos(a) * r * 0.82; d.z = cx.z + sin(a) * r * 0.55 + 0.15; d.y0 = cx.y - 0.1; d.t0 = t; d.sp = FALL * (0.9 + rnd() * 0.25); d.a = rnd() * TAU; d.live = true; };

  return {
    dur: 12.6, events: [],
    reset() { for (const d of D) { d.live = false; d.hit = -9; d.t0 = RAIN0 + rnd() * 1.4; } },
    frame(t, dt, k, ctx, target) {
      const inn = ramp(t, 0, 2), out = ramp(t, 9.9, 12.4), sz = k * popIn(t, 0.05, 0.9) * (1 - ramp(t, 11.5, 12.45));
      cx.set(lerp(-1.45, 0, inn) + 1.5 * out + 0.05 * sin(t * 0.7), 3.13 + 0.03 * sin(t * 1.5), 0.25);
      const puff = 1 + 0.018 * sin(t * 3.1);
      big.position.copy(cx); big.scale.set(sz * puff, sz * (2 - puff), sz); big.rotation.y = 0.08 * sin(t * 0.5);
      small.position.set(cx.x - 0.72 - 0.12 * sin(t * 0.6), cx.y - 0.12 + 0.03 * sin(t * 1.2 + 1), cx.z + 0.3); small.scale.setScalar(sz * 0.95);

      for (let i = 0; i < N; i++) {
        const d = D[i];
        if (!d.live && t > d.t0 && t < RAIN1) spawn(d, t);
        const y = d.y0 - d.sp * (t - d.t0) - 0.8 * (t - d.t0) ** 2;
        if (d.live && y <= 0.02) { d.live = false; d.hit = t; d.hx = d.x; d.hz = d.z; d.t0 = t + 0.02 + rnd() * 0.5; }
        V1.set(d.x, max(y, 0.02), d.z);
        setInst(drops, i, V1, 0, 0, 0, d.live ? k * ramp(t, d.t0, d.t0 + 0.12) : 0);
        const h = clamp01((t - d.hit) / 0.5), on = h < 1 ? 1 : 0;
        V1.set(d.hx || 0, 0.006, d.hz || 0);
        setInst(rings, i, V1, 0, 0, 0, on * (0.03 + 0.13 * (1 - (1 - h) ** 2)));
        ringAttr.setXY(i, h, on * (1 - h) ** 1.3 * 0.9);
        for (let j = 0; j < 3; j++) {
          const a = d.a + j * 2.1, q = h * 0.5;
          V2.set(V1.x + cos(a) * q * 0.26, 0.015 + max(0, (0.72 + 0.14 * j) * q - 1.9 * q * q), V1.z + sin(a) * q * 0.26);
          setInst(beads, i * 3 + j, V2, 0, 0, 0, on * k * (1 - h) ** 0.6);
        }
      }
      drops.instanceMatrix.needsUpdate = beads.instanceMatrix.needsUpdate = rings.instanceMatrix.needsUpdate = ringAttr.needsUpdate = true;
      drops.visible = beads.visible = rings.visible = t > RAIN0 && t < RAIN1 + 2;
      uni.uK.value = k;
      bowUni.uReveal.value = ramp(t, 7.4, 9.4); bowUni.uK.value = k * (1 - ramp(t, 10.9, 12.4)); bow.visible = t > 7.4;
      target.set(cx.x * 0.8, 2.95, cx.z + 0.3);
    },
  };
}

// ============================================================ feed
function buildFeed(root) {
  const bowl = new THREE.Group(), shade = makeShadow(); root.add(bowl, shade);
  const brass = new THREE.MeshStandardMaterial({ color: 0xcf8a1e, metalness: 0.92, roughness: 0.27, side: THREE.DoubleSide });
  const prof = [[0, 0.012], [0.1, 0.012], [0.115, 0], [0.135, 0.004], [0.128, 0.022], [0.2, 0.05], [0.25, 0.098], [0.262, 0.135], [0.292, 0.142], [0.3, 0.152], [0.29, 0.163], [0.252, 0.158], [0.236, 0.11], [0.18, 0.062], [0, 0.04]];
  const curve = new THREE.CatmullRomCurve3(prof.map(([x, y]) => new THREE.Vector3(x, y, 0)), false, 'centripetal');
  const beadsRim = []; for (let i = 0; i < 28; i++) { const a = i / 28 * TAU; beadsRim.push(new THREE.SphereGeometry(0.0115, 8, 6).translate(sin(a) * 0.262, 0.118, cos(a) * 0.262)); }
  bowl.add(new THREE.Mesh(merge([new THREE.LatheGeometry(curve.getPoints(60).map(p => new THREE.Vector2(max(0, p.x), p.y)), 48), ...beadsRim]), brass));
  const heap = new THREE.Mesh(paint(sculpt(new THREE.SphereGeometry(1, 32, 12, 0, TAU, 0, PI / 2), v => v.set(v.x * 0.243, v.y, v.z * 0.243)), C('#c98518')), solid({ roughness: 0.7 }));
  bowl.add(heap);
  const N = 170, IN = 120, grain = sculpt(new THREE.SphereGeometry(1, 8, 7), v => { const w = 1 - 0.35 * v.y * v.y; v.set(v.x * 0.0135 * w, v.y * 0.026, v.z * 0.0115 * w); });
  const grains = instanced(grain, new THREE.MeshStandardMaterial({ roughness: 0.38, metalness: 0.15 }), N); root.add(grains);
  const rnd = seeded(909), tint = ['#f2a010', '#e88700', '#d87000', '#f7b83a'].map(C);
  const P = [...Array(N)].map((_, i) => {
    grains.setColorAt(i, tint[floor(rnd() * 4)]);
    const a = i * 2.39996, r = i < IN ? 0.226 * sqrt((i + 0.5) / IN) : 0.36 + 0.26 * rnd();
    return { in: i < IN, x: cos(a) * r, z: sin(a) * r * (i < IN ? 1 : 0.62) + (i < IN ? 0 : 0.06), r, t: 1 + rnd() * 1.15, rx: PI / 2 + (rnd() - 0.5) * 0.9, ry: rnd() * TAU, rz: rnd() * TAU, peck: floor(rnd() * 3), jit: rnd(), sp: rnd() * TAU };
  });
  const PECKS = [2.7, 5, 7.3], BITE = 0.85, CX = 0, CZ = 1.1, END = 10.4;
  const level = t => 1 - 0.36 * ramp(t, PECKS[0] + BITE, PECKS[0] + BITE + 0.5) - 0.34 * ramp(t, PECKS[1] + BITE, PECKS[1] + BITE + 0.5) - 0.26 * ramp(t, PECKS[2] + BITE, PECKS[2] + BITE + 0.5);

  return {
    dur: END, events: PECKS.map(p => [p, 'peck']),
    frame(t, dt, k, ctx, target) {
      const gone = 1 - ramp(t, END - 0.75, END - 0.05), size = k * popIn(t, 0, 0.45) * gone;
      const drop = bounceY(t - 0.1, 0.5, 8, 0.35), hit = t - 0.46, sq = hit > 0 ? 0.12 * exp(-hit * 9) * cos(hit * 24) : 0;
      let nudge = 0; for (const p of PECKS) nudge += bump(t, p + BITE - 0.05, p + BITE + 0.25);
      bowl.position.set(CX, drop, CZ); bowl.scale.set(size * (1 + sq * 0.5), size * (1 - sq), size * (1 + sq * 0.5)); bowl.rotation.x = 0.05 * nudge;
      shade.position.set(CX, 0.004, CZ); shade.scale.set(0.42 * size, 1, 0.34 * size);
      const fill = ramp(t, 1.15, 2.35) * level(t), dome = 0.012 + 0.1 * fill, base = 0.075 + 0.055 * fill;
      heap.visible = fill > 0.01; heap.position.y = base - 0.012; heap.scale.set(0.8 + 0.2 * fill, dome, 0.8 + 0.2 * fill);

      for (let i = 0; i < N; i++) {
        const g = P[i], rest = g.in ? drop + base + dome * sqrt(max(0, 1 - (g.r / 0.243) ** 2)) - 0.004 : 0.012;
        const T = t - g.t, u = clamp01(T / 0.55), wide = g.in ? 0.8 + 0.2 * fill : 1;
        // sprinkled from above, then a tiny hop on landing
        let y = lerp(1.35 + 0.25 * g.jit, rest, u * u) + (T > 0.55 ? 0.05 * bump(T, 0.55, 0.8) : 0);
        const spread = 0.25 + 0.75 * u, bt = t - PECKS[g.peck] - BITE - g.jit * 0.18;
        const hop = clamp01(bt / 0.32); // eaten grains jump to the beak and vanish
        // a few always stay behind in the bowl
        const eaten = g.in && i % 11 === 0 ? 0 : hop;
        y += 0.2 * eaten * (1.4 - eaten);
        V1.set(CX + g.x * spread * wide * (1 - 0.5 * eaten), y, CZ + g.z * spread * wide * (1 - 0.5 * eaten));
        const s = k * gone * ramp(T, 0, 0.12) * (1 - eaten * eaten * eaten);
        setInst(grains, i, V1, g.rx + (1 - u) * 7, g.ry, g.rz + (1 - u) * 5, s);
      }
      grains.instanceMatrix.needsUpdate = true;
      target.set(CX, 0.2, CZ);
    },
  };
}

// ============================================================ water
function buildWater(root) {
  // A brass tumbler, the kind water is served in at home: thin wall, rolled lip, two engraved rings.
  const profile = [[0, 0], [0.070, 0], [0.076, 0.006], [0.079, 0.060], [0.083, 0.064], [0.080, 0.069], [0.086, 0.125], [0.090, 0.129], [0.087, 0.134],
    [0.094, 0.205], [0.106, 0.216], [0.107, 0.222], [0.100, 0.223], [0.088, 0.206], [0.074, 0.014], [0, 0.012]];
  const brass = new THREE.MeshStandardMaterial({ color: '#f0b440', roughness: 0.24, metalness: 0.9, side: THREE.DoubleSide });
  const wet = new THREE.MeshStandardMaterial({ color: '#58c4f0', roughness: 0.08, metalness: 0, emissive: '#1a7fb8', emissiveIntensity: 0.35 });
  const cup = new THREE.Group(), water = new THREE.Mesh(new THREE.CircleGeometry(0.089, 28).rotateX(-PI / 2), wet);
  cup.add(new THREE.Mesh(new THREE.LatheGeometry(profile.map(p => new THREE.Vector2(p[0], p[1] - 0.11)), 36), brass), water);
  const drops = instanced(sculpt(new THREE.SphereGeometry(1, 10, 10), v => { const u = max(0, v.y); v.set(v.x * 0.03 * (1 - 0.75 * u), v.y * 0.032 + 0.022 * u * u, v.z * 0.03 * (1 - 0.75 * u)); }), wet, 10);
  root.add(cup, drops);
  const rnd = seeded(31), D = [...Array(10)].map((_, i) => ({ a: i / 10 * TAU + rnd() * 0.4, u: 0.5 + rnd() * 0.5, s: 0.7 + rnd() * 0.6 }));
  const hand = new THREE.Vector3(), mouth = new THREE.Vector3(), caught = 0.9, sip = 1.72, done = 3.2;
  return {
    dur: 6.4, events: [[0.35, 'catch'], [caught, 'caught'], [3.7, 'drunk']],
    frame(t, dt, k, ctx, target) {
      anchorPos(ctx.handL, hand, -0.6, 2.1, 0.4); hand.y += 0.11; hand.z += 0.03;
      if (ctx.mouth) mouth.copy(ctx.mouth); else mouth.set(0, 1.75, 0.35);
      mouth.y -= 0.075; mouth.z += 0.13;
      const s = ramp(t, 0.35, caught), lift = ramp(t, sip, sip + 0.45), tilt = ramp(t, sip + 0.35, done - 0.2);
      cup.position.set(hand.x, hand.y + 0.75 * (1 - s), hand.z).lerp(mouth, lift);
      cup.position.y += 0.08 * sin(PI * lift);
      const size = k * popIn(t, 0.05, 0.45) * (1 - ramp(t, done, done + 0.35)) * 1.25;
      cup.visible = size > 0.002; cup.scale.setScalar(max(size, 0.001));
      cup.rotation.set(-(0.25 + 0.75 * tilt) * lift, 0, 0.1 * sin(t * 5) * (1 - s));
      water.position.y = lerp(0.07, -0.07, tilt); water.scale.setScalar(lerp(0.97, 0.83, tilt));
      const T = t - caught, a = T > 0 && T < 0.7 ? 1 - T / 0.7 : 0;
      for (let i = 0; i < D.length; i++) {
        const d = D[i];
        V2.set(hand.x + cos(d.a) * d.u * 0.45 * T, hand.y + 0.14 + 1.1 * d.u * T - 2.6 * T * T, hand.z + sin(d.a) * d.u * 0.3 * T);
        setInst(drops, i, V2, 0, 0, 0, k * a * d.s);
      }
      drops.visible = a > 0; drops.instanceMatrix.needsUpdate = true;
      target.copy(cup.position);
    },
  };
}

// ============================================================ runner
const BUILD = { mango: buildMango, butterfly: buildButterfly, rooster: buildRooster, rain: buildRain, feed: buildFeed, water: buildWater };

export function createProps(scene) {
  const acts = {};                 // built on first use, then reused
  const focus = new THREE.Vector3();
  let current = null;              // the activity that owns `active`, `focus` and events

  function get(kind) {
    if (acts[kind]) return acts[kind];
    const root = new THREE.Group(); root.name = `props-${kind}`; root.visible = false; scene.add(root);
    return acts[kind] = { kind, root, ...BUILD[kind](root), t: 0, k: 1, next: 0, on: false, stopping: false, ctx: null, queued: null, target: new THREE.Vector3(), cold: true };
  }
  function begin(a, ctx) {
    a.t = 0; a.k = 1; a.next = 0; a.on = true; a.stopping = false; a.cold = true; a.ctx = ctx || {}; a.queued = null;
    a.reset?.();
  }
  function finish(a) {
    a.on = false; a.root.visible = false;
    if (a.queued) return begin(a, a.queued);
    const ctx = a.ctx, own = current === a; a.ctx = null;
    if (own) { current = null; ctx.onEvent?.('done'); }
  }
  function step(a, dt) {
    a.t += dt;
    if (a.stopping) { a.k = max(0, a.k - dt / STOP_TIME); if (a.k === 0) return finish(a); }
    else if (a.t >= a.dur) return finish(a);
    const k = a.k * a.k * (3 - 2 * a.k);
    a.frame(a.t, dt, k, a.ctx, a.target);
    a.root.visible = true;
    if (current === a) {
      if (a.cold) focus.copy(a.target); else focus.lerp(a.target, 1 - exp(-dt * 4.5));
      a.cold = false;
    }
    while (!a.stopping && a.on && a.next < a.events.length && a.t >= a.events[a.next][0]) {
      const name = a.events[a.next++][1];
      if (current === a) a.ctx.onEvent?.(name);
    }
  }

  return {
    get active() { return current ? current.kind : null; },
    get focus() { return current ? focus : null; },
    // Starting over a running activity fades the old one out silently (no 'done' for it).
    start(kind, ctx) {
      if (!BUILD[kind]) return;
      const a = get(kind);
      if (current && current !== a) { current.stopping = true; current.queued = null; }
      current = a;
      if (a.on) { a.stopping = true; a.queued = ctx || {}; } else begin(a, ctx);
    },
    // The caller has moved on: `active` clears at once, the props fade over 0.4 s, and no
    // late 'done' arrives that could end whatever was started next.
    stop() { if (current) { current.stopping = true; current.queued = null; current = null; } },
    update(dt) {
      dt = min(max(dt, 0), 0.1);
      for (const kind in acts) if (acts[kind].on) step(acts[kind], dt);
    },
  };
}
