// Title screen and pause menu (spec section 11). Both are full-screen DOM
// overlays; the arena keeps rendering behind the title.

const CONTROLS = GAME_CONFIG.controls;

// ---- Title -------------------------------------------------
export function createTitleScreen(container, { onFight, onSettings } = {}) {
  const root = document.createElement('div');
  root.id = 'title-screen';

  const card = document.createElement('div');
  card.className = 'title-card';

  const logo = document.createElement('h1');
  logo.className = 'title-logo';
  logo.textContent = 'DUEL OF THRONES';

  const tagline = document.createElement('div');
  tagline.className = 'title-tagline';
  tagline.textContent = 'Two fighters. One keyboard. Everything is a weapon.';

  const actions = document.createElement('div');
  actions.className = 'title-actions';

  const fightButton = document.createElement('button');
  fightButton.type = 'button';
  fightButton.className = 'title-button';
  fightButton.textContent = 'FIGHT';
  fightButton.addEventListener('click', () => onFight());

  actions.append(fightButton);

  // Settings: flashing lights and quality.
  const settingsButton = document.createElement('button');
  settingsButton.type = 'button';
  settingsButton.className = 'title-button is-secondary';
  settingsButton.textContent = 'SETTINGS';
  settingsButton.addEventListener('click', () => {
    if (onSettings) onSettings();
  });
  actions.appendChild(settingsButton);



  card.append(logo, tagline, actions);
  root.appendChild(card);
  container.appendChild(root);

  let isOpen = false;

  function onKeyDown(event) {
    if (!isOpen) return;
    const code = event.code;
    // Either player can start the match from the title.
    if (code === 'Enter' || code === 'Space' || code === CONTROLS.p1.rightHand || code === CONTROLS.p2.rightHand) {
      onFight();
      event.preventDefault();
      // The mode select just opened: don't let this press also confirm it.
      event.stopImmediatePropagation();
    }
  }
  window.addEventListener('keydown', onKeyDown);

  function open() {
    isOpen = true;
    root.classList.add('is-visible');
  }
  function close() {
    isOpen = false;
    root.classList.remove('is-visible');
  }

  return { open, close };
}

// ---- Settings (opened from the title, pause and results menus) ----
export function createSettingsMenu(container, { getFlashing, onToggleFlash, getQuality, onQuality, getMusicVolume, onMusicVolume, getSoundVolume, onSoundVolume }) {
  const root = document.createElement('div');
  root.id = 'settings-menu';

  const card = document.createElement('div');
  card.className = 'pause-card';

  const title = document.createElement('h2');
  title.className = 'pause-title';
  title.textContent = 'SETTINGS';

  const actions = document.createElement('div');
  actions.className = 'pause-actions';

  const flashButton = document.createElement('button');
  flashButton.type = 'button';
  flashButton.className = 'title-button is-secondary';
  const refreshFlash = () => { flashButton.textContent = `FLASHING LIGHTS: ${getFlashing() ? 'ON' : 'OFF'}`; };
  flashButton.addEventListener('click', () => {
    onToggleFlash(!getFlashing());
    refreshFlash();
  });

  const qualities = ['low', 'medium', 'high'];
  const qualityButton = document.createElement('button');
  qualityButton.type = 'button';
  qualityButton.className = 'title-button is-secondary';
  const refreshQuality = () => { qualityButton.textContent = `QUALITY: ${String(getQuality()).toUpperCase()}`; };
  qualityButton.addEventListener('click', () => {
    const next = qualities[(qualities.indexOf(getQuality()) + 1) % qualities.length];
    onQuality(next);
    refreshQuality();
  });

  const closeButton = document.createElement('button');
  closeButton.type = 'button';
  closeButton.className = 'title-button';
  closeButton.textContent = 'CLOSE';
  closeButton.addEventListener('click', () => close());

  // Volume sliders for music and sound effects.
  const makeSlider = (labelText, getValue, onValue) => {
    const row = document.createElement('label');
    row.className = 'settings-slider';
    const label = document.createElement('span');
    label.textContent = labelText;
    const slider = document.createElement('input');
    slider.type = 'range';
    slider.min = '0';
    slider.max = '100';
    slider.step = '5';
    const valueText = document.createElement('span');
    const refresh = () => {
      slider.value = String(getValue());
      valueText.textContent = `${getValue()}%`;
    };
    slider.addEventListener('input', () => {
      onValue(Number(slider.value));
      refresh();
    });
    row.append(label, slider, valueText);
    row.refresh = refresh;
    refresh();
    return row;
  };
  const musicSlider = makeSlider('MUSIC', getMusicVolume, onMusicVolume);
  const soundSlider = makeSlider('SOUND', getSoundVolume, onSoundVolume);

  actions.append(musicSlider, soundSlider, flashButton, qualityButton, closeButton);
  card.append(title, actions);
  root.appendChild(card);
  container.appendChild(root);

  function open() {
    refreshFlash();
    musicSlider.refresh();
    soundSlider.refresh();
    refreshQuality();
    root.classList.add('is-visible');
  }
  function close() {
    root.classList.remove('is-visible');
  }
  return { open, close, isOpen: () => root.classList.contains('is-visible') };
}

