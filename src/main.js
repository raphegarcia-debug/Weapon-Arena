// Boot: renderer, scene, camera, arena, players, HUD, match state and loop.
// Milestone 4: Sword melee, damage, rounds, timer, KO and results.

import * as THREE from 'three';
import { createLoop } from './core/loop.js';
import { createAudio } from './core/audio.js';
import { createCamera, updateCamera } from './core/camera.js';
import { createInput } from './core/input.js';
import { createArena } from './world/arena.js';
import { createHazardSystem } from './world/hazards.js';
import { resolveMap, resolveBossArena } from './world/maps.js';
import { createPlayer } from './entities/player.js';
import { createTouchControls } from './ui/touch.js';
import { createHud } from './ui/hud.js';
import { createWeaponSelect, rollLoadout } from './ui/menus.js';
import { createMapSelect } from './ui/mapSelect.js';
import { loadSaved, saveSaved } from './ui/storage.js';
import { createTitleScreen, createPauseMenu, createModeSelect, createDifficultySelect, createBossSelect, createSettingsMenu, createMatchOptions } from './ui/screens.js';
import { createCustomizeScreen, loadLooks } from './ui/customize.js';
import { createPreviewScene } from './ui/preview.js';
import { createBot } from './ai/bot.js';
import { createZoneSystem } from './world/zones.js';
import { createProjectileSystem } from './entities/projectile.js';
import { createPickupSystem } from './entities/pickup.js';
import { createCorpseSystem } from './entities/corpse.js';
import { createBurstSystem } from './entities/burst.js';
import { handleGesture, resolveSwing, normalizeLoadout, twoHandedHand, WEAPONS, resetWeaponState } from './combat/weapons.js';
import { createComboSystem } from './combat/combos.js';
import { resolveLook } from './entities/character.js';

const app = document.getElementById('app');

// Full-screen flash used by the cutscenes and the lightning burst.
const screenFlash = document.createElement('div');
screenFlash.id = 'screen-flash';
document.body.appendChild(screenFlash);

// Players can turn the flashing lights off (saved between sessions).
let flashingEnabled = loadSaved('flashing', true) !== false;
globalThis.REDUCE_FLASHING = !flashingEnabled;
function setFlashing(enabled) {
  flashingEnabled = Boolean(enabled);
  globalThis.REDUCE_FLASHING = !flashingEnabled;
  saveSaved('flashing', flashingEnabled);
}
// Floating tag over a dropped boss reward: its name and the key to take it.
const pickupHint = document.createElement('div');
pickupHint.id = 'pickup-hint';
document.body.appendChild(pickupHint);

function updatePickupHint() {
  let target = null;
  let name = '';
  let description = '';
  const reward = pickups.list.find((pickup) => pickup.data && pickup.data.requireKey);
  if (reward) {
    const stats = GAME_CONFIG.weapons[reward.data.weaponId];
    target = { x: reward.x, z: reward.z };
    name = stats ? stats.name : 'Weapon';
    description = stats && stats.ability && stats.ability.desc
      ? stats.ability.desc
      : stats ? `A ${stats.category} weapon.` : '';
  } else if (match.bossSpirit && match.bossSpirit.waiting) {
    target = { x: match.bossSpirit.mesh.position.x, z: match.bossSpirit.mesh.position.z };
    name = 'Combat Spirit';
    description = 'Possess Bob\'s fighting spirit to master Fists & Kicks.';
  }

  // Only show it when you are close enough to take it.
  const claimant = players[0];
  const near = target && Math.hypot(
    target.x - claimant.root.position.x,
    target.z - claimant.root.position.z
  ) <= GAME_CONFIG.global.pickupRadius + 0.5;
  if (!near) {
    pickupHint.style.display = 'none';
    return;
  }

  // Project the world spot onto the screen (above the weapon).
  const projected = new THREE.Vector3(target.x, 2.0, target.z).project(camera);
  const title = document.createElement('div');
  title.className = 'hint-title';
  title.textContent = `${name} \u00B7 press G`;
  const desc = document.createElement('div');
  desc.className = 'hint-desc';
  desc.textContent = description;
  pickupHint.replaceChildren(title, desc);
  pickupHint.style.left = `${(projected.x * 0.5 + 0.5) * window.innerWidth}px`;
  pickupHint.style.top = `${(-projected.y * 0.5 + 0.5) * window.innerHeight}px`;
  pickupHint.style.display = '';
}

function flashScreen(color = '#ffffff') {
  if (!flashingEnabled) return; // flashing turned off
  screenFlash.style.background = color;
  screenFlash.classList.remove('is-flashing');
  void screenFlash.offsetWidth; // restart the animation
  screenFlash.classList.add('is-flashing');
}

// ------------------------------------------------------------
// Renderer
// ------------------------------------------------------------
const renderer = new THREE.WebGLRenderer({ antialias: true });
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.15;
app.appendChild(renderer.domElement);

// ------------------------------------------------------------
// Scene + players
// ------------------------------------------------------------
const scene = new THREE.Scene();
scene.background = new THREE.Color(0x0b0906);
scene.fog = new THREE.FogExp2(0x0b0906, 0.012);

const camera = createCamera(window.innerWidth / window.innerHeight);
const arena = createArena(scene);
const hazards = createHazardSystem(scene);
const zones = createZoneSystem(scene);
const projectiles = createProjectileSystem(scene);
const pickups = createPickupSystem(scene);
const corpses = createCorpseSystem(scene);
const bursts = createBurstSystem(scene);

// The selected map drives the arena geometry, hazards and sky color.
let currentMap = resolveMap(loadSaved('map', 'classic'));
let randomMap = false; // the map is re-picked every round when Random was chosen
function applyMap(mapDef) {
  currentMap = mapDef;
  arena.applyMap(mapDef);
  hazards.rebuild(mapDef, arena);
  scene.background.set(mapDef.theme.sky);
  scene.fog.color.set(mapDef.theme.sky);
}
applyMap(currentMap);

// Everything a fighter can retrieve: pickups on the floor plus thrown weapons
// still stuck in someone (the bot walks to those too).
function retrievableWeapons() {
  return [
    ...pickups.list,
    ...projectiles.list
      .filter((projectile) => projectile.stickTo && projectile.stuckAttached)
      .map((projectile) => ({
        x: projectile.stickTo.root.position.x,
        z: projectile.stickTo.root.position.z,
        data: { owner: projectile.owner, weaponId: projectile.type },
      })),
  ];
}

// Permanent floor cracks from hammer impacts - cleared when the round resets.
const crackGroup = new THREE.Group();
scene.add(crackGroup);
function spawnCrack(x, z, onWall = false) {
  const crack = new THREE.Group();
  const material = new THREE.MeshBasicMaterial({ color: 0x140d08, transparent: true, opacity: 0.8 });
  const bounds = arena.bounds;
  const onX = Math.abs(Math.abs(x) - bounds.halfWidth) < Math.abs(Math.abs(z) - bounds.halfDepth);
  if (onWall) {
    // Vertical crack on the wall face, at body height.
    crack.position.set(x, 1.3, z);
    crack.rotation.y = onX ? Math.PI / 2 : 0;
  } else {
    crack.position.set(x, 0.03, z);
  }
  for (let i = 0; i < 7; i += 1) {
    const length = 0.5 + Math.random() * 0.9;
    const angle = (i / 7) * Math.PI * 2 + Math.random() * 0.5;
    const shard = onWall
      ? new THREE.Mesh(new THREE.BoxGeometry(0.04 + Math.random() * 0.05, length, 0.01), material)
      : new THREE.Mesh(new THREE.BoxGeometry(0.04 + Math.random() * 0.05, 0.01, length), material);
    if (onWall) {
      shard.position.set(Math.sin(angle) * (length / 2), Math.cos(angle) * (length / 2), 0);
      shard.rotation.z = angle;
    } else {
      shard.position.set(Math.sin(angle) * (length / 2), 0, Math.cos(angle) * (length / 2));
      shard.rotation.y = angle;
    }
    crack.add(shard);
  }
  crackGroup.add(crack);
}

// Chain-shot wrap: the balls and chain orbit the victim before they slam.
const wraps = [];
function spawnWrap(target, wrapTime, holdTime) {
  const mesh = new THREE.Group();
  const ballMat = new THREE.MeshStandardMaterial({ color: 0x2a2a2a, metalness: 0.8, roughness: 0.35 });
  const chainMat = new THREE.MeshStandardMaterial({ color: 0x777777, metalness: 0.8, roughness: 0.4 });
  for (const side of [-1, 1]) {
    const ball = new THREE.Mesh(new THREE.SphereGeometry(0.14, 10, 8), ballMat);
    ball.position.set(side * 0.55, 0.9, 0);
    mesh.add(ball);
  }
  for (let i = 0; i < 3; i += 1) {
    const ring = new THREE.Mesh(new THREE.TorusGeometry(0.52 - i * 0.03, 0.022, 6, 16), chainMat);
    ring.rotation.x = Math.PI / 2;
    ring.position.y = 0.5 + i * 0.35;
    mesh.add(ring);
  }
  target.root.add(mesh);
  wraps.push({ mesh, target, timeLeft: wrapTime + holdTime, spinLeft: wrapTime });
}

// Short one-shot timers (rapid-fire volleys and the like).
const timers = [];
function schedule(fn, delay) {
  timers.push({ time: delay, fn });
}
const tangleCoils = [];
function spawnTangle(target, duration) {
  const mesh = new THREE.Group();
  const material = new THREE.MeshStandardMaterial({ color: 0x8a5a2a, roughness: 0.7, emissive: 0x2a1a0a });
  for (let i = 0; i < 4; i += 1) {
    const ring = new THREE.Mesh(new THREE.TorusGeometry(0.55 - i * 0.04, 0.035, 8, 16), material);
    ring.rotation.x = Math.PI / 2;
    ring.rotation.z = i * 0.7;
    ring.position.y = 0.3 + i * 0.27;
    mesh.add(ring);
  }
  target.root.add(mesh);
  tangleCoils.push({ mesh, target, timeLeft: duration });
}


const input = createInput(window);
const touchControls = createTouchControls(input); // on-screen pads on touch devices
const audio = createAudio();
const players = GAME_CONFIG.arena.spawns.map((spawn, index) => createPlayer(index, spawn, input));
for (const player of players) scene.add(player.root);

// F1 debug rings: one per fighter, plus a pool for hazard areas.
const debugGroup = new THREE.Group();
scene.add(debugGroup);
const debugRingMaterial = new THREE.MeshBasicMaterial({ color: 0x66ff99, transparent: true, opacity: 0.6, side: THREE.DoubleSide });
const debugPlayerRings = players.map(() => {
  const ring = new THREE.Mesh(new THREE.RingGeometry(0.34, 0.44, 24), debugRingMaterial);
  ring.rotation.x = -Math.PI / 2;
  ring.position.y = 0.06;
  debugGroup.add(ring);
  return ring;
});
const debugZonePool = Array.from({ length: 24 }, () => {
  const ring = new THREE.Mesh(
    new THREE.RingGeometry(0.96, 1, 32),
    new THREE.MeshBasicMaterial({ color: 0xff5544, transparent: true, opacity: 0.5, side: THREE.DoubleSide })
  );
  ring.rotation.x = -Math.PI / 2;
  ring.position.y = 0.07;
  debugGroup.add(ring);
  return ring;
});
debugGroup.visible = false;

// F2 training overlay (DPS meter + hit log).
const trainingOverlay = document.createElement('div');
trainingOverlay.id = 'training-overlay';
document.body.appendChild(trainingOverlay);

const loadouts = players.map(() => ({ left: 'swords', right: 'swords' }));
const [first, second] = players;
// The AI driving P2 in Player vs Bot mode (null otherwise).
let bot = null;
// Fighters who picked the RANDOM option get new weapons every round.
const savedLoadouts = loadSaved('loadouts', null);
const randomLoadouts = [0, 1].map((index) => Boolean(savedLoadouts && savedLoadouts[index] && savedLoadouts[index].random));

