// Customization screen (spec section 11): P1 and P2 side by side, each with a
// rotating 3D preview and 13 option rows (skin, hair, hat, accessory, top,
// bottoms, shoes - each color right after its item). Keyboard-driven for two
// players on one keyboard, with clickable rows and color swatches.
// Cosmetic only; saved to localStorage through the safe helpers.

import { resolveLook } from '../entities/character.js';
import { loadSaved, saveSaved } from './storage.js';

const CUSTOMIZATION = GAME_CONFIG.customization;
const CONTROLS = GAME_CONFIG.controls;
const STORAGE_KEY = 'looks';

// The 13 pickable slots in menu order.
const SLOTS = [
  { key: 'skin', label: 'Skin', list: 'skinColors' },
  { key: 'hair', label: 'Hair', list: 'hairStyles' },
  { key: 'hairColor', label: 'Hair color', list: 'palette', color: true },
  { key: 'hat', label: 'Hat', list: 'hats' },
  { key: 'hatColor', label: 'Hat color', list: 'palette', color: true },
  { key: 'accessory', label: 'Accessory', list: 'accessories' },
  { key: 'accessoryColor', label: 'Accessory color', list: 'palette', color: true },
  { key: 'top', label: 'Top', list: 'tops' },
  { key: 'topColor', label: 'Top color', list: 'palette', color: true },
  { key: 'bottom', label: 'Bottoms', list: 'bottoms' },
  { key: 'bottomColor', label: 'Bottoms color', list: 'palette', color: true },
  { key: 'shoes', label: 'Shoes', list: 'shoes' },
  { key: 'shoesColor', label: 'Shoes color', list: 'palette', color: true },
  // Identity colors: the HUD health bar and the outline (dropped weapons +
  // the ring under the fighter).
  { key: 'healthColor', label: 'Health bar', list: 'palette', color: true },
  { key: 'weaponColor', label: 'Outline', list: 'palette', color: true, exclude: CUSTOMIZATION.weaponOutlineExclude },
];

// The options a slot offers (weapon outline skips colors that vanish on the floor).
function optionsFor(slot) {
  const list = CUSTOMIZATION[slot.list];
  return slot.exclude ? list.filter((entry) => !slot.exclude.includes(entry.id)) : list;
}

// ---- Persistence -------------------------------------------
export function loadLooks() {
  const saved = loadSaved(STORAGE_KEY, null);
  return [0, 1].map((index) => {
    const key = index === 0 ? 'p1' : 'p2';
    const look = { ...CUSTOMIZATION.defaults[key], ...(saved ? saved[index] : null) };
    // Drop saved options that are no longer offered (e.g. removed colors).
    for (const slot of SLOTS) {
      const options = optionsFor(slot);
      if (!options.some((entry) => entry.id === look[slot.key])) {
        look[slot.key] = options.some((entry) => entry.id === CUSTOMIZATION.defaults[key][slot.key])
          ? CUSTOMIZATION.defaults[key][slot.key]
          : options[0].id;
      }
    }
    return look;
  });
}

export function saveLooks(looks) {
  saveSaved(STORAGE_KEY, looks);
}

