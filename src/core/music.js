/* music.js: fight, boss and menu music for the game.
 * No audio files needed. Every sound is made live with the Web Audio API.
 *
 * ===== INSTRUCTIONS FOR THE CODING AI =====
 * 1. Load this before the game script:   <script src="music.js"></script>
 *    Browsers stay silent until the player clicks, taps or presses a key.
 *    This file handles that by itself (or call GameMusic.unlock() inside a button click).
 *
 * 2. START MUSIC. Calling a new one fades out the old one. Call GameMusic.stop() when leaving.
 *      GameMusic.playMenu('main');        // main menu
 *      GameMusic.playMenu('select');      // mode select and boss select screen
 *      GameMusic.playMenu('customize');   // character customization screen
 *      GameMusic.playMenu();              // random menu track
 *      GameMusic.playFor({ mode: 'pvp' });                       // player vs player
 *      GameMusic.playFor({ mode: 'bot', difficulty: 'easy' });   // 'easy' | 'medium' | 'hard'
 *      GameMusic.playFor({ mode: 'boss', boss: 'reaper' });      // 'reaper' | 'witch' | 'bob'
 *    Exact track by id:  GameMusic.play('player_2');
 *
 * 3. MAKE THE MUSIC FOLLOW THE FIGHT (health). Call GameMusic.setHealth() whenever health
 *    changes. Calling it every frame is fine. Send the health bar value only, not bonus health.
 *      GameMusic.setHealth({ p1: { hp: 62, max: 100 }, p2: { hp: 40, max: 100 } });   // player vs player
 *      GameMusic.setHealth({ p1: { hp: 62, max: 100 }, bot: { hp: 80, max: 100 } });  // player vs bot
 *      GameMusic.setHealth({ p1: { hp: 62, max: 100 }, boss: { hp: 90, max: 125 } }); // player vs boss
 *    A plain number from 0 to 1 also works (1 = full health, 0 = dead).
 *    Key names matter: "p1" and "p2" are human players. "bot" and "boss" are computer fighters.
 *
 *    What the music does by itself:
 *      The game works out one intensity number from every fighter's health. The fighter who is
 *      losing counts most, and a second hurt fighter pushes it higher, so both low = the peak.
 *      Layers switch on at the next bar, so it never sounds jarring, and it eases up and down.
 *
 *      Health left                                     Music
 *      ----------------------------------------------  ------------------------------------------
 *      everyone near full                              calm base track
 *      one fighter under ~70%  (or both under ~75%)    level 1: extra hi-hats and an arpeggio
 *      one fighter under ~40%  (or both under ~50%)    level 2: octave bass, high shimmer, faster
 *      one fighter under ~12%  (or both under ~25%)    level 3: crash, kick on every beat,
 *                                                      thick lead, tempo up by 14%
 *      a human player at 25% or less                   heartbeat under the music
 *      a human player at 10% or less                   faster heartbeat and a muffled sound
 *
 *    The boss or bot being low raises intensity too (it feels like a finishing blow), but only
 *    human players get the heartbeat. All of this also works for boss fights.
 *
 * 4. ROUND TIMER. If the round has a time limit, call GameMusic.setTimer() once per second
 *    (every frame is fine) while the fight runs:
 *      GameMusic.setTimer(42, 99);   // 42 seconds left out of 99
 *    After the first call the total can be left out:  GameMusic.setTimer(41);
 *    GameMusic.setTimer(null) clears it. playFor(), playMenu() and stop() clear it too,
 *    so call setTimer() after playFor(). Skip it for modes with no timer.
 *    Every fight track follows the timer: player, bot and boss music. The timer and the health
 *    both push the same intensity, so a low clock and a low-health fighter stack up.
 *      first half of the round     no change
 *      from the halfway point      builds up (hi-hats and arpeggio, octave bass, faster tempo)
 *      last ~10% of the round      level 3: crash, kick on every beat, thick lead, fast tempo
 *      last 10 seconds             a clock tick every second (higher and louder in the last 3)
 *    Only call it while time is really running, so nothing ticks on the pause menu.
 *
 * 5. MANUAL BOOST (optional). For a dramatic moment such as a boss ultimate:
 *      GameMusic.setIntensity(0.9);    // at least this intense (0 to 1)
 *      GameMusic.setIntensity(null);   // back to automatic
 *
 * 6. BOSS PHASES. Every boss has 3 phases and each phase has its own track.
 *    When setHealth() includes "boss", the phase changes by itself:
 *      phase 1 = boss health above 66%
 *      phase 2 = boss health from 33% to 66%
 *      phase 3 = boss health under 33%
 *    On a change the old track cuts out, a big impact hit plays, and the new phase track starts
 *    from its first bar. It only moves forward, so healing does not go back a phase.
 *    If the boss has its own scripted phases, call GameMusic.setBossPhase(2) or (3) yourself.
 *    That turns off the automatic switching for the rest of that fight.
 *    To restart a fight in a later phase:  GameMusic.playFor({ mode: 'boss', boss: 'witch', phase: 2 });
 *
 * 7. OTHER CONTROLS
 *      GameMusic.stop();  GameMusic.pause();  GameMusic.resume();
 *      GameMusic.setVolume(0.7);   // 0 to 1
 *    Quick test in the browser console:
 *      GameMusic.playFor({ mode: 'boss', boss: 'reaper' });
 *      GameMusic.setHealth({ p1: 0.2, boss: 0.5 });
 *      GameMusic.setTimer(8, 99);   // 8 seconds left: full intensity and a ticking clock
 *
 * Track ids: player_1..3, easy_1..3, medium_1..3, hard_1..3, menu_1..3,
 *            boss_reaper_p1..p3, boss_witch_p1..p3, boss_bob_p1..p3.
 * Keep the note data below as it is unless the user asks for music changes.
 */
