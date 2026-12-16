// Weapon behavior registry: one entry per weapon id in the config.
// Each entry can define gesture handlers:
//   onTap, onDoubleTap, onHoldStart, onHoldRelease
// Handlers receive a context:
//   { player, opponent, hand, weaponId, stats, loadout, zones, onDamage }
// and return true when they did something.

import * as THREE from 'three';
import { meleeHitCheck } from './hit.js';
import { applyOnHit } from './effects.js';

const GLOBAL = GAME_CONFIG.global;
const CFG = GAME_CONFIG.weapons;
const EFFECTS = GAME_CONFIG.effects;

// Bow draw timing, keyed per fighter hand (hold start -> release).
const drawStarted = new Map();

// Fists & Kicks combo counters, per fighter.
const fistCombos = new Map();
function getFistCombo(player) {
  let state = fistCombos.get(player.index);
  if (!state) {
    state = { count: 0, last: 0, finisher: false };
    fistCombos.set(player.index, state);
  }
  return state;
}

// Don't drop a second copy of a weapon that is already lying on the floor.
function alreadyDropped(pickups, owner, weaponId) {
  return pickups.list.some((item) => item.data && item.data.owner === owner && item.data.weaponId === weaponId);
}

// Weapons loaded into the Cannon, per hand.
const loadedWeapons = new Map();
let loadToken = 0;

// Put a weapon into the cannon. If it is not fired within dropAfter seconds
// it falls out onto the floor.
function armCannonLoad(ctx, key, loaded) {
  loadToken += 1;
  const token = loadToken;
  loadedWeapons.set(key, { ...loaded, token });
  if (!ctx.schedule) return;
  ctx.schedule(() => {
    const current = loadedWeapons.get(key);
    if (!current || current.token !== token) return; // already fired
    loadedWeapons.delete(key);
    const owner = current.owner || ctx.opponent;
    ctx.pickups.spawn(ctx.player.root.position.x, ctx.player.root.position.z, {
      hand: current.hand, weaponId: current.id, owner, restore: true,
      ...(CFG[current.id] && CFG[current.id].hands === 2 ? { hands: ['left', 'right'] } : {}),
    }, owner.getColor());
  }, ctx.stats.load.dropAfter);
}

// Clear weapon state that must not survive a round.
export function resetWeaponState() {
  loadedWeapons.clear();
  drawStarted.clear();
}

// Weapons that fight in melee and can also be thrown (shown on their card).
// Shared with the menu randomizer.
export const MELEE_THROWABLE = new Set(['torch', 'mudStick', 'meleeAxe', 'iceSpear', 'chakram']);

// A 2H weapon takes both hands: keep it in one slot and empty the other.
export function normalizeLoadout(loadout) {
  const left = (loadout && loadout.left) || null;
  const right = (loadout && loadout.right) || null;
  const is2H = (id) => Boolean(id && CFG[id] && CFG[id].hands === 2);
  if (is2H(left) && is2H(right)) return { left: null, right };
  if (is2H(left)) return { left, right: null };
  if (is2H(right)) return { left: null, right };
  return { left, right };
}

// Which hand holds a 2H weapon (both hands share it), or null.
export function twoHandedHand(loadout) {
  for (const hand of ['left', 'right']) {
    const id = loadout && loadout[hand];
    if (id && CFG[id] && CFG[id].hands === 2) return hand;
  }
  return null;
}

function otherHand(hand) {
  return hand === 'left' ? 'right' : 'left';
}

function distanceBetween(a, b) {
  return Math.hypot(a.root.position.x - b.root.position.x, a.root.position.z - b.root.position.z);
}

// Start a swing, applying the dual-wield slowdown when both hands are full.
function attack(ctx, options = {}) {
  const dual = ctx.loadout.left && ctx.loadout.right ? GLOBAL.dualWieldSlowdown : 1;
  const started = ctx.player.startAttack(ctx.hand, ctx.weaponId, {
    interval: (options.stats || ctx.stats).attackInterval * dual,
    ...options,
  });
  if (started && ctx.audio) ctx.audio.swing();
  return started;
}

// Run an ability only if its own cooldown is ready. Firing it plays a skill
// sound and a burst at the fighter's feet. `key` keeps separate moves on the
// same weapon from sharing one cooldown.
function ability(ctx, cooldown, fn, key) {
  // A hand that lost its weapon (thrown, stuck, disarmed) can't use abilities.
  if ((ctx.player.getBuff(`disarm:${ctx.hand}`) || 0) > 0) return false;
  // Melted into a puddle: no abilities until it pops back out.
  if (ctx.player.isPuddle && ctx.player.isPuddle()) return false;
  // Tangled by the whip: no abilities either.
  if (ctx.player.getEffects && ctx.player.getEffects().control.type === 'tangled') return false;
  const abilityKey = key || (ctx.stats.ability ? ctx.stats.ability.name : 'ability');
  if (!ctx.player.tryCooldown(ctx.hand, cooldown, abilityKey)) return false;
  // An ability may override your own wind-up...
  if (ctx.player.cancelAttack) {
    ctx.player.cancelAttack('left');
    ctx.player.cancelAttack('right');
  }
  const result = fn();
  // ...and it costs nothing when it fails.
  if (!result && ctx.player.clearCooldown) ctx.player.clearCooldown(ctx.hand, abilityKey);
  if (result) {
    if (ctx.audio) ctx.audio.ability();
    if (ctx.burst) ctx.burst(ctx.player.root.position.x, ctx.player.root.position.z, 0xffc86a);
  }
  return result;
}

// Flail-style light swing: fast attack that shoves the target straight ahead,
// in the direction of the swing.
// The Flail and the Hammer share it (each with its own config numbers).
function lightShove(ctx) {
  const light = ctx.stats.lightSwing;
  return attack(ctx, {
    stats: { ...ctx.stats, damage: light.damage, attackInterval: light.attackInterval, onHit: {} },
    meta: { backKnock: light.knockback },
  });
}

// Flail-style medium swing: slower attack that knocks the target backward.
// A wall impact can knock them down. Knockback may be a name or a number.
function mediumShove(ctx) {
  const medium = ctx.stats.mediumSwing;
  const knock = typeof medium.knockback === 'number' ? medium.knockback : EFFECTS.knockback[medium.knockback] || 2;
  return attack(ctx, {
    stats: { ...ctx.stats, damage: medium.damage, attackInterval: medium.attackInterval, onHit: {} },
    meta: { backKnock: knock, wallKnockdown: medium.wallKnockdown },
  });
}

// A fast dash toward the opponent over a limited distance, ending in a strike.
function lunge(ctx) {
  const move = ctx.stats.ability;
  return ability(ctx, move.cooldown, () => {
    const dx = ctx.opponent.root.position.x - ctx.player.root.position.x;
    const dz = ctx.opponent.root.position.z - ctx.player.root.position.z;
    const length = Math.hypot(dx, dz) || 1;
    const stop = GLOBAL.playerRadius * 2 + 0.05;
    const distance = Math.min(move.dashDistance, Math.max(0, length - stop));

    // The hit lands instantly, and from any side (no arc check).
    const strike = () => {
      const reach = ctx.stats.range + GLOBAL.playerRadius + 0.3;
      const gap = Math.hypot(
        ctx.opponent.root.position.x - ctx.player.root.position.x,
        ctx.opponent.root.position.z - ctx.player.root.position.z
      );
      if (gap > reach) return;
      ctx.opponent.takeDamage(move.damage, 'direct', { attackInterval: ctx.stats.attackInterval });
      ctx.onDamage({ target: ctx.opponent, amount: move.damage, position: ctx.opponent.chestPosition() });
      // A cosmetic swing for the animation (it deals no damage itself).
      attack(ctx, { stats: { ...ctx.stats, damage: 0, onHit: {} }, windUp: 0.05 });
    };

    if (distance <= 0.05) {
      strike();
      return true;
    }
    return ctx.player.startDash({ x: dx / length, z: dz / length }, distance, move.dashSpeed, strike);
  });
}

// A precise intercept dash: aim exactly where the opponent is heading, then
// strike. A miss rams the wall and leaves the weapon stuck in it.
function interceptDash(ctx) {
  const dash = ctx.stats.ability;
  return ability(ctx, dash.cooldown, () => {
    const velocity = ctx.opponent.getVelocity();
    const ox = ctx.opponent.root.position.x;
    const oz = ctx.opponent.root.position.z;
    const px = ctx.player.root.position.x;
    const pz = ctx.player.root.position.z;

    // Refine the intercept point: where they will be when we arrive.
    let targetX = ox;
    let targetZ = oz;
    let travel = Math.hypot(ox - px, oz - pz) || 0.01;
    for (let i = 0; i < 3; i += 1) {
      const time = travel / dash.dashSpeed;
      targetX = ox + velocity.x * time;
      targetZ = oz + velocity.z * time;
      travel = Math.hypot(targetX - px, targetZ - pz) || 0.01;
    }
    const dirX = (targetX - px) / travel;
    const dirZ = (targetZ - pz) / travel;
    const stop = GLOBAL.playerRadius * 2 + 0.05;
    const distance = Math.max(0.01, travel - stop);
    const dashTime = distance / dash.dashSpeed;

    // The stab plays during the dash and lands as it ends.
    // No default on-hit status: the dash only deals its damage.
    const started = attack(ctx, {
      stats: { ...ctx.stats, damage: dash.damage, onHit: {} },
      windUp: dashTime,
      duration: dashTime + 0.25,
      meta: { damageOverride: dash.damage },
    });
    if (!started) return false;

    return ctx.player.startDash({ x: dirX, z: dirZ }, distance, dash.dashSpeed, () => {
      // The hit lands instantly when the dash arrives (from any side).
      if (distanceBetween(ctx.player, ctx.opponent) <= ctx.stats.range + GLOBAL.playerRadius + 0.3) {
        if (ctx.player.cancelAttack) ctx.player.cancelAttack(ctx.hand);
        ctx.opponent.takeDamage(dash.damage, 'direct', { attackInterval: ctx.stats.attackInterval });
        ctx.onDamage({ target: ctx.opponent, amount: dash.damage, position: ctx.opponent.chestPosition() });
        // A cosmetic swing for the animation.
        attack(ctx, { stats: { ...ctx.stats, damage: 0, onHit: {} }, windUp: 0.05 });
        return;
      }
      // Missed: ram the wall. The weapon stays stuck in the impact spot and
      // the fighter rebounds back, stunned, so he has to walk back for it.
      ctx.player.root.position.x += dirX * 100;
      ctx.player.root.position.z += dirZ * 100;
      ctx.player.clampToArena(ctx.bounds);
      const stuckX = ctx.player.root.position.x;
      const stuckZ = ctx.player.root.position.z;
      ctx.player.root.position.x -= dirX * dash.rebound;
      ctx.player.root.position.z -= dirZ * dash.rebound;
      ctx.player.applyControl('wallstun', dash.stuckTime);
      ctx.player.setNotice(`${ctx.stats.name} stuck in the wall!`);
      ctx.player.dropHand(ctx.hand);
      ctx.pickups.spawn(stuckX, stuckZ, {
        hand: ctx.hand,
        weaponId: ctx.weaponId,
        owner: ctx.player,
        restore: true,
        delay: dash.stuckTime,
        stuck: true,
        stuckDirection: { x: dirX, z: dirZ },
        stuckY: GAME_CONFIG.global.chestHeight,
      }, ctx.player.getColor());
    });
  }, 'pierceLunge');
}

// Throw the spear: it pins the target and drags them into a wall, where it
// sticks. The hand stays empty until the spear is retrieved.
function impaleThrow(ctx) {
  const impale = ctx.stats.impale;
  const from = new THREE.Vector3(ctx.player.root.position.x, GLOBAL.chestHeight, ctx.player.root.position.z);
  const target = ctx.opponent.root.position;
  const rawDistance = Math.hypot(target.x - from.x, target.z - from.z) || 1;
  const leadFactor = GAME_CONFIG.global.projectileLead !== undefined ? GAME_CONFIG.global.projectileLead : 1;
  const leadTime = (rawDistance / impale.throwSpeed) * leadFactor;
  const velocity = ctx.opponent.getVelocity();
  const dx = target.x + velocity.x * leadTime - from.x;
  const dz = target.z + velocity.z * leadTime - from.z;
  const length = Math.hypot(dx, dz) || 1;

  ctx.projectiles.spawn({
    type: 'javelin', // the slim thrown-spear model
    owner: ctx.player,
    from,
    direction: new THREE.Vector3(dx / length, 0, dz / length),
    stats: ctx.stats,
    radius: 0.1,
    speed: impale.throwSpeed,
    color: ctx.player.getOutlineColor(),
    maxDistance: Infinity,
    resolve: (hit, projectile) => {
      hit.takeDamage(impale.damage, 'direct', { attackInterval: ctx.stats.attackInterval });
      ctx.onDamage({ target: hit, amount: impale.damage, position: hit.chestPosition() });
      // Pinned: the spear carries them along.
      projectile.dragTarget = hit;
      projectile.dragDamage = impale.dragDamage;
      projectile.dragBleed = impale.dragBleed;
      projectile.dragEvery = impale.dragTick;
      projectile.keepAlive = true;
    },
    onLand: (projectile) => {
      // The spear sticks in the wall - and whatever it dragged is slammed too.
      if (projectile.dragTarget) {
        projectile.dragTarget.applyControl('wallstun', impale.wallStun);
        projectile.dragTarget.applyEffect('whipBleed', { total: impale.wallBleedTotal, duration: impale.wallBleedDuration });
        projectile.dragTarget = null;
      }
      ctx.pickups.spawn(projectile.position.x, projectile.position.z, {
        hand: ctx.hand,
        weaponId: 'iceSpear',
        owner: ctx.player,
        restore: true,
        stuck: true,
        stuckDirection: { x: projectile.direction.x, z: projectile.direction.z },
        stuckY: projectile.position.y,
      }, ctx.player.getColor());
    },
  });

  // The spear left the hand; it comes back when you pick it up again.
  ctx.player.dropHand(ctx.hand);
  return true;
}

