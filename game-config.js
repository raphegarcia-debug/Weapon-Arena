// =====================================================================
//  DUEL OF THRONES – GAME CONFIG (balanced v1.0)
//  Times are in seconds, distances in meters, damage in health points.
//  Load this file before your game code and read stats from GAME_CONFIG.
// =====================================================================

const GAME_CONFIG = {

  // ------------------------------------------------------------------
  //  GLOBAL RULES
  // ------------------------------------------------------------------
  global: {
    maxHealth: 100,
    roundsToWin: 10,             // first to 10 rounds
    roundTime: 99,               // when time runs out, most health left wins
    moveSpeed: 5,                // meters per second
    stunProtection: 2,           // immune to stun/freeze/sleep/pin/tangle/knockdown for 2s after one ends
    comboCooldown: 5,            // each combo can trigger once every 5s
    hitComboWindow: 2,          // added: a consecutive-hit counter resets after this many seconds
    comboReadyGlow: true,        // icon above the player when a combo is ready
    dualWieldSlowdown: 1.6,      // holding two 1H weapons: each attackInterval x1.6 (about 1.25x total damage, not 2x)
    fullGripCooldown: 0.8,       // 2H ability cooldowns x0.8 (ALREADY applied to the numbers below)
    interrupt: {                 // fast hits cancel slow wind-ups
      fastMaxInterval: 0.7,      // weapons this fast or faster can interrupt...
      slowMinInterval: 1.2       // ...attacks this slow or slower
    },
    pickupRadius: 1.5,           // how close you must be to grab a thrown weapon
    buffWindow: 3,               // "next hit" bonuses (Shadow Step, Knight, Viking...) expire after 3s
    meleeArc: 90,                // degrees in front of the player that melee can hit
    windUpRatio: 0.3,            // wind-up before a melee hit lands = 30% of attackInterval
    playerRadius: 0.4,
    playerHeight: 1.8,
    chestHeight: 1.3,
    bullseyeRadius: 0.15,        // bow hit this close to chest center = bullseye
    gravity: 20,                 // for arcing throws (snowball, torch, mud glob)
    fists: { damage: 1.5, attackInterval: 0.6, range: 1.0 },               // empty hand after throwing your weapon
    shove: { damage: 1.5, cooldown: 1, range: 1.5, knockback: "light" },   // 2H secondary tap when the weapon has no secondary move
    // Added from the build spec (section 7): slows caused by hard states.
    controlTuning: { brickBakeSlow: 0.4, dizzySlow: 0.5 },
    // Universal dodge roll: a skill every weapon shares.
    dodge: {
      cooldown: 2.5,           // slide cooldown
      speedMultiplier: 1.8,    // raised: the slide travels faster
      duration: 0.25,          // requested: the boost lasts 0.25 s
      invulnerableTime: 0.25,  // untouchable for the length of the roll
      postSlideBoost: 0.1,    // added: +10% speed once the slide ends
      postSlideBoostTime: 2.5 // added: ...for 2.5 s
    },
    meleeSpeedBonus: 0.25,    // added: +25% speed per hand holding a melee weapon (+50% both)
    projectileLead: 0.95    // added: throws and ranged shots predict 95% of the target's movement
  },

  // ------------------------------------------------------------------
  //  CONTROLS
  // ------------------------------------------------------------------
  controls: {
    p1: { up: "KeyW", down: "KeyS", left: "KeyA", right: "KeyD", leftHand: "KeyF", rightHand: "KeyG", dodge: "ShiftLeft" },
    p2: { up: "ArrowUp", down: "ArrowDown", left: "ArrowLeft", right: "ArrowRight", leftHand: "KeyK", rightHand: "KeyL", dodge: "ShiftRight" },
    // tap = attack, double-tap = alt move (throw / block / circle swing), hold = ability
    doubleTapWindow: 0.25,
    holdForAbility: 0.5
  },

  // ------------------------------------------------------------------
  //  ARENA
  // ------------------------------------------------------------------
  arena: {
    size: { width: 30, depth: 20 },
    wallHeight: 3,             // added from the build spec (section 5): walls are 3 m tall
    spawns: [ { x: -4, z: 2 }, { x: 4, z: 2 } ],  // added: where each player starts a round
    braziers: [ { x: -12, z: 0 }, { x: 12, z: 0 } ],  // always-lit fire pots, one on each side
    brazierRadius: 1           // touching one does NOT burn players
  },

  // ------------------------------------------------------------------
  //  CAMERA (presentation only – from the build spec, section 5)
  // ------------------------------------------------------------------
  camera: {
    minDistance: 10,           // distance scales with player separation between...
    maxDistance: 25,           // ...these values
    separationScale: 1.15,     // camera distance = player separation x this, clamped above
    pitchDegrees: 35,          // elevated side angle, ~35 degrees down
    lerpSpeed: 4,              // smoothing when the framing changes
    fov: 50
  },

  // ------------------------------------------------------------------
  //  MAPS
  //  Each map = size, spawns, braziers, and a list of hazards (types are defined in hazardTypes).
  //  EVERY map is point-symmetric (turn it 180 degrees and it looks the same),
  //  so neither player gets a better side. Anything a map doesn't set falls back to `arena` above.
  // ------------------------------------------------------------------
  mapRules: {
    telegraph: true,              // every hazard shows a warning BEFORE it hurts
    hazardDamageTarget: 25,       // test goal: a player who just stands around loses about 25 health per round at most from the map
    keepSameMapEveryRound: true,
    randomOption: true,           // map select has a "Random" card
    hazardsRespectStunProtection: true,
    mapsNeverChangeWeapons: true  // hazards only affect PLAYERS (position, speed, health, status). Weapon damage, speed, range, ammo, cooldowns, abilities, knockback and projectile paths are identical on every map.
  },

  hazardTypes: {
    lavaGeyser: {
      warning: 1.5, activeTime: 2, interval: 9, radius: 2,
      damage: 4, effect: "burn", oncePerEruption: true,
      affectsWeapons: false,         // hurts players only: it does NOT light arrows or melt the Ice Spear
      desc: "Cracks glow orange, then it erupts: 4 damage + Burn to anyone inside (once per eruption)."
    },
    iceFloor: {
      acceleration: 10, deceleration: 3,          // m/s^2, players slide instead of stopping instantly
      // knockback distances are NOT changed on ice (weapons behave the same on every map)
      gripRadiusAroundBrazier: 2.5,               // normal floor next to braziers
      fireMeltRadius: 3, fireMeltDuration: 8,     // a fire patch turns ice to bare floor for 8s
      desc: "The whole floor is slippery."
    },
    mud: {
      radius: 3, moveSpeedMultiplier: 0.7,
      // standing in mud does NOT count as a Mud Stick hit (no Brick Bake from the map)
      driedByFireFor: 6,                          // a fire patch dries mud for 6s
      desc: "Thick mud slows everyone 30%."
    },
    toxicPool: {
      radius: 2, poisonStacksPerSecond: 1, permanent: true, burnsOffByFire: false,
      desc: "A permanent poison pool (poison still maxes at 3 stacks)."
    },
    pillar: {
      radius: 0.8, height: 3, blocksMovement: true,
      blocksProjectiles: "all",                   // projectiles stop here; thrown weapons drop at its base
      ricochet: true,                             // Throwing Axe Ricochet bounces off it
      hitsToBreak: 2, brokenBy: ["cannonball", "chainShot"],   // broken pillars stay broken for the round
      desc: "Cover. Only the Cannon can break it."
    },
    wind: {
      push: 1.5,                                  // m/s added to every player
      directions: [ { x: 1, z: 0 }, { x: 0, z: 1 }, { x: -1, z: 0 }, { x: 0, z: -1 } ],
      changeEvery: 15, warning: 2,                // arrows and swirling leaves show the NEXT direction for 2s
      // projectiles are NOT affected by wind (weapons fly the same on every map)
      desc: "A steady wind that pushes players and changes direction every 15s. Weapons and projectiles are not affected."
    },
    voidEdge: {
      fallDamage: 12, fallTime: 0.3, respawnDelay: 1.5, respawnInset: 2, invulnerable: 1.5,
      keepsEffects: true, returnsLostPickups: true,
      desc: "No wall on this side. Fall off and you take 12 damage, then respawn 2m from the edge where you fell."
    },
    spikeTrap: {
      tileSize: 2.5, warning: 1, activeTime: 1, interval: 6,
      damage: 4, bleedStacks: 1, knockback: "light", oncePerActivation: true,
      desc: "The tile turns red and rattles for 1s, then spikes pop up: 4 damage + Bleed + a small push."
    },
    conveyor: {
      speed: 2.5, reverseEvery: 10, warning: 1.5, carriesPickups: false,
      desc: "A moving floor. Carries players only. Reverses every 10s (arrows flash first)."
    },
    closingWalls: {
      startDelay: 20, warning: 2, closeTime: 30,          // after 20s the walls close in over 30s
      minSize: { width: 14, depth: 10 },
      pushesPlayers: true, damage: 0,                     // walls push players inward, they never hurt
      returnsLostPickups: true,                           // loose weapons are never lost or crushed
      desc: "Walls flash red for 2s, then slowly close in until the arena is small. Nowhere left to run."
    },
    portal: {
      radius: 1.2, cooldown: 3, exitDistance: 1.5,        // you pop out 1.5m from the partner, toward the arena center
      playersOnly: true,                                  // projectiles and weapons ignore portals
      desc: "Walk into a portal and come out of its partner. 3s cooldown per player."
    },
    meteor: {
      firstStrike: 5, interval: 5, warning: 1.5, radius: 2.5,
      damage: 2.5, effect: "burn", knockback: "light", oncePerStrike: true,
      minDistanceFromWall: 3, mirroredPairs: true,        // each strike drops TWO meteors at mirrored spots
      desc: "Red circles mark the floor, then two meteors land at mirrored spots: 5 damage + a small push."
    },
    spinningBlade: {
      armLength: 5, arms: 2, thickness: 0.6, speed: 20,   // degrees per second
      damage: 4, knockback: "light", hitCooldown: 1,      // a player can't be hit again for 1s after a blade hit
      reverseEvery: 12, warning: 1.5,                     // blades slow to a stop (red flash), then spin the other way
      desc: "Two giant arms rotate around the center. A hit does 4 damage + a small push. Walk (or Dodge) through the gap."
    }
  },

  maps: {
    classic: {
      name: "Classic Arena",
      size: { width: 30, depth: 20 },
      spawn: { p1: { x: -8, z: 0 }, p2: { x: 8, z: 0 } },
      braziers: [ { x: -12, z: 0 }, { x: 12, z: 0 } ],
      hazards: [],
      theme: { floor: "#6b6b6b", wall: "#3a3a3a", sky: "#1d2433" },
      desc: "Flat and fair. Best for learning the weapons."
    },

    volcano: {
      name: "Volcano Pit",
      size: { width: 30, depth: 20 },
      spawn: { p1: { x: -8, z: 0 }, p2: { x: 8, z: 0 } },
      braziers: [ { x: -12, z: -6 }, { x: 12, z: 6 }, { x: -12, z: 6 }, { x: 12, z: -6 } ],
      hazards: [
        { type: "lavaGeyser", startOffset: 0,   at: [ { x: -4, z: -5 }, { x: 4, z: 5 } ] },
        { type: "lavaGeyser", startOffset: 4.5, at: [ { x: -4, z: 5 },  { x: 4, z: -5 } ] }
      ],
      theme: { floor: "#3b2a26", wall: "#1a1210", sky: "#4a1c10" },
      desc: "Geysers erupt in two alternating pairs. Stay off the glowing cracks."
    },

    frozenLake: {
      name: "Frozen Lake",
      size: { width: 32, depth: 22 },
      spawn: { p1: { x: -9, z: 0 }, p2: { x: 9, z: 0 } },
      braziers: [ { x: -12, z: -8 }, { x: 12, z: 8 }, { x: -12, z: 8 }, { x: 12, z: -8 } ],
      hazards: [ { type: "iceFloor", wholeFloor: true } ],
      theme: { floor: "#b8e2f2", wall: "#6c8ea3", sky: "#c9e6f5" },
      desc: "Players slide on the ice. Braziers are the only grippy spots."
    },

    swamp: {
      name: "Poison Swamp",
      size: { width: 30, depth: 20 },
      spawn: { p1: { x: -8, z: 0 }, p2: { x: 8, z: 0 } },
      braziers: [ { x: -12, z: 0 }, { x: 12, z: 0 } ],
      hazards: [
        { type: "mud", at: [ { x: 0, z: 0, radius: 4 }, { x: -8, z: 6, radius: 2.5 }, { x: 8, z: -6, radius: 2.5 } ] },
        { type: "toxicPool", at: [ { x: -12, z: -7 }, { x: 12, z: 7 } ] }
      ],
      theme: { floor: "#4a5a2c", wall: "#2c3a1c", sky: "#223018" },
      desc: "Mud in the middle slows players, poison pools sit in the corners. Torch fire dries the mud."
    },

    castle: {
      name: "Castle Courtyard",
      size: { width: 32, depth: 22 },
      spawn: { p1: { x: -9, z: 0 }, p2: { x: 9, z: 0 } },
      braziers: [ { x: -14, z: 0 }, { x: 14, z: 0 } ],
      hazards: [
        { type: "pillar", at: [ { x: -5, z: -4 }, { x: 5, z: 4 }, { x: -5, z: 4 }, { x: 5, z: -4 } ] },
        { type: "pillar", at: [ { x: 0, z: 0, radius: 1.2, unbreakable: true } ] }   // center statue
      ],
      theme: { floor: "#8a8478", wall: "#55504a", sky: "#8fb0d6" },
      desc: "Pillars block arrows, knives and everything thrown. The Cannon breaks them. Ranged players hide, melee players hunt."
    },

    skyBridge: {
      name: "Sky Bridge",
      size: { width: 44, depth: 8 },
      walls: [ "west", "east" ],                  // NO side walls
      spawn: { p1: { x: -14, z: 0 }, p2: { x: 14, z: 0 } },
      braziers: [ { x: -8, z: -3 }, { x: 8, z: 3 } ],
      hazards: [ { type: "voidEdge", edges: [ "north", "south" ] } ],
      theme: { floor: "#9a8f7e", wall: "#5a5448", sky: "#6fb4e8" },
      desc: "Long and narrow with no side walls. Knockback becomes deadly. Greatswords, Flails and Hammers shine."
    },

    spikeDungeon: {
      name: "Spike Dungeon",
      size: { width: 30, depth: 20 },
      spawn: { p1: { x: -8, z: 0 }, p2: { x: 8, z: 0 } },
      braziers: [ { x: -14, z: -8 }, { x: 14, z: 8 }, { x: -14, z: 8 }, { x: 14, z: -8 } ],
      hazards: [
        { type: "spikeTrap", startOffset: 0, at: [ { x: -6, z: -4 }, { x: 6, z: 4 } ] },
        { type: "spikeTrap", startOffset: 2, at: [ { x: -6, z: 4 },  { x: 6, z: -4 } ] },
        { type: "spikeTrap", startOffset: 4, at: [ { x: 0, z: -6 },  { x: 0, z: 6 } ] },
        { type: "spikeTrap", startOffset: 3, at: [ { x: 0, z: 0 } ] }
      ],
      theme: { floor: "#4d4a52", wall: "#2a2830", sky: "#14121a" },
      desc: "Trap tiles pop on a timer. Lure your opponent onto one, or push them with knockback."
    },

    factory: {
      name: "Conveyor Factory",
      size: { width: 32, depth: 20 },
      spawn: { p1: { x: -11, z: 0 }, p2: { x: 11, z: 0 } },
      braziers: [ { x: -14, z: -8 }, { x: 14, z: 8 } ],
      hazards: [
        { type: "conveyor", belts: [
          { x: -6, z: 0, width: 5, length: 12, dir: { x: 0, z: 1 } },
          { x: 6,  z: 0, width: 5, length: 12, dir: { x: 0, z: -1 } }
        ] }
      ],
      theme: { floor: "#5b6168", wall: "#32363b", sky: "#20242a" },
      desc: "Two belts push players in opposite directions and reverse together."
    },

    windyPlateau: {
      name: "Windy Plateau",
      size: { width: 30, depth: 20 },
      spawn: { p1: { x: -8, z: 0 }, p2: { x: 8, z: 0 } },
      braziers: [ { x: -12, z: 0 }, { x: 12, z: 0 } ],
      hazards: [ { type: "wind" } ],
      theme: { floor: "#7a8a5c", wall: "#4a5538", sky: "#9ec9e8" },
      desc: "The wind pushes players around and changes direction every 15s."
    },

    crusher: {
      name: "Crusher Chamber",
      size: { width: 30, depth: 20 },
      spawn: { p1: { x: -8, z: 0 }, p2: { x: 8, z: 0 } },
      braziers: [ { x: -5, z: 0 }, { x: 5, z: 0 } ],      // inside the smallest size so they never get crushed
      hazards: [ { type: "closingWalls" } ],
      theme: { floor: "#7a6a58", wall: "#5a2a22", sky: "#2a1a18" },
      desc: "After 20s the walls close in. No more running away, the fight comes to you."
    },

    portal: {
      name: "Portal Chamber",
      size: { width: 32, depth: 22 },
      spawn: { p1: { x: -10, z: 0 }, p2: { x: 10, z: 0 } },
      braziers: [ { x: -14, z: 0 }, { x: 14, z: 0 } ],
      hazards: [
        { type: "portal", pairs: [
          { a: { x: -8, z: -6 }, b: { x: 8, z: 6 },  color: "#3a8bff" },
          { a: { x: -8, z: 6 },  b: { x: 8, z: -6 }, color: "#ff8a1f" }
        ] }
      ],
      theme: { floor: "#3a3350", wall: "#221c33", sky: "#150f24" },
      desc: "Two portal pairs. Jump through one to pop out on the other side of the arena and surprise your opponent."
    },

    meteor: {
      name: "Meteor Storm",
      size: { width: 30, depth: 20 },
      spawn: { p1: { x: -8, z: 0 }, p2: { x: 8, z: 0 } },
      braziers: [ { x: -12, z: 0 }, { x: 12, z: 0 } ],
      hazards: [ { type: "meteor" } ],
      theme: { floor: "#5a4a40", wall: "#2e2420", sky: "#3a1a30" },
      desc: "Meteors rain down in mirrored pairs. Watch the red circles and keep moving."
    },

    bladeMill: {
      name: "Blade Mill",
      size: { width: 30, depth: 20 },
      spawn: { p1: { x: -9, z: 0 }, p2: { x: 9, z: 0 } },
      braziers: [ { x: -12, z: 0 }, { x: 12, z: 0 } ],
      hazards: [ { type: "spinningBlade", at: [ { x: 0, z: 0 } ] } ],
      theme: { floor: "#6a5f4a", wall: "#3d3628", sky: "#8a7a5a" },
      desc: "Giant blades sweep the center and reverse direction every 12s. Whoever controls the middle needs good timing."
    }
  },


  // ------------------------------------------------------------------
  //  BONUS HEALTH (the Scythe's resource)
  //  0.1 bonus health = 1 second of Soul Aura. It is shown on the health
  //  bar in the INVERTED color of that player's health bar color.
  // ------------------------------------------------------------------
  bonusHealth: {
    max: 20,                    // cap
    damageResistance: 0.5,      // damage absorbed by bonus health is reduced 50% (inside the bubble or not)
    nearDrainedRadius: 4,       // the scythe user gains while this close to a soul-drained enemy
    gainPerSecondNearDrained: 0.1, // requested: each second of soul drain adds 0.10 to the nearby user
    // Using the aura converts bonus health into a timer: 3 = 10 s, more
    // keeps increasing at the same rate (5 s per 3 bonus) and it never
    // goes under the 5 s minimum.
    auraDuration: { max: 10, min: 5, fullAt: 0.85 }
  },

  // ------------------------------------------------------------------
  //  FIRE ARROWS (2H ranged can't hold a torch, so they light up from the arena)
  // ------------------------------------------------------------------
  fireArrows: {
    worksOn: ["bow", "crossbow"],
    lightSources: ["brazier", "firePatch", "burningPuddle"],
    onHit: { burn: true },
    desc: "Any arrow or bolt that flies through fire catches fire and applies Burn on hit."
  },

  // ------------------------------------------------------------------
  //  PROJECTILE SPEEDS (meters per second)
  // ------------------------------------------------------------------
  projectileSpeeds: {
    arrow: 35, bolt: 40, knife: 25, shuriken: 28, dart: 30,
    javelin: 25, chainPull: 25, cannonball: 12, chainShot: 14,
    snowball: 15, mudGlob: 18, torch: 15
  },

  // ------------------------------------------------------------------
  //  CHARACTER CUSTOMIZATION (cosmetic only, never changes stats)
  // ------------------------------------------------------------------
  customization: {
    // EVERYTHING here is cosmetic only: it never changes stats, hitboxes or gameplay.
    // Kept simple on purpose: 8 skin colors, 12 shared colors, 5 hair styles, 8 hats, 5 accessories.
    // Build every piece from simple primitives (box, cylinder, cone, sphere, half-sphere). `build` says how.

    skinColors: [
      { id: "peach",  name: "Peach",  hex: "#f5d7c0" },
      { id: "tan",    name: "Tan",    hex: "#e0b48f" },
      { id: "brown",  name: "Brown",  hex: "#c68e62" },
      { id: "dark",   name: "Dark",   hex: "#8d5a3b" },
      { id: "blue",   name: "Blue",   hex: "#4aa3ff" },
      { id: "green",  name: "Green",  hex: "#5cc46a" },
      { id: "purple", name: "Purple", hex: "#a070e0" },
      { id: "gray",   name: "Gray",   hex: "#aab0b8" }
    ],

    // ONE shared palette for hair, hat, accessory, top, bottoms and shoes
    palette: [
      { id: "red",    name: "Red",    hex: "#e63946" },
      { id: "orange", name: "Orange", hex: "#f4a261" },
      { id: "yellow", name: "Yellow", hex: "#f2d04a" },
      { id: "green",  name: "Green",  hex: "#4caf50" },
      { id: "blue",   name: "Blue",   hex: "#2f80ed" },
      { id: "navy",   name: "Navy",   hex: "#264653" },
      { id: "purple", name: "Purple", hex: "#8338ec" },
      { id: "pink",   name: "Pink",   hex: "#ff6fb5" },
      { id: "brown",  name: "Brown",  hex: "#7a4a2a" },
      { id: "white",  name: "White",  hex: "#ffffff" },
      { id: "gray",   name: "Gray",   hex: "#8a8f98" },
      { id: "black",  name: "Black",  hex: "#222222" }
    ],

    hairStyles: [
      { id: "none",     name: "Bald",     build: "no mesh" },
      { id: "short",    name: "Short",    build: "thin box covering the top of the head" },
      { id: "spiky",    name: "Spiky",    build: "thin box on top + 5 small cones pointing up" },
      { id: "long",     name: "Long",     build: "box on top + a tall thin box behind the head down to the shoulders" },
      { id: "ponytail", name: "Ponytail", build: "thin box on top + a small cylinder hanging behind the head" }
    ],

    hats: [
      { id: "none",     name: "No hat",   build: "no mesh" },
      { id: "cap",      name: "Cap",      build: "half-sphere over the top of the head + a short flat box brim in front" },
      { id: "helmet",   name: "Helmet",   build: "slightly bigger half-sphere + a thin vertical box nose guard" },
      { id: "hood",     name: "Hood",     build: "bigger half-sphere covering the top and back of the head, open at the face" },
      { id: "headband", name: "Headband", build: "thin flat ring around the forehead" },
      { id: "wizard",   name: "Wizard",   build: "tall cone + flat disc brim" },
      { id: "crown",    name: "Crown",    build: "thin ring + 5 small cones pointing up" },
      { id: "topHat",   name: "Top hat",  build: "tall cylinder + flat disc brim" }
    ],

    accessories: [
      { id: "none",      name: "None",       build: "no mesh" },
      { id: "glasses",   name: "Glasses",    build: "two small flat boxes over the eyes + a thin bridge between them" },
      { id: "eyepatch",  name: "Eyepatch",   build: "one small flat box over one eye + a thin strap around the head" },
      { id: "scarf",     name: "Scarf",      build: "ring around the neck + one short flat tail hanging down the back" },
      { id: "ninjaMask", name: "Ninja mask", build: "box covering the lower half of the face" }
    ],

    tops: [
      { id: "tshirt",    name: "T-shirt",    build: "torso box + short sleeve boxes" },
      { id: "tunic",     name: "Tunic",      build: "torso box + short sleeves + a short skirt box down to the hips" },
      { id: "hoodie",    name: "Hoodie",     build: "torso box + long sleeves + a small hood bump behind the neck" },
      { id: "armorVest", name: "Armor vest", build: "slightly bigger torso box + two small shoulder pad boxes" },
      { id: "robe",      name: "Robe",       build: "torso box + long sleeves + a long box down to the knees" }
    ],

    bottoms: [
      { id: "pants",  name: "Pants",  build: "full-length leg boxes" },
      { id: "shorts", name: "Shorts", build: "leg boxes ending at the knees" },
      { id: "kilt",   name: "Kilt",   build: "a short flared box skirt around the hips" }
    ],

    shoes: [
      { id: "boots",    name: "Boots",    build: "tall boxes reaching the shins" },
      { id: "sneakers", name: "Sneakers", build: "low boxes with a thin white sole" },
      { id: "sandals",  name: "Sandals",  build: "flat soles + one thin strap" }
    ],

    defaults: {
      // healthColor / weaponColor are the player's identity colors: they tint
      // the health bar and the outline (dropped weapons, beacons and the ring
      // under the fighter).
      p1: { skin: "tan",   hair: "short", hairColor: "black",  hat: "none", hatColor: "red",  accessory: "none",    accessoryColor: "black",
            top: "tshirt", topColor: "red",  bottom: "pants",  bottomColor: "navy",  shoes: "boots",    shoesColor: "black",
            healthColor: "red",  weaponColor: "red" },
      p2: { skin: "peach", hair: "spiky", hairColor: "yellow", hat: "cap",  hatColor: "blue", accessory: "glasses", accessoryColor: "black",
            top: "hoodie", topColor: "blue", bottom: "shorts", bottomColor: "black", shoes: "sneakers", shoesColor: "white",
            healthColor: "blue", weaponColor: "blue" }
    },

    playerMarker: { p1: "#ff4d4d", p2: "#4d8dff" },   // thin ring at each player's feet so identical looks are never confusing

    // The weapon-outline picker skips these: they vanish against the floor.
    weaponOutlineExclude: ["black", "navy", "brown"],

    rules: {
      sameLookAllowed: true,
      hatMaxHeightAboveHead: 0.4,                     // meters, keeps the camera and hitboxes clean
      statusOverlaysOnTopOfSkin: true,                // Frozen, Burning etc. are overlays + particles, visible on ANY skin color (even blue)
      randomizeAvoidsSameTopColor: true
    }
  },

  // ------------------------------------------------------------------
  //  GAME MODES
  //  Menu flow: Title -> Mode select -> (Difficulty, bot mode only) -> Customize
  //             -> Weapon select -> (Map select, not in boss mode) -> Fight -> Results
  //  The mode is chosen BEFORE customizing.
  // ------------------------------------------------------------------
  modes: {
    pvp:   { name: "Player vs Player", desc: "Two players, one keyboard.",
             customize: ["p1", "p2"],  weaponSelect: ["p1", "p2"],  mapSelect: true,  rounds: "bestOf3" },
    pvbot: { name: "Player vs Bot", desc: "Fight a bot. You pick its difficulty, look and weapons.",
             difficultySelect: true, defaultDifficulty: "medium",
             customize: ["p1", "bot"], weaponSelect: ["p1", "bot"], mapSelect: true,  rounds: "bestOf3" },
    boss:  { name: "Boss Fight", desc: "Take on powerful bosses for weapons.", boss: "soulRipper",
             customize: ["p1"],        weaponSelect: ["p1"],         mapSelect: false, rounds: 1, roundTimer: false }
  },

  // ------------------------------------------------------------------
  //  BOTS (Player vs Bot mode)
  //  A bot is a normal player slot controlled by the AI. Field meanings are in
  //  GAME_SPEC.md section 12b.
  // ------------------------------------------------------------------
  bots: {
    names: { easy: "Rookie Bot", medium: "Fighter Bot", hard: "Champion Bot" },
    rules: {
      usesPlayerInputs: true,     // bots press virtual buttons through the SAME input system as players (tap, double-tap, hold)
      noStatBonuses: true,        // no extra health, damage, speed or cooldown reduction at ANY difficulty
      sameRulesAsPlayers: true,   // same cooldowns, ammo, stuns, stun protection, hand rules
      p2KeysUnused: true          // P2 keyboard keys do nothing in bot and boss modes
    },
    difficulties: {
      easy: {
        name: "Easy", desc: "Slow to react and makes mistakes. Good for learning the weapons.",
        reactionTime: 0.60, thinkInterval: 0.30, aimError: 12, aggression: 0.40, abilityUseChance: 0.30,
        defendSkill: 0.15, defenseTimingError: 0.20, strafeSkill: 0.20, kiteSkill: 0.30, hazardAwareness: 0.40,
        pickupSkill: 0.50, comboAwareness: 0.00, chargeSkill: 0.40, mistakeChance: 0.15, engageDelay: 2.2
      },
      medium: {
        name: "Medium", desc: "Reacts reasonably, uses abilities and defends some hits.",
        reactionTime: 0.35, thinkInterval: 0.20, aimError: 6, aggression: 0.60, abilityUseChance: 0.60,
        defendSkill: 0.40, defenseTimingError: 0.10, strafeSkill: 0.50, kiteSkill: 0.60, hazardAwareness: 0.70,
        pickupSkill: 0.80, comboAwareness: 0.50, chargeSkill: 0.70, mistakeChance: 0.08, engageDelay: 1.6
      },
      hard: {
        name: "Hard", desc: "Fast reactions, accurate shots, uses abilities and combos, defends well.",
        reactionTime: 0.18, thinkInterval: 0.12, aimError: 2, aggression: 0.75, abilityUseChance: 0.85,
        defendSkill: 0.70, defenseTimingError: 0.04, strafeSkill: 0.80, kiteSkill: 0.85, hazardAwareness: 0.95,
        pickupSkill: 1.00, comboAwareness: 0.90, chargeSkill: 0.90, mistakeChance: 0.03, engageDelay: 1.0
      }
    },

    // How each weapon is played by a bot. role: melee | thrower | ranged | hybrid.
    // range = preferred distance to the opponent in meters. ability = when to use the ability.
    weaponHints: {
      daggers:        { role: "melee",   range: [0.8, 1.4],  ability: "Shadow Step when farther than 3 m, or right after the opponent whiffs a swing." },
      swords:         { role: "melee",   range: [1.0, 1.9],  ability: "Parry (double-tap) when the opponent starts a melee wind-up within 2.5 m." },
      iceSpear:       { role: "melee",   range: [1.5, 2.6],  ability: "Freeze Lunge at 2-4 m while the opponent is not winding up; Frost Coat on a compatible other weapon when the opponent is within 5 m." },
      hammers:        { role: "melee",   range: [1.0, 1.8],  ability: "Ground Pound when the opponent is within 3 m." },
      meleeAxe:       { role: "melee",   range: [1.0, 1.8],  ability: "Execute when the opponent is under 30 health and within 2 m." },
      torch:          { role: "melee",   range: [0.8, 1.6],  ability: "Ignite the other weapon when it is compatible and the opponent is within 6 m; throw the torch at 6-12 m at a standing or cornered opponent." },
      flail:          { role: "melee",   range: [1.5, 2.4],  ability: "Wrecking Ball when the opponent is within 3 m with a wall behind them; circle swing when the opponent is within 2.2 m." },
      mudStick:       { role: "melee",   range: [0.6, 1.1],  ability: "Mud Slap at 3-8 m, or to interrupt a charge or wind-up." },
      chakram:        { role: "hybrid",  range: [2, 8],      ability: "Ricochet when the opponent is at mid range or hiding behind a pillar." },
      spikedShield:   { role: "melee",   range: [0.8, 1.4],  ability: "Block (tap) when the opponent starts a melee wind-up or a projectile is incoming." },
      whip:           { role: "melee",   range: [2.0, 3.5],  ability: "Lash at 2-3.5 m; Tangle while the opponent winds up; Disarm while the opponent is attacking at 2-3.5 m." },
      throwingKnives: { role: "thrower", range: [5, 12],     ability: "Knife Fan when closer than 8 m and the knives are full." },
      shurikens:      { role: "thrower", range: [4, 10],     ability: "Pin Down when the opponent stands in a hazard or fire patch, or to stop a charging opponent." },
      snowball:       { role: "thrower", range: [5, 12],     ability: "Ice Patch when the opponent is charging at the bot." },
      blowDart:       { role: "ranged",  range: [6, 15],     ability: "Sleep Dart when the opponent is farther than 6 m, then reposition." },
      greatsword:     { role: "melee",   range: [1.6, 2.8],  ability: "Whirlwind when the opponent is within 2.5 m." },
      // Boss weapons
      scythe:         { role: "melee",   range: [1.8, 3.2],  ability: "Throw when the opponent is 3-8 m away; Soul Aura when close and it has bonus health." },
      fistsAndKicks: { role: "melee",   range: [0.5, 1.1],  ability: "Battle Fury when close; the kick at mid range." },
      bow:            { role: "ranged",  range: [8, 22],     ability: "Dodge when a melee wind-up or projectile is about to hit." },
      crossbow:       { role: "ranged",  range: [6, 20],     ability: "Triple Shot when the opponent is within 4 m." },
      cannon:         { role: "ranged",  range: [7, 20],     ability: "Chain Shot at 5-12 m when the opponent is not about to dodge; fire normally after a tangle." }
    }
  },

  // ------------------------------------------------------------------
  //  STATUS EFFECTS
  // ------------------------------------------------------------------
  effects: {
    bleed:     { dpsPerStack: 0.375, duration: 6, maxStacks: 5, maxTotalDps: 1.875 },  // new stack refreshes the timer; all bleed on a target (incl. Whip) is capped at 1.875/sec
    poison:    { dpsPerStack: 0.75,   duration: 5, maxStacks: 3, moveSlow: 0.15 },  // new stack refreshes the timer; 15% slower while poisoned
    burn:      { dps: 2.25, duration: 3, stacks: false, moveBoost: 0.1 },           // re-hit restarts timer; burning fighters move 10% faster
    frost:     { slow: 0.3, duration: 3 },                       // move AND attack 30% slower; a Frost hit puts out Burn
    freezing:  { totalDamage: 3.75, duration: 2.5, appliesFrost: true },  // ice damage over time (Snowball), Burn cancels it
    soulDrain: { damagePerSecond: 0.8, duration: 3 },             // drains 0.8 health per second for this long
    shock:     { dps: 1.5, duration: 3, pulseEvery: 1.25, pulseDuration: 0.25 }, // electric DoT: stutters the victim
    frostbite: { dps: 1.1, duration: 5, appliesFrost: true },    // freezing spell DoT
    knockback: { light: 2, heavy: 5, duration: 0.25 }            // push distance in meters, applied over this many seconds
  },

  // ------------------------------------------------------------------
  //  WEAPONS
  // ------------------------------------------------------------------
  weapons: {

    // ======================== 1-HANDED MELEE ========================

    daggers: {
      name: "Daggers", hands: 1, category: "melee",
      damage: 4.125, attackInterval: 0.5, range: 1.5,
      onHit: { bleed: 1 },
      burnable: false,                       // too fast, burn would be too strong
      ability: {
        name: "Shadow Step", cooldown: 8, empoweredDamage: 6, empowerDuration: 1,
        desc: "Teleport behind the opponent. For 1s, your next stab deals 6 damage."
      }
    },

    swords: {
      // Now uses the Venom Blade's reach and speed (the Venom Blade was removed).
      name: "Sword", hands: 1, category: "melee",
      damage: 5, attackInterval: 0.65, range: 1.3,
      onHit: { bleedTotal: 2.5, bleedDuration: 5 },   // 2.5 bleed damage over 5s (the old poison time)
      burnable: true,
      block: { window: 0.75, cooldown: 6 },   // double-tap guard, shield-style
      ability: {
        name: "Dash", cooldown: 12, dashDistance: 4, dashSpeed: 25, damage: 11,
        desc: "Dash forward quickly and strike for 11 damage."
      }
    },

    iceSpear: {
      name: "Ice Spear", hands: 1, category: "melee",
      damage: 5.625, attackInterval: 0.9, range: 3,
      onHit: { frost: true },
      burnable: false, fireReaction: "melt",   // any fire turns it into meltedForm
      frostCoat: {                             // double-tap (alt move)
        name: "Frost Coat", cooldown: 12, duration: 5, frostDuration: 1.5,
        worksOn: ["swords", "hammers", "flail", "meleeAxe", "whip", "throwingKnives", "spikedShield"],
        meltedFormCanUse: false,
        bleedWhileCoated: { normal: 0, strong: 0.5 },   // ice seals wounds: Bleed x1 is removed, Whip bleed is halved
        desc: "Coats your other weapon in ice for 5s. Its hits also apply Frost (1.5s). Fire melts the coat. A frosted shield chills anyone who hits it."
      },
      ability: {
        name: "Pierce Lunge", cooldown: 9, damage: 10, dashSpeed: 40, stuckTime: 1, rebound: 2,
        desc: "Dash in a straight line to where the opponent is heading and stab for 10. Miss and you ram the wall - stunned, with your spear stuck in it."
      },
      impale: {
        name: "Impale Throw", cooldown: 8,                // hold, then tap to throw
        throwSpeed: 25, damage: 6,                      // the old javelin throw's numbers
        dragDamage: 0.25, dragBleed: 1, dragTick: 0.1,    // per rapid tick while dragged
        wallStun: 1,
        wallBleedTotal: 12.5, wallBleedDuration: 5,
        desc: "Hold to arm, then tap: throw the spear into the enemy - it drags them into a wall, sticks there, and leaves them stunned and bleeding."
      },
      meltedForm: {
        name: "Melted Spear",
        damage: 6.5625, attackInterval: 1.0, range: 3,
        onHit: { bleed: 1 },
        refreezeAfter: 10,
        ability: {
          name: "Pierce Lunge", cooldown: 8, dashDistance: 4, damage: 6.5625,
          desc: "Dash forward. On hit, adds 2 bleed stacks."
        }
      }
    },

    hammers: {
      name: "Hammer", hands: 1, category: "melee",
      damage: 8.4375, attackInterval: 1.2, range: 2,
      onHit: {},
      // The Flail's tap and double-tap swings, +25% damage and knockback.
      lightSwing: { damage: 5.859375, attackInterval: 0.6, knockback: 1.5 },   // tap: fast swing, sideways shove
      mediumSwing: { damage: 10.9375, attackInterval: 1.0, knockback: 2.5, wallKnockdown: 0.5 }, // double-tap: backward knock; wall impact knocks them down
      burnable: true,
      ability: {
        name: "Ground Pound", cooldown: 10, damage: 15, radius: 6, innerRadius: 2, outerDamage: 7.5, knockdown: 0.8,
        desc: "Smash the floor. Enemies in front take 15 damage up close or 7.5 farther out, and slip for 0.8s."
      }
    },

    meleeAxe: {
      name: "Axe", hands: 1, category: "melee",
      damage: 7.5, attackInterval: 1.2, range: 2,
      onHit: { bleed: 2 },
      burnable: false,                       // already the strongest bleed
      spinSwing: { attackInterval: 0.5, hitsAllAround: true, advanceSpeed: 4 },  // added: fast spin swing that carries the fighter forward
      throwAbility: {
        name: "Execute Throw", cooldown: 15, damage: 8, range: 14,
        // The hurled axe spins horizontally and stays in the target's head
        // until pulled. Medium bleeding on impact, heavy bleeding when pulled.
        throwSpeed: 26, spinTurns: 4, headOffset: 0.7,
        mediumBleedStacks: 3, mediumBleedDuration: 3,
        heavyBleedStacks: 5, heavyBleedDuration: 2,
      },
      ability: {
        name: "Execute", cooldown: 12, windUp: 0.6, damage: 12.5,
        lowHealthThreshold: 30, lowHealthMultiplier: 2,
        desc: "Fast spinning cleave that hits all around you for 12.5 damage."
      }
    },

    torch: {
      name: "Torch", hands: 1, category: "melee",
      damage: 0, attackInterval: 0.6, range: 1.4,
      onHit: { burn: true },
      burnable: false,
      throw: { range: 12, firePatchDuration: 5, firePatchRadius: 2, pickUpAfterPatch: true, cooldown: 8 },
      ability: {
        name: "Ignite", cooldown: 12, duration: 5,
        worksOn: ["swords", "hammers", "flail", "meleeAxe", "spikedShield"],
        specialReactions: {
          iceSpear: "Meltdown (melts into Melted Spear)",
          mudStick: "Brick Bake"
        },
        desc: "Sets your other weapon on fire for 5s. Its hits also apply Burn. A burning shield burns anyone who hits it."
      }
    },

    flail: {
      name: "Flail", hands: 1, category: "melee",
      damage: 7.5, attackInterval: 1.3, range: 2.75,
      onHit: { knockback: "heavy" },
      burnable: true,
      circleSwing: { damage: 4.6875, attackInterval: 1.0, radius: 2.2, onHit: { knockback: "light" } },
      lightSwing: { damage: 4.6875, attackInterval: 0.6, knockback: 1.2 },  // tap: fast swing, small sideways shove
      mediumSwing: { damage: 8.75, attackInterval: 1.0, knockback: "light", wallKnockdown: 0.5 }, // double-tap: medium swing; wall impact knocks them down
      ability: {
        name: "Wrecking Ball", cooldown: 10, knockbackDistance: 8, wallStun: 1, heavyDamage: 15, wallDamage: 5,
        desc: "Next tap becomes a heavy 15-damage smash that launches them. If they hit a wall: 5 more damage and a 1s stun."
      }
    },

    mudStick: {
      name: "Mud Stick", hands: 1, category: "melee",
      damage: 0.75, attackInterval: 0.25, range: 1.0,
      onHit: { poison: 1, poisonDuration: 3, poisonNoStack: true },  // 0.75 poison damage per second for 3s, timer refreshes
      interruptsEverything: true,            // its special power: every hit cancels any wind-up
      burnable: false, fireReaction: "Brick Bake",
      coat: { cooldown: 10, duration: 5 },   // added: hold coats the other weapon in poison
      ability: {
        name: "Mud Slap", cooldown: 10, range: 8, knockdown: 1,
        puddleRadius: 1.8, puddleDuration: 4,   // added: the glob leaves a slippery puddle
        puddlePoison: 1,                        // added: slipping in it adds a poison stack
        desc: "Fling a mud glob. It becomes a slippery puddle - anyone who moves through it slips, falls for 1s and is poisoned."
      }
    },

    chakram: {
      name: "Chakram", hands: 1, category: "melee",
      damage: 4, attackInterval: 0.5, range: 1.2,   // windup same as the daggers
      onHit: { bleed: 1 },
      throwAttack: { damage: 6.4, bleed: 2, cooldown: 8 },  // double-tap throw
      ability: {
        name: "Ricocheting Chakram",
        desc: "Hold, then throw: the chakram ricochets up to 9 times, getting faster and stronger each bounce, aimed at the enemy's predicted spot."
      },
      ricochet: { bounces: 9, damage: 3.2, precision: 0.9, speed: 28, cooldown: 12.5, bonusPerBounce: 0.1 },  // hold, then throw
      burnable: true
    },

    spikedShield: {
      name: "Spiked Shield", hands: 1, category: "melee",
      damage: 3.75, attackInterval: 1.0, range: 1.2,
      onHit: { bleed: 1 },
      burnable: true,
      block: {
        window: 2, cooldown: 7,
        frontArc: 120,                       // degrees, sides and back are unprotected
        meleeReflect: 0.75,                  // melee damage bounces back at 75%
        blocksGroundEffects: false,
        heavyHitsStillPush: true,            // cannon, greatsword, hammer
        reflectsProjectiles: true,           // projectiles that hit the guard fly at the opponent
        projectileReflect: 0.75              // ...at 75% of their power
      },
      // Hold: Shield Bash - a steerable dash that keeps going until it hits
      // something. The 8 s cooldown starts when the bash ends.
      shieldBash: {
        name: "Shield Bash", cooldown: 8,
        dashDistance: 40, dashSpeed: 18, speedBonus: 0.075,  // 7.5% faster; runs until contact
        damage: 6, bleed: 2.5, knockback: 3, wallStun: 2,     // a wall impact stuns 2s
        // Every turn during the bash makes it slower and weaker.
        turnPenalty: 0.15, maxTurnPenalty: 0.6
      },
      ability: {
        name: "Shield Bash", cooldown: 8,
        desc: "Hold: bash - dash at the opponent (steerable, 7.5% faster): 6 damage + 2.5 bleed, and a wall impact stuns 2s. The 8s cooldown starts when the bash ends. Tap: block for 2s - it reflects projectiles and bounces back 75% of melee damage. Double-tap: attack."
      }
    },

    whip: {
      name: "Whip", hands: 1, category: "melee",
      // tap = fast lash, double-tap = tangle, hold = disarm
      attackInterval: 0.78,                                          // 60% of the greatsword's 1.3 s swing
      damage: 5,
      onHit: { bleedTotal: 2.5, bleedDuration: 6 },                   // 2.5 bleeding, own instance (max 2 per target)
      range: 4.375,
      burnable: true,
      ability: {
        name: "Disarm", cooldown: 12, disarmDuration: 1.5, pickupDelay: 1,
        desc: "Hold: snap the whip around their weapon. They drop it - it can be picked up after 1s. That hand can't attack until then."
      },
      tangle: {
        name: "Tangle", cooldown: 17, duration: 3, damageReduction: 0.5,  // double-tap
        desc: "Double-tap: lash the whip around the opponent. Both of you are tangled for 3s, and they take 50% less damage meanwhile."
      }
    },

    // ======================= 1-HANDED THROWING =======================

    throwingKnives: {
      name: "Throwing Knives", hands: 1, category: "throwing",
      damage: 2.25, attackInterval: 0.8, range: 15,
      onHit: { bleed: 1 },
      // The knife buries itself: light bleeding while stuck, more when pulled.
      stick: { onHitStacks: 1, onHitDuration: 3, pullStacks: 2, pullDuration: 2, offset: 0.4 },
      ammo: { max: 5, refill: "pickup" },  // limited: retrieve thrown knives from the floor
      burnable: true,
      ability: {
        name: "Knife Fan", cooldown: 10, spreadAngle: 40, count: 5,
        desc: "Throw one knife as a fan of 5."
      }
    },

    shurikens: {
      name: "Shurikens", hands: 1, category: "throwing",
      damage: 2.25, attackInterval: 0.45, range: 14,
      onHit: { bleed: 1 },
      // The star buries itself: light bleeding while stuck, more when pulled.
      stick: { onHitStacks: 1, onHitDuration: 3, pullStacks: 2, pullDuration: 2, offset: 0.5 },
      ammo: { max: 4, refill: "pickup" },    // missed ones stick in floor/walls
      burnable: false,                       // too fast, burn would be too strong
      ability: {
        name: "Pin Down", cooldown: 10, rootDuration: 1.5,
        desc: "Pin the opponent's feet for 1.5s. They can attack but can't move."
      }
    },

    snowball: {
      name: "Snowball", hands: 1, category: "throwing",
      damage: 0, range: 30, splashRadius: 2.5,   // no practical range limit
      onHit: { freezing: true, frost: true },  // 5 freezing damage over 2.5s + Frost slow, hits everyone in the splash
      ammo: { max: 1, refillEvery: 1.5 },      // fast reload
      burnable: false,
      fireReaction: "Thrown through fire it melts into a splash: no damage, but puts out Burn",
      ability: {
        name: "Ice Patch", cooldown: 14, duration: 4, radius: 3, slipKnockdown: 1,
        desc: "Leaves a freezing ice floor for 4s. Anyone on it is chilled, moving trips them and they freeze solid. Fire melts it."
      }
    },

    // ======================== 1-HANDED RANGED ========================

    blowDart: {
      name: "Blow Dart", hands: 1, category: "ranged",
      damage: 0, attackInterval: 0.9, range: 18,
      onHit: { poison: 1 },
      ammo: { max: 6, refillEvery: 2 },
      burnable: false,
      ability: {
        name: "Sleep Dart", cooldown: 14, sleepDuration: 1.5, wakesOnHit: true,
        armDuration: 10,   // added: how long the next dart stays a sleep dart
        desc: "Next dart puts the opponent to sleep for 1.5s. Any hit wakes them up."
      }
    },

    // ======================== 2-HANDED MELEE =========================
    // 2H weapons can't hold a torch, so burnable doesn't apply.

    greatsword: {
      name: "Greatsword", hands: 2, category: "melee",
      // Double-tap: Amputate - hacks off an arm or a leg.
      amputate: {
        name: "Amputate", cooldown: 15, damage: 6, bleedStacks: 5,
        rangeRatio: 0.75,               // reach = 75% of the melee range
        desc: "Hacks off an arm or a leg. A lost leg means 50% speed, hopping and no sliding; a lost arm drops a 1H weapon or halves a 2H one's speed and damage. The limb can be reclaimed after 5 s, and you are left dizzy 2.5 s and slowed 5 s.",
        limbPickupDelay: 5,              // the limb can be picked up after this
        legSlow: 0.5,                   // a lost leg: 50% slower, no sliding
        armSpeedPenalty: 0.5,           // a lost arm with a 2H weapon: 50% slower...
        armDamagePenalty: 0.5,          // ...and 50% less damage
        selfDizzy: 2.5, selfSlow: 5, selfSlowAmount: 0.5,
        bloodTrailInterval: 0.35, bloodTrailLife: 6,
      },
      damage: 10.5, attackInterval: 1.3, range: 2.6, supportGrip: 0.15,
      // A slice of each hit becomes bleeding instead of direct damage.
      bleedConversion: { normal: 0.075, whirlwind: 0.05 },
      onHit: { knockback: "heavy" },
      ability: {
        name: "Whirlwind", cooldown: 11, duration: 3, damagePerHit: 0.75, hitEvery: 0.1, dizzyAfter: 1,
        range: 1.8,          // shorter reach than the normal greatsword swing
        spinSpeed: 5.625,    // full turns per second (the spin matches the rapid hits)
        moveSlow: 0.17,      // 17% slower while spinning
        desc: "Spin fast for 3s, shredding everything nearby with rapid 0.75-damage hits - shorter reach and 17% slower while you spin, then dizzy for 1s."
      }
    },

    // ======================== 2-HANDED RANGED ========================

    bow: {
      name: "Bow", hands: 2, category: "ranged",
      quickShot: { damage: 3, attackInterval: 0.7 },
      fullDraw:  { damage: 6, drawTime: 1.1 },
      bullseyeMultiplier: 1.5,               // dead-center chest hit
      supportGrip: 0.12,                     // where the second hand holds it
      // Hold to draw: 1.25s = 3 dmg, 2.5s = 6 dmg, and the arrow flies faster.
      draw: { minTime: 1.25, maxTime: 2.5, minDamage: 3, maxDamage: 6, minSpeed: 25, maxSpeed: 55 },
      // Tap: a five-arrow volley, slightly less precise.
      rapidVolley: { shots: 5, spreadAngle: 12, damage: 3.5, interval: 0.5, precision: 0.925, cooldown: 10 },
      // Double-tap: one heavy arrow, or a medium-range blast if it misses.
      explosiveArrow: { damage: 12.5, splashDamage: 6.25, splashRadius: 3, precision: 0.8, cooldown: 12.5 },
      range: 30,
      ammo: { max: 10, refillEvery: 2 },
      ability: {
        name: "Dodge", cooldown: 4, invincibleTime: 0.5, rollDistance: 3,
        desc: "Quick roll. Untouchable for 0.5s."
      }
    },

    crossbow: {
      name: "Crossbow", hands: 2, category: "ranged",
      damage: 6, attackInterval: 1.1, range: 28,
      onHit: {},
      ammo: { max: 8, refillEvery: 2.5 },
      // Double-tap: a fast hooked rope that reels the target in close.
      rope: { name: "Grappling Bolt", cooldown: 9, damage: 6, speed: 60, pullTo: 1.2, missSpeed: 45, missKnockdown: 1 },
      ability: {
        name: "Triple Shot", cooldown: 7, loadTime: 1.5, bolts: 3, damagePerBolt: 6,
        spreadAngle: 20, canMoveWhileLoading: true, // requested: you can keep moving while it fires
        desc: "Load 3 bolts and fire them like a shotgun. 18 damage up close."
      }
    },

    cannon: {
      name: "Cannon", hands: 2, category: "ranged",
      damage: 10, fuse: 0.5, reload: 4, attackInterval: 5, range: 30,
      cooldown: 5,                    // reload starts only after the shot is done
      projectileSpeed: 60,                   // very fast
      onHit: { bleed: 3 },
      selfKnockback: 2,                      // recoil pushes YOU back (halved)
      bonk: { damage: 2.25, attackInterval: 1.0, range: 1.5, onHit: { knockback: "light" } },
      // Hold: load one of the opponent's dropped weapons, then tap to fire it.
      load: {
        name: "Load", cooldown: 15, meleeBonus: 0.1, throwBonus: 0.15, meleeThrowBonus: 0.16, dropDelay: 1, dropAfter: 5,
        desc: "Hold: scoop up one of your opponent's dropped melee or throwable weapons (not the Torch or Mud Stick). Tap: fire it - +10% melee, +16% melee-throwable, +15% throwable damage."
      },
      ability: {
        name: "Chain Shot", cooldown: 10, tangleDuration: 1.5, mashToEscape: true, reloadAfter: 2,
        // Wrap: the chain hits first -> 1.5s of wrapping, then the balls land.
        wrapTime: 1.5, wrapDamage: 15, trapDuration: 2, dropDamage: 5,
        // Flubbed: the balls hit a wall first -> the chain lashes instead.
        lateChainDamage: 5, mediumKnockback: 3.5, wallStun: 3, wallDamage: 1,
        ballSpeed: 40, chainSpeed: 45, coneAngle: 18, chainRadius: 0.45, chainLength: 3, selfKnockback: 3,
        // Weapons slip out during the wrap and stay locked for a moment after.
        dropStagger: 0.25, pickupLock: 0.5,
        desc: "Two chained cannonballs around a chain. A chain hit wraps them for 1.5s, then the balls slam for 10 and trap them 2s. If the balls hit a wall first, the chain lashes for 5 - and a wall impact stuns."
      }
    },

    // ======================== BOSS: THE SCYTHE ========================
    // The Soul Ripper's weapon. It can be unlocked for players by beating the
    // boss. Its wind-up matches the greatsword's (same attackInterval).
    scythe: {
      name: "Scythe", hands: 2, category: "melee", bossWeapon: true,
      damage: 5, attackInterval: 1.3, range: 3.2, supportGrip: 0.5,
      // The melee swing applies a weaker, longer Soul Drain.
      onHit: { soulDrain: { duration: 5, damagePerSecond: 0.25 } },
      bonusHealthOnHit: 0.25,         // a landed normal swing gives the user 0.25 bonus health
      doubleTap: {
        name: "Scythe Throw", cooldown: 7, speed: 26, damage: 5, radius: 0.16,
        hitLength: 2,                  // the hitbox spans the scythe's model
        soulDrain: true,               // on hit: applies the Soul Drain status
        desc: "Throw the scythe at the predicted spot: it bounces off a wall and returns, hitting on the way. On hit: Soul Drain."
      },
      hold: {
        name: "Soul Aura", cooldown: 20, radius: 3.5, minBonusHealth: 0.1,
        damagePerSecond: 1.25,         // the aura drains the opponent this fast
        givesNoBonusHealth: true,
        sizePerBonusHealth: 0.25,      // bubble radius +2.5% per 0.1 bonus health
        // With 3+ bonus health the bubble becomes a barrier: nobody escapes,
        // its damage is reduced 60%, but the user's moves are 5% faster,
        // their damage +1% and their damage resistance +1% - and the bubble
        // grows 5% per 0.1 bonus health instead of 2.5%.
        barrier: { minBonusHealth: 0.85, damageReduction: 0.6, buff: 0.05, damageBuff: 0.01, resistanceBuff: 0.01, sizePerBonusHealth: 0.5 },
        desc: "Bonus health becomes the bubble's timer (5 s min, 10 s at 3+). It drains enemies inside; at 3+ it traps both fighters. No bonus health back."
      },
      // Dodging with the Scythe melts you into a puddle: longer, and faster.
      // The boss's puddle is purple on a 4 s slide cooldown; the player's is
      // their outline color on a 3.5 s cooldown.
      // While a puddle: no abilities, an opponent directly under it is soul
      // drained, and popping out bursts 5 damage in a short range.
      puddle: {
        duration: 1, speedBonus: 0.15,
        bossCooldown: 4.5, playerCooldown: 4.5, bossColor: "#8a3aff",
        soulDrainRadius: 0.7, popDamage: 5, popRange: 1.6
      },
      ability: {
        name: "Soul Aura", cooldown: 20,
        // Short description shown on the weapon card.
        desc: "Tap: 5 dmg + 0.25 bonus health. Double-tap: returning throw that inflicts Soul Drain (7 s). Hold: Soul Aura - bonus health fuels a draining bubble; at 3+ it traps both fighters (20 s)."
      }
    },

    potion: {
      name: "Potion", hands: 1, category: "throwing",
      damage: 0, attackInterval: 1.0, range: 15.4,   // the snowball's range +10%
      ammo: { max: 1, refillEvery: 2.5 },    // 2.5 s reload
      throwSpeed: 16,
      puddle: {
        radius: 2.2, duration: 5, stunDuration: 2.5, damage: 5,
        kinds: ["poison", "stun", "frost"],
        // The liquid in the flask shows the color of the effect it will leave.
        colors: { poison: "#5fd35f", stun: "#f2d04a", frost: "#7fd8f0" },
      },
      drink: {
        name: "Drink", cooldown: 8, duration: 6,
        // One of these is picked at random.
        options: [
          { id: "speed", label: "Speed +5%", speedBonus: 0.05, cooldownBonus: 0.025 },
          { id: "attackSpeed", label: "Attack speed +2.5%", attackSpeedBonus: 0.025 },
          { id: "damage", label: "Damage +3%", damageBonus: 0.03 }
        ],
        emptyBottleDamage: 1, emptyBottleStun: 0.5
      },
      ability: {
        name: "Drink", cooldown: 8,
        desc: "Tap: throw a potion - it leaves a puddle of poison, stun or frost (5 s, 5 damage; a stun lasts 2.5 s). 6 s reload. Hold: drink a random buff (speed +5%, attack speed +2.5% or damage +3%) and hurl the empty bottle (1 damage + 0.5 s stun). Works during reload. Broom flight unlocked if paired with Wand."
      }
    },

    fistsAndKicks: {
      name: "Fists & Kicks", hands: 2, category: "melee", bossWeapon: true,
      damage: 2.5, attackInterval: 0.5, range: 1.4, windUp: 0.25,
      // Every hit briefly stops the opponent and interrupts what they do.
      onHit: { flinch: 0.5 },                  // every hit freezes the opponent 0.5 s
      flinchGrowth: 0.25,                    // +25% flinch per hit from the 3rd on
      // Chaining hits builds power; a 0.5 s pause resets it.
      combo: {
        window: 0.5, perHit: 0.1, atMax: 10, maxBonus: 0.18,
        finisher: { knockback: "heavy", stun: 1, nextWindUp: 1, dizzy: 1 }
      },
      kick: {
        name: "Explosive Kick", cooldown: 6, damage: 7.5, knockback: 3.5, wallStun: 1.5,
        desc: "A flying kick: 7.5 damage + a medium knockback. Slamming them into a wall stuns 1.5 s."
      },
      fury: {
        name: "Battle Fury", chargeTime: 0.75, duration: 10, cooldown: 8,
        speedBonus: 0.075, resistance: 0.025, damageBonus: 0.15, windUpBonus: 0.075, knockbackBonus: 0.05,
        // The activation stomp: nearby fighters are launched and stunned.
        stompRadius: 2.5, stompDamage: 7.5, stompStun: 1.5
      },
      ability: {
        name: "Battle Fury", cooldown: 8,
        desc: "Tap: 2.5 damage on a 0.25 s wind-up that stuns 0.1 s and interrupts; each hit in a chain +10% damage, the 10th launches them and switches to +18%. Double-tap: explosive kick (7.5, wall stun). Hold: charge 0.75 s for 10 s of +7.5% speed, +2.5% resistance, +15% damage, faster wind-up and knockback. 8 s cooldown after it ends."
      }
    },

    wand: {
      name: "Wand", hands: 1, category: "ranged",
      damage: 0, attackInterval: 1.0, range: 20,
      boltSpeed: 26,
      // Broom flight: the Witch uses it in phases 2-3; a player needs the
      // wand + potion combo (double-tap the potion). Melee misses while flying.
      broom: {
        duration: 3, speedBonus: 0.5, cooldown: 6, landingTime: 0.3,
        // The broom sprays a random hex in a cone in front of it.
        cone: { range: 5.5, angle: 60, interval: 0.4, effectDuration: 1, damage: 0.5, kinds: ["shock", "frost", "poison"] }
      },
      shock: { name: "Shock Bolt", cooldown: 6.5, damagePerSecond: 1.5, duration: 5 },
      freezeSpell: { name: "Hard Ice", cooldown: 8, freezeDuration: 2, frostDuration: 5, damagePerSecond: 1.1 },
      storm: {
        name: "Lightning Storm", cooldown: 11, chargeTime: 1, // cooldown starts when the storm ends
        // Every second: 1 bolt at 80% of the predicted spot + 2 random ones.
        ticks: 10, strikeEvery: 1, boltsPerTick: 5,   // 10 seconds: 1 aimed + 4 random bolts
        areaRadius: 1.8, areaDuration: 1.5, warnTime: 0.5,
        aimPrecision: 0.8, damage: 0, // its whole 5 damage is the shock + frostbite
        shock: { damagePerSecond: 1.5, duration: 2 },
        frost: { damagePerSecond: 1, duration: 2 }
      },
      ability: {
        name: "Lightning Storm", cooldown: 15,
        desc: "Tap: shock bolt - 1.5 dmg/s for 5 s, it never stops attacks (6.5 s cooldown). Double-tap: hard ice - 2 s freeze, 5 s frost, 1.1 dmg/s (8 s cooldown). Hold: charge 1 s, then for 10 s a wave every second - 1 bolt at 80% of the predicted spot + 2 random ones (they can hit the caster). Each area warns 0.5 s, strikes for 5 damage + shock (1.25 dmg/s, 2.5 s) + frost (1.1 dmg/s) for 2 s, then lingers 1.5 s."
      }
    }
  },

  // ------------------------------------------------------------------
  //  COMBOS (both weapons held, 1-handed only)
  // ------------------------------------------------------------------
  combos: [
    { weapons: ["swords", "spikedShield"],     name: "Knight",         bonusDamage: 2.25, desc: "Next sword hit after a successful block: +2.25 damage." },
    { weapons: ["daggers", "shurikens"],       name: "Ninja",          bonusDamage: 1.5, desc: "Dagger hits on a pinned enemy: +1.5 damage." },
    { weapons: ["daggers", "throwingKnives"],  name: "Assassin",       desc: "Shadow Step refills 1 knife." },
    { weapons: ["mudStick", "torch"],          name: "Brick Bake",     desc: "Burning a muddy enemy (hit by Mud Stick in the last 3s) slows them 40% for 1s." },
    { weapons: ["potion", "wand"],             name: "Broom Flight",   desc: "Double-tap the potion to fly on a broom for 1.5s: melee misses you, you are 7% faster." },
    { weapons: ["flail", "throwingKnives"],    name: "Skeet Shot",     bonusDamage: 1.5, desc: "Knife hits on an enemy flying from knockback: +1.5 damage." }
  ],

  // ------------------------------------------------------------------
  //  BOSS: THE SOUL RIPPER
  //  A single boss fight. Its Scythe abilities are described above in
  //  weapons.scythe; the boss's own numbers live here.
  // ------------------------------------------------------------------
  boss: {
    soulRipper: {
      id: "soulRipper",
      name: "The Soul Reaper",
      maxHealth: 200,                 // the player has 100
      damageResistance: 0.01,         // takes 1% less damage
      scale: 1.75,                    // about 3.1 m tall
      moveSpeed: 5.25,                // 5% faster than the user (players move at 5)
      lockedLook: true,
      lockedWeapon: true,
      weapon: "scythe",
      loadout: { left: null, right: "scythe" },
      desc: "A towering reaper with a soul-draining scythe.",

      look: {                         // fixed; never shown in the customize menu
        skin: "gray", hair: "none", hat: "hood", hatColor: "black", accessory: "none", accessoryColor: "black",
        top: "robe", topColor: "black", bottom: "pants", bottomColor: "black", shoes: "boots", shoesColor: "black"
      },

      // Later phases keep the earlier bonuses and add their own.
      // Phase 2: +5% damage, +2.5% speed. Phase 3: wind-up and cooldowns -2.5%.
      phases: [
        { id: 1, name: "Reaping", fromHealthPercent: 100, damageMultiplier: 1.00, moveSpeedMultiplier: 1.000, windUpMultiplier: 1.000, cooldownMultiplier: 1.000 },
        { id: 2, name: "Hunting", fromHealthPercent: 66,  damageMultiplier: 1.05, moveSpeedMultiplier: 1.025, windUpMultiplier: 1.000, cooldownMultiplier: 1.000 },
        { id: 3, name: "Frenzy",  fromHealthPercent: 33,  damageMultiplier: 1.05, moveSpeedMultiplier: 1.025, windUpMultiplier: 0.975, cooldownMultiplier: 0.975 }
      ],
      phaseTransition: { roarTime: 1.5, invulnerable: true },

      // Same field names as bots.difficulties, but harder than Hard.
      ai: {
        reactionTime: 0.10, thinkInterval: 0.08, aimError: 0.5, aggression: 0.90, abilityUseChance: 1.00,
        defendSkill: 0, strafeSkill: 0.90, kiteSkill: 0.95, hazardAwareness: 1.00, mistakeChance: 0.00,
        openingRush: true,             // it always attacks first
        alwaysAggressive: true,       // it melees whenever you are in range
        dodgeSkill: 0.8,              // dodges when you are far or when you attack
        adaptive: true, adaptiveWindow: 10,
        pursuitBurst: { speedMultiplier: 1.3, duration: 1.0, cooldown: 8 },
        everyAttackIsTelegraphed: true
      },

      resistances: {
        hardControlDuration: 0.5,
        stunProtection: 4,
        immuneTo: ["sleep", "disarm", "chainPull"],
        knockbackMultiplier: 0.3,
        frostSlow: 0.15
      },

      abilities: [],                  // EMPTY ON PURPOSE: the developer adds them later.

      arena: {
        name: "The Soul Pit",
        bossOnly: true,
        size: { width: 40, depth: 28 },
        spawn: { player: { x: -14, z: 0 }, boss: { x: 10, z: 0 } },
        braziers: [ { x: -17, z: -11 }, { x: -17, z: 11 }, { x: 17, z: -11 }, { x: 17, z: 11 } ],
        brazierFlameColor: "#8cff9e",
        hazards: [
          { type: "pillar", at: [
            { x: -8, z: -6, radius: 0.9, unbreakable: true }, { x: -8, z: 6, radius: 0.9, unbreakable: true },
            { x: 0,  z: -9, radius: 0.9, unbreakable: true }, { x: 0,  z: 9, radius: 0.9, unbreakable: true },
            { x: 8,  z: -6, radius: 0.9, unbreakable: true }, { x: 8,  z: 6, radius: 0.9, unbreakable: true }
          ] }
        ],
        customMechanics: [],
        theme: { floor: "#2b2733", wall: "#15121c", sky: "#0c0a12", fog: "#3a1f5c", accent: "#8cff9e" },
        desc: "A foggy graveyard with tombstone cover and green soul-fire braziers."
      },

      hud: { bar: "top-center", showName: true, phaseMarks: true, introTime: 2.5, victoryText: "VICTORY", defeatText: "DEFEAT", healthBarColor: "#8a3aff" }
    },

    witch: {
      id: "witch",
      name: "The Witch",
      desc: "A hexer with a bag of potions and a shocking wand.",
      maxHealth: 150,
      damageBonus: 0.1,               // she hits 10% harder
      // She shrugs off a quarter of these statuses (25% shorter).
      statusResistance: { shock: 0.25, frost: 0.25, frostbite: 0.25, poison: 0.25 },
      damageResistance: 0,
      scale: 1.15,
      moveSpeed: 4.6,
      lockedLook: true,
      lockedWeapon: true,
      loadout: { left: "potion", right: "wand" },
      look: {
        skin: "purple", hair: "long", hairColor: "purple", hat: "wizard", hatColor: "purple",
        accessory: "none", accessoryColor: "black", top: "robe", topColor: "purple",
        bottom: "pants", bottomColor: "black", shoes: "boots", shoesColor: "black"
      },
      phases: [
        { id: 1, name: "Hexing", fromHealthPercent: 100, damageMultiplier: 1.00, moveSpeedMultiplier: 1.000, windUpMultiplier: 1.000, cooldownMultiplier: 1.000 },
        { id: 2, name: "Cursing", fromHealthPercent: 66, damageMultiplier: 1.05, moveSpeedMultiplier: 1.025, windUpMultiplier: 1.000, cooldownMultiplier: 1.000 },
        { id: 3, name: "Bedlam", fromHealthPercent: 33, damageMultiplier: 1.05, moveSpeedMultiplier: 1.025, windUpMultiplier: 0.975, cooldownMultiplier: 0.85 }
      ],
      phaseTransition: { roarTime: 1.2, invulnerable: true },
      ai: {
        reactionTime: 0.14, thinkInterval: 0.10, aimError: 1, aggression: 0.80, abilityUseChance: 0.90,
        defendSkill: 0.20, strafeSkill: 0.80, kiteSkill: 0.90, hazardAwareness: 1.00, mistakeChance: 0.02,
        dodgeSkill: 0.6, alwaysAggressive: true, useAllGestures: true, broomSkill: 0.6
      },
      resistances: { hardControlDuration: 0.6, stunProtection: 3, immuneTo: [], knockbackMultiplier: 0.6, frostSlow: 0.2 },
      abilities: [],
      arena: {
        name: "The Hexwood",
        bossOnly: true,
        size: { width: 34, depth: 24 },
        spawn: { player: { x: -12, z: 0 }, boss: { x: 10, z: 0 } },
        braziers: [ { x: -14, z: -9 }, { x: 14, z: 9 }, { x: -14, z: 9 }, { x: 14, z: -9 } ],
        brazierFlameColor: "#b06aff",
        hazards: [
          { type: "mud", at: [ { x: 0, z: 0, radius: 3 }, { x: -7, z: 6, radius: 2 }, { x: 7, z: -6, radius: 2 } ] },
          { type: "pillar", at: [
            { x: -6, z: -5, radius: 0.8, unbreakable: true }, { x: 6, z: 5, radius: 0.8, unbreakable: true }
          ] }
        ],
        customMechanics: [],
        theme: { floor: "#2a2233", wall: "#161020", sky: "#1a0f26", fog: "#4a2a6a", accent: "#b06aff" },
        desc: "A tangled hexwood: muddy ground, crooked trees and violet witch-fire."
      },
      hud: { introTime: 2, healthBarColor: "#b06aff", victoryText: "VICTORY", defeatText: "DEFEAT" }
    },

    bob: {
      id: "bob",
      name: "Bob",
      desc: "A bare-knuckle brawler who never stops swinging.",
      maxHealth: 125,
      damageResistance: 0.05,          // takes 5% less damage
      scale: 1.1,
      moveSpeed: 5.2,
      lockedLook: true,
      lockedWeapon: true,
      loadout: { left: null, right: "fistsAndKicks" },
      look: {
        skin: "tan", hair: "none", hairColor: "black", hat: "headband", hatColor: "red",
        accessory: "none", accessoryColor: "black", top: "tshirt", topColor: "red",
        bottom: "shorts", bottomColor: "black", shoes: "boots", shoesColor: "black"
      },
      phases: [
        { id: 1, name: "Warming Up", fromHealthPercent: 100, damageMultiplier: 1.00, moveSpeedMultiplier: 1.000, windUpMultiplier: 1.000, cooldownMultiplier: 1.000 },
        { id: 2, name: "Swinging",   fromHealthPercent: 66,  damageMultiplier: 1.05, moveSpeedMultiplier: 1.025, windUpMultiplier: 1.000, cooldownMultiplier: 1.000 },
        { id: 3, name: "Rampage",    fromHealthPercent: 33,  damageMultiplier: 1.05, moveSpeedMultiplier: 1.025, windUpMultiplier: 0.975, cooldownMultiplier: 0.975 }
      ],
      phaseTransition: { roarTime: 1.2, invulnerable: true },
      ai: {
        reactionTime: 0.16, thinkInterval: 0.1, aimError: 1, aggression: 0.95, abilityUseChance: 0.8,
        defendSkill: 0.3, strafeSkill: 0.6, kiteSkill: 0.2, hazardAwareness: 0.95, mistakeChance: 0.03,
        dodgeSkill: 0.5, alwaysAggressive: true, useAllGestures: true, comboSpeed: 2.6   // swings fast enough to combo inside the 0.5 s flinch
      },
      resistances: { hardControlDuration: 0.75, stunProtection: 3, immuneTo: [], knockbackMultiplier: 0.8, frostSlow: 0.2 },
      abilities: [],
      arena: {
        name: "The Brawl Pit",
        bossOnly: true,
        size: { width: 32, depth: 22 },
        spawn: { player: { x: -12, z: 0 }, boss: { x: 8, z: 0 } },
        braziers: [ { x: -14, z: -9 }, { x: 14, z: 9 }, { x: -14, z: 9 }, { x: 14, z: -9 } ],
        hazards: [
          { type: "spikeTrap", startOffset: 0, at: [ { x: -6, z: -5 }, { x: 6, z: 5 } ] },
          { type: "spikeTrap", startOffset: 2, at: [ { x: -6, z: 5 }, { x: 6, z: -5 } ] },
          { type: "spikeTrap", startOffset: 4, at: [ { x: 0, z: 0 } ] }
        ],
        customMechanics: [],
        theme: { floor: "#4a3a30", wall: "#2a2018", sky: "#1a1410", fog: "#3a2a20", accent: "#ff8a4d" },
        desc: "A gritty pit full of spike traps - keep moving or get skewered."
      },
      hud: { introTime: 1.8, healthBarColor: "#ff8a4d", victoryText: "VICTORY", defeatText: "DEFEAT" }
    }
  }
};

if (typeof module !== "undefined") module.exports = GAME_CONFIG;