// ------------------------------------------------------------
// Match state machine: fight -> ko -> next round / results
// ------------------------------------------------------------
const match = {
  round: 1,
  wins: [0, 0],
  // Match settings from the options screen (0 rounds = endless, 0 s = no clock).
  roundsToWin: Number(loadSaved('matchRounds', GAME_CONFIG.global.roundsToWin)) || Infinity,
  roundTime: Number(loadSaved('matchTime', GAME_CONFIG.global.roundTime)),
  timeLeft: Number(loadSaved('matchTime', GAME_CONFIG.global.roundTime)) || Infinity,
  // 'title' | 'mode' | 'difficulty' | 'customize' | 'select' | 'map' |
  // 'entrance' | 'fight' | 'ko' | 'results'
  state: 'title',
  paused: false,
  // Game mode and bot difficulty are chosen before customizing.
  mode: GAME_CONFIG.modes[loadSaved('mode', 'pvp')] ? loadSaved('mode', 'pvp') : 'pvp',
  bossId: GAME_CONFIG.boss[loadSaved('boss', 'soulRipper')] ? loadSaved('boss', 'soulRipper') : 'soulRipper',
  difficulty: GAME_CONFIG.bots.difficulties[loadSaved('difficulty', GAME_CONFIG.modes.pvbot.defaultDifficulty)]
    ? loadSaved('difficulty', GAME_CONFIG.modes.pvbot.defaultDifficulty)
    : GAME_CONFIG.modes.pvbot.defaultDifficulty,
  entranceTimer: 0,
  koTimer: 0,
  slowMo: 0,
  winner: null,
  // Boss fight state.
  bossPhase: 1,
  bossRoar: 0,
  bossFrenzyBubble: false,
  witchStorm: null,
  // The Reaper's domain floor and the hands that grab out of it.
  bossDomainStain: null,
  domainCenter: null,
  domainHands: [],
  handTimer: 0,
};

// Corpses waiting for the next round.
const pendingCorpses = [];

// Debug (F1: hitboxes) and training mode (F2: dummy + DPS meter).
let debugHitboxes = false;
let trainingMode = false;
let trainingDummyDir = 1;
let trainingDummyTimer = 0;
const trainingHits = []; // { at, amount, type }

const hud = createHud(camera, {
  onRematch: () => restartMatch(),
  onChangeWeapons: () => openWeaponSelect(),
  onCustomize: () => openCustomize(),
  onMaps: () => openMapSelect('quick'),
  onModes: () => openModeSelect(),
  onPause: () => togglePause(),
  onSettings: () => settingsMenu.open(),
  onTitle: () => {
    // The results screen's return button.
    hud.hideResults();
    match.state = 'title';
    titleScreen.open();
    if (music.playMenu) music.playMenu('main');
  },
});

// Combos (Milestone 11): 1H weapon-pair bonuses with a per-combo cooldown and
// a ready glow above the fighter.
const combos = createComboSystem({
  popup: (text, position) => hud.spawnPopup(text, position),
});

// The health bar color is part of each fighter's customization.
function applyIdentityColors() {
  players.forEach((player, index) => hud.setHealthColor(index, player.getLook().healthColor));
}

// Loose weapons on the floor go back to their owners when a round ends.
function returnLooseWeapons() {
  for (const pickup of pickups.list) {
    const data = pickup.data;
    if (!data || !data.owner || !data.restore) continue;
    for (const hand of data.hands || [data.hand]) data.owner.clearBuff(`disarm:` + hand);
  }
}

// Wipe the arena back to a clean slate when setting up a new match.
function resetArena() {  hud.hideResults();
  match.round = 1;
  match.wins = [0, 0];
  returnLooseWeapons();
  projectiles.clear();
  pickups.clear();
  // Ground zones too: fire patches, puddles and still-striking lightning.
  zones.clear();
  corpses.clear();
  crackGroup.clear();
  pendingCorpses.length = 0;
}

// Freeze the match, reset it, and reopen the weapon picker.
// (The WEAPONS button doubles as a restart.)
function openWeaponSelect() {
  resetArena();
  match.state = 'select';
  openWeaponPicker();
}

// Open the weapon picker; a boss fight only lets P1 pick.
function openWeaponPicker() {
  weaponSelect.open(match.mode === 'boss');
}

// Open the customization screen (from the title, the results, or weapon select).
function openCustomize() {
  resetArena();
  showCustomize();
}

// Show the customize screen without touching the arena (used when returning
// from the map menu). In bot mode the second panel styles the bot; a boss
// fight only customizes P1.
function showCustomize() {
  match.state = 'customize';
  if (music.playMenu) music.playMenu('customize');
  const labels = match.mode === 'pvbot' ? ['PLAYER 1', 'BOT'] : ['PLAYER 1', 'PLAYER 2'];
  customize.open(labels, match.mode === 'boss');
}

// Mode switching from the quick actions: wipe the arena, show the mode menu.
function openModeSelect() {
  resetArena();
  match.state = 'mode';
  modeSelect.open();
}

const weaponSelect = createWeaponSelect(document.body, {
  onStart: (picked) => {
    picked.forEach((loadout, index) => {
      // A boss fight only picks P1's weapons; the boss keeps its Scythe.
      if (match.mode === 'boss' && index === 1) return;
      // Remember who chose the RANDOM option: they get a new set every round.
      randomLoadouts[index] = Boolean(loadout.random);
      loadouts[index] = normalizeLoadout(loadout);
      players[index].setLoadout(loadouts[index]);
      // A 2H weapon answers to both hands; only hands with a double-tap move wait.
      const twoHand = twoHandedHand(loadouts[index]);
      for (const hand of ['left', 'right']) {
        const weaponId = loadouts[index][twoHand || hand];
        input.configureHand(index, hand, { hasDoubleTap: Boolean(WEAPONS[weaponId] && WEAPONS[weaponId].onDoubleTap) });
      }
    });
    // 2H weapons hide the extra touch attack button.
    touchControls?.setLoadouts(loadouts);
    // The keypress that dismissed the picker must not become an attack.
    input.resetGestures();
    match.round = 1;
    match.wins = [0, 0];
    hud.hideResults();
    // Next: choose the battlefield (boss mode has a fixed arena).
    startMatch();
  },
  onBack: () => openCustomize(),
});

// After the weapons are chosen: the map menu, or straight into the boss arena.
function startMatch() {
  if (match.mode === 'boss') {
    // Each boss fights in its own arena, always - never a random map.
    randomMap = false;
    applyMap(resolveBossArena(match.bossId));
    resetRound();
  } else {
    openMapSelect('select');
  }
}

// Where the map menu returns: 'select' (weapon flow), 'quick' (the MAPS quick
// button: back to the round) or 'customize'.
let mapReturnTo = 'select';
let mapReturnState = 'select';

function openMapSelect(returnTo = 'select') {
  mapReturnTo = returnTo;
  mapReturnState = match.state;
  // The results overlay would cover the map menu.
  if (match.state === 'results') hud.hideResults();
  match.state = 'map';
  mapSelect.open();
}

const mapSelect = createMapSelect(document.body, {
  onStart: (mapId) => {
    saveSaved('map', mapId);
    // The battlefield resets when the map changes.
    resetArena();
    randomMap = mapId === 'random';
    applyMap(resolveMap(mapId));
    if (mapReturnTo === 'customize') {
      showCustomize();
    } else {
      resetRound();
    }
  },
  onBack: () => {
    if (mapReturnTo === 'customize') {
      showCustomize();
    } else if (mapReturnTo === 'quick') {
      // Nothing was reset while browsing: resume exactly where we left off.
      match.state = mapReturnState;
      // Coming back from a results screen: put the overlay back.
      if (mapReturnState === 'results') hud.showResults(match.winner);
    } else {
      match.state = 'select';
      openWeaponPicker();
    }
  },
});

// ---- Menus (Milestone 13): title -> customize -> weapon select -> fight ----
// Match settings: how many rounds to win and the round timer.
const matchOptions = createMatchOptions(document.body, {
  initial: {
    rounds: Number(loadSaved('matchRounds', GAME_CONFIG.global.roundsToWin)),
    time: Number(loadSaved('matchTime', GAME_CONFIG.global.roundTime)),
  },
  onStart: ({ rounds, time }) => {
    // 0 means endless rounds / no clock.
    match.roundsToWin = rounds === 0 ? Infinity : rounds;
    match.roundTime = time;
    saveSaved('matchRounds', rounds);
    saveSaved('matchTime', time);
    openCustomize();
  },
  onBack: () => {
    match.state = 'mode';
    modeSelect.open();
  },
});

// After the mode (and boss/difficulty) pick: rounds and timer.
function openMatchOptions() {
  match.state = 'options';
  matchOptions.open();
}

const preview = createPreviewScene();
preview.resize(window.innerWidth / window.innerHeight);

const customize = createCustomizeScreen(document.body, {
  preview,
  onDone: (looks) => {
    // Apply the chosen outfits to the fighters (cosmetic only).
    looks.forEach((look, index) => players[index].setLook(resolveLook(look)));
    applyIdentityColors();
    match.state = 'select';
    openWeaponPicker();
  },
  onBack: () => {
    match.state = 'mode';
    modeSelect.open();
  },
});

const titleScreen = createTitleScreen(document.body, {
  onFight: () => {
    titleScreen.close();
    match.state = 'mode';
    modeSelect.open();
    if (music.playMenu) music.playMenu('select');
  },
  onSettings: () => settingsMenu.open(),
});

// ---- Mode and difficulty (chosen before customizing) ------
const modeSelect = createModeSelect(document.body, {
  onChoose: (modeId) => {
    match.mode = modeId;
    saveSaved('mode', modeId);
    // Start that mode's music right away: it carries through the menus into
    // the fight without restarting.
    music.playFor(modeId === 'boss'
      ? { mode: 'boss', boss: match.bossId === 'witch' ? 'witch' : match.bossId === 'bob' ? 'bob' : 'reaper' }
      : modeId === 'pvbot'
        ? { mode: 'bot', difficulty: match.difficulty }
        : { mode: 'pvp' });
    if (modeId === 'boss') {
      match.state = 'boss';
      bossSelect.open();
    } else if (GAME_CONFIG.modes[modeId].difficultySelect) {
      match.state = 'difficulty';
      difficultySelect.open();
    } else {
      openMatchOptions();
    }
  },
  onBack: () => {
    match.state = 'title';
    titleScreen.open();
  },
});

const difficultySelect = createDifficultySelect(document.body, {
  onChoose: (difficulty) => {
    match.difficulty = difficulty;
    saveSaved('difficulty', difficulty);
    // The bot difficulty picks the fight music.
    music.playFor({ mode: 'bot', difficulty });
    openMatchOptions();
  },
  onBack: () => {
    match.state = 'mode';
    modeSelect.open();
  },
});

// Boss Fight: pick which boss to face.
const bossSelect = createBossSelect(document.body, {
  onChoose: (bossId) => {
    match.bossId = bossId;
    saveSaved('boss', bossId);
    // The boss theme starts here and carries into the fight.
    music.playFor({ mode: 'boss', boss: bossId === 'witch' ? 'witch' : bossId === 'bob' ? 'bob' : 'reaper' });
    // A boss fight is a single round: no rounds/timer settings.
    openCustomize();
  },
  onBack: () => {
    match.state = 'mode';
    modeSelect.open();
  },
});

// Leave the pause menu, then run the next screen's action.
const leavePause = (next) => {
  pauseMenu.close();
  match.paused = false;
  pauseButton.classList.remove('is-paused');
  // The RESUME button must start the music again too (Esc does this in
  // togglePause, but the buttons go through here).
  music.resume();
  next();
};

