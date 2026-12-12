// Shared camera: one perspective camera framing both players from an
// elevated side angle. Distance follows the player separation smoothly.

import * as THREE from 'three';

const CONFIG = GAME_CONFIG.camera;

// Map a player separation (meters) to a camera distance inside the
// configured 10–25 m window.
function distanceFor(separation) {
  const scaled = separation * CONFIG.separationScale;
  return Math.min(CONFIG.maxDistance, Math.max(CONFIG.minDistance, scaled));
}

const desiredPosition = new THREE.Vector3();
const lookTarget = new THREE.Vector3();
const smoothedFocus = new THREE.Vector3();
let hasFocus = false;

export function createCamera(aspect) {
  return new THREE.PerspectiveCamera(CONFIG.fov, aspect, 0.1, 200);
}

// focus = midpoint between the players (or arena center).
// snap = jump straight to the framing (used on the first frame / resize).
export function updateCamera(camera, focus, separation, dt = 0, snap = false) {
  const distance = distanceFor(separation);
  const pitch = THREE.MathUtils.degToRad(CONFIG.pitchDegrees);

  // Smooth the focus too, so the camera glides when the midpoint moves.
  if (!hasFocus || snap || dt <= 0) {
    smoothedFocus.copy(focus);
    hasFocus = true;
  } else {
    const follow = 1 - Math.exp(-CONFIG.lerpSpeed * dt);
    smoothedFocus.lerp(focus, follow);
  }

  desiredPosition.set(
    smoothedFocus.x,
    smoothedFocus.y + Math.sin(pitch) * distance,
    smoothedFocus.z + Math.cos(pitch) * distance
  );

  if (snap || dt <= 0) {
    camera.position.copy(desiredPosition);
  } else {
    // Frame-rate independent smoothing towards the desired framing.
    const t = 1 - Math.exp(-CONFIG.lerpSpeed * dt);
    camera.position.lerp(desiredPosition, t);
  }

  lookTarget.copy(smoothedFocus);
  camera.lookAt(lookTarget);
  return camera;
}
