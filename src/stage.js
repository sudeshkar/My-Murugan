// Preview stage: renders a contact sheet of a module at fixed simulated times.
import * as THREE from 'three';
import { createRenderer, lightScene } from './lighting.js';

const CAMS = {
  front: [[0, 1.6, 7.5], [0, 1.35, 0]], side: [[7.5, 1.6, 0], [0, 1.35, 0]],
  back: [[0, 1.8, -7.5], [0, 1.35, 0]], three: [[4.2, 2.3, 6], [0, 1.35, 0]],
  face: [[0.35, 1.45, 2.4], [0, 1.4, 0]], body: [[0.5, 0.8, 2.6], [0, 0.6, 0]], head: [[1.5, 1.6, 2.6], [0, 1.25, 0.6]],
};

window.renderSheet = async ({ subject, shots, size = 480, bg = '#56616e' }) => {
  const canvas = document.createElement('canvas');
  const renderer = createRenderer(canvas);
  renderer.setSize(size, size, false);
  const cols = Math.min(3, shots.length), rows = Math.ceil(shots.length / cols);
  const sheet = document.createElement('canvas');
  sheet.width = cols * size; sheet.height = rows * size;
  const g = sheet.getContext('2d');
  g.fillStyle = bg; g.fillRect(0, 0, sheet.width, sheet.height);
  const stats = [];
  for (let i = 0; i < shots.length; i++) {
    const [cam = 'three', mode = 'idle', t = '1', fan = '0', action = '', ride = '', at = ''] = shots[i].split(':');
    const scene = new THREE.Scene(); lightScene(renderer, scene);
    const state = { time: 0, mode, fan: +fan, look: { x: 0, y: 0 }, mount: ride ? 1 : 0, speed: mode === 'walk' || mode === 'fly' ? 1 : 0 };
    const parts = []; let peacock, murugan, vfx, props;
    if (subject === 'peacock' || subject === 'all') { peacock = (await import('./peacock.js')).createPeacock(); scene.add(peacock.group); parts.push(peacock); }
    if (subject === 'murugan' || subject === 'all') {
      murugan = (await import('./murugan.js')).createMurugan();
      if (peacock && ride) peacock.saddle.add(murugan.group);
      else { scene.add(murugan.group); if (ride) murugan.group.position.set(0, 1, -0.05); if (peacock) { murugan.group.position.x = -0.35; peacock.group.scale.setScalar(0.5); peacock.group.position.set(0.85, 0, -0.1); } }
      parts.push(murugan);
    }
    if (subject === 'vfx' || subject === 'all') { vfx = (await import('./vfx.js')).createVfx(scene); vfx.setAura(true); parts.push(vfx); }
    if (subject === 'props' || subject === 'all') { props = (await import('./props.js')).createProps(scene); parts.push(props); }
    const T = +t, dt = 1 / 60, isProp = ['mango', 'butterfly', 'rooster', 'rain', 'feed'].includes(action), fireAt = at ? +at : isProp ? 0 : Math.max(0, T - 0.6); let fired = !action;
    while (state.time < T) {
      state.time += dt;
      if (!fired && state.time >= fireAt) {
        fired = true;
        if (murugan && ['bless', 'vel', 'wave', 'catch', 'eat', 'spin', 'cheer', 'jump'].includes(action)) murugan.play(action);
        if (peacock && ['call', 'hop', 'peck'].includes(action)) peacock.play(action);
        if (murugan && action === 'meditate') murugan.setMeditate(true);
        if (props && isProp) {
          const anchor = (x, y, z) => { const o = new THREE.Object3D(); o.position.set(x, y, z); scene.add(o); return o; };
          props.start(action, { handL: murugan?.handL || anchor(-0.6, 2.1, 0.4), velTip: murugan?.velTip || anchor(0.7, 2.8, 0.2), mouth: new THREE.Vector3(0, 1.75, 0.3), onEvent: e => { console.log('event', action, e, state.time.toFixed(2)); if (murugan && e === 'catch') murugan.play('catch'); } });
        }
        if (vfx) {
          const kind = { bless: 'petals', call: 'feathers' }[action] || action;
          if (['petals', 'sparkle', 'vel', 'feathers', 'om', 'arms', 'item'].includes(kind)) vfx.burst(kind, new THREE.Vector3(0, 2, 0.3));
        }
      }
      for (const p of parts) p.update(dt, state);
    }
    const c = new THREE.PerspectiveCamera(32, 1, 0.1, 50);
    c.position.set(...CAMS[cam][0]); c.lookAt(...CAMS[cam][1]);
    renderer.render(scene, c);
    g.drawImage(canvas, (i % cols) * size, Math.floor(i / cols) * size);
    g.fillStyle = '#fff'; g.font = '14px sans-serif'; g.fillText(shots[i], (i % cols) * size + 8, Math.floor(i / cols) * size + 18);
    stats.push({ shot: shots[i], calls: renderer.info.render.calls, tris: renderer.info.render.triangles });
  }
  return { png: sheet.toDataURL('image/png'), stats };
};