const pauseMenu = createPauseMenu(document.body, {
  onResume: () => leavePause(() => {}),
  onRestart: () => leavePause(() => resetRound()),
  // The old side buttons now live in the pause menu.
  onWeapons: () => leavePause(() => openWeaponSelect()),
  onCustomize: () => leavePause(() => openCustomize()),
  onMaps: () => leavePause(() => openMapSelect('quick')),
  onModes: () => leavePause(() => openModeSelect()),
  onFullscreen: () => toggleFullscreen(),
  onSettings: () => settingsMenu.open(),
  onQuit: () => leavePause(() => {
    music.stop();
    hud.hideResults();
    match.state = 'title';
    titleScreen.open();
    if (music.playMenu) music.playMenu('main');
  }),
});

// Fullscreen for phones and desktops (the button lives in the pause menu).
function toggleFullscreen() {
  if (document.fullscreenElement) {
    document.exitFullscreen().catch(() => {});
  } else if (document.documentElement.requestFullscreen) {
    // navigationUI 'hide' suppresses as much of the browser's fullscreen
    // hint as it allows.
    document.documentElement.requestFullscreen({ navigationUI: 'hide' }).catch(() => {});
  }
}

// Quality: low / medium / high (pixel ratio and shadows).
// Quality always starts at low (it can be raised in Settings).
let quality = ['low', 'medium', 'high'].includes(loadSaved('quality', 'low')) ? loadSaved('quality', 'low') : 'low';
function setQuality(level) {
  quality = ['low', 'medium', 'high'].includes(level) ? level : 'high';
  saveSaved('quality', quality);
  const ratios = {
    low: 1,
    medium: Math.min(window.devicePixelRatio || 1, 1.5),
    high: Math.min(window.devicePixelRatio || 1, 2),
  };
  renderer.setPixelRatio(ratios[quality]);
  renderer.setSize(window.innerWidth, window.innerHeight);
  renderer.shadowMap.enabled = quality !== 'low';
  scene.traverse((node) => {
    if (node.isMesh && node.material) node.material.needsUpdate = true;
  });
  // Fighters show individual status particles only on high.
  for (const player of players) {
    if (player.setQualityLevel) player.setQualityLevel(quality);
  }
}

// Settings (flashing lights + quality) reachable from the title, pause and
// results menus.
// Music + sound toggles: all, music off, sound off, or both.
// music.js is a classic script loaded before the game: it sets window.GameMusic.
// (A no-op fallback keeps the game running if it is ever missing.)
const music = window.GameMusic || {
  playFor() {}, play() {}, playMenu() {}, setHealth() {}, stop() {}, pause() {}, resume() {}, setVolume() {},
};
let musicVolume = Number(loadSaved('musicVolume', 60));
let soundVolume = Number(loadSaved('soundVolume', 70));
if (!Number.isFinite(musicVolume)) musicVolume = 60;
if (!Number.isFinite(soundVolume)) soundVolume = 70;
function applyAudioSettings() {
  saveSaved('musicVolume', musicVolume);
  saveSaved('soundVolume', soundVolume);
  music.setVolume(musicVolume / 100);
  audio.setVolume(soundVolume / 100);
}

// Corpse limit (0 = none): corpses and permanent blood share it.
let corpseLimit = Number(loadSaved('corpseLimit', '3'));
if (!(corpseLimit >= 0)) corpseLimit = 3;
corpses.setLimit(corpseLimit);
function setCorpseLimit(value) {
  corpseLimit = value;
  // Infinity can't be JSON-encoded, so store it as text.
  saveSaved('corpseLimit', String(value));
  corpses.setLimit(value);
}

const settingsMenu = createSettingsMenu(document.body, {
  getFlashing: () => flashingEnabled,
  onToggleFlash: (value) => setFlashing(value),
  getQuality: () => quality,
  onQuality: (level) => setQuality(level),
  getMusicVolume: () => musicVolume,
  onMusicVolume: (value) => { musicVolume = value; applyAudioSettings(); },
  getSoundVolume: () => soundVolume,
  onSoundVolume: (value) => { soundVolume = value; applyAudioSettings(); },
  getCorpseLimit: () => corpseLimit,
  onCorpseLimit: (value) => setCorpseLimit(value),
});

// On-screen pause button (left side). It freezes the fight and players, the
// same as pressing Esc.
const pauseButton = document.createElement('button');
pauseButton.id = 'pause-button';
pauseButton.type = 'button';
pauseButton.textContent = '\u275A\u275A';
pauseButton.title = 'Pause (Esc)';
pauseButton.addEventListener('click', () => togglePause());
document.body.appendChild(pauseButton);

// Fullscreen symbol in the corner of every menu (hidden during the fight).
const fullscreenButton = document.createElement('button');
fullscreenButton.id = 'fullscreen-button';
fullscreenButton.type = 'button';
fullscreenButton.textContent = '\u26F6';
fullscreenButton.title = 'Fullscreen';
fullscreenButton.addEventListener('click', () => toggleFullscreen());
document.body.appendChild(fullscreenButton);

function togglePause() {
  const live = match.state === 'entrance' || match.state === 'fight' || match.state === 'ko';
  if (!live) return;
  match.paused = !match.paused;
  if (match.paused) { pauseMenu.open(); music.pause(); }
  else { pauseMenu.close(); music.resume(); }
  pauseButton.classList.toggle('is-paused', match.paused);
}

function resetRound(bannerText) {
  // The fighters can see the hazards (Battle Fury auto-dodges them).
  players[0].setHazardProvider(() => hazards.getDangerZones());
  players[1].setHazardProvider(() => hazards.getDangerZones());
  // Permanent blood counts toward the corpse limit.
  players[0].setDebrisSink((remove) => corpses.addExtra(remove));
  players[1].setDebrisSink((remove) => corpses.addExtra(remove));
  // A randomized map is re-picked every round (boss arenas are fixed).
  if (randomMap && match.mode !== 'boss') applyMap(resolveMap('random'));
  // A fighter who picked the RANDOM option gets new weapons every round.
  loadouts.forEach((loadout, index) => {
    if (!randomLoadouts[index]) return;
    if (match.mode === 'boss' && index === 1) return;
    loadouts[index] = normalizeLoadout(rollLoadout());
  });

  const bossMode = match.mode === 'boss';
  const boss = GAME_CONFIG.boss[match.bossId] || GAME_CONFIG.boss.soulRipper;
  for (const [index, player] of players.entries()) {
    // The boss has more health than a player (config).
    player.setMaxHealth(bossMode && index === 1 ? boss.maxHealth : GAME_CONFIG.global.maxHealth);
    player.reset(currentMap.spawn[index === 0 ? 'p1' : 'p2']);
    // Reload every hand and clear thrown weapons still lying around.
    player.setLoadout(loadouts[index]);
    // The loadout may have been re-rolled this round: reconfigure gestures.
    const twoHand = twoHandedHand(loadouts[index]);
    for (const hand of ['left', 'right']) {
      const weaponId = loadouts[index][twoHand || hand];
      input.configureHand(index, hand, { hasDoubleTap: Boolean(WEAPONS[weaponId] && WEAPONS[weaponId].onDoubleTap) });
    }
  }
  // One attack button for 2H, two for 1H (the loadout can change every round).
  touchControls?.setLoadouts(loadouts);

  // Player vs Bot / Boss: the AI takes over P2 for this round.
  if (bossMode) {
    // The Soul Ripper: fixed look, bigger body, the Scythe, boss AI.
    players[1].setLook(resolveLook(boss.look));
    players[1].root.scale.setScalar(boss.scale);
    players[1].setDamageResistance(boss.damageResistance || 0);
    // Boss resistances: shorter control, less knockback, immune to sleep/disarm.
    players[1].applyResistances(boss.resistances);
    players[1].setStatusResistance(boss.statusResistance || {});
    // Slide tuning: the boss's puddle is purple and cools down in 4 s; the
    // player's slides in 3.5 s.
    const puddle = GAME_CONFIG.weapons.scythe.puddle;
    // The slide keeps its normal cooldown; only the puddle is longer.
    players[0].setDodgeCooldownTime(GAME_CONFIG.global.dodge.cooldown);
    players[1].setDodgeCooldownTime(GAME_CONFIG.global.dodge.cooldown);
    players[1].setPuddleColor(puddle.bossColor);
    loadouts[1] = boss.loadout || { left: null, right: 'scythe' };
    players[1].setLoadout(loadouts[1]);
    bot = createBot({
      input,
      controls: GAME_CONFIG.controls.p2,
      difficulty: boss.ai,
      bounds: arena.bounds,
      getLoadout: () => loadouts[1],
      getPickups: retrievableWeapons,
      getDangerZones: () => hazards.getDangerZones(),
        getObstacles: () => arena.obstacles,
        getConveyors: () => hazards.getConveyors(),
    });
    match.bossPhase = 1;
    match.bossDeathHandled = false;
    // Nothing from the last boss survives: no cutscene, spirit, domain or
    // leftover speed/range modifiers.
    if (match.cutscene && match.cutscene.fx) {
      const leftoverFx = match.cutscene.fx;
      if (leftoverFx.chains) for (const chain of leftoverFx.chains) scene.remove(chain);
      if (leftoverFx.domain) scene.remove(leftoverFx.domain);
      if (leftoverFx.souls) for (const soul of leftoverFx.souls) scene.remove(soul);
    }
    match.cutscene = null;
    if (match.bossSpirit) {
      scene.remove(match.bossSpirit.mesh);
      match.bossSpirit = null;
    }
    match.domainCenter = null;
    match.handQueue = [];
    match.handTimer = 0;
    players[1].setAttackSpeedMultiplier(1);
    players[1].rangeMultiplier = 1;
    // The Reaper's domain floor and its hands don't survive a round.
    if (match.domainAnim) {
      scene.remove(match.domainAnim.ring);
      match.domainAnim = null;
    }
    if (match.domainAnim) {
      scene.remove(match.domainAnim.ring);
      match.domainAnim = null;
    }
    if (match.bossDomainStain) {
      scene.remove(match.bossDomainStain);
      match.bossDomainStain.material.dispose();
      match.bossDomainStain = null;
    }
    if (match.domainHands) {
      for (const domainHand of match.domainHands) {
        scene.remove(domainHand.hand);
        scene.remove(domainHand.warn);
      }
      match.domainHands.length = 0;
    }
    match.handTimer = 0;
    // The hidden KO'd body comes back for the next round.
    players[0].root.visible = true;
    players[1].root.visible = true;
    // The Frenzy one-shots reset every round.
    match.bossFrenzyBubble = false;
    match.witchStorm = null;
    match.bossRoar = 0;
    // The boss bar is purple whatever the fighters' customization is.
    applyIdentityColors();
    hud.setHealthColor(1, boss.hud.healthBarColor || '#8a3aff');
    hud.setPlayerLabel(0, players[0].getLook().name || 'PLAYER 1', '');
    hud.setPlayerLabel(1, boss.name, 'BOSS');
  } else {
    players[1].root.scale.setScalar(1);
    players[1].setDamageResistance(0);
    players[1].applyResistances({});
    players[1].setStatusResistance({});
    // Normal slides for everyone outside a boss fight.
    players[0].setDodgeCooldownTime(GAME_CONFIG.global.dodge.cooldown);
    players[1].setDodgeCooldownTime(GAME_CONFIG.global.dodge.cooldown);
    players[1].setPuddleColor(null);
    // Restore both fighters' own looks (the boss look is boss-only).
    const savedLooks = loadLooks();
    players.forEach((player, index) => player.setLook(resolveLook(savedLooks[index])));
    applyIdentityColors();
    bot = match.mode === 'pvbot'
      ? createBot({
          input,
          controls: GAME_CONFIG.controls.p2,
          difficulty: match.difficulty,
          bounds: arena.bounds,
          getLoadout: () => loadouts[1],
          getPickups: retrievableWeapons,
          getDangerZones: () => hazards.getDangerZones(),
        getObstacles: () => arena.obstacles,
        getConveyors: () => hazards.getConveyors(),
        })
      : null;
    hud.setPlayerLabel(0, players[0].getLook().name || 'PLAYER 1', '');
    // A custom name wins over the bot's default name.
    const p2Name = players[1].getLook().name || (bot ? GAME_CONFIG.bots.names[match.difficulty] : 'PLAYER 2');
    hud.setPlayerLabel(1, p2Name, bot ? 'BOT' : '');
  }
  returnLooseWeapons();
  projectiles.clear();
  pickups.clear();
  // Ground zones too: fire patches, puddles and still-striking lightning.
  zones.clear();
  crackGroup.clear(); // cracks only last for their round
  for (const coil of tangleCoils) coil.target.root.remove(coil.mesh);
  tangleCoils.length = 0;
  for (const wrap of wraps) wrap.target.root.remove(wrap.mesh);
  wraps.length = 0;
  timers.length = 0;
  combos.reset();
  resetWeaponState(); // loaded cannon shots and bow draws don't survive a round
  hazards.reset(); // map timers, broken pillars and hit sets start fresh

  // Corpses from earlier rounds stay in the arena while the next one starts.
  for (const corpse of pendingCorpses) {
    corpses.spawn(corpse.x, corpse.z, corpse.look, corpse.outline);
  }
  pendingCorpses.length = 0;

  match.timeLeft = match.roundTime > 0 ? match.roundTime : Infinity;
  match.state = 'entrance';
  // The boss intro is longer than a normal round entrance.
  match.entranceTimer = bossMode ? boss.hud.introTime : 1.35;
  match.koTimer = 0;
  match.slowMo = 0;
  match.winner = null;

  // Both fighters march in through the gates on the east and west walls.
  const gateX = arena.bounds.halfWidth - 0.35;
  const entranceTime = bossMode ? boss.hud.introTime : 1.35;
  players[0].beginEntrance(new THREE.Vector3(-gateX, 0, 0), entranceTime);
  players[1].beginEntrance(new THREE.Vector3(gateX, 0, 0), entranceTime);
  arena.cheer(1);
  audio.crowd(); // the crowd roars as the fighters enter
  arena.gates.open(); // the gates stand open for the entrance

  hud.setRound(match.round);
  hud.setRoundWins(0, match.wins[0]);
  hud.setRoundWins(1, match.wins[1]);
  // An infinite timer shows no clock at all.
  hud.setMatchLimits({
    roundsInfinite: !Number.isFinite(match.roundsToWin),
    timeInfinite: !(match.roundTime > 0),
  });
  hud.showBanner(bannerText || (bossMode ? boss.name : `ROUND ${match.round}`));

  // Fight music (theme by mode and boss).
  music.playFor({
    mode: match.mode === 'boss' ? 'boss' : match.mode === 'pvbot' ? 'bot' : 'pvp',
    boss: match.bossId === 'witch' ? 'witch' : match.bossId === 'bob' ? 'bob' : 'reaper',
    difficulty: match.difficulty,
  });
}

