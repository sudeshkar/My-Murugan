import * as THREE from 'three';
import { createRenderer, lightScene } from './lighting.js';
import { createPeacock } from './peacock.js';
import { loadCharacter } from './characters.js';
import { createVfx } from './vfx.js';
import { createProps } from './props.js';
import * as showKit from './shows.js';
import { createSwing } from './swing.js';
import { createAudio } from './audio.js';
import { pick, greetingKind } from './lines.js';

const desktop = window.desktop;
const canvas = document.getElementById('c'), bubble = document.getElementById('bubble');
let renderer;
try { renderer = createRenderer(canvas); } catch (e) {
  bubble.textContent = 'This PC cannot show 3D graphics right now. Please update its graphics driver. / இந்தக் கணினியில் 3D காட்ட முடியவில்லை.';
  bubble.classList.add('on'); throw e;
}
const scene = new THREE.Scene();
lightScene(renderer, scene);
const camera = new THREE.PerspectiveCamera(18, 1, 0.1, 60);

const rig = new THREE.Group(); scene.add(rig);
const peacock = createPeacock(), murugan = await loadCharacter(await desktop?.getCharacter?.().catch(() => ''));
rig.add(peacock.group); rig.add(murugan.group);
const vfx = createVfx(scene), props = createProps(scene), shows = showKit.createShows(scene), swing = createSwing(scene), audio = createAudio();

const state = { time: 0, mode: 'idle', fan: 0, look: { x: 0, y: 0 }, speed: 0, mount: 0 };
const damp = THREE.MathUtils.damp, clamp = THREE.MathUtils.clamp;
const rand = (a, b) => a + Math.random() * (b - a);
const v = new THREE.Vector3(), mouth = new THREE.Vector3();

// ---------- view ----------
let footPx = 0;
function resize() {
  const w = innerWidth, h = innerHeight;
  renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
  renderer.setSize(w, h, false);
  camera.aspect = w / h;
  // A long lens at chest height with the frame shifted up: the ground stays flat along the window's
  // bottom edge, so things in front of him (bowl, rooster) are not cut off.
  const visibleH = 5.6, eye = 1.6, low = -0.16;
  camera.position.set(0, eye, visibleH / 2 / Math.tan(THREE.MathUtils.degToRad(camera.fov / 2)));
  camera.rotation.set(0, 0, 0);
  camera.setViewOffset(w, h, 0, -(low + visibleH / 2 - eye) / visibleH * h, w, h);
  camera.updateProjectionMatrix(); camera.updateMatrixWorld();
  footPx = (1 + v.set(0, 0, 0).project(camera).y) / 2 * h;   // gap between feet and window bottom
}
addEventListener('resize', resize); resize();

// ---------- speech ----------
let name = '', lang = 'en', talk = true, quiet = false, bubbleUntil = 0;
function say(kind, force = false) {
  if (!talk && !force) return;
  const text = pick(kind, name, lang).replaceAll('{y}', year); if (!text) return;
  bubble.textContent = text; bubble.lang = lang; bubble.classList.add('on');
  bubbleUntil = state.time + 2.8 + text.length * 0.055;
}

// ---------- behaviour ----------
let modeUntil = 0, fanOpen = true, away = false, updated = false, returned = false, meditating = false, dragging = false;
let act = null;                 // current activity name
let nextAct = 14, nextTalk = 100, workStart = 0;
const timers = [];              // {at, fn}: scene-time timers, cleared when an activity is cut short
const after = (s, fn) => timers.push({ at: state.time + s, fn });
const setMode = (m, secs = Infinity) => { state.mode = m; modeUntil = state.time + secs; };
const openFan = () => { fanOpen = true; };
const headPos = () => murugan.head.getWorldPosition(v);

