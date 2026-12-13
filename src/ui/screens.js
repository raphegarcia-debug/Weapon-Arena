// Title screen and pause menu (spec section 11). Both are full-screen DOM
// overlays; the arena keeps rendering behind the title.

const CONTROLS = GAME_CONFIG.controls;

function keyName(code) {
  return code.startsWith('Key') ? code.slice(3) : code;
}

// ---- Title -------------------------------------------------
export function createTitleScreen(container, { onFight, onFullscreen }) {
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

  const controlsButton = document.createElement('button');
  controlsButton.type = 'button';
  controlsButton.className = 'title-button is-secondary';
  controlsButton.textContent = 'CONTROLS';

  // Fullscreen straight from the main menu (handy on phones).
  const fullscreenButton = document.createElement('button');
  fullscreenButton.type = 'button';
  fullscreenButton.className = 'title-button is-secondary';
  fullscreenButton.textContent = 'FULLSCREEN';
  fullscreenButton.addEventListener('click', () => {
    if (onFullscreen) onFullscreen();
  });

  actions.append(fightButton, controlsButton, fullscreenButton);

  // Controls sheet, opened by the CONTROLS button.
  const controlsPanel = document.createElement('div');
  controlsPanel.className = 'title-controls';
  const controlLines = [
    ['Move', `P1 ${keyName(CONTROLS.p1.up)}${keyName(CONTROLS.p1.left)}${keyName(CONTROLS.p1.down)}${keyName(CONTROLS.p1.right)} · P2 ARROWS`],
    ['Attack', `P1 ${keyName(CONTROLS.p1.leftHand)} / ${keyName(CONTROLS.p1.rightHand)} · P2 ${keyName(CONTROLS.p2.leftHand)} / ${keyName(CONTROLS.p2.rightHand)}`],
    ['Gestures', 'Tap = attack · Double-tap = alt move · Hold = ability'],
    ['Slide', `P1 ${keyName(CONTROLS.p1.dodge)} · P2 ${keyName(CONTROLS.p2.dodge)}`],
    ['Menus', 'Esc = pause / back · Arrow keys and W/A/S/D to navigate'],
  ];
  for (const [label, text] of controlLines) {
    const line = document.createElement('div');
    line.className = 'title-controls-line';
    const strong = document.createElement('strong');
    strong.textContent = label;
    const span = document.createElement('span');
    span.textContent = text;
    line.append(strong, span);
    controlsPanel.appendChild(line);
  }
  controlsPanel.hidden = true;
  controlsButton.addEventListener('click', () => {
    controlsPanel.hidden = !controlsPanel.hidden;
  });

  card.append(logo, tagline, actions, controlsPanel);
  root.appendChild(card);
  container.appendChild(root);

  let isOpen = false;

  function onKeyDown(event) {
    if (!isOpen) return;
    const code = event.code;
    // C toggles the controls sheet (the same as clicking the button).
    if (code === 'KeyC') {
      controlsPanel.hidden = !controlsPanel.hidden;
      event.preventDefault();
      return;
    }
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

// ---- Pause -------------------------------------------------
export function createPauseMenu(container, { onResume, onRestart, onQuit, onWeapons, onCustomize, onMaps, onModes, onFullscreen }) {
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
