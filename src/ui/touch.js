// On-screen controls for touch devices (phones/tablets): one pad per player.
// They feed the same press/release path as the keyboard.

const CONTROLS = GAME_CONFIG.controls;

export function createTouchControls(input) {
  const isTouch = 'ontouchstart' in window || navigator.maxTouchPoints > 0;
  if (!isTouch) return null;

  const root = document.createElement('div');
  root.id = 'touch-controls';
  const handButtons = []; // per player: { left, right } attack buttons
  const pads = [];

  function makeButton(code, label, extra = '') {
    const el = document.createElement('button');
    el.type = 'button';
    el.className = `touch-button ${extra}`.trim();
    el.textContent = label;

    const down = (event) => {
      event.preventDefault();
      el.setPointerCapture(event.pointerId);
      el.classList.add('is-down');
      input.press(code);
    };
    const up = (event) => {
      event.preventDefault();
      el.classList.remove('is-down');
      input.release(code);
    };

    el.addEventListener('pointerdown', down);
    el.addEventListener('pointerup', up);
    el.addEventListener('pointercancel', up);
    el.addEventListener('contextmenu', (event) => event.preventDefault());
    return el;
  }

  for (const [index, controls] of [[0, CONTROLS.p1], [1, CONTROLS.p2]]) {
    const pad = document.createElement('div');
    pad.className = `touch-pad ${index === 0 ? 'p1' : 'p2'}`;

    // Movement pad.
    const dpad = document.createElement('div');
    dpad.className = 'touch-dpad';
    dpad.appendChild(makeButton(controls.up, '\u25B2', 'up'));
    dpad.appendChild(makeButton(controls.left, '\u25C0', 'left'));
    dpad.appendChild(makeButton(controls.down, '\u25BC', 'down'));
    dpad.appendChild(makeButton(controls.right, '\u25B6', 'right'));
    pad.appendChild(dpad);

    // Actions: both hands and the slide.
    const actions = document.createElement('div');
    actions.className = 'touch-actions';
    const leftButton = makeButton(controls.leftHand, 'ATK 1');
    const rightButton = makeButton(controls.rightHand, 'ATK 2');
    actions.appendChild(leftButton);
    actions.appendChild(rightButton);
    actions.appendChild(makeButton(controls.dodge, 'SLIDE'));
    pad.appendChild(actions);
    handButtons.push({ left: leftButton, right: rightButton });
    pads.push(pad);

    root.appendChild(pad);
  }

  document.body.appendChild(root);

  // A physical keyboard wins: hide the pads while typing, restore on touch.
  window.addEventListener('keydown', () => root.classList.add('is-hidden'));
  window.addEventListener('touchstart', () => root.classList.remove('is-hidden'), { passive: true });

  // A 2H weapon uses both hands: hide the extra attack button.
  function setLoadouts(loadouts) {
    loadouts.forEach((loadout, index) => {
      const buttons = handButtons[index];
      if (!buttons) return;
      const is2H = (id) => Boolean(id && GAME_CONFIG.weapons[id] && GAME_CONFIG.weapons[id].hands === 2);
      const twoHand = is2H(loadout && loadout.left) ? 'left' : is2H(loadout && loadout.right) ? 'right' : null;
      const empty = twoHand === 'left' ? 'right' : twoHand === 'right' ? 'left' : null;
      buttons.left.style.display = empty === 'left' ? 'none' : '';
      buttons.right.style.display = empty === 'right' ? 'none' : '';
    });
  }

  return { root, setLoadouts, setPlayerEnabled: (index, enabled) => { if (pads[index]) pads[index].style.display = enabled ? '' : 'none'; } };
}
