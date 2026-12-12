// Map select screen (spec section 9b): a card per map (plus Random), each with
// a small top-down preview, its description and hazard tags. Two players share
// one cursor; keyboard (both players) and mouse both work. The pick is saved.

import { mapCards } from '../world/maps.js';
import { isHazardSupported } from '../world/hazards.js';
import { saveSaved } from './storage.js';

const CONTROLS = GAME_CONFIG.controls;

function darken(hex, factor = 0.5) {
  const value = parseInt(String(hex).replace('#', ''), 16);
  const r = Math.round(((value >> 16) & 255) * factor);
  const g = Math.round(((value >> 8) & 255) * factor);
  const b = Math.round((value & 255) * factor);
  return `rgb(${r}, ${g}, ${b})`;
}

// Top-down preview: arena floor + walls, braziers and each hazard shape.
function drawPreview(canvas, card) {
  const ctx = canvas.getContext('2d');
  const w = canvas.width;
  const h = canvas.height;

  ctx.fillStyle = darken(card.theme.sky, 0.45);
  ctx.fillRect(0, 0, w, h);

  const margin = 9;
  const scale = Math.min((w - margin * 2) / card.size.width, (h - margin * 2) / card.size.depth);
  const arenaW = card.size.width * scale;
  const arenaD = card.size.depth * scale;
  const ox = (w - arenaW) / 2;
  const oy = (h - arenaD) / 2;
  const px = (x) => ox + (x + card.size.width / 2) * scale;
  const pz = (z) => oy + (z + card.size.depth / 2) * scale;

  ctx.fillStyle = card.theme.floor;
  ctx.fillRect(ox, oy, arenaW, arenaD);

  const circle = (x, z, radius, fill) => {
    ctx.beginPath();
    ctx.arc(px(x), pz(z), Math.max(1.5, radius * scale), 0, Math.PI * 2);
    ctx.fillStyle = fill;
    ctx.fill();
  };

  for (const entry of card.hazards) {
    const spots = entry.at || [];
    switch (entry.type) {
      case 'iceFloor':
        ctx.fillStyle = 'rgba(160, 224, 255, 0.6)';
        ctx.fillRect(ox, oy, arenaW, arenaD);
        break;
      case 'mud':
        for (const spot of spots) circle(spot.x, spot.z, spot.radius || 3, 'rgba(90, 64, 32, 0.9)');
        break;
      case 'toxicPool':
        for (const spot of spots) circle(spot.x, spot.z, spot.radius || 2, 'rgba(95, 211, 95, 0.8)');
        break;
      case 'pillar':
        for (const spot of spots) circle(spot.x, spot.z, spot.radius || 0.8, 'rgba(200, 200, 200, 0.9)');
        break;
      case 'lavaGeyser':
        for (const spot of spots) circle(spot.x, spot.z, spot.radius || 2, 'rgba(255, 106, 32, 0.85)');
        break;
      case 'spikeTrap':
        for (const spot of spots) {
          ctx.fillStyle = 'rgba(220, 70, 60, 0.85)';
          ctx.fillRect(px(spot.x) - 2.5, pz(spot.z) - 2.5, 5, 5);
        }
        break;
      case 'conveyor':
        for (const belt of entry.belts || []) {
          ctx.fillStyle = 'rgba(200, 200, 210, 0.55)';
          ctx.fillRect(px(belt.x - belt.width / 2), pz(belt.z - belt.length / 2), belt.width * scale, belt.length * scale);
        }
        break;
      case 'wind':
        ctx.strokeStyle = 'rgba(220, 235, 255, 0.85)';
        ctx.lineWidth = 1.5;
        for (let i = -1; i <= 1; i += 1) {
          const y = pz(i * card.size.depth / 4);
          ctx.beginPath();
          ctx.moveTo(ox + 6, y);
          ctx.lineTo(ox + arenaW - 6, y);
          ctx.stroke();
        }
        break;
      case 'voidEdge':
        ctx.strokeStyle = 'rgba(255, 90, 90, 0.9)';
        ctx.lineWidth = 3;
        ctx.setLineDash([4, 3]);
        for (const edge of entry.edges || []) {
          ctx.beginPath();
          if (edge === 'north') { ctx.moveTo(ox, oy); ctx.lineTo(ox + arenaW, oy); }
          else if (edge === 'south') { ctx.moveTo(ox, oy + arenaD); ctx.lineTo(ox + arenaW, oy + arenaD); }
          else if (edge === 'west') { ctx.moveTo(ox, oy); ctx.lineTo(ox, oy + arenaD); }
          else { ctx.moveTo(ox + arenaW, oy); ctx.lineTo(ox + arenaW, oy + arenaD); }
          ctx.stroke();
        }
        ctx.setLineDash([]);
        break;
      case 'portal':
        for (const pair of entry.pairs || []) {
          circle(pair.a.x, pair.a.z, 1.2, pair.color);
          circle(pair.b.x, pair.b.z, 1.2, pair.color);
        }
        break;
      case 'meteor':
        ctx.strokeStyle = 'rgba(255, 90, 60, 0.9)';
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.arc(px(0), pz(0), 10, 0, Math.PI * 2);
        ctx.stroke();
        break;
      case 'spinningBlade':
        ctx.strokeStyle = 'rgba(230, 230, 230, 0.9)';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.moveTo(px(0) - 14, pz(0));
        ctx.lineTo(px(0) + 14, pz(0));
        ctx.stroke();
        break;
      case 'closingWalls':
        ctx.strokeStyle = 'rgba(255, 120, 90, 0.8)';
        ctx.lineWidth = 1.5;
        ctx.setLineDash([3, 3]);
        ctx.strokeRect(ox + arenaW * 0.2, oy + arenaD * 0.2, arenaW * 0.6, arenaD * 0.6);
        ctx.setLineDash([]);
        break;
      default:
        break;
    }
  }

  // Braziers: warm dots.
  for (const spot of card.braziers) circle(spot.x, spot.z, 0.8, '#ff9a4d');

  // Walls last: a frame in the wall color.
  ctx.strokeStyle = card.theme.wall;
  ctx.lineWidth = 3;
  ctx.strokeRect(ox, oy, arenaW, arenaD);
}

