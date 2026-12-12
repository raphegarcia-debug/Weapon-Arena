// Frame loop: requestAnimationFrame with a clamped delta and a pause switch.
// All game logic runs on the delta (seconds), never on frame counts.

const MAX_DELTA = 0.05; // spec rule: clamp big frame gaps (tab switches) to 50 ms

export function createLoop(onFrame) {
  let rafId = 0;
  let last = 0;
  let running = false;
  let paused = false;

  function frame(nowMs) {
    if (!running) return;
    rafId = requestAnimationFrame(frame);

    const now = nowMs / 1000;
    // The first frame after a (re)start has no previous timestamp.
    const dt = last === 0 ? 0 : Math.min(now - last, MAX_DELTA);
    last = now;

    if (!paused) onFrame(dt, now);
  }

  return {
    start() {
      if (running) return;
      running = true;
      last = 0;
      rafId = requestAnimationFrame(frame);
    },
    stop() {
      running = false;
      cancelAnimationFrame(rafId);
    },
    setPaused(value) {
      paused = Boolean(value);
      if (!paused) last = 0; // don't count the paused time as one huge delta
    },
    isPaused() {
      return paused;
    },
  };
}