// Bury a thrown weapon in the target: it rides them, bleeding, until the owner
// pulls it out (which tears a bigger wound).
function buryInTarget(ctx, target, projectile, { onHitStacks, onHitDuration, pullStacks, pullDuration, offset, dropPickup = true, pullReturn = false }) {
  if (!target || !projectile) return;
  projectile.keepAlive = true;
  projectile.stickTo = target;
  // It falls out after a moment, so the owner can always get it back
  // (before, a buried weapon vanished for the rest of the round).
  projectile.stickTimer = GAME_CONFIG.global.stuckWeaponTime || 2;
  projectile.stickOffset = offset || 0;
  projectile.spinRate = 0;
  projectile.mesh.rotation.set(0, Math.atan2(projectile.direction.x, projectile.direction.z), 0);
  target.applyEffect('bleed', { stacks: onHitStacks, duration: onHitDuration });
  projectile.onStickEnd = (reason) => {
    if (reason === 'pulled') target.applyEffect('bleed', { stacks: pullStacks, duration: pullDuration });
    if (reason === 'pulled' && pullReturn) {
      // Comes straight back to the hand: no pickup on the floor.
      ctx.player.clearBuff(`disarm:${ctx.hand}`);
      return;
    }
    if (!dropPickup) return;
    ctx.pickups.spawn(target.root.position.x, target.root.position.z, {
      hand: ctx.hand, weaponId: ctx.weaponId, owner: ctx.player, restore: true,
    }, ctx.player.getColor());
  };
}

// The armed axe throw: a vertically spinning axe hurled at the predicted spot.
// It sticks in the target's head and bleeds them until it falls out.
function executeThrow(ctx) {
  const exec = ctx.stats.throwAbility;
  const from = new THREE.Vector3(ctx.player.root.position.x, GLOBAL.chestHeight, ctx.player.root.position.z);
  const target = ctx.opponent.root.position;
  const rawDistance = Math.hypot(target.x - from.x, target.z - from.z) || 1;
  const leadFactor = GAME_CONFIG.global.projectileLead !== undefined ? GAME_CONFIG.global.projectileLead : 1;
  const leadTime = (rawDistance / exec.throwSpeed) * leadFactor;
  const velocity = ctx.opponent.getVelocity();
  const dx = target.x + velocity.x * leadTime - from.x;
  const dz = target.z + velocity.z * leadTime - from.z;
  const length = Math.hypot(dx, dz) || 1;
  const flightTime = length / exec.throwSpeed;

  ctx.projectiles.spawn({
    type: 'meleeAxe',
    owner: ctx.player,
    from,
    direction: new THREE.Vector3(dx / length, 0, dz / length),
    stats: ctx.stats,
    radius: 0.12,
    speed: exec.throwSpeed,
    color: ctx.player.getOutlineColor(),
    maxDistance: length + 1,
    // Whole half-turns, so the head is forward when it arrives.
    spinRate: (exec.spinTurns * Math.PI) / flightTime,
    // A miss: the axe lies where it fell so its owner can pick it up.
    onLand: (projectile) => {
      ctx.pickups.spawn(projectile.position.x, projectile.position.z, {
        hand: ctx.hand, weaponId: ctx.weaponId, owner: ctx.player, restore: true,
      }, ctx.player.getColor());
    },
    resolve: (hit, projectile) => {
      hit.takeDamage(exec.damage, 'direct', { attackInterval: ctx.stats.attackInterval });
      ctx.onDamage({ target: hit, amount: exec.damage, position: hit.chestPosition() });
      // Buried in the head: bleeds on impact, more when pulled out.
      buryInTarget(ctx, hit, projectile, {
        onHitStacks: exec.mediumBleedStacks, onHitDuration: exec.mediumBleedDuration,
        pullStacks: exec.heavyBleedStacks, pullDuration: exec.heavyBleedDuration,
        offset: exec.headOffset,
      });
    },
  });

  // You lose the axe until you retrieve it.
  ctx.player.dropHand(ctx.hand);
  return true;
}

// Spawn one thrown/ranged projectile aimed at the opponent.
// options: type, stats, meta, angleOffset, gravity, radius, bounces, pickup, splash
function spawnThrow(ctx, options = {}) {
  const stats = options.stats || ctx.stats;
  const from = new THREE.Vector3(ctx.player.root.position.x, GLOBAL.chestHeight, ctx.player.root.position.z);

  // Lead the target: aim where the opponent will be when the shot arrives.
  // The direction is fixed at launch - it never homes in.
  const target = ctx.opponent.root.position;
  const rawDistance = Math.hypot(target.x - from.x, target.z - from.z) || 1;
  const speed = options.speed || GAME_CONFIG.projectileSpeeds[options.type] || 20;
  const leadTime = options.gravity ? 0.5 : rawDistance / speed;
  const opponentVelocity = ctx.opponent.getVelocity();
  // Prediction is deliberately imperfect: it only leads part of the way.
  // Some shots (the volley, explosive arrows) are even less precise.
  // A perfectly aimed shot (options.perfectAim) leads the full way.
  const lead = options.perfectAim
    ? 1
    : (GAME_CONFIG.global.projectileLead !== undefined ? GAME_CONFIG.global.projectileLead : 1)
      * (options.precision !== undefined ? options.precision : 1);
  const aimX = target.x + opponentVelocity.x * leadTime * lead;
  const aimZ = target.z + opponentVelocity.z * leadTime * lead;

  const dx = aimX - from.x;
  const dz = aimZ - from.z;
  const length = Math.hypot(dx, dz) || 1;
  const angle = options.angleOffset || 0;
  const nx = dx / length;
  const nz = dz / length;
  const direction = new THREE.Vector3(
    nx * Math.cos(angle) - nz * Math.sin(angle),
    0,
    nx * Math.sin(angle) + nz * Math.cos(angle)
  );
  const meta = options.meta || {};
  // A weapon that buries itself in the target.
  const stick = options.stick || stats.stick || null;
  // A piercing weapon keeps flying visibly after its one hit.
  const pierce = Boolean(options.pierce);
  // A dragging throw (the impaled javelin) carries its target along.
  const drag = options.drag || null;
  // Pickup-based weapons (axe, shurikens, knives) drop on the floor to
  // retrieve; clones from a multi-throw can opt out with noPickup.
  const dropsPickup = !options.noPickup && (options.pickup || Boolean(stats.ammo && stats.ammo.refill === 'pickup'));

  // Frost can ride on any thrown projectile; fire and poison are melee-only.
  const frost = ctx.player.getBuff(`frostCoat:${ctx.hand}`) > 0;

  if (ctx.audio) ctx.audio.throw();

  // Notify once when the projectile is done (hit or landed).
  let finished = false;
  const finish = () => {
    if (finished) return;
    finished = true;
    if (options.onDone) options.onDone();
  };

  return ctx.projectiles.spawn({
    type: options.type,
    owner: ctx.player,
    from,
    direction,
    stats,
    meta,
    color: ctx.player.getOutlineColor(),
    radius: options.radius || 0.08,
    gravity: Boolean(options.gravity),
    bounces: options.bounces || 0,
    life: options.life,
    speed: options.speed,
    escalate: options.escalate,
    seek: options.seek,
    pierce,
    bonusPerBounce: options.bonusPerBounce,
    element: frost ? 'frost' : null,
    elementTime: Infinity,
    maxDistance: meta.explosive ? rawDistance + 1 : Infinity, // an explosive arrow goes off near the target if it misses
    resolve: (target, projectile) => {
      // A ricocheting axe keeps flying after a hit (short cooldown between
      // hits); a piercing knife keeps flying too, but never hits again.
      if (options.escalate || pierce) projectile.keepAlive = true;
      // Pinned by the javelin: it keeps flying and carries the target.
      if (drag) {
        projectile.dragTarget = target;
        projectile.dragDamage = drag.dragDamage;
        projectile.dragBleed = drag.dragBleed;
        projectile.dragEvery = drag.dragTick;
        projectile.keepAlive = true;
      }
      if (!drag) projectile.hitSomething = true;

      // Ricocheting axes build power with every bounce.
      const power = projectile && projectile.power ? projectile.power : 1;
      // Some weapons compute their damage at hit time (the bow's bullseye).
      const base = options.damageFor
        ? options.damageFor(target, projectile)
        : options.damage !== undefined ? options.damage : stats.damage;
      // Never let a missing number turn into NaN health.
      // Combo bonuses that ride projectiles (Skeet Shot) are added here.
      const comboBonus = ctx.combos ? ctx.combos.projectileHit(ctx.player, target, options.type) : 0;
      const damage = ((Number.isFinite(base) ? base : 0) * power + (projectile && projectile.flatBonus ? projectile.flatBonus : 0) + comboBonus)
        * (ctx.player.damageMultiplier || 1);
      target.takeDamage(damage, 'direct', { attackInterval: stats.attackInterval });
      applyOnHit(target, options.onHit || stats.onHit, ctx.player, {
        // Darts shatter hard ice; snowballs do not (they only break it with a
        // genuinely new status, per the normal rule).
        breakIce: options.type === 'dart',
      });
      // Some throws bury themselves in the target (the Chakram).
      if (options.bury) buryInTarget(ctx, target, projectile, options.bury);
      // The coating the weapon carried when it was thrown.
      if (projectile && projectile.element === 'frost') target.applyEffect('frost', { duration: CFG.iceSpear.frostCoat.frostDuration });
      if (meta.pin) target.applyControl('rooted', CFG.shurikens.ability.rootDuration);
      if (meta.sleep) target.applyControl('asleep', CFG.blowDart.ability.sleepDuration);
      if (meta.tangle) target.applyControl('tangled', meta.tangle);
      // A hooked rope reels the target in toward the thrower.
      if (meta.pullToUser) {
        const dx = target.root.position.x - ctx.player.root.position.x;
        const dz = target.root.position.z - ctx.player.root.position.z;
        const dist = Math.hypot(dx, dz) || 1;
        const origin = {
          x: target.root.position.x + (dx / dist) * 2,
          z: target.root.position.z + (dz / dist) * 2,
        };
        target.applyKnockback(origin, Math.max(0.5, dist - meta.pullToUser));
      }
      // Thrown knives and shurikens bury themselves and keep bleeding.
      if (stats.stick && !options.escalate) {
        buryInTarget(ctx, target, projectile, { ...stats.stick, dropPickup: !options.noPickup });
      }
      if (meta.icePatch) {
        ctx.zones.spawn('ice', target.root.position.x, target.root.position.z, CFG.snowball.ability.radius, CFG.snowball.ability.duration, { slip: CFG.snowball.ability.slipKnockdown });
      }
      // A sticking weapon stays buried in the target: constant bleed until it
      // falls out, or until its owner pulls it out.
      if (stick) {
        projectile.keepAlive = true;
        projectile.stickTo = target;
        projectile.stickTimer = stick.duration;
        projectile.stickBleed = stick.bleedPerSecond;
        projectile.onStickEnd = (reason) => {
          if (reason === 'pulled') ctx.player.addAmmo(ctx.hand, 1);
          else if (dropsPickup) {
            ctx.pickups.spawn(target.root.position.x, target.root.position.z, { hand: ctx.hand, weaponId: ctx.weaponId, owner: ctx.player, restore: true }, ctx.player.getColor());
          }
        };
      }
      // Pickup weapons stick where they hit, so the owner can retrieve them.
      // A ricocheting axe stays in flight instead: it drops only when it stops.
      // A buried weapon (the Chakram) must not also drop a loose copy: the one
      // stuck in the target is the only one there is.
      if (dropsPickup && !options.escalate && !stick && !drag && !stats.stick && !options.bury) {
        ctx.pickups.spawn(target.root.position.x, target.root.position.z, { hand: ctx.hand, weaponId: ctx.weaponId, owner: ctx.player, restore: true }, ctx.player.getColor());
      }
      if (meta.explosive && ctx.burst) {
        // Explosive arrows burst wherever they land, hits included.
        ctx.burst(target.root.position.x, target.root.position.z, 0xffa24d);
      }
      ctx.onDamage({ target, amount: damage, position: target.chestPosition() });
      finish();
    },
    onLand: (projectile) => {
      finish();
      // A missed cannonball cracks the wall where it hits.
      if (meta.wallCrack && !projectile.hitSomething && ctx.crack) {
        ctx.crack(projectile.position.x, projectile.position.z, true);
      }
      // A missed grappling bolt yanks you into the wall: slip and lie down.
      if (meta.yankOnMiss && !projectile.hitSomething) {
        const dx = projectile.position.x - ctx.player.root.position.x;
        const dz = projectile.position.z - ctx.player.root.position.z;
        const dist = Math.hypot(dx, dz) || 1;
        ctx.player.startDash({ x: dx / dist, z: dz / dist }, dist, meta.yankSpeed || 45, () => {
          ctx.player.applyControl('knockdown', meta.yankKnockdown || 1);
        });
      }
      // Explosive arrows detonate where they land.
      if (meta.explosive) {
        const boom = meta.explosive;
        if (ctx.burst) ctx.burst(projectile.position.x, projectile.position.z, 0xffa24d);
        const target = ctx.opponent;
        const dist = Math.hypot(
          target.root.position.x - projectile.position.x,
          target.root.position.z - projectile.position.z
        );
        if (dist <= boom.splashRadius + GLOBAL.playerRadius) {
          target.takeDamage(boom.splashDamage);
          ctx.onDamage({ target, amount: boom.splashDamage, position: target.chestPosition() });
        }
      }
      // The impaled target is slammed into the wall: stunned and bleeding.
      if (projectile.dragTarget) {
        const impale = ctx.stats.impale;
        projectile.dragTarget.applyControl('wallstun', impale.wallStun);
        projectile.dragTarget.applyEffect('whipBleed', { total: impale.wallBleedTotal, duration: impale.wallBleedDuration });
        projectile.dragTarget = null;
      }
      if (dropsPickup && (!projectile.hitSomething || meta.stickToWall)) {
        ctx.pickups.spawn(projectile.position.x, projectile.position.z, {
          hand: ctx.hand, weaponId: ctx.weaponId, owner: ctx.player, restore: true,
          // A 2H weapon comes back to both hands.
          ...(stats.hands === 2 ? { hands: ['left', 'right'] } : {}),
          // The chakram buries itself in the wall instead of the floor.
          ...(meta.stickToWall ? { stuck: true, stuckDirection: { x: projectile.direction.x, z: projectile.direction.z }, stuckY: projectile.position.y } : {}),
        }, ctx.player.getColor());
      } else if (meta.icePatch && !projectile.hitSomething) {
        ctx.zones.spawn('ice', projectile.position.x, projectile.position.z, CFG.snowball.ability.radius, CFG.snowball.ability.duration, { slip: CFG.snowball.ability.slipKnockdown });
      }
    },
  });
}

