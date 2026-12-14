// Bot controller (spec section 12b): a normal player slot driven by the AI.
// It perceives the opponent after a reaction delay and presses virtual
// buttons through the shared input system. Difficulty only changes these
// knobs - never stats, cooldowns or health.

import { createBotInput } from './botInput.js';
import { preferredRange } from './playbooks.js';

const GLOBAL = GAME_CONFIG.global;
const BOTS = GAME_CONFIG.bots;
const WEAPONS = GAME_CONFIG.weapons;

export function createBot({ input, controls, difficulty, bounds, getLoadout, getPickups, getDangerZones, getObstacles, getConveyors }) {
  // `difficulty` is a name from the config, or a tuning object (the boss AI).
  const tuning = typeof difficulty === 'string'
    ? (BOTS.difficulties[difficulty] || BOTS.difficulties.medium)
    : difficulty;
  const virtual = createBotInput(input, controls);

  let thinkTimer = 0;
  let clock = 0;
  let strafeDir = Math.random() < 0.5 ? -1 : 1;
  let strafeTimer = 0;
  // Bots ignore the player for a moment at the start of a round: they
  // wander the arena first, then go for the player. Aggressive fighters
  // (the boss) skip the wander and rush in.
  let engageTimer = tuning.openingRush ? 0
    : (tuning.engageDelay !== undefined ? tuning.engageDelay : (1 - tuning.aggression) * 3) + Math.random() * 1.5;
  let wanderTarget = null;
  let wanderTimer = 0;
  // Some fighters (the boss) open the round by attacking, not by circling.
  let opening = tuning.openingRush === true;
  // In its last phase the boss stops backing off and can't use its hold.
  // Aggressive fighters (the bosses) never back off.
  let noRetreat = tuning.alwaysAggressive === true;
  let noHold = false;
  // If the bot barely moves while trying to, it flips the way it goes
  // around obstacles.
  let steerFlip = 1;
  let stuckChecks = 0;
  let lastCheck = { x: 0, z: 0 };
  // Sometimes back off instead of always pressing in.
  let retreating = false;
  let retreatTimer = 1 + Math.random() * 2;
  // When the bot first saw an event (it reacts after reactionTime seconds).
  const perceived = new Map();

  // True once an event has been visible long enough to react to.
  function react(key) {
    if (!perceived.has(key)) perceived.set(key, clock);
    // reactionTime is fuzzed +-20% so it never feels robotic.
    return clock - perceived.get(key) >= tuning.reactionTime * (0.8 + Math.random() * 0.4);
  }

  function forget(key) {
    perceived.delete(key);
  }

  // How long to hold for a charge weapon: better bots charge closer to max.
  function holdTimeFor(weaponId) {
    if (weaponId === 'bow') return 1.3 + tuning.chargeSkill * 1.2;
    return 0.6;
  }

  // A random spot to stroll to while ignoring the player, kept away from them.
  function pickWanderTarget(opponent) {
    const limitX = Math.max(1, bounds.halfWidth - 1.5);
    const limitZ = Math.max(1, bounds.halfDepth - 1.5);
    let target = { x: 0, z: 0 };
    for (let tries = 0; tries < 6; tries += 1) {
      target = { x: (Math.random() * 2 - 1) * limitX, z: (Math.random() * 2 - 1) * limitZ };
      if (Math.hypot(target.x - opponent.root.position.x, target.z - opponent.root.position.z) > 3) break;
    }
    return target;
  }

  function update(dt, self, opponent) {
    virtual.update(dt);
    clock += dt;
    if (engageTimer > 0) engageTimer -= dt;
    thinkTimer -= dt;
    if (thinkTimer > 0) return;
    thinkTimer = tuning.thinkInterval;

    // Stuck? Flip the way we steer around props.
    if (stuckChecks === 0) lastCheck = { x: self.root.position.x, z: self.root.position.z };
    stuckChecks += 1;
    if (stuckChecks % 12 === 0) {
      if (Math.hypot(self.root.position.x - lastCheck.x, self.root.position.z - lastCheck.z) < 0.5) steerFlip *= -1;
      lastCheck = { x: self.root.position.x, z: self.root.position.z };
    }

    // Back off now and then - but never for an aggressive boss, which
    // should always be coming at you.
    retreatTimer -= tuning.thinkInterval;
    if (retreatTimer <= 0) {
      retreating = tuning.alwaysAggressive ? false : !retreating;
      retreatTimer = retreating ? 0.4 + Math.random() * 0.6 : 1.5 + Math.random() * 2;
    }

    if (self.isKo() || opponent.isKo()) {
      virtual.setMove({ x: 0, z: 0 });
      return;
    }

    // 1. Hard control: can't act. A tangled bot mashes to escape faster.
    const control = self.getEffects().control.type;
    if (control && control !== 'rooted') {
      if (control === 'tangled') {
        virtual.tap('left');
        virtual.tap('right');
      }
      virtual.setMove({ x: 0, z: 0 });
      return;
    }

    // The Witch takes to her broom in the later phases (below 66% health).
    if (tuning.broomSkill && self.startBroomFlight && self.getBroomCooldown && self.getBroomCooldown() <= 0) {
      const healthPercent = self.maxHealth ? (self.health / self.maxHealth) * 100 : 100;
      if (healthPercent <= 66 && Math.random() < tuning.broomSkill) self.startBroomFlight();
    }

    const dx = opponent.root.position.x - self.root.position.x;
    const dz = opponent.root.position.z - self.root.position.z;
    const distance = Math.hypot(dx, dz) || 0.001;
    const dir = { x: dx / distance, z: dz / distance };
    // Still in the opening "ignore the player" phase?
    const wandering = engageTimer > 0;

    const loadout = getLoadout();
    const hands = ['left', 'right'].filter((hand) => loadout[hand]);
    const [minRange, maxRange] = preferredRange(loadout);

    // 2. Hazards: step out of warned or active danger circles. Being
    //    inside one always makes the bot leave; how early it steers
    //    around them on the way still scales with hazardAwareness.
    const dangerZones = getDangerZones ? getDangerZones() : [];
    if (dangerZones.length) {
      let fleeX = 0;
      let fleeZ = 0;
      let inDanger = false;
      for (const zone of dangerZones) {
        const zx = self.root.position.x - zone.x;
        const zz = self.root.position.z - zone.z;
        const zd = Math.hypot(zx, zz);
        if (zd > zone.radius + 1.2) continue;
        inDanger = true;
        const weight = zone.level || 1;
        fleeX += (zd > 1e-4 ? zx / zd : 1) * weight;
        fleeZ += (zd > 1e-4 ? zz / zd : 0) * weight;
      }
      if (inDanger) {
        const length = Math.hypot(fleeX, fleeZ) || 1;
        virtual.setMove({ x: fleeX / length, z: fleeZ / length });
        return;
      }
    }

    // 3. Your weapon is on the floor: go get it, ignoring the opponent.
    //    (The boss also shifts into its puddle form toward it.)
    if (getPickups) {
      const loadout = getLoadout();
      const weaponIds = [loadout.left, loadout.right].filter(Boolean);
      const dropped = getPickups().find((pickup) => pickup.data
        && pickup.data.owner === self && weaponIds.includes(pickup.data.weaponId));
      if (dropped) {
        const dx2 = dropped.x - self.root.position.x;
        const dz2 = dropped.z - self.root.position.z;
        const distance2 = Math.hypot(dx2, dz2) || 1;
        if (distance2 > 0.6) {
          virtual.setMove({ x: dx2 / distance2, z: dz2 / distance2 });
          // Slide toward it (the puddle travels faster than walking).
          if (tuning.dodgeSkill && self.getDodgeCooldown() <= 0) virtual.dodge();
          return;
        }
      }
    }

    // 4. Defend: react to an incoming wind-up.
    const threat = ['left', 'right']
      .map((hand) => opponent.getAttackInfo(hand))
      .find((info) => info && info.phase === 'windup');
    if (threat && distance < 4) {
      if (react('threat') && Math.random() < tuning.defendSkill) {
        // Block/parry with a defensive weapon, otherwise slide away.
        const defensiveHand = hands.find((hand) => {
          const stats = WEAPONS[loadout[hand]];
          return stats && (stats.block || loadout[hand] === 'spikedShield');
        });
        if (defensiveHand) virtual.doubleTap(defensiveHand);
        else virtual.dodge();
        forget('threat');
        return;
      }
    } else {
      forget('threat');
    }

    // 5. Pick up your own thrown weapons: always when a hand is out of ammo
    // (otherwise they pile up stuck in walls), or when the opponent is far.
    if (getPickups && Math.random() < tuning.pickupSkill) {
      const pos = self.root.position;
      const wanted = getPickups().find((pickup) => pickup.data && pickup.data.owner === self
        && Math.hypot(pickup.x - pos.x, pickup.z - pos.z) > 0.6);
      // A throwing/ranged hand with nothing left needs its weapon back.
      const needsWeapon = hands.some((hand) => {
        const id = loadout[hand];
        const stats = id ? WEAPONS[id] : null;
        const ammo = self.getAmmoState ? self.getAmmoState(hand) : null;
        return stats && stats.ammo && ammo && ammo.value <= 0;
      });
      if (wanted && (needsWeapon || (!opening && distance > 3))) {
        const px = wanted.x - pos.x;
        const pz = wanted.z - pos.z;
        const length = Math.hypot(px, pz) || 1;
        virtual.setMove({ x: px / length, z: pz / length });
        return;
      }
    }

    // 6. Attack: each hand decides on its own. A wandering bot ignores
    //    the player for now and only strolls around.
    if (!wandering) for (const hand of hands) {
      const weaponId = loadout[hand];
      const stats = WEAPONS[weaponId];
      if (!stats) continue;
      if (virtual.isBusy(hand) || self.getAttackInfo(hand)) continue;
      const reach = (stats.range || 2) + GLOBAL.playerRadius;
      if (distance > reach) continue;
      if (self.getAttackCooldown(hand) > 0) continue;
      // A throwing/ranged hand with no ammo can't attack.
      const ammo = self.getAmmoState ? self.getAmmoState(hand) : null;
      if (stats.ammo && ammo && ammo.value <= 0) continue;

      // Opening rush: swing the moment the opponent is in reach.
      if (opening) {
        virtual.tap(hand);
        opening = false;
        continue;
      }

      // An aggressive fighter (the boss) melees whenever you are in range.
      // Its abilities only interrupt when they are all off cooldown; while
      // any of them is cooling down it always falls back to the melee attack.
      if (tuning.alwaysAggressive) {
        // Some fighters (the Witch) always try all three gestures; the rest
        // stick to melee while any ability is cooling down.
        const abilitiesReady = tuning.useAllGestures === true || self.getCooldown(hand) <= 0;
        // Mostly melee: long gestures must never starve the punches.
        const roll = Math.random();
        const abilityChance = tuning.abilityUseChance * 0.2;
        const buffUp = self.getBuff && (self.getBuff('fistFury') > 0 || self.getBuff('stormActive') > 0);
        if (abilitiesReady && !buffUp && roll < abilityChance / 2) {
          if (noHold) virtual.tap(hand); // holds are off in Frenzy
          else virtual.hold(hand, holdTimeFor(weaponId)); // aura / charge
        } else if (abilitiesReady && roll < abilityChance) {
          virtual.doubleTap(hand); // throw / alt move
        } else {
          virtual.tap(hand); // the melee attack
        }
        continue;
      }

      // Mistakes: sometimes the bot just doesn't swing.
      if (Math.random() < tuning.mistakeChance) continue;

      // Use the ability when it is ready.
      const abilityReady = self.getCooldown(hand) <= 0;
      if (abilityReady && Math.random() < tuning.abilityUseChance * 0.5) {
        virtual.hold(hand, holdTimeFor(weaponId));
        continue;
      }

      // The alt move (double-tap): throws, blocks, lunges...
      if (Math.random() < tuning.abilityUseChance * 0.4) {
        virtual.doubleTap(hand);
        continue;
      }

      // Shield up close, otherwise a normal tap.
      if (stats.block && distance < 2.2) virtual.doubleTap(hand);
      else virtual.tap(hand);
    }

    // 7. Move toward the preferred range, strafing inside it.
    strafeTimer -= dt;
    if (strafeTimer <= 0) {
      strafeTimer = 1.5 + Math.random() * 2;
      strafeDir *= -1;
    }
    let move;
    // Sometimes back off instead of pressing in.
    if (!wandering && retreating && distance < maxRange * 2.2) move = { x: -dir.x, z: -dir.z };
    else if (wandering) {
      // Ignore the player: stroll to a random spot for a bit.
      wanderTimer -= dt;
      let wx = wanderTarget ? wanderTarget.x - self.root.position.x : 0;
      let wz = wanderTarget ? wanderTarget.z - self.root.position.z : 0;
      if (!wanderTarget || wanderTimer <= 0 || Math.hypot(wx, wz) < 0.8) {
        wanderTarget = pickWanderTarget(opponent);
        wanderTimer = 1.2 + Math.random();
        wx = wanderTarget.x - self.root.position.x;
        wz = wanderTarget.z - self.root.position.z;
      }
      const wd = Math.hypot(wx, wz) || 1;
      move = { x: wx / wd, z: wz / wd };
    } else if (opening || distance > maxRange) move = dir; // charge straight in / close in
    else if (distance < minRange) move = noRetreat ? dir : { x: -dir.x, z: -dir.z }; // back off (unless frenzied)
    else move = { x: -dir.z * strafeDir * tuning.strafeSkill, z: dir.x * strafeDir * tuning.strafeSkill };

    // Aggressive fighters keep pressing in instead of hovering at range.
    if (tuning.alwaysAggressive && distance <= maxRange) {
      move.x = move.x * 0.5 + dir.x * 0.6;
      move.z = move.z * 0.5 + dir.z * 0.6;
    }

    // Avoid highlighted hazard areas (warned or active) on the way: steer
    // around them instead of walking straight through.
    if (dangerZones.length) {
      const routeLength = Math.hypot(move.x, move.z) || 1;
      const route = { x: move.x / routeLength, z: move.z / routeLength };
      for (const zone of dangerZones) {
        const zx = zone.x - self.root.position.x;
        const zz = zone.z - self.root.position.z;
        const zd = Math.hypot(zx, zz);
        const clearance = zone.radius + GLOBAL.playerRadius + 0.5;
        if (zd > clearance + 1.5 || zd < 1e-4) continue;
        // Only areas ahead matter.
        if (zx * route.x + zz * route.z <= 0) continue;
        let sideX = -zz / zd;
        let sideZ = zx / zd;
        if (sideX * route.x + sideZ * route.z < 0) {
          sideX = -sideX;
          sideZ = -sideZ;
        }
        const weight = Math.max(0, (clearance + 1.5 - zd) / (clearance + 1.5)) * tuning.hazardAwareness;
        move.x += sideX * weight * 5;
        move.z += sideZ * weight * 5;
      }
      const length = Math.hypot(move.x, move.z);
      if (length > 1) {
        move.x /= length;
        move.z /= length;
      }
    }

    // A conveyor drags you: if it fights your direction, step off it sideways
    // (riding it when it helps). That is what kept breaking bot movement.
    if (getConveyors) {
      for (const belt of getConveyors()) {
        const dxb = self.root.position.x - belt.x;
        const dzb = self.root.position.z - belt.z;
        if (Math.abs(dxb) > belt.width / 2 || Math.abs(dzb) > belt.length / 2) continue;
        // Does the belt push the way we want to go?
        if (belt.dirX * move.x + belt.dirZ * move.z >= 0) continue;
        // Otherwise exit toward the nearest side edge.
        const sideX = -belt.dirZ;
        const sideZ = belt.dirX;
        const sideSign = dxb * sideX + dzb * sideZ >= 0 ? 1 : -1;
        move.x += sideX * sideSign * 1.5;
        move.z += sideZ * sideSign * 1.5;
      }
      const length = Math.hypot(move.x, move.z);
      if (length > 1) {
        move.x /= length;
        move.z /= length;
      }
    }

    // Path around obstacles (braziers, pillars, tombstones): if one blocks
    // the way, steer sideways around it - on the side that still leads to
    // the opponent - instead of pushing straight back into a deadlock.
    if (getObstacles) {      const routeLength = Math.hypot(move.x, move.z) || 1;
      const route = { x: move.x / routeLength, z: move.z / routeLength };
      for (const obstacle of getObstacles()) {
        const ox = obstacle.x - self.root.position.x;
        const oz = obstacle.z - self.root.position.z;
        const od = Math.hypot(ox, oz);
        const clearance = obstacle.radius + GLOBAL.playerRadius + 0.9;
        if (od > clearance || od < 1e-4) continue;
        // Only obstacles ahead matter.
        if (ox * route.x + oz * route.z <= 0) continue;

        // Tangent around it, picked toward the goal; flipped when stuck.
        let sideX = -oz / od;
        let sideZ = ox / od;
        if (sideX * route.x + sideZ * route.z < 0) {
          sideX = -sideX;
          sideZ = -sideZ;
        }
        const weight = (clearance - od) / clearance;
        move.x += sideX * steerFlip * weight * 2;
        move.z += sideZ * steerFlip * weight * 2;
      }
      const length = Math.hypot(move.x, move.z);
      if (length > 1) {
        move.x /= length;
        move.z /= length;
      }
    }

    // Stay in the open: near a wall, steer back toward the middle with
    // enough force to undo a retreat or a chase into it.
    // Aggressive fighters aren't scared off the wall (weaker pull inside).
    const margin = tuning.alwaysAggressive ? 0.8 : 2;
    const wallPush = tuning.alwaysAggressive ? 0.8 : 1.5;
    if (self.root.position.x > bounds.halfWidth - margin) move.x -= wallPush;
    if (self.root.position.x < -bounds.halfWidth + margin) move.x += wallPush;
    if (self.root.position.z > bounds.halfDepth - margin) move.z -= wallPush;
    if (self.root.position.z < -bounds.halfDepth + margin) move.z += wallPush;
    const length = Math.hypot(move.x, move.z);
    if (length > 1) {
      move.x /= length;
      move.z /= length;
    }
    virtual.setMove(move);

    // Dodge: slide in when really far away, or out of the way when the
    // opponent attacks (the held direction sets where the dodge goes).
    // Every bot can dodge; the chance scales with its skill.
    const dodgeSkill = tuning.dodgeSkill !== undefined ? tuning.dodgeSkill : tuning.defendSkill;
    if (!wandering && dodgeSkill && self.getDodgeCooldown && self.getDodgeCooldown() <= 0) {
      const playerAttacking = ['left', 'right'].some((hand) => opponent.getAttackInfo(hand));
      if ((distance > maxRange * 3 || playerAttacking) && Math.random() < dodgeSkill) {
        virtual.dodge();
      }
    }
  }

  // Round over or bot handed back: let go of everything.
  function stop() {
    virtual.setMove({ x: 0, z: 0 });
    virtual.releaseAll();
  }

  return { update, stop, setNoRetreat: (value) => { noRetreat = Boolean(value); }, setNoHold: (value) => { noHold = Boolean(value); }, difficulty, tuning };
}
