// Paravani, the little toy peacock. A smooth sculpted body skinned to a spline neck, chunky
// solid feathers for wings and fan, and springs for the follow-through.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

const V3 = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
const col = c => new THREE.Color(c);
const clamp = (x, a = 0, b = 1) => (x < a ? a : x > b ? b : x);
const mix = (a, b, t) => a + (b - a) * t;
const smooth = (a, b, x) => { const t = clamp((x - a) / (b - a)); return t * t * (3 - 2 * t); };
const damp = (cur, target, rate, dt) => cur + (target - cur) * (1 - Math.exp(-rate * dt));
const TAU = Math.PI * 2;
const hash = n => { const s = Math.sin(n * 127.1 + 11.7) * 43758.5453; return s - Math.floor(s); };

/* ---------------------------------------------------------------- neck spline */
// [P1y, P1z, P2y, P2z, P3y, P3z, head pitch]; P0 is fixed inside the chest. P3 is the skull joint.
const P0 = V3(0, 0.66, 0.1);
const NECK = {
  idle: [0.80, 0.36, 0.93, 0.36, 1.06, 0.47, 0.0],
  walk: [0.80, 0.37, 0.92, 0.39, 1.05, 0.50, 0.0],
  fly: [0.78, 0.36, 0.88, 0.46, 0.99, 0.62, 0.0],
  dance: [0.81, 0.36, 0.95, 0.33, 1.07, 0.44, -0.08],
  sleep: [0.78, 0.38, 0.88, 0.40, 0.92, 0.50, 0.24],
};
const MODES = ['idle', 'walk', 'fly', 'dance', 'sleep'];
const NB = 7; // bone 0 = body, 1..6 = neck, 7 = head

function bezier(out, a, b, c, d, t) {
  const u = 1 - t, k0 = u * u * u, k1 = 3 * u * u * t, k2 = 3 * u * t * t, k3 = t * t * t;
  return out.set(a.x * k0 + b.x * k1 + c.x * k2 + d.x * k3, a.y * k0 + b.y * k1 + c.y * k2 + d.y * k3, a.z * k0 + b.z * k1 + c.z * k2 + d.z * k3);
}
function bezierTan(out, a, b, c, d, t) {
  const u = 1 - t, k0 = 3 * u * u, k1 = 6 * u * t, k2 = 3 * t * t;
  return out.set((b.x - a.x) * k0 + (c.x - b.x) * k1 + (d.x - c.x) * k2, (b.y - a.y) * k0 + (c.y - b.y) * k1 + (d.y - c.y) * k2,
    (b.z - a.z) * k0 + (c.z - b.z) * k1 + (d.z - c.z) * k2).normalize();
}
const R = NECK.idle, R1 = V3(0, R[0], R[1]), R2 = V3(0, R[2], R[3]), R3 = V3(0, R[4], R[5]);
const HEAD_C = V3(0, R3.y + 0.172, R3.z + 0.07), HR = 0.233; // skull centre and radius

/* ---------------------------------------------------------------- body field */
const neckPts = [], NS = 16;
for (let i = 0; i <= NS; i++) neckPts.push(bezier(V3(), P0, R1, R2, R3, i / NS));
const neckR = t => mix(0.25, 0.162, smooth(0, 0.85, t));
const smin = (a, b, k) => { const h = Math.max(k - Math.abs(a - b), 0) / k; return Math.min(a, b) - h * h * k * 0.25; };
function ell(x, y, z, cy, cz, rx, ry, rz) {
  y -= cy; z -= cz;
  const a = x / rx, b = y / ry, c = z / rz, k0 = Math.sqrt(a * a + b * b + c * c), k1 = Math.sqrt((a / rx) ** 2 + (b / ry) ** 2 + (c / rz) ** 2);
  return k1 < 1e-6 ? -Math.min(rx, ry, rz) : k0 * (k0 - 1) / k1;
}
const SEG = neckPts.slice(0, NS).map((a, i) => { const by = neckPts[i + 1].y - a.y, bz = neckPts[i + 1].z - a.z, r0 = neckR(i / NS); return [a.y, a.z, by, bz, 1 / (by * by + bz * bz), r0, neckR((i + 1) / NS) - r0]; });
const SEGF = Float64Array.from(SEG.flat());
function neckField(x, y, z) {
  let best = 9; const xx = x * x;
  for (let i = 0; i < SEGF.length; i += 7) {
    const py = y - SEGF[i], pz = z - SEGF[i + 1], by = SEGF[i + 2], bz = SEGF[i + 3];
    let h = (py * by + pz * bz) * SEGF[i + 4]; h = h < 0 ? 0 : h > 1 ? 1 : h;
    const ey = py - by * h, ez = pz - bz * h, rr = SEGF[i + 5] + SEGF[i + 6] * h, q = xx + ey * ey + ez * ez, lim = best + rr;
    if (lim > 0 && q < lim * lim) best = Math.sqrt(q) - rr;
  }
  return best;
}
function field(x, y, z) {
  let d = ell(x, y, z, 0.61, -0.04, 0.378, 0.368, 0.43);
  d = smin(d, ell(x, y, z, 0.62, 0.15, 0.335, 0.33, 0.315), 0.16);
  d = smin(d, ell(x, y, z, 0.66, -0.4, 0.17, 0.16, 0.17), 0.14);
  if (z < -0.24) return d;
  d = smin(d, neckField(x, y, z), 0.1);
  if (y < 0.86) return d;
  let h = ell(x, y, z, HEAD_C.y, HEAD_C.z, HR * 1.0, HR * 0.98, HR * 1.02);
  h = smin(h, ell(x, y, z, HEAD_C.y - 0.045, HEAD_C.z + 0.07, HR * 0.84, HR * 0.72, HR * 0.8), 0.1); // full cheeks
  return smin(d, h, 0.07);
}
function grad(out, x, y, z) {
  const e = 0.004;
  return out.set(field(x + e, y, z) - field(x - e, y, z), field(x, y + e, z) - field(x, y - e, z), field(x, y, z + e) - field(x, y, z - e)).normalize();
}
const _g = V3();
function project(p, offset = 0, n = _g, it = 4) {
  for (let i = 0; i < it; i++) {
    const e = 0.002, d = field(p.x, p.y, p.z);
    n.set(field(p.x + e, p.y, p.z) - d, field(p.x, p.y + e, p.z) - d, field(p.x, p.y, p.z + e) - d).normalize(); p.addScaledVector(n, offset - d);
  }
  grad(n, p.x, p.y, p.z);
  return p;
}
// March outward from an inner point until the field reaches `offset`.
function cast(origin, dir, offset, max = 0.7) {
  let lo = 0, hi = max;
  for (let r = 0; r <= max; r += 0.02) if (field(origin.x + dir.x * r, origin.y + dir.y * r, origin.z + dir.z * r) > offset) { hi = r; lo = Math.max(0, r - 0.02); break; }
  for (let i = 0; i < 12; i++) { const m = (lo + hi) / 2; if (field(origin.x + dir.x * m, origin.y + dir.y * m, origin.z + dir.z * m) > offset) hi = m; else lo = m; }
  return origin.clone().addScaledVector(dir, hi);
}

