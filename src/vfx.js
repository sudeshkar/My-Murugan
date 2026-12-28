// Particles, blessings and the divine halo. One pooled, instanced draw call for every particle.
//
// Colour note: the window is transparent, so everything is written as premultiplied alpha with
// blend (ONE, ONE_MINUS_SRC_ALPHA). `glow` slides a particle from normal paint (0) towards
// additive light (1). Glows keep some coverage, so they still show on a white desktop.
import * as THREE from 'three';

const POOL = 420, ATLAS = 1024, TAU = Math.PI * 2;
const X_MAX = 2.1, Y_MAX = 3.7;
const TAMIL_FONT = '"Nirmala UI","Nirmala Text",Latha,Vijaya,"Noto Sans Tamil",sans-serif';

const rand = (a, b) => a + Math.random() * (b - a);
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const smooth = t => { t = clamp(t, 0, 1); return t * t * (3 - 2 * t); };
const easeOut = t => 1 - (1 - t) ** 3;

// ---------------------------------------------------------------- textures
// Tile = [x, y, size] in atlas pixels.
const TILES = {
  marigoldPetal: [0, 0, 256], jasmine: [256, 0, 256], rosePetal: [512, 0, 256], marigold: [768, 0, 256],
  feather: [0, 256, 256], star: [256, 256, 256], glow: [512, 256, 256], ray: [768, 256, 256],
  om: [0, 512, 512], ring: [512, 512, 512],
};
const uvOf = ([x, y, s]) => [x / ATLAS, 1 - (y + s) / ATLAS, s / ATLAS, s / ATLAS];
const UV = Object.fromEntries(Object.entries(TILES).map(([k, t]) => [k, uvOf(t)]));

function makeCanvas(size) {
  const c = document.createElement('canvas');
  c.width = c.height = size;
  return [c, c.getContext('2d')];
}

function toTexture(canvas) {
  const t = new THREE.CanvasTexture(canvas);
  t.colorSpace = THREE.NoColorSpace; // the shader writes display colours directly
  t.premultiplyAlpha = true;         // no dark fringes when filtered
  t.anisotropy = 4;
  return t;
}

function radial(g, r, stops, r0 = 0) {
  const gr = g.createRadialGradient(0, 0, r0, 0, 0, r);
  for (const [o, c] of stops) gr.addColorStop(o, c);
  return gr;
}

