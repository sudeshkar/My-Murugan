// Festival shows: kavadi, deepam, fireworks, kite, pongal and the vel's victory.
// createShows(scene) -> { start(kind, ctx), stop(), active, focus, update(dt, state) }, the same shape as props.js.
// ctx = { murugan, peacock, handL, velTip, mouth, onEvent }
//
// Each show is a timeline. `events` go to the caller, `poses` go to murugan.setPose, `frame` draws everything
// from the clock. `k` (1 -> 0) is the overall presence, so stop() fades the props while he is let go at once.
// Everything soft (flames, glows, sparks, steam) is drawn by one shared sprite mesh in a single call. Its glow
// keeps some opacity of its own, so it still reads as gold on a white window.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

const { PI, sin, cos, min, max, abs, floor, exp, sqrt, atan2, hypot } = Math;
const TAU = PI * 2, STOP_TIME = 0.4;

// Where the pair stand for each show: [murugan x, z, peacock x, z].
export const SHOW_SPOTS = {
  kavadi: [-0.45, 0, 1.75, -0.7], deepam: [0, 0, 2.05, -0.9], fireworks: [-0.35, 0, 0.95, -0.2],
  kite: [-1.15, 0, 0.35, -0.1], pongal: [-1.15, 0, 1.85, -0.5], surasamharam: [-0.75, 0, 0.75, -0.2], countdown: [0.35, 0, 1.8, -0.4], newyear: [0.35, 0, 1.8, -0.4],
};

// Shows whose props reach into the usual place of the speech bubble want it at this height.
export const BUBBLE_Y = { kavadi: 3.3, deepam: 3.45, pongal: 3.1, countdown: 2.4, newyear: 2.45 };

// ---------- easing ----------
const clamp01 = x => x < 0 ? 0 : x > 1 ? 1 : x;
const lerp = (a, b, s) => a + (b - a) * s;
const ramp = (t, a, b) => { const x = clamp01((t - a) / (b - a)); return x * x * x * (x * (x * 6 - 15) + 10); };
const span = (t, a, b, c, d) => ramp(t, a, b) * (1 - ramp(t, c, d));
const popIn = (t, a, b) => { const x = clamp01((t - a) / (b - a)) - 1; return 1 + 2.4 * x * x * x + 1.4 * x * x; };
const outCubic = x => 1 - (1 - x) ** 3;
const seeded = s => () => (s = (s * 16807) % 2147483647) / 2147483647;
const rand = (a, b) => a + Math.random() * (b - a);
const flicker = (t, a) => 0.6 * sin(t * 13.1 + a * 7.3) + 0.4 * sin(t * 21.7 + a * 3.1);
// The app's lens sits 17.7 away at height 1.6: how much bigger a thing at depth z must be to look the same.
const lens = z => 1 - z / 17.68;
// Smooth motion through keys [time, a, b, ...], still at both ends.
function through(KEY, j, t) {
  let i = 0; while (i < KEY.length - 2 && t > KEY[i + 1][0]) i++;
  const a = KEY[max(0, i - 1)], b = KEY[i], c = KEY[i + 1], d = KEY[min(KEY.length - 1, i + 2)], h = c[0] - b[0], u = clamp01((t - b[0]) / h);
  const m1 = i ? (c[j] - a[j]) / (c[0] - a[0]) * h : 0, m2 = i < KEY.length - 2 ? (d[j] - b[j]) / (d[0] - b[0]) * h : 0, u2 = u * u, u3 = u2 * u;
  return (2 * u3 - 3 * u2 + 1) * b[j] + (u3 - 2 * u2 + u) * m1 + (3 * u2 - 2 * u3) * c[j] + (u3 - u2) * m2;
}

// ---------- modelling helpers (build time only) ----------
const C = h => new THREE.Color(h);
const mix = (a, b, s) => a.clone().lerp(b, clamp01(s));
function paint(geo, color) {
  const p = geo.attributes.position, a = new Float32Array(p.count * 3), v = new THREE.Vector3();
  for (let i = 0; i < p.count; i++) (color.isColor ? color : color(v.fromBufferAttribute(p, i))).toArray(a, i * 3);
  geo.deleteAttribute('uv'); return geo.setAttribute('color', new THREE.BufferAttribute(a, 3));
}
function sculpt(geo, fn) {
  const p = geo.attributes.position, v = new THREE.Vector3();
  for (let i = 0; i < p.count; i++) { fn(v.fromBufferAttribute(p, i)); p.setXYZ(i, v.x, v.y, v.z); }
  geo.computeVertexNormals(); return geo;
}
const place = (geo, x, y, z, rx = 0, ry = 0, rz = 0, s = 1) => geo.applyMatrix4(new THREE.Matrix4().compose(
  new THREE.Vector3(x, y, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, rz)), new THREE.Vector3(s, s, s)));
const ball = (r, color, w = 12, h = 9) => paint(new THREE.SphereGeometry(r, w, h), color);
const rod = (r0, r1, h, color, seg = 8, rows = 1) => paint(new THREE.CylinderGeometry(r0, r1, h, seg, rows), color);
const lathe = (pts, color, seg = 20) => paint(new THREE.LatheGeometry(pts.map(p => new THREE.Vector2(p[0], p[1])), seg), color);
const tube = (pts, r, color, seg = 24, radial = 7) => paint(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts.map(p => new THREE.Vector3(...p))), seg, r, radial), color);
const merge = list => mergeGeometries(list);
const canvasTexture = (w, h, draw) => {
  const c = document.createElement('canvas'); c.width = w; c.height = h; draw(c.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4; return t;
};
const solid = (o = {}) => new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.55, metalness: 0, ...o });
const brass = () => solid({ metalness: 0.6, roughness: 0.34 });
const GOLD = C('#f5b62c'), GOLD_D = C('#b8741a'), RED = C('#c4202c'), CREAM = C('#fff3d2');

// The vel's leaf shaped blade, flat with a ridge, on a short shaft standing on y = 0.
function velGeo(h, shaft) {
  const w = h * 0.27, leaf = u => u < 0.32 ? sin(u / 0.32 * PI / 2) : (1 - (u - 0.32) / 0.68) ** 0.85;
  const blade = sculpt(new THREE.CylinderGeometry(1, 1, 1, 14, 16, true), v => { const u = v.y + 0.5, r = leaf(u); v.set(v.x * w * r, u * h, v.z * w * 0.25 * r); });
  const l = [place(paint(blade, v => mix(GOLD_D, C('#ffdf75'), 0.4 + v.y / h * 0.6)), 0, shaft, 0), place(ball(w * 0.36, RED), 0, shaft + h * 0.33, w * 0.16)];
  if (shaft > 0) l.push(place(rod(h * 0.05, h * 0.05, shaft, GOLD), 0, shaft / 2, 0), place(ball(h * 0.10, GOLD), 0, shaft, 0));
  return merge(l);
}

// ---------- feather pictures ----------
let peacockTex, roosterTex;
function barbs(g, w, h, wide, colour) { // strokes along a shaft, root at the bottom
  g.lineCap = 'round'; g.lineWidth = h * 0.011;
  for (let i = 0; i < 150; i++) {
    const u = i / 149, y = h * (0.96 - 0.78 * u), r = wide(u) * w; g.strokeStyle = colour(u, i);
    for (const s of [-1, 1]) { g.beginPath(); g.moveTo(w / 2, y); g.quadraticCurveTo(w / 2 + s * r * 0.7, y - h * 0.035, w / 2 + s * r, y - h * (0.085 + 0.02 * sin(i * 2.4))); g.stroke(); }
  }
}
function eyeSpot(g, x, y, r, rings) { // the peacock's eye, outer ring first
  for (const [s, c] of rings) { g.fillStyle = c; g.beginPath(); g.ellipse(x, y, r * s * 0.9, r * s, 0, 0, TAU); g.fill(); }
  const q = r * 0.36; g.fillStyle = '#120f4e'; g.beginPath(); g.moveTo(x, y + q); g.bezierCurveTo(x - q * 1.3, y + q * 0.2, x - q * 0.75, y - q, x, y - q * 0.25); g.bezierCurveTo(x + q * 0.75, y - q, x + q * 1.3, y + q * 0.2, x, y + q); g.fill();
}
const CURL = PI / 2, WIDE = { // half width along the feather, for a length of 1; root at 0
  peacock: u => max(0.022 + 0.150 * ramp(u, 0.02, 0.62) * (1 - ramp(u, 0.86, 1)), sqrt(max(0, 0.055 - (u - 0.765) ** 2))),
  rooster: u => 0.020 + 0.150 * sin(PI * min(1, u * 0.94 + 0.04)) ** 0.7 * sqrt(max(0, 1 - u ** 5)),
};
function rim(g, w, h, wide, colour, fill) { // the whole picture is painted, the mesh gives the edge
  g.fillStyle = fill; g.fillRect(0, 0, w, h); return () => { g.strokeStyle = colour; g.lineWidth = 15; g.lineJoin = 'round'; g.beginPath(); for (const s of [-1, 1]) for (let i = 0; i <= 80; i++) { const u = s < 0 ? i / 80 : 1 - i / 80; g.lineTo(w / 2 + s * wide(u) * w * 2, h * (1 - u)); } g.stroke(); };
}
const peacockFeather = () => peacockTex ||= canvasTexture(192, 384, (g, w, h) => {
  const edge = rim(g, w, h, WIDE.peacock, '#04382f', '#0a6a50');
  barbs(g, w, h, u => 0.12 + 0.35 * sin(min(1, u * 1.12) * PI * 0.62) ** 1.5, (u, i) => ['#075c46', '#0f8a5c', '#064a3e', '#2a9e55'][i % 4]); edge();
  g.strokeStyle = '#e0b85a'; g.lineWidth = 7; g.beginPath(); g.moveTo(w / 2, h); g.lineTo(w / 2, h * 0.3); g.stroke();
  eyeSpot(g, w / 2, h * 0.235, 78, [[1, '#0b5a45'], [0.93, '#5aa832'], [0.84, '#eda728'], [0.70, '#a5521c'], [0.56, '#0fb0c4'], [0.42, '#1248b0']]);
});
const roosterFeather = () => roosterTex ||= canvasTexture(192, 384, (g, w, h) => {
  const a = C('#ff9f1a'), b = C('#e2301a'), c = C('#8c0f22'), edge = rim(g, w, h, WIDE.rooster, '#6d0c1a', '#c42a1a');
  barbs(g, w, h, u => 0.14 + 0.30 * sin(min(1, 0.12 + u * 0.9) * PI) ** 0.8, (u, i) => '#' + (u < 0.4 ? mix(a, b, u / 0.4) : mix(b, c, (u - 0.4) / 0.6)).offsetHSL(0, 0, i % 3 ? 0 : 0.08).getHexString()); edge();
  g.strokeStyle = '#ffd98a'; g.lineWidth = 7; g.beginPath(); g.moveTo(w / 2, h); g.lineTo(w / 2, h * 0.12); g.stroke();
});
// Root at the origin, growing along +Y, bent a little so light rolls over it.
const featherGeo = (len, wide, bend = 0.10, sickle = 0) => { const rows = 26, g = new THREE.PlaneGeometry(1, 1, 4, rows), p = g.attributes.position, uv = g.attributes.uv;
  for (let i = 0; i < p.count; i++) { const u = sin((p.getY(i) + 0.5) * CURL), x = p.getX(i) * 2 * wide(u); uv.setXY(i, 0.5 + x * 2, u); p.setXYZ(i, (x + sickle * u * u) * len, u * len, (-bend * u * u - 0.5 * x * x) * len); }
  g.computeVertexNormals(); return g; };
const featherMat = map => new THREE.MeshStandardMaterial({ map, side: THREE.DoubleSide, roughness: 0.5, emissive: 0xffffff, emissiveMap: map, emissiveIntensity: 0.10 });
// A marigold: a pompom of ruffled petals.
const marigoldGeo = r => { const a = C('#dd560a'), b = C('#ffbe20'); return paint(sculpt(new THREE.SphereGeometry(1, 16, 10), v => {
  v.multiplyScalar(r * (1 + 0.16 * sin(atan2(v.x, v.z) * 7 + v.y * 9) * sin(v.y * 13 + 1))); v.y *= 0.8;
}), v => mix(a, b, (v.length() / r - 0.72) * 2.6)); };
const leafGeo = (len, w) => sculpt(paint(new THREE.PlaneGeometry(1, 1, 2, 10), v => mix(C('#2c8f3a'), C('#a6d64c'), v.y + 0.5 + abs(v.x))), v => {
  const u = v.y + 0.5, x = v.x; v.set(x * w * sin(PI * min(1, u * 0.9 + 0.1)) ** 0.8 + 0.62 * len * u * u, u * len * (1 - 0.32 * u * u), -abs(x) * w * 0.5);
});

// ---------- per-frame scratch ----------
const V1 = new THREE.Vector3(), V3 = new THREE.Vector3(), S1 = new THREE.Vector3(), COL = new THREE.Color();
const Q1 = new THREE.Quaternion(), Q2 = new THREE.Quaternion(), E1 = new THREE.Euler(), M1 = new THREE.Matrix4(), Z = new THREE.Vector3(0, 0, 1);
const setInst = (m, i, x, y, z, rx, ry, rz, sx, sy = sx, sz = sx) => m.setMatrixAt(i, M1.compose(V3.set(x, y, z), Q1.setFromEuler(E1.set(rx, ry, rz)), S1.set(sx, sy, sz)));
function instanced(geo, mat, n) {
  const m = new THREE.InstancedMesh(geo, mat, n); m.frustumCulled = false; m.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  M1.makeScale(0, 0, 0); for (let i = 0; i < n; i++) m.setMatrixAt(i, M1); return m;
}
const mesh = (geo, mat) => { const m = new THREE.Mesh(geo, mat); m.frustumCulled = false; return m; };
const OVER = { // premultiplied colour, so one mesh can hold both light and solid shapes
  transparent: true, depthWrite: false, toneMapped: false, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor, blendSrcAlpha: THREE.OneFactor, blendDstAlpha: THREE.OneMinusSrcAlphaFactor,
};

// ============================================================ sprites
// Shapes in the picture: 4 x 4 cells of 128 px.
const GLOW = 0, STAR = 1, PETAL = 2, FLAME = 3, PUFF = 4, BEAD = 5, RAYS = 6, EMBER = 7, BOLT = 8, STREAK = 9, EDGE = 10;
function atlas() {
  const t = canvasTexture(512, 512, g => {
    const cell = (i, fn) => { g.save(); g.translate((i % 4) * 128 + 64, floor(i / 4) * 128 + 64); g.beginPath(); g.rect(-63, -63, 126, 126); g.clip(); fn(); g.restore(); };
    const radial = (r, stops, x = 0, y = 0) => { const q = g.createRadialGradient(x, y, 0, x, y, r); for (const [p, a] of stops) q.addColorStop(p, `rgba(255,255,255,${a})`); g.fillStyle = q; g.fillRect(-64, -64, 128, 128); };
    cell(GLOW, () => radial(62, [[0, 0.95], [0.2, 0.55], [0.5, 0.17], [0.8, 0.03], [1, 0]]));
    cell(STAR, () => { radial(30, [[0, 1], [0.35, 0.5], [1, 0]]); g.fillStyle = '#fff'; g.beginPath(); for (let i = 0; i < 8; i++) { const r = i % 2 ? 9 : 60, a = i / 8 * TAU; g.lineTo(cos(a) * r, sin(a) * r); } g.fill(); });
    cell(PETAL, () => { const q = g.createLinearGradient(0, -58, 0, 58); q.addColorStop(0, '#fff'); q.addColorStop(1, '#cfcfcf'); g.fillStyle = q; g.beginPath(); g.moveTo(0, 56); g.bezierCurveTo(-52, 22, -40, -44, 0, -56); g.bezierCurveTo(40, -44, 52, 22, 0, 56); g.fill(); });
    cell(FLAME, () => { // orange skin, yellow body, pale heart, blue at the wick
      const drop = (w, h, y, c) => { g.fillStyle = c; g.beginPath(); g.moveTo(0, y); g.bezierCurveTo(-w, y - h * 0.10, -w * 0.95, y - h * 0.48, 0, y - h); g.bezierCurveTo(w * 0.95, y - h * 0.48, w, y - h * 0.10, 0, y); g.fill(); };
      g.filter = 'blur(2.5px)'; drop(44, 114, 58, '#f4730d'); g.filter = 'blur(3px)'; drop(33, 90, 55, '#ffb01f'); drop(20, 60, 52, '#fff0a8'); g.filter = 'none'; g.globalAlpha = 0.5; drop(10, 18, 58, '#4a74ff');
    });
    cell(PUFF, () => { const rnd = seeded(5); for (let i = 0; i < 16; i++) { const a = rnd() * TAU, r = rnd() * 28; radial(30, [[0, 0.20], [0.6, 0.09], [1, 0]], cos(a) * r, sin(a) * r); } });
    cell(BEAD, () => radial(60, [[0, 1], [0.45, 1], [0.62, 0.55], [1, 0]]));
    cell(RAYS, () => { for (let i = 0; i < 16; i++) { g.save(); g.rotate(i / 16 * TAU); const l = i % 2 ? 60 : 46, q = g.createLinearGradient(0, 0, 0, -l); q.addColorStop(0, 'rgba(255,255,255,.65)'); q.addColorStop(1, 'rgba(255,255,255,0)'); g.fillStyle = q; g.beginPath(); g.moveTo(0, 0); g.lineTo(-7, -l); g.lineTo(7, -l); g.fill(); g.restore(); } });
    cell(EMBER, () => { // a slanted eye, inner corner low and to the right
      const eye = (s, c) => { g.fillStyle = c; g.beginPath(); g.moveTo(-52 * s, -20 * s); g.quadraticCurveTo(8 * s, -26 * s, 50 * s, 18 * s); g.quadraticCurveTo(-14 * s, 34 * s, -52 * s, -20 * s); g.fill(); };
      g.filter = 'blur(5px)'; eye(1.05, '#ff4d10'); g.filter = 'blur(1px)'; eye(0.86, '#ff8a1e'); eye(0.52, '#fff0a0');
    });
    cell(BOLT, () => { g.lineJoin = 'round'; for (const [w, a] of [[16, 0.25], [6, 1]]) { g.lineWidth = w; g.strokeStyle = `rgba(255,255,255,${a})`; g.beginPath(); for (const p of [[-8, -58], [10, -26], [-14, -8], [12, 18], [-4, 32], [4, 58]]) g.lineTo(...p); g.stroke(); } });
    cell(STREAK, () => { g.scale(0.22, 1); const q = g.createRadialGradient(0, 0, 0, 0, 0, 60); q.addColorStop(0, '#fff'); q.addColorStop(0.35, 'rgba(255,255,255,.8)'); q.addColorStop(1, 'rgba(255,255,255,0)'); g.fillStyle = q; g.fillRect(-280, -63, 560, 126); });
    cell(EDGE, () => radial(62, [[0, 0], [0.62, 0], [0.80, 0.9], [0.9, 0.35], [1, 0]]));
  });
  t.colorSpace = THREE.NoColorSpace; t.premultiplyAlpha = true; return t;
}