// ---------- staging: on foot with the peacock beside him, or riding it ----------
const SMALL = 0.5;
const SPOTS = {                 // [murugan x, z, peacock x, z]
  stand: [-0.35, 0, 0.85, -0.1], walk: [0, 0.35, 0.25, -1.0],
  ...showKit.SHOW_SPOTS, feed: [-0.95, -0.1, 0, 0.42], rooster: [-0.15, 0, -1.25, -0.1], ride: [0, 0, 0, 0],
};
const spot = [...SPOTS.stand], seat = new THREE.Vector3(), foot = new THREE.Vector3();
let swinging = false, aloft = 0;  // aloft: 0 on the ground, 1 on the swing
const plank = new THREE.Vector3();
let auraOn = null, wasRiding = false, bubbleY = 2.5;
function stage(dt) {
  const riding = state.mode === 'fly' || dragging;
  if (riding !== wasRiding) { wasRiding = riding; vfx.burst('sparkle', v.set(0, 1, 0.4)); }
  state.mount = damp(state.mount, riding ? 1 : 0, 7, dt);
  if (state.mount < 0.001) state.mount = 0; else if (state.mount > 0.999) state.mount = 1;
  const want = riding ? SPOTS.ride : state.mode === 'walk' ? SPOTS.walk : SPOTS[act] || SPOTS.stand;
  for (let i = 0; i < 4; i++) spot[i] = damp(spot[i], want[i], 5, dt);
  peacock.group.scale.setScalar(SMALL + (1 - SMALL) * state.mount);
  aloft = damp(aloft, swinging ? 1 : 0, 6, dt); if (aloft < 0.001) aloft = 0;
  swing.update(dt, state); swing.group.updateMatrixWorld(true);
  const tilt = swing.sway * aloft;
  peacock.group.position.set(spot[2], 0, spot[3]);
  if (aloft) peacock.group.position.lerp(swing.seat.localToWorld(plank.set(0.55, 0, 0)), aloft);
  murugan.group.rotation.z = peacock.group.rotation.z = tilt;
  rig.updateMatrixWorld(true);
  rig.worldToLocal(peacock.saddle.getWorldPosition(seat));
  foot.set(spot[0], 0, spot[1]);
  if (aloft) foot.lerp(swing.seat.localToWorld(plank.set(-0.42, 0, 0)), aloft);
  murugan.group.position.lerpVectors(foot, seat, state.mount);
  // Keep the speech bubble just above his crown, or above the peacock's height when he rides.
  bubbleY = damp(bubbleY, showKit.BUBBLE_Y?.[act] ?? (swinging ? 3.95 : riding ? 3.5 : meditating || blessing ? 3.2 : 2.45), 5, dt);
  bubble.style.bottom = `${(1 + v.set(0, bubbleY, 0).project(camera).y) / 2 * innerHeight}px`;
  bubble.style.left = `${50 + 50 * clamp(foot.set(spot[0] * 0.6, 0, 0).project(camera).x, -0.12, 0.12)}%`;
  const aura = riding || meditating || blessing;
  if (aura !== auraOn) { auraOn = aura; vfx.setAura(aura, murugan.head); }
}

function endActivity() {
  if (act === 'newyear') audio.stop?.('newyear');
  if (props.active) props.stop();
  if (shows.active) shows.stop();
  if (swinging) leaveSwing();
  if (meditating) { meditating = false; murugan.setMeditate(false); }
  if (blessing) { blessing = false; murugan.cancel?.('bless'); }
  if (route && route.kind !== 'walk') ground = null;   // cut short in the air: fall to the nearest ledge
  blessWanted = false; timers.length = 0; act = null; route = null;
  if (!away) setMode('idle');
  nextAct = state.time + rand(18, 50);
}

const SHOWS = ['kavadi', 'deepam', 'fireworks', 'kite', 'pongal', 'surasamharam'];
const FESTIVE = ['countdown', 'newyear'];   // New Year: ten seconds to midnight, then the gift
let year = new Date().getFullYear(), counted = 0, giftWanted = false, festive = false, dozing = false;
const PROP_KINDS = new Set(['mango', 'butterfly', 'rooster', 'rain', 'feed', 'water']);
let run = 0;                    // counts activities, so a late start never lands in the next one
// Builds a show before it is needed, so that it opens without a stutter.
const ready = kind => Promise.resolve(shows.prepare?.(kind, renderer, camera)).catch(e => console.warn('prepare', e));
function startActivity(kind) {
  if (dragging) return;
  wake(); endActivity(); act = kind; run++; if (kind !== 'countdown') say(kind, kind === 'water');   // the reminder is its own setting, so it speaks even with talk off
  if (PROP_KINDS.has(kind)) {
    if (kind === 'rain') { setMode('dance', 14); openFan(13); after(1.7, () => audio.play('rain')); }
    props.start(kind, { handL: murugan.handL, velTip: murugan.velTip, mouth, onEvent: onProp });
    after(22, endActivity);     // safety net if a prop never reports 'done'
  } else if (SHOWS.includes(kind) || FESTIVE.includes(kind)) {
    const mine = run; openFan();
    ready(kind).then(() => { if (act === kind && run === mine) shows.start(kind, { murugan, peacock, handL: murugan.handL, velTip: murugan.velTip, mouth, year, elapsed: kind === 'countdown' ? (performance.now() - counted) / 1000 : 0, onEvent: e => onShow(kind, e) }); });
    if (kind === 'kite') for (const t of [0.4, 3.9, 7.4]) after(t, () => audio.play('wind'));
    after(kind === 'newyear' ? 32 : 26, endActivity);
  } else if (kind === 'meditate') {
    meditating = true; murugan.setMeditate(true); audio.play('bell');
    for (const t of [1.5, 5, 8.5]) after(t, () => vfx.burst('om', headPos()));
    after(12, endActivity);
  } else if (kind === 'veldrill') {
    for (const t of [0.6, 3.4]) after(t, () => { murugan.play('spin'); audio.play('vel'); });
    after(6, () => velLight(true));
    after(8, endActivity);
  } else if (kind === 'race') lap();
  else if (kind === 'explore') explore();
  else if (kind === 'fly') hopFlight();
  else if (kind === 'dance') { setMode('dance', 8); openFan(8); audio.play('chime'); after(8.2, endActivity); }
}