function restartMatch() {
  match.round = 1;
  match.wins = [0, 0];
  corpses.clear();
  pendingCorpses.length = 0;
  hud.hideResults();
  resetRound();
}

// A player hit 0 health (or the clock ran out): celebrate the KO beat first.
function endRound(winnerIndex) {
  match.state = 'ko';
  match.winner = winnerIndex;
  match.koTimer = 1.5;
  match.slowMo = 0.5; // spec: 0.5 s slow-motion on KO
  arena.cheer(1);
  audio.crowd();
  if (match.mode === 'boss') {
    // Defeat when the boss wins; victory comes with the spoils (Bob's spirit
    // plays it when it reaches you).
    if (winnerIndex === 1) audio.defeat();
    else if (match.bossId !== 'bob') audio.victory();
  } else {
    audio.victory();
  }
  hud.showBanner('K.O.', 1.2);
}

// The boss's death: its abilities stop at once, its corpse (with blood) lies
// where it fell, and its weapon is left on the floor to be claimed with G.
// Bob instead drops his combat spirit, which flies into you and is possessed.
function handleBossDeath(bossPlayer) {
  // Exactly once per round: a second call would spawn a second corpse.
  if (match.bossDeathHandled) return;
  match.bossDeathHandled = true;
  const boss = GAME_CONFIG.boss[match.bossId] || GAME_CONFIG.boss.soulRipper;
  const pos = bossPlayer.root.position;

  // Abilities stop immediately.
  for (const name of ['soulAura', 'soulBarrier', 'stormActive', 'fistFury', 'furyCharging', 'hardIce', 'invincible']) {
    bossPlayer.clearBuff(name);
  }
  match.witchStorm = null;
  match.bossFrenzyBubble = true;

  // The corpse on the floor, with its blood (the corpse system draws the puddle).
  const sameSkin = players[0].getLook().skin === bossPlayer.getLook().skin;
  // The corpse matches the boss's size.
  corpses.spawn(pos.x, pos.z, bossPlayer.getLook(), sameSkin ? GAME_CONFIG.customization.playerMarker.p2 : null, bossPlayer.root.scale.x || 1);
  // The KO'd model would lie next to the corpse: hide it (that caused two bodies).
  bossPlayer.root.visible = false;

  // The spoils.
  const rewardWeapons = [boss.loadout && boss.loadout.left, boss.loadout && boss.loadout.right].filter(Boolean);
  if (match.bossId === 'bob') {
    // His combat spirit: it flies to you, its outline blending into yours.
    const spirit = new THREE.Mesh(
      new THREE.OctahedronGeometry(0.25, 0),
      new THREE.MeshBasicMaterial({ color: new THREE.Color(bossPlayer.getLook().weaponColor), toneMapped: false })
    );
    spirit.position.set(pos.x, 1.2, pos.z);
    scene.add(spirit);
    match.bossSpirit = {
      waiting: true, // it hovers until possessed with G
      mesh: spirit,
      from: new THREE.Color(bossPlayer.getLook().weaponColor),
      to: new THREE.Color(players[0].getLook().weaponColor),
      t: 0,
      weapon: rewardWeapons[0] || 'fistsAndKicks',
    };
  } else {
    for (const id of rewardWeapons) {
      pickups.spawn(pos.x, pos.z, {
        hand: 'right', hands: ['left', 'right'], weaponId: id,
        owner: players[0], restore: false, requireKey: true, unlock: id,
      }, bossPlayer.getColor());
    }
  }
}

// After the KO beat: award the round, then continue or end the match.
function finishRound() {
  // The boss fight is one fight, not best of three. Beating it unlocks the
  // Scythe for the player.
  if (match.mode === 'boss') {
    if (match.winner === 0) {
      // Beating a boss unlocks its weapon(s) for the player.
      const beaten = GAME_CONFIG.boss[match.bossId] || GAME_CONFIG.boss.soulRipper;
      const rewardWeapons = [beaten.loadout && beaten.loadout.left, beaten.loadout && beaten.loadout.right].filter(Boolean);
      for (const id of rewardWeapons) saveSaved(`${id}Unlocked`, true);
    }
    // Victory with spoils: you first claim the boss's item (or possess Bob's
    // spirit) with G - the victory menu appears after that.
    const hasSpoils = match.winner === 0 && (match.bossSpirit || pickups.list.some((pickup) => pickup.data && pickup.data.requireKey));
    if (hasSpoils) {
      match.state = 'loot';
      hud.showBanner('CLAIM YOUR PRIZE', 1.5);
      return;
    }
    // Victory music if the boss fell, defeat music if the player did.
    playVictoryMusic(match.winner === 0);
    match.state = 'results';
    const bossHud = (GAME_CONFIG.boss[match.bossId] || GAME_CONFIG.boss.soulRipper).hud || {};
    hud.showResults(match.winner, match.winner === 0 ? bossHud.victoryText : bossHud.defeatText);
    return;
  }

  match.wins[match.winner] += 1;
  hud.setRoundWins(0, match.wins[0]);
  hud.setRoundWins(1, match.wins[1]);

  if (match.wins[match.winner] >= match.roundsToWin) {
    playVictoryMusic();
    match.state = 'results';
    hud.showResults(match.winner);
  } else {
    match.round += 1;
    resetRound();
  }
}

// Smoothly hand the fight music over to the victory or defeat theme.
function playVictoryMusic(victory = true) {
  music.stop();
  setTimeout(() => {
    if (!music.playMenu) return;
    // Victory settles into the calm arena theme; defeat into the tense one.
    music.playMenu(victory ? 'main' : 'select');
  }, 900);
}

// Show the boss victory menu (after the spoils are claimed).
function showBossResults() {
  playVictoryMusic();
  const bossHud = (GAME_CONFIG.boss[match.bossId] || GAME_CONFIG.boss.soulRipper).hud || {};
  match.state = 'results';
  hud.showResults(0, bossHud.victoryText || 'VICTORY');
}

// ------------------------------------------------------------
// Input -> weapons
// ------------------------------------------------------------
function processInput() {
  const events = input.consumeEvents();
  if (events.length) audio.unlock(); // browsers need a user gesture first

  // In the loot phase after a boss KO you can still move and claim the prize.
  if (match.state !== 'fight' && match.state !== 'loot') return;
  for (const event of events) {
    // Claiming a boss drop with the attack key (G) instead of walking over it.
    if (event.player === 0 && (event.type === 'tap' || event.type === 'press')) {
      const claimant = players[0];
      // Bob's combat spirit is possessed with G too.
      if (match.bossSpirit && match.bossSpirit.waiting
        && Math.hypot(match.bossSpirit.mesh.position.x - claimant.root.position.x, match.bossSpirit.mesh.position.z - claimant.root.position.z) <= GAME_CONFIG.global.pickupRadius) {
        match.bossSpirit.waiting = false; // it flies into you now
        audio.ability();
        continue;
      }
      const reward = pickups.list.find((pickup) => pickup.data && pickup.data.requireKey
        && Math.hypot(pickup.x - claimant.root.position.x, pickup.z - claimant.root.position.z) <= GAME_CONFIG.global.pickupRadius);
      if (reward) {
        if (reward.data.unlock) saveSaved(`${reward.data.unlock}Unlocked`, true);
        const rewardName = GAME_CONFIG.weapons[reward.data.weaponId] ? GAME_CONFIG.weapons[reward.data.weaponId].name : 'weapon';
        claimant.setNotice(`Picked up ${rewardName}`);
        audio.ability();
        pickups.removeWhere((item) => item === reward);
        // The victory menu follows the claim.
        if (match.state === 'loot') showBossResults();
        continue;
      }
    }
    if (event.type === 'dodge') {
      const dodger = players[event.player];
      if (dodger.startDodge(players[1 - event.player], event.axis)) {
        bursts.spawn(dodger.root.position.x, dodger.root.position.z, dodger.getColor());
        audio.slide();
      }
      continue;
    }

    const player = players[event.player];
    const loadout = loadouts[event.player];
    // A 2H weapon answers to gestures from either hand.
    const hand = twoHandedHand(loadout) || event.hand;
    // A blocking shield pins the other hand.
    const other = hand === 'left' ? 'right' : 'left';
    if ((player.getBuff(`block:${other}`) || 0) > 0) continue;
    const weaponId = loadout[hand];
    handleGesture(
      {
        player,
        opponent: players[1 - event.player],
        hand,
        weaponId,
        stats: weaponId ? GAME_CONFIG.weapons[weaponId] : null,
        loadout,
        bounds: arena.bounds,
        zones,
        projectiles,
        pickups,
        audio,
        combos,
        burst: (x, z, color) => bursts.spawn(x, z, color),
        crack: spawnCrack,
        tangleVisual: spawnTangle,
        wrapVisual: spawnWrap,
        schedule,
        onDamage: (info) => hud.spawnDamageNumber(info.position, info.amount, null, info.type || 'regular'),
      },
      event.type
    );
  }
}