const MAX = 1700, PARTS = 620, F = 18;
function createSprites(scene) {
  const plane = new THREE.PlaneGeometry(1, 1), geo = new THREE.InstancedBufferGeometry();
  geo.index = plane.index; geo.setAttribute('position', plane.attributes.position); geo.setAttribute('uv', plane.attributes.uv);
  const bufs = ['iPos', 'iFit', 'iCol'].map(n => { const a = new THREE.InstancedBufferAttribute(new Float32Array(MAX * 4), 4); a.setUsage(THREE.DynamicDrawUsage); geo.setAttribute(n, a); return a; });
  const [A, B, K] = bufs.map(b => b.array);
  const m = mesh(geo, new THREE.ShaderMaterial({
    ...OVER, side: THREE.DoubleSide, uniforms: { map: { value: atlas() } },
    // iPos: place, turn. iFit: width, height, shape, body. A flame stands on its foot.
    vertexShader: `attribute vec4 iPos, iFit, iCol; varying vec2 vUv; varying vec4 vCol; varying float vBody, vShape; varying vec2 vAt;
      void main() {
        vShape = iFit.z; vAt = position.xy * 2.0; float s = sin(iPos.w), c = cos(iPos.w); vec2 q = position.xy; if (iFit.z == ${FLAME}.0) q.y += 0.45; vec2 p = q * iFit.xy;
        vec4 mv = modelViewMatrix * vec4(iPos.xyz, 1.0); mv.xy += vec2(c * p.x - s * p.y, s * p.x + c * p.y); gl_Position = projectionMatrix * mv;
        vec2 cell = vec2(mod(iFit.z, 4.0), 3.0 - floor(iFit.z / 4.0)); vUv = (cell + 0.02 + 0.96 * uv) / 4.0; vCol = iCol; vBody = iFit.w; }`,
    fragmentShader: `uniform sampler2D map; varying vec2 vUv; varying vec4 vCol; varying float vBody, vShape; varying vec2 vAt;
      void main() {
        vec4 t = texture2D(map, vUv); float d = length(vAt), f = max(0.0, 1.0 - d); // large lights are computed, so they never show steps
        if (vShape == ${GLOW}.0) t = vec4(f * f * (0.35 + 0.6 * f * f));
        else if (vShape == ${RAYS}.0) { float a = atan(vAt.y, vAt.x) * 8.0, w = pow(0.5 + 0.5 * cos(a), 3.0) + 0.55 * pow(0.5 - 0.5 * cos(a), 6.0); t = vec4(0.75 * f * w * smoothstep(0.0, 0.10, d)); }
        else if (vShape == ${EDGE}.0) t = vec4(0.9 * smoothstep(0.55, 0.80, d) * smoothstep(1.0, 0.80, d));
        t *= vCol.a; if (vShape == ${GLOW}.0) t += t.a > 0.01 ? (fract(sin(dot(gl_FragCoord.xy, vec2(12.99, 78.23))) * 43758.5) - 0.5) / 255.0 : 0.0; if (t.a < 0.004) discard; gl_FragColor = vec4(min(t.rgb * vCol.rgb, vec3(1.0)), t.a * vBody); }`,
  }));
  m.renderOrder = 18; m.visible = false; m.name = 'shows-sprites'; scene.add(m);
  const D = new Float32Array(PARTS * F); // x y z, vx vy vz, gravity, drag, age, life, size, grow, r g b, body, shape, spin
  let n = 0, head = 0;
  return {
    mesh: m,
    begin() { n = 0; },
    // body: 1 covers what is behind it, 0 only adds light (and would vanish on white). A negative width mirrors the shape
    put(shape, x, y, z, w, h, turn, c, a, body = 0.85) {
      if (n >= MAX || a <= 0.004 || h <= 0) return; const i = n++ * 4;
      A[i] = x; A[i + 1] = y; A[i + 2] = z; A[i + 3] = turn; B[i] = w; B[i + 1] = h; B[i + 2] = shape; B[i + 3] = body; K[i] = c[0]; K[i + 1] = c[1]; K[i + 2] = c[2]; K[i + 3] = min(1, a);
    },
    emit(shape, x, y, z, vx, vy, vz, grav, drag, life, size, grow, c, body = 0.9, spin = 0) {
      const i = head * F; head = (head + 1) % PARTS;
      D[i] = x; D[i + 1] = y; D[i + 2] = z; D[i + 3] = vx; D[i + 4] = vy; D[i + 5] = vz; D[i + 6] = grav; D[i + 7] = drag; D[i + 8] = 0; D[i + 9] = life; D[i + 10] = size; D[i + 11] = grow; D[i + 12] = c[0]; D[i + 13] = c[1]; D[i + 14] = c[2]; D[i + 15] = body; D[i + 16] = shape; D[i + 17] = spin;
    },
    step(dt, hurry) {
      for (let q = 0, i = 0; q < PARTS; q++, i += F) {
        if (D[i + 9] <= 0) continue; const age = D[i + 8] += dt * hurry, u = age / D[i + 9]; if (u >= 1) { D[i + 9] = 0; continue; }
        const f = exp(-D[i + 7] * dt); D[i + 3] *= f; D[i + 4] = D[i + 4] * f - D[i + 6] * dt; D[i + 5] *= f; D[i] += D[i + 3] * dt; D[i + 1] += D[i + 4] * dt; D[i + 2] += D[i + 5] * dt;
        if (n >= MAX) continue; const sh = D[i + 16], petal = sh === PETAL, s = D[i + 10] * (1 + D[i + 11] * u), o = n++ * 4;
        A[o] = D[i] + (petal ? sin(age * 2.6 + q) * 0.05 : 0); A[o + 1] = D[i + 1]; A[o + 2] = D[i + 2]; A[o + 3] = q + D[i + 17] * age;
        B[o] = petal ? s * (0.35 + 0.6 * abs(cos(age * 3.1 + q))) : s; B[o + 1] = s; B[o + 2] = sh; B[o + 3] = D[i + 15];
        K[o] = D[i + 12]; K[o + 1] = D[i + 13]; K[o + 2] = D[i + 14]; K[o + 3] = petal ? min(1, u * 8) * min(1, (1 - u) * 4) : sh === PUFF ? sin(PI * sqrt(u)) : min(1, u * 12) * (1 - u) ** 0.8;
      }
    },
    end() { m.visible = n > 0; geo.instanceCount = n; if (n) for (const b of bufs) { b.clearUpdateRanges(); b.addUpdateRange(0, n * 4); b.needsUpdate = true; } },
  };
}
const rgb = h => { const c = new THREE.Color().setStyle(h, THREE.LinearSRGBColorSpace); return [c.r, c.g, c.b]; };
const WHITE = [1, 1, 1], AMBER = rgb('#ffa51f'), HONEY = rgb('#ffc93a'), PALE = rgb('#ffe694'), FIRE = rgb('#ff7a1c'), ROSE = rgb('#ff4f86'), CORAL = rgb('#ff7b3a'), LEAF = rgb('#25b562'), LIME = rgb('#8fd23c'), TEAL = rgb('#17b7c0'), ROYAL = rgb('#2a55d8'), RUBY = rgb('#ff3b4e'), VIOLET = rgb('#8a63e8'), DUSK = rgb('#6a5f96'), WINE = rgb('#7c1022'), ASH = rgb('#a88a78'), LILAC = rgb('#cdbcff'), MIST = rgb('#d9dae8'), MILK = rgb('#fff6df');
const PETALS = [rgb('#ffa21a'), rgb('#ff7d1f'), rgb('#ffd23c'), rgb('#f2486f')], SPARKS = [HONEY, AMBER, PALE, FIRE];
const any = list => list[floor(Math.random() * list.length)];
const handAt = (ctx, m, out) => ctx.handL ? ctx.handL.getWorldPosition(out) : out.set(m.x + 0.55, 1, 0.25);

// ============================================================ kavadi
function buildKavadi(root, S) {
  const STEP = PI / 5.4, T0 = 2.35, N = 17, RX = 0.74, RY = 1.34, Y0 = 0.225;
  const g = new THREE.Group(); root.add(g);
  const arc = (a, r = 1) => [cos(a) * RX * r, Y0 + sin(a) * RY * r]; // a: 0 at his left end, PI at his right
  const band = (r, z, w) => tube([...Array(41)].map((_, i) => [...arc(i / 40 * PI, r), z]), w, GOLD, 56, 7);
  // the arched panel: red silk with a green and gold zigzag, between gold rims
  const panel = new THREE.PlaneGeometry(1, 1, 60, 5), at = panel.attributes.position;
  for (let i = 0; i < at.count; i++) { const w = at.getY(i) + 0.5, p = arc((at.getX(i) + 0.5) * PI, lerp(0.90, 1.10, w)); at.setXYZ(i, p[0], p[1], 0.035 * sin(w * PI)); }
  panel.computeVertexNormals();
  const silk = canvasTexture(512, 32, (q, w, h) => { q.fillStyle = '#c81f30'; q.fillRect(0, 0, w, h); for (const [c, d] of [['#0f7a52', 0], ['#ffd24a', 1]]) { q.fillStyle = q.strokeStyle = c; q.lineWidth = 5; q.beginPath(); q.moveTo(-26, h); for (let i = 0; i < 22; i++) { q.lineTo(i * 25.6 - 13, h * 0.25); q.lineTo(i * 25.6, h); } if (d) q.stroke(); else q.fill(); } });
  const board = mesh(panel, new THREE.MeshStandardMaterial({ map: silk, side: THREE.DoubleSide, roughness: 0.6 }));
  const wood = C('#8a4b22'), bits = [band(0.895, 0.012, 0.022), band(1.105, 0.012, 0.026)];
  bits.push(place(rod(0.030, 0.030, 1.62, v => abs(v.y) > 0.66 ? GOLD : floor((v.y + 2) * 14) % 2 ? wood : RED, 10, 46), 0, Y0, 0, 0, 0, PI / 2));
  for (const s of [-1, 1]) bits.push(place(ball(0.055, GOLD), s * 0.83, Y0, 0));
  for (let i = 0; i < 25; i++) bits.push(place(ball(0.021, i % 2 ? CREAM : GOLD, 8, 6), ...arc((i + 0.5) / 25 * PI), 0.048));
  bits.push(place(velGeo(0.36, 0.08), 0, Y0 + RY * 1.10, 0.03), place(paint(new THREE.TorusGeometry(0.085, 0.02, 8, 18), GOLD), 0, Y0 + RY * 1.10 + 0.02, 0.03));
  const metal = mesh(merge(bits), solid({ metalness: 0.4, roughness: 0.38 }));
  const NF = 15, NM = 25, feathers = instanced(featherGeo(0.58, WIDE.peacock), featherMat(peacockFeather()), NF), flowers = instanced(marigoldGeo(0.062), solid({ roughness: 0.8 }), NM + 10);
  const bells = instanced(merge([lathe([[0.001, 0], [0.014, -0.004], [0.020, -0.03], [0.030, -0.052], [0.040, -0.064], [0.034, -0.062], [0.001, -0.03]], GOLD, 12), place(ball(0.013, GOLD_D, 8, 6), 0, -0.066, 0)]), brass(), 10);
  // little milk pots hang from both ends
  const pots = instanced(merge([lathe([[0.001, -0.23], [0.055, -0.225], [0.092, -0.17], [0.088, -0.13], [0.080, -0.112], [0.045, -0.085], [0.062, -0.062], [0.058, -0.06], [0.03, -0.075], [0.001, -0.075]], v => v.y > -0.135 && v.y < -0.105 ? RED : GOLD, 18), place(rod(0.005, 0.005, 0.07, wood, 5), 0, -0.03, 0)]), brass(), 2);
  g.add(board, metal, feathers, flowers, bells, pots);
  const lag = { x: 0, z: 0, vx: 0, vz: 0 }, pos = new THREE.Vector3(), quat = new THREE.Quaternion(), e = new THREE.Euler(), sp1 = T0 + 6 * STEP, sp2 = T0 + 12 * STEP;
  let shed = 0, landed = false;
  const events = [[2.0, 'on'], [sp1, 'spin'], [sp2, 'spin'], [12.5, 'off']]; for (let i = 0; i < N; i++) events.push([T0 + i * STEP, 'step']); events.sort((a, b) => a[0] - b[0]);
  return {
    dur: 14.6, events, poses: [[0.7, 'receive'], [T0, 'kavadi'], [T0 + N * STEP, 'receive'], [13.1, null]],
    reset() { lag.x = lag.z = lag.vx = lag.vz = 0; landed = false; },
    act(t, dt, mu) {
      const sway = span(t, T0, T0 + 0.6, 11.8, 12.4), b = (t - T0) / STEP;
      mu.setTurn?.(TAU * (ramp(t, sp1, sp1 + 3.4 * STEP) - ramp(t, sp2, sp2 + 3.4 * STEP)) + sway * 0.55 * sin(b * PI / 2), sway * 0.30 * sin(b * PI / 4));
    },
    frame(t, dt, k, ctx, m, target) {
      const chest = ctx.murugan?.shoulders?.[0]?.parent, down = ramp(t, 0.35, 2.0), up = ramp(t, 12.5, 14.1), beat = max(0, t - T0) / STEP, dancing = span(t, T0, T0 + 0.5, 12, 12.5);
      if (chest) { chest.updateWorldMatrix(true, false); chest.matrixWorld.decompose(pos, Q2, S1); } else { pos.set(m.x, 0.8, m.z); Q2.identity(); }
      quat.slerp(Q2, t < 2 ? 1 : 1 - exp(-dt * 16));
      if (t > 2 && !landed) { landed = true; lag.vx = 2.2; for (let i = 0; i < 18; i++) { const a = i / 17 * PI; S.emit(STAR, pos.x + cos(a) * 0.8, pos.y + 0.2 + sin(a) * 1.3, 0.15, cos(a) * 0.7, sin(a) * 0.7, 0.1, 0.3, 1.5, 0.9, 0.17, -0.5, SPARKS[i % 3], 0.9, 2); } }
      // feathers and hanging things swing after the body
      e.setFromQuaternion(quat, 'YXZ'); const ax = -e.x * 2 + 0.10 * dancing * abs(sin(beat * PI)), az = -e.z * 2.2;
      lag.vx += ((ax - lag.x) * 90 - lag.vx * 6) * dt; lag.x += lag.vx * dt; lag.vz += ((az - lag.z) * 70 - lag.vz * 5) * dt; lag.z += lag.vz * dt;
      const size = k * popIn(t, 0.25, 1.0) * (1 - ramp(t, 13.3, 14.2));
      g.visible = size > 0.004; g.scale.setScalar(max(0.001, size)); g.quaternion.copy(quat);
      g.position.copy(V1.set(0, 0, -0.13).applyQuaternion(quat)).add(pos); g.position.y += 1.75 * (1 - down) + 1.3 * up + (1 - size) * 0.8;
      for (let i = 0; i < NF; i++) { const a = lerp(0.10, PI - 0.10, i / (NF - 1)), p = arc(a, 1.09), wave = 0.05 * sin(t * 2.1 + i * 0.7) + 0.11 * dancing * sin(beat * PI + i * 0.45); setInst(feathers, i, p[0], p[1], -0.02 - (i % 2) * 0.012, lag.x * 0.9, 0, atan2(sin(a) * RY * 0.8, cos(a) * RX) - PI / 2 + lag.z * 0.6 + wave, 0.86 + 0.14 * sin(a)); }
      for (let i = 0; i < NM; i++) { const p = arc((i + 0.5) / NM * PI, 0.85); setInst(flowers, i, p[0], p[1], 0.045, 0, 0, i * 1.7 + lag.z, 1); }
      for (let i = 0; i < 10; i++) { const s = i < 5 ? 1 : -1, j = i % 5; setInst(flowers, NM + i, s * 0.77 + sin(lag.z) * j * 0.06, Y0 - 0.05 - j * 0.088, 0.05 + sin(lag.x) * j * 0.07, 0, 0, j * 2, 0.72 - j * 0.05); }
      for (let i = 0; i < 10; i++) { const p = arc((i + 0.5) / 10 * PI, 0.80); setInst(bells, i, p[0], p[1] + 0.02, 0.05, lag.x * 1.6, 0, lag.z * 1.6 + 0.35 * dancing * sin(t * 17 + i), 1.15); }
      for (let i = 0; i < 2; i++) setInst(pots, i, (i ? -1 : 1) * 0.63, Y0 - 0.02, 0.04, lag.x * 1.3, 0, lag.z * 1.4, 1.05);
      feathers.instanceMatrix.needsUpdate = flowers.instanceMatrix.needsUpdate = bells.instanceMatrix.needsUpdate = pots.instanceMatrix.needsUpdate = true;
      const light = max(span(t, 0.1, 0.9, 1.9, 3.0), span(t, 12.4, 13.0, 13.6, 14.5)) * k, cy = g.position.y + 0.95;
      S.put(RAYS, g.position.x, cy, -0.9, 3.9, 3.9, t * 0.25, HONEY, light * 0.75, 0.8); S.put(GLOW, g.position.x, cy, -0.92, 3.5, 3.7, 0, AMBER, light * 0.65 + 0.12 * k * dancing, 0.75);
      if (t < 13.6 && k === 1 && (shed += dt * (light > 0.3 ? 26 : dancing > 0.5 ? 9 : 0)) > 1) {
        shed = 0; const a = rand(0, PI), r = rand(1.0, 1.35), x = g.position.x + cos(a) * RX * r, y = g.position.y + Y0 + sin(a) * RY * r;
        if (light > 0.3) S.emit(STAR, x, y, 0.1, rand(-0.1, 0.1), rand(-0.1, 0.4), 0, -0.2, 1, 0.9, rand(0.07, 0.15), -0.4, any(SPARKS), 0.9, 1);
        else S.emit(PETAL, x, y, -0.3, cos(a) * 0.35, 0.25, 0, 0.55, 1.1, 2.6, rand(0.09, 0.13), 0, any(PETALS), 1, rand(-3, 3));
      }
      target.set(m.x + (t < 2 ? 0.1 : 0.5 * sin(beat * PI / 4)), t < 2 ? 3.2 - down : 1.9 + 1.6 * up, 1);
    },
  };
}

