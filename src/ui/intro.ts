/**
 * The intro: a quiet moment before the app. A record settles in, a ring draws itself round it, and
 * "lo-fi your life" rises under it (the same card that ends every shared video). Stays about four
 * seconds; a tap goes straight on.
 * Shown once per visit (each app launch is a new visit).
 */
import '@fontsource/fraunces/latin-400.css';
import '@fontsource/fraunces/latin-400-italic.css';
import '@fontsource/fraunces/latin-600.css';
import '@fontsource/fraunces/latin-600-italic.css';
import { type ClipColors, recordCard } from '../export/clip';

const SEEN = 'hum-intro-seen';
/** The app's own warm colours (the page before any vibe is picked). */
const COLORS: ClipColors = { bg: '#120e0a', surface: '#2a2118', s2: '#342b1f', muted: '#9c8f7c', accent: '#e0a45a', keys: '#d9b48a', note: '#b9d3a0', line: '#f3ece1' };
const BEAT = 60 / 84;

export function showIntro(): Promise<void> {
  try {
    if (sessionStorage.getItem(SEEN)) return Promise.resolve();
    sessionStorage.setItem(SEEN, '1');
  } catch {
    // No storage: show it.
  }
  const el = document.createElement('div');
  el.className = 'intro';
  el.setAttribute('role', 'img');
  el.setAttribute('aria-label', 'Lo-fi your life');
  el.innerHTML = `
    <canvas class="intro-card"></canvas>
    <p class="intro-tap">tap to start</p>`;
  document.body.appendChild(el);
  const stop = playCard(el.querySelector('canvas') as HTMLCanvasElement);

  return new Promise((resolve) => {
    let gone = false;
    const leave = (): void => {
      if (gone) return;
      gone = true;
      el.classList.add('out');
      document.dispatchEvent(new Event('intro-done'));
      setTimeout(() => {
        stop();
        el.remove();
      }, 800);
      resolve();
    };
    el.addEventListener('pointerdown', leave);
    setTimeout(leave, 4500);
  });
}

/** Draw the record card on the canvas, filling the screen, until stopped. */
function playCard(canvas: HTMLCanvasElement): () => void {
  const g = canvas.getContext('2d');
  if (!g) return () => undefined;
  const still = matchMedia('(prefers-reduced-motion: reduce)').matches;
  void Promise.all(['600 32px Fraunces', 'italic 400 32px Fraunces'].map((f) => document.fonts?.load(f).catch(() => undefined)));
  const t0 = performance.now();
  let raf = 0;
  const frame = (): void => {
    const dpr = Math.min(3, window.devicePixelRatio || 1);
    const w = canvas.clientWidth;
    const h = canvas.clientHeight;
    if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) {
      canvas.width = Math.round(w * dpr);
      canvas.height = Math.round(h * dpr);
    }
    // The card's middle (x 180, y 290 of its 360 × 640) a little above the middle of the screen.
    const s = Math.min(w / 300, h / 520);
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.clearRect(0, 0, canvas.width, canvas.height);
    g.setTransform(dpr * s, 0, 0, dpr * s, dpr * (w / 2 - 180 * s), dpr * (h * 0.46 - 290 * s));
    const e = still ? 3 : (performance.now() - t0) / 1000 - 0.3;
    recordCard(g, COLORS, e, BEAT, 1.5 / s);
    raf = still ? 0 : requestAnimationFrame(frame);
  };
  frame();
  return () => cancelAnimationFrame(raf);
}