// The swing in the app's view: rows as for the shows, "swing:white:0.3/0.6/2".
// Shows, seen exactly as in the app: its lens, its staging, its look. Each row is "kind[@year[@elapsed]]:background:t/t/t[:stopAt]".
const BACKS = {
  white: g => { g.fillStyle = '#fff'; }, dark: g => { g.fillStyle = '#14161c'; },
  photo: (g, x, y, s) => { const q = g.createLinearGradient(x, y, x + s, y + s); [['#2f6f9e', 0], ['#e9a86b', 0.45], ['#5d7f3c', 0.7], ['#d9d3c0', 1]].forEach(([c, a]) => q.addColorStop(a, c)); g.fillStyle = q; },
};
window.renderShows = async ({ rows, size = 300, stage = 'spots', module = './shows.js' }) => {
  const canvas = document.createElement('canvas'), renderer = createRenderer(canvas); renderer.setSize(size, size, false);
  const plan = rows.map(r => { const [name, bg = 'white', ts = '1', stop = ''] = r.split(':'), [kind, year, from] = name.split('@'); return { kind, year: +year || undefined, from, bg, ts: ts.split('/').map(Number), stop: stop ? +stop : Infinity }; });
  const sheet = document.createElement('canvas'), g = sheet.getContext('2d'); sheet.width = size * Math.max(...plan.map(p => p.ts.length)); sheet.height = size * plan.length;
  const { createShows, SHOW_SPOTS } = await import(module), { createMurugan } = await import('./murugan.js'), { createPeacock } = await import('./peacock.js'), stats = [];
  const camera = new THREE.PerspectiveCamera(18, 1, 0.1, 60), H = 5.6, eye = 1.6, low = -0.16;
  camera.position.set(0, eye, H / 2 / Math.tan(THREE.MathUtils.degToRad(9))); camera.setViewOffset(size, size, 0, -(low + H / 2 - eye) / H * size, size, size); camera.updateProjectionMatrix();
  const damp = THREE.MathUtils.damp, clamp = THREE.MathUtils.clamp;
  for (let row = 0; row < plan.length; row++) {
    const p = plan[row], { year, from } = p, scene = new THREE.Scene(); lightScene(renderer, scene);
    const murugan = createMurugan(), peacock = createPeacock(), shows = createShows(scene), mouth = new THREE.Vector3(), log = []; scene.add(murugan.group, peacock.group); peacock.group.scale.setScalar(0.5);
    const swing = p.kind === 'swing' ? (await import('./swing.js')).createSwing(scene) : null, spare = new THREE.Vector3(); let seated = false;
    const state = { time: 0, mode: 'idle', fan: 1, look: { x: 0, y: 0 }, mount: 0, speed: 0 }, spot = [-0.35, 0, 0.85, -0.1], want = stage === 'spots' && SHOW_SPOTS[p.kind] || [...spot];
    let chain = 0, begun = false, stopped = false, time = 0, cpu = 0, worst = 0, n = 0, calls = 0; const dt = 1 / 60;
    const tick = () => {
      state.time += dt; if (!begun && state.time >= 0.5) { begun = true; shows.start(p.kind, { murugan, peacock, handL: murugan.handL, velTip: murugan.velTip, mouth, year, elapsed: +from || 0, simulated: true, onEvent: e => { log.push(e + '@' + (state.time - 0.5).toFixed(2)); if (e === 'done' && p.kind === 'countdown') chain = 3; } }); }
      if (chain && --chain === 0) shows.start('newyear', { murugan, peacock, handL: murugan.handL, velTip: murugan.velTip, mouth, year, simulated: true, onEvent: e => log.push(e + '@' + (state.time - 0.5).toFixed(2)) });
      if (begun) time = state.time - 0.5; if (!stopped && time >= p.stop) { stopped = true; shows.stop(); }
      const f = shows.focus; state.look.x = damp(state.look.x, f ? clamp(f.x / 1.6, -1, 1) : 0, 5, dt); state.look.y = damp(state.look.y, f ? clamp((f.y - 1.9) / 1.4, -1, 1) : 0, 5, dt);
      for (let i = 0; i < 4; i++) spot[i] = damp(spot[i], shows.active ? want[i] : [-0.35, 0, 0.85, -0.1][i], 5, dt);
      murugan.group.position.set(spot[0], 0, spot[1]); peacock.group.position.set(spot[2], 0, spot[3]);
      if (swing) { swing.show(time > 0 && time < p.stop); swing.update(dt, state); if (time > 0.5 && !seated) { seated = true; murugan.setPose('swing'); swing.kick(); } swing.group.updateMatrixWorld(true); for (const [o, x] of [[murugan, -0.42], [peacock, 0.55]]) { o.group.position.copy(swing.seat.localToWorld(spare.set(x, 0, 0))); o.group.rotation.z = swing.sway; } }
      scene.updateMatrixWorld();
      peacock.update(dt, state); murugan.update(dt, state); const a = performance.now(); shows.update(dt, state); const b = performance.now() - a; cpu += b; n++; if (time > 0.2) worst = Math.max(worst, b);
    };
    for (let i = 0; i < p.ts.length; i++) {
      while (time < p.ts[i]) tick();
      renderer.render(scene, camera); calls = Math.max(calls, renderer.info.render.calls);
      BACKS[p.bg](g, i * size, row * size, size); g.fillRect(i * size, row * size, size, size); g.drawImage(canvas, i * size, row * size);
      g.fillStyle = p.bg === 'dark' ? '#aaa' : '#444'; g.font = '12px sans-serif'; g.fillText(p.kind + ' ' + p.ts[i], i * size + 6, row * size + 14);
    }
    stats.push({ row: rows[row], calls, tris: renderer.info.render.triangles, cpuMs: +(cpu / n).toFixed(3), worstMs: +worst.toFixed(2), log: log.join(' ') });
  }
  return { png: sheet.toDataURL('image/png'), stats };
};

