// Child Murugan: the sculpted, rigged figure (murugan-model.js) brought to life with procedural animation.
// On foot: origin = ground between the feet. Riding: origin = seat point. Facing +Z, his right side is -X.
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { clone } from 'three/addons/utils/SkeletonUtils.js';
import packed, { info } from './murugan-model.js';

const bytes = Uint8Array.from(atob(packed), c => c.charCodeAt(0));
const source = (await new GLTFLoader().parseAsync(bytes.buffer, '')).scene;

source.traverse(o => { // keep the painted tilak and ash lines clear of the forehead's shine
  if (o.isMesh && /^skin/.test(o.material.name)) { o.material.specularIntensity = 0.45; if (o.material.clearcoat) o.material.clearcoat = 0.05; }
});

const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
const { clamp, lerp, smoothstep } = THREE.MathUtils;
const TAU = Math.PI * 2;

// joints in the build pose (ground = 0)
const ELB = V(0.40, 0.80, 0), WRI = V(0.53, 0.68, 0.05), HIP = V(0.11, 0.52, 0), KNE = V(0.13, 0.30, 0), ANK = V(0.12, 0.10, 0);
const HIPS = V(0, 0.54, 0), CHEST = V(0, 0.80, 0), HEAD = V(0, 1.10, -0.02);
const side = (v, s) => V(v.x * s, v.y, v.z);
const GRIP0 = V(...info.grip), VEL0 = V(...info.velAxis);

function glowTexture() {
  const c = document.createElement('canvas'); c.width = c.height = 128; const g = c.getContext('2d');
  const r = g.createRadialGradient(64, 64, 0, 64, 64, 64);
  r.addColorStop(0, 'rgba(255,250,225,1)'); r.addColorStop(0.18, 'rgba(255,220,130,0.65)'); r.addColorStop(0.5, 'rgba(255,170,50,0.18)'); r.addColorStop(1, 'rgba(255,140,20,0)');
  g.fillStyle = r; g.fillRect(0, 0, 128, 128);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
}