// ---- Screen ------------------------------------------------
export function createCustomizeScreen(container, { preview, onDone, onBack }) {
  const root = document.createElement('div');
  root.id = 'customize-screen';

  const header = document.createElement('div');
  header.className = 'cz-header';
  const title = document.createElement('div');
  title.className = 'cz-title';
  title.textContent = 'CUSTOMIZE YOUR FIGHTERS';
  const hint = document.createElement('div');
  hint.className = 'cz-hint';
  hint.textContent = 'Everything here is cosmetic - it never changes stats or hitboxes.';
  header.append(title, hint);
  root.appendChild(header);

  const columns = document.createElement('div');
  columns.className = 'cz-players';
  root.appendChild(columns);

  const footer = document.createElement('div');
  footer.className = 'cz-footer';
  const footerKeys = document.createElement('span');
  footerKeys.textContent = 'P1: W/S row · A/D change · F randomize · G ready    P2: arrows · K randomize · L ready';
  const backButton = document.createElement('button');
  backButton.type = 'button';
  backButton.className = 'cz-button cz-back';
  backButton.textContent = '\u25C0 BACK (Esc)';
  backButton.addEventListener('pointerdown', (event) => {
    event.preventDefault();
    close();
    if (onBack) onBack();
  });
  footer.append(footerKeys, backButton);
  root.appendChild(footer);

  container.appendChild(root);

  // A visible ✕ for phones (Esc isn't available there).
  const closeX = document.createElement('button');
  closeX.type = 'button';
  closeX.className = 'cz-close-x';
  closeX.textContent = '\u2715';
  closeX.title = 'Back';
  closeX.addEventListener('pointerdown', (event) => {
    event.preventDefault();
    close();
    if (onBack) onBack();
  });
  root.appendChild(closeX);

  // ---- Per-player state -------------------------------------
  const states = [0, 1].map(() => ({ look: {}, cursor: 0, ready: false }));
  const views = [];
  let isOpen = false;

  for (const index of [0, 1]) {
    const panel = document.createElement('div');
    panel.className = `cz-player p${index + 1}`;

    const name = document.createElement('div');
    name.className = 'cz-name';
    name.textContent = `PLAYER ${index + 1}`;
    panel.appendChild(name);

    // Editable fighter name (saved with the look).
    const nameInput = document.createElement('input');
    nameInput.type = 'text';
    nameInput.maxLength = 23;
    nameInput.className = 'cz-name-input';
    nameInput.placeholder = `PLAYER ${index + 1}`;
    nameInput.addEventListener('input', () => {
      states[index].look.name = nameInput.value;
    });
    // Enter finishes naming (and gives the keyboard back to the menu).
    nameInput.addEventListener('keydown', (event) => {
      if (event.code !== 'Enter') return;
      nameInput.blur();
      event.preventDefault();
    });
    panel.appendChild(nameInput);

    const rowsEl = document.createElement('div');
    rowsEl.className = 'cz-rows';
    const rows = SLOTS.map((slot, slotIndex) => {
      const row = document.createElement('div');
      row.className = 'cz-row';

      const label = document.createElement('span');
      label.className = 'cz-label';
      label.textContent = slot.label;

      const prev = document.createElement('button');
      prev.type = 'button';
      prev.className = 'cz-arrow';
      prev.textContent = '\u25C0';

      const value = document.createElement('span');
      value.className = 'cz-value';

      const chip = document.createElement('i');
      chip.className = 'cz-chip';
      value.appendChild(chip);

      const text = document.createElement('span');
      value.appendChild(text);

      const next = document.createElement('button');
      next.type = 'button';
      next.className = 'cz-arrow';
      next.textContent = '\u25B6';

      prev.addEventListener('pointerdown', (event) => {
        event.preventDefault();
        states[index].cursor = slotIndex;
        cycle(index, -1);
      });
      next.addEventListener('pointerdown', (event) => {
        event.preventDefault();
        states[index].cursor = slotIndex;
        cycle(index, 1);
      });
      row.addEventListener('pointerdown', () => {
        if (!states[index].ready) {
          states[index].cursor = slotIndex;
          render();
        }
      });

      row.append(label, prev, value, next);
      rowsEl.appendChild(row);
      return { row, text, chip };
    });
    panel.appendChild(rowsEl);

    // Palette swatches for the highlighted color slot.
    const swatches = document.createElement('div');
    swatches.className = 'cz-swatches';
    panel.appendChild(swatches);

    // Buttons: randomize, reset, ready.
    const actions = document.createElement('div');
    actions.className = 'cz-actions';
    const makeButton = (labelText, handler, extraClass = '') => {
      const button = document.createElement('button');
      button.type = 'button';
      button.className = `cz-button ${extraClass}`.trim();
      button.textContent = labelText;
      button.addEventListener('pointerdown', (event) => {
        event.preventDefault();
        handler();
      });
      actions.appendChild(button);
      return button;
    };
    makeButton('RANDOMIZE', () => randomize(index));
    makeButton('RESET', () => resetLooks(index));
    const readyButton = makeButton('NOT READY', () => toggleReady(index), 'is-ready-button');
    panel.appendChild(actions);

    columns.appendChild(panel);
    views.push({ panel, name, nameInput, rows, swatches, readyButton });
  }

  // ---- Actions ----------------------------------------------
  // Live changes only touch the preview: nothing is saved until both
  // fighters press READY, so browsing options never sticks.
  function changed() {
    preview.setLooks(states.map((state) => resolveLook(state.look)));
    render();
  }

  function cycle(playerIndex, direction) {
    const state = states[playerIndex];
    if (state.ready || state.enabled === false) return;
    const slot = SLOTS[state.cursor];
    const list = optionsFor(slot);
    const current = list.findIndex((entry) => entry.id === state.look[slot.key]);
    const next = list[(current + direction + list.length) % list.length];
    state.look[slot.key] = next.id;
    changed();
  }

  function randomize(playerIndex) {
    const state = states[playerIndex];
    if (state.ready || state.enabled === false) return;
    for (const slot of SLOTS) {
      const list = optionsFor(slot);
      state.look[slot.key] = list[Math.floor(Math.random() * list.length)].id;
    }
    // Config rule: both fighters never randomize into the same top color.
    if (CUSTOMIZATION.rules.randomizeAvoidsSameTopColor) {
      let guard = 0;
      while (states[0].look.topColor === states[1].look.topColor && guard < 20) {
        const list = CUSTOMIZATION.palette;
        states[1].look.topColor = list[Math.floor(Math.random() * list.length)].id;
        guard += 1;
      }
    }
    changed();
  }

  function resetLooks(playerIndex) {
    if (states[playerIndex].enabled === false) return;
    states[playerIndex].look = { ...CUSTOMIZATION.defaults[playerIndex === 0 ? 'p1' : 'p2'] };
    changed();
  }

  function toggleReady(playerIndex) {
    if (states[playerIndex].enabled === false) return;
    states[playerIndex].ready = !states[playerIndex].ready;
    render();
    // A boss fight only waits for P1.
    if (!states.filter((state) => state.enabled !== false).every((state) => state.ready)) return;
    // Both fighters are ready: save and move on.
    const looks = states.map((state) => ({ ...state.look }));
    saveLooks(looks);
    close();
    onDone(looks);
  }

  // ---- Rendering --------------------------------------------
  function render() {
    for (const [index, state] of states.entries()) {
      const view = views[index];
      view.panel.classList.toggle('is-ready', state.ready);

      view.rows.forEach((rowView, slotIndex) => {
        const slot = SLOTS[slotIndex];
        const list = optionsFor(slot);
        const entry = list.find((item) => item.id === state.look[slot.key]) || list[0];
        rowView.row.classList.toggle('is-active', !state.ready && state.cursor === slotIndex);
        rowView.text.textContent = entry ? entry.name : '-';
        rowView.chip.style.display = entry && entry.hex ? '' : 'none';
        if (entry && entry.hex) rowView.chip.style.background = entry.hex;
      });

      // Swatches for the highlighted color slot.
      view.swatches.replaceChildren();
      const active = SLOTS[state.cursor];
      if (active.color && !state.ready) {
        for (const entry of optionsFor(active)) {
          const swatch = document.createElement('button');
          swatch.type = 'button';
          swatch.className = 'cz-swatch';
          swatch.title = entry.name;
          swatch.style.background = entry.hex;
          swatch.classList.toggle('is-current', state.look[active.key] === entry.id);
          swatch.addEventListener('pointerdown', (event) => {
            event.preventDefault();
            state.look[active.key] = entry.id;
            changed();
          });
          view.swatches.appendChild(swatch);
        }
      }

      view.readyButton.textContent = state.ready ? 'READY' : 'NOT READY';
    }
  }

  // ---- Input ------------------------------------------------
  function onKeyDown(event) {
    if (!isOpen) return;
    // While renaming, the text input takes the keys.
    if (event.target && (event.target.tagName === 'INPUT' || event.target.tagName === 'TEXTAREA')) return;
    const code = event.code;

    if (code === 'Escape') {
      close();
      if (onBack) onBack();
      event.preventDefault();
      return;
    }

    for (const index of [0, 1]) {
      const state = states[index];
      if (state.enabled === false) continue;
      const playerControls = CONTROLS[index === 0 ? 'p1' : 'p2'];

      // A ready player can only un-ready.
      if (state.ready) {
        if (code === playerControls.rightHand) {
          toggleReady(index);
          event.preventDefault();
        }
        continue;
      }

      if (code === playerControls.up || code === playerControls.down) {
        state.cursor = (state.cursor + (code === playerControls.down ? 1 : -1) + SLOTS.length) % SLOTS.length;
        render();
        event.preventDefault();
        return;
      }
      if (code === playerControls.left || code === playerControls.right) {
        cycle(index, code === playerControls.right ? 1 : -1);
        event.preventDefault();
        return;
      }
      if (code === playerControls.leftHand) {
        randomize(index);
        event.preventDefault();
        return;
      }
      if (code === playerControls.rightHand) {
        toggleReady(index);
        event.preventDefault();
        return;
      }
    }
  }

  window.addEventListener('keydown', onKeyDown);

  // labels: optional panel names, e.g. ['PLAYER 1', 'BOT'].
  // onlyFirst: a boss fight customizes only P1 (the boss is locked).
  function open(labels = null, onlyFirst = false) {
    isOpen = true;
    const saved = loadLooks();
    for (const [index, state] of states.entries()) {
      state.look = saved[index];
      state.cursor = 0;
      state.ready = false;
      state.enabled = !(onlyFirst && index === 1);
      views[index].panel.style.display = state.enabled ? '' : 'none';
      views[index].nameInput.value = state.look.name || '';
    }
    if (labels) labels.forEach((label, index) => { if (views[index]) views[index].name.textContent = label; });
    // Boss mode has only one fighter: center it and hide the second avatar.
    if (preview.setVisible) preview.setVisible(states.filter((state) => state.enabled !== false).length);
    root.classList.add('is-visible');
    preview.setLooks(states.map((state) => resolveLook(state.look)));
    render();
  }

  function close() {
    isOpen = false;
    root.classList.remove('is-visible');
  }

  return { open, close, isOpen: () => isOpen };
}