// ---- Pause -------------------------------------------------
export function createPauseMenu(container, { onResume, onRestart, onQuit, onWeapons, onCustomize, onMaps, onModes, onFullscreen, onSettings }) {
  const root = document.createElement('div');
  root.id = 'pause-menu';

  const card = document.createElement('div');
  card.className = 'pause-card';

  const title = document.createElement('h2');
  title.className = 'pause-title';
  title.textContent = 'PAUSED';

  const actions = document.createElement('div');
  actions.className = 'pause-actions';

  const button = (label, handler, secondary = false) => {
    const el = document.createElement('button');
    el.type = 'button';
    el.className = `title-button${secondary ? ' is-secondary' : ''}`;
    el.textContent = label;
    el.addEventListener('click', handler);
    actions.appendChild(el);
  };
  button('RESUME', onResume);
  button('RESTART ROUND', onRestart, true);
  // The old side buttons live here now.
  if (onWeapons) button('CHANGE WEAPONS', onWeapons, true);
  if (onCustomize) button('CUSTOMIZE', onCustomize, true);
  if (onMaps) button('CHANGE MAP', onMaps, true);
  if (onModes) button('CHANGE MODE', onModes, true);
  if (onFullscreen) button('FULLSCREEN', onFullscreen, true);
  if (onSettings) button('SETTINGS', onSettings, true);
  button('QUIT TO TITLE', onQuit, true);

  card.append(title, actions);
  root.appendChild(card);
  container.appendChild(root);

  return {
    open: () => root.classList.add('is-visible'),
    close: () => root.classList.remove('is-visible'),
    isOpen: () => root.classList.contains('is-visible'),
  };
}