const SHOW_SOUNDS = {
  on: 'conch', step: 'drum', spin: 'anklet', off: 'chime', kolam: 'chime', lamp: 'lamp', bright: 'bell', sparkler: 'chime', launch: 'rocket', burst: 'burst', finale: 'bell',
  up: 'flutter', loop: 'chime', fire: 'lamp', bubble: 'boil', boil: 'bell', gather: 'thunder', throw: 'vel', strike: 'strike', transform: 'chime', return: 'bell',
  tick: 'tick', zero: 'bell', gift: 'gift', open: 'open',
};
const SHOW_ENDS = new Set(['off', 'bright', 'finale', 'loop', 'boil', 'transform']);   // the moment he speaks again
function onShow(kind, e) {
  if (act !== kind) return;
  if (e === 'done') {
    if (kind === 'countdown') return startActivity('newyear');
    endActivity();
    if (kind === 'newyear' && dozing) { dozing = false; away = true; setMode('sleep'); }
    return;
  }
  if (e === 'year') { say('newyearYear'); audio.play('bell'); vfx.burst('petals', headPos()); desktop?.celebrated?.(year); }
  if (kind === 'newyear' && e === 'open') audio.play('newyear');
  if (SHOW_SOUNDS[e]) audio.play(SHOW_SOUNDS[e]);
  if (kind === 'kavadi' && e === 'step') audio.play('anklet');
  if (e === 'finale' && kind === 'fireworks') audio.play('burst');
  if (SHOW_ENDS.has(e)) say(`${kind}Done`);
}
function onProp(e) {
  if (e === 'catch') murugan.play('catch');
  else if (e === 'caught') { audio.play('drop'); vfx.burst('sparkle', murugan.handL.getWorldPosition(v)); after(0.8, () => murugan.play('eat')); }
  else if (e === 'eaten') { say('eaten'); murugan.play('cheer'); audio.play('chime'); }
  else if (e === 'drunk') { say('drunk', true); murugan.play('cheer'); audio.play('chime'); }
  else if (e === 'land') vfx.burst('sparkle', murugan.velTip.getWorldPosition(v));
  else if (e === 'crow') audio.play('crow');
  else if (e === 'peck') { peacock.play('peck'); audio.play('drop'); }
  else if (e === 'done') endActivity();
}

// Blessing: he lands, faces the user, unfolds six arms with his weapons, blesses, and folds back to two.
let blessing = false, waterWanted = false, blessWanted = false, blessDeadline = 0;
function bless() {
  if (dragging) return;
  wake();
  if (blessing) { murugan.play('bless'); blessDeadline = state.time + 11; return; }
  const airborne = route && route.kind !== 'walk';
  if (!airborne) endActivity();
  act = 'bless'; blessWanted = true;
}
function beginBless() {
  timers.length = 0;
  blessWanted = false; blessing = true; act = 'bless'; blessDeadline = state.time + 11;
  setMode('idle'); murugan.play('bless');
}
// He asks after the user first, then blesses.
function care(kind) {
  endActivity(); wake(); act = 'bless';
  murugan.play('wave'); audio.play('chime'); say(kind);
  after(2.8, bless);
}
murugan.onEvent = e => {
  if (!blessing) return;
  if (e === 'unfold') { audio.play('unfold'); for (const s of murugan.shoulders || []) vfx.burst('arms', s.getWorldPosition(v)); }
  else if (e === 'items') { for (const k in murugan.itemAnchors || {}) if (k !== 'vel') vfx.burst('item', murugan.itemAnchors[k].getWorldPosition(v)); }
  else if (e === 'palm') { audio.play('bell'); vfx.burst('petals', headPos()); vfx.burst('om', headPos()); say('bless'); }
  else if (e === 'end') { blessing = false; endActivity(); }
};
function velLight(silent) { wake(); murugan.play('vel'); audio.play('vel'); vfx.burst('vel', murugan.velTip.getWorldPosition(v)); if (!silent) say('vel'); }
function toggleFan() {
  wake(); audio.play('flutter');
  if (fanOpen) fanOpen = false; else { openFan(20); peacock.play('call'); vfx.burst('feathers', v.set(0, 2.4, 0.2)); say('fan'); }
}
function wake() { if (state.mode === 'sleep') { away = false; setMode('idle'); } }