// ============================================================ deepam
const KOLAM = (() => { // strokes in drawing order: [point at a, from, to, steps, ink from, ink to, width]
  const ring = r => a => [cos(a) * r, sin(a) * r], petals = (r0, r1, k) => a => { const r = r0 + (r1 - r0) * abs(sin(a * k / 2)) ** 0.8; return [cos(a) * r, sin(a) * r]; };
  const loop = s => a => { const r = 0.62 + s * 0.13 * cos(a * 8), b = a + s * 0.10 * sin(a * 8); return [cos(b) * r, sin(b) * r]; }; // two loops laced round each other
  return [[ring(0.17), 0, TAU, 36, 0, 0.08, 1], [petals(0.20, 0.44, 8), 0, TAU, 160, 0.08, 0.30, 1], [loop(1), 0, TAU, 220, 0.30, 0.52, 1.05], [loop(-1), TAU, 0, 220, 0.42, 0.64, 1.05], [ring(0.83), 0, TAU, 120, 0.62, 0.76, 1.2], [petals(0.86, 1.0, 16), 0, TAU, 260, 0.74, 1.0, 1.1]];
})();
let kolamShape;
function kolamGeo() {
  if (kolamShape) return kolamShape; const P = [], U = [], IX = []; let n = 0;
  for (const [f, a0, a1, steps, u0, u1, w] of KOLAM) for (let i = 0; i <= steps; i++) {
    const a = lerp(a0, a1, i / steps), d = (a1 - a0) / steps * 0.5, p = f(a), q = f(a + d), o = f(a - d);
    for (const e of [-1, 1]) { P.push(p[0], p[1], q[0] - o[0], q[1] - o[1]); U.push(lerp(u0, u1, i / steps), e * w * 0.5); }
    if (i) IX.push(n - 2, n - 1, n, n - 1, n + 1, n); n += 2;
  }
  const g = kolamShape = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(n * 3), 3)); g.setAttribute('at', new THREE.Float32BufferAttribute(P, 4)); g.setAttribute('ink', new THREE.Float32BufferAttribute(U, 2)); g.setIndex(IX); return g;
}
function buildKolam(color, order) {
  const m = mesh(kolamGeo(), new THREE.ShaderMaterial({
    ...OVER, side: THREE.DoubleSide, uniforms: { size: { value: new THREE.Vector2(1, 1) }, wide: { value: 0.03 }, upto: { value: 0 }, turn: { value: 0 }, ink: { value: new THREE.Vector4(...color, 1) }, hot: { value: 0 } },
    vertexShader: `attribute vec4 at; attribute vec2 ink; uniform vec2 size; uniform float wide, turn; varying float vU;
      void main() { mat2 r = mat2(cos(turn), sin(turn), -sin(turn), cos(turn)); vec2 p = r * at.xy * size, d = normalize(r * at.zw * size + vec2(1e-6, 0.0)); vU = ink.x;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(p + vec2(-d.y, d.x) * ink.y * wide, 0.0, 1.0); }`,
    fragmentShader: `uniform float upto, hot; uniform vec4 ink; varying float vU;
      void main() { if (vU > upto) discard; float fresh = upto > 1.0 ? 0.0 : smoothstep(0.10, 0.0, upto - vU); gl_FragColor = vec4(mix(ink.rgb, vec3(1.0, 0.82, 0.34), max(fresh, hot)) * ink.a, ink.a); }`,
  }));
  m.renderOrder = order; return m;
}
function buildDeepam(root, S) {
  // The app looks along the ground, so the drawing is tipped up a little to be seen, behind his feet.
  const RX = 1.72, RY = 0.27, CY = 0.145, BZ = -1.3, back = lens(BZ), under = buildKolam(rgb('#c23a12'), -6), ink = buildKolam(rgb('#fff1c9'), -5), halo = buildKolam(rgb('#f5a81c'), -9);
  root.add(under, ink, halo);
  const small = merge([lathe([[0.001, 0], [0.06, 0], [0.065, 0.012], [0.03, 0.028], [0.034, 0.045], [0.10, 0.07], [0.135, 0.105], [0.140, 0.125], [0.125, 0.122], [0.09, 0.095], [0.001, 0.088]], v => v.y > 0.115 ? C('#ffe08a') : v.y > 0.092 ? RED : GOLD, 22), place(sculpt(ball(0.05, GOLD, 10, 8), v => { v.z *= 1.5; v.y *= 0.55; }), 0, 0.108, 0.125), place(rod(0.009, 0.011, 0.07, CREAM, 6), 0, 0.135, 0.12, 0.5)]);
  const tall = merge([lathe([[0.001, 0], [0.19, 0], [0.20, 0.03], [0.15, 0.06], [0.07, 0.10], [0.035, 0.15], [0.05, 0.19], [0.028, 0.23], [0.026, 0.42], [0.052, 0.45], [0.026, 0.48], [0.024, 0.70], [0.05, 0.735], [0.04, 0.77], [0.14, 0.80], [0.195, 0.84], [0.20, 0.865], [0.17, 0.86], [0.10, 0.835], [0.03, 0.835], [0.026, 0.90], [0.05, 0.93], [0.03, 0.96], [0.001, 0.98]], v => abs(v.y - 0.45) < 0.012 || abs(v.y - 0.735) < 0.012 ? RED : GOLD, 26),
    place(velGeo(0.20, 0.02), 0, 0.95, 0), ...[0, 1, 2, 3, 4].map(i => { const a = i / 5 * TAU + PI / 2; return place(ball(0.03, GOLD, 8, 6), cos(a) * 0.195, 0.86, sin(a) * 0.195); })]);
  // front to back, left and right in turn: [angle on the ellipse, tall]
  const L = [[-1.05], [-2.09], [-0.52], [-2.62], [0.0], [3.14], [0.80], [2.34], [0.36, 1], [2.78, 1]].map(([a, big]) => { const z = -sin(a) * 0.95, c = lens(z); return { x: cos(a) * (big ? 1.42 : RX * 0.97), y: 1.6 + (CY + sin(a) * RY * (big ? 0.9 : 0.97) - (big ? 0.02 : 0.05) - 1.6) * c, z, c, big, s: big ? 1.12 : 1.12 - 0.10 * sin(a) }; });
  const cups = instanced(small, brass(), L.length), stands = instanced(tall, brass(), 2); root.add(cups, stands);
  const LIT = i => 3.7 + i * 0.42, fired = new Uint8Array(L.length);
  return {
    dur: 14.4, events: [[0.4, 'kolam'], ...L.map((_, i) => [LIT(i), 'lamp']), [8.5, 'bright']], poses: [[7.6, 'pray'], [12.9, null]],
    reset() { fired.fill(0); },
    frame(t, dt, k, ctx, m, target) {
      const out = 1 - ramp(t, 13.0, 14.2), draw = clamp01((t - 0.4) / 3.3), bright = ramp(t, 8.5, 9.6) * out;
      for (let i = 0; i < 2; i++) { const q = i ? ink : under, u = q.material.uniforms; q.position.set(m.x * back, 1.6 + (CY - 1.6) * back, BZ - (i ? 0 : 0.01)); u.size.value.set(RX * back, RY * back); u.upto.value = draw >= 1 ? 2 : draw; u.ink.value.w = k * out * (i ? 1 : 0.85); u.wide.value = i ? 0.024 : 0.050; u.hot.value = i ? bright * (0.55 + 0.2 * sin(t * 3)) : 0; }
      const H = halo.material.uniforms, hs = 1.72 * popIn(t, 8.5, 9.7); halo.visible = bright * k > 0.01; halo.position.set(m.x * lens(-1.6), 1.6, -1.6); H.size.value.set(hs, hs); H.wide.value = 0.036; H.upto.value = 2; H.turn.value = t * 0.10; H.ink.value.w = bright * k * 0.85; H.hot.value = 0.15 + 0.15 * sin(t * 2.2);
      if (draw > 0 && draw < 1) for (let i = 0; i < KOLAM.length; i++) { // light at the drawing hand
        const s = KOLAM[i]; if (draw <= s[4] || draw >= s[5]) continue;
        const p = s[0](lerp(s[1], s[2], (draw - s[4]) / (s[5] - s[4]))), x = (m.x + p[0] * RX) * back, y = 1.6 + (CY + p[1] * RY - 1.6) * back;
        S.put(GLOW, x, y, -1.2, 0.36, 0.36, 0, AMBER, k, 0.8); S.put(STAR, x, y, -1.19, 0.22, 0.22, t * 5, PALE, k, 0.9);
        if (k === 1 && Math.random() < dt * 25) S.emit(BEAD, x, y, -1.19, rand(-0.3, 0.3), rand(0.2, 0.7), 0, 1.6, 0.5, 0.6, 0.05, -0.5, any(SPARKS), 0.95);
      }
      S.put(GLOW, m.x, 1.5, -1.7, 5.0, 4.6, 0, AMBER, bright * k * 0.5, 0.7);
      let big = 0;
      for (let i = 0; i < L.length; i++) {
        const l = L[i], at = 1.5 + i * 0.16, s = l.s * k * popIn(t, at, at + 0.5) * (1 - ramp(t, 13.4 + i * 0.03, 14.0 + i * 0.03)), x = (m.x + l.x) * l.c, a = t - LIT(i), y = l.y + sin(clamp01((t - at) / 0.5) * PI) * 0.10;
        if (l.big) setInst(stands, big++, x, y, l.z, 0, 0, 0, max(s, 0)); setInst(cups, i, x, y, l.z, 0, 0, 0, l.big ? 0 : max(s, 0));
        if (a <= 0 || s <= 0.01) continue;
        if (!fired[i]) { fired[i] = 1; for (let j = 0; j < 7; j++) S.emit(STAR, x, y + (l.big ? 0.98 : 0.24), l.z + 0.2, rand(-0.6, 0.6), rand(0.2, 1.0), 0, 0.8, 1, 0.7, rand(0.08, 0.15), -0.4, SPARKS[j % 3], 0.9, 3); }
        const on = popIn(a, 0, 0.35) * s, f = 1 + 0.10 * flicker(t, i) + 0.18 * bright, lean = 0.07 * sin(t * 2.3 + i);
        for (let j = 0, n = l.big ? 5 : 1; j < n; j++) {
          const b = j / 5 * TAU + PI / 2, fx = l.big ? x + cos(b) * 0.21 * s : x, fz = l.big ? l.z + sin(b) * 0.21 * s : l.z + 0.15, fy = y + (l.big ? 0.885 : 0.145) * s, h = 1 + 0.12 * flicker(t * 0.9, i * 3 + j);
          S.put(GLOW, fx, fy + 0.1, fz - 0.01, 0.62 * on, 0.62 * on, 0, AMBER, (l.big ? 0.22 : 0.42) + 0.2 * bright, 0.72); S.put(FLAME, fx, fy, fz + 0.01, 0.19 * on * (2 - h), 0.30 * on * f * h, lean, WHITE, on, 1);
        }
        if (k === 1 && Math.random() < dt * (0.35 + bright * 1.1)) S.emit(BEAD, x + rand(-0.05, 0.05), y + (l.big ? 1.1 : 0.35), l.z, rand(-0.10, 0.10), rand(0.45, 0.9), 0, -0.10, 0.2, rand(1.4, 2.6), rand(0.04, 0.065), -0.5, any(SPARKS), 0.95);
      }
      cups.instanceMatrix.needsUpdate = stands.instanceMatrix.needsUpdate = true;
      const now = L[min(L.length - 1, max(0, floor((t - 3.6) / 0.42)))];
      if (t < 3.7) target.set(m.x + 1.2 * sin(t * 2.2), 0.5, 1.5); else if (t < 7.9) target.set(m.x + now.x, now.big ? 1.3 : 0.5, 1); else target.set(m.x, 1.8, 2);
    },
  };
}

