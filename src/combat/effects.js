// Status effects, hard control states and stun protection (spec section 7).
// All durations, damage and caps come from GAME_CONFIG.effects.
//
// The state object lives on a player; every function here takes it as the
// first argument so the rules stay testable on their own.

const EFFECTS = GAME_CONFIG.effects;
const GLOBAL = GAME_CONFIG.global;

// Control states that grant stun protection when they end (spec section 7).
const STUN_PROTECTED = new Set(['frozen', 'asleep', 'rooted', 'tangled', 'knockdown', 'wallstun', 'brickBake', 'stunned']);

// Presentation: how often accumulated damage-over-time pops a number.
const DOT_POPUP_INTERVAL = 0.5;

export function createEffectState() {
  return {
    bleed: { stacks: 0, timer: 0 },
    whipBleed: [], // { dps, timer } – max 2 instances
    poison: { stacks: 0, timer: 0 },
    mudPoison: { timer: 0 }, // non-stacking Mud Stick poison, one shared timer
    burn: { timer: 0 },
    frost: { timer: 0, stacks: 1 },
    freezing: { timer: 0 },
    soulDrain: { timer: 0, dps: 0 },
    shock: { timer: 0, dps: 0, pulse: 0 },
    frostbite: { timer: 0, dps: 0 },
    control: { type: null, timer: 0 },
    stunProtection: 0,
    // Per-fighter override (the boss gets longer immunity); falls back to global.
    stunProtectionTime: GLOBAL.stunProtection,
    popup: { timer: 0, accum: {} },
  };
}

// Apply one status effect. `data` carries weapon-specific extras.
export function applyEffect(state, type, data = {}) {
  switch (type) {
    case 'bleed': {
      state.bleed.stacks = Math.min(EFFECTS.bleed.maxStacks, state.bleed.stacks + (data.stacks || 1));
      // Every new stack refreshes the shared timer (weapons can shorten it).
      state.bleed.timer = data.duration || EFFECTS.bleed.duration;
      return true;
    }
    case 'whipBleed': {
      // Whip bleed is its own instance: a fixed total dealt over a duration.
      const total = data.total || 0;
      const duration = data.duration || EFFECTS.bleed.duration;
      if (total <= 0) return false;
      state.whipBleed.push({ dps: total / duration, timer: duration });
      if (state.whipBleed.length > 2) state.whipBleed.shift(); // oldest replaced
      return true;
    }
    case 'poison': {
      if (data.noStack) {
        // Mud Stick poison: never stacks, just refreshes its one timer.
        state.mudPoison.timer = data.duration || 3;
      } else {
        state.poison.stacks = Math.min(EFFECTS.poison.maxStacks, state.poison.stacks + (data.stacks || 1));
        state.poison.timer = EFFECTS.poison.duration;
      }
      return true;
    }
    case 'burn': {
      state.burn.timer = EFFECTS.burn.duration;
      // Fire removes Frost and Freezing.
      state.frost.timer = 0;
      state.freezing.timer = 0;
      return true;
    }
    case 'frost': {
      state.frost.timer = data.duration || EFFECTS.frost.duration;
      // Exposure can deepen the chill (e.g. standing on an ice patch).
      state.frost.stacks = Math.min(3, Math.max(1, data.stacks || 1));
      // A Frost hit puts out Burn.
      state.burn.timer = 0;
      return true;
    }
    case 'freezing': {
      state.freezing.timer = EFFECTS.freezing.duration;
      if (EFFECTS.freezing.appliesFrost) {
        state.frost.timer = EFFECTS.frost.duration;
        state.burn.timer = 0; // ice puts out fire
      }
      return true;
    }
    case 'shock': {
      state.shock.timer = data.duration || EFFECTS.shock.duration;
      state.shock.dps = data.damagePerSecond || EFFECTS.shock.dps;
      return true;
    }
    case 'frostbite': {
      state.frostbite.timer = data.duration || EFFECTS.frostbite.duration;
      state.frostbite.dps = data.damagePerSecond || EFFECTS.frostbite.dps;
      state.frost.timer = state.frostbite.timer;
      return true;
    }
    case 'soulDrain': {
      // Per-hit overrides (the Scythe's melee uses a weaker, longer drain).
      state.soulDrain.timer = data.duration || EFFECTS.soulDrain.duration;
      state.soulDrain.dps = data.damagePerSecond || EFFECTS.soulDrain.damagePerSecond;
      return true;
    }
    default:
      return false;
  }
}

