// Player entity: an armoured knight on a jointed humanoid skeleton
// (shoulders, elbows, hips, knees), with per-hand weapon attacks, health,
// a universal dodge slide and KO. Hit rules live in combat/hit.js and the
// gesture mapping in combat/weapons.js.

import * as THREE from 'three';
import { buildWeaponModel } from './weaponModels.js';
import { buildCharacter, defaultLook, ARM_LENGTHS } from './character.js';
import {
  createEffectState,
  applyEffect,
  applyControl,
  updateEffects,
  getStatusList,
  getMoveMultiplier,
  getAttackIntervalScale,
  canAct,
  canMove,
  getEffectTint,
} from '../combat/effects.js';

const GLOBAL = GAME_CONFIG.global;
const EFFECTS = GAME_CONFIG.effects;
const DODGE = GLOBAL.dodge;

// Presentation-only feel.
const WALK_BOB_SPEED = 10;
const IDLE_BOB_SPEED = 3;
const WALK_BOB_HEIGHT = 0.04;
const IDLE_BOB_HEIGHT = 0.01;
const LEG_SWING = 0.55;
const KNEE_BEND = 1.1;
const HIT_FLASH_TIME = 0.18;
const KO_FALL_TIME = 0.45;

// Resting arm posture (radians).
// Conventions: rotation.x < 0 swings a limb forward (+z), rotation.x > 0 back.
const ARM = {
  shoulderX: -0.3, // arm slightly forward
  shoulderZ: 0.16, // slightly out to the side
  elbowX: -1.0,    // forearm bent forward to hold the weapon
};

function easeOutCubic(t) {
  return 1 - Math.pow(1 - t, 3);
}