// ---------- travel: he lives on window top edges and the taskbar ----------
// pos is the companion window's top-left corner in DIP; feet = pos + (width / 2, height - footPx).
const pos = { x: 0, y: 0 };
let bounds = null, plats = [], hooks = [], ground = null, route = null, faceDir = 0, polling = false, nextPoll = 0;
const FLOOR = 'floor', MARGIN = 26;
const floorY = () => bounds.area.y + bounds.area.height - footPx;
const feetX = () => pos.x + bounds.width / 2, feetY = () => pos.y + bounds.height - footPx;
const toPos = (fx, fy) => ({ x: fx - bounds.width / 2, y: fy - bounds.height + footPx });
const place = (x, y) => { pos.x = x; pos.y = y; desktop.moveTo(x, y); };
const edges = () => ({ l: bounds.area.x, r: bounds.area.x + bounds.area.width - bounds.width, t: bounds.area.y, b: floorY() - bounds.height + footPx });

async function poll() {
  if (polling || !desktop) return; polling = true;
  try {
    const [b, p] = await Promise.all([desktop.getBounds(), desktop.getPlatforms()]);
    const first = !bounds; bounds = b;
    if (first || (!route && !dragging && Math.hypot(b.x - pos.x, b.y - pos.y) > 3 && ground?.id === FLOOR)) { pos.x = b.x; pos.y = b.y; }
    const a = b.area;
    // Only ledges with headroom, on this screen, wide enough to stand on.
    // A window without that room above it (any maximised one) can still hold his swing, hung from its top edge.
    plats = p.filter(q => q.x2 - q.x1 > 90 && q.y > a.y + b.height * 0.55 && q.y < a.y + a.height - 40 && q.x2 > a.x + 60 && q.x1 < a.x + a.width - 60);
    hooks = p.filter(q => q.x2 - q.x1 > b.width * 0.7 && q.y >= a.y - 4 && q.y <= a.y + b.height * 0.55 && q.y + b.height <= a.y + a.height);
    plats.push({ id: FLOOR, y: floorY(), x1: a.x + b.width / 2 - MARGIN, x2: a.x + a.width - b.width / 2 + MARGIN });
    if (first) ground = plats[plats.length - 1];
    if (!route && !dragging) followGround();
  } catch (e) { console.warn('poll', e); } finally { polling = false; }
}
// Ride along when the window under him moves; flutter down when it goes away.
function followGround() {
  if (swinging) return followHook();
  const fx = feetX(), same = plats.filter(q => q.id === ground?.id);
  if (ground && same.length && ground.id !== FLOOR) {
    // Match the ledge whose two ends moved together (a drag); widths can change by a pixel or two.
    const old = ground, skew = q => Math.abs((q.x1 - old.x1) - (q.x2 - old.x2));
    let w = same.reduce((m, q) => (skew(q) < skew(m) ? q : m)), moved = w.x1 - old.x1;
    if (skew(w) > 12) { moved = 0; w = same.find(q => fx >= q.x1 - 30 && fx <= q.x2 + 30); }
    if (w && fx + moved >= w.x1 - 30 && fx + moved <= w.x2 + 30) {
      ground = w;
      const t = toPos(clamp(fx + moved, w.x1, w.x2), w.y);
      if (Math.hypot(t.x - pos.x, t.y - pos.y) > 0.5) place(t.x, t.y);
      return;
    }
  } else if (ground?.id === FLOOR) { if (Math.abs(feetY() - floorY()) < 3) return; }
  drop();
}
// ---------- the swing ----------
const hang = q => ({ a: Math.max(q.x1 + bounds.width * 0.35, bounds.area.x + bounds.width / 2), b: Math.min(q.x2 - bounds.width * 0.35, bounds.area.x + bounds.area.width - bounds.width / 2) });
function swingFrom(hook) {
  const r = hang(hook); if (r.b < r.a) return wander(() => endActivity());
  // Towards one side, so the middle of the user's work stays free.
  const right = r.b - (r.b - r.a) * 0.06, left = r.a + (r.b - r.a) * 0.06, fx = feetX() > (r.a + r.b) / 2 ? right : left;
  audio.play('flutter');
  flyPath([{ x: fx - bounds.width / 2, y: Math.max(hook.y, bounds.area.y) }], 420, () => {
    const live = hooks.find(q => q.id === hook.id && Math.abs(q.y - hook.y) < 40);
    if (act !== 'explore' || !live) { ground = null; return endActivity(); }
    ground = live; swinging = true; swing.show(true); after(0.5, () => swing.kick()); murugan.setPose?.('swing'); audio.play('chime'); say('swing');
    after(rand(15, 24), endActivity);
  });
}
function leaveSwing() { swinging = false; swing.show(false); murugan.setPose?.(null); ground = null; audio.play('flutter'); }
function followHook() {
  const fx = feetX(), live = hooks.filter(q => q.id === ground?.id).sort((p, q) => Math.abs(p.x1 - ground.x1) - Math.abs(q.x1 - ground.x1))[0];
  if (!live) return endActivity();          // closed, minimised or moved down: he flutters to the ground
  const r = hang(live), x = clamp(fx + live.x1 - ground.x1, r.a, Math.max(r.a, r.b)) - bounds.width / 2, y = Math.max(live.y, bounds.area.y);
  ground = live;
  if (Math.hypot(x - pos.x, y - pos.y) > 0.5) place(x, y);
}
// Fall to the first ledge below the feet.
function drop() {
  if (!bounds || route) return;
  const fx = feetX(), fy = feetY();
  const below = plats.filter(q => q.y >= fy - 6 && fx >= q.x1 && fx <= q.x2).sort((a, b) => a.y - b.y)[0] || plats[plats.length - 1];
  if (!below) return;
  if (Math.abs(below.y - fy) < 6) { ground = below; const t = toPos(fx, below.y); place(t.x, t.y); return; }
  const resume = act; audio.play('flutter');
  leap(clamp(fx, below.x1 + MARGIN, below.x2 - MARGIN), below, () => { if (!resume || act !== resume) setMode(away ? 'sleep' : 'idle'); });
}
const begin = (r, mode) => { route = { t: 0, ...r }; setMode(mode); state.speed = 1; };
function walkTo(fx, done) { begin({ kind: 'walk', fx, v: 0, done }, 'walk'); }
function leap(fx, plat, done) {
  const from = { x: feetX(), y: feetY() }, dx = Math.abs(fx - from.x), dy = plat.y - from.y;
  const dur = clamp(0.55 + Math.hypot(dx, dy) / 620, 0.65, 1.9);
  const big = Math.hypot(dx, dy) > 170;
  if (!big) { murugan.play('jump'); peacock.play('hop'); }
  begin({ kind: 'leap', from, fx, plat, dur, arc: 34 + dx * 0.16 + (dy < 0 ? 30 : 0), delay: big ? 0 : 0.16, done }, big ? 'fly' : 'walk');
}
function flyPath(points, speed, done) { begin({ kind: 'fly', points, i: 0, speed, v: 0, done }, 'fly'); }
function finish() { const d = route.done; route = null; state.speed = 0; setMode(away ? 'sleep' : 'idle'); d?.(); }