function sculpt() { // surface nets, then projected onto the true surface
  const h = 0.0275, ox = -0.44, oy = 0.17, oz = -0.68, nx = 33, ny = 50, nz = 57;
  const val = new Float32Array(nx * ny * nz), id = (i, j, k) => i + nx * (j + ny * k);
  for (let k = 0; k < nz; k++) for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) val[id(i, j, k)] = field(ox + i * h, oy + j * h, oz + k * h);
  const cell = new Int32Array(nx * ny * nz).fill(-1), pos = [], nor = [], idx = [], p = V3(), n = V3();
  const E = [[0, 1], [2, 3], [4, 5], [6, 7], [0, 2], [1, 3], [4, 6], [5, 7], [0, 4], [1, 5], [2, 6], [3, 7]], c = new Float32Array(8);
  for (let k = 0; k < nz - 1; k++) for (let j = 0; j < ny - 1; j++) for (let i = 0; i < nx - 1; i++) {
    let m = 0;
    for (let q = 0; q < 8; q++) { c[q] = val[id(i + (q & 1), j + (q >> 1 & 1), k + (q >> 2))]; if (c[q] < 0) m++; }
    if (m === 0 || m === 8) continue;
    let sx = 0, sy = 0, sz = 0, cnt = 0;
    for (const [a, b] of E) if (c[a] < 0 !== c[b] < 0) {
      const t = c[a] / (c[a] - c[b]);
      sx += mix(a & 1, b & 1, t); sy += mix(a >> 1 & 1, b >> 1 & 1, t); sz += mix(a >> 2, b >> 2, t); cnt++;
    }
    p.set(ox + (i + sx / cnt) * h, oy + (j + sy / cnt) * h, oz + (k + sz / cnt) * h);
    project(p, 0, n, 3);
    cell[id(i, j, k)] = pos.length / 3; pos.push(p.x, p.y, p.z); nor.push(n.x, n.y, n.z);
  }
  const quad = (a, b, d, e, flip) => flip ? idx.push(a, d, b, a, e, d) : idx.push(a, b, d, a, d, e);
  for (let k = 1; k < nz - 1; k++) for (let j = 1; j < ny - 1; j++) for (let i = 1; i < nx - 1; i++) {
    const s = val[id(i, j, k)] < 0;
    if (s !== val[id(i + 1, j, k)] < 0) quad(cell[id(i, j - 1, k - 1)], cell[id(i, j, k - 1)], cell[id(i, j, k)], cell[id(i, j - 1, k)], !s);
    if (s !== val[id(i, j + 1, k)] < 0) quad(cell[id(i - 1, j, k - 1)], cell[id(i - 1, j, k)], cell[id(i, j, k)], cell[id(i, j, k - 1)], !s);
    if (s !== val[id(i, j, k + 1)] < 0) quad(cell[id(i - 1, j - 1, k)], cell[id(i, j - 1, k)], cell[id(i, j, k)], cell[id(i - 1, j, k)], !s);
  }
  return { pos, nor, idx };
}

// Position along the neck for any rest-space point, relaxed over the mesh so that skinning has no seams.
function neckParams(mesh) {
  const n = mesh.pos.length / 3, t = new Float32Array(n), tmp = new Float32Array(n), cnt = new Uint8Array(n);
  for (let i = 0; i < n; i++) t[i] = closestT(mesh.pos[i * 3], mesh.pos[i * 3 + 1], mesh.pos[i * 3 + 2]);
  for (let it = 0; it < 14; it++) {
    tmp.fill(0); cnt.fill(0);
    for (let q = 0; q < mesh.idx.length; q += 3) for (let e = 0; e < 3; e++) {
      const a = mesh.idx[q + e], b = mesh.idx[q + (e + 1) % 3];
      tmp[a] += t[b]; cnt[a]++;
    }
    for (let i = 0; i < n; i++) if (t[i] < 0.93 && cnt[i]) t[i] = mix(t[i], tmp[i] / cnt[i], 0.6);
  }
  return t;
}
function closestT(x, y, z) {
  if (Math.hypot(x, y - HEAD_C.y, z - HEAD_C.z) < 0.26 && y > R3.y + 0.02) return 1;
  let bd = 9, bt = 0;
  for (let i = 0; i < NS; i++) {
    const a = neckPts[i], b = neckPts[i + 1], by = b.y - a.y, bz = b.z - a.z;
    const h = clamp(((y - a.y) * by + (z - a.z) * bz) / (by * by + bz * bz));
    const d = Math.hypot(x, y - a.y - by * h, z - a.z - bz * h);
    if (d < bd) { bd = d; bt = (i + h) / NS; }
  }
  return bt;
}
function addSkin(geo, tOf) {
  const n = geo.attributes.position.count, si = new Uint16Array(n * 4), sw = new Float32Array(n * 4);
  for (let i = 0; i < n; i++) {
    const f = clamp(tOf(i)) * NB, k = Math.min(NB - 1, Math.floor(f));
    si[i * 4] = k; si[i * 4 + 1] = k + 1; sw[i * 4] = 1 - (f - k); sw[i * 4 + 1] = f - k;
  }
  geo.setAttribute('skinIndex', new THREE.BufferAttribute(si, 4)); geo.setAttribute('skinWeight', new THREE.BufferAttribute(sw, 4));
  return geo;
}

