// Fallen fighters from earlier rounds, with a low-quality blood puddle.
// Living players can shove the corpse (and its blood) around the floor.

import * as THREE from 'three';
import { buildCharacter } from './character.js';

const GLOBAL = GAME_CONFIG.global;

// A cheap outline: a slightly bigger back-face copy of every mesh, in the
// given color. Added when both fighters share a skin color so you can still
// tell whose corpse is whose (P1 light red, P2 light blue).
function addOutline(root, colorHex) {
  const material = new THREE.MeshBasicMaterial({ color: colorHex, side: THREE.BackSide });
  const clones = [];
  root.traverse((child) => {
    if (!child.isMesh) return;
    const clone = new THREE.Mesh(child.geometry, material);
    clone.position.copy(child.position);
    clone.rotation.copy(child.rotation);
    clone.scale.copy(child.scale).multiplyScalar(1.06);
    clones.push({ parent: child.parent, clone });
  });
  for (const { parent, clone } of clones) parent.add(clone);
}

export function createCorpseSystem(scene) {
  const group = new THREE.Group();
  scene.add(group);
  const corpses = [];
  // Everything permanent on the floor, in creation order (corpses and blood).
  const debris = [];
  let limit = Infinity; // main sets it from the settings

  // look: the loser's resolved cosmetic look, so the corpse matches the avatar.
  // outlineColor: marker color when both fighters look the same, else null.
  // scale: the fighter's size (bosses are bigger than players).
  function spawn(x, z, look, outlineColor = null, scale = 1) {
    // A limit of 0 means no corpses at all.
    if (limit <= 0) return;
    const node = new THREE.Group();
    node.position.set(x, 0, z);

    // The fallen fighter, lying flat on its back.
    const character = buildCharacter(look);
    character.group.rotation.x = -Math.PI / 2;
    character.group.position.y = 0.16;
    // Bosses are scaled up: their corpse matches.
    character.group.scale.setScalar(scale);
    node.add(character.group);
    if (outlineColor) addOutline(character.group, outlineColor);

    // Blood puddle: a few flattened dark-red blobs under the body that stay
    // where they fell.
    const bloodGroup = new THREE.Group();
    bloodGroup.position.set(x, 0, z - 0.8);
    group.add(bloodGroup);

    const blood = new THREE.MeshStandardMaterial({ color: 0x5a0d08, roughness: 0.9 });
    for (let i = 0; i < 5; i += 1) {
      const blob = new THREE.Mesh(new THREE.SphereGeometry(0.2 + Math.random() * 0.25, 8, 6), blood);
      blob.scale.y = 0.05;
      blob.position.set((Math.random() - 0.5) * 1.2, 0.02, (Math.random() - 0.5) * 1.6);
      bloodGroup.add(blob);
    }

    group.add(node);
    const entry = { node, blood: bloodGroup, vx: 0, vz: 0 };
    corpses.push(entry);
    // Corpses and permanent blood share one limit: the oldest goes first.
    debris.push({
      remove: () => {
        const index = corpses.indexOf(entry);
        if (index === -1) return;
        corpses.splice(index, 1);
        group.remove(entry.node);
        group.remove(entry.blood);
        entry.node.traverse((child) => {
          if (child.isMesh) { child.geometry.dispose(); child.material.dispose(); }
        });
        entry.blood.traverse((child) => {
          if (child.isMesh) { child.geometry.dispose(); child.material.dispose(); }
        });
      },
    });
    trimDebris();
  }

  // How many corpses / permanent blood marks may exist (0 = none).
  function setLimit(value) {
    limit = Math.max(0, value);
    trimDebris();
  }

  // Extra permanent debris (the amputation blood) counts toward the same limit.
  function addExtra(removeFn) {
    if (limit <= 0) { removeFn(); return; }
    debris.push({ remove: removeFn });
    trimDebris();
  }

  function trimDebris() {
    while (debris.length > limit) debris.shift().remove();
  }

  function update(dt, players, bounds) {
    for (const corpse of corpses) {
      const node = corpse.node;

      // Being walked into shoves it along, and it keeps sliding briefly.
      for (const player of players) {
        if (player.isKo()) continue;
        const dx = node.position.x - player.root.position.x;
        const dz = node.position.z - player.root.position.z;
        const distance = Math.hypot(dx, dz);
        const minDistance = GLOBAL.playerRadius * 2.2;
        if (distance < minDistance && distance > 1e-4) {
          const push = minDistance - distance;
          node.position.x += (dx / distance) * push;
          node.position.z += (dz / distance) * push;
          corpse.vx = (dx / distance) * 2.5;
          corpse.vz = (dz / distance) * 2.5;
        }
      }

      // Slide with friction.
      node.position.x += corpse.vx * dt;
      node.position.z += corpse.vz * dt;
      const damping = Math.pow(0.02, dt);
      corpse.vx *= damping;
      corpse.vz *= damping;

      // Stay inside the walls.
      const limitX = bounds.halfWidth - 0.6;
      const limitZ = bounds.halfDepth - 0.6;
      node.position.x = THREE.MathUtils.clamp(node.position.x, -limitX, limitX);
      node.position.z = THREE.MathUtils.clamp(node.position.z, -limitZ, limitZ);
    }
  }

  function clear() {
    for (const item of debris) item.remove();
    debris.length = 0;
    corpses.length = 0;
  }

  return { spawn, update, clear, setLimit, addExtra, corpses };
}
