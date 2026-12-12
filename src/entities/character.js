// Character builder: a low-poly blocky human assembled from Three.js
// primitives in a bone hierarchy (hips, torso, head, shoulders, elbows, hands,
// legs, knees, feet), with cosmetic clothing on top: hair, hat, accessory,
// top, bottoms and shoes.
//
// Cosmetic only (spec section 11): nothing here changes stats or hitboxes -
// collisions still use the player capsule in player.js.

import * as THREE from 'three';

// Arm bone lengths in meters (shoulder -> elbow -> hand). The two-handed grip
// solver in player.js uses the same numbers.
export const ARM_LENGTHS = { upper: 0.3, fore: 0.26 };

// ---- Look resolution ---------------------------------------
// A saved look stores option ids ("red", "wizard"...). Resolve them to hex
// colors from the shared palette (skin uses its own color list).
export function paletteHex(id, list) {
  if (!id) return '#ffffff';
  if (String(id).startsWith('#')) return id;
  const entries = list || GAME_CONFIG.customization.palette;
  const entry = entries.find((item) => (item && item.id ? item.id : item) === id);
  return entry && entry.hex ? entry.hex : '#ffffff';
}

function skinHex(id) {
  return paletteHex(id, GAME_CONFIG.customization.skinColors);
}

export function resolveLook(saved = {}) {
  return {
    // A custom fighter name (optional; the HUD falls back to "PLAYER n").
    name: saved.name || '',
    skin: skinHex(saved.skin),
    hair: saved.hair || 'none',
    hairColor: paletteHex(saved.hairColor),
    hat: saved.hat || 'none',
    hatColor: paletteHex(saved.hatColor),
    accessory: saved.accessory || 'none',
    accessoryColor: paletteHex(saved.accessoryColor),
    top: saved.top || 'tshirt',
    topColor: paletteHex(saved.topColor),
    bottom: saved.bottom || 'pants',
    bottomColor: paletteHex(saved.bottomColor),
    shoes: saved.shoes || 'boots',
    shoesColor: paletteHex(saved.shoesColor),
    // Identity colors for the HUD health bar and the outline (dropped
    // weapons, beacons and the ring under the fighter).
    healthColor: paletteHex(saved.healthColor),
    weaponColor: paletteHex(saved.weaponColor),
  };
}

// The default look for 'p1' or 'p2'.
export function defaultLook(playerKey) {
  return resolveLook(GAME_CONFIG.customization.defaults[playerKey]);
}

