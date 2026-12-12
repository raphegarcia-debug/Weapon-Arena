// Virtual buttons for the AI (spec section 12b). Every bot action goes through
// the SAME input system as a player's keyboard (core/input.js), so taps,
// double-taps and holds are detected by exactly the same code as for a human.

export function createBotInput(input, controls) {
  const codes = { left: controls.leftHand, right: controls.rightHand, dodge: controls.dodge };
  const moveHeld = new Set();
  // One timed script per hand: steps of { wait, do: 'press' | 'release' }.
  const scripts = { left: [], right: [] };
  // A gesture must fully resolve before the next one: the input system waits
  // doubleTapWindow after a tap before firing it, so an immediate second tap
  // would be read as a double-tap (which is why the boss kept throwing
  // instead of doing its normal attack).
  const busyUntil = { left: 0, right: 0 };
  let clock = 0;

  // ---- Movement: hold the movement keys toward an axis ----
  function setMove(axis) {
    const wanted = new Set();
    if (axis.z > 0.35) wanted.add(controls.down);
    if (axis.z < -0.35) wanted.add(controls.up);
    if (axis.x > 0.35) wanted.add(controls.right);
    if (axis.x < -0.35) wanted.add(controls.left);

    for (const code of moveHeld) {
      if (!wanted.has(code)) {
        input.release(code);
        moveHeld.delete(code);
      }
    }
    for (const code of wanted) {
      if (!moveHeld.has(code)) {
        input.press(code);
        moveHeld.add(code);
      }
    }
  }

  // ---- Gesture scripts ----
  // A normal attack is a 0.1 s tap, the alt attack is two 0.1 s taps, and an
  // ability is a hold past the 0.5 s threshold.
  const PRESS_TIME = 0.1;
  const TAP = [{ wait: 0, do: 'press' }, { wait: PRESS_TIME, do: 'release' }];
  const DOUBLE_TAP = [
    { wait: 0, do: 'press' }, { wait: PRESS_TIME, do: 'release' },
    { wait: 0.1, do: 'press' }, { wait: PRESS_TIME, do: 'release' },
  ];

  function play(hand, steps) {
    if (isBusy(hand)) return false; // one gesture at a time, fully resolved
    scripts[hand] = steps.map((step) => ({ ...step }));
    const total = steps.reduce((sum, step) => sum + step.wait, 0);
    busyUntil[hand] = clock + total + GAME_CONFIG.controls.doubleTapWindow + 0.05;
    return true;
  }
  const tap = (hand) => play(hand, TAP);
  const doubleTap = (hand) => play(hand, DOUBLE_TAP);
  // A hold can be longer for charge weapons (whip, bow draw). It always goes
  // past the 0.5 s ability threshold by a margin so the hold registers.
  const hold = (hand, seconds = 0.5) => play(hand, [
    { wait: 0, do: 'press' },
    { wait: Math.max(GAME_CONFIG.controls.holdForAbility + 0.05, seconds), do: 'release' },
  ]);

  function dodge() {
    input.press(codes.dodge);
    input.release(codes.dodge);
  }

  function isBusy(hand) {
    return scripts[hand].length > 0 || clock < busyUntil[hand];
  }

  // Advance the scripts; called once per frame.
  function update(dt) {
    clock += dt;
    for (const hand of ['left', 'right']) {
      const script = scripts[hand];
      let remaining = dt;
      while (script.length) {
        const step = script[0];
        if (step.wait > remaining) {
          step.wait -= remaining;
          break;
        }
        remaining -= step.wait;
        script.shift();
        if (step.do === 'press') input.press(codes[hand]);
        else input.release(codes[hand]);
      }
    }
  }

  // Drop everything (round over, bot disabled...).
  function releaseAll() {
    for (const code of moveHeld) input.release(code);
    moveHeld.clear();
    for (const hand of ['left', 'right']) {
      scripts[hand] = [];
      busyUntil[hand] = 0;
      input.release(codes[hand]);
    }
  }

  return { setMove, tap, doubleTap, hold, dodge, isBusy, update, releaseAll };
}