let exploreHook = true;
const reach = q => ({ a: Math.max(q.x1 + MARGIN, bounds.area.x + bounds.width / 2), b: Math.min(q.x2 - MARGIN, bounds.area.x + bounds.area.width - bounds.width / 2) });
// Walk to the best take-off point, jump to another ledge, wander there; repeat a few times.
function explore(steps = 3) {
  if (act !== 'explore') return;
  if (!bounds || steps <= 0) return endActivity();
  if (!ground) return after(0.6, () => explore(steps));      // still landing
  const others = plats.filter(q => q !== ground && !(q.id === ground?.id && Math.abs(q.y - ground.y) < 3)).filter(q => { const r = reach(q); return r.b > r.a; });
  // Prefer real windows over the taskbar so he is usually up on the user's windows.
  const wins = others.filter(q => q.id !== FLOOR), pool = wins.length && Math.random() < 0.8 ? wins : others;
  const working = p => p.find(q => q.front), top = working(hooks);
  // First choice is the window the user is working in: its top edge, or a swing from it.
  if (top && !working(plats) && steps === 3 && (exploreHook || !wins.length || Math.random() < 0.7)) { exploreHook = false; return swingFrom(top); }
  exploreHook = true;
  if (!pool.length) return hooks.length && steps === 3 ? swingFrom(hooks[0]) : wander(() => endActivity());
  const mine = working(wins);
  const target = mine && Math.random() < 0.7 ? mine : pool[Math.floor(Math.random() * pool.length)], t = reach(target), g = reach(ground);
  const takeoff = g.b > g.a ? clamp(clamp(feetX(), t.a, t.b), g.a, g.b) : feetX();
  const jump = () => {
    if (act !== 'explore') return;
    const live = plats.find(q => q.id === target.id && Math.abs(q.y - target.y) < 60) || plats[plats.length - 1], r = reach(live);
    const land = clamp(feetX() + rand(-90, 90), r.a, Math.max(r.a, r.b));
    leap(land, live, () => wander(() => after(rand(0.8, 2.5), () => explore(steps - 1))));
  };
  Math.abs(takeoff - feetX()) > 14 ? walkTo(takeoff, jump) : jump();
}
function wander(done) {
  const g = reach(ground); if (g.b - g.a < 30) return done();
  const fx = clamp(feetX() + (Math.random() < 0.5 ? -1 : 1) * rand(80, 320), g.a, g.b);
  walkTo(fx, done);
}
function hopFlight() {
  if (!bounds) return endActivity();
  const e = edges(), x = rand(e.l, e.r); audio.play('flutter');
  flyPath([{ x: (pos.x + x) / 2, y: Math.max(e.t, pos.y - 240) }, { x, y: Math.max(e.t, pos.y - 120) }], 330, () => { ground = null; act = null; drop(); act = 'fly'; after(2.2, endActivity); });
}
function lap() {
  if (!bounds) return endActivity();
  const e = edges(), home = { x: pos.x, y: pos.y }; audio.play('flutter');
  flyPath([{ x: e.r, y: e.b - 60 }, { x: e.r, y: e.t }, { x: e.l, y: e.t }, { x: e.l, y: e.b - 60 }, home], 560, () => {
    say('raced'); murugan.play('cheer'); audio.play('chime'); vfx.burst('petals', headPos()); openFan(6); after(3, endActivity);
  });
}
function stepRoute(dt) {
  let dir = 0; const r = route;
  if (r) {
    r.t += dt;
    if (r.kind === 'walk') {
      // The ledge can move or vanish under him mid-walk.
      const live = plats.find(q => q.id === ground?.id && feetX() >= q.x1 - 8 && feetX() <= q.x2 + 8);
      if (!live) { route = null; state.speed = 0; act = null; timers.length = 0; ground = null; drop(); nextAct = state.time + 12; }
      else {
        ground = live;
        const d = r.fx - feetX(); r.v = damp(r.v, Math.min(0.75 * innerHeight / 5.6, 10 + Math.abs(d) * 2), 6, dt);
        const s = Math.min(Math.abs(d), r.v * dt), t = toPos(feetX() + Math.sign(d) * s, live.y);
        place(t.x, t.y); dir = Math.abs(d) > 6 ? Math.sign(d) : 0;
        if (Math.abs(d) < 0.8 || r.t > 20) finish();
      }
    } else if (r.kind === 'leap') {
      const u = clamp((r.t - r.delay) / r.dur, 0, 1), e = u * u * (3 - 2 * u);
      const live = plats.find(q => q.id === r.plat.id && Math.abs((q.x2 - q.x1) - (r.plat.x2 - r.plat.x1)) < 12) || r.plat;
      const x = r.from.x + (r.fx - r.from.x) * e, y = r.from.y + (live.y - r.from.y) * (live.y > r.from.y ? u * u : u * (2 - u)) - Math.sin(Math.PI * u) * r.arc;
      const t = toPos(x, u === 1 ? live.y : y); place(t.x, t.y);
      dir = Math.abs(r.fx - r.from.x) > 30 ? Math.sign(r.fx - r.from.x) : 0;
      if (u === 1) { ground = live; vfx.burst('sparkle', v.set(0, 0.1, 0.4)); finish(); }
    } else {
      const p = r.points[r.i], dx = p.x - pos.x, dy = p.y - pos.y, d = Math.hypot(dx, dy);
      r.v = damp(r.v, r.i === r.points.length - 1 ? Math.min(r.speed, 40 + d * 2.4) : r.speed, 4, dt);
      const s = Math.min(d, r.v * dt);
      if (d > 0.5) { place(pos.x + dx / d * s, pos.y + dy / d * s); dir = Math.abs(dx) > 12 ? Math.sign(dx) : 0; }
      else if (++r.i >= r.points.length) finish();
    }
  } else state.speed = 0;
  faceDir = damp(faceDir, dir, 6, dt);
  rig.rotation.y = faceDir * 1.05;   // turns to face travel, still showing his face
  if (state.time > nextPoll) { nextPoll = state.time + (ground && ground.id !== FLOOR || route ? 0.05 : 0.5); poll(); }
}

