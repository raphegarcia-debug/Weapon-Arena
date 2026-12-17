// Weapon select (early slice of the menus milestone): each player first picks
// a grip (1H or 2H), then equips weapons, then both ready up to enter.
// Keyboard-driven so two players can use one keyboard.

import { AVAILABLE_WEAPONS, describeWeapon, MELEE_THROWABLE } from '../combat/weapons.js';
import { loadSaved, saveSaved } from './storage.js';

const CONTROLS = GAME_CONFIG.controls;
const WEAPON_CFG = GAME_CONFIG.weapons;
// The Scythe is a boss weapon: it only appears once the boss has been beaten.
// Boss weapons unlock when their boss is beaten (`<weaponId>Unlocked`).
const isLocked = (id) => WEAPON_CFG[id].bossWeapon && !loadSaved(`${id}Unlocked`, false);
const oneHanded = () => AVAILABLE_WEAPONS.filter((id) => WEAPON_CFG[id].hands !== 2 && !isLocked(id));
const twoHanded = () => AVAILABLE_WEAPONS.filter((id) => WEAPON_CFG[id].hands === 2 && !isLocked(id));

// Picks one entry at random (null for an empty list).
function pick(list) {
  return list.length ? list[Math.floor(Math.random() * list.length)] : null;
}

// A random, legal loadout (a 1H pair or one 2H weapon). Also used by main.js
// to re-roll a fighter who picked the RANDOM option at the start of a round.
// With 1H weapons the first hand gets a plain melee weapon (no shield, no
// melee-throwable) and the second hand gets one of the rest.
export function rollLoadout() {
  if (Math.random() < 0.5) {
    return { left: null, right: pick(twoHanded()) };
  }
  const all = oneHanded();
  const meleeOnly = all.filter((id) => WEAPON_CFG[id].category === 'melee'
    && id !== 'spikedShield'
    && !MELEE_THROWABLE.has(id));
  const left = pick(meleeOnly);
  const right = pick(all.filter((id) => id !== left));
  return { left, right };
}

function weaponEffectLabel(effects) {
  return effects.length ? effects.join(' + ') : 'none';
}

