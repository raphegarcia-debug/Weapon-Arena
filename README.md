# Duel of Thrones (Weapon Arena)

A 3D local arena fighter for two players on one keyboard, built with Three.js and plain
JavaScript ES modules - no frameworks, no build step, no external art or audio files.

## Run it

Any static server works (ES modules don't load from `file://`):

```
node tools/serve.js 8124
```

Then open http://127.0.0.1:8124/ in a browser.

## Controls

| Player | Move | Left hand | Right hand | Slide |
|---|---|---|---|---|
| P1 | W A S D | F | G | Left Shift |
| P2 | Arrow keys | K | L | Right Shift |

- **Tap** = attack, **double-tap** = alternate move, **hold** = ability.
- Esc = pause, F1 = hitbox debug, F2 = training mode, F4 = next boss phase (boss fights).

## Modes

- **Player vs Player** - two humans, one keyboard.
- **Player vs Bot** - Easy / Medium / Hard AI that plays by the same rules.
  In bot and boss modes P2's keys are dead: the AI owns that slot.
- **Boss Fight** - The Soul Reaper (scythe + soul domain), The Witch (potions + wand,
  broom flight) or Bob (fists & kicks). Each boss has its own arena, phases and Frenzy
  cutscene. Beating a boss unlocks its weapon.

Before a fight you can pick rounds-to-win and the round timer (both with an
**infinite** option) in Match Settings.

## Menus

Title -> Mode -> (Boss / Difficulty) -> Match Settings -> Customize -> Weapons ->
Map -> Fight -> Results. Settings (flashing lights, quality, volumes) is available
from the title, pause and results screens.

## Customization

Skin, hair, hat, accessory, top, bottoms, shoes - each with a color from a shared
palette - plus a fighter name. Purely cosmetic. Choices are saved in localStorage,
and the outline color also tints the fighter's ring, dropped weapons and Battle
Fury aura.

## Project layout

- `game-config.js` - every number (weapons, bosses, maps, effects). The single source
  of truth: code never hardcodes balance numbers.
- `src/core/` - loop, input (tap/double-tap/hold gestures), camera, audio, music.
- `src/world/` - map-driven arena, hazards, ground zones.
- `src/entities/` - player, character model, projectiles, pickups, corpses.
- `src/combat/` - weapon registry, hit resolution, status effects, combos.
- `src/ai/` - bot brain and virtual input.
- `src/ui/` - HUD, menus, map select, settings.
- `music.js` - the soundtrack engine (Web Audio, procedural songs).

## Tests

The development suites live outside the repo, but every game file is syntax-checked
with `node --check`, and the game is playable in the browser.
