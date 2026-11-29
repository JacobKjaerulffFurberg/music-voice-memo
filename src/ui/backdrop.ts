/**
 * The page behind everything, a slow dream: a few soft lights in the vibe's colours drift across
 * the dark, a glow blooms where a finger lands (the lights lean towards it), and while music plays
 * the light breathes on the beat. Over it, a fine film grain at the screen's own pixels that
 * flickers a little, like a projector.
 *
 * Cheap on a phone: the light is all blur, so it is drawn on a small canvas and blown up; the grain
 * is one tile, moved by the compositor (no repaint). It stands still for reduced motion.
 */

export interface Backdrop {
  /** The vibe changed: take its colours. */
  recolor(): void;
  /** A finger landed here (client px). */
  touch(x: number, y: number): void;
}

type Light = { color: string; px: number; py: number; ax: number; ay: number; r: number; a: number; phase: number };

const SCALE = 1 / 8; // the light canvas, per CSS px

/** `beat()`: where the music is within its beat (0 = on it, up to 1), or null when nothing plays. */
export function mountBackdrop(beat: () => number | null): Backdrop {
  const still = matchMedia('(prefers-reduced-motion: reduce)').matches;

  const light = document.createElement('canvas');
  light.className = 'bd-light';
  light.setAttribute('aria-hidden', 'true');
  const grain = document.createElement('div');
  grain.className = 'bd-grain';
  grain.setAttribute('aria-hidden', 'true');
  const shapes = document.createElement('div');
  shapes.className = 'bd-shapes';
  shapes.setAttribute('aria-hidden', 'true');
  // A few thin outlines that float and turn very slowly (CSS only: no work per frame).
  shapes.innerHTML = [
    '<svg viewBox="0 0 100 100"><circle cx="50" cy="50" r="46"/></svg>',
    '<svg viewBox="0 0 100 100"><path d="M50 6 L94 84 L6 84 Z"/></svg>',
    '<svg viewBox="0 0 100 100"><rect x="14" y="14" width="72" height="72" rx="6"/></svg>',
    '<svg viewBox="0 0 100 100"><circle cx="50" cy="50" r="46"/><circle cx="50" cy="50" r="30"/></svg>',
    '<svg viewBox="0 0 100 100"><path d="M8 50 H92"/></svg>',
  ].join('');
  document.body.prepend(light, shapes, grain);
  const c = light.getContext('2d', { alpha: true });

  // The grain: one grain per device pixel, light and dark specks, warm.
  const dpr = Math.min(3, window.devicePixelRatio || 1);
  {
    const T = 256;
    const tile = document.createElement('canvas');
    tile.width = tile.height = T;
    const g = tile.getContext('2d');
    if (g) {
      const img = g.createImageData(T, T);
      const d = img.data;
      for (let i = 0; i < d.length; i += 4) {
        const v = Math.random();
        const lightSpeck = v > 0.5;
        d[i] = lightSpeck ? 255 : 0;
        d[i + 1] = lightSpeck ? 238 : 0;
        d[i + 2] = lightSpeck ? 214 : 0;
        d[i + 3] = Math.round(Math.pow(Math.abs(v - 0.5) * 2, 2.2) * (lightSpeck ? 16 : 28));
      }
      g.putImageData(img, 0, 0);
      grain.style.backgroundImage = `url(${tile.toDataURL()})`;
      grain.style.backgroundSize = `${T / dpr}px ${T / dpr}px`;
    }
  }

  const lights: Light[] = [
    { color: '', px: 83, py: 107, ax: 0.26, ay: 0.18, r: 0.55, a: 0.22, phase: 0 },
    { color: '', px: 113, py: 71, ax: 0.24, ay: 0.22, r: 0.46, a: 0.16, phase: 2.1 },
    { color: '', px: 149, py: 127, ax: 0.2, ay: 0.24, r: 0.4, a: 0.12, phase: 4.2 },
  ];
  const homes: [number, number][] = [
    [0.3, 0.12],
    [0.78, 0.5],
    [0.35, 0.9],
  ];
  function recolor(): void {
    const cs = getComputedStyle(document.documentElement);
    const v = (n: string, f: string): string => cs.getPropertyValue(n).trim() || f;
    lights[0].color = v('--accent', '#d9a05b');
    lights[1].color = v('--keys', '#c98d4a');
    lights[2].color = v('--note', '#e8c48a');
  }
  recolor();

  const blooms: { x: number; y: number; t: number }[] = [];
  /** Where the lights lean (a finger's last place), eased; null = nowhere. */
  let lean: { x: number; y: number; t: number } | null = null;
  const lx = { x: 0.5, y: 0.5, k: 0 };

  let W = 0;
  let H = 0;
  function size(): void {
    W = Math.max(8, Math.ceil(innerWidth * SCALE));
    H = Math.max(8, Math.ceil(innerHeight * SCALE));
    light.width = W;
    light.height = H;
  }
  size();
  addEventListener('resize', size);

  const rgba = (hex: string, a: number): string => {
    const m = /^#?([0-9a-f]{6})$/i.exec(hex);
    if (!m) return `rgba(255,220,180,${a})`;
    const n = parseInt(m[1], 16);
    return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${a.toFixed(3)})`;
  };

  let breath = 0;
  let last = 0;
  function frame(now: number): void {
    requestAnimationFrame(frame);
    if (now - last < 33) return; // ~30 fps is plenty for something this slow
    last = now;
    draw(now);
  }
  function draw(now: number): void {
    if (!c) return;
    const t = now / 1000;
    // The beat: a soft swell on each one, easing away.
    const b = beat();
    const target = b === null ? 0 : Math.exp(-b * 3);
    breath += (target - breath) * (b === null ? 0.03 : 0.25);
    // The lean: towards the finger for a few seconds after it lands, then home.
    const leaning = lean && now - lean.t < 6000;
    lx.k += ((leaning ? 1 : 0) - lx.k) * 0.01;
    if (leaning && lean) {
      lx.x += (lean.x - lx.x) * 0.015;
      lx.y += (lean.y - lx.y) * 0.015;
    }

    c.globalCompositeOperation = 'source-over';
    c.clearRect(0, 0, W, H);
    c.globalCompositeOperation = 'lighter';
    const R = Math.max(W, H);
    lights.forEach((L, i) => {
      const [hx, hy] = homes[i];
      const x0 = hx + L.ax * Math.sin((t * 2 * Math.PI) / L.px + L.phase);
      const y0 = hy + L.ay * Math.sin((t * 2 * Math.PI) / L.py + L.phase * 1.3);
      const x = (x0 + (lx.x - x0) * lx.k * 0.35) * W;
      const y = (y0 + (lx.y - y0) * lx.k * 0.35) * H;
      const r = L.r * R * (1 + 0.05 * Math.sin(t / 11 + i) + 0.03 * breath);
      const a = L.a * (1 + 0.25 * breath);
      const g = c.createRadialGradient(x, y, 0, x, y, r);
      g.addColorStop(0, rgba(L.color, a));
      g.addColorStop(0.3, rgba(L.color, a * 0.55));
      g.addColorStop(0.65, rgba(L.color, a * 0.15));
      g.addColorStop(1, rgba(L.color, 0));
      c.fillStyle = g;
      c.fillRect(0, 0, W, H);
    });
    // Blooms: a soft light where the finger landed, opening and fading.
    for (let k = blooms.length - 1; k >= 0; k--) {
      const f = (now - blooms[k].t) / 2600;
      if (f >= 1) {
        blooms.splice(k, 1);
        continue;
      }
      const x = blooms[k].x * W;
      const y = blooms[k].y * H;
      const r = R * (0.1 + 0.3 * Math.sqrt(f));
      // Up softly, then away: a breath of light, not a flash.
      const a = 0.08 * Math.sin(Math.PI * Math.min(1, f * 2.2)) ** 2 * (1 - f);
      const g = c.createRadialGradient(x, y, 0, x, y, r);
      g.addColorStop(0, rgba(lights[0].color, a));
      g.addColorStop(1, rgba(lights[0].color, 0));
      c.fillStyle = g;
      c.fillRect(0, 0, W, H);
    }
    // The edges fall away into the dark.
    c.globalCompositeOperation = 'source-over';
    const v = c.createRadialGradient(W / 2, H * 0.45, Math.min(W, H) * 0.3, W / 2, H * 0.45, R * 0.75);
    v.addColorStop(0, 'rgba(0,0,0,0)');
    v.addColorStop(1, 'rgba(0,0,0,0.5)');
    c.fillStyle = v;
    c.fillRect(0, 0, W, H);
  }
  if (still) draw(0);
  else requestAnimationFrame(frame);
  addEventListener('resize', () => still && draw(0));

  return {
    recolor(): void {
      recolor();
      if (still) draw(0);
    },
    touch(x: number, y: number): void {
      if (still) return;
      const p = { x: x / innerWidth, y: y / innerHeight, t: performance.now() };
      blooms.push(p);
      if (blooms.length > 6) blooms.shift();
      lean = p;
    },
  };
}
