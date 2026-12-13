// Keyboard input for both local players.
//
// Gestures per attack button (milestone 3):
//   tap        press + release before holdForAbility; fires on release
//              (after doubleTapWindow if the hand can double-tap)
//   doubleTap  second press inside doubleTapWindow; fires instantly on press
//   holdStart  button held for holdForAbility
//   holdRelease released after a hold (charge weapons use this)
//
// Movement axes are polled every frame; gestures are collected in an event
// queue that the game (and the debug overlay) consume.

const CONTROLS = GAME_CONFIG.controls;
const HOLD_TIME = CONTROLS.holdForAbility;
const DOUBLE_WINDOW = CONTROLS.doubleTapWindow;

// The four attack buttons, mapped to player + hand.
const HAND_DEFS = [
  { player: 0, hand: 'left', code: CONTROLS.p1.leftHand },
  { player: 0, hand: 'right', code: CONTROLS.p1.rightHand },
  { player: 1, hand: 'left', code: CONTROLS.p2.leftHand },
  { player: 1, hand: 'right', code: CONTROLS.p2.rightHand },
];

// The universal dodge button (a skill every weapon shares).
const DODGE_DEFS = [
  { player: 0, code: CONTROLS.p1.dodge },
  { player: 1, code: CONTROLS.p2.dodge },
];

// Movement keys should not scroll the page while playing.
const PREVENT_DEFAULT = new Set();
for (const player of [CONTROLS.p1, CONTROLS.p2]) {
  for (const code of [player.up, player.down, player.left, player.right]) {
    PREVENT_DEFAULT.add(code);
  }
}

// Which player a key belongs to (used to disable P2's keys when a bot owns it).
const CODE_OWNER = new Map();
for (const [index, playerControls] of [[0, CONTROLS.p1], [1, CONTROLS.p2]]) {
  for (const code of Object.values(playerControls)) CODE_OWNER.set(code, index);
}

