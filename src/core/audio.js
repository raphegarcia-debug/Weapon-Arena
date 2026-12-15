// Synthesised sound effects with the Web Audio API - no audio assets.
// Each sound is short and enveloped so nothing clicks.

export function createAudio() {
  let ctx = null;
  let master = null;
  let noise = null;

  function ensure() {
    if (!ctx) {
      const Ctor = window.AudioContext || window.webkitAudioContext;
      if (!Ctor) return null;
      ctx = new Ctor();
      master = ctx.createGain();
      master.gain.value = 0.525 * volume; // +50% over the original 0.35
      master.connect(ctx.destination);
    }
    if (ctx.state === 'suspended') ctx.resume().catch(() => {});
    return ctx;
  }

  // One second of white noise, reused by every noise-based effect.
  function noiseBuffer() {
    if (noise) return noise;
    noise = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
    const data = noise.getChannelData(0);
    for (let i = 0; i < data.length; i += 1) data[i] = Math.random() * 2 - 1;
    return noise;
  }

  // Filtered noise sweep (swings, throws, crowd).
  // Master mute + volume for all sound effects (music is separate).
  let muted = false;
  let volume = 1;
  function setMuted(value) {
    muted = Boolean(value);
  }
  function setVolume(value) {
    volume = Math.max(0, Math.min(1, Number(value) || 0));
    if (master) master.gain.value = 0.525 * volume;
  }

  function whoosh({ from = 1200, to = 300, duration = 0.18, gain = 0.4, q = 1.2, swell = false }) {
    if (muted) return;
    const c = ensure();
    if (!c) return;
    const now = c.currentTime + 0.03; // small look-ahead: lets a suspended context resume first

    const source = c.createBufferSource();
    source.buffer = noiseBuffer();
    source.loop = true;

    const filter = c.createBiquadFilter();
    filter.type = 'bandpass';
    filter.Q.value = q;
    filter.frequency.setValueAtTime(from, now);
    filter.frequency.exponentialRampToValueAtTime(Math.max(60, to), now + duration);

    const envelope = c.createGain();
    if (swell) {
      envelope.gain.setValueAtTime(0.0001, now);
      envelope.gain.exponentialRampToValueAtTime(gain, now + 0.15);
      envelope.gain.setTargetAtTime(0.0001, now + 0.25, 0.35);
    } else {
      envelope.gain.setValueAtTime(0.0001, now);
      envelope.gain.exponentialRampToValueAtTime(gain, now + 0.02);
      envelope.gain.exponentialRampToValueAtTime(0.0001, now + duration);
    }

    source.connect(filter);
    filter.connect(envelope);
    envelope.connect(master);
    source.start(now);
    source.stop(now + duration + 0.05);
  }

  // Pitched thump with a fast pitch drop (impacts).
  function thump({ from = 180, to = 60, duration = 0.16, gain = 0.5 }) {
    if (muted) return;
    const c = ensure();
    if (!c) return;
    const now = c.currentTime + 0.03;
    const osc = c.createOscillator();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(from, now);
    osc.frequency.exponentialRampToValueAtTime(to, now + duration);

    const envelope = c.createGain();
    envelope.gain.setValueAtTime(gain, now);
    envelope.gain.exponentialRampToValueAtTime(0.0001, now + duration);

    osc.connect(envelope);
    envelope.connect(master);
    osc.start(now);
    osc.stop(now + duration + 0.02);
  }

  // Short pitched tone (status effects).
  function tone({ frequency = 800, slideTo = null, duration = 0.2, gain = 0.12, type = 'sine' }) {
    if (muted) return;
    const c = ensure();
    if (!c) return;
    const now = c.currentTime;
    const osc = c.createOscillator();
    osc.type = type;
    osc.frequency.setValueAtTime(frequency, now);
    if (slideTo) osc.frequency.exponentialRampToValueAtTime(slideTo, now + duration);

    const envelope = c.createGain();
    envelope.gain.setValueAtTime(0.0001, now);
    envelope.gain.exponentialRampToValueAtTime(gain, now + 0.02);
    envelope.gain.exponentialRampToValueAtTime(0.0001, now + duration);

    osc.connect(envelope);
    envelope.connect(master);
    osc.start(now);
    osc.stop(now + duration + 0.02);
  }

  return {
    unlock: () => ensure(),
    setMuted,
    setVolume,
    swing: () => whoosh({ from: 900, to: 220, duration: 0.16, gain: 0.35 }),
    throw: () => whoosh({ from: 1700, to: 500, duration: 0.13, gain: 0.3, q: 2.2 }),
    hit: () => {
      thump({ from: 200, to: 55, duration: 0.18, gain: 0.55 });
      whoosh({ from: 700, to: 150, duration: 0.1, gain: 0.3, q: 0.8 });
    },
    status: (type) => {
      if (type === 'frost' || type === 'freezing' || type === 'frozen') {
        tone({ frequency: 1500, slideTo: 2400, duration: 0.25, gain: 0.08 });
      } else if (type === 'burn') {
        tone({ frequency: 300, slideTo: 120, duration: 0.2, gain: 0.1, type: 'sawtooth' });
      } else if (type === 'poison') {
        tone({ frequency: 500, slideTo: 380, duration: 0.3, gain: 0.08, type: 'triangle' });
      } else if (type === 'bleed') {
        tone({ frequency: 220, slideTo: 150, duration: 0.2, gain: 0.08, type: 'triangle' });
      } else if (type === 'shock') {
        // Electric: a sharp crackle.
        tone({ frequency: 1800, slideTo: 400, duration: 0.12, gain: 0.09, type: 'square' });
        tone({ frequency: 900, slideTo: 200, duration: 0.18, gain: 0.06, type: 'sawtooth' });
      } else if (type === 'frostbite') {
        // Deep cold: a high shimmer.
        tone({ frequency: 1900, slideTo: 2600, duration: 0.3, gain: 0.07 });
        tone({ frequency: 950, slideTo: 1300, duration: 0.3, gain: 0.05, type: 'triangle' });
      } else if (type === 'soulDrain') {
        tone({ frequency: 160, slideTo: 320, duration: 0.4, gain: 0.08, type: 'sawtooth' });
      }
    },
    crowd: () => whoosh({ from: 500, to: 900, duration: 1.6, gain: 0.75, q: 0.5, swell: true }),

    // Slide: a short low whoosh.
    slide: () => whoosh({ from: 600, to: 160, duration: 0.25, gain: 0.3 }),

    // Skill activation: a rising shimmer.
    ability: () => {
      tone({ frequency: 220, slideTo: 880, duration: 0.28, gain: 0.1, type: 'triangle' });
      whoosh({ from: 400, to: 1800, duration: 0.22, gain: 0.22, q: 2 });
    },

    // Error buzz when a weapon can't be used.
    buzz: () => tone({ frequency: 140, slideTo: 110, duration: 0.2, gain: 0.14, type: 'square' }),

    // Defeat: a low descending lament.
    defeat: () => {
      [392, 330, 262, 196].forEach((frequency, i) => {
        setTimeout(() => tone({ frequency, duration: 0.45, gain: 0.14, type: 'triangle' }), i * 190);
      });
    },

    // Short victory fanfare: four rising notes.
    victory: () => {
      [523, 659, 784, 1046].forEach((frequency, i) => {
        setTimeout(() => tone({ frequency, duration: 0.35, gain: 0.16, type: 'triangle' }), i * 140);
      });
    },

    // Portcullis dropping: metallic clang plus a low thud.
    gate: () => {
      thump({ from: 120, to: 40, duration: 0.4, gain: 0.7 });
      tone({ frequency: 420, slideTo: 110, duration: 0.5, gain: 0.14, type: 'square' });
    },

    // Frenzy cutscene: a deep rumble, rising tension, then an impact.
    cutscene: () => {
      whoosh({ from: 900, to: 120, duration: 1.1, gain: 0.5, q: 0.6 });
      tone({ frequency: 110, slideTo: 220, duration: 0.9, gain: 0.1, type: 'sawtooth' });
      setTimeout(() => {
        thump({ from: 160, to: 40, duration: 0.5, gain: 0.7 });
        tone({ frequency: 880, slideTo: 220, duration: 0.4, gain: 0.08, type: 'square' });
      }, 650);
    },

    // A lightning crack (the storm charge and bolt bursts).
    thunder: () => {
      whoosh({ from: 2400, to: 300, duration: 0.35, gain: 0.55, q: 1.8 });
      thump({ from: 140, to: 35, duration: 0.6, gain: 0.6 });
    },
  };
}