// Damage numbers are the first consumer of hit events. Each direct hit also
// bumps the attacker's consecutive-hit counter.
function onDamage(attacker, { target, amount, position, type = 'regular' }) {
  // The regular combo counter lives on the player (it also drives the fists).
  const comboCount = attacker.registerComboHit ? attacker.registerComboHit() : 0;
  arena.cheer(0.5);
  audio.hit();
  if (target) {
    // Each effect has its own sound (shock crackles, frost shimmers...).
    const SOUND_STATUSES = ['bleed', 'poison', 'burn', 'frost', 'freezing', 'frozen', 'shock', 'frostbite', 'soulDrain'];
    const status = target.getStatusList().find((entry) => SOUND_STATUSES.includes(entry.type));
    if (status) audio.status(status.type);
    else if (SOUND_STATUSES.includes(type)) audio.status(type);
  }
  if (amount > 0) hud.spawnDamageNumber(position, amount, null, type, comboCount);
  // Training mode keeps a rolling log for the DPS meter.
  if (trainingMode && amount > 0) trainingHits.push({ at: performance.now() / 1000, amount, type });

  // Heavy hits shake the screen and freeze the frame for a beat.
  if (type !== 'block' && amount >= 6) {
    screenShake = Math.min(0.4, screenShake + amount * 0.012);
    match.hitPause = Math.max(match.hitPause || 0, 0.05);
  }
}

// ------------------------------------------------------------
// Resize
// ------------------------------------------------------------
function resize() {
  const width = window.innerWidth;
  const height = window.innerHeight;
  renderer.setSize(width, height);
  camera.aspect = width / height;
  camera.updateProjectionMatrix();
  preview.resize(width / height);
}
window.addEventListener('resize', resize);

// Esc pauses a live round. Menus handle their own Esc while they are open.
window.addEventListener('keydown', (event) => {
  // F4 (boss only): jump The Soul Ripper to its next phase, for testing.
  // F1 shows hitboxes, F2 turns P2 into a training dummy.
  if (event.code === 'F1') {
    debugHitboxes = !debugHitboxes;
    event.preventDefault();
    return;
  }
  if (event.code === 'F2') {
    trainingMode = !trainingMode;
    trainingHits.length = 0;
    hud.showBanner(trainingMode ? 'TRAINING MODE' : 'TRAINING OFF', 1.2);
    event.preventDefault();
    return;
  }
  if (event.code === 'F4' && match.mode === 'boss') {
    const phases = GAME_CONFIG.boss.soulRipper.phases;
    const next = phases.find((phase) => phase.id === match.bossPhase + 1);
    if (next) {
      match.bossPhase = next.id;
      match.bossRoar = GAME_CONFIG.boss.soulRipper.phaseTransition.roarTime;
      players[1].setBuff('invincible', match.bossRoar);
      hud.showBanner(`PHASE ${next.id}: ${next.name}`, 1.5);
    }
    event.preventDefault();
    return;
  }

  if (event.code !== 'Escape') return;
  togglePause();
  event.preventDefault();
});

// The domain ring and the purple floor spread from the stomp to the wall.
function updateDomainAnim(dt) {
  if (!match.domainAnim) return;
  const anim = match.domainAnim;
  if (!anim.waiting) anim.age += dt;
  const t = Math.min(1, anim.age / 0.6);
  const barrier = players[1].getBarrier ? players[1].getBarrier() : null;
  const wallRadius = barrier ? barrier.radius : 8.75;
  anim.ring.scale.setScalar(1 + t * (wallRadius / 1.15 - 1));
  anim.ring.material.opacity = (1 - t) * 0.8;
  anim.stain.scale.setScalar(1 + t * (wallRadius - 1));
  anim.stain.material.opacity = 0.7 - t * 0.25;
  if (t >= 1) {
    scene.remove(anim.ring);
    anim.ring.material.dispose();
    match.domainAnim = null;
  }
}

// ------------------------------------------------------------
// Frame update
// ------------------------------------------------------------
const focus = new THREE.Vector3();
// Screen shake from heavy hits.
let screenShake = 0;
let hudHidden = false;