// Apply a weapon's configured on-hit payload (config `onHit` blocks).
// `target` is player-like: applyEffect / applyKnockback.
export function applyOnHit(target, onHit = {}, attacker = null, flags = {}) {
  // Some attacks (darts, snowballs) always shatter hard ice.
  const ice = flags.breakIce ? { breakIce: true } : {};
  if (onHit.bleed) target.applyEffect('bleed', { stacks: onHit.bleed, duration: onHit.bleedDuration });
  if (onHit.bleedTotal) {
    // A fixed amount of bleed damage dealt over its duration (the Sword).
    target.applyEffect('whipBleed', { total: onHit.bleedTotal, duration: onHit.bleedDuration || EFFECTS.bleed.duration });
  }
  if (onHit.poison) {
    target.applyEffect('poison', {
      stacks: onHit.poison,
      noStack: onHit.poisonNoStack,
      duration: onHit.poisonDuration,
      ...ice,
    });
  }
  if (onHit.burn) target.applyEffect('burn', ice);
  if (onHit.frost) target.applyEffect('frost', ice);
  if (onHit.freezing) target.applyEffect('freezing', ice);
  if (onHit.soulDrain) {
    target.applyEffect('soulDrain', typeof onHit.soulDrain === 'object' ? onHit.soulDrain : {});
  }
  if (onHit.flinch) target.applyControl('flinch', onHit.flinch);
  if (onHit.knockback && attacker) {
    const distance = EFFECTS.knockback[onHit.knockback] || 0;
    target.applyKnockback(attacker.root.position, distance);
  }
}

// Start a hard control state unless stun protection is active.
export function applyControl(state, type, duration) {
  if (state.stunProtection > 0) return false;
  // A longer fresh state replaces a shorter one; shorter ones are ignored.
  if (state.control.type && state.control.timer > duration) return false;
  // `duration` is kept so the character can animate the fall and get-up.
  state.control = { type, timer: duration, duration };
  return true;
}

// Advance every timer, and return the current damage-per-second plus the
// damage numbers that should pop this frame.
export function updateEffects(state, dt) {
  const popups = [];
  const dps = { bleed: 0, poison: 0, burn: 0, freezing: 0, soulDrain: 0, shock: 0, frostbite: 0 };

  if (state.stunProtection > 0) state.stunProtection = Math.max(0, state.stunProtection - dt);

  // --- Bleed: stacks + whip instances, all clamped to the per-second cap ---
  let bleedDps = 0;
  if (state.bleed.stacks > 0) {
    state.bleed.timer -= dt;
    if (state.bleed.timer <= 0) {
      state.bleed.timer = 0;
      state.bleed.stacks = 0;
    } else {
      bleedDps += state.bleed.stacks * EFFECTS.bleed.dpsPerStack;
    }
  }
  for (const instance of state.whipBleed) {
    instance.timer -= dt;
    if (instance.timer > 0) bleedDps += instance.dps;
  }
  state.whipBleed = state.whipBleed.filter((instance) => instance.timer > 0);
  dps.bleed = Math.min(bleedDps, EFFECTS.bleed.maxTotalDps);

  // --- Poison: stacks plus the Mud Stick's single non-stacking source ------
  if (state.poison.stacks > 0) {
    state.poison.timer -= dt;
    if (state.poison.timer <= 0) {
      state.poison.timer = 0;
      state.poison.stacks = 0;
    } else {
      dps.poison += state.poison.stacks * EFFECTS.poison.dpsPerStack;
    }
  }
  if (state.mudPoison.timer > 0) {
    state.mudPoison.timer -= dt;
    dps.poison += EFFECTS.poison.dpsPerStack;
  }

  // --- Burn / Freezing / Frost -------------------------------------------
  if (state.burn.timer > 0) {
    state.burn.timer -= dt;
    dps.burn = EFFECTS.burn.dps;
  }
  if (state.freezing.timer > 0) {
    state.freezing.timer -= dt;
    dps.freezing = EFFECTS.freezing.totalDamage / EFFECTS.freezing.duration;
  }
  if (state.frost.timer > 0) state.frost.timer -= dt;

  // Electric shock and the freezing spell's bite: never stop attacks.
  if (state.shock.timer > 0) {
    state.shock.timer -= dt;
    dps.shock = state.shock.dps || EFFECTS.shock.dps;
    // Shock stutters the victim: everything freezes briefly on a timer.
    state.shock.pulse = (state.shock.pulse || 0) - dt;
    if (state.shock.pulse <= 0) {
      state.shock.pulse = EFFECTS.shock.pulseEvery || 1.25;
      // Never override a real control state.
      if (!state.control.type) {
        state.control = { type: 'shockFreeze', timer: EFFECTS.shock.pulseDuration || 0.25, duration: EFFECTS.shock.pulseDuration || 0.25 };
      }
    }
  }
  if (state.frostbite.timer > 0) {
    state.frostbite.timer -= dt;
    dps.frostbite = state.frostbite.dps || EFFECTS.frostbite.dps;
  }

  // Soul Drain: drains health per second while it lasts.
  if (state.soulDrain.timer > 0) {
    state.soulDrain.timer -= dt;
    dps.soulDrain = state.soulDrain.dps || EFFECTS.soulDrain.damagePerSecond;
  }

  // --- Hard control -------------------------------------------------------
  if (state.control.type) {
    state.control.timer -= dt;
    if (state.control.timer <= 0) {
      // Ending a hard state grants stun protection.
      if (STUN_PROTECTED.has(state.control.type)) state.stunProtection = state.stunProtectionTime || GLOBAL.stunProtection;
      state.control = { type: null, timer: 0 };
    }
  }

  // --- Damage-number accumulator ------------------------------------------
  state.popup.timer += dt;
  const flush = state.popup.timer >= DOT_POPUP_INTERVAL;
  if (flush) state.popup.timer = 0;
  for (const [type, value] of Object.entries(dps)) {
    if (value > 0) state.popup.accum[type] = (state.popup.accum[type] || 0) + value * dt;
  }
  if (flush) {
    for (const [type, amount] of Object.entries(state.popup.accum)) {
      if (amount > 0.05) popups.push({ type, amount });
    }
    state.popup.accum = {};
  }

  return { dps, totalDps: dps.bleed + dps.poison + dps.burn + dps.freezing + dps.soulDrain + dps.shock + dps.frostbite, popups };
}

