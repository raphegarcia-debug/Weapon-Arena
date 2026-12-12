// 3D preview scene for the customization screen: two rotating fighters on
// pedestals, rendered into the main WebGL canvas while the customize menu is
// open (the game scene is not drawn at that time).

import * as THREE from 'three';
import { buildCharacter } from '../entities/character.js';

export function createPreviewScene() {
  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0x14100c);

  const camera = new THREE.PerspectiveCamera(38, 1, 0.1, 60);
  camera.position.set(0, 2.0, 6.4);
  camera.lookAt(0, 0.95, 0);

  // Warm arena lighting: soft fill, a key light and a rim from behind.
  scene.add(new THREE.HemisphereLight(0xfff2dd, 0x2a2018, 1.15));
  const key = new THREE.DirectionalLight(0xffffff, 2.1);
  key.position.set(3, 5, 4);
  scene.add(key);
  const rim = new THREE.PointLight(0xffb066, 24, 14);
  rim.position.set(-3.5, 2.6, -2.5);
  scene.add(rim);

  // Floor disc and one pedestal per fighter.
  const floor = new THREE.Mesh(
    new THREE.CircleGeometry(6, 40),
    new THREE.MeshStandardMaterial({ color: 0x241c14, roughness: 0.9 })
  );
  floor.rotation.x = -Math.PI / 2;
  scene.add(floor);

  const fighters = [0, 1].map((index) => {
    const holder = new THREE.Group();
    // Kept well inside the middle of the screen, clear of the side panels.
    holder.position.set(index === 0 ? -1.25 : 1.25, 0, 0);
    scene.add(holder);

    const pedestal = new THREE.Mesh(
      new THREE.CylinderGeometry(0.8, 0.9, 0.12, 24),
      new THREE.MeshStandardMaterial({ color: 0x3a2d20, roughness: 0.8 })
    );
    pedestal.position.y = 0.06;
    holder.add(pedestal);

    // Pedestal ring in the chosen dropped-weapon outline color.
    const ringMaterial = new THREE.MeshBasicMaterial({ color: 0xff4d4d });
    const ring = new THREE.Mesh(new THREE.TorusGeometry(0.84, 0.03, 8, 32), ringMaterial);
    ring.rotation.x = Math.PI / 2;
    ring.position.y = 0.13;
    holder.add(ring);

    // Mini health bar above the head, in the chosen health bar color.
    const barFillMaterial = new THREE.MeshBasicMaterial({ color: 0xff4d4d });
    const barBack = new THREE.Mesh(new THREE.PlaneGeometry(0.9, 0.12), new THREE.MeshBasicMaterial({ color: 0x140f0a }));
    const barFill = new THREE.Mesh(new THREE.PlaneGeometry(0.84, 0.07), barFillMaterial);
    barFill.position.z = 0.002;
    const bar = new THREE.Group();
    bar.add(barBack, barFill);
    bar.position.y = 2.25;
    holder.add(bar);

    const stage = new THREE.Group();
    stage.position.y = 0.12;
    holder.add(stage);

    return { holder, stage, rig: null, ringMaterial, barFillMaterial };
  });

  let elapsed = 0;

  // Rebuild one or both fighters after a customization change.
  function setLooks(looks) {
    fighters.forEach((fighter, index) => {
      if (fighter.rig) fighter.stage.remove(fighter.rig.group);
      fighter.rig = buildCharacter(looks[index]);
      fighter.stage.add(fighter.rig.group);
      // The identity colors update live too.
      fighter.ringMaterial.color.set(looks[index].weaponColor);
      fighter.barFillMaterial.color.set(looks[index].healthColor);
    });
  }

  // Turntable: gently swing each fighter so the front stays readable.
  function update(dt) {
    elapsed += dt;
    fighters.forEach((fighter, index) => {
      const offset = index * Math.PI;
      fighter.stage.rotation.y = Math.sin(elapsed * 0.8 + offset) * 0.75;
    });
  }

  // Show one or both fighters. With one (boss mode) it stands centered.
  function setVisible(count) {
    fighters.forEach((fighter, index) => {
      fighter.holder.visible = index < count;
      fighter.holder.position.x = count === 1 ? 0 : index === 0 ? -1.25 : 1.25;
    });
  }

  function resize(aspect) {
    camera.aspect = aspect;
    camera.updateProjectionMatrix();
  }

  return { scene, camera, setLooks, setVisible, update, resize };
}