// ============================================================ fireworks
function burstPoints(kind) { // [x, y, colour, size, chance]
  const o = [], rnd = seeded(77), add = (x, y, c, s = 1) => o.push([x, y, c, s, rnd()]);
  const ring = (n, r, y, c, s, ry = r) => { for (let i = 0; i < n; i++) { const a = i / n * TAU; add(cos(a) * r, y + sin(a) * ry, Array.isArray(c[0]) ? c[i % c.length] : c, s); } };
  if (kind === 'feather') {
    for (let i = 0; i < 16; i++) add(0.03 * sin(i), -1.15 + i * 0.075, HONEY, 0.8);
    for (let i = 0; i < 13; i++) for (const s of [-1, 1]) { const u = i / 12, y = -0.85 + u * 0.95, w = 0.16 + 0.42 * sin(u * PI * 0.62); add(s * w, y + 0.16, i % 2 ? LEAF : TEAL, 0.95); add(s * w * 0.55, y + 0.08, LEAF, 0.8); }
    ring(26, 0.60, 0.52, [LIME, LEAF], 1, 0.68); ring(18, 0.42, 0.50, AMBER, 1.15, 0.47); ring(12, 0.26, 0.48, TEAL, 1.2, 0.29); ring(6, 0.12, 0.46, ROYAL, 1.3, 0.13);
  } else if (kind === 'flower') {
    for (let p = 0; p < 8; p++) for (let i = 0; i < 11; i++) { const u = i / 10 * 2 - 1, r = 1.0 - 0.42 * u * u - 0.18 * abs(u), a = p / 8 * TAU + PI / 8 + u * 0.36; add(cos(a) * r, sin(a) * r, i % 5 === 0 ? CORAL : ROSE, 1.05); }
    for (let i = 0; i < 16; i++) { const a = i / 16 * TAU, r = i % 2 ? 0.55 : 0.42; add(cos(a) * r, sin(a) * r, CORAL, 1.0); }
    ring(9, 0.20, 0, HONEY, 1.3); add(0, 0, PALE, 1.8);
  } else if (kind === 'vel') {
    const w = u => 0.46 * (u < 0.30 ? sin(u / 0.30 * PI / 2) : (1 - (u - 0.30) / 0.70) ** 0.78);
    for (let i = 0; i <= 26; i++) for (const s of [-1, 1]) add(s * w(i / 26), -0.10 + i / 26 * 1.45, i % 3 ? HONEY : AMBER, 1.15);
    for (let i = 1; i < 14; i++) for (const s of [-1, 1]) add(s * w(i / 14) * 0.55, -0.10 + i / 14 * 1.45, i % 2 ? AMBER : PALE, 0.85);
    for (let i = 0; i < 12; i++) add(0, 0.36 + i * 0.08, PALE, 0.8);
    for (let i = 0; i < 15; i++) add(0, -0.18 - i * 0.075, i % 2 ? HONEY : AMBER, 1.2);
    ring(9, 0.12, 0.24, RUBY, 1.4); for (const s of [-1, 1]) for (let i = 1; i < 5; i++) add(s * i * 0.055, -0.16 - i * 0.012, HONEY, 1.1);
  } else for (let i = 0; i < 74; i++) { const a = i * 2.39996, z = 1 - (i + 0.5) / 74 * 2, w = sqrt(1 - z * z) * (0.82 + 0.3 * rnd()); add(cos(a) * w, sin(a) * w, i % 3 ? HONEY : i % 2 ? CORAL : VIOLET, 0.85); }
  // finer sparks beside the drawing ones, and a few that fall short, so it reads as fire and not as dots
  if (kind !== 'round') for (let i = 0, n = o.length; i < n; i++) { const p = o[i]; for (let j = 0; j < 2; j++) o.push([p[0] + (rnd() - 0.5) * 0.10, p[1] + (rnd() - 0.5) * 0.10, p[2], 0.42 + 0.25 * rnd(), rnd()]); }
  return o;
}
const makeShell = ([t0, t1, x0, x, y, s, kind]) => ({ t0, t1, x0, x, y, s, kind, big: kind === 'vel', pts: burstPoints(kind), hold: kind === 'vel' ? 3.2 : kind === 'round' ? 1.7 : 2.6, hue: kind === 'flower' ? ROSE : kind === 'feather' ? TEAL : AMBER });
const rocketGeo = () => merge([rod(0.045, 0.045, 0.20, v => floor((v.y + 0.1) * 20 + 0.01) % 2 ? RED : C('#ffd24a'), 12, 8), place(paint(new THREE.ConeGeometry(0.062, 0.12, 12), C('#0f8a6a')), 0, 0.16, 0), place(rod(0.008, 0.008, 0.40, C('#c89a5a'), 5), 0.05, -0.20, 0)]);
// A rocket waits a moment on the ground, then climbs. True while it flies; V3 is then its place.
function climb(S, rockets, i, r, x0, t, k) {
  const a = t - r.t0, d = r.t1 - r.t0, u = clamp01(a / d), rs = k * popIn(a, -0.7, -0.35) * (r.big ? 1.5 : 1.15);
  if (a <= -0.7 || a >= d) { setInst(rockets, i, 0, 0, 0, 0, 0, 0, 0); return false; }
  const h = 1 - (1 - u) ** 1.7, x = x0 + lerp(r.x0, r.x, h) + 0.05 * sin(u * 9) * u, y = 0.24 + (r.y - 0.24) * h;
  setInst(rockets, i, x, y, -0.45, 0, t * 4, (r.x0 - r.x) * 0.12 - 0.05 * cos(u * 9), rs);
  if (a > -0.25) { const f = 1 + 0.2 * flicker(t, i); S.put(FLAME, x, y - 0.09, -0.44, 0.15 * f, (0.22 + 0.25 * u) * f, PI, WHITE, k, 1); S.put(GLOW, x, y - 0.2, -0.46, 0.7, 0.7, 0, AMBER, 0.6 * k, 0.75); }
  if (a <= 0) return false;
  if (k === 1) S.emit(BEAD, x + rand(-0.02, 0.02), y - 0.25, -0.47, rand(-0.15, 0.15), rand(-0.7, -0.2), 0, 0.5, 1.2, 0.75, rand(0.05, 0.09), -0.6, any(SPARKS), 0.95);
  return true;
}
function burst(S, r, cx, b, t, k, dt) { // b: seconds since it burst
  const e = outCubic(clamp01(b / 0.75)), v = b / r.hold, fade = (1 - ramp(v, 0.55, 1)) * k, drop = 0.055 * b * b, flash = exp(-b * 7) * k, w = 3.0 * r.s * (0.6 + e), g = e * r.s;
  S.put(GLOW, cx, r.y, -0.62, w, w, 0, r.hue, 0.42 * fade * (1 - v) + 0.3 * flash, 0.7); S.put(GLOW, cx, r.y, -0.41, 1.5 * r.s, 1.5 * r.s, 0, PALE, flash * 1.6, 0.8);
  const reach = b < 0.95 ? (e - outCubic(clamp01((b - 0.13) / 0.75))) * r.s : 0; // how far a spark flew in the last moment: its trail
  for (let j = 0; j < r.pts.length; j++) {
    const p = r.pts[j], late = p[4], far = hypot(p[0], p[1]), fall = drop * (0.5 + 1.4 * late) * (p[3] < 0.7 ? 1.5 : 1), z = 0.108 * p[3] * sqrt(r.s) * (1 - 0.4 * v), x = cx + p[0] * g, y = r.y + p[1] * g - fall;
    const glit = v < 0.42 ? 1 : 0.35 + 0.65 * abs(sin(t * 15 + late * 60)), tail = far * reach + 0.09 * v * (0.5 + late), dx = p[0] * reach, dy = p[1] * reach + 0.09 * v; // then it leans over and falls
    S.put(STREAK, x - dx * 0.4, y - dy * 0.4 + 0.05 * v * late, -0.4, z * 3.4, z * 1.5 + tail * 1.7, tail > 0.02 ? atan2(dy, dx) - PI / 2 : 0, p[2], fade * glit, 1);
    if (p[3] > 0.7) S.put(BEAD, x, y, -0.39, z * 0.72, z * 0.72, 0, b < 0.5 ? PALE : p[2], fade * glit, 1); else if (v > 0.4 && glit > 0.9) S.put(STAR, x, y, -0.39, 0.10, 0.10, late * 6, PALE, fade, 0.95);
  }
  if (k === 1 && b > 0.8 && Math.random() < dt * 34) { const p = any(r.pts); S.emit(STAR, cx + p[0] * r.s, r.y + p[1] * r.s - drop, -0.38, 0, -0.2, 0, 0.5, 1, 0.8, 0.12, -0.3, p[2], 0.95, 2); }
}
function buildFireworks(root, S) {
  const R = [ // launch, burst, from x, to x, y, size, kind
    [2.3, 3.4, 1.2, 1.3, 3.85, 0.98, 'feather'], [4.0, 4.8, -1.7, -1.75, 3.55, 0.62, 'round'], [4.7, 5.8, 1.6, 1.45, 3.95, 1.0, 'flower'], [6.4, 7.2, -1.6, -1.55, 3.95, 0.72, 'round'], [7.3, 8.1, 2.3, 2.35, 3.5, 0.62, 'round'], [7.9, 8.7, -0.95, -0.9, 4.45, 0.6, 'round'],
    [9.0, 10.3, 1.15, 1.2, 3.85, 1.16, 'vel'], [10.3, 11.1, -1.7, -1.75, 3.7, 0.62, 'round'], [10.7, 11.5, 2.5, 2.5, 3.0, 0.55, 'round'],
  ].map(makeShell);
  const stick = mesh(merge([place(rod(0.010, 0.010, 0.34, C('#8d8f9c'), 6), 0, 0.10, 0), place(rod(0.019, 0.017, 0.22, C('#5d5560'), 7), 0, 0.36, 0)]), solid({ metalness: 0.3 }));
  const rockets = instanced(rocketGeo(), solid(), R.length); root.add(stick, rockets);
  const hand = new THREE.Vector3(), events = [[0.9, 'sparkler']]; for (const r of R) events.push([r.t0, 'launch'], [r.t1, r.big ? 'finale' : 'burst']); events.sort((a, b) => a[0] - b[0]);
  return {
    dur: 14.2, events, poses: [[0.25, 'sparkler'], [10.3, 'marvel'], [12.6, 'sparkler'], [13.2, null]],
    frame(t, dt, k, ctx, m, target) {
      handAt(ctx, m, hand); const s = k * popIn(t, 0.35, 0.8) * (1 - ramp(t, 12.9, 13.4)), lean = -0.42 + 0.12 * sin(t * 6.5), lit = span(t, 0.9, 1.15, 12.2, 12.9) * k;
      stick.visible = s > 0.01; stick.position.copy(hand); stick.position.z += 0.04; stick.rotation.set(0.25, 0, lean); stick.scale.setScalar(max(s, 0.001));
      const left = lerp(0.47, 0.30, clamp01((t - 1) / 11.5)), tx = hand.x - sin(lean) * left * s, ty = hand.y + cos(lean) * left * s, tz = hand.z + 0.14;
      if (lit > 0.01) {
        const f = 1 + 0.2 * flicker(t, 1); S.put(GLOW, tx, ty, tz - 0.02, 0.95 * f, 0.95 * f, 0, AMBER, 0.65 * lit, 0.75);
        for (let i = 0; i < 16; i++) { const v = t * 3.3 + i * 0.618, u = v % 1, a = i * 2.4 + floor(v) * 1.7, r = 0.06 + 0.30 * outCubic(u), q = 0.03 + 0.10 * (1 - u); S.put(STREAK, tx + cos(a) * r, ty + sin(a) * r - 0.06 * u * u, tz, 0.15, 0.22 - 0.15 * u, a - PI / 2, i % 3 ? HONEY : FIRE, lit * (1 - u), 0.95); if (i % 3 === 0) S.put(STAR, tx + cos(a) * r * 1.25, ty + sin(a) * r * 1.25, tz, q, q, a, PALE, lit * (1 - u * u), 0.9); }
        S.put(STAR, tx, ty, tz + 0.01, 0.30 * f, 0.30 * f, t * 9, PALE, lit, 0.95);
      }
      let busy = false;
      for (let i = 0; i < R.length; i++) {
        const r = R[i]; if (climb(S, rockets, i, r, m.x, t, k)) { busy = true; target.copy(V3).setZ(0.5); }
        const b = t - r.t1; if (b < 0 || b > r.hold) continue;
        busy = true; target.set(m.x + r.x, r.y, 0.5);
        burst(S, r, m.x + r.x, b, t, k, dt);
      }
      rockets.instanceMatrix.needsUpdate = true; if (!busy) target.set(t < 2 ? tx : m.x + 0.4, t < 2 ? ty + 0.7 : 3.0, 1);
    },
  };
}

// ============================================================ kite
function buildKite(root, S) {
  const tex = canvasTexture(256, 320, (g, w, h) => { // a peacock's eye on a paper diamond with bright corners
    const c = [w / 2, h * 0.42]; g.fillStyle = '#f0482f'; g.fillRect(0, 0, w, h);
    for (const [col, a] of [['#ffc52e', [[0, 0], [w, 0], c]], ['#19a36a', [[0, 0], [0, h], c]], ['#19a36a', [[w, 0], [w, h], c]], ['#f0482f', [[0, h], [w, h], c]]]) { g.fillStyle = col; g.beginPath(); a.forEach(p => g.lineTo(...p)); g.fill(); }
    eyeSpot(g, ...c, 84, [[1, '#fff3d0'], [0.92, '#1c7f4b'], [0.79, '#f0bf3c'], [0.63, '#c06a26'], [0.49, '#19bccb'], [0.36, '#1b4cc4']]);
    g.strokeStyle = 'rgba(255,255,255,.6)'; g.lineWidth = 4; for (let i = 0; i < 7; i++) { g.beginPath(); g.moveTo(w / 2 - 48 + i * 16, h * 0.78); g.lineTo(w / 2 - 21 + i * 7, h * 0.93); g.stroke(); }
  });
  const W = 0.56, H1 = 0.52, H2 = 0.74, G = 8, corners = [[0, H1], [W, 0], [0, -H2], [-W, 0]], pts = [], uv = [], ix = []; // four sails, each a small curved grid
  for (let q = 0; q < 4; q++) { const a = corners[q], b = corners[(q + 1) % 4]; for (let i = 0; i <= G; i++) for (let j = 0; j <= G; j++) { const r = i / G, u = j / G, x = r * lerp(a[0], b[0], u), y = r * lerp(a[1], b[1], u); pts.push(x, y, 0.05 * sin(PI * r) * sin(PI * u) - 0.16 * x * x); uv.push(x / W / 2 + 0.5, (y + H2) / (H1 + H2)); if (i && j) { const n = pts.length / 3 - 1, m = n - G - 1; ix.push(n, m, n - 1, m, m - 1, n - 1); } } }
  const diamond = new THREE.BufferGeometry(); diamond.setAttribute('position', new THREE.Float32BufferAttribute(pts, 3)); diamond.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); diamond.setIndex(ix); diamond.computeVertexNormals();
  const kite = new THREE.Group(), cane = C('#b9813c'), sail = mesh(diamond, new THREE.MeshStandardMaterial({ map: tex, side: THREE.DoubleSide, roughness: 0.75, emissive: 0xffffff, emissiveMap: tex, emissiveIntensity: 0.22 }));
  const frame = mesh(merge([place(rod(0.014, 0.014, H1 + H2, cane, 6), 0, (H1 - H2) / 2, -0.02), tube([[-W, 0, -0.06], [0, 0.02, -0.02], [W, 0, -0.06]], 0.013, cane, 14, 6), ...corners.map((a, i) => { const b = corners[(i + 1) % 4]; return tube([[a[0], a[1], -0.16 * a[0] ** 2], [b[0], b[1], -0.16 * b[0] ** 2]], 0.017, CREAM, 4, 6); }), ...[-1, 1].map(s => place(ball(0.045, C('#ffc52e'), 8, 6), s * W, 0, -0.05))]), solid());
  kite.add(sail, frame);
  // string and tail are ribbons that always face the viewer
  const ribbon = (n, color) => { const g = new THREE.BufferGeometry(), a = new THREE.BufferAttribute(new Float32Array(n * 6), 3), i = []; a.setUsage(THREE.DynamicDrawUsage); g.setAttribute('position', a); for (let k = 1; k < n; k++) i.push(k * 2 - 2, k * 2 - 1, k * 2, k * 2 - 1, k * 2 + 1, k * 2); g.setIndex(i); return mesh(g, new THREE.MeshBasicMaterial({ color, side: THREE.DoubleSide, toneMapped: false })); };
  const lay = (m, i, x, y, z, dx, dy, w) => { const l = hypot(dx, dy) || 1, a = m.geometry.attributes.position; a.setXYZ(i * 2, x - dy / l * w, y + dx / l * w, z); a.setXYZ(i * 2 + 1, x + dy / l * w, y - dx / l * w, z); };
  const NS = 22, NT = 13, string = ribbon(NS, 0xd9822b), tail = ribbon(NT, 0xf4aa22), X = new Float32Array(NT * 2), O = new Float32Array(NT * 2);
  const bow = s => sculpt(place(paint(new THREE.ConeGeometry(0.075, 0.15, 8), C('#ffffff')), s * 0.075, 0, 0, 0, 0, s * PI / 2), v => { v.z *= 0.4; });
  const bows = instanced(merge([bow(1), bow(-1)]), solid({ side: THREE.DoubleSide }), 5); [0xe5304c, 0x1aa66c, 0xffc52e, 0x2a6be0, 0xe5304c].forEach((c, i) => bows.setColorAt(i, COL.set(c)));
  root.add(kite, string, tail, bows);
  // flight: [time, x, y] from where he stands, plus one round loop
  const KEY = [[0.3, 1.12, 1.35], [1.2, 1.2, 2.2], [2.6, 1.9, 4.2], [3.7, 2.7, 4.45], [4.7, 3.15, 3.3], [5.5, 2.4, 2.95], [6.5, 1.35, 4.0], [7.4, 2.05, 4.6], [9.4, 2.1, 4.6], [10.3, 3.0, 4.2], [11.0, 2.2, 3.75], [11.9, 1.9, 4.0], [12.7, 1.7, 2.9], [13.4, 1.4, 1.75], [14.2, 1.35, 1.6]];
  const L0 = 7.4, L1 = 9.4, TUG = [3.6, 5.9, 10.3], hand = new THREE.Vector3(), around = t => t > L0 && t < L1 ? TAU * ramp(t, L0, L1) : 0;
  const px = t => through(KEY, 1, t) + 0.78 * sin(around(t)) + 0.05 * sin(t * 2.7), py = t => through(KEY, 2, t) - 0.80 * (1 - cos(around(t))) + 0.05 * sin(t * 3.4);
  let roll = 0, cold = true, shed = 0, glow = 0;
  return {
    dur: 14.4, events: [[0.9, 'up'], [TUG[0], 'tug'], [TUG[1], 'tug'], [L0, 'loop'], [TUG[2], 'tug']],
    poses: [[0.2, 'string'], ...TUG.flatMap(t => [[t, 'tug'], [t + 0.95, 'string']]), [13.5, null]], reset() { cold = true; },
    frame(t, dt, k, ctx, m, target) {
      handAt(ctx, m, hand); const s = k * popIn(t, 0.25, 0.9) * (1 - ramp(t, 13.3, 14.0)); let pull = 0; for (let i = 0; i < 3; i++) if (t > TUG[i] && t < TUG[i] + 1) pull = sin((t - TUG[i]) * PI);
      const x = m.x + px(t), y = py(t) + 0.26 * pull, z = 0.35, vx = (px(t + 0.03) - px(t - 0.03)) / 0.06, vy = (py(t + 0.03) - py(t - 0.03)) / 0.06;
      // the nose points away from the string, and swings into fast turns
      const looping = span(t, L0 + 0.1, L0 + 0.45, L1 - 0.45, L1 - 0.1), fast = max(looping, clamp01(hypot(vx, vy) / 3.2 - 0.15)), ahead = atan2(vy, vx) - PI / 2; let want = (atan2(y - hand.y, x - hand.x) - PI / 2) * 0.55; want += atan2(sin(ahead - want), cos(ahead - want)) * fast;
      roll = cold ? want : roll + atan2(sin(want - roll), cos(want - roll)) * (1 - exp(-dt * (7 + 14 * looping)));
      if (k === 1 && looping > 0.3 && (glow += dt * 40) > 1) { glow = 0; S.emit(STAR, x, y, z - 0.12, 0, 0, 0, 0, 1, 1.7, 0.20, -0.5, any(SPARKS), 0.95, 1); S.emit(BEAD, x + rand(-0.05, 0.05), y + rand(-0.05, 0.05), z - 0.12, 0, 0, 0, 0.05, 1, 1.5, 0.08, -0.5, HONEY, 0.95); }
      kite.visible = string.visible = tail.visible = bows.visible = s > 0.01; kite.position.set(x, y, z); kite.rotation.set(-0.12 + 0.10 * sin(t * 5.1), 0.30 * sin(t * 1.9) - 0.12, roll); kite.scale.setScalar(max(0.001, s));
      const sag = 0.30 * (1 - 0.85 * pull) * min(1, hypot(x - hand.x, y - hand.y) / 2.5);
      for (let i = 0; i < NS; i++) { const u = i / (NS - 1), w = sin(PI * u); lay(string, i, lerp(hand.x, x, u) + w * sag * 0.35, lerp(hand.y + 0.02, y, u) - w * sag + 0.012 * pull * sin(u * 30 + t * 50) * w, lerp(hand.z + 0.05, z - 0.06, u), x - hand.x, y - hand.y, 0.011 * min(1, s * 3)); }
      const rx = x + sin(roll) * H2 * s, ry = y - cos(roll) * H2 * s, seg = 0.105 * max(s, 0.05), h = min(dt, 0.034); if (cold) for (let i = 0; i < NT; i++) { X[i * 2] = O[i * 2] = rx; X[i * 2 + 1] = O[i * 2 + 1] = ry - i * seg; } cold = false;
      for (let i = 1; i < NT; i++) { const a = i * 2, nx = X[a] + (X[a] - O[a]) * 0.93 + (4.9 * sin(t * 6 - i * 0.7) + 1.7) * h * h, ny = X[a + 1] + (X[a + 1] - O[a + 1]) * 0.93 - 4.5 * h * h; O[a] = X[a]; O[a + 1] = X[a + 1]; X[a] = nx; X[a + 1] = ny; }
      X[0] = rx; X[1] = ry; for (let r = 0; r < 4; r++) for (let i = 1; i < NT; i++) { const a = i * 2, dx = X[a] - X[a - 2], dy = X[a + 1] - X[a - 1], l = hypot(dx, dy) || 1e-4, f = (l - seg) / l * (i === 1 ? 1 : 0.5); X[a] -= dx * f; X[a + 1] -= dy * f; if (i > 1) { X[a - 2] += dx * f; X[a - 1] += dy * f; } }
      for (let i = 0; i < NT; i++) { const a = i * 2, p = max(0, i - 1) * 2, q = min(NT - 1, i + 1) * 2, dx = X[q] - X[p], dy = X[q + 1] - X[p + 1]; lay(tail, i, X[a], X[a + 1], z - 0.04, dx, dy, 0.022 * s); if (i && i % 2 === 0 && i <= 10) setInst(bows, i / 2 - 1, X[a], X[a + 1], z - 0.02, 0, 0, atan2(dy, dx) + PI / 2, s * 1.15); }
      string.geometry.attributes.position.needsUpdate = tail.geometry.attributes.position.needsUpdate = bows.instanceMatrix.needsUpdate = true;
      if (k === 1 && fast > 0.25 && (shed += dt * 26) > 1) { shed = 0; S.emit(STAR, X[NT * 2 - 2], X[NT * 2 - 1], z - 0.05, rand(-0.1, 0.1), rand(-0.1, 0.1), 0, 0.2, 1, 1.0, rand(0.10, 0.17), -0.5, any(SPARKS), 0.95, 2); }
      const end = span(t, 13.1, 13.5, 13.7, 14.3) * k; S.put(GLOW, x, y, z - 0.1, 1.5, 1.5, 0, AMBER, end * 0.7, 0.8); if (end > 0.4 && k === 1 && Math.random() < dt * 40) S.emit(STAR, x, y, z, rand(-0.8, 0.8), rand(-0.4, 1), 0, 0.6, 1, 0.8, 0.13, -0.4, any(SPARKS), 0.9, 2);
      target.set(x, y, 0.5);
    },
  };
}

