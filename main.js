import * as THREE from 'three';
import { posters } from './posters.js';

const N = posters.length;
const $ = (id) => document.getElementById(id);

// ============================================================
// Display settings (text size, contrast, motion)
// ============================================================
const settings = {
  largeText: false,
  highContrast: window.matchMedia('(prefers-contrast: more)').matches,
  reduceMotion: window.matchMedia('(prefers-reduced-motion: reduce)').matches,
  ...readStoredSettings(),
};

function readStoredSettings() {
  try { return JSON.parse(localStorage.getItem('poster-settings') || '{}'); } catch { return {}; }
}
function storeSettings() {
  try { localStorage.setItem('poster-settings', JSON.stringify(settings)); } catch { /* storage unavailable */ }
}

const optLarge = $('opt-large');
const optContrast = $('opt-contrast');
const optMotion = $('opt-motion');

function applySettings() {
  document.documentElement.classList.toggle('large-text', settings.largeText);
  document.documentElement.classList.toggle('high-contrast', settings.highContrast);
  optLarge.checked = settings.largeText;
  optContrast.checked = settings.highContrast;
  optMotion.checked = settings.reduceMotion;
  if (gl) applySceneColors();
}

for (const [el, key] of [[optLarge, 'largeText'], [optContrast, 'highContrast'], [optMotion, 'reduceMotion']]) {
  el.addEventListener('change', () => {
    settings[key] = el.checked;
    storeSettings();
    applySettings();
  });
}

// ============================================================
// Screen reader announcements
// ============================================================
function announce(message, inDialog = false) {
  // Content outside an open modal dialog is inert, so the dialog has its own live region.
  const region = inDialog ? $('d-live') : $('live');
  region.textContent = '';
  setTimeout(() => { region.textContent = message; }, 60);
}

// ============================================================
// Placeholder posters (used when a poster has no image yet)
// ============================================================
function wrapText(g, text, x, y, maxWidth, lineHeight) {
  let line = '';
  for (const word of text.split(/\s+/)) {
    const test = line ? `${line} ${word}` : word;
    if (g.measureText(test).width > maxWidth && line) {
      g.fillText(line, x, y);
      y += lineHeight;
      line = word;
    } else {
      line = test;
    }
  }
  if (line) { g.fillText(line, x, y); y += lineHeight; }
  return y;
}

function makePlaceholderCanvas(p, i) {
  const c = document.createElement('canvas');
  c.width = 1240;
  c.height = 1754; // A-series proportions
  const g = c.getContext('2d');
  const font = 'system-ui, -apple-system, "Segoe UI", Roboto, Arial, sans-serif';
  g.textBaseline = 'top';

  g.fillStyle = p.color || '#ffffff';
  g.fillRect(0, 0, c.width, c.height);

  // Title band
  g.fillStyle = p.accent || '#1d4ed8';
  g.fillRect(0, 0, c.width, 440);
  g.fillStyle = '#ffffff';
  g.font = `bold 86px ${font}`;
  let y = wrapText(g, p.title, 70, 70, 1100, 100);
  g.font = `46px ${font}`;
  wrapText(g, p.authors, 70, y + 24, 1100, 58);

  // Summary
  g.fillStyle = '#111111';
  g.font = `bold 62px ${font}`;
  g.fillText('Summary', 70, 510);
  g.font = `44px ${font}`;
  y = wrapText(g, p.abstract, 70, 600, 1100, 62);

  // Simple results chart
  const top = y + 60;
  g.font = `bold 62px ${font}`;
  g.fillText('Key results', 70, top);
  const chartBottom = 1580;
  const chartTop = top + 110;
  const maxH = chartBottom - chartTop;
  const values = [0.45 + 0.08 * (i % 3), 0.7 + 0.04 * (i % 4), 0.9 - 0.05 * (i % 2)];
  values.forEach((v, k) => {
    const x = 150 + k * 340;
    const h = maxH * v;
    g.fillStyle = p.accent || '#1d4ed8';
    g.globalAlpha = 0.55 + 0.2 * k;
    g.fillRect(x, chartBottom - h, 220, h);
    g.globalAlpha = 1;
  });
  g.fillStyle = '#111111';
  g.fillRect(100, chartBottom, 1040, 6);

  // Footer
  g.fillStyle = p.accent || '#1d4ed8';
  g.fillRect(0, 1650, c.width, 104);
  g.fillStyle = '#ffffff';
  g.font = `bold 52px ${font}`;
  g.fillText(`Poster ${i + 1}`, 70, 1674);

  return c;
}