export function createPlayer(index, spawn, input) {
  const controls = index === 0 ? GAME_CONFIG.controls.p1 : GAME_CONFIG.controls.p2;
  const playerKey = index === 0 ? 'p1' : 'p2';

  // ---- State ------------------------------------------------
  let health = GLOBAL.maxHealth;
  let maxHealth = GLOBAL.maxHealth;
  // Bonus health sits on top of the health bar (the Scythe's resource).
  let bonusHealth = 0;
  let ko = false;
  let koTime = 0;
  let hitFlash = 0;
  let walkPhase = 0;
  let runPhase = 0; // leg cycle while dashing
  let walkAmount = 0;
  let speedMultiplier = 1;
  // Bosses can shrug off a part of every hit (config damageResistance).
  let damageResistance = 0;
  // Boss resistances: shorter hard control, reduced knockback, immunities.
  let controlDurationMultiplier = 1;
  let knockbackMultiplier = 1;
  const immuneStates = new Set();
  // Per-effect resistance (0.25 = 25% shorter), e.g. the Witch vs shock/frost/poison.
  let statusResistance = {};
  // How fast attacks recover (Bob's combo speed).
  let attackSpeedMultiplier = 1;
  // Boss-phase modifiers: outgoing damage, wind-up length, cooldowns.
  let damageMultiplier = 1;
  let windUpMultiplier = 1;
  let cooldownMultiplier = 1;
  let dodgeCooldown = 0;
  const slide = { x: 0, z: 0, timeLeft: 0, duration: 0, puddle: false, speedBonus: 0, color: 0x8a3aff };
  // Dodge tuning per fighter: the boss and the player use different numbers,
  // set by main from the config.
  let dodgeCooldownTime = DODGE.cooldown;
  let puddleColorOverride = null;
  // A fast straight-line dash (the sword's ability): runs to its end point,
  // then calls onEnd (the strike, or the wall crash).
  const dash = { x: 0, z: 0, timeLeft: 0, speed: 0, baseSpeed: 0, turns: 0, onEnd: null, steer: false };

  // Walking in from the gates at the start of a round.
  const home = new THREE.Vector3(spawn.x, 0, spawn.z);
  const entrance = { active: false, timer: 0, duration: 1, from: new THREE.Vector3() };
  // Movement velocity, used to lead thrown weapons at a moving target.
  const moveVelocity = new THREE.Vector3();
  // Ice floor momentum: velocity that keeps sliding when the input stops.
  const iceMomentum = new THREE.Vector3();
  // Short-lived feedback message ("Blow Dart reloading").
  const notice = { text: '', timer: 0 };
  // The regular consecutive-hit combo counter (shown on damage numbers).
  // It also drives the Fists & Kicks damage growth.
  const combo = { count: 0, timer: 0 };
  // Reach multiplier (Bob's Hunting phase extends his range).
  let rangeMultiplier = 1;
  // Quality: at high, each status gets its own particles instead of one tint.
  let qualityLevel = 'low';
  const statusParticles = [];
  // Supplies the warned/active hazard circles (set by main).
  let hazardProvider = null;

  // Status effects and the push from knockback.
  let effects = createEffectState();
  const knockback = { x: 0, z: 0, remaining: 0, speed: 0, wallStun: 0, wallDamage: 0, wallKnockdown: 0 };
  let lastDps = { bleed: 0, poison: 0, burn: 0, freezing: 0 };

  // ---- Body -------------------------------------------------
  const root = new THREE.Group();
  root.position.set(spawn.x, 0, spawn.z);

  // The fighter's look is cosmetic: it drives the model and the identity
  // colors (the outline ring here, the health bar in the HUD).
  let look = defaultLook(playerKey);

  // Ground ring stays flat while the figure above it bobs, slides and falls.
  // It uses the fighter's chosen outline color.
  const ring = new THREE.Mesh(
    new THREE.RingGeometry(GLOBAL.playerRadius * 0.9, GLOBAL.playerRadius * 1.15, 32),
    new THREE.MeshBasicMaterial({ color: new THREE.Color(look.weaponColor), transparent: true, opacity: 0.55, side: THREE.DoubleSide })
  );
  ring.rotation.x = -Math.PI / 2;
  ring.position.y = 0.015;
  root.add(ring);

  // Soul Aura shell (the Scythe's hold ability), shown while its buff runs.
  const auraMesh = new THREE.Mesh(
    new THREE.SphereGeometry(1, 16, 12),
    new THREE.MeshBasicMaterial({ color: 0x8a3aff, transparent: true, opacity: 0.1, depthWrite: false, side: THREE.DoubleSide, toneMapped: false })
  );
  auraMesh.visible = false;
  root.add(auraMesh);
  let auraPhase = 0;

  // A block of ice around the fighter while frozen solid (hard ice).
  const iceBlock = new THREE.Mesh(
    new THREE.BoxGeometry(0.95, 1.95, 0.95),
    new THREE.MeshStandardMaterial({ color: 0x9fe0ff, transparent: true, opacity: 0.35, roughness: 0.1, metalness: 0.15 })
  );
  iceBlock.position.y = 0.97;
  iceBlock.visible = false;
  root.add(iceBlock);

  // Broom flight (the Witch; players need the wand + potion combo).
  const broom = { timeLeft: 0, landing: 0 };
  let broomCooldown = 0;
  const broomMesh = new THREE.Group();
  {
    const broomHandle = new THREE.Mesh(
      new THREE.CylinderGeometry(0.03, 0.035, 1.3, 8),
      new THREE.MeshStandardMaterial({ color: 0x6b4a2a, roughness: 0.85 })
    );
    broomHandle.rotation.x = Math.PI / 2;
    broomMesh.add(broomHandle);
    const strawMaterial = new THREE.MeshStandardMaterial({ color: 0xc9a25a, roughness: 0.95 });
    for (let i = 0; i < 5; i += 1) {
      const straw = new THREE.Mesh(new THREE.ConeGeometry(0.05, 0.4, 5), strawMaterial);
      straw.rotation.x = -Math.PI / 2;
      straw.position.set((i - 2) * 0.04, 0, -0.75);
      broomMesh.add(straw);
    }
    // Under the rider's hips (the figure sits on it).
    broomMesh.position.set(0, 1.28, 0);
    broomMesh.visible = false;
    root.add(broomMesh);
  }

  // The magic cone the broom sprays while flying.
  const broomCone = new THREE.Mesh(
    new THREE.ConeGeometry(1.2, 3, 16, 1, true),
    new THREE.MeshBasicMaterial({ color: 0xffe066, transparent: true, opacity: 0.12, depthWrite: false, side: THREE.DoubleSide })
  );
  // The hex sprays out BEHIND the broom.
  broomCone.rotation.x = Math.PI / 2;
  broomCone.position.set(0, 1.16, -1.8);
  broomCone.visible = false;
  root.add(broomCone);
  let broomConeTimer = 0;

  // Battle Fury aura: a pulsing shell that shows power on the body.
  const furyAura = new THREE.Mesh(
    new THREE.SphereGeometry(1, 16, 12),
    new THREE.MeshBasicMaterial({ color: 0xff4d4d, transparent: true, opacity: 0.14, depthWrite: false, side: THREE.DoubleSide, toneMapped: false })
  );
  furyAura.scale.setScalar(0.85);
  furyAura.position.y = 0.9;
  furyAura.visible = false;
  root.add(furyAura);
  let furyPhase = 0;

  // Individual status particles (high quality only).
  for (let i = 0; i < 10; i += 1) {
    const particle = new THREE.Mesh(
      new THREE.OctahedronGeometry(0.035, 0),
      new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.9, toneMapped: false })
    );
    particle.visible = false;
    root.add(particle);
    statusParticles.push({ mesh: particle, angle: Math.random() * Math.PI * 2, speed: 1 + Math.random() * 2, height: Math.random() });
  }

  // Colored puddle shown during a Scythe dodge.
  const puddleMesh = new THREE.Mesh(
    new THREE.CircleGeometry(1, 24),
    new THREE.MeshBasicMaterial({ color: 0x8a3aff, transparent: true, opacity: 0.55, depthWrite: false })
  );
  puddleMesh.rotation.x = -Math.PI / 2;
  puddleMesh.position.y = 0.02;
  puddleMesh.visible = false;
  root.add(puddleMesh);

  // Splash ring + hop when a puddle pops back out.
  const splashMesh = new THREE.Mesh(
    new THREE.RingGeometry(0.3, 0.55, 20),
    new THREE.MeshBasicMaterial({ color: 0x8a3aff, transparent: true, opacity: 0.8, side: THREE.DoubleSide, depthWrite: false })
  );
  splashMesh.rotation.x = -Math.PI / 2;
  splashMesh.position.y = 0.03;
  splashMesh.visible = false;
  root.add(splashMesh);
  let splashTime = 0;
  const popHop = { timeLeft: 0, duration: 0.3 };

  // The bolt fired into the sky when the lightning storm starts: it leaves
  // the wand tip and climbs to the sky, jagged, with a strike flash at the base.
  const stormBolt = new THREE.Group();
  const stormBoltMaterial = new THREE.MeshBasicMaterial({ color: 0xfff3a0, toneMapped: false, transparent: true, opacity: 1 });
  const stormFlashMaterial = new THREE.MeshBasicMaterial({ color: 0xffffff, toneMapped: false, transparent: true, opacity: 1 });
  {
    let x = 0.15;
    let y = 1.9;
    for (let i = 0; i < 11; i += 1) {
      const segment = new THREE.Mesh(new THREE.BoxGeometry(0.08, 1.4, 0.08), stormBoltMaterial);
      segment.position.set(x, y, 0.25);
      segment.rotation.z = (Math.random() - 0.5) * 0.9;
      segment.scale.setScalar(Math.max(0.3, 1 - i * 0.06)); // tapers toward the sky
      segment.userData.baseX = x;
      stormBolt.add(segment);
      x += (Math.random() - 0.5) * 0.5;
      y += 1.25;
    }
    // Extra bolts branching out of the wand.
    for (let b = 0; b < 5; b += 1) {
      const branch = new THREE.Mesh(new THREE.BoxGeometry(0.05, 1.1, 0.05), stormBoltMaterial);
      const angle = (b / 5) * Math.PI * 2;
      branch.position.set(0.15 + Math.cos(angle) * 0.5, 2.6, 0.25 + Math.sin(angle) * 0.2);
      branch.rotation.z = (Math.random() - 0.5) * 1.4;
      branch.rotation.x = (Math.random() - 0.5) * 1.0;
      stormBolt.add(branch);
    }
    // The blinding strike flash right at the wand.
    const flash = new THREE.Mesh(new THREE.SphereGeometry(0.55, 10, 8), stormFlashMaterial);
    flash.position.set(0.15, 1.9, 0.25);
    flash.name = 'stormFlash';
    stormBolt.add(flash);
    stormBolt.visible = false;
    root.add(stormBolt);
  }
  let stormBoltTime = 0;

  // The shield held up in front while blocking.
  const blockShield = new THREE.Group();
  {
    const face = new THREE.Mesh(
      new THREE.CylinderGeometry(0.34, 0.34, 0.05, 14),
      new THREE.MeshStandardMaterial({ color: 0x7a5a32, roughness: 0.8 })
    );
    face.rotation.x = Math.PI / 2;
    blockShield.add(face);

    const boss = new THREE.Mesh(
      new THREE.SphereGeometry(0.1, 10, 8),
      new THREE.MeshStandardMaterial({ color: 0xcfd6dd, metalness: 0.8, roughness: 0.3 })
    );
    boss.position.z = 0.04;
    blockShield.add(boss);

    const spikeMaterial = new THREE.MeshStandardMaterial({ color: 0x9aa0a8, metalness: 0.7, roughness: 0.35 });
    for (let i = 0; i < 8; i += 1) {
      const angle = (i / 8) * Math.PI * 2;
      const spike = new THREE.Mesh(new THREE.ConeGeometry(0.03, 0.12, 4), spikeMaterial);
      spike.position.set(Math.cos(angle) * 0.26, Math.sin(angle) * 0.26, 0.04);
      spike.rotation.x = Math.PI / 2;
      blockShield.add(spike);
    }

    // Held out in front, at chest height.
    blockShield.position.set(0, 1.1, 0.55);
    blockShield.visible = false;
    root.add(blockShield);
  }

  const figure = new THREE.Group();
  root.add(figure);

  // The fighter's look is cosmetic; `color` is the outfit accent used for the
  // in-hand weapon models. `rig` is rebuilt by setLook.
  const color = new THREE.Color(look.topColor);
  let rig = buildCharacter(look);
  figure.add(rig.group);

  // Weapons hang from the hands. The pivot counters the resting arm bend so
  // the weapons point forward; each hand's model is rebuilt by setLoadout.
  const weaponPivots = {};
  const weaponModels = {};
  const weaponNames = { left: 'Fists', right: 'Fists' };
  const weaponIds = { left: null, right: null };
  const lastElement = { left: '', right: '' };
  // The puddle effect each held potion will throw (shown in the flask).
  const potionKinds = { left: null, right: null };
  const chainFx = { left: null, right: null };
  for (const side of ['left', 'right']) {
    const pivot = new THREE.Group();
    pivot.rotation.x = -(ARM.shoulderX + ARM.elbowX);
    rig.hands[side].add(pivot);
    weaponPivots[side] = pivot;

    // A little chain effect shown when the wand + potion combo is held.
    const chain = new THREE.Group();
    chain.visible = false;
    for (let i = 0; i < 3; i += 1) {
      const link = new THREE.Mesh(
        new THREE.TorusGeometry(0.045, 0.012, 5, 10),
        new THREE.MeshStandardMaterial({ color: 0x9aa0a8, metalness: 0.8, roughness: 0.35 })
      );
      link.position.z = -0.06 - i * 0.06;
      link.rotation.y = i % 2 ? Math.PI / 2 : 0;
      chain.add(link);
    }
    pivot.add(chain);
    chainFx[side] = chain;
  }

  // ---- Attacks ---------------------------------------------
  const attacks = { left: null, right: null };
  const charge = { left: null, right: null }; // whip-style charging
  const buffs = new Map(); // timed weapon states (parry, block, ignite, disarm...)
  // Ability cooldowns, keyed per hand and ability so two moves on one weapon
  // (e.g. the Mud Stick's slap and coat) never share a timer.
  const cooldowns = new Map(); // `${hand}:${abilityKey}` -> seconds left
  // Separate slot for throw throttling, so arming a skill never blocks the
  // throw that consumes it.
  const attackCooldowns = { left: 0, right: 0 };

  // Ammo per hand (Infinity for weapons that don't use ammo).
  const ammoState = {
    left: { value: Infinity, max: Infinity, refillEvery: 0, timer: 0 },
    right: { value: Infinity, max: Infinity, refillEvery: 0, timer: 0 },
  };

  function startAttack(hand, weaponId, options = {}) {
    if (ko || attacks[hand] || charge[hand] || slide.timeLeft > 0 || dash.timeLeft > 0 || !canAct(effects)) return false;
    if ((buffs.get(`disarm:${hand}`) || 0) > 0) return false;
    // A blocking shield in the other hand pins this one.
    if ((buffs.get(`block:${hand === 'left' ? 'right' : 'left'}`) || 0) > 0) return false;

    const stats = options.stats || GAME_CONFIG.weapons[weaponId];
    if (!stats) return false;

    // Frost stretches the whole attack timeline; a Soul Barrier quickens it.
    const barrierSpeed = (buffs.get('soulBarrier') || 0) > 0
      ? 1 - GAME_CONFIG.weapons.scythe.hold.barrier.buff
      : 1;
    // A drunk potion can speed attacks up.
    const potionAttack = (buffs.get('potion:attackSpeed') || 0) > 0 ? potionOption('attackSpeed') : null;
    const potionAttackScale = potionAttack ? 1 - potionAttack.attackSpeedBonus : 1;
    // A lost arm makes a 2H weapon 50% slower.
    const amputationScale = amputations.arm && stats.hands === 2 ? 2 : 1;
    const interval = ((options.interval || stats.attackInterval) * getAttackIntervalScale(effects) * barrierSpeed * potionAttackScale) / attackSpeedMultiplier * amputationScale;
    // Battle Fury quickens the wind-up as well.
    const furyWind = (buffs.get('fistFury') || 0) > 0 ? 1 - GAME_CONFIG.weapons.fistsAndKicks.fury.windUpBonus : 1;
    const duration = options.duration || interval;
    const windUp = (options.windUp !== undefined ? options.windUp : GLOBAL.windUpRatio * interval) * windUpMultiplier * furyWind;
    attacks[hand] = {
      weaponId,
      stats,
      meta: options.meta || {},
      elapsed: 0,
      duration,
      // A fast attack must still reach its hit frame: the wind-up is never
      // allowed to outlast the swing (Bob's 2.6x fists were being removed
      // before their 0.25 s wind-up finished).
      windUp: Math.min(windUp, duration * 0.9),
      hasHit: false,
    };
    return true;
  }

  // Advance swings; returns the swings whose hit check happens this frame.
  function updateAttacks(dt) {
    const landed = [];
    for (const hand of ['left', 'right']) {
      const attack = attacks[hand];
      if (!attack) {
        poseHand(hand, null);
        continue;
      }

      attack.elapsed += dt;

      // Some abilities (the axe spin) carry the fighter forward with the swing.
      if (attack.meta && attack.meta.advance) {
        root.position.x += Math.sin(root.rotation.y) * attack.meta.advance * dt;
        root.position.z += Math.cos(root.rotation.y) * attack.meta.advance * dt;
      }

      const repeat = attack.meta && attack.meta.repeatEvery;
      // A one-shot impact callback fires exactly when the swing connects
      // (used by the hammer's Ground Pound to crush on the animation's beat).
      if (attack.meta && attack.meta.onImpact && !attack.meta.impactDone && attack.elapsed >= attack.windUp) {
        attack.meta.impactDone = true;
        attack.meta.onImpact();
      }
      if (repeat) {
        // Multi-hit abilities (whirlwind, hammer spin) land on a cadence.
        if (attack.nextHitAt === undefined) attack.nextHitAt = attack.windUp;
        if (attack.elapsed >= attack.nextHitAt) {
          attack.nextHitAt += repeat;
          landed.push({ hand, weaponId: attack.weaponId, stats: attack.stats, meta: attack.meta });
        }
      } else if (attack.meta && attack.meta.sweep) {
        // Moving attacks (the axe spin) check for contact along the whole
        // path: resolveSwing marks meta.sweepHit once it connects.
        if (!attack.meta.sweepHit && attack.elapsed >= attack.windUp) {
          landed.push({ hand, weaponId: attack.weaponId, stats: attack.stats, meta: attack.meta });
        }
      } else if (!attack.hasHit && attack.elapsed >= attack.windUp) {
        attack.hasHit = true;
        landed.push({ hand, weaponId: attack.weaponId, stats: attack.stats, meta: attack.meta });
      }

      poseHand(hand, attack);
      if (attack.elapsed >= attack.duration) {
        // Some abilities leave the user dizzy once they end (greatsword).
        if (attack.meta && attack.meta.dizzyAfter && !ko) applyControlToPlayer('dizzy', attack.meta.dizzyAfter);
        attacks[hand] = null;
      }
    }

    // Full-body spin: a human pivots on their feet, so the hips (legs
    // included) turn and the legs step around instead of staying planted.
    const spinning = ['left', 'right']
      .map((hand) => attacks[hand])
      .find((attack) => attack && attack.meta && attack.meta.spin);
    if (spinning) {
      const turnsPerSecond = spinning.meta.spinSpeed || 1 / spinning.duration;
      const angle = -spinning.elapsed * turnsPerSecond * Math.PI * 2;
      rig.hips.rotation.y = angle;
      // Pirouette step: one leg lifts while the other plants.
      const step = Math.sin(angle * 2) * 0.4;
      rig.legs.left.rotation.x = step;
      rig.legs.right.rotation.x = -step;
      rig.knees.left.rotation.x = Math.max(0, -step) * 1.1;
      rig.knees.right.rotation.x = Math.max(0, step) * 1.1;
    } else if (rig.hips.rotation.y !== 0) {
      rig.hips.rotation.y = 0;
    }

    return landed;
  }

  // ---- Two-handed grip solver ------------------------------
  // Places the support hand on the weapon shaft with a two-bone solve, so both
  // hands really hold a greatsword / scythe / bow instead of mirroring blindly.
  const gripTarget = new THREE.Vector3();
  const gripDirection = new THREE.Vector3();
  const gripQuaternion = new THREE.Quaternion();
  const shoulderInverse = new THREE.Quaternion();
  const upperDirection = new THREE.Vector3();
  const poleVector = new THREE.Vector3();
  const restArm = new THREE.Vector3(0, -1, 0);

  function solveSupportArm(hand, mainHand, gripOffset) {
    const shoulder = rig.shoulders[hand];
    const elbow = rig.elbows[hand];

    // A point on the weapon's shaft, measured from the gripping hand.
    const mainHandGroup = rig.hands[mainHand];
    mainHandGroup.updateWorldMatrix(true, true);
    mainHandGroup.getWorldPosition(gripTarget);
    weaponPivots[mainHand].getWorldQuaternion(gripQuaternion);
    gripDirection.set(0, 0, 1).applyQuaternion(gripQuaternion);
    gripTarget.addScaledVector(gripDirection, gripOffset);

    // Solve in the torso's space (the shoulder's parent).
    rig.torso.updateWorldMatrix(true, false);
    rig.torso.worldToLocal(gripTarget);

    const anchor = shoulder.position;
    const toTarget = gripTarget.clone().sub(anchor);
    const reach = THREE.MathUtils.clamp(toTarget.length(), 0.12, ARM_LENGTHS.upper + ARM_LENGTHS.fore - 0.01);
    const aim = toTarget.normalize();

    // Triangle: upper arm, forearm and the reach.
    const cosShoulder = (ARM_LENGTHS.upper ** 2 + reach ** 2 - ARM_LENGTHS.fore ** 2) / (2 * ARM_LENGTHS.upper * reach);
    const shoulderAngle = Math.acos(THREE.MathUtils.clamp(cosShoulder, -1, 1));

    // Bend forward, the way an elbow points.
    poleVector.set(0, 0, 1).addScaledVector(aim, -aim.z);
    if (poleVector.lengthSq() < 1e-6) poleVector.set(1, 0, 0);
    poleVector.normalize();

    upperDirection.copy(aim).multiplyScalar(Math.cos(shoulderAngle)).addScaledVector(poleVector, Math.sin(shoulderAngle));
    shoulder.quaternion.setFromUnitVectors(restArm, upperDirection);

    // The forearm points the rest of the way at the target.
    shoulderInverse.copy(shoulder.quaternion).invert();
    const inShoulder = gripTarget.clone().sub(anchor).applyQuaternion(shoulderInverse);
    const forearm = inShoulder.sub(new THREE.Vector3(0, -ARM_LENGTHS.upper, 0));
    elbow.rotation.set(Math.atan2(-forearm.z, -forearm.y), 0, 0);
  }

  // Wind-up coils the arm back, the strike extends it across, then recovery.
  function poseHand(hand, attack) {
    const sign = hand === 'left' ? -1 : 1;
    const shoulder = rig.shoulders[hand];
    const elbow = rig.elbows[hand];

    // Calling the storm: the wand points at the sky (this is a 1H weapon, so
    // it must come before the 2H branch).
    // The storm charge also raises the wand.
    if ((stormBoltTime > 0 || (buffs.get('stormCharge') || 0) > 0) && weaponIds[hand] === 'wand') {
      shoulder.rotation.set(-2.9, 0, sign * 0.1);
      elbow.rotation.x = -0.1;
      return;
    }

    // A 2H weapon is gripped with BOTH hands: the support arm mirrors the
    // gripping arm and reaches inward, like a person holding a big weapon.
    const mainHand = hand === 'left' ? 'right' : 'left';
    const mainWeaponId = weaponIds[mainHand];
    const mainStats = mainWeaponId ? GAME_CONFIG.weapons[mainWeaponId] : null;
    if (mainStats && mainStats.hands === 2) {
      // Fists & Kicks: boxing - the main hand jabs, the support hand guards.
      if (mainWeaponId === 'fistsAndKicks') {
        if (hand === mainHand) {
          if (!attack) {
            shoulder.rotation.set(-1.0, 0, sign * 0.3);
            elbow.rotation.x = -1.7;
            figure.rotation.x = 0; // no leftover kick lean
          } else if (attack.meta && attack.meta.kick) {
            // Explosive kick: lean back and snap the right leg forward.
            const t = Math.min(1, attack.elapsed / ((attack.windUp || 0.1) + 0.1));
            rig.legs.right.rotation.x = -1.9 * t;
            rig.knees.right.rotation.x = 0.25;
            rig.legs.left.rotation.x = 0.35 * t;
            figure.rotation.x = 0.22 * t;
            shoulder.rotation.set(-0.5, 0, sign * 0.95); // arms out for balance
            elbow.rotation.x = -0.6;
          } else {
            const t = attack.elapsed / attack.duration;
            const wind = attack.windUp / attack.duration;
            if (t < wind) {
              // Cock the fist back.
              shoulder.rotation.set(-0.7 - (t / (wind || 1)) * 0.3, 0, sign * 0.45);
              elbow.rotation.x = -2.2;
            } else {
              // Snap the jab out.
              const k = Math.min(1, (t - wind) / 0.3);
              shoulder.rotation.set(-1.5, 0, sign * 0.05);
              elbow.rotation.x = -2.2 + k * 2.0;
            }
          }
        } else {
          // Guard near the face.
          shoulder.rotation.set(-1.15, 0, sign * 0.5);
          elbow.rotation.x = -2.0;
        }
        return;
      }

      // Calling the storm: the wand points at the sky.
      if (stormBoltTime > 0 && mainWeaponId === 'wand') {
        shoulder.rotation.set(-2.9, 0, sign * 0.1);
        elbow.rotation.x = -0.1;
        return;
      }

      solveSupportArm(hand, mainHand, mainStats.supportGrip || 0.2);
      return;
    }

    // Drinking: raise the potion to the mouth.
    if ((buffs.get('drinking') || 0) > 0 && weaponIds[hand] === 'potion') {
      shoulder.rotation.set(-2.1, 0, sign * 0.35);
      elbow.rotation.x = -1.9;
      return;
    }

    // Sitting on the broom: both hands hold the handle in front.
    if (broom.timeLeft > 0) {
      shoulder.rotation.set(-1.1, 0, sign * 0.25);
      elbow.rotation.x = -0.9;
      return;
    }

    // Landing: the wand arm sweeps down to shrink the broom.
    if (broom.landing > 0 && weaponIds[hand] === 'wand') {
      const k = broom.landing / GAME_CONFIG.weapons.wand.broom.landingTime;
      shoulder.rotation.set(-1.4 - k * 0.8, 0, sign * 0.3);
      elbow.rotation.x = -0.6;
      return;
    }

    // Blocking: the arm comes up behind the shield, like a person guarding.
    if ((buffs.get(`block:${hand}`) || 0) > 0) {
      shoulder.rotation.set(-1.35, 0, sign * 0.45);
      elbow.rotation.x = -0.8;
      return;
    }

    if (!attack) {
      shoulder.rotation.set(ARM.shoulderX, 0, sign * ARM.shoulderZ);
      elbow.rotation.x = ARM.elbowX;
      return;
    }

    const t = attack.elapsed / attack.duration;
    const wind = attack.windUp / attack.duration;

    // Spinning swings: the arm stays extended and the whole torso turns.
    // (The torso angle itself is driven once per frame in updateAttacks.)
    if (attack.meta && attack.meta.spin) {
      shoulder.rotation.set(-0.25, 0, sign * 1.35);
      elbow.rotation.x = -0.25;
      return;
    }

    // Overhead crush (hammer Ground Pound): raise, then smash the floor.
    if (attack.meta && attack.meta.slam) {
      if (t < wind) {
        const k = easeOutCubic(t / wind);
        shoulder.rotation.set(THREE.MathUtils.lerp(ARM.shoulderX, -2.2, k), 0, sign * 0.2);
        elbow.rotation.x = THREE.MathUtils.lerp(ARM.elbowX, -1.4, k);
      } else {
        const k = Math.min(1, (t - wind) / 0.2);
        shoulder.rotation.set(THREE.MathUtils.lerp(-2.2, 0.9, easeOutCubic(k)), 0, sign * 0.1);
        elbow.rotation.x = THREE.MathUtils.lerp(-1.4, -0.2, easeOutCubic(k));
      }
      return;
    }

    let shoulderX;
    let shoulderY;
    let shoulderZ;
    let elbowX;

    // Melee weapons sweep in a wide arc; throwable/ranged ones keep the throw.
    const slash = attack.stats && attack.stats.category === 'melee';

    if (t < wind) {
      const k = easeOutCubic(t / wind);
      shoulderX = THREE.MathUtils.lerp(ARM.shoulderX, slash ? 0.15 : 0.55, k);   // pull the arm back
      shoulderY = THREE.MathUtils.lerp(0, -sign * (slash ? 1.25 : 0.9), k);
      shoulderZ = THREE.MathUtils.lerp(sign * ARM.shoulderZ, sign * (slash ? 0.8 : 0.4), k);
      elbowX = THREE.MathUtils.lerp(ARM.elbowX, slash ? -0.7 : -1.55, k);        // coil the forearm
    } else {
      const k = Math.min(1, (t - wind) / 0.3);
      shoulderX = THREE.MathUtils.lerp(slash ? 0.15 : 0.55, slash ? -0.35 : -0.45, easeOutCubic(k));
      shoulderY = THREE.MathUtils.lerp(-sign * (slash ? 1.25 : 0.9), sign * (slash ? 0.95 : 0.8), easeOutCubic(k));
      shoulderZ = THREE.MathUtils.lerp(sign * (slash ? 0.8 : 0.4), sign * 0.05, easeOutCubic(k));
      elbowX = THREE.MathUtils.lerp(slash ? -0.7 : -1.55, slash ? -0.3 : -0.3, easeOutCubic(k)); // extend

      if (t > 0.7) {
        const back = (t - 0.7) / 0.3;
        shoulderX = THREE.MathUtils.lerp(shoulderX, ARM.shoulderX, back);
        shoulderY = THREE.MathUtils.lerp(shoulderY, 0, back);
        shoulderZ = THREE.MathUtils.lerp(shoulderZ, sign * ARM.shoulderZ, back);
        elbowX = THREE.MathUtils.lerp(elbowX, ARM.elbowX, back);
      }
    }

    shoulder.rotation.set(shoulderX, shoulderY, shoulderZ);
    elbow.rotation.x = elbowX;
  }

  // Fast straight-line dash. onEnd runs when it finishes (strike or crash).
  function startDash(direction, distance, speed, onEnd, options = {}) {
    if (ko || dash.timeLeft > 0 || slide.timeLeft > 0 || !canAct(effects)) return false;
    const length = Math.hypot(direction.x, direction.z) || 1;
    dash.x = direction.x / length;
    dash.z = direction.z / length;
    dash.speed = speed;
    dash.baseSpeed = speed;
    dash.turns = 0;
    // Steerable bashes have no real time limit: only contact ends them (a
    // long safety timeout prevents a runaway dash off an open edge).
    dash.timeLeft = options.steer ? 10 : Math.max(0.01, distance / speed);
    dash.onEnd = onEnd || null;
    // Steerable dashes (the shield bash) can change direction mid-dash.
    dash.steer = Boolean(options.steer);
    return true;
  }

  // Each turn during a bash costs speed and damage.
  function getDashTurnPenalty() {
    const bash = GAME_CONFIG.weapons.spikedShield.shieldBash;
    return Math.min(bash.maxTurnPenalty, dash.turns * bash.turnPenalty);
  }

  // End a puddle (or slide) early with the splash + hop, used when a
  // cutscene starts while the fighter is melted.
  function cancelSlide() {
    if (slide.timeLeft <= 0) return false;
    const wasPuddle = slide.puddle;
    slide.puddle = false;
    slide.timeLeft = 0;
    figure.rotation.x = 0;
    figure.position.y = 0;
    figure.scale.y = 1;
    puddleMesh.visible = false;
    if (wasPuddle) {
      splashTime = 0.35;
      splashMesh.visible = true;
      splashMesh.material.color.set(slide.color);
      splashMesh.material.opacity = 0.8;
      splashMesh.scale.setScalar(1);
      popHop.timeLeft = popHop.duration;
    }
    return true;
  }

  // ---- Broom flight --------------------------------------
  function hasBroomCombo() {
    // Only the wand + potion combo lets a fighter fly.
    const ids = [weaponIds.left, weaponIds.right];
    return ids.includes('potion') && ids.includes('wand');
  }

  function startBroomFlight() {
    const broomCfg = GAME_CONFIG.weapons.wand.broom;
    if (!broomCfg || broomCooldown > 0 || broom.timeLeft > 0 || broom.landing > 0) return false;
    if (!hasBroomCombo()) return false;
    broom.timeLeft = broomCfg.duration;
    return true;
  }

  function isFlying() {
    return broom.timeLeft > 0;
  }

  // Shoot a bolt into the sky (the storm's activation animation).
  function castStormBolt() {
    stormBoltTime = 0.45;
    stormBolt.visible = true;
  }

  // The broom's cone hex: a random shock, frost or poison.
  function fireBroomMagic(opponent, cone) {
    if (!opponent) return;
    const kind = cone.kinds[Math.floor(Math.random() * cone.kinds.length)];
    broomCone.material.color.set(kind === 'shock' ? 0xffe066 : kind === 'frost' ? 0x7fd8f0 : 0x7fd35f);

    // Inside the cone in front of the fighter?
    const dx = opponent.root.position.x - root.position.x;
    const dz = opponent.root.position.z - root.position.z;
    const distance = Math.hypot(dx, dz);
    let angle = Math.atan2(dx, dz) - root.rotation.y;
    while (angle > Math.PI) angle -= Math.PI * 2;
    while (angle < -Math.PI) angle += Math.PI * 2;
    // The hex sprays out BEHIND the broom.
    const behind = Math.abs(Math.abs(angle) - Math.PI);
    if (distance > cone.range || behind > (cone.angle * Math.PI) / 360) return;

    opponent.takeDamage(cone.damage, 'dot');
    if (kind === 'shock') opponent.applyEffect('shock', { duration: cone.effectDuration, damagePerSecond: cone.damage });
    else if (kind === 'frost') {
      opponent.applyEffect('frost', { duration: cone.effectDuration });
      opponent.applyEffect('frostbite', { duration: cone.effectDuration, damagePerSecond: cone.damage });
    } else opponent.applyEffect('poison', { stacks: 1, duration: cone.effectDuration });
  }

  // A drunk potion's option (speed, attack speed or damage).
  function potionOption(id) {
    const options = GAME_CONFIG.weapons.potion.drink.options;
    return options.find((option) => option.id === id) || null;
  }

  // Which puddle effect the held potion will throw.
  function rollPotionKind() {
    const kinds = GAME_CONFIG.weapons.potion.puddle.kinds;
    return kinds[Math.floor(Math.random() * kinds.length)];
  }

  // A speed potion also shortens every cooldown (all weapons and the slide).
  function potionCooldownScale() {
    if ((buffs.get('potion:speed') || 0) <= 0) return 1;
    const option = potionOption('speed');
    return option && option.cooldownBonus ? 1 - option.cooldownBonus : 1;
  }

  function tintPotion(hand) {
    const model = weaponModels[hand];
    const kind = potionKinds[hand];
    if (!model || !kind) return;
    const liquid = model.getObjectByName('potionLiquid');
    const color = GAME_CONFIG.weapons.potion.puddle.colors[kind];
    if (liquid && liquid.material && color) liquid.material.color.set(color);
  }

  // ---- Dodge slide (a skill every weapon shares) ------------
  // axis: movement direction captured at the dodge press (optional).
  function isPuddle() {
    // Melted into a Scythe puddle: no abilities can be used meanwhile.
    return slide.puddle && slide.timeLeft > 0;
  }
  function startDodge(opponent, axis = null) {
    // No sliding on one leg.
    if (amputations.leg) return false;
    if (ko || dodgeCooldown > 0 || slide.timeLeft > 0 || dash.timeLeft > 0 || !canAct(effects)) return false;

    const moveAxis = axis || input.getAxis(controls);
    let dx = moveAxis.x;
    let dz = moveAxis.z;
    if (dx === 0 && dz === 0) {
      // No direction held: slide away from the opponent.
      dx = root.position.x - opponent.root.position.x;
      dz = root.position.z - opponent.root.position.z;
    }
    const length = Math.hypot(dx, dz) || 1;
    slide.x = dx / length;
    slide.z = dz / length;
    // Dodging with the Scythe melts you into a puddle: longer and faster.
    const scytheHeld = weaponIds.left === 'scythe' || weaponIds.right === 'scythe';
    const puddle = scytheHeld ? GAME_CONFIG.weapons.scythe.puddle : null;
    slide.duration = puddle ? puddle.duration : DODGE.duration;
    slide.puddle = Boolean(puddle);
    slide.speedBonus = puddle ? puddle.speedBonus : 0;
    // The boss's puddle is purple, the player's is their outline color.
    slide.color = puddleColorOverride || look.weaponColor;
    slide.timeLeft = slide.duration;
    // Only the Scythe puddle has the longer cooldown; a normal slide keeps its own.
    // Battle Fury halves the slide cooldown (Bob's frenzy passive doesn't).
    const furySlide = (buffs.get('furySlide') || 0) > 0 ? 0.5 : 1;
    dodgeCooldown = (puddle ? GAME_CONFIG.weapons.scythe.puddle.playerCooldown : dodgeCooldownTime) * potionCooldownScale() * furySlide;
    return true;
  }

  // ---- Damage ----------------------------------------------
  // kind: 'direct' (weapon hit) or 'dot' (status damage).
  // hit: { attackInterval, interruptsEverything } from the weapon that landed.
  function takeDamage(amount, kind = 'direct', hit = null) {
    if (ko || amount <= 0) return;
    if ((buffs.get('invincible') || 0) > 0) return;
    // A direct hit shatters hard ice: 50% more damage, then a short stun.
    if (kind === 'direct' && isHardIced()) {
      amount *= 1.5;
      breakHardIce();
    }
    // Bonus health shields the fighter: it absorbs the damage first, and
    // damage taken by bonus health is reduced 25%.
    if (bonusHealth > 0) {
      const resistance = GAME_CONFIG.bonusHealth.damageResistance || 0;
      const resisted = amount * (1 - resistance);
      if (bonusHealth >= resisted) {
        bonusHealth -= resisted;
        return;
      }
      amount -= bonusHealth / (1 - resistance);
      bonusHealth = 0;
    }
    // Tangled by the whip: blows glance off.
    if ((buffs.get('tangleGuard') || 0) > 0) amount *= 1 - GAME_CONFIG.weapons.whip.tangle.damageReduction;
    // Flat resistance (the boss shrugs off a part of every hit).
    if (damageResistance > 0) amount *= 1 - damageResistance;
    // Battle Fury hardens you too.
    if ((buffs.get('fistFury') || 0) > 0) amount *= 1 - GAME_CONFIG.weapons.fistsAndKicks.fury.resistance;
    // The Soul Barrier shields its owner a little too.
    if ((buffs.get('soulBarrier') || 0) > 0) {
      amount *= 1 - GAME_CONFIG.weapons.scythe.hold.barrier.resistanceBuff;
    }
    health = Math.max(0, health - amount);

    if (kind === 'direct') {
      hitFlash = HIT_FLASH_TIME;
      if (effects.control.type === 'asleep') {
        effects.control = { type: null, timer: 0 };
        effects.stunProtection = GLOBAL.stunProtection;
      }
      if (hit) applyInterrupts(hit);
    }

    if (health <= 0) {
      ko = true;
      koTime = 0;
      attacks.left = null;
      attacks.right = null;
    }
  }

  function reset(spawnPoint) {
    home.set(spawnPoint.x, 0, spawnPoint.z);
    entrance.active = false;
    health = maxHealth;
    bonusHealth = 0;
    auraMesh.visible = false;
    auraBarrier = false;
    auraAnchor = null;
    auraForever = false;
    // Limbs come back between rounds.
    for (const limb of ['arm', 'leg']) clearAmputation(limb);
    for (const blood of bloodDrops) blood.mesh.removeFromParent();
    bloodDrops.length = 0;
    puddleMesh.visible = false;
    splashMesh.visible = false;
    iceBlock.visible = false;
    furyAura.visible = false;
    splashTime = 0;
    popHop.timeLeft = 0;
    auraDamage = 0;
    auraPopup = 0;
    ko = false;
    koTime = 0;
    hitFlash = 0;
    walkAmount = 0;
    speedMultiplier = 1;
    rangeMultiplier = 1;
    attackSpeedMultiplier = 1;
    resetCombo();
    damageMultiplier = 1;
    windUpMultiplier = 1;
    cooldownMultiplier = 1;
    iceMomentum.set(0, 0, 0);
    dodgeCooldown = 0;
    slide.timeLeft = 0;
    dash.timeLeft = 0;
    dash.onEnd = null;
    attacks.left = null;
    attacks.right = null;
    charge.left = null;
    charge.right = null;
    buffs.clear();
    cooldowns.clear();
    attackCooldowns.left = 0;
    attackCooldowns.right = 0;
    effects = createEffectState();
    knockback.remaining = 0;
    lastDps = { bleed: 0, poison: 0, burn: 0, freezing: 0 };
    root.position.set(spawnPoint.x, 0, spawnPoint.z);
    root.rotation.set(0, 0, 0);
    figure.position.y = 0;
    figure.rotation.set(0, 0, 0);
    figure.scale.set(1, 1, 1);
    // Clear every leftover visual state from the previous fighter.
    broom.timeLeft = 0;
    broom.landing = 0;
    broomCooldown = 0;
    broomMesh.visible = false;
    broomCone.visible = false;
    stormBoltTime = 0;
    stormBolt.visible = false;
    hardIceSnapshot = null;
    auraGrow = null;
    // No leftover status particles either.
    for (const particle of statusParticles) particle.mesh.visible = false;
    rig.hips.rotation.y = 0;
    rig.legs.left.rotation.x = 0;
    rig.legs.right.rotation.x = 0;
    rig.knees.left.rotation.x = 0;
    rig.knees.right.rotation.x = 0;
    for (const material of rig.materials) material.emissive.setRGB(0, 0, 0);
    poseHand('left', null);
    poseHand('right', null);
  }

  // ---- Per-frame update ------------------------------------
  function clampToArena(bounds) {
    // An open side (void edge) does not clamp: you can fall off it.
    if (!bounds.openX) {
      const limitX = bounds.halfWidth - GLOBAL.playerRadius;
      root.position.x = THREE.MathUtils.clamp(root.position.x, -limitX, limitX);
    }
    if (!bounds.openZ) {
      const limitZ = bounds.halfDepth - GLOBAL.playerRadius;
      root.position.z = THREE.MathUtils.clamp(root.position.z, -limitZ, limitZ);
    }
  }

  // Solid props (braziers, gate pillars): push the fighter out of their circles.
  function resolveObstacles(obstacles) {
    for (const obstacle of obstacles) {
      const dx = root.position.x - obstacle.x;
      const dz = root.position.z - obstacle.z;
      const minDistance = obstacle.radius + GLOBAL.playerRadius;
      const distance = Math.hypot(dx, dz);
      if (distance < minDistance && distance > 1e-5) {
        root.position.x = obstacle.x + (dx / distance) * minDistance;
        root.position.z = obstacle.z + (dz / distance) * minDistance;
      }
    }
  }

  function update(dt, opponent, bounds) {
    moveVelocity.set(0, 0, 0);

    // --- Status effects -------------------------------------
    const effectResult = updateEffects(effects, dt);
    lastDps = effectResult.dps;
    if (effectResult.totalDps > 0) takeDamage(effectResult.totalDps * dt, 'dot');

    // Hard ice encases the fighter while frozen.
    iceBlock.visible = effects.control.type === 'frozen';

    // Bonus health: feeding from a drained enemy and the Soul Aura.
    gainFromSoulDrain(dt, opponent);
    tickSoulAura(dt, opponent, effectResult.popups);

    dodgeCooldown = Math.max(0, dodgeCooldown - dt);

    // Blocking shows the shield held up in front of the fighter.
    const blocking = (buffs.get('block:left') || 0) > 0 || (buffs.get('block:right') || 0) > 0;
    blockShield.visible = blocking;
    if (blocking) blockShield.position.y = 1.1 + Math.sin(walkPhase * 2) * 0.02;

    if (notice.timer > 0) notice.timer = Math.max(0, notice.timer - dt);

    // Weapon state timers: hand cooldowns, charges and timed buffs.
    for (const [id, time] of cooldowns) {
      if (time <= dt) cooldowns.delete(id);
      else cooldowns.set(id, time - dt);
    }
    for (const hand of ['left', 'right']) {
      attackCooldowns[hand] = Math.max(0, attackCooldowns[hand] - dt);
      if (charge[hand]) charge[hand].time += dt;
      const ammo = ammoState[hand];
      if (ammo.refillEvery > 0 && ammo.value < ammo.max) {
        ammo.timer += dt;
        if (ammo.timer >= ammo.refillEvery) {
          ammo.timer = 0;
          ammo.value += 1;
        }
      }

      // Chain effect while the wand + potion combo is held.
      const chained = (weaponIds.left === 'potion' && weaponIds.right === 'wand')
        || (weaponIds.left === 'wand' && weaponIds.right === 'potion');
      if (chainFx[hand]) {
        chainFx[hand].visible = chained;
        if (chained) chainFx[hand].rotation.z += dt * 2;
      }

      // The hand looks empty while its weapon is flying or lying on the floor.
      // Refillable weapons (blow dart, knives...) stay in hand even at 0 ammo.
      const model = weaponModels[hand];
      if (model) {
        model.visible = (ammo.value > 0 || ammo.refillEvery > 0) && (buffs.get(`disarm:${hand}`) || 0) <= 0;
      }

      // Elemental coating: fire, frost, poison or an armed sleep dart.
      const fire = (buffs.get(`ignite:${hand}`) || 0) > 0;
      const frost = (buffs.get(`frostCoat:${hand}`) || 0) > 0;
      const poison = (buffs.get(`poisonCoat:${hand}`) || 0) > 0;
      const sleep = (buffs.get(`sleepDart:${hand}`) || 0) > 0;
      const element = fire ? 'fire' : frost ? 'frost' : poison ? 'poison' : sleep ? 'sleep' : '';
      if (model && element !== lastElement[hand]) {
        lastElement[hand] = element;
        model.traverse((child) => {
          if (child.isMesh && child.material && child.material.emissive) {
            child.material.emissive.setHex(
              fire ? 0x7a2a00 : frost ? 0x1a4a5e : poison ? 0x1d4a1a : sleep ? 0x4a1a6e : 0x000000
            );
          }
        });
      }
    }
    for (const [name, time] of buffs) {
      const next = time - dt;
      if (next <= 0) buffs.delete(name);
      else buffs.set(name, next);
    }

    // Tint: hit flash wins, otherwise the most important status colour.
    if (hitFlash > 0) {
      hitFlash = Math.max(0, hitFlash - dt);
      const strength = (hitFlash / HIT_FLASH_TIME) * 0.9;
      for (const material of rig.materials) material.emissive.setRGB(strength, strength * 0.85, strength * 0.65);
    } else {
      const tint = getEffectTint(effects);
      for (const material of rig.materials) material.emissive.setHex(tint);
    }

    if (ko) {
      // Tip over and stay down.
      koTime += dt;
      const k = easeOutCubic(Math.min(1, koTime / KO_FALL_TIME));
      figure.rotation.x = -k * (Math.PI / 2);
      return effectResult.popups;
    }

    // Marching in from the gates: no control until the entrance ends.
    if (entrance.active) {
      updateEntrance(dt, opponent);
      return effectResult.popups;
    }

    // Being down (asleep or slipped/knocked down): a real fall, a moment on
    // the floor, then a get-up over the last 0.3s.
    const downState = effects.control.type;
    if (downState === 'asleep' || downState === 'knockdown') {
      const total = effects.control.duration || 1;
      const elapsed = total - effects.control.timer;
      const fall = easeOutCubic(Math.min(1, elapsed / 0.22));
      const rise = Math.min(1, effects.control.timer / 0.3);
      const lying = Math.min(fall, rise);
      figure.rotation.x = -(Math.PI / 2) * lying;
      // A stumble as the feet slip away: the body twists while it drops.
      figure.rotation.z = Math.sin(elapsed * 16) * 0.14 * (1 - lying) * fall;
    } else {
      if (figure.rotation.x < 0 && !ko) figure.rotation.x = 0; // recovered early (e.g. hit)
      // Dizzy (self-inflicted by the Whirlwind): wobble side to side.
      figure.rotation.z = effects.control.type === 'dizzy' ? Math.sin(walkPhase * 3) * 0.12 : 0;
    }

    // --- Knockback push (stops at walls) ---------------------
    if (knockback.remaining > 0) {
      const pushed = Math.min(knockback.remaining, knockback.speed * dt);
      root.position.x += knockback.x * pushed;
      root.position.z += knockback.z * pushed;
      knockback.remaining -= pushed;

      const beforeX = root.position.x;
      const beforeZ = root.position.z;
      clampToArena(bounds);
      const hitWall = Math.abs(root.position.x - beforeX) > 1e-6 || Math.abs(root.position.z - beforeZ) > 1e-6;
      if (hitWall && (knockback.wallStun > 0 || knockback.wallKnockdown > 0)) {
        // Slamming into a wall hurts a little extra and stuns.
        if (knockback.wallDamage > 0) {
          takeDamage(knockback.wallDamage);
          knockback.wallDamage = 0;
        }
        if (knockback.wallKnockdown > 0) {
          applyControl(effects, 'knockdown', knockback.wallKnockdown);
          knockback.wallKnockdown = 0;
        }
        if (knockback.wallStun > 0) {
          applyControl(effects, 'wallstun', knockback.wallStun);
          knockback.wallStun = 0;
        }
        knockback.remaining = 0;
      }
    }

    // Lock-on: always face the opponent (the body's front is +z).
    const dx = opponent.root.position.x - root.position.x;
    const dz = opponent.root.position.z - root.position.z;
    root.rotation.y = Math.atan2(dx, dz);

    // While flying on the broom, face where you are going instead.
    if (broom.timeLeft > 0) {
      const flightAxis = input.getAxis(controls);
      if (flightAxis.x !== 0 || flightAxis.z !== 0) root.rotation.y = Math.atan2(flightAxis.x, flightAxis.z);
    }

    // --- Fast dash (the sword's ability) ---------------------
    if (dash.timeLeft > 0) {
      // Steerable dashes (the shield bash) follow the movement keys.
      if (dash.steer) {
        const steer = input.getAxis(controls);
        if (steer.x !== 0 || steer.z !== 0) {
          const length = Math.hypot(steer.x, steer.z) || 1;
          const nextX = steer.x / length;
          const nextZ = steer.z / length;
          // Every real turn slows the bash (and weakens its hit).
          const dot = nextX * dash.x + nextZ * dash.z;
          if (dot < 0.7) {
            dash.turns += 1;
            dash.speed = dash.baseSpeed * (1 - getDashTurnPenalty());
          }
          dash.x = nextX;
          dash.z = nextZ;
        }
      }
      dash.timeLeft = Math.max(0, dash.timeLeft - dt);
      const step = dash.speed * dt;
      const intendedX = root.position.x + dash.x * step;
      const intendedZ = root.position.z + dash.z * step;
      root.position.x = intendedX;
      root.position.z = intendedZ;
      clampToArena(bounds);
      root.rotation.y = Math.atan2(dash.x, dash.z);

      // Running animation: the leg cycle matches the dash speed.
      runPhase += dt * (dash.speed || 20) * 1.1;
      const stride = Math.sin(runPhase) * 0.75;
      rig.legs.left.rotation.x = stride;
      rig.legs.right.rotation.x = -stride;
      rig.knees.left.rotation.x = Math.max(0, -stride) * 1.2;
      rig.knees.right.rotation.x = Math.max(0, stride) * 1.2;
      figure.position.y = Math.abs(Math.sin(runPhase)) * 0.05;
      figure.rotation.x = 0.2;

      // A bash keeps going until it hits something: a wall or the opponent.
      if (dash.steer) {
        const hitWall = Math.abs(root.position.x - intendedX) > 1e-6 || Math.abs(root.position.z - intendedZ) > 1e-6;
        const hitOpponent = opponent && Math.hypot(
          opponent.root.position.x - root.position.x,
          opponent.root.position.z - root.position.z
        ) <= GLOBAL.playerRadius * 2 + 0.35;
        if (hitWall || hitOpponent) dash.timeLeft = 0;
      }
      if (dash.timeLeft === 0 && dash.onEnd) {
        const finish = dash.onEnd;
        dash.onEnd = null;
        // Back to the normal stance.
        figure.rotation.x = 0;
        figure.position.y = 0;
        finish();
      }
      return effectResult.popups;
    }

    // --- Dodge slide carries you at the boosted speed --------
    if (slide.timeLeft > 0) {
      // Trapped (chained, frozen, asleep, rooted...): a puddle collapses.
      if (slide.puddle && !canMove(effects)) {
        slide.puddle = false;
        slide.timeLeft = 0;
        figure.rotation.x = 0;
        figure.position.y = 0;
        figure.scale.y = 1;
        puddleMesh.visible = false;
        return effectResult.popups;
      }

      slide.timeLeft = Math.max(0, slide.timeLeft - dt);

      // A puddle can be steered: it moves in any direction, not just the
      // straight line it started in.
      if (slide.puddle) {
        const steer = input.getAxis(controls);
        if (steer.x !== 0 || steer.z !== 0) {
          const length = Math.hypot(steer.x, steer.z) || 1;
          slide.x = steer.x / length;
          slide.z = steer.z / length;
        }
      }

      const stepDistance = GLOBAL.moveSpeed * DODGE.speedMultiplier * (1 + (slide.speedBonus || 0)) * dt;
      root.position.x += slide.x * stepDistance;
      root.position.z += slide.z * stepDistance;
      clampToArena(bounds);

      // Face the direction of travel and lean into the slide.
      root.rotation.y = Math.atan2(slide.x, slide.z);
      const t = 1 - slide.timeLeft / (slide.duration || DODGE.duration);
      const lean = t < 0.75 ? easeOutCubic(t / 0.75) : 1 - (t - 0.75) / 0.25;

      figure.rotation.x = 0.45 * lean;   // lean the opposite way of the walk
      figure.position.y = -0.25 * lean;  // drop low
      // A scythe dodge flattens the fighter into a puddle.
      figure.scale.y = slide.puddle ? 0.16 : 1;
      // The puddle itself: a colored disc under the flattened body.
      puddleMesh.visible = Boolean(slide.puddle);
      if (slide.puddle) {
        puddleMesh.material.color.set(slide.color);
        puddleMesh.scale.setScalar(GLOBAL.playerRadius * 1.15);

        // Anyone caught directly under the puddle gets their soul drained.
        if (opponent) {
          const puddleCfg = GAME_CONFIG.weapons.scythe.puddle;
          const pdx = opponent.root.position.x - root.position.x;
          const pdz = opponent.root.position.z - root.position.z;
          if (Math.hypot(pdx, pdz) <= puddleCfg.soulDrainRadius) opponent.applyEffect('soulDrain');
        }
      }
      rig.legs.left.rotation.x = 0.3 * lean;   // legs tucked under
      rig.legs.right.rotation.x = 0.1 * lean;
      rig.knees.left.rotation.x = 0.6 * lean;
      rig.knees.right.rotation.x = 0.45 * lean;

      if (slide.timeLeft === 0) {
        figure.rotation.x = 0;
        figure.position.y = 0;
        figure.scale.y = 1;
        puddleMesh.visible = false;

        // Popping out: a splash, a little hop, and a damage burst around it.
        if (slide.puddle) {
          splashTime = 0.35;
          splashMesh.visible = true;
          splashMesh.material.color.set(slide.color);
          splashMesh.material.opacity = 0.8;
          splashMesh.scale.setScalar(1);
          popHop.timeLeft = popHop.duration;

          if (opponent) {
            const puddleCfg = GAME_CONFIG.weapons.scythe.puddle;
            const pdx = opponent.root.position.x - root.position.x;
            const pdz = opponent.root.position.z - root.position.z;
            if (Math.hypot(pdx, pdz) <= puddleCfg.popRange) {
              opponent.takeDamage(puddleCfg.popDamage * damageMultiplier, 'direct');
            }
          }
        }
        rig.legs.left.rotation.x = 0;
        rig.legs.right.rotation.x = 0;
        rig.knees.left.rotation.x = 0;
        rig.knees.right.rotation.x = 0;
        // Coming out of a slide leaves a short burst of speed.
        setBuff('slideBoost', DODGE.postSlideBoostTime);
      }
      return effectResult.popups;
    }

    // Battle Fury auto-dodges an incoming melee hit or a hazard.
    if ((buffs.get('furySlide') || 0) > 0 && slide.timeLeft <= 0 && dash.timeLeft <= 0 && dodgeCooldown <= 0) {
      const incoming = ['left', 'right'].some((hand) => opponent.getAttackInfo && opponent.getAttackInfo(hand));
      if (incoming) {
        startDodge(opponent);
        return effectResult.popups;
      }
      // Warned or active hazards: slide away from the nearest one.
      const dangers = hazardProvider ? hazardProvider() : [];
      let nearest = null;
      let nearestDistance = Infinity;
      for (const zone of dangers) {
        const dz = Math.hypot(root.position.x - zone.x, root.position.z - zone.z);
        if (dz > zone.radius + 0.6 || dz >= nearestDistance) continue;
        nearest = zone;
        nearestDistance = dz;
      }
      if (nearest) {
        const ax = root.position.x - nearest.x;
        const az = root.position.z - nearest.z;
        const al = Math.hypot(ax, az) || 1;
        startDodge(opponent, { x: ax / al, z: az / al });
        return effectResult.popups;
      }
    }

    // --- Movement (blocked or slowed by status effects) ------
    if (canMove(effects)) {
      const axis = input.getAxis(controls);
      let speed = GLOBAL.moveSpeed * speedMultiplier * getMoveMultiplier(effects);
      // Melee weapons make you lighter on your feet: +25% per hand.
      let meleeHands = 0;
      for (const side of ['left', 'right']) {
        const held = weaponIds[side] && GAME_CONFIG.weapons[weaponIds[side]];
        if (!held) continue;
        if (held.category === 'melee') meleeHands += held.hands === 2 ? 2 : 1;
        // Heavy 2H weapons slow the carrier (the cannon).
        if (held.moveSpeedMultiplier) speed *= held.moveSpeedMultiplier;
      }
      speed *= 1 + GAME_CONFIG.global.meleeSpeedBonus * meleeHands;
      // The short burst after a slide.
      if ((buffs.get('slideBoost') || 0) > 0) speed *= 1 + DODGE.postSlideBoost;
      // Reloading the crossbow keeps you standing still.
      if ((buffs.get('loading') || 0) > 0) speed = 0;
      // Whirlwinding slows you down a little.
      if ((buffs.get('whirlSlow') || 0) > 0) speed *= 1 - GAME_CONFIG.weapons.greatsword.ability.moveSlow;
      // Charging a whip slows you down.
      const whipCharge = GAME_CONFIG.weapons.whip.charge;
      if ((charge.left || charge.right) && whipCharge) {
        speed *= whipCharge.moveSpeedWhileCharging;
      }
      // Ice patches are slippery: you slide a little faster.
      if ((buffs.get('iceSlide') || 0) > 0) speed *= 1.3;
      // A drunk potion can make you faster.
      if ((buffs.get('potion:speed') || 0) > 0) {
        const option = potionOption('speed');
        if (option) speed *= 1 + option.speedBonus;
      }
      // Broom flight is a little faster.
      if (broom.timeLeft > 0) speed *= 1 + GAME_CONFIG.weapons.wand.broom.speedBonus;
      // Battle Fury speeds you up too.
      if ((buffs.get('fistFury') || 0) > 0) speed *= 1 + GAME_CONFIG.weapons.fistsAndKicks.fury.speedBonus;
      // A lost leg halves your speed.
      if (amputations.leg) speed *= 1 - GAME_CONFIG.weapons.greatsword.amputate.legSlow;
      // The butcher's own recoil slows them too.
      if ((buffs.get('ampSlow') || 0) > 0) speed *= 1 - GAME_CONFIG.weapons.greatsword.amputate.selfSlowAmount;

      // Ice floor: accelerate and keep sliding instead of stopping instantly.
      if ((buffs.get('iceFloor') || 0) > 0) {
        const ice = GAME_CONFIG.hazardTypes.iceFloor;
        iceMomentum.x += axis.x * ice.acceleration * dt;
        iceMomentum.z += axis.z * ice.acceleration * dt;
        const magnitude = Math.hypot(iceMomentum.x, iceMomentum.z);
        if (magnitude > speed) {
          iceMomentum.x = (iceMomentum.x / magnitude) * speed;
          iceMomentum.z = (iceMomentum.z / magnitude) * speed;
        }
        if (axis.x === 0 && axis.z === 0 && magnitude > 0) {
          const drop = Math.min(magnitude, ice.deceleration * dt);
          iceMomentum.x -= (iceMomentum.x / magnitude) * drop;
          iceMomentum.z -= (iceMomentum.z / magnitude) * drop;
        }
        root.position.x += iceMomentum.x * dt;
        root.position.z += iceMomentum.z * dt;
        moveVelocity.set(iceMomentum.x, 0, iceMomentum.z);
      } else {
        iceMomentum.set(0, 0, 0);
        root.position.x += axis.x * speed * dt;
        root.position.z += axis.z * speed * dt;
        moveVelocity.set(axis.x * speed, 0, axis.z * speed);
      }
      clampToArena(bounds);

      const moving = axis.x !== 0 || axis.z !== 0;
      walkAmount += ((moving ? 1 : 0) - walkAmount) * Math.min(1, dt * 10);
      walkPhase += dt * (moving ? WALK_BOB_SPEED : IDLE_BOB_SPEED);

      const bob = moving
        ? Math.abs(Math.sin(walkPhase)) * WALK_BOB_HEIGHT
        : Math.sin(walkPhase) * IDLE_BOB_HEIGHT;
      figure.position.y = bob;

      // Legs swing at the hips; the trailing knee bends backwards.
      const swing = Math.sin(walkPhase) * LEG_SWING * walkAmount;
      rig.legs.left.rotation.x = swing;
      rig.legs.right.rotation.x = -swing;
      rig.knees.left.rotation.x = Math.max(0, -swing) * KNEE_BEND;
      rig.knees.right.rotation.x = Math.max(0, swing) * KNEE_BEND;

      // Hopping on one leg.
      if (amputations.leg) figure.position.y = Math.abs(Math.sin(walkPhase)) * 0.18;
    }

    // The sky bolt crackles from the wand upward, flashes, fades, then vanishes.
    if (stormBoltTime > 0) {
      stormBoltTime = Math.max(0, stormBoltTime - dt);
      for (const segment of stormBolt.children) {
        // Only the main bolt column jitters; the flash and branches keep
        // their own placement.
        if (segment.userData.baseX === undefined) continue;
        segment.position.x = segment.userData.baseX + (Math.random() - 0.5) * 0.22;
      }
      const fading = stormBoltTime / 0.45;
      stormBoltMaterial.opacity = fading;
      // The strike flash blinks fast at the wand, then fades - a steady glow
      // when flashing is turned off.
      stormFlashMaterial.opacity = fading * (globalThis.REDUCE_FLASHING ? 0.7 : (Math.sin(stormBoltTime * 60) > 0 ? 1 : 0.3));
      if (stormBoltTime === 0) stormBolt.visible = false;
    }

    // Battle Fury aura: pulse around the fighter while the buff runs.
    if ((buffs.get('fistFury') || 0) > 0) {
      furyPhase += dt * 8;
      furyAura.visible = true;
      // The aura wears the fighter's outline color.
      furyAura.material.color.set(look.weaponColor);
      furyAura.scale.setScalar(0.85 + Math.abs(Math.sin(furyPhase)) * 0.12);
      furyAura.material.opacity = 0.1 + Math.abs(Math.sin(furyPhase)) * 0.1;
      furyAura.rotation.y += dt * 2;
    } else if (furyAura.visible) {
      furyAura.visible = false;
    }

    // Splash ring and pop hop animate after the puddle slide.
    if (splashTime > 0) {
      splashTime = Math.max(0, splashTime - dt);
      const t = 1 - splashTime / 0.35;
      splashMesh.scale.setScalar(1 + t * 2.5);
      splashMesh.material.opacity = (1 - t) * 0.8;
      if (splashTime === 0) splashMesh.visible = false;
    }
    if (popHop.timeLeft > 0) {
      popHop.timeLeft = Math.max(0, popHop.timeLeft - dt);
      const t = 1 - popHop.timeLeft / popHop.duration;
      figure.position.y += Math.sin(Math.PI * t) * 0.35; // hop up and back down
    }

    // High quality: one particle cloud per active status, each its own color.
    if (qualityLevel === 'high') {
      const statusColors = [];
      if (effects.burn.timer > 0) statusColors.push(0xff9d3d);
      if (effects.poison.stacks > 0 || effects.mudPoison.timer > 0) statusColors.push(0x6fd06f);
      if (effects.frost.timer > 0) statusColors.push(0x7fd8f0);
      if (effects.shock.timer > 0) statusColors.push(0xffe066);
      if (effects.soulDrain.timer > 0) statusColors.push(0xc08aff);
      if (effects.bleed.stacks > 0 || effects.whipBleed.length > 0) statusColors.push(0xff5a4d);
      for (const [index, particle] of statusParticles.entries()) {
        const color = statusColors.length ? statusColors[index % statusColors.length] : null;
        particle.mesh.visible = Boolean(color);
        if (!color) continue;
        particle.mesh.material.color.setHex(color);
        particle.angle += dt * particle.speed;
        particle.height = (particle.height + dt * 0.6) % 1;
        const radius = 0.35 + particle.height * 0.15;
        particle.mesh.position.set(Math.cos(particle.angle) * radius, 0.2 + particle.height * 1.6, Math.sin(particle.angle) * radius);
      }
    } else if (statusParticles[0].mesh.visible) {
      for (const particle of statusParticles) particle.mesh.visible = false;
    }

    // A severed limb keeps bleeding: drops stay on the floor behind them.
    if ((amputations.arm || amputations.leg) && root.parent) {
      bloodTrailTimer -= dt;
      if (bloodTrailTimer <= 0) {
        const amp = GAME_CONFIG.weapons.greatsword.amputate;
        bloodTrailTimer = amp.bloodTrailInterval;
        const drop = new THREE.Mesh(
          new THREE.CircleGeometry(0.12, 8),
          new THREE.MeshBasicMaterial({ color: 0x6a0d08, transparent: true, opacity: 0.8, depthWrite: false })
        );
        drop.rotation.x = -Math.PI / 2;
        drop.position.set(root.position.x, 0.02, root.position.z);
        root.parent.add(drop);
        const record = { mesh: drop };
        bloodDrops.push(record);
        // Permanent blood: it counts toward the corpse/debris limit instead
        // of fading away (the oldest mark is removed when over the limit).
        if (debrisSink) {
          debrisSink(() => {
            drop.removeFromParent();
            const index = bloodDrops.indexOf(record);
            if (index !== -1) bloodDrops.splice(index, 1);
          });
        }
      }
    }

    // The combo counter resets after a short pause.
    if (combo.count > 0) {
      combo.timer = Math.max(0, combo.timer - dt);
      if (combo.timer === 0) combo.count = 0;
    }

    // Broom flight: hover, then land and shrink the broom.
    const broomCfg = GAME_CONFIG.weapons.wand.broom;
    broomCooldown = Math.max(0, broomCooldown - dt);
    if (broom.timeLeft > 0) {
      broom.timeLeft = Math.max(0, broom.timeLeft - dt);
      broomMesh.visible = true;
      broomMesh.scale.setScalar(1);
      broomMesh.rotation.y += dt * 0.5;
      broomMesh.position.y = 1.28; // stays under the sitting rider
      figure.position.y = 0.5 + Math.sin(walkPhase * 4) * 0.05;

      // Sitting on the broom: legs bent forward over the handle.
      rig.legs.left.rotation.x = -1.3;
      rig.legs.right.rotation.x = -1.3;
      rig.knees.left.rotation.x = 1.4;
      rig.knees.right.rotation.x = 1.4;

      // It sprays a random hex in a cone every so often.
      broomCone.visible = true;
      broomCone.material.opacity = 0.08 + Math.abs(Math.sin(broom.timeLeft * 8)) * 0.08;
      broomConeTimer -= dt;
      if (broomConeTimer <= 0) {
        broomConeTimer = broomCfg.cone.interval;
        fireBroomMagic(opponent, broomCfg.cone);
      }

      if (broom.timeLeft === 0) {
        broomCone.visible = false;
        // Touch down: the wand shrinks the broom away.
        broom.landing = broomCfg.landingTime;
        broomCooldown = broomCfg.cooldown;
      }
    } else if (broom.landing > 0) {
      broom.landing = Math.max(0, broom.landing - dt);
      const shrink = broom.landing / broomCfg.landingTime;
      broomMesh.scale.setScalar(shrink);
      broomMesh.position.y = 1.28 * shrink + 0.42 * (1 - shrink);
      figure.position.y = 0.5 * shrink;
      if (broom.landing === 0) broomMesh.visible = false;
    }

    return effectResult.popups;
  }

  // ---- Amputation (the Greatsword's Amputate) ---------------
  // One limb type at a time: 'arm' or 'leg', with the side it was lost on.
  const amputations = { arm: null, leg: null };
  const bloodDrops = [];
  // Where permanent blood registers so it counts toward the corpse limit.
  let debrisSink = null;
  let bloodTrailTimer = 0;

  // Hide a limb on the model and apply its penalties. Returns the weapon that
  // fell with an arm (or null).
  function applyAmputation(limb, side) {
    if (amputations[limb]) return null;
    amputations[limb] = side;
    setBuff('amp:' + limb, 60); // long fallback; picking the limb up clears it

    let dropped = null;
    if (limb === 'leg') {
      rig.legs[side].visible = false;
      rig.knees[side].visible = false;
    } else {
      rig.shoulders[side].visible = false;
      rig.elbows[side].visible = false;
      rig.hands[side].visible = false;

      const held = weaponIds[side];
      const heldStats = held ? GAME_CONFIG.weapons[held] : null;
      if (heldStats && heldStats.hands === 2) {
        // A 2H weapon isn't lost: it moves to the other hand.
        const other = side === 'left' ? 'right' : 'left';
        const moved = { left: weaponIds.left, right: weaponIds.right };
        moved[side] = null;
        moved[other] = held;
        setLoadout(moved);
        buffs.delete('disarm:' + other);
        dropped = null;
      } else {
        // The weapon in that hand falls with the arm. (dropHand, not
        // disarmHand: bosses are immune to Disarm but still lose the arm.)
        dropped = held;
        dropHand(side);
        if (weaponModels[side]) weaponModels[side].visible = false;
      }
    }
    return dropped;
  }

  function clearAmputation(limb) {
    const side = amputations[limb];
    if (!side) return false;
    amputations[limb] = null;
    buffs.delete('amp:' + limb);
    if (limb === 'leg') {
      rig.legs[side].visible = true;
      rig.knees[side].visible = true;
    } else {
      rig.shoulders[side].visible = true;
      rig.elbows[side].visible = true;
      rig.hands[side].visible = true;
    }
    return true;
  }

  const hasAmputation = (limb) => Boolean(amputations[limb]);

  // ---- Regular combo counter ------------------------------
  function registerComboHit() {
    combo.count += 1;
    combo.timer = GAME_CONFIG.global.hitComboWindow;
    return combo.count;
  }

  function resetCombo() {
    combo.count = 0;
    combo.timer = 0;
  }

  // Something disturbed you (a flinch from Fists & Kicks): drop whatever
  // you were doing.
  function disturb() {
    attacks.left = null;
    attacks.right = null;
    charge.left = null;
    charge.right = null;
    poseHand('left', null);
    poseHand('right', null);
  }

  // Fast weapons cancel slow wind-ups; the Mud Stick cancels everything.
  function applyInterrupts(hit) {
    const INTERRUPT = GLOBAL.interrupt;
    const fast = hit.interruptsEverything || hit.attackInterval <= INTERRUPT.fastMaxInterval;
    if (!fast) return;

    for (const hand of ['left', 'right']) {
      const attack = attacks[hand];
      if (attack && attack.elapsed < attack.windUp) {
        const slow = hit.interruptsEverything || attack.stats.attackInterval >= INTERRUPT.slowMinInterval;
        if (slow) {
          attacks[hand] = null;
          poseHand(hand, null);
        }
      }
      // A fast hit also breaks a charge.
      if (charge[hand]) charge[hand] = null;
    }
  }

  // ---- Weapon states: buffs, cooldowns, charging, disarm -----
  function setBuff(name, duration) {
    buffs.set(name, Math.max(buffs.get(name) || 0, duration));
  }

  function getBuff(name) {
    return buffs.get(name) || 0;
  }

  function clearBuff(name) {
    buffs.delete(name);
  }

  // Abilities can cancel your own wind-up.
  function cancelAttack(hand) {
    if (!attacks[hand]) return false;
    attacks[hand] = null;
    poseHand(hand, null);
    return true;
  }

  function clearCooldown(hand, key = 'default') {
    cooldowns.delete(`${hand}:${key}`);
  }

  function tryCooldown(hand, seconds, key = 'default') {
    const id = `${hand}:${key}`;
    if ((cooldowns.get(id) || 0) > 0) return false;
    // Boss phases and a speed potion can shorten cooldowns.
    cooldowns.set(id, seconds * cooldownMultiplier * potionCooldownScale());
    return true;
  }

  function setCooldown(hand, seconds, key = 'default') {
    const id = `${hand}:${key}`;
    cooldowns.set(id, Math.max(cooldowns.get(id) || 0, seconds * cooldownMultiplier * potionCooldownScale()));
  }

  function tryAttackCooldown(hand, seconds) {
    if (attackCooldowns[hand] > 0) return false;
    attackCooldowns[hand] = seconds;
    return true;
  }

  function disarmHand(hand, duration) {
    // The boss can't be disarmed by a Disarm attack.
    if (immuneStates.has('disarm')) return;
    setBuff(`disarm:${hand}`, duration);
  }

  // A weapon physically leaving the hand (thrown, knocked loose, dropped)
  // always empties it - even for a boss immune to Disarm attacks. Otherwise
  // the fighter keeps the weapon in hand AND drops a copy.
  function dropHand(hand, duration = 999) {
    setBuff(`disarm:${hand}`, duration);
  }

  function startCharge(hand, weaponId) {
    if (ko || charge[hand] || attacks[hand] || slide.timeLeft > 0 || dash.timeLeft > 0 || !canAct(effects)) return false;
    if ((buffs.get(`disarm:${hand}`) || 0) > 0) return false;
    const stats = GAME_CONFIG.weapons[weaponId];
    if (!stats || !stats.charge) return false;
    // The hold gesture fires at holdForAbility (0.5 s): count that time too so
    // a total hold of 0.5-2.5 s maps exactly to the charge's min-max.
    charge[hand] = { weaponId, stats, time: GAME_CONFIG.controls.holdForAbility };
    return true;
  }

  function getCharge(hand) {
    return charge[hand];
  }

  // Ends a charge; returns { cancelled, time, damage, bleedTotal }.
  function releaseCharge(hand) {
    const active = charge[hand];
    if (!active) return null;
    charge[hand] = null;

    const { minTime, maxTime } = active.stats.charge;
    if (active.time < minTime) return { cancelled: true, time: active.time };

    const time = Math.min(active.time, maxTime);
    const ratio = (time - minTime) / (maxTime - minTime);
    const damage = active.stats.damage.min + (active.stats.damage.max - active.stats.damage.min) * ratio;
    const bleedTotal = active.stats.onHit.bleedTotal.min + (active.stats.onHit.bleedTotal.max - active.stats.onHit.bleedTotal.min) * ratio;

    // The crack is instant: no wind-up, short recovery.
    startAttack(hand, active.weaponId, {
      stats: { ...active.stats, damage, attackInterval: active.stats.recovery },
      windUp: 0,
      duration: active.stats.recovery,
      meta: { whipBleed: bleedTotal },
    });

    return { cancelled: false, time, damage, bleedTotal };
  }

  // Shield block: absorbs frontal hits. Returns true when a hit is blocked.
  function tryBlock(attacker) {
    const hand = buffs.get('block:left') ? 'left' : buffs.get('block:right') ? 'right' : null;
    if (!hand) return false;

    const dx = attacker.root.position.x - root.position.x;
    const dz = attacker.root.position.z - root.position.z;
    let angle = Math.atan2(dx, dz) - root.rotation.y;
    while (angle > Math.PI) angle -= Math.PI * 2;
    while (angle < -Math.PI) angle += Math.PI * 2;
    const halfArc = (GAME_CONFIG.weapons.spikedShield.block.frontArc * Math.PI) / 360;
    if (Math.abs(angle) > halfArc) return false;

    clearBuff(`block:${hand}`);
    setCooldown(hand, GAME_CONFIG.weapons.spikedShield.block.cooldown, 'block');
    return true;
  }

  // Sword parry: negates a frontal hit and counters. Returns true on success.
  function tryParry(attacker) {
    const hand = buffs.get('parry:left') ? 'left' : buffs.get('parry:right') ? 'right' : null;
    if (!hand) return false;

    const dx = attacker.root.position.x - root.position.x;
    const dz = attacker.root.position.z - root.position.z;
    let angle = Math.atan2(dx, dz) - root.rotation.y;
    while (angle > Math.PI) angle -= Math.PI * 2;
    while (angle < -Math.PI) angle += Math.PI * 2;
    if (Math.abs(angle) > Math.PI / 2) return false; // only from the front

    clearBuff(`parry:${hand}`);
    setCooldown(hand, GAME_CONFIG.weapons.swords.ability.cooldownSuccess);
    return true;
  }

  // Dash toward the opponent, stopping just short of them.
  function dashTowards(opponent, distance) {
    const dx = opponent.root.position.x - root.position.x;
    const dz = opponent.root.position.z - root.position.z;
    const length = Math.hypot(dx, dz) || 1;
    const stop = GLOBAL.playerRadius * 2 + 0.05;
    const travel = Math.min(distance, Math.max(0, length - stop));
    root.position.x += (dx / length) * travel;
    root.position.z += (dz / length) * travel;
    return travel;
  }

  // Teleport behind the opponent, facing them.
  function teleportBehind(opponent) {
    const dx = opponent.root.position.x - root.position.x;
    const dz = opponent.root.position.z - root.position.z;
    const length = Math.hypot(dx, dz) || 1;
    root.position.x = opponent.root.position.x + (dx / length) * 1;
    root.position.z = opponent.root.position.z + (dz / length) * 1;
  }

  // ---- Entrance from the gates -------------------------------
  function beginEntrance(from, duration = 1.35) {
    entrance.active = true;
    entrance.from.copy(from);
    entrance.duration = duration;
    entrance.timer = duration;
    root.position.copy(from);
    root.position.y = 0;
    attacks.left = null;
    attacks.right = null;
    charge.left = null;
    charge.right = null;
    walkPhase = 0;
  }

  function updateEntrance(dt, opponent) {
    entrance.timer = Math.max(0, entrance.timer - dt);
    const t = 1 - entrance.timer / entrance.duration;
    root.position.lerpVectors(entrance.from, home, easeOutCubic(t));
    root.position.y = 0;

    // March: legs and bob keep moving while walking in.
    walkAmount = 1;
    walkPhase += dt * WALK_BOB_SPEED;
    const swing = Math.sin(walkPhase) * LEG_SWING;
    rig.legs.left.rotation.x = swing;
    rig.legs.right.rotation.x = -swing;
    rig.knees.left.rotation.x = Math.max(0, -swing) * KNEE_BEND;
    rig.knees.right.rotation.x = Math.max(0, swing) * KNEE_BEND;
    figure.position.y = Math.abs(Math.sin(walkPhase)) * WALK_BOB_HEIGHT;

    const dx = opponent.root.position.x - root.position.x;
    const dz = opponent.root.position.z - root.position.z;
    root.rotation.y = Math.atan2(dx, dz);

    if (entrance.timer <= 0) {
      entrance.active = false;
      root.position.copy(home);
      walkAmount = 0;
      figure.position.y = 0;
      rig.legs.left.rotation.x = 0;
      rig.legs.right.rotation.x = 0;
      rig.knees.left.rotation.x = 0;
      rig.knees.right.rotation.x = 0;
    }
  }

  // ---- Status effect entry points (weapons, zones, combos) --
  function applyEffectToPlayer(type, data) {
    // A NEW status effect shatters hard ice - 50% stronger and longer
    // (the ones they already had before freezing don't).
    // Some attacks (thunderbolts, darts, snowballs) always shatter it (data.breakIce).
    if (isHardIced() && (data && data.breakIce || hardIceSnapshot && !hardIceSnapshot.has(type))) {
      if (data && typeof data.damagePerSecond === 'number') {
        data = { ...data, damagePerSecond: data.damagePerSecond * 1.5, duration: (data.duration || 0) * 1.5 };
      }
      breakHardIce();
    }
    const applied = applyEffect(effects, type, data);
    // Resistant fighters shrug part of an effect off: its timer is shorter.
    const resistance = statusResistance[type];
    if (applied && resistance) {
      const state = effects[type];
      if (state && typeof state.timer === 'number') state.timer *= 1 - resistance;
    }
    return applied;
  }

  // Which statuses this fighter resists, and by how much.
  function setStatusResistance(map) {
    statusResistance = map || {};
  }

  // Hard states that interrupt an active attack (Whirlwind and the like).
  // Scheduled abilities such as the lightning storm keep running.
  const ATTACK_STOPPING_STATES = new Set(['stunned', 'frozen', 'asleep', 'tangled', 'knockdown', 'wallstun']);

  function applyControlToPlayer(type, duration, force = false) {
    // Immune fighters ignore some states entirely (the boss vs Sleep).
    if (type === 'asleep' && immuneStates.has('sleep')) return false;
    let applied;
    // A forced state ignores stun protection (the whip's tangle).
    if (force) {
      effects.control = { type, timer: duration, duration };
      applied = true;
    } else {
      applied = applyControl(effects, type, duration * controlDurationMultiplier);
    }
    // A stun cancels an ongoing attack (but not scheduled storms).
    if (applied && ATTACK_STOPPING_STATES.has(type)) disturb();
    return applied;
  }

  // Boss resistances (spec 12c): applied when the fighter is set up.
  function applyResistances(resistances = {}) {
    controlDurationMultiplier = resistances.hardControlDuration || 1;
    knockbackMultiplier = resistances.knockbackMultiplier || 1;
    immuneStates.clear();
    for (const type of resistances.immuneTo || []) immuneStates.add(type);
    effects.stunProtectionTime = resistances.stunProtection || GLOBAL.stunProtection;
  }

  // ---- Hard ice (the Wand's freeze) --------------------------
  // While encased, a NEW direct hit or a NEW status effect shatters it: that
  // hit does 50% more and the victim is stunned 0.5 s. Effects they already
  // had before freezing don't break it.
  let hardIceSnapshot = null;

  function applyHardIce(duration) {
    const snapshot = new Set();
    for (const [type, entry] of Object.entries(effects)) {
      if (entry && typeof entry === 'object' && 'timer' in entry && entry.timer > 0) snapshot.add(type);
    }
    if (effects.control.type) snapshot.add(effects.control.type);
    hardIceSnapshot = snapshot;
    setBuff('hardIce', duration);
  }

  function isHardIced() {
    return (buffs.get('hardIce') || 0) > 0;
  }

  // The fighter breaks the ice off himself: no damage, no stun.
  function meltHardIce() {
    if (!isHardIced()) return false;
    buffs.delete('hardIce');
    hardIceSnapshot = null;
    if (effects.control.type === 'frozen') effects.control = { type: null, timer: 0 };
    return true;
  }

  function breakHardIce() {
    if (!isHardIced()) return;
    buffs.delete('hardIce');
    hardIceSnapshot = null;
    if (effects.control.type === 'frozen') effects.control = { type: null, timer: 0 };
    applyControl(effects, 'stunned', 0.5);
  }

  // ---- Bonus health (the Scythe's resource) -----------------
  function setMaxHealth(value) {
    maxHealth = value;
    health = Math.min(health, maxHealth);
  }

  function setDamageResistance(value) {
    damageResistance = value;
  }

  function setAttackSpeedMultiplier(value) {
    attackSpeedMultiplier = value || 1;
  }

  // Dodge tuning (the boss and the player differ in a boss fight).
  function setDodgeCooldownTime(value) {
    dodgeCooldownTime = value;
  }

  function setPuddleColor(value) {
    puddleColorOverride = value;
  }

  function addBonusHealth(amount) {
    bonusHealth = THREE.MathUtils.clamp(bonusHealth + amount, 0, GAME_CONFIG.bonusHealth.max);
  }

  function spendBonusHealth(amount) {
    if (bonusHealth < amount) return false;
    bonusHealth -= amount;
    return true;
  }

  // A nearby soul-drained enemy feeds the user bonus health...
  function gainFromSoulDrain(dt, opponent) {
    if (!opponent || !opponent.getEffects) return;
    if (opponent.getEffects().soulDrain.timer <= 0) return;
    const bonus = GAME_CONFIG.bonusHealth;
    const distance = Math.hypot(opponent.root.position.x - root.position.x, opponent.root.position.z - root.position.z);
    if (distance <= bonus.nearDrainedRadius) addBonusHealth(bonus.gainPerSecondNearDrained * dt);
  }

  // ...and the Soul Aura drains anyone standing inside it. It burns bonus
  // health while it runs and stops when the pool is empty.
  let auraDamage = 0;
  let auraPopup = 0;
  let auraRadius = 0;

  let auraBarrier = false;
  // A growing bubble: it starts tiny (invisible) and swells to full size.
  let auraGrow = null;
  // The bubble stays where it was cast; it never follows the user.
  let auraAnchor = null;
  // A boss bubble can last forever (no bonus-health burn).
  let auraForever = false;

  // Start the Soul Aura. Its bubble is at its minimum at first, and every
  // 0.1 bonus health adds 2.5% to its range - 5% once the barrier is up.
  // The barrier itself is decided here: with 3+ bonus health it traps both
  // fighters and speeds the owner up for the whole aura.
  function startSoulAura(options = {}) {
    const hold = GAME_CONFIG.weapons.scythe.hold;
    // Optional: start as a tiny sphere and grow to the domain size.
    auraGrow = options.grow ? { remaining: options.grow, duration: options.grow } : null;
    auraForever = Boolean(options.forever);
    const duration = GAME_CONFIG.bonusHealth.auraDuration;
    const activated = bonusHealth;

    auraBarrier = Boolean(hold.barrier) && activated >= hold.barrier.minBonusHealth;
    const growth = auraBarrier ? hold.barrier.sizePerBonusHealth : hold.sizePerBonusHealth;
    auraRadius = hold.radius * (1 + growth * activated);
    // The bubble can be anchored elsewhere (the Scythe's impact spot).
    auraAnchor = options.anchor
      ? { x: options.anchor.x, z: options.anchor.z }
      : { x: root.position.x, z: root.position.z };

    // The bonus health converts into a timer: 3 gives 10 s, more keeps
    // increasing at the same rate, and it never goes under 5 s.
    const ratio = activated / duration.fullAt;
    buffs.set('soulAura', auraForever ? Infinity : duration.min + ratio * (duration.max - duration.min));
    if (!auraForever) bonusHealth = 0;
  }

  // Grow the bubble while the world is paused (a cutscene). The normal
  // per-frame aura tick does this too, but it doesn't run then.
  function tickAuraVisual(dt) {
    if ((buffs.get('soulAura') || 0) <= 0) {
      if (auraMesh.visible) auraMesh.visible = false;
      return;
    }
    if (!auraGrow) return;
    const hold = GAME_CONFIG.weapons.scythe.hold;
    const radius = auraRadius || hold.radius;
    const fraction = Math.max(0.02, 1 - auraGrow.remaining / auraGrow.duration);
    auraGrow.remaining = Math.max(0, auraGrow.remaining - dt);
    const center = auraAnchor || { x: root.position.x, z: root.position.z };
    auraMesh.visible = true;
    auraMesh.scale.setScalar(radius * fraction);
    auraMesh.material.opacity = 0.14 + 0.4 * (1 - fraction);
    if (auraMesh.parent && auraMesh.parent !== root) auraMesh.position.set(center.x, 0.9, center.z);
  }

  // The bubble's shape, for projectiles that bounce off it like a wall.
  function getBarrier() {
    if ((buffs.get('soulAura') || 0) <= 0) return null;
    const center = auraAnchor || { x: root.position.x, z: root.position.z };
    return { x: center.x, z: center.z, radius: auraRadius || GAME_CONFIG.weapons.scythe.hold.radius };
  }

  function tickSoulAura(dt, opponent, popups) {
    if ((buffs.get('soulAura') || 0) <= 0 || !opponent) {
      if (auraMesh.visible) auraMesh.visible = false;
      return;
    }

    const hold = GAME_CONFIG.weapons.scythe.hold;
    const radius = auraRadius || hold.radius;
    auraPhase += dt * 6;

    // A barrier traps both fighters inside it.
    const barrier = auraBarrier;
    if (barrier) buffs.set('soulBarrier', 0.2);
    else buffs.delete('soulBarrier');

    // 3+ bonus health: the barrier stays where it was cast. Below that the
    // bubble follows its user.
    const center = auraBarrier && auraAnchor ? auraAnchor : { x: root.position.x, z: root.position.z };

    // Keep the mesh in WORLD space, not inside the fighter's local space, so
    // neither movement nor the boss's 1.75x scale can drag it along.
    if (root.parent && auraMesh.parent !== root.parent) root.parent.add(auraMesh);
    // The bubble can grow from nothing to the domain size.
    const shownRadius = auraGrow
      ? radius * Math.max(0.02, 1 - auraGrow.remaining / auraGrow.duration)
      : radius;
    if (auraGrow) auraGrow.remaining = Math.max(0, auraGrow.remaining - dt);
    auraMesh.visible = true;
    auraMesh.scale.setScalar(shownRadius);
    if (auraMesh.parent === root) auraMesh.position.set(0, 0.9, 0); // no scene (tests)
    else auraMesh.position.set(center.x, 0.9, center.z);
    auraMesh.rotation.y += dt * 1.5;
    // While it swells from nothing it glows brightly, then settles down.
    const growFraction = auraGrow ? Math.max(0.02, 1 - auraGrow.remaining / auraGrow.duration) : 1;
    auraMesh.material.opacity = auraGrow
      ? 0.14 + 0.4 * (1 - growFraction)
      : (barrier ? 0.14 : 0.08) + Math.abs(Math.sin(auraPhase)) * 0.06;

    if (barrier) {
      // Nobody can walk out of the barrier.
      const keepInside = (position) => {
        const bx = position.x - center.x;
        const bz = position.z - center.z;
        const length = Math.hypot(bx, bz);
        const limit = radius - GLOBAL.playerRadius;
        if (length <= limit || length === 0) return;
        position.x = center.x + (bx / length) * limit;
        position.z = center.z + (bz / length) * limit;
      };
      keepInside(opponent.root.position);
      keepInside(root.position);
    }

    const distance = Math.hypot(opponent.root.position.x - center.x, opponent.root.position.z - center.z);
    if (distance > radius) return;

    // The barrier's damage is reduced, but its owner moves faster.
    const reduction = barrier ? 1 - hold.barrier.damageReduction : 1;
    const dealt = hold.damagePerSecond * damageMultiplier * reduction * dt;
    opponent.takeDamage(dealt, 'dot');
    // Show the drain as floating numbers, like every other damage-over-time.
    auraDamage += dealt;
    auraPopup += dt;
    if (auraPopup >= 0.5) {
      // The number belongs to the opponent being drained, not the aura's owner.
      if (popups) popups.push({ type: 'soulDrain', amount: auraDamage, target: opponent });
      auraDamage = 0;
      auraPopup = 0;
    }
  }

  // End a hard control state early (the Shatter combo breaks a freeze).
  function clearControl() {
    effects.control = { type: null, timer: 0 };
  }

  // True while a knockback is still carrying the fighter (Skeet Shot).
  function isKnockedBack() {
    return knockback.remaining > 0;
  }

  // Push away from a source position, stopping at the walls.
  // options.wallStun stuns the target if the push ends against a wall.
  function applyKnockback(fromPosition, distance, options = {}) {
    // Bosses barely move when hit.
    distance *= knockbackMultiplier;
    // Battle Fury pushes a little harder.
    if ((buffs.get('fistFury') || 0) > 0) distance *= 1 + GAME_CONFIG.weapons.fistsAndKicks.fury.knockbackBonus;
    if (!(distance > 0)) return;
    const dx = root.position.x - fromPosition.x;
    const dz = root.position.z - fromPosition.z;
    const length = Math.hypot(dx, dz);
    knockback.x = length > 1e-6 ? dx / length : 0;
    knockback.z = length > 1e-6 ? dz / length : 1;
    knockback.remaining = distance;
    knockback.speed = distance / EFFECTS.knockback.duration;
    knockback.wallStun = options.wallStun || 0;
    knockback.wallDamage = options.wallDamage || 0;
    knockback.wallKnockdown = options.wallKnockdown || 0;
  }

  // Push two overlapping capsules apart evenly.
  function resolveCollision(other) {
    let dx = other.root.position.x - root.position.x;
    let dz = other.root.position.z - root.position.z;
    const minDistance = GLOBAL.playerRadius * 2;
    let distance = Math.hypot(dx, dz);

    if (distance >= minDistance) return;

    if (distance < 1e-6) {
      dx = 1;
      dz = 0;
      distance = 1;
    }

    const push = (minDistance - distance) / 2;
    const nx = dx / distance;
    const nz = dz / distance;
    root.position.x -= nx * push;
    root.position.z -= nz * push;
    other.root.position.x += nx * push;
    other.root.position.z += nz * push;
  }

  // Chest position in world space (damage numbers, projectiles later).
  function chestPosition() {
    return new THREE.Vector3(root.position.x, GLOBAL.chestHeight, root.position.z);
  }

  // Show the right weapon model in each hand, and reset its ammo.
  function setLoadout(loadout) {
    for (const side of ['left', 'right']) {
      const weaponId = loadout ? loadout[side] : null;
      const pivot = weaponPivots[side];
      pivot.visible = Boolean(weaponId);

      // Swap in the matching model (a handful of primitive meshes).
      if (weaponModels[side]) pivot.remove(weaponModels[side]);
      weaponModels[side] = weaponId ? buildWeaponModel(weaponId, color.getHex()) : null;
      if (weaponModels[side]) {
        // A bit bigger in hand; multiplying keeps any per-model stretch.
        weaponModels[side].scale.multiplyScalar(1.25);
        pivot.add(weaponModels[side]);
      }

      const stats = weaponId ? GAME_CONFIG.weapons[weaponId] : null;
      // The spear is a plain Spear until Frost Coat makes it an Ice Spear.
      weaponNames[side] = stats ? (weaponId === 'iceSpear' ? 'Spear' : stats.name) : 'Fists';
      weaponIds[side] = weaponId;
      // The potion's liquid shows the effect it will throw.
      if (weaponId === 'potion') {
        if (!potionKinds[side]) potionKinds[side] = rollPotionKind();
        tintPotion(side);
      } else {
        potionKinds[side] = null;
      }
      const ammo = stats && stats.ammo ? stats.ammo : null;
      ammoState[side] = {
        value: ammo ? ammo.max : Infinity,
        max: ammo ? ammo.max : Infinity,
        refillEvery: ammo && ammo.refillEvery ? ammo.refillEvery : 0,
        timer: 0,
      };
    }
  }

  function getAmmoState(hand) {
    return ammoState[hand];
  }

  // The inner body offset (crouch, hop, flight height).
  function setBodyOffset(y) {
    figure.position.y = y;
  }

  // A hand's position in the world (chain anchors).
  function getHandWorldPosition(hand) {
    const position = new THREE.Vector3();
    rig.hands[hand].getWorldPosition(position);
    return position;
  }

  // Re-evaluate which hand models are visible (after a disarm is cleared).
  function refreshHands() {
    for (const hand of ['left', 'right']) {
      const model = weaponModels[hand];
      if (!model) continue;
      const ammo = ammoState[hand];
      model.visible = (ammo.value > 0 || ammo.refillEvery > 0) && (buffs.get(`disarm:${hand}`) || 0) <= 0;
    }
  }

  // Swap the cosmetic character model without touching gameplay state.
  // `nextLook` is a resolved look (hex colors); menus/debug resolve ids first.
  function setLook(nextLook) {
    look = { ...look, ...nextLook };
    // Build the new model FIRST: if it ever fails the fighter stays visible.
    const nextRig = buildCharacter(look);
    for (const side of ['left', 'right']) rig.hands[side].remove(weaponPivots[side]);
    figure.remove(rig.group);
    rig = nextRig;
    figure.add(rig.group);
    for (const side of ['left', 'right']) rig.hands[side].add(weaponPivots[side]);
    color.set(look.topColor);
    // The ring under the fighter uses the same outline color.
    ring.material.color.set(look.weaponColor);
  }

  // Brief feedback message, read by the HUD.
  function setNotice(text) {
    notice.text = text;
    notice.timer = 1.2;
  }

  function getNotice() {
    return notice.timer > 0 ? notice.text : '';
  }

  function useAmmo(hand) {
    const ammo = ammoState[hand];
    if (ammo.value !== Infinity) ammo.value = Math.max(0, ammo.value - 1);
    return ammo.value;
  }

  function addAmmo(hand, amount = 1) {
    const ammo = ammoState[hand];
    if (ammo.value !== Infinity) ammo.value = Math.min(ammo.max, ammo.value + amount);
    return ammo.value;
  }

  return {
    index,
    controls,
    root,
    body: figure,
    update,
    updateAttacks,
    startAttack,
    startDodge,
    startDash,
    beginEntrance,
    isEntering: () => entrance.active,
    takeDamage,
    reset,
    resolveCollision,
    clampToArena,
    resolveObstacles,
    chestPosition,
    setLoadout,
    setLook,
    getLook: () => ({ ...look }),
    getRig: () => rig,
    registerComboHit,
    resetCombo,
    getComboCount: () => combo.count,
    applyAmputation,
    clearAmputation,
    hasAmputation,
    setQualityLevel: (level) => { qualityLevel = level; },
    setHazardProvider: (fn) => { hazardProvider = fn; },
    setDebrisSink: (fn) => { debrisSink = fn; },
    get rangeMultiplier() { return rangeMultiplier; },
    set rangeMultiplier(value) { rangeMultiplier = value; },
    getWeaponModel: (hand) => weaponModels[hand],
    getWeaponPivot: (hand) => weaponPivots[hand],
    getWeaponName: (hand) => weaponNames[hand],
    getHandWeaponId: (hand) => weaponIds[hand],
    getPotionKind: (hand) => potionKinds[hand],
    setPotionKind: (hand, kind) => {
      potionKinds[hand] = kind;
      tintPotion(hand);
    },
    getColor: () => color.getHex(),
    // The customizable identity color used for outlines (matches pickups).
    getOutlineColor: () => look.weaponColor,
    getAmmoState,
    useAmmo,
    addAmmo,
    setNotice,
    getNotice,
    getCooldown: (hand) => {
      // The HUD chip shows the longest running cooldown for that hand.
      let longest = 0;
      for (const [id, time] of cooldowns) {
        if (id.startsWith(`${hand}:`)) longest = Math.max(longest, time);
      }
      return longest;
    },
    // One specific ability's cooldown (e.g. the shield bash).
    getCooldownFor: (hand, key) => cooldowns.get(`${hand}:${key}`) || 0,
    getAttackCooldown: (hand) => attackCooldowns[hand],
    getAttackInfo: (hand) => {
      const attack = attacks[hand];
      if (!attack) return null;
      return {
        weaponId: attack.weaponId,
        elapsed: attack.elapsed,
        windUp: attack.windUp,
        duration: attack.duration,
        phase: attack.elapsed < attack.windUp ? 'windup' : 'swing',
      };
    },
    applyEffect: applyEffectToPlayer,
    applyControl: applyControlToPlayer,
    clearControl,
    isKnockedBack,
    setMaxHealth,
    setDamageResistance,
    setAttackSpeedMultiplier,
    applyHardIce,
    isHardIced,
    meltHardIce,
    setDodgeCooldownTime,
    setPuddleColor,
    applyResistances,
    setStatusResistance,
    addBonusHealth,
    spendBonusHealth,
    startSoulAura,
    tickAuraVisual,
    getBarrier,
    getBonusHealth: () => bonusHealth,
    applyKnockback,
    startCharge,
    releaseCharge,
    getCharge,
    setBuff,
    getBuff,
    clearBuff,
    tryCooldown,
    setCooldown,
    cancelAttack,
    clearCooldown,
    tryAttackCooldown,
    disarmHand,
    dropHand,
    refreshHands,
    setBodyOffset,
    getHandWorldPosition,
    disturb,
    tryBlock,
    tryParry,
    dashTowards,
    teleportBehind,
    getEffects: () => effects,
    getMoveMultiplier: () => getMoveMultiplier(effects),
    getStatusList: () => {
      const list = getStatusList(effects);
      // One chip per drunk potion effect, with its remaining time.
      for (const [name, time] of buffs) {
        if (!name.startsWith('potion:') || time <= 0) continue;
        list.push({ type: name, stacks: 1, time });
      }
      return list;
    },
    getDotDps: () => ({ ...lastDps }),
    isKo: () => ko,
    isAttacking: () => Boolean(attacks.left || attacks.right),
    getAttackingHands: () => ['left', 'right'].filter((hand) => attacks[hand]),
    isInvulnerable: () => slide.timeLeft > 0 || (buffs.get('invincible') || 0) > 0,
    isPuddle,
    getDodgeCooldown: () => dodgeCooldown,
    startBroomFlight,
    isFlying,
    cancelSlide,
    castStormBolt,
    getBroomCooldown: () => broomCooldown,
    getDashTurnPenalty,
    getVelocity: () => moveVelocity,
    // Boss-phase modifiers (1 outside a boss fight). The Soul Barrier adds
    // its own small damage bonus on top.
    get damageMultiplier() {
      const barrierBuff = (buffs.get('soulBarrier') || 0) > 0
        ? 1 + GAME_CONFIG.weapons.scythe.hold.barrier.damageBuff
        : 1;
      // A drunk potion can raise damage too.
      const drank = (buffs.get('potion:damage') || 0) > 0 ? potionOption('damage') : null;
      const potionBuff = drank ? 1 + drank.damageBonus : 1;
      // Battle Fury raises it as well.
      const furyBuff = (buffs.get('fistFury') || 0) > 0 ? 1 + GAME_CONFIG.weapons.fistsAndKicks.fury.damageBonus : 1;
      // A lost arm costs half your damage.
      const armPenalty = amputations.arm ? 1 - GAME_CONFIG.weapons.greatsword.amputate.armDamagePenalty : 1;
      return damageMultiplier * barrierBuff * potionBuff * furyBuff * armPenalty;
    },
    set damageMultiplier(value) { damageMultiplier = value; },
    get windUpMultiplier() { return windUpMultiplier; },
    set windUpMultiplier(value) { windUpMultiplier = value; },
    get cooldownMultiplier() { return cooldownMultiplier; },
    set cooldownMultiplier(value) { cooldownMultiplier = value; },
    get health() {
      return health;
    },
    get maxHealth() {
      return maxHealth;
    },
    get speedMultiplier() {
      return speedMultiplier;
    },
    set speedMultiplier(value) {
      speedMultiplier = value;
    },
  };
}