const PAINT = {
  marigoldPetal(g) {
    g.beginPath(); g.moveTo(0, 108);
    g.bezierCurveTo(-52, 70, -98, -8, -84, -66);
    g.quadraticCurveTo(-72, -106, -44, -88); g.quadraticCurveTo(-26, -118, 0, -96);
    g.quadraticCurveTo(26, -118, 44, -88); g.quadraticCurveTo(72, -106, 84, -66);
    g.bezierCurveTo(98, -8, 52, 70, 0, 108);
    const gr = g.createLinearGradient(0, -110, 0, 110);
    gr.addColorStop(0, '#ffc21a'); gr.addColorStop(0.45, '#ff9a0c'); gr.addColorStop(1, '#d9480a');
    g.fillStyle = gr; g.fill();
    g.lineWidth = 5; g.strokeStyle = 'rgba(190,70,0,.55)'; g.stroke();
    g.lineWidth = 4; g.strokeStyle = 'rgba(200,80,0,.4)';
    for (const x of [-46, -20, 8, 38]) { g.beginPath(); g.moveTo(x * 0.25, 88); g.quadraticCurveTo(x * 1.1, 20, x, -72); g.stroke(); }
  },
  jasmine(g) {
    for (let i = 0; i < 5; i++) {
      g.save(); g.rotate(i * TAU / 5);
      g.beginPath(); g.moveTo(0, 0); g.bezierCurveTo(-54, -34, -42, -94, 0, -114); g.bezierCurveTo(42, -94, 54, -34, 0, 0);
      const gr = g.createLinearGradient(0, 0, 0, -114);
      gr.addColorStop(0, '#e9e6b4'); gr.addColorStop(0.4, '#fffdf2'); gr.addColorStop(1, '#ffffff');
      g.fillStyle = gr; g.fill();
      g.lineWidth = 5; g.strokeStyle = 'rgba(132,142,104,.8)'; g.stroke(); // keeps white petals readable on white
      g.lineWidth = 3; g.strokeStyle = 'rgba(160,165,120,.5)'; g.beginPath(); g.moveTo(0, -18); g.lineTo(0, -80); g.stroke();
      g.restore();
    }
    g.fillStyle = radial(g, 20, [[0, '#ffe36e'], [1, '#d99a1c']]);
    g.beginPath(); g.arc(0, 0, 17, 0, TAU); g.fill();
  },
  rosePetal(g) {
    g.beginPath(); g.moveTo(0, 104);
    g.bezierCurveTo(-84, 84, -118, -10, -92, -58); g.bezierCurveTo(-70, -98, -24, -104, 6, -94);
    g.bezierCurveTo(40, -112, 78, -96, 94, -54); g.bezierCurveTo(116, 0, 80, 84, 0, 104);
    const gr = g.createRadialGradient(-20, -50, 10, 0, 10, 140);
    gr.addColorStop(0, '#ff6f8b'); gr.addColorStop(0.45, '#e0244f'); gr.addColorStop(1, '#8d0c2d');
    g.fillStyle = gr; g.fill();
    g.lineWidth = 4; g.strokeStyle = 'rgba(110,5,30,.45)'; g.stroke();
    g.strokeStyle = 'rgba(255,190,200,.3)';
    for (const x of [-40, 0, 40]) { g.beginPath(); g.moveTo(0, 84); g.quadraticCurveTo(x * 1.2, 20, x, -56); g.stroke(); }
  },
  marigold(g) {
    const rows = [[104, 18, '#d9560a', '#ff9a14'], [80, 15, '#e86a08', '#ffae1c'], [56, 12, '#f07c08', '#ffc02c'], [32, 8, '#f28a0a', '#ffd048']];
    for (const [r, n, dark, light] of rows) for (let i = 0; i < n; i++) {
      g.save(); g.rotate(i * TAU / n + r); g.translate(0, -r + 20);
      const w = Math.min(24, r * 0.4) + 3;
      g.fillStyle = radial(g, 30, [[0, light], [1, dark]]);
      g.beginPath(); g.ellipse(0, 0, w, 25, 0, 0, TAU); g.fill();
      g.lineWidth = 2; g.strokeStyle = 'rgba(160,55,0,.45)'; g.stroke();
      g.restore();
    }
    g.fillStyle = '#e07a08'; g.beginPath(); g.arc(0, 0, 13, 0, TAU); g.fill();
  },
  feather(g) {
    g.lineCap = 'round';
    // barbs, tail to tip
    for (let i = 0; i <= 46; i++) {
      const t = i / 46, y = 74 - t * 150, w = 12 + 38 * Math.sin(Math.min(1, t * 1.15 + 0.08) * Math.PI * 0.72);
      for (const s of [-1, 1]) {
        g.strokeStyle = ['#0f8a5f', '#1fb07a', '#0c6f74', '#7fae2e'][(i + (s > 0 ? 1 : 0)) % 4];
        g.lineWidth = 4.2;
        g.beginPath(); g.moveTo(0, y + 10); g.quadraticCurveTo(s * w * 0.6, y + 2, s * w, y - 20); g.stroke();
      }
    }
    g.strokeStyle = '#d9b25a'; g.lineWidth = 5; g.beginPath(); g.moveTo(3, 118); g.quadraticCurveTo(-3, 60, 0, -10); g.stroke();
    // eye
    const eye = (rx, ry, y, c) => { g.fillStyle = c; g.beginPath(); g.ellipse(0, y, rx, ry, 0, 0, TAU); g.fill(); };
    eye(43, 50, -56, '#8fae2c'); eye(37, 44, -55, '#e0a63a'); eye(29, 35, -52, '#b5622a');
    eye(23, 28, -48, '#19b6c4'); eye(15, 18, -43, '#14226e');
    g.fillStyle = 'rgba(190,250,255,.6)'; g.beginPath(); g.ellipse(-9, -62, 5, 8, 0.5, 0, TAU); g.fill();
  },
  star(g) {
    g.fillStyle = radial(g, 78, [[0, 'rgba(255,170,30,.75)'], [0.45, 'rgba(255,150,20,.28)'], [1, 'rgba(255,140,10,0)']]);
    g.fillRect(-120, -120, 240, 240);
    const spike = (len, w, c) => {
      g.fillStyle = c; g.beginPath();
      for (let i = 0; i < 4; i++) {
        const a = i * Math.PI / 2, b = a + Math.PI / 4;
        g.lineTo(Math.sin(a) * len, -Math.cos(a) * len); g.lineTo(Math.sin(b) * w, -Math.cos(b) * w);
      }
      g.closePath(); g.fill();
    };
    spike(119, 27, '#d97a04'); spike(108, 21, '#ffb81f'); spike(76, 13, '#fff7d2');
  },
  glow(g) {
    g.fillStyle = radial(g, 122, [[0, 'rgba(255,255,255,1)'], [0.2, 'rgba(255,255,255,.72)'], [0.5, 'rgba(255,255,255,.24)'], [0.78, 'rgba(255,255,255,.05)'], [1, 'rgba(255,255,255,0)']]);
    g.fillRect(-124, -124, 248, 248);
  },
  // Tapered beam: wide soft base at the bottom, fine point at the top.
  ray(g) {
    for (let y = -120; y < 120; y++) {
      const t = (120 - y) / 240, half = 40 * (1 - t) ** 0.8 + 3;
      const a = Math.min(1, t * 9) * (1 - t) ** 0.7;
      const gr = g.createLinearGradient(-half, 0, half, 0);
      gr.addColorStop(0, 'rgba(255,255,255,0)'); gr.addColorStop(0.5, `rgba(255,255,255,${a})`); gr.addColorStop(1, 'rgba(255,255,255,0)');
      g.fillStyle = gr; g.fillRect(-half, y, half * 2, 1);
    }
  },
  om(g) {
    g.font = `700 300px ${TAMIL_FONT}`; g.textBaseline = 'alphabetic'; g.lineJoin = 'round';
    const m = g.measureText('\u0BD0');
    const w = m.actualBoundingBoxLeft + m.actualBoundingBoxRight, h = m.actualBoundingBoxAscent + m.actualBoundingBoxDescent;
    const s = Math.min(330 / w, 330 / h);
    g.scale(s, s);
    const x = (m.actualBoundingBoxLeft - m.actualBoundingBoxRight) / 2, y = (m.actualBoundingBoxAscent - m.actualBoundingBoxDescent) / 2;
    const text = () => g.fillText('\u0BD0', x, y);
    g.shadowColor = 'rgba(255,150,20,.95)'; g.shadowBlur = 60; g.fillStyle = '#ffb21e'; text(); text();
    g.shadowBlur = 0;
    g.strokeStyle = '#8a2a06'; g.lineWidth = 20 / s; g.strokeText('\u0BD0', x, y);
    g.strokeStyle = '#ffb01c'; g.lineWidth = 9 / s; g.strokeText('\u0BD0', x, y);
    const gr = g.createLinearGradient(0, -h / 2, 0, h / 2);
    gr.addColorStop(0, '#fffbe0'); gr.addColorStop(0.55, '#ffe27a'); gr.addColorStop(1, '#ffc02e');
    g.fillStyle = gr; text();
  },
  ring(g) {
    g.fillStyle = radial(g, 246, [[0, 'rgba(255,170,40,0)'], [0.62, 'rgba(255,170,40,0)'], [0.86, 'rgba(255,165,30,.42)'], [0.915, 'rgba(255,190,50,1)'], [0.935, 'rgba(255,250,215,1)'], [0.955, 'rgba(255,176,30,1)'], [1, 'rgba(240,120,0,0)']]);
    g.fillRect(-250, -250, 500, 500);
  },
};