// ---------- director ----------
const IDLE_POOL = ['mango', 'butterfly', 'rooster', 'rain', 'feed', 'meditate', 'veldrill', 'dance', 'fly', 'race', ...SHOWS];
let lastAct = '', upcoming = '', bag = [];
// Every activity gets its turn before one repeats.
const nextFromPool = () => { if (!bag.length) bag = [...IDLE_POOL, ...(festive ? ['newyear'] : [])].sort(() => Math.random() - 0.5); return bag.pop(); };
function direct() {
  const t = state.time;
  for (let i = timers.length - 1; i >= 0; i--) if (timers[i] && t >= timers[i].at) timers.splice(i, 1)[0].fn();
  if (t > modeUntil) setMode('idle');
  state.fan = fanOpen && state.mode !== 'walk' && state.mode !== 'fly' && state.mode !== 'sleep' ? 1 : 0;
  if (bubble.classList.contains('on') && t > bubbleUntil) bubble.classList.remove('on');
  if (dragging) return;
  if (blessWanted && !route && ground) beginBless();
  if (blessing && t > blessDeadline) endActivity();
  if (waterWanted && !act && !route) { waterWanted = false; startActivity('water'); }
  if (giftWanted && !act && !route && ground) { giftWanted = false; startActivity('newyear'); }
  if (away) return;
  if (t - workStart > 3000 && !route && !blessing) { workStart = t; if (quiet || !talk) say('rest'); else care('rest'); }
  if (!act && !quiet && !upcoming && t > nextAct - 6) {
    // Every other activity is wandering over the open windows.
    upcoming = lastAct === 'explore' ? nextFromPool() : 'explore';
    if (SHOWS.includes(upcoming)) ready(upcoming);
  }
  if (!act && !quiet && upcoming && t > nextAct) {
    lastAct = upcoming; upcoming = ''; startActivity(lastAct);
  }
  if (!act && t > nextTalk) { nextTalk = t + rand(480, 900); if (!quiet && talk) care('care'); }
}