// One standard throw: cooldown + ammo + projectile.
function throwOnce(ctx, options = {}) {
  if (ctx.player.getAmmoState(ctx.hand).value <= 0) return false;
  if (!ctx.player.tryAttackCooldown(ctx.hand, ctx.stats.attackInterval)) return false;
  ctx.player.useAmmo(ctx.hand);
  spawnThrow(ctx, options);
  return true;
}

// One ranged shot: same cooldown/ammo gate as a throw, then a projectile.
function shootOnce(ctx, options = {}) {
  if (ctx.player.getAmmoState(ctx.hand).value <= 0) return false;
  if (!ctx.player.tryAttackCooldown(ctx.hand, options.cooldown || ctx.stats.attackInterval || 0)) return false;
  ctx.player.useAmmo(ctx.hand);
  spawnThrow(ctx, options);
  return true;
}

export const WEAPONS = {
  // ======================== 1H MELEE ========================

  daggers: {
    onTap(ctx) {
      // A stab right after Shadow Step deals its empowered damage.
      const shadow = ctx.player.getBuff(`shadow:${ctx.hand}`) > 0;
      if (shadow) ctx.player.clearBuff(`shadow:${ctx.hand}`);
      return attack(ctx, shadow ? { stats: { ...ctx.stats, damage: ctx.stats.ability.empoweredDamage } } : {});
    },
    onHoldStart(ctx) {
      // Shadow Step: teleport behind the opponent, empowering the next stab.
      return ability(ctx, ctx.stats.ability.cooldown, () => {
        ctx.player.teleportBehind(ctx.opponent);
        ctx.player.setBuff(`shadow:${ctx.hand}`, ctx.stats.ability.empowerDuration);
        // Assassin combo: Shadow Step refills one knife.
        if (ctx.combos) ctx.combos.onShadowStep(ctx.player);
        return true;
      });
    },
  },

  swords: {
    onTap(ctx) {
      return attack(ctx);
    },
    onDoubleTap(ctx) {
      // Lunge (double-tap): a fast, distance-limited dash into a strike.
      return lunge(ctx);
    },
    onHoldStart(ctx) {
      // Block (hold): guard like a shield for 0.75s.
      const block = ctx.stats.block;
      return ability(ctx, block.cooldown, () => {
        ctx.player.setBuff(`block:${ctx.hand}`, block.window);
        return true;
      }, 'block');
    },
  },

  iceSpear: {
    onTap(ctx) {
      // Armed with Impale: throw the spear instead of a normal stab.
      if (ctx.player.getBuff(`impale:${ctx.hand}`) > 0) {
        ctx.player.clearBuff(`impale:${ctx.hand}`);
        return impaleThrow(ctx);
      }
      // A plain spear normally; a true Ice Spear only while frost-coated.
      const icy = ctx.player.getBuff(`frostCoat:${ctx.hand}`) > 0;
      return attack(ctx, icy ? {} : { stats: { ...ctx.stats, ...ctx.stats.meltedForm } });
    },
    onDoubleTap(ctx) {
      // Pierce Lunge: a precise intercept - on a miss the spear sticks in the wall.
      return interceptDash(ctx);
    },
    onHoldStart(ctx) {
      // Impale Throw: arm the next tap to throw the spear.
      const impale = ctx.stats.impale;
      return ability(ctx, impale.cooldown, () => {
        ctx.player.setBuff(`impale:${ctx.hand}`, GLOBAL.buffWindow);
        return true;
      }, 'impale');
    },
  },

  hammers: {
    onTap(ctx) {
      // The Flail's light swing, with the Hammer's stronger numbers.
      return lightShove(ctx);
    },
    onDoubleTap(ctx) {
      // The Flail's medium swing, with the Hammer's stronger numbers.
      return mediumShove(ctx);
    },
    onHoldStart(ctx) {
      // Ground Pound: crush the floor on the slam's impact frame.
      return ability(ctx, ctx.stats.ability.cooldown, () => {
        return attack(ctx, {
          stats: { ...ctx.stats, attackInterval: 0.45, damage: 0, onHit: {} },
          meta: {
            slam: true,
            damageOverride: 0,
            onImpact: () => {
              const abilityStats = ctx.stats.ability;
              const dx = ctx.opponent.root.position.x - ctx.player.root.position.x;
              const dz = ctx.opponent.root.position.z - ctx.player.root.position.z;
              const distance = Math.hypot(dx, dz);
              // Only in front of the fighter.
              const facing = Math.atan2(dx, dz) - ctx.player.root.rotation.y;
              const angle = Math.atan2(Math.sin(facing), Math.cos(facing));
              const inFront = Math.abs(angle) <= Math.PI / 2;

              if (ctx.burst) ctx.burst(ctx.player.root.position.x, ctx.player.root.position.z, 0xffc86a);
              // A permanent crack where the hammer struck the floor.
              if (ctx.crack) {
                const ix = ctx.player.root.position.x + Math.sin(ctx.player.root.rotation.y) * 0.8;
                const iz = ctx.player.root.position.z + Math.cos(ctx.player.root.rotation.y) * 0.8;
                ctx.crack(ix, iz);
              }
              if (inFront && distance <= abilityStats.radius + GLOBAL.playerRadius) {
                // Full crush up close, a lighter shockwave farther out.
                const damage = distance <= abilityStats.innerRadius + GLOBAL.playerRadius
                  ? abilityStats.damage
                  : abilityStats.outerDamage;
                ctx.opponent.takeDamage(damage);
                // Coatings on the hammer carry into the ability, like a normal hit.
                applyCoatings(ctx.player, ctx.opponent, ctx.hand);
                ctx.opponent.applyControl('knockdown', abilityStats.knockdown);
                ctx.onDamage({ position: ctx.opponent.chestPosition(), amount: damage });
              }
            },
          },
        });
      });
    },
  },

  meleeAxe: {
    onTap(ctx) {
      // Armed by the hold: hurl the spinning axe instead of swinging.
      if (ctx.player.getBuff(`axeThrow:${ctx.hand}`) > 0) {
        ctx.player.clearBuff(`axeThrow:${ctx.hand}`);
        return executeThrow(ctx);
      }
      return attack(ctx);
    },
    onDoubleTap(ctx) {
      // Execute: a fast spinning cleave that sweeps all around. It advances
      // while spinning, so its hit check follows the fighter (sweep) instead
      // of only covering the spot where it started.
      return ability(ctx, ctx.stats.ability.cooldown, () =>
        attack(ctx, {
          stats: { ...ctx.stats, attackInterval: ctx.stats.spinSwing.attackInterval, damage: ctx.stats.ability.damage },
          meta: { circle: true, spin: true, sweep: true, damageOverride: ctx.stats.ability.damage, advance: ctx.stats.spinSwing.advanceSpeed },
        })
      );
    },
    onHoldStart(ctx) {
      // Arm the throw: the next tap flings the spinning axe.
      const axeThrow = ctx.stats.throwAbility;
      return ability(ctx, axeThrow.cooldown, () => {
        ctx.player.setBuff(`axeThrow:${ctx.hand}`, GLOBAL.buffWindow);
        return true;
      }, 'axeThrow');
    },
  },

  torch: {
    onTap(ctx) {
      return attack(ctx);
    },
    onDoubleTap(ctx) {
      // Throw: the torch arcs to where the opponent stands right now - a
      // predicted spot. It does not home in, so they can walk away.
      return ability(ctx, ctx.stats.throw.cooldown, () => {
        const from = new THREE.Vector3(ctx.player.root.position.x, GLOBAL.chestHeight, ctx.player.root.position.z);
        const target = new THREE.Vector3(ctx.opponent.root.position.x, 0, ctx.opponent.root.position.z);

        // Lead a moving opponent (fixed at launch, never homing).
        const opponentVelocity = ctx.opponent.getVelocity();
        const rawDistance = Math.hypot(target.x - from.x, target.z - from.z) || 1;
        const leadTime = rawDistance / (GAME_CONFIG.projectileSpeeds.torch || 15);
        target.x += opponentVelocity.x * leadTime;
        target.z += opponentVelocity.z * leadTime;

        const distance = Math.hypot(target.x - from.x, target.z - from.z);
        if (distance > ctx.stats.throw.range) {
          target.x = from.x + ((target.x - from.x) / distance) * ctx.stats.throw.range;
          target.z = from.z + ((target.z - from.z) / distance) * ctx.stats.throw.range;
        }

        const dropPatch = (x, z) => ctx.zones.spawn('fire', x, z, ctx.stats.throw.firePatchRadius, ctx.stats.throw.firePatchDuration);

        ctx.projectiles.spawn({
          type: 'torch',
          owner: ctx.player,
          from,
          targetPoint: target,
          gravity: true,
          stats: ctx.stats,
          color: ctx.player.getOutlineColor(),
          maxDistance: ctx.stats.throw.range, // the throw reaches 12 m, not the melee range
          resolve: (hit) => {
            hit.applyEffect('burn');
            dropPatch(hit.root.position.x, hit.root.position.z);
          },
          onLand: (projectile) => dropPatch(projectile.position.x, projectile.position.z),
        });

        // The hand is empty until the patch dies down.
        ctx.player.dropHand(ctx.hand, ctx.stats.throw.firePatchDuration);
        return true;
      }, 'throw');
    },
    onHoldStart(ctx) {
      // Ignite the other weapon: its melee hits also apply Burn.
      const other = otherHand(ctx.hand);
      const otherId = ctx.loadout[other];
      const otherStats = otherId ? CFG[otherId] : null;
      if (!otherStats || otherStats.category !== 'melee') return false;
      return ability(ctx, ctx.stats.ability.cooldown, () => {
        ctx.player.setBuff(`ignite:${other}`, ctx.stats.ability.duration);
        return true;
      });
    },
  },

  flail: {
    onTap(ctx) {
      const wrecking = ctx.player.getBuff(`wrecking:${ctx.hand}`) > 0;

      // Hold-armed smash: heavy damage and a big backward launch.
      if (wrecking) {
        const started = attack(ctx, {
          stats: { ...ctx.stats, damage: ctx.stats.ability.heavyDamage, onHit: {} },
          meta: { wrecking: true },
        });
        if (started) ctx.player.clearBuff(`wrecking:${ctx.hand}`);
        return started;
      }

      // Tap: fast swing with a small sideways shove.
      return lightShove(ctx);
    },
    onDoubleTap(ctx) {
      // Double-tap: medium swing that knocks backward; a wall knocks them down.
      return mediumShove(ctx);
    },
    onHoldStart(ctx) {
      // Wrecking Ball: arms the next tap as a heavy smash.
      return ability(ctx, ctx.stats.ability.cooldown, () => {
        ctx.player.setBuff(`wrecking:${ctx.hand}`, GLOBAL.buffWindow);
        return true;
      });
    },
  },

  mudStick: {
    onTap(ctx) {
      return attack(ctx);
    },
    onHoldStart(ctx) {
      // Coat the other weapon in poison (its melee hits only).
      const other = otherHand(ctx.hand);
      const otherId = ctx.loadout[other];
      const otherStats = otherId ? CFG[otherId] : null;
      if (!otherStats || otherStats.category !== 'melee') return false;
      return ability(ctx, ctx.stats.coat.cooldown, () => {
        ctx.player.setBuff(`poisonCoat:${other}`, ctx.stats.coat.duration);
        return true;
      }, 'poisonCoat');
    },
    onDoubleTap(ctx) {
      // Mud Slap: fling a glob that becomes a slippery puddle. Moving through
      // it makes you slip and fall; standing still is safe.
      return ability(ctx, ctx.stats.ability.cooldown, () => {
        const from = new THREE.Vector3(ctx.player.root.position.x, GLOBAL.chestHeight, ctx.player.root.position.z);
        const target = new THREE.Vector3(ctx.opponent.root.position.x, 0, ctx.opponent.root.position.z);

        // Lead the target so the glob lands where they are heading.
        const velocity = ctx.opponent.getVelocity();
        const rawDistance = Math.hypot(target.x - from.x, target.z - from.z) || 1;
        const lead = rawDistance / (GAME_CONFIG.projectileSpeeds.mudGlob || 18);
        target.x += velocity.x * lead;
        target.z += velocity.z * lead;

        const distance = Math.hypot(target.x - from.x, target.z - from.z);
        if (distance > ctx.stats.ability.range) {
          target.x = from.x + ((target.x - from.x) / distance) * ctx.stats.ability.range;
          target.z = from.z + ((target.z - from.z) / distance) * ctx.stats.ability.range;
        }

        const dropPuddle = (x, z) => ctx.zones.spawn('mud', x, z, ctx.stats.ability.puddleRadius, ctx.stats.ability.puddleDuration, {
          knockdown: ctx.stats.ability.knockdown,
          poison: ctx.stats.ability.puddlePoison,
        });

        ctx.projectiles.spawn({
          type: 'mudGlob',
          owner: ctx.player,
          from,
          targetPoint: target,
          gravity: true,
          color: ctx.player.getOutlineColor(),
          resolve: (hit) => dropPuddle(hit.root.position.x, hit.root.position.z),
          onLand: (projectile) => dropPuddle(projectile.position.x, projectile.position.z),
        });
        return true;
      });
    },
  },

  chakram: {
    onTap(ctx) {
      // It's in the wall or on the floor: you must pick it up first.
      if ((ctx.player.getBuff(`disarm:${ctx.hand}`) || 0) > 0) {
        ctx.player.setNotice('Pick up your Chakram');
        return false;
      }
      // Ricochet armed by the hold: throwing the chakram makes it bounce.
      if (ctx.player.getBuff(`chakramRic:${ctx.hand}`) > 0) {
        ctx.player.clearBuff(`chakramRic:${ctx.hand}`);
        const threw = throwOnce(ctx, {
          type: 'chakram', pickup: true, radius: 0.11,
          damage: ctx.stats.ricochet.damage,
          bonusPerBounce: ctx.stats.ricochet.bonusPerBounce,
          precision: ctx.stats.ricochet.precision,
          speed: ctx.stats.ricochet.speed,
          bounces: ctx.stats.ricochet.bounces,
          life: 10, escalate: true, seek: true,
          meta: { stickToWall: true },
        });
        if (threw) ctx.player.dropHand(ctx.hand);
        return threw;
      }
      return attack(ctx);
    },
    onDoubleTap(ctx) {
      // Throw: a heavy chakram toss. It leaves your hand until retrieved.
      const t = ctx.stats.throwAttack;
      return ability(ctx, t.cooldown, () => {
        const threw = throwOnce(ctx, {
          type: 'chakram', pickup: true, radius: 0.11, damage: t.damage,
          onHit: { bleed: t.bleed },
          bury: { onHitStacks: t.bleed, onHitDuration: 3, pullStacks: 3, pullDuration: 2, offset: 0.3, pullReturn: true },
          meta: { stickToWall: true },
        });
        if (threw) ctx.player.dropHand(ctx.hand);
        return threw;
      }, 'chakramThrow');
    },
    onHoldStart(ctx) {
      // Ricochet: the next throw bounces, speeding up and growing stronger.
      return ability(ctx, ctx.stats.ricochet.cooldown, () => {
        ctx.player.setBuff(`chakramRic:${ctx.hand}`, GLOBAL.buffWindow);
        return true;
      }, 'chakramRicochet');
    },
  },

  spikedShield: {
    onTap(ctx) {
      // Block: a 2s frontal guard (the other hand is pinned meanwhile).
      // Projectiles that hit the guard now fly back at the opponent.
      if (!ctx.player.tryCooldown(ctx.hand, ctx.stats.block.cooldown, 'block')) return false;
      ctx.player.setBuff(`block:${ctx.hand}`, ctx.stats.block.window);
      if (ctx.audio) ctx.audio.ability();
      if (ctx.burst) ctx.burst(ctx.player.root.position.x, ctx.player.root.position.z, 0xffc86a);
      return true;
    },
    onDoubleTap(ctx) {
      // Attack: the normal shield swing.
      return attack(ctx);
    },
    onHoldStart(ctx) {
      // Shield Bash: a steerable dash at the opponent. The 8 s cooldown
      // starts when the bash ends, not when it begins.
      const bash = ctx.stats.shieldBash;
      if (ctx.player.getCooldownFor(ctx.hand, 'shieldBash') > 0) return false;

      const dx = ctx.opponent.root.position.x - ctx.player.root.position.x;
      const dz = ctx.opponent.root.position.z - ctx.player.root.position.z;
      const length = Math.hypot(dx, dz) || 1;
      // Full length: the bash only stops when it hits something.
      const distance = bash.dashDistance;

      return ctx.player.startDash(
        { x: dx / length, z: dz / length },
        distance,
        bash.dashSpeed * (1 + bash.speedBonus),
        () => {
          // The cooldown starts once the bash is over.
          ctx.player.setCooldown(ctx.hand, bash.cooldown, 'shieldBash');

          // Hit check: the opponent must be within the slam's reach.
          const reach = ctx.stats.range + GLOBAL.playerRadius + 0.5;
          const distanceNow = Math.hypot(
            ctx.opponent.root.position.x - ctx.player.root.position.x,
            ctx.opponent.root.position.z - ctx.player.root.position.z
          );
          if (distanceNow > reach) return;

          // Turning during the bash weakens the slam.
          const turnPenalty = ctx.player.getDashTurnPenalty ? ctx.player.getDashTurnPenalty() : 0;
          const damage = bash.damage * (1 - turnPenalty);
          ctx.opponent.takeDamage(damage, 'direct', { attackInterval: ctx.stats.attackInterval });
          ctx.opponent.applyEffect('bleed', { stacks: bash.bleed });
          // Slamming them into a wall stuns them.
          ctx.opponent.applyKnockback(ctx.player.root.position, bash.knockback, { wallStun: bash.wallStun });
          ctx.onDamage({ target: ctx.opponent, amount: damage, position: ctx.opponent.chestPosition() });
        },
        { steer: true }
      );
    },
  },

  whip: {
    onTap(ctx) {
      // The regular lash: a very fast crack. The bleed rides on onHit.
      return attack(ctx);
    },
    onDoubleTap(ctx) {
      // Tangle: wrap the whip around them. You're rooted too, but only the
      // whip hand is locked - your other weapon stays usable - and the target
      // takes half damage for the duration.
      const tangle = ctx.stats.tangle;
      if (distanceBetween(ctx.player, ctx.opponent) > ctx.stats.range) return false;
      return ability(ctx, tangle.cooldown, () => {
        // Forced: stun protection can't shrug the tangle off.
        const tangled = ctx.opponent.applyControl('tangled', tangle.duration, true);
        // You are only rooted if the opponent is actually tangled.
        if (tangled) ctx.player.applyControl('rooted', tangle.duration);
        ctx.player.disarmHand(ctx.hand, tangle.duration); // the whip is busy
        if (tangled) {
          ctx.opponent.setBuff('tangleGuard', tangle.duration);
          ctx.opponent.disturb(); // it interrupts what they were doing
          if (ctx.tangleVisual) ctx.tangleVisual(ctx.opponent, tangle.duration);
        }
        return true;
      }, 'tangle');
    },
    onHoldStart(ctx) {
      // Disarm: the opponent drops the weapon they are swinging (both hands
      // for a 2H weapon) and must pick it up again. The whip's own range
      // limits it - you can't snap a weapon you can't reach.
      if (distanceBetween(ctx.player, ctx.opponent) > ctx.stats.range) return false;
      return ability(ctx, ctx.stats.ability.cooldown, () => {
        const attacking = ctx.opponent.getAttackingHands();
        const hands = attacking.length ? attacking : ['right'];
        const dropped = new Set();

        for (const hand of hands) {
          const weaponId = ctx.opponent.getHandWeaponId(hand);
          if (!weaponId || dropped.has(weaponId)) continue;
          dropped.add(weaponId);

          const stats = GAME_CONFIG.weapons[weaponId];
          const lockHands = stats && stats.hands === 2 ? ['left', 'right'] : [hand];
          for (const locked of lockHands) ctx.opponent.disarmHand(locked, 999);
          ctx.opponent.disturb(); // a disarm interrupts attacks and abilities

          if (!alreadyDropped(ctx.pickups, ctx.opponent, weaponId)) ctx.pickups.spawn(ctx.opponent.root.position.x, ctx.opponent.root.position.z, {
            hand: lockHands[0],
            hands: lockHands,
            weaponId,
            owner: ctx.opponent,
            restore: true,
            delay: ctx.stats.ability.pickupDelay,
          }, ctx.opponent.getColor());
        }
        return true;
      });
    },
  },

  // ======================= 1-HANDED THROWING / RANGED =======================

  throwingKnives: {
    onTap(ctx) {
      return throwOnce(ctx, { type: 'knife' });
    },
    onHoldStart(ctx) {
      // Knife Fan: one knife always becomes five. The count never depends on
      // how much ammo is left; only the middle knife drops a pickup.
      const fan = ctx.stats.ability;
      return ability(ctx, fan.cooldown, () => {
        if (ctx.player.getAmmoState(ctx.hand).value <= 0) return false;
        if (!ctx.player.tryAttackCooldown(ctx.hand, ctx.stats.attackInterval)) return false;

        const spread = (fan.spreadAngle * Math.PI) / 180;
        const middle = Math.floor(fan.count / 2);
        for (let i = 0; i < fan.count; i += 1) {
          const offset = fan.count === 1 ? 0 : -spread / 2 + (spread * i) / (fan.count - 1);
          spawnThrow(ctx, { type: 'knife', angleOffset: offset, noPickup: i !== middle, pierce: true });
        }
        // The whole fan comes from one knife.
        ctx.player.useAmmo(ctx.hand);
        return true;
      }, 'knifeFan');
    },
  },

  shurikens: {
    onTap(ctx) {
      const pin = ctx.player.getBuff(`pin:${ctx.hand}`) > 0;
      if (pin) ctx.player.clearBuff(`pin:${ctx.hand}`);
      return throwOnce(ctx, { type: 'shuriken', pickup: true, radius: 0.11, meta: pin ? { pin: true } : {} });
    },
    onHoldStart(ctx) {
      return ability(ctx, ctx.stats.ability.cooldown, () => {
        ctx.player.setBuff(`pin:${ctx.hand}`, GLOBAL.buffWindow);
        return true;
      });
    },
  },

  snowball: {
    onTap(ctx) {
      // Auto-aims exactly at the opponent's predicted spot.
      return throwOnce(ctx, { type: 'snowball', gravity: true, radius: 0.14, perfectAim: true });
    },
    onDoubleTap(ctx) {
      // Double-tap: throw the snowball as an ice patch (its own cooldown).
      return ability(ctx, ctx.stats.ability.cooldown, () => {
        if (ctx.player.getAmmoState(ctx.hand).value <= 0) return false;
        ctx.player.useAmmo(ctx.hand);
        spawnThrow(ctx, { type: 'snowball', gravity: true, radius: 0.14, meta: { icePatch: true } });
        return true;
      }, 'icePatch');
    },
    onHoldStart(ctx) {
      // Hold: frost the other weapon - frost works on every weapon.
      const other = otherHand(ctx.hand);
      const otherId = ctx.loadout[other];
      if (!otherId) return false;
      return ability(ctx, CFG.iceSpear.frostCoat.cooldown, () => {
        ctx.player.setBuff(`frostCoat:${other}`, CFG.iceSpear.frostCoat.duration);
        return true;
      }, 'frostCoat');
    },
  },

  blowDart: {
    onTap(ctx) {
      const sleep = ctx.player.getBuff(`sleepDart:${ctx.hand}`) > 0;
      if (sleep) ctx.player.clearBuff(`sleepDart:${ctx.hand}`);
      return throwOnce(ctx, { type: 'dart', radius: 0.06, meta: sleep ? { sleep: true } : {} });
    },
    onHoldStart(ctx) {
      return ability(ctx, ctx.stats.ability.cooldown, () => {
        // Armed for a while: the next dart is a sleep dart.
        ctx.player.setBuff(`sleepDart:${ctx.hand}`, ctx.stats.ability.armDuration);
        return true;
      });
    },
  },

  // ======================== 2-HANDED =========================
  // A 2H weapon fills both hands: one loadout slot holds it, the other is empty.

  greatsword: {
    onTap(ctx) {
      // Part of the hit turns into bleeding instead of direct damage.
      const conversion = ctx.stats.bleedConversion;
      return attack(ctx, conversion ? { meta: { bleedPortion: conversion.normal } } : {});
    },
    onDoubleTap(ctx) {
      // Amputate: hack off an arm or a leg (the victim keeps bleeding).
      const amp = ctx.stats.amputate;
      if (!amp) return false;
      return ability(ctx, amp.cooldown, () =>
        attack(ctx, {
          stats: { ...ctx.stats, damage: 0, onHit: {} },
          meta: {
            onImpact: () => {
              // Shorter reach than a normal swing (75% by default).
              const reach = (ctx.stats.range + GLOBAL.playerRadius) * (amp.rangeRatio || 1);
              const distance = Math.hypot(
                ctx.opponent.root.position.x - ctx.player.root.position.x,
                ctx.opponent.root.position.z - ctx.player.root.position.z
              );
              if (distance > reach) return;

              const limb = Math.random() < 0.5 ? 'arm' : 'leg';
              const side = Math.random() < 0.5 ? 'left' : 'right';
              ctx.opponent.takeDamage(amp.damage, 'direct');
              ctx.opponent.applyEffect('bleed', { stacks: amp.bleedStacks });
              ctx.onDamage({ target: ctx.opponent, amount: amp.damage, position: ctx.opponent.chestPosition() });

              // The limb falls off; an arm takes its weapon with it.
              const droppedWeapon = ctx.opponent.applyAmputation
                ? ctx.opponent.applyAmputation(limb, side)
                : null;
              // One pickup: the limb (and the weapon still in its hand).
              ctx.pickups.spawn(ctx.opponent.root.position.x, ctx.opponent.root.position.z, {
                limb, limbWeapon: droppedWeapon, owner: ctx.opponent, hand: side, restore: true,
                delay: amp.limbPickupDelay,
              }, ctx.opponent.getColor());

              // The butchering leaves the attacker dizzy and slowed.
              ctx.player.applyControl('dizzy', amp.selfDizzy);
              ctx.player.setBuff('ampSlow', amp.selfSlow);
            },
          },
        })
      , 'amputate');
    },
    onHoldStart(ctx) {
      // Whirlwind: a fast 3 s spin with rapid hits, then dizzy.
      // It can't start while another swing is still winding up (that would
      // eat the cooldown for nothing).
      if (ctx.player.getAttackInfo(ctx.hand)) return false;
      const whirl = ctx.stats.ability;
      const conversion = ctx.stats.bleedConversion;
      return ability(ctx, whirl.cooldown, () => {
        const started = attack(ctx, {
          stats: { ...ctx.stats, attackInterval: whirl.duration, range: whirl.range, damage: whirl.damagePerHit, onHit: {} },
          windUp: 0.3,
          duration: whirl.duration,
          meta: {
            spin: true,
            circle: true,
            spinSpeed: whirl.spinSpeed,
            damageOverride: whirl.damagePerHit,
            repeatEvery: whirl.hitEvery,
            dizzyAfter: whirl.dizzyAfter,
            ...(conversion ? { bleedPortion: conversion.whirlwind } : {}),
          },
        });
        // Spinning slows the fighter down while it lasts.
        if (started) ctx.player.setBuff('whirlSlow', whirl.duration);
        return started;
      });
    },
  },

  bow: {
    onTap(ctx) {
      // Rapid volley: five arrows in a spread, a bit less precise.
      const volley = ctx.stats.rapidVolley;
      return ability(ctx, volley.cooldown, () => {
        // Fire the arrows one by one, rapidly, in a straight line.
        for (let i = 0; i < volley.shots; i += 1) {
          const fire = () => {
            if (ctx.player.getAmmoState(ctx.hand).value <= 0) return;
            ctx.player.useAmmo(ctx.hand);
            spawnThrow(ctx, { type: 'arrow', radius: 0.05, damage: volley.damage, precision: volley.precision });
          };
          if (i === 0) fire();
          else if (ctx.schedule) ctx.schedule(fire, i * volley.interval);
        }
        return true;
      }, 'volley');
    },
    onDoubleTap(ctx) {
      // Explosive arrow: heavy on a hit, a blast where it lands on a miss.
      const boom = ctx.stats.explosiveArrow;
      return ability(ctx, boom.cooldown, () =>
        shootOnce(ctx, {
          type: 'arrow', radius: 0.05,
          damage: boom.damage,
          precision: boom.precision,
          cooldown: ctx.stats.quickShot.attackInterval,
          meta: { explosive: boom },
        })
      , 'explosive');
    },
    onHoldStart(ctx) {
      drawStarted.set(`${ctx.player.index}:${ctx.hand}`, performance.now());
      return true;
    },
    onHoldRelease(ctx) {
      // Drawn shot: 1.25-2.5 s of hold sets damage (3-6) and arrow speed.
      const key = `${ctx.player.index}:${ctx.hand}`;
      const started = drawStarted.get(key);
      drawStarted.delete(key);
      if (started === undefined) return false;

      const held = GAME_CONFIG.controls.holdForAbility + (performance.now() - started) / 1000;
      const draw = ctx.stats.draw;
      if (held < draw.minTime) return false; // too short: the shot is cancelled
      const k = Math.min(1, (held - draw.minTime) / (draw.maxTime - draw.minTime));
      const damage = draw.minDamage + (draw.maxDamage - draw.minDamage) * k;
      const speed = draw.minSpeed + (draw.maxSpeed - draw.minSpeed) * k;
      return shootOnce(ctx, {
        type: 'arrow', radius: 0.05, damage, speed, perfectAim: true,
        cooldown: ctx.stats.quickShot.attackInterval,
      });
    },
  },

  crossbow: {
    onTap(ctx) {
      return shootOnce(ctx, { type: 'bolt', radius: 0.05 });
    },
    onDoubleTap(ctx) {
      // Rope Shot: a fast hooked rope that deals damage and reels them in.
      // It has its own cooldown, so it still works while a bolt is reloading.
      const rope = ctx.stats.rope;
      return ability(ctx, rope.cooldown, () => {
        if (ctx.player.getAmmoState(ctx.hand).value <= 0) return false;
        ctx.player.useAmmo(ctx.hand);
        spawnThrow(ctx, {
          type: 'rope', radius: 0.06,
          damage: rope.damage, speed: rope.speed,
          meta: { pullToUser: rope.pullTo, yankOnMiss: true, yankSpeed: rope.missSpeed, yankKnockdown: rope.missKnockdown },
        });
        return true;
      }, 'rope');
    },
    onHoldStart(ctx) {
      // Triple Shot: three bolts in a spread, then a short reload.
      const triple = ctx.stats.ability;
      if (ctx.player.getAmmoState(ctx.hand).value <= 0) return false;
      return ability(ctx, triple.cooldown, () => {
        const spread = (triple.spreadAngle * Math.PI) / 180;
        for (const offset of [-spread / 2, 0, spread / 2]) {
          spawnThrow(ctx, { type: 'bolt', radius: 0.05, damage: triple.damagePerBolt, angleOffset: offset });
        }
        ctx.player.useAmmo(ctx.hand);
        // Loading pins you in place.
        if (!triple.canMoveWhileLoading) ctx.player.setBuff('loading', triple.loadTime);
        return true;
      });
    },
  },

  cannon: {
    onTap(ctx) {
      // A loaded weapon fires instead of the cannonball.
      const key = `${ctx.player.index}:${ctx.hand}`;
      const loaded = loadedWeapons.get(key);
      if (loaded) {
        loadedWeapons.delete(key);
        const stats = CFG[loaded.id];
        const isMeleeThrowable = MELEE_THROWABLE.has(loaded.id);
        const melee = stats.category === 'melee' && !isMeleeThrowable;
        // Melee-throwables use their throw damage instead of their melee damage.
        const baseDamage = isMeleeThrowable
          ? (stats.throwAbility
            ? stats.throwAbility.damage
            : stats.impale
              ? stats.impale.damage
              : stats.throw && stats.throw.damage ? stats.throw.damage : stats.damage)
          : stats.damage || 0;
        const bonus = melee ? ctx.stats.load.meleeBonus : isMeleeThrowable ? ctx.stats.load.meleeThrowBonus : ctx.stats.load.throwBonus;
        const damage = baseDamage * (1 + bonus);
        const from = new THREE.Vector3(ctx.player.root.position.x, GLOBAL.chestHeight, ctx.player.root.position.z);
        const target = ctx.opponent.root.position;
        const velocity = ctx.opponent.getVelocity();
        const rawDistance = Math.hypot(target.x - from.x, target.z - from.z) || 1;
        const leadFactor = GAME_CONFIG.global.projectileLead !== undefined ? GAME_CONFIG.global.projectileLead : 1;
        const leadTime = (rawDistance / 35) * leadFactor;
        const dx = target.x + velocity.x * leadTime - from.x;
        const dz = target.z + velocity.z * leadTime - from.z;
        const length = Math.hypot(dx, dz) || 1;
        ctx.projectiles.spawn({
          type: loaded.id, // each weapon keeps its own model in flight
          owner: ctx.player,
          from,
          direction: new THREE.Vector3(dx / length, 0, dz / length),
          stats,
          speed: 35,
          radius: 0.12,
          color: ctx.player.getOutlineColor(),
          maxDistance: length + 2,
          resolve: (hit) => {
            hit.takeDamage(damage, 'direct', { attackInterval: stats.attackInterval });
            // Its own status effects apply, but they are not boosted.
            applyOnHit(hit, stats.onHit, ctx.player);
            ctx.onDamage({ target: hit, amount: damage, position: hit.chestPosition() });
            // It drops wherever it hits too, back to whoever owned it.
            const dropOwner = loaded.owner || ctx.opponent;
            ctx.pickups.spawn(hit.root.position.x, hit.root.position.z, {
              hand: loaded.hand, weaponId: loaded.id, owner: dropOwner, restore: true,
              ...(CFG[loaded.id] && CFG[loaded.id].hands === 2 ? { hands: ['left', 'right'] } : {}),
              delay: ctx.stats.load.dropDelay,
            }, dropOwner.getColor());
          },
          onLand: (projectile) => {
            // It drops where it lands: its owner can take it back.
            const dropOwner = loaded.owner || ctx.opponent;
            ctx.pickups.spawn(projectile.position.x, projectile.position.z, {
              hand: loaded.hand, weaponId: loaded.id, owner: dropOwner, restore: true,
              ...(CFG[loaded.id] && CFG[loaded.id].hands === 2 ? { hands: ['left', 'right'] } : {}),
              delay: ctx.stats.load.dropDelay,
            }, dropOwner.getColor());
          },
        });
        ctx.player.applyKnockback(ctx.opponent.root.position, ctx.stats.selfKnockback);
        return true;
      }
      // Fire: a very fast heavy ball; a miss cracks the wall. The reload only
      // starts once the ball is done (hit or landed).
      if (ctx.player.getCooldownFor(ctx.hand, 'cannonReload') > 0) return false;
      spawnThrow(ctx, {
        type: 'cannonball', radius: 0.16, speed: ctx.stats.projectileSpeed, meta: { wallCrack: true },
        // A lost arm makes the heavy cannon reload twice as slowly.
        onDone: () => ctx.player.setCooldown(
          ctx.hand,
          ctx.stats.cooldown * (ctx.player.hasAmputation && ctx.player.hasAmputation('arm') ? 2 : 1),
          'cannonReload'
        ),
      });
      ctx.player.applyKnockback(ctx.opponent.root.position, ctx.stats.selfKnockback);
      return true;
    },
    onHoldStart(ctx) {
      // Load: scoop one dropped weapon to fire with the next tap.
      const key = `${ctx.player.index}:${ctx.hand}`;
      if (loadedWeapons.has(key)) return false;

      // A weapon stuck in YOU can be yanked out and loaded too.
      const stuck = ctx.projectiles.list.find((projectile) => {
        if (projectile.stickTo !== ctx.player || !projectile.stuckAttached) return false;
        if (projectile.type === 'torch' || projectile.type === 'mudStick') return false;
        const stats = CFG[projectile.type];
        return stats && (stats.category === 'melee' || stats.category === 'throwing');
      });
      if (stuck) {
        return ability(ctx, ctx.stats.load.cooldown, () => {
          armCannonLoad(ctx, key, { id: stuck.type, hand: 'right', owner: stuck.owner });
          stuck.mesh.removeFromParent();
          const index = ctx.projectiles.list.indexOf(stuck);
          if (index !== -1) ctx.projectiles.list.splice(index, 1);
          return true;
        }, 'load');
      }

      // Any throwable lying on the floor (not just the opponent's).
      const pickup = ctx.pickups.list.find((item) => {
        if (!item.data || !item.data.weaponId) return false;
        // Torch and Mud Stick can't be loaded.
        if (item.data.weaponId === 'torch' || item.data.weaponId === 'mudStick') return false;
        const stats = CFG[item.data.weaponId];
        return stats && (stats.category === 'melee' || stats.category === 'throwing');
      });
      // Nothing to load: say so and don't spend the cooldown.
      if (!pickup) {
        ctx.player.setNotice('No weapon around');
        return false;
      }
      return ability(ctx, ctx.stats.load.cooldown, () => {
        armCannonLoad(ctx, key, { id: pickup.data.weaponId, hand: pickup.data.hand, owner: pickup.data.owner });
        // The owner does NOT get it back now - only after it's fired.
        ctx.pickups.removeWhere((item) => item === pickup);
        return true;
      }, 'load');
    },
    onDoubleTap(ctx) {
      // Chain Shot: two balls in a cone around a central chain. The chain
      // wraps the target; if the balls hit a wall first, the chain lashes.
      const chain = ctx.stats.ability;
      return ability(ctx, chain.cooldown, () => {
        const from = new THREE.Vector3(ctx.player.root.position.x, GLOBAL.chestHeight, ctx.player.root.position.z);
        const target = ctx.opponent.root.position;
        const rawDistance = Math.hypot(target.x - from.x, target.z - from.z) || 1;
        const aim = Math.atan2(target.x - from.x, target.z - from.z);
        const state = { ballsHitWall: false, ballHits: [] };

        const launch = (angle, type, speed, extra) => ctx.projectiles.spawn({
          type,
          owner: ctx.player,
          from,
          direction: new THREE.Vector3(Math.sin(angle), 0, Math.cos(angle)),
          stats: ctx.stats,
          speed,
          radius: type === 'cannonball' ? 0.14 : chain.chainRadius,
          color: ctx.player.getOutlineColor(),
          // The balls fly until a wall stops them; the chain stops near the target.
          maxDistance: type === 'cannonball' ? Infinity : rawDistance + 2.5,
          ...extra,
        });

        // The two balls: they only wreck walls (the damage comes from the wrap).
        const cone = (chain.coneAngle * Math.PI) / 180;
        const balls = [];
        for (const side of [-1, 1]) {
          balls.push(launch(aim + (side * cone) / 2, 'cannonball', chain.ballSpeed, {
            resolve: (player, ball) => { ball.keepAlive = true; }, // passes through: it must reach the wall
            onLand: (ball) => {
              // Each ball cracks its own wall on impact.
              if (ctx.crack) ctx.crack(ball.position.x, ball.position.z, true);
              state.ballHits.push(1);
              if (state.ballHits.length >= 2) state.ballsHitWall = true;
            },
          }));
        }

        // The chain in the middle decides what happens.
        const chainProj = launch(aim, 'chainShot', chain.chainSpeed, {
          resolve: (hit, proj) => {
            if (proj.chainCaught) return;
            proj.chainCaught = true;
            if (state.ballsHitWall) {
              // The balls are in the walls: the chain lashes for less.
              hit.takeDamage(chain.lateChainDamage);
              ctx.onDamage({ target: hit, amount: chain.lateChainDamage, position: hit.chestPosition() });
              hit.applyKnockback(ctx.player.root.position, chain.mediumKnockback, {
                wallStun: chain.wallStun, wallDamage: chain.wallDamage,
              });
            } else if (ctx.schedule) {
              // Wrapped: the balls and chain circle them, then slam home.
              if (ctx.wrapVisual) ctx.wrapVisual(hit, chain.wrapTime, chain.trapDuration);
              // The balls are caught in the wrap: they stop flying (no wall cracks).
              ctx.schedule(() => {
                for (const ball of balls) {
                  if (!ball) continue;
                  ball.mesh.removeFromParent();
                  const idx = ctx.projectiles.list.indexOf(ball);
                  if (idx !== -1) ctx.projectiles.list.splice(idx, 1);
                }
              }, 0);
              // Halfway through the wrap their weapons start slipping out
              // (throwing weapons and the blow dart stay in their hands).
              ctx.schedule(() => {
                let slot = 0;
                for (const hand of ['left', 'right']) {
                  const id = hit.getHandWeaponId(hand);
                  const stats = id ? CFG[id] : null;
                  if (!stats || stats.category === 'throwing' || id === 'blowDart') continue;
                  // Only a weapon actually in hand can slip out - a thrown or
                  // stuck one must not spawn a duplicate.
                  if ((hit.getBuff(`disarm:${hand}`) || 0) > 0) continue;
                  const dropDelay = slot * chain.dropStagger;
                  slot += 1;
                  ctx.schedule(() => {
                    // Already dropped once: never duplicate it.
                    if (alreadyDropped(ctx.pickups, hit, id)) return;
                    hit.dropHand ? hit.dropHand(hand) : hit.disarmHand(hand, 999);
                    ctx.pickups.spawn(hit.root.position.x, hit.root.position.z, {
                      hand,
                      weaponId: id,
                      owner: hit,
                      restore: true,
                      // A 2H weapon only comes back when both hands grab it.
                      ...(stats.hands === 2 ? { hands: ['left', 'right'] } : {}),
                      // Locked until 0.5s after the chain goes down.
                      delay: chain.wrapTime / 2 + chain.trapDuration + chain.pickupLock,
                    }, hit.getColor());
                  }, dropDelay);
                }
              }, chain.wrapTime / 2);
              ctx.schedule(() => {
                hit.takeDamage(chain.wrapDamage);
                ctx.onDamage({ target: hit, amount: chain.wrapDamage, position: hit.chestPosition() });
                hit.applyControl('tangled', chain.trapDuration);
                hit.disturb(); // the chain interrupts what they were doing
              }, chain.wrapTime);
            }
          },
        });
        // The chain spans the two balls (drawn between them in the update).
        chainProj.chainBalls = balls;

        // The chain shot kicks you back a bit harder than a normal shot.
        ctx.player.applyKnockback(ctx.opponent.root.position, chain.selfKnockback);
        ctx.player.tryAttackCooldown(ctx.hand, chain.reloadAfter);
        return true;
      }, 'chainShot');
    },
  },

  scythe: {
    onTap(ctx) {
      // Normal sweep. A landed hit feeds the user bonus health (handled in
      // resolveSwing from stats.bonusHealthOnHit).
      return attack(ctx);
    },
    onDoubleTap(ctx) {
      // Scythe Throw: hurl it at the predicted spot. It passes THROUGH the
      // opponent, bounces off a wall and flies back toward where you are
      // heading. If it misses you, it sticks in the wall until you pick it up.
      const throwCfg = ctx.stats.doubleTap;
      return ability(ctx, throwCfg.cooldown, () => {
        const from = new THREE.Vector3(ctx.player.root.position.x, GLOBAL.chestHeight, ctx.player.root.position.z);
        const target = ctx.opponent.root.position;
        const velocity = ctx.opponent.getVelocity();
        const rawDistance = Math.hypot(target.x - from.x, target.z - from.z) || 1;
        const leadTime = rawDistance / throwCfg.speed;
        const dx = target.x + velocity.x * leadTime - from.x;
        const dz = target.z + velocity.z * leadTime - from.z;
        const length = Math.hypot(dx, dz) || 1;
        ctx.projectiles.spawn({
          type: 'scythe',
          owner: ctx.player,
          from,
          direction: new THREE.Vector3(dx / length, 0, dz / length),
          stats: ctx.stats,
          speed: throwCfg.speed,
          radius: throwCfg.radius,
          hitLength: throwCfg.hitLength || 0,
          spinRate: 18,
          color: ctx.player.getOutlineColor(),
          maxDistance: Infinity,
          bounces: 1,          // one wall bounce...
          seekOwner: true,     // ...then it comes back to where you are heading
          // Caught on the way back: the scythe is in your hands again.
          onReturn: () => {
            for (const side of ['left', 'right']) ctx.player.clearBuff(`disarm:${side}`);
          },
          // Missed you: it stays stuck in the wall as a pickup.
          onLand: (projectile) => {
            const pos = projectile.position;
            const bounds = ctx.bounds;
            const atWall = bounds
              ? Math.abs(pos.x) > bounds.halfWidth - 1 || Math.abs(pos.z) > bounds.halfDepth - 1
              : false;
            ctx.pickups.spawn(pos.x, pos.z, {
              hand: ctx.hand, hands: ['left', 'right'], weaponId: 'scythe',
              owner: ctx.player, restore: true,
              ...(atWall ? { stuck: true, stuckDirection: { x: projectile.direction.x, z: projectile.direction.z }, stuckY: pos.y } : {}),
            }, ctx.player.getColor());
          },
          resolve: (hit, projectile) => {
            hit.takeDamage(throwCfg.damage, 'direct', { attackInterval: ctx.stats.attackInterval });
            if (throwCfg.soulDrain) hit.applyEffect('soulDrain');
            ctx.onDamage({ target: hit, amount: throwCfg.damage, position: hit.chestPosition() });
            // Passes straight through the opponent (no sticking).
            projectile.keepAlive = true;
          },
        });
        // The scythe leaves both hands until it comes back (or is picked up).
        for (const side of ['left', 'right']) ctx.player.dropHand(side);
        return true;
      }, 'scytheThrow');
    },
    onHoldStart(ctx) {
      // Soul Aura: spend all bonus health on a draining aura around you.
      const hold = ctx.stats.hold;
      if (ctx.player.getBonusHealth() < hold.minBonusHealth) {
        ctx.player.setNotice('No bonus health');
        return false;
      }
      return ability(ctx, hold.cooldown, () => {
        // The aura does not spend the bonus health up front: it burns it
        // while it runs (0.1 = 1 s) and stops when there is none left.
        // Its bubble starts at the minimum size and grows with bonus health.
        ctx.player.startSoulAura();
        return true;
      }, 'soulAura');
    },
  },

  fistsAndKicks: {
    onTap(ctx) {
      const combo = ctx.stats.combo;
      const state = getFistCombo(ctx.player);
      // A stale combo resets after a pause.
      if (performance.now() - state.last > combo.window * 1000) state.count = 0;

      // After the 10th hit the next wind-up is long and leaves you dizzy.
      if (state.finisher) {
        const started = attack(ctx, { windUp: combo.finisher.nextWindUp, meta: { fistCombo: true } });
        if (started) {
          state.finisher = false;
          ctx.player.applyControl('dizzy', combo.finisher.dizzy);
        }
        return started;
      }
      return attack(ctx, { windUp: ctx.stats.windUp, meta: { fistCombo: true } });
    },
    onDoubleTap(ctx) {
      // Explosive kick: a quick flying kick with a medium knockback.
      const kick = ctx.stats.kick;
      if (ctx.player.getCooldownFor(ctx.hand, 'kick') > 0) return false;
      ctx.player.setCooldown(ctx.hand, kick.cooldown, 'kick');
      return attack(ctx, {
        stats: { ...ctx.stats, damage: kick.damage, onHit: {}, attackInterval: 0.3 },
        windUp: 0.1,
        meta: { kick: true, backKnock: kick.knockback, wallStun: kick.wallStun },
      });
    },
    onHoldStart(ctx) {
      // Battle Fury: charge first, then 10 s of buffs; the cooldown starts after.
      const fury = ctx.stats.fury;
      if (ctx.player.getCooldownFor(ctx.hand, 'fury') > 0) return false;
      if (ctx.player.getBuff('fistFury') > 0 || ctx.player.getBuff('furyCharging') > 0) return false;
      ctx.player.setBuff('furyCharging', fury.chargeTime);
      ctx.schedule(() => {
        ctx.player.setBuff('fistFury', fury.duration);
        // The ability (not Bob's frenzy passive) also halves the slide
        // cooldown and auto-dodges incoming hits.
        ctx.player.setBuff('furySlide', fury.duration);
        ctx.schedule(() => ctx.player.setCooldown(ctx.hand, fury.cooldown, 'fury'), fury.duration);

        // The activation stomp cracks the floor and launches anyone nearby.
        if (ctx.crack) ctx.crack(ctx.player.root.position.x, ctx.player.root.position.z);
        if (ctx.burst) ctx.burst(ctx.player.root.position.x, ctx.player.root.position.z, 0xff8a4d);
        const dx = ctx.opponent.root.position.x - ctx.player.root.position.x;
        const dz = ctx.opponent.root.position.z - ctx.player.root.position.z;
        if (Math.hypot(dx, dz) <= (fury.stompRadius || 2.5) + GLOBAL.playerRadius) {
          ctx.opponent.takeDamage(fury.stompDamage || 0, 'direct');
          ctx.opponent.applyKnockback(ctx.player.root.position, EFFECTS.knockback.heavy);
          ctx.opponent.applyControl('stunned', fury.stompStun || 1.5);
          ctx.onDamage({ target: ctx.opponent, amount: fury.stompDamage || 0, position: ctx.opponent.chestPosition() });
        }
      }, fury.chargeTime);
      return true;
    },
  },

  potion: {
    onTap(ctx) {
      // Throw the potion; it leaves a puddle where it lands.
      const ammo = ctx.player.getAmmoState(ctx.hand);
      if (ammo.value <= 0) {
        ctx.player.setNotice('Potion reloading');
        return false;
      }
      if (!ctx.player.tryAttackCooldown(ctx.hand, ctx.stats.attackInterval)) return false;
      ctx.player.useAmmo(ctx.hand);

      const from = new THREE.Vector3(ctx.player.root.position.x, GLOBAL.chestHeight, ctx.player.root.position.z);
      const target = new THREE.Vector3(ctx.opponent.root.position.x, 0, ctx.opponent.root.position.z);
      const velocity = ctx.opponent.getVelocity();
      const rawDistance = Math.hypot(target.x - from.x, target.z - from.z) || 1;
      const lead = rawDistance / (ctx.stats.throwSpeed || 16);
      target.x += velocity.x * lead;
      target.z += velocity.z * lead;

      const puddle = ctx.stats.puddle;
      // The kind shown in the held flask is the one thrown; then a new one brews.
      const kind = (ctx.player.getPotionKind && ctx.player.getPotionKind(ctx.hand))
        || puddle.kinds[Math.floor(Math.random() * puddle.kinds.length)];
      const color = puddle.colors[kind] || '#5fd35f';
      if (ctx.player.setPotionKind) {
        ctx.player.setPotionKind(ctx.hand, puddle.kinds[Math.floor(Math.random() * puddle.kinds.length)]);
      }
      const dropPuddle = (x, z) => {
        ctx.zones.spawn('witchPotion', x, z, puddle.radius, kind === 'stun' ? puddle.stunDuration : puddle.duration, {
          kind, damage: puddle.damage, color,
        });
      };

      ctx.projectiles.spawn({
        type: 'potion', owner: ctx.player, from, targetPoint: target, gravity: true, color, meta: { potionColor: color },
        resolve: (hit) => dropPuddle(hit.root.position.x, hit.root.position.z),
        onLand: (projectile) => dropPuddle(projectile.position.x, projectile.position.z),
      });
      return true;
    },
    onDoubleTap(ctx) {
      // Broom flight: only while holding the wand + potion combo.
      return ctx.player.startBroomFlight ? ctx.player.startBroomFlight() : false;
    },
    onHoldStart(ctx) {
      // Drink a random buff and hurl the empty bottle. Its own cooldown, so it
      // works during the potion's reload.
      const drink = ctx.stats.drink;
      return ability(ctx, drink.cooldown, () => {
        const option = drink.options[Math.floor(Math.random() * drink.options.length)];
        ctx.player.setBuff(`potion:${option.id}`, drink.duration);
        ctx.player.setBuff('drinking', 0.5); // drinking animation
        ctx.player.setNotice(`Drank: (${option.label.replace(/\s*[+-].*$/, '')}) ${drink.duration}s`);

        // The empty bottle flies at the opponent's predicted spot.
        const from = new THREE.Vector3(ctx.player.root.position.x, GLOBAL.chestHeight, ctx.player.root.position.z);
        const target = new THREE.Vector3(ctx.opponent.root.position.x, 0, ctx.opponent.root.position.z);
        const velocity = ctx.opponent.getVelocity();
        const rawDistance = Math.hypot(target.x - from.x, target.z - from.z) || 1;
        const lead = rawDistance / 16;
        target.x += velocity.x * lead;
        target.z += velocity.z * lead;

        ctx.projectiles.spawn({
          type: 'emptyBottle', owner: ctx.player, from, targetPoint: target, gravity: true,
          resolve: (hit) => {
            hit.takeDamage(drink.emptyBottleDamage, 'direct');
            hit.applyControl('stunned', drink.emptyBottleStun);
          },
        });
        return true;
      }, 'drink');
    },
  },

  wand: {
    onTap(ctx) {
      // Shock bolt: a DoT that never stops the opponent's attacks.
      const shock = ctx.stats.shock;
      if (!ctx.player.tryCooldown(ctx.hand, shock.cooldown, 'shockBolt')) return false;
      const from = new THREE.Vector3(ctx.player.root.position.x, GLOBAL.chestHeight, ctx.player.root.position.z);
      const target = new THREE.Vector3(ctx.opponent.root.position.x, 0, ctx.opponent.root.position.z);
      const velocity = ctx.opponent.getVelocity();
      const rawDistance = Math.hypot(target.x - from.x, target.z - from.z) || 1;
      const lead = rawDistance / (ctx.stats.boltSpeed || 26);
      target.x += velocity.x * lead;
      target.z += velocity.z * lead;
      const dx = target.x - from.x;
      const dz = target.z - from.z;
      const length = Math.hypot(dx, dz) || 1;
      ctx.projectiles.spawn({
        type: 'wandBolt', owner: ctx.player, from,
        direction: new THREE.Vector3(dx / length, 0, dz / length),
        speed: ctx.stats.boltSpeed, radius: 0.08, color: 0xffe066, homing: true,
        maxDistance: ctx.stats.range,
        resolve: (hit) => {
          hit.applyEffect('shock', { damagePerSecond: shock.damagePerSecond, duration: shock.duration, breakIce: true });
          // A crackling yellow burst where it lands.
          if (ctx.burst) ctx.burst(hit.root.position.x, hit.root.position.z, 0xffe066);
          ctx.onDamage({ target: hit, amount: 0, position: hit.chestPosition(), type: 'shock' });
        },
      });
      return true;
    },
    onDoubleTap(ctx) {
      // Hard ice: a short freeze, long frost and a biting DoT.
      const spell = ctx.stats.freezeSpell;
      return ability(ctx, spell.cooldown, () => {
        const from = new THREE.Vector3(ctx.player.root.position.x, GLOBAL.chestHeight, ctx.player.root.position.z);
        const target = new THREE.Vector3(ctx.opponent.root.position.x, 0, ctx.opponent.root.position.z);
        const velocity = ctx.opponent.getVelocity();
        const rawDistance = Math.hypot(target.x - from.x, target.z - from.z) || 1;
        const lead = rawDistance / 26;
        target.x += velocity.x * lead;
        target.z += velocity.z * lead;
        const dx = target.x - from.x;
        const dz = target.z - from.z;
        const length = Math.hypot(dx, dz) || 1;
        ctx.projectiles.spawn({
          type: 'wandSpell', owner: ctx.player, from,
          direction: new THREE.Vector3(dx / length, 0, dz / length),
          speed: 24, radius: 0.1, color: 0x7fd8f0, homing: true,
          maxDistance: ctx.stats.range,
          resolve: (hit) => {
            hit.applyControl('frozen', spell.freezeDuration);
            hit.applyEffect('frost', { duration: spell.frostDuration });
            hit.applyEffect('frostbite', { damagePerSecond: spell.damagePerSecond, duration: spell.frostDuration });
            // Encased in hard ice: a new hit or status shatters it.
            if (hit.applyHardIce) hit.applyHardIce(spell.freezeDuration);
            ctx.onDamage({ target: hit, amount: 0, position: hit.chestPosition(), type: 'frost' });
          },
        });
        return true;
      }, 'freezeSpell');
    },
    onHoldStart(ctx) {
      // Lightning storm: a 1 s charge, then every second a wave of bolts -
      // 1 at 80% of the predicted spot and 2 at random places. Each area
      // warns, strikes and lingers (it can hit the caster too).
      const storm = ctx.stats.storm;
      // Its cooldown only starts when the storm is done - so also refuse a
      // second storm while one is still running.
      if (ctx.player.getCooldownFor(ctx.hand, 'storm') > 0) return false;
      if (ctx.player.getBuff('stormActive') > 0) return false;
      ctx.player.setBuff('stormActive', storm.chargeTime + storm.ticks * storm.strikeEvery + 0.1);
      // Shoot a bolt into the sky to call the storm down.
      if (ctx.player.castStormBolt) ctx.player.castStormBolt();
      {
        ctx.schedule(() => {
          for (let tick = 0; tick < storm.ticks; tick += 1) {
            ctx.schedule(() => {
              for (let bolt = 0; bolt < storm.boltsPerTick; bolt += 1) {
                let x;
                let z;
                if (bolt === 0) {
                  // 80% of the way to the predicted spot.
                  const target = ctx.opponent.root.position;
                  const velocity = ctx.opponent.getVelocity();
                  const lead = 0.5;
                  x = target.x + velocity.x * lead * storm.aimPrecision;
                  z = target.z + velocity.z * lead * storm.aimPrecision;
                } else {
                  // Wild bolts: they can hit the caster too.
                  const bounds = ctx.bounds;
                  x = (Math.random() * 2 - 1) * (bounds.halfWidth - 1);
                  z = (Math.random() * 2 - 1) * (bounds.halfDepth - 1);
                }
                ctx.zones.spawn('lightning', x, z, storm.areaRadius, storm.warnTime + storm.areaDuration, {
                  warnTime: storm.warnTime,
                  damage: storm.damage,
                  shockDps: storm.shock.damagePerSecond, shockDuration: storm.shock.duration,
                  frostDps: storm.frost.damagePerSecond, frostDuration: storm.frost.duration,
                });
              }
            }, tick * storm.strikeEvery);
          }
        }, storm.chargeTime);
        // The cooldown starts when the storm is over.
        ctx.schedule(() => ctx.player.setCooldown(ctx.hand, storm.cooldown, 'storm'), storm.chargeTime + storm.ticks * storm.strikeEvery);
        return true;
      }
    },
  },
};