function makeLabelCanvas(n) {
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 160;
  const g = c.getContext('2d');
  g.fillStyle = '#ffffff';
  g.fillRect(0, 0, c.width, c.height);
  g.lineWidth = 10;
  g.strokeStyle = '#111111';
  g.strokeRect(5, 5, c.width - 10, c.height - 10);
  g.fillStyle = '#111111';
  g.font = 'bold 96px system-ui, -apple-system, "Segoe UI", Roboto, Arial, sans-serif';
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.fillText(`Poster ${n}`, c.width / 2, c.height / 2 + 4);
  return c;
}

// Image source used by the large view, per poster
const placeholderCanvases = posters.map((p, i) => makePlaceholderCanvas(p, i));
const posterSrc = placeholderCanvases.map((c) => c.toDataURL('image/png'));

// ============================================================
// Three.js scene
// ============================================================
const canvas = $('scene');
let gl = true;
let renderer;
try {
  renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
} catch (err) {
  gl = false;
  console.warn('WebGL unavailable, using list-only mode.', err);
  canvas.hidden = true;
  $('no-webgl').hidden = false;
  $('hover-caption').hidden = true;
}

const RADIUS = 9;                          // distance of posters from the centre
const ARC = THREE.MathUtils.degToRad(110); // how wide the semicircle is
const W = 2.4;                             // poster width (scene units)
const H = W * Math.SQRT2;                  // poster height (A-series)
const CY = 2.7;                            // height of poster centre above the floor

let scene, camera, floorMat, items = [];
let current = null;   // index of the selected poster, or null for overview
let hovered = null;
let tween = null;
const lookTarget = new THREE.Vector3();

function sceneColors() {
  return settings.highContrast
    ? { bg: 0x000000, floor: 0x111111, board: 0xffffff, hover: 0x00e5ff, selected: 0xffff00 }
    : { bg: 0x141a28, floor: 0x232c40, board: 0x4a5670, hover: 0x8fa3c9, selected: 0xffc233 };
}

function applySceneColors() {
  const c = sceneColors();
  scene.background.set(c.bg);
  scene.fog.color.set(c.bg);
  floorMat.color.set(c.floor);
  updateHighlights();
}

if (gl) {
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
  renderer.outputColorSpace = THREE.SRGBColorSpace;

  scene = new THREE.Scene();
  scene.background = new THREE.Color();
  scene.fog = new THREE.Fog(0x000000, 30, 70);

  camera = new THREE.PerspectiveCamera(50, 1, 0.1, 100);

  scene.add(new THREE.HemisphereLight(0xffffff, 0x404050, 1.4));
  const sun = new THREE.DirectionalLight(0xffffff, 1.6);
  sun.position.set(0, 8, 4);
  scene.add(sun);

  floorMat = new THREE.MeshStandardMaterial({ roughness: 0.95 });
  const floor = new THREE.Mesh(new THREE.CircleGeometry(16, 64), floorMat);
  floor.rotation.x = -Math.PI / 2;
  scene.add(floor);

  const maxAniso = renderer.capabilities.getMaxAnisotropy();
  const boardGeo = new THREE.BoxGeometry(W + 0.24, H + 0.24, 0.1);
  const posterGeo = new THREE.PlaneGeometry(W, H);
  const legGeo = new THREE.BoxGeometry(0.1, CY - H / 2, 0.1);
  const legMat = new THREE.MeshStandardMaterial({ color: 0x2b3245 });
  const plaqueGeo = new THREE.PlaneGeometry(1.2, 0.375);

  items = posters.map((p, i) => {
    const theta = N === 1 ? 0 : -ARC / 2 + (i * ARC) / (N - 1);
    const group = new THREE.Group();
    group.position.set(RADIUS * Math.sin(theta), 0, -RADIUS * Math.cos(theta));
    group.rotation.y = -theta; // face the centre
    scene.add(group);

    const boardMat = new THREE.MeshStandardMaterial({ roughness: 0.6 });
    const board = new THREE.Mesh(boardGeo, boardMat);
    board.position.y = CY;
    group.add(board);

    const tex = new THREE.CanvasTexture(placeholderCanvases[i]);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = maxAniso;
    // Unlit material so posters stay fully bright and readable from any angle
    const posterMat = new THREE.MeshBasicMaterial({ map: tex, toneMapped: false });
    const poster = new THREE.Mesh(posterGeo, posterMat);
    poster.position.set(0, CY, 0.051);
    group.add(poster);

    for (const side of [-1, 1]) {
      const leg = new THREE.Mesh(legGeo, legMat);
      leg.position.set(side * (W / 2 - 0.2), (CY - H / 2) / 2, -0.03);
      group.add(leg);
    }

    const labelTex = new THREE.CanvasTexture(makeLabelCanvas(i + 1));
    labelTex.colorSpace = THREE.SRGBColorSpace;
    labelTex.anisotropy = maxAniso;
    const plaque = new THREE.Mesh(plaqueGeo, new THREE.MeshBasicMaterial({ map: labelTex, toneMapped: false }));
    plaque.position.set(0, 0.55, 0.06);
    group.add(plaque);

    for (const m of [board, poster, plaque]) m.userData.index = i;

    return {
      boardMat,
      posterMat,
      pickables: [board, poster, plaque],
      center: new THREE.Vector3(RADIUS * Math.sin(theta), CY, -RADIUS * Math.cos(theta)),
      normal: new THREE.Vector3(-Math.sin(theta), 0, Math.cos(theta)),
    };
  });
}