// Full or partial action lock.
export function canAct(state) {
  const type = state.control.type;
  if (!type) return true;
  // The electric stutter only stops movement - attacks and abilities flow.
  if (type === 'shockFreeze') return true;
  // A flinch stops you for a split second (no stun protection after it).
  if (type === 'flinch') return false;
  if (type === 'dizzy') return false; // can't attack, but can stumble around
  return type === 'rooted' || type === 'brickBake';
}

export function canMove(state) {
  const type = state.control.type;
  if (!type) return true;
  if (type === 'flinch') return false;
  return type === 'brickBake' || type === 'dizzy';
}

export function getMoveMultiplier(state) {
  let multiplier = 1;
  if (state.frost.timer > 0) multiplier *= 1 - Math.min(0.85, EFFECTS.frost.slow * state.frost.stacks);
  // Poison drags you down; being on fire makes you run.
  if (state.poison.stacks > 0 || state.mudPoison.timer > 0) multiplier *= 1 - EFFECTS.poison.moveSlow;
  if (state.burn.timer > 0) multiplier *= 1 + EFFECTS.burn.moveBoost;
  if (state.control.type === 'brickBake') multiplier *= 1 - GLOBAL.controlTuning.brickBakeSlow;
  if (state.control.type === 'dizzy') multiplier *= GLOBAL.controlTuning.dizzySlow;
  return multiplier;
}

// Frost makes attacks take longer: interval / (1 - slow).
export function getAttackIntervalScale(state) {
  if (state.frost.timer <= 0) return 1;
  return 1 / (1 - Math.min(0.85, EFFECTS.frost.slow * state.frost.stacks));
}

// Emissive tint for the character, by most important active effect.
export function getEffectTint(state) {
  // A shock stutter flashes the victim yellow.
  if (state.control.type === 'shockFreeze') {
    return Math.sin(state.control.timer * 80) > 0 ? 0xffe066 : 0x3a3300;
  }
  if (state.shock.timer > 0) return 0x1a3a5e;
  if (state.frostbite.timer > 0) return 0x123a52;
  if (state.soulDrain.timer > 0) return 0x3a1a5e;
  if (state.burn.timer > 0) return 0x5a2400;
  if (state.freezing.timer > 0) return 0x123f52;
  if (state.frost.timer > 0) return 0x123a52;
  if (state.control.type === 'frozen') return 0x1a4a5e;
  if (state.poison.stacks > 0 || state.mudPoison.timer > 0) return 0x1d4a1a;
  if (state.bleed.stacks > 0 || state.whipBleed.length > 0) return 0x4a1010;
  return 0x000000;
}

// Compact list for the HUD status icons.
export function getStatusList(state) {
  const list = [];

  if (state.bleed.stacks > 0 || state.whipBleed.length > 0) {
    list.push({
      type: 'bleed',
      stacks: state.bleed.stacks + state.whipBleed.length,
      time: Math.max(state.bleed.timer, ...state.whipBleed.map((instance) => instance.timer), 0),
    });
  }
  if (state.poison.stacks > 0 || state.mudPoison.timer > 0) {
    list.push({
      type: 'poison',
      stacks: state.poison.stacks + (state.mudPoison.timer > 0 ? 1 : 0),
      time: Math.max(state.poison.timer, state.mudPoison.timer),
    });
  }
  if (state.burn.timer > 0) list.push({ type: 'burn', stacks: 1, time: state.burn.timer });
  if (state.frost.timer > 0) list.push({ type: 'frost', stacks: state.frost.stacks, time: state.frost.timer });
  if (state.freezing.timer > 0) list.push({ type: 'freezing', stacks: 1, time: state.freezing.timer });
  if (state.soulDrain.timer > 0) list.push({ type: 'soulDrain', stacks: 1, time: state.soulDrain.timer });
  if (state.shock.timer > 0) list.push({ type: 'shock', stacks: 1, time: state.shock.timer });
  if (state.frostbite.timer > 0) list.push({ type: 'frostbite', stacks: 1, time: state.frostbite.timer });
  if (state.control.type) list.push({ type: state.control.type, stacks: 1, time: state.control.timer });

  return list;
}
