import { start, getAudioInputs, setAudioInput, getLatest } from './lib/engine.js';

import './style.css';

/** Resize the canvas to the container. */
function resizeCanvas() {
  const { width, height } = canvasContainer.getBoundingClientRect();
  const pixelRatio = window.devicePixelRatio || 1;

  canvas.width = width * pixelRatio;
  canvas.height = height * pixelRatio;

  // Keep canvas CSS and JavaScript sizes aligned
  canvas.style.width = `${width}px`;
  canvas.style.height = `${height}px`;

  ctx.scale(pixelRatio, pixelRatio);
  ctx.fillStyle = 'black';
  ctx.fillRect(0, 0, width, height);
}

/**
 * Draw animated canvas elements.
 *
 * @param {number} now
 */
function draw(now) {
  const dt = lastTime === null ? 0 : (now - lastTime) / 1000;
  lastTime = now;

  const width = canvas.width / window.devicePixelRatio;
  const height = canvas.height / window.devicePixelRatio;
  const radius = 10;

  /**
   * Convert cents to pixels inside of the canvas. Clamped to ±50 cents.
   *
   * @param {number} value Cents
   * @param {number} [inMin=-50] Cents at the left edge. Default is `-50`
   * @param {number} [inMax=50] Cents at the right edge. Default is `50`
   * @returns
   */
  function normalize(value, inMin = -50, inMax = 50) {
    const clamped = Math.min(Math.max(value, inMin), inMax);
    return ((clamped - inMin) / (inMax - inMin)) * (width - radius - radius) + radius;
  }

  ctx.clearRect(0, 0, width, height);

  const { note, cents } = getLatest();

  if (!note) {
    ctx.fillStyle = 'white';

    ctx.textAlign = 'center';
    ctx.font = '24px system-ui';
    ctx.fillText('--', width / 2, (height / 4) * 4);

    displayCents = null;
  } else {
    if ((displayCents === null) | (note !== displayNote)) {
      displayCents = cents;
    } else {
      const tau = 0.15;
      const alpha = 1 - Math.exp(-dt / tau);
      displayCents += (cents - displayCents) * alpha;
    }
    displayNote = note;

    ctx.fillStyle = Math.abs(displayCents) <= 5 ? 'lime' : 'white';

    ctx.beginPath();
    ctx.arc(normalize(displayCents), height / 2, 10, 0, 2 * Math.PI);
    ctx.fill();

    ctx.textAlign = 'center';
    ctx.font = '24px system-ui';
    ctx.fillText(note, width / 2, (height / 4) * 4);
  }

  requestAnimationFrame(draw);
}

/** @type {number | null} Timestamp of last animation frame */
let lastTime = null;

/** @type {number | null} Cents with smoothing applied */
let displayCents = null;

/** @type {string | null} Current note name displayed */
let displayNote = null;

/**
 * Populate audio input selector.
 *
 * @returns {Promise<void>}
 */
async function populateAudioInputs() {
  const inputs = await getAudioInputs();

  audioInputSel.innerHTML = '';
  inputs.forEach(({ label, deviceId }) => {
    const option = new Option(label, deviceId);
    audioInputSel.add(option);
  });
}

const container = document.querySelector('.container');
const canvasContainer = document.querySelector('.canvas-container');

/** @type {HTMLCanvasElement} */
const canvas = document.getElementById('canvas');
const ctx = canvas.getContext('2d', { alpha: false });

const resizeObserver = new ResizeObserver(resizeCanvas);
resizeObserver.observe(canvasContainer);

const startBtn = document.getElementById('start');
startBtn.addEventListener('click', async () => {
  container.removeAttribute('hidden');
  startBtn.setAttribute('hidden', true);

  await Promise.all([populateAudioInputs(), start()]);

  setAudioInput(audioInputSel.value);

  // Start the animation
  requestAnimationFrame(draw);

  getWakeLock();
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') {
      getWakeLock();
    }
  });
});

/** @type {HTMLSelectElement} */
const audioInputSel = document.getElementById('audio-input');
audioInputSel.addEventListener('change', async ({ target }) => {
  setAudioInput(target.value);
});

/** @type {WakeLockSentinel | null} */
let wakeLock = null;

/** Acquire a wake lock for the current device. */
async function getWakeLock() {
  if (wakeLock && !wakeLock.released) return;

  try {
    wakeLock = await navigator.wakeLock.request();
  } catch (error) {
    console.warn('Unable to acquire WakeLock:', error);
  }
}