// Load real poster images (if any) and swap them in when ready
posters.forEach((p, i) => {
  if (!p.image) return;
  const img = new Image();
  img.onload = () => {
    posterSrc[i] = p.image;
    if (gl) {
      const tex = new THREE.Texture(img);
      tex.colorSpace = THREE.SRGBColorSpace;
      tex.anisotropy = renderer.capabilities.getMaxAnisotropy();
      tex.needsUpdate = true;
      items[i].posterMat.map = tex;
      items[i].posterMat.needsUpdate = true;
    }
    if (dialog.open && current === i) dImg.src = posterSrc[i];
  };
  img.onerror = () => console.warn(`Could not load "${p.image}" for poster ${i + 1}; using placeholder.`);
  img.src = p.image;
});

// ---------- Camera poses ----------
function overviewPose() {
  const tanV = Math.tan(THREE.MathUtils.degToRad(camera.fov / 2));
  const tanH = tanV * camera.aspect;
  const halfWidth = RADIUS * Math.sin(ARC / 2) + W / 2 + 0.6;
  const nearZ = -RADIUS * Math.cos(ARC / 2);
  const z = THREE.MathUtils.clamp(halfWidth / tanH + nearZ, 3, 24);
  return { pos: new THREE.Vector3(0, 3.0, z), target: new THREE.Vector3(0, 2.4, -RADIUS * 0.8) };
}

function focusPose(i) {
  const it = items[i];
  const tanV = Math.tan(THREE.MathUtils.degToRad(camera.fov / 2));
  const dV = (H / 2 + 0.6) / tanV;
  const dH = (W / 2 + 0.4) / (tanV * camera.aspect);
  const d = Math.max(dV, dH);
  return { pos: it.center.clone().addScaledVector(it.normal, d), target: it.center.clone() };
}

function currentPose() {
  return current === null ? overviewPose() : focusPose(current);
}

function flyTo(pose, onDone) {
  if (settings.reduceMotion) {
    tween = null;
    camera.position.copy(pose.pos);
    lookTarget.copy(pose.target);
    onDone?.();
    return;
  }
  tween = {
    fromPos: camera.position.clone(),
    fromTarget: lookTarget.clone(),
    toPos: pose.pos,
    toTarget: pose.target,
    start: performance.now(),
    duration: 750,
    onDone,
  };
}

const ease = (t) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);

function tick() {
  if (tween) {
    const t = Math.min(1, (performance.now() - tween.start) / tween.duration);
    const e = ease(t);
    camera.position.lerpVectors(tween.fromPos, tween.toPos, e);
    lookTarget.lerpVectors(tween.fromTarget, tween.toTarget, e);
    if (t === 1) {
      const done = tween.onDone;
      tween = null;
      done?.();
    }
  }
  camera.lookAt(lookTarget);
  renderer.render(scene, camera);
}