function makeAtlas() {
  const [c, g] = makeCanvas(ATLAS);
  for (const [name, [x, y, s]] of Object.entries(TILES)) {
    g.save();
    g.beginPath(); g.rect(x, y, s, s); g.clip();
    g.translate(x + s / 2, y + s / 2);
    PAINT[name](g);
    g.restore();
  }
  return toTexture(c);
}

// Halo body: soft disc plus the prabhavali, a fine ring of beads and flame tongues.
function makeHaloTexture() {
  const [c, g] = makeCanvas(1024);
  g.translate(512, 512);
  g.fillStyle = radial(g, 505, [[0, 'rgba(255,226,140,.66)'], [0.35, 'rgba(255,202,88,.52)'], [0.62, 'rgba(255,174,52,.34)'], [0.82, 'rgba(255,150,40,.12)'], [1, 'rgba(255,140,30,0)']]);
  g.fillRect(-512, -512, 1024, 1024);
  const R = 372;
  for (const [r, w, col] of [[R, 11, 'rgba(214,120,14,.8)'], [R, 6, 'rgba(255,214,100,.95)'], [R - 26, 3, 'rgba(236,150,30,.75)']]) {
    g.strokeStyle = col; g.lineWidth = w; g.beginPath(); g.arc(0, 0, r, 0, TAU); g.stroke();
  }
  const N = 40;
  for (let i = 0; i < N; i++) {
    g.save(); g.rotate(i * TAU / N); g.translate(0, -R - 8);
    const h = i % 2 ? 40 : 62, w = i % 2 ? 13 : 17;
    const gr = g.createLinearGradient(0, 0, 0, -h);
    gr.addColorStop(0, 'rgba(255,214,96,.95)'); gr.addColorStop(0.55, 'rgba(255,160,34,.8)'); gr.addColorStop(1, 'rgba(240,96,10,.25)');
    g.fillStyle = gr;
    g.beginPath(); g.moveTo(-w, 0); g.bezierCurveTo(-w * 1.2, -h * 0.5, w * 0.3, -h * 0.55, w * 0.25, -h);
    g.bezierCurveTo(w * 1.1, -h * 0.6, w * 1.3, -h * 0.3, w, 0); g.closePath(); g.fill();
    g.fillStyle = 'rgba(255,240,180,.95)'; g.beginPath(); g.arc(0, 21, 4.5, 0, TAU); g.fill();
    g.restore();
  }
  return toTexture(c);
}

