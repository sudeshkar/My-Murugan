import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';

export function createRenderer(canvas) {
  const r = new THREE.WebGLRenderer({ canvas, alpha: true, antialias: true, preserveDrawingBuffer: false, powerPreference: 'low-power' });
  r.setClearColor(0x000000, 0);
  r.toneMapping = THREE.NeutralToneMapping;
  r.toneMappingExposure = 1.0;
  return r;
}

export function lightScene(renderer, scene) {
  const pmrem = new THREE.PMREMGenerator(renderer);
  scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
  scene.environmentIntensity = 0.45;
  pmrem.dispose();
  const key = new THREE.DirectionalLight(0xffeedd, 1.8); key.position.set(2.5, 4, 5);
  const rim = new THREE.DirectionalLight(0x8fd8ff, 1.8); rim.position.set(-3, 3, -4);
  const fill = new THREE.HemisphereLight(0xfff4e0, 0x7a5040, 0.5);
  scene.add(key, rim, fill);
}
