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
