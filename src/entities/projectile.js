// Projectiles: small flying shapes that travel at the configured speeds,
// optionally arc under gravity, hit the opponent capsule and the arena walls,
// bounce, or stick and become pickups.

import * as THREE from 'three';
import { buildWeaponModel } from './weaponModels.js';

const GLOBAL = GAME_CONFIG.global;
const SPEEDS = GAME_CONFIG.projectileSpeeds;
const LOB_VELOCITY = 3; // initial upward speed of arcing throws

const COLORS = {
  knife: 0xcfd6dd,
  shuriken: 0x9aa4ae,
  snowball: 0xdff2ff,
  dart: 0x9fd6a8,
  arrow: 0xd8c8a0,
  bolt: 0xd8c8a0,
  javelin: 0xb08040,
  chainPull: 0x777777,
  cannonball: 0x333333,
  chainShot: 0x333333,
  mudGlob: 0x6b4a2a,
  torch: 0xffa24d,
};

export function createProjectileSystem(scene) {
  const group = new THREE.Group();
  scene.add(group);

  const list = [];
  const geometry = new THREE.SphereGeometry(1, 8, 6);

  // Thrown weapons reuse their hand models; everything else is a small orb.
  const WEAPON_MODELS = { knife: 'throwingKnives', shuriken: 'shurikens', torch: 'torch', meleeAxe: 'meleeAxe' };

  // Inverted-hull outline in the owner's colour, so it's clear whose weapon it is.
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

  function buildMesh(type, radius, meta = {}) {
    if (type === 'dart') {
      // A small dart: green shaft, steel tip - purple when it is a sleep dart.
      const sleeping = Boolean(meta.sleep);
      const dart = new THREE.Group();
      const shaft = new THREE.Mesh(
        new THREE.CylinderGeometry(0.012, 0.012, 0.24, 5),
        new THREE.MeshStandardMaterial({ color: sleeping ? 0xb07ae8 : 0x9fd6a8, emissive: sleeping ? 0x4a1a6e : 0x1d4a1a })
      );
      shaft.rotation.x = Math.PI / 2;
      dart.add(shaft);
      const tip = new THREE.Mesh(new THREE.ConeGeometry(0.022, 0.07, 5), new THREE.MeshStandardMaterial({ color: 0xcfd6dd }));
      tip.rotation.x = Math.PI / 2;
      tip.position.z = 0.15;
      dart.add(tip);
      return dart;
    }

    if (type === 'arrow' || type === 'bolt') {
      // A slim shaft with a steel head and fletching.
      const long = type === 'arrow';
      const arrow = new THREE.Group();
      const shaft = new THREE.Mesh(
        new THREE.CylinderGeometry(long ? 0.012 : 0.016, long ? 0.012 : 0.016, long ? 0.62 : 0.42, 5),
        new THREE.MeshStandardMaterial({ color: 0xd8c8a0 })
      );
      shaft.rotation.x = Math.PI / 2;
      arrow.add(shaft);
      const head = new THREE.Mesh(
        new THREE.ConeGeometry(long ? 0.035 : 0.045, long ? 0.13 : 0.1, 5),
        new THREE.MeshStandardMaterial({ color: 0xcfd6dd })
      );
      head.rotation.x = Math.PI / 2;
      head.position.z = (long ? 0.62 : 0.42) / 2 + (long ? 0.06 : 0.05);
      arrow.add(head);
      for (const side of [-1, 1]) {
        const fin = new THREE.Mesh(
          new THREE.BoxGeometry(0.004, 0.06, 0.12),
          new THREE.MeshStandardMaterial({ color: 0xf2f2f2 })
        );
        fin.position.set(0, side * 0.035, -(long ? 0.25 : 0.16));
        arrow.add(fin);
      }
      return arrow;
    }

    if (type === 'cannonball') {
      const ball = new THREE.Group();
      ball.add(new THREE.Mesh(
        new THREE.SphereGeometry(0.12, 10, 8),
        new THREE.MeshStandardMaterial({ color: 0x2a2a2a, metalness: 0.8, roughness: 0.35 })
      ));
      return ball;
    }

    if (type === 'chainShot') {
      // Just the chain - the balls are separate projectiles. One unit long so
      // the span code can stretch it exactly between them; bright so it reads.
      const chain = new THREE.Group();
      const linkMat = new THREE.MeshStandardMaterial({ color: 0xb8b8b8, metalness: 0.9, roughness: 0.3, emissive: 0x4a4a4a });
      for (let i = 0; i < 13; i += 1) {
        const link = new THREE.Mesh(new THREE.TorusGeometry(0.045, 0.016, 6, 10), linkMat);
        link.rotation.y = i % 2 ? Math.PI / 2 : 0;
        link.position.z = -0.5 + i * (1 / 12);
        chain.add(link);
      }
      return chain;
    }

    if (type === 'rope') {
      // A hooked rope: frayed line with a steel hook.
      const rope = new THREE.Group();
      const line = new THREE.Mesh(
        new THREE.CylinderGeometry(0.012, 0.012, 0.9, 5),
        new THREE.MeshStandardMaterial({ color: 0x8a6a3a })
      );
      line.rotation.x = Math.PI / 2;
      rope.add(line);
      const hook = new THREE.Mesh(
        new THREE.TorusGeometry(0.05, 0.015, 6, 10),
        new THREE.MeshStandardMaterial({ color: 0xcfd6dd })
      );
      hook.position.z = 0.48;
      rope.add(hook);
      return rope;
    }

    if (type === 'javelin') {
      // A slim thrown spear: long shaft, steel head.
      const javelin = new THREE.Group();
      const shaft = new THREE.Mesh(
        new THREE.CylinderGeometry(0.018, 0.018, 1.1, 6),
        new THREE.MeshStandardMaterial({ color: 0xb08040 })
      );
      shaft.rotation.x = Math.PI / 2;
      javelin.add(shaft);
      const head = new THREE.Mesh(
        new THREE.ConeGeometry(0.05, 0.18, 6),
        new THREE.MeshStandardMaterial({ color: 0xcfd6dd })
      );
      head.rotation.x = Math.PI / 2;
      head.position.z = 0.64;
      javelin.add(head);
      return javelin;
    }

    if (type === 'wandBolt') {
      // Crackling yellow spark.
      const bolt = new THREE.Group();
      bolt.add(new THREE.Mesh(new THREE.OctahedronGeometry(0.1, 0), new THREE.MeshBasicMaterial({ color: 0xffe066, toneMapped: false })));
      for (let i = 0; i < 3; i += 1) {
        const spike = new THREE.Mesh(new THREE.ConeGeometry(0.03, 0.16, 4), new THREE.MeshBasicMaterial({ color: 0xfff3a0, toneMapped: false }));
        const angle = (i / 3) * Math.PI * 2;
        spike.position.set(Math.cos(angle) * 0.09, Math.sin(angle) * 0.09, 0);
        spike.rotation.z = -angle;
        bolt.add(spike);
      }
      return bolt;
    }

    if (type === 'wandSpell') {
      // A blue ice crystal - clearly different from the bolt.
      const spell = new THREE.Group();
      spell.add(new THREE.Mesh(
        new THREE.IcosahedronGeometry(0.14, 0),
        new THREE.MeshStandardMaterial({ color: 0x9fe8ff, emissive: 0x1a4a5e, roughness: 0.1, metalness: 0.2, transparent: true, opacity: 0.9 })
      ));
      return spell;
    }

    // Thrown weapons reuse their hand models; every weapon id has one.
    const modelId = WEAPON_MODELS[type] || (GAME_CONFIG.weapons[type] ? type : null);
    if (modelId) {
      const model = buildWeaponModel(modelId);
      // The potion shows the color of the effect it will leave.
      if (modelId === 'potion' && meta.potionColor) {
        const kindColor = new THREE.Color(meta.potionColor);
        model.traverse((child) => {
          if (child.isMesh && child.material && child.material.color) child.material.color.copy(kindColor);
        });
      }
      // The chakram is already large: keep its pickup size so it does not
      // shrink when it sticks in a wall. Everything else is scaled up for flight.
      model.scale.setScalar(modelId === 'chakram' ? 1 : 1.4);
      // Highlight: a soft emissive lift on every part.
      model.traverse((child) => {
        if (child.isMesh && child.material && child.material.emissive) {
          child.material.emissive.setHex(0x3a332a);
        }
      });
      return model;
    }

    const mesh = new THREE.Mesh(geometry, new THREE.MeshBasicMaterial({ color: COLORS[type] || 0xffffff }));
    mesh.scale.setScalar(Math.max(radius, 0.13));
    return mesh;
  }

  // Horizontal speed so a lob from `fromY` lands at `distance`.
  function lobSpeed(distance, fromY) {
    const g = GLOBAL.gravity;
    const a = g / 2;
    const b = -LOB_VELOCITY;
    const c = 0.15 - fromY;
    const flightTime = (-b + Math.sqrt(b * b - 4 * a * c)) / (2 * a);
    return distance / flightTime;
  }

  // options: type, owner, from, direction, stats, meta, speed, radius,
  //          gravity, bounces, stick, maxDistance, resolve(target), onLand(projectile)
  function spawn(options) {
    const {
      type, owner, from, stats, meta = {}, speed, radius = 0.08, targetPoint,
      gravity = false, bounces = 0, stick = false, maxDistance, resolve, onLand, life, escalate,
      color = 0xffffff, seek = false, seekOwner = false, homing = false, element = null, elementTime = Infinity, pierce = false, spinRate = 0, bonusPerBounce = 0, hitLength = 0, onReturn = null,
    } = options;

    // Direction is fixed at launch: aiming at a point never homes in later.
    let direction = options.direction ? options.direction.clone().normalize() : new THREE.Vector3(0, 0, 1);
    let launchSpeed = speed || SPEEDS[type] || 20;
    if (targetPoint) {
      const dx = targetPoint.x - from.x;
      const dz = targetPoint.z - from.z;
      const distance = Math.hypot(dx, dz) || 1;
      direction = new THREE.Vector3(dx / distance, 0, dz / distance);
      if (gravity) launchSpeed = lobSpeed(distance, from.y);
    }

    const mesh = buildMesh(type, radius, meta);
    addOutline(mesh, color);
    mesh.position.copy(from);
    mesh.rotation.y = Math.atan2(direction.x, direction.z);
    group.add(mesh);

    // The grappling bolt trails a rope back to its owner.
    let tether = null;
    if (type === 'rope') {
      tether = new THREE.Mesh(
        new THREE.CylinderGeometry(0.012, 0.012, 1, 5),
        new THREE.MeshStandardMaterial({ color: 0x8a6a3a })
      );
      group.add(tether);
    }

    const projectile = {
      type, owner, stats, meta, mesh, resolve, onLand,
      position: from.clone(),
      direction,
      speed: launchSpeed,
      baseSpeed: launchSpeed,
      velocityY: gravity ? LOB_VELOCITY : 0,
      gravity,
      radius,
      bounces: bounces || 0,
      stick,
      life: life || Infinity,
      age: 0,
      power: 1,
      hitCooldown: 0,
      keepAlive: false,
      escalate: Boolean(escalate),
      seek: Boolean(seek),
      seekOwner: Boolean(seekOwner),
      returning: false,
      homing: Boolean(homing),
      onReturn,
      // A long weapon's hitbox: it spans hitLength meters from the grip along
      // the flight direction (and travels with the weapon).
      hitLength,
      element,
      elementTime,
      pierce,
      spinRate,
      bonusPerBounce,
      tether,
      distance: 0,
      maxDistance: maxDistance || (stats && stats.range) || 25,
    };
    list.push(projectile);
    return projectile;
  }

  function remove(projectile) {
    // A stuck weapon's mesh was re-parented onto the fighter it hit, so it
    // must be detached from wherever it is (or it survived the round).
    projectile.mesh.removeFromParent();
    group.remove(projectile.mesh);
    if (projectile.tether) group.remove(projectile.tether);
    const index = list.indexOf(projectile);
    if (index !== -1) list.splice(index, 1);
  }

  function land(projectile) {
    if (projectile.onLand) projectile.onLand(projectile);
    remove(projectile);
  }

  function update(dt, players, bounds, blockers = []) {
    for (let i = list.length - 1; i >= 0; i -= 1) {
      const p = list[i];

      // Stuck in a fighter (the Throwing Axe): it rides their head and bleeds
      // them until it is pulled out or its time runs out.
      if (p.stickTo) {
        const target = p.stickTo;
        p.position.set(target.root.position.x, GLOBAL.playerHeight * 0.82, target.root.position.z);
        // Attach to the body once: it stays in the same spot on them and turns
        // with them. Handle out front, blade buried, face towards the thrower.
        if (!p.stuckAttached) {
          p.stuckAttached = true;
          target.root.add(p.mesh);
          p.mesh.position.set(0, GLOBAL.playerHeight * 0.7, p.stickOffset || 0);
          // Stars lie flat; bladed weapons point into the body, handle out.
          p.mesh.rotation.set(p.type === 'shuriken' ? -Math.PI / 2 : 0, Math.PI, 0);
          // Cancel the target's own scale (the boss is 1.75x) so a stuck
          // weapon always keeps its default size instead of growing.
          const baseGrow = p.type === 'chakram' || p.type === 'scythe' ? 1 : 1.2;
          const targetScale = target.root.scale.x || 1;
          p.mesh.scale.multiplyScalar(baseGrow / targetScale);
          p.mesh.traverse((child) => {
            if (!child.isMesh || !child.material) return;
            if (child.material.side === THREE.BackSide) {
              // The owner-colour outline: keep it, but push it back so the
              // coplanar hull can't z-fight (that was the red flicker).
              child.visible = true;
              child.material.polygonOffset = true;
              child.material.polygonOffsetFactor = 2;
              child.material.polygonOffsetUnits = 2;
            } else {
              child.material.side = THREE.DoubleSide; // flat models show from the thrower's side
              if (child.material.emissive) child.material.emissive.setHex(0x000000); // plain gray steel
            }
          });
        }
        const owner = p.owner;
        const near = p.stickPull !== false && owner && !owner.isKo()
          && Math.hypot(owner.root.position.x - p.position.x, owner.root.position.z - p.position.z) <= GLOBAL.pickupRadius;
        if (near || p.stickTimer <= 0) {
          if (p.onStickEnd) p.onStickEnd(near ? 'pulled' : 'fell');
          p.mesh.removeFromParent();
          remove(p);
        }
        continue;
      }

      // Gravity arcs (snowball, torch, mud glob).
      if (p.gravity) {
        p.velocityY -= GLOBAL.gravity * dt;
        p.position.y += p.velocityY * dt;
        if (p.position.y <= 0.15) {
          land(p);
          continue;
        }
      }

      // The chain spans its two balls: it rides between them and catches
      // anyone in that span.
      if (p.chainBalls) {
        const [a, b] = p.chainBalls;
        if (a && b && list.includes(a) && list.includes(b)) {
          const spanX = b.position.x - a.position.x;
          const spanZ = b.position.z - a.position.z;
          const span = Math.hypot(spanX, spanZ) || 0.01;
          p.position.set((a.position.x + b.position.x) / 2, GLOBAL.chestHeight, (a.position.z + b.position.z) / 2);
          p.mesh.position.copy(p.position);
          p.mesh.rotation.y = Math.atan2(spanX, spanZ);
          p.mesh.scale.z = Math.max(0.2, span);
          if (!p.chainCaught) {
            for (const player of players) {
              if (player === p.owner || player.isKo() || player.isInvulnerable()) continue;
              const t = ((player.root.position.x - a.position.x) * spanX + (player.root.position.z - a.position.z) * spanZ) / (span * span);
              if (t < 0 || t > 1) continue;
              // The chain only reaches so far from its middle: you can dodge
              // the far ends even if the chain passes near you.
              const chainLength = GAME_CONFIG.weapons.cannon.ability.chainLength || 3;
              if (Math.abs(t - 0.5) * span > chainLength / 2) continue;
              const px = a.position.x + spanX * t;
              const pz = a.position.z + spanZ * t;
              if (Math.hypot(player.root.position.x - px, player.root.position.z - pz) > GLOBAL.playerRadius + 0.15) continue;
              if (p.resolve) p.resolve(player, p);
              break;
            }
          }
        } else {
          remove(p); // both balls are gone: so is the chain
        }
        continue;
      }

      const step = p.speed * dt;
      p.position.addScaledVector(p.direction, step);
      p.distance += step;
      p.age += dt;
      p.mesh.position.copy(p.position);

      // Homing projectiles (100% accurate): turn toward the opponent every frame.
      if (p.homing && p.owner) {
        const target = players.find((player) => player !== p.owner && !player.isKo());
        if (target) {
          const hx = target.root.position.x - p.position.x;
          const hz = target.root.position.z - p.position.z;
          const hl = Math.hypot(hx, hz) || 1;
          p.direction.set(hx / hl, 0, hz / hl);
        }
      }

      // A returning weapon disappears into its owner's hand.
      if (p.returning && p.owner
        && Math.hypot(p.position.x - p.owner.root.position.x, p.position.z - p.owner.root.position.z) < GLOBAL.pickupRadius) {
        // Let the weapon restore the owner's hands before it goes.
        if (p.onReturn) p.onReturn(p.owner);
        remove(p);
        continue;
      }

      // Stretch the rope from the owner's chest to the bolt.
      if (p.tether) {
        const from = p.owner.root.position;
        const dx = p.position.x - from.x;
        const dz = p.position.z - from.z;
        const length = Math.hypot(dx, dz) || 0.01;
        p.tether.position.set((from.x + p.position.x) / 2, GLOBAL.chestHeight, (from.z + p.position.z) / 2);
        p.tether.quaternion.setFromUnitVectors(
          new THREE.Vector3(0, 1, 0),
          new THREE.Vector3(dx / length, 0, dz / length)
        );
        p.tether.scale.set(1, length, 1);
      }

      // Impaled on a javelin: carried along with it until it hits a wall,
      // taking steady damage on the way.
      if (p.dragTarget) {
        p.dragTarget.root.position.x = p.position.x - p.direction.x * 0.4;
        p.dragTarget.root.position.z = p.position.z - p.direction.z * 0.4;
        p.dragTick = (p.dragTick || 0) + dt;
        // Rapid, continuous damage (not one lump), with bleeding per tick.
        if (p.dragDamage) p.dragTarget.takeDamage((p.dragDamage / (p.dragEvery || 0.1)) * dt, 'dot');
        while (p.dragTick >= (p.dragEvery || 0.1)) {
          p.dragTick -= p.dragEvery || 0.1;
          if (p.dragBleed) p.dragTarget.applyEffect('bleed', { stacks: p.dragBleed });
        }
      }
      p.hitCooldown = Math.max(0, p.hitCooldown - dt);

      // A fire coating only lasts a second in flight, then the weapon is normal.
      if (p.element) {
        p.elementTime -= dt;
        if (p.elementTime <= 0) p.element = null;
      }
      if (p.type === 'shuriken') p.mesh.rotation.z += dt * 25;
      if (p.spinRate) p.mesh.rotation.y += p.spinRate * dt; // horizontal swing

      // Arena walls: bounce or stick.
      const limitX = bounds.halfWidth - p.radius;
      const limitZ = bounds.halfDepth - p.radius;
      if (Math.abs(p.position.x) > limitX || Math.abs(p.position.z) > limitZ) {
        if (p.bounces > 0) {
          p.bounces -= 1;
          // A ricocheting axe speeds up gradually, with a cap so it stays readable.
          if (p.escalate) {
            p.speed = Math.min(p.speed * 1.04, p.baseSpeed * 1.75);
            p.power *= 1.0025; // +0.25% damage per bounce
            p.flatBonus = (p.flatBonus || 0) + (p.bonusPerBounce || 0);
          }
          if (Math.abs(p.position.x) > limitX) {
            p.position.x = Math.sign(p.position.x) * limitX;
            p.direction.x *= -1;
          }
          if (Math.abs(p.position.z) > limitZ) {
            p.position.z = Math.sign(p.position.z) * limitZ;
            p.direction.z *= -1;
          }

          // A seeking axe re-aims at the opponent's predicted spot.
          if (p.seek) {
            const target = players.find((player) => player !== p.owner && !player.isKo());
            if (target) {
              const velocity = target.getVelocity();
              const dx = target.root.position.x - p.position.x;
              const dz = target.root.position.z - p.position.z;
              const length = Math.hypot(dx, dz) || 1;
              const lead = Math.min(1, length / Math.max(1, p.speed));
              // The seeker's prediction is a little loose too.
              const aimLead = lead * (GLOBAL.projectileLead !== undefined ? GLOBAL.projectileLead : 1);
              const aimX = dx + velocity.x * aimLead;
              const aimZ = dz + velocity.z * aimLead;
              const aimLength = Math.hypot(aimX, aimZ) || 1;
              p.direction.set(aimX / aimLength, 0, aimZ / aimLength);
            }
          }

          // A returning weapon (the thrown Scythe) homes back to where its
          // owner is heading, not just where they stand.
          if (p.seekOwner && p.owner) {
            p.returning = true;
            const velocity = p.owner.getVelocity ? p.owner.getVelocity() : { x: 0, z: 0 };
            const ox = p.owner.root.position.x - p.position.x;
            const oz = p.owner.root.position.z - p.position.z;
            const olen = Math.hypot(ox, oz) || 1;
            const lead = Math.min(1, olen / Math.max(1, p.speed));
            const aimX = ox + velocity.x * lead;
            const aimZ = oz + velocity.z * lead;
            const aimLength = Math.hypot(aimX, aimZ) || 1;
            p.direction.set(aimX / aimLength, 0, aimZ / aimLength);
          }
        } else {
          land(p);
          continue;
        }
      }

      // Solid props (castle pillars): bounce off, or stop and drop at the base.
      // Ring blockers (the aura bubble) are walls at their edge instead.
      let blocked = false;
      for (const blocker of blockers) {
        const distanceToBlocker = Math.hypot(p.position.x - blocker.x, p.position.z - blocker.z);
        if (blocker.ring) {
          if (Math.abs(distanceToBlocker - blocker.radius) > p.radius + 0.25) continue;
        } else if (distanceToBlocker > blocker.radius + p.radius) continue;
        // Cannonball / Chain Shot hits chip away at a breakable pillar.
        if (blocker.onHit) blocker.onHit(p);
        if (p.bounces > 0) {
          // Ricochet: reflect off the pillar like a wall.
          p.bounces -= 1;
          const dx = p.position.x - blocker.x;
          const dz = p.position.z - blocker.z;
          const length = Math.hypot(dx, dz) || 1;
          const nx = dx / length;
          const nz = dz / length;
          const dot = p.direction.x * nx + p.direction.z * nz;
          p.direction.x -= 2 * dot * nx;
          p.direction.z -= 2 * dot * nz;
          p.position.x = blocker.x + nx * (blocker.ring ? blocker.radius - p.radius - 0.02 : blocker.radius + p.radius + 0.02);
          p.position.z = blocker.z + nz * (blocker.ring ? blocker.radius - p.radius - 0.02 : blocker.radius + p.radius + 0.02);
          p.mesh.position.copy(p.position);
          blocked = true;
        } else {
          land(p);
          blocked = true;
        }
        break;
      }
      if (blocked) continue;

      // Opponent capsule.
      let hit = false;
      for (const player of players) {
        if (player === p.owner || player.isKo() || player.isInvulnerable()) continue;
        if (p.hitCooldown > 0) continue;
        // The hitbox runs from the grip along the flight direction, so a long
        // weapon (the scythe) hits along its whole model as it travels.
        let closestX = p.position.x;
        let closestZ = p.position.z;
        if (p.hitLength > 0) {
          const along = Math.max(0, Math.min(p.hitLength,
            (player.root.position.x - p.position.x) * p.direction.x
            + (player.root.position.z - p.position.z) * p.direction.z));
          closestX += p.direction.x * along;
          closestZ += p.direction.z * along;
        }
        const dx = player.root.position.x - closestX;
        const dz = player.root.position.z - closestZ;
        if (Math.hypot(dx, dz) > GLOBAL.playerRadius + p.radius) continue;
        if (p.position.y > GLOBAL.playerHeight) continue;

        // Spiked Shield block: the projectile flies back at whoever fired it,
        // aimed at where they are heading.
        const blockHand = player.getBuff('block:left') > 0 ? 'left' : player.getBuff('block:right') > 0 ? 'right' : null;
        // Battle Fury also swats projectiles back.
        const furyReflect = (player.getBuff('furySlide') || 0) > 0;
        if ((blockHand || furyReflect) && p.owner && p.owner !== player) {
          const shooter = p.owner;
          const velocity = shooter.getVelocity();
          const rx = shooter.root.position.x - p.position.x;
          const rz = shooter.root.position.z - p.position.z;
          const reach = Math.hypot(rx, rz) || 1;
          // Battle Fury aims at 80% of the opponent's predicted spot.
          const lead = Math.min(0.5, reach / Math.max(1, p.speed))
            * (GLOBAL.projectileLead !== undefined ? GLOBAL.projectileLead : 1)
            * (furyReflect && !blockHand ? 0.8 : 1);
          const aimX = rx + velocity.x * lead;
          const aimZ = rz + velocity.z * lead;
          const aimLength = Math.hypot(aimX, aimZ) || 1;
          p.direction.set(aimX / aimLength, 0, aimZ / aimLength);
          p.mesh.rotation.y = Math.atan2(p.direction.x, p.direction.z);
          p.owner = player; // it belongs to the reflector now
          // Reflected hits land weaker (config).
          p.power = (p.power || 1) * GAME_CONFIG.weapons.spikedShield.block.projectileReflect;
          p.distance = 0;
          p.maxDistance = reach + 1;
          p.hitCooldown = 0.1;
          // Catching a projectile ends the block.
          player.clearBuff(`block:${blockHand}`);
          break;
        }

        if (p.resolve) p.resolve(player, p);
        if (p.keepAlive) {
          // Ricocheting axe: it hit but keeps flying. A piercing knife passes
          // through and stays visible; an impaled target is dragged along.
          p.keepAlive = false;
          p.hitCooldown = p.pierce || p.dragTarget ? Infinity : 0.35;
        } else {
          hit = true;
        }
        break;
      }
      if (hit) {
        remove(p);
        continue;
      }

      if (p.age > p.life || p.distance > p.maxDistance) land(p);
    }
  }

  function clear() {
    for (const projectile of [...list]) remove(projectile);
  }

  return { spawn, update, clear, list };
}
