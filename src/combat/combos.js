// Combo system (spec section 10): holding both weapons of a pair unlocks a
// bonus. Each combo can trigger once every GLOBAL.comboCooldown seconds, and
// a glowing icon above the fighter shows the opponent when one is ready.
//
// Every combo in GAME_CONFIG.combos is handled here by name:
//   Knight      swords + spikedShield  Block arms the next sword hit
//   Ninja       daggers + shurikens    Dagger hit on a rooted enemy
//   Assassin    daggers + throwingKnives  Shadow Step refills one knife
//   Brick Bake  mudStick + torch      Burning a muddy enemy slows them
//   Skeet Shot  flail + throwingKnives Knife hit on an enemy flying from knockback

import * as THREE from 'three';

const COMBOS = GAME_CONFIG.combos;
const GLOBAL = GAME_CONFIG.global;

// The combo whose pair is fully held, or null. Only 1H pairs form combos, so
// at most one can be active (each one needs both hands).
function activeCombo(player) {
  const held = new Set();
  for (const hand of ['left', 'right']) {
    const id = player.getHandWeaponId(hand);
    if (id) held.add(id);
  }
  if (held.size === 0) return null;
  return COMBOS.find((combo) => combo.weapons.every((weapon) => held.has(weapon))) || null;
}

export function createComboSystem({ popup } = {}) {
  const states = new Map(); // player -> { cooldowns, glow, phase }

  function getState(player) {
    let state = states.get(player);
    if (state) return state;

    // Ready glow: a small pulsing gem above the head.
    const material = new THREE.MeshBasicMaterial({ color: 0xffd75a, transparent: true, opacity: 0.95 });
    const glow = new THREE.Mesh(new THREE.OctahedronGeometry(0.14, 0), material);
    glow.position.y = GLOBAL.playerHeight + 0.45;
    glow.visible = false;
    player.root.add(glow);

    state = { cooldowns: new Map(), glow, phase: 0 };
    states.set(player, state);
    return state;
  }

  function isReady(player, combo) {
    return !(getState(player).cooldowns.get(combo.name) > 0);
  }

  // Fire a combo: start its cooldown and announce it.
  function trigger(player, combo) {
    getState(player).cooldowns.set(combo.name, GLOBAL.comboCooldown);
    if (popup) popup(`COMBO: ${combo.name}`, player.chestPosition());
  }

  // ---- Per-frame: cooldowns, ready glow, and Brick Bake ---------------
  function update(dt, players) {
    for (const state of states.values()) {
      for (const [name, time] of state.cooldowns) {
        const next = time - dt;
        if (next <= 0) state.cooldowns.delete(name);
        else state.cooldowns.set(name, next);
      }
    }

    for (const player of players) {
      const state = getState(player);
      const combo = player.isKo() ? null : activeCombo(player);
      const show = Boolean(combo && GLOBAL.comboReadyGlow && isReady(player, combo));
      state.glow.visible = show;
      if (show) {
        state.phase += dt * 5;
        state.glow.scale.setScalar(1 + Math.sin(state.phase) * 0.22);
        state.glow.rotation.y += dt * 3;
      }
    }

    // Brick Bake: an enemy that is both muddy (hit by the Mud Stick in the
    // last 3 s) and burning is slowed for 1 s.
    for (const attacker of players) {
      if (attacker.isKo()) continue;
      const combo = activeCombo(attacker);
      if (!combo || combo.name !== 'Brick Bake' || !isReady(attacker, combo)) continue;
      for (const target of players) {
        if (target === attacker || target.isKo()) continue;
        if (target.getBuff('mudHit') <= 0) continue;
        if (target.getEffects().burn.timer <= 0) continue;
        if (target.applyControl('brickBake', 1)) trigger(attacker, combo);
      }
    }
  }

  // Track "was just hit by the Mud Stick" so Brick Bake can find muddy targets.
  function onMeleeHit(attacker, target, swing) {
    if (swing.weaponId === 'mudStick') target.setBuff('mudHit', GLOBAL.buffWindow);
  }

  // ---- Melee bonuses (resolved before damage is applied) -------------
  // Returns { damage } or null.
  function meleeBonus(attacker, target, swing) {
    const combo = activeCombo(attacker);
    if (!combo || !isReady(attacker, combo)) return null;
    const weaponId = swing.weaponId;
    const control = target.getEffects().control;

    if (combo.name === 'Knight' && weaponId === 'swords' && attacker.getBuff('knightReady') > 0) {
      attacker.clearBuff('knightReady');
      trigger(attacker, combo);
      return { damage: combo.bonusDamage || 0 };
    }
    if (combo.name === 'Ninja' && weaponId === 'daggers' && control.type === 'rooted') {
      trigger(attacker, combo);
      return { damage: combo.bonusDamage || 0 };
    }
    return null;
  }

  // ---- Projectile bonus (Skeet Shot) ---------------------------------
  function projectileHit(attacker, target, type) {
    const combo = activeCombo(attacker);
    if (!combo || combo.name !== 'Skeet Shot' || !isReady(attacker, combo)) return 0;
    if (type !== 'knife') return 0;
    // "Flying" means still being pushed by a knockback.
    if (!target.isKnockedBack || !target.isKnockedBack()) return 0;
    trigger(attacker, combo);
    return combo.bonusDamage || 0;
  }

  // ---- Event hooks ---------------------------------------------------
  // Knight: a successful block arms the next sword hit.
  function onBlockSuccess(blocker) {
    const combo = activeCombo(blocker);
    if (!combo || combo.name !== 'Knight' || !isReady(blocker, combo)) return;
    blocker.setBuff('knightReady', GLOBAL.buffWindow);
  }

  // Assassin: Shadow Step refills one throwing knife.
  function onShadowStep(player) {
    const combo = activeCombo(player);
    if (!combo || combo.name !== 'Assassin' || !isReady(player, combo)) return;
    const hand = ['left', 'right'].find((side) => player.getHandWeaponId(side) === 'throwingKnives');
    if (hand) player.addAmmo(hand, 1);
    trigger(player, combo);
  }

  // Round reset: cooldowns and glow start fresh.
  function reset() {
    for (const state of states.values()) {
      state.cooldowns.clear();
      state.glow.visible = false;
    }
  }

  return { update, reset, onMeleeHit, meleeBonus, projectileHit, onBlockSuccess, onShadowStep, activeCombo, isReady };
}