// The countdown against the real clock, with only a few slow frames a second: [event, seconds since midnight minus ten].
window.checkClock = async ({ from = 0, every = 330, freeze = 0 }) => {
  const { createShows } = await import('./shows.js'), { createMurugan } = await import('./murugan.js'), scene = new THREE.Scene(), A = createMurugan(), shows = createShows(scene), log = [], t0 = performance.now() - from * 1000, now = () => +((performance.now() - t0) / 1000).toFixed(2); let done = false, last = performance.now(), n = 0; const state = { time: 0, mode: 'idle', fan: 1, look: { x: 0, y: 0 }, mount: 0, speed: 0 };
  shows.start('countdown', { murugan: A, handL: A.handL, velTip: A.velTip, mouth: new THREE.Vector3(), elapsed: from, onEvent: e => { log.push(e + '@' + now()); done ||= e === 'done'; } });
  while (!done && now() < 14) { await new Promise(r => setTimeout(r, freeze && ++n === 6 ? freeze : every)); const p = performance.now(), dt = Math.min(0.05, (p - last) / 1000); last = p; state.time += dt; A.update(dt, state); shows.update(dt, state); }
  return log.join(' ');
};

// Stops every show at several moments and compares him with a twin who never took part; also measures the cost of a frame.
window.checkShows = async ({ rows, size = 700 }) => {
  const canvas = document.createElement('canvas'), renderer = createRenderer(canvas); renderer.setSize(size, size, false); const gl = renderer.getContext(), px = new Uint8Array(4), out = [];
  const { createShows, SHOWS } = await import('./shows.js'), { createMurugan } = await import('./murugan.js'), { createPeacock } = await import('./peacock.js'), dt = 1 / 60;
  const camera = new THREE.PerspectiveCamera(18, 1, 0.1, 60); camera.position.set(0, 1.6, 17.68); camera.setViewOffset(size, size, 0, -1.04 / 5.6 * size, size, size);
  const snap = m => { m.group.updateMatrixWorld(true); const a = []; m.group.traverse(o => { a.push(...o.matrixWorld.elements); if (o.morphTargetInfluences) a.push(...o.morphTargetInfluences); }); return a; };
  const apart = (a, b) => { let d = a.length === b.length ? 0 : 99; for (let i = 0; i < a.length; i++) d = Math.max(d, Math.abs(a[i] - b[i])); return d; };
  for (const kind of rows.filter(k => SHOWS.includes(k) || k === 'countdown' || k === 'newyear')) {
    const scene = new THREE.Scene(); lightScene(renderer, scene); const peacock = createPeacock(); peacock.group.scale.setScalar(0.5); peacock.group.position.set(0.85, 0, -0.1); scene.add(peacock.group);
    const A = createMurugan(), B = createMurugan(), shows = createShows(scene); A.group.position.x = B.group.position.x = -0.35; scene.add(A.group); let doneLate = 0; const res = [];
    const cost = n => { const t = []; for (let i = 0; i < n; i++) { const a = performance.now(); one(); renderer.render(scene, camera); gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px); t.push(performance.now() - a); } t.sort((x, y) => x - y); return [t[n >> 1], t[Math.floor(n * 0.95)]].map(v => +v.toFixed(2)); };
    // the same moment drawn with and without the show, in turn, so a slow spell hits both
    const draw = () => { const a = performance.now(); renderer.render(scene, camera); gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px); return performance.now() - a; }, pair = { on: [], off: [], calls: 0 };
    const both = () => { one(); const parts = scene.children.filter(o => /^shows-/.test(o.name) && o.visible); draw(); pair.on.push(draw()); pair.calls = Math.max(pair.calls, renderer.info.render.calls); for (const o of parts) o.visible = false; draw(); pair.off.push(draw()); for (const o of parts) o.visible = true; };
    const state = { time: 0, mode: 'idle', fan: 1, look: { x: 0, y: 0 }, mount: 0, speed: 0 }, tip = new THREE.Vector3(), was = new THREE.Vector3(); let jump = 0;
    const one = () => { state.time += dt; const f = shows.focus; state.look.x += ((f ? Math.max(-1, Math.min(1, f.x / 1.6)) : 0) - state.look.x) * 0.08; state.look.y += ((f ? Math.max(-1, Math.min(1, (f.y - 1.9) / 1.4)) : 0) - state.look.y) * 0.08;
      peacock.update(dt, state); A.update(dt, state); B.update(dt, state); scene.updateMatrixWorld(); shows.update(dt, state); A.velTip.getWorldPosition(tip); if (was.lengthSq()) jump = Math.max(jump, tip.distanceTo(was)); was.copy(tip); };
    const go = s => { for (let i = 0; i < s * 60; i++) one(); };
    go(1); cost(30); const c0 = renderer.info.render.calls, info = gl.getExtension('WEBGL_debug_renderer_info'); const mem = () => renderer.info.memory.geometries + '/' + renderer.info.memory.textures;
    for (const at of [0.35 + Math.random(), 2 + Math.random() * 2, 4.7 + Math.random() * 0.6, 5.4 + Math.random() * 3, 9 + Math.random() * 2, 11 + Math.random() * 2.5, ...(kind === 'newyear' ? [4.3 + Math.random() * 0.3, 14 + Math.random() * 3, 18.2 + Math.random(), 20 + Math.random() * 3] : [])].filter(at => kind !== 'countdown' || at < 10.2)) {
      shows.start(kind, { murugan: A, peacock, handL: A.handL, velTip: A.velTip, mouth: tip, simulated: true, onEvent: e => { if (e === 'done') doneLate++; } }); go(at); shows.stop(); const after = shows.active; jump = 0; go(0.5); const j = jump; go(3); const d = apart(snap(A), snap(B)); go(3); const d2 = apart(snap(A), snap(B));
      let seen = 0; scene.traverse(o => { if (/^shows-/.test(o.name) && o.visible) seen++; }); res.push([at.toFixed(2), 'after 3.5 s ' + d.toExponential(1), 'after 6.5 s ' + d2.toExponential(1), 'vel step ' + j.toFixed(2), after === null && !seen ? 'clean' : 'LEFT ' + seen].join(', '));
    }
    let ends = 0; shows.start(kind, { murugan: A, peacock, handL: A.handL, velTip: A.velTip, mouth: tip, simulated: true, onEvent: e => { if (e === 'done') ends++; } }); go(1);
    while (shows.active) { both(); go(0.05); } const pick = (a, q) => +a.sort((x, y) => x - y)[Math.floor(a.length * q)].toFixed(2);
    go(4); const end = apart(snap(A), snap(B));
    out.push({ kind, stops: res, doneAfterStop: doneLate, done: ends, afterWholeShow: end.toExponential(1), without: [pick(pair.off, 0.5), pick(pair.off, 0.95)], withShow: [pick(pair.on, 0.5), pick(pair.on, 0.95)], calls: c0 + ' -> ' + pair.calls, gpu: gl.getParameter(info.UNMASKED_RENDERER_WEBGL), memory: mem() });
  }
  return { png: canvas.toDataURL('image/png'), stats: out };
};
