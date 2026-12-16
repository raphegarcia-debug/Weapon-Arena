// Thrown weapons lying on the ground until someone picks them up.
// Walking within the pickup radius grabs them automatically.

import * as THREE from 'three';
import { buildWeaponModel } from './weaponModels.js';

const GLOBAL = GAME_CONFIG.global;

// Inverted-hull outline in a flat color, matching the in-flight weapon look.
// Added to every dropped weapon so its owner color stays readable on the floor.
function addOutline(model, color) {
  const meshes = [];
  model.traverse((child) => {
    if (child.isMesh) meshes.push(child);
  });
  const material = new THREE.MeshBasicMaterial({ color, side: THREE.BackSide, transparent: true, opacity: 0.9 });
  for (const mesh of meshes) {
    const outline = new THREE.Mesh(mesh.geometry, material);
    outline.scale.multiplyScalar(1.15);
    mesh.add(outline);
  }
}

export function createPickupSystem(scene) {
  const group = new THREE.Group();
  scene.add(group);

  const list = [];

  // data: whatever the game needs to restore (e.g. { hand, weaponId })
  function spawn(x, z, data, color = 0xe63946) {
    // Dropped weapons show their owner's chosen identity color (weaponColor),
    // so skins and outfits never make two fighters' weapons ambiguous.
    const identityColor = data.owner && data.owner.getLook
      ? data.owner.getLook().weaponColor
      : color;

    // Upright holder: the weapon may lie flat, the beacon must stay vertical.
    const node = new THREE.Group();
    // A weapon stuck in the wall hangs where it hit; normal drops lie low.
    const baseY = data.stuck ? (data.stuckY !== undefined ? data.stuckY : 1.0) : 0.12;
    node.position.set(x, baseY, z);
    if (data.stuck && data.stuckDirection) {
      node.rotation.y = Math.atan2(data.stuckDirection.x, data.stuckDirection.z);
    }

    // A severed limb gets its own model.
    const modelId = data.limb ? (data.limb === 'arm' ? 'limbArm' : 'limbLeg') : (data.weaponId || 'swords');
    const model = buildWeaponModel(modelId, identityColor);
    // Lay it flat on the floor: the star is built upright, the rest lie ahead.
    if (data.weaponId === 'shurikens') model.rotation.x = -Math.PI / 2;
    if (!data.stuck) model.rotation.y = Math.random() * Math.PI * 2;
    else {
      // Stuck in the wall: push the model back by its own length so its tip
      // touches the wall. A fixed offset left short weapons (the chakram)
      // floating far away from it.
      const size = new THREE.Box3().setFromObject(model);
      model.position.z = -size.max.z;
    }
    node.add(model);
    // The same outline the weapon had in flight (fixed for stuck weapons).
    addOutline(model, identityColor);

    // Highlight in the owner's identity colour: emissive lift, floor ring and beacon.
    const ownerColor = new THREE.Color(identityColor);
    model.traverse((child) => {
      if (child.isMesh && child.material && child.material.emissive) {
        child.material.emissive.copy(ownerColor).multiplyScalar(0.4);
      }
    });
    const glow = new THREE.Mesh(
      new THREE.RingGeometry(0.28, 0.46, 24),
      new THREE.MeshBasicMaterial({
        color: identityColor,
        transparent: true,
        opacity: 0.45,
        side: THREE.DoubleSide,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        toneMapped: false,
      })
    );
    glow.rotation.x = -Math.PI / 2;
    glow.position.y = -0.1; // just above the floor
    glow.visible = !data.stuck; // no floor ring for a sword in the wall
    node.add(glow);

    // Tall light beacon drawn on top of everything, so the stands can't hide it.
    const beacon = new THREE.Mesh(
      new THREE.CylinderGeometry(0.04, 0.04, 2.6, 6, 1, true),
      new THREE.MeshBasicMaterial({
        color: identityColor,
        transparent: true,
        opacity: 0.5,
        blending: THREE.AdditiveBlending,
        depthTest: false,
        depthWrite: false,
        toneMapped: false,
      })
    );
    beacon.position.y = data.stuck ? 0.7 : 1.4;
    if (data.stuck) beacon.scale.y = 0.5;
    beacon.renderOrder = 999;
    node.add(beacon);

    group.add(node);
    list.push({ x, z, mesh: node, glow, beacon, data, delay: data.delay || 0, phase: Math.random() * Math.PI * 2 });
  }

  function update(dt, players, onPickup) {
    for (let i = list.length - 1; i >= 0; i -= 1) {
      const pickup = list[i];
      pickup.phase += dt * 2;
      // A dropped weapon can't be grabbed for a moment.
      if (pickup.delay > 0) {
        pickup.delay -= dt;
        continue;
      }
      // Boss drops stay put until the owner claims them with the attack key.
      if (pickup.data.requireKey) {
        // Still animate them, just never auto-pick them up.
        if (!pickup.data.stuck) pickup.mesh.position.y = 0.12 + Math.sin(pickup.phase) * 0.015;
        pickup.glow.material.opacity = 0.3 + Math.abs(Math.sin(pickup.phase)) * 0.25;
        pickup.beacon.material.opacity = 0.35 + Math.abs(Math.sin(pickup.phase * 0.8)) * 0.3;
        continue;
      }
      // Lying down: only a soft glimmer, no spinning. A stuck sword stays put.
      if (!pickup.data.stuck) pickup.mesh.position.y = 0.12 + Math.sin(pickup.phase) * 0.015;
      pickup.glow.material.opacity = 0.3 + Math.abs(Math.sin(pickup.phase)) * 0.25;
      pickup.beacon.material.opacity = 0.35 + Math.abs(Math.sin(pickup.phase * 0.8)) * 0.3;

      for (const player of players) {
        const distance = Math.hypot(
          player.root.position.x - pickup.x,
          player.root.position.z - pickup.z
        );
        if (distance <= GLOBAL.pickupRadius) {
          // Only consume the pickup if the game accepted it (owner check).
          if (onPickup(player, pickup.data) === false) continue;
          group.remove(pickup.mesh);
          list.splice(i, 1);
          break;
        }
      }
    }
  }

  function clear() {
    for (const pickup of list) group.remove(pickup.mesh);
    list.length = 0;
  }

  // Remove every pickup matching a predicate (e.g. a recalled weapon).
  function removeWhere(predicate) {
    for (let i = list.length - 1; i >= 0; i -= 1) {
      if (!predicate(list[i])) continue;
      group.remove(list[i].mesh);
      list.splice(i, 1);
    }
  }

  return { spawn, update, clear, removeWhere, list };
}
