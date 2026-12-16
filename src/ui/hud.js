// HUD: mirrored health bars with a delayed "damage ghost", round timer,
// round-win dots, floating damage numbers, round banners, results overlay.

const GLOBAL = GAME_CONFIG.global;

// Seconds the ghost bar waits before draining, and its drain speed.
const GHOST_DELAY = 0.35;
const GHOST_DRAIN = 30;
const DAMAGE_NUMBER_LIFE = 900;

// Spec section 6: damage numbers are coloured by type.
const DAMAGE_COLORS = {
  regular: '#ffffff',
  bleed: '#ff5a4d',
  poison: '#6fd06f',
  burn: '#ff9d3d',
  frost: '#7fd8f0',
  freezing: '#6fe3ff',
  soulDrain: '#c08aff',
};

// Display names shown in parentheses on the status chips.
const STATUS_NAMES = {
  'potion:speed': 'Speed',
  'potion:attackSpeed': 'Attack speed',
  'potion:damage': 'Damage',
};

const STATUS_ICONS = {
  bleed: '\u271A',
  poison: '\u2620',
  burn: '\u2668',
  frost: '\u2744',
  freezing: '\u273B',
  soulDrain: '\u2726',
  potion: '\u2697',
  'potion:speed': '\u27A4',
  'potion:attackSpeed': '\u2694',
  'potion:damage': '\u2726',
  shockFreeze: '\u26A1',
  frozen: '\u2746',
  asleep: 'Zz',
  rooted: '\u2304',
  tangled: '\u26D3',
  knockdown: '\u21E9',
  wallstun: '\u2739',
  brickBake: '\u2248',
  dizzy: '\u2736',
};