function resize() {
  const { clientWidth: w, clientHeight: h } = canvas.parentElement;
  if (!w || !h) return;
  renderer.setSize(w, h, false);
  camera.aspect = w / h;
  camera.updateProjectionMatrix();
  if (!tween) {
    const pose = currentPose();
    camera.position.copy(pose.pos);
    lookTarget.copy(pose.target);
  }
}

function updateHighlights() {
  if (!gl) return;
  const c = sceneColors();
  items.forEach((it, i) => {
    it.boardMat.color.set(i === current ? c.selected : i === hovered ? c.hover : c.board);
  });
}

// ---------- Mouse / touch picking in the 3D view ----------
if (gl) {
  const raycaster = new THREE.Raycaster();
  const pointer = new THREE.Vector2();
  const pickables = items.flatMap((it) => it.pickables);
  const caption = $('hover-caption');
  const defaultCaption = caption.textContent;

  const pick = (ev) => {
    const r = canvas.getBoundingClientRect();
    pointer.set(((ev.clientX - r.left) / r.width) * 2 - 1, -((ev.clientY - r.top) / r.height) * 2 + 1);
    raycaster.setFromCamera(pointer, camera);
    const hit = raycaster.intersectObjects(pickables, false)[0];
    return hit ? hit.object.userData.index : null;
  };

  canvas.addEventListener('pointermove', (ev) => {
    const i = pick(ev);
    if (i === hovered) return;
    hovered = i;
    canvas.style.cursor = i === null ? 'default' : 'pointer';
    caption.textContent = i === null ? defaultCaption : `Poster ${i + 1}: ${posters[i].title}. Click to open.`;
    updateHighlights();
  });
  canvas.addEventListener('pointerleave', () => {
    hovered = null;
    caption.textContent = defaultCaption;
    updateHighlights();
  });

  let downAt = null;
  canvas.addEventListener('pointerdown', (ev) => { downAt = { x: ev.clientX, y: ev.clientY }; });
  canvas.addEventListener('pointerup', (ev) => {
    if (!downAt) return;
    const moved = Math.hypot(ev.clientX - downAt.x, ev.clientY - downAt.y);
    downAt = null;
    if (moved > 10) return;
    const i = pick(ev);
    if (i !== null) selectPoster(i);
  });

  new ResizeObserver(resize).observe(canvas.parentElement);
  renderer.setAnimationLoop(tick);
}

// ============================================================
// Poster list (the main, accessible way to choose a poster)
// ============================================================
const list = $('poster-list');
const listButtons = posters.map((p, i) => {
  const li = document.createElement('li');
  const btn = document.createElement('button');
  btn.type = 'button';
  btn.className = 'poster-btn';
  btn.innerHTML = '<span class="num" aria-hidden="true"></span><span class="title"></span><span class="authors"></span>';
  btn.querySelector('.num').textContent = i + 1;
  btn.querySelector('.title').textContent = p.title;
  btn.querySelector('.authors').textContent = p.authors;
  btn.setAttribute('aria-label', `Poster ${i + 1}: ${p.title}, by ${p.authors}`);
  btn.addEventListener('click', () => selectPoster(i));
  li.append(btn);
  list.append(li);
  return btn;
});

// Arrow keys move between posters in the list
list.addEventListener('keydown', (ev) => {
  const idx = listButtons.indexOf(document.activeElement);
  if (idx === -1) return;
  let next = null;
  if (ev.key === 'ArrowDown' || ev.key === 'ArrowRight') next = (idx + 1) % N;
  else if (ev.key === 'ArrowUp' || ev.key === 'ArrowLeft') next = (idx - 1 + N) % N;
  else if (ev.key === 'Home') next = 0;
  else if (ev.key === 'End') next = N - 1;
  if (next !== null) {
    ev.preventDefault();
    listButtons[next].focus();
  }
});

function updateListState() {
  listButtons.forEach((b, i) => {
    if (i === current) b.setAttribute('aria-current', 'true');
    else b.removeAttribute('aria-current');
  });
}

function selectPoster(i) {
  if (dialog.open) return;
  current = i;
  updateHighlights();
  updateListState();
  if (gl) flyTo(focusPose(i), () => openDialog(i));
  else openDialog(i);
}

$('overview-btn').addEventListener('click', () => {
  current = null;
  updateHighlights();
  updateListState();
  if (gl) flyTo(overviewPose());
  announce('Showing all posters.');
});

