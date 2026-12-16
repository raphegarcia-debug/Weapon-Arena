// Primitive 3D models for every weapon, gripped at the origin and pointing +z.
// Built from boxes, cylinders, cones and spheres - no external assets.

import * as THREE from 'three';

export function buildWeaponModel(weaponId, color = 0xe63946) {
  const mats = {
    steel: new THREE.MeshStandardMaterial({ color: 0xcfd6dd, roughness: 0.3, metalness: 0.85 }),
    dark: new THREE.MeshStandardMaterial({ color: 0x4a5058, roughness: 0.5, metalness: 0.6 }),
    wood: new THREE.MeshStandardMaterial({ color: 0x6b4a2a, roughness: 0.85 }),
    leather: new THREE.MeshStandardMaterial({ color: 0x3a2a1a, roughness: 0.8 }),
    gold: new THREE.MeshStandardMaterial({ color: 0xc9a25a, roughness: 0.4, metalness: 0.7 }),
    ice: new THREE.MeshStandardMaterial({ color: 0x9fe8ff, roughness: 0.1, metalness: 0.2, transparent: true, opacity: 0.85 }),
    poison: new THREE.MeshStandardMaterial({ color: 0x5fd35f, roughness: 0.3, emissive: 0x1d4a1a }),
    fire: new THREE.MeshBasicMaterial({ color: 0xffa24d, toneMapped: false }),
    mud: new THREE.MeshStandardMaterial({ color: 0x5a4030, roughness: 0.95 }),
    cloth: new THREE.MeshStandardMaterial({ color, roughness: 0.8 }),
    white: new THREE.MeshStandardMaterial({ color: 0xf2f8ff, roughness: 0.6 }),
  };

  const group = new THREE.Group();

  const box = (w, h, d, mat, x = 0, y = 0, z = 0) => {
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
    mesh.position.set(x, y, z);
    group.add(mesh);
    return mesh;
  };
  const cyl = (rTop, rBottom, h, mat, x = 0, y = 0, z = 0) => {
    const mesh = new THREE.Mesh(new THREE.CylinderGeometry(rTop, rBottom, h, 8), mat);
    mesh.position.set(x, y, z);
    mesh.rotation.x = Math.PI / 2; // lay along +z
    group.add(mesh);
    return mesh;
  };
  const cone = (r, h, mat, x = 0, y = 0, z = 0) => {
    const mesh = new THREE.Mesh(new THREE.ConeGeometry(r, h, 8), mat);
    mesh.position.set(x, y, z);
    mesh.rotation.x = Math.PI / 2; // point +z
    group.add(mesh);
    return mesh;
  };
  const ball = (r, mat, x = 0, y = 0, z = 0) => {
    const mesh = new THREE.Mesh(new THREE.SphereGeometry(r, 10, 8), mat);
    mesh.position.set(x, y, z);
    group.add(mesh);
    return mesh;
  };

  switch (weaponId) {
    // ---------------- 1H melee ----------------
    case 'daggers':
      box(0.05, 0.018, 0.44, mats.steel, 0, 0, 0.27);
      cone(0.035, 0.12, mats.steel, 0, 0, 0.55);
      box(0.11, 0.03, 0.03, mats.gold, 0, 0, 0.05);
      cyl(0.022, 0.022, 0.12, mats.leather, 0, 0, -0.04);
      break;

    case 'swords':
      box(0.07, 0.022, 0.9, mats.steel, 0, 0, 0.55);
      cone(0.05, 0.14, mats.steel, 0, 0, 1.07);
      box(0.26, 0.045, 0.05, mats.gold, 0, 0, 0.08);
      cyl(0.028, 0.028, 0.2, mats.leather, 0, 0, -0.06);
      ball(0.035, mats.gold, 0, 0, -0.18);
      break;

    case 'iceSpear':
      cyl(0.028, 0.028, 1.5, mats.wood, 0, 0, 0.7);
      cone(0.08, 0.4, mats.white, 0, 0, 1.65);
      box(0.16, 0.03, 0.03, mats.white, 0, 0, 1.32);
      ball(0.05, mats.white, 0, 0, 1.45);
      break;

    case 'hammers':
      cyl(0.03, 0.03, 0.8, mats.wood, 0, 0, 0.42);
      box(0.32, 0.3, 0.34, mats.dark, 0, 0, 0.88);
      box(0.34, 0.06, 0.36, mats.steel, 0, 0, 0.88);
      break;

    case 'meleeAxe':
      cyl(0.03, 0.03, 0.85, mats.wood, 0, 0, 0.45);
      box(0.04, 0.28, 0.22, mats.steel, 0, 0, 0.82);
      cone(0.14, 0.2, mats.steel, 0, 0.02, 0.98);
      break;

    case 'torch':
      cyl(0.028, 0.038, 0.42, mats.wood, 0, 0, 0.22);
      cyl(0.05, 0.04, 0.08, mats.leather, 0, 0, 0.42);
      cone(0.07, 0.22, mats.fire, 0, 0, 0.55);
      ball(0.06, mats.fire, 0, 0, 0.5);
      break;

    case 'flail':
      cyl(0.028, 0.028, 0.34, mats.leather, 0, 0, 0.17);
      for (let i = 0; i < 5; i += 1) ball(0.022, mats.dark, 0, 0, 0.36 + i * 0.1);
      ball(0.12, mats.dark, 0, 0, 1.0);
      for (let i = 0; i < 6; i += 1) {
        const angle = (i / 6) * Math.PI * 2;
        const spike = cone(0.03, 0.1, mats.steel, Math.cos(angle) * 0.12, Math.sin(angle) * 0.12, 1.0);
        spike.rotation.z = angle - Math.PI / 2;
        spike.rotation.x = 0;
      }
      break;

    case 'mudStick':
      cyl(0.03, 0.045, 0.55, mats.mud, 0, 0, 0.28);
      ball(0.06, mats.mud, 0, 0, 0.56);
      ball(0.04, mats.mud, 0.02, 0.03, 0.48);
      break;

    case 'chakram': {
      // A war ring: flat disc with a smaller hole, lying horizontal.
      const ring = new THREE.Mesh(new THREE.TorusGeometry(0.18, 0.045, 8, 20), mats.steel);
      ring.rotation.x = Math.PI / 2;
      group.add(ring);
      break;
    }

    case 'spikedShield': {
      const face = box(0.42, 0.55, 0.06, mats.wood, 0, 0, 0.12);
      face.rotation.z = 0;
      box(0.46, 0.06, 0.08, mats.gold, 0, 0.24, 0.12);
      box(0.46, 0.06, 0.08, mats.gold, 0, -0.24, 0.12);
      ball(0.07, mats.steel, 0, 0, 0.17);
      for (const [x, y] of [[-0.15, 0.16], [0.15, 0.16], [-0.15, -0.16], [0.15, -0.16]]) {
        cone(0.035, 0.12, mats.steel, x, y, 0.2);
      }
      break;
    }

    case 'whip': {
      // Long reach (4.375 m): grip, coil, then a tapered lash out to ~2.6.
      cyl(0.032, 0.026, 0.28, mats.leather, 0, 0, 0.14);
      ball(0.04, mats.gold, 0, 0, -0.03);
      ball(0.028, mats.gold, 0, 0, 0.28);
      for (let i = 0; i < 3; i += 1) {
        const ring = new THREE.Mesh(new THREE.TorusGeometry(0.045 - i * 0.004, 0.011, 6, 10), mats.leather);
        ring.position.z = 0.33 + i * 0.055;
        group.add(ring);
      }
      const curve = new THREE.CatmullRomCurve3([
        new THREE.Vector3(0, 0, 0.42),
        new THREE.Vector3(0.06, -0.12, 0.82),
        new THREE.Vector3(0.16, -0.3, 1.28),
        new THREE.Vector3(0.22, -0.42, 1.75),
        new THREE.Vector3(0.14, -0.5, 2.18),
        new THREE.Vector3(-0.02, -0.55, 2.62),
      ]);
      group.add(new THREE.Mesh(new THREE.TubeGeometry(curve, 24, 0.011, 5, false), mats.leather));
      ball(0.016, mats.gold, -0.02, -0.55, 2.62);
      break;
    }

    // ---------------- 1H throwing / ranged ----------------
    case 'throwingKnives':
      box(0.04, 0.012, 0.2, mats.steel, 0, 0, 0.14);
      cone(0.028, 0.08, mats.steel, 0, 0, 0.3);
      box(0.06, 0.02, 0.02, mats.gold, 0, 0, 0.03);
      cyl(0.018, 0.018, 0.08, mats.leather, 0, 0, -0.03);
      break;

    case 'shurikens': {
      // Flat four-point throwing star - a clean star silhouette, no square hub.
      const shape = new THREE.Shape();
      for (let i = 0; i < 8; i += 1) {
        const radius = i % 2 === 0 ? 0.2 : 0.05;
        const angle = (i / 8) * Math.PI * 2;
        const x = Math.cos(angle) * radius;
        const y = Math.sin(angle) * radius;
        if (i === 0) shape.moveTo(x, y);
        else shape.lineTo(x, y);
      }
      shape.closePath();
      group.add(new THREE.Mesh(new THREE.ShapeGeometry(shape), mats.steel));
      break;
    }

    case 'snowball':
      ball(0.13, mats.white, 0, 0, 0.1);
      ball(0.09, mats.white, 0.06, 0.05, 0.16);
      break;

    case 'blowDart':
      // Hollow blowpipe: long tube, mouthpiece, dark bore and a dart at the tip.
      cyl(0.024, 0.028, 0.62, mats.wood, 0, 0, 0.31);
      cyl(0.032, 0.032, 0.08, mats.leather, 0, 0, 0.02);
      cyl(0.012, 0.012, 0.26, mats.dark, 0, 0, 0.45);
      cone(0.016, 0.07, mats.poison, 0, 0, 0.6);
      break;

    // ---------------- 2H melee / throwing ----------------
    case 'greatsword':
      box(0.13, 0.03, 1.25, mats.steel, 0, 0, 0.72);
      cone(0.08, 0.2, mats.steel, 0, 0, 1.42);
      box(0.38, 0.06, 0.06, mats.gold, 0, 0, 0.1);
      cyl(0.032, 0.032, 0.3, mats.leather, 0, 0, -0.08);
      ball(0.045, mats.gold, 0, 0, -0.26);
      break;

    case 'javelins':
      cyl(0.024, 0.024, 1.05, mats.wood, 0, 0, 0.5);
      cone(0.045, 0.2, mats.steel, 0, 0, 1.1);
      cyl(0.03, 0.03, 0.16, mats.leather, 0, 0, 0.45);
      cone(0.03, 0.08, mats.steel, 0, 0, -0.04);
      break;

    // ---------------- 2H ranged ----------------
    case 'bow': {
      const curve = new THREE.CatmullRomCurve3([
        new THREE.Vector3(0, 0.62, -0.28),
        new THREE.Vector3(0, 0.32, -0.08),
        new THREE.Vector3(0, 0, 0),
        new THREE.Vector3(0, -0.32, -0.08),
        new THREE.Vector3(0, -0.62, -0.28),
      ]);
      group.add(new THREE.Mesh(new THREE.TubeGeometry(curve, 16, 0.022, 6, false), mats.wood));
      box(0.03, 0.22, 0.05, mats.leather, 0, 0, 0); // grip
      // String between the tips, on the archer's side.
      const string = new THREE.Mesh(new THREE.CylinderGeometry(0.004, 0.004, 1.24, 4), mats.white);
      string.position.set(0, 0, -0.28);
      group.add(string);
      break;
    }

    case 'crossbow':
      box(0.07, 0.07, 0.55, mats.wood, 0, 0, 0.28);
      box(0.52, 0.035, 0.05, mats.steel, 0, 0, 0.5);
      cyl(0.02, 0.02, 0.2, mats.steel, 0, 0, 0.02);
      box(0.02, 0.02, 0.3, mats.dark, 0, 0.05, 0.4);
      // Loaded bolt: shaft, steel head and fletching.
      cyl(0.012, 0.012, 0.36, mats.wood, 0, 0.055, 0.42);
      cone(0.025, 0.09, mats.steel, 0, 0.055, 0.64);
      box(0.028, 0.002, 0.07, mats.white, 0, 0.055, 0.3);
      box(0.002, 0.028, 0.07, mats.white, 0, 0.055, 0.3);
      break;

    case 'cannon':
      // Just the barrel - no base or wheels.
      cyl(0.09, 0.12, 0.65, mats.dark, 0, 0.02, 0.3);
      cyl(0.12, 0.1, 0.1, mats.steel, 0, 0.02, 0.66);
      cyl(0.055, 0.055, 0.08, mats.dark, 0, 0.02, -0.04);
      break;

    case 'scythe': {
      // A real scythe: a long snath with a grip, and a long curved blade
      // sweeping sideways from the tip.
      cyl(0.026, 0.034, 1.7, mats.wood, 0, 0, 0.55);      // snath along +z
      cyl(0.042, 0.042, 0.18, mats.leather, 0, 0, 0.34);  // grip wrap
      ball(0.045, mats.gold, 0, 0, -0.31);                // pommel

      // Collar where the blade meets the snath.
      box(0.1, 0.07, 0.18, mats.dark, 0, 0, 1.1);

      // Curved blade: a flattened torus arc lying in the snath's plane.
      const bladeGroup = new THREE.Group();
      const blade = new THREE.Mesh(new THREE.TorusGeometry(0.42, 0.05, 6, 16, Math.PI * 0.62), mats.steel);
      blade.scale.z = 0.22; // flatten the tube into a blade
      bladeGroup.add(blade);
      bladeGroup.rotation.x = -Math.PI / 2;
      // The blade sits on the SIDE of the snath (not on its tip).
      bladeGroup.position.set(0.42, 0, 1.1);
      bladeGroup.scale.set(-1, -1, 1);
      group.add(bladeGroup);
      break;
    }

    case 'potion': {
      // A round flask with a cork.
      const flask = new THREE.Mesh(new THREE.SphereGeometry(0.1, 10, 8), mats.poison);
      flask.position.z = 0.1;
      flask.name = 'potionLiquid'; // recolored by the held potion's effect
      group.add(flask);
      cyl(0.028, 0.028, 0.1, mats.wood, 0, 0, 0.2);
      ball(0.03, mats.wood, 0, 0, 0.26);
      break;
    }

    case 'wand': {
      // A slender rod with a crystal at the tip.
      cyl(0.016, 0.022, 0.5, mats.wood, 0, 0, 0.25);
      const gem = new THREE.Mesh(new THREE.OctahedronGeometry(0.06, 0), mats.ice);
      gem.position.z = 0.55;
      group.add(gem);
      break;
    }

    case 'fistsAndKicks': {
      // A wrapped fist with knuckle studs.
      box(0.09, 0.09, 0.12, mats.leather, 0, 0, 0.05);
      for (let i = 0; i < 3; i += 1) ball(0.014, mats.steel, -0.03 + i * 0.03, 0.05, 0.1);
      break;
    }

    case 'limbArm': {
      // A severed arm: upper arm, forearm and hand.
      const skin = new THREE.MeshStandardMaterial({ color: 0xd8a878, roughness: 0.7 });
      box(0.09, 0.09, 0.3, skin, 0.1, 0, 0.15);
      box(0.08, 0.08, 0.26, skin, 0.12, 0, 0.42);
      box(0.1, 0.1, 0.1, skin, 0.12, 0, 0.58);
      break;
    }

    case 'limbLeg': {
      // A severed leg: thigh, shin and foot.
      const skin = new THREE.MeshStandardMaterial({ color: 0xd8a878, roughness: 0.7 });
      box(0.13, 0.13, 0.42, skin, 0.12, 0, 0.21);
      box(0.11, 0.11, 0.38, skin, 0.13, 0, 0.59);
      box(0.12, 0.08, 0.22, skin, 0.13, -0.03, 0.86);
      break;
    }

    default:
      box(0.06, 0.02, 0.5, mats.steel, 0, 0, 0.3);
  }

  return group;
}
