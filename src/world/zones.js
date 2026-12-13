// Ground zones: glowing discs that affect anyone standing in them.
// Fire applies Burn, poison adds a stack per second. Milestone 10 extends
// this with ice patches and fire/ice interactions.

import * as THREE from 'three';

const TICK = 1; // seconds between poison stacks

export function createZoneSystem(scene) {
  const group = new THREE.Group();
  scene.add(group);

  const geometry = new THREE.CircleGeometry(1, 32);
  const zones = [];
  // Seconds each player has stood on an ice patch (chill deepens over time).
  const iceExposure = new Map();

  const COLORS = { fire: 0xff7a2a, poison: 0x5fd35f, ice: 0x7fd8f0, mud: 0x6b4a2a, witchPotion: 0x9fe8a0, lightning: 0xbfe8ff };

  function spawn(type, x, z, radius, duration, data = {}) {
    const mesh = new THREE.Mesh(
      geometry,
      new THREE.MeshBasicMaterial({ color: data.color || COLORS[type] || 0xffffff, transparent: true, opacity: 0.32, depthWrite: false })
    );
    mesh.rotation.x = -Math.PI / 2;
    mesh.position.set(x, 0.02, z);
    mesh.scale.setScalar(radius);
    group.add(mesh);
    zones.push({ type, x, z, radius, timeLeft: duration, total: duration, tick: 0, mesh, data });
  }

  function update(dt, players) {
    // Exposure cools off when you step away.
    for (const [player, seconds] of iceExposure) {
      const next = seconds - dt;
      if (next <= 0) iceExposure.delete(player);
      else iceExposure.set(player, next);
    }

    for (let i = zones.length - 1; i >= 0; i -= 1) {
      const zone = zones[i];
      zone.timeLeft -= dt;
      zone.tick += dt;
      const ticking = zone.tick >= TICK;
      if (ticking) zone.tick = 0;

      for (const player of players) {
        if (player.isKo()) continue;
        const distance = Math.hypot(player.root.position.x - zone.x, player.root.position.z - zone.z);
        if (distance > zone.radius) continue;

        if (zone.type === 'fire') {
          player.applyEffect('burn');
          // Fire lights melee weapons (fire only rides melee attacks).
          for (const hand of ['left', 'right']) {
            const id = player.getHandWeaponId(hand);
            const stats = id ? GAME_CONFIG.weapons[id] : null;
            if (stats && stats.category === 'melee') player.setBuff(`ignite:${hand}`, 0.3);
          }
        } else if (zone.type === 'poison' && ticking) {
          player.applyEffect('poison', { stacks: 1 });
        } else if (zone.type === 'ice') {
          // Slippery floor plus a chill that deepens the longer you stand on it:
          // one extra frost stack every 1.5 s, up to 3.
          player.setBuff('iceSlide', 0.15);
          const exposure = (iceExposure.get(player) || 0) + dt;
          iceExposure.set(player, exposure);
          player.applyEffect('frost', { stacks: Math.min(3, 1 + Math.floor(exposure / 1.5)) });
          // The chill coats every weapon (frost works on everything).
          for (const hand of ['left', 'right']) {
            const id = player.getHandWeaponId(hand);
            if (id) player.setBuff(`frostCoat:${hand}`, 0.3);
          }
          // Slippery too: moving across it trips you.
          const iceVelocity = player.getVelocity();
          if (Math.hypot(iceVelocity.x, iceVelocity.z) > 0.5) {
            player.applyControl('knockdown', zone.data.slip || 1);
          }
        } else if (zone.type === 'mud') {
          // Only trips you if you move across it.
          const velocity = player.getVelocity();
          if (Math.hypot(velocity.x, velocity.z) > 0.5) {
            if (player.applyControl('knockdown', zone.data.knockdown || 1)) {
              // Slipping in the mud poisons you.
              player.applyEffect('poison', { stacks: zone.data.poison || 1 });
            }
          }
        } else if (zone.type === 'witchPotion') {
          // Potion puddle: the status applies immediately on contact (no
          // wait for a tick), then keeps refreshing while inside.
          if (!zone.data.hit) zone.data.hit = new Set();
          if (!zone.data.hit.has(player)) {
            zone.data.hit.add(player);
            player.takeDamage(zone.data.damage || 0);
            if (zone.data.kind === 'poison') player.applyEffect('poison', { stacks: 1 });
            else if (zone.data.kind === 'frost') player.applyEffect('frost');
            else if (zone.data.kind === 'stun') player.applyControl('stunned', 0.6);
          }
          if (zone.data.kind === 'poison' && ticking) player.applyEffect('poison', { stacks: 1 });
          else if (zone.data.kind === 'frost' && ticking) player.applyEffect('frost');
        }
      }

      // Lightning: warn, strike, linger.
      if (zone.type === 'lightning') {
        const warnTime = zone.data.warnTime || 0.5;
        const elapsed = zone.total - zone.timeLeft;

        if (!zone.data.struck && elapsed < warnTime) {
          // Warning: the area pulses before the bolt.
          zone.mesh.material.opacity = 0.25 + Math.abs(Math.sin(elapsed * 18)) * 0.4;
        } else if (!zone.data.struck) {
          zone.data.struck = true;

          // The bolt: a jagged stack of glowing segments.
          const bolt = new THREE.Group();
          const boltMaterial = new THREE.MeshBasicMaterial({ color: 0xfff3a0, toneMapped: false });
          for (let s = 0; s < 5; s += 1) {
            const segment = new THREE.Mesh(new THREE.BoxGeometry(0.08, 1.6, 0.08), boltMaterial);
            segment.position.set((Math.random() - 0.5) * 0.3, 0.8 + s * 1.4, (Math.random() - 0.5) * 0.3);
            segment.rotation.z = (Math.random() - 0.5) * 0.5;
            bolt.add(segment);
          }
          bolt.position.set(zone.x, 0, zone.z);
          group.add(bolt);
          zone.data.bolt = bolt;
          zone.data.boltAge = 0;

          // Strike effect: an expanding bright ring.
          const flash = new THREE.Mesh(
            new THREE.RingGeometry(0.4, 0.7, 24),
            new THREE.MeshBasicMaterial({ color: 0xfff3a0, transparent: true, opacity: 0.9, side: THREE.DoubleSide, depthWrite: false, toneMapped: false })
          );
          flash.rotation.x = -Math.PI / 2;
          flash.position.set(zone.x, 0.06, zone.z);
          group.add(flash);
          zone.data.flash = flash;
          zone.data.flashAge = 0;

          // Everyone in the area is hit once (the caster too).
          for (const player of players) {
            if (player.isKo()) continue;
            const distance = Math.hypot(player.root.position.x - zone.x, player.root.position.z - zone.z);
            if (distance > zone.radius) continue;
            // No regular damage: the bolt's whole 5 damage is its shock + frostbite.
            player.applyEffect('shock', { damagePerSecond: zone.data.shockDps, duration: zone.data.shockDuration, breakIce: true });
            player.applyEffect('frostbite', { damagePerSecond: zone.data.frostDps, duration: zone.data.frostDuration, breakIce: true });
          }
        }

        // The bolt flashes, holds 0.25 s, flashes again and vanishes.
        if (zone.data.bolt) {
          zone.data.boltAge += dt;
          const age = zone.data.boltAge;
          const flicker = Math.sin(age * 70) > -0.3;
          zone.data.bolt.visible = age < 0.25 ? flicker : age < 0.4 ? Math.sin(age * 90) > 0.4 : false;
          if (age >= 0.4) {
            group.remove(zone.data.bolt);
            zone.data.bolt = null;
          }
        }
        // The flash expands and fades.
        if (zone.data.flash) {
          zone.data.flashAge += dt;
          const t = Math.min(1, zone.data.flashAge / 0.3);
          zone.data.flash.scale.setScalar(1 + t * 3);
          zone.data.flash.material.opacity = (1 - t) * 0.9;
          if (t >= 1) {
            group.remove(zone.data.flash);
            zone.data.flash.material.dispose();
            zone.data.flash = null;
          }
        }
        // The struck field keeps glowing for the rest of its time.
        if (zone.data.struck) {
          zone.mesh.material.opacity = Math.max(0, zone.timeLeft / (zone.data.areaDuration || 1.5)) * 0.4;
        }
      } else {
        zone.mesh.material.opacity = 0.2 + Math.min(0.15, zone.timeLeft * 0.05);
      }

      if (zone.timeLeft <= 0) {
        if (zone.data.bolt) group.remove(zone.data.bolt);
        if (zone.data.flash) group.remove(zone.data.flash);
        group.remove(zone.mesh);
        zone.mesh.material.dispose();
        zones.splice(i, 1);
      }
    }
  }

  // Remove every ground zone (round reset): patches, puddles, lightning.
  function clear() {
    for (const zone of zones) {
      if (zone.data.bolt) group.remove(zone.data.bolt);
      if (zone.data.flash) group.remove(zone.data.flash);
      group.remove(zone.mesh);
      zone.mesh.material.dispose();
    }
    zones.length = 0;
    iceExposure.clear();
  }

  return { spawn, update, clear, zones };
}
