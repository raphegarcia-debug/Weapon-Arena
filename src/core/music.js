// Procedural fight music (Web Audio API, no audio files).
// Same public shape as the user's music.js: playFor(fight), play(id),
// stop(), pause(), resume(), setVolume(0-1), tracks.
//
// Each theme is a loop: a bass line, a lead arpeggio, a kick/hat. Boss themes
// are slower and darker; hard bots are faster.

const THEMES = {
  pvp:    { bpm: 140, scale: [0, 3, 5, 7, 10], root: 45, lead: 'square',   drums: 'fight' },
  easy:   { bpm: 108, scale: [0, 2, 4, 5, 7, 9, 11], root: 48, lead: 'triangle', drums: 'easy' },
  medium: { bpm: 132, scale: [0, 2, 3, 5, 7, 8, 10], root: 45, lead: 'square', drums: 'fight' },
  hard:   { bpm: 172, scale: [0, 2, 3, 5, 7, 8, 10], root: 43, lead: 'sawtooth', drums: 'hard' },
  boss_reaper: { bpm: 92,  scale: [0, 2, 3, 5, 7, 8, 11], root: 38, lead: 'organ', drums: 'doom' },
  boss_witch:  { bpm: 124, scale: [0, 2, 3, 5, 7, 8, 11], root: 45, lead: 'bell',  drums: 'witch' },
  boss_bob:    { bpm: 118, scale: [0, 4, 5, 7, 9, 10],    root: 40, lead: 'sawtooth', drums: 'funk' },
};

const BOSS_TRACKS = { reaper: 'boss_reaper', witch: 'boss_witch', bob: 'boss_bob' };

export function createGameMusic() {
  let ctx = null;
  let master = null;
  let timer = null;
  let themeId = null;
  let theme = null;
  let step = 0;
  let nextTime = 0;
  let volume = 0.6;
  let paused = false;

  function ensure() {
    if (ctx) return true;
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return false;
    ctx = new AC();
    master = ctx.createGain();
    master.gain.value = volume;
    master.connect(ctx.destination);
    return true;
  }

  const hz = (note) => 440 * Math.pow(2, (note - 69) / 12);

  function tone(note, at, duration, gainValue, type) {
    const oscillator = ctx.createOscillator();
    const gain = ctx.createGain();
    oscillator.type = type === 'organ' ? 'triangle' : type === 'bell' ? 'sine' : type;
    oscillator.frequency.value = hz(note);
    gain.gain.setValueAtTime(0.0001, at);
    gain.gain.linearRampToValueAtTime(gainValue, at + 0.01);
    gain.gain.exponentialRampToValueAtTime(0.0001, at + duration);
    oscillator.connect(gain);
    gain.connect(master);
    oscillator.start(at);
    oscillator.stop(at + duration + 0.05);
  }

  function thump(at, loud) {
    const oscillator = ctx.createOscillator();
    const gain = ctx.createGain();
    oscillator.type = 'sine';
    oscillator.frequency.setValueAtTime(160, at);
    oscillator.frequency.exponentialRampToValueAtTime(45, at + 0.12);
    gain.gain.setValueAtTime(loud, at);
    gain.gain.exponentialRampToValueAtTime(0.001, at + 0.2);
    oscillator.connect(gain);
    gain.connect(master);
    oscillator.start(at);
    oscillator.stop(at + 0.22);
  }

  function tick(at, loud) {
    const buffer = ctx.createBuffer(1, 128, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < data.length; i += 1) data[i] = (Math.random() * 2 - 1) * (1 - i / data.length);
    const source = ctx.createBufferSource();
    source.buffer = buffer;
    const gain = ctx.createGain();
    gain.gain.value = loud;
    source.connect(gain);
    gain.connect(master);
    source.start(at);
  }

  function playStep(at) {
    const beat = step % 16;
    const bar = Math.floor(step / 16) % 4;
    const scale = theme.scale;
    const root = theme.root;

    // Bass on the root, walking with the bar.
    if (beat % 4 === 0) {
      tone(root + scale[bar % scale.length] - 12, at, 0.3, 0.16, 'triangle');
    }
    // Lead arpeggio.
    if (beat % 2 === 0) {
      const note = root + 12 + scale[(beat / 2 + bar) % scale.length];
      tone(note, at, 0.16, 0.055, theme.lead);
      if (theme.lead === 'bell') tone(note + 12, at, 0.5, 0.02, 'sine');
    }
    // Drums.
    if (theme.drums === 'doom') {
      if (beat === 0 || beat === 8) thump(at, 0.5);
      if (beat === 12) tick(at, 0.05);
    } else if (theme.drums === 'witch') {
      if (beat === 0 || beat === 10) thump(at, 0.35);
      if (beat % 4 === 2) tick(at, 0.04);
    } else if (theme.drums === 'funk') {
      if (beat === 0 || beat === 6 || beat === 10) thump(at, 0.45);
      if (beat % 2 === 1) tick(at, 0.045);
    } else if (theme.drums === 'hard') {
      if (beat % 4 === 0) thump(at, 0.5);
      tick(at, 0.05);
    } else if (theme.drums === 'easy') {
      if (beat % 8 === 0) thump(at, 0.3);
    } else {
      if (beat % 4 === 0) thump(at, 0.45);
      if (beat % 4 === 2) tick(at, 0.04);
    }
    step += 1;
  }

  function schedule() {
    if (!ctx || !theme) return;
    const stepDuration = 60 / theme.bpm / 4;
    while (nextTime < ctx.currentTime + 0.2) {
      playStep(nextTime);
      nextTime += stepDuration;
    }
  }

  function play(id) {
    if (!THEMES[id]) return;
    if (!ensure()) return;
    if (ctx.state === 'suspended') ctx.resume().catch(() => {});
    themeId = id;
    theme = THEMES[id];
    step = 0;
    nextTime = ctx.currentTime + 0.1;
    if (!timer) timer = setInterval(schedule, 25);
    schedule();
  }

  function playFor(fight = {}) {
    if (fight.mode === 'boss') return play(BOSS_TRACKS[fight.boss] || 'boss_reaper');
    if (fight.mode === 'bot') return play(fight.difficulty || 'medium');
    return play('pvp');
  }

  function stop() {
    clearInterval(timer);
    timer = null;
    theme = null;
    themeId = null;
  }

  function pause() {
    paused = true;
    if (ctx) ctx.suspend().catch(() => {});
  }

  function resume() {
    paused = false;
    if (ctx) ctx.resume().catch(() => {});
  }

  function setVolume(value) {
    volume = Math.max(0, Math.min(1, Number(value) || 0));
    if (master) master.gain.value = volume;
  }

  return {
    playFor, play, stop, pause, resume, setVolume,
    get playing() { return themeId; },
    get paused() { return paused; },
    tracks: Object.keys(THEMES),
  };
}
