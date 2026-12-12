// Map loader: turns a map id from GAME_CONFIG.maps into a complete, resolved
// map definition. Anything a map leaves out falls back to GAME_CONFIG.arena
// (spec section 9b).

const MAPS = GAME_CONFIG.maps;
const ARENA = GAME_CONFIG.arena;

export const MAP_IDS = Object.keys(MAPS);
export const DEFAULT_MAP = 'classic';

// Every wall side, clockwise.
const ALL_WALLS = ['north', 'east', 'south', 'west'];

export function randomMapId() {
  return MAP_IDS[Math.floor(Math.random() * MAP_IDS.length)];
}

export function resolveMap(mapId) {
  // "random" (or an unknown id) picks a map now; matches keep it every round.
  const id = mapId === 'random' || !MAPS[mapId] ? randomMapId() : mapId;
  const def = MAPS[id];

  const walls = def.walls ? [...def.walls] : [...ALL_WALLS];
  const size = def.size || ARENA.size;
  const spawn = def.spawn || {
    p1: { x: ARENA.spawns[0].x, z: ARENA.spawns[0].z },
    p2: { x: ARENA.spawns[1].x, z: ARENA.spawns[1].z },
  };

  return {
    id,
    name: def.name,
    desc: def.desc,
    size,
    spawn,
    braziers: def.braziers || ARENA.braziers,
    walls,
    hazards: def.hazards || [],
    theme: def.theme || { floor: '#6b6b6b', wall: '#3a3a3a', sky: '#1d2433' },
    hasWall: (side) => walls.includes(side),
  };
}

// The boss arena is not in the map list: it comes from the boss config, so it
// can never appear in map select or be picked by Random. Each boss has its own.
export function resolveBossArena(bossId = 'soulRipper') {
  const boss = GAME_CONFIG.boss[bossId] || GAME_CONFIG.boss.soulRipper;
  const arena = boss.arena || GAME_CONFIG.boss.soulRipper.arena;
  return {
    id: `boss:${boss.id || bossId}`,
    name: arena.name,
    desc: arena.desc,
    size: arena.size,
    spawn: { p1: arena.spawn.player, p2: arena.spawn.boss },
    braziers: arena.braziers,
    walls: ['north', 'south', 'west', 'east'],
    hazards: arena.hazards,
    theme: arena.theme,
    hasWall: () => true,
    bossArena: true,
  };
}

export function mapCards() {
  const cards = [];
  if (GAME_CONFIG.mapRules.randomOption) cards.push({ id: 'random', name: 'Random', desc: 'Surprise me. A random arena each match.', hazards: [], hazardTypes: [], size: ARENA.size, braziers: ARENA.braziers, theme: { floor: '#6b6b6b', wall: '#3a3a3a', sky: '#1d2433' } });
  for (const id of MAP_IDS) {
    const def = MAPS[id];
    const hazards = def.hazards || [];
    cards.push({
      id,
      name: def.name,
      desc: def.desc,
      hazards,
      hazardTypes: [...new Set(hazards.map((entry) => entry.type))],
      size: def.size || ARENA.size,
      braziers: def.braziers || ARENA.braziers,
      theme: def.theme || { floor: '#6b6b6b', wall: '#3a3a3a', sky: '#1d2433' },
    });
  }
  return cards;
}
