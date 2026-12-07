// Light for a cream carpet: a warm key from above, wide and soft, the only shadow caster, falling off gently towards the screen's edges; a
// bright warm hemisphere; a soft light from behind your seat, so the cards in your hand and the near faces of the pillows aren't grey. On
// Medium and High a reflection environment, made once and never seen, gives the cards' clearcoat and the pillows' sheen something to show.

import { SpotLight, HemisphereLight, DirectionalLight, PMREMGenerator, Object3D } from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { FELT_Y } from '../table/layout.js';

export function addLights(stage, quality) {
  const { scene, renderer } = stage;
  const key = new SpotLight('#ffd2a0', 17, 9, Math.PI * 0.4, 0.9, 1.3);
  key.position.set(0.25, FELT_Y + 2.1, 0.35);
  const target = new Object3D();
  target.position.set(0, FELT_Y, -0.05);
  scene.add(target);
  key.target = target;
  if (quality.shadows > 0) {
    key.castShadow = true;
    key.shadow.mapSize.set(quality.shadows, quality.shadows);
    // The shadow camera covers the play area and the pillows, not the whole cone
    key.shadow.focus = 0.5;
    key.shadow.bias = -0.0003;
    key.shadow.normalBias = 0.003;
    key.shadow.radius = 4;
    key.shadow.camera.near = 1;
    key.shadow.camera.far = 3.4;
  }
  scene.add(key);
  const hemi = new HemisphereLight('#fff1dc', '#a88e6c', 1.15);
  scene.add(hemi);
  const fill = new DirectionalLight('#f4f0ff', 0.75);
  fill.position.set(-0.8, FELT_Y + 2, 3);
  scene.add(fill);
  if (quality.env) {
    const pmrem = new PMREMGenerator(renderer);
    const env = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    scene.environment = env;
    scene.environmentIntensity = 0.22;
    pmrem.dispose();
  }
  return { key, hemi, fill };
}