/* ---------------------------------------------------------------- geometry helpers */
function geom(pos, nor, idx, color, uv) {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setIndex(idx);
  if (nor) g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3)); else g.computeVertexNormals();
  if (color) g.setAttribute('color', new THREE.Float32BufferAttribute(color, 3));
  if (uv) g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  return g;
}
function paint(g, c) { // c: colour or (x, y, z, i) => Color
  const p = g.attributes.position, a = new Float32Array(p.count * 3), fn = typeof c === 'function' ? c : null, k = fn ? null : col(c);
  for (let i = 0; i < p.count; i++) (fn ? fn(p.getX(i), p.getY(i), p.getZ(i), i) : k).toArray(a, i * 3);
  g.setAttribute('color', new THREE.BufferAttribute(a, 3)); g.deleteAttribute('uv');
  return g;
}
const ball = (r, x, y, z, c, sx = 1, sy = 1, sz = 1, w = 14, h = 10) => paint(new THREE.SphereGeometry(r, w, h).scale(sx, sy, sz).translate(x, y, z), c);
function loft(path, rad, seg, color) { // path [[x,y,z]], rad [[rx,ry]]; cross-section x axis stays horizontal
  const pos = [], idx = [], cs = [], T = V3(), X = V3(), N = V3(), n = path.length, up = V3(0, 1, 0);
  for (let i = 0; i < n; i++) {
    const a = path[Math.max(0, i - 1)], b = path[Math.min(n - 1, i + 1)];
    T.set(b[0] - a[0], b[1] - a[1], b[2] - a[2]).normalize();
    if (Math.abs(T.y) > 0.95) X.set(1, 0, 0); else X.crossVectors(up, T).normalize();
    N.crossVectors(T, X).normalize();
    for (let j = 0; j < seg; j++) {
      const t = j / seg * TAU, c = Math.cos(t) * rad[i][0], s = Math.sin(t) * rad[i][1];
      pos.push(path[i][0] + X.x * c + N.x * s, path[i][1] + X.y * c + N.y * s, path[i][2] + X.z * c + N.z * s);
      color(i / (n - 1), s, j).toArray(cs, cs.length);
      if (i < n - 1) { const q = i * seg + j, r = i * seg + (j + 1) % seg; idx.push(q, r, q + seg, r, r + seg, q + seg); }
    }
  }
  return geom(pos, null, idx, cs);
}
function tubeAlong(pts, r, closed, c, seg = 6) {
  return paint(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts, closed), pts.length * 2, r, seg, closed), c);
}
/* ---------------------------------------------------------------- toy feathers */
// Every feather is a solid, softly pillowed leaf. Parameters: y from quill (0) to tip (1), x across (-1..1).
const leafK = y => (y < 0.7 ? mix(0.24, 1, smooth(0, 0.7, y)) : Math.sqrt(Math.max(0, 1 - ((y - 0.7) / 0.3) ** 2)));
function leafGrid(rows, cols) {
  const m = Math.floor(rows * 0.5), P = [], idx = [], W = cols + 1;
  for (const side of [1, -1]) for (let i = 0; i <= rows; i++) for (let j = 0; j <= cols; j++) {
    const y = i <= m ? 0.7 * i / m : 0.7 + 0.3 * Math.sin((i - m) / (rows - m) * Math.PI / 2), x = Math.sin((j / cols - 0.5) * Math.PI);
    const tip = smooth(0.7, 1, y), body = Math.sqrt(Math.max(0, 1 - x * x)), k = leafK(y);
    // half width, y, pillow height, normal across, normal along, normal out
    const nx = x * 0.95, ny = tip * tip * 0.85, nz = Math.sqrt(Math.max(0.03, 1 - 0.9 * x * x)) * (1 - 0.6 * tip * tip);
    P.push({ side, x, y, k: x * k * 0.5, h: body * Math.sqrt(k) * mix(0.6, 1, smooth(0, 0.4, y)), nx, ny, nz: nz * side });
    if (i < rows && j < cols) { const a = (side > 0 ? 0 : (rows + 1) * W) + i * W + j, b = a + W; if (side > 0) idx.push(a, a + 1, b, a + 1, b + 1, b); else idx.push(a, b, a + 1, a + 1, b, b + 1); }
  }
  return { P, idx };
}
function solidLeaf(rows, cols, colour, curl = 0.12) { // static, unit length and width, thickness on z
  const { P, idx } = leafGrid(rows, cols), pos = [], nor = [], cs = [];
  for (const p of P) { pos.push(p.k, p.y, p.side * p.h * 0.5 - curl * p.y * p.y); nor.push(p.nx, p.ny, p.nz); colour(p.x, p.y, p.k * 2).toArray(cs, cs.length); }
  return geom(pos, nor, idx, cs);
}
// Fan feather paint, computed per texel so that the rims follow the outline exactly. Tip at v = 1.
function featherMaps() {
  const W = 256, H = 768, A = 0.33, d = new Uint8Array(W * H * 4), b = new Uint8Array(W * H * 4), c = new THREE.Color();
  const DEEP = col('#035a40'), GREEN = col('#068c50'), LIME = col('#4fb83c'), GOLD = col('#f0b429'), CREAM = col('#ffd888'), TEAL = col('#06a3b8'), BLUE = col('#080f86');
  const aa = (e, x, w = 0.05) => smooth(e + w, e - w, x);
  for (let j = 0; j < H; j++) for (let i = 0; i < W; i++) {
    const y = (j + 0.5) / H, x = (i + 0.5) / W * 2 - 1, k = leafK(y), px = x * k * 0.5 * A, py = y - 0.7;
    const ax = 0.086, ay = py < 0 ? 0.158 : 0.132, pinch = py < 0 ? 1 + 1.6 * -py : 1; // teardrop, pointed to the quill
    const e = Math.hypot(px * pinch / ax, py / ay), notch = Math.atan2(px, 0.02 - py), q = Math.hypot(px / 0.042, (py - 0.008) / 0.062) / (1 - 0.14 * Math.exp(-((notch / 0.4) ** 2))); // heart, notched towards the quill
    const edge = Math.max(Math.abs(x), smooth(0.9, 1, y)), vein = Math.sin((y * 34 - Math.abs(px) * 120) * 2) * smooth(1.25, 1.5, e);
    c.copy(GREEN).lerp(LIME, 0.35 * smooth(1.9, 1.2, e)).lerp(DEEP, 0.75 * smooth(0.72, 0.98, edge) + 0.4 * smooth(0.4, 0, y)).multiplyScalar(1 + 0.05 * vein);
    c.lerp(LIME, aa(1.27, e)).lerp(GOLD, aa(1.12, e)).lerp(CREAM, aa(0.94, e)).lerp(TEAL, aa(1.45, q, 0.07)).lerp(BLUE, aa(1, q, 0.06));
    c.convertLinearToSRGB(); const o = (j * W + i) * 4; d[o] = c.r * 255; d[o + 1] = c.g * 255; d[o + 2] = c.b * 255; d[o + 3] = 255;
    const h = 0.4 + 0.22 * smooth(1.3, 1.02, e) - 0.1 * smooth(0.98, 0.8, e) + 0.3 * smooth(1.25, 0.7, q) + 0.018 * vein + 0.12 * smooth(0.12, 0, Math.abs(px) / 0.05) * smooth(1.2, 1.5, e);
    b[o] = b[o + 1] = b[o + 2] = clamp(h) * 255; b[o + 3] = 255;
  }
  const tex = (a, srgb) => { const t = new THREE.DataTexture(a, W, H, THREE.RGBAFormat); if (srgb) t.colorSpace = THREE.SRGBColorSpace; t.generateMipmaps = true; t.minFilter = THREE.LinearMipmapLinearFilter; t.magFilter = THREE.LinearFilter; t.anisotropy = 8; t.needsUpdate = true; return t; };
  return { map: tex(d, true), bump: tex(b) };
}

/* ---------------------------------------------------------------- colours */
const C = { royal: col('#0c28b8'), teal: col('#0680b0'), green: col('#05824f'), lime: col('#149a56'), gold: col('#f08a12'), deep: col('#045c48') };
const _c = new THREE.Color();
function plumage(x, y, z, t, out = _c) {
  out.copy(C.green).lerp(C.lime, 0.45 * smooth(0.05, 0.4, z) * smooth(0.95, 0.6, y)).lerp(C.deep, 0.6 * smooth(0.5, 0.27, y));
  out.lerp(C.gold, smooth(-0.36, -0.46, z));
  const up = smooth(0.74, 0.9, y + 0.12 * (z - 0.2)) * smooth(-0.02, 0.2, z);
  return out.lerp(C.teal, up).lerp(C.royal, smooth(0.86, 1.0, y + 0.1 * (z - 0.3)) * smooth(-0.03, 0.27, z));
}

