// Arena: gravel floor, walls, braziers with living fire, colosseum seating,
// entrance gates and the scene lighting. Everything is built from a resolved
// map (src/world/maps.js) and rebuilt when the selected map changes.

import * as THREE from 'three';

const CONFIG = GAME_CONFIG.arena;
const WALL_THICKNESS = 0.5; // presentation only - how thick the wall boxes look

// Procedural stone-tile texture (no external images allowed).
function makeFloorTexture() {
  const size = 512;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');

  ctx.fillStyle = '#6d6457';
  ctx.fillRect(0, 0, size, size);

  const tiles = 8;
  const tile = size / tiles;
  for (let y = 0; y < tiles; y += 1) {
    for (let x = 0; x < tiles; x += 1) {
      // Slight per-tile shade variation so the floor doesn't look flat.
      const shade = 96 + Math.floor(Math.random() * 26);
      ctx.fillStyle = `rgb(${shade + 14}, ${shade + 6}, ${shade - 8})`;
      ctx.fillRect(x * tile + 2, y * tile + 2, tile - 4, tile - 4);
    }
  }

  // Grout lines.
  ctx.strokeStyle = 'rgba(32, 26, 20, 0.85)';
  ctx.lineWidth = 3;
  for (let i = 0; i <= tiles; i += 1) {
    ctx.beginPath();
    ctx.moveTo(i * tile, 0);
    ctx.lineTo(i * tile, size);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(0, i * tile);
    ctx.lineTo(size, i * tile);
    ctx.stroke();
  }

  // Speckles / wear.
  for (let i = 0; i < 900; i += 1) {
    ctx.fillStyle = `rgba(${Math.random() > 0.5 ? '20, 16, 12' : '190, 176, 150'}, ${Math.random() * 0.25})`;
    ctx.fillRect(Math.random() * size, Math.random() * size, 2, 2);
  }

  const texture = new THREE.CanvasTexture(canvas);
  texture.wrapS = THREE.RepeatWrapping;
  texture.wrapT = THREE.RepeatWrapping;
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 4;
  return texture;
}

// Soft round glow used for the brazier halo.
function makeGlowTexture() {
  const size = 128;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  const gradient = ctx.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
  gradient.addColorStop(0, 'rgba(255, 200, 120, 0.9)');
  gradient.addColorStop(0.45, 'rgba(255, 140, 60, 0.35)');
  gradient.addColorStop(1, 'rgba(255, 120, 40, 0)');
  ctx.fillStyle = gradient;
  ctx.fillRect(0, 0, size, size);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}

