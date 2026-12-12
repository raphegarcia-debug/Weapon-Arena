// Safe localStorage helpers (spec tech rule 8: every call wrapped in try/catch,
// so a browser with storage disabled never breaks the game).

const PREFIX = 'weapon-arena:';

export function loadSaved(key, fallback = null) {
  try {
    const raw = localStorage.getItem(PREFIX + key);
    return raw ? JSON.parse(raw) : fallback;
  } catch (error) {
    return fallback;
  }
}

export function saveSaved(key, value) {
  try {
    localStorage.setItem(PREFIX + key, JSON.stringify(value));
  } catch (error) {
    // Storage full or disabled: the game keeps working, it just forgets.
  }
}