/* ================================================================ build */
export function createPeacock() {
  const group = new THREE.Group(), turn = new THREE.Group(), rig = new THREE.Group();
  group.name = 'paravani'; group.add(turn); turn.add(rig);
  const saddle = new THREE.Object3D(); saddle.position.set(0, 1.0, -0.05); rig.add(saddle);

  const vinyl = o => new THREE.MeshPhysicalMaterial({ vertexColors: true, metalness: 0, roughness: 0.45, clearcoat: 0.3, clearcoatRoughness: 0.32, ...o });
  const mToy = vinyl(), mGloss = vinyl({ roughness: 0.4, clearcoat: 0.25, clearcoatRoughness: 0.1, envMapIntensity: 0.3 });
  // breast and back: broad, very shallow scallops
  const mBody = vinyl();
  mBody.onBeforeCompile = s => {
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vRest;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvRest = position;');
    s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>
      varying vec3 vRest;
      float row(vec2 p, float r) { p.x += 0.5 * mod(r, 2.0); vec2 f = vec2(fract(p.x) - 0.5, p.y - r); float d = length(vec2(f.x, max(f.y, 0.0) * 0.0 + (f.y - 1.0) * 0.62)); return smoothstep(0.66, 0.5, d) * (1.0 - 0.45 * clamp(f.y, 0.0, 1.0)); }
      float reliefH(vec3 p) { vec2 q = vec2(atan(p.x, p.z + 0.05) * 3.5, p.y * 9.0); float r = floor(q.y); float m = smoothstep(0.92, 0.76, p.y) * smoothstep(0.3, 0.42, p.y) * smoothstep(-0.38, -0.2, p.z);
        return m * max(row(q, r), 0.9 * row(q, r - 1.0)); }`)
      .replace('#include <color_fragment>', '#include <color_fragment>\nfloat dh = reliefH(vRest); diffuseColor.rgb *= 0.95 + 0.12 * dh;')
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
        { vec3 sx = dFdx(-vViewPosition), sy = dFdy(-vViewPosition), r1 = cross(sy, normal), r2 = cross(normal, sx); float dt = dot(sx, r1);
          normal = normalize(abs(dt) * normal - 0.006 * sign(dt) * ((reliefH(vRest + dFdx(vRest)) - dh) * r1 + (reliefH(vRest + dFdy(vRest)) - dh) * r2)); }`);
  };

  /* ---- skeleton */
  const bones = []; for (let i = 0; i <= NB; i++) { const b = new THREE.Bone(); b.matrixAutoUpdate = false; bones.push(b); rig.add(b); }
  const headBone = bones[NB];
  const n1 = V3(), n2 = V3(), n3 = V3(), headQ = new THREE.Quaternion(), headE = new THREE.Euler(0, 0, 0, 'YXZ');
  const _t = V3(), _x = V3(), _z = V3(), _p = V3(), _m = new THREE.Matrix4(), ONE = V3(1, 1, 1), UP = V3(0, 1, 0);
  function setNeck(yaw) {
    for (let k = 1; k < NB; k++) {
      const t = k / NB, a = yaw * t * t;
      bezier(_p, P0, n1, n2, n3, t); bezierTan(_t, P0, n1, n2, n3, t);
      _x.set(Math.cos(a), 0, -Math.sin(a)).addScaledVector(_t, -(Math.cos(a) * _t.x - Math.sin(a) * _t.z)).normalize();
      _z.crossVectors(_x, _t);
      bones[k].matrix.makeBasis(_x, _t, _z).setPosition(_p); bones[k].matrixWorldNeedsUpdate = true;
    }
    headBone.matrix.compose(n3, headQ, ONE); headBone.matrixWorldNeedsUpdate = true;
  }
  n1.copy(R1); n2.copy(R2); n3.copy(R3); setNeck(0); group.updateMatrixWorld(true);

  /* ---- body */
  {
    const sc = sculpt(), tv = neckParams(sc), bc = new Float32Array(tv.length * 3);
    for (let i = 0; i < tv.length; i++) plumage(sc.pos[i * 3], sc.pos[i * 3 + 1], sc.pos[i * 3 + 2], tv[i]).toArray(bc, i * 3);
    const body = new THREE.SkinnedMesh(addSkin(geom(sc.pos, sc.nor, sc.idx, bc), i => tv[i]), mBody);
    rig.add(body); body.bind(new THREE.Skeleton(bones), new THREE.Matrix4()); body.frustumCulled = false;
  }

  /* ---- soft saddle pad with a piped edge, and the orange-gold tail base */
  {
    const parts = [], pos = [], idx = [], cs = [], RINGS = 12, SEG = 48, RED = col('#d8213c'), PIPE = col('#f7b52c'), q = V3(), n = V3();
    for (let r = 0; r <= RINGS; r++) for (let k = 0; k < SEG; k++) {
      const f = r / RINGS, a = k / SEG * TAU, ca = Math.cos(a), sa = Math.sin(a), sq = 1 / Math.pow(ca ** 4 + sa ** 4, 0.25);
      q.set(ca * sq * f * 0.2, 0.98, -0.06 + sa * sq * f * 0.165);
      project(q, f > 0.99 ? -0.012 : 0.026 * Math.sqrt(1 - f ** 5) + (f > 0.8 ? 0.012 * Math.sin((f - 0.8) / 0.2 * Math.PI) : 0), n, 3);
      pos.push(q.x, q.y, q.z); (f > 0.8 ? PIPE : RED).toArray(cs, cs.length);
      if (r < RINGS) { const a0 = r * SEG + k, a1 = r * SEG + (k + 1) % SEG; idx.push(a0, a1, a0 + SEG, a1, a1 + SEG, a0 + SEG); }
    }
    parts.push(geom(pos, null, idx, cs));
    const A = col('#f28a12'), B = col('#ffc23a'), lobe = () => solidLeaf(10, 6, (x, y) => _c.copy(A).lerp(B, smooth(0.35, 1, y)));
    for (const [a, len, w, tilt, dz] of [[0, 0.34, 0.2, 0.55, 0], [-0.75, 0.33, 0.19, 0.6, 0.015], [0.75, 0.33, 0.19, 0.6, 0.015], [-1.5, 0.3, 0.18, 0.62, 0.03], [1.5, 0.3, 0.18, 0.62, 0.03]]) {
      const d = V3(Math.sin(a) * tilt, -Math.cos(a) * tilt, -0.85).normalize(), out = V3(Math.sin(a), -Math.cos(a), 0), x = V3().crossVectors(d, out).normalize(), z = V3().crossVectors(x, d);
      parts.push(lobe().scale(w, len, 0.075).applyMatrix4(new THREE.Matrix4().makeBasis(x, d, z).setPosition(out.x * 0.075, 0.655 + out.y * 0.075, -0.43 + dz)));
    }
    rig.add(new THREE.Mesh(mergeGeometries(parts), mToy));
  }

  /* ---- head: everything here lives in skull space (origin at the skull joint) */
  const hc = HEAD_C.clone().sub(R3), eyes = [], jaw = new THREE.Object3D(), crest = new THREE.Object3D();
  {
    const BLUE = col('#1230c0'), LASH = col('#060a30'), WHITE = col('#fffdf8'), INK = col('#070405'), BROWN = col('#5a2a10'), RIM = col('#0a1a86');
    const E = 0.101;
    for (const s of [-1, 1]) {
      const a = cast(HEAD_C, V3(s * 0.76, 0.12, 0.64).normalize(), 0, 0.5), n = grad(V3(), a.x, a.y, a.z), gaze = n.clone().add(V3(0, 0.0, 0.12)).normalize();
      const pivot = new THREE.Object3D(), xA = V3().crossVectors(UP, gaze).normalize(), yA = V3().crossVectors(gaze, xA);
      pivot.position.copy(a).addScaledVector(n, -0.022).sub(R3); pivot.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(xA, yA, gaze)); pivot.scale.set(1, 1.04, 0.52);
      // painted ball, iris a touch towards the beak
      const ix = -s * 0.1, iy = 0.02, ball0 = paint(new THREE.SphereGeometry(E, 40, 32).rotateX(Math.PI / 2), (x, y, z) => {
        const r = Math.hypot(x / E - ix, y / E - iy), o = Math.hypot(x, y) / E;
        if (z < 0) return _c.copy(RIM);
        return _c.copy(INK).lerp(BROWN, smooth(0.34, 0.44, r) * (0.7 + 0.3 * smooth(0.3, -0.5, y / E))).lerp(INK, smooth(0.5, 0.54, r)).lerp(WHITE, smooth(0.56, 0.6, r)).lerp(RIM, smooth(0.93, 0.97, o));
      });
      const at = (x, y, r, c) => ball(r, 0, 0, 0, c, 1, 1, 0.22, 14, 10).translate(x * E, y * E, Math.sqrt(Math.max(0, 1 - x * x - y * y)) * E);
      pivot.add(new THREE.Mesh(mergeGeometries([ball0, at(ix + 0.17, 0.24, 0.0185, '#ffffff'), at(ix - 0.18, -0.2, 0.009, '#ffe9d0')]), mGloss));
      const lid = new THREE.Mesh(paint(new THREE.SphereGeometry(E * 1.075, 32, 20, 0, TAU, 0, Math.PI / 2), (x, y) => _c.copy(y < E * 0.2 ? LASH : BLUE)), mToy);
      const hinge = new THREE.Object3D(); hinge.rotation.z = -s * 0.08; hinge.add(lid); pivot.add(hinge); headBone.add(pivot); eyes.push(lid);
    }
    const Y1 = col('#ffc21f'), Y2 = col('#f59a12'), horn = f => _c.copy(Y2).lerp(Y1, smooth(0, 0.35, f)).lerp(Y2, 0.55 * smooth(0.75, 1, f)), z0 = hc.z + HR * 0.86, y0 = hc.y - 0.045, matte = [];
    const up = [], ur = []; for (let i = 0; i <= 16; i++) { const f = i / 16, k = Math.sqrt(1 - f ** 2.3); up.push([0, y0 + 0.022 - 0.098 * f ** 2.2, z0 + 0.158 * Math.sin(f * 1.45) / Math.sin(1.45)]); ur.push([0.071 * k * mix(1, 0.75, f) + 0.001, 0.06 * k + 0.001]); }
    matte.push(loft(up, ur, 20, horn));
    for (const s of [-1, 1]) matte.push(ball(0.0075, s * 0.03, y0 + 0.066, z0 + 0.052, '#b8640a', 1, 0.8, 1.3, 10, 8));
    matte.push(ball(0.05, 0, y0 - 0.014, z0 + 0.022, '#a8182c', 1, 0.8, 1.1));
    jaw.position.set(0, y0 - 0.02, z0 - 0.015);
    const lo = [], lr = []; for (let i = 0; i <= 10; i++) { const f = i / 10, k = Math.sqrt(1 - f ** 2.4); lo.push([0, -0.018 - 0.006 * f, f * 0.118]); lr.push([0.05 * k + 0.001, 0.03 * k + 0.001]); }
    jaw.add(new THREE.Mesh(loft(lo, lr, 16, horn), mToy)); headBone.add(jaw);
    // three ball-tipped crest feathers
    const cr = []; crest.position.set(0, hc.y + HR * 0.93, hc.z - 0.015);
    for (const [x, z, L] of [[0, 0.055, 0.135], [-0.095, -0.03, 0.115], [0.095, -0.03, 0.115]]) {
      const b = V3(x * 0.2, -0.01, z * 0.2), e = V3(x, L, z), m = V3(x * 0.42, L * 0.55, z * 0.42);
      cr.push(paint(new THREE.TubeGeometry(new THREE.CatmullRomCurve3([b, m, e]), 8, 0.0105, 8), '#1c4be0'), ball(0.046, x * 1.08, L + 0.02, z * 1.08, '#1537cf', 1, 1, 1, 20, 14));
    }
    crest.add(new THREE.Mesh(mergeGeometries(cr), mToy)); headBone.add(crest, new THREE.Mesh(mergeGeometries(matte), mToy));
  }

  /* ---- legs: short, red, chubby toes */
  const L1 = 0.19, L2 = 0.2, SOLE = 0.045, HIP = V3(0.15, 0.4, 0.0), legs = [];
  {
    const GR = col('#07804e'), RD = col('#e02a34'), OR = col('#f2662a');
    const tp = [], tr = []; for (let i = 0; i <= 10; i++) { const f = i / 10, k = mix(0.105, 0.036, smooth(0.1, 1, f)) * Math.sqrt(1 - (1 - Math.min(1, f * 3 + 0.05)) ** 2); tp.push([0, -0.05 + f * (L1 + 0.05), 0]); tr.push([k, k]); }
    const thighG = loft(tp, tr, 16, f => _c.copy(GR).lerp(OR, smooth(0.7, 0.95, f)));
    const shinG = mergeGeometries([loft([[0, 0, 0], [0, L2 * 0.5, 0], [0, L2, 0]], [[0.034, 0.034], [0.027, 0.027], [0.034, 0.034]], 14, f => _c.copy(RD).lerp(OR, f)), ball(0.036, 0, L2, 0, OR)]);
    const toes = [ball(0.05, 0, -0.004, 0.0, RD, 1, 0.8, 1, 18, 12)];
    for (const [a, r, d] of [[-0.62, 0.036, 0.085], [0, 0.04, 0.1], [0.62, 0.036, 0.085], [Math.PI, 0.03, 0.055]]) toes.push(ball(r, 0, 0, 0, RD, 0.92, 0.82, 1.45, 18, 12).translate(0, 0.82 * r - SOLE + 0.001, d).rotateY(a));
    const footG = mergeGeometries(toes);
    for (const s of [-1, 1]) {
      const leg = { s, thigh: new THREE.Mesh(thighG, mToy), shin: new THREE.Mesh(shinG, mToy), foot: new THREE.Mesh(footG, mToy), f: V3(), pitch: 0 };
      turn.add(leg.thigh, leg.shin, leg.foot); legs.push(leg);
    }
  }
  const _h = V3(), _k = V3(), _d = V3(), _b = V3();
  function solveLeg(l) {
    _h.set(HIP.x * l.s, HIP.y, HIP.z).applyMatrix4(rig.matrix);
    _d.subVectors(l.f, _h); let d = _d.length(); _d.divideScalar(d);
    if (d > L1 + L2 - 0.004) { d = L1 + L2 - 0.004; l.f.copy(_h).addScaledVector(_d, d); }
    const a = (d * d + L1 * L1 - L2 * L2) / (2 * d), h = Math.sqrt(Math.max(0, L1 * L1 - a * a));
    _b.set(l.s * 0.12, 0, -1).addScaledVector(_d, -(l.s * 0.12 * _d.x - _d.z)).normalize();
    _k.copy(_h).addScaledVector(_d, a).addScaledVector(_b, h);
    l.thigh.position.copy(_h); l.thigh.quaternion.setFromUnitVectors(UP, _t.subVectors(_k, _h).normalize());
    l.shin.position.copy(l.f); l.shin.quaternion.setFromUnitVectors(UP, _t.subVectors(_k, l.f).normalize());
    l.foot.position.copy(l.f); l.foot.rotation.set(l.pitch, l.s * 0.16, 0);
  }


  /* ---- wings: a round red shield, red coverts, orange-gold flight feathers */
  const red = [], gold = []; // the shield is a smooth pebble
  const ARM_O = [[0, 0], [0.16, 0.03], [0.34, -0.05], [0.5, 0.02]];
  const armAt = (arm, u, k) => { const f = clamp(u) * 3, i = Math.min(2, Math.floor(f)); return mix(arm[i][k], arm[i + 1][k], f - i); };
  // Folded pose: each feather is laid on the flank between two points of the body surface.
  const tuck = (d, z0, y0, len, down, off) => {
    const a = V3(0.4, y0, z0), b = V3(0.4, y0 - Math.sin(down) * len, z0 - Math.cos(down) * len), na = V3(), nb = V3();
    project(a, off, na, 6); project(b, off, nb, 6);
    d.fP = a; d.fL = b.sub(a).normalize(); d.fN = na.add(nb).normalize(); d.lenF = len;
  };
  const defW = (list, u, len, width, th, layer, aO, back) => list.push({ len, width, th, layer, aO, oa: armAt(ARM_O, u, 0), ob: armAt(ARM_O, u, 1) + back });
  for (let i = 0; i < 5; i++) { const k = i / 4; defW(gold, 0.66 + 0.34 * k, 0.42 - 0.03 * k, 0.17, 0.05, -0.006 - k * 0.01, mix(0.3, 1.22, k), 0.03); }
  for (let i = 0; i < 4; i++) { const k = i / 3; defW(gold, 0.08 + 0.5 * k, mix(0.33, 0.4, k), 0.18, 0.05, -k * 0.008, mix(-0.12, 0.2, k), 0.04); }
  for (let i = 0; i < 5; i++) { const k = i / 4; defW(red, 0.1 + 0.85 * k, 0.27, 0.18, 0.055, 0.014 - k * 0.006, mix(-0.05, 1.05, k * k), 0.0); }
  gold.sort((p, q) => p.oa - q.oa); const shield = []; defW(shield, 0.5, 0.42, 0.42, 0.15, 0.004, 0.1, -0.08);
  gold.forEach((d, i) => { const k = i / (gold.length - 1); tuck(d, 0.04, 0.69, 0.43 - 0.05 * (2 * k - 1) ** 2, mix(-0.5, 0.85, k), 0.028 + 0.004 * (i % 2)); });
  red.forEach((d, i) => { const k = i / (red.length - 1); tuck(d, 0.04, 0.69, 0.315, mix(-0.62, 0.98, k), 0.045 + 0.004 * (i % 2)); });
  tuck(shield[0], 0.17, 0.735, 0.4, 0.2, 0.035);
  const RA = col('#c8142e'), RB = col('#d91c36'), RC = col('#ff7a5c'), GA = col('#e8461e'), GB = col('#ffbe34');
  const wingMeshes = [[gold, solidLeaf(12, 6, (x, y) => _c.copy(GA).lerp(GB, smooth(0.4, 0.8, y)))], [red, solidLeaf(12, 8, (x, y) => _c.copy(RA).lerp(RB, smooth(0.1, 0.7, y)).lerp(RC, 0.75 * smooth(0.86, 0.97, y)))], [shield, paint(new THREE.SphereGeometry(0.5, 32, 22), () => RB).translate(0, 0.5, 0)]].map(([defs, g]) => {
    const im = new THREE.InstancedMesh(g, mToy, defs.length * 2); im.instanceMatrix.setUsage(THREE.DynamicDrawUsage); im.frustumCulled = false; rig.add(im); return { im, defs };
  });
  const wA = V3(), wB = V3(), wN = V3(), wL = V3(), wW = V3(), wP = V3();
  function setWings(open, flap, bend, flutter) {
    wA.set(Math.cos(flap), Math.sin(flap), 0); wB.set(0, 0, -1); wN.crossVectors(wA, wB);
    const bn = bend * open;
    for (const { im, defs } of wingMeshes) {
      for (let i = 0; i < defs.length; i++) {
        const d = defs[i], a = d.oa, b = d.ob, an = d.aO + flutter * Math.sin(i * 2.1 + time * 38) * 0.035;
        wL.copy(wB).multiplyScalar(Math.cos(an)).addScaledVector(wA, Math.sin(an)).addScaledVector(wN, 2 * bn * a * Math.sin(an)).normalize();
        wP.set(0.22, 0.78, -0.12).addScaledVector(wA, a).addScaledVector(wB, b).addScaledVector(wN, d.layer + 0.022 + bn * a * a);
        wP.lerp(d.fP, 1 - open); wL.lerp(d.fL, 1 - open).normalize(); _x.copy(wN).lerp(d.fN, 1 - open);
        _x.addScaledVector(wL, -_x.dot(wL)).normalize();
        for (let s = 0; s < 2; s++) {
          if (s) { wP.x *= -1; wL.x *= -1; _x.x *= -1; }
          wW.crossVectors(wL, _x);
          _m.makeBasis(_t.copy(wW).multiplyScalar(d.width), _d.copy(wL).multiplyScalar(mix(d.lenF || d.len, d.len, open)), _z.copy(_x).multiplyScalar(d.th)).setPosition(wP);
          im.setMatrixAt(i * 2 + s, _m);
        }
      }
      im.instanceMatrix.needsUpdate = true;
    }
  }

  /* ---- fan: 22 broad solid feathers, each bent along its length */
  const FL = 1.4, F = [], grid = leafGrid(24, 10), GN = grid.P.length, ROWN = 25, COLN = 11;
  // count, length, width, half-range of the open fan, half-range of the folded bundle
  [[10, 1.4, 0.42, 1.74, 1], [7, 1.04, 0.37, 1.56, 0.85], [5, 0.7, 0.3, 1.26, 0.6]].forEach(([n, len, width, range, fold], li) => {
    for (let i = 0; i < n; i++) { const lane = i / (n - 1) * 2 - 1; const col0 = [0.85 * Math.round(lane * 1.2), 0.45 * Math.sign(lane), 0][li]; F.push({ li, lane, fl: col0, col: col0, gap: Math.abs(lane * fold - col0), th: lane * range, len: len * (1 - 0.06 * lane * lane), w: width, ph: hash(i * 3.3 + li) * TAU, delay: 0.6 * Math.abs(lane) + 0.25 * li, alt: (i % 2 ? 1 : -1) * 0.018 }); }
  });
  for (const f of F) f.rank = F.filter(g => g.li === f.li && g.col === f.col && (g.gap < f.gap - 1e-6 || (Math.abs(g.gap - f.gap) < 1e-6 && g.lane < f.lane))).length;
  const tpos = new Float32Array(F.length * GN * 3), tnor = new Float32Array(F.length * GN * 3), rootP = V3(0, 0.72, -0.47);
  let trainGeo;
  {
    const uv = new Float32Array(F.length * GN * 2), idx = []; let q = 0;
    F.forEach((f, n) => { for (const p of grid.P) { uv[q++] = 0.5 + 0.5 * p.x; uv[q++] = p.y; } for (const i of grid.idx) idx.push(n * GN + i); });
    trainGeo = new THREE.BufferGeometry();
    trainGeo.setAttribute('position', new THREE.BufferAttribute(tpos, 3).setUsage(THREE.DynamicDrawUsage)); trainGeo.setAttribute('normal', new THREE.BufferAttribute(tnor, 3).setUsage(THREE.DynamicDrawUsage));
    trainGeo.setAttribute('uv', new THREE.BufferAttribute(uv, 2)); trainGeo.setIndex(idx);
    const maps = featherMaps(), mesh = new THREE.Mesh(trainGeo, vinyl({ vertexColors: false, map: maps.map, bumpMap: maps.bump, bumpScale: 5, color: col('#dcdcdc'), roughness: 0.5, clearcoat: 0.18 }));
    mesh.frustumCulled = false; turn.add(mesh);
  }
  const dF = V3(), dO = V3(), dir = V3(), nF = V3(), nrm = V3(), rt = V3(), pp = V3(), openS = { lift: 0, spread: 0 };
  function trainFrame(lane, th, s, ph, tr) { // direction and display normal at arc length s
    const f = s / FL, sw = mix(tr.sway, tr.swayTip, f), a = th * (openS.spread + tr.over * 0.5 * openS.lift) + tr.lean * (0.4 + 0.6 * f) + tr.rustle * Math.sin(time * 2.1 + ph) * 0.014 + tr.shiver * Math.sin(time * 40 + ph * 3) * 0.02 + sw * 0.16 * f;
    const wave = tr.stream * Math.sin(s * 3.2 - time * 6 + lane * 0.8);
    const pitch = mix(0.12 + 0.62 * Math.sin(Math.min(1, f * 1.1) * Math.PI) + 0.12 * lane * lane, 0.08 + 0.12 * wave + 0.08 * lane * lane, tr.stream) + mix(tr.droop, tr.droopTip, f);
    const yaw = lane * mix(0.34, 0.4, tr.stream) * (1 - 0.55 * f) + sw * f * 0.6 + 0.012 * tr.rustle * Math.sin(time * 1.7 + ph);
    dF.set(Math.sin(yaw), -Math.sin(pitch), -Math.cos(pitch) * Math.cos(yaw)); nF.set(lane * 0.35, 1, 0).normalize();
    dO.set(Math.sin(a), Math.cos(a), -0.32 + 0.62 * f - tr.back * (0.5 + 0.5 * f) - (sw * f * 0.12 + tr.droopTip * f * 0.8) + 0.012 * tr.rustle * Math.sin(time * 1.4 + ph + s * 2)).normalize();
    dir.copy(dF).multiplyScalar(1 - openS.lift).addScaledVector(dO, openS.lift).normalize();
    nrm.copy(nF).multiplyScalar(1 - openS.lift); nrm.z += openS.lift;
    rt.crossVectors(dir, nrm).normalize(); nrm.crossVectors(rt, dir);
  }
  function setTrain(tr) {
    let e = 0;
    for (let n = 0; n < F.length; n++) {
      const f = F[n], p = clamp(fan * 1.4 - 0.4 * f.delay); openS.lift = smooth(0, 0.8, p); openS.spread = smooth(0.12, 1, p);
      const up = openS.lift, dn = 1 - up, k = 0.2 + f.li * 0.04 + 0.03 * (1 - Math.abs(f.fl)) - 0.03 * f.rank;
      // folded: stacked like tiles, centre on top; open: a small arc on the tail base, short feathers in front
      const lay = 0.05 * f.li + 0.03 * (1 - Math.abs(f.fl)) - 0.024 * f.rank;
      pp.set(f.fl * 0.05 * dn + Math.sin(f.th) * 0.06 * up, (lay * 1.6 - 0.03 * f.fl * f.fl) * dn + Math.cos(f.th) * 0.06 * up, (0.062 * f.li + f.alt) * up + 0.13 * f.li * dn).add(tr.root);
      const wd = f.w * mix(0.8 - 0.06 * f.rank, 1, up), len = f.len * mix(0.72 - 0.04 * f.rank, 1, up), th = 0.036 * mix(0.55, 1, up); let py = 0;
      for (let i = 0; i < ROWN; i++) {
        const y = grid.P[i * COLN].y; trainFrame(f.fl, f.th, y * len, f.ph, tr);
        if (i) pp.addScaledVector(dir, (y - py) * len); py = y;
        const cy = pp.y < k ? k - 0.09 + 0.09 * Math.exp((pp.y - k) / 0.09) : pp.y;
        for (let side = 0; side < 2; side++) for (let j = 0; j < COLN; j++) {
          const vi = side * GN / 2 + i * COLN + j, g = grid.P[vi], x = g.k * wd, z = g.side * g.h * th + 0.28 * x * x * (2 * up - 1); e = (n * GN + vi) * 3;
          tpos[e] = pp.x + rt.x * x + nrm.x * z; tpos[e + 1] = Math.max(0.006, cy + rt.y * x + nrm.y * z); tpos[e + 2] = pp.z + rt.z * x + nrm.z * z;
          tnor[e] = rt.x * g.nx + dir.x * g.ny + nrm.x * g.nz; tnor[e + 1] = rt.y * g.nx + dir.y * g.ny + nrm.y * g.nz; tnor[e + 2] = rt.z * g.nx + dir.z * g.ny + nrm.z * g.nz;
        }
      }
    }
    trainGeo.attributes.position.needsUpdate = trainGeo.attributes.normal.needsUpdate = true;
  }

  /* ================================================================ animation */
  let time = 0, fan = 0, gait = 0, beat = 0, blinkAt = 1.7, blink = 0;
  const w = { idle: 1, walk: 0, fly: 0, dance: 0, sleep: 0 };
  const look = { x: 0, y: 0 }, glance = { x: 0, y: 0, r: 0 }, spd = { v: 0 };
  const act = { call: { t: -1, dur: 1.9 }, hop: { t: -1, dur: 0.8 }, peck: { t: -1, dur: 2.0 } };
  const tail = { root: V3(), rustle: 1, shiver: 0, stream: 0, droop: 0, droopTip: 0, sway: 0, swayTip: 0, lean: 0, over: 0, back: 0 };
  const lag = { crest: 0, crestV: 0, prevY: 1.06 };
  // follow-through: light springs, the tip softer than the base so that motion travels down the train
  const spring = (k, c) => ({ x: 0, v: 0, k, c });
  const run = (s, target, dt) => { s.v += ((target - s.x) * s.k - s.v * s.c) * dt; s.x += s.v * dt; return s.x; };
  const sp = { yawA: spring(60, 9), yawB: spring(24, 4.2), yA: spring(150, 15), yB: spring(60, 7), lean: spring(70, 6), fan: spring(15, 5.6) };
  const phase = (a, b, c, d, t) => smooth(a, b, t) * (1 - smooth(c, d, t));
  const N7 = new Float32Array(7), rigInv = new THREE.Matrix4(), tgt = V3(), PIV = V3(0, 0.5, -0.03);

  function update(dt, state) {
    dt = Math.min(dt, 0.05); time += dt;
    const mode = w[state.mode] === undefined ? 'idle' : state.mode;
    for (const m of MODES) w[m] = damp(w[m], m === mode ? 1 : 0, 4.2, dt);
    const { walk: W, fly: Y, dance: D, sleep: S } = w, awake = 1 - S;
    look.x = damp(look.x, state.look ? clamp(state.look.x, -1, 1) : 0, 6, dt); look.y = damp(look.y, state.look ? clamp(state.look.y, -1, 1) : 0, 6, dt);
    spd.v = damp(spd.v, state.speed === undefined ? 1 : clamp(state.speed), 4, dt);
    // small bird-like glances
    const gi = Math.floor(time / 1.9), q = awake * (1 - 0.6 * D);
    glance.x = damp(glance.x, (hash(gi) - 0.5) * 0.5 * q, 11, dt); glance.y = damp(glance.y, (hash(gi + 50) - 0.5) * 0.2 * q, 11, dt); glance.r = damp(glance.r, (hash(gi + 90) - 0.5) * 0.5 * q, 9, dt);
    const fanS = run(sp.fan, clamp(state.fan || 0) * awake, dt); fan = clamp(fanS); tail.over = fanS - fan;

    // action envelopes
    for (const k in act) if (act[k].t >= 0) { act[k].t += dt; if (act[k].t > act[k].dur) act[k].t = -1; }
    const ct = act.call.t, ht = act.hop.t, pt = act.peck.t;
    const callE = ct < 0 ? 0 : phase(0, 0.35, 1.45, 1.9, ct), callOpen = ct < 0 ? 0 : Math.max(phase(0.3, 0.42, 0.62, 0.78, ct), phase(0.85, 0.97, 1.3, 1.5, ct));
    // hop: crouch 0-0.16, airborne 0.16-0.6, landing squash to 0.8
    const crouch = ht < 0 ? 0 : phase(0, 0.13, 0.15, 0.26, ht) + 0.85 * phase(0.55, 0.65, 0.66, 0.8, ht), air = ht < 0 ? 0 : clamp((ht - 0.16) / 0.44), jump = 4 * air * (1 - air), hopE = ht < 0 ? 0 : phase(0.12, 0.27, 0.42, 0.7, ht);
    const peckE = pt < 0 ? 0 : phase(0, 0.55, 1.5, 2.0, pt), peckT = pt < 0 ? 0 : phase(0.68, 0.8, 0.88, 0.98, pt) + phase(1.0, 1.1, 1.13, 1.23, pt) + phase(1.24, 1.34, 1.37, 1.48, pt);

    // cycles
    gait += dt * 1.45 * spd.v * smooth(0, 0.4, W); beat += dt * 1.05;
    const walkA = W * spd.v, g2 = gait * TAU * 2, flapT = time * TAU * 1.9, flap = Math.sin(flapT), breath = Math.sin(time * mix(1.9, 1.05, S));
    const dStep = beat * TAU, bounce = Math.abs(Math.sin(dStep));

    // body
    turn.rotation.y = D * 0.5 * Math.sin(beat * TAU / 4); turn.position.x = D * 0.05 * Math.sin(dStep / 2);
    const rx = 0.012 * breath * (1 - Y) + 0.02 * Math.sin(g2) * walkA - 0.1 * Y + 0.05 * Y * Math.cos(flapT) + 0.2 * peckE - 0.07 * callE + 0.1 * crouch - 0.12 * hopE - 0.05 * D;
    const rz = 0.07 * Math.sin(gait * TAU) * walkA + 0.075 * D * Math.sin(dStep) + 0.008 * Math.sin(time * 0.7) * awake;
    rig.rotation.set(rx, 0.05 * Math.sin(gait * TAU) * walkA, rz);
    const by = 0.007 * breath + walkA * 0.016 * Math.cos(g2) + Y * (0.2 - 0.055 * Math.sin(flapT - 0.6)) + D * (0.055 * bounce - 0.02) - S * 0.2 - 0.085 * crouch + 0.13 * jump - 0.05 * peckE;
    rig.position.copy(PIV).applyEuler(rig.rotation).negate().add(PIV); rig.position.y += by; rig.updateMatrix();

    // neck pose
    for (let i = 0; i < 7; i++) { let s = 0; for (const m of MODES) s += w[m] * NECK[m][i]; N7[i] = s; }
    const h2 = gait * 2 % 1, thrust = (h2 < 0.35 ? smooth(0, 0.35, h2) : 1 - (h2 - 0.35) / 0.65) - 0.5; // quick thrust, slow hold
    const bobY = 0.012 * breath * (1 - Y) - by * 0.25 * awake * (1 - peckE), dz = 0.05 * thrust * walkA + 0.03 * D * Math.sin(dStep * 2);
    n1.set(0, N7[0], N7[1]); n2.set(0.03 * D * Math.sin(dStep), N7[2] + bobY * 0.6 + 0.05 * callE, N7[3] + dz * 0.5 + 0.02 * callE);
    n3.set(0.05 * D * Math.sin(dStep) + 0.05 * S, N7[4] + bobY + 0.07 * callE - 0.03 * crouch, N7[5] + dz - 0.03 * callE);
    let yaw = (look.x * 0.75 + glance.x) * awake + 0.35 * S, pit = N7[6] - look.y * 0.38 * awake - glance.y - rx * 0.8 - 0.42 * callE, roll = glance.r * 0.55 + 0.12 * D * Math.sin(dStep) + 0.16 * S - rz * 0.7;
    if (peckE > 0) { // reach for the grain in ground space
      rigInv.copy(rig.matrix).invert();
      tgt.set(0, 0.55 + 0.1 * (1 - peckT), 0.87 - 0.02 * (1 - peckT)).applyMatrix4(rigInv); n3.lerp(tgt, peckE);
      tgt.set(0, 0.72, 0.72).applyMatrix4(rigInv); n2.lerp(tgt, peckE); tgt.set(0, 0.80, 0.42).applyMatrix4(rigInv); n1.lerp(tgt, peckE);
      yaw *= 1 - peckE; roll *= 1 - peckE; pit = mix(pit, 1.22 - rx, peckE);
    }
    headE.set(pit, yaw, roll); headQ.setFromEuler(headE); setNeck(yaw);
    jaw.rotation.x = 0.26 * callOpen + 0.18 * peckE * (1 - peckT) + 0.02;

    // crest springs behind the head
    const hy = n3.y + by, vel = (hy - lag.prevY) / Math.max(dt, 1e-3); lag.prevY = hy;
    lag.crestV += (-(lag.crest - clamp(vel * 0.25, -0.5, 0.5)) * 160 - lag.crestV * 14) * dt; lag.crest += lag.crestV * dt;
    crest.rotation.x = lag.crest * 0.9 - 0.22 * Y - 0.2 * S + 0.15 * callE; crest.scale.set(1 + 0.25 * callE + 0.12 * D, 1, 1 + 0.2 * callE);

    // eyes
    if (time > blinkAt) { blink = 1; blinkAt = time + 2.2 + hash(Math.floor(time * 7)) * 3; }
    blink = Math.max(0, blink - dt * 5.5);
    const shut = Math.max(S, Math.sin(blink * Math.PI), 0.3 * callE);
    for (const l of eyes) { l.rotation.x = mix(-0.98, 1.12, smooth(0, 1, shut)); l.parent.parent.scale.z = mix(0.52, 0.34, shut); }

    // legs
    const tuck = clamp(Y + hopE * smooth(0, 0.6, jump) * 0.75);
    for (const l of legs) {
      const p = ((gait + (l.s > 0 ? 0.5 : 0)) % 1 + 1) % 1, stance = p < 0.6, sw = stance ? 0 : (p - 0.6) / 0.4, lift = Math.sin(sw * Math.PI);
      const z = stance ? mix(0.11, -0.11, p / 0.6) : mix(-0.11, 0.11, smooth(0, 1, sw)), step = Math.max(0, l.s * Math.sin(dStep));
      l.f.set(l.s * (0.14 + 0.02 * D), SOLE + 0.075 * lift * walkA + 0.075 * step * D, 0.05 + z * walkA + 0.05 * step * D + 0.03 * S);
      l.pitch = walkA * 0.75 * lift * (1 - 0.5 * sw) + 0.45 * step * D;
      if (tuck > 0) { tgt.set(l.s * 0.13, 0.31, -0.36).applyMatrix4(rig.matrix); l.f.lerp(tgt, tuck); l.pitch = mix(l.pitch, 1.5, tuck); }
      solveLeg(l);
    }

    // wings
    const flutter = clamp(hopE + 0.5 * D + 0.2 * callE), open = clamp(Y + 0.8 * hopE + 0.16 * D * (0.7 + 0.3 * bounce));
    setWings(open, Y * (0.2 + 0.62 * flap) + hopE * (0.35 + 0.45 * Math.sin((ht - 0.1) * 21)) - 0.5 * D * (1 - Y), -0.22 * Math.cos(flapT) * Y, flutter);

    // train
    const turnV = Math.cos(beat * TAU / 4) * D;
    const yawT = -look.x * 0.08 * awake - turnV * 0.35 + 0.12 * Math.sin(gait * TAU) * walkA + 0.03 * Math.sin(time * 0.6);
    tail.sway = run(sp.yawA, yawT, dt); tail.swayTip = run(sp.yawB, yawT * 1.25, dt);
    tail.droop = (by - run(sp.yA, by, dt)) * 0.9; tail.droopTip = (by - run(sp.yB, by, dt)) * 1.5; tail.lean = run(sp.lean, -rz * 1.1 - turnV * 0.05, dt);
    tail.root.copy(rootP).applyMatrix4(rig.matrix);
    tail.rustle = 1 + 0.8 * D + W * 0.6; tail.shiver = D * (0.35 + 0.65 * smooth(0.2, 0.9, Math.sin(time * 1.7))) + 0.5 * callE + 0.4 * phase(0.15, 0.5, 0.8, 0.99, fan);
    tail.stream = clamp(Y + 0.5 * hopE); tail.back = 0.42 * Y + rx * 0.5;
    setTrain(tail);
  }
  function play(action) { const a = act[action]; if (a && a.t < 0) a.t = 0; }

  update(1e-4, { mode: 'idle', fan: 0, look: { x: 0, y: 0 }, speed: 0 });
  return { group, saddle, update, play };
}