export const AVAILABLE_WEAPONS = Object.keys(WEAPONS);

// Compact summary used by the weapon-select cards.
export function describeWeapon(weaponId, pairedWith = null) {
  const source = CFG[weaponId];
  if (!source) return null;

  // The Spear is shown as its plain (melted) form: only Frost Coat turns it icy.
  const stats = weaponId === 'iceSpear'
    ? {
        ...source,
        ...source.meltedForm,
        name: 'Spear',
        // The card's ability line shows the real moves: Pierce Lunge
        // (double-tap) and Impale Throw (hold), not the melted form's leftovers.
        ability: source.ability,
        impale: source.impale,
      }
    : source;

  const effects = Object.keys(stats.onHit || {})
    .filter((key) => stats.onHit[key] && !/Duration$|NoStack$/.test(key))
    .map((key) => (key === 'bleedTotal' ? 'bleed' : key));
  const behavior = WEAPONS[weaponId] || {};

  // Not every weapon has a flat attackInterval or a single damage number
  // (the Bow draws on hold, its damage is a min-max range).
  const attackInterval = stats.attackInterval || stats.recovery || (stats.quickShot && stats.quickShot.attackInterval) || 0;
  const damage = weaponId === 'bow'
    ? `${stats.draw.minDamage}-${stats.draw.maxDamage} (hold)`
    : typeof stats.damage === 'number'
      ? stats.damage
      : stats.damage
        ? `${stats.damage.min}-${stats.damage.max}`
        : 0;

  // Which gesture does what, naming the attack and each skill with its cooldown.
  const doubleInfo = {
    torch: ['throw torch', 0],
    flail: ['medium swing', 0],
    hammers: ['medium swing', 0],
    bow: ['explosive arrow', stats.explosiveArrow ? stats.explosiveArrow.cooldown : 0],
    crossbow: ['grappling bolt', stats.rope ? stats.rope.cooldown : 0],
    meleeAxe: ['Execute', stats.ability ? stats.ability.cooldown : 0],
    swords: [stats.ability ? stats.ability.name : 'Dash', stats.ability ? stats.ability.cooldown : 0],
    spikedShield: ['attack', stats.attackInterval || 0],
    iceSpear: ['Pierce Lunge', stats.ability ? stats.ability.cooldown : 0],
    chakram: ['throw', stats.throwAttack ? stats.throwAttack.cooldown : 0],
    whip: ['Tangle', stats.tangle ? stats.tangle.cooldown : 0],
    snowball: ['Ice Patch', 0],
    scythe: ['Scythe Throw', stats.doubleTap ? stats.doubleTap.cooldown : 0],
    wand: ['Hard Ice', stats.freezeSpell ? stats.freezeSpell.cooldown : 0],
    greatsword: ['Amputate', stats.amputate ? stats.amputate.cooldown : 0],
    potion: ['broom flight', CFG.wand.broom ? CFG.wand.broom.cooldown : 0],
  }[weaponId] || (stats.ability ? [stats.ability.name, stats.ability.cooldown || 0] : ['alt move', 0]);

  const holdInfo = weaponId === 'whip'
    ? ['Disarm', stats.ability ? stats.ability.cooldown : 0]
    : weaponId === 'swords'
      ? ['Block', stats.block ? stats.block.cooldown : 0]
      : weaponId === 'snowball'
      ? ['Frost Coat', CFG.iceSpear.frostCoat.cooldown]
      : weaponId === 'mudStick'
        ? ['Poison Coat', stats.coat.cooldown]
        : weaponId === 'iceSpear'
          ? ['Impale Throw', stats.impale.cooldown]
          : weaponId === 'meleeAxe'
            ? ['Execute Throw', stats.throwAbility.cooldown]
            : weaponId === 'bow'
          ? [`draw (${stats.draw.minTime}-${stats.draw.maxTime} s) then release`, 0]
            : weaponId === 'chakram'
              ? ['Ricocheting Chakram', stats.ricochet.cooldown]
              : weaponId === 'spikedShield'
              ? ['Shield Bash', stats.shieldBash ? stats.shieldBash.cooldown : 0]
              : weaponId === 'cannon'
                ? ['Load', stats.load.cooldown]
                : [stats.ability ? stats.ability.name : 'ability', stats.ability ? stats.ability.cooldown || 0 : 0];

  const cooldownSuffix = (cooldown) => (cooldown ? ` (${cooldown}s cooldown)` : '');
  const releaseInfo = 'Release = crack';
  const moves = [];
  const tapInterval = stats.meleeTap ? stats.meleeTap.attackInterval : stats.lightSwing ? stats.lightSwing.attackInterval : attackInterval;
  if (behavior.onTap) {
    moves.push(weaponId === 'spikedShield'
      ? `Tap = Block${cooldownSuffix(stats.block.cooldown)}`
      : weaponId === 'bow'
          ? `Tap = rapid volley (${stats.rapidVolley.shots} arrows)${cooldownSuffix(stats.rapidVolley.cooldown)}`
          : weaponId === 'wand'
            ? `Tap = shock bolt${cooldownSuffix(stats.shock.cooldown)}`
            : weaponId === 'potion'
              ? `Tap = throw potion${cooldownSuffix(stats.ammo.refillEvery)}`
              : `Tap = attack (${tapInterval}s)`);
  }
  if (behavior.onDoubleTap) {
    // The potion's double-tap (broom flight) only exists with the wand.
    const broomOnly = weaponId === 'potion' && pairedWith !== 'wand';
    if (!broomOnly) moves.push(`Double-tap = ${doubleInfo[0]}${cooldownSuffix(doubleInfo[1])}`);
  }
  if (behavior.onHoldStart) moves.push(`Hold = ${holdInfo[0]}${cooldownSuffix(holdInfo[1])}`);
  if (behavior.onHoldRelease) moves.push(releaseInfo);

  // Which weapons the coating abilities can work on.
  const worksOn = [];
  if (weaponId === 'torch' || weaponId === 'mudStick') worksOn.push('melee weapons');
  if (weaponId === 'snowball') worksOn.push('every weapon (ranged ones only with projectiles)');

  return {
    id: weaponId,
    name: stats.name,
    hands: stats.hands,
    // Display name only: the internal category stays "throwing" for game rules.
    category: MELEE_THROWABLE.has(weaponId) ? 'melee-throwable' : stats.category === 'throwing' ? 'throwable' : stats.category,
    damage,
    attackInterval,
    range: stats.range,
    effects,
    moves,
    worksOn,
    ability: stats.ability ? stats.ability.name : null,
    abilityDesc: stats.ability ? stats.ability.desc : '',
  };
}

