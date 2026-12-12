// Map hazards (spec section 9b): one handler per hazard type. Every hazard
// shows a warning before it hurts, hits players only and resets each round.
// Maps never change weapons: nothing here touches weapon stats.
//
// Implemented here: pillar, mud, toxicPool, spikeTrap, wind, lavaGeyser,
// iceFloor, conveyor, voidEdge.

import * as THREE from 'three';

const HAZARDS = GAME_CONFIG.hazardTypes;
const EFFECTS = GAME_CONFIG.effects;
const GLOBAL = GAME_CONFIG.global;

const COLORS = {
  mud: 0x5a4020,
  poison: 0x5fd35f,
  stone: 0x6a6258,
  spike: 0x9aa0a8,
  lava: 0xff6a20,
  ice: 0x9fe0ff,
  belt: 0x3a3e44,
  arrow: 0xffd166,
};

const distance2D = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);

export function createHazardSystem(scene) {
  const group = new THREE.Group();
  scene.add(group);

  const instances = [];
  const blockers = [];
  let map = null;

  // Shared materials.
  const discGeometry = new THREE.CircleGeometry(1, 32);
  const materials = {
    mud: new THREE.MeshStandardMaterial({ color: COLORS.mud, roughness: 0.95, transparent: true, opacity: 0.75 }),
    poison: new THREE.MeshBasicMaterial({ color: COLORS.poison, transparent: true, opacity: 0.35, depthWrite: false }),
    stone: new THREE.MeshStandardMaterial({ color: COLORS.stone, roughness: 0.9 }),
    spike: new THREE.MeshStandardMaterial({ color: COLORS.spike, metalness: 0.7, roughness: 0.3 }),
    spikeTile: new THREE.MeshStandardMaterial({ color: 0x3a3a42, roughness: 0.85 }),
    lavaCrack: new THREE.MeshBasicMaterial({ color: COLORS.lava, transparent: true, opacity: 0.5, depthWrite: false }),
    lava: new THREE.MeshBasicMaterial({ color: 0xffb347, transparent: true, opacity: 0.9, toneMapped: false }),
    ice: new THREE.MeshBasicMaterial({ color: COLORS.ice, transparent: true, opacity: 0.14, depthWrite: false }),
    belt: new THREE.MeshStandardMaterial({ color: COLORS.belt, roughness: 0.7, metalness: 0.3 }),
    arrow: new THREE.MeshBasicMaterial({ color: COLORS.arrow, transparent: true, opacity: 0.8, toneMapped: false }),
  };

  function disc(material, x, z, radius, y = 0.03) {
    const mesh = new THREE.Mesh(discGeometry, material);
    mesh.rotation.x = -Math.PI / 2;
    mesh.position.set(x, y, z);
    mesh.scale.setScalar(radius);
    group.add(mesh);
    return mesh;
  }

  // ---- Hazard handlers -------------------------------------------------
  // Each factory returns { update(dt, players, ctx), reset() }.

  // Pillars: solid cover that blocks movement and projectiles; the Cannon
  // breaks them after hitsToBreak hits.
  function createPillar(entry, arena) {
    const cfg = HAZARDS.pillar;
    const pillars = (entry.at || []).map((spot) => {
      const radius = spot.radius || cfg.radius;
      const height = cfg.height;
      const mesh = new THREE.Mesh(new THREE.CylinderGeometry(radius, radius * 1.1, height, 12), materials.stone);
      mesh.position.set(spot.x, height / 2, spot.z);
      mesh.castShadow = true;
      group.add(mesh);

      const pillar = {
        x: spot.x, z: spot.z, radius, unbreakable: Boolean(spot.unbreakable),
        hits: 0, broken: false, mesh,
        obstacle: { x: spot.x, z: spot.z, radius },
        blocker: null,
      };

      // Cannon hits chip it; at hitsToBreak it crumbles for the round.
      pillar.blocker = {
        x: spot.x, z: spot.z, radius,
        onHit: (projectile) => {
          if (pillar.broken || pillar.unbreakable) return;
          if (!cfg.brokenBy.includes(projectile.type)) return;
          pillar.hits += 1;
          if (pillar.hits >= cfg.hitsToBreak) breakPillar(pillar);
        },
      };

      function breakPillar(target) {
        target.broken = true;
        target.mesh.visible = false;
        const obstacleIndex = arena.obstacles.indexOf(target.obstacle);
        if (obstacleIndex !== -1) arena.obstacles.splice(obstacleIndex, 1);
        const blockerIndex = blockers.indexOf(target.blocker);
        if (blockerIndex !== -1) blockers.splice(blockerIndex, 1);
      }

      pillar.restore = () => {
        pillar.broken = false;
        pillar.hits = 0;
        pillar.mesh.visible = true;
        if (!arena.obstacles.includes(pillar.obstacle)) arena.obstacles.push(pillar.obstacle);
        if (!blockers.includes(pillar.blocker)) blockers.push(pillar.blocker);
      };

      arena.obstacles.push(pillar.obstacle);
      blockers.push(pillar.blocker);
      return pillar;
    });

    return {
      update() {},
      reset() { for (const pillar of pillars) pillar.restore(); },
    };
  }

  // Mud: slows anyone inside. Fire dries it for a while.
  function createMud(entry) {
    const cfg = HAZARDS.mud;
    const spots = (entry.at || []).map((spot) => ({
      x: spot.x, z: spot.z, radius: spot.radius || cfg.radius, dried: 0,
      mesh: disc(materials.mud, spot.x, spot.z, spot.radius || cfg.radius),
    }));

    return {
      update(dt, players, ctx) {
        // A fire patch dries mud where it overlaps.
        for (const spot of spots) {
          const onFire = ctx.zones.zones.some((zone) => zone.type === 'fire' && distance2D(zone, spot) < zone.radius + spot.radius);
          spot.dried = onFire ? cfg.driedByFireFor : Math.max(0, spot.dried - dt);
          spot.mesh.material.opacity = spot.dried > 0 ? 0.3 : 0.75;
        }
        for (const player of players) {
          if (player.isKo()) continue;
          const inside = spots.some((spot) => spot.dried <= 0
            && distance2D(player.root.position, spot) <= spot.radius);
          // The mud multiplier rides the player's speed multiplier.
          if (inside) player.speedMultiplier = Math.min(player.speedMultiplier, cfg.moveSpeedMultiplier);
        }
      },
      reset() { for (const spot of spots) spot.dried = 0; },
    };
  }

  // Permanent poison pools: one poison stack per second inside.
  function createToxicPool(entry) {
    const cfg = HAZARDS.toxicPool;
    const pools = (entry.at || []).map((spot) => ({
      x: spot.x, z: spot.z, radius: spot.radius || cfg.radius, tick: 0,
      mesh: disc(materials.poison, spot.x, spot.z, spot.radius || cfg.radius),
    }));

    return {
      update(dt, players) {
        for (const pool of pools) {
          pool.tick += dt;
          if (pool.tick < 1) continue;
          pool.tick -= 1;
          for (const player of players) {
            if (player.isKo()) continue;
            if (distance2D(player.root.position, pool) <= pool.radius) {
              player.applyEffect('poison', { stacks: cfg.poisonStacksPerSecond });
            }
          }
        }
      },
      // Bots steer around the pools (they are always poisonous).
      danger() {
        return pools.map((pool) => ({ x: pool.x, z: pool.z, radius: pool.radius, level: 1 }));
      },
      reset() { for (const pool of pools) pool.tick = 0; },
    };
  }

  // Spike tiles: rattle red, then spikes pop once per activation.
  function createSpikeTrap(entry) {
    const cfg = HAZARDS.spikeTrap;
    const offset = entry.startOffset || 0;
    const tiles = (entry.at || []).map((spot) => {
      const tile = new THREE.Group();
      tile.position.set(spot.x, 0, spot.z);

      const base = new THREE.Mesh(new THREE.BoxGeometry(cfg.tileSize * 0.94, 0.06, cfg.tileSize * 0.94), materials.spikeTile.clone());
      base.position.y = 0.03;
      tile.add(base);

      const spikes = new THREE.Group();
      const rows = 3;
      for (let ix = 0; ix < rows; ix += 1) {
        for (let iz = 0; iz < rows; iz += 1) {
          const spike = new THREE.Mesh(new THREE.ConeGeometry(0.1, 0.42, 5), materials.spike);
          spike.position.set(
            (ix - (rows - 1) / 2) * (cfg.tileSize / (rows + 0.6)),
            0.21,
            (iz - (rows - 1) / 2) * (cfg.tileSize / (rows + 0.6))
          );
          spikes.add(spike);
        }
      }
      spikes.position.y = -0.42;
      tile.add(spikes);
      group.add(tile);

      return { x: spot.x, z: spot.z, base, spikes, activation: -1, hit: new Set() };
    });

    return {
      update(dt, players, ctx) {
        const clock = ctx.clock + offset;
        const phase = clock % cfg.interval;
        const active = phase >= cfg.warning && phase < cfg.warning + cfg.activeTime;
        const warning = phase < cfg.warning;
        const activation = Math.floor(clock / cfg.interval);

        for (const tile of tiles) {
          // Rattle red before popping.
          tile.base.material.color.setHex(warning ? 0x8a2a22 : active ? 0x6a1a12 : 0x3a3a42);
          tile.base.material.emissive.setHex(warning ? 0x4a1008 : 0x000000);
          tile.spikes.position.y = active ? 0 : -0.42;
          tile.dangerLevel = active ? 2 : warning ? 1 : 0;

          if (tile.activation !== activation) {
            tile.activation = activation;
            tile.hit.clear();
          }
          if (!active) continue;

          for (const player of players) {
            if (player.isKo() || player.isInvulnerable()) continue;
            if (tile.hit.has(player)) continue;
            if (distance2D(player.root.position, tile) > cfg.tileSize * 0.6) continue;
            tile.hit.add(player);
            player.takeDamage(cfg.damage);
            player.applyEffect('bleed', { stacks: cfg.bleedStacks });
            player.applyKnockback({ x: tile.x, z: tile.z }, EFFECTS.knockback[cfg.knockback] || 2);
          }
        }
      },
      // Bots steer off tiles that are rattling or active.
      danger() {
        return tiles.filter((tile) => tile.dangerLevel > 0)
          .map((tile) => ({ x: tile.x, z: tile.z, radius: cfg.tileSize * 0.7, level: tile.dangerLevel }));
      },
      reset() { for (const tile of tiles) { tile.activation = -1; tile.hit.clear(); } },
    };
  }

  // Wind: pushes players, changes direction on a timer with a warning.
  function createWind() {
    const cfg = HAZARDS.wind;
    let clock = 0;
    let index = 0;
    const arrows = new THREE.Group();
    for (let i = 0; i < 5; i += 1) {
      const arrow = new THREE.Mesh(new THREE.ConeGeometry(0.22, 0.6, 4), materials.arrow);
      arrow.rotation.x = Math.PI / 2;
      arrow.position.set(0, 0.05, -3 + i * 1.5);
      arrows.add(arrow);
    }
    arrows.position.y = 0.04;
    group.add(arrows);

    return {
      update(dt, players, ctx) {
        clock += dt;
        if (clock >= cfg.changeEvery) {
          clock -= cfg.changeEvery;
          index = (index + 1) % cfg.directions.length;
        }
        const current = cfg.directions[index];
        const next = cfg.directions[(index + 1) % cfg.directions.length];
        const warning = cfg.changeEvery - clock <= cfg.warning;

        // The NEXT direction shows for the last `warning` seconds.
        const shown = warning ? next : current;
        arrows.visible = warning;
        arrows.rotation.y = Math.atan2(shown.x, shown.z);

        for (const player of players) {
          if (player.isKo()) continue;
          player.root.position.x += current.x * cfg.push * dt;
          player.root.position.z += current.z * cfg.push * dt;
          player.clampToArena(ctx.bounds);
        }
      },
      reset() { clock = 0; index = 0; },
    };
  }

  // Lava geysers: glowing cracks, then an eruption that burns once.
  function createLavaGeyser(entry) {
    const cfg = HAZARDS.lavaGeyser;
    const offset = entry.startOffset || 0;
    const spots = (entry.at || []).map((spot) => {
      const radius = spot.radius || cfg.radius;
      const crack = disc(materials.lavaCrack, spot.x, spot.z, radius, 0.025);
      const flame = new THREE.Mesh(new THREE.ConeGeometry(radius * 0.7, 2.4, 8), materials.lava);
      flame.position.set(spot.x, 1.2, spot.z);
      flame.visible = false;
      group.add(flame);
      const light = new THREE.PointLight(0xff6a20, 0, 12, 2);
      light.position.set(spot.x, 1.6, spot.z);
      group.add(light);
      return { x: spot.x, z: spot.z, radius, crack, flame, light, eruption: -1, hit: new Set() };
    });

    return {
      update(dt, players, ctx) {
        const clock = ctx.clock + offset;
        const phase = clock % cfg.interval;
        const warning = phase < cfg.warning;
        const active = phase >= cfg.warning && phase < cfg.warning + cfg.activeTime;
        const eruption = Math.floor(clock / cfg.interval);

        for (const spot of spots) {
          const pulse = 0.4 + Math.abs(Math.sin(clock * 8)) * 0.5;
          spot.crack.material.opacity = warning ? pulse : active ? 0.9 : 0.35;
          spot.flame.visible = active;
          spot.light.intensity = active ? 30 + Math.sin(clock * 20) * 10 : warning ? 6 : 0;
          if (active) spot.flame.scale.y = 0.8 + Math.abs(Math.sin(clock * 12)) * 0.5;
          spot.dangerLevel = active ? 2 : warning ? 1 : 0;

          if (spot.eruption !== eruption) {
            spot.eruption = eruption;
            spot.hit.clear();
          }
          if (!active) continue;

          for (const player of players) {
            if (player.isKo() || spot.hit.has(player)) continue;
            if (distance2D(player.root.position, spot) > spot.radius) continue;
            spot.hit.add(player);
            player.takeDamage(cfg.damage);
            player.applyEffect('burn');
            if (ctx.popup) ctx.popup(player.chestPosition(), cfg.damage);
          }
        }
      },
      // Bots step out of the glowing cracks while they pulse or erupt.
      danger() {
        return spots.filter((spot) => spot.dangerLevel > 0)
          .map((spot) => ({ x: spot.x, z: spot.z, radius: spot.radius, level: spot.dangerLevel }));
      },
      reset() { for (const spot of spots) { spot.eruption = -1; spot.hit.clear(); } },
    };
  }

  // Ice floor: momentum movement (the player module handles the slide).
  function createIceFloor(entry, arena) {
    const cfg = HAZARDS.iceFloor;
    const sheet = new THREE.Mesh(new THREE.PlaneGeometry(arena.bounds.halfWidth * 2, arena.bounds.halfDepth * 2), materials.ice);
    sheet.rotation.x = -Math.PI / 2;
    sheet.position.y = 0.012;
    group.add(sheet);

    return {
      update(dt, players, ctx) {
        for (const player of players) {
          if (player.isKo()) continue;
          const pos = player.root.position;
          // Braziers and melted patches are normal grip.
          const nearBrazier = ctx.braziers.some((spot) => distance2D(pos, spot) <= cfg.gripRadiusAroundBrazier);
          const nearFire = ctx.zones.zones.some((zone) => zone.type === 'fire'
            && distance2D(pos, zone) <= zone.radius + cfg.fireMeltRadius);
          if (!nearBrazier && !nearFire) player.setBuff('iceFloor', 0.15);
        }
      },
      reset() {},
    };
  }

  // Conveyor belts: carry grounded players, reverse on a shared timer.
  function createConveyor(entry) {
    const cfg = HAZARDS.conveyor;
    let clock = 0;
    let sign = 1;
    const belts = (entry.belts || entry.at || []).map((belt) => {
      const mesh = new THREE.Mesh(new THREE.BoxGeometry(belt.width, 0.08, belt.length), materials.belt);
      mesh.position.set(belt.x, 0.04, belt.z);
      group.add(mesh);

      // Arrow stripes show the current direction and flash before a reverse.
      const arrows = new THREE.Group();
      for (let i = -1; i <= 1; i += 1) {
        const arrow = new THREE.Mesh(new THREE.ConeGeometry(0.3, 0.7, 3), materials.arrow.clone());
        arrow.rotation.x = Math.PI / 2;
        arrow.position.set(0, 0.06, i * (belt.length / 3));
        arrows.add(arrow);
      }
      arrows.position.set(belt.x, 0, belt.z);
      group.add(arrows);
      return { ...belt, mesh, arrows };
    });

    return {
      update(dt, players, ctx) {
        clock += dt;
        if (clock >= cfg.reverseEvery) {
          clock -= cfg.reverseEvery;
          sign *= -1;
        }
        const warning = cfg.reverseEvery - clock <= cfg.warning;

        for (const belt of belts) {
          belt.arrows.rotation.y = Math.atan2(belt.dir.x * sign, belt.dir.z * sign);
          for (const arrow of belt.arrows.children) {
            arrow.material.opacity = warning ? 0.3 + Math.abs(Math.sin(clock * 12)) * 0.7 : 0.8;
          }
          for (const player of players) {
            if (player.isKo()) continue;
            const dx = player.root.position.x - belt.x;
            const dz = player.root.position.z - belt.z;
            if (Math.abs(dx) > belt.width / 2 || Math.abs(dz) > belt.length / 2) continue;
            player.root.position.x += belt.dir.x * cfg.speed * sign * dt;
            player.root.position.z += belt.dir.z * cfg.speed * sign * dt;
            player.clampToArena(ctx.bounds);
          }
        }
      },
      // Active belts (current direction included) for the AI.
      conveyors() {
        return belts.map((belt) => ({
          x: belt.x, z: belt.z, width: belt.width, length: belt.length,
          dirX: belt.dir.x * sign, dirZ: belt.dir.z * sign, speed: cfg.speed,
        }));
      },
      reset() { clock = 0; sign = 1; },
    };
  }

  // Void edges: no wall - falling costs health, then a respawn inside.
  function createVoidEdge(entry, arena) {
    const cfg = HAZARDS.voidEdge;
    const edges = entry.edges || ['north', 'south'];
    const falls = new Map();

    return {
      update(dt, players, ctx) {
        const { halfWidth, halfDepth } = ctx.bounds;
        for (const player of players) {
          if (player.isKo()) continue;
          const pos = player.root.position;
          const fall = falls.get(player);

          if (!fall) {
            // The player's center crossing an open edge starts the fall.
            let side = null;
            if (edges.includes('north') && pos.z < -halfDepth) side = 'north';
            else if (edges.includes('south') && pos.z > halfDepth) side = 'south';
            else if (edges.includes('west') && pos.x < -halfWidth) side = 'west';
            else if (edges.includes('east') && pos.x > halfWidth) side = 'east';
            if (!side) continue;
            falls.set(player, {
              timer: cfg.fallTime,
              side,
              x: THREE.MathUtils.clamp(pos.x, -halfWidth + cfg.respawnInset, halfWidth - cfg.respawnInset),
              z: THREE.MathUtils.clamp(pos.z, -halfDepth + cfg.respawnInset, halfDepth - cfg.respawnInset),
            });
            continue;
          }

          // Drop out of sight, then take the fall damage and reappear inside.
          fall.timer -= dt;
          pos.y = -Math.min(1.5, (cfg.fallTime - fall.timer) * 5);
          if (fall.timer > 0) continue;
          falls.delete(player);
          pos.y = 0;
          pos.x = fall.x;
          pos.z = fall.z;
          player.takeDamage(cfg.fallDamage);
          // Short mercy invulnerability; status effects are kept.
          player.setBuff('invincible', cfg.invulnerable);
          if (ctx.popup) ctx.popup(player.chestPosition(), cfg.fallDamage);
        }
      },
      reset() { falls.clear(); },
    };
  }

  // Closing walls: the arena shrinks after a delay. Walls push players inward
  // (never damage) and everything resets each round.
  function createClosingWalls(entry, arena) {
    const cfg = HAZARDS.closingWalls;
    const base = { halfWidth: arena.bounds.halfWidth, halfDepth: arena.bounds.halfDepth };
    const material = new THREE.MeshStandardMaterial({ color: 0x5a2a22, roughness: 0.9 });
    const walls = [];
    for (const side of ['north', 'south', 'west', 'east']) {
      const mesh = new THREE.Mesh(new THREE.BoxGeometry(1, 3, 1), material);
      mesh.position.y = 1.5;
      mesh.castShadow = true;
      group.add(mesh);
      walls.push({ side, mesh });
    }
    let clock = 0;

    function positionWalls(halfWidth, halfDepth) {
      for (const wall of walls) {
        if (wall.side === 'north' || wall.side === 'south') {
          wall.mesh.scale.set(halfWidth * 2 + 1.4, 1, 0.7);
          wall.mesh.position.set(0, 1.5, (wall.side === 'north' ? -1 : 1) * halfDepth);
        } else {
          wall.mesh.scale.set(0.7, 1, halfDepth * 2 + 1.4);
          wall.mesh.position.set((wall.side === 'west' ? -1 : 1) * halfWidth, 1.5, 0);
        }
      }
    }
    positionWalls(base.halfWidth, base.halfDepth);

    return {
      update(dt, players, ctx) {
        clock += dt;
        const closingStart = cfg.startDelay + cfg.warning;
        const progress = Math.min(1, Math.max(0, (clock - closingStart) / cfg.closeTime));
        const halfWidth = THREE.MathUtils.lerp(base.halfWidth, cfg.minSize.width / 2 - 0.25, progress);
        const halfDepth = THREE.MathUtils.lerp(base.halfDepth, cfg.minSize.depth / 2 - 0.25, progress);
        // The live bounds shrink, so clamping, knockback and ricochets all use
        // the moving walls.
        ctx.bounds.halfWidth = halfWidth;
        ctx.bounds.halfDepth = halfDepth;
        positionWalls(halfWidth, halfDepth);

        // Flash red during the warning before they start moving.
        const warning = clock >= cfg.startDelay && clock < closingStart;
        material.emissive.setHex(warning && Math.sin(clock * 18) > 0 ? 0x6a1208 : 0x000000);

        // Never crush anyone: push them out of the wall.
        for (const player of players) player.clampToArena(ctx.bounds);
        // Loose weapons are never lost: slide them back inside.
        if (ctx.pickups) {
          for (const pickup of ctx.pickups.list) {
            const x = THREE.MathUtils.clamp(pickup.x, -halfWidth + 0.6, halfWidth - 0.6);
            const z = THREE.MathUtils.clamp(pickup.z, -halfDepth + 0.6, halfDepth - 0.6);
            if (x === pickup.x && z === pickup.z) continue;
            pickup.x = x;
            pickup.z = z;
            pickup.mesh.position.x = x;
            pickup.mesh.position.z = z;
          }
        }
      },
      reset() {
        clock = 0;
        arena.bounds.halfWidth = base.halfWidth;
        arena.bounds.halfDepth = base.halfDepth;
        positionWalls(base.halfWidth, base.halfDepth);
        material.emissive.setHex(0x000000);
      },
    };
  }

  // Portals: linked colored rings. Players (only) pop out of the partner ring.
  function createPortal(entry) {
    const cfg = HAZARDS.portal;
    const rings = [];
    for (const pair of entry.pairs || []) {
      for (const [spot, partner] of [[pair.a, pair.b], [pair.b, pair.a]]) {
        const mesh = new THREE.Mesh(
          new THREE.TorusGeometry(cfg.radius, 0.09, 8, 28),
          new THREE.MeshBasicMaterial({ color: pair.color, transparent: true, opacity: 0.85, toneMapped: false })
        );
        mesh.rotation.x = -Math.PI / 2;
        mesh.position.set(spot.x, 0.06, spot.z);
        group.add(mesh);
        rings.push({ x: spot.x, z: spot.z, partner, mesh });
      }
    }
    const cooldowns = new Map(); // player -> seconds left

    return {
      update(dt, players, ctx) {
        for (const [player, time] of cooldowns) {
          const next = time - dt;
          if (next <= 0) cooldowns.delete(player);
          else cooldowns.set(player, next);
        }
        // Rings dim while everyone is on cooldown.
        const alive = players.filter((player) => !player.isKo());
        const dim = alive.length > 0 && alive.every((player) => cooldowns.has(player));
        for (const ring of rings) ring.mesh.material.opacity = dim ? 0.3 : 0.85;

        for (const player of players) {
          if (player.isKo() || cooldowns.has(player)) continue;
          // No portals while frozen, asleep or tangled.
          const control = player.getEffects().control.type;
          if (control === 'frozen' || control === 'asleep' || control === 'tangled') continue;
          for (const ring of rings) {
            if (distance2D(player.root.position, ring) > cfg.radius) continue;
            // Step out of the partner ring, toward the middle of the arena.
            const dx = -ring.partner.x;
            const dz = -ring.partner.z;
            const length = Math.hypot(dx, dz) || 1;
            player.root.position.x = ring.partner.x + (dx / length) * cfg.exitDistance;
            player.root.position.z = ring.partner.z + (dz / length) * cfg.exitDistance;
            player.clampToArena(ctx.bounds);
            cooldowns.set(player, cfg.cooldown);
            break;
          }
        }
      },
      reset() { cooldowns.clear(); },
    };
  }

  // Meteors: mirrored warning circles, then a hit once per strike.
  function createMeteor(entry) {
    const cfg = HAZARDS.meteor;
    let clock = 0;
    let nextStrike = cfg.firstStrike;
    const strikes = [];
    const craters = [];
    const ringGeometry = new THREE.RingGeometry(cfg.radius * 0.85, cfg.radius, 28);
    const rockMaterial = new THREE.MeshStandardMaterial({ color: 0x3a2a20, roughness: 1, emissive: 0x4a1a08 });
    // Bright "!" floating over each warning circle.
    const markerMaterial = new THREE.MeshBasicMaterial({ color: 0xffd166, toneMapped: false });
    const explosions = [];

    function spawnStrike(ctx) {
      const hw = Math.max(0.5, ctx.bounds.halfWidth - cfg.minDistanceFromWall);
      const hd = Math.max(0.5, ctx.bounds.halfDepth - cfg.minDistanceFromWall);
      const x = (Math.random() * 2 - 1) * hw;
      const z = (Math.random() * 2 - 1) * hd;
      const spots = cfg.mirroredPairs ? [{ x, z }, { x: -x, z: -z }] : [{ x, z }];
      const rings = spots.map((spot) => {
        const mesh = new THREE.Mesh(ringGeometry, new THREE.MeshBasicMaterial({
          color: 0xff3a1a, transparent: true, opacity: 0.7, side: THREE.DoubleSide, depthWrite: false,
        }));
        mesh.rotation.x = -Math.PI / 2;
        mesh.position.set(spot.x, 0.035, spot.z);
        group.add(mesh);
        return mesh;
      });
      const markers = spots.map((spot) => {
        const marker = new THREE.Group();
        const bar = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.5, 0.16), markerMaterial);
        bar.position.y = 0.35;
        const dot = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.16, 0.16), markerMaterial);
        dot.position.y = -0.08;
        marker.add(bar, dot);
        marker.position.set(spot.x, 2.2, spot.z);
        group.add(marker);
        return marker;
      });
      const rock = new THREE.Mesh(new THREE.SphereGeometry(0.45, 10, 8), rockMaterial);
      rock.visible = false;
      group.add(rock);
      strikes.push({ spots, rings, markers, rock, timer: cfg.warning, hit: new Set() });
    }

    return {
      update(dt, players, ctx) {
        clock += dt;
        if (clock >= nextStrike) {
          nextStrike += cfg.interval;
          spawnStrike(ctx);
        }

        for (let i = strikes.length - 1; i >= 0; i -= 1) {
          const strike = strikes[i];
          strike.timer -= dt;
          const pulse = 0.35 + Math.abs(Math.sin(strike.timer * 10)) * 0.5;
          for (const ring of strike.rings) ring.material.opacity = pulse;
          // The "!" markers bob above their circles.
          for (const marker of strike.markers) {
            marker.position.y = 2.2 + Math.sin(strike.timer * 12) * 0.15;
            marker.rotation.y += dt * 3;
          }

          // The rock drops in the last quarter second.
          if (strike.timer < 0.25) {
            const t = 1 - Math.max(0, strike.timer) / 0.25;
            strike.rock.visible = true;
            strike.rock.position.set(strike.spots[0].x, 10 * (1 - t) + 0.5, strike.spots[0].z);
          }
          if (strike.timer > 0) continue;

          for (const spot of strike.spots) {
            for (const player of players) {
              if (player.isKo() || strike.hit.has(player)) continue;
              if (distance2D(player.root.position, spot) > cfg.radius) continue;
              strike.hit.add(player);
              player.takeDamage(cfg.damage);
              // Fire damage: the meteor burns.
              if (cfg.effect === 'burn') player.applyEffect('burn');
              player.applyKnockback(spot, EFFECTS.knockback[cfg.knockback] || 2);
              if (ctx.popup) ctx.popup(player.chestPosition(), cfg.damage);
            }
            // Explosion: an expanding fireball that fades fast.
            const explosion = new THREE.Mesh(
              new THREE.SphereGeometry(1, 12, 10),
              new THREE.MeshBasicMaterial({ color: 0xffa24d, transparent: true, opacity: 0.85, depthWrite: false })
            );
            explosion.position.set(spot.x, 0.6, spot.z);
            explosion.userData.life = 0.35;
            group.add(explosion);
            explosions.push(explosion);

            // A cosmetic crater that fades after 3 s.
            const crater = new THREE.Mesh(new THREE.CircleGeometry(0.9, 16), new THREE.MeshBasicMaterial({
              color: 0x1a1210, transparent: true, opacity: 0.6, depthWrite: false,
            }));
            crater.rotation.x = -Math.PI / 2;
            crater.position.set(spot.x, 0.025, spot.z);
            crater.userData.life = 3;
            group.add(crater);
            craters.push(crater);
          }
          for (const ring of strike.rings) { group.remove(ring); ring.material.dispose(); }
          for (const marker of strike.markers) group.remove(marker);
          group.remove(strike.rock);
          strikes.splice(i, 1);
        }

        // Expanding explosions.
        for (let i = explosions.length - 1; i >= 0; i -= 1) {
          const explosion = explosions[i];
          explosion.userData.life -= dt;
          const t = 1 - Math.max(0, explosion.userData.life) / 0.35;
          explosion.scale.setScalar(0.4 + t * cfg.radius);
          explosion.material.opacity = (1 - t) * 0.85;
          if (explosion.userData.life <= 0) {
            group.remove(explosion);
            explosion.material.dispose();
            explosions.splice(i, 1);
          }
        }

        // Fading craters.
        for (let i = craters.length - 1; i >= 0; i -= 1) {
          const crater = craters[i];
          crater.userData.life -= dt;
          crater.material.opacity = Math.max(0, crater.userData.life / 3) * 0.6;
          if (crater.userData.life <= 0) {
            group.remove(crater);
            crater.material.dispose();
            craters.splice(i, 1);
          }
        }
      },
      // Bots step out of the red warning circles.
      danger() {
        return strikes.flatMap((strike) => strike.spots.map((spot) => ({ x: spot.x, z: spot.z, radius: cfg.radius, level: 1 })));
      },
      reset() {
        clock = 0;
        nextStrike = cfg.firstStrike;
        for (const strike of strikes) {
          for (const ring of strike.rings) { group.remove(ring); ring.material.dispose(); }
          for (const marker of strike.markers) group.remove(marker);
          group.remove(strike.rock);
        }
        strikes.length = 0;
        for (const crater of craters) { group.remove(crater); crater.material.dispose(); }
        craters.length = 0;
        for (const explosion of explosions) { group.remove(explosion); explosion.material.dispose(); }
        explosions.length = 0;
      },
    };
  }

  // Spinning blades: rotating arms that reverse on a timer.
  function createSpinningBlade(entry) {
    const cfg = HAZARDS.spinningBlade;
    const hubs = (entry.at || [{ x: 0, z: 0 }]).map((spot) => {
      const pivot = new THREE.Group();
      pivot.position.set(spot.x, 0.9, spot.z);
      group.add(pivot);

      const tipMaterial = new THREE.MeshStandardMaterial({ color: 0xff3a1a, emissive: 0x3a0a04 });
      const arms = [];
      for (let i = 0; i < cfg.arms; i += 1) {
        const arm = new THREE.Group();
        arm.rotation.y = (i / cfg.arms) * Math.PI * 2;
        const blade = new THREE.Mesh(new THREE.BoxGeometry(cfg.thickness, 0.08, cfg.armLength), materials.spike);
        blade.position.z = cfg.armLength / 2;
        arm.add(blade);
        const tip = new THREE.Mesh(new THREE.BoxGeometry(cfg.thickness * 1.1, 0.1, 0.5), tipMaterial);
        tip.position.z = cfg.armLength - 0.2;
        arm.add(tip);
        pivot.add(arm);
        arms.push(arm);
      }

      // Faint swept shadow on the floor.
      const sweep = new THREE.Mesh(
        new THREE.CircleGeometry(cfg.armLength, 24),
        new THREE.MeshBasicMaterial({ color: 0x000000, transparent: true, opacity: 0.12, depthWrite: false })
      );
      sweep.rotation.x = -Math.PI / 2;
      sweep.position.set(spot.x, 0.02, spot.z);
      group.add(sweep);

      return { x: spot.x, z: spot.z, pivot, arms, tipMaterial, immune: new Map() };
    });

    let clock = 0;
    let direction = 1;
    let angle = 0;
    let cycleIndex = 0;

    return {
      update(dt, players, ctx) {
        clock += dt;
        const cycle = Math.floor(clock / cfg.reverseEvery);
        if (cycle !== cycleIndex) {
          cycleIndex = cycle;
          direction *= -1;
        }
        const inCycle = clock % cfg.reverseEvery;
        const remaining = cfg.reverseEvery - inCycle;
        const warning = remaining < cfg.warning;
        // Slow to a stop before reversing, then spin back up.
        const speedFactor = warning ? remaining / cfg.warning : Math.min(1, 0.3 + (inCycle / cfg.warning) * 0.7);
        angle += direction * (cfg.speed * Math.PI / 180) * speedFactor * dt;

        for (const hub of hubs) {
          hub.pivot.rotation.y = angle;
          hub.tipMaterial.emissive.setHex(warning && Math.sin(clock * 20) > 0 ? 0x8a1a08 : 0x3a0a04);

          for (const [player, time] of hub.immune) {
            const next = time - dt;
            if (next <= 0) hub.immune.delete(player);
            else hub.immune.set(player, next);
          }

          for (const player of players) {
            if (player.isKo() || player.isInvulnerable() || hub.immune.has(player)) continue;
            const dx = player.root.position.x - hub.x;
            const dz = player.root.position.z - hub.z;
            const distance = Math.hypot(dx, dz);
            if (distance > cfg.armLength || distance < 1e-4) continue;
            const playerAngle = Math.atan2(dx, dz);

            for (const arm of hub.arms) {
              let diff = playerAngle - (arm.rotation.y + angle);
              while (diff > Math.PI) diff -= Math.PI * 2;
              while (diff < -Math.PI) diff += Math.PI * 2;
              // Perpendicular distance from the arm's line.
              if (Math.abs(Math.sin(diff)) * distance > cfg.thickness / 2 + GLOBAL.playerRadius * 0.6) continue;

              hub.immune.set(player, cfg.hitCooldown);
              player.takeDamage(cfg.damage);
              // Knock them in the direction the arm is sweeping.
              const tangentX = Math.cos(playerAngle) * direction;
              const tangentZ = -Math.sin(playerAngle) * direction;
              player.applyKnockback(
                { x: player.root.position.x - tangentX, z: player.root.position.z - tangentZ },
                EFFECTS.knockback[cfg.knockback] || 2
              );
              if (ctx.popup) ctx.popup(player.chestPosition(), cfg.damage);
              break;
            }
          }
        }
      },
      // Bots give the sweeping arms a wide berth.
      danger() {
        return hubs.map((hub) => ({ x: hub.x, z: hub.z, radius: cfg.armLength, level: 1 }));
      },
      reset() {
        clock = 0;
        direction = 1;
        angle = 0;
        cycleIndex = 0;
        for (const hub of hubs) hub.immune.clear();
      },
    };
  }

  const FACTORIES = {
    pillar: createPillar,
    mud: createMud,
    toxicPool: createToxicPool,
    spikeTrap: createSpikeTrap,
    wind: createWind,
    lavaGeyser: createLavaGeyser,
    iceFloor: createIceFloor,
    conveyor: createConveyor,
    voidEdge: createVoidEdge,
    closingWalls: createClosingWalls,
    portal: createPortal,
    meteor: createMeteor,
    spinningBlade: createSpinningBlade,
  };

  // Build every hazard of a map. Called when the map changes.
  function rebuild(mapDef, arena) {
    // Drop the old instances WITHOUT restoring them: a reset would re-add the
    // previous map's pillar collision to the freshly cleared arena (invisible
    // walls). The arena was just rebuilt, so nothing of the old map remains.
    instances.length = 0;
    blockers.length = 0;
    group.traverse((child) => {
      if (child.isMesh && child.geometry) child.geometry.dispose();
    });
    group.clear();
    map = mapDef;
    for (const entry of map.hazards) {
      const factory = FACTORIES[entry.type];
      if (!factory) continue; // map hazards from later milestones are skipped
      instances.push(factory(entry, arena));
    }
  }

  // Reset per-round state (timers, broken pillars, hit sets).
  function reset() {
    for (const instance of instances) instance.reset && instance.reset();
  }

  let clock = 0;

  // ctx: { bounds, zones, braziers, popup(position, amount) }
  function update(dt, players, ctx) {
    clock += dt;
    const shared = { ...ctx, clock };
    // The mud handler owns the speed multiplier: clear it first every frame.
    for (const player of players) player.speedMultiplier = 1;
    for (const instance of instances) instance.update(dt, players, shared);
  }

  // Solid props projectiles must stop at (castles pillars).
  function getBlockers() {
    return blockers;
  }

  // Circles the AI should avoid: warned or active hazards.
  function getDangerZones() {
    const zones = [];
    for (const instance of instances) {
      if (instance.danger) zones.push(...instance.danger());
    }
    return zones;
  }

  // Moving belts (the AI compensates for their push).
  function getConveyors() {
    const belts = [];
    for (const instance of instances) {
      if (instance.conveyors) belts.push(...instance.conveyors());
    }
    return belts;
  }

  return { rebuild, reset, update, getBlockers, getDangerZones, getConveyors, group, get map() { return map; } };
}

// Hazard types the game implements (the map select marks any others as work
// in progress).
const SUPPORTED_HAZARDS = new Set([
  'pillar', 'mud', 'toxicPool', 'spikeTrap', 'wind', 'lavaGeyser', 'iceFloor',
  'conveyor', 'voidEdge', 'closingWalls', 'portal', 'meteor', 'spinningBlade',
]);

export function isHazardSupported(type) {
  return SUPPORTED_HAZARDS.has(type);
}
