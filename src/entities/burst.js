// Expanding ring bursts shown when a skill fires.
import * as THREE from 'three';

export function createBurstSystem(scene) {
  const group = new THREE.Group();
  scene.add(group);

  const list = [];
  const geometry = new THREE.RingGeometry(0.35, 0.5, 32);

  function spawn(x, z, color = 0xffc86a) {
    const mesh = new THREE.Mesh(
      geometry,
      new THREE.MeshBasicMaterial({
        color,
        transparent: true,
        opacity: 0.8,
        side: THREE.DoubleSide,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        toneMapped: false,
      })
    );
    mesh.rotation.x = -Math.PI / 2;
    mesh.position.set(x, 0.05, z);
    group.add(mesh);
    list.push({ mesh, life: 0.5, max: 0.5 });
  }

  function update(dt) {
    for (let i = list.length - 1; i >= 0; i -= 1) {
      const burst = list[i];
      burst.life -= dt;
      const t = 1 - burst.life / burst.max;
      burst.mesh.scale.setScalar(1 + t * 3);
      burst.mesh.material.opacity = 0.8 * (1 - t);
      if (burst.life <= 0) {
        group.remove(burst.mesh);
        burst.mesh.material.dispose();
        list.splice(i, 1);
      }
    }
  }

  return { spawn, update, list };
}