// ---------- commands ----------
function command(c) {
  if (typeof c !== 'string') return;
  if (c === 'bless') bless();
  else if (c === 'vel') velLight();
  else if (c === 'fan') toggleFan();
  else if (c === 'sleep') { endActivity(); away = true; setMode('sleep'); }
  else if (c === 'water') waterWanted = true;   // waits until he has finished what he is doing
  else if (c.startsWith('lang:')) lang = c.slice(5);
  else if (c === 'updated') updated = true;
  else if (/^(ready|soon|countdown|newyear|festive):/.test(c)) {
    const [kind, y, s] = c.split(':'); if (+y) year = +y;
    if (kind === 'festive') festive = +y > 0;
    else if (kind === 'newyear') { giftWanted = true; ready('newyear'); }
    else if (!dragging) {
      // Just before midnight he comes down and waits. If he was asleep, he goes back to sleep afterwards.
      dozing = dozing || away; wake();
      if (kind === 'ready') { endActivity(); nextAct = nextTalk = state.time + 90; ready('countdown').then(() => ready('newyear')); }
      else if (kind === 'soon') { endActivity(); nextAct = nextTalk = state.time + 90; murugan.play('wave'); say('countdown'); }
      else { counted = performance.now() - s * 1000; startActivity('countdown'); }
    }
  }
  else if (c === 'returned') returned = true;
  else if (c === 'mute') { audio.setMuted(!audio.muted); desktop?.reportMuted?.(audio.muted); }
  else if (c === 'quiet:on') { quiet = true; if (act) endActivity(); }
  else if (c === 'quiet:off') quiet = false;
  else if (c === 'talk:on') talk = true;
  else if (c === 'talk:off') { talk = false; bubble.classList.remove('on'); }
  else if (c === 'away') { endActivity(); say('away'); away = true; setMode('sleep'); }
  else if (c === 'back') {
    dozing = false;
    if (!away) return;
    away = false; workStart = state.time;
    if (quiet || !talk) { setMode('idle'); murugan.play('wave'); say('back'); } else care('back');
  } else if (['mango', 'race', 'butterfly', 'rooster', 'meditate', 'rain', 'veldrill', 'feed', 'fly', 'dance', 'explore', ...SHOWS].includes(c)) startActivity(c);
}
desktop?.onCommand(command);
desktop?.reportMuted?.(audio.muted);
desktop?.onName?.(n => { name = n || ''; murugan.play('wave'); say('hello'); });