export function createInput(target = window) {
  const held = new Set();
  const events = [];
  const history = [];
  const gestures = new Map();
  // Player slots whose keyboard is off (a bot drives them through press()).
  const disabledPlayers = new Set();

  for (const def of HAND_DEFS) {
    gestures.set(def.code, {
      ...def,
      state: 'idle', // idle | held | awaitingSecond | consumed
      heldTime: 0,
      holdFired: false,
      pendingTime: 0,
      // With no weapons yet every hand supports double-tap so the full
      // state machine can be exercised. Weapons configure this later.
      hasDoubleTap: true,
      lastType: '',
    });
  }

  function emit(gesture, type) {
    const event = { type, player: gesture.player, hand: gesture.hand, code: gesture.code };
    events.push(event);
    history.push(event);
    if (history.length > 50) history.shift();
    gesture.lastType = type;
  }

  function onKeyDown(event) {
    if (event.repeat) return; // OS key repeat is not a new press
    // Typing in a text field (naming a fighter) is not gameplay input.
    const target = event.target;
    if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA')) return;
    if (disabledPlayers.has(CODE_OWNER.get(event.code))) return; // a bot owns that slot
    if (PREVENT_DEFAULT.has(event.code)) event.preventDefault();
    press(event.code);
  }

  function onKeyUp(event) {
    if (disabledPlayers.has(CODE_OWNER.get(event.code))) return;
    release(event.code);
  }

  // Shared by the keyboard and the on-screen touch controls.
  function press(code) {
    if (held.has(code)) return;
    held.add(code);

    // Dodge is a one-shot press, not a tap/hold gesture. Capture the
    // movement direction now so a fast key release can't lose it.
    const dodge = DODGE_DEFS.find((def) => def.code === code);
    if (dodge) {
      const dodgeEvent = {
        type: 'dodge',
        player: dodge.player,
        hand: null,
        code,
        axis: getAxis(dodge.player === 0 ? CONTROLS.p1 : CONTROLS.p2),
      };
      events.push(dodgeEvent);
      history.push(dodgeEvent);
      if (history.length > 50) history.shift();
      return;
    }

    const gesture = gestures.get(code);
    if (!gesture) return;

    if (gesture.state === 'awaitingSecond') {
      // Second press inside the window: double-tap fires instantly.
      emit(gesture, 'doubleTap');
      gesture.state = 'consumed';
      gesture.pendingTime = 0;
    } else if (gesture.state === 'idle') {
      gesture.state = 'held';
      gesture.heldTime = 0;
      gesture.holdFired = false;
      // Instant reaction for weapons that answer the press itself.
      emit(gesture, 'press');
    }
  }

  function release(code) {
    held.delete(code);

    const gesture = gestures.get(code);
    if (!gesture) return;

    if (gesture.state === 'held') {
      if (gesture.holdFired) {
        emit(gesture, 'holdRelease');
        gesture.state = 'idle';
      } else if (gesture.hasDoubleTap) {
        // Wait to see whether a second press turns this into a double-tap.
        gesture.state = 'awaitingSecond';
        gesture.pendingTime = DOUBLE_WINDOW;
      } else {
        emit(gesture, 'tap');
        gesture.state = 'idle';
      }
    } else if (gesture.state === 'consumed') {
      // Release of the second press of a double-tap.
      gesture.state = 'idle';
    }
  }

  // Losing focus must not leave a key stuck "down".
  function onBlur() {
    held.clear();
  }

  target.addEventListener('keydown', onKeyDown);
  target.addEventListener('keyup', onKeyUp);
  target.addEventListener('blur', onBlur);

  function isDown(code) {
    return held.has(code);
  }

  // World-axis movement vector, normalised so diagonals aren't faster.
  // x: right positive, z: towards the camera positive (up = away = -z).
  function getAxis(controls) {
    const x = (isDown(controls.right) ? 1 : 0) - (isDown(controls.left) ? 1 : 0);
    const z = (isDown(controls.down) ? 1 : 0) - (isDown(controls.up) ? 1 : 0);
    const length = Math.hypot(x, z);
    if (length > 1) return { x: x / length, z: z / length };
    return { x, z };
  }

  // Advance gesture timers. Called once per frame by main.
  function update(dt) {
    for (const gesture of gestures.values()) {
      if (gesture.state === 'held') {
        gesture.heldTime += dt;
        if (!gesture.holdFired && gesture.heldTime >= HOLD_TIME) {
          gesture.holdFired = true;
          emit(gesture, 'holdStart');
        }
      } else if (gesture.state === 'awaitingSecond') {
        gesture.pendingTime -= dt;
        if (gesture.pendingTime <= 0) {
          emit(gesture, 'tap');
          gesture.state = 'idle';
        }
      }
    }
  }

  function consumeEvents() {
    return events.splice(0, events.length);
  }

  // Drop pending gestures. Called when a menu closes so the keypress that
  // dismissed it can never turn into an attack in the fight.
  function resetGestures() {
    events.length = 0;
    for (const gesture of gestures.values()) {
      gesture.state = 'idle';
      gesture.heldTime = 0;
      gesture.pendingTime = 0;
      gesture.holdFired = false;
    }
  }

  function getHands() {
    return HAND_DEFS.map(({ player, hand, code }) => ({ player, hand, code }));
  }

  function getHandState(player, hand) {
    for (const gesture of gestures.values()) {
      if (gesture.player === player && gesture.hand === hand) {
        return {
          state: gesture.state,
          heldTime: gesture.heldTime,
          pendingTime: gesture.pendingTime,
          hasDoubleTap: gesture.hasDoubleTap,
          lastType: gesture.lastType,
        };
      }
    }
    return null;
  }

  // Weapons call this when equipped: some have double-tap moves, some don't.
  function configureHand(player, hand, { hasDoubleTap }) {
    for (const gesture of gestures.values()) {
      if (gesture.player === player && gesture.hand === hand) {
        gesture.hasDoubleTap = Boolean(hasDoubleTap);
      }
    }
  }

  // Turn a player's keyboard on/off. A bot still drives the slot through
  // press()/release(); only real key events are ignored.
  function setPlayerKeyboardEnabled(playerIndex, enabled) {
    if (enabled) {
      disabledPlayers.delete(playerIndex);
      return;
    }
    // Already off: do nothing. (This is called every frame, and the bot's
    // virtual presses share the same held-key state - clearing it again would
    // cancel everything the bot does.)
    if (disabledPlayers.has(playerIndex)) return;
    disabledPlayers.add(playerIndex);
    // Let go of anything the human was holding so no key sticks.
    for (const code of [...held]) {
      if (CODE_OWNER.get(code) !== playerIndex) continue;
      held.delete(code);
      const gesture = gestures.get(code);
      if (!gesture) continue;
      gesture.state = 'idle';
      gesture.heldTime = 0;
      gesture.pendingTime = 0;
      gesture.holdFired = false;
    }
  }

  function dispose() {
    target.removeEventListener('keydown', onKeyDown);
    target.removeEventListener('keyup', onKeyUp);
    target.removeEventListener('blur', onBlur);
    held.clear();
  }

  return { isDown, getAxis, update, consumeEvents, resetGestures, getHistory: () => history.slice(), getHands, getHandState, configureHand, setPlayerKeyboardEnabled, press, release, dispose };
}