export function createMapSelect(container, { onStart, onBack }) {
  const cards = mapCards();

  const root = document.createElement('div');
  root.id = 'map-select';

  const title = document.createElement('div');
  title.className = 'ms-title';
  title.textContent = 'CHOOSE YOUR BATTLEFIELD';

  const subtitle = document.createElement('div');
  subtitle.className = 'ms-subtitle';
  subtitle.textContent = 'Every arena is fair: hazards hit both fighters and weapons work the same everywhere.';

  const grid = document.createElement('div');
  grid.className = 'ms-grid';

  const footer = document.createElement('div');
  footer.className = 'ms-footer';
  const footerKeys = document.createElement('span');
  footerKeys.textContent = 'Both players can move the cursor · Enter / G / L = enter · Esc = back';

  const backButton = document.createElement('button');
  backButton.type = 'button';
  backButton.className = 'ws-back';
  backButton.textContent = '\u25C0 BACK (Esc)';
  backButton.addEventListener('pointerdown', (event) => {
    event.preventDefault();
    close();
    if (onBack) onBack();
  });

  const enterButton = document.createElement('button');
  enterButton.type = 'button';
  enterButton.className = 'ms-enter';
  enterButton.textContent = 'ENTER THE ARENA';
  enterButton.addEventListener('pointerdown', (event) => {
    event.preventDefault();
    confirm();
  });
  footer.append(footerKeys, backButton, enterButton);

  root.append(title, subtitle, grid, footer);
  container.appendChild(root);

  let index = 0;
  let isOpen = false;
  const cardEls = [];

  cards.forEach((card, cardIndex) => {
    const el = document.createElement('button');
    el.type = 'button';
    el.className = 'ms-card';

    const canvas = document.createElement('canvas');
    canvas.className = 'ms-preview';
    canvas.width = 168;
    canvas.height = 104;
    drawPreview(canvas, card);

    const name = document.createElement('div');
    name.className = 'ms-name';
    name.textContent = card.name;

    const desc = document.createElement('div');
    desc.className = 'ms-desc';
    desc.textContent = card.desc;

    const tags = document.createElement('div');
    tags.className = 'ms-tags';
    tags.textContent = card.hazardTypes.length
      ? card.hazardTypes.map((type) => (isHazardSupported(type) ? type : `${type} (wip)`)).join(' \u00B7 ')
      : 'no hazards';

    el.append(canvas, name, desc, tags);
    // Click selects; a click on the current card enters.
    el.addEventListener('pointerdown', (event) => {
      event.preventDefault();
      if (index === cardIndex) confirm();
      else { index = cardIndex; render(); }
    });
    grid.appendChild(el);
    cardEls.push(el);
  });

  function confirm() {
    const card = cards[index];
    saveSaved('map', card.id);
    close();
    onStart(card.id);
  }

  function move(direction) {
    index = (index + direction + cards.length) % cards.length;
    render();
    // Keep the current card in view.
    cardEls[index].scrollIntoView({ block: 'nearest' });
  }

  // Up/down moves a whole grid row: the column count comes from the layout.
  function moveRow(direction) {
    const columns = new Set(cardEls.map((el) => el.offsetLeft)).size || 1;
    const next = index + direction * columns;
    if (next < 0 || next >= cards.length) return;
    index = next;
    render();
    cardEls[index].scrollIntoView({ block: 'nearest' });
  }

  function render() {
    cardEls.forEach((el, cardIndex) => el.classList.toggle('is-current', cardIndex === index));
  }

  function onKeyDown(event) {
    if (!isOpen) return;
    const code = event.code;
    if (code === 'Escape') {
      close();
      if (onBack) onBack();
      event.preventDefault();
      return;
    }
    if (code === 'Enter') {
      confirm();
      event.preventDefault();
      return;
    }
    for (const playerControls of [CONTROLS.p1, CONTROLS.p2]) {
      if (code === playerControls.left) { move(-1); event.preventDefault(); return; }
      if (code === playerControls.right) { move(1); event.preventDefault(); return; }
      if (code === playerControls.up) { moveRow(-1); event.preventDefault(); return; }
      if (code === playerControls.down) { moveRow(1); event.preventDefault(); return; }
      if (code === playerControls.rightHand) { confirm(); event.preventDefault(); return; }
    }
  }
  window.addEventListener('keydown', onKeyDown);

  function open() {
    isOpen = true;
    // Each time the menu opens, the map pick is randomized.
    index = Math.floor(Math.random() * cards.length);
    root.classList.add('is-visible');
    render();
  }

  function close() {
    isOpen = false;
    root.classList.remove('is-visible');
  }

  return { open, close, isOpen: () => isOpen };
}