function makeRaysTexture() {
  const [c, g] = makeCanvas(1024);
  g.translate(512, 512);
  const N = 24;
  for (let i = 0; i < N; i++) {
    const len = i % 2 ? 430 : 505, half = i % 2 ? 0.05 : 0.085;
    g.save(); g.rotate(i * TAU / N);
    // a few nested wedges give the beam soft sides without a blur pass
    for (let k = 1; k <= 8; k++) {
      const a = half * k / 8;
      g.fillStyle = radial(g, len, [[0, 'rgba(255,214,110,0)'], [0.3, 'rgba(255,206,96,.035)'], [0.72, 'rgba(255,184,64,.075)'], [1, 'rgba(255,165,40,0)']]);
      g.beginPath(); g.moveTo(0, 0); g.lineTo(-Math.sin(a) * len, -Math.cos(a) * len); g.lineTo(Math.sin(a) * len, -Math.cos(a) * len); g.closePath(); g.fill();
    }
    g.restore();
  }
  return toTexture(c);
}

// ---------------------------------------------------------------- materials
const BLEND = {
  transparent: true, depthWrite: false, toneMapped: false, side: THREE.DoubleSide,
  blending: THREE.CustomBlending, blendEquation: THREE.AddEquation,
  blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor,
  blendSrcAlpha: THREE.OneFactor, blendDstAlpha: THREE.OneMinusSrcAlphaFactor,
};

const PARTICLE_VERT = /* glsl */`
attribute vec3 iPos; attribute vec4 iRot; attribute vec4 iShape; attribute vec4 iCol; attribute vec4 iUv; attribute vec2 iFx;
varying vec2 vUv; varying vec4 vCol; varying float vGlow;
vec3 turn(vec4 q, vec3 v) { return v + 2.0 * cross(q.xyz, cross(q.xyz, v) + q.w * v); }
void main() {
  vec2 c = position.xy;
  vUv = iUv.xy + (c + 0.5) * iUv.zw; vCol = iCol; vGlow = iFx.x;
  if (iShape.w < 0.5) {                      // camera facing: iRot = angle, anchor
    vec2 p = vec2(c.x, c.y + iRot.y) * iShape.xy;
    float s = sin(iRot.x), k = cos(iRot.x);
    vec4 mv = modelViewMatrix * vec4(iPos, 1.0);
    mv.xy += vec2(k * p.x - s * p.y, s * p.x + k * p.y);
    gl_Position = projectionMatrix * mv;
  } else {                                   // free in 3D, slightly cupped
    float cup = iShape.z;
    vec3 p = turn(iRot, vec3(c * iShape.xy, cup * dot(c, c) * iShape.x * 2.0));
    vec3 n = turn(iRot, normalize(vec3(-4.0 * cup * c, 1.0)));
    float d = dot(n, normalize(vec3(0.35, 0.6, 0.72)));
    vCol.rgb *= mix(1.0, 0.68 + 0.42 * abs(d), iFx.y);
    gl_Position = projectionMatrix * modelViewMatrix * vec4(iPos + p, 1.0);
  }
}`;
const PARTICLE_FRAG = /* glsl */`
uniform sampler2D map; varying vec2 vUv; varying vec4 vCol; varying float vGlow;
void main() {
  vec4 t = texture2D(map, vUv) * vCol.a;
  if (t.a < 0.003) discard;
  gl_FragColor = vec4(min(t.rgb * vCol.rgb, vec3(t.a)), t.a * (1.0 - vGlow));
}`;
const HALO_VERT = /* glsl */`varying vec2 vUv; void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`;
const HALO_FRAG = /* glsl */`
uniform sampler2D map; uniform float opacity; uniform float glow; varying vec2 vUv;
void main() { vec4 t = texture2D(map, vUv) * opacity; gl_FragColor = vec4(t.rgb, t.a * (1.0 - glow)); }`;

// ---------------------------------------------------------------- module
const FLOAT = 0, FALL = 1, DRIFT = 2; // motion kinds