export function createWeaponSelect(container, { onStart, onBack }) {
  const root = document.createElement('div');
  root.id = 'weapon-select';
  // The ◀ ▶ buttons are for tapping; keyboard players don't need them.
  const isTouch = 'ontouchstart' in window || navigator.maxTouchPoints > 0;
  root.classList.toggle('is-touch', isTouch);

  const title = document.createElement('div');
  title.className = 'ws-title';
  title.textContent = 'CHOOSE YOUR ARMS';
  root.appendChild(title);

  const subtitle = document.createElement('div');
  subtitle.className = 'ws-subtitle';
  subtitle.textContent = 'First choose your grip: 1H (a weapon per hand) or 2H (one weapon, both hands). Tap the panels on touch, then press READY (P1: G / P2: L) to enter.';
  root.appendChild(subtitle);

  const columns = document.createElement('div');
  columns.className = 'ws-players';
  root.appendChild(columns);

  const footer = document.createElement('div');
  footer.className = 'ws-foot';
  const footerText = document.createElement('span');
  footerText.textContent = 'More weapons unlock as the milestones land.';
  footer.appendChild(footerText);

  // Mouse users need a way back too (keyboard users press Esc).
  if (onBack) {
    const back = document.createElement('button');
    back.type = 'button';
    back.className = 'ws-back';
    back.textContent = '\u25C0 BACK (Esc)';
    back.addEventListener('pointerdown', (event) => {
      event.preventDefault();
      close();
      onBack();
    });
    footer.appendChild(back);
  }
  root.appendChild(footer);

  container.appendChild(root);

  // A visible ✕ for phones (Esc isn't available there).
  const closeX = document.createElement('button');
  closeX.type = 'button';
  closeX.className = 'ws-close-x';
  closeX.textContent = '\u2715';
  closeX.title = 'Back';
  closeX.addEventListener('pointerdown', (event) => {
    event.preventDefault();
    close();
    if (onBack) onBack();
  });
  root.appendChild(closeX);

  // ---- Per-player state -------------------------------------
  const states = [0, 1].map(() => ({
    mode: '1H', // 1H = weapon per hand, 2H = one weapon in both hands
    slots: [oneHanded()[0] || null, oneHanded()[1] || oneHanded()[0] || null],
    active: 0, // 0 = grip row, 1 = left hand, 2 = right hand
    ready: false,
    random: false, // the RANDOM option: re-roll every round
  }));

  const controls = [CONTROLS.p1, CONTROLS.p2];
  const views = [];
  let isOpen = false;

  // ---- Panels -----------------------------------------------
  for (const index of [0, 1]) {
    const panel = document.createElement('div');
    panel.className = `ws-player p${index + 1}`;

    const name = document.createElement('div');
    name.className = 'ws-name';
    name.textContent = `PLAYER ${index + 1}`;

    // Randomize item: sits on top of the grip row, centered.
    const randomizeItem = document.createElement('button');
    randomizeItem.type = 'button';
    randomizeItem.className = 'ws-randomize';
    randomizeItem.textContent = '\u2684 RANDOMIZE';
    randomizeItem.addEventListener('pointerdown', (event) => {
      event.preventDefault();
      selectRandom(index);
    });

    const modes = document.createElement('div');
    modes.className = 'ws-modes';
    const modeEls = ['1H', '2H'].map((mode) => {
      const el = document.createElement('div');
      el.className = 'ws-mode';
      el.textContent = mode === '1H' ? '1-HANDED' : '2-HANDED';
      // Touch: pick this grip directly.
      el.addEventListener('pointerdown', (event) => {
        event.preventDefault();
        const state = states[index];
        if (state.ready) return;
        setMode(state, mode);
        state.active = 0;
        render();
      });
      modes.appendChild(el);
      return el;
    });

    const slots = document.createElement('div');
    slots.className = 'ws-slots';
    const slotEls = [];
    for (const slotIndex of [0, 1]) {
      const slot = document.createElement('div');
      slot.className = 'ws-slot';
      // Touch: tap to focus, tap again to cycle.
      slot.addEventListener('pointerdown', (event) => {
        event.preventDefault();
        const state = states[index];
        if (state.ready) return;
        if (state.active === slotIndex + 1) cycle(index, 1);
        else {
          state.active = slotIndex + 1;
          render();
        }
      });
      slots.appendChild(slot);
      slotEls.push(slot);
    }

    // Touch arrows: cycle the focused section backward/forward.
    const touchRow = document.createElement('div');
    touchRow.className = 'ws-touch';
    const touchButton = (label, direction) => {
      const el = document.createElement('button');
      el.type = 'button';
      el.className = 'ws-touch-btn';
      el.textContent = label;
      el.addEventListener('pointerdown', (event) => {
        event.preventDefault();
        cycle(index, direction);
      });
      touchRow.appendChild(el);
    };
    touchButton('\u25C0', -1);
    touchButton('\u25B6', 1);

    // Combo badge: shown when the pair unlocks a combo.
    const comboBadge = document.createElement('div');
    comboBadge.className = 'ws-combo';
    comboBadge.style.display = 'none';

    const detail = document.createElement('div');
    detail.className = 'ws-detail';

    const keys = document.createElement('div');
    keys.className = 'ws-keys';
    const keyName = (code) => (code.startsWith('Key') ? code.slice(3) : code);
    keys.textContent = `${keyName(controls[index].left)}/${keyName(controls[index].right)} change · ${keyName(controls[index].up)}/${keyName(controls[index].down)} section · ${keyName(controls[index].rightHand)} ready`;

    // A real button, so mouse players see it is clickable too.
    const ready = document.createElement('button');
    ready.type = 'button';
    ready.className = 'ws-ready';
    ready.textContent = 'READY';
    // Touch: tap to ready up / back out.
    ready.addEventListener('pointerdown', (event) => {
      event.preventDefault();
      const state = states[index];
      state.ready = !state.ready;
      render();
      maybeStart();
    });

    panel.append(name, randomizeItem, modes, slots, comboBadge, touchRow, detail, keys, ready);
    columns.appendChild(panel);
    views.push({ panel, randomizeItem, modes, modeEls, slotEls, comboBadge, detail, ready });
  }

  // ---- Actions ----------------------------------------------
  function setMode(state, mode) {
    if (state.mode === mode) return;
    state.random = false; // choosing by hand turns RANDOM off
    state.mode = mode;
    if (mode === '2H') {
      // One weapon fills both hands.
      state.slots = [null, twoHanded()[0] || null];
      if (state.active === 1) state.active = 2;
    } else {
      state.slots = [oneHanded()[0] || null, oneHanded()[1] || oneHanded()[0] || null];
    }
  }

  // Randomize one fighter's grip and weapons.
  function randomizePlayer(index) {
    const state = states[index];
    if (state.ready || state.enabled === false) return;
    const rolled = rollLoadout();
    state.mode = rolled.left ? '1H' : '2H';
    state.slots = [rolled.left, rolled.right];
    if (state.mode === '2H' && state.active === 1) state.active = 2;
    render();
  }

  // Selecting the RANDOM item turns it on: while on, this fighter is
  // re-rolled at the start of every round. Picking a weapon by hand (or
  // moving focus off the item) turns it back off.
  function selectRandom(index) {
    const state = states[index];
    if (state.ready || state.enabled === false) return;
    state.active = -1;
    state.random = true;
    randomizePlayer(index); // also re-rolls when it is already on
  }

  // R randomizes everyone.
  function randomizeAll() {
    for (let index = 0; index < states.length; index += 1) randomizePlayer(index);
  }

  function cycle(weaponIndex, direction) {
    const state = states[weaponIndex];
    if (state.enabled === false) return;
    // The randomize item: pressing left/right rolls new weapons.
    if (state.active === -1) {
      selectRandom(weaponIndex);
      return;
    }
    if (state.active === 0) {
      // Grip row: switch between 1H and 2H.
      setMode(state, state.mode === '1H' ? '2H' : '1H');
      render();
      return;
    }
    const list = state.mode === '2H' ? twoHanded() : oneHanded();
    if (list.length < 2) return;
    // Picking a weapon by hand turns RANDOM off.
    state.random = false;
    const slot = state.active - 1;
    const current = list.indexOf(state.slots[slot]);
    state.slots[slot] = list[(current + direction + list.length) % list.length];
    render();
  }

  function moveFocus(weaponIndex, direction) {
    const state = states[weaponIndex];
    if (state.enabled === false) return;
    // Focus order: randomize item (-1), grip row (0), then the weapon slots.
    const items = state.mode === '2H' ? [-1, 0, 2] : [-1, 0, 1, 2];
    const current = items.indexOf(state.active);
    state.active = items[(current + direction + items.length) % items.length];
    if (state.active === -1) {
      // Landing on the RANDOM item turns it on.
      if (!state.random) {
        state.random = true;
        randomizePlayer(weaponIndex);
        return;
      }
    } else {
      // Leaving it turns RANDOM off.
      state.random = false;
    }
    render();
  }

  function maybeStart() {
    if (!states.filter((state) => state.enabled !== false).every((state) => state.ready)) return;
    const loadouts = states.map((state) => ({ left: state.slots[0], right: state.slots[1], random: state.random }));
    // Remember the picks for the next match.
    saveSaved('loadouts', loadouts);
    close();
    onStart(loadouts);
  }

  // ---- Rendering --------------------------------------------
  function render() {
    for (const index of [0, 1]) {
      const state = states[index];
      const view = views[index];
      view.panel.classList.toggle('is-ready', state.ready);
      view.randomizeItem.classList.toggle('is-active', !state.ready && state.active === -1);
      view.randomizeItem.classList.toggle('is-random', state.random);
      view.randomizeItem.textContent = state.random ? '\u2684 RANDOM: ON' : '\u2684 RANDOM: OFF';

      view.modeEls.forEach((el, i) => {
        el.classList.toggle('is-current', state.mode === (i === 0 ? '1H' : '2H'));
      });
      view.modes.classList.toggle('is-active', !state.ready && state.active === 0);

      for (const slotIndex of [0, 1]) {
        const slot = view.slotEls[slotIndex];
        const weaponId = state.slots[slotIndex];
        const info = weaponId ? describeWeapon(weaponId) : null;
        // A 2H weapon fills both hands: show one wide tab instead of two.
        slot.style.display = state.mode === '2H' && slotIndex === 0 ? 'none' : '';
        slot.textContent = info ? info.name : 'EMPTY';
        slot.classList.toggle('is-active', !state.ready && state.active === slotIndex + 1);
        slot.dataset.slot = state.mode === '2H' ? 'weapon' : slotIndex === 0 ? 'left' : 'right';
      }

      // Combo badge for the chosen pair.
      const combo = state.mode === '1H'
        ? GAME_CONFIG.combos.find((entry) => entry.weapons.every((weapon) => state.slots.includes(weapon)))
        : null;
      if (combo) {
        view.comboBadge.textContent = combo.name === 'Broom Flight'
          ? `\u26D3 ${combo.name} \u2014 ability unlocked`
          : `\u26D3 ${combo.name}`;
        view.comboBadge.style.display = '';
      } else {
        view.comboBadge.style.display = 'none';
      }

      view.detail.replaceChildren();
      if (state.active === 0) {
        const prompt = document.createElement('div');
        prompt.className = 'ws-detail-name';
        prompt.textContent = 'CHOOSE YOUR GRIP';
        const hint = document.createElement('div');
        hint.className = 'ws-detail-moves';
        hint.textContent = '1-HANDED: a weapon in each hand. 2-HANDED: one big weapon that fills both hands.';
        view.detail.append(prompt, hint);
      } else {
        const otherHand = state.active === 1 ? state.slots[1] : state.slots[0];
        const info = state.slots[state.active - 1] ? describeWeapon(state.slots[state.active - 1], otherHand) : null;
        if (info) {
          const heading = document.createElement('div');
          heading.className = 'ws-detail-name';
          heading.textContent = `${info.name} · ${info.hands}H ${info.category.toUpperCase()}`;

          const stats = document.createElement('div');
          stats.className = 'ws-detail-stats';
          stats.textContent = `Damage ${info.damage} · Speed ${Number(info.attackInterval).toFixed(2)}s · Range ${info.range}m · On hit: ${weaponEffectLabel(info.effects)}`;

          const moves = document.createElement('div');
          moves.className = 'ws-detail-moves';
          moves.textContent = info.moves.join(' · ');

          const ability = document.createElement('div');
          ability.className = 'ws-detail-ability';
          ability.textContent = info.ability ? `${info.ability} - ${info.abilityDesc}` : 'No ability yet.';

          const worksOn = document.createElement('div');
          worksOn.className = 'ws-detail-moves';
          if (info.worksOn && info.worksOn.length) worksOn.textContent = `Works on: ${info.worksOn.join(', ')}`;

          view.detail.append(heading, stats, moves, ability, worksOn);
        }
      }

      view.ready.textContent = state.ready ? 'READY' : 'NOT READY';
    }
  }

  // ---- Input ------------------------------------------------
  function onKeyDown(event) {
    if (!isOpen) return;
    const code = event.code;

    if (code === 'Escape') {
      close();
      if (onBack) onBack();
      event.preventDefault();
      // Don't let the same press also reach the menu that just opened.
      event.stopImmediatePropagation();
      return;
    }

    // R randomizes everyone's grip and weapons.
    if (code === 'KeyR') {
      randomizeAll();
      event.preventDefault();
      return;
    }

    for (const index of [0, 1]) {
      const state = states[index];
      if (state.enabled === false) continue;
      const playerControls = controls[index];

      // A ready player can only un-ready.
      if (state.ready && code !== playerControls.rightHand) continue;

      if (code === playerControls.left || code === playerControls.right) {
        cycle(index, code === playerControls.right ? 1 : -1);
        event.preventDefault();
        return;
      }
      if (code === playerControls.up || code === playerControls.down) {
        moveFocus(index, code === playerControls.down ? 1 : -1);
        event.preventDefault();
        return;
      }
      if (code === playerControls.rightHand) {
        // The randomize item counts as an item: confirming it rolls new weapons.
        state.ready = !state.ready;
        render();
        maybeStart();
        event.preventDefault();
        // A ready press can open the next menu: keep it to one menu.
        event.stopImmediatePropagation();
        return;
      }
    }
  }

  window.addEventListener('keydown', onKeyDown);

  // onlyFirst: a boss fight only lets P1 pick (the boss is locked).
  function open(onlyFirst = false) {
    isOpen = true;
    // Opening the selection keeps the fighters' current picks: RANDOM is
    // off until someone selects it, and nothing is re-rolled behind their back.
    for (const [index, state] of states.entries()) {
      state.ready = false;
      state.active = 0;
      state.random = false;
      state.enabled = !(onlyFirst && index === 1);
      views[index].panel.style.display = state.enabled ? '' : 'none';
    }
    root.classList.add('is-visible');
    render();
  }

  function close() {
    isOpen = false;
    root.classList.remove('is-visible');
  }

  render();

  return { open, close, isOpen: () => isOpen };
}
