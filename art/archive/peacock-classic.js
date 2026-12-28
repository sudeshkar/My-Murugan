// Paravani, the peacock. Sculpted from a signed distance field, skinned to a spline-driven
// neck, with instanced wings and a train whose feathers are bent individually every frame.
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
const P0 = V3(0, 0.74, 0.2);
const NECK = {
  idle: [0.80, 0.70, 0.96, 0.34, 1.15, 0.59, 0.04],
  walk: [0.80, 0.70, 0.96, 0.38, 1.14, 0.62, 0.02],
  fly: [0.78, 0.58, 0.95, 0.52, 1.09, 0.78, 0.0],
  dance: [0.82, 0.72, 1.00, 0.30, 1.16, 0.56, -0.06],
  sleep: [0.86, 0.74, 1.07, 0.42, 0.94, 0.66, 0.26],
};
const MODES = ['idle', 'walk', 'fly', 'dance', 'sleep'];
const NB = 9; // bone 0 = body, 1..8 = neck, 9 = head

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
const HEAD_C = V3(0, R3.y + 0.055, R3.z + 0.045); // skull centre at rest

/* ---------------------------------------------------------------- body field */
const neckPts = [], NS = 28;
for (let i = 0; i <= NS; i++) neckPts.push(bezier(V3(), P0, R1, R2, R3, i / NS));
const neckR = t => mix(0.215, 0.074, Math.pow(smooth(0, 0.92, t), 0.8)) + 0.006 * smooth(0.85, 1, t);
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
  let d = ell(x, y, z, 0.69, -0.06, 0.325, 0.265, 0.44);
  d = smin(d, ell(x, y, z, 0.70, 0.2, 0.275, 0.265, 0.27), 0.14);
  d = smin(d, ell(x, y, z, 0.79, -0.44, 0.17, 0.125, 0.26), 0.16);
  if (z < -0.13) return d;
  d = smin(d, neckField(x, y, z), 0.09);
  if (y < 0.98 || z < 0.38) return d;
  let h = ell(x, y, z, HEAD_C.y, HEAD_C.z, 0.126, 0.124, 0.13);
  h = smin(h, ell(x, y, z, HEAD_C.y - 0.002, HEAD_C.z + 0.078, 0.058, 0.046, 0.062), 0.06);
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
function hug(p, offset, n, it) { // project without the final normal
  for (let i = 0; i < it; i++) {
    const e = 0.002, d = field(p.x, p.y, p.z);
    n.set(field(p.x + e, p.y, p.z) - d, field(p.x, p.y + e, p.z) - d, field(p.x, p.y, p.z + e) - d).normalize(); p.addScaledVector(n, offset - d);
  }
}
// March outward from an inner point until the field reaches `offset`.
function cast(origin, dir, offset, max = 0.7) {
  let lo = 0, hi = max;
  for (let r = 0; r <= max; r += 0.02) if (field(origin.x + dir.x * r, origin.y + dir.y * r, origin.z + dir.z * r) > offset) { hi = r; lo = Math.max(0, r - 0.02); break; }
  for (let i = 0; i < 12; i++) { const m = (lo + hi) / 2; if (field(origin.x + dir.x * m, origin.y + dir.y * m, origin.z + dir.z * m) > offset) hi = m; else lo = m; }
  return origin.clone().addScaledVector(dir, hi);
}