export function createVfx(scene) {
  const root = new THREE.Group();
  root.name = 'vfx';
  scene.add(root);

  // --- particle mesh
  const plane = new THREE.PlaneGeometry(1, 1, 4, 4);
  const geo = new THREE.InstancedBufferGeometry();
  geo.index = plane.index;
  geo.setAttribute('position', plane.attributes.position);
  const attr = (name, n) => {
    const a = new THREE.InstancedBufferAttribute(new Float32Array(POOL * n), n);
    a.setUsage(THREE.DynamicDrawUsage); geo.setAttribute(name, a); return a;
  };
  const buffers = [attr('iPos', 3), attr('iRot', 4), attr('iShape', 4), attr('iCol', 4), attr('iUv', 4), attr('iFx', 2)];
  const [aPos, aRot, aShape, aCol, aUv, aFx] = buffers.map(b => b.array);
  geo.instanceCount = 0;
  const mesh = new THREE.Mesh(geo, new THREE.ShaderMaterial({
    ...BLEND, uniforms: { map: { value: makeAtlas() } }, vertexShader: PARTICLE_VERT, fragmentShader: PARTICLE_FRAG,
  }));
  mesh.frustumCulled = false; mesh.renderOrder = 20; mesh.visible = false;
  root.add(mesh);

  // --- halo
  const halo = new THREE.Group();
  halo.position.set(0, 1.9, -0.6); halo.visible = false;
  root.add(halo);
  const haloLayer = (map, size, glow, z, order) => {
    const m = new THREE.Mesh(new THREE.PlaneGeometry(size, size), new THREE.ShaderMaterial({
      ...BLEND, uniforms: { map: { value: map }, opacity: { value: 0 }, glow: { value: glow } }, vertexShader: HALO_VERT, fragmentShader: HALO_FRAG,
    }));
    m.position.z = z; m.renderOrder = order; halo.add(m); return m;
  };
  const rays = haloLayer(makeRaysTexture(), 3.5, 0.06, -0.02, -11);
  const disc = haloLayer(makeHaloTexture(), 3.1, 0.04, 0, -10);
  let auraTarget = 0, aura = 0, clock = 0, follow = null;
  const spot = new THREE.Vector3();

  // --- pool
  const pool = Array.from({ length: POOL }, () => ({
    alive: false, kind: FLOAT, age: 0, life: 1, uv: UV.glow, x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, drag: 0,
    w0: 0, w1: 0, h0: 0, h1: 0, r: 1, g: 1, b: 1, a: 1, fadeIn: 0.1, fadeOut: 0.3, glow: 0, lit: 0, cup: 0, flat: 0,
    angle: 0, spin: 0, anchor: 0, twinkle: 0, phase: 0, sway: 0, freq: 1, ax: 0, ay: 1, az: 0, grounded: false,
    qx: 0, qy: 0, qz: 0, qw: 1,
  }));
  let cursor = 0;

  function spawn(uv, kind, x, y, z, life, delay) {
    const p = pool[cursor]; cursor = (cursor + 1) % POOL; // the oldest one is recycled when full
    p.alive = true; p.kind = kind; p.uv = uv; p.x = x; p.y = y; p.z = z; p.life = life; p.age = -delay;
    p.vx = p.vy = p.vz = p.drag = 0; p.r = p.g = p.b = p.a = 1; p.fadeIn = 0.1; p.fadeOut = 0.3;
    p.glow = p.lit = p.cup = p.flat = p.angle = p.spin = p.anchor = p.twinkle = p.sway = 0;
    p.phase = Math.random() * TAU; p.freq = 1; p.grounded = false;
    p.qx = p.qy = p.qz = 0; p.qw = 1;
    return p;
  }
  const size = (p, w0, w1 = w0, h0 = w0, h1 = w1) => { p.w0 = w0; p.w1 = w1; p.h0 = h0; p.h1 = h1; };
  const tint = (p, r, g, b, a = 1) => { p.r = r; p.g = g; p.b = b; p.a = a; };

  function star(x, y, z, s, life, delay) {
    const p = spawn(UV.star, FLOAT, x, y, z, life, delay);
    size(p, s); p.angle = rand(-0.2, 0.2); p.twinkle = 0.45; p.freq = rand(7, 12); p.fadeIn = 0.2; p.fadeOut = 0.45; p.glow = 0.12;
    return p;
  }

  const BURSTS = {
    petals(c) {
      const cx = clamp(c.x, -0.5, 0.5);
      for (let i = 0; i < 54; i++) {
        const k = i % 9;
        const uv = k < 4 ? UV.marigoldPetal : k < 6 ? UV.rosePetal : k < 8 ? UV.jasmine : UV.marigold;
        const p = spawn(uv, FALL, cx + rand(-1.4, 1.4), rand(2.75, 3.5), rand(-0.5, 0.95), rand(4.2, 5.2), i < 26 ? rand(0, 0.25) : rand(0.25, 1.5));
        const s = uv === UV.marigold ? rand(0.24, 0.3) : uv === UV.jasmine ? rand(0.2, 0.25) : rand(0.18, 0.25);
        size(p, s); p.cup = uv === UV.marigold ? 0.15 : rand(0.35, 0.8); p.lit = 1; p.flat = 1;
        p.vy = -rand(0.62, 1.0); p.sway = rand(0.06, 0.16); p.freq = rand(1.6, 2.8);
        const a = Math.random() * TAU, e = rand(-0.5, 0.5), ce = Math.sqrt(1 - e * e);
        p.ax = Math.cos(a) * ce; p.ay = e; p.az = Math.sin(a) * ce;
        p.angle = Math.random() * TAU; p.spin = rand(1.6, 3.6) * (Math.random() < 0.5 ? -1 : 1);
        p.fadeIn = 0.05; p.fadeOut = 0.14;
      }
    },
    sparkle(c) {
      for (let i = 0; i < 34; i++) {
        const a = i * 2.39996, r = Math.sqrt((i + 0.5) / 34);
        const p = star(c.x + Math.cos(a) * r * 0.45, c.y + Math.sin(a) * r * 0.45, c.z + rand(-0.15, 0.3), i % 5 === 0 ? rand(0.36, 0.48) : rand(0.16, 0.3), rand(1.1, 1.9), rand(0, 0.35));
        p.vx = Math.cos(a) * r * 1.5; p.vy = Math.sin(a) * r * 1.3 + 0.25; p.vz = rand(-0.1, 0.3); p.drag = 1.8;
      }
    },
    vel(c) {
      const { x, z } = c, y = Math.min(c.y, 3.2);
      const room = clamp(Math.min(X_MAX - Math.abs(x), Y_MAX - y), 0.65, 0.95);
      let p = spawn(UV.glow, FLOAT, x, y, z, 1.2, 0);
      size(p, 0.3, room * 1.9); tint(p, 1, 0.74, 0.24, 0.9); p.glow = 0.3; p.fadeIn = 0.06; p.fadeOut = 0.85;
      for (let i = 0; i < 2; i++) {          // shockwaves facing the viewer
        p = spawn(UV.ring, FLOAT, x, y, z + 0.02, 1.25, i * 0.22);
        size(p, 0.1, room * (i ? 1.45 : 2)); p.a = i ? 0.6 : 0.9; p.glow = 0.05; p.fadeIn = 0.04; p.fadeOut = 0.6;
      }
      for (let i = 0; i < 16; i++) {         // rays
        p = spawn(UV.ray, FLOAT, x, y, z, rand(0.95, 1.25), rand(0, 0.08));
        const l = room * (i % 2 ? 0.62 : 0.98);
        size(p, 0.2, i % 2 ? 0.4 : 0.6, 0.1, l); p.anchor = 0.5; p.angle = i * TAU / 16; p.spin = 0.12;
        tint(p, 1, 0.76, 0.28, 0.95); p.glow = 0.12; p.fadeIn = 0.06; p.fadeOut = 0.6;
      }
      // rising light: a shaft rooted just below the tip, stretching to the top of the view
      const foot = Math.min(y - 0.1, 2.75), top = Y_MAX - foot;
      p = spawn(UV.ray, FLOAT, x, foot, z + 0.03, 1.7, 0.05);
      size(p, 1.7, 1.1, 0.3, top); p.anchor = 0.5; tint(p, 1, 0.7, 0.2, 1); p.glow = 0.1; p.fadeIn = 0.05; p.fadeOut = 0.5;
      p = spawn(UV.ray, FLOAT, x, foot, z + 0.04, 1.6, 0.05);
      size(p, 0.7, 0.45, 0.3, top * 0.96); p.anchor = 0.5; tint(p, 1, 0.97, 0.8, 1); p.glow = 0.3; p.fadeIn = 0.05; p.fadeOut = 0.5;
      p = star(x, y, z + 0.06, 0.62, 1.1, 0); p.twinkle = 0.15; p.spin = 0.5; p.fadeIn = 0.05;
      for (let i = 0; i < 18; i++) {
        p = star(x + rand(-0.16, 0.16), y + rand(-0.15, 0.15), z + rand(0, 0.2), rand(0.1, 0.2), rand(0.9, 1.5), rand(0.05, 0.6));
        p.vx = rand(-0.35, 0.35); p.vy = rand(0.5, 1.5); p.drag = 1.1;
      }
    },
    feathers(c) {
      const cx = clamp(c.x, -0.5, 0.5);
      for (let i = 0; i < 13; i++) {
        const p = spawn(UV.feather, DRIFT, cx + (i / 12 - 0.5) * 2.6 + rand(-0.12, 0.12), clamp(c.y + rand(0.1, 1.3), 2.2, 3.35), rand(-0.3, 0.9), rand(5, 6.2), i < 8 ? rand(0, 0.25) : rand(0.3, 1.1));
        size(p, rand(0.46, 0.6)); p.cup = 0.5; p.lit = 0.7; p.flat = 1;
        p.vy = -rand(0.42, 0.58); p.sway = rand(0.12, 0.2); p.freq = rand(1.5, 2.1);
        p.angle = rand(0, TAU); p.spin = rand(-0.35, 0.35); p.fadeIn = 0.05; p.fadeOut = 0.14;
      }
    },
    om(c) {
      const x = clamp(c.x, -1.4, 1.4), y = clamp(c.y + 1.05, 0.8, 2.55), z = c.z + 0.45, // rises from just above the crown
        rise = 0.24;
      const lift = p => { p.vy = rise; p.fadeIn = 0.16; p.fadeOut = 0.36; return p; };
      let p = lift(spawn(UV.glow, FLOAT, x, y, z - 0.03, 2.9, 0));
      size(p, 0.8, 1.25); tint(p, 1, 0.66, 0.16, 0.7); p.glow = 0.25;
      p = lift(spawn(UV.ring, FLOAT, x, y, z - 0.02, 2.2, 0.1));
      size(p, 0.7, 1.3); p.a = 0.55; p.glow = 0.2;
      p = lift(spawn(UV.om, FLOAT, x, y, z, 3, 0));
      size(p, 0.75, 1.3);
      for (let i = 0; i < 14; i++) {
        const a = i * TAU / 14, r = rand(0.5, 0.72);
        p = star(x + Math.cos(a) * r, y + Math.sin(a) * r, z + 0.02, rand(0.09, 0.17), rand(1.2, 1.9), rand(0.1, 1.0));
        p.vy = rise + rand(0, 0.15);
      }
    },
  };

  // --- blessing: light sweeping out of the shoulders as the extra arms unfold
  // The burst only receives a position, so shoulders fired in the same frame are paired up to
  // learn which side each is on; a lone one is compared with where he stands.
  const shoulders = Array.from({ length: 4 }, () => new THREE.Vector3());
  let waiting = 0;
  BURSTS.arms = c => { if (waiting < shoulders.length) shoulders[waiting++].copy(c); };

  // [control x, y, end x, y, width, delay], measured outward and up from the shoulder
  const RIBBONS = [[0.5, -0.16, 0.86, 0.22, 0.13, 0], [0.62, 0.02, 0.72, 0.68, 0.15, 0.1], [0.42, 0.16, 0.36, 0.98, 0.12, 0.2]];
  const LINKS = 15;
  function sweep(c, side) {
    for (const [mx, my, ex, ey, width, delay] of RIBBONS) {
      for (let i = 0; i < LINKS; i++) {
        const t = (i + 0.5) / LINKS, a = 2 * t * (1 - t), b = t * t;
        const dx = 2 * (1 - 2 * t) * mx + 2 * t * ex, dy = 2 * (1 - 2 * t) * my + 2 * t * ey;
        // behind the arms, so the light frames them instead of covering them
        const p = spawn(UV.glow, FLOAT, c.x + side * (a * mx + b * ex), c.y + a * my + b * ey, c.z - 0.16, 0.62, delay + t * 0.38);
        const len = Math.hypot(dx, dy) / LINKS * 3.6, w = width * (1.15 - 0.75 * t);
        size(p, len, len, w * 1.1, w * 1.9); p.angle = Math.atan2(dy, dx * side);
        tint(p, 1, 0.6, 0.1, 0.8); p.glow = 0.06; p.fadeIn = 0.18; p.fadeOut = 0.6;
        p.vx = side * 0.08; p.vy = 0.1;
      }
    }
    for (let i = 0; i < 13; i++) {
      const a = rand(-0.15, 1.35), v = rand(0.9, 1.9);
      const p = star(c.x + side * 0.08, c.y + 0.02, c.z + rand(-0.1, 0.12), rand(0.14, 0.24), rand(0.6, 0.85), rand(0, 0.35));
      p.vx = side * Math.cos(a) * v; p.vy = Math.sin(a) * v; p.drag = 1.7;
    }
  }
  function flushArms() {
    const mid = waiting > 1 ? (shoulders[0].x + shoulders[1].x) / 2 : halo.position.x;
    for (let i = 0; i < waiting; i++) sweep(shoulders[i], shoulders[i].x < mid ? -1 : 1);
    waiting = 0;
  }

  BURSTS.item = c => {
    const z = c.z + 0.1;
    let p = spawn(UV.glow, FLOAT, c.x, c.y, z, 0.7, 0);
    size(p, 0.2, 0.7); tint(p, 1, 0.62, 0.1, 0.8); p.glow = 0.06; p.fadeIn = 0.2; p.fadeOut = 0.75;
    p = star(c.x, c.y, z + 0.02, 0.42, 0.6, 0); p.twinkle = 0.1; p.spin = 0.8;
    for (let i = 0; i < 4; i++) {
      const a = i * TAU / 4 + rand(0.3, 1.2);
      p = star(c.x, c.y, z + 0.03, rand(0.15, 0.22), rand(0.5, 0.62), rand(0, 0.08));
      p.vx = Math.cos(a) * 0.85; p.vy = Math.sin(a) * 0.85; p.drag = 2.6;
    }
  };

  function step(p, dt) {
    if (p.kind === FLOAT) {
      const k = Math.exp(-p.drag * dt);
      p.vx *= k; p.vy *= k; p.vz *= k;
      p.x += p.vx * dt; p.y += p.vy * dt; p.z += p.vz * dt; p.angle += p.spin * dt;
      return;
    }
    if (p.y <= 0.05) {
      if (!p.grounded) { p.grounded = true; p.y = 0.05; p.age = Math.max(p.age, p.life - 1.6); }
      // settle flat on the ground
      const k = 1 - Math.exp(-7 * dt), s = p.qw < 0 ? -1 : 1;
      p.qx += (-0.6533 * s - p.qx) * k; p.qy += (0.2706 * s - p.qy) * k; p.qz += (0.2706 * s - p.qz) * k; p.qw += (0.6533 * s - p.qw) * k;
      const l = 1 / Math.hypot(p.qx, p.qy, p.qz, p.qw);
      p.qx *= l; p.qy *= l; p.qz *= l; p.qw *= l;
      return;
    }
    p.phase += p.freq * dt; p.angle += p.spin * dt;
    const swing = Math.cos(p.phase);
    p.x += swing * p.sway * p.freq * dt;
    if (p.kind === FALL) {
      p.y += p.vy * (1 + 0.25 * Math.sin(p.phase * 2)) * dt;
      const s = Math.sin(p.angle / 2);
      p.qx = p.ax * s; p.qy = p.ay * s; p.qz = p.az * s; p.qw = Math.cos(p.angle / 2);
    } else {
      // falling-leaf glide: quickest mid-swing, rocking at the ends, always showing its face
      p.y += p.vy * (0.6 + 0.8 * swing * swing) * dt;
      const rz = (p.angle + Math.sin(p.phase) * 0.7) / 2, rx = (-0.45 + 0.35 * Math.sin(p.phase * 0.9 + 1)) / 2;
      const sz = Math.sin(rz), cz = Math.cos(rz), sx = Math.sin(rx), cx = Math.cos(rx);
      p.qx = sx * cz; p.qy = -sx * sz; p.qz = cx * sz; p.qw = cx * cz;
    }
  }

  function writeParticles(dt) {
    let n = 0;
    for (let i = 0; i < POOL; i++) {
      const p = pool[i];
      if (!p.alive) continue;
      p.age += dt;
      if (p.age >= p.life) { p.alive = false; continue; }
      if (p.age < 0) continue;
      step(p, dt);
      const t = p.age / p.life, e = easeOut(t);
      const inn = smooth(t / p.fadeIn), out = smooth((1 - t) / p.fadeOut);
      const pulse = p.twinkle ? 1 - p.twinkle * (0.5 + 0.5 * Math.sin(p.phase + p.age * p.freq)) : 1;
      const grow = p.flat || p.twinkle ? inn * pulse : 1;
      const w = (p.w0 + (p.w1 - p.w0) * e) * grow, h = (p.h0 + (p.h1 - p.h0) * e) * grow;
      const i2 = n * 2, i3 = n * 3, i4 = n * 4;
      const m = p.flat || p.twinkle ? w * 0.5 : 0;
      aPos[i3] = m ? clamp(p.x, m - X_MAX, X_MAX - m) : p.x;
      aPos[i3 + 1] = m ? clamp(p.y, Math.min(m, 0.05), Y_MAX - m) : p.y;
      aPos[i3 + 2] = p.z;
      if (p.flat) { aRot[i4] = p.qx; aRot[i4 + 1] = p.qy; aRot[i4 + 2] = p.qz; aRot[i4 + 3] = p.qw; }
      else { aRot[i4] = p.angle; aRot[i4 + 1] = p.anchor; aRot[i4 + 2] = 0; aRot[i4 + 3] = 1; }
      aShape[i4] = w; aShape[i4 + 1] = h; aShape[i4 + 2] = p.cup; aShape[i4 + 3] = p.flat;
      aCol[i4] = p.r; aCol[i4 + 1] = p.g; aCol[i4 + 2] = p.b; aCol[i4 + 3] = p.a * inn * out;
      aUv[i4] = p.uv[0]; aUv[i4 + 1] = p.uv[1]; aUv[i4 + 2] = p.uv[2]; aUv[i4 + 3] = p.uv[3];
      aFx[i2] = p.glow; aFx[i2 + 1] = p.lit;
      n++;
    }
    geo.instanceCount = n;
    mesh.visible = n > 0;
    if (n) for (let i = 0; i < buffers.length; i++) buffers[i].needsUpdate = true;
  }

  return {
    burst(kind, worldPos) { BURSTS[kind]?.(worldPos); },
    // `anchor` (optional Object3D, his head) keeps the halo centred on him wherever he stands.
    setAura(on, anchor) { auraTarget = on ? 1 : 0; if (anchor) follow = anchor; },
    update(dt, state) {
      dt = clamp(dt || 0, 0, 0.1);
      // on foot he is lower and stands left of centre; riding he is centred and higher
      const mount = clamp(state?.mount ?? 1, 0, 1);
      halo.position.set(-0.35 * (1 - mount), 1.35 + 0.55 * mount, -0.6);
      if (follow) { follow.getWorldPosition(spot); halo.position.x = clamp(spot.x, -0.7, 0.7); }
      if (waiting) flushArms();
      writeParticles(dt);
      aura += (auraTarget - aura) * (1 - Math.exp(-3 * dt));
      halo.visible = aura > 0.004;
      if (!halo.visible) return;
      clock += dt;
      const breathe = Math.sin(clock * 1.1);
      halo.scale.setScalar((0.78 + 0.22 * mount) * (0.9 + 0.1 * aura) * (1 + 0.012 * breathe));
      rays.rotation.z = clock * 0.07; disc.rotation.z = -clock * 0.025;
      rays.material.uniforms.opacity.value = aura * (0.5 + 0.08 * breathe);
      disc.material.uniforms.opacity.value = aura * 0.55;
    },
  };
}