function update(dt, time) {
  arena.update(dt, time);
  input.update(dt);

  // In bot/boss modes P2 belongs to the AI while the round is live: that
  // slot's keyboard and touch pad are dead.
  const botLive = (match.mode === 'pvbot' || match.mode === 'boss')
    && (match.state === 'entrance' || match.state === 'fight' || match.state === 'ko');
  input.setPlayerKeyboardEnabled(1, !botLive);
  touchControls?.setPlayerEnabled(1, !botLive);
  // Solo modes use the phone layout: joystick left, actions right.
  touchControls?.setSoloMode(match.mode === 'pvbot' || match.mode === 'boss');
  // The fullscreen button belongs to the menus, not to the fight.
  const liveFight = (match.state === 'entrance' || match.state === 'fight' || match.state === 'ko') && !match.paused;
  fullscreenButton.style.display = liveFight ? 'none' : '';

  // The HUD only belongs to a live match: hide it under full-screen menus.
  const menuOpen = match.state === 'title' || match.state === 'customize' || match.state === 'select'
    || match.state === 'map' || match.state === 'mode' || match.state === 'difficulty' || match.state === 'boss'
    || match.state === 'options';
  if (menuOpen !== hudHidden) {
    hudHidden = menuOpen;
    hud.setVisible(!menuOpen);
  }

  // Customize screen: draw the rotating fighter previews instead of the arena.
  if (match.state === 'customize') {
    preview.update(dt);
    renderer.render(preview.scene, preview.camera);
    return;
  }

  // Paused: freeze the fight but keep drawing the last frame.
  if (match.paused) {
    renderer.render(scene, camera);
    return;
  }

  // Frenzy cutscene: time stops, the camera focuses on the boss, and the
  // boss's move lands halfway through.
  if (match.cutscene) {
    const cut = match.cutscene;
    cut.time = Math.max(0, cut.time - dt);
    const elapsed = cut.duration - cut.time;

    // Focus the camera on the boss.
    const bossPlayer = players[1];
    focus.set(bossPlayer.root.position.x, GAME_CONFIG.global.playerHeight, bossPlayer.root.position.z);
    updateCamera(camera, focus, 4, dt);

    // Purple chains: one grabs the opponent, one (if disarmed) reels the
    // scythe back.
    if (cut.fx && cut.fx.chains && cut.bossPos) {
      // The chain comes out of his pulling hand, not his body.
      bossPlayer.root.updateMatrixWorld(true);
      const handPos = bossPlayer.getHandWorldPosition ? bossPlayer.getHandWorldPosition('left') : { x: cut.bossPos.x, z: cut.bossPos.z };
      const bossPos = { x: handPos.x, z: handPos.z };
      // His right hand keeps the Scythe; the left one pulls.
      const rig = bossPlayer.getRig ? bossPlayer.getRig() : null;
      if (rig) {
        rig.shoulders.left.rotation.set(-1.6, 0, -0.2);
        rig.elbows.left.rotation.x = -0.4;
      }
      const targets = [{ x: players[0].root.position.x, z: players[0].root.position.z }];
      if (cut.scytheFrom) {
        const k = Math.min(1, elapsed / (cut.duration / 2));
        const sx = cut.scytheFrom.x + (bossPos.x - cut.scytheFrom.x) * k;
        const sz = cut.scytheFrom.z + (bossPos.z - cut.scytheFrom.z) * k;
        cut.scythePos = { x: sx, z: sz };
        if (cut.scythePickup) {
          cut.scythePickup.x = sx;
          cut.scythePickup.z = sz;
          cut.scythePickup.mesh.position.set(sx, 0.6, sz);
        }
        targets.push({ x: sx, z: sz });
      }
      cut.fx.chains.forEach((chain, c) => {
        const target = targets[c] || targets[0];
        const links = chain.children;
        links.forEach((link, i) => {
          const t = (i + 1) / (links.length + 1);
          link.position.set(
            bossPos.x + (target.x - bossPos.x) * t,
            0.9 + Math.sin(elapsed * 10 + i) * 0.05,
            bossPos.z + (target.z - bossPos.z) * t
          );
          link.rotation.set(Math.PI / 2, Math.atan2(target.x - bossPos.x, target.z - bossPos.z) + (i % 2 ? Math.PI / 2 : 0), 0);
          link.scale.setScalar(1 + Math.sin(elapsed * 20 + i) * 0.12);
        });
      });
    }
    // The domain expansion itself runs in the normal update (match.domainAnim),
    // so it always plays from the stomp - even after the cutscene ends.
    // The expansion runs during the cutscene too (the normal update is skipped).
    updateDomainAnim(dt);
    // The bubble's growth is animated here as well: player updates are paused.
    if (players[1].tickAuraVisual) players[1].tickAuraVisual(dt);

    // Purple souls drift up out of the ground and fade.
    if (cut.fx && cut.fx.souls) {
      for (const soul of cut.fx.souls) {
        soul.userData.rise += dt;
        soul.position.y = 0.05 + soul.userData.rise * 1.2;
        soul.material.opacity = Math.max(0, 0.9 - soul.userData.rise * 0.8);
        soul.rotation.y += dt * 4;
      }
    }
    // Reaper's cutscene stage 1: he breaks free of anything holding him -
    // chains, the whip's tangle or hard ice - without hurting himself.
    if (cut.bossId === 'soulRipper' && !cut.cleansed && elapsed >= 0.2) {
      cut.cleansed = true;
      bossPlayer.clearControl();
      if (bossPlayer.meltHardIce) bossPlayer.meltHardIce();
      bossPlayer.clearBuff('tangleGuard');
      for (const wrap of wraps) {
        if (wrap.target !== bossPlayer) continue;
        wrap.target.root.remove(wrap.mesh);
        wrap.timeLeft = 0;
      }
      for (const coil of tangleCoils) {
        if (coil.target !== bossPlayer) continue;
        coil.target.root.remove(coil.mesh);
        coil.timeLeft = 0;
      }
      // A purple burst as it all flies off him.
      bursts.spawn(bossPlayer.root.position.x, bossPlayer.root.position.z, 0x8a3aff);
    }

    // Reel the opponent toward the boss along the chain (not when held still).
    if (cut.pullFrom && !cut.held && elapsed < cut.duration / 2) {
      const k = Math.min(1, elapsed / (cut.duration / 2));
      const eased = k * k;
      players[0].root.position.x = cut.pullFrom.x + (cut.pullTarget.x - cut.pullFrom.x) * eased;
      players[0].root.position.z = cut.pullFrom.z + (cut.pullTarget.z - cut.pullFrom.z) * eased;
    }

    // The Reaper's stomp (Scythe slam, purple domain, bubble).
    const reaperStomp = () => {
      const bossPos = bossPlayer.root.position;
      spawnCrack(bossPos.x, bossPos.z);

      // The Scythe is stomped onto the ground: the arm slams down.
      const rig = bossPlayer.getRig ? bossPlayer.getRig() : null;
      if (rig) {
        rig.shoulders.right.rotation.set(0.7, 0, 0.15);
        rig.elbows.right.rotation.x = -0.15;
        rig.shoulders.left.rotation.set(0.5, 0, -0.3);
      }
      // A purple domain expands from the stomp, with a dark purple stain
      // spreading under it and purple souls rising from the ground.
      if (cut.fx) {
        const domain = new THREE.Mesh(
          new THREE.RingGeometry(0.8, 1.15, 32),
          new THREE.MeshBasicMaterial({ color: 0x8a3aff, transparent: true, opacity: 0.7, side: THREE.DoubleSide, depthWrite: false, toneMapped: false })
        );
        domain.rotation.x = -Math.PI / 2;
        domain.position.set(bossPos.x, 0.04, bossPos.z);
        domain.userData.age = 0;
        scene.add(domain);
        cut.fx.domain = domain;

        const stain = new THREE.Mesh(
          new THREE.CircleGeometry(1, 32),
          new THREE.MeshBasicMaterial({ color: 0x4a1a70, transparent: true, opacity: 0.7, depthWrite: false })
        );
        stain.rotation.x = -Math.PI / 2;
        stain.position.set(bossPos.x, 0.03, bossPos.z);
        scene.add(stain);
        cut.fx.stain = stain;
        // The floor stays after the cutscene (removed at round reset).
        match.bossDomainStain = stain;
        match.domainCenter = { x: bossPos.x, z: bossPos.z };
        // The expansion runs in the normal update so it always completes.
        match.domainAnim = { age: 0, ring: domain, stain, waiting: true };

        cut.fx.souls = [];
        for (let i = 0; i < 10; i += 1) {
          const soul = new THREE.Mesh(
            new THREE.OctahedronGeometry(0.12, 0),
            new THREE.MeshBasicMaterial({ color: 0x8a3aff, transparent: true, opacity: 0.9, toneMapped: false })
          );
          const angle = Math.random() * Math.PI * 2;
          const radius = Math.random() * 3;
          soul.position.set(bossPos.x + Math.cos(angle) * radius, 0.05, bossPos.z + Math.sin(angle) * radius);
          soul.userData.rise = Math.random() * 0.3;
          scene.add(soul);
          cut.fx.souls.push(soul);
        }
      }

      // 5 damage + a slight push, then the bubble rises around his domain.
      players[0].takeDamage(5, 'direct');
      players[0].applyKnockback(bossPos, GAME_CONFIG.effects.knockback.light);
      // The bubble and the floor grow together at the moment of impact.
      cut.pendingBarrier = true;
    };

    // The Reaper's stomp is animated: the Scythe is raised with BOTH hands,
    // then the BOTTOM of the shaft is driven onto the floor, slow and steady.
    if (cut.stompAt !== undefined && cut.bossId === 'soulRipper') {
      // Spread the motion over the whole remaining cutscene, eased.
      // A quick raise and slam, so the floor starts expanding right at impact.
      const t = Math.max(0, Math.min(1, (elapsed - cut.stompAt) / 0.3));
      const raise = Math.min(1, t / 0.55);
      const slam = Math.max(0, (t - 0.55) / 0.45);
      const easedSlam = slam * slam * (3 - 2 * slam); // smooth in and out
      const rig = bossPlayer.getRig ? bossPlayer.getRig() : null;
      if (rig) {
        // Both hands grip it: overhead, then down hard.
        const shoulderX = -0.4 - raise * 2.0 + easedSlam * 3.4;
        rig.shoulders.right.rotation.set(shoulderX, 0, 0.15);
        rig.elbows.right.rotation.x = -0.5 + easedSlam * 0.4;
        rig.shoulders.left.rotation.set(shoulderX * 0.9, 0, -0.25);
        rig.elbows.left.rotation.x = -0.5 + easedSlam * 0.4;
        // Knees bend with the impact.
        rig.legs.left.rotation.x = -easedSlam * 0.25;
        rig.legs.right.rotation.x = -easedSlam * 0.25;
        rig.knees.left.rotation.x = easedSlam * 0.4;
        rig.knees.right.rotation.x = easedSlam * 0.4;
      }

      // Stand the shaft upright (blade up, butt down) and lower the body
      // until that butt really touches the floor.
      const pivot = bossPlayer.getWeaponPivot ? bossPlayer.getWeaponPivot('right') : null;
      if (pivot && rig) {
        if (cut.pivotRest === undefined) cut.pivotRest = pivot.rotation.x;
        bossPlayer.root.updateMatrixWorld(true);
        const handQuat = new THREE.Quaternion();
        rig.hands.right.getWorldQuaternion(handQuat);
        // Exact solve: with the hand's axes fixed, the shaft direction is
        // -sin(theta) * handUp + cos(theta) * handForward. Pick theta so it
        // points straight up (the butt then points perfectly straight down).
        const handUp = new THREE.Vector3(0, 1, 0).applyQuaternion(handQuat);
        const handForward = new THREE.Vector3(0, 0, 1).applyQuaternion(handQuat);
        const bestAngle = Math.atan2(-handUp.y, handForward.y);
        pivot.rotation.x += (bestAngle - pivot.rotation.x) * easedSlam;
        const handWorld = new THREE.Vector3();
        rig.hands.right.getWorldPosition(handWorld);
        // The butt is ~0.31 m behind the grip.
        const neededDrop = 0.31 - handWorld.y;
        // A deep crouch, never sinking the feet through the floor.
        if (bossPlayer.setBodyOffset) bossPlayer.setBodyOffset(Math.max(-0.4, Math.min(0, neededDrop * easedSlam)));

        // The butt has landed: the domain and the floor expand from exactly
        // that spot, at that moment, and the bubble grows with them.
        if (t >= 0.95 && !cut.impactDone) {
          cut.impactDone = true;
          bossPlayer.root.updateMatrixWorld(true);
          const pivotPos = new THREE.Vector3();
          const pivotQuat = new THREE.Quaternion();
          pivot.getWorldPosition(pivotPos);
          pivot.getWorldQuaternion(pivotQuat);
          const butt = new THREE.Vector3(0, 0, -0.31).applyQuaternion(pivotQuat).add(pivotPos);
          if (cut.fx && cut.fx.domain) cut.fx.domain.position.set(butt.x, 0.04, butt.z);
          if (cut.fx && cut.fx.stain) cut.fx.stain.position.set(butt.x, 0.03, butt.z);
          if (match.domainCenter) { match.domainCenter.x = butt.x; match.domainCenter.z = butt.z; }
          if (match.domainAnim) { match.domainAnim.waiting = false; match.domainAnim.age = 0; }
          if (cut.pendingBarrier) {
            cut.pendingBarrier = false;
            match.bossFrenzyBubble = true;
            players[1].addBonusHealth(3);
            players[1].startSoulAura({ forever: true, grow: 0.6, anchor: butt });
          }
        }
      }
    }

    // The stomp starts early in the cutscene so the impact comes fast.
    if (!cut.done && elapsed >= 0.4) {
      cut.done = true;
      // The Reaper's stomp is animated from here on.
      if (cut.bossId === 'soulRipper') cut.stompAt = elapsed;
      if (cut.bossId === 'bob') {
        // He stomps: 9 damage, launched until a wall, then stunned 2.5 s.
        const bossPos = bossPlayer.root.position;
        spawnCrack(bossPos.x, bossPos.z);
        players[0].takeDamage(9, 'direct');
        players[0].applyKnockback(bossPos, 40, { wallStun: 2.5 });
      } else if (cut.bossId === 'soulRipper') {
        if (cut.held) {
          // Grab the Scythe first: the second chain brings it home. The stomp
          // comes right after. It is taken from wherever it is (floor, wall or
          // buried in someone) so he ends up with exactly one and keeps it.
          if (cut.scythePickup) pickups.removeWhere((item) => item === cut.scythePickup);
          for (let i = projectiles.list.length - 1; i >= 0; i -= 1) {
            const p = projectiles.list[i];
            if (p.type !== 'scythe' || p.owner !== bossPlayer) continue;
            p.mesh.removeFromParent();
            projectiles.list.splice(i, 1);
          }
          for (const side of ['left', 'right']) bossPlayer.clearBuff(`disarm:${side}`);
          // Put the Scythe back in his hands right away (the model hides
          // while disarmed, and the cutscene skips the normal update).
          if (bossPlayer.refreshHands) bossPlayer.refreshHands();
        } else {
          reaperStomp();
        }
      }
    }

    // Fetched Scythe: now he does the stomp.
    if (cut.held && cut.done && !cut.stomped && cut.time <= cut.duration * 0.25) {
      cut.stomped = true;
      reaperStomp();
    }

    if (cut.time === 0) {
      // Safety: if the slam never finished (very short cutscene), the impact
      // still happens at the boss's feet.
      if (!cut.impactDone && cut.pendingBarrier) {
        cut.impactDone = true;
        cut.pendingBarrier = false;
        match.bossFrenzyBubble = true;
        players[1].addBonusHealth(3);
        players[1].startSoulAura({ forever: true, grow: 0.6, anchor: butt });
        if (match.domainAnim) { match.domainAnim.waiting = false; match.domainAnim.age = 0; }
      }
      // Restore the Scythe's grip angle.
      if (cut.pivotRest !== undefined) {
        const pivot = bossPlayer.getWeaponPivot ? bossPlayer.getWeaponPivot('right') : null;
        if (pivot) pivot.rotation.x = cut.pivotRest;
      }
      // Clean up the cutscene visuals.
      if (cut.fx) {
        if (cut.fx.chains) for (const chain of cut.fx.chains) scene.remove(chain);
        if (cut.fx.domain) scene.remove(cut.fx.domain);
        if (cut.fx.souls) for (const soul of cut.fx.souls) scene.remove(soul);
      }
      // Back to the normal stance.
      if (bossPlayer.setBodyOffset) bossPlayer.setBodyOffset(0);
      match.cutscene = null;
    }
    renderer.render(scene, camera);
    return;
  }

  // The training dummy doesn't fight back.
  if (trainingMode && bot) bot.stop();

  // Hit pause: a brief freeze on heavy hits for impact.
  if (match.hitPause > 0) {
    match.hitPause = Math.max(0, match.hitPause - dt);
    renderer.render(scene, camera);
    return;
  }

  // The bot presses its virtual buttons through the same input system.
  if (bot && !trainingMode && match.state === 'fight' && match.bossRoar <= 0) bot.update(dt, players[1], players[0]);
  else if (bot) bot.stop();

  processInput();

  // Slow motion shortens the combat step, not the match timers.
  let step = dt;
  if (match.slowMo > 0) {
    match.slowMo = Math.max(0, match.slowMo - dt);
    step = dt * 0.5;
  }

  if (match.state === 'entrance') {
    match.entranceTimer -= dt;
    if (match.entranceTimer <= 0) {
      match.state = 'fight';
      hud.showBanner('FIGHT!', 1);
      // The fighters are inside: drop the portcullises behind them.
      arena.gates.close();
      audio.gate();
    }
  }

  if (match.state === 'fight' && match.mode !== 'boss' && match.roundTime > 0) {
    match.timeLeft = Math.max(0, match.timeLeft - dt);
  }

  // Boss phases: at 66% / 33% health it roars (invulnerable, no actions).
  if (match.mode === 'boss' && match.state === 'fight') {
    if (match.bossRoar > 0) {
      match.bossRoar = Math.max(0, match.bossRoar - dt);
      if (match.bossRoar === 0) players[1].clearBuff('invincible');
    } else {
      const bossPlayer = players[1];
      const percent = (bossPlayer.health / bossPlayer.maxHealth) * 100;
      const phases = GAME_CONFIG.boss.soulRipper.phases;
      const phase = [...phases].reverse().find((entry) => percent <= entry.fromHealthPercent) || phases[0];
      if (phase.id > match.bossPhase) {
        match.bossPhase = phase.id;
        // The boss music follows the phase.
        if (music.setBossPhase) music.setBossPhase(phase.id);
        match.bossRoar = GAME_CONFIG.boss.soulRipper.phaseTransition.roarTime;
        bossPlayer.setBuff('invincible', match.bossRoar);
        hud.showBanner(`PHASE ${phase.id}: ${phase.name}`, 1.5);

        // Every boss's Frenzy plays its own cutscene: time stops, the camera
        // focuses on the boss, and its move lands halfway through.
        if (phase.id === 3) {
          hud.showBanner('FRENZY!', 1.2);
          audio.cutscene();
          // Each boss flashes in its own color.
          flashScreen(match.bossId === 'witch' ? '#ffe066' : match.bossId === 'bob' ? '#ff8a4d' : '#8a3aff');
          // The Reaper's is a little longer so his stomp reads slowly.
          const cutLength = match.bossId === 'soulRipper' ? 2.0 : 1.4;
          match.cutscene = { time: cutLength, duration: cutLength, bossId: match.bossId, done: false };

          // The Reaper's cutscene: a purple chain reels the opponent into his
          // domain, then the Scythe is stomped down.
          if (match.bossId === 'soulRipper') {
            const cut = match.cutscene;
            cut.cleansed = false; // he breaks free first
            // If he is melted into a puddle, he jumps out before the sequence.
            if (bossPlayer.isPuddle && bossPlayer.isPuddle()) bossPlayer.cancelSlide();
            const bossPos = bossPlayer.root.position;
            const playerPos = players[0].root.position;
            const dx = playerPos.x - bossPos.x;
            const dz = playerPos.z - bossPos.z;
            const length = Math.hypot(dx, dz) || 1;
            cut.bossPos = { x: bossPos.x, z: bossPos.z };
            cut.pullFrom = { x: playerPos.x, z: playerPos.z };
            // He pulls them to 2 m from himself.
            cut.pullTarget = { x: bossPos.x + (dx / length) * 2, z: bossPos.z + (dz / length) * 2 };

            // If his Scythe is not in his hands, one chain holds you still
            // while the other reels the Scythe back.
            const hasScythe = bossPlayer.getHandWeaponId('right') === 'scythe'
              && bossPlayer.getBuff('disarm:right') <= 0;
            cut.held = !hasScythe;
            if (cut.held) {
              const scythePickup = pickups.list.find((pickup) =>
                pickup.data && pickup.data.weaponId === 'scythe' && pickup.data.owner === bossPlayer);
              // It may also be buried in someone (a stuck projectile).
              const stuckScythe = projectiles.list.find((projectile) =>
                projectile.type === 'scythe' && projectile.owner === bossPlayer && projectile.stickTo);
              cut.scythePickup = scythePickup || null;
              cut.stuckScythe = stuckScythe || null;
              cut.scytheFrom = scythePickup
                ? { x: scythePickup.x, z: scythePickup.z }
                : stuckScythe
                  ? { x: stuckScythe.stickTo.root.position.x, z: stuckScythe.stickTo.root.position.z }
                  : { x: bossPos.x + 3, z: bossPos.z };
            }

            const makeChain = () => {
              const chain = new THREE.Group();
              const linkMaterial = new THREE.MeshStandardMaterial({ color: 0x8a3aff, emissive: 0x3a1a5e, metalness: 0.7, roughness: 0.35 });
              for (let i = 0; i < 10; i += 1) {
                chain.add(new THREE.Mesh(new THREE.TorusGeometry(0.07, 0.02, 6, 10), linkMaterial));
              }
              scene.add(chain);
              return chain;
            };
            cut.fx = { chains: [makeChain()], domain: null };
            if (cut.held) cut.fx.chains.push(makeChain());
          }
        }
      }
    }
  }

  // While choosing weapons or sitting in a menu the fighters stand still in
  // the arena behind it.
  const inMenu = match.state === 'select' || match.state === 'title' || match.state === 'map'
    || match.state === 'mode' || match.state === 'difficulty' || match.state === 'boss'
    || match.state === 'options';
  if (!inMenu) {
    const dotPopups = [];
    for (const [index, player] of players.entries()) {
      for (const popup of player.update(step, players[1 - index], arena.bounds)) {
        dotPopups.push({ player, popup });
      }
    }
    // The music follows the fighters' health.
    if (music.setHealth) {
      const p1h = { hp: players[0].health, max: players[0].maxHealth };
      const p2h = { hp: players[1].health, max: players[1].maxHealth };
      if (match.mode === 'boss') music.setHealth({ p1: p1h, boss: p2h });
      else if (match.mode === 'pvbot') music.setHealth({ p1: p1h, bot: p2h });
      else music.setHealth({ p1: p1h, p2: p2h });
    }

    for (const { player, popup } of dotPopups) {
      // Aura numbers pop on the opponent; everything else on its owner.
      const position = popup.target ? popup.target.chestPosition() : player.chestPosition();
      hud.spawnDamageNumber(position, popup.amount, null, popup.type);
    }

    first.resolveCollision(second);
    first.clampToArena(arena.bounds);
    second.clampToArena(arena.bounds);
    for (const player of players) {
      if (!player.isEntering()) player.resolveObstacles(arena.obstacles);
    }

    // Landed swings (one hit per swing is enforced inside the player).
    for (const player of players) {
      for (const swing of player.updateAttacks(step)) {
        resolveSwing(player, players[1 - player.index], swing, (info) => onDamage(player, info), combos);
      }
    }

    // Ground zones tick their effects on anyone standing in them.
    zones.update(step, players);

    // Map hazards: geysers, spikes, mud, wind, conveyors, ice...
    hazards.update(step, players, {
      bounds: arena.bounds,
      zones,
      pickups,
      braziers: currentMap.braziers,
      popup: (position, amount) => hud.spawnDamageNumber(position, amount, null, 'regular'),
    });

    // The boss is a bit faster than a player, faster in later phases.
    if (match.mode === 'boss') {
      const boss = GAME_CONFIG.boss[match.bossId] || GAME_CONFIG.boss.soulRipper;
      const phase = boss.phases.find((entry) => entry.id === match.bossPhase) || boss.phases[0];
      players[1].speedMultiplier *= (boss.moveSpeed / GAME_CONFIG.global.moveSpeed) * (phase.moveSpeedMultiplier || 1);
      // Phase buffs: more damage in phase 2, shorter wind-ups and cooldowns in phase 3.
      players[1].damageMultiplier = (phase.damageMultiplier || 1) * (1 + (boss.damageBonus || 0));
      players[1].windUpMultiplier = phase.windUpMultiplier || 1;
      players[1].cooldownMultiplier = phase.cooldownMultiplier || 1;
      // In Frenzy it drops its guard: no damage resistance.
      players[1].setDamageResistance(phase.id >= 3 ? 0 : (boss.damageResistance || 0));
      // In Frenzy it stops retreating and can't use its hold ability.
      if (bot) bot.setNoRetreat(phase.id >= 3);
      if (bot) bot.setNoHold(phase.id >= 3);

      // The Soul Reaper's Frenzy: it pops its barrier with 3 bonus health.
      if (boss.id === 'soulRipper' && phase.id >= 3 && !match.bossFrenzyBubble) {
        match.bossFrenzyBubble = true;
        players[1].addBonusHealth(3);
        // The bubble lasts for the whole round.
        players[1].startSoulAura({ forever: true });
      }

      // The Witch's Frenzy: after a 1 s charge, a permanent storm of random
      // bolts (none aimed at you) until the round ends.
      if (boss.id === 'witch' && phase.id >= 3) {
        if (!match.witchStorm) match.witchStorm = { charge: 1, timer: 0 };
        if (match.witchStorm.charge > 0) {
          // Charging: she raises her crackling wand.
          players[1].setBuff('stormCharge', 0.1);
          match.witchStorm.charge -= dt;
          if (match.witchStorm.charge <= 0) {
            // The blinding flash as the bolts burst out of her wand.
            if (players[1].castStormBolt) players[1].castStormBolt();
            audio.thunder();
            flashScreen('#ffe066');
          }
        } else {
          match.witchStorm.timer -= dt;
          if (match.witchStorm.timer <= 0) {
            match.witchStorm.timer = 1;
            const storm = GAME_CONFIG.weapons.wand.storm;
            for (let i = 0; i < 10; i += 1) {
              const x = (Math.random() * 2 - 1) * (arena.bounds.halfWidth - 1);
              const z = (Math.random() * 2 - 1) * (arena.bounds.halfDepth - 1);
              zones.spawn('lightning', x, z, storm.areaRadius, storm.warnTime + storm.areaDuration, {
                warnTime: storm.warnTime,
                damage: storm.damage,
                shockDps: storm.shock.damagePerSecond, shockDuration: storm.shock.duration,
                frostDps: storm.frost.damagePerSecond, frostDuration: storm.frost.duration,
              });
            }
          }
        }
      }

      // Bob swings fast enough to combo inside the flinch.
      if (boss.ai && boss.ai.comboSpeed) players[1].setAttackSpeedMultiplier(boss.ai.comboSpeed);

      // Bob: Hunting makes him 25% faster with 10% more reach; Frenzy gives
      // him Battle Fury as a passive.
      if (boss.id === 'bob') {
        players[1].rangeMultiplier = phase.id >= 2 ? 1.1 : 1;
        if (phase.id >= 2) players[1].speedMultiplier *= 1.25;
        if (phase.id >= 3) players[1].setBuff('fistFury', 9999);
      }
    }

    // Combo cooldowns, ready glow and Brick Bake checks.
    combos.update(step, players);

    // Flying weapons hit people, walls or pillars; misses become pickups.
    // The aura bubble acts like a wall for thrown weapons (they bounce).
    const barrierBlockers = players
      .map((player) => (player.getBarrier ? player.getBarrier() : null))
      .filter(Boolean)
      .map((barrier) => ({ ...barrier, ring: true }));
    projectiles.update(step, players, arena.bounds, [...hazards.getBlockers(), ...barrierBlockers]);
    pickups.update(step, players, (player, data) => {
      // Thrown weapons can only be retrieved by the fighter who threw them.
      if (data.owner && data.owner !== player) return false;
      // A severed limb goes back on its owner (with the weapon it held).
      if (data.limb && data.owner && data.owner.clearAmputation) {
        data.owner.clearAmputation(data.limb);
        if (data.limbWeapon) data.owner.clearBuff(`disarm:${data.hand}`);
        return true;
      }
      // A disarmed weapon restores the dropped hands.
      if (data.restore) {
        for (const hand of data.hands || [data.hand]) player.clearBuff(`disarm:${hand}`);
      }
      player.addAmmo(data.hand, 1);
      return true;
    });
    corpses.update(step, players, arena.bounds);
    bursts.update(step);

    // Fire scheduled shots (rapid volleys).
    for (let i = timers.length - 1; i >= 0; i -= 1) {
      timers[i].time -= step;
      if (timers[i].time <= 0) {
        const { fn } = timers[i];
        timers.splice(i, 1);
        fn();
      }
    }

    // Chain-shot wraps spin around their victim until the balls land.
    for (let i = wraps.length - 1; i >= 0; i -= 1) {
      const wrap = wraps[i];
      wrap.timeLeft -= step;
      // Spinning stops when the balls slam home; the chain stays wrapped.
      wrap.spinLeft -= step;
      if (wrap.spinLeft > 0) wrap.mesh.rotation.y += step * 14;
      if (wrap.timeLeft <= 0) {
        wrap.target.root.remove(wrap.mesh);
        // It drops off: ground crack and a last 5 damage.
        spawnCrack(wrap.target.root.position.x, wrap.target.root.position.z);
        wrap.target.takeDamage(GAME_CONFIG.weapons.cannon.ability.dropDamage);
        wraps.splice(i, 1);
      }
    }

    // Whip coils fade with their tangle.
    for (let i = tangleCoils.length - 1; i >= 0; i -= 1) {
      const coil = tangleCoils[i];
      coil.timeLeft -= step;
      if (coil.timeLeft <= 0) {
        coil.target.root.remove(coil.mesh);
        tangleCoils.splice(i, 1);
      }
    }

  }

  // Near a boss drop: name it and show the key guide.
  if (match.state === 'loot' || match.state === 'fight') {
    const claimant = players[0];
    const nearReward = pickups.list.find((pickup) => pickup.data && pickup.data.requireKey
      && Math.hypot(pickup.x - claimant.root.position.x, pickup.z - claimant.root.position.z) <= GAME_CONFIG.global.pickupRadius + 1);
    const nearSpirit = match.bossSpirit && match.bossSpirit.waiting
      && Math.hypot(match.bossSpirit.mesh.position.x - claimant.root.position.x, match.bossSpirit.mesh.position.z - claimant.root.position.z) <= GAME_CONFIG.global.pickupRadius + 1;
    if (nearReward) {
      const rewardName = GAME_CONFIG.weapons[nearReward.data.weaponId] ? GAME_CONFIG.weapons[nearReward.data.weaponId].name : 'Weapon';
      claimant.setNotice(`${rewardName} - press G to pick up`);
    } else if (nearSpirit) {
      claimant.setNotice('Combat Spirit - press G to possess');
    }
  }

  // Bob's combat spirit flies to the player, blending into their outline
  // color, and is possessed on arrival.
  if (match.bossSpirit) {
    const spiritState = match.bossSpirit;
    if (spiritState.waiting) {
      // Hovering over the corpse until you possess it (G).
      spiritState.mesh.position.y = 1.2 + Math.sin(time * 3) * 0.12;
      spiritState.mesh.rotation.y += dt * 2;
    } else {
    spiritState.t = Math.min(1, spiritState.t + dt / 1.0);
    const target = players[0].root.position;
    spiritState.mesh.position.x += (target.x - spiritState.mesh.position.x) * Math.min(1, dt * 6);
    spiritState.mesh.position.z += (target.z - spiritState.mesh.position.z) * Math.min(1, dt * 6);
    spiritState.mesh.position.y += (1.0 - spiritState.mesh.position.y) * Math.min(1, dt * 6);
    spiritState.mesh.rotation.y += dt * 6;
    spiritState.mesh.material.color.copy(spiritState.from).lerp(spiritState.to, spiritState.t);
    if (spiritState.t >= 1) {
      scene.remove(spiritState.mesh);
      saveSaved(`${spiritState.weapon}Unlocked`, true);
      match.bossSpirit = null;
      audio.victory(); // the spirit is possessed
      showBossResults();
    }
    }
  }

  // The floating reward tag follows its weapon every frame.
  updatePickupHint();

  // Purple hands rise out of the Reaper's domain floor: a warning, a grab
  // (0.25 s), then they break off.
  if (match.domainCenter) {
    const barrier = players[1] && players[1].getBarrier ? players[1].getBarrier() : null;
    const wallRadius = barrier ? barrier.radius : 8.75;
    match.handTimer -= dt;
    if (barrier && match.handTimer <= 0) {
      match.handTimer = 5;
      // Fifty hands rise every 5 s, and the previous fifty vanish.
      for (const old of match.domainHands) {
        scene.remove(old.hand);
        scene.remove(old.warn);
      }
      match.domainHands.length = 0;
      // Evenly spread: three rings of hands (inner, middle, outer) at evenly
      // spaced angles with a little random wobble, queued nearest first so
      // they rise in a wave from the boss outward.
      match.handQueue = [];
      const rings = 3;
      const handTotal = 50;
      const perRing = Math.floor(handTotal / rings);
      for (let ring = 1; ring <= rings; ring += 1) {
        const radius = (ring / rings) * wallRadius * 0.8;
        const count = ring === rings ? handTotal - perRing * (rings - 1) : perRing;
        for (let i = 0; i < count; i += 1) {
          const angle = (i / count) * Math.PI * 2 + ring * 0.45 + Math.random() * 0.18;
          match.handQueue.push({
            x: match.domainCenter.x + Math.cos(angle) * radius,
            z: match.domainCenter.z + Math.sin(angle) * radius,
            radius,
          });
        }
      }
      match.handQueue.sort((a, b) => a.radius - b.radius);
    }
    if (barrier && match.handQueue && match.handQueue.length) {
      const spot = match.handQueue.shift();
      const x = spot.x;
      const z = spot.z;

      // A warning ring shows where the hand will surface.
      const warn = new THREE.Mesh(
        new THREE.RingGeometry(0.3, 0.45, 20),
        new THREE.MeshBasicMaterial({ color: 0x8a3aff, transparent: true, opacity: 0.75, side: THREE.DoubleSide, depthWrite: false, toneMapped: false })
      );
      warn.rotation.x = -Math.PI / 2;
      warn.position.set(x, 0.05, z);
      scene.add(warn);

      // The hand itself: a palm with three fingers.
      const handMaterial = new THREE.MeshStandardMaterial({ color: 0x8a3aff, emissive: 0x3a1a5e, roughness: 0.6 });
      const hand = new THREE.Group();
      hand.add(new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.08, 0.26), handMaterial));
      for (let i = 0; i < 3; i += 1) {
        const finger = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.3, 0.05), handMaterial);
        finger.position.set((i - 1) * 0.07, 0.15, 0.1);
        hand.add(finger);
      }
      hand.position.set(x, -0.4, z);
      scene.add(hand);

      match.domainHands.push({ hand, warn, x, z, time: 0, stage: 'warn' });
    }

    for (let i = match.domainHands.length - 1; i >= 0; i -= 1) {
      const domainHand = match.domainHands[i];
      domainHand.time += dt;
      if (domainHand.stage === 'warn') {
        domainHand.warn.material.opacity = 0.4 + Math.abs(Math.sin(domainHand.time * 12)) * 0.4;
        if (domainHand.time >= 0.6) { domainHand.stage = 'rise'; domainHand.time = 0; domainHand.warn.visible = false; }
      } else if (domainHand.stage === 'rise') {
        domainHand.hand.position.y = -0.4 + Math.min(1, domainHand.time / 0.3) * 0.85;
        if (domainHand.time >= 0.3) {
          domainHand.stage = 'grab';
          domainHand.time = 0;
          // Grabs whoever is standing on it for 0.25 s.
          // Grabbed for 0.5 s: you can't move, but you can still attack.
          if (Math.hypot(players[0].root.position.x - domainHand.x, players[0].root.position.z - domainHand.z) < 0.9) {
            players[0].applyControl('rooted', 0.5);
          }
        }
      } else if (domainHand.stage === 'grab' && domainHand.time >= 0.5) {
        // It breaks off: sink and fade.
        domainHand.stage = 'break';
        domainHand.time = 0;
      } else if (domainHand.stage === 'break') {
        domainHand.hand.position.y -= dt * 2;
        if (domainHand.time >= 0.2) {
          scene.remove(domainHand.hand);
          scene.remove(domainHand.warn);
          match.domainHands.splice(i, 1);
        }
      }
    }
  }

  // The Reaper's domain grows from the stomp until it reaches the barrier.
  updateDomainAnim(dt);

  // F1: hitbox rings over the fighters and hazard areas.
  debugGroup.visible = debugHitboxes;
  if (debugHitboxes) {
    players.forEach((player, index) => {
      debugPlayerRings[index].position.set(player.root.position.x, 0.06, player.root.position.z);
    });
    debugZonePool.forEach((ring, index) => {
      const zone = zones.zones[index];
      ring.visible = Boolean(zone);
      if (!zone) return;
      ring.position.set(zone.x, 0.07, zone.z);
      ring.scale.setScalar(zone.radius);
    });
  }

  // F2: training mode - the dummy has infinite health and walks back and
  // forth; a live DPS meter and hit log show what your weapon does.
  if (trainingMode) {
    players[1].setMaxHealth(GAME_CONFIG.global.maxHealth);
    players[1].health = players[1].maxHealth; // infinite health
    trainingDummyTimer -= dt;
    if (trainingDummyTimer <= 0) {
      trainingDummyTimer = 1.5;
      trainingDummyDir *= -1;
    }
    players[1].root.position.x += trainingDummyDir * 0.6 * dt;
    players[1].root.position.x = THREE.MathUtils.clamp(
      players[1].root.position.x,
      -arena.bounds.halfWidth + 2,
      arena.bounds.halfWidth - 2
    );
  }
  while (trainingHits.length && performance.now() / 1000 - trainingHits[0].at > 3) trainingHits.shift();
  const trainingDps = trainingHits.reduce((sum, hit) => sum + hit.amount, 0) / 3;
  trainingOverlay.style.display = trainingMode ? '' : 'none';
  if (trainingMode) {
    trainingOverlay.textContent = 'DPS ' + trainingDps.toFixed(2) + '\n' + trainingHits
      .slice(-10)
      .map((hit) => hit.type.padEnd(9) + hit.amount.toFixed(2))
      .join('\n');
  }

  // Round end conditions.
  if (match.state === 'fight') {
    const deadIndex = players.findIndex((player) => player.isKo());
    if (deadIndex !== -1) {
      // The loser's corpse stays in the arena for the next round.
      const loser = players[deadIndex];
      if (match.mode === 'boss' && deadIndex === 1) {
        // Bosses drop their spoils right where they fall.
        handleBossDeath(loser);
      } else {
        // The corpse keeps the loser's whole look. When both fighters share a
        // skin color, an outline in the marker color keeps them apart.
        const sameSkin = players[0].getLook().skin === players[1].getLook().skin;
        pendingCorpses.push({
          x: loser.root.position.x,
          z: loser.root.position.z,
          look: loser.getLook(),
          outline: sameSkin ? GAME_CONFIG.customization.playerMarker[deadIndex === 0 ? 'p1' : 'p2'] : null,
        });
      }
      endRound(deadIndex === 0 ? 1 : 0);
    } else if (match.roundTime > 0 && match.timeLeft <= 0) {
      if (first.health === second.health) {
        resetRound(`ROUND ${match.round} - REPLAY`);
      } else {
        endRound(first.health > second.health ? 0 : 1);
      }
    }
  } else if (match.state === 'ko') {
    match.koTimer -= dt;
    if (match.koTimer <= 0) finishRound();
  }

  hud.update(dt, players, match.timeLeft);

  // Camera frames the midpoint, pulling back as the players separate.
  focus.set(
    (first.root.position.x + second.root.position.x) / 2,
    GAME_CONFIG.global.playerHeight / 2,
    (first.root.position.z + second.root.position.z) / 2
  );
  updateCamera(camera, focus, first.root.position.distanceTo(second.root.position), dt);

  // Screen shake from heavy hits.
  if (screenShake > 0.001) {
    camera.position.x += (Math.random() - 0.5) * screenShake;
    camera.position.y += (Math.random() - 0.5) * screenShake;
    camera.position.z += (Math.random() - 0.5) * screenShake;
    screenShake *= Math.pow(0.02, dt);
    if (screenShake < 0.001) screenShake = 0;
  }

  renderer.render(scene, camera);
}