// Route one input gesture to the weapon in that hand.
export function handleGesture(ctx, gesture) {
  const ammo = ctx.player.getAmmoState(ctx.hand);

  // No weapon at all: an empty hand punches.
  if (!ctx.weaponId) {
    if (gesture !== 'tap') return false;
    return ctx.player.startAttack(ctx.hand, null, {
      stats: { ...GLOBAL.fists, onHit: {} },
      meta: { fists: true },
    });
  }

  // Out of ammo: say why and buzz instead of silently doing nothing.
  // Exceptions: the javelin can Recall (double-tap) or arm Impale while empty,
  // a melee tap needs no ammo, and the snowball's Frost Coat is a coating.
  if (ammo.value <= 0
    && !((gesture === 'holdStart' || gesture === 'doubleTap') && ctx.weaponId === 'javelins')
    && !(ctx.weaponId === 'snowball' && (gesture === 'holdStart' || gesture === 'doubleTap'))
    // The potion's abilities have their own cooldowns: they work during the reload.
    && !(ctx.weaponId === 'potion' && (gesture === 'holdStart' || gesture === 'doubleTap'))
    && !(gesture === 'tap' && ctx.stats && ctx.stats.meleeTap)) {
    if (gesture !== 'holdRelease') {
      ctx.player.setNotice(ammo.refillEvery > 0 ? `${ctx.stats.name} reloading` : `Pick up your ${ctx.stats.name}`);
      if (ctx.audio) ctx.audio.buzz();
    }
    return false;
  }

  const weapon = WEAPONS[ctx.weaponId];
  if (!weapon || !ctx.stats) return false;

  const handler = {
    press: weapon.onPress,
    tap: weapon.onTap,
    doubleTap: weapon.onDoubleTap,
    holdStart: weapon.onHoldStart,
    holdRelease: weapon.onHoldRelease,
  }[gesture];

  return handler ? Boolean(handler(ctx)) : false;
}