export function createHud(camera, { onRematch, onChangeWeapons, onCustomize, onMaps, onModes, onPause, onSettings } = {}) {
  const root = document.createElement('div');
  root.id = 'hud';
  document.body.appendChild(root);

  // ---- Health sides + centre timer ---------------------------
  const sides = [];
  // Round-win dots for both fighters (rendered between the bars).
  const dotsBoxes = [];

  for (const index of [0, 1]) {
    const side = document.createElement('div');
    side.className = `health-side p${index + 1}`;

    const head = document.createElement('div');
    head.className = 'health-head';

    const name = document.createElement('span');
    name.className = 'health-name';
    name.textContent = `PLAYER ${index + 1}`;

    // "BOT" badge next to the name in Player vs Bot mode.
    const badge = document.createElement('span');
    badge.className = 'player-badge';
    badge.style.display = 'none';

    const value = document.createElement('span');
    value.className = 'health-value';
    const valueHealth = document.createElement('span');
    valueHealth.textContent = GLOBAL.maxHealth.toFixed(2);
    // Bonus health in parentheses, in the inverted health-bar color.
    const valueBonus = document.createElement('span');
    valueBonus.className = 'health-bonus-value';
    value.append(valueHealth, valueBonus);

    // Round wins as a number next to the fighter's name.
    const winCount = document.createElement('span');
    winCount.className = 'win-count';

    head.append(name, winCount, badge, value);

    const track = document.createElement('div');
    track.className = 'health-track';

    const ghost = document.createElement('div');
    ghost.className = 'health-ghost';
    const fill = document.createElement('div');
    fill.className = 'health-fill';
    // Bonus health (the Scythe) overlays the bar in the inverted color.
    const bonus = document.createElement('div');
    bonus.className = 'health-bonus';
    track.append(ghost, fill, bonus);

    // Status icons (stack count + remaining time) sit under the bar.
    const statusRow = document.createElement('div');
    statusRow.className = 'status-row';

    // Per-hand ability cooldown / wind-up chips under the bar.
    const weaponRow = document.createElement('div');
    weaponRow.className = 'weapon-row';
    const weaponChips = [];
    for (const hand of ['left', 'right']) {
      const chip = document.createElement('span');
      chip.className = 'weapon-chip';
      weaponRow.appendChild(chip);
      weaponChips.push(chip);
    }

    side.append(head, track, weaponRow, statusRow);
    root.appendChild(side);

    // Short feedback line ("Blow Dart reloading").
    const notice = document.createElement('div');
    notice.className = 'weapon-notice';
    side.appendChild(notice);

    // Dodge cooldown readout.
    const dodgeRow = document.createElement('div');
    dodgeRow.className = 'dodge-row';
    const dodgeChip = document.createElement('span');
    dodgeChip.className = 'dodge-chip';
    dodgeChip.textContent = 'SLIDE READY';
    dodgeRow.appendChild(dodgeChip);
    side.appendChild(dodgeRow);

    sides.push({
      fill,
      ghost,
      bonus,
      name,
      badge,
      value,
      valueHealth,
      valueBonus,
      track,
      statusRow,
      weaponChips,
      notice,
      chips: new Map(),
      dodgeChip,
      winCount,
      ghostValue: GLOBAL.maxHealth,
      ghostDelay: 0,
      previousHealth: GLOBAL.maxHealth,
    });
  }

  const center = document.createElement('div');
  center.className = 'match-center';
  const timer = document.createElement('div');
  timer.className = 'match-timer';
  timer.textContent = String(GLOBAL.roundTime);
  const roundTag = document.createElement('div');
  roundTag.className = 'match-round';
  roundTag.textContent = 'ROUND 1';
  // The timer and round counter sit exactly between the two bars.
  // The running score right next to the round count. Each number wears
  // its fighter's health-bar color.
  const scoreTag = document.createElement('div');
  scoreTag.className = 'match-score';
  const scoreP1 = document.createElement('span');
  scoreP1.className = 'score-p1';
  scoreP1.textContent = '0';
  const scoreDash = document.createElement('span');
  scoreDash.className = 'score-dash';
  scoreDash.textContent = ' - ';
  const scoreP2 = document.createElement('span');
  scoreP2.className = 'score-p2';
  scoreP2.textContent = '0';
  scoreTag.append(scoreP1, scoreDash, scoreP2);
  center.append(timer, roundTag, scoreTag);
  // Between the two bars (inserted before P2's side, not after it).
  root.insertBefore(center, root.children[1]);

  // ---- Round banner -----------------------------------------
  const banner = document.createElement('div');
  banner.id = 'round-banner';
  document.body.appendChild(banner);
  let bannerTimer = 0;

  // ---- Floating damage numbers ------------------------------
  const damageLayer = document.createElement('div');
  damageLayer.id = 'damage-numbers';
  document.body.appendChild(damageLayer);

  // ---- Results overlay --------------------------------------
  const results = document.createElement('div');
  results.id = 'results';

  const card = document.createElement('div');
  card.className = 'results-card';

  const kicker = document.createElement('div');
  kicker.className = 'results-kicker';
  kicker.textContent = 'MATCH OVER';

  const title = document.createElement('h1');
  title.className = 'results-title';

  const actions = document.createElement('div');
  actions.className = 'results-actions';

  const button = document.createElement('button');
  button.type = 'button';
  button.className = 'results-button';
  button.textContent = 'REMATCH';
  button.addEventListener('click', () => {
    if (onRematch) onRematch();
  });

  const changeButton = document.createElement('button');
  changeButton.type = 'button';
  changeButton.className = 'results-button is-secondary';
  changeButton.textContent = 'CHANGE WEAPONS';
  changeButton.addEventListener('click', () => {
    if (onChangeWeapons) onChangeWeapons();
  });

  const customizeButton = document.createElement('button');
  customizeButton.type = 'button';
  customizeButton.className = 'results-button is-secondary';
  customizeButton.textContent = 'CUSTOMIZE';
  customizeButton.addEventListener('click', () => {
    if (onCustomize) onCustomize();
  });

  const mapButton = document.createElement('button');
  mapButton.type = 'button';
  mapButton.className = 'results-button is-secondary';
  mapButton.textContent = 'CHANGE MAP';
  mapButton.addEventListener('click', () => {
    if (onMaps) onMaps();
  });

  const modeButton = document.createElement('button');
  modeButton.type = 'button';
  modeButton.className = 'results-button is-secondary';
  modeButton.textContent = 'CHANGE MODE';
  modeButton.addEventListener('click', () => {
    if (onModes) onModes();
  });

  const settingsButton = document.createElement('button');
  settingsButton.type = 'button';
  settingsButton.className = 'results-button is-secondary';
  settingsButton.textContent = 'SETTINGS';
  settingsButton.addEventListener('click', () => {
    if (onSettings) onSettings();
  });

  actions.append(button, changeButton, customizeButton, mapButton, modeButton, settingsButton);
  card.append(kicker, title, actions);
  results.appendChild(card);
  document.body.appendChild(results);



  // ---- Public API -------------------------------------------
  function setRoundWins(index, wins) {
    // Wins are shown as a number beside the name and as the score.
    sides[index].winCount.textContent = wins > 0 ? String(wins) : '';
    sides[index].wins = wins;
    scoreP1.textContent = String(sides[0].wins || 0);
    scoreP2.textContent = String(sides[1].wins || 0);
  }

  function setRound(round) {
    roundTag.textContent = Number.isFinite(round) ? `ROUND ${round}` : 'ENDLESS';
  }

  // Hide what doesn't apply: an endless match has no round target, and a
  // fight without a clock has no timer.
  function setMatchLimits({ roundsInfinite = false, timeInfinite = false } = {}) {
    // An endless fight shows no clock at all (and no round target).
    timer.style.display = timeInfinite ? 'none' : '';
    roundTag.style.display = roundsInfinite ? 'none' : '';
    // With no clock the score gets the space and is drawn bigger.
    scoreTag.classList.toggle('is-big', timeInfinite);
  }

  // Fighter name for a side, with an optional badge ("BOT", difficulty...).
  function setPlayerLabel(index, label, badgeText = '') {
    const side = sides[index];
    side.name.textContent = label;
    side.badge.textContent = badgeText;
    side.badge.style.display = badgeText ? '' : 'none';
  }

  // The health bar color is part of customization: tint each side's fill.
  // Bonus health is drawn in the INVERTED color of that same choice.
  function setHealthColor(index, hex) {
    const side = sides[index];
    if (!side) return;
    // Darken the chosen color for the bottom of the gradient.
    const value = parseInt(String(hex).replace('#', ''), 16);
    const r = Math.round(((value >> 16) & 255) * 0.55);
    const g = Math.round(((value >> 8) & 255) * 0.55);
    const b = Math.round((value & 255) * 0.55);
    side.fill.style.background = `linear-gradient(180deg, ${hex}, rgb(${r}, ${g}, ${b}))`;
    // The score number wears the same color.
    if (index === 0) scoreP1.style.color = hex;
    else scoreP2.style.color = hex;
    const inverted = `rgb(${255 - ((value >> 16) & 255)}, ${255 - ((value >> 8) & 255)}, ${255 - (value & 255)})`;
    side.bonus.style.background = inverted;
    // The bonus health number next to the health value uses the same inverted color.
    side.valueBonus.style.color = inverted;
  }

  // Project a world position to the screen and float a number up from it.
  // comboTag > 0 appends the consecutive-hit counter, e.g. "6.00 x2".
  function spawnDamageNumber(position, amount, color = null, type = 'regular', comboTag = 0) {
    const projected = position.clone().project(camera);
    const x = (projected.x * 0.5 + 0.5) * window.innerWidth;
    const y = (-projected.y * 0.5 + 0.5) * window.innerHeight;

    const el = document.createElement('span');
    el.className = `damage-number is-${type}`;
    el.textContent = amount.toFixed(2);
    if (comboTag > 0) {
      const tag = document.createElement('span');
      tag.className = 'combo-tag';
      tag.textContent = `x${comboTag}`;
      el.appendChild(tag);
    }
    el.style.left = `${x}px`;
    el.style.top = `${y}px`;
    el.style.color = color || DAMAGE_COLORS[type] || DAMAGE_COLORS.regular;
    damageLayer.appendChild(el);

    window.setTimeout(() => el.remove(), DAMAGE_NUMBER_LIFE);
  }

  // Floating text for events that are not damage, e.g. "COMBO: Meltdown".
  function spawnPopup(text, position, type = 'combo') {
    const projected = position.clone().project(camera);
    const x = (projected.x * 0.5 + 0.5) * window.innerWidth;
    const y = (-projected.y * 0.5 + 0.5) * window.innerHeight;

    const el = document.createElement('span');
    el.className = `damage-number is-${type}`;
    el.textContent = text;
    el.style.left = `${x}px`;
    el.style.top = `${y}px`;
    damageLayer.appendChild(el);

    window.setTimeout(() => el.remove(), DAMAGE_NUMBER_LIFE);
  }

  // Keep the status chips in sync with a player's active effects.
  function renderStatus(side, list) {
    const seen = new Set();
    for (const status of list) {
      seen.add(status.type);
      let chip = side.chips.get(status.type);
      if (!chip) {
        chip = document.createElement('span');
        chip.className = `status-chip status-${status.type.replace(/:/g, '-')}`;
        side.statusRow.appendChild(chip);
        side.chips.set(status.type, chip);
      }
      const icon = STATUS_ICONS[status.type] || status.type.toUpperCase();
      const stacks = status.stacks > 1 ? status.stacks : '';
      const name = STATUS_NAMES[status.type];
      // Potion buffs show their name in parentheses next to the icon.
      chip.textContent = name
        ? `${icon} (${name}) ${Math.max(0, status.time).toFixed(1)}s`
        : `${icon}${stacks} ${Math.max(0, status.time).toFixed(1)}s`;
    }
    for (const [type, chip] of side.chips) {
      if (!seen.has(type)) {
        chip.remove();
        side.chips.delete(type);
      }
    }
  }

  function showBanner(text, duration = 1.6) {
    banner.textContent = text;
    banner.classList.add('is-visible');
    bannerTimer = duration;
  }

  function showResults(winnerIndex, customTitle = null) {
    title.textContent = customTitle || `PLAYER ${winnerIndex + 1} WINS`;
    results.classList.add('is-visible');
  }

  function hideResults() {
    results.classList.remove('is-visible');
  }

  function update(dt, players, timeLeft) {
    for (const [index, player] of players.entries()) {
      const side = sides[index];
      const max = player.maxHealth;
      const health = player.health;

      side.fill.style.width = `${(health / max) * 100}%`;
      // Bonus health sits on top of the bar (0.1 = 10% of the bar's scale).
      const bonusHealth = player.getBonusHealth ? player.getBonusHealth() : 0;
      side.bonus.style.width = `${Math.min(100, (bonusHealth / max) * 100)}%`;
      // Two decimals, no percentage; bonus health follows in parentheses.
      side.valueHealth.textContent = health.toFixed(2);
      side.valueBonus.textContent = bonusHealth > 0 ? ` (+${bonusHealth.toFixed(2)})` : '';
      side.track.classList.toggle('is-low', health <= max * 0.3);

      // Ghost bar: hold at the old value briefly, then drain to the real one.
      if (health < side.previousHealth) side.ghostDelay = GHOST_DELAY;
      if (side.ghostValue > health) {
        side.ghostDelay = Math.max(0, side.ghostDelay - dt);
        if (side.ghostDelay === 0) {
          side.ghostValue = Math.max(health, side.ghostValue - GHOST_DRAIN * dt);
        }
      } else {
        side.ghostValue = health;
      }
      side.ghost.style.width = `${(side.ghostValue / max) * 100}%`;
      side.previousHealth = health;

      renderStatus(side, player.getStatusList());

      // Feedback like "Blow Dart reloading".
      const notice = player.getNotice();
      side.notice.textContent = notice;
      side.notice.classList.toggle('is-visible', Boolean(notice));

      // Per-hand chips: the weapon's wind-up state next to its ability cooldown.
      ['left', 'right'].forEach((hand, i) => {
        const chip = side.weaponChips[i];
        const weaponName = player.getWeaponName(hand);
        const attack = player.getAttackInfo(hand);
        const charge = player.getCharge(hand);
        const cooldown = player.getCooldown(hand);

        // A 2H weapon answers to both buttons: label the empty hand as shared.
        const partner = hand === 'left' ? 'right' : 'left';
        const partnerId = player.getHandWeaponId(partner);
        const shared2H = !player.getHandWeaponId(hand) && partnerId
          && GAME_CONFIG.weapons[partnerId] && GAME_CONFIG.weapons[partnerId].hands === 2;

        const windup = attack && attack.phase === 'windup'
          ? `${Math.max(0, attack.windUp - attack.elapsed).toFixed(2)}s`
          : charge
            ? `${charge.time.toFixed(1)}s`
            : 'ready';
        const ability = cooldown > 0 ? `${cooldown.toFixed(1)}s` : 'ready';

        // Ammo is shown for limited weapons, e.g. "Throwing Knives x5".
        const ammo = player.getAmmoState(hand);
        const ammoText = ammo.value === Infinity ? '' : ` x${ammo.value}`;

        // Reloading: the hand's real cooldown (the cannon's reload is a named
        // cooldown that starts after the shot), or the ammo refill (snowball).
        const handWeapon = player.getHandWeaponId(hand);
        const handWeaponStats = handWeapon ? GAME_CONFIG.weapons[handWeapon] : null;
        const isRangedHand = handWeaponStats && handWeaponStats.category !== 'melee';
        // The cannon's reload is its own cooldown - not the longer Chain
        // Shot ability cooldown that also runs on that hand.
        const reloadCd = handWeapon === 'cannon' && player.getCooldownFor
          ? player.getCooldownFor(hand, 'cannonReload')
          : isRangedHand ? cooldown : 0;
        const attackCd = Math.max(
          player.getAttackCooldown ? player.getAttackCooldown(hand) : 0,
          reloadCd
        );
        const ammoWait = ammo.refillEvery > 0 && ammo.value < ammo.max ? ammo.refillEvery - ammo.timer : 0;
        const reload = attackCd > 0 ? `${attackCd.toFixed(1)}s` : ammoWait > 0 ? `${ammoWait.toFixed(1)}s` : 'ready';
        const weaponLabel = `${weaponName}${ammoText}`;

        // The button that presses this weapon, e.g. "(F) Daggers".
        const code = hand === 'left' ? player.controls.leftHand : player.controls.rightHand;
        const keyLabel = code.startsWith('Key') ? code.slice(3) : code;

        if (shared2H) {
          // A 2H weapon already has its own chip: hide the empty hand's.
          chip.style.display = 'none';
          return;
        }
        chip.style.display = '';

        // Ranged/throwing hands show Reload; melee hands (incl. melee-throwable) show Windup.
        const handWeaponId = player.getHandWeaponId(hand);
        const handStats = handWeaponId ? GAME_CONFIG.weapons[handWeaponId] : null;
        const showReload = handStats && handStats.category !== 'melee';
        const stateText = showReload ? `Reload ${reload}` : `Windup ${windup}`;
        chip.textContent = `(${keyLabel}) ${weaponName} · ${stateText} · Ability ${ability}`;
        chip.className = `weapon-chip ${windup !== 'ready' ? 'is-windup' : ability !== 'ready' ? 'is-cooling' : 'is-ready'}`;
      });

      const dodgeCooldown = player.getDodgeCooldown();
      // Only the Scythe melts you into a puddle; everything else is a slide.
      const dodgeName = player.getHandWeaponId('left') === 'scythe' || player.getHandWeaponId('right') === 'scythe'
        ? 'PUDDLE'
        : 'SLIDE';
      // Show the key next to it, the same way the hand chips do: "(F) Daggers".
      const dodgeCode = (player.controls && player.controls.dodge) || '';
      const dodgeKey = dodgeCode === 'ShiftLeft' ? 'L-SHIFT'
        : dodgeCode === 'ShiftRight' ? 'R-SHIFT'
          : dodgeCode.startsWith('Key') ? dodgeCode.slice(3) : dodgeCode;
      const dodgeLabel = dodgeKey ? `(${dodgeKey}) ` : '';
      side.dodgeChip.textContent = dodgeCooldown > 0 ? `${dodgeLabel}${dodgeName} ${dodgeCooldown.toFixed(1)}s` : `${dodgeLabel}${dodgeName} READY`;
      side.dodgeChip.classList.toggle('is-cooling', dodgeCooldown > 0);
    }

    // An infinite round timer shows a lemniscate.
    timer.textContent = Number.isFinite(timeLeft) ? String(Math.max(0, Math.ceil(timeLeft))) : '\u221E';
    timer.classList.toggle('is-low', timeLeft <= 10);

    if (bannerTimer > 0) {
      bannerTimer -= dt;
      if (bannerTimer <= 0) banner.classList.remove('is-visible');
    }
  }

  // The HUD is hidden while a full-screen menu is open.
  function setVisible(visible) {
    root.style.display = visible ? '' : 'none';
  }

  return { update, setRoundWins, setRound, setMatchLimits, setPlayerLabel, setHealthColor, spawnDamageNumber, spawnPopup, showBanner, showResults, hideResults, setVisible, element: root };
}
