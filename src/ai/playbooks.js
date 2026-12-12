// Per-weapon bot behavior (spec section 12b), built from
// GAME_CONFIG.bots.weaponHints. The hints describe the style in words; these
// helpers turn them into the numbers the bot brain uses.

const HINTS = GAME_CONFIG.bots.weaponHints;
const WEAPONS = GAME_CONFIG.weapons;

export function playbookFor(weaponId) {
  const hint = HINTS[weaponId];
  if (!hint) return { role: 'melee', range: [1, 2], ability: '' };
  return { role: hint.role, range: hint.range, ability: hint.ability };
}

// The loadout's primary weapon: the 2H one, or the 1H with the best
// damage-per-second. The Torch is never primary (it deals no direct damage).
export function primaryWeapon(loadout) {
  const ids = [loadout.left, loadout.right].filter(Boolean);
  if (!ids.length) return null;

  const twoHanded = ids.find((id) => WEAPONS[id] && WEAPONS[id].hands === 2);
  if (twoHanded) return twoHanded;

  let best = null;
  let bestScore = -1;
  for (const id of ids) {
    if (id === 'torch') continue;
    const stats = WEAPONS[id];
    if (!stats) continue;
    const damage = typeof stats.damage === 'number' ? stats.damage : (stats.damage && stats.damage.max) || 0;
    const interval = stats.attackInterval || stats.recovery || 1;
    const score = damage / interval;
    if (score > bestScore) {
      bestScore = score;
      best = id;
    }
  }
  return best || ids[0];
}

// Preferred fighting distance (the primary weapon's band).
export function preferredRange(loadout) {
  return playbookFor(primaryWeapon(loadout)).range;
}