// ============================================================ pongal
function buildPongal(root, S) {
  const g = new THREE.Group(); root.add(g); const PY = 0.26, clay = C('#bd5a2e'), sooty = C('#7d3218');
  const prof = [[0.001, 0], [0.20, 0], [0.34, 0.07], [0.435, 0.20], [0.45, 0.33], [0.40, 0.46], [0.30, 0.55], [0.275, 0.60], [0.31, 0.655], [0.345, 0.68], [0.335, 0.70], [0.29, 0.69], [0.25, 0.62], [0.001, 0.60]];
  const radiusAt = y => { for (let i = 1; i < 9; i++) if (y <= prof[i + 1][1]) { const a = prof[i], b = prof[i + 1]; return lerp(a[0], b[0], clamp01((y - a[1]) / (b[1] - a[1]))); } return 0.34; };
  const fine = []; for (let i = 0; i < prof.length - 1; i++) { const a = prof[i], b = prof[i + 1], n = max(1, floor(hypot(b[0] - a[0], b[1] - a[1]) / 0.02)); for (let j = 0; j < n; j++) fine.push([lerp(a[0], b[0], j / n), lerp(a[1], b[1], j / n)]); } fine.push(prof[prof.length - 1]);
  const parts = [lathe(fine, v => { // rice paste bands and a zigzag, a red neck, a gold lip, soot near the fire
    const y = v.y, a = (atan2(v.x, v.z) / TAU + 1) % 1, z = abs(((a * 14) % 1) - 0.5) * 2;
    return y > 0.655 ? C('#ffd24a') : y > 0.525 ? RED : y > 0.495 || (y > 0.205 && y < 0.235) || abs(y - 0.29 - z * 0.14) < 0.024 ? CREAM : mix(sooty, clay, y / 0.25);
  }, 112)], tied = [];
  for (const s of [-1, 1]) tied.push(place(leafGeo(0.44, 0.13), s * 0.26, 0.55, 0.22, 0.3, s < 0 ? PI : 0, 0), place(leafGeo(0.36, 0.11), s * 0.20, 0.55, 0.27, 0.5, s < 0 ? PI - 0.3 : 0.3, 0.25), place(sculpt(ball(0.06, C('#e8940f'), 9, 7), v => { v.y *= 1.7; }), s * 0.20, 0.47, 0.34, 0.2, 0, s * 0.5));
  tied.push(place(paint(new THREE.TorusGeometry(0.295, 0.022, 7, 36), C('#f0b21c')), 0, 0.565, 0, PI / 2));
  for (let i = 0; i < 3; i++) { const a = i / 3 * TAU - PI / 2; parts.push(place(paint(sculpt(new THREE.BoxGeometry(0.24, 0.26, 0.20, 3, 3, 3), v => { v.multiplyScalar(1 - 0.08 * hypot(v.x * 4, v.y * 4, v.z * 5) ** 2 * 0.3); }), v => mix(C('#a34a34'), C('#5c2a20'), 0.5 - v.y * 2)), cos(a) * 0.36, -0.13, sin(a) * 0.30, 0, -a, 0)); }
  for (const [x, z, r] of [[-0.12, 0.30, 0.35], [0.10, 0.34, -0.45], [0, 0.26, 0.05]]) parts.push(place(rod(0.042, 0.048, 0.52, C('#6b4226'), 9), x, -0.215, z, PI / 2 - 0.12, 0, r));
  const body = mesh(merge(parts), solid({ roughness: 0.7 })), green = mesh(merge(tied), solid({ side: THREE.DoubleSide, roughness: 0.6 })); g.add(body, green);
  // sugarcane, two stalks a side, leaning together into an arch over the pot
  const cane = s => {
    const l = [], a = C('#7a2f4a'), b = C('#b08a3c');
    for (const [bx, bz, d] of [[0.80, -0.05, 0], [0.96, -0.20, 0.5]]) l.push(tube([...Array(9)].map((_, i) => { const u = i / 8; return [s * (bx - (bx - 0.10) * u ** 1.9), u * (2.30 + d * 0.2), bz * (1 - u) - 0.1]; }), 0.046, v => { const j = (v.y * 5.2 + d) % 1; return j < 0.14 ? C('#f0dfae') : mix(a, b, j * 0.7 + v.y * 0.12); }, 90, 9));
    for (let i = 0; i < 6; i++) l.push(place(leafGeo(0.62 + 0.12 * (i % 3), 0.12), s * (0.10 - 0.02 * i), 2.02 + i * 0.06, -0.10 + 0.02 * i, 0.15 * (i % 3 - 1), (i + (s > 0 ? 0 : 1)) % 2 ? PI : 0, (i % 2 ? 0.45 : -0.05) - 0.03 * i));
    return mesh(merge(l), solid({ side: THREE.DoubleSide, roughness: 0.5 }));
  };
  const canes = [cane(1), cane(-1)]; g.add(...canes);
  // the froth is one glossy sheet: a dome in the mouth of the pot, then folds that run down its sides
  const RA = 84, RS = 26, sheet = new THREE.BufferGeometry(), FP = new Float32Array((RA + 1) * (RS + 1) * 3), FN = new Float32Array(FP.length), FC = new Float32Array(FP.length), fi = [];
  const lobe = a => { const w = 0.5 + 0.5 * cos(a * 7 + 0.9 * sin(a * 2 + 1)), u = 0.5 + 0.5 * cos(a * 4 - 1.1); return w ** 1.5 * (0.55 + 0.45 * u); }, FOLD = Float32Array.from({ length: RA + 1 }, (_, i) => lobe(i / RA * TAU)), cream = C('#fffaf0'), honey = C('#e9c88e');
  for (let i = 0; i <= RA; i++) for (let j = 0; j <= RS; j++) { mix(honey, cream, j < 9 ? 1 : 0.25 + 1.1 * FOLD[i]).toArray(FC, (i * (RS + 1) + j) * 3); if (i && j) { const a = i * (RS + 1) + j, b = a - RS - 1; fi.push(b - 1, a, a - 1, b - 1, b, a); } }
  for (const [n, a] of [['position', FP], ['normal', FN], ['color', FC]]) { const at = new THREE.BufferAttribute(a, 3); if (n !== 'color') at.setUsage(THREE.DynamicDrawUsage); sheet.setAttribute(n, at); } sheet.setIndex(fi);
  const froth = mesh(sheet, solid({ roughness: 0.24, emissive: 0x6a5c44, emissiveIntensity: 0.25 })); g.add(froth);
  function pour(t, simmer, boil) {
    const flow = ramp(t, 7.8, 11.2), over = ramp(t, 7.6, 8.4), mouth = lerp(0.262, 0.345, over), lip = lerp(0.60, 0.712, max(over, simmer * 0.75)), dome = 0.02 + 0.05 * simmer + 0.13 * boil;
    for (let i = 0; i <= RA; i++) {
      const a = i / RA * TAU, f = FOLD[i], sa = sin(a), ca = cos(a), run = flow * (0.15 + 0.46 * f) + 0.006 * sin(t * 1.7 + i * 0.6) * flow, fat = over * (0.022 + 0.050 * f);
      for (let j = 0; j <= RS; j++) {
        let x, y; if (j <= 9) { const q = j / 9; x = mouth * q; y = lip + dome * (1 - q * q) + 0.014 * simmer * sin(q * 9 - t * 3 + 2 * sin(a * 2)) * (1 - q) * q * 4 + 0.012 * boil * f * q; }
        else { const q = (j - 9) / (RS - 9), end = sqrt(max(0, 1 - q ** 5)); y = lip - run * q - 0.02 * over * q; x = max(y > 0.655 ? mouth : 0, y > 0.52 ? lerp(radiusAt(max(0.03, y)), 0.335, 0.5 * (1 - f)) : radiusAt(max(0.03, y))) + fat * end * (0.75 + 0.55 * q * q) + 0.006 * over * sin(q * 16 - t * 5 + i * 0.3) * end - 0.012 * q * q; if (over < 0.02) { x = mouth; y = lip - 0.01 * q; } }
        const o = (i * (RS + 1) + j) * 3; FP[o] = sa * x; FP[o + 1] = y; FP[o + 2] = ca * x;
      }
    }
    for (let i = 0; i <= RA; i++) for (let j = 0; j <= RS; j++) { // normals from the neighbours on the sheet
      const w = RS + 1, a = ((i + 1) % (RA + 1) || (i === RA ? 1 : 0)) * w + j, b = (i ? i - 1 : RA - 1) * w + j, c = i * w + min(RS, j + 1), d = i * w + max(0, j - 1), o = (i * w + j) * 3;
      const ax = FP[a * 3] - FP[b * 3], ay = FP[a * 3 + 1] - FP[b * 3 + 1], az = FP[a * 3 + 2] - FP[b * 3 + 2], bx = FP[c * 3] - FP[d * 3], by = FP[c * 3 + 1] - FP[d * 3 + 1], bz = FP[c * 3 + 2] - FP[d * 3 + 2];
      let nx = by * az - bz * ay, ny = bz * ax - bx * az, nz = bx * ay - by * ax; const l = hypot(nx, ny, nz); if (l < 1e-9) { nx = 0; ny = 1; nz = 0; } else { nx /= l; ny /= l; nz /= l; } FN[o] = nx; FN[o + 1] = ny; FN[o + 2] = nz;
    }
    sheet.attributes.position.needsUpdate = sheet.attributes.normal.needsUpdate = true;
  }
  const NB = 16, rnd = seeded(9), bubbles = instanced(paint(new THREE.SphereGeometry(1, 12, 9), cream), solid({ roughness: 0.12, emissive: 0x6a5c44, emissiveIntensity: 0.45 }), NB); g.add(bubbles);
  const FR = [...Array(NB)].map((_, i) => ({ r: sqrt((i + 0.5) / NB) * 0.24, a: i * 2.4, s: 0.030 + rnd() * 0.028, p: rnd() })); let shed = 0;
  return {
    dur: 15.0, events: [[1.5, 'fire'], [4.6, 'bubble'], [7.8, 'boil']], poses: [[3.2, 'peek'], [8.0, 'clap'], [13.2, null]],
    frame(t, dt, k, ctx, m, target) {
      const cx = m.x + 1.42, cz = 0.05, a = 1 - ramp(t, 13.8, 14.7), s = k * popIn(t, 0.2, 0.9) * a, boil = ramp(t, 7.7, 9.4), simmer = ramp(t, 4.4, 7.6), fire = span(t, 1.5, 2.2, 13.0, 13.9) * k;
      g.position.set(cx, 0, cz); body.scale.setScalar(max(0.001, s)); body.position.y = PY * s; body.rotation.z = 0.012 * simmer * (1 - 0.6 * boil) * sin(t * 31); green.scale.copy(body.scale); green.position.copy(body.position); green.rotation.z = body.rotation.z;
      for (let i = 0; i < 2; i++) { const q = max(0.001, k * popIn(t, 0.7 + i * 0.25, 1.5 + i * 0.25) * a); canes[i].scale.set(min(q, 1), q, q); canes[i].rotation.z = 0.012 * sin(t * 1.4 + i * 2); }
      froth.visible = bubbles.visible = t > 3.4 && s > 0.01; const swell = popIn(t, 3.4, 4.2);
      if (froth.visible) {
        pour(t, simmer, boil); froth.scale.set(s, s * (0.9 + 0.1 * swell), s); froth.position.y = PY * s + (1 - swell) * -0.05;
        for (let i = 0; i < NB; i++) { const f = FR[i], u = (t * (0.5 + 0.5 * f.p) + f.p * 7) % 1, z = f.s * sin(PI * u) ** 0.5 * (0.5 + 0.5 * simmer) * swell * s, q = f.r / 0.3; setInst(bubbles, i, cos(f.a) * f.r * s, (PY + lerp(0.60, 0.712, max(simmer * 0.75, ramp(t, 7.6, 8.4))) + (0.02 + 0.05 * simmer + 0.13 * boil) * (1 - q * q)) * s, sin(f.a) * f.r * s, 0, 0, 0, max(0, z)); }
        bubbles.instanceMatrix.needsUpdate = true;
      }
      const gold = span(t, 7.6, 9.0, 13.0, 14.4) * k; S.put(GLOW, cx, 1.35, -1.0, 4.6, 4.4, 0, AMBER, 0.62 * gold, 0.75); S.put(RAYS, cx, 1.35, -0.95, 4.3, 4.3, t * 0.16, HONEY, 0.8 * gold, 0.8);
      S.put(GLOW, cx, 0.12, cz + 0.42, 1.7, 0.8, 0, FIRE, fire * (0.42 + 0.08 * flicker(t, 2)), 0.7);
      for (let i = 0; i < 9; i++) { const u = (i - 4) / 4, h = (0.36 - 0.16 * u * u) * (1 + 0.22 * flicker(t, i)) * (1 + 0.25 * simmer) * fire; S.put(FLAME, cx + u * 0.27, 0.03 + 0.02 * (i % 2), cz + 0.36 + 0.05 * (i % 3), 0.20 * fire, h, -u * 0.25 + 0.08 * sin(t * 7 + i), WHITE, fire, 1); }
      if (k === 1 && t > 1.5 && t < 13) {
        if (Math.random() < dt * 7) S.emit(BEAD, cx + rand(-0.3, 0.3), 0.2, cz + 0.45, rand(-0.25, 0.25), rand(0.4, 0.9), 0, -0.1, 0.6, 0.9, 0.05, -0.6, any(SPARKS), 0.95);
        if (t > 3.6 && (shed += dt * (3 + 6 * simmer + 4 * boil)) > 1) {
          shed = 0; S.emit(PUFF, cx + rand(-0.18, 0.18), 1.08, cz, rand(-0.08, 0.08), rand(0.45, 0.8), 0, -0.05, 0.4, 2.0, 0.34, 1.6, MIST, 0.9, rand(-0.4, 0.4));
          if (boil > 0.1) for (let j = 0; j < 2; j++) { const q = rand(0.3, PI - 0.3); S.emit(j ? STAR : BEAD, cx + cos(q) * 0.25, 1.05, cz + 0.2, cos(q) * 1.1, 0.9 + sin(q) * 0.9, 0, 2.2, 0.4, 1.1, j ? 0.15 : 0.07, -0.3, j ? HONEY : MILK, 0.95, 3); }
        }
      }
      target.set(cx, t < 7.6 ? 0.8 : 1.6, 1);
    },
  };
}