// ============================================================
// Large poster view (dialog)
// ============================================================
const dialog = $('poster-dialog');
const dTitle = $('d-title');
const dImg = $('d-img');
const viewer = $('d-viewer');
const zoomLevel = $('zoom-level');
const zoomInBtn = $('zoom-in');
const zoomOutBtn = $('zoom-out');

const ZOOMS = [1, 1.5, 2, 3, 4];
let zoomIdx = 0;

function fillDialog(i) {
  const p = posters[i];
  $('d-counter').textContent = `Poster ${i + 1} of ${N}`;
  dTitle.textContent = p.title;
  $('d-authors').textContent = p.authors;
  $('d-abstract').textContent = p.abstract;
  dImg.src = posterSrc[i];
  dImg.alt = p.alt || `Poster: ${p.title}, by ${p.authors}. The summary is next to the image.`;
  const pdf = $('d-pdf');
  if (p.pdf) { pdf.href = p.pdf; pdf.hidden = false; } else { pdf.hidden = true; pdf.removeAttribute('href'); }
  const link = $('d-url');
  if (p.url) { link.href = p.url; link.hidden = false; } else { link.hidden = true; link.removeAttribute('href'); }
  setZoom(0);
  viewer.scrollTo(0, 0);
}

function openDialog(i) {
  current = i;
  fillDialog(i);
  if (!dialog.open) dialog.showModal();
  dTitle.focus(); // screen readers read the poster title first
}

function stepPoster(delta) {
  const i = (current + delta + N) % N;
  current = i;
  fillDialog(i);
  updateHighlights();
  updateListState();
  if (gl) {
    tween = null;
    const pose = focusPose(i);
    camera.position.copy(pose.pos);
    lookTarget.copy(pose.target);
  }
  announce(`Poster ${i + 1} of ${N}: ${posters[i].title}`, true);
}

function fittedWidth() {
  const ratio = dImg.naturalWidth && dImg.naturalHeight ? dImg.naturalWidth / dImg.naturalHeight : 1 / Math.SQRT2;
  return Math.min(viewer.clientWidth, viewer.clientHeight * ratio);
}

function setZoom(idx, { speak = false } = {}) {
  zoomIdx = Math.max(0, Math.min(ZOOMS.length - 1, idx));
  const z = ZOOMS[zoomIdx];

  // Keep the same point in the middle of the view while zooming
  const cx = viewer.scrollWidth ? (viewer.scrollLeft + viewer.clientWidth / 2) / viewer.scrollWidth : 0.5;
  const cy = viewer.scrollHeight ? (viewer.scrollTop + viewer.clientHeight / 2) / viewer.scrollHeight : 0.5;

  if (z === 1) {
    dImg.classList.remove('zoomed');
    dImg.style.width = '';
    viewer.classList.remove('is-zoomed');
  } else {
    dImg.classList.add('zoomed');
    dImg.style.width = `${Math.round(fittedWidth() * z)}px`;
    viewer.classList.add('is-zoomed');
  }
  viewer.scrollLeft = cx * viewer.scrollWidth - viewer.clientWidth / 2;
  viewer.scrollTop = cy * viewer.scrollHeight - viewer.clientHeight / 2;

  const pct = `${Math.round(z * 100)}%`;
  zoomLevel.textContent = pct;
  zoomOutBtn.setAttribute('aria-disabled', String(zoomIdx === 0));
  zoomInBtn.setAttribute('aria-disabled', String(zoomIdx === ZOOMS.length - 1));
  if (speak) announce(`Zoom ${pct}`, true);
}

$('d-prev').addEventListener('click', () => stepPoster(-1));
$('d-next').addEventListener('click', () => stepPoster(1));
zoomInBtn.addEventListener('click', () => setZoom(zoomIdx + 1, { speak: true }));
zoomOutBtn.addEventListener('click', () => setZoom(zoomIdx - 1, { speak: true }));
$('zoom-fit').addEventListener('click', () => setZoom(0, { speak: true }));
$('d-close').addEventListener('click', () => dialog.close());

dialog.addEventListener('keydown', (ev) => {
  if (ev.ctrlKey || ev.metaKey || ev.altKey) return;
  if (ev.key === '+' || ev.key === '=') { ev.preventDefault(); setZoom(zoomIdx + 1, { speak: true }); }
  else if (ev.key === '-' || ev.key === '_') { ev.preventDefault(); setZoom(zoomIdx - 1, { speak: true }); }
  else if (ev.key === '0') { ev.preventDefault(); setZoom(0, { speak: true }); }
});

