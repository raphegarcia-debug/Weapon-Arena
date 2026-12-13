// Melee hit resolution: arc + range checks, then damage and on-hit effects.
// One hit per swing is enforced by the player's attack state.

import { applyOnHit } from './effects.js';

const GLOBAL = GAME_CONFIG.global;

// Is the target inside the attacker's melee arc and reach?
// ignoreArc is used by all-around swings (flail circle swing).
export function meleeHitCheck(attacker, target, stats, ignoreArc = false) {
  if (target.isKo()) return false;
  if (target.isInvulnerable && target.isInvulnerable()) return false; // dodging
  // Flying on a broom dodges melee - but not ranged or thrown attacks.
  if (target.isFlying && target.isFlying()) return false;

  const dx = target.root.position.x - attacker.root.position.x;
  const dz = target.root.position.z - attacker.root.position.z;
  const distance = Math.hypot(dx, dz);

  // Reach is measured from capsule centre to capsule centre. Some fighters
  // (Bob in his Hunting phase) extend their reach.
  const reach = stats.range * ((attacker && attacker.rangeMultiplier) || 1) + GLOBAL.playerRadius;
  if (distance > reach) return false;
  if (ignoreArc) return true;

  // The target must be inside the forward arc (players are locked on, but
  // walls, knockback and dodges can still put someone out of it).
  let angle = Math.atan2(dx, dz) - attacker.root.rotation.y;
  while (angle > Math.PI) angle -= Math.PI * 2;
  while (angle < -Math.PI) angle += Math.PI * 2;
  const halfArc = (GLOBAL.meleeArc * Math.PI) / 360;
  return Math.abs(angle) <= halfArc;
}

// Land one melee swing. onDamage receives { target, amount, position }.
export function resolveMelee(attacker, target, stats, onDamage) {
  if (!meleeHitCheck(attacker, target, stats)) return false;

  target.takeDamage(stats.damage);
  applyOnHit(target, stats.onHit, attacker);

  if (onDamage) {
    onDamage({ target, amount: stats.damage, position: target.chestPosition() });
  }
  return true;
}