// ---- Shared card screen (mode select, difficulty select) ----
function createCardScreen(container, { id, title, subtitle, cards, onChoose, onBack }) {
  const root = document.createElement('div');
  root.id = id;
  root.className = 'choice-screen';

  const heading = document.createElement('div');
  heading.className = 'choice-title';
  heading.textContent = title;

  const sub = document.createElement('div');
  sub.className = 'choice-subtitle';
  sub.textContent = subtitle;

  const row = document.createElement('div');
  row.className = 'choice-row';

  let index = 0;
  let isOpen = false;

  const els = cards.map((card, cardIndex) => {
    const el = document.createElement('button');
    el.type = 'button';
    el.className = 'choice-card';
    if (card.disabled) el.classList.add('is-disabled');

    const name = document.createElement('div');
    name.className = 'choice-name';
    name.textContent = card.name;

    const desc = document.createElement('div');
    desc.className = 'choice-desc';
    desc.textContent = card.desc;

    el.append(name, desc);
    el.addEventListener('pointerdown', (event) => {
      event.preventDefault();
      if (card.disabled) return;
      index = cardIndex;
      render();
      choose();
    });
    row.appendChild(el);
    return el;
  });

  root.append(heading, sub, row);
  if (onBack) {
    const footer = document.createElement('div');
    footer.className = 'choice-footer';
    const backButton = document.createElement('button');
    backButton.type = 'button';
    backButton.className = 'ws-back';
    backButton.textContent = '\u25C0 BACK (Esc)';
    backButton.addEventListener('pointerdown', (event) => {
      event.preventDefault();
      close();
      onBack();
    });
    footer.appendChild(backButton);
    root.appendChild(footer);
  }
  container.appendChild(root);

  function render() {
    els.forEach((el, cardIndex) => el.classList.toggle('is-current', cardIndex === index));
  }

  // Move the cursor, skipping disabled cards.
  function step(direction) {
    let next = index;
    for (let i = 0; i < cards.length; i += 1) {
      next = (next + direction + cards.length) % cards.length;
      if (!cards[next].disabled) break;
    }
    index = next;
    render();
  }

  function choose() {
    const card = cards[index];
    if (!card || card.disabled) return;
    close();
    onChoose(card.id);
  }

  function onKeyDown(event) {
    if (!isOpen) return;
    const code = event.code;
    if (code === 'Escape') {
      close();
      if (onBack) onBack();
      event.preventDefault();
      event.stopImmediatePropagation();
      return;
    }
    if (code === 'Enter') {
      choose();
      event.preventDefault();
      event.stopImmediatePropagation();
      return;
    }
    for (const playerControls of [CONTROLS.p1, CONTROLS.p2]) {
      if (code === playerControls.left || code === playerControls.up) { step(-1); event.preventDefault(); return; }
      if (code === playerControls.right || code === playerControls.down) { step(1); event.preventDefault(); return; }
      if (code === playerControls.rightHand) {
        choose();
        event.preventDefault();
        event.stopImmediatePropagation();
        return;
      }
    }
  }
  window.addEventListener('keydown', onKeyDown);

  function open() {
    isOpen = true;
    if (cards[index].disabled) step(1);
    root.classList.add('is-visible');
    render();
  }
  function close() {
    isOpen = false;
    root.classList.remove('is-visible');
  }

  return { open, close, isOpen: () => isOpen };
}

// ---- Mode select ------------------------------------------
export function createModeSelect(container, { onChoose, onBack }) {
  const modes = GAME_CONFIG.modes;
  return createCardScreen(container, {
    id: 'mode-select',
    title: 'CHOOSE A MODE',
    subtitle: 'Pick how you want to fight.',
    cards: [
      { id: 'pvp', name: modes.pvp.name, desc: modes.pvp.desc },
      { id: 'pvbot', name: modes.pvbot.name, desc: modes.pvbot.desc },
      { id: 'boss', name: modes.boss.name, desc: modes.boss.desc },
    ],
    onChoose,
    onBack,
  });
}

// ---- Difficulty select (Player vs Bot only) ----------------
export function createDifficultySelect(container, { onChoose, onBack }) {
  const difficulties = GAME_CONFIG.bots.difficulties;
  return createCardScreen(container, {
    id: 'difficulty-select',
    title: 'CHOOSE THE BOT DIFFICULTY',
    subtitle: 'Bots play by the same rules - only their decisions change.',
    cards: Object.entries(difficulties).map(([id, tuning]) => ({ id, name: tuning.name, desc: tuning.desc })),
    onChoose,
    onBack,
  });
}

// ---- Boss select (Boss Fight only) ------------------------
export function createBossSelect(container, { onChoose, onBack }) {
  const bosses = GAME_CONFIG.boss;
  return createCardScreen(container, {
    id: 'boss-select',
    title: 'CHOOSE YOUR OPPONENT',
    subtitle: 'Every boss has its own locked look and weapons.',
    cards: Object.entries(bosses).map(([id, boss]) => ({ id, name: boss.name, desc: boss.desc || '' })),
    onChoose,
    onBack,
  });
}