// ---- Builder -----------------------------------------------
export function buildCharacter(look) {
  const group = new THREE.Group();
  const materials = [];
  const tracked = new Set();

  function track(material) {
    if (!tracked.has(material)) {
      tracked.add(material);
      materials.push(material);
    }
    return material;
  }

  function mat(color, options = {}) {
    return track(new THREE.MeshStandardMaterial({ color, roughness: 0.72, metalness: 0.06, ...options }));
  }

  // A shadow-casting primitive at a local position.
  function box(w, h, d, material, x = 0, y = 0, z = 0) {
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), material);
    mesh.position.set(x, y, z);
    mesh.castShadow = true;
    return mesh;
  }

  const skin = mat(look.skin);
  const top = mat(look.topColor);
  const bottom = mat(look.bottomColor);
  const shoes = mat(look.shoesColor);
  const hair = mat(look.hairColor);
  const hat = mat(look.hatColor);
  const accent = mat(look.accessoryColor);
  const eye = mat('#1a1410', { roughness: 0.4 });

  // ---- Skeleton --------------------------------------------
  // Hips sit at 0.9 m; the torso, head, arms and legs hang off them.
  const hips = new THREE.Group();
  hips.position.y = 0.9;
  group.add(hips);

  const torso = new THREE.Group();
  torso.position.y = 0.14;
  hips.add(torso);

  const head = new THREE.Group();
  head.position.y = 0.4;
  torso.add(head);

  // ---- Head ------------------------------------------------
  head.add(box(0.26, 0.26, 0.24, skin, 0, 0.13, 0));
  for (const side of [-1, 1]) head.add(box(0.04, 0.05, 0.02, eye, side * 0.06, 0.15, 0.125));

  // Hair styles. A hat that covers the head (everything except the headband)
  // is worn directly on it, the way humans wear hats: the hair tucks
  // underneath and only the parts that hang out at the back stay visible.
  const coversTop = look.hat !== 'none' && look.hat !== 'headband';
  if (look.hair !== 'none') {
    // Recessed at the front so it never shares a face with the forehead.
    head.add(box(0.28, coversTop ? 0.035 : 0.06, 0.25, hair, 0, coversTop ? 0.245 : 0.27, -0.02));
    if (look.hair === 'spiky' && !coversTop) {
      for (let i = 0; i < 5; i += 1) {
        const spike = new THREE.Mesh(new THREE.ConeGeometry(0.035, 0.12, 6), hair);
        spike.position.set(-0.1 + i * 0.05, 0.34, -0.05 + (i % 2) * 0.08);
        head.add(spike);
      }
    } else if (look.hair === 'long') {
      head.add(box(0.3, 0.34, 0.05, hair, 0, 0.1, -0.135));
    } else if (look.hair === 'ponytail') {
      // A tie at the back of the head, with the tail hanging from it.
      head.add(box(0.05, 0.05, 0.05, hair, 0, 0.2, -0.13));
      const tail = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.025, 0.28, 6), hair);
      tail.position.set(0, 0.08, -0.16);
      tail.rotation.x = 0.25;
      head.add(tail);
    }
  }

  // Hats (each one a handful of primitives, per the config's build notes).
  const dome = (radius, material, y) => {
    const mesh = new THREE.Mesh(
      new THREE.SphereGeometry(radius, 12, 8, 0, Math.PI * 2, 0, Math.PI / 2),
      material
    );
    mesh.position.y = y;
    mesh.castShadow = true;
    return mesh;
  };

  // Hats sit directly on the head; the hair above tucks under them.
  const hatGroup = new THREE.Group();
  head.add(hatGroup);

  if (look.hat === 'cap') {
    // Sits right on the skull (no gap on a bald head) with a front brim.
    hatGroup.add(dome(0.145, hat, 0.25));
    hatGroup.add(box(0.22, 0.03, 0.14, hat, 0, 0.245, 0.185));
  } else if (look.hat === 'helmet') {
    // A proper helm: a dome on the skull, a rim band around the sides and
    // back, a brow bar, cheek guards, a nose guard and a crest.
    hatGroup.add(dome(0.17, hat, 0.23));
    const rim = new THREE.Mesh(
      new THREE.CylinderGeometry(0.17, 0.17, 0.12, 16, 1, true, Math.PI * 0.28, Math.PI * 1.44),
      hat
    );
    rim.position.y = 0.175;
    hatGroup.add(rim);
    hatGroup.add(box(0.3, 0.05, 0.05, hat, 0, 0.21, 0.135));           // brow bar
    for (const side of [-1, 1]) {
      hatGroup.add(box(0.05, 0.14, 0.16, hat, side * 0.15, 0.08, 0.03)); // cheek guards
    }
    hatGroup.add(box(0.035, 0.13, 0.035, hat, 0, 0.14, 0.14));         // nose guard
    hatGroup.add(box(0.035, 0.1, 0.2, hat, 0, 0.36, -0.02));           // crest ridge
    hatGroup.add(box(0.055, 0.05, 0.08, hat, 0, 0.43, -0.02));         // crest tip
  } else if (look.hat === 'hood') {
    // A thin blocky hood: flat cloth panels surrounding the head, open at the face.
    hatGroup.add(box(0.36, 0.04, 0.36, hat, 0, 0.285, -0.02));             // top
    hatGroup.add(box(0.36, 0.36, 0.035, hat, 0, 0.12, -0.165));            // back
    for (const side of [-1, 1]) {
      hatGroup.add(box(0.035, 0.36, 0.3, hat, side * 0.1575, 0.12, -0.02)); // sides
    }
    hatGroup.add(box(0.29, 0.035, 0.05, hat, 0, 0.25, 0.145));             // brim over the brow
    hatGroup.add(box(0.3, 0.1, 0.04, hat, 0, -0.03, -0.14));               // neck drape
  } else if (look.hat === 'headband') {
    hatGroup.add(box(0.29, 0.045, 0.27, hat, 0, 0.2, 0));
  } else if (look.hat === 'wizard') {
    const cone = new THREE.Mesh(new THREE.ConeGeometry(0.13, 0.34, 8), hat);
    cone.position.y = 0.43;
    cone.castShadow = true;
    hatGroup.add(cone);
    const brim = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.22, 0.02, 12), hat);
    brim.position.y = 0.265;
    hatGroup.add(brim);
  } else if (look.hat === 'crown') {
    const ring = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.14, 0.06, 12, 1, true), hat);
    ring.position.y = 0.29;
    hatGroup.add(ring);
    for (let i = 0; i < 5; i += 1) {
      const point = new THREE.Mesh(new THREE.ConeGeometry(0.025, 0.08, 4), hat);
      const angle = (i / 5) * Math.PI * 2;
      point.position.set(Math.cos(angle) * 0.12, 0.36, Math.sin(angle) * 0.12);
      hatGroup.add(point);
    }
  } else if (look.hat === 'topHat') {
    const tube = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.12, 0.28, 10), hat);
    tube.position.y = 0.42;
    tube.castShadow = true;
    hatGroup.add(tube);
    const brim = new THREE.Mesh(new THREE.CylinderGeometry(0.2, 0.2, 0.02, 12), hat);
    brim.position.y = 0.27;
    hatGroup.add(brim);
  }

  // Accessories.
  if (look.accessory === 'glasses') {
    for (const side of [-1, 1]) {
      head.add(box(0.08, 0.05, 0.02, accent, side * 0.06, 0.152, 0.13));     // lens
      head.add(box(0.01, 0.01, 0.22, accent, side * 0.131, 0.152, 0.01));   // temple arm to the ear
    }
    head.add(box(0.04, 0.015, 0.02, accent, 0, 0.152, 0.13));               // bridge
  } else if (look.accessory === 'eyepatch') {
    head.add(box(0.08, 0.06, 0.02, accent, 0.06, 0.15, 0.13));
    head.add(box(0.3, 0.015, 0.28, accent, 0, 0.17, 0));
  } else if (look.accessory === 'scarf') {
    // A scarf wrapped all the way around the bottom of the head, with a knot
    // and a hanging end at the front.
    head.add(box(0.32, 0.08, 0.06, accent, 0, -0.01, 0.145));           // front
    head.add(box(0.32, 0.08, 0.06, accent, 0, -0.01, -0.145));          // back
    for (const side of [-1, 1]) {
      head.add(box(0.06, 0.08, 0.28, accent, side * 0.145, -0.01, 0));  // sides
    }
    head.add(box(0.09, 0.1, 0.07, accent, 0.08, -0.06, 0.15));          // knot
    const tail = box(0.08, 0.24, 0.03, accent, 0.09, -0.2, 0.15);       // hanging end
    tail.rotation.x = 0.08;
    head.add(tail);
  } else if (look.accessory === 'ninjaMask') {
    head.add(box(0.27, 0.12, 0.25, accent, 0, 0.06, 0));
  }

  // ---- Torso and top --------------------------------------
  const chest = box(0.38, 0.4, 0.24, top, 0, 0.2, 0);
  torso.add(chest);
  if (look.top === 'armorVest') {
    chest.scale.set(1.08, 1.02, 1.1);
    for (const side of [-1, 1]) torso.add(box(0.16, 0.1, 0.2, top, side * 0.24, 0.36, 0));
  } else if (look.top === 'tunic') {
    torso.add(box(0.34, 0.18, 0.26, top, 0, -0.06, 0));
  } else if (look.top === 'robe') {
    // The robe falls from the chest to the knees in tapered layers that hug
    // the body - no hollow box with air inside.
    torso.add(box(0.37, 0.24, 0.25, top, 0, -0.08, 0));
    torso.add(box(0.34, 0.24, 0.23, top, 0, -0.3, 0));
    torso.add(box(0.3, 0.16, 0.21, top, 0, -0.48, 0));
    torso.add(box(0.4, 0.05, 0.27, mat('#3a2a1a'), 0, 0.02, 0)); // belt
  } else if (look.top === 'hoodie') {
    // The hood lies folded behind the neck.
    const hood = new THREE.Mesh(new THREE.SphereGeometry(0.13, 10, 8, 0, Math.PI * 2, 0, Math.PI * 0.55), top);
    hood.rotation.x = -Math.PI / 2.4;
    hood.position.set(0, 0.34, -0.16);
    torso.add(hood);
  }

  // A hood comes with a cape hanging from the shoulders, close to the back.
  if (look.hat === 'hood') {
    const cape = box(0.46, 0.92, 0.045, hat, 0, -0.06, -0.15);
    cape.rotation.x = 0.06;
    torso.add(cape);
  }

  // ---- Arms ------------------------------------------------
  const longSleeve = look.top === 'hoodie' || look.top === 'robe';
  const shortSleeve = look.top === 'tshirt' || look.top === 'tunic' || look.top === 'armorVest';
  const shoulders = {};
  const elbows = {};
  const hands = {};

  for (const side of ['left', 'right']) {
    const sign = side === 'left' ? -1 : 1;

    const shoulder = new THREE.Group();
    shoulder.position.set(sign * 0.25, 0.34, 0);
    torso.add(shoulder);
    shoulder.add(box(0.11, 0.3, 0.11, skin, 0, -0.14, 0));
    if (longSleeve) shoulder.add(box(0.13, 0.28, 0.13, top, 0, -0.14, 0));
    else if (shortSleeve) shoulder.add(box(0.13, 0.14, 0.13, top, 0, -0.07, 0));

    const elbow = new THREE.Group();
    elbow.position.y = -ARM_LENGTHS.upper;
    shoulder.add(elbow);
    elbow.add(box(0.1, 0.24, 0.1, skin, 0, -0.12, 0));
    if (longSleeve) elbow.add(box(0.12, 0.22, 0.12, top, 0, -0.12, 0));

    const hand = new THREE.Group();
    hand.position.y = -ARM_LENGTHS.fore;
    elbow.add(hand);
    hand.add(box(0.1, 0.12, 0.1, skin, 0, -0.05, 0));

    shoulders[side] = shoulder;
    elbows[side] = elbow;
    hands[side] = hand;
  }

  // ---- Hips and bottoms -----------------------------------
  hips.add(box(0.32, 0.16, 0.22, bottom, 0, 0, 0));
  if (look.bottom === 'kilt') hips.add(box(0.4, 0.24, 0.3, bottom, 0, -0.12, 0));

  // ---- Legs and shoes -------------------------------------
  const legs = {};
  const knees = {};

  for (const side of ['left', 'right']) {
    const sign = side === 'left' ? -1 : 1;

    const leg = new THREE.Group();
    leg.position.set(sign * 0.1, -0.04, 0);
    hips.add(leg);
    leg.add(box(0.14, 0.44, 0.16, bottom, 0, -0.22, 0));

    const knee = new THREE.Group();
    knee.position.y = -0.44;
    leg.add(knee);
    // Shorts end at the knee: the lower leg is bare skin.
    knee.add(box(0.12, 0.38, 0.14, look.bottom === 'shorts' ? skin : bottom, 0, -0.19, 0));

    if (look.shoes === 'boots') {
      knee.add(box(0.14, 0.24, 0.16, shoes, 0, -0.27, 0));
      knee.add(box(0.16, 0.05, 0.18, shoes, 0, -0.2, 0));   // folded cuff
      knee.add(box(0.13, 0.1, 0.24, shoes, 0, -0.37, 0.06));
    } else if (look.shoes === 'sneakers') {
      knee.add(box(0.13, 0.1, 0.22, shoes, 0, -0.36, 0.05));
      knee.add(box(0.14, 0.03, 0.24, mat('#ffffff'), 0, -0.405, 0.05)); // white sole on the floor
    } else {
      // Sandals: a flat sole plus one strap.
      knee.add(box(0.14, 0.04, 0.24, shoes, 0, -0.4, 0.05));
      knee.add(box(0.14, 0.04, 0.06, shoes, 0, -0.34, 0.05));
    }

    legs[side] = leg;
    knees[side] = knee;
  }

  return { group, materials, hips, torso, head, shoulders, elbows, hands, legs, knees };
}
