import { loadTheme, QUALITY } from './config.js';
import { Scene } from './scene.js';
import { Interaction } from './interaction.js';

const params = new URLSearchParams(location.search);
const theme = loadTheme(params.get('theme'));
const root = document.documentElement;
const canvas = document.querySelector('#void');
const fsButton = document.querySelector('#fullscreen');
const motion = matchMedia('(prefers-reduced-motion: reduce)');
const smooth = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };

/* ---------- fullscreen ---------- */
const fsElement = () => document.fullscreenElement || document.webkitFullscreenElement;
const fsRequest = root.requestFullscreen || root.webkitRequestFullscreen;
const fsSupported = !!fsRequest && (document.fullscreenEnabled || document.webkitFullscreenEnabled);
if (!fsSupported) fsButton.hidden = true;

async function toggleFullscreen() {
  if (!fsSupported) return;
  try {
    if (fsElement()) await (document.exitFullscreen || document.webkitExitFullscreen).call(document);
    else await fsRequest.call(root, { navigationUI: 'hide' });
  } catch { /* denied by the browser or host: the windowed experience is unchanged */ }
}
const syncFullscreen = () => {
  const on = !!fsElement();
  root.classList.toggle('is-fullscreen', on);
  fsButton.setAttribute('aria-label', on ? 'Exit fullscreen' : 'Enter fullscreen');
};
document.addEventListener('fullscreenchange', syncFullscreen);
document.addEventListener('webkitfullscreenchange', syncFullscreen);
fsButton.addEventListener('click', () => { toggleFullscreen(); fsButton.blur(); });

/* ---------- controls fade when idle ---------- */
let idleTimer = 0;
function activity() {
  root.classList.remove('is-idle');
  clearTimeout(idleTimer);
  idleTimer = setTimeout(() => root.classList.add('is-idle'), 2600);
}

addEventListener('pointermove', activity, { passive: true });
addEventListener('keydown', activity);

function start() {
  const scene = new Scene(canvas, theme, motion.matches);
  // intro clock, in seconds; pressing during the title skips ahead
  let intro = params.has('skip') ? 20 : 0;
  const INTRO = { sword: 2.3, energy: 4.0, hints: 5.4, end: 10.5 };

  const input = new Interaction(canvas, theme, {
    enter: () => scene.trail.reset(),
    activity,
    press: () => { if (intro < INTRO.sword) intro = INTRO.sword; },
    slash: (x, y, power) => { if (intro > INTRO.energy - 0.6) scene.slash(x, y, power); },
    fullscreen: toggleFullscreen,
  });

  const resize = () => {
    input.rect.w = innerWidth; input.rect.h = innerHeight;
    scene.resize(innerWidth, innerHeight, devicePixelRatio || 1);
  };
  resize();
  addEventListener('resize', resize);
  motion.addEventListener('change', () => { scene.reduced = motion.matches; });

  /* ---------- adaptive resolution ---------- */
  const perf = { sum: 0, n: 0, before: 0, locked: false, fps: 60 };
  function measure(ms) {
    perf.sum += ms;
    if (++perf.n < 60) return;
    const avg = perf.sum / perf.n;
    perf.sum = perf.n = 0; perf.fps = 1000 / avg;
    if (perf.locked) return;
    if (perf.before && avg > perf.before * 0.93) {
      // lowering resolution did not help (e.g. a capped refresh rate): restore and stop
      scene.setScale(Math.min(1, scene.scale / 0.82)); perf.locked = true; return;
    }
    perf.before = 0;
    if (avg > 19.5 && scene.scale > QUALITY.minScale) {
      perf.before = avg; scene.setScale(Math.max(QUALITY.minScale, scene.scale * 0.82));
    }
  }

  let raf = 0, last = 0, stage = '';
  function tick(now) {
    raf = requestAnimationFrame(tick);
    const focused = document.hasFocus();
    const elapsed = now - last;
    if (!focused && elapsed < 1000 / QUALITY.blurredFps - 4) return;
    last = now;
    if (elapsed > 0 && elapsed < 250 && focused && intro > INTRO.hints) measure(elapsed);
    const dt = Math.min(0.05, Math.max(0.001, elapsed / 1000));
    intro += dt;
    step(dt);
  }
  function step(dt) {
    const next = intro < 0.35 ? '' : intro < INTRO.sword + 0.2 ? 'title' : intro < INTRO.hints ? 'sword' : intro < INTRO.end ? 'hints' : 'live';
    if (next !== stage) { stage = next; root.dataset.stage = stage; }
    input.update(dt);
    scene.update(dt, input, smooth(INTRO.sword, INTRO.sword + 2.6, intro), smooth(INTRO.energy, INTRO.energy + 1.9, intro));
    scene.render(smooth(0, 1.6, intro));
  }
  const run = () => { cancelAnimationFrame(raf); last = performance.now(); raf = requestAnimationFrame(tick); };
  const stop = () => cancelAnimationFrame(raf);
  document.addEventListener('visibilitychange', () => (document.hidden ? stop() : run()));

  canvas.addEventListener('webglcontextlost', (e) => { e.preventDefault(); stop(); });
  canvas.addEventListener('webglcontextrestored', () => { scene.init(); resize(); run(); });

  activity();
  if (!document.hidden) run();
  if (params.has('debug')) window.voidblade = { scene, input, perf, step, stop, run };
}

try {
  start();
} catch (error) {
  // No WebGL2: the still artwork takes over.
  console.warn('VOID BLADE: falling back to still image.', error);
  root.classList.add('is-still');
}