function sculpt() { // surface nets, then projected onto the true surface
  const h = 0.0235, ox = -0.42, oy = 0.36, oz = -0.76, nx = 37, ny = 47, nz = 72;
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
  if (Math.hypot(x, y - HEAD_C.y, z - HEAD_C.z) < 0.15 && y > R3.y - 0.03) return 1;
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
    const raw = tOf(i); // negative values hang from the body and follow the sway bone
    if (raw < 0) { si[i * 4 + 1] = NB + 1; sw[i * 4] = 1 + raw; sw[i * 4 + 1] = -raw; continue; }
    const f = clamp(raw) * NB, k = Math.min(NB - 1, Math.floor(f));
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
// Half-width profile of a vaned feather, y from quill to tip.
const vaneK = y => (y < 0.62 ? smooth(-0.5, 0.45, y) : Math.sqrt(Math.max(0, 1 - ((y - 0.62) / 0.38) ** 2)));
// One vaned feather, unit length along +Y, cupped, for wings and scales.
function leaf(rows, cols, cup, curl) {
  const pos = [], uv = [], idx = [];
  const m = Math.floor(rows * 0.4);
  for (let i = 0; i <= rows; i++) { // rows bunch up towards the round tip
    const y = i <= m ? 0.62 * i / m : 0.62 + 0.38 * Math.sin((i - m) / (rows - m) * Math.PI / 2), k = vaneK(y);
    for (let j = 0; j <= cols; j++) {
      const x = j / cols * 2 - 1, w = Math.max(k, 0.03) * 0.5;
      pos.push(x * w, y, -cup * x * x * k - curl * y * y); uv.push(0.5 + x * w, y);
      if (i < rows && j < cols) { const a = i * (cols + 1) + j, b = a + cols + 1; idx.push(a, a + 1, b, a + 1, b + 1, b); }
    }
  }
  return geom(pos, null, idx, null, uv);
}

/* ---------------------------------------------------------------- textures */
function canvas(w, h) { const c = document.createElement('canvas'); c.width = w; c.height = h; return [c, c.getContext('2d', { willReadFrequently: true })]; }
function vaneTexture(stops, rim, seed, quill = 0.75) { // opaque feather vane: canvas top is the tip
  const [c, g] = canvas(128, 256), gr = g.createLinearGradient(0, 256, 0, 0);
  for (const [p, s] of stops) gr.addColorStop(p, s);
  g.fillStyle = gr; g.fillRect(0, 0, 128, 256);
  for (let i = 0; i < 130; i++) for (const s of [-1, 1]) {
    const y = 300 - i * 2.6 + hash(i + seed) * 3, d = hash(i * 3 + s + seed);
    g.strokeStyle = d > 0.5 ? `rgba(255,255,255,${0.05 + d * 0.13})` : `rgba(0,0,20,${0.1 + d * 0.3})`;
    g.lineWidth = 1.6; g.beginPath(); g.moveTo(64, y); g.quadraticCurveTo(64 + s * 34, y - 16, 64 + s * 66, y - 52); g.stroke();
  }
  if (rim) { // bright edge that follows the feather outline
    g.strokeStyle = rim; g.lineWidth = 13; g.globalAlpha = 0.9; g.beginPath();
    for (let i = 0; i <= 80; i++) { const y = 1 - 0.55 * Math.abs(i - 40) / 40; g[i ? 'lineTo' : 'moveTo'](64 + (i < 40 ? 62 : -62) * vaneK(y), 256 - y * 254); }
    g.stroke(); g.globalAlpha = 1;
  }
  const q = g.createLinearGradient(59, 0, 69, 0); q.addColorStop(0, 'rgba(0,0,0,.35)'); q.addColorStop(0.5, `rgba(255,240,205,${quill})`); q.addColorStop(1, 'rgba(0,0,0,.35)');
  g.fillStyle = q; g.fillRect(61, 26, 6, 230);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 16; return t;
}

// Train atlas: three columns (eye feather, fishtail feather, green mantle plume). Tip at v = 0.
const CW = 512, CH = 2048;
function trainTexture() {
  const [c, g] = canvas(CW * 3, CH);
  g.lineCap = 'round';
  let seed = 1; const rnd = () => hash(seed++);
  const pick = a => a[Math.floor(rnd() * a.length) % a.length];
  const DARK = ['#022422', '#032b28', '#062c1a', '#032538'];
  const LIT = ['#07734a', '#0a8656', '#0b8272', '#066a80', '#2f7f28', '#6f8220', '#a0762a', '#0858a0'];
  const barb = (x0, y0, x1, y1, bend, w, color, a = 1) => { // tapered stroke as a filled sliver
    const mx = mix(x0, x1, 0.55), my = mix(y0, y1, 0.5) + bend, dx = x1 - x0, dy = y1 - y0, l = Math.hypot(dx, dy) || 1, nx = -dy / l * w / 2, ny = dx / l * w / 2;
    g.globalAlpha = a; g.fillStyle = color; g.beginPath(); g.moveTo(x0 + nx, y0 + ny);
    g.quadraticCurveTo(mx + nx, my + ny, x1, y1); g.quadraticCurveTo(mx - nx, my - ny, x0 - nx, y0 - ny); g.fill(); g.globalAlpha = 1;
  };
  const shaft = (cx, top, w0, w1) => {
    for (const [s, k] of [['#5a4a1e', 1], ['#f0dfa2', 0.55]]) { g.fillStyle = s; g.beginPath(); g.moveTo(cx - w0 * k, CH); g.lineTo(cx - w1 * k, top); g.lineTo(cx + w1 * k, top); g.lineTo(cx + w0 * k, CH); g.fill(); }
  };
  const oval = (cx, cy, rx, ry, fill, egg = 0.12) => {
    g.fillStyle = fill; g.beginPath();
    for (let i = 0; i <= 60; i++) { const a = i / 60 * TAU, s = Math.sin(a); g[i ? 'lineTo' : 'moveTo'](cx + Math.cos(a) * rx * (1 + egg * -s * 0.6), cy + s * ry); }
    g.fill();
  };
  const stem = (cx, yTop, spread) => { // barbs shared by the long feathers
    for (const pass of [0, 1]) for (let y = CH + 100; y > yTop; y -= pass ? 9 : 12) for (const s of [-1, 1]) {
      const k = smooth(CH, yTop, y), len = mix(150, spread, k) * (0.72 + rnd() * 0.36), rise = mix(210, 150, k) * (0.8 + rnd() * 0.4);
      if (pass) barb(cx, y, cx + s * len * (0.65 + rnd() * 0.4), y - rise, 60, 7, pick(LIT), 0.95);
      else barb(cx, y, cx + s * len, y - rise, 62, 19, pick(DARK));
    }
  };
  { // eye feather
    const cx = CW / 2, cy = 330;
    stem(cx, cy + 60, 225);
    for (const pass of [0, 1, 2]) { // flare around the eye
      const N = pass ? 120 : 86;
      for (let i = 0; i < N; i++) {
        const a = mix(-2.35, 2.35, (i + rnd() * 0.6) / N), L = mix(300, 235, Math.abs(a) / 2.35) * (0.86 + rnd() * 0.2) * (pass === 2 ? 0.86 : 1);
        barb(cx + Math.sin(a) * 60, cy + 70 - Math.cos(a) * 60, cx + Math.sin(a) * L * 0.86, cy + 50 - Math.cos(a) * L * 1.12, 26 * Math.abs(Math.sin(a)), pass ? 9 : 25, pass ? pick(LIT) : pick(DARK));
      }
    }
    shaft(cx, cy + 90, 9, 5);
    const ring = (rx, ry, dy, a, b) => { const q = g.createLinearGradient(0, cy - ry, 0, cy + ry); q.addColorStop(0, a); q.addColorStop(1, b); oval(cx, cy + dy, rx, ry, q); };
    ring(150, 180, 4, '#0a4a2c', '#06382a');
    ring(141, 170, 4, '#d9d24e', '#7fae35');
    ring(131, 158, 4, '#2f8f3a', '#1f7a3f');
    ring(124, 150, 4, '#ffc552', '#e39a2f');
    ring(111, 135, 5, '#d8731f', '#a84a16');
    ring(90, 110, 13, '#ffe070', '#f0b040');
    ring(81, 100, 15, '#2cf0e0', '#10bcd8');
    // deep blue heart, notch towards the stem
    const hy = cy + 20; g.fillStyle = '#0a1f9a'; g.beginPath();
    g.moveTo(cx, hy + 26); g.bezierCurveTo(cx + 16, hy + 66, cx + 62, hy + 48, cx + 54, hy + 2); g.bezierCurveTo(cx + 48, hy - 40, cx + 18, hy - 62, cx, hy - 66);
    g.bezierCurveTo(cx - 18, hy - 62, cx - 48, hy - 40, cx - 54, hy + 2); g.bezierCurveTo(cx - 62, hy + 48, cx - 16, hy + 66, cx, hy + 26); g.fill();
    const hg = g.createRadialGradient(cx, hy - 6, 4, cx, hy - 6, 46); hg.addColorStop(0, 'rgba(12,6,60,.95)'); hg.addColorStop(1, 'rgba(12,6,60,0)');
    oval(cx, hy - 6, 40, 44, hg);
    for (let i = 0; i < 150; i++) { // barb grain across the eye
      const a = i / 150 * TAU, d = rnd(), r0 = 0.3 + rnd() * 0.25;
      g.strokeStyle = d > 0.5 ? `rgba(255,255,220,${d * 0.2})` : `rgba(0,10,30,${0.06 + d * 0.24})`; g.lineWidth = 2.2;
      g.beginPath(); g.moveTo(cx + Math.cos(a) * 130 * r0, cy + 8 + Math.sin(a) * 158 * r0); g.lineTo(cx + Math.cos(a) * 141, cy + 4 + Math.sin(a) * 170); g.stroke();
    }
  }
  { // fishtail feather: open crescent tip
    const cx = CW * 1.5, ty = 250;
    stem(cx, ty + 50, 190); shaft(cx, ty + 95, 9, 3);
    for (const pass of [0, 1]) for (const s of [-1, 1]) for (let i = 0; i < 46; i++) {
      const k = i / 45;
      barb(cx + s * k * 60, ty + 70 - k * 60, cx + s * mix(34, 236, Math.pow(k, 0.8)) * (0.94 + rnd() * 0.1), ty + mix(-20, -175, Math.pow(k, 0.7)) + rnd() * 26, 46 * k, pass ? 9 : 24, pass ? pick(['#17a58a', '#0f8fc0', '#1bb58d', '#1565c0', '#7aa83a']) : pick(DARK));
    }
  }
  { // mantle plume: broad bronze-green with a gold edge
    const cx = CW * 2.5;
    for (const pass of [0, 1, 2]) for (let y = CH + 100; y > 230; y -= pass ? 8 : 12) for (const s of [-1, 1]) {
      const k = smooth(900, 230, y), len = mix(215, 120, k * k) * (0.9 + rnd() * 0.14) * (pass === 2 ? 0.8 : 1);
      barb(cx, y, cx + s * len, y - mix(150, 210, k), 50, pass ? 9 : 26, pass === 0 ? pick(['#7a6a1e', '#5d6b1c']) : pass === 1 ? pick(['#a88a22', '#6f8a22', '#2f7a28']) : pick(['#086038', '#0c7a42', '#065a44', '#1a8436']));
    }
    shaft(cx, 120, 8, 3);
  }
  // Give transparent texels a green colour so that mipmaps have no dark halo.
  const d = new Uint8Array(g.getImageData(0, 0, CW * 3, CH).data.buffer);
  for (let i = 0; i < d.length; i += 4) if (d[i + 3] < 24) { d[i] = 14; d[i + 1] = 96; d[i + 2] = 84; }
  const t = new THREE.DataTexture(d, CW * 3, CH, THREE.RGBAFormat);
  t.colorSpace = THREE.SRGBColorSpace; t.generateMipmaps = true; t.minFilter = THREE.LinearMipmapLinearFilter; t.magFilter = THREE.LinearFilter; t.anisotropy = 16; t.needsUpdate = true;
  return t;
}
function clothTexture() {
  const S = 1024, [c, g] = canvas(S, S), gr = g.createLinearGradient(0, 0, S, 0);
  gr.addColorStop(0, '#8e0014'); gr.addColorStop(0.5, '#b8061a'); gr.addColorStop(1, '#8e0014'); g.fillStyle = gr; g.fillRect(0, 0, S, S);
  const gold = '#f3b93c';
  const paisley = (x, y, s, r) => {
    g.save(); g.translate(x, y); g.rotate(r); g.scale(s, s); g.fillStyle = gold; g.beginPath(); g.moveTo(0, 26); g.bezierCurveTo(30, 22, 26, -14, 2, -34); g.bezierCurveTo(6, -16, -24, -10, -24, 8); g.bezierCurveTo(-24, 20, -12, 27, 0, 26); g.fill();
    g.fillStyle = '#0b7a52'; g.beginPath(); g.ellipse(1, 8, 11, 11, 0, 0, TAU); g.fill(); g.fillStyle = '#ffe9a8'; g.beginPath(); g.arc(1, 8, 4.5, 0, TAU); g.fill(); g.restore();
  };
  for (let i = 0; i < 8; i++) for (let j = 0; j < 6; j++) { const x = 100 + i * 118 + (j % 2) * 50, y = 190 + j * 130; if (x < S - 80 && y < S - 160) paisley(x, y, 1.15, x < S / 2 ? 0.4 : -0.4); }
  for (const [d, w, s] of [[36, 72, gold], [36, 34, '#0a6a55'], [92, 10, gold], [118, 5, '#ffe39a']]) { g.strokeStyle = s; g.lineWidth = w; g.strokeRect(d, d, S - 2 * d, S - 2 * d); }
  g.fillStyle = '#ffe39a'; for (let i = 0; i < 26; i++) for (const [x, y] of [[36, 36 + i * 38], [S - 36, 36 + i * 38], [36 + i * 38, 36], [36 + i * 38, S - 36]]) { g.beginPath(); g.arc(x, y, 10, 0, TAU); g.fill(); }
  for (let i = 0; i < 17; i++) for (let j = 0; j < 14; j++) { const x = 150 + i * 45, y = 150 + j * 56 + (i % 2) * 28; if (y < S - 140 && x < S - 140) { g.fillStyle = '#e8a93a'; g.beginPath(); g.arc(x, y, 3.6, 0, TAU); g.fill(); } }
  // relief and metal thread derived from the embroidery
  const src = g.getImageData(0, 0, S, S).data, [bc, bg] = canvas(S, S), [oc, og] = canvas(S, S), bi = bg.createImageData(S, S), oi = og.createImageData(S, S);
  for (let y = 0, i = 0; y < S; y++) for (let x = 0; x < S; x++, i += 4) {
    const au = smooth(90, 170, src[i + 1]) * smooth(150, 210, src[i]), gem = src[i] < 60 ? 0.6 : 0;
    const weave = 0.5 + 0.25 * Math.sin(x * 1.57) * Math.sin(y * 1.57), twist = 0.5 + 0.5 * Math.sin((x + y) * 0.9);
    const h = 60 + weave * 34 + au * (95 + 45 * twist) + gem * 60; bi.data[i] = bi.data[i + 1] = bi.data[i + 2] = h; bi.data[i + 3] = 255;
    oi.data[i] = 255; oi.data[i + 1] = mix(165, 85, au); oi.data[i + 2] = au * 200; oi.data[i + 3] = 255;
  }
  bg.putImageData(bi, 0, 0); og.putImageData(oi, 0, 0);
  const tex = (k, srgb) => { const t = new THREE.CanvasTexture(k); if (srgb) t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 16; return t; };
  return { map: tex(c, true), bump: tex(bc), orm: tex(oc) };
}

/* ---------------------------------------------------------------- colours of the plumage */
const C = { royal: col('#0846cf'), violet: col('#1a2fc8'), azure: col('#0a6ae0'), teal: col('#0594a6'), green: col('#0c9a55'), gold: col('#8c9a20'), deep: col('#062a6e') };
const _c = new THREE.Color();
function plumage(x, y, z, t, out = _c) {
  const n = smooth(0.1, 0.45, t);
  const back = smooth(0.62, 0.9, y + Math.max(0, -z) * 0.25) * smooth(0.2, -0.02, z), rump = smooth(-0.2, -0.6, z), belly = smooth(0.62, 0.46, y);
  out.copy(C.azure).lerp(C.teal, smooth(0.3, -0.2, z) * 0.9).lerp(C.green, Math.max(back, 0.8 * smooth(0.12, -0.42, z))).lerp(C.gold, rump * 0.18).lerp(C.deep, belly * 0.75);
  out.lerp(C.royal, n * 0.9);
  if (t > 0.8) out.lerp(C.violet, smooth(0.8, 1, t) * 0.25);
  return out;
}

/* ================================================================ build */
export function createPeacock() {
  const group = new THREE.Group(), turn = new THREE.Group(), rig = new THREE.Group();
  group.name = 'paravani'; group.add(turn); turn.add(rig);
  const saddle = new THREE.Object3D(); saddle.position.set(0, 1.0, -0.05); rig.add(saddle);

  const clothT = clothTexture(), scaleT = vaneTexture([[0, '#6a6a78'], [0.5, '#b4b4bc'], [1, '#e8e8e8']], '#d4d4d4', 5, 0.4);
  // fine down: streaked noise in rest space drives colour and relief; hue drifts with viewing angle
  const down = (m, fine) => { m.onBeforeCompile = s => {
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vRest;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvRest = position;');
    s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>
      varying vec3 vRest;
      float h3(vec3 p) { p = fract(p * 0.3183099 + 0.1); p *= 17.0; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
      float n3(vec3 x) { vec3 i = floor(x), f = fract(x); f = f * f * (3.0 - 2.0 * f);
        return mix(mix(mix(h3(i), h3(i + vec3(1,0,0)), f.x), mix(h3(i + vec3(0,1,0)), h3(i + vec3(1,1,0)), f.x), f.y), mix(mix(h3(i + vec3(0,0,1)), h3(i + vec3(1,0,1)), f.x), mix(h3(i + vec3(0,1,1)), h3(i + vec3(1,1,1)), f.x), f.y), f.z); }
      float downH(vec3 p) { return 0.65 * n3(p * vec3(230.0, 75.0, 170.0)) + 0.35 * n3(p * vec3(420.0, 150.0, 330.0)); }`)
      .replace('#include <color_fragment>', `#include <color_fragment>
        float dh = downH(vRest);
        float nv = abs(dot(normalize(vNormal), normalize(vViewPosition)));
        diffuseColor.rgb *= 0.86 + 0.28 * dh;
        diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * vec3(0.6, 1.9, 1.15) + vec3(0.0, 0.035, 0.03), pow(1.0 - nv, 1.6) * 0.75);`)
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
        { vec3 sx = dFdx(-vViewPosition), sy = dFdy(-vViewPosition); vec3 r1 = cross(sy, normal), r2 = cross(normal, sx); float dt = dot(sx, r1);
          float fade = 1.0 - smoothstep(0.002, 0.012, length(sx));
          normal = normalize(abs(dt) * normal - ${fine} * fade * sign(dt) * ((downH(vRest + dFdx(vRest)) - dh) * r1 + (downH(vRest + dFdy(vRest)) - dh) * r2)); }`);
  }; return m; };
  const mFeather = down(new THREE.MeshPhysicalMaterial({ vertexColors: true, metalness: 0.25, roughness: 0.46, iridescence: 0.7, iridescenceIOR: 1.7, iridescenceThicknessMinimum: 180, iridescenceThicknessMaximum: 380, clearcoat: 0.55, clearcoatRoughness: 0.28 }), '0.0008');
  const mScale = new THREE.MeshPhysicalMaterial({ vertexColors: true, map: scaleT, bumpMap: scaleT, bumpScale: 1.5, side: THREE.DoubleSide, metalness: 0.2, roughness: 0.5, iridescence: 0.45, iridescenceIOR: 1.6, iridescenceThicknessMinimum: 200, iridescenceThicknessMaximum: 420 });
  const mGold = new THREE.MeshStandardMaterial({ vertexColors: true, metalness: 0.92, roughness: 0.27, emissive: col('#5a3200'), emissiveIntensity: 0.35 });
  const mGem = new THREE.MeshPhysicalMaterial({ vertexColors: true, metalness: 0.1, roughness: 0.1, clearcoat: 1 });
  const mSkin = new THREE.MeshStandardMaterial({ vertexColors: true, metalness: 0.08, roughness: 0.5 });
  const mCloth = new THREE.MeshPhysicalMaterial({ map: clothT.map, bumpMap: clothT.bump, bumpScale: 5, roughnessMap: clothT.orm, metalnessMap: clothT.orm, color: col('#f0dcd8'), roughness: 1, metalness: 1, envMapIntensity: 0.8, sheen: 0.25, sheenColor: col('#ff3a2a'), sheenRoughness: 0.5, side: THREE.DoubleSide });

  /* ---- skeleton */
  const bones = []; for (let i = 0; i <= NB + 1; i++) { const b = new THREE.Bone(); b.matrixAutoUpdate = false; bones.push(b); rig.add(b); }
  const headBone = bones[NB], swayBone = bones[NB + 1];
  const n1 = V3(), n2 = V3(), n3 = V3(), headQ = new THREE.Quaternion(), headE = new THREE.Euler(0, 0, 0, 'YXZ');
  const _t = V3(), _x = V3(), _z = V3(), _p = V3(), _m = new THREE.Matrix4(), HEAD_S = V3(1, 1, 1), UP = V3(0, 1, 0);
  function setNeck(yaw) {
    for (let k = 1; k < NB; k++) {
      const t = k / NB, a = yaw * t * t;
      bezier(_p, P0, n1, n2, n3, t); bezierTan(_t, P0, n1, n2, n3, t);
      _x.set(Math.cos(a), 0, -Math.sin(a)).addScaledVector(_t, -(Math.cos(a) * _t.x - Math.sin(a) * _t.z)).normalize();
      _z.crossVectors(_x, _t);
      bones[k].matrix.makeBasis(_x, _t, _z).setPosition(_p); bones[k].matrixWorldNeedsUpdate = true;
    }
    headBone.matrix.compose(n3, headQ, HEAD_S); headBone.matrixWorldNeedsUpdate = true;
  }
  n1.copy(R1); n2.copy(R2); n3.copy(R3); setNeck(0); group.updateMatrixWorld(true);
  const skeleton = new THREE.Skeleton(bones);
  const skinned = (g, m) => { const s = new THREE.SkinnedMesh(g, m); rig.add(s); s.bind(skeleton, new THREE.Matrix4()); s.frustumCulled = false; return s; };

  /* ---- body */
  const sc = sculpt(), tv = neckParams(sc), nv = tv.length, bc = new Float32Array(nv * 3);
  for (let i = 0; i < nv; i++) plumage(sc.pos[i * 3], sc.pos[i * 3 + 1], sc.pos[i * 3 + 2], tv[i]).toArray(bc, i * 3);
  skinned(addSkin(geom(sc.pos, sc.nor, sc.idx, bc), i => tv[i]), mFeather);
  const nearT = p => { let b = 0, bd = 9; for (let i = 0; i < nv; i++) { const dx = sc.pos[i * 3] - p.x, dy = sc.pos[i * 3 + 1] - p.y, dz = sc.pos[i * 3 + 2] - p.z, d = dx * dx + dy * dy + dz * dz; if (d < bd) { bd = d; b = i; } } return tv[b]; };

  /* ---- overlapping scale feathers, neck to rump */
  const CLOTH = { z0: -0.25, z1: 0.18, a: 1.3 };
  {
    const unit = leaf(6, 4, 0.12, 0), up = unit.attributes.position, un = unit.attributes.uv, ui = unit.index.array;
    const pos = [], uv = [], idx = [], cs = [], ts = [], n = V3(), flow = V3(), w = V3(), p = V3(), tip = new THREE.Color(), base = new THREE.Color();
    const axis = []; for (let i = 26; i >= 6; i--) axis.push(neckPts[i]); // down the neck, then along the back
    axis.push(V3(0, 0.72, 0.3), V3(0, 0.7, 0.2), V3(0, 0.69, 0), V3(0, 0.7, -0.2), V3(0, 0.76, -0.4), V3(0, 0.79, -0.62));
    const curve = new THREE.CatmullRomCurve3(axis), side = V3(1, 0, 0), M = 110, NC = 26, rail = [];
    for (let i = 0; i <= M; i++) { const t = curve.getTangentAt(i / M); rail.push([curve.getPointAt(i / M), V3().crossVectors(side, t)]); }
    const dir = V3(), rays = [], feathers = [];
    for (let k = 0; k < NC; k++) { const a = k / NC * TAU; rays.push(rail.map(([at, nn]) => cast(at, dir.copy(side).multiplyScalar(Math.cos(a)).addScaledVector(nn, Math.sin(a)), 0.001))); }
    for (let k = 0; k < NC; k++) {
      const line = rays[k], next = rays[(k + 1) % NC]; let run = 0, need = hash(k * 5.1) * 0.05;
      for (let i = 1; i <= M; i++) {
        const q = line[i]; run += q.distanceTo(line[i - 1]);
        if (run < need) continue;
        const W = clamp(q.distanceTo(next[i]) * 1.5, 0.028, 0.125), L = clamp(W * 1.3, 0.05, 0.15); need = L * 0.46; run = 0;
        feathers.push([q, line[Math.min(M, i + 2)].clone().sub(line[Math.max(0, i - 3)]), W, L, i / M]);
      }
    }
    feathers.sort((a, b) => a[4] - b[4]);
    feathers.forEach(([q, along, W, L, u], id) => {
      p.copy(q); grad(n, p.x, p.y, p.z);
      if (p.z > CLOTH.z0 + 0.1 && p.z < CLOTH.z1 - 0.06 && p.y > 0.78) return;
      flow.copy(along).addScaledVector(n, -along.dot(n)); if (flow.lengthSq() < 1e-7) return;
      flow.normalize(); w.crossVectors(flow, n);
      const o = pos.length / 3, jl = 0.92 + hash(id) * 0.16, t0 = nearT(p), t1 = nearT(_p.copy(p).addScaledVector(flow, L * 0.65)), blend = smooth(0, 0.14, u);
      plumage(p.x, p.y, p.z, t0, base); tip.copy(base).lerp(p.y > 0.7 && p.z < 0.1 ? C.gold : C.teal, 0.3 * blend).multiplyScalar(mix(1.3, 1.6, blend) * (0.9 + 0.2 * hash(id + 7)));
      base.multiplyScalar(mix(1.45, 0.42, blend));
      for (let i = 0; i < up.count; i++) {
        const y = up.getY(i), x = up.getX(i) * W;
        _p.copy(p).addScaledVector(flow, (y - 0.35) * L * jl).addScaledVector(w, x);
        hug(_p, 0.0025 + (y * y * 0.1 + up.getZ(i) * 0.35) * L * mix(0.35, 1, blend), _x, 2);
        pos.push(_p.x, _p.y, _p.z); uv.push(un.getX(i), un.getY(i)); ts.push(clamp(mix(t0, t1, clamp((y - 0.35) / 0.65, -0.5, 1)))); _c.copy(base).lerp(tip, y * y).toArray(cs, cs.length);
      }
      for (const i of ui) idx.push(o + i);
    });
    skinned(addSkin(geom(pos, null, idx, cs, uv), i => ts[i]), mScale);
  }

  /* ---- saddle cloth, cushion, jewellery */
  const goldParts = [], gemParts = [], goldT = [], gemT = [], G = '#ffbe3d', RUBY = '#d00a2a', EMER = '#06a05a';
  const addGold = (g, t = 0) => { goldParts.push(g); goldT.push(t); }, addGem = (g, t = 0) => { gemParts.push(g); gemT.push(t); };
  {
    const nu = 44, nvv = 18, pos = [], nor = [], uv = [], idx = [], o = V3(), d = V3(), n = V3(), edge = [];
    const pt = (u, v, off) => { const a = mix(-CLOTH.a, CLOTH.a, u); o.set(0, 0.7, mix(CLOTH.z0, CLOTH.z1, v)); d.set(Math.sin(a), Math.cos(a), (v - 0.5) * 0.1).normalize(); return cast(o, d, off); };
    for (let j = 0; j <= nvv; j++) for (let i = 0; i <= nu; i++) {
      const p = pt(i / nu, j / nvv, 0.021 + 0.004 * Math.sin(j * 1.9) * smooth(0.5, 1, Math.abs(i / nu * 2 - 1))); grad(n, p.x, p.y, p.z);
      pos.push(p.x, p.y, p.z); nor.push(n.x, n.y, n.z); uv.push(i / nu, j / nvv);
      if (i < nu && j < nvv) { const a = j * (nu + 1) + i, b = a + nu + 1; idx.push(a, b, a + 1, a + 1, b, b + 1); }
    }
    rig.add(new THREE.Mesh(geom(pos, nor, idx, null, uv), mCloth));
    for (let i = 0; i < 22; i++) edge.push(pt(i / 22, 0, 0.022)); for (let j = 0; j < 10; j++) edge.push(pt(1, j / 10, 0.022));
    for (let i = 0; i < 22; i++) edge.push(pt(1 - i / 22, 1, 0.022)); for (let j = 0; j < 10; j++) edge.push(pt(0, 1 - j / 10, 0.022));
    addGold(tubeAlong(edge, 0.01, true, G));
    for (const u of [0, 1]) for (let j = 0; j <= 7; j++) { // tassels
      const p = pt(u, j / 7, 0.026);
      addGold(ball(0.012, p.x, p.y - 0.012, p.z, G));
      const y0 = p.y - 0.02, tp = [], tr = []; for (let k = 0; k <= 10; k++) { const f = k / 10, q = f < 0.2 ? mix(0.005, 0.0105, f * 5) : f < 0.32 ? 0.0085 : mix(0.0095, 0.0165, f); tp.push([p.x, y0 - 0.056 * f, p.z]); tr.push([q, q]); }
      const tg = loft(tp, tr, 16, (f, s, k) => _c.set(f < 0.32 ? '#ffc84a' : k % 2 ? '#e0231c' : '#ff9a22')), ty = tg.attributes.position;
      addGold(tg, i => -clamp((y0 - ty.getY(i)) / 0.056, 0.0001, 1));
      if (j % 2) addGem(ball(0.011, p.x + (u ? 0.012 : -0.012), p.y + 0.012, p.z, j % 4 === 1 ? RUBY : EMER));
    }
    rig.add(new THREE.Mesh(paint(new THREE.SphereGeometry(1, 28, 16), '#a0061c').scale(0.17, 0.05, 0.17).translate(0, 0.958, -0.05), mSkin));
    const ring = []; for (let i = 0; i < 24; i++) { const a = i / 24 * TAU; ring.push(V3(Math.cos(a) * 0.17, 0.958, -0.05 + Math.sin(a) * 0.17)); }
    addGold(tubeAlong(ring, 0.009, true, G));
  }
  for (const [t, drop, r, count] of [[0.5, 0.25, 0.0145, 24], [0.34, 0.42, 0.019, 26]]) { // two-strand necklace
    const c = bezier(V3(), P0, R1, R2, R3, t), tan = bezierTan(V3(), P0, R1, R2, R3, t), f = V3().crossVectors(V3(1, 0, 0), tan), chain = [];
    for (let i = 0; i < count; i++) {
      const a = i / count * TAU, fr = Math.max(0, Math.sin(a)), d = V3(Math.cos(a), 0, 0).addScaledVector(f, Math.sin(a)); d.y -= drop * fr * fr; if (t > 0.4) d.y += 0.95 * smooth(0.25, -0.75, Math.sin(a)); d.normalize();
      const p = cast(c, d, r * 0.75), g = grad(V3(), p.x, p.y, p.z); if (p.z < CLOTH.z1 - 0.03) project(p, -0.025, g); /* passes under the cloth */ chain.push(p);
      addGold(ball(r, p.x, p.y, p.z, G, 1, 1, 1, 12, 8), nearT(p));
      if (r > 0.016 && fr > 0.55) { // pendant drops
        const big = Math.abs(a - Math.PI / 2) < 0.12 ? 1.9 : 1, q = project(p.clone().add(V3(0, -0.036 * big, 0)), 0.012, g), tt = nearT(q);
        addGold(ball(0.018 * big, q.x, q.y, q.z, G, 1, 1.25, 0.8), tt); addGem(ball(0.0135 * big, q.x + g.x * 0.009 * big, q.y + g.y * 0.009 * big, q.z + g.z * 0.009 * big, i % 2 ? EMER : RUBY, 1, 1.25, 0.8), tt);
      }
    }
    const cord = tubeAlong(chain, r * 0.45, true, G), cp = cord.attributes.position, ct = Float32Array.from({ length: cp.count }, (_, i) => nearT(V3().fromBufferAttribute(cp, i))); addGold(cord, i => ct[i]);
  }
  const rigid = (parts, ts) => { parts.forEach((g, i) => addSkin(g, typeof ts[i] === 'function' ? ts[i] : () => ts[i])); return mergeGeometries(parts); };
  skinned(rigid(goldParts, goldT), mGold); skinned(rigid(gemParts, gemT), mGem);

  /* ---- head: everything here lives in skull space (origin at the skull joint) */
  const hc = HEAD_C.clone().sub(R3);
  const lids = [], jaw = new THREE.Object3D(), crest = new THREE.Object3D();
  {
    const matte = [], eyes = [], WHITE = col('#f7f4ee'), WARM = col('#7a3c16');
    for (const s of [-1, 1]) {
      const e = V3(s * 0.74, 0.2, 0.63).normalize(), a = cast(HEAD_C, e, 0), n = grad(V3(), a.x, a.y, a.z);
      const uAx = V3().crossVectors(UP, n).normalize(), vAx = V3().crossVectors(n, uAx).normalize();
      const pos = [], nor = [], idx = [], cs = [], ROW = 10, SEG = 44, q = V3(), qn = V3();
      for (const v of [1, -1]) {
        const o = pos.length / 3;
        for (let i = 0; i <= ROW; i++) for (let k = 0; k <= SEG; k++) {
          const f = k / SEG, t = mix(0.2, Math.PI - 0.2, f), fat = 0.0015 + 0.0225 * Math.pow(Math.sin(f * Math.PI), 0.75) * (v > 0 ? 1.35 : 1), g = i / ROW, rad = 0.043 + fat * g;
          q.copy(a).addScaledVector(uAx, Math.cos(t) * rad * 1.1).addScaledVector(vAx, v * Math.sin(t) * rad);
          project(q, -0.004 + 0.0075 * Math.pow(Math.sin(Math.PI * clamp(g * 0.86 + 0.14)), 0.5) * Math.pow(Math.sin(Math.PI * clamp(f, 0.004, 0.996)), 0.3), qn, 3).sub(R3); pos.push(q.x, q.y, q.z); nor.push(qn.x, qn.y, qn.z);
          WHITE.toArray(cs, cs.length);
          if (i < ROW && k < SEG) { const p0 = o + i * (SEG + 1) + k, p1 = p0 + SEG + 1; if (v > 0) idx.push(p0, p1, p0 + 1, p0 + 1, p1, p1 + 1); else idx.push(p0, p0 + 1, p1, p0 + 1, p1 + 1, p1); }
        }
      }
      const patch = new THREE.Mesh(geom(pos, nor, idx, cs), mSkin); headBone.add(patch);
      // eyeball with painted iris
      const E = 0.051, gaze = n.clone().multiplyScalar(0.92).add(V3(0, 0.02, 0.32)).normalize(), ctr = a.clone().addScaledVector(n, -0.021).sub(R3), eq = new THREE.Quaternion().setFromUnitVectors(UP, gaze);
      const AMBER = col('#c47a2a');
      eyes.push(paint(new THREE.SphereGeometry(E, 48, 44), (x, y, z) => { const fib = 0.5 + 0.5 * Math.sin(Math.atan2(x, z) * 23) * Math.sin(Math.atan2(x, z) * 9 + 1); const an = Math.acos(clamp(y / E, -1, 1)); return an < 0.5 ? _c.set('#060203') : an < 1.16 ? _c.set('#2a0f05').lerp(WARM, smooth(0.5, 1.0, an) * (0.6 + 0.4 * fib)).lerp(AMBER, 0.75 * smooth(1.02, 1.09, an)).multiplyScalar(1 - 0.85 * smooth(1.1, 1.16, an)) : _c.set('#0a0508'); }).applyQuaternion(eq).translate(ctr.x, ctr.y, ctr.z));
      for (const [dx, dy, dz, r, c] of [[0.12, 0.24, 0.2, 0.0185, '#ffffff'], [-0.16, -0.34, 0.05, 0.009, '#ffe9d0']]) { const K = 1.05 - r / E, h = gaze.clone().add(V3(s * dx, dy, dz)).normalize(); eyes.push(ball(r, ctr.x + h.x * E * K, ctr.y + h.y * E * K, ctr.z + h.z * E * K, c)); }
      // eyelid: hemisphere that rolls down over the eye
      const lid = new THREE.Mesh(paint(new THREE.SphereGeometry(E * 1.09, 32, 24, 0, TAU, 0, Math.PI * 0.5), (x, y) => _c.set(y < E * 0.12 || (y > E * 0.4 && y < E * 0.6) ? '#04041a' : '#0f48cc')), mSkin);
      const pivot = new THREE.Object3D(), xA = V3().crossVectors(UP, gaze).normalize(), yA = V3().crossVectors(gaze, xA);
      pivot.position.copy(ctr); pivot.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(xA, yA, gaze)); pivot.rotateZ(-s * 0.34); // inner corner lifted: a kind, relaxed brow
     
      pivot.add(lid); headBone.add(pivot); lids.push(lid); patch.userData.sink = gaze.clone().multiplyScalar(-0.04); lid.userData.patch = patch;
    }
    const CREAM = col('#e9dcc0'), horn = f => _c.set('#8d8a86').lerp(CREAM, smooth(0.1, 0.8, f)), z0 = hc.z + 0.105, y0 = hc.y - 0.012;
    const up = [], ur = []; for (let i = 0; i <= 12; i++) { const f = i / 12, k = Math.sqrt(1 - f ** 2.2) * mix(1, 0.62, f); up.push([0, y0 + 0.012 - 0.042 * f * f * f, z0 + f * 0.112]); ur.push([0.036 * k + 0.0008, 0.029 * k + 0.0008]); }
    matte.push(loft(up, ur, 16, horn));
    for (const s of [-1, 1]) matte.push(ball(0.005, s * 0.017, y0 + 0.031, z0 + 0.05, '#2a2422', 0.8, 0.7, 1.7, 8, 6));
    for (const s of [-1, 1]) { // smile line curling up from the corner of the beak
      const pts = []; for (let i = 0; i <= 8; i++) { const f = i / 8; pts.push(project(V3(s * mix(0.03, 0.066, f), y0 - 0.012 - 0.012 * Math.sin(f * Math.PI * 0.75) + 0.026 * f * f, z0 + mix(0.012, -0.03, f)).add(R3), 0.0008, V3(), 4).sub(R3)); }
      matte.push(tubeAlong(pts, 0.0027, false, '#07124a', 8), ball(0.0027, pts[8].x, pts[8].y, pts[8].z, '#07124a', 1, 1, 1, 8, 6));
    }
    jaw.position.set(0, y0 - 0.008, z0 - 0.035); matte.push(ball(0.027, 0, y0 - 0.008, z0 + 0.016, '#8a1626', 1, 0.8, 1.15));
    const lo = [], lr = []; for (let i = 0; i <= 8; i++) { const f = i / 8, k = Math.sqrt(1 - f ** 2.4); lo.push([0, -0.01 - 0.002 * f, f * 0.115]); lr.push([0.029 * k + 0.0008, 0.015 * k + 0.0008]); }
    jaw.add(new THREE.Mesh(loft(lo, lr, 12, horn), mSkin));
    headBone.add(jaw, new THREE.Mesh(mergeGeometries(matte), mSkin), new THREE.Mesh(mergeGeometries(eyes), mGem));
    // crest: a small gold crown, plumes rising from a beaded band, each tipped with a feather eye
    const cr = [], jewels = [], CA = col('#ffd56a'), CB = col('#e08a1c'); crest.position.set(0, hc.y + 0.094, hc.z - 0.022);
    const band = []; for (let i = 0; i < 20; i++) { const a = i / 20 * TAU; band.push(V3(Math.cos(a) * 0.05, 0.004, Math.sin(a) * 0.05)); }
    cr.push(tubeAlong(band, 0.0075, true, G, 8)); for (let i = 0; i < 20; i++) cr.push(ball(0.0062, band[i].x * 1.1, 0.013, band[i].z * 1.1, '#ffd98a', 1, 1, 1, 8, 6));
    for (const [x, z, c] of [[0, 0.057, RUBY], [0.054, 0.018, EMER], [-0.054, 0.018, EMER]]) { cr.push(ball(0.0125, x * 0.97, 0.005, z * 0.97, G)); jewels.push(ball(0.0095, x * 1.08, 0.005, z * 1.08, c)); }
    const plume = (a, rad, lean, L, k) => {
      const d = V3(Math.cos(a) * lean, 1, Math.sin(a) * lean - 0.16).normalize(), b = V3(Math.cos(a) * rad, 0, Math.sin(a) * rad), e = b.clone().addScaledVector(d, L), m = b.clone().lerp(e, 0.5).add(V3(Math.cos(a) * -0.006, 0, Math.sin(a) * -0.006));
      const q = new THREE.Quaternion().setFromUnitVectors(UP, d), face = Math.atan2(Math.cos(a) * (rad ? 1 : 0), Math.max(0.35, Math.sin(a)));
      cr.push(paint(new THREE.TubeGeometry(new THREE.CatmullRomCurve3([b, m, e]), 8, 0.004 * k, 8), G));
      const put = (g, y, f) => g.rotateY(face).translate(0, y, 0).applyQuaternion(q).translate(e.x, e.y, e.z).translate(0, 0, f);
      cr.push(put(paint(new THREE.SphereGeometry(1, 20, 16), (x, y) => _c.copy(CB).lerp(CA, smooth(-0.8, 0.6, y))).scale(0.0185 * k, 0.03 * k, 0.0075), 0.016 * k, 0));
      for (const s of [-1, 1]) cr.push(put(paint(new THREE.SphereGeometry(1, 10, 8), G).scale(0.005, 0.014, 0.004).rotateZ(-s * 0.7).translate(s * 0.012 * k, -0.014, 0), 0, 0));
      for (const s of [1, -1]) { jewels.push(put(ball(1, 0, 0, 0, '#0fc4b4').scale(0.0115 * k, 0.0175 * k, 0.004).translate(0, 0, s * 0.0055), 0.016 * k, 0), put(ball(1, 0, 0, 0, '#0a1f9a').scale(0.0062 * k, 0.0092 * k, 0.003).translate(0, 0, s * 0.0082), 0.014 * k, 0)); }
    };
    for (let i = 0; i < 9; i++) { const a = i / 9 * TAU + Math.PI / 2; plume(a, 0.04, 0.5, 0.068 + 0.012 * Math.sin(a), 0.92); }
    plume(0, 0, 0, 0.092, 1.1);
    crest.add(new THREE.Mesh(mergeGeometries(cr), mGold), new THREE.Mesh(mergeGeometries(jewels), mGem)); headBone.add(crest);
  }

  /* ---- legs */
  const L1 = 0.27, L2 = 0.29, SOLE = 0.036, HIP = V3(0.155, 0.53, 0), legs = [];
  {
    const cTop = col('#0a4fb0'), cLow = col('#0b8a86'), shin = col('#d9a55c'), shinD = col('#96683a');
    const tp = [], tr = []; for (let i = 0; i <= 14; i++) { const f = i / 14, k = mix(0.125, 0.034, smooth(0.15, 0.98, f)) * Math.sqrt(1 - (1 - Math.min(1, f * 3 + 0.05)) ** 2); tp.push([0, -0.06 + f * (L1 + 0.075), 0]); tr.push([k * 0.85, k]); }
    const thighG = loft(tp, tr, 28, f => _c.copy(cTop).lerp(cLow, f).multiplyScalar(0.5));
    const lp = [], lu = [], li = [], lc = [], u0 = leaf(6, 4, 0.12, 0), up = u0.attributes.position, un = u0.attributes.uv, tint = new THREE.Color();
    const radAt = q => { const x = clamp(q) * 14, i = Math.min(13, Math.floor(x)); return mix(tr[i][1], tr[i + 1][1], x - i); };
    for (let row = 0; row < 13; row++) for (let k = 0, N = row > 9 ? 11 : 15; k < N; k++) { // overlapping thigh feathers with a cuff over the hock
      const f = 0.06 + row * 0.068, a = (k + (row % 2) / 2) / N * TAU, L = mix(0.085, 0.06, f), o = lp.length / 3;
      for (let i = 0; i < up.count; i++) {
        const y = up.getY(i), h = f * (L1 + 0.075) - 0.06 + (y - 0.3) * L, q = (h + 0.06) / (L1 + 0.075), rr = Math.max(radAt(Math.min(q, 0.93)), 0.036) + 0.002 + y * y * 0.009 + up.getZ(i) * 0.02, an = a - up.getX(i) * TAU / N * 1.55;
        lp.push(Math.cos(an) * rr * 0.87, h, Math.sin(an) * rr); lu.push(un.getX(i), un.getY(i)); tint.copy(cTop).lerp(cLow, f).multiplyScalar(mix(0.4, 1.7, y * y)).toArray(lc, lc.length);
      }
      for (const i of u0.index.array) li.push(o + i);
    }
    const cuffG = geom(lp, null, li, lc, lu);
    const sp = [], sr = []; for (let i = 0; i <= 90; i++) { const f = i / 90, k = 0.0225 + 0.0016 * Math.abs(Math.sin(i * Math.PI / 6)) ** 0.5 + 0.008 * smooth(0.82, 1, f) + 0.008 * smooth(0.15, 0, f); sp.push([0, f * L2, 0]); sr.push([k, k]); }
    const shinG = mergeGeometries([loft(sp, sr, 18, f => _c.copy(shin).lerp(shinD, 0.75 * (1 - Math.abs(Math.sin(f * 15 * Math.PI)) ** 0.4))), ball(0.031, 0, L2, 0, '#c6954f')]);
    const toes = [ball(0.034, 0, 0.004, 0, '#d9a55c', 1, 0.8, 1.1)];
    for (const [a, len] of [[-0.52, 0.15], [0, 0.18], [0.52, 0.15], [Math.PI, 0.085]]) {
      const p = [], r = [], N = 36; for (let i = 0; i <= N; i++) { const f = i / N, k = f > 0.8 ? 0.0125 * (1 - (f - 0.8) / 0.2) + 0.001 : mix(0.022, 0.0155, f) + 0.0016 * Math.cos(f * 24) + 0.0006 * Math.abs(Math.sin(f * 60)); r.push([k, k * 0.9]); p.push([0, -SOLE + 0.001 + k * 0.9 + 0.02 * (1 - smooth(0, 0.35, f)) + 0.004 * Math.sin(Math.min(1, f / 0.8) * Math.PI), f * len]); }
      toes.push(loft(p, r, 16, f => f > 0.8 ? _c.set('#2e211c') : _c.copy(shin).lerp(shinD, 0.7 * (1 - Math.abs(Math.sin(f * 60)) ** 0.4))).rotateY(a));
    }
    const footG = mergeGeometries(toes);
    const ank = [paint(new THREE.TorusGeometry(0.034, 0.01, 8, 20).rotateX(Math.PI / 2), G), paint(new THREE.TorusGeometry(0.031, 0.006, 8, 20).rotateX(Math.PI / 2).translate(0, 0.018, 0), G)];
    for (let i = 0; i < 10; i++) ank.push(ball(0.0095, Math.cos(i / 10 * TAU) * 0.041, -0.012, Math.sin(i / 10 * TAU) * 0.041, G, 1, 1, 1, 8, 6));
    const ankG = mergeGeometries(ank).translate(0, 0.075, 0);
    for (const s of [-1, 1]) {
      const leg = { s, thigh: new THREE.Mesh(cuffG, mScale), shin: new THREE.Mesh(shinG, mSkin), foot: new THREE.Mesh(footG, mSkin), f: V3(), pitch: 0 };
      leg.thigh.add(new THREE.Mesh(thighG, mFeather)); leg.shin.add(new THREE.Mesh(ankG, mGold)); turn.add(leg.thigh, leg.shin, leg.foot); legs.push(leg);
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

  /* ---- wings */
  const primary = [], secondary = [], covert = [];
  const ARM_F = [[0, 0], [0.10, 0.13], [0.25, -0.03], [0.31, 0.1]], ARM_O = [[0, 0], [0.26, 0.06], [0.56, -0.08], [0.9, 0.03]];
  const armAt = (arm, u, k) => { const f = clamp(u) * 3, i = Math.min(2, Math.floor(f)); return mix(arm[i][k], arm[i + 1][k], f - i); };
  const defW = (list, u, len, width, layer, aO, aF, back, tint) => list.push({ len, width, layer, aO, aF, tint, fa: armAt(ARM_F, u, 0), fb: armAt(ARM_F, u, 1) + back, oa: armAt(ARM_O, u, 0), ob: armAt(ARM_O, u, 1) + back });
  for (let i = 0; i < 10; i++) { const k = i / 9; defW(primary, 0.68 + k * 0.32, 0.5 + 0.16 * Math.sin((0.25 + k * 0.6) * Math.PI) - 0.05 * k, 0.1, -0.012 - k * 0.012, mix(0.3, 1.28, k), mix(0.02, -0.1, k), 0, 0.92 + 0.16 * hash(i)); }
  for (let i = 0; i < 12; i++) { const k = i / 11; defW(secondary, 0.1 + k * 0.56, mix(0.34, 0.47, smooth(0, 0.6, k)), 0.115, -k * 0.012, mix(-0.12, 0.26, k), mix(0.12, 0.02, k), 0, 0.92 + 0.16 * hash(i + 20)); }
  [[17, 0.235, 0.09, 0.008, 0], [15, 0.16, 0.08, 0.016, -0.015], [14, 0.115, 0.075, 0.023, -0.032], [13, 0.085, 0.07, 0.028, -0.05]].forEach(([n, len, w, lay, back], r) => {
    for (let i = 0; i < n; i++) { const k = i / (n - 1); defW(covert, k * 0.97, len * mix(0.9, 1.15, k), w, lay - k * 0.006, mix(-0.1, 1.05, k * k), mix(0.1, -0.04, k), back, 0.85 + r * 0.12 + 0.1 * hash(i + r * 9)); }
  });
  const wingMat = map => new THREE.MeshPhysicalMaterial({ map, bumpMap: map, bumpScale: 1.5, side: THREE.DoubleSide, metalness: 0.15, roughness: 0.52, iridescence: 0.3, iridescenceIOR: 1.5, iridescenceThicknessMinimum: 200, iridescenceThicknessMaximum: 400 });
  const longLeaf = leaf(12, 6, 0.12, 0.05);
  const wingMeshes = [
    [primary, longLeaf, wingMat(vaneTexture([[0, '#5a2408'], [0.4, '#c8651c'], [0.75, '#e58a2e'], [1, '#6a2a10']], '#d98a34', 2))],
    [secondary, longLeaf, wingMat(vaneTexture([[0, '#04203c'], [0.45, '#0a3f9c'], [0.8, '#0a78c0'], [1, '#0aa0a8']], '#8fe0a0', 3))],
    [covert, leaf(9, 6, 0.14, 0.06), wingMat(vaneTexture([[0, '#043a2c'], [0.5, '#08703f'], [1, '#179a4c']], '#a8b838', 4, 0.3))],
  ].map(([defs, g, m]) => {
    const im = new THREE.InstancedMesh(g, m, defs.length * 2); im.instanceMatrix.setUsage(THREE.DynamicDrawUsage); im.frustumCulled = false;
    defs.forEach((d, i) => { _c.setScalar(d.tint); im.setColorAt(i * 2, _c); im.setColorAt(i * 2 + 1, _c); }); rig.add(im); return { im, defs };
  });
  const wA = V3(), wB = V3(), wN = V3(), wL = V3(), wW = V3(), wP = V3(), qF = new THREE.Quaternion(), qO = new THREE.Quaternion(), qW = new THREE.Quaternion();
  { const a = V3(Math.cos(-1.12), Math.sin(-1.12), 0), b = V3(-0.27, -0.1, -0.95); b.addScaledVector(a, -b.dot(a)).normalize(); qF.setFromRotationMatrix(_m.makeBasis(a, b, V3().crossVectors(a, b))); }
  function setWings(open, flap, bend, flutter) {
    // open pose: span outwards at the flap angle, chord to the back
    wA.set(Math.cos(flap), Math.sin(flap), 0); wB.set(0, 0, -1); wN.crossVectors(wA, wB); qO.setFromRotationMatrix(_m.makeBasis(wA, wB, wN));
    qW.copy(qF).slerp(qO, open);
    wA.set(1, 0, 0).applyQuaternion(qW); wB.set(0, 1, 0).applyQuaternion(qW); wN.set(0, 0, 1).applyQuaternion(qW);
    const bn = bend * open;
    for (const { im, defs } of wingMeshes) {
      for (let i = 0; i < defs.length; i++) {
        const d = defs[i], a = mix(d.fa, d.oa, open), b = mix(d.fb, d.ob, open), an = mix(d.aF, d.aO, open) + flutter * Math.sin(i * 2.1 + time * 38) * 0.03;
        wL.copy(wB).multiplyScalar(Math.cos(an)).addScaledVector(wA, Math.sin(an)).addScaledVector(wN, 2 * bn * a * Math.sin(an) - 0.035).normalize();
        const press = (1 - open) * smooth(0.07, -0.08, b); // folded: quills of the leading edge sink under the flank feathers
        wL.addScaledVector(wN, 0.3 * press).normalize();
        wP.set(mix(0.215, 0.17, open), 0.9, mix(-0.29, -0.27, open)).addScaledVector(wA, a).addScaledVector(wB, b).addScaledVector(wN, d.layer + 0.03 - 0.085 * press + bn * a * a);
        _x.copy(wN).addScaledVector(wL, -wN.dot(wL)).normalize();
        for (let s = 0; s < 2; s++) {
          if (s) { wP.x *= -1; wL.x *= -1; _x.x *= -1; }
          wW.crossVectors(wL, _x);
          _m.makeBasis(_t.copy(wW).multiplyScalar(d.width), _d.copy(wL).multiplyScalar(d.len), _z.copy(_x).multiplyScalar(d.len)).setPosition(wP);
          im.setMatrixAt(i * 2 + s, _m);
        }
      }
      im.instanceMatrix.needsUpdate = true;
    }
  }

  /* ---- train */
  const ROWS = 18, COLS = 4, F = [];
  const SLIDE = [0, 0, 0.1, 0.2, 0.29, 0.14, 0.05]; // folded: shorter layers tuck into the rump so every eye row shows
  const layers = [ // [count, length, angular half-range, atlas column, scale]
    [25, 1.93, 1.78, 1, 1.12], [20, 1.72, 1.74, 0, 1.2], [17, 1.42, 1.72, 0, 1.15], [14, 1.13, 1.68, 0, 1.05], [11, 0.85, 1.6, 0, 0.9], [13, 0.6, 1.6, 2, 0.7], [9, 0.4, 1.4, 2, 0.55],
  ];
  layers.forEach(([n, len, range, column, k], li) => {
    for (let o = 0; o < n; o++) { // outermost pair first, centre last, so overlaps mirror left to right
      const i = o % 2 ? n - 1 - (o >> 1) : o >> 1, lane = i / (n - 1) * 2 - 1, r = hash(F.length * 3.3);
      const k5 = li % 2 ? 2 : 1.5, half = li % 2 ? 0 : 0.5; // folded feathers stack in a few clear columns
      const fl = li > 4 ? lane : clamp((Math.round(lane * k5 - half) + half) / k5, -1, 1) + 0.035 * lane + 0.02 * (r - 0.5);
      F.push({ li, lane, fl, th: lane * range, len: len * (0.985 + 0.03 * r), column, w: 0.4 * k, texLen: 1.6 * k, ph: r * TAU, delay: 0.55 * Math.abs(lane) + 0.3 * (li / 6) + 0.15 * r });
    }
  });
  const fv = (ROWS + 1) * (COLS + 1), tpos = new Float32Array(F.length * fv * 3), tnor = new Float32Array(F.length * fv * 3);
  const trainU = { uTime: { value: 0 }, uShine: { value: 0 } }, rootP = V3(0, 0.83, -0.56);
  let trainMesh;
  {
    const uv = new Float32Array(F.length * fv * 2), one = F.length * ROWS * COLS * 6, idx = new Uint16Array(one * 2); let q = 0;
    F.forEach((f, n) => { for (let i = 0; i <= ROWS; i++) for (let j = 0; j <= COLS; j++) { const v = n * fv + i * (COLS + 1) + j; uv[v * 2] = (f.column + 0.004 + 0.992 * j / COLS) / 3; uv[v * 2 + 1] = Math.min(0.998, (1 - i / ROWS) * f.len / f.texLen + 0.002); } });
    const emit = n => { for (let i = 0; i < ROWS; i++) for (let j = 0; j < COLS; j++) { const a = n * fv + i * (COLS + 1) + j, b = a + COLS + 1; idx[q++] = a; idx[q++] = a + 1; idx[q++] = b; idx[q++] = a + 1; idx[q++] = b + 1; idx[q++] = b; } };
    for (let n = 0; n < F.length; n++) emit(n);           // display side: long feathers first
    for (let n = F.length - 1; n >= 0; n--) emit(n);      // reverse side: short feathers first
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(tpos, 3).setUsage(THREE.DynamicDrawUsage)); g.setAttribute('normal', new THREE.BufferAttribute(tnor, 3).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('uv', new THREE.BufferAttribute(uv, 2)); g.setIndex(new THREE.BufferAttribute(idx, 1)); g.setDrawRange(0, one);
    const map = trainTexture();
    const m = new THREE.MeshPhysicalMaterial({ map, emissiveMap: map, emissive: col('#ffffff'), emissiveIntensity: 0.22, side: THREE.DoubleSide, transparent: true, depthWrite: false, alphaTest: 0.05, specularIntensity: 0.15, metalness: 0.05, roughness: 0.75, envMapIntensity: 0.5 });
    m.onBeforeCompile = s => {
      Object.assign(s.uniforms, trainU);
      s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vRest;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvRest = position;');
      s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec3 vRest; uniform float uTime, uShine;')
        .replace('#include <map_fragment>', `#include <map_fragment>
          diffuseColor.a = smoothstep(0.06, 0.5, diffuseColor.a);
          float band = 0.5 + 0.5 * sin(length(vRest.xy - vec2(0.0, 0.85)) * 5.0 + vRest.z * 3.0 - uTime * 1.3 + atan(vRest.x, 1.0) * 2.0);
          diffuseColor.rgb *= mix(vec3(0.88, 1.0, 1.1), vec3(1.14, 1.05, 0.9), band);
          float nv = abs(dot(normalize(vNormal), normalize(vViewPosition)));
          diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * vec3(0.75, 0.95, 1.7) + vec3(0.0, 0.01, 0.04), pow(1.0 - nv, 1.5) * 0.8);
          diffuseColor.rgb *= 1.0 + uShine * pow(band, 6.0) * vec3(0.35, 0.4, 0.25);`);
    };
    trainMesh = new THREE.Mesh(g, m); trainMesh.frustumCulled = false; turn.add(trainMesh);
    const cam = V3();
    m.color.set('#c9d6cc');
    trainMesh.onBeforeRender = (r, s, camera) => { // draw back to front from either side
      trainMesh.worldToLocal(cam.setFromMatrixPosition(camera.matrixWorld)).sub(rootP);
      g.setDrawRange(cam.y * (1 - fan) + cam.z * fan >= 0 ? 0 : one, one);
    };
  }
  // stiff true tail behind the train
  const RN = 17, rect = new THREE.InstancedMesh(longLeaf, wingMat(vaneTexture([[0, '#2a1a12'], [0.5, '#7a4a22'], [0.85, '#b07a3a'], [1, '#e0b060']], '#f2d08a', 9)), RN);
  rect.instanceMatrix.setUsage(THREE.DynamicDrawUsage); rect.frustumCulled = false; turn.add(rect);

  const dF = V3(), dO = V3(), dir = V3(), nF = V3(), nrm = V3(), rt = V3(), pp = V3(), openS = { lift: 0, spread: 0 };
  function trainFrame(lane, th, s, layer, ph, tr) { // direction and display normal at arc length s
    const f = s / 1.93, sw = mix(tr.sway, tr.swayTip, f), a = th * (openS.spread + tr.over * 0.5 * openS.lift) + tr.lean * (0.4 + 0.6 * f) + tr.rustle * Math.sin(time * 2.1 + ph) * 0.02 + tr.shiver * Math.sin(time * 46 + ph * 3) * 0.022 + sw * 0.16 * f;
    const wave = tr.stream * Math.sin(s * 3.2 - time * 6 + lane * 0.8);
    const pitch = mix(0.12 + 0.75 * Math.sin(Math.min(1, f * 1.15) * Math.PI) - 0.02 * layer + 0.13 * lane * lane, 0.05 + 0.1 * lane * lane + 0.13 * wave, tr.stream) + mix(tr.droop, tr.droopTip, f);
    const yaw = lane * mix(0.42, 0.34, tr.stream) * (1 - 0.35 * f) + sw * f * 0.6 + 0.012 * tr.rustle * Math.sin(time * 1.7 + ph);
    dF.set(Math.sin(yaw), -Math.sin(pitch), -Math.cos(pitch) * Math.cos(yaw)); nF.set(lane * 0.3, 1, 0).normalize();
    dO.set(Math.sin(a), Math.cos(a), -0.2 + 0.24 * f - tr.back * (0.5 + 0.5 * f) - (sw * f * 0.12 + tr.droopTip * f * 0.8) + 0.012 * tr.rustle * Math.sin(time * 1.4 + ph + s * 2)).normalize();
    dir.copy(dF).multiplyScalar(1 - openS.lift).addScaledVector(dO, openS.lift).normalize();
    nrm.copy(nF).multiplyScalar(1 - openS.lift); nrm.z += openS.lift;
    rt.crossVectors(dir, nrm).normalize(); nrm.crossVectors(rt, dir);
  }
  const stagger = delay => { const p = clamp(fan * 1.4 - 0.4 * delay); openS.lift = smooth(0, 0.8, p); openS.spread = smooth(0.12, 1, p); };
  function setTrain(tr) {
    let v = 0;
    for (let n = 0; n < F.length; n++) {
      const f = F[n], ds = f.len / ROWS, li = f.li; stagger(f.delay);
      const up = openS.lift, k = 0.11 + li * 0.006 + 0.004 * (1 - Math.abs(f.lane));
      // attachment: a small arc on the rump, shorter feathers in front / on top
      pp.set(f.fl * 0.07 * (1 - up) + Math.sin(f.th) * 0.05 * up, (0.021 * li - 0.045 * f.fl * f.fl) * (1 - up) + Math.cos(f.th) * 0.05 * up, 0.022 * li * up + (0.02 * li + SLIDE[li]) * (1 - up)).add(tr.root);
      for (let i = 0; i <= ROWS; i++) {
        trainFrame(f.fl, f.th, i * ds, li, f.ph, tr);
        if (i) pp.addScaledVector(dir, ds);
        const y = pp.y < k ? k - 0.09 + 0.09 * Math.exp((pp.y - k) / 0.09) : pp.y, w = f.w * 0.5 * mix(mix(0.72, 1, up), 1, i / ROWS);
        for (let j = 0; j <= COLS; j++) {
          const x = j / COLS * 2 - 1, cup = 0.11 * x * x * w * (2 * up - 1), e = v * 3;
          tpos[e] = pp.x + rt.x * x * w + nrm.x * cup; tpos[e + 1] = Math.max(0.006, y + rt.y * x * w + nrm.y * cup); tpos[e + 2] = pp.z + rt.z * x * w + nrm.z * cup;
          tnor[e] = nrm.x - rt.x * x * 0.45; tnor[e + 1] = nrm.y - rt.y * x * 0.45; tnor[e + 2] = nrm.z - rt.z * x * 0.45; v++;
        }
      }
    }
    trainMesh.geometry.attributes.position.needsUpdate = trainMesh.geometry.attributes.normal.needsUpdate = true;
    for (let i = 0; i < RN; i++) {
      const lane = i / (RN - 1) * 2 - 1; stagger(0.5 * Math.abs(lane));
      trainFrame(lane * 0.6, lane * 1.55, 0.25, 0, i, tr);
      pp.copy(tr.root).addScaledVector(nrm, mix(-0.1, -0.035, openS.lift) - 0.004 * (i % 2)); nrm.negate(); _x.crossVectors(dir, nrm);
      const L = (0.62 - 0.08 * Math.abs(lane)) * mix(0.7, 1, openS.lift); _m.makeBasis(_x.multiplyScalar(0.13), _d.copy(dir).multiplyScalar(L), _z.copy(nrm).multiplyScalar(L)).setPosition(pp); rect.setMatrixAt(i, _m);
    }
    rect.instanceMatrix.needsUpdate = true;
  }

  /* ================================================================ animation */
  let time = 0, fan = 0, gait = 0, beat = 0, blinkAt = 1.7, blink = 0;
  const w = { idle: 1, walk: 0, fly: 0, dance: 0, sleep: 0 };
  const look = { x: 0, y: 0 }, glance = { x: 0, y: 0, r: 0 }, spd = { v: 0 };
  const act = { call: { t: -1, dur: 1.9 }, hop: { t: -1, dur: 0.8 }, peck: { t: -1, dur: 2.0 } };
  const tail = { root: V3(), rustle: 1, shiver: 0, stream: 0, droop: 0, droopTip: 0, sway: 0, swayTip: 0, lean: 0, over: 0, back: 0 };
  const lag = { crest: 0, crestV: 0, prevY: 1.19 };
  // follow-through: light springs, the tip softer than the base so that motion travels down the train
  const spring = (k, c) => ({ x: 0, v: 0, k, c });
  const run = (s, target, dt) => { s.v += ((target - s.x) * s.k - s.v * s.c) * dt; s.x += s.v * dt; return s.x; };
  const sp = { yawA: spring(60, 9), yawB: spring(24, 4.2), yA: spring(150, 15), yB: spring(60, 7), lean: spring(70, 6), fan: spring(15, 5.6), tx: spring(90, 7), tz: spring(90, 7) };
  const phase = (a, b, c, d, t) => smooth(a, b, t) * (1 - smooth(c, d, t));
  const N7 = new Float32Array(7), rigInv = new THREE.Matrix4(), tgt = V3(), PIV = V3(0, 0.6, -0.03);

  HEAD_S.setScalar(1.24); // generous toy proportions; the neck skin blends into the larger head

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
    gait += dt * 1.15 * spd.v * smooth(0, 0.4, W); beat += dt * 1.05;
    const walkA = W * spd.v, g2 = gait * TAU * 2, flapT = time * TAU * 1.9, flap = Math.sin(flapT), breath = Math.sin(time * mix(1.9, 1.05, S));
    const dStep = beat * TAU, bounce = Math.abs(Math.sin(dStep));

    // body
    turn.rotation.y = D * 0.5 * Math.sin(beat * TAU / 4); turn.position.x = D * 0.05 * Math.sin(dStep / 2);
    const rx = 0.012 * breath * (1 - Y) + 0.02 * Math.sin(g2) * walkA - 0.1 * Y + 0.05 * Y * Math.cos(flapT) + 0.2 * peckE - 0.07 * callE + 0.1 * crouch - 0.12 * hopE - 0.05 * D;
    const rz = 0.045 * Math.sin(gait * TAU) * walkA + 0.075 * D * Math.sin(dStep) + 0.008 * Math.sin(time * 0.7) * awake;
    rig.rotation.set(rx, 0.05 * Math.sin(gait * TAU) * walkA, rz);
    const by = 0.007 * breath + walkA * 0.016 * Math.cos(g2) + Y * (0.2 - 0.055 * Math.sin(flapT - 0.6)) + D * (0.055 * bounce - 0.02) - S * 0.255 - 0.085 * crouch + 0.13 * jump - 0.05 * peckE;
    rig.position.copy(PIV).applyEuler(rig.rotation).negate().add(PIV); rig.position.y += by; rig.updateMatrix();

    // neck pose
    for (let i = 0; i < 7; i++) { let s = 0; for (const m of MODES) s += w[m] * NECK[m][i]; N7[i] = s; }
    const h2 = gait * 2 % 1, thrust = (h2 < 0.35 ? smooth(0, 0.35, h2) : 1 - (h2 - 0.35) / 0.65) - 0.5; // quick thrust, slow hold
    const bobY = 0.012 * breath * (1 - Y) - by * 0.25 * awake * (1 - peckE), dz = 0.075 * thrust * walkA + 0.03 * D * Math.sin(dStep * 2);
    n1.set(0, N7[0], N7[1]); n2.set(0.03 * D * Math.sin(dStep), N7[2] + bobY * 0.6 + 0.05 * callE, N7[3] + dz * 0.5 + 0.02 * callE);
    n3.set(0.05 * D * Math.sin(dStep) + 0.05 * S, N7[4] + bobY + 0.11 * callE - 0.03 * crouch, N7[5] + dz - 0.03 * callE);
    let yaw = (look.x * 0.75 + glance.x) * awake + 0.35 * S, pit = N7[6] - look.y * 0.38 * awake - glance.y - rx * 0.8 - 0.42 * callE, roll = glance.r * 0.55 + 0.12 * D * Math.sin(dStep) + 0.16 * S - rz * 0.7;
    if (peckE > 0) { // reach for the grain in ground space
      rigInv.copy(rig.matrix).invert();
      tgt.set(0, 0.455 + 0.11 * (1 - peckT), 1.0 - 0.02 * (1 - peckT)).applyMatrix4(rigInv); n3.lerp(tgt, peckE);
      tgt.set(0, 0.74, 0.93).applyMatrix4(rigInv); n2.lerp(tgt, peckE); tgt.set(0, 0.90, 0.62).applyMatrix4(rigInv); n1.lerp(tgt, peckE);
      yaw *= 1 - peckE; roll *= 1 - peckE; pit = mix(pit, 1.22 - rx, peckE);
    }
    headE.set(pit, yaw, roll); headQ.setFromEuler(headE); setNeck(yaw);
    jaw.rotation.x = 0.34 * callOpen + 0.18 * peckE * (1 - peckT) + 0.02;

    // crest springs behind the head
    const hy = n3.y + by, vel = (hy - lag.prevY) / Math.max(dt, 1e-3); lag.prevY = hy;
    lag.crestV += (-(lag.crest - clamp(vel * 0.25, -0.5, 0.5)) * 160 - lag.crestV * 14) * dt; lag.crest += lag.crestV * dt;
    crest.rotation.x = lag.crest * 0.7 - 0.22 * Y - 0.2 * S + 0.15 * callE; crest.scale.set(1 + 0.25 * callE + 0.12 * D, 1, 1 + 0.2 * callE);

    // eyes
    if (time > blinkAt) { blink = 1; blinkAt = time + 2.2 + hash(Math.floor(time * 7)) * 3; }
    blink = Math.max(0, blink - dt * 5.5);
    const shut = Math.max(S, Math.sin(blink * Math.PI), 0.3 * callE);
    const puff = smooth(0.55, 1, shut); // the white patch sinks under the down as the eye closes
    for (const l of lids) { l.rotation.x = mix(-0.5, 0.95, smooth(0, 1, shut)); l.userData.patch.position.copy(l.userData.patch.userData.sink).multiplyScalar(puff); }

    // legs
    const tuck = clamp(Y + hopE * smooth(0, 0.6, jump) * 0.75);
    for (const l of legs) {
      const p = ((gait + (l.s > 0 ? 0.5 : 0)) % 1 + 1) % 1, stance = p < 0.6, sw = stance ? 0 : (p - 0.6) / 0.4, lift = Math.sin(sw * Math.PI);
      const z = stance ? mix(0.17, -0.17, p / 0.6) : mix(-0.17, 0.17, smooth(0, 1, sw)), step = Math.max(0, l.s * Math.sin(dStep));
      l.f.set(l.s * (0.125 + 0.02 * D), SOLE + 0.1 * lift * walkA + 0.085 * step * D, 0.06 + z * walkA + 0.05 * step * D + 0.03 * S);
      l.pitch = walkA * 0.75 * lift * (1 - 0.5 * sw) + 0.45 * step * D;
      if (tuck > 0) { tgt.set(l.s * 0.12, 0.455, -0.42).applyMatrix4(rig.matrix); l.f.lerp(tgt, tuck); l.pitch = mix(l.pitch, 2.3, tuck); }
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
    swayBone.matrix.makeTranslation(run(sp.tx, -rz * 0.16 - turnV * 0.012, dt), 0, run(sp.tz, -rx * 0.09 + 0.006 * Math.sin(g2) * walkA - 0.02 * Y, dt)); swayBone.matrixWorldNeedsUpdate = true;
    tail.root.copy(rootP).applyMatrix4(rig.matrix);
    tail.rustle = 1 + 0.8 * D + W * 0.6; tail.shiver = D * (0.35 + 0.65 * smooth(0.2, 0.9, Math.sin(time * 1.7))) + 0.5 * callE + 0.4 * phase(0.15, 0.5, 0.8, 0.99, fan);
    tail.stream = clamp(Y + 0.5 * hopE); tail.back = 0.42 * Y + rx * 0.5;
    trainU.uTime.value = time; trainU.uShine.value = fan;
    setTrain(tail);
  }
  function play(action) { const a = act[action]; if (a && a.t < 0) a.t = 0; }

  update(1e-4, { mode: 'idle', fan: 0, look: { x: 0, y: 0 }, speed: 0 });
  return { group, saddle, update, play };
}