// ============================================================ the vel's victory
function buildVictory(root, S) {
  const NC = 46, rnd = seeded(41), blobs = instanced(paint(sculpt(new THREE.SphereGeometry(1, 16, 12), v => { v.multiplyScalar(1 + 0.05 * sin(v.x * 7) * sin(v.y * 8 + v.z * 5)); }), v => mix(C('#2b2348'), C('#9a92c4'), v.y * 0.5 + 0.42)), solid({ roughness: 0.95 }), NC); root.add(blobs);
  const BL = [...Array(NC)].map((_, i) => { const a = i * 2.4, r = sqrt((i + 0.5) / NC), x = cos(a) * r * 1.05, y = sin(a) * r * 0.56; blobs.setColorAt(i, COL.set(0xffffff)); return { x, y: y + (y < -0.2 ? 0.16 : 0), z: (rnd() - 0.5) * 0.35, s: lerp(0.40, 0.19, r) * (0.85 + rnd() * 0.35), p: rnd(), side: x + y * 0.35 > 0 ? 1 : -1 }; });
  const plume = [mesh(featherGeo(1.0, WIDE.peacock), featherMat(peacockFeather())), mesh(featherGeo(0.92, WIDE.rooster, 0.12, 0.18), featherMat(roosterFeather()))]; root.add(...plume);
  const GA = 0.4, TH = 4.6, ST = 5.35, TR = 6.4, RE = 10.0, CX = 1.75, CY = 3.7, LEN = 1.7145, NT = 26, at = new THREE.Vector3(), q = new THREE.Quaternion(), hand = new THREE.Vector3(), tip = new THREE.Vector3(), trail = new Float32Array(NT * 2);
  let caught = false, struck = false, shed = 0, tn = 0, tt = 0;
  // the vel's flight after leaving the hand: [time, x, y, tilt] of its middle, from where he stands
  const KEY = [[TH, -0.6, 1.3, 0], [TH + 0.30, -0.72, 1.32, -0.72], [ST, 1.5, 3.45, -0.88], [ST + 0.45, 2.55, 4.4, -1.15], [6.7, 1.6, 3.95, -3.7], [7.7, 0.1, 4.05, -5.0], [8.7, -1.15, 3.3, -TAU + 0.1], [9.5, -0.95, 1.95, -TAU], [RE, -0.6, 1.3, -TAU]];
  return {
    dur: 15.2, events: [[GA, 'gather'], [TH, 'throw'], [ST, 'strike'], [TR, 'transform'], [RE, 'return']],
    poses: [[2.7, 'aim'], [TH + 0.22, 'cast'], [ST + 0.9, 'watch'], [8.6, 'welcome'], [RE, 'keepsake'], [13.7, null]],
    reset() { caught = struck = false; tn = 0; tt = 0; },
    act(t, dt, mu, ctx, m) {
      if (t < TH || t > RE + 0.6) return;
      const an = through(KEY, 3, t); q.setFromAxisAngle(Z, an); at.set(m.x + through(KEY, 1, t) + sin(an) * LEN * 0.55, through(KEY, 2, t) - cos(an) * LEN * 0.55, 0.42);
      mu.setVel?.(at, q, ramp(t, TH, TH + 0.22) * (1 - ramp(t, RE - 0.25, RE + 0.3)));
    },
    frame(t, dt, k, ctx, m, target) {
      const cx = m.x + CX, form = ramp(t, GA, 2.8), hit = max(0, t - ST), apart = outCubic(clamp01(hit / 1.3)), melt = ramp(t, ST + 0.15, ST + 1.35), fear = ramp(t, 2.7, 4.4) * (1 - ramp(t, ST, ST + 0.1)), alive = form * (1 - melt) * k;
      if (ctx.velTip) ctx.velTip.getWorldPosition(tip); else tip.set(m.x - 0.6, 1.8, 0.2);
      blobs.visible = alive > 0.004;
      if (blobs.visible) {
        const l = clamp01(hit / 0.55); COL.setRGB(lerp(1, 6.5, l), lerp(1, 4.0, l), lerp(1, 0.55, l));
        S.put(GLOW, cx, CY, -0.95, 3.7 * form, 2.7 * form, 0, VIOLET, 0.55 * alive, 0.8);
        for (let i = 0; i < NC; i++) {
          const b = BL[i], g = ramp(t, GA + b.p * 1.3, GA + 1.1 + b.p * 1.3), far = 1 + (1 - g) * 1.5, a = b.p * TAU + t * 0.5, o = b.side * apart, s = b.s * g * (1 - melt) * k * (1 + 0.06 * sin(t * 2 + b.p * 9) - 0.10 * fear);
          setInst(blobs, i, cx + b.x * far + cos(a) * 0.04 + fear * 0.022 * sin(t * 40 + i * 5) + o * (0.75 + 0.5 * b.p), CY + b.y * far + sin(a) * 0.03 - o * 0.32 + hit * 0.12, b.z - 0.35, 0, 0, b.p * 6 + t * 0.2, max(s, 0)); blobs.setColorAt(i, COL);
          if (s > 0.01) S.put(PUFF, V3.x, V3.y, -0.75, (b.s * 3.4 + 0.5) * (0.6 + 0.4 * g), b.s * 3 + 0.4, i, l > 0.3 ? HONEY : DUSK, 0.55 * alive * g + 0.5 * k * g * (1 - g) * 4 * (1 - l), 1); // soft edges, and mist while it gathers
        }
        blobs.instanceMatrix.needsUpdate = blobs.instanceColor.needsUpdate = true;
        // ember eyes: they open, blink, and go wide when the vel is raised
        const open = ramp(t, 2.0, 2.7) * (1 - ramp(t, ST, ST + 0.12)) * k, tall = 0.42 * (1 + 0.45 * fear) * (1 - 0.92 * max(0, 1 - abs(t - 3.55) * 9)) * open, gx = cx - 0.06 + sin(t * 1.3) * 0.02;
        for (let s = -1; s < 2; s += 2) { S.put(GLOW, gx + s * 0.27, CY + 0.02, 0.22, 0.75, 0.6, 0, FIRE, 0.55 * open, 0.7); S.put(EMBER, gx + s * 0.27, CY + 0.02, 0.24, s * -0.42, tall, 0, WHITE, open, 1); }
        const n = floor(t * 2.9 / PI), fl = t < ST ? max(0, sin(t * 2.9) * sin(t * 7.3) - 0.45) * 2.2 * alive : 0; S.put(BOLT, cx + sin(n * 9) * 0.55, CY - 0.78, 0.1, 0.42, 0.75, sin(n * 5) * 0.4, LILAC, fl, 1); S.put(GLOW, cx, CY, 0.15, 1.8, 1.2, 0, VIOLET, fl * 0.6, 0.6);
      }
      // the raised vel gathers light, then flies as a beam
      const charge = span(t, 3.0, 4.5, TH, TH + 0.3) * k, fly = span(t, TH + 0.2, TH + 0.35, 9.2, RE) * k; S.put(RAYS, tip.x, tip.y - 0.2, 0.1, 1.9 * charge, 1.9 * charge, t * 0.8, HONEY, 0.9 * charge, 0.85); S.put(GLOW, tip.x, tip.y - 0.2, 0.08, 1.5, 1.5, 0, AMBER, 0.6 * charge, 0.75);
      if (charge > 0.2 && k === 1 && Math.random() < dt * 30) { const a = rand(0, TAU); S.emit(BEAD, tip.x + cos(a) * 0.8, tip.y - 0.2 + sin(a) * 0.8, 0.2, -cos(a) * 1.3, -sin(a) * 1.3, 0, 0, 0, 0.6, 0.075, -0.4, any(SPARKS), 0.95); }
      if ((tt += dt) > 1 / 60 || !tn) { tt = 0; tn = min(NT, tn + 1); trail.copyWithin(2, 0, NT * 2 - 2); trail[0] = tip.x; trail[1] = tip.y; }
      if (fly > 0.01) {
        for (let i = 0; i < tn - 1; i++) { const a = i * 2, dx = trail[a] - trail[a + 2], dy = trail[a + 1] - trail[a + 3], l = hypot(dx, dy); if (l < 0.004 || l > 1.6) continue; const u = i / tn; S.put(STREAK, (trail[a] + trail[a + 2]) / 2, (trail[a + 1] + trail[a + 3]) / 2, 0.38, 1.1 * (1 - u), l * 2.6 + 0.10, atan2(dy, dx) - PI / 2, u < 0.25 ? PALE : u < 0.6 ? HONEY : AMBER, fly * (1 - u) * 0.8, 0.85); }
        S.put(GLOW, tip.x, tip.y, 0.36, 1.1, 1.1, 0, AMBER, 0.6 * fly, 0.75); if (k === 1 && (shed += dt * 55) > 1) { shed = 0; S.emit(STAR, tip.x + rand(-0.1, 0.1), tip.y + rand(-0.1, 0.1), 0.35, rand(-0.5, 0.5), rand(-0.5, 0.3), 0, 0.7, 1.2, 1.0, rand(0.09, 0.18), -0.5, any(SPARKS), 0.95, 3); }
      }
      if (t >= ST && !struck) { struck = true; for (let i = 0; i < 46; i++) { const a = i / 46 * TAU, v = rand(1.0, 2.8); S.emit(i % 3 ? BEAD : STAR, cx, CY, 0.3, cos(a) * v, sin(a) * v * 0.8, 0, 0.5, 1.6, rand(0.9, 1.7), rand(0.08, 0.2), -0.4, SPARKS[i % 4], 0.95, 2); } }
      if (hit > 0 && hit < 2.6) { const f = exp(-hit * 4) * k, e = outCubic(clamp01(hit)); S.put(GLOW, cx, CY, 0.32, 2.2 + 1.8 * e, 2.2 + 1.8 * e, 0, PALE, f * 1.8, 0.8); S.put(RAYS, cx, CY, 0.33, 3.4 + 2 * e, 3.4 + 2 * e, 0.3, PALE, f, 0.8); S.put(EDGE, cx, CY, 0.3, 4.2 * e, 3.6 * e, 0, HONEY, (1 - e) * 1.4 * k, 0.9); S.put(GLOW, cx, CY, -0.8, 4.2, 3.8, 0, AMBER, (1 - ramp(hit, 0.3, 2.6)) * 0.85 * k, 0.8); S.put(RAYS, cx, CY, -0.78, 4.4, 4.4, t * 0.5, HONEY, (1 - ramp(hit, 0.5, 2.4)) * k, 0.8); }
      // two feathers, the peacock's and the rooster's: both float down into his open hand
      handAt(ctx, m, hand);
      for (let i = 0; i < 2; i++) {
        const p = plume[i], t0 = TR + i * 0.35, u = clamp01((t - t0) / (i ? 5.2 : 4.4)), s = k * popIn(t, t0, t0 + 0.7) * (1 - ramp(t, 13.5, 14.4)) * (i ? 0.92 : 1); p.visible = s > 0.01; if (!p.visible) continue;
        const e = u * u * (3 - 2 * u) * 0.35 + u * 0.65, sw = sin(u * TAU * 1.75 + i * 2.2) * (1 - e) ** 0.6;
        p.position.set(lerp(cx + (i ? 0.55 : -0.35), hand.x + 0.02, e) + sw * 0.48, lerp(CY - 0.35, hand.y - 0.10, e) + 0.12 * abs(sw), lerp(0.2, hand.z + (i ? 0.02 : 0.06), e)); p.rotation.set(-0.2 + 0.35 * sw, 0.5 * sw, lerp(i ? -0.9 : 0.8, (i ? -0.88 : -0.36) + 0.03 * sin(t * 1.7 + i), e) + 0.55 * sw); p.scale.setScalar(s);
        const gx = p.position.x - sin(p.rotation.z) * 0.6 * s, gy = p.position.y + cos(p.rotation.z) * 0.6 * s; S.put(GLOW, gx, gy, p.position.z - 0.15, 1.35, 1.35, 0, i ? CORAL : HONEY, 0.42 * s, 0.7);
        if (k === 1 && Math.random() < dt * (t > 13.4 ? 26 : 5)) S.emit(STAR, gx + rand(-0.25, 0.25), gy + rand(-0.35, 0.35), p.position.z + 0.1, 0, rand(-0.1, 0.25), 0, -0.1, 1, 0.9, 0.12, -0.3, i ? AMBER : HONEY, 0.95, 2);
        if (i === 0) target.set(gx, gy, 1);
      }
      if (t > RE && !caught) { caught = true; for (let i = 0; i < 16; i++) { const a = i / 16 * TAU; S.emit(STAR, m.x - 0.6, 1.0, 0.45, cos(a) * 1.1, sin(a) * 1.1, 0, 0.3, 2, 0.8, 0.15, -0.4, SPARKS[i % 3], 0.95, 2); } }
      if (t < TR) target.set(cx, CY - 0.2, 1); else if (t > 8.4 && t < RE) target.set(tip.x, tip.y, 1);
    },
  };
}

// ============================================================ golden digits
// Every digit is a few strokes in a box 0.6 wide and 1 high, turned into rounded gold on a dark red backing.
const arcPts = (cx, cy, rx, ry, from, to, n = 18) => [...Array(n + 1)].map((_, i) => { const a = lerp(from, to, i / n) * PI / 180; return [cx + cos(a) * rx, cy + sin(a) * ry]; });
const SIX = [[[0.47, 1], [0.23, 0.80], [0.07, 0.54], [0.02, 0.29]], arcPts(0.30, 0.29, 0.28, 0.29, 180, 540, 28)];
const GLYPH = [
  [arcPts(0.30, 0.50, 0.28, 0.50, 90, 450, 32)], [[[0.10, 0.76], [0.34, 1]], [[0.34, 1], [0.34, 0]], [[0.12, 0], [0.56, 0]]],
  [arcPts(0.30, 0.72, 0.26, 0.28, 170, -38), [[0.505, 0.548], [0.04, 0]], [[0.04, 0], [0.58, 0]]], [arcPts(0.28, 0.76, 0.25, 0.24, 150, -90), arcPts(0.28, 0.26, 0.29, 0.26, 90, -150)],
  [[[0.44, 1], [0.02, 0.30]], [[0.02, 0.30], [0.62, 0.30]], [[0.44, 1], [0.44, 0]]], [[[0.53, 1], [0.13, 1]], [[0.13, 1], [0.092, 0.563]], arcPts(0.29, 0.33, 0.28, 0.33, 135, -150, 24)],
  SIX, [[[0.03, 1], [0.58, 1]], [[0.58, 1], [0.38, 0.55], [0.24, 0]]], [arcPts(0.30, 0.76, 0.23, 0.24, -90, 270, 26), arcPts(0.30, 0.26, 0.28, 0.26, 90, 450, 28)], SIX.map(s => s.map(([x, y]) => [0.6 - x, 1 - y])),
];
const digitCache = [];
function digit(d) { // { geo, path: x, y of evenly spaced points along the strokes }, centred on x
  if (digitCache[d]) return digitCache[d]; const parts = [], path = [], lit = C('#ffd34e'), deep = C('#ee9a12'), wine = C('#7c1022');
  for (const s of GLYPH[d]) {
    const curve = new THREE.CatmullRomCurve3(s.map(p => new THREE.Vector3(p[0] - 0.3, p[1], 0))), seg = s.length === 2 ? 6 : max(14, s.length), n = max(1, Math.round(curve.getLength() / 0.112));
    for (const [r, flat, z, col] of [[0.132, 0.42, -0.045, wine], [0.084, 0.75, 0, v => mix(deep, lit, v.y * 1.1)]]) {
      parts.push(paint(new THREE.TubeGeometry(curve, seg, r, 9).scale(1, 1, flat).translate(0, 0, z), col));
      for (const p of [s[0], s[s.length - 1]]) parts.push(paint(new THREE.SphereGeometry(r, 12, 8).scale(1, 1, flat).translate(p[0] - 0.3, p[1], z), col));
    }
    for (let i = 0; i <= n; i++) { const p = curve.getPointAt(i / n); if (!path.some(q => hypot(q[0] - p.x, q[1] - p.y) < 0.075)) path.push([p.x, p.y]); }
  }
  return digitCache[d] = { geo: merge(parts), path };
}
const goldMat = () => solid({ metalness: 0.32, roughness: 0.3, emissive: 0x3a2000, emissiveIntensity: 0.6 });
const CONFETTI = [ROSE, TEAL, HONEY, LEAF, ROYAL, FIRE, VIOLET];