export function createArena(scene) {
  const group = new THREE.Group();
  scene.add(group);

  // Shared references other systems keep: these objects are mutated in place.
  const bounds = { halfWidth: CONFIG.size.width / 2, halfDepth: CONFIG.size.depth / 2, openX: false, openZ: false };
  const obstacles = [];

  // ------------------------------------------------------------
  // Lighting: cool moon fill, warm key light with shadows, warm rim.
  // ------------------------------------------------------------
  const hemi = new THREE.HemisphereLight(0x8fa4c9, 0x2a1a10, 0.45);
  scene.add(hemi);

  const key = new THREE.DirectionalLight(0xffe6c2, 1.1);
  key.position.set(9, 16, 10);
  key.castShadow = true;
  key.shadow.mapSize.set(2048, 2048);
  key.shadow.camera.near = 1;
  key.shadow.camera.far = 60;
  key.shadow.bias = -0.0004;
  key.shadow.normalBias = 0.03;
  scene.add(key);
  scene.add(key.target);

  const rim = new THREE.DirectionalLight(0x6f9fd8, 0.35);
  rim.position.set(-10, 8, -9);
  scene.add(rim);

  // ------------------------------------------------------------
  // Shared materials (kept across map rebuilds)
  // ------------------------------------------------------------
  const floorTexture = makeFloorTexture();
  const floorMaterial = new THREE.MeshStandardMaterial({ map: floorTexture, roughness: 0.95, metalness: 0 });
  const wallMaterial = new THREE.MeshStandardMaterial({ color: 0x4b4237, roughness: 0.92, metalness: 0.02 });
  const glowTexture = makeGlowTexture();
  const stoneMaterial = new THREE.MeshStandardMaterial({ color: 0x3c332a, roughness: 0.9, metalness: 0.05 });
  const emberMaterial = new THREE.MeshBasicMaterial({ color: 0xff7a2a, toneMapped: false });
  const flameMaterial = new THREE.MeshBasicMaterial({ color: 0xffa64d, transparent: true, opacity: 0.92, toneMapped: false });
  const flameCoreMaterial = new THREE.MeshBasicMaterial({ color: 0xffe0a0, transparent: true, opacity: 0.9, toneMapped: false });

  // ------------------------------------------------------------
  // Per-map state, rebuilt by applyMap
  // ------------------------------------------------------------
  let map = null;
  let width = CONFIG.size.width;
  let depth = CONFIG.size.depth;
  const wallHeight = CONFIG.wallHeight;
  let braziers = [];
  let crowd = [];
  let crowdBodies = null;
  let crowdHeads = null;
  const crowdDummy = new THREE.Object3D();
  const headOffset = new THREE.Matrix4().makeTranslation(0, 0.3, 0);
  let crowdCheer = 0.15;
  let portcullises = [];
  let gateTarget = 0;
  let gateProgress = 0;
  let floor = null;
  let walls = [];

  // Raise the crowd's energy (hits, KO, round start).
  const cheer = (power = 0.5) => {
    crowdCheer = Math.max(crowdCheer, power);
  };

  function openGates() { gateTarget = 0; }
  function closeGates() { gateTarget = 1; }

  // Drop the geometry of the previous map (materials are shared and stay).
  function clearMap() {
    group.traverse((child) => {
      if (child.isMesh && child.geometry) child.geometry.dispose();
    });
    group.clear();
    braziers = [];
    crowd = [];
    portcullises = [];
    walls = [];
    floor = null;
  }

  function applyMap(mapDef) {
    clearMap();
    map = mapDef;
    width = map.size.width;
    depth = map.size.depth;
    gateProgress = 0;
    gateTarget = 0;

    // Walls: the map lists its sides; missing ones are open (void edges).
    const wallX = map.hasWall('east') && map.hasWall('west');
    const wallZ = map.hasWall('north') && map.hasWall('south');
    bounds.halfWidth = width / 2 - (wallX ? WALL_THICKNESS / 2 : 0);
    bounds.halfDepth = depth / 2 - (wallZ ? WALL_THICKNESS / 2 : 0);
    bounds.openX = !wallX;
    bounds.openZ = !wallZ;

    // Shadow camera covers the whole arena.
    key.shadow.camera.left = -width / 2 - 4;
    key.shadow.camera.right = width / 2 + 4;
    key.shadow.camera.top = depth / 2 + 4;
    key.shadow.camera.bottom = -depth / 2 - 4;
    key.shadow.camera.updateProjectionMatrix();

    // ---- Lighting follows the map's mood, but stays bright ----
    // The hemisphere light is what fills shadows: it takes the map's sky and
    // floor colors so shadowed areas match the environment instead of going
    // black. The key light still casts the shadows, tinted toward warm white.
    const sky = new THREE.Color(map.theme.sky);
    hemi.color.copy(sky).lerp(new THREE.Color(0xffffff), 0.55);
    hemi.groundColor.set(map.theme.floor).lerp(new THREE.Color(0xffffff), 0.3);
    hemi.intensity = 1.4;
    key.color.copy(sky).lerp(new THREE.Color(0xfff2dd), 0.75);
    key.intensity = 1.4;
    rim.color.copy(sky);
    rim.intensity = 0.7;

    // ---- Floor ----------------------------------------------
    floorTexture.repeat.set(Math.max(2, width / 5), Math.max(2, depth / 5));
    floorMaterial.color.set(map.theme.floor);
    floor = new THREE.Mesh(new THREE.PlaneGeometry(width, depth), floorMaterial);
    floor.rotation.x = -Math.PI / 2;
    floor.receiveShadow = true;
    group.add(floor);

    // ---- Walls ----------------------------------------------
    wallMaterial.color.set(map.theme.wall);
    const wallDefs = {
      north: { size: [width + WALL_THICKNESS * 2, wallHeight, WALL_THICKNESS], pos: [0, wallHeight / 2, -depth / 2] },
      south: { size: [width + WALL_THICKNESS * 2, wallHeight, WALL_THICKNESS], pos: [0, wallHeight / 2, depth / 2] },
      west: { size: [WALL_THICKNESS, wallHeight, depth], pos: [-width / 2, wallHeight / 2, 0] },
      east: { size: [WALL_THICKNESS, wallHeight, depth], pos: [width / 2, wallHeight / 2, 0] },
    };
    for (const side of ['north', 'south', 'west', 'east']) {
      if (!map.hasWall(side)) continue;
      const def = wallDefs[side];
      const wall = new THREE.Mesh(new THREE.BoxGeometry(...def.size), wallMaterial);
      wall.position.set(...def.pos);
      wall.castShadow = true;
      wall.receiveShadow = true;
      group.add(wall);
      walls.push(wall);
    }

    // ---- Braziers -------------------------------------------
    obstacles.length = 0;
    const radius = CONFIG.brazierRadius;
    for (const spot of map.braziers) {
      const brazier = new THREE.Group();
      brazier.position.set(spot.x, 0, spot.z);
      group.add(brazier);
      obstacles.push({ x: spot.x, z: spot.z, radius });

      // Foot and bowl.
      const foot = new THREE.Mesh(new THREE.CylinderGeometry(0.45 * radius, 0.62 * radius, 0.28, 10), stoneMaterial);
      foot.position.y = 0.14;
      foot.castShadow = true;
      brazier.add(foot);

      const bowl = new THREE.Mesh(new THREE.CylinderGeometry(0.55 * radius, 0.42 * radius, 0.42, 10), stoneMaterial);
      bowl.position.y = 0.42;
      bowl.castShadow = true;
      brazier.add(bowl);

      // Glowing embers inside the bowl.
      const embers = new THREE.Mesh(new THREE.CircleGeometry(0.44 * radius, 16), emberMaterial);
      embers.rotation.x = -Math.PI / 2;
      embers.position.y = 0.6;
      brazier.add(embers);

      // Two flame cones (outer + hot core).
      const flame = new THREE.Mesh(new THREE.ConeGeometry(0.34 * radius, 0.95, 7), flameMaterial);
      flame.position.y = 1.02;
      brazier.add(flame);

      const flameCore = new THREE.Mesh(new THREE.ConeGeometry(0.18 * radius, 0.55, 6), flameCoreMaterial);
      flameCore.position.y = 0.92;
      brazier.add(flameCore);

      // Halo sprite.
      const halo = new THREE.Sprite(
        new THREE.SpriteMaterial({
          map: glowTexture,
          transparent: true,
          opacity: 0.7,
          depthWrite: false,
          blending: THREE.AdditiveBlending,
          toneMapped: false,
        })
      );
      halo.position.y = 1.05;
      halo.scale.set(3.2, 3.2, 1);
      brazier.add(halo);

      // Warm light. r160 uses physical units: intensity is candela.
      const light = new THREE.PointLight(0xff9a4d, 26, 20, 2);
      light.position.y = 1.4;
      brazier.add(light);

      braziers.push({ flame, flameCore, halo, light, phase: braziers.length * 2.1, baseIntensity: 26 });
    }

    // ---- Colosseum seating with sitting spectators --------
    // Stands only on sides that have a wall; an open side looks out into the void.
    {
      const benchMaterial = new THREE.MeshStandardMaterial({ color: 0x5a5040, roughness: 0.9 });
      const shirtPalette = [0x7a2b26, 0x2f4a72, 0x6b5a2e, 0x4a5a3a, 0x5a3a5e, 0x8a6a3a, 0x3a3a44, 0x7a4a2e];
      const skinPalette = [0xc99b74, 0xb0806a, 0x8a5a42, 0xe0b090];

      const sides = [
        { axis: 'x', side: 'west', sign: -1, length: depth },
        { axis: 'x', side: 'east', sign: 1, length: depth },
        { axis: 'z', side: 'north', sign: -1, length: width },
        { axis: 'z', side: 'south', sign: 1, length: width },
      ];

      const tiers = 3;
      for (const sideDef of sides) {
        if (!map.hasWall(sideDef.side)) continue;
        for (let tier = 0; tier < tiers; tier += 1) {
          const offset = (sideDef.axis === 'x' ? width / 2 : depth / 2) + 1 + tier * 0.95;
          const y = wallHeight + 0.5 + tier * 0.8;

          const bench = new THREE.Mesh(
            new THREE.BoxGeometry(sideDef.axis === 'x' ? 1.15 : sideDef.length + 2, 0.36, sideDef.axis === 'x' ? sideDef.length + 2 : 1.15),
            benchMaterial
          );
          bench.position.set(
            sideDef.axis === 'x' ? sideDef.sign * offset : 0,
            y - 0.36,
            sideDef.axis === 'x' ? 0 : sideDef.sign * offset
          );
          group.add(bench);

          const count = Math.floor(sideDef.length / 0.8);
          for (let i = 0; i < count; i += 1) {
            const along = -sideDef.length / 2 + (i + 0.5) * (sideDef.length / count);
            const x = sideDef.axis === 'x' ? sideDef.sign * offset : along;
            const z = sideDef.axis === 'x' ? along : sideDef.sign * offset;
            crowd.push({
              x, z, y,
              rot: Math.atan2(-x, -z), // face the arena
              phase: Math.random() * Math.PI * 2,
              speed: 1.5 + Math.random() * 2,
              scale: 0.85 + Math.random() * 0.3,
              shirt: shirtPalette[Math.floor(Math.random() * shirtPalette.length)],
              skin: skinPalette[Math.floor(Math.random() * skinPalette.length)],
            });
          }
        }
      }

      crowdBodies = new THREE.InstancedMesh(
        new THREE.CapsuleGeometry(0.13, 0.3, 3, 6),
        new THREE.MeshStandardMaterial({ roughness: 0.9 }),
        crowd.length
      );
      crowdHeads = new THREE.InstancedMesh(
        new THREE.SphereGeometry(0.1, 6, 5),
        new THREE.MeshStandardMaterial({ roughness: 0.85 }),
        crowd.length
      );

      const color = new THREE.Color();
      crowd.forEach((person, index) => {
        crowdDummy.position.set(person.x, person.y + 0.25, person.z);
        crowdDummy.rotation.set(0, person.rot, 0);
        crowdDummy.scale.setScalar(person.scale);
        crowdDummy.updateMatrix();
        crowdBodies.setMatrixAt(index, crowdDummy.matrix);
        crowdHeads.setMatrixAt(index, crowdDummy.matrix.clone().multiply(headOffset));
        color.setHex(person.shirt);
        crowdBodies.setColorAt(index, color);
        color.setHex(person.skin);
        crowdHeads.setColorAt(index, color);
      });

      crowdBodies.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      crowdHeads.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      group.add(crowdBodies, crowdHeads);
    }

    // ---- Entrance gates, where the fighters walk in ---------
    {
      const stone = new THREE.MeshStandardMaterial({ color: 0x5a5040, roughness: 0.9 });
      const stoneDark = new THREE.MeshStandardMaterial({ color: 0x3a3226, roughness: 0.92 });
      const iron = new THREE.MeshStandardMaterial({ color: 0x1a1712, roughness: 0.5, metalness: 0.6 });

      for (const sign of [-1, 1]) {
        // Gates sit on the east/west walls; an open side has no gate.
        const side = sign > 0 ? 'east' : 'west';
        if (!map.hasWall(side)) continue;

        const gate = new THREE.Group();
        gate.position.set(sign * (width / 2 - 0.4), 0, 0);
        gate.rotation.y = sign > 0 ? -Math.PI / 2 : Math.PI / 2; // face the arena
        group.add(gate);

        // Dark opening behind the arch.
        const opening = new THREE.Mesh(new THREE.PlaneGeometry(2.3, 3.3), new THREE.MeshBasicMaterial({ color: 0x060402 }));
        opening.position.set(0, 1.65, 0.05);
        gate.add(opening);

        for (const post of [-1, 1]) {
          const pillar = new THREE.Mesh(new THREE.BoxGeometry(0.6, 3.6, 0.9), stone);
          pillar.position.set(post * 1.45, 1.8, 0);
          pillar.castShadow = true;
          gate.add(pillar);

          const base = new THREE.Mesh(new THREE.BoxGeometry(0.8, 0.25, 1.1), stoneDark);
          base.position.set(post * 1.45, 0.12, 0);
          gate.add(base);

          const capital = new THREE.Mesh(new THREE.BoxGeometry(0.8, 0.22, 1.1), stoneDark);
          capital.position.set(post * 1.45, 3.65, 0);
          gate.add(capital);
        }

        const arch = new THREE.Mesh(new THREE.TorusGeometry(1.12, 0.22, 8, 28, Math.PI), stone);
        arch.position.set(0, 3.5, 0);
        gate.add(arch);

        const lintel = new THREE.Mesh(new THREE.BoxGeometry(3.6, 0.32, 1.0), stone);
        lintel.position.set(0, 4.68, 0);
        gate.add(lintel);

        // Portcullis: raised while the fighters enter, dropped afterwards.
        const portcullis = new THREE.Group();
        portcullis.position.set(0, 5.4, 0.1);
        for (let i = -2; i <= 2; i += 1) {
          const bar = new THREE.Mesh(new THREE.BoxGeometry(0.06, 2.6, 0.06), iron);
          bar.position.set(i * 0.4, -1.3, 0);
          portcullis.add(bar);
        }
        for (const y of [-0.5, -1.5]) {
          const cross = new THREE.Mesh(new THREE.BoxGeometry(1.8, 0.08, 0.07), iron);
          cross.position.set(0, y, 0);
          portcullis.add(cross);
        }
        gate.add(portcullis);
        portcullises.push(portcullis);
      }
    }
  }

  // ------------------------------------------------------------
  // Per-frame animation
  // ------------------------------------------------------------
  function update(dt, time) {
    for (const brazier of braziers) {
      const flicker =
        0.85 + Math.sin(time * 9 + brazier.phase) * 0.1 + Math.sin(time * 23 + brazier.phase * 2) * 0.05;
      brazier.light.intensity = brazier.baseIntensity * flicker;
      brazier.flame.scale.y = 0.9 + flicker * 0.25;
      brazier.flame.rotation.y = time * 1.7 + brazier.phase;
      brazier.flameCore.scale.y = 0.85 + flicker * 0.3;
      brazier.halo.material.opacity = 0.5 + flicker * 0.25;
    }

    // Seated crowd: a gentle wave that grows when the arena cheers.
    crowdCheer = Math.max(0.15, crowdCheer - dt * 0.4);
    if (crowdBodies) {
      for (let i = 0; i < crowd.length; i += 1) {
        const person = crowd[i];
        const bounce = Math.abs(Math.sin(time * person.speed + person.phase)) * (0.01 + crowdCheer * 0.05);
        crowdDummy.position.set(person.x, person.y + 0.25 + bounce, person.z);
        crowdDummy.rotation.set(0, person.rot, 0);
        crowdDummy.scale.setScalar(person.scale);
        crowdDummy.updateMatrix();
        crowdBodies.setMatrixAt(i, crowdDummy.matrix);
        crowdHeads.setMatrixAt(i, crowdDummy.matrix.clone().multiply(headOffset));
      }
      crowdBodies.instanceMatrix.needsUpdate = true;
      crowdHeads.instanceMatrix.needsUpdate = true;
    }

    // Portcullis drops after the fighters have entered.
    gateProgress += (gateTarget - gateProgress) * Math.min(1, dt * 4);
    if (Math.abs(gateTarget - gateProgress) < 0.01) gateProgress = gateTarget;
    for (const portcullis of portcullises) {
      portcullis.position.y = 5.4 - 3.2 * gateProgress; // closed at y = 2.2
    }
  }

  return {
    group, update, applyMap, cheer, obstacles, bounds,
    get floor() { return floor; },
    get walls() { return walls; },
    get braziers() { return braziers; },
    get crowd() { return crowd; },
    get map() { return map; },
    gates: { open: openGates, close: closeGates, progress: () => gateProgress },
  };
}