// Snap the camera before the first frame.
updateCamera(camera, new THREE.Vector3(0, GAME_CONFIG.global.playerHeight / 2, 0), GAME_CONFIG.arena.size.width, 0, true);

// Restore saved outfits, give both fighters their starting arms, and open
// the title screen.
const savedLooks = loadLooks();
players.forEach((player, index) => player.setLook(resolveLook(savedLooks[index])));
applyIdentityColors(); // health bar colors from customization
players.forEach((player) => player.setLoadout({ left: 'swords', right: 'swords' }));
titleScreen.open();

// Apply the saved quality and audio settings before the first frame.
setQuality(quality);
applyAudioSettings();
// The main menu carries the mode music too. It starts right away when the
// browser allows audio; otherwise it starts on the very first click or key.
if (music.playMenu) music.playMenu('select');
const startMenuMusic = () => {
  if (music.playMenu) music.playMenu('select');
  window.removeEventListener('pointerdown', startMenuMusic);
  window.removeEventListener('keydown', startMenuMusic);
};
window.addEventListener('pointerdown', startMenuMusic);
window.addEventListener('keydown', startMenuMusic);

const loop = createLoop(update);
loop.start();

// Debug handle for DevTools and automated checks.
window.__WEAPON_ARENA__ = {
  scene, camera, renderer, arena, players, input, loop, match, hud, zones, projectiles, pickups, corpses, cracks: crackGroup, tangles: tangleCoils, combos, config: GAME_CONFIG, restartMatch,
  // Debug helper: equip a weapon mid-fight (also used by automated checks).
  setLoadout: (playerIndex, hand, weaponId) => {
    loadouts[playerIndex][hand] = weaponId;
    loadouts[playerIndex] = normalizeLoadout(loadouts[playerIndex]);
    players[playerIndex].setLoadout(loadouts[playerIndex]);
    const twoHand = twoHandedHand(loadouts[playerIndex]);
    for (const side of ['left', 'right']) {
      const effective = loadouts[playerIndex][twoHand || side];
      input.configureHand(playerIndex, side, { hasDoubleTap: Boolean(WEAPONS[effective] && WEAPONS[effective].onDoubleTap) });
    }
    touchControls?.setLoadouts(loadouts);
  },
  // Debug helper: change a fighter's cosmetic look mid-game, e.g.
  // __WEAPON_ARENA__.setLook(0, { skin: 'blue', hat: 'wizard', top: 'robe' })
  setLook: (playerIndex, ids) => {
    const customization = GAME_CONFIG.customization;
    const base = { ...customization.defaults[playerIndex === 0 ? 'p1' : 'p2'], ...ids };
    players[playerIndex].setLook(resolveLook(base));
    applyIdentityColors();
  },
};