// ============================================================ countdown
const ZX = -0.35, ZY = 4.12; // middle of the digits, from where he stands
function zeroLight(S, x, y, u, k) { // the light of the new year; it outlives the countdown and lights the gift's arrival
  const f = ramp(u, 0, 0.08) * exp(-u * 1.9) * k, e = outCubic(clamp01(u / 1.1)); if (f < 0.01) return;
  S.put(GLOW, x, y, -0.62, 4.0 + 2.6 * e, 4.0 + 2.2 * e, 0, AMBER, f * 1.2, 0.8); S.put(RAYS, x, y, -0.6, 4.4 + 2 * e, 4.4 + 2 * e, u * 0.5, HONEY, f * 1.3, 0.8);
  S.put(GLOW, x, y, 0.3, 1.6 + 2.2 * e, 1.6 + 2.2 * e, 0, PALE, f * 1.7, 0.85); S.put(EDGE, x, y, 0.28, 0.6 + 5 * e, 0.6 + 5 * e, 0, HONEY, (1 - e) * 1.3 * k, 0.9);
}
function buildCountdown(root, S) {
  const H = 1.30, mat = goldMat(), show = [0, 1].map(() => mesh(digit(1).geo, mat)), NF = 48, flowers = instanced(marigoldGeo(0.082), solid({ roughness: 0.75 }), NF); root.add(...show, flowers);
  for (let d = 0; d < 10; d++) digit(d); for (let i = 0; i < NF; i++) flowers.setColorAt(i, COL.set(i % 2 ? 0xffffff : 0xffe2a0));
  const events = [...Array(10)].map((_, i) => [i, 'tick']); events.push([10, 'zero']);
  const poses = [[0, 'hope']]; for (let i = 0; i < 10; i++) poses.push([i + 0.02, i < 7 ? 'beat' : 'eager'], [i + 0.42, i < 7 ? 'hope' : 'beat']); poses.push([10, 'eager']);
  let last = -1, zero = false;
  return {
    dur: 10.25, live: true, events, poses, reset() { last = -1; zero = false; }, afterglow(m) { return { x: m.x + ZX, y: ZY, u: 0.25, k: 1 }; },
    frame(t, dt, k, ctx, m, target, since) {
      const x = m.x + ZX, i = min(9, floor(t)), n = 10 - i, f = t - i, rise = i / 9, over = t >= 10, fresh = since > 0.1 || t < 0.2;
      const land = clamp01(f / 0.20), big = 1 + 0.22 * ramp(i, 5, 9), pop = (1 + 0.72 / big ** 3 * (1 - land) ** 2 - 0.13 * sin(PI * clamp01((f - 0.18) / 0.26))) * (1 - 0.75 * ramp(f, 0.88, 1.0)) * clamp01(since / 0.15 + (t < 0.2 ? 1 : 0)), s = over ? 0 : k * pop * big * clamp01(f / 0.05 + 0.25);
      if (i !== last && !over) { // the digit lands: sparks and petals fly from it
        last = i; if (n < 4) ctx.peacock?.play?.('hop');
        if (fresh) for (let j = 0; j < 16 + 10 * rise; j++) { const a = rand(0, TAU), v = rand(0.9, 1.9); S.emit(j % 3 ? PETAL : STAR, x + cos(a) * 0.5, ZY + sin(a) * 0.55, -0.2, cos(a) * v, sin(a) * v, 0, j % 3 ? 0.9 : 0.3, 1.5, j % 3 ? 2.0 : 0.9, rand(0.10, 0.17), 0, j % 3 ? any(PETALS) : any(SPARKS), 1, rand(-3, 3)); }
      }
      let q = 0; const two = n === 10, h = H * s * (two ? 0.86 : 1), tilt = 0.05 * sin(t * PI) * (1 - land * 0.4);
      for (let j = 0; j < 2; j++) {
        const o = show[j]; o.visible = s > 0.01 && (j === 0 || two); if (!o.visible) continue; const D = digit(two ? 1 - j : n), dx = two ? (j ? 0.47 : -0.40) * h : 0; o.geometry = D.geo;
        o.position.set(x + dx, ZY - h / 2, 0); o.scale.setScalar(h); o.rotation.set(0, 0, tilt);
        for (const p of D.path) if (q < NF) { const px = p[0] * h, py = p[1] * h; setInst(flowers, q++, x + dx + px * cos(tilt) - py * sin(tilt), ZY - h / 2 + px * sin(tilt) + py * cos(tilt), 0.075 * h + 0.03, 0, 0, q * 1.9 + 0.3 * sin(t * 3 + q), h * 0.74); }
      }
      for (let j = q; j < NF; j++) setInst(flowers, j, 0, 0, 0, 0, 0, 0, 0); flowers.instanceMatrix.needsUpdate = true;
      // a wheel of ten lamps round the digit: one goes out every second, and a light runs round once a second
      const on = k * clamp01(since / 0.4) * (over ? 0 : 1), R = 1.13;
      if (on > 0) {
        const beat = exp(-f * 6), wave = 2 * R * (0.8 + 0.6 * outCubic(f)); S.put(GLOW, x, ZY, -0.62, 3.4 + 0.8 * rise, 3.4 + 0.8 * rise, 0, AMBER, (0.40 + 0.25 * rise + 0.45 * beat) * on, 0.78); S.put(RAYS, x, ZY, -0.6, 3.9 + 0.9 * rise, 3.9 + 0.9 * rise, t * 0.2, HONEY, (0.25 + 0.5 * rise + 0.5 * beat) * on, 0.8); S.put(EDGE, x, ZY, -0.55, wave, wave, 0, HONEY, (1 - f) ** 2 * on, 0.9);
        for (let j = 0; j < 10; j++) { const a = PI / 2 - (j + 0.5) / 10 * TAU, lit = j > i ? 1 : j === i ? 1 - ramp(f, 0.6, 1) : 0, X = x + cos(a) * R, Y = ZY + sin(a) * R; S.put(BEAD, X, Y, -0.3, 0.19, 0.19, 0, WINE, on, 1); S.put(BEAD, X, Y, -0.29, 0.13, 0.13, 0, lit > 0.5 ? HONEY : ASH, on, 1); if (lit > 0) { S.put(GLOW, X, Y, -0.28, 0.5, 0.5, 0, AMBER, 0.8 * lit * on, 0.8); S.put(FLAME, X, Y + 0.03, -0.27, 0.12 * lit, 0.22 * lit * (1 + 0.12 * flicker(t, j)), 0, WHITE, on, 1); } }
        for (let j = 0; j < 12; j++) { const a = PI / 2 - (f - j * 0.016) * TAU; S.put(BEAD, x + cos(a) * R, ZY + sin(a) * R, -0.26, 0.12 - j * 0.008, 0.12 - j * 0.008, 0, j < 3 ? PALE : AMBER, on * (1 - j / 12), 1); }
      }
      if (over) { zeroLight(S, x, ZY, t - 10, k); if (!zero) { zero = true; ctx.peacock?.play?.('call'); for (let j = 0; j < 90; j++) { const a = j / 90 * TAU, v = rand(1.0, 3.6); S.emit(j % 3 === 0 ? STAR : j % 3 === 1 ? BEAD : PETAL, x, ZY, -0.1, cos(a) * v, sin(a) * v, 0, 0.7, 1.4, rand(1.2, 2.6), rand(0.08, 0.19), -0.2, j % 3 === 2 ? any(CONFETTI) : any(SPARKS), 1, rand(-3, 3)); } } }
      target.set(x + (n % 2 ? 0.22 : -0.22), ZY - 0.6, 1);
    },
  };
}

// ============================================================ the new year's gift
function buildNewYear(root, S) {
  // The melody starts with 'open' at two beats a second; its last long note is 8 s later, when the year stands complete.
  const OPEN = 4.5, YEAR = OPEN + 8, FIN = YEAR + 5.5, FADE = YEAR + 6.2, VEL = YEAR + 7, END = 22.6, A = 0.36, TALL = 0.62, FORM = i => YEAR - 1.5 + i * 0.5; // each digit is complete on a beat
  const g = new THREE.Group(), lidG = new THREE.Group(); root.add(g); g.add(lidG);
  /* the box: silk walls with a woven border, a marigold ribbon, a lid with a silk bow */
  const silk = canvasTexture(256, 256, (q, w) => {
    q.fillStyle = '#43229c'; q.fillRect(0, 0, w, w); for (let i = 0; i < 64; i++) { q.fillStyle = i % 2 ? 'rgba(255,255,255,.05)' : 'rgba(0,0,0,.08)'; q.fillRect(0, i * 4, w, 2); }
    q.strokeStyle = '#ffc93a'; q.lineWidth = 16; q.strokeRect(8, 8, w - 16, w - 16); q.strokeStyle = '#c8203a'; q.lineWidth = 12; q.strokeRect(24, 24, w - 48, w - 48); q.strokeStyle = '#ffd869'; q.lineWidth = 4; q.strokeRect(34, 34, w - 68, w - 68);
    for (let i = 0; i < 3; i++) for (const x of [78, 178]) { q.save(); q.translate(x, 70 + i * 58); for (let j = 0; j < 8; j++) { q.rotate(PI / 4); q.fillStyle = j % 2 ? '#ffd869' : '#ff8f2e'; q.beginPath(); q.ellipse(0, -11, 4.5, 10, 0, 0, TAU); q.fill(); } q.fillStyle = '#fff3c4'; q.beginPath(); q.arc(0, 0, 5, 0, TAU); q.fill(); q.restore(); }
  });
  const walls = instanced(new THREE.BoxGeometry(A * 2, TALL, 0.03).translate(0, TALL / 2, 0), new THREE.MeshStandardMaterial({ map: silk, roughness: 0.42, emissive: 0xffffff, emissiveMap: silk, emissiveIntensity: 0.12 }), 4);
  const PER = 6, ribbon = instanced(marigoldGeo(0.066), solid({ roughness: 0.8 }), 4 * PER), violet = C('#4d28ad'), lace = C('#ffcb3f'), crimson = C('#d3203c'), lidParts = [paint(new THREE.BoxGeometry(A * 2 + 0.09, 0.13, A * 2 + 0.09), violet)];
  for (const y of [-0.055, 0.058]) for (let i = 0; i < 4; i++) lidParts.push(place(place(rod(0.017, 0.017, A * 2 + 0.10, lace, 7), 0, y, A + 0.045, 0, 0, PI / 2), 0, 0, 0, 0, i * PI / 2));
  for (let i = -3; i < 4; i++) if (i) lidParts.push(place(marigoldGeo(0.058), i * 0.115, 0.085, 0), place(marigoldGeo(0.058), 0, 0.085, i * 0.115));
  for (const s of [-1, 1]) lidParts.push(place(marigoldGeo(0.062), 0, 0, s * (A + 0.05)), place(marigoldGeo(0.062), s * (A + 0.05), 0, 0));
  for (const s of [-1, 1]) lidParts.push(place(paint(sculpt(new THREE.TorusGeometry(0.115, 0.036, 8, 22), v => { v.x *= 1.35; v.z *= 2.0; }), v => abs(v.z) > 0.045 ? lace : crimson), s * 0.155, 0.21, 0.02, 0, s * 0.25, s * 0.45), place(sculpt(paint(new THREE.PlaneGeometry(0.10, 0.30, 2, 6), v => abs(v.x) > 0.04 ? lace : crimson), v => { v.x += 0.25 * s * (0.15 - v.y); v.z += 0.06 * sin(v.y * 16); }), s * 0.10, 0.06, A * 0.72, -0.9, 0, 0));
  lidParts.push(place(marigoldGeo(0.10), 0, 0.17, 0.03)); const lid = mesh(merge(lidParts), solid({ roughness: 0.5, side: THREE.DoubleSide })); lidG.add(lid); g.add(walls, ribbon);
  /* the gift itself: a golden-hearted lotus that opens where the box stood */
  const petal = sculpt(paint(new THREE.PlaneGeometry(1, 1, 6, 9), v => { const u = v.y + 0.5; return u < 0.35 ? mix(C('#ffe7a0'), C('#ffb3cf'), u / 0.35) : mix(C('#ffb3cf'), C('#e8307c'), (u - 0.35) / 0.6); }), v => { const u = v.y + 0.5, x = v.x * 2; v.set(x * 0.155 * sin(PI * min(1, 0.10 + u * 0.90)) ** 0.75, u * 0.56, 0.10 * x * x * sin(PI * u) + 0.12 * u * u); });
  const lotus = instanced(petal, solid({ side: THREE.DoubleSide, roughness: 0.45, emissive: 0x5a2030, emissiveIntensity: 0.45 }), 26), heart = mesh(merge([lathe([[0.001, 0], [0.07, 0.01], [0.13, 0.12], [0.125, 0.15], [0.001, 0.145]], C('#ffcf45'), 18), ...[...Array(9)].map((_, i) => place(ball(0.018, C('#e08a1c'), 7, 5), i ? cos(i / 8 * TAU) * 0.08 : 0, 0.15, i ? sin(i / 8 * TAU) * 0.08 : 0))]), solid({ roughness: 0.4, emissive: 0x7a5000, emissiveIntensity: 0.6 })); root.add(lotus, heart);
  const NP = 9, plumes = instanced(featherGeo(0.62, WIDE.peacock), featherMat(peacockFeather()), NP); root.add(plumes);
  const gold = goldMat(), figures = [0, 1, 2, 3].map(() => mesh(digit(2).geo, gold)); root.add(...figures);
  /* fireworks from the lotus and the ground, bursting on the beat: launch, burst, from x, to x, y, size, kind; x from the middle of the window */
  const R = [[6.0, 7.0, -1.0, -1.45, 3.95, 0.88, 'flower'], [7.0, 8.0, 2.2, 1.5, 3.95, 0.92, 'feather'], [7.7, 8.5, -1.0, 0.0, 4.45, 0.66, 'round'], [8.2, 9.0, -2.3, -2.0, 3.55, 0.60, 'round'], [8.7, 9.5, 2.4, 2.1, 3.65, 0.62, 'round'], [9.2, 10.0, -2.3, -1.8, 3.0, 0.50, 'round'], [13.7, 14.5, 2.45, 2.35, 3.0, 0.42, 'round'], [15.2, 16.0, -2.4, -2.35, 3.0, 0.42, 'round'], [VEL - 1, VEL, 0, 0, 4.28, 0.84, 'vel']].map(makeShell);
  const rockets = instanced(rocketGeo(), solid(), R.length); root.add(rockets);
  const events = [[1.0, 'gift'], [OPEN, 'open'], [YEAR, 'year'], [FIN, 'finale']]; for (const r of R) { if (!r.big) events.push([r.t0, 'launch']); events.push([r.t1, 'burst']); } events.sort((a, b) => a[0] - b[0]);
  const DH = 1.16, GAP = 0.98, DY = 4.0, rnd = seeded(23), SP = [], E2 = new THREE.Euler(0, 0, 0, 'YXZ'), W = new THREE.Matrix4(), L = new THREE.Matrix4();
  const FL = [...Array(NP)].map((_, i) => ({ vx: [-1.5, -1.0, -0.55, -0.15, 0.3, 0.8, 1.4, 2.1, 2.7][i], up: 2.3 + rnd() * 1.3, z: -0.55 - rnd() * 0.3, p: rnd() * TAU, s: 0.8 + rnd() * 0.35 }));
  let opened = false, landed = false, sung = false, formed = false, spray = 0, rain = 0;
  return {
    dur: END + 1.2, events, poses: [[0.15, 'hope'], [3.1, 'aim'], [3.98, 'tap'], [4.85, 'delight'], [6.4, 'hope'], [10.4, 'delight'], [YEAR + 0.6, 'grace'], [FIN, 'pray'], [END - 0.1, null]],
    reset(ctx) {
      opened = landed = sung = formed = false; SP.length = 0; const y = String(Math.trunc(ctx.year) || new Date().getFullYear()).padStart(4, '0').slice(-4);
      for (let i = 0; i < 4; i++) { const D = digit(+y[i]), X = (i - 1.5) * GAP; figures[i].geometry = D.geo; for (const p of D.path) SP.push([X + p[0] * DH, DY + p[1] * DH, i, rnd(), rnd() * 2 - 1]); }
    },
    frame(t, dt, k, ctx, m, target) {
      const c = m.x + ZX, bx = c - 1.0, bz = -0.15, o = t - OPEN, out = 1 - ramp(t, END, END + 1);
      /* arrival out of the light, landing, and a gift that cannot wait */
      if (t < 1.4) { const f = span(t, 0, 0.25, 0.7, 1.4) * k; S.put(GLOW, c, ZY, -0.5, 2.6, 2.6, 0, AMBER, f * 0.8, 0.8); S.put(RAYS, c, ZY, -0.48, 3.0, 3.0, t * 0.4, HONEY, f * 0.8, 0.8); }
      const fall = clamp01((t - 0.25) / 0.75), y = t < 1 ? (ZY - 0.4) * (1 - fall * fall) : 0.20 * sin(PI * clamp01((t - 1) / 0.36)) + 0.07 * sin(PI * clamp01((t - 1.36) / 0.24)), hit = t < 1 ? -0.12 * fall : exp(-(t - 1) * 9);
      const eager = t > 1.7 && t < OPEN ? (0.35 + 0.65 * ramp(t, 1.7, 4.4)) * sqrt(max(0, sin((t - 1.7) * 3.6))) : 0, there = k * popIn(t, 0.02, 0.45), swell = t < OPEN ? 0.05 * ramp(t, 3.4, OPEN) * (1 + sin(t * 30) * 0.3) : 0.10 * exp(-o * 5);
      g.visible = there > 0.005 && o < 1.5; g.position.set(lerp(c, bx, ramp(t, 0.15, 1.0)), y + 0.05 * eager * abs(sin(t * 19)), bz); g.rotation.set(0, 0.42 + 0.9 * (1 - ramp(t, 0.2, 1.0)), 0.085 * eager * sin(t * 25) + 0.20 * sin(t * 6) * (1 - fall)); g.scale.set(there * (1 + 0.22 * hit + swell), there * (1 - 0.26 * hit + swell), there * (1 + 0.22 * hit + swell));
      if (t >= 1 && !landed) { landed = true; for (let i = 0; i < 16; i++) { const a = i / 16 * TAU; S.emit(i % 2 ? STAR : PETAL, bx + cos(a) * 0.4, 0.10, bz + 0.3, cos(a) * 1.0, rand(0.5, 1.1), 0, 1.4, 1.2, 1.2, rand(0.09, 0.15), 0, i % 2 ? any(SPARKS) : any(PETALS), 1, 2); } }
      if (g.visible) {
        const drop = clamp01(o / 0.55), open = 1.55 * (1 - (1 - drop) ** 2 * cos(drop * 5)), away = max(0.001, 1 - ramp(o, 0.4, 1.0)), lift = max(0, o);
        for (let i = 0; i < 4; i++) {
          W.makeRotationY(i * PI / 2).multiply(L.makeTranslation(0, 0, A)).multiply(L.makeRotationX(open)).multiply(L.makeScale(away, away, 1)); walls.setMatrixAt(i, W);
          for (let j = 0; j < PER; j++) ribbon.setMatrixAt(i * PER + j, M1.multiplyMatrices(W, L.makeTranslation(0, 0.05 + j * 0.105, 0.035)));
        }
        walls.instanceMatrix.needsUpdate = ribbon.instanceMatrix.needsUpdate = true;
        lidG.visible = o < 1.15; lidG.position.set(-0.55 * lift, TALL + 0.05 + 0.02 * eager * abs(sin(t * 25)) + 3.6 * lift - 1.7 * lift * lift, -0.35 * lift); lidG.rotation.set(-2.2 * lift, lift * 1.5, 4.2 * lift + 0.04 * eager * sin(t * 25 + 1)); lidG.scale.setScalar(max(0.001, 1 - ramp(o, 0.45, 1.15)));
        const seam = ramp(t, 1.8, 4.4) * (1 - ramp(o, 0, 0.3)) * k * (0.7 + 0.3 * eager); S.put(GLOW, bx, 0.66 + y, -0.55, 2.4 * seam + 0.4, 2.2 * seam + 0.4, 0, AMBER, seam * 0.9, 0.8); S.put(RAYS, bx, 0.66 + y, -0.5, 2.9 * seam, 2.9 * seam, t * 0.5, HONEY, seam * 0.9, 0.8);
        if (k === 1 && o < 0 && seam > 0.15 && Math.random() < dt * 22 * seam) S.emit(STAR, bx + rand(-0.4, 0.4), 0.68, bz + 0.42, rand(-0.25, 0.25), rand(0.4, 1.0), 0, 0.2, 0.8, 0.9, rand(0.08, 0.15), -0.4, any(SPARKS), 0.95, 2);
      }
      /* the vel's point gathers light and touches the lid */
      if (t > 3.2 && t < 5.2 && ctx.velTip) { const f = span(t, 3.2, 4.1, 4.6, 5.1) * k; ctx.velTip.getWorldPosition(V1); S.put(GLOW, V1.x, V1.y, V1.z + 0.12, 1.1 * f, 1.1 * f, 0, AMBER, 0.8 * f, 0.8); S.put(STAR, V1.x, V1.y, V1.z + 0.14, 0.5 * f, 0.5 * f, t * 4, PALE, f, 0.95); }
      if (o >= 0 && !opened) {
        opened = true;
        for (let i = 0; i < 150; i++) { const a = rand(0.15, PI - 0.15), v = rand(1.2, 4.6), z = i % 4; S.emit(z === 0 ? STAR : z === 1 ? BEAD : PETAL, bx + rand(-0.2, 0.2), 0.55, z === 0 ? 0.4 : -0.35, cos(a) * v * 0.85, sin(a) * v, 0, z > 1 ? 1.0 : 1.4, z > 1 ? 1.05 : 0.8, z > 1 ? rand(2.4, 3.8) : rand(0.9, 1.7), z > 1 ? rand(0.10, 0.17) : rand(0.07, 0.19), 0, z === 2 ? any(PETALS) : z === 3 ? any(CONFETTI) : any(SPARKS), 1, rand(-4, 4)); }
      }
      if (o > 0 && o < 2.6) { const f = exp(-o * 2.6) * k, e = outCubic(clamp01(o)); S.put(GLOW, bx, 0.75, -0.6, 3.6 + e, 3.6 + e, 0, AMBER, f * 1.3, 0.8); S.put(RAYS, bx, 0.75, -0.58, 4.2 + 1.5 * e, 4.2 + 1.5 * e, o * 0.5, HONEY, f * 1.4, 0.8); S.put(GLOW, bx, 0.6, 0.55, 1.8, 1.8, 0, PALE, exp(-o * 6) * 1.6 * k, 0.85); S.put(EDGE, bx, 0.7, -0.5, 4.4 * e, 4.4 * e, 0, HONEY, (1 - e) * 1.2 * k, 0.9); }
      /* the lotus */
      const bloom = ramp(o, 0.25, 1.9) * (1 - 0.8 * ramp(t, END - 0.1, END + 0.9)), ls = o < 0 ? 0 : k * popIn(o, 0.05, 0.8) * out * 1.12, breath = 0.03 * sin(t * 1.7); lotus.visible = heart.visible = ls > 0.005;
      if (lotus.visible) {
        for (let i = 0; i < 26; i++) { const ring = i < 6 ? 0 : i < 15 ? 1 : 2, a = i / (ring ? ring === 1 ? 9 : 11 : 6) * TAU + ring * 0.33, tilt = lerp(0.10, ring ? ring === 1 ? 0.86 : 1.22 : 0.42, bloom) + breath, z = ls * (ring ? 1.01 : 0.84); Q1.setFromEuler(E2.set(tilt, a, 0)); lotus.setMatrixAt(i, M1.compose(V3.set(bx + sin(a) * 0.05 * ls, 0.08 * ls, bz + cos(a) * 0.05 * ls), Q1, S1.set(z, z, z))); }
        lotus.instanceMatrix.needsUpdate = true; heart.position.set(bx, 0.07 * ls, bz); heart.scale.setScalar(ls);
        const shine = ls * (0.75 + 0.15 * flicker(t * 0.5, 3)); S.put(GLOW, bx, 0.32, -0.45, 2.3, 1.7, 0, AMBER, 0.75 * shine, 0.78); S.put(GLOW, bx, 0.30, 0.42, 0.75, 0.75, 0, PALE, 0.7 * shine, 0.8);
        const force = t < 9.4 ? 0.5 : t < 12.3 ? 1 : 0.4; // the fountain of light
        if (k === 1 && t < END - 0.4 && (spray += dt * 34 * force) > 1) { spray = 0; S.emit(Math.random() < 0.5 ? BEAD : STAR, bx + rand(-0.06, 0.06), 0.35, 0.1, rand(-0.45, 0.45), rand(1.3, 2.6) * (0.6 + 0.4 * force), 0, 1.5, 0.4, rand(0.9, 1.6), rand(0.06, 0.13), -0.5, any(SPARKS), 0.95, 2); }
      }
      /* peacock feathers thrown from the box, rocking down */
      plumes.visible = o > 0 && o < 6.8; if (plumes.visible) { for (let i = 0; i < NP; i++) { const f = FL[i], q = o - 0.03 * i, b = max(0, q), s = k * popIn(q, 0, 0.35) * (1 - ramp(q, 4.6 + i * 0.12, 5.4 + i * 0.12)) * f.s, sw = sin(b * 2.4 + f.p) * min(1, b); setInst(plumes, i, bx + f.vx * (1 - exp(-1.3 * b)) + 0.16 * sw, 0.6 + f.up * (1 - exp(-2.2 * b)) - 0.36 * max(0, b - 0.4), f.z, 0.3 * sw, 0.4 * sin(b * 1.8 + i), -f.vx * 0.5 * exp(-b) + 0.75 * sw - (i - 4) * 0.12, max(0, s)); } plumes.instanceMatrix.needsUpdate = true; }
      /* fireworks */
      let look = false;
      for (let i = 0; i < R.length; i++) {
        const r = R[i], x = c + r.x; if (r.big) setInst(rockets, i, 0, 0, 0, 0, 0, 0, 0); else if (climb(S, rockets, i, r, c, t, k)) { look = true; target.copy(V3).setZ(0.5); }
        const b = t - r.t1; if (b < 0 || b > r.hold) continue; look = true; target.set(x, r.y, 0.5); burst(S, r, x, b, t, k, dt);
      }
      rockets.instanceMatrix.needsUpdate = true;
      /* sparks climb from the lotus and write the year, digit by digit */
      if (t > 9.3 && t < YEAR + 0.6) for (let i = 0; i < SP.length; i++) {
        const p = SP[i], F0 = FORM(p[2]), u = ramp(t, F0 - 1.6 + p[3] * 0.4, F0 - 0.45 + p[3] * 0.25); if (u <= 0) continue; const w = 1 - u, X1 = c + p[0], mx = c + p[4] * 2.3, my = 2.5 + p[3], x = w * w * bx + 2 * w * u * mx + u * u * X1, Y = w * w * 0.4 + 2 * w * u * my + u * u * p[1], a = k * min(1, u * 12) * (1 - ramp(t, F0 - 0.1, F0 + 0.35));
        const vx = 2 * w * (mx - bx) + 2 * u * (X1 - mx), vy = 2 * w * (my - 0.4) + 2 * u * (p[1] - my); S.put(STREAK, x, Y, 0.16, 0.34, 0.13 + 1.7 * u * w, atan2(vy, vx) - PI / 2, i % 3 ? HONEY : AMBER, a, 1); S.put(BEAD, x, Y, 0.17, 0.085, 0.085, 0, PALE, a, 1); if (i % 4 === 0) S.put(GLOW, x, Y, 0.15, 0.42, 0.42, 0, AMBER, a * 0.8, 0.8);
      }
      /* and at the end they fly together into the golden vel */
      if (t > FADE - 0.05 && t < VEL + 0.1) for (let i = 0; i < SP.length; i++) { const p = SP[i], u = clamp01((t - FADE - p[3] * 0.2) / 0.6) ** 2.2, a = k * ramp(t, FADE - 0.05, FADE + 0.15) * (1 - ramp(t, VEL - 0.02, VEL + 0.1)), an = u * 1.6, dx = p[0] * (1 - u), dy = (p[1] - 4.28) * (1 - u), x = c + dx * cos(an) - dy * sin(an), Y = 4.28 + dx * sin(an) + dy * cos(an); S.put(BEAD, x, Y, 0.16, 0.11, 0.11, 0, i % 3 ? HONEY : PALE, a, 1); if (i % 3 === 0) S.put(GLOW, x, Y, 0.15, 0.4, 0.4, 0, AMBER, a * 0.8, 0.8); }
      const held = span(t, FORM(0), YEAR, FADE, FADE + 0.4) * k, peak = t > YEAR - 0.1 ? exp(-max(0, t - YEAR) * 1.6) * ramp(t, YEAR - 0.1, YEAR) * k : 0, my = DY + 0.58;
      S.put(GLOW, c, my, -0.75, 5.4 + peak, 2.7 + peak, 0, AMBER, held * (0.60 + 0.08 * sin(t * 2)) + peak * 0.6, 0.72); S.put(RAYS, c, my, -0.74, 5.2 + peak, 3.4 + 1.6 * peak, 0, HONEY, held * 0.55 + peak, 0.8);
      if (t >= YEAR && !formed) { formed = true; for (let j = 0; j < 70; j++) { const a = j / 70 * TAU; S.emit(j % 3 ? STAR : BEAD, c + cos(a) * 1.9, my + sin(a) * 0.7, -0.3, cos(a) * rand(0.4, 1.5), sin(a) * rand(0.4, 1.3), 0, 0.5, 1.2, rand(1.0, 2.0), rand(0.09, 0.20), -0.3, any(SPARKS), 0.95, 2); } }
      for (let i = 0; i < 4; i++) {
        const f = figures[i], t0 = FORM(i) - 0.35, s = k * popIn(t, t0, t0 + 0.42) * (1 - ramp(t, FADE + i * 0.05, FADE + 0.32 + i * 0.05)); f.visible = s > 0.01; if (!f.visible) continue;
        const h = DH * s, bob = 0.025 * sin(t * 1.9 + i * 0.8); f.scale.setScalar(h); f.position.set(c + (i - 1.5) * GAP, DY + (DH - h) / 2 + bob, 0); f.rotation.set(0, 0.10 * sin(t * 1.3 - i * 0.5), 0);
        const b = t - FORM(i); if (b > -0.15 && b < 1) S.put(GLOW, f.position.x, my, 0.2, 1.5, 1.7, 0, PALE, 0.75 * k * ramp(b, -0.15, 0) * exp(-max(0, b) * 5), 0.8);
        if (b >= 0 && b - dt < 0 && k === 1) for (let j = 0; j < 12; j++) { const a = j / 12 * TAU; S.emit(STAR, f.position.x + cos(a) * 0.4, my + sin(a) * 0.6, 0.2, cos(a) * 0.9, sin(a) * 0.9, 0, 0.5, 1.5, 0.9, rand(0.12, 0.2), -0.4, any(SPARKS), 0.95, 2); }
      }
      if (held > 0) { // little lights run along the strokes, and a gleam crosses the whole year now and then
        const sweep = ((t - YEAR + 3.4) * 1.55 % 3.4) * 2.2 - 2.9;
        for (let i = 0; i < SP.length; i++) { const p = SP[i], lit = k * ramp(t, FORM(p[2]), FORM(p[2]) + 0.4) * (1 - ramp(t, FADE, FADE + 0.2)), y1 = p[1] + 0.025 * sin(t * 1.9 + p[2] * 0.8), on = 0.5 + 0.5 * sin(t * 6 - i * 0.9), shine = max(0, 1 - abs(p[0] + (p[1] - DY) * 0.5 - sweep) * 3.2), z = 0.050 + 0.030 * on; S.put(BEAD, c + p[0], y1, 0.12, z, z, 0, PALE, lit * (0.45 + 0.55 * on), 1); if (shine > 0) S.put(STAR, c + p[0], y1, 0.14, 0.34 * shine, 0.34 * shine, 0.4, MILK, lit * shine, 0.95); }
        if (k === 1 && held > 0.9 && Math.random() < dt * 9) { const p = any(SP); S.emit(STAR, c + p[0], p[1], 0.18, 0, rand(-0.25, 0.05), 0, 0.15, 0.6, 1.3, rand(0.12, 0.22), -0.4, any(SPARKS), 0.95, 1.5); }
      }
      /* finale: a shower of petals, and a quiet halo behind his folded hands */
      if (t >= FIN && !sung) { sung = true; ctx.peacock?.play?.('call'); }
      const calm = span(t, FIN - 0.1, FIN + 1.0, END - 0.6, END + 0.7) * k; S.put(GLOW, m.x, 1.55, -0.9, 3.6, 3.8, 0, AMBER, calm * 0.75, 0.75); S.put(RAYS, m.x, 1.6, -0.88, 3.7, 3.7, t * 0.18, HONEY, calm * 0.8, 0.8);
      if (k === 1 && t > FIN && t < 21.6 && (rain += dt * 46) > 1) { rain = 0; const x = c + rand(-2.7, 2.7); S.emit(PETAL, x, 5.6, abs(x - m.x) > 0.75 && Math.random() < 0.5 ? 0.6 : -0.7, rand(-0.12, 0.12), rand(-1.3, -0.6), 0, 0.55, 0.35, 3.4, rand(0.11, 0.17), 0, any(PETALS), 1, rand(-3, 3)); }
      if (t < 1) target.set(g.position.x, g.position.y + 0.5, 1); else if (t < 5) target.set(bx, 0.9, 1); else if (t > YEAR + 1.4) target.set(m.x - 0.15 * sin(t), 2.0, 2); else if (t > 10.3) target.set(c, 4.0, 1); else if (!look) target.set(bx, 1.0, 1);
    },
  };
}

