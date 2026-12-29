// The oonjal: a carved plank on flower-wrapped golden chains, hanging from the top edge of the window.
// createSwing(scene) -> { group, show(on), kick(), update(dt, state), sway, seat, shown }
// `seat` is the middle of the plank's top and moves with the swing. It turns about the window's top edge.
import * as THREE from 'three';
import { paint, sculpt, place, ball, rod, lathe, merge, canvasTexture, solid, brass, marigoldGeo, instanced, mesh, setInst } from './shows.js';

const { PI, sin, cos, min, max, abs, exp, ceil, hypot } = Math, TAU = PI * 2;
const TOP = 5.44, PLANK = 1.9, WIDE = 1.30, DEEP = 0.21, CHAIN = 1.14, FORK = 0.55, ABOVE = 0.9;
const C = h => new THREE.Color(h), GOLD = C('#f5b62c'), GOLD_D = C('#a8661a'), WOOD = C('#7a3a1c'), WOOD_L = C('#a65a2c'), RED = C('#c4202c');

export function createSwing(scene) {
  const group = new THREE.Group(), arm = new THREE.Group(); group.name = 'swing'; group.visible = false; scene.add(group); group.add(arm);
  group.position.y = TOP; // everything below hangs from here: arm space has y = 0 at the pivot
  const base = PLANK - TOP;

  /* the plank: a carved front with a scalloped lower edge */
  const lower = x => -0.150 - 0.035 * abs(sin(x / WIDE * PI * 4)) - 0.045 * exp(-((x / 0.22) ** 2));
  const shape = new THREE.Shape(); shape.moveTo(-WIDE, -0.012); shape.lineTo(-WIDE + 0.012, 0); shape.lineTo(WIDE - 0.012, 0); shape.lineTo(WIDE, -0.012);
  for (let i = 0; i <= 80; i++) { const x = WIDE - i / 80 * WIDE * 2; shape.lineTo(x, lower(x)); }
  const board = new THREE.ExtrudeGeometry(shape, { depth: DEEP * 2, bevelEnabled: false, curveSegments: 2 }).translate(0, base, -DEEP);
  const wood = mesh(paint(board, v => v.y > base - 0.02 ? WOOD_L : WOOD), solid({ roughness: 0.42 }));
  const carving = canvasTexture(512, 64, (g, w, h) => { // lotuses between two gold lines, cut into the wood
    g.fillStyle = '#8a4422'; g.fillRect(0, 0, w, h); for (let i = 0; i < 60; i++) { g.strokeStyle = `rgba(${i % 2 ? '60,24,10' : '200,120,60'},.18)`; g.beginPath(); g.moveTo(0, i * 1.1); g.bezierCurveTo(w * 0.3, i * 1.1 + 4 * sin(i), w * 0.6, i * 1.1 - 4 * cos(i), w, i * 1.1); g.stroke(); }
    for (const y of [7, 47]) { g.strokeStyle = '#f0b63a'; g.lineWidth = 2.5; g.beginPath(); g.moveTo(0, y); g.lineTo(w, y); g.stroke(); }
    const leaf = (r, l, c) => { g.save(); g.rotate(r); g.fillStyle = '#4a1d0c'; g.beginPath(); g.ellipse(0.8, -l / 2 + 1, 6.6, l / 2 + 1, 0, 0, TAU); g.fill(); g.fillStyle = c; g.beginPath(); g.ellipse(0, -l / 2, 5, l / 2, 0, 0, TAU); g.fill(); g.restore(); };
    for (let i = 0; i < 13; i++) { g.save(); g.translate((i + 0.5) * w / 13, 41); if (i % 2) { leaf(-0.5, 18, '#c0392b'); leaf(0.5, 18, '#c0392b'); leaf(0, 18, '#e2603a'); } else { for (const s of [-1, 1]) leaf(s * 1.1, 28, '#d9822b'); for (const s of [-1, 1]) leaf(s * 0.55, 28, '#f0a83a'); leaf(0, 28, '#ffd772'); } g.restore(); }
  });
  const front = mesh(new THREE.PlaneGeometry(WIDE * 2 - 0.16, 0.150).translate(0, base - 0.078, DEEP + 0.002), new THREE.MeshStandardMaterial({ map: carving, roughness: 0.45 }));

  /* brass: corners, studs, chain rings, end knobs */
  const metal = [];
  for (const s of [-1, 1]) {
    metal.push(place(paint(new THREE.BoxGeometry(0.13, 0.20, DEEP * 2 + 0.03), GOLD), s * (WIDE - 0.045), base - 0.088, 0), place(ball(0.055, GOLD), s * (WIDE + 0.055), base - 0.085, 0));
    for (const y of [-0.04, -0.13]) metal.push(place(ball(0.020, GOLD_D, 8, 6), s * (WIDE - 0.045), base + y, DEEP + 0.018));
    for (const z of [-1, 1]) metal.push(place(ball(0.036, GOLD, 10, 8), s * CHAIN, base + 0.012, z * (DEEP - 0.05)));
    metal.push(place(paint(new THREE.TorusGeometry(0.055, 0.017, 8, 18), GOLD), s * CHAIN, base + FORK, 0));
  }
  const fittings = mesh(merge(metal), brass());

  /* chains: single from the top to a ring, then forked to the front and back of the plank */
  const link = paint(sculpt(new THREE.TorusGeometry(0.030, 0.0105, 6, 12), v => { v.y *= 1.55; }), GOLD), GAP = 0.074, up = -base + ABOVE - FORK, n1 = ceil(up / GAP), n2 = ceil(hypot(FORK, DEEP - 0.05) / GAP);
  const links = instanced(link, brass(), (n1 + n2 * 2) * 2); let q = 0, j = 0;
  for (const s of [-1, 1]) {
    for (let i = 0; i < n1; i++) setInst(links, q++, s * CHAIN, base + FORK + 0.05 + i * GAP, 0, 0, i % 2 ? PI / 2 : 0, 0, 1);
    for (const z of [-1, 1]) for (let i = 0; i < n2; i++) { const u = (i + 0.5) / n2; setInst(links, q++, s * CHAIN, base + FORK * u, z * (DEEP - 0.05) * (1 - u), z * -0.28, i % 2 ? PI / 2 : 0, 0, 1); }
  }
  /* garlands: marigold and jasmine wound round the chains, and a string of both under the plank */
  const wound = 46, buds = 74, drape = 25, long = up - 0.05, flowers = instanced(marigoldGeo(0.058), solid({ roughness: 0.8 }), wound * 2 + drape + 8);
  const jasmine = instanced(paint(sculpt(new THREE.SphereGeometry(0.027, 8, 6), v => { v.y *= 1.5; }), v => v.y < -0.02 ? C('#a9cf7a') : C('#fffaf0')), solid({ roughness: 0.6, emissive: 0x3a3626, emissiveIntensity: 0.5 }), buds * 2 + drape - 1); q = 0;
  for (const s of [-1, 1]) {
    for (let i = 0; i < wound; i++) { const u = i / (wound - 1), a = u * 34 * s; setInst(flowers, q++, s * CHAIN + cos(a) * 0.052, base + FORK + 0.12 + u * long, sin(a) * 0.052, 0, a, 0.3, 0.92 + 0.14 * sin(i * 2.1)); }
    for (let i = 0; i < buds; i++) { const u = i / (buds - 1), a = u * 34 * s + PI; setInst(jasmine, j++, s * CHAIN + cos(a) * 0.056, base + FORK + 0.10 + u * long, sin(a) * 0.056, 0, a, 0.7 * s, 1); }
    for (let i = 0; i < 4; i++) setInst(flowers, q++, s * CHAIN, base + FORK - 0.03 - i * 0.085, 0.045 + 0.02 * i, 0, i * 2, 0, 1.15 - i * 0.12); // a tassel below the ring
  }
  const span = WIDE - 0.08, sag = x => base - 0.19 - 0.115 * abs(sin(x / span * PI * 1.5 + PI / 2)) ** 0.8;
  for (let i = 0; i < drape; i++) { const x = (i / (drape - 1) * 2 - 1) * span; setInst(flowers, q++, x, sag(x), DEEP - 0.02, 0, 0, i * 1.3, 0.72); if (i) { const y = x - span / (drape - 1); setInst(jasmine, j++, y, sag(y), DEEP + 0.01, 0, 0, 1.3, 0.9); } }

  /* bells, hung from the plank and the rings; they lag behind the swing */
  const bells = instanced(merge([lathe([[0.001, 0], [0.016, -0.004], [0.024, -0.036], [0.036, -0.062], [0.050, -0.080], [0.043, -0.077], [0.001, -0.036]], GOLD, 14), place(rod(0.004, 0.004, 0.05, GOLD_D, 5), 0, 0.02, 0), place(ball(0.016, RED, 8, 6), 0, -0.082, 0)]), brass(), 6);
  const HANG = [[-WIDE + 0.045, base - 0.21, DEEP], [-span / 3, base - 0.22, DEEP], [span / 3, base - 0.22, DEEP], [WIDE - 0.045, base - 0.21, DEEP], [-CHAIN, base + FORK - 0.36, 0.13], [CHAIN, base + FORK - 0.36, 0.13]];
  arm.add(wood, front, fittings, links, flowers, jasmine, bells);
  const seat = new THREE.Object3D(); seat.position.set(0, base, 0); arm.add(seat);

  let on = false, u = 0, phase = 0, extra = 0, angle = 0, lag = 0, lagV = 0, landed = false;
  return {
    group, seat,
    get sway() { return angle; },     // radians, the same value as the swing's rotation.z
    get shown() { return on; },
    show(v) { v = !!v; if (v === on) return; on = v; landed = false; if (v && u === 0) phase = extra = 0; },
    kick() { extra = min(extra + 0.05, 0.07); },   // call when he lands on it
    update(dt) {
      if (!on && u === 0) return; dt = min(max(dt, 0), 0.05);
      u = on ? min(1, u + dt / 0.6) : max(0, u - dt / 0.45);
      // down: falls, dips a little below its place and settles; up: gathers speed
      const w = 1 - u; group.visible = u > 0;
      arm.position.y = on ? w * w * w * 4.6 - 0.10 * sin(PI * u) * u * u * 2 : (1 - u * u * (3 - 2 * u)) * 4.6;
      if (on && u === 1 && !landed) { landed = true; extra = max(extra, 0.025); }
      phase = (phase + dt * TAU / 3) % TAU; extra *= exp(-dt * 0.55); const before = angle, wide = u * (0.050 + extra);
      angle = wide * sin(phase); arm.rotation.set(0.35 * wide * sin(phase + 1.2), 0, angle);
      const speed = dt > 0 ? (angle - before) / dt : 0; lagV += ((-angle * 1.2 - speed * 1.4 - lag) * 70 - lagV * 4) * dt; lag += lagV * dt;
      for (let i = 0; i < 6; i++) setInst(bells, i, HANG[i][0], HANG[i][1], HANG[i][2], 0, 0, lag * (1 + 0.15 * sin(i * 2.4)), 1.15);
      bells.instanceMatrix.needsUpdate = true;
    },
  };
}