export function createMurugan() {
  const group = new THREE.Group(); group.name = 'murugan';
  const figure = clone(source); group.add(figure);
  const B = {}, faces = [], noRay = () => {}; let vel = null;
  figure.traverse(o => {
    if (o.isBone) B[o.name] = o;
    if (o.name === 'vel') vel = o;
    if (o.isMesh) { o.frustumCulled = false; o.raycast = noRay; if (o.morphTargetDictionary) faces.push(o); }
  });
  group.add(vel);
  const items = {}, limbsOf = {}; for (const k in info.holders) { const o = figure.getObjectByName(k); if (o) { items[k] = o; B[info.holders[k]].add(o); } }
  for (const k of ['arm_mid_L', 'arm_mid_R', 'arm_back_L', 'arm_back_R', 'flag_item']) limbsOf[k] = figure.getObjectByName(k); // skinned pieces that hide away

  const anchor = (b, x, y, z) => { const o = new THREE.Object3D(); o.position.set(x, y, z); b.add(o); return o; };
  const palmOff = V(...info.palm).sub(WRI), gripOff = GRIP0.clone().sub(side(WRI, -1));
  const velTip = anchor(vel, 0, info.velLength, 0), head = anchor(B.head, 0, 0.24, 0.02), mouth = anchor(B.head, 0, 0.05, 0.365);
  const handR = anchor(B.handR, gripOff.x, gripOff.y, gripOff.z), handL = anchor(B.handL, palmOff.x, palmOff.y, palmOff.z);
  const itemAnchors = { vel: velTip, flag: anchor(B.flag, 0, 0, 0) }; for (const k of ['mace', 'ankusha', 'bow', 'shield']) itemAnchors[k] = items[k] || anchor(B[info.holders[k]], 0, 0, 0);
  const shoulders = [1, -1].map(s => anchor(B.chest, s * 0.20, 0.16, -0.07));
  const glow = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTexture(), blending: THREE.AdditiveBlending, transparent: true, depthWrite: false, opacity: 0 }));
  glow.position.set(0, info.velLength - 0.18, 0.05); glow.visible = false; glow.raycast = noRay; vel.add(glow);

  // Cheap invisible shapes so pointer tests stay fast (the detailed meshes ignore rays).
  const hitMat = new THREE.MeshBasicMaterial(), cyl = (a, b, h) => new THREE.CylinderGeometry(a, b, h, 10);
  const hit = (b, g, x, y, z) => { const m = new THREE.Mesh(g, hitMat); m.visible = false; m.position.set(x, y, z); m.name = 'murugan-hit'; b.add(m); };
  hit(B.head, new THREE.SphereGeometry(0.40, 12, 10), 0, 0.24, 0.02); hit(B.head, cyl(0.20, 0.38, 0.34), 0, 0.55, 0); hit(B.head, cyl(0.02, 0.12, 0.2), 0, 0.82, 0);
  hit(B.chest, cyl(0.20, 0.24, 0.40), 0, 0, 0); hit(B.hips, cyl(0.24, 0.24, 0.24), 0, 0.02, 0);
  hit(vel, cyl(0.03, 0.03, 1.4), 0, 0.7, 0); hit(vel, new THREE.SphereGeometry(0.14, 8, 8), 0, info.velLength - 0.18, 0);
  for (const [n, s] of [['L', 1], ['R', -1]]) {
    hit(B['upperArm' + n], new THREE.SphereGeometry(0.10, 8, 6), s * 0.085, -0.08, 0); hit(B['lowerArm' + n], new THREE.SphereGeometry(0.09, 8, 6), s * 0.07, -0.06, 0.02); hit(B['hand' + n], new THREE.SphereGeometry(0.09, 8, 6), s * 0.05, -0.05, 0.02);
    hit(B['upperLeg' + n], cyl(0.13, 0.13, 0.24), 0, -0.10, 0); hit(B['lowerLeg' + n], cyl(0.12, 0.08, 0.22), 0, -0.10, 0); hit(B['foot' + n], new THREE.SphereGeometry(0.10, 8, 6), 0, -0.04, 0.05);
  }

  /* ---------- pose springs ---------- */

  // Every pose value lives in one array, moved by critically damped springs: nothing can snap.
  const I = {}; let NP = 0;
  for (const k of ['pitch', 'yaw', 'roll', 'hPitch', 'hYaw', 'hRoll', 'blink', 'joy', 'open', 'gx', 'gy', 'glow', 'lift', 'trail', 'walk', 'fly', 'dance', 'sleep', 'wave', 'chew', 'pump', 'blessing', 'sit', 'dip', 'tuck', 'air', 'raise', 'palmL', 'palmR', 'anjali', 'perk', 'aside', 'clap', 'ring', 'perch', 'stamp']) I[k] = NP++;
  I.L = NP; NP += 12; I.R = NP; NP += 12;
  const cur = new Float64Array(NP), velo = new Float64Array(NP), tar = new Float64Array(NP), rate = new Float64Array(NP).fill(7);
  for (let i = I.L; i < NP; i++) rate[i] = 9;
  for (const [k, r] of Object.entries({ gx: 14, gy: 14, hYaw: 6, hPitch: 6, blink: 11, joy: 9, open: 12, sit: 5, dip: 20, tuck: 20, air: 20, raise: 14, palmL: 11, palmR: 11, anjali: 6, perk: 8, walk: 6, fly: 5, dance: 5, sleep: 4, glow: 5 })) rate[I[k]] = r;

  // hand poses in build-pose space: centre of the hand, finger direction, palm direction, elbow pole
  const F0L = V(...info.fingerL), N0L = V(...info.palmN), AR = side(WRI.clone().sub(ELB).normalize(), -1), F0R = AR.clone().addScaledVector(VEL0, -VEL0.dot(AR)).normalize(), N0R = V().crossVectors(VEL0, F0R);
  const H = (p, f, n, e) => Float64Array.from([p[0], p[1], p[2], ...V(...f).normalize().toArray(), ...V(...n).normalize().toArray(), ...e]);
  // the same for the open right hand, turned into a pose of its grip
  const openR = (p, f, n, e) => {
    const mat = (f, n) => { const y = f.clone().negate(), z = n.clone().addScaledVector(f, -n.dot(f)).normalize(); return new THREE.Matrix4().makeBasis(V().crossVectors(y, z), y, z); };
    const [c, f0, n0] = info.open_R.map(a => V(...a)), R = mat(V(...f).normalize(), V(...n)).multiply(mat(f0, n0).transpose()), at = V(...p).add(GRIP0.clone().sub(c).applyMatrix4(R));
    return H(at.toArray(), F0R.clone().applyMatrix4(R).toArray(), N0R.clone().applyMatrix4(R).toArray(), e);
  };
  const tilted = (p, along, f, e) => { const v = V(...along).normalize(), F = V(...f).addScaledVector(v, -v.dot(V(...f))).normalize(); return H(p, F.toArray(), V().crossVectors(v, F).toArray(), e); };
  const f0L = F0L.toArray(), n0L = N0L.toArray(), LH = info.palm, held = (x, y, z, e) => H([x, y, z], f0L, n0L, e);
  const P = {
    rest: H([0.415, 0.555, 0.095], [0.26, -0.94, 0.22], [-0.92, -0.24, 0.30], [0.4, 0, -1]), swing: H([0.415, 0.560, 0.050], [0.26, -0.95, 0.14], [-0.94, -0.24, 0.22], [0.4, 0, -1]),
    shield: held(LH[0] - 0.01, LH[1] + 0.02, LH[2] + 0.05, [0.4, -0.1, -1]),
    bless: H([0.385, 0.865, 0.360], [0.14, 1, 0.05], [-0.10, -0.05, 1], [0.7, -0.9, -0.2]),
    ride: H([0.500, 0.780, 0.240], [0.75, 0.10, 0.60], [-0.35, -0.5, 0.8], [0.5, -0.8, -0.5]),
    waveL: H([0.590, 1.060, 0.160], [0.30, 1, 0.05], [-0.14, 0, 1], [0.7, -0.8, -0.2]),
    knee: H([0.370, 0.560, 0.300], [0.30, 0.10, 1], [-0.1, 1, -0.1], [0.9, -0.2, -0.5]),
    flyL: H([0.600, 0.900, 0.150], [0.85, 0.45, 0.20], [-0.30, -0.2, 1], [0.4, -0.9, -0.4]),
    danceA: H([0.600, 1.040, 0.140], [0.55, 0.85, 0.1], [-0.25, 0, 1], [0.7, -0.7, -0.2]),
    danceB: H([0.500, 0.820, 0.260], [0.85, 0.35, 0.40], [-0.40, -0.1, 1], [0.6, -0.8, -0.2]),
    catchUp: H([0.560, 1.030, 0.250], [0.35, 0.45, 0.80], [-0.12, 0.88, -0.40], [0.7, -0.8, -0.1]),
    keep: H([0.400, 0.760, 0.360], [0.05, 0.10, 1], [-0.15, 1, -0.1], [0.8, -0.8, -0.2]),
    eat: H([0.120, 1.060, 0.430], [-0.55, 0.80, 0.0], [-0.10, 0.10, -1], [0.9, -0.7, 0.2]),
    cheer: H([0.580, 1.130, 0.080], [0.40, 1, 0.04], [-0.1, 0, 1], [0.8, -0.5, -0.1]),
    jumpL: H([0.620, 0.930, 0.080], [0.90, 0.40, 0.10], [-0.35, 0.1, 1], [0.5, -0.9, -0.3]),
    anjaliL: H([0.004, 0.880, 0.270], [0.07, 1, 0.12], [-1, 0, 0], [0.9, -0.8, 0.1]),
    poleL: H([0.470, 1.035, -0.010], [0.10, 1, -0.10], [0, 0.10, 1], [0.6, -0.9, -0.3]),
    sparkL: H([0.620, 1.030, 0.260], [0.55, 0.55, 0.62], [-0.70, 0.70, 0.0], [0.6, -0.9, -0.2]),
    sparkUp: H([0.560, 1.190, 0.160], [0.42, 0.86, 0.28], [-0.80, 0.50, 0.1], [0.8, -0.5, -0.1]),
    stringL: H([0.540, 0.980, 0.300], [0.45, 0.65, 0.60], [-0.75, 0.60, 0.0], [0.7, -0.9, -0.2]),
    stringUp: H([0.500, 1.240, 0.200], [0.30, 0.95, 0.10], [-0.90, 0.30, 0.2], [0.8, -0.6, -0.1]),
    // right hand
    poleR: H([-0.470, 1.035, -0.010], [-0.10, 1, -0.10], [0, 0.10, 1], [-0.6, -0.9, -0.3]),
    tapR: tilted([-0.560, 0.800, 0.330], [-0.97, 0.08, -0.12], [0.05, 0.30, 0.95], [-0.7, -0.9, -0.1]), // the vel leans over to his right
    cast: openR([-0.420, 1.130, 0.330], [0.35, 0.80, 0.45], [0.20, -0.45, 0.85], [-0.8, -0.7, 0]),
    reachR: openR([-0.560, 1.060, 0.260], [-0.45, 0.85, 0.25], [0.30, 0.0, 0.95], [-0.7, -0.8, 0]),
    anjaliR: openR([-0.004, 0.880, 0.270], [-0.07, 1, 0.12], [1, 0, 0], [-0.9, -0.8, 0.1]),
    hold: H([GRIP0.x - 0.010, GRIP0.y, GRIP0.z + 0.02], [F0R.x, 0, F0R.z], [F0R.z, 0, -F0R.x], [-0.4, 0, -1]), // the staff stands plumb
    holdOpen: H([GRIP0.x - 0.035, GRIP0.y, GRIP0.z + 0.04], F0R.toArray(), N0R.toArray(), [-0.4, 0, -1]), // leaning out a little, clear of the mace
    holdUp: H([-0.560, 0.840, 0.280], [-0.74, -0.06, 0.66], [0.66, 0, 0.74], [-0.7, -0.8, -0.1]),
    holdRide: H([-0.585, 0.710, 0.190], [-0.84, -0.08, 0.52], [0.52, 0, 0.84], [-0.5, -0.4, -0.8]),
    toss: H([-0.560, 0.860, 0.300], [-0.45, 0.80, 0.30], [0.30, -0.1, 0.95], [-0.7, -0.8, 0]),
  };
  const hand = (s, pose) => tar.set(P[pose], I[s]);

  // Held poses for the shows: set by name, kept until setPose(null), blended by the same springs.
  // While one is held, setTurn() turns him on the spot and setVel() lets the vel fly on its own.
  const aside = a => { tar[I.anjali] = tar[I.raise] = 1; tar[I.aside] = a; }; // the vel waits beside him, both hands free
  const pole = () => { hand('L', 'poleL'); hand('R', 'poleR'); tar[I.palmL] = tar[I.palmR] = 0; aside(1.45); };
  const POSES = {
    receive() { pole(); tar[I.joy] = 0.8; tar[I.hPitch] -= 0.06; },
    kavadi() { pole(); tar[I.dance] = tar[I.stamp] = 1; tar[I.dip] = 0.42 + 0.42 * Math.cos(beat * 2 + 0.6); tar[I.joy] = 1; tar[I.open] = 0.35; tar[I.hYaw] *= 0.4; tar[I.hPitch] *= 0.4; },
    pray() { hand('L', 'anjaliL'); hand('R', 'anjaliR'); tar[I.palmL] = tar[I.palmR] = 1; aside(0.25); tar[I.hPitch] = 0.07; tar[I.hYaw] = tar[I.yaw] = 0; tar[I.blink] = 0.92; tar[I.joy] = 0.45; tar[I.gx] = 0; tar[I.gy] = -0.1; tar[I.glow] = 0.45; },
    sparkler() { hand('L', 'sparkL'); tar[I.palmL] = 0; tar[I.ring] = 1; tar[I.joy] = 0.9; tar[I.open] = 0.25; },
    marvel() { hand('L', 'sparkUp'); hand('R', 'holdUp'); tar[I.palmL] = 0; tar[I.raise] = 1; tar[I.ring] = 0.6; tar[I.joy] = 1; tar[I.open] = 0.75; tar[I.perk] = 1; tar[I.lift] = 0.6; tar[I.hPitch] -= 0.05; },
    string() { hand('L', 'stringL'); tar[I.palmL] = 0; tar[I.joy] = 0.85; tar[I.open] = 0.15; tar[I.hPitch] -= 0.04; },
    tug() { hand('L', 'stringUp'); tar[I.palmL] = 0; tar[I.lift] = 3.2 + Math.sin(clock * 13); tar[I.joy] = 1; tar[I.open] = 0.9; tar[I.roll] = -0.17; tar[I.hPitch] -= 0.08; tar[I.perk] = 0.7; },
    peek() { hand('L', 'keep'); tar[I.palmL] = 1; tar[I.pitch] = 0.13; tar[I.yaw] += 0.16; tar[I.hYaw] += 0.10; tar[I.joy] = 0.7; tar[I.open] = 0.2; },
    clap() { hand('L', 'anjaliL'); hand('R', 'anjaliR'); tar[I.palmL] = tar[I.palmR] = 1; aside(0.25); tar[I.clap] = 1; tar[I.joy] = 1; tar[I.open] = 0.7; tar[I.perk] = 0.6; },
    aim() { hand('R', 'holdUp'); tar[I.raise] = 1; tar[I.glow] = 1; tar[I.joy] = 0.35; tar[I.perk] = 0.6; tar[I.pitch] = -0.05; tar[I.hPitch] -= 0.03; },
    cast() { hand('R', 'cast'); hand('L', 'flyL'); tar[I.palmR] = tar[I.palmL] = 1; tar[I.raise] = 1; tar[I.glow] = 1; tar[I.joy] = 0.5; tar[I.pitch] = 0.09; tar[I.yaw] += 0.20; tar[I.open] = 0.2; },
    watch() { hand('R', 'reachR'); tar[I.palmR] = 1; tar[I.raise] = 1; tar[I.joy] = 0.8; tar[I.open] = 0.2; },
    welcome() { hand('R', 'reachR'); hand('L', 'catchUp'); tar[I.palmR] = tar[I.palmL] = 1; tar[I.raise] = 1; tar[I.glow] = 0.8; tar[I.joy] = 0.9; tar[I.open] = 0.2; },
    keepsake() { hand('L', 'sparkL'); tar[I.palmL] = 0; tar[I.joy] = 1; tar[I.open] = 0.35; tar[I.hRoll] = -0.07; tar[I.hYaw] += 0.08; tar[I.lift] = 0.4; tar[I.glow] = 0.4; },
    hope() { hand('L', 'keep'); tar[I.palmL] = 1; tar[I.joy] = 0.75; tar[I.open] = 0.12; tar[I.hPitch] -= 0.03; tar[I.lift] = 0.3; },
    beat() { hand('L', 'danceA'); tar[I.palmL] = 1; tar[I.joy] = 1; tar[I.open] = 0.5; tar[I.hPitch] -= 0.05; tar[I.lift] = 1.6; tar[I.hRoll] = 0.05; },
    eager() { hand('L', 'cheer'); hand('R', 'holdUp'); tar[I.palmL] = 1; tar[I.raise] = 1; tar[I.joy] = 1; tar[I.open] = 0.8; tar[I.perk] = 1; tar[I.lift] = 2.6; tar[I.glow] = 0.6; tar[I.hPitch] -= 0.05; },
    delight() { hand('L', 'cheer'); hand('R', 'holdUp'); tar[I.palmL] = 1; tar[I.raise] = 1; tar[I.joy] = 1; tar[I.open] = 0.6; tar[I.perk] = 0.8; tar[I.lift] = 0.8 + 0.6 * Math.sin(clock * 7); tar[I.hPitch] -= 0.03; },
    tap() { hand('R', 'tapR'); hand('L', 'keep'); tar[I.palmL] = 1; tar[I.raise] = 1; tar[I.glow] = 1; tar[I.joy] = 0.85; tar[I.open] = 0.2; tar[I.yaw] -= 0.12; tar[I.pitch] = 0.05; },
    grace() { hand('L', 'bless'); tar[I.palmL] = 1; tar[I.blessing] = 0.6; tar[I.joy] = 0.85; tar[I.glow] = 0.45; tar[I.pitch] = 0.02; tar[I.open] = 0.1; },
    // sitting on the edge of the swing, legs hanging; the group stands at the top of the plank
    swing() { tar[I.perch] = 1; hand('L', 'knee'); tar[I.palmL] = 1; tar[I.joy] = 0.75; tar[I.open] = 0.1; tar[I.hRoll] = 0.10 * Math.sin(clock * TAU / 6); tar[I.pitch] = -0.02; },
  };
  let pose = null, turn = 0, turnTo = 0, slide = 0, slideTo = 0, turnV = 0, velW = 0; const velAt = V(), velTurn = new THREE.Quaternion();
  function setPose(name) {
    pose = name && Object.hasOwn(POSES, name) ? name : null;
    if (pose === 'kavadi' && Math.abs(cur[I.dance]) < 0.05) beat = 0; // his steps start on the drum
    if (!pose) slideTo = 0; if (!pose) turnTo = Math.round(turn / TAU) * TAU; // finish the turn the short way round
  }
  const setTurn = (a, x = 0) => { if (pose) { turnTo = a; slideTo = x; } }; // and a step to the side
  // world position of the foot of the vel, its rotation, and how much it is on its own (0..1)
  const setVel = (at, q, w) => { if (!pose) return; velW = clamp(w, 0, 1); group.worldToLocal(velAt.copy(at)); velTurn.copy(q); };

  const DUR = { bless: 7.0, vel: 2.4, wave: 2.4, catch: 1.2, eat: 2.0, spin: 2.5, cheer: 1.5, jump: 0.8 };
  let action = null, actT = 0, meditate = false, keepT = 0, spinT = -1, clock = 0, phase = 0, beat = 0, nextBlink = 2.2, blinkT = -1, prevYaw = 0;
  // damped pendulums that trail behind the body: [angle, speed]
  const swing = {}; for (const k of ['earX', 'earZ', 'neX', 'neZ', 'saX', 'saZ', 'seX', 'faX', 'faZ', 'feX', 'flY', 'flZ']) swing[k] = [0, 0];
  for (const k of ['armX', 'armY', 'armZ']) swing[k] = [0, 0];
  const lag = (s, to, k, c, dt) => { s[1] += ((to - s[0]) * k - s[1] * c) * dt; s[0] += s[1] * dt; return s[0]; };
  const here = V(), last = V(), move = V(); let seen = false;

  function play(name) {
    if (!(name in DUR)) return;
    if (name === 'bless' && action === 'bless') { if (actT > 2.8) { actT = 2.85; blessN = 3; } return; } // hold a little longer
    if (action === 'bless') cancel('bless');
    if (name === 'bless') { blessN = 0; quick = false; if (endIn >= 0) { endIn = -1; emit('end'); } }
    action = name; actT = 0; keepT = 0;
    if (name === 'spin' && spinT < 0) spinT = 0;
  }
  // the blessing: four more arms unfold with their items, hold, and fold away again
  const api = { onEvent: null }, emit = e => { if (api.onEvent) api.onEvent(e); };
  const AT = [['unfold', 0.4], ['items', 1.2], ['palm', 2.8], ['fold', 5.8]];
  let blessN = 0, quick = false, endIn = -1; // events already sent, hurried fold, seconds until a cancelled blessing ends
  const ext = { M: [0, 0], B: [0, 0] }, bloom = {}; for (const k of ['mace', 'ankusha', 'bow', 'flag', 'shield']) bloom[k] = [0, 0];
  const wobble = (q, to, w, z, dt) => { const e = Math.min(dt, 0.034) / 2; for (let i = 0; i < 2; i++) { q[1] += ((to - q[0]) * w * w - 2 * z * w * q[1]) * e; q[0] += q[1] * e; } if (q[0] < 0) { q[0] = 0; q[1] = Math.max(0, q[1]); } };
  function cancel(name) {
    if (name && name !== action) return; if (action === 'bless') { quick = true; endIn = 0.5; } action = null;
  }
  const setMeditate = on => { meditate = !!on; };

  /* ---------- solvers ---------- */

  const Q = () => new THREE.Quaternion(), t1 = V(), t2 = V(), t3 = V(), D = V(), E = V(), W = V(), po = V(), ax = V(), yD = V(), A = V(), m4 = new THREE.Matrix4(), eu = new THREE.Euler();
  const qU = Q(), qF = Q(), qH = Q(), qC = Q(), qT = Q(), qV = Q(), qHi = Q(), qHiI = Q(), qFt = Q(), qR = Q(), spinQ = Q(), Zr = V(0, 0, 1), Y = V(0, 1, 0), grip = V(), free = V();
  const basis = (o, x, y) => { t1.crossVectors(x, y).normalize(); t2.crossVectors(y, t1).normalize(); m4.makeBasis(t2, y, t1); return o.setFromRotationMatrix(m4); };
  const frame = (o, f, n) => { t3.copy(f).negate(); t1.copy(n).addScaledVector(f, -n.dot(f)).normalize(); t2.crossVectors(t3, t1); m4.makeBasis(t2, t3, t1); return o.setFromRotationMatrix(m4); };
  // limb = lengths, joint offset from its parent, and the inverse of its build-pose frames
  const limb = (j0, j1, j2, parent, pole) => {
    const a = j1.clone().sub(j0), b = j2.clone().sub(j1), d = j2.clone().sub(j0).normalize(), p = pole.clone().addScaledVector(d, -pole.dot(d)).normalize(), x = V().crossVectors(p, d).normalize();
    return { a: a.length(), b: b.length(), root: j0.clone().sub(parent), dir: b.clone().normalize(), iU: basis(Q(), x, a.clone().normalize().negate()).invert(), iF: basis(Q(), x, b.clone().normalize().negate()).invert() };
  };
  // two-bone reach from the origin to W, bending towards po; leaves the upper and lower rotations in qU, qF
  function reach(l) {
    const { a, b } = l; D.copy(W); const d = clamp(D.length(), Math.abs(a - b) + 0.09, (a + b) * 0.9985); D.normalize();
    po.addScaledVector(D, -po.dot(D)); if (po.lengthSq() < 1e-5) po.set(0, 0, 1).addScaledVector(D, -D.z); po.normalize();
    const c = (a * a + d * d - b * b) / (2 * a * d), s = Math.sqrt(Math.max(0, 1 - c * c));
    E.copy(D).multiplyScalar(a * c).addScaledVector(po, a * s); W.copy(D).multiplyScalar(d); ax.crossVectors(po, D).normalize();
    yD.copy(E).normalize().negate(); basis(qU, ax, yD).multiply(l.iU); yD.copy(E).sub(W).normalize(); basis(qF, ax, yD).multiply(l.iF);
  }
  const arms = {}, legs = {}, JA = info.arms;
  for (const [n, s] of [['L', 1], ['R', -1]]) {
    for (const k of ['', 'M', 'B']) { // front, middle, back
      const [a, b, c] = JA[k].map(p => side(V(...p), s)), bones = { up: B['upperArm' + k + n], fo: B['lowerArm' + k + n], ha: B['hand' + k + n] };
      arms[k + n] = { ...limb(a, b, c, CHEST, k === 'B' ? V(s * 0.3, -1, -0.3) : V(s * 0.2, 0, -1)), ...bones, s, rest: c.clone().sub(CHEST), k };
    }
    Object.assign(arms[n], { off: s > 0 ? palmOff.clone() : gripOff.clone(), iH: (s > 0 ? frame(Q(), F0L, N0L.clone()) : frame(Q(), F0R, N0R)).invert() });
    legs[n] = { ...limb(side(HIP, s), side(KNE, s), side(ANK, s), HIPS, V(0, 0, 1)), s, up: B['upperLeg' + n], lo: B['lowerLeg' + n], ft: B['foot' + n] };
  }
  // The four blessing arms. Folded, each lies inside the trunk: elbow low, forearm tucked up behind the belly.
  // They come out through the back of the shoulder, round the side, and settle in the sculpted pose.
  const extra = ['MR', 'ML', 'BR', 'BL'].map((n, i) => ({ ...arms[n], n, e: ext[n[0]], mesh: limbsOf[(n[0] === 'M' ? 'arm_mid_' : 'arm_back_') + n[1]], phase: i * 1.7 })), qFold = Q(), qI = Q();
  function solveHeld(a, dx, dy, dz, rx, ry, rz) {
    const e = Math.min(a.e[0], 1), over = Math.max(0, a.e[0] - 1), back = a.k === 'B', s = a.s, u = e * e * (3 - 2 * e), i1 = 1 - u, size = lerp(0.10, 1, smoothstep(e, 0.04, 0.7));
    const f0 = i1 * i1, f1 = 2 * u * i1, f2 = u * u; // folded, out to the side and behind, final
    W.set(s * 0.045 * f0 + s * (back ? 0.40 : 0.44) * f1 + (a.rest.x + dx * e + s * over * 0.12) * f2, 0.02 * f0 + (back ? 0.02 : -0.16) * f1 + (a.rest.y + dy * e + over * (back ? 0.22 : 0.10)) * f2, -0.02 * f0 - (back ? 0.26 : 0.24) * f1 + (a.rest.z + dz * e) * f2);
    const root = lerp(0.40, 1, smoothstep(e, 0, 0.6)); t3.copy(a.root).multiplyScalar(root); a.up.position.copy(t3); // the root itself starts deeper inside
    W.sub(t3).multiplyScalar(1 / size); if (back) po.set(s * 0.3, -1, -0.3 * u); else po.set(s * 0.2 * u, lerp(-1, -0.2, u), -u);
    eu.set(rx, ry, rz, 'YXZ'); qH.setFromEuler(eu); reach(a); qH.slerp(qFold.copy(qF), i1 * i1);
    a.up.scale.setScalar(size); a.up.quaternion.copy(qU); a.fo.quaternion.copy(qU).invert().multiply(qF); a.ha.quaternion.copy(qF).invert().multiply(qH);
  }
  const fD = V(), nD = V();
  // pin: 0 = the hand moves with the chest, 1 = it stays where it is in figure space (a planted staff)
  function solveArm(n, dx, dy, dz, pin) {
    const a = arms[n], o = I[n];
    fD.set(cur[o + 3], cur[o + 4], cur[o + 5]); if (fD.lengthSq() < 1e-4) fD.set(0, 1, 0); fD.normalize();
    nD.set(cur[o + 6], cur[o + 7], cur[o + 8]); if (nD.lengthSq() < 1e-4) nD.set(0, 0, 1);
    frame(qH, fD, nD).multiply(a.iH); W.set(cur[o] + dx, cur[o + 1] + dy, cur[o + 2] + dz);
    if (pin > 0) { qT.copy(qC).invert(); t1.copy(W).sub(A).applyQuaternion(qT); W.sub(CHEST).lerp(t1, pin); qR.copy(qT).multiply(qH); qH.slerp(qR, pin); } else W.sub(CHEST);
    W.sub(t1.copy(a.off).applyQuaternion(qH)).sub(a.root); po.set(cur[o + 9], cur[o + 10], cur[o + 11]); reach(a);
    if (n === 'R') grip.copy(a.off).applyQuaternion(qH).add(W).add(a.root); // where the shaft sits in the fist, chest space
    // the forearm shares the twist of the wrist, the way real bones do
    qT.copy(qF).invert().multiply(qH); const w = qT.x * a.dir.x + qT.y * a.dir.y + qT.z * a.dir.z, ang = 2 * Math.atan2(w, qT.w), tw = Math.abs(ang) > Math.PI ? ang - Math.sign(ang) * TAU : ang;
    qF.multiply(qT.setFromAxisAngle(a.dir, tw * 0.55));
    a.up.quaternion.copy(qU); a.fo.quaternion.copy(qU).invert().multiply(qF); a.ha.quaternion.copy(qF).invert().multiply(qH);
  }
  // foot path for one step: planted for a little over half the cycle, then lifted through
  const STRIDE = 0.125, STEP_TIME = 2 * STRIDE / (0.56 * 0.75), step = { z: 0, y: 0, p: 0 };
  function stepAt(u) {
    u -= Math.floor(u);
    if (u < 0.56) { const k = smoothstep(u, 0.38, 0.56), h = 1 - smoothstep(u, 0, 0.12); step.z = lerp(STRIDE, -STRIDE, u / 0.56); step.p = 0.55 * k - 0.24 * h; step.y = 0.045 * k + 0.010 * h; }
    else { const v = (u - 0.56) / 0.44; step.z = lerp(-STRIDE, STRIDE, v * v * (3 - 2 * v)); step.p = lerp(0.55, -0.24, smoothstep(v, 0.05, 0.85)); step.y = lerp(0.045, 0.010, v) + 0.055 * Math.sin(Math.PI * v); }
  }

  /* ---------- update ---------- */

  function update(dt, state) {
    dt = Math.min(dt, 0.05); clock += dt;
    const mode = state.mode || 'idle', L = state.look, lx = clamp(L?.x || 0, -1, 1), ly = clamp(L?.y || 0, -1, 1), mount = clamp(state.mount || 0, 0, 1), foot = 1 - mount;
    const med = meditate && !action, asleep = mode === 'sleep' && !action && !med;
    phase = (phase + dt * TAU / STEP_TIME * clamp(state.speed ?? 1, 0.5, 1.6)) % (TAU * 64); beat = (beat + dt * (mode === 'fly' ? 3.2 : 5.4)) % (TAU * 64);

    /* targets for the current mode */
    tar.fill(0);
    tar[I.walk] = mode === 'walk' && action !== 'jump' ? 1 : 0; tar[I.fly] = mode === 'fly' ? 1 : 0; tar[I.dance] = mode === 'dance' && !med ? 1 : 0; tar[I.sleep] = asleep ? 1 : 0; tar[I.sit] = asleep || med ? 1 : 0;
    tar[I.hYaw] = lx * 0.34; tar[I.hPitch] = -ly * 0.14; tar[I.gx] = lx; tar[I.gy] = ly; tar[I.yaw] = lx * 0.08; tar[I.joy] = 0.10; tar[I.palmL] = mount > 0.5 ? 1 : 0.72;
    hand('L', mount > 0.5 ? 'ride' : 'rest'); hand('R', mount > 0.5 ? 'holdRide' : 'hold');
    if (mode === 'fly') { hand('L', 'flyL'); hand('R', 'holdRide'); tar[I.pitch] = 0.10; tar[I.hPitch] -= 0.07; tar[I.trail] = 1; tar[I.joy] = 0.5; }
    else if (mode === 'walk') { hand('L', 'swing'); hand('R', 'holdRide'); tar[I.raise] = 0.5; tar[I.trail] = 0.35; tar[I.pitch] = 0.04; tar[I.joy] = 0.35; }
    else if (mode === 'dance') { hand('L', Math.sin(beat * 0.5) > 0 ? 'danceA' : 'danceB'); hand('R', 'holdRide'); tar[I.raise] = 0.5; tar[I.joy] = 0.9; tar[I.open] = 0.35; tar[I.hPitch] *= 0.4; tar[I.hYaw] *= 0.4; }
    if (action || keepT > 0 || mode === 'fly' || mode === 'dance') tar[I.palmL] = 1;
    if (asleep) { hand('L', 'knee'); tar[I.hPitch] = 0.20; tar[I.hYaw] = 0.08; tar[I.hRoll] = -0.11; tar[I.pitch] = 0.05; tar[I.yaw] = 0; tar[I.blink] = 1; tar[I.joy] = 0; tar[I.gx] = tar[I.gy] = 0; }
    if (med) { hand('L', 'anjaliL'); hand('R', 'anjaliR'); tar[I.palmL] = tar[I.palmR] = tar[I.anjali] = 1; tar[I.glow] = 0.45; tar[I.hPitch] = 0.05; tar[I.hYaw] = tar[I.yaw] = 0; tar[I.blink] = 1; tar[I.joy] = 0.3; tar[I.open] = 0; tar[I.pitch] = 0; tar[I.gx] = tar[I.gy] = 0; }

    if (pose && mount < 0.5 && !asleep && !med) POSES[pose]();

    /* actions override, with the springs doing the blending */
    if (action) {
      actT += dt; const t = actT, left = DUR[action] - t; tar[I.blink] = 0;
      if (action === 'bless') {
        while (blessN < 4 && t >= AT[blessN][1]) emit(AT[blessN++][0]);
        const palm = t > 2.8 && t < 6.3, armed = t > 0.9 && t < 2.8;
        hand('L', palm ? 'bless' : armed ? 'shield' : 'rest'); if (mount < 0.5 && t > 0.3 && t < 6.2) hand('R', 'holdOpen'); tar[I.palmL] = armed ? 0 : 1; tar[I.blessing] = palm ? 1 : 0; tar[I.hYaw] *= 0.4; tar[I.yaw] *= 0.4;
        tar[I.hPitch] = t < 0.45 ? 0.10 : t < 1.6 ? -0.05 : palm ? 0.06 : 0; tar[I.dip] = t < 0.40 ? 0.35 : 0; tar[I.pitch] = t < 0.40 ? 0.05 : t < 1.8 ? -0.04 : palm ? 0.03 : 0; // gathers himself, opens up, then leans in kindly
        tar[I.joy] = t < 0.45 ? 0.3 : 0.65; tar[I.open] = 0; tar[I.blink] = t < 0.42 ? 0.9 : palm && t > 3.4 && t < 4.6 ? 0.30 : 0; tar[I.glow] = t > 1.1 && t < 5.9 ? 0.55 : 0;
      }
      else if (action === 'vel' && left > 0.45) { hand('R', 'holdUp'); tar[I.raise] = t < 0.18 ? 0 : 1; tar[I.perk] = 0.6; tar[I.dip] = t < 0.18 ? 0.5 : 0; tar[I.glow] = 1; tar[I.hYaw] = -0.20; tar[I.hPitch] = -0.10; tar[I.gx] = -0.5; tar[I.gy] = 0.6; tar[I.joy] = 0.6; tar[I.pitch] = -0.05; }
      else if (action === 'wave' && left > 0.3) { hand('L', 'waveL'); tar[I.wave] = 1; tar[I.joy] = 1; tar[I.open] = 0.5; tar[I.hRoll] = -0.08; }
      else if (action === 'catch') { hand('L', t < 0.80 ? 'catchUp' : 'keep'); if (t < 0.7) { tar[I.hPitch] = -0.16; tar[I.hYaw] = 0.26; tar[I.gx] = 0.6; tar[I.gy] = 0.9; } tar[I.lift] = t < 0.5 ? 1 : 0; tar[I.joy] = t > 0.45 ? 1 : 0.5; tar[I.open] = 0.35; }
      else if (action === 'eat') {
        if (left > 0.35) hand('L', 'eat');
        tar[I.hPitch] = 0.08; tar[I.hYaw] = 0.05; tar[I.gx] = 0.1; tar[I.gy] = -0.4; tar[I.joy] = 0.9; tar[I.open] = t < 0.55 ? 0.9 : 0.12; tar[I.chew] = t > 0.55 ? 1 : 0; tar[I.blink] = t > 0.7 && t < 1.7 ? 0.9 : 0;
      } else if (action === 'spin') { hand('R', t < 0.22 || t >= 1.95 ? (mount > 0.5 ? 'holdRide' : 'hold') : 'toss'); tar[I.dip] = t < 0.22 ? 0.8 : t > 1.95 && t < 2.15 ? 0.5 : 0; if (t < 1.95) { tar[I.hPitch] = -0.15; tar[I.hYaw] = -0.20; tar[I.gx] = -0.4; tar[I.gy] = 0.9; } tar[I.joy] = 0.9; tar[I.open] = 0.3; tar[I.glow] = 0.5; tar[I.palmR] = t > 0.25 && t < 1.85 ? 1 : 0; }
      else if (action === 'cheer' && left > 0.3) { hand('L', 'cheer'); hand('R', 'holdUp'); tar[I.raise] = 1; tar[I.pump] = 1; tar[I.perk] = 1; tar[I.joy] = 1; tar[I.open] = 0.8; tar[I.hPitch] = -0.06; }
      else if (action === 'jump') { // crouch, spring, tuck, land softly
        const up = t > 0.15 && t < 0.66;
        tar[I.dip] = t < 0.15 ? 1.3 : t < 0.60 ? -0.1 : t < 0.73 ? 1.05 : 0; tar[I.air] = up ? 1 : 0; tar[I.tuck] = t > 0.24 && t < 0.54 ? 1 : 0; tar[I.pitch] = t < 0.15 ? 0.14 : up ? 0.02 : 0.09; tar[I.hPitch] -= 0.04;
        hand('L', up ? 'jumpL' : 'swing'); hand('R', up ? 'holdUp' : 'holdRide'); tar[I.raise] = 1; tar[I.joy] = 1; tar[I.open] = up ? 0.6 : 0.15; tar[I.trail] = up ? 0.6 : 0.2;
      }
      if (left <= 0) { if (action === 'catch') keepT = 3; if (action === 'bless') emit('end'); action = null; }
    } else if (keepT > 0) { keepT -= dt; hand('L', 'keep'); tar[I.joy] = 0.8; }

    if (endIn >= 0) { endIn -= dt; if (endIn < 0) emit('end'); }
    for (let i = 0; i < NP; i++) {
      const w = rate[i], e = Math.exp(-w * dt), c = cur[i] - tar[i], k = (velo[i] + w * c) * dt;
      velo[i] = (velo[i] - w * k) * e; cur[i] = tar[i] + (c + k) * e;
    }

    /* layered body motion */
    const wk = cur[I.walk] * foot, fl = cur[I.fly], da = cur[I.dance], sl = cur[I.sleep], sit = clamp(cur[I.sit], 0, 1) * foot, perch = clamp(cur[I.perch], 0, 1) * foot * (1 - sit), stand = foot * (1 - sit) * (1 - perch), air = clamp(cur[I.air], 0, 1) * stand, tuck = cur[I.tuck] * stand, dip = cur[I.dip];
    const br = Math.sin(clock * 1.5), ph = Math.sin(phase), ph2 = Math.cos(phase * 2), s1 = Math.sin(beat), hop = Math.abs(s1), pump = Math.sin(clock * 13) * cur[I.pump], slow = Math.sin(clock * 0.63) + 0.5 * Math.sin(clock * 1.07 + 1), shift = Math.sin(clock * 0.47) * 0.012 * (1 - wk) * (1 - da) * stand;
    const hipStand = HIPS.y - 0.008 + br * 0.0015 - 0.085 * dip + 0.09 * air + wk * (-0.026 + 0.012 * ph2) + da * (-0.030 + 0.034 * hop) + Math.abs(pump) * 0.028 + cur[I.lift] * 0.030;
    B.hips.position.set(shift + wk * 0.014 * ph + da * stand * 0.034 * s1, hipStand * stand + (0.165 + br * 0.002) * sit + (0.150 + fl * 0.014 * s1 + da * 0.03 * hop) * mount + (0.158 + br * 0.002) * perch, -0.020 * dip * stand + 0.085 * perch);
    B.hips.rotation.set(dip * 0.08 * stand, wk * 0.12 * ph, -wk * 0.040 * ph + da * 0.070 * s1 - shift * 1.5); qHi.copy(B.hips.quaternion); qHiI.copy(qHi).invert();
    const cx = cur[I.pitch] + br * 0.008 + wk * 0.018 * ph2 + fl * 0.020 * s1, cy = cur[I.yaw] - wk * 0.22 * ph + da * 0.12 * Math.sin(beat * 0.5) + slow * 0.012, cz = cur[I.roll] + wk * 0.060 * ph - da * 0.13 * s1 + slow * 0.006 + shift * 1.5;
    B.spine.rotation.set(cx * 0.45, cy * 0.4, cz * 0.45); B.chest.rotation.set(cx * 0.55, cy * 0.6, cz * 0.55);
    const b = 1 + br * lerp(0.006, 0.010, sl); B.spine.scale.set(b, 1, 1 + (b - 1) * 1.7); B.chest.scale.set(1 / b, 1, 1 / (1 + (b - 1) * 1.7)); // the belly breathes, what hangs above it does not
    const hY = cur[I.hYaw] + slow * 0.025 * (1 - sl) + wk * 0.08 * ph, hP = cur[I.hPitch] + br * 0.007 + sl * br * 0.012 - wk * 0.018 * ph2 + Math.sin(clock * 11) * 0.016 * cur[I.chew] - velo[I.dip] * 0.005 * stand, hR = cur[I.hRoll] - wk * 0.040 * ph + da * 0.09 * s1 + slow * 0.012;
    B.neck.rotation.set(hP * 0.4, hY * 0.4, hR * 0.4); B.head.rotation.set(hP * 0.6, hY * 0.6, hR * 0.6);

    /* legs: planted feet on the ground, crossed when he sits, astride when he rides */
    for (const n in legs) {
      const l = legs[n], s = l.s; stepAt(phase / TAU + (s > 0 ? 0.25 : 0.75));
      const tap = (da * 0.050 + cur[I.stamp] * 0.055) * Math.max(0, -s1 * s), y0 = ANK.y + wk * step.y + tap + Math.abs(pump) * 0.012 + cur[I.lift] * 0.024 + air * (0.085 + 0.085 * tuck), z0 = wk * step.z + tap * 0.4 + tuck * (s > 0 ? 0.06 : -0.02);
      const pitch = wk * step.p + cur[I.lift] * 0.30 + air * (0.50 - 0.25 * tuck) + tap * 1.5;
      W.set(s * ANK.x * stand + s * 0.055 * sit + s * 0.375 * mount, y0 * stand + (s > 0 ? 0.095 : 0.080) * sit + (0.000 + fl * 0.006 * s1) * mount, z0 * stand + (s > 0 ? 0.270 : 0.215) * sit + 0.190 * mount);
      if (perch > 0) { const g = Math.sin(clock * TAU / 1.7 + (s > 0 ? 0 : 2.6)); W.x += s * 0.125 * perch; W.y += (-0.120 + 0.030 * g * g) * perch; W.z += (0.310 + 0.085 * g) * perch; }
      po.set(s * 0.12 * stand + s * 1.0 * sit + s * 0.5 * mount + s * 0.1 * perch, 0.35 * sit + 0.85 * mount + 0.8 * perch, stand + 0.35 * sit + 0.55 * mount + 0.6 * perch).applyQuaternion(qHiI);
      W.sub(B.hips.position).applyQuaternion(qHiI).sub(l.root); reach(l);
      l.up.quaternion.copy(qU); l.lo.quaternion.copy(qU).invert().multiply(qF);
      eu.set(pitch * stand + 0.45 * sit + 0.20 * mount + 0.30 * perch, s * (-0.80 * sit + 0.35 * mount), -s * 0.35 * sit, 'YXZ'); qFt.setFromEuler(eu);
      l.ft.quaternion.copy(qF).invert().multiply(qHiI).multiply(qFt);
    }

    /* arms, with the chest's place in figure space in A and qC */
    qC.copy(qHi).multiply(B.spine.quaternion).multiply(B.chest.quaternion);
    A.copy(B.chest.position).applyQuaternion(B.spine.quaternion).add(B.spine.position).applyQuaternion(qHi).add(B.hips.position);
    const cl = cur[I.clap] * (0.052 + 0.050 * Math.sin(clock * 15)), rx = cur[I.ring] * 0.055 * Math.cos(clock * 6.5), ry = cur[I.ring] * 0.060 * Math.sin(clock * 6.5);
    const wv = cur[I.wave] * Math.sin(clock * 11), bl = cur[I.blessing] * Math.sin(clock * 4.2), raise = clamp(cur[I.raise], 0, 1), planted = foot * (1 - raise) * (1 - sit) * (1 - fl);
    solveArm('L', wv * 0.030 + cl + rx, ry + br * 0.003 + bl * 0.010 + pump * 0.02 + da * 0.015 * ph2 + wk * 0.014 * Math.abs(ph), bl * 0.010 - wk * 0.115 * ph, 0);
    B.handL.rotateZ(-wv * 0.28 + da * 0.10 * s1);
    solveArm('R', -cl, br * 0.002 * (1 - planted) + pump * 0.022 + da * 0.012 * hop + wk * 0.008 * ph2, wk * 0.045 * ph, planted);

    /* the vel stands on the ground by his fist, is carried, or leaps into the air */
    grip.applyQuaternion(qC).add(A); qV.copy(qC).multiply(qH); yD.copy(VEL0).applyQuaternion(qV); qT.setFromUnitVectors(Y, VEL0); qV.multiply(qT);
    if (spinT >= 0) { qV.slerp(spinQ.identity(), smoothstep(spinT, 0.04, 0.24) * (1 - smoothstep(spinT, 2.10, 2.48))); yD.set(0, 1, 0).applyQuaternion(qV); } // upright in the open palm, well clear of his face
    const fr = clamp(cur[I.anjali], 0, 1), fe = fr * fr * (3 - 2 * fr);
    // when a show takes the vel from his hand it stands upright first, so it never swings through him
    const free1 = Math.max(Math.min(1, Math.max(0, cur[I.aside]) * 8) * smoothstep(fr, 0, 0.3), Math.min(1, velW * 20)); if (free1 > 1e-6) { qV.slerp(spinQ.identity(), free1); yD.set(0, 1, 0).applyQuaternion(qV); }
    const settled = foot * foot * (3 - 2 * foot) * (1 - raise) * (1 - fl), along = clamp(grip.y / Math.max(0.5, yD.y), 0.2, 0.95), carried = lerp(info.gripAt * 0.92, 0.72, mount);
    grip.addScaledVector(yD, -lerp(carried, along, settled));
    if (fr > 1e-3) { free.set(-0.62 - 0.62 * cur[I.aside], 0.02 + Math.sin(clock * 1.6) * 0.010 - 0.30 * mount, 0.20); grip.lerp(free, fe); qV.slerp(spinQ.identity(), fe); } // it stands by itself beside him
    if (spinT >= 0) { // it leaps from his palm, turns twice in the air and comes back
      const mid = info.velLength * 0.55; spinT += dt; const u = clamp((spinT - 0.30) / 1.66, 0, 1), arc = Math.sin(u * Math.PI), w = smoothstep(spinT, 0.26, 0.42) * (1 - smoothstep(spinT, 1.90, 2.14));
      spinQ.setFromAxisAngle(Zr, -smoothstep(u, 0.04, 0.96) * TAU * 2); yD.set(0, mid, 0).applyQuaternion(spinQ);
      free.set(GRIP0.x - 0.05 * arc, mid + 0.05 + 1.40 * arc - 0.35 * mount, 0.12 + 0.42 * arc).sub(yD); grip.lerp(free, w); qV.slerp(spinQ, w);
      if (spinT > 2.48) spinT = -1;
    }
    if (turn !== 0 || turnTo !== 0) { // turning on the spot: what he holds turns with him
      const was = turn; turn = lerp(turn, turnTo, 1 - Math.exp(-dt * 12)); if (!pose && Math.abs(turn - turnTo) < 1e-3) turn = turnTo = 0;
      turnV = turn === 0 ? 0 : (turn - was) / Math.max(dt, 1e-3); figure.rotation.y = turn;
      spinQ.setFromAxisAngle(Y, turn * (1 - fe)); grip.applyQuaternion(spinQ); qV.premultiply(spinQ);
    }
    if (slide !== 0 || slideTo !== 0) { slide = lerp(slide, slideTo, 1 - Math.exp(-dt * 12)); if (!pose && Math.abs(slide) < 1e-4) slide = 0; figure.position.x = slide; grip.x += slide * (1 - fe); }
    if (velW > 0) { grip.lerp(velAt, velW); qV.slerp(velTurn, velW); if (!pose) { velW *= Math.exp(-dt * 7); if (velW < 1e-3) velW = 0; } }
    vel.position.copy(grip); vel.quaternion.copy(qV);
    const gl = clamp(cur[I.glow], 0, 1); glow.visible = gl > 0.01; glow.material.opacity = gl * (0.72 + 0.10 * Math.sin(clock * 5)); glow.scale.setScalar(0.45 + 0.45 * gl + 0.03 * Math.sin(clock * 5));

/* blessing arms: how far each pair is out, and how far each item has bloomed */
    const pl = clamp(cur[I.palmL], 0, 1), bt = action === 'bless' ? actT : -1, wf = quick ? 17 : 8.5;
    const outB = bt >= 0.40 && bt < 6.10, outM = bt >= 0.55 && bt < 6.00, itemsOn = bt >= 1.2 && bt < 5.80;
    wobble(ext.B, outB ? 1 : 0, outB ? 8 : wf, outB ? 0.66 : 1, dt); wobble(ext.M, outM ? 1 : 0, outM ? 8 : wf, outM ? 0.66 : 1, dt);
    for (const k in bloom) { const on = itemsOn && (k !== 'shield' || bt < 2.8) && bt >= 1.2 + (k === 'mace' || k === 'flag' ? 0 : 0.12); wobble(bloom[k], on ? 1 : 0, on ? 13 : quick ? 26 : 15, on ? 0.62 : 1, dt); }
    for (const k in bloom) { const z = bloom[k][0], o = k === 'flag' ? B.pole : items[k], m = k === 'flag' ? limbsOf.flag_item : o; if (o) { m.visible = z > 0.02; o.scale.setScalar(Math.max(0.02, z)); } }


    /* follow-through: ornaments and cloth trail the body and the way he is being carried */
    here.setFromMatrixPosition(group.matrixWorld); if (!seen) { seen = true; last.copy(here); }
    t1.copy(here).sub(last).multiplyScalar(1 / Math.max(dt, 1e-3)).clampScalar(-3, 3); move.lerp(t1, 1 - Math.exp(-dt * 10)); last.copy(here);
    const yawV = clamp((hY - prevYaw) / Math.max(dt, 1e-3) + turnV * 0.4, -3, 3); prevYaw = hY;
    const lean = cx + dip * 0.08 * stand, roll = cz + B.hips.rotation.z, rise = velo[I.dip] * -0.07 * stand + move.y * 0.3, trail = cur[I.trail];
    const ex = clamp(lag(swing.earX, -hP - lean + trail * 0.25 - move.z * 0.15, 110, 5, dt), -0.5, 0.6), ez = lag(swing.earZ, -hR - roll - yawV * 0.09 - move.x * 0.15, 110, 5, dt);
    B.earringL.rotation.set(ex, 0, clamp(ez, -0.10, 0.6)); B.earringR.rotation.set(ex, 0, clamp(ez, -0.6, 0.10));
    B.necklace.rotation.set(clamp(lag(swing.neX, -lean * 0.5 - Math.abs(rise) * 0.2, 80, 6, dt), -0.22, 0.01), 0, clamp(lag(swing.neZ, -roll - move.x * 0.08, 80, 6, dt), -0.12, 0.12));
    const wind = fl + wk, perk = cur[I.perk], calm = 1 - 0.6 * sl - 0.5 * fr;
    const aX = clamp(lag(swing.armX, -lean * 0.5 - move.z * 0.06 + trail * 0.05, 60, 9, dt), -0.2, 0.2), aY = clamp(lag(swing.armY, -rise * 0.9 - Math.abs(pump) * 0.02, 90, 8, dt), -0.06, 0.06), aZ = clamp(lag(swing.armZ, -roll * 0.8 - yawV * 0.03 - move.x * 0.06, 60, 9, dt), -0.2, 0.2);
    for (let i = 0; i < 4; i++) {
      const a = extra[i], out = a.e[0] > 0.10; if (a.mesh) a.mesh.visible = out; if (!out) continue; const t = clock * 1.5 - 0.5 - a.phase, sw = Math.sin(t) * calm, back = a.k === 'B', beatS = Math.sin(beat + a.phase) * da + Math.sin(phase + a.phase * 0.6) * wk * 0.6 + s1 * fl * 0.5;
      solveHeld(a, aZ * 0.12 + a.s * (0.004 * sw + 0.010 * beatS + 0.010 * Math.abs(da)), 0.006 * sw + aY + 0.014 * beatS + (back ? 0.012 : 0.022) * (perk + pump * 0.4) - 0.015 * sl, aX * 0.15 + 0.004 * Math.cos(t),
        aX * 0.5 + 0.02 * sw, a.s * 0.02 * sw, aZ * 0.5 - a.s * (0.025 * sw + 0.07 * beatS));
    }
    B.sash.rotation.set(clamp(lag(swing.saX, trail * 0.55 + Math.sin(clock * 5.2) * 0.06 * wind - lean * 0.6 - rise * 0.3 + mount * 0.25, 55, 7, dt), -0.04, 1.2), 0, lag(swing.saZ, -roll * 0.8 - move.x * 0.10 + Math.sin(clock * 1.3) * 0.02, 55, 7, dt));
    B.sashEnd.rotation.x = clamp(lag(swing.seX, trail * 0.35 + Math.sin(clock * 5.2 - 0.9) * 0.12 * wind - swing.saX[1] * 0.05, 40, 5, dt), -0.10, 0.9);
    // the front fall lies over the lap when his thighs come up
    B.fall.rotation.set(clamp(lag(swing.faX, -mount * 0.95 - sit * 1.34 - perch * 1.05 - wk * 0.10 * (0.6 + 0.4 * ph2) - Math.abs(tuck) * 0.6 - lean * 0.4 - Math.max(0, dip) * 0.35 * stand, 70, 9, dt), -1.5, 0.02), 0, lag(swing.faZ, -roll * 0.7 - move.x * 0.08, 70, 9, dt));
    B.fallEnd.rotation.x = clamp(lag(swing.feX, mount * 0.55 + sit * 0.72 + perch * 0.75 - swing.faX[1] * 0.06 + wk * 0.05 * ph2, 50, 6, dt), -0.5, 1.0);
    B.fall.scale.y = 1 - 0.30 * sit - 0.25 * perch;
    const breeze = Math.sin(clock * 3.1) * 0.10 + Math.sin(clock * 4.7 + 1) * 0.05;
    B.flag.rotation.set(0, lag(swing.flY, breeze + trail * 0.45 - yawV * 0.08 + move.x * 0.1, 45, 6, dt), lag(swing.flZ, -roll * 0.4 - rise * 0.25, 45, 6, dt));
    B.flagEnd.rotation.set(0, Math.sin(clock * 5.3 - 1.2) * (0.18 + 0.15 * trail) + swing.flY[1] * 0.05, Math.sin(clock * 3.7) * 0.05 + swing.flZ[1] * 0.05);

    /* face */
    nextBlink -= dt; if (nextBlink <= 0) { blinkT = 0; nextBlink = 2.4 + 3.2 * (0.5 + 0.5 * Math.sin(clock * 7.77)); }
    let bk = 0; if (blinkT >= 0) { blinkT += dt; bk = blinkT < 0.075 ? blinkT / 0.075 : clamp(1 - (blinkT - 0.095) / 0.12, 0, 1); if (blinkT > 0.215) blinkT = -1; }
    const joy = clamp(cur[I.joy], 0, 1), blink = clamp(Math.max(cur[I.blink], bk, joy * 0.10), 0, 1), open = clamp(cur[I.open] + cur[I.chew] * (0.12 + 0.14 * Math.sin(clock * 11)), 0, 1);
    for (let i = 0; i < faces.length; i++) { const d = faces[i].morphTargetDictionary, m = faces[i].morphTargetInfluences; if ('lap' in d) { m[d.lap] = mount + 0.8 * perch; m[d.cross] = sit; } if ('open_L' in d) m[d.open_L] = pl; if ('open_R' in d) m[d.open_R] = clamp(cur[I.palmR], 0, 1); if ('blink' in d) m[d.blink] = blink; if ('smile' in d) m[d.smile] = joy; if ('mouth_open' in d) m[d.mouth_open] = open; }
    eu.set(-clamp(cur[I.gy], -1, 1) * 0.045, clamp(cur[I.gx], -1, 1) * 0.075, 0, 'YXZ'); B.eyeL.quaternion.setFromEuler(eu); B.eyeR.quaternion.copy(B.eyeL.quaternion);
  }

  // settle into the standing pose before the first frame
  hand('L', 'rest'); hand('R', 'hold'); cur.set(tar); cur[I.joy] = 0.10;
  update(1e-4, { mode: 'idle', look: { x: 0, y: 0 }, speed: 0, mount: 0 });

  Object.defineProperty(api, 'busy', { get: () => action !== null });
  return Object.assign(api, { group, head, mouth, velTip, handR, handL, itemAnchors, shoulders, update, play, cancel, setMeditate, setPose, setTurn, setVel });
}