// ============================================================ runner
const BUILD = { kavadi: buildKavadi, deepam: buildDeepam, fireworks: buildFireworks, kite: buildKite, pongal: buildPongal, surasamharam: buildVictory, countdown: buildCountdown, newyear: buildNewYear };
export const SHOWS = Object.keys(BUILD).filter(k => k !== 'countdown' && k !== 'newyear');

export function createShows(scene) {
  const acts = {}, focus = new THREE.Vector3(), where = new THREE.Vector3();
  let S = null, current = null, held = null, glow = null; // held: the murugan who is posing for the current show

  function get(kind) {
    if (acts[kind]) return acts[kind];
    S ||= createSprites(scene);
    const root = new THREE.Group(); root.name = `shows-${kind}`; root.visible = false; scene.add(root);
    return acts[kind] = { kind, root, ...BUILD[kind](root, S), t: 0, k: 1, next: 0, nextPose: 0, on: false, stopping: false, ctx: null, queued: null, target: new THREE.Vector3(), cold: true };
  }
  const release = () => { if (held) { held.setPose?.(null); held = null; } };
  function begin(a, ctx) {
    a.t = 0; a.k = 1; a.next = a.nextPose = 0; a.on = true; a.stopping = false; a.cold = true; a.ctx = ctx; a.queued = null; a.reset?.(ctx);
    if (!a.live) return; // a show tied to the clock can be joined late: what is already past is not announced
    a.from = a.t = min(max(+ctx.elapsed || 0, 0), a.dur - 0.25); a.began = performance.now(); while (a.next < a.events.length && a.events[a.next][0] < a.from - 0.35) a.next++;
  }
  function finish(a) {
    a.on = false; a.root.visible = false; if (a.queued) return begin(a, a.queued);
    const ctx = a.ctx, own = current === a; a.ctx = null; if (own) { glow = a.afterglow?.(where) || null; release(); current = null; ctx.onEvent?.('done'); }
  }
  function step(a, dt) {
    a.t += dt;
    if (a.live && !a.stopping) { // keep to the real clock even when frames are slow; ctx.simulated is for previews
      if (!a.ctx.simulated) a.t = max(a.t, a.from + (performance.now() - a.began) / 1000);
      while (a.next + 1 < a.events.length && a.t >= a.events[a.next + 1][0]) a.next++; // after a long pause only the newest counts
      if (a.t >= a.dur && a.next < a.events.length) { const name = a.events[a.next++][1]; if (current === a) a.ctx.onEvent?.(name); if (!a.on || a.stopping) return; }
    }
    if (a.stopping) { a.k = max(0, a.k - dt / STOP_TIME); if (a.k === 0) return finish(a); } else if (a.t >= a.dur) return finish(a);
    const mu = a.ctx.murugan; if (mu?.group) mu.group.getWorldPosition(where); else where.set(-0.35, 0, 0);
    if (!a.stopping && mu) {
      while (a.nextPose < a.poses.length && a.t >= a.poses[a.nextPose][0]) { held = mu; mu.setPose?.(a.poses[a.nextPose++][1]); }
      a.act?.(a.t, dt, mu, a.ctx, where);
    }
    a.frame(a.t, dt, a.k * a.k * (3 - 2 * a.k), a.ctx, where, a.target, a.live ? a.t - a.from : a.t); a.root.visible = true;
    if (current === a) { if (a.cold) focus.copy(a.target); else focus.lerp(a.target, 1 - exp(-dt * 6)); a.cold = false; }
    while (!a.stopping && a.on && a.next < a.events.length && a.t >= a.events[a.next][0]) { const name = a.events[a.next++][1]; if (current === a) a.ctx.onEvent?.(name); }
  }
  return {
    get active() { return current ? current.kind : null; },
    get focus() { return current ? focus : null; },
    start(kind, ctx) {
      if (!Object.hasOwn(BUILD, kind)) return; const a = get(kind); release();
      if (current && current !== a) { current.stopping = true; current.queued = null; }
      current = a; if (a.on) { a.stopping = true; a.queued = ctx || {}; } else begin(a, ctx || {});
    },
    // Optional: build a show and its shaders ahead of time, in a quiet moment, so its first start is smooth.
    async prepare(kind, renderer, camera) {
      if (!Object.hasOwn(BUILD, kind)) return; const { root } = get(kind); root.traverse(o => { if (o.material?.map) renderer.initTexture(o.material.map); });
      await Promise.all([renderer.compileAsync(root, camera, scene), renderer.compileAsync(S.mesh, camera, scene)]);
    },
    // The caller has moved on: he is let go at once, the props fade over 0.4 s, no late 'done' arrives.
    stop() { release(); if (glow) glow.off = true; if (current) { current.stopping = true; current.queued = null; current = null; } },
    update(dt) {
      if (!S) return; dt = min(max(dt, 0), 0.05); S.begin();
      for (const kind in acts) if (acts[kind].on) step(acts[kind], dt);
      if (glow) { glow.u += dt; if (glow.off) glow.k -= dt / STOP_TIME; if (glow.u > 3 || glow.k <= 0) glow = null; else zeroLight(S, glow.x, glow.y, glow.u, glow.k); }
      S.step(dt, current || glow && !glow.off ? 1 : 4); S.end();
    },
  };
}

// modelling pieces shared with the swing
export { paint, sculpt, place, ball, rod, lathe, merge, canvasTexture, solid, brass, marigoldGeo, instanced, mesh, setInst };