(function (root) {
  'use strict';

  // ===== TRACKS =====
  // Each melody line is one bar. NOTE:LENGTH, length in 16th notes, "-" is a rest.
  // Every bar adds up to 16. Each track has 8 bars and 8 chords.
  const TRACKS = {
    // ----- Player themes -----
    player_1: { title: 'First Strike', bpm: 140, lead: 'square', bass: 'drive', drums: 'hero',
      chords: ['Am', 'F', 'C', 'G', 'Am', 'F', 'G', 'E'],
      melody: [
        'A4:2 C5:2 E5:4 D5:2 C5:2 B4:2 C5:2',
        'A4:6 F4:2 A4:4 C5:4',
        'G4:2 C5:2 E5:4 G5:4 E5:4',
        'D5:6 B4:2 G4:4 -:4',
        'A4:2 C5:2 E5:4 A5:4 G5:4',
        'F5:4 E5:2 F5:2 C5:8',
        'B4:2 D5:2 G5:4 F5:2 E5:2 D5:4',
        'E5:4 G#4:4 B4:4 E5:4'] },
    player_2: { title: 'Second Wind', bpm: 150, lead: 'brass', bass: 'drive', drums: 'drive',
      chords: ['Dm', 'Bb', 'C', 'Dm', 'Gm', 'Bb', 'C', 'A'],
      melody: [
        'D5:3 D5:3 F5:2 E5:4 D5:4',
        'Bb4:3 D5:3 F5:2 D5:8',
        'C5:3 E5:3 G5:2 E5:4 C5:4',
        'D5:8 A4:4 D5:4',
        'G5:4 F5:2 D5:2 Bb4:4 D5:4',
        'F5:4 D5:2 F5:2 Bb5:8',
        'G5:4 E5:2 C5:2 G5:4 E5:4',
        'A5:6 G5:2 E5:4 C#5:4'] },
    player_3: { title: 'Last One Standing', bpm: 132, lead: 'brass', bass: 'synco', drums: 'hero',
      chords: ['C', 'G', 'Am', 'F', 'C', 'G', 'F', 'G'],
      melody: [
        'E4:4 G4:4 C5:6 B4:2',
        'G4:8 D4:4 G4:4',
        'C5:4 B4:2 A4:2 E4:8',
        'F4:4 G4:4 A4:4 C5:4',
        'E4:2 E4:2 G4:4 C5:4 D5:4',
        'B4:6 A4:2 G4:8',
        'A4:4 A4:2 G4:2 F4:4 A4:4',
        'G4:4 D4:4 G4:4 B4:4'] },

    // ----- Easy bots: bouncy and friendly -----
    easy_1: { title: 'Training Dummy', bpm: 108, lead: 'soft', bass: 'bounce', drums: 'easy',
      chords: ['C', 'F', 'G', 'C', 'Am', 'F', 'G', 'C'],
      melody: [
        'E5:2 G5:2 E5:2 C5:2 -:2 C5:2 E5:4',
        'F5:2 A5:2 F5:2 C5:2 -:2 C5:2 F5:4',
        'G5:2 F5:2 E5:2 D5:2 G4:4 B4:4',
        'C5:4 E5:2 D5:2 C5:4 -:4',
        'A4:2 C5:2 E5:4 D5:2 C5:2 A4:4',
        'F4:2 A4:2 C5:4 D5:2 C5:2 A4:4',
        'G4:2 B4:2 D5:2 F5:2 E5:4 D5:4',
        'C5:2 -:2 G4:2 -:2 C5:4 -:4'] },
    easy_2: { title: 'Pillow Fight', bpm: 112, lead: 'square', bass: 'bounce', drums: 'easy',
      chords: ['F', 'Dm', 'Bb', 'C', 'F', 'Dm', 'Gm', 'C'],
      melody: [
        'A4:3 C5:1 F5:4 C5:4 A4:4',
        'F4:3 A4:1 D5:4 A4:4 F4:4',
        'Bb4:3 D5:1 F5:4 D5:2 Bb4:2 D5:4',
        'C5:4 E5:4 G5:4 -:4',
        'F5:2 E5:2 F5:2 C5:2 A4:8',
        'D5:2 C5:2 D5:2 A4:2 F4:8',
        'G4:2 Bb4:2 D5:4 G5:4 D5:4',
        'C5:2 D5:2 E5:2 G5:2 F5:4 -:4'] },
    easy_3: { title: 'Paper Tiger', bpm: 116, lead: 'soft', bass: 'sneak', drums: 'easy',
      chords: ['G', 'Em', 'C', 'D', 'G', 'Em', 'C', 'D'],
      melody: [
        'B4:2 D5:2 -:2 D5:2 G5:4 D5:4',
        'G4:2 B4:2 -:2 B4:2 E5:4 B4:4',
        'C5:2 E5:2 G5:2 E5:2 C5:4 E5:4',
        'D5:6 F#5:2 A5:4 -:4',
        'G5:2 F#5:2 G5:2 D5:2 B4:4 D5:4',
        'E5:2 D5:2 E5:2 B4:2 G4:4 B4:4',
        'C5:4 E5:4 D5:2 C5:2 B4:4',
        'A4:4 D5:4 F#4:4 A4:4'] },

    // ----- Medium bots: tense and driving -----
    medium_1: { title: 'Sharpened Edge', bpm: 134, lead: 'square', bass: 'drive', drums: 'drive',
      chords: ['Em', 'C', 'D', 'Em', 'Em', 'C', 'Am', 'B'],
      melody: [
        'E5:2 -:2 E5:2 G5:2 F#5:2 E5:2 B4:4',
        'C5:2 -:2 C5:2 E5:2 D5:2 C5:2 G4:4',
        'D5:2 -:2 D5:2 F#5:2 E5:2 D5:2 A4:4',
        'E5:6 B4:2 E5:4 G5:4',
        'B5:4 A5:2 G5:2 F#5:4 E5:4',
        'G5:4 E5:2 C5:2 E5:4 G5:4',
        'A5:4 G5:2 E5:2 C5:4 A4:4',
        'B4:4 D#5:4 F#5:4 B5:4'] },
    medium_2: { title: 'Copper Circuit', bpm: 138, lead: 'square', bass: 'synco', drums: 'tense',
      chords: ['Gm', 'Gm', 'Eb', 'F', 'Gm', 'Cm', 'Eb', 'D'],
      melody: [
        'G4:1 -:1 G4:1 -:1 Bb4:2 D5:2 C5:2 Bb4:2 G4:4',
        'G4:1 -:1 G4:1 -:1 Bb4:2 D5:2 F5:4 D5:4',
        'Eb5:4 D5:2 Eb5:2 Bb4:8',
        'F5:4 Eb5:2 F5:2 C5:8',
        'D5:2 G5:2 D5:2 Bb4:2 G5:4 A5:4',
        'G5:4 Eb5:2 C5:2 Eb5:4 G5:4',
        'Bb5:4 G5:2 Eb5:2 Bb5:4 G5:4',
        'A5:4 F#5:4 D5:4 F#5:4'] },
    medium_3: { title: 'Back Alley Brawl', bpm: 128, lead: 'brass', bass: 'synco', drums: 'tense',
      chords: ['Bm', 'Bm', 'G', 'A', 'Bm', 'Em', 'G', 'F#'],
      melody: [
        'B4:3 D5:3 B4:2 -:2 A4:2 B4:4',
        'F#5:3 E5:3 D5:2 -:2 E5:2 D5:4',
        'D5:3 B4:3 G4:2 B4:4 D5:4',
        'E5:3 C#5:3 A4:2 C#5:4 E5:4',
        'F#5:4 -:2 F#5:2 B5:4 A5:4',
        'G5:4 -:2 E5:2 B4:4 E5:4',
        'G5:3 F#5:3 D5:2 B4:8',
        'F#5:4 C#5:4 A#4:4 F#4:4'] },

    // ----- Hard bots: fast and aggressive -----
    hard_1: { title: 'Red Zone', bpm: 165, lead: 'saw', bass: 'gallop', drums: 'hard',
      chords: ['Em', 'Em', 'F', 'Em', 'Em', 'G', 'F', 'B'],
      melody: [
        'E5:2 E5:1 E5:1 F5:2 E5:2 B4:2 E5:2 G5:2 F5:2',
        'E5:2 E5:1 E5:1 F5:2 E5:2 B5:4 A5:4',
        'F5:2 A5:2 C6:2 A5:2 F5:2 A5:2 C6:4',
        'B5:6 G5:2 E5:4 -:4',
        'E5:1 F5:1 G5:2 E5:1 F5:1 G5:2 B5:4 G5:4',
        'D5:1 E5:1 G5:2 D5:1 E5:1 G5:2 D6:4 B5:4',
        'C6:2 B5:2 A5:2 F5:2 C6:2 B5:2 A5:2 F5:2',
        'B5:4 D#6:4 F#5:4 B5:4'] },
    hard_2: { title: 'No Mercy', bpm: 172, lead: 'saw', bass: 'drive', drums: 'hard',
      chords: ['Cm', 'Ab', 'Bb', 'Cm', 'Fm', 'Ab', 'G', 'G'],
      melody: [
        'C5:2 Eb5:2 G5:2 C6:4 Bb5:2 G5:4',
        'C5:2 Eb5:2 Ab5:2 C6:4 Ab5:2 Eb5:4',
        'D5:2 F5:2 Bb5:2 D6:4 C6:2 Bb5:4',
        'C6:8 G5:2 Eb5:2 C5:4',
        'F5:1 F5:1 Ab5:2 C6:4 F5:1 F5:1 Ab5:2 C6:4',
        'Eb5:1 Eb5:1 Ab5:2 C6:4 Eb6:4 C6:4',
        'B5:4 G5:4 D6:4 B5:4',
        'G4:2 Ab4:2 B4:2 C5:2 D5:2 Eb5:2 F5:2 G5:2'] },
    hard_3: { title: 'Overclocked', bpm: 180, lead: 'square', bass: 'gallop', drums: 'hard',
      chords: ['F#m', 'D', 'E', 'F#m', 'F#m', 'D', 'Bm', 'C#'],
      melody: [
        'F#5:2 C#5:2 F#5:2 A5:2 G#5:2 F#5:2 E5:2 C#5:2',
        'D5:2 A4:2 D5:2 F#5:2 E5:2 D5:2 C#5:2 A4:2',
        'E5:2 B4:2 E5:2 G#5:2 F#5:2 E5:2 D5:2 B4:2',
        'F#5:4 A5:4 C#6:8',
        'C#6:3 B5:3 A5:2 G#5:3 A5:3 F#5:2',
        'D6:3 C#6:3 A5:2 F#5:8',
        'B5:2 D6:2 B5:2 F#5:2 D5:2 F#5:2 B5:4',
        'C#5:2 F5:2 G#5:2 C#6:2 G#5:2 F5:2 C#5:4'] },

    // ----- Boss 1: The Soul Reaper (3 phases) -----
    boss_reaper_p1: { title: 'Soul Harvest (Soul Reaper, phase 1)', bpm: 92, lead: 'organ', bass: 'doom', drums: 'doom',
      extras: ['toll', 'choir', 'swish'], echo: true,
      chords: ['Dm', 'Dm', 'Bb', 'A', 'Dm', 'Eb', 'Gm', 'A'],
      melody: [
        'D5:8 F5:4 E5:4',
        'D5:6 C#5:2 D5:4 A4:4',
        'Bb4:8 D5:4 F5:4',
        'E5:8 C#5:8',
        'A5:8 G5:4 F5:4',
        'G5:6 F5:2 Eb5:8',
        'D5:4 G5:4 Bb5:4 A5:2 G5:2',
        'A5:4 G5:2 F5:2 E5:4 C#5:4'] },
    boss_reaper_p2: { title: 'Reaping Season (Soul Reaper, phase 2)', bpm: 108, lead: 'saw', bass: 'drive', drums: 'tense',
      extras: ['toll', 'swish'], echo: true,
      chords: ['Dm', 'Bb', 'F', 'C', 'Dm', 'Gm', 'A', 'A'],
      melody: [
        'D5:2 D5:2 F5:2 A5:2 G5:2 F5:2 D5:4',
        'Bb4:2 Bb4:2 D5:2 F5:2 E5:2 D5:2 Bb4:4',
        'C5:2 C5:2 F5:2 A5:2 G5:2 F5:2 C5:4',
        'E5:2 E5:2 G5:2 C6:2 B5:2 G5:2 E5:4',
        'D5:2 F5:2 A5:2 D6:2 C6:2 A5:2 F5:4',
        'G5:2 Bb5:2 D6:2 G6:2 F6:2 D6:2 Bb5:4',
        'A5:2 C#6:2 E6:2 A5:2 E6:2 C#6:2 A5:4',
        'A5:4 G5:4 F5:4 E5:2 C#5:2'] },
    boss_reaper_p3: { title: 'Final Reaping (Soul Reaper, phase 3)', bpm: 132, lead: 'saw', bass: 'gallop', drums: 'hard',
      extras: ['toll', 'choir', 'swish'], echo: true,
      chords: ['Dm', 'Dm', 'Eb', 'Dm', 'Bb', 'Gm', 'A', 'A'],
      melody: [
        'D5:1 D5:1 F5:2 D5:1 D5:1 A5:2 D6:4 A5:4',
        'D5:1 D5:1 F5:2 D5:1 D5:1 A5:2 C6:4 A5:4',
        'Eb5:2 G5:2 Bb5:2 Eb6:2 D6:2 Bb5:2 G5:4',
        'F5:2 A5:2 D6:2 F6:2 E6:2 D6:2 A5:4',
        'Bb5:4 D6:4 F6:4 D6:4',
        'G5:2 Bb5:2 D6:2 G6:2 F6:2 D6:2 Bb5:2 G5:2',
        'A5:2 C#6:2 E6:2 A6:2 G6:2 E6:2 C#6:4',
        'E6:2 D6:2 C#6:2 D6:2 E6:4 A5:4'] },

    // ----- Boss 2: The Witch (3 phases) -----
    boss_witch_p1: { title: 'Hex Hour (Witch, phase 1)', bpm: 124, lead: 'bell', bass: 'sneak', drums: 'witch',
      extras: ['ghost'], echo: true,
      chords: ['Am', 'Am', 'Dm', 'E', 'Am', 'F', 'Bdim', 'E'],
      melody: [
        'A5:2 E5:2 C6:2 B5:2 A5:2 G#5:2 A5:4',
        'E5:2 A5:2 C6:2 E6:2 D#6:2 E6:2 C6:4',
        'D6:2 A5:2 F5:2 A5:2 D6:4 F6:4',
        'E6:4 D6:2 C6:2 B5:4 G#5:4',
        'A5:1 B5:1 C6:2 A5:1 B5:1 C6:2 E6:4 A5:4',
        'F5:2 A5:2 C6:2 F6:2 E6:4 C6:4',
        'D6:2 B5:2 F5:2 B5:2 D6:2 F6:2 D6:4',
        'E6:2 D#6:2 D6:2 C#6:2 C6:2 B5:2 Bb5:2 G#5:2'] },
    boss_witch_p2: { title: 'Cauldron Boil (Witch, phase 2)', bpm: 138, lead: 'square', bass: 'synco', drums: 'tense',
      extras: ['ghost'], echo: true,
      chords: ['Em', 'Em', 'C', 'D', 'Em', 'Am', 'B', 'B'],
      melody: [
        'E5:2 G5:2 B5:2 E6:2 D#6:2 E6:2 B5:4',
        'G5:2 B5:2 E6:2 G6:2 F#6:2 E6:2 B5:4',
        'E5:2 G5:2 C6:2 E6:2 D6:2 C6:2 G5:4',
        'F#5:2 A5:2 D6:2 F#6:2 E6:2 D6:2 A5:4',
        'B5:2 E6:2 G6:2 E6:2 D6:2 B5:2 G5:4',
        'A5:2 C6:2 E6:2 A5:2 C6:2 E6:2 C6:4',
        'B5:2 D#6:2 F#6:2 B5:2 D#6:2 F#6:2 D#6:4',
        'F#6:4 D#6:4 B5:4 A#5:2 F#5:2'] },
    boss_witch_p3: { title: "Coven's Curse (Witch, phase 3)", bpm: 150, lead: 'organ', bass: 'gallop', drums: 'hard',
      extras: ['ghost'], echo: true,
      chords: ['C#m', 'A', 'B', 'G#7', 'C#m', 'A', 'F#m', 'G#7'],
      melody: [
        'C#5:2 E5:2 G#5:2 C#6:2 B5:2 G#5:2 E5:4',
        'A4:2 C#5:2 E5:2 A5:2 G#5:2 E5:2 C#5:4',
        'B4:2 D#5:2 F#5:2 B5:2 A5:2 F#5:2 D#5:4',
        'G#5:2 C6:2 D#6:2 F#6:2 D#6:2 C6:2 G#5:4',
        'C#6:1 C#6:1 E6:2 C#6:1 C#6:1 G#5:2 E5:4 G#5:4',
        'A5:1 A5:1 C#6:2 A5:1 A5:1 E5:2 C#5:4 E5:4',
        'F#5:2 A5:2 C#6:2 F#6:2 E6:2 C#6:2 A5:4',
        'G#5:2 B5:2 D#6:2 F#6:2 G#6:2 F#6:2 D#6:2 B5:2'] },

    // ----- Boss 3: Bob the Fighter (3 phases) -----
    boss_bob_p1: { title: 'Big Bob Energy (Bob, phase 1)', bpm: 118, lead: 'brass', bass: 'funk', drums: 'funk',
      extras: ['stabs'],
      chords: ['E7', 'E7', 'A7', 'E7', 'E7', 'G', 'A7', 'B7'],
      melody: [
        'E4:2 G4:2 A4:2 Bb4:1 A4:1 G4:2 E4:2 -:4',
        'E4:2 G4:2 A4:2 B4:2 D5:4 B4:4',
        'A4:2 C#5:2 E5:4 G5:2 E5:2 C#5:4',
        'E5:3 E5:3 D5:2 B4:2 G4:2 E4:4',
        'E5:2 -:2 E5:2 -:2 G5:2 E5:2 D5:4',
        'G5:3 G5:3 D5:2 B4:4 D5:4',
        'A5:3 G5:3 E5:2 C#5:4 A4:4',
        'B4:2 -:2 D#5:2 -:2 F#5:2 -:2 B5:4'] },
    boss_bob_p2: { title: 'Bob Gets Serious (Bob, phase 2)', bpm: 132, lead: 'saw', bass: 'funk', drums: 'funk',
      extras: ['stabs'],
      chords: ['A7', 'A7', 'D7', 'A7', 'A7', 'F', 'D7', 'E7'],
      melody: [
        'A4:2 C5:2 D5:2 Eb5:1 D5:1 C5:2 A4:2 -:4',
        'A4:2 C5:2 E5:2 G5:2 E5:4 C5:4',
        'D5:2 F#5:2 A5:2 C6:2 A5:4 F#5:4',
        'E5:3 E5:3 C5:2 A4:4 C5:4',
        'A5:2 -:2 A5:2 -:2 C6:2 A5:2 G5:4',
        'F5:3 F5:3 C5:2 A4:4 C5:4',
        'D6:3 C6:3 A5:2 F#5:4 A5:4',
        'E5:2 G#5:2 B5:2 D6:2 E6:4 B5:4'] },
    boss_bob_p3: { title: 'Bob Goes Berserk (Bob, phase 3)', bpm: 152, lead: 'saw', bass: 'gallop', drums: 'hard',
      extras: ['stabs'],
      chords: ['Gm', 'Gm', 'Eb', 'F', 'Gm', 'Cm', 'D7', 'D7'],
      melody: [
        'G4:2 G4:1 G4:1 Bb4:2 D5:2 G5:4 F5:4',
        'G4:2 G4:1 G4:1 Bb4:2 D5:2 G5:4 A5:4',
        'Eb5:2 G5:2 Bb5:2 G5:2 Eb5:2 G5:2 Bb5:4',
        'F5:2 A5:2 C6:2 A5:2 F5:2 A5:2 C6:4',
        'D6:2 Bb5:2 G5:2 Bb5:2 D6:4 G6:4',
        'C6:2 G5:2 Eb5:2 G5:2 C6:4 Eb6:4',
        'D6:2 F#5:2 A5:2 C6:2 D6:4 F#6:4',
        'A5:4 F#5:4 D5:4 C5:2 A4:2'] },

    // ----- Menus (calm, 16-bar loop: the second half adds layers) -----
    menu_1: { title: 'Arena Doors (main menu)', bpm: 84, menu: true, lead: 'brass', bass: 'sneak', drums: 'chill',
      extras: [], echo: true,
      chords: ['Am', 'F', 'C', 'G', 'Am', 'F', 'Dm', 'E'],
      melody: [
        'A4:4 C5:4 E5:8',
        'F5:6 E5:2 C5:8',
        'E5:4 G5:4 C6:8',
        'B5:6 A5:2 G5:8',
        'A5:4 G5:2 E5:2 C5:4 E5:4',
        'F5:4 A5:4 C6:4 A5:4',
        'D5:4 F5:4 A5:8',
        'G#5:6 B5:2 E5:8'] },
    menu_2: { title: 'Dress Rehearsal (customize)', bpm: 100, menu: true, lead: 'soft', bass: 'bounce', drums: 'chill',
      extras: [],
      chords: ['C', 'Am', 'F', 'G', 'C', 'Am', 'Dm', 'G'],
      melody: [
        'E5:2 G5:2 E5:2 C5:2 E5:2 G5:2 C6:4',
        'C6:2 B5:2 A5:2 E5:2 A5:2 C6:2 A5:4',
        'A5:2 C6:2 A5:2 F5:2 A5:2 C6:2 F6:4',
        'D6:4 B5:4 G5:8',
        'E5:2 G5:2 C6:4 E6:4 C6:4',
        'A5:2 C6:2 E6:4 C6:4 A5:4',
        'D6:4 C6:2 A5:2 F5:4 A5:4',
        'G5:2 B5:2 D6:4 B5:2 G5:2 B5:4'] },
    menu_3: { title: 'Pick Your Poison (mode and boss select)', bpm: 76, menu: true, lead: 'organ', bass: 'sneak', drums: 'none',
      extras: ['ghost'], echo: true,
      chords: ['Fm', 'Db', 'Ab', 'C', 'Fm', 'Db', 'Bbm', 'C'],
      melody: [
        'F5:8 Ab5:4 C6:4',
        'Ab5:6 F5:2 Db5:8',
        'C6:8 Eb6:4 C6:4',
        'E5:6 G5:2 C6:8',
        'F5:4 C6:4 Ab5:4 F5:4',
        'Db6:6 Ab5:2 F5:8',
        'Bb5:4 Db6:4 F6:8',
        'E6:4 D6:4 B5:4 G5:4'] }
  };

  const GROUPS = {
    pvp: ['player_1', 'player_2', 'player_3'],
    easy: ['easy_1', 'easy_2', 'easy_3'],
    medium: ['medium_1', 'medium_2', 'medium_3'],
    hard: ['hard_1', 'hard_2', 'hard_3']
  };
  const BOSSES = {
    reaper: ['boss_reaper_p1', 'boss_reaper_p2', 'boss_reaper_p3'],
    witch: ['boss_witch_p1', 'boss_witch_p2', 'boss_witch_p3'],
    bob: ['boss_bob_p1', 'boss_bob_p2', 'boss_bob_p3']
  };
  const MENUS = { main: 'menu_1', customize: 'menu_2', select: 'menu_3' };
  const ALIAS = { boss_reaper: 'boss_reaper_p1', boss_witch: 'boss_witch_p1', boss_bob: 'boss_bob_p1' };
  const PHASE_AT = [0.66, 0.33];     // boss health fractions where phase 2 and phase 3 begin

  // ===== PATTERNS =====
  // Drums: [kick, snare, hi-hat], one character per 16th note.
  const DRUMS = {
    easy:  ['x.......x.......', '....x.......x...', 'x...x...x...x...'],
    hero:  ['x.....x.x.......', '....x.......x...', 'x.x.x.x.x.x.x.x.'],
    drive: ['x...x...x...x...', '....x.......x...', '..x...x...x...x.'],
    tense: ['x..x..x.x..x....', '....x.......x...', 'x.xxx.xxx.xxx.xx'],
    hard:  ['x.xx..x.x.xx..x.', '....x.......x...', 'x.x.x.x.x.x.x.x.'],
    doom:  ['x..x............', '........x.......', '................'],
    witch: ['x.......x.......', '............x...', '..x..x..x..x..x.'],
    funk:  ['x.....x..xx.....', '....x..x....x...', 'x.x.x.xxx.x.x.x.'],
    chill: ['x.......x.......', '................', '..x...x...x...x.'],
    none:  ['................', '................', '................']
  };
  // Bass: 0 root, 3 third, 5 fifth, 7 flat seventh, 8 octave.
  const BASS = {
    bounce: '0...5...0...5...',
    drive:  '0.0.0.0.0.0.0.0.',
    gallop: '0.000.000.000.00',
    synco:  '0..0..0.5..5..8.',
    doom:   '0.......0..0....',
    sneak:  '0...3...5...3...',
    funk:   '0..8..0.7.5.0.35'
  };
  const VOICES = {
    square: { waves: ['square'], detune: [0], cutoff: 3200, vol: 0.09, attack: 0.005, release: 0.08 },
    soft:   { waves: ['triangle'], detune: [0], cutoff: 6000, vol: 0.22, attack: 0.01, release: 0.12 },
    saw:    { waves: ['sawtooth', 'sawtooth'], detune: [-9, 9], cutoff: 2800, vol: 0.08, attack: 0.005, release: 0.07 },
    brass:  { waves: ['sawtooth', 'square'], detune: [-6, 6], cutoff: 2000, vol: 0.085, attack: 0.03, release: 0.1, sweep: true },
    organ:  { waves: ['organ'], detune: [0], cutoff: 4000, vol: 0.13, attack: 0.04, release: 0.3 }
  };

  // Intensity: 0 to 1, worked out from health. These levels switch layers on.
  const LEVEL_AT = [0.25, 0.5, 0.75];
  const TEMPO_BOOST = 0.14;          // tempo is up to 14% faster at full intensity

  // ===== NOTE READING =====
  const SEMI = { C: 0, 'C#': 1, Db: 1, D: 2, 'D#': 3, Eb: 3, E: 4, F: 5, 'F#': 6, Gb: 6, G: 7, 'G#': 8, Ab: 8, A: 9, 'A#': 10, Bb: 10, B: 11 };
  const SHAPES = { '': [0, 4, 7], m: [0, 3, 7], 7: [0, 4, 7, 10], dim: [0, 3, 6] };
  const hz = (n) => 440 * Math.pow(2, (n - 69) / 12);

  function toMidi(name) {
    const m = /^([A-G][#b]?)(\d)$/.exec(name);
    if (!m) throw new Error('Bad note: ' + name);
    return 12 * (Number(m[2]) + 1) + SEMI[m[1]];
  }
  function parseBar(text) {
    const notes = {};
    let step = 0;
    text.trim().split(/\s+/).forEach((token) => {
      const [name, len] = token.split(':');
      if (name !== '-') notes[step] = { note: toMidi(name), len: Number(len) };
      step += Number(len);
    });
    if (step !== 16) throw new Error('Bar must add up to 16: ' + text);
    return notes;
  }
  function parseChord(name) {
    const m = /^([A-G][#b]?)(m|7|dim)?$/.exec(name);
    if (!m) throw new Error('Bad chord: ' + name);
    return { root: 36 + SEMI[m[1]], tones: SHAPES[m[2] || ''] };
  }

  const SONGS = {};
  Object.keys(TRACKS).forEach((key) => {
    const t = TRACKS[key];
    SONGS[key] = Object.assign({}, t, {
      extras: t.extras || [],
      menu: !!t.menu,
      loop: t.menu ? 16 : 8,
      bars: t.melody.map(parseBar),
      harmony: t.chords.map(parseChord)
    });
  });

  // ===== HEALTH TO MUSIC =====
  function frac(v) {
    if (v && typeof v === 'object') v = v.hp / v.max;
    v = Number(v);
    return isFinite(v) ? Math.max(0, Math.min(1, v)) : 1;
  }
  // Round timer to intensity: nothing for the first half, then it builds,
  // reaches level 3 (0.75) at 90% of the round and 1.0 at the end.
  function timeIntensity(clock) {
    if (!clock || !(clock.total > 0)) return 0;
    const e = 1 - Math.max(0, Math.min(1, clock.left / clock.total));
    if (e <= 0.5) return 0;
    if (e <= 0.9) return (e - 0.5) / 0.4 * 0.75;
    return 0.75 + (e - 0.9) / 0.1 * 0.25;
  }
  // health: { p1: 0..1, p2: 0..1, bot: 0..1, boss: 0..1 }, clock: { left, total } or null.
  // Returns intensity 0..1 and heartbeat 0..2.
  function mixState(health, manual, clock) {
    const keys = Object.keys(health);
    let intensity = 0;
    let heart = 0;
    if (keys.length) {
      const danger = keys.map((k) => 1 - health[k]);
      const worst = Math.max.apply(null, danger);
      const mean = danger.reduce((a, b) => a + b, 0) / danger.length;
      intensity = Math.min(1, 0.7 * worst + 0.3 * mean);
    }
    const ti = timeIntensity(clock);
    intensity = 1 - (1 - intensity) * (1 - ti);       // health and the clock stack up
    if (manual != null) intensity = Math.max(intensity, Math.max(0, Math.min(1, manual)));
    keys.forEach((k) => {
      if (k === 'p1' || k === 'p2') heart = Math.max(heart, health[k] <= 0.1 ? 2 : health[k] <= 0.25 ? 1 : 0);
    });
    return { intensity, heart };
  }
  function levelOf(x, prev) {
    let l = prev || 0;
    while (l < 3 && x >= LEVEL_AT[l]) l++;
    while (l > 0 && x < LEVEL_AT[l - 1] - 0.05) l--;
    return l;
  }
  function heartCutoff(h, rate) { return h >= 2 ? 2400 : h === 1 ? 9000 : Math.min(20000, rate / 2); }
  function updateTempo(p) {
    p.stepDur = 60 / (p.song.bpm * (1 + TEMPO_BOOST * p.intensity)) / 4;
  }

  // ===== SOUND MAKERS =====
  function envelope(p, out, t, peak, attack, dur, release) {
    const g = p.ctx.createGain();
    const a = Math.min(attack, dur * 0.5);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(peak, t + a);
    g.gain.setTargetAtTime(peak * 0.65, t + a, dur * 0.4);
    g.gain.setTargetAtTime(0.0001, t + dur, release / 4);
    g.connect(out);
    return g;
  }
  function osc(p, wave, freq, start, end, out, detune) {
    const o = p.ctx.createOscillator();
    if (wave === 'organ') o.setPeriodicWave(p.organ);
    else o.type = wave;
    o.frequency.setValueAtTime(freq, start);
    o.detune.value = detune || 0;
    o.connect(out);
    o.start(start);
    o.stop(end);
    return o;
  }
  function filter(p, type, freq, out) {
    const f = p.ctx.createBiquadFilter();
    f.type = type;
    f.frequency.value = freq;
    f.connect(out);
    return f;
  }
  function tone(p, voiceName, t, note, dur, level, out) {
    const v = VOICES[voiceName];
    const end = t + dur + v.release * 2;
    const g = envelope(p, out, t, v.vol * level, v.attack, dur, v.release);
    const f = filter(p, 'lowpass', v.cutoff, g);
    if (v.sweep) {
      f.frequency.setValueAtTime(600, t);
      f.frequency.linearRampToValueAtTime(v.cutoff * 1.4, t + Math.min(0.09, dur));
    }
    v.waves.forEach((w, i) => osc(p, w, hz(note), t, end, f, v.detune[i]));
  }
  // Bell / music box. A second, off-key partial makes it sound like metal.
  function bell(p, t, note, level, ring, out) {
    [[1, 1, ring], [2.76, 0.3, ring * 0.3]].forEach(([ratio, vol, decay]) => {
      const g = p.ctx.createGain();
      g.gain.setValueAtTime(0.0001, t);
      g.gain.linearRampToValueAtTime(0.14 * level * vol, t + 0.004);
      g.gain.setTargetAtTime(0.0001, t + 0.004, decay / 4);
      g.connect(out);
      osc(p, 'sine', hz(note) * ratio, t, t + decay * 1.5, g);
    });
  }
  // Slow wobbly voice used for the reaper's choir and the witch's ghost.
  function ghost(p, t, note, dur, level) {
    const g = envelope(p, p.bus, t, 0.035 * level, dur * 0.35, dur, 0.5);
    const o = osc(p, 'triangle', hz(note), t, t + dur + 1, g);
    const lfo = p.ctx.createOscillator();
    const depth = p.ctx.createGain();
    lfo.frequency.value = 5;
    depth.gain.value = hz(note) * 0.012;
    lfo.connect(depth);
    depth.connect(o.frequency);
    lfo.start(t);
    lfo.stop(t + dur + 1);
  }
  function noise(p, t, dur, type, freq, level, out) {
    const src = p.ctx.createBufferSource();
    src.buffer = p.noise;
    const g = p.ctx.createGain();
    g.gain.setValueAtTime(level, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + dur);
    g.connect(out);
    src.connect(filter(p, type, freq, g));
    src.start(t, Math.random() * 0.5);
    src.stop(t + dur + 0.02);
  }
  function kick(p, t, level) {
    const g = p.ctx.createGain();
    g.gain.setValueAtTime(0.55 * level, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.22);
    g.connect(p.bus);
    const o = osc(p, 'sine', 160, t, t + 0.25, g);
    o.frequency.exponentialRampToValueAtTime(48, t + 0.13);
  }
  function snare(p, t, level) {
    noise(p, t, 0.16, 'highpass', 1400, 0.22 * level, p.bus);
    const g = envelope(p, p.bus, t, 0.14 * level, 0.002, 0.05, 0.05);
    osc(p, 'triangle', 190, t, t + 0.2, g);
  }
  // Heartbeat thump: a short low sine that drops in pitch.
  function thump(p, t, level) {
    const g = p.ctx.createGain();
    g.gain.setValueAtTime(0.5 * level, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.16);
    g.connect(p.bus);
    const o = osc(p, 'sine', 90, t, t + 0.2, g);
    o.frequency.exponentialRampToValueAtTime(42, t + 0.1);
  }
  // Scythe swish: noise with a filter sweeping upward.
  function swish(p, t, dur) {
    const src = p.ctx.createBufferSource();
    src.buffer = p.noise;
    const f = p.ctx.createBiquadFilter();
    const g = p.ctx.createGain();
    f.type = 'bandpass';
    f.Q.value = 6;
    f.frequency.setValueAtTime(300, t);
    f.frequency.exponentialRampToValueAtTime(5000, t + dur);
    g.gain.setValueAtTime(0.001, t);
    g.gain.exponentialRampToValueAtTime(0.3, t + dur * 0.8);
    g.gain.exponentialRampToValueAtTime(0.001, t + dur);
    src.connect(f);
    f.connect(g);
    g.connect(p.bus);
    src.start(t);
    src.stop(t + dur);
  }

  // ===== PLAYING ONE 16th STEP =====
  function playStep(p, step, t) {
    const song = p.song;
    const s = step % 16;
    const barNo = Math.floor(step / 16) % song.loop;
    const i = barNo % 8;
    const chord = song.harmony[i];
    const len = p.stepDur;
    const menu = song.menu;
    if (s === 0) p.level = menu ? 0 : levelOf(p.intensity, p.level);   // layers change on bar lines
    const lvl = p.level;
    const second = menu && barNo >= 8;       // menus add layers in their second half
    const mix = menu ? 0.55 : 1;
    const has = (x) => song.extras.indexOf(x) !== -1;

    const n = song.bars[i][s];
    if (n) {
      const dur = n.len * len * 0.92;
      if (song.lead === 'bell') bell(p, t, n.note, 1, 0.9, p.lead);
      else tone(p, song.lead, t, n.note, dur, 1, p.lead);
      if (second || lvl >= 2) bell(p, t, n.note + 12, second ? 0.2 : 0.25, 0.3, p.bus);   // high shimmer
      if (lvl >= 3) tone(p, 'square', t, n.note - 12, dur, 0.5, p.bus);                   // thick lead
    }

    const pattern = BASS[song.bass];
    const c = pattern[s];
    if (c !== '.') {
      const offset = { 0: 0, 3: chord.tones[1], 5: chord.tones[2], 7: 10, 8: 12 }[c];
      let gap = 1;
      while (s + gap < 16 && pattern[s + gap] === '.') gap++;
      const dur = Math.min(gap, song.bass === 'doom' ? 8 : 3) * len * 0.9;
      const g = envelope(p, p.bus, t, 0.2, 0.005, dur, 0.06);
      const f = filter(p, 'lowpass', 700, g);
      osc(p, 'sawtooth', hz(chord.root + offset), t, t + dur + 0.2, f);
      osc(p, 'sine', hz(chord.root + offset), t, t + dur + 0.2, g);
      if (lvl >= 2) {   // octave bass pulse
        const g2 = envelope(p, p.bus, t, 0.05, 0.005, dur, 0.06);
        osc(p, 'square', hz(chord.root + offset + 12), t, t + dur + 0.2, filter(p, 'lowpass', 1200, g2));
      }
    }

    if (s === 0) {   // soft chord underneath
      chord.tones.forEach((semi) => {
        const g = envelope(p, p.bus, t, 0.028, 0.08, len * 15, 0.3);
        osc(p, 'triangle', hz(chord.root + 24 + semi), t, t + len * 16 + 0.5, g);
      });
      if (lvl >= 3 && barNo % 4 === 0) noise(p, t, 0.9, 'highpass', 5000, 0.16, p.bus);   // crash
    }

    const [k, sn, h] = DRUMS[song.drums];
    const fill = !menu && i === 7 && s >= 12 && song.drums !== 'doom' && song.drums !== 'witch';
    if (k[s] === 'x' || (lvl >= 3 && s % 4 === 0)) kick(p, t, mix);
    if (sn[s] === 'x' || fill) snare(p, t, (fill ? 0.7 : 1) * mix);
    if (h[s] === 'x') noise(p, t, 0.045, 'highpass', 7500, 0.09 * mix, p.bus);
    else if (lvl >= 1 && (s % 2 === 1 || lvl >= 2)) noise(p, t, 0.03, 'highpass', 8500, 0.05, p.bus);   // extra hats
    if (!menu && lvl === 0 && s === 14 && song.drums === 'doom' && i === 7) kick(p, t, 0.8);

    if (p.heart && !menu) {   // heartbeat: lub-dub
      const every = p.heart >= 2 ? 4 : 8;
      const gapSteps = p.heart >= 2 ? 1 : 2;
      if (s % every === 0) thump(p, t, p.heart >= 2 ? 0.8 : 0.55);
      if (s % every === gapSteps) thump(p, t, p.heart >= 2 ? 0.5 : 0.35);
    }

    if ((second || lvl >= 1) && s % 2 === 0) {   // arpeggio layer
      const note = chord.root + 24 + chord.tones[(s / 2) % chord.tones.length];
      tone(p, 'square', t, note, len * 1.2, second ? 0.35 : 0.25 + 0.05 * lvl, p.bus);
    }

    if (has('toll') && s === 0 && i % 2 === 0) bell(p, t, chord.root + 12, 1.6, 2.8, p.bus);
    if (has('choir') && s === 0) chord.tones.forEach((semi) => ghost(p, t, chord.root + 24 + semi, len * 15, 1));
    if (has('swish') && s === 8 && i % 4 === 3) swish(p, t, len * 8);
    if (has('ghost') && s === 0) ghost(p, t, chord.root + 36 + chord.tones[2], len * 15, 1.3);
    if (has('stabs') && (s === 6 || s === 14)) {
      chord.tones.forEach((semi) => tone(p, 'brass', t, chord.root + 24 + semi, len * 0.8, 0.45, p.bus));
    }
  }

  // ===== PLAYER =====
  function makeOutput(ctx, volume) {
    const comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -14;
    comp.ratio.value = 8;
    comp.attack.value = 0.003;
    comp.release.value = 0.2;
    const master = ctx.createGain();
    master.gain.value = volume;
    comp.connect(master);
    master.connect(ctx.destination);
    return { input: comp, master };
  }
  function makeNoise(c) {
    const buffer = c.createBuffer(1, c.sampleRate, c.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
    return buffer;
  }
  function makePlayer(ctx, name, output) {
    const song = SONGS[name];
    const bus = ctx.createGain();
    const lp = ctx.createBiquadFilter();    // opens fully; closes when a player is almost dead
    lp.type = 'lowpass';
    lp.frequency.value = Math.min(20000, ctx.sampleRate / 2);
    bus.connect(lp);
    lp.connect(output);
    const stepDur = 60 / song.bpm / 4;
    let lead = bus;
    if (song.echo) {
      lead = ctx.createGain();
      lead.connect(bus);
      const delay = ctx.createDelay(2);
      const feedback = ctx.createGain();
      delay.delayTime.value = stepDur * 3;
      feedback.gain.value = 0.3;
      lead.connect(delay);
      delay.connect(feedback);
      feedback.connect(delay);
      feedback.connect(bus);
    }
    const organ = ctx.createPeriodicWave(
      new Float32Array(7), new Float32Array([0, 1, 0.6, 0.35, 0.25, 0, 0.12]));
    return { ctx, name, song, bus, lp, lead, stepDur, noise: makeNoise(ctx), organ,
      step: 0, next: 0, intensity: 0, level: 0, heart: 0, cutoff: Math.min(20000, ctx.sampleRate / 2), lastTick: 0 };
  }

  let ctx = null;
  let out = null;
  let kit = null;
  let current = null;
  let timer = null;
  let volume = 0.7;
  let paused = false;
  let health = {};          // latest health fractions by fighter
  let manual = null;        // setIntensity() value
  let clock = null;         // round timer { left, total }
  let lastSecond = null;    // last whole second seen by setTimer()
  let fight = null;         // { mode, boss, phase, manualPhase }
  const lastPick = {};

  function unlock() {
    if (!ctx) {
      const AC = root.AudioContext || root.webkitAudioContext;
      if (!AC) return false;
      ctx = new AC();
      out = makeOutput(ctx, volume);
      kit = { ctx, noise: makeNoise(ctx) };
    }
    if (!paused && ctx.state !== 'running') ctx.resume().catch(() => {});
    return true;
  }
  function schedule() {
    if (!current) return;
    const now = ctx.currentTime;
    const st = current.song.menu ? { intensity: 0, heart: 0 } : mixState(health, manual, clock);
    const dt = Math.max(0, now - (current.lastTick || now));
    current.lastTick = now;
    const tau = st.intensity > current.intensity ? 0.8 : 2.5;       // quick to build, slow to relax
    current.intensity += (st.intensity - current.intensity) * (1 - Math.exp(-dt / tau));
    current.heart = st.heart;
    const cutoff = heartCutoff(st.heart, ctx.sampleRate);
    if (cutoff !== current.cutoff) {
      current.cutoff = cutoff;
      current.lp.frequency.setTargetAtTime(cutoff, now, 0.4);
    }
    if (current.next < now) current.next = now + 0.05;
    while (current.next < now + 0.2) {
      updateTempo(current);
      playStep(current, current.step, current.next);
      current.next += current.stepDur;
      current.step = (current.step + 1) % 256;
    }
  }
  function fadeOut(p, seconds) {
    const now = ctx.currentTime;
    p.bus.gain.cancelScheduledValues(now);
    p.bus.gain.setValueAtTime(p.bus.gain.value, now);
    p.bus.gain.linearRampToValueAtTime(0, now + seconds);
    setTimeout(() => { p.bus.disconnect(); p.lp.disconnect(); }, (seconds + 0.5) * 1000);
  }
  // Boss phase change sound: a deep boom and a crash.
  function impact(t) {
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.8, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + 1.4);
    g.connect(out.input);
    const o = ctx.createOscillator();
    o.type = 'sine';
    o.frequency.setValueAtTime(120, t);
    o.frequency.exponentialRampToValueAtTime(30, t + 0.7);
    o.connect(g);
    o.start(t);
    o.stop(t + 1.5);
    noise(kit, t, 1.1, 'lowpass', 5000, 0.4, out.input);
    noise(kit, t, 0.5, 'highpass', 6000, 0.15, out.input);
  }
  function play(name, opts) {
    name = ALIAS[name] || name;
    if (!SONGS[name]) { console.warn('GameMusic: no track called ' + name); return; }
    paused = false;
    if (!unlock()) return;
    if (current && current.name === name) return;
    const now = ctx.currentTime;
    const hit = !!(opts && opts.impact);
    if (current) fadeOut(current, hit ? 0.15 : 0.6);
    if (hit) impact(now);
    current = makePlayer(ctx, name, out.input);
    if (!current.song.menu) {   // carry the current intensity into the new track
      current.intensity = mixState(health, manual, clock).intensity;
      current.level = levelOf(current.intensity, 0);
    }
    current.next = now + (hit ? 0.35 : 0.1);
    current.bus.gain.setValueAtTime(0, now);
    current.bus.gain.linearRampToValueAtTime(1, now + (hit ? 0.4 : 0.3));
    if (!timer) timer = setInterval(schedule, 25);
    schedule();
  }
  function pickFrom(list, key) {
    const choices = list.filter((n) => n !== lastPick[key]);
    lastPick[key] = choices[Math.floor(Math.random() * choices.length)];
    return lastPick[key];
  }
  function playFor(f) {
    const mode = f && f.mode;
    health = {};
    manual = null;
    clock = null;
    lastSecond = null;
    if (mode === 'boss') {
      const list = BOSSES[f.boss];
      if (!list) { console.warn('GameMusic: unknown boss', f.boss); fight = null; return; }
      const phase = Math.max(1, Math.min(list.length, Math.round(f.phase || 1)));
      fight = { mode: 'boss', boss: f.boss, phase: phase, manualPhase: false };
      return play(list[phase - 1]);
    }
    const key = mode === 'bot' ? f.difficulty : mode;
    const list = GROUPS[key];
    if (!list) { console.warn('GameMusic: unknown fight type', f); fight = null; return; }
    fight = { mode: mode };
    play(pickFrom(list, key));
  }
  function playMenu(which) {
    fight = null;
    health = {};
    manual = null;
    clock = null;
    lastSecond = null;
    play(MENUS[which] || pickFrom(Object.keys(MENUS).map((k) => MENUS[k]), 'menu'));
  }
  function goPhase(n) {
    if (!fight || n === fight.phase) return;
    fight.phase = n;
    play(BOSSES[fight.boss][n - 1], { impact: true });
  }
  function setBossPhase(n) {
    if (!fight || fight.mode !== 'boss') return;
    fight.manualPhase = true;
    goPhase(Math.max(1, Math.min(3, Math.round(Number(n) || 1))));
  }
  function setHealth(obj) {
    Object.keys(obj || {}).forEach((k) => { health[k] = frac(obj[k]); });
    if (fight && fight.mode === 'boss' && !fight.manualPhase && health.boss != null) {
      const hp = health.boss;
      const target = hp > PHASE_AT[0] ? 1 : hp > PHASE_AT[1] ? 2 : 3;
      if (target > fight.phase) goPhase(target);
    }
  }
  function setIntensity(x) {
    manual = x == null ? null : Math.max(0, Math.min(1, Number(x) || 0));
  }
  // Clock tick for the last 10 seconds: a short blip, higher and louder in the last 3.
  function tick(sec) {
    const t = ctx.currentTime + 0.01;
    const hi = sec <= 3;
    const g = ctx.createGain();
    g.gain.setValueAtTime(hi ? 0.35 : 0.22, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + (hi ? 0.14 : 0.07));
    g.connect(out.input);
    osc(kit, 'sine', hi ? 1760 : 1100, t, t + 0.2, g);
    noise(kit, t, 0.03, 'highpass', 6000, 0.1, out.input);
  }
  // Round timer. setTimer(secondsLeft, totalSeconds); the total can be left out after the first call.
  function setTimer(left, total) {
    if (left == null) { clock = null; lastSecond = null; return; }
    left = Math.max(0, Number(left) || 0);
    total = Number(total) > 0 ? Number(total) : (clock ? clock.total : left);
    if (left > total) total = left;
    clock = { left: left, total: total };
    const sec = Math.ceil(left);
    if (ctx && current && !current.song.menu && !paused &&
        lastSecond !== null && sec < lastSecond && sec >= 1 && sec <= 10) tick(sec);
    lastSecond = sec;
  }
  function stop() {
    fight = null;
    health = {};
    manual = null;
    clock = null;
    lastSecond = null;
    if (!current) return;
    fadeOut(current, 0.8);
    current = null;
    clearInterval(timer);
    timer = null;
    paused = false;
  }
  function pause() {
    paused = true;
    if (ctx) ctx.suspend();
  }
  function resume() {
    paused = false;
    if (ctx) ctx.resume();
  }
  function setVolume(v) {
    volume = Math.max(0, Math.min(1, Number(v) || 0));
    if (out) out.master.gain.value = volume;
  }
  // Renders a track to an AudioBuffer (for previews and testing).
  // state: { health: { p1: 0.2, boss: 0.5 }, intensity: 0.9, time: { left: 8, total: 99 } }
  // holds the same state for the whole render.
  function render(name, seconds, sampleRate, state) {
    const rate = sampleRate || 44100;
    const off = new root.OfflineAudioContext(2, Math.ceil(seconds * rate), rate);
    const p = makePlayer(off, name, makeOutput(off, 0.7).input);
    if (!p.song.menu) {
      const h = {};
      Object.keys((state && state.health) || {}).forEach((k) => { h[k] = frac(state.health[k]); });
      const st = mixState(h, state && state.intensity, state && state.time);
      p.intensity = st.intensity;
      p.heart = st.heart;
      p.lp.frequency.value = heartCutoff(st.heart, rate);
    }
    for (let step = 0, t = 0; t < seconds; step++) {
      updateTempo(p);
      playStep(p, step, t);
      t += p.stepDur;
    }
    return off.startRendering();
  }

  if (root.addEventListener) {
    ['pointerdown', 'keydown', 'touchend'].forEach((ev) =>
      root.addEventListener(ev, () => { if (ctx && !paused) ctx.resume(); }, true));
  }
  if (root.document) {
    root.document.addEventListener('visibilitychange', () => {
      if (!ctx) return;
      if (root.document.hidden) ctx.suspend();
      else if (!paused) ctx.resume();
    });
  }

  root.GameMusic = {
    play, playFor, playMenu, setHealth, setIntensity, setTimer, setBossPhase,
    stop, pause, resume, setVolume, unlock, render,
    tracks: Object.keys(SONGS).map((id) => ({ id, title: SONGS[id].title, bpm: SONGS[id].bpm, menu: SONGS[id].menu })),
    get playing() { return current ? current.name : null; },
    get intensity() { return current ? current.intensity : 0; },
    get phase() { return fight && fight.mode === 'boss' ? fight.phase : null; }
  };
})(window);