// ---------- pointer ----------
const ray = new THREE.Raycaster(), ndc = new THREE.Vector2();
let through = null, down = null, clickTimer = 0, px = -1, py = -1, pointerSeen = -99;
const setThrough = on => { if (on !== through) { through = on; desktop?.setClickThrough(on); } };
const isUnder = (o, g) => { for (; o; o = o.parent) if (o === g) return true; return false; };
function pickPart(x, y) {
  ndc.set(x / innerWidth * 2 - 1, 1 - y / innerHeight * 2); ray.setFromCamera(ndc, camera);
  const hit = ray.intersectObject(rig, true)[0];
  return !hit ? null : isUnder(hit.object, murugan.group) ? 'murugan' : 'peacock';
}
let hot = null, pickDue = false;
addEventListener('mousemove', e => {
  px = e.clientX; py = e.clientY; pointerSeen = state.time; pickDue = true;
  if (!down) return;
  const dx = e.screenX - down.sx, dy = e.screenY - down.sy;
  if (!dragging && Math.hypot(e.screenX - down.x0, e.screenY - down.y0) > 5) {
    dragging = true; wake(); endActivity(); setMode('fly'); canvas.classList.add('drag'); audio.play('flutter'); say('carry');
  }
  if (dragging) { place(pos.x + dx, pos.y + dy); down.sx = e.screenX; down.sy = e.screenY; }
});
canvas.addEventListener('pointerdown', e => {
  if (e.button !== 0) return;
  const part = pickPart(e.clientX, e.clientY); if (!part) return;
  canvas.setPointerCapture(e.pointerId);
  down = { part, x0: e.screenX, y0: e.screenY, sx: e.screenX, sy: e.screenY };
});
function release(e) {
  if (!down) return; const { part } = down; down = null; canvas.classList.remove('drag');
  if (dragging) { dragging = false; setMode('idle'); ground = null; drop(); nextAct = state.time + 30; return; }
  if (e.type === 'pointercancel') return;
  if (part === 'peacock') return toggleFan();
  if (clickTimer) { clearTimeout(clickTimer); clickTimer = 0; velLight(); }
  else clickTimer = setTimeout(() => { clickTimer = 0; bless(); }, 260);
}
canvas.addEventListener('pointerup', release); canvas.addEventListener('pointercancel', release);
addEventListener('contextmenu', e => { e.preventDefault(); desktop?.showMenu(); });
document.addEventListener('mouseleave', () => { if (!down) { hot = null; setThrough(true); } });

// ---------- loop ----------
let lookX = 0, lookY = 0, prev = performance.now(), acc = 0;
let beatAt = 0, faults = 0;
// A graphics reset leaves an empty window, so a fresh page is asked for at once.
canvas.addEventListener('webglcontextlost', e => { e.preventDefault(); desktop?.trouble?.('graphics lost'); });
function frame(now) {
  requestAnimationFrame(frame);
  try { step(now); faults = Math.max(0, faults - 0.01); } catch (e) {
    console.error(e);
    // One bad moment ends the activity; a lasting fault gets a fresh page.
    if (++faults > 20) { faults = -1e9; desktop?.trouble?.(`error: ${e?.message}`); } else try { endActivity(); } catch { /* reported above */ }
  }
}
function step(now) {
  acc += now - prev; prev = now;
  // About 20 fps asleep, 30 while he only stands there, 60 for everything else.
  const calm = state.mode === 'idle' && !act && !route && !down && state.mount === 0 && state.time > bubbleUntil && state.time - pointerSeen > 4;
  const minStep = state.mode === 'sleep' ? 48 : calm ? 31 : 15;
  if (acc < minStep) return;
  const dt = Math.min(acc / 1000, 0.05); acc = 0;
  state.time += dt;
  if (pickDue && !down) {
    pickDue = false; hot = pickPart(px, py); setThrough(!hot); canvas.classList.toggle('hot', !!hot);
  }
  const f = props.focus || shows.focus;
  if (f) { lookX = clamp(f.x / 1.6, -1, 1); lookY = clamp((f.y - 1.9) / 1.4, -1, 1); }
  else if (state.time - pointerSeen < 4) { lookX = clamp((px / innerWidth - 0.5) * 2.4, -1, 1); lookY = clamp((0.45 - py / innerHeight) * 2.2, -1, 1); }
  else { lookX = Math.sin(state.time * 0.31) * 0.35; lookY = Math.sin(state.time * 0.23) * 0.12; }
  state.look.x = damp(state.look.x, lookX, 5, dt); state.look.y = damp(state.look.y, lookY, 5, dt);
  murugan.mouth.getWorldPosition(mouth);
  direct(); stepRoute(dt);
  peacock.update(state.mode === 'walk' ? dt * 2.1 : dt, state); stage(dt); murugan.update(dt, state); vfx.update(dt, state); props.update(dt, state); shows.update(dt, state);
  renderer.render(scene, camera);
  if (now - beatAt > 2000 && !renderer.getContext().isContextLost()) {
    const p = murugan.group.position, ok = Number.isFinite(p.x + p.y + p.z + pos.x + pos.y + state.time);
    if (ok) { beatAt = now; desktop?.alive?.(); } else { beatAt = now + 1e9; desktop?.trouble?.('lost his place'); }
  }
}

(async () => {
  try { name = (await desktop?.getName?.()) || ''; } catch { name = ''; }
  setThrough(true);
  after(1.2, () => { if (returned) return; murugan.play('wave'); audio.play('bell'); openFan(8); say(festive ? 'newyearHello' : updated ? 'updated' : Math.random() < 0.5 ? 'hello' : greetingKind(new Date().getHours())); });
  requestAnimationFrame(frame);
})();
window.__murugan = { state, command, get act() { return act; }, get blessing() { return blessing; }, care, murugan, get ground() { return ground; }, get plats() { return plats; }, get hooks() { return hooks; }, get swinging() { return swinging; }, get swing() { return swing; }, pos, get name() { return name; } };