// Elemental coatings on a weapon hand carry to its hits.
// Frost reaches every weapon; fire and poison only ride melee attacks.
function applyCoatings(attacker, target, hand) {
  const id = attacker.getHandWeaponId(hand);
  const stats = id ? CFG[id] : null;
  const ranged = stats && stats.category === 'ranged';

  // Frost works on everything - but a ranged weapon only carries it on
  // projectiles, never on its melee bonk.
  if (!ranged && attacker.getBuff(`frostCoat:${hand}`) > 0) {
    target.applyEffect('frost', { duration: CFG.iceSpear.frostCoat.frostDuration });
  }
  // Fire and poison are melee-only (a melee-throwable's throw carries none).
  if (stats && stats.category === 'melee') {
    if (attacker.getBuff(`poisonCoat:${hand}`) > 0) target.applyEffect('poison', { stacks: 1 });
    if (attacker.getBuff(`ignite:${hand}`) > 0) target.applyEffect('burn');
  }
}

// Resolve a landed swing against the opponent.
export function resolveSwing(attacker, target, swing, onDamage, combos = null) {
  const { stats, meta = {}, hand } = swing;
  // A sweeping attack (the advancing axe spin) keeps checking until it
  // connects once - the hit follows the fighter instead of staying at the
  // spot where the swing started.
  if (meta.sweep && meta.sweepHit) return false;
  if (!meleeHitCheck(attacker, target, stats, meta.circle)) return false;

  let damage = meta.damageOverride !== undefined ? meta.damageOverride : stats.damage;
  if (meta.execute && target.health < stats.lowHealthThreshold) damage *= stats.lowHealthMultiplier;
  // Boss phases raise the attacker's damage.
  damage *= attacker.damageMultiplier || 1;

  // Block resolves before any damage: 75% of the melee damage bounces back.
  if (target.tryBlock(attacker)) {
    attacker.takeDamage(damage * CFG.spikedShield.block.meleeReflect, 'direct');
    const heavy = stats.onHit && stats.onHit.knockback;
    if (heavy) target.applyKnockback(attacker.root.position, EFFECTS.knockback[stats.onHit.knockback]);
    // Knight combo: a successful block arms the next sword hit.
    if (combos) combos.onBlockSuccess(target);
    if (meta.sweep) meta.sweepHit = true;
    onDamage({ target, amount: 0, position: target.chestPosition(), type: 'block' });
    return true;
  }

  // Combo bonus damage (Knight, Shatter, Ninja).
  const comboResult = combos ? combos.meleeBonus(attacker, target, swing) : null;
  if (comboResult) damage += comboResult.damage;

  // Part of the hit can be turned into bleeding instead.
  let bleedPortionDamage = 0;
  if (meta.bleedPortion) {
    bleedPortionDamage = damage * meta.bleedPortion;
    damage -= bleedPortionDamage;
  }

  // Fists & Kicks: the regular combo counter drives the damage growth.
  if (meta.fistCombo) {
    const combo = CFG.fistsAndKicks.combo;
    const count = attacker.getComboCount ? attacker.getComboCount() : 0;
    const rate = count >= combo.atMax - 1 ? combo.maxBonus : combo.perHit;
    damage *= 1 + count * rate;
    // From the third hit on, the flinch grows 25% each time.
    const growth = CFG.fistsAndKicks.flinchGrowth || 0.25;
    if (count >= 2) meta.flinchOverride = (CFG.fistsAndKicks.onHit.flinch || 0) * ((1 + growth) ** (count - 1));
    if (count + 1 >= combo.atMax) {
      // The 10th hit launches them, and the counter starts over.
      getFistCombo(attacker).finisher = true;
      if (attacker.resetCombo) attacker.resetCombo();
      target.applyKnockback(attacker.root.position, EFFECTS.knockback[combo.finisher.knockback]);
      target.applyControl('stunned', combo.finisher.stun);
    }
  }

  target.takeDamage(damage, 'direct', {
    attackInterval: stats.attackInterval,
    interruptsEverything: Boolean(stats.interruptsEverything),
  });

  const onHit = { ...(stats.onHit || {}) };
  if (meta.bleedOverride) onHit.bleed = meta.bleedOverride;
  if (meta.flinchOverride) onHit.flinch = meta.flinchOverride;
  applyOnHit(target, onHit, attacker);
  // A flinch stops the target and interrupts whatever they were doing.
  if (onHit.flinch && target.disturb) target.disturb();

  if (meta.bleedExtra) target.applyEffect('bleed', { stacks: meta.bleedExtra });
  if (attacker.getBuff(`poisonCoat:${hand}`) > 0 || attacker.getBuff(`frostCoat:${hand}`) > 0 || attacker.getBuff(`ignite:${hand}`) > 0) {
    applyCoatings(attacker, target, hand);
  }
  if (meta.whipBleed) target.applyEffect('whipBleed', { total: meta.whipBleed, duration: stats.onHit.bleedDuration });
  if (bleedPortionDamage > 0) target.applyEffect('whipBleed', { total: bleedPortionDamage, duration: EFFECTS.bleed.duration });
  if (meta.freeze) target.applyControl('frozen', meta.freeze);
  if (meta.sideKnock) {
    // Shove to the side: push perpendicular to the attacker-target line.
    const dx = target.root.position.x - attacker.root.position.x;
    const dz = target.root.position.z - attacker.root.position.z;
    const length = Math.hypot(dx, dz) || 1;
    const sideX = -dz / length;
    const sideZ = dx / length;
    target.applyKnockback({ x: target.root.position.x - sideX, z: target.root.position.z - sideZ }, meta.sideKnock);
  }
  if (meta.backKnock) {
    target.applyKnockback(attacker.root.position, meta.backKnock, { wallKnockdown: meta.wallKnockdown });
  }
  if (meta.wrecking) {
    target.applyKnockback(attacker.root.position, CFG.flail.ability.knockbackDistance, {
      wallStun: CFG.flail.ability.wallStun,
      wallDamage: CFG.flail.ability.wallDamage,
    });
  }

  // Combo bookkeeping after the hit (muddy targets for Brick Bake).
  if (combos) combos.onMeleeHit(attacker, target, swing);

  // A weapon that feeds its user (the Scythe) grants bonus health on hit.
  if (stats.bonusHealthOnHit && attacker.addBonusHealth) attacker.addBonusHealth(stats.bonusHealthOnHit);

  // The sweep connected: no more hit checks for this swing.
  if (meta.sweep) meta.sweepHit = true;

  onDamage({ target, amount: damage, position: target.chestPosition() });
  return true;
}