dialog.addEventListener('close', () => {
  if (current !== null) listButtons[current].focus();
  announce(current !== null ? `Closed. Poster ${current + 1} is selected in the gallery.` : 'Closed.');
});

// Double-click / double-tap the image to zoom in
dImg.addEventListener('dblclick', () => setZoom(zoomIdx === ZOOMS.length - 1 ? 0 : zoomIdx + 1, { speak: true }));

// Ctrl + mouse wheel (or trackpad pinch) zooms the poster
viewer.addEventListener('wheel', (ev) => {
  if (!ev.ctrlKey) return;
  ev.preventDefault();
  setZoom(zoomIdx + (ev.deltaY < 0 ? 1 : -1));
}, { passive: false });

// Drag to move around a zoomed poster with the mouse
let drag = null;
viewer.addEventListener('pointerdown', (ev) => {
  if (zoomIdx === 0 || ev.pointerType !== 'mouse' || ev.button !== 0) return;
  drag = { x: ev.clientX, y: ev.clientY, left: viewer.scrollLeft, top: viewer.scrollTop };
  viewer.setPointerCapture(ev.pointerId);
  viewer.classList.add('dragging');
});
viewer.addEventListener('pointermove', (ev) => {
  if (!drag) return;
  viewer.scrollLeft = drag.left - (ev.clientX - drag.x);
  viewer.scrollTop = drag.top - (ev.clientY - drag.y);
});
const endDrag = () => { drag = null; viewer.classList.remove('dragging'); };
viewer.addEventListener('pointerup', endDrag);
viewer.addEventListener('pointercancel', endDrag);

// ============================================================
// Read the summary aloud (browser's built-in speech, no network)
// ============================================================
const tts = window.speechSynthesis && window.SpeechSynthesisUtterance ? window.speechSynthesis : null;
const ttsBox = $('tts');
const ttsPlay = $('tts-play');
const ttsRate = $('tts-rate');
const dAbstract = $('d-abstract');
let ttsRun = 0; // bumps on every start/stop so callbacks from an old run are ignored

function setPlaying(on) {
  ttsPlay.setAttribute('aria-pressed', String(on));
  ttsPlay.innerHTML = on
    ? '<span aria-hidden="true">■</span> Stop reading'
    : '<span aria-hidden="true">▶</span> Read summary aloud';
  dAbstract.classList.toggle('speaking', on);
}

function stopSpeaking() {
  if (!tts) return;
  ttsRun++;
  tts.cancel();
  setPlaying(false);
}

function speakSummary() {
  if (current === null) return;
  const p = posters[current];
  const text = `${p.title}. By ${p.authors}. Summary. ${p.abstract}`.replace(/\s+/g, ' ').trim();
  // Speak sentence by sentence: some browsers stop long utterances after ~15 seconds.
  const parts = text.match(/[^.!?]+[.!?]*\s*/g) || [text];
  const run = ++ttsRun;
  tts.cancel();
  setPlaying(true);
  const rate = Number(ttsRate.value) || 1;
  parts.forEach((part, k) => {
    const u = new SpeechSynthesisUtterance(part.trim());
    u.lang = document.documentElement.lang || 'en';
    u.rate = rate;
    if (k === parts.length - 1) u.onend = () => { if (run === ttsRun) setPlaying(false); };
    u.onerror = () => { if (run === ttsRun) setPlaying(false); };
    tts.speak(u);
  });
}

if (tts) {
  ttsBox.hidden = false;
  if (settings.ttsRate) ttsRate.value = settings.ttsRate;
  setPlaying(false);
  ttsPlay.addEventListener('click', () => {
    if (ttsPlay.getAttribute('aria-pressed') === 'true') stopSpeaking();
    else speakSummary();
  });
  ttsRate.addEventListener('change', () => {
    settings.ttsRate = ttsRate.value;
    storeSettings();
    if (ttsPlay.getAttribute('aria-pressed') === 'true') speakSummary(); // restart at the new speed
  });
  dialog.addEventListener('close', stopSpeaking);
  $('d-prev').addEventListener('click', stopSpeaking);
  $('d-next').addEventListener('click', stopSpeaking);
  window.addEventListener('pagehide', stopSpeaking);
  stopSpeaking(); // clear anything left over from a previous page load
}

// ============================================================
applySettings();
