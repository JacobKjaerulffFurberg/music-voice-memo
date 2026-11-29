/**
 * The share clip: a 9:16 MP4 of an idea. First the hum as it was sung (a tapered line drawn as it
 * is heard), then the beat with the melody sliding past a playhead, then an end card with the name.
 * Each vibe has its own room and moves in its own way, on the drums you hear:
 *   Cool   moonlight through blinds; the melody breathes on the kick; each note sends out rings;
 *          beat lines tick with the hats.
 *   Soft   a low sun over two hills; six strings plucked on the picking; notes open up warmly.
 *   Dream  big pale pads, layered, that change colour with the chords; notes leave echoes that drift up.
 *   Dark   rain in two depths with ripples on the hats; the kick lifts the room; notes come in dim
 *          and leave a long thin tail.
 * Everything is flat: translucent shapes, gentle gradients and a fine grain, no glows.
 *
 * Frames are drawn on a canvas and pressed with WebCodecs (H.264 + AAC, or Opus where AAC can't be
 * made) into an MP4 with mp4-muxer, faster than real time. 1080 × 1920 where the phone can, else 720 × 1280.
 */

export type ClipVibe = 'cool' | 'soft' | 'dream' | 'dark';

export interface ClipColors {
  bg: string;
  surface: string;
  s2: string;
  muted: string;
  accent: string;
  keys: string;
  note: string;
  line: string;
}

export interface ClipInput {
  name: string;
  /** "E minor · 84 bpm" */
  sub: string;
  bpm: number;
  /** Where beat 1 of the grid falls, in take seconds. */
  firstBeat: number;
  notes: { midi: number; start: number; duration: number }[];
  chords: { name: string; start: number; duration: number }[];
  drums: { time: number; kind: string; velocity: number }[];
  vibe: ClipVibe;
  colors: ClipColors;
  /** The hum: the voice as sung, and the stretch of it to play before the beat (take seconds). */
  hum: { samples: Float32Array; sampleRate: number; from: number; to: number };
  /** The sung pitch, for the line in the intro (MIDI per hop, NaN where nothing was sung). */
  pitch?: { midi: Float32Array; hopSec: number };
  /** The rendered beat: buffer time = lead + (take time − loopStart), then a fading tail. */
  beat: AudioBuffer;
  lead: number;
  loopStart: number;
  loopLen: number;
  /** The small "lo-fi your life" in the corner (the free version). */
  mark: boolean;
}

/** Can this phone make the clip at all? */
export function canMakeClip(): boolean {
  return typeof VideoEncoder === 'function' && typeof AudioEncoder === 'function' && typeof VideoFrame === 'function';
}

const W = 360;
const H = 640;
const FPS = 30;
const SERIF = 'Fraunces, Georgia, serif';
const SANS = 'system-ui, -apple-system, "Segoe UI", Roboto, sans-serif';
const NAMES = ['C', 'C♯', 'D', 'D♯', 'E', 'F', 'F♯', 'G', 'G♯', 'A', 'A♯', 'B'];

type Ctx = CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D;
type AnyCanvas = OffscreenCanvas | HTMLCanvasElement;

const clamp01 = (x: number): number => Math.min(1, Math.max(0, x));
const smooth = (x: number): number => {
  const u = clamp01(x);
  return u * u * (3 - 2 * u);
};
const easeOut = (x: number, p = 3): number => 1 - Math.pow(1 - clamp01(x), p);
const easeInOut = (x: number): number => {
  const u = clamp01(x);
  return u < 0.5 ? 4 * u * u * u : 1 - Math.pow(-2 * u + 2, 3) / 2;
};
const wrap = (x: number, m: number): number => ((x % m) + m) % m;

function parse(color: string): [number, number, number] {
  const c = color.trim();
  const m = /^#([0-9a-f]{6})$/i.exec(c);
  if (m) {
    const n = parseInt(m[1], 16);
    return [n >> 16, (n >> 8) & 255, n & 255];
  }
  const s = /^#([0-9a-f]{3})$/i.exec(c);
  if (s) return [0, 1, 2].map((k) => parseInt(s[1][k] + s[1][k], 16)) as [number, number, number];
  const r = /rgba?\(([^)]+)\)/.exec(c);
  if (r) {
    const [x, y, z] = r[1].split(/[ ,/]+/).map((v) => parseFloat(v));
    return [x || 0, y || 0, z || 0];
  }
  return [128, 128, 128];
}
const rgbCache = new Map<string, [number, number, number]>();
function rgbOf(c: string): [number, number, number] {
  let v = rgbCache.get(c);
  if (!v) rgbCache.set(c, (v = parse(c)));
  return v;
}
function rgba(color: string, a: number): string {
  const [r, g, b] = rgbOf(color);
  return `rgba(${r},${g},${b},${Math.max(0, Math.min(1, a)).toFixed(4)})`;
}
/** a → b by f, at alpha. */
function mix(a: string, b: string, f: number, alpha = 1): string {
  const x = rgbOf(a);
  const y = rgbOf(b);
  const k = clamp01(f);
  return `rgba(${Math.round(x[0] + (y[0] - x[0]) * k)},${Math.round(x[1] + (y[1] - x[1]) * k)},${Math.round(x[2] + (y[2] - x[2]) * k)},${Math.max(0, Math.min(1, alpha)).toFixed(4)})`;
}

function makeCanvas(w: number, h: number): AnyCanvas {
  return typeof OffscreenCanvas === 'function' ? new OffscreenCanvas(w, h) : Object.assign(document.createElement('canvas'), { width: w, height: h });
}

/** Everything that moves, worked out once; `draw(t)` then paints the frame at clip time t (360 × 640, the
 *  context already scaled by `scale`). */
export function clipPainter(i: ClipInput, scale = 3): { duration: number; draw: (g: Ctx, t: number) => void } {
  const C = i.colors;
  const V = i.vibe;
  const S = scale;
  /** Static lines are this wide (two device pixels) and sit on the pixel grid. */
  const HAIR = 2 / S;
  const snap = (v: number): number => Math.round(v * S) / S;
  /** A vertical bar of width w centred on x, edges on device pixels. */
  const vbar = (g: Ctx, x: number, w: number, y: number, h: number): void => {
    const wd = Math.max(1, Math.round(w * S));
    const xd = Math.round(x * S - wd / 2);
    g.fillRect(xd / S, y, wd / S, h);
  };
  const hbar = (g: Ctx, x: number, w: number, y: number, h: number): void => {
    const hd = Math.max(1, Math.round(h * S));
    const yd = Math.round(y * S - hd / 2);
    g.fillRect(x, yd / S, w, hd / S);
  };

  const beat = 60 / i.bpm;
  const intro = Math.max(0.8, i.hum.to - i.hum.from) + 0.35; // clip time where the beat starts
  const duration = intro + i.beat.duration;
  const musicEnd = intro + i.lead + i.loopLen;
  /** Clip time → take time (during the beat). */
  const takeAt = (t: number): number => i.loopStart + (t - intro - i.lead);
  /** Take time → clip time. */
  const clipAt = (s: number): number => intro + i.lead + (s - i.loopStart);

  const inLoop = (s: number): boolean => s >= i.loopStart - 0.02 && s < i.loopStart + i.loopLen;
  const notes = i.notes.filter((n) => n.start + n.duration > i.loopStart && n.start < i.loopStart + i.loopLen);
  const kicks = i.drums.filter((d) => d.kind === 'kick' && inLoop(d.time)).map((d) => clipAt(d.time)).sort((a, b) => a - b);
  const hats = i.drums.filter((d) => /hat|shaker|ride/.test(d.kind) && inLoop(d.time)).map((d) => clipAt(d.time)).sort((a, b) => a - b);
  const chords = [...i.chords].sort((a, b) => a.start - b.start);
  /** Index of the last hit at or before t (−1 if none). */
  const lastAt = (list: number[], t: number): number => {
    let lo = 0;
    let hi = list.length;
    while (lo < hi) {
      const m = (lo + hi) >> 1;
      if (list[m] <= t) lo = m + 1;
      else hi = m;
    }
    return lo - 1;
  };
  /** A hit envelope: a short eased attack, then an exponential fall; the last two hits overlap smoothly. */
  const env = (list: number[], t: number, decay: number, attack = 0.03): number => {
    const k = lastAt(list, t);
    let v = 0;
    for (let j = k; j >= Math.max(0, k - 1); j--) {
      const a = t - list[j];
      v = Math.max(v, a < attack ? smooth(a / attack) : Math.exp(-(a - attack) * decay));
    }
    return v;
  };

  // The roll: a fixed playhead, the melody slides past.
  const PX = 64;
  const HEAD = 112;
  const TOP = 176;
  const BOT = 480;
  const midis = notes.length ? notes.map((n) => n.midi) : [60, 72];
  let lo = Math.min(...midis) - 1.5;
  let hi = Math.max(...midis) + 1.5;
  if (hi - lo < 12) {
    const mid = (hi + lo) / 2;
    lo = mid - 6;
    hi = mid + 6;
  }
  const yOf = (m: number): number => BOT - ((m - lo) / (hi - lo)) * (BOT - TOP);
  const xOf = (s: number, now: number): number => HEAD + ((s - now) / beat) * PX;
  /** Seconds the roll has moved by clip time t: it eases into speed over the first 0.6 s, so the
   *  background's parallax never jumps. */
  const rolled = (t: number): number => {
    const u = t - intro;
    const r = 0.6;
    return u <= 0 ? 0 : u < r ? (u * u) / (2 * r) : u - r / 2;
  };
  const edge = (x: number, m = 36): number => smooth(x / m) * smooth((W - x) / m);
  const PH = V === 'soft' ? 15 : V === 'dark' ? 12 : V === 'dream' ? 14 : 13;

  // The ambient bits, the same in every frame.
  let seed = 7;
  const rnd = (): number => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const dust = Array.from({ length: V === 'soft' ? 40 : 30 }, () => ({ x: rnd() * W, y: rnd() * H, r: 0.45 + rnd() * 0.9, sp: 3 + rnd() * 7, ph: rnd() * 6, z: 0.15 + rnd() * 0.35 }));
  const rainFar = Array.from({ length: 64 }, () => ({ x: rnd() * (W + 60), y: rnd() * H, l: 6 + rnd() * 8, sp: 170 + rnd() * 70 }));
  const rainNear = Array.from({ length: 26 }, () => ({ x: rnd() * (W + 60), y: rnd() * H, l: 18 + rnd() * 16, sp: 420 + rnd() * 120 }));
  const blinds = Array.from({ length: 5 }, (_, k) => ({ x: k * 112 + rnd() * 40, w: 16 + rnd() * 26, a: 0.018 + rnd() * 0.02 }));
  const pads = Array.from({ length: 5 }, (_, k) => ({ x: 30 + k * 76 + rnd() * 30, y: 210 + rnd() * 250, r: 80 + rnd() * 60, ph: rnd() * 6, sq: 0.75 + rnd() * 0.25 }));
  const ripX = (k: number): number => 30 + wrap(k * 97.3 + 41, 300);
  const ripY = (k: number): number => 592 + wrap(k * 13.7, 32);

  // The hum line: the sung pitch over the intro (or the notes, joined, when there's no pitch track),
  // smoothed and resampled every 1.5 px so its taper and reveal are even.
  const humPts: { f: number; m: number }[] = [];
  const span = Math.max(0.1, i.hum.to - i.hum.from);
  if (i.pitch) {
    const { midi, hopSec } = i.pitch;
    for (let s = i.hum.from; s <= i.hum.to; s += hopSec) {
      const m = midi[Math.round(s / hopSec)];
      humPts.push({ f: (s - i.hum.from) / span, m: Number.isFinite(m) ? m : NaN });
    }
  } else {
    for (const n of i.notes) {
      if (n.start + n.duration < i.hum.from || n.start > i.hum.to) continue;
      humPts.push({ f: (n.start - i.hum.from) / span, m: n.midi }, { f: (n.start + n.duration - i.hum.from) / span, m: n.midi }, { f: (n.start + n.duration + 0.001 - i.hum.from) / span, m: NaN });
    }
  }
  const HX0 = 28;
  const HXW = 304;
  type HP = { x: number; y: number };
  const humSegs: HP[][] = [];
  {
    let raw: HP[] = [];
    const flush = (): void => {
      if (raw.length === 0) return;
      // Smooth (5-point average), then resample along x.
      const sm = raw.map((p, k) => {
        let s = 0;
        let n = 0;
        for (let j = Math.max(0, k - 2); j <= Math.min(raw.length - 1, k + 2); j++) {
          s += raw[j].y;
          n++;
        }
        return { x: p.x, y: s / n };
      });
      const out: HP[] = [];
      const x0 = sm[0].x;
      const x1 = sm[sm.length - 1].x;
      let j = 0;
      for (let x = x0; x <= x1 + 1e-6; x += 1.5) {
        while (j < sm.length - 2 && sm[j + 1].x < x) j++;
        const a = sm[j];
        const b = sm[Math.min(sm.length - 1, j + 1)];
        const f = b.x > a.x ? clamp01((x - a.x) / (b.x - a.x)) : 0;
        out.push({ x, y: a.y + (b.y - a.y) * f });
      }
      if (out.length === 0 || out[out.length - 1].x < x1 - 0.2) out.push(sm[sm.length - 1]);
      humSegs.push(out);
      raw = [];
    };
    for (const p of humPts) {
      if (!Number.isFinite(p.m)) {
        flush();
        continue;
      }
      raw.push({ x: HX0 + p.f * HXW, y: Math.min(BOT + 16, Math.max(TOP - 8, yOf(p.m))) });
    }
    flush();
  }

  // Textures, made once at device resolution.
  const SW = Math.round(W * S);
  const SH = Math.round(H * S);
  const backdrop = makeCanvas(SW, SH);
  {
    const b = backdrop.getContext('2d') as Ctx;
    b.scale(S, S);
    const top = V === 'cool' ? mix(C.bg, C.s2, 0.42) : V === 'soft' ? mix(C.bg, C.s2, 0.3) : V === 'dream' ? mix(C.bg, C.s2, 0.5) : mix(C.bg, C.s2, 0.18);
    const low = V === 'soft' ? mix(C.bg, C.accent, 0.07) : V === 'dream' ? mix(C.bg, C.note, 0.05) : V === 'cool' ? mix(C.bg, C.surface, 0.6) : mix(C.bg, C.surface, 0.5);
    const lg = b.createLinearGradient(0, 0, 0, H);
    lg.addColorStop(0, top);
    lg.addColorStop(0.45, C.bg);
    lg.addColorStop(1, low);
    b.fillStyle = lg;
    b.fillRect(0, 0, W, H);
    const vg = b.createRadialGradient(W / 2, H * 0.44, H * 0.24, W / 2, H * 0.48, H * 0.78);
    vg.addColorStop(0, 'rgba(0,0,0,0)');
    vg.addColorStop(1, `rgba(0,0,0,${V === 'dark' ? 0.5 : 0.36})`);
    b.fillStyle = vg;
    b.fillRect(0, 0, W, H);
  }
  /** Grain: one tile of fine noise (two device pixels a grain) laid over every frame, like the tooth of
   *  paper. It stays still on purpose: grain that changes each frame is noise the encoder can't
   *  predict, and it tripled the file size and pushed it far past the bitrate. */
  const GT = 256;
  const grainAmt = 0.7 * (V === 'soft' ? 0.085 : V === 'dark' ? 0.07 : 0.06);
  const grainTile: AnyCanvas = (() => {
    const c = makeCanvas(GT, GT);
    const x = c.getContext('2d') as Ctx;
    const img = x.createImageData(GT, GT);
    const d = img.data;
    for (let yy = 0; yy < GT; yy += 2) {
      for (let xx = 0; xx < GT; xx += 2) {
        const v = (rnd() + rnd() + rnd() - 1.5) / 1.5; // roughly gaussian, −1..1
        const lum = v > 0 ? 255 : 0;
        const a = Math.round(Math.min(1, Math.abs(v) * (v > 0 ? 1 : 0.7)) * grainAmt * 255 * 1.6);
        for (const [ox, oy] of [
          [0, 0],
          [1, 0],
          [0, 1],
          [1, 1],
        ]) {
          const o = ((yy + oy) * GT + xx + ox) * 4;
          d[o] = d[o + 1] = d[o + 2] = lum;
          d[o + 3] = a;
        }
      }
    }
    x.putImageData(img, 0, 0);
    return c;
  })();
  const patterns = new WeakMap<object, CanvasPattern | null>();

  /** The current chord (index), and when it began, at take time s. */
  const chordAt = (s: number): number => {
    let k = -1;
    for (let j = 0; j < chords.length; j++) if (chords[j].start <= s) k = j;
    return k;
  };

  function pill(g: Ctx, x: number, y: number, w: number, h: number): void {
    const r = Math.min(h / 2, w / 2);
    g.beginPath();
    g.moveTo(x + r, y);
    g.arcTo(x + w, y, x + w, y + h, r);
    g.arcTo(x + w, y + h, x, y + h, r);
    g.arcTo(x, y + h, x, y, r);
    g.arcTo(x, y, x + w, y, r);
    g.closePath();
  }

  /** A tapered stroke along pts (a brush line): pointed at the start, and at the end unless `open`. */
  function taper(g: Ctx, pts: HP[], w0: number, open: boolean): void {
    const n = pts.length;
    if (n === 0) return;
    if (n === 1) {
      g.beginPath();
      g.arc(pts[0].x, pts[0].y, w0 * 0.35, 0, Math.PI * 2);
      g.fill();
      return;
    }
    const L = new Float32Array(n);
    for (let k = 1; k < n; k++) L[k] = L[k - 1] + Math.hypot(pts[k].x - pts[k - 1].x, pts[k].y - pts[k - 1].y);
    const T = L[n - 1];
    const left: HP[] = [];
    const right: HP[] = [];
    for (let k = 0; k < n; k++) {
      const a = pts[Math.max(0, k - 1)];
      const b = pts[Math.min(n - 1, k + 1)];
      const dx = b.x - a.x;
      const dy = b.y - a.y;
      const len = Math.hypot(dx, dy) || 1;
      const nx = -dy / len;
      const ny = dx / len;
      const w = w0 * (0.12 + 0.88 * smooth(L[k] / 14)) * (open ? 1 : 0.12 + 0.88 * smooth((T - L[k]) / 14));
      left.push({ x: pts[k].x + (nx * w) / 2, y: pts[k].y + (ny * w) / 2 });
      right.push({ x: pts[k].x - (nx * w) / 2, y: pts[k].y - (ny * w) / 2 });
    }
    g.beginPath();
    g.moveTo(left[0].x, left[0].y);
    for (let k = 1; k < n; k++) g.lineTo(left[k].x, left[k].y);
    if (open) {
      const p = pts[n - 1];
      const a0 = Math.atan2(left[n - 1].y - p.y, left[n - 1].x - p.x);
      g.arc(p.x, p.y, w0 / 2, a0, a0 - Math.PI, true);
    }
    for (let k = n - 1; k >= 0; k--) g.lineTo(right[k].x, right[k].y);
    g.closePath();
    g.fill();
  }

  /** The far layer: the room each vibe sits in, drifting slower than the melody (parallax). */
  function room(g: Ctx, t: number, scroll: number, kickK: number): void {
    if (V === 'cool') {
      // Moonlight through blinds: slanted bands, a touch brighter on the kick.
      const slant = 0.42;
      const span = W + 260;
      for (const b of blinds) {
        const x0 = wrap(b.x - scroll * 0.06 - t * 1.5, span) - 130;
        g.fillStyle = rgba(C.line, b.a * (1 + 0.45 * kickK));
        g.beginPath();
        g.moveTo(x0, 0);
        g.lineTo(x0 + b.w, 0);
        g.lineTo(x0 + b.w + H * slant, H);
        g.lineTo(x0 + H * slant, H);
        g.closePath();
        g.fill();
      }
      // A faint floor line far off.
      g.fillStyle = rgba(C.keys, 0.05);
      hbar(g, 0, W, 508, HAIR);
    } else if (V === 'soft') {
      // A low sun (stepped, flat), and two hills drifting at their own depths.
      const sx = 292 - scroll * 0.012;
      const sy = 214 + 3 * Math.sin(t * 0.25);
      // Lit from above: a flat disc with a gentle top-to-bottom shade, a clean edge.
      const sun = g.createLinearGradient(0, sy - 70, 0, sy + 70);
      sun.addColorStop(0, rgba(C.accent, 0.12));
      sun.addColorStop(1, rgba(C.accent, 0.03));
      g.fillStyle = sun;
      g.beginPath();
      g.arc(sx, sy, 70, 0, Math.PI * 2);
      g.fill();
      const hill = (base: number, amp: number, k: number, off: number, fill: string): void => {
        g.fillStyle = fill;
        g.beginPath();
        g.moveTo(0, H);
        for (let x = 0; x <= W; x += 6) {
          const u = ((x + off) / W) * Math.PI * 2;
          g.lineTo(x, base - amp * (0.6 * Math.sin(u * k + 1.3) + 0.4 * Math.sin(u * (k + 1) + 0.4)));
        }
        g.lineTo(W, H);
        g.closePath();
        g.fill();
      };
      hill(498, 16, 1, scroll * 0.05, mix(C.bg, C.s2, 0.55, 0.6));
      hill(522, 10, 2, scroll * 0.12, mix(C.bg, C.surface, 0.9, 0.85));
    } else if (V === 'dream') {
      // Big pale pads, layered in flat steps; each takes a new colour as the chord changes.
      const s = takeAt(t);
      const ci = t > intro ? chordAt(s) : -1;
      const f = ci >= 0 ? smooth((s - chords[ci].start) / 0.9) : 1;
      const pal = [C.note, C.keys, C.accent];
      pads.forEach((p, k) => {
        const c1 = pal[(k + Math.max(0, ci)) % 3];
        const c0 = pal[(k + Math.max(0, ci - 1)) % 3];
        const lit = ci >= 0 && k === ci % pads.length ? f : ci >= 1 && k === (ci - 1) % pads.length ? 1 - f : 0;
        const r = p.r * (1 + 0.05 * Math.sin(t * 0.5 + p.ph)) * (t > intro ? 1 : 0.85) * (1 + 0.012 * kickK);
        const x = wrap(p.x + 16 * Math.sin(t * 0.16 + p.ph) - scroll * 0.04, W + 240) - 120;
        const y = p.y + 12 * Math.cos(t * 0.13 + p.ph);
        const a = 0.07 + 0.05 * lit;
        // Haze: dense in the middle, thinning to nothing at the rim (a pad, not a halo around anything).
        g.save();
        g.translate(x, y);
        g.rotate(p.ph);
        g.scale(1, p.sq);
        const hz = g.createRadialGradient(0, 0, 0, 0, 0, r);
        hz.addColorStop(0, mix(c0, c1, f, a));
        hz.addColorStop(0.55, mix(c0, c1, f, a * 0.55));
        hz.addColorStop(1, mix(c0, c1, f, 0));
        g.fillStyle = hz;
        g.beginPath();
        g.arc(0, 0, r, 0, Math.PI * 2);
        g.fill();
        g.restore();
      });
    } else {
      // Dark: the kick lifts the room from the floor; far rain, thin and slow.
      if (t > intro) {
        const lift = g.createLinearGradient(0, H, 0, H * 0.3);
        lift.addColorStop(0, rgba(C.s2, 0.6 * kickK));
        lift.addColorStop(1, rgba(C.s2, 0.12 * kickK));
        g.fillStyle = lift;
        g.fillRect(0, 0, W, H);
      }
      g.strokeStyle = rgba(C.line, 0.065);
      g.lineWidth = HAIR * 0.75;
      g.beginPath();
      for (const d of rainFar) {
        const y = wrap(d.y + t * d.sp, H + 30) - 15;
        const x = wrap(d.x - scroll * 0.03 - y * 0.08, W + 60) - 30;
        g.moveTo(x, y);
        g.lineTo(x - d.l * 0.08, y + d.l);
      }
      g.stroke();
    }
  }

  /** The near layer, over everything but the end card. */
  function weather(g: Ctx, t: number, scroll: number): void {
    if (V === 'dark') {
      g.strokeStyle = rgba(C.line, 0.13);
      g.lineWidth = HAIR * 1.1;
      g.lineCap = 'round';
      g.beginPath();
      for (const d of rainNear) {
        const y = wrap(d.y + t * d.sp, H + 60) - 30;
        const x = wrap(d.x - scroll * 0.2 - y * 0.1, W + 60) - 30;
        g.moveTo(x, y);
        g.lineTo(x - d.l * 0.1, y + d.l);
      }
      g.stroke();
      // Ripples on the floor, one for each hat.
      const k = lastAt(hats, t);
      g.lineWidth = HAIR * 0.75;
      for (let j = k; j >= 0 && j > k - 6; j--) {
        const a = t - hats[j];
        if (a > 1.3) break;
        const p = easeOut(a / 1.3);
        const rx = 3 + p * 20;
        g.strokeStyle = rgba(C.line, 0.14 * (1 - p));
        g.beginPath();
        g.ellipse(ripX(j), ripY(j), rx, rx * 0.2, 0, 0, Math.PI * 2);
        g.stroke();
      }
      return;
    }
    // Dust in the light, nearer than the melody: it drifts against it.
    const amt = V === 'soft' ? 1.1 : V === 'dream' ? 0.9 : 0.75;
    const col = V === 'dream' ? C.note : C.line;
    for (const d of dust) {
      const a = (0.1 + 0.08 * Math.sin(t * 2.2 + d.ph)) * amt;
      if (a <= 0.01) continue;
      const x = wrap(d.x - scroll * d.z + 4 * Math.sin(t * 0.4 + d.ph), W + 20) - 10;
      const y = wrap(d.y - t * d.sp, H);
      g.fillStyle = rgba(col, a);
      g.beginPath();
      g.arc(x, y, d.r, 0, Math.PI * 2);
      g.fill();
    }
  }

  /** The hum, drawn as it is heard: a tapered line with a soft wash under it and a dot at the pen. */
  function hum(g: Ctx, t: number): void {
    // The line is done by intro − 0.3; it eases away just as the beat comes in.
    const out = easeInOut((t - intro + 0.3) / 0.42);
    if (out >= 1) return;
    g.save();
    g.globalAlpha = 1 - out;
    g.translate(-20 * out, -6 * out);
    g.textAlign = 'left';
    g.fillStyle = C.muted;
    g.font = `400 12.5px ${SANS}`;
    g.fillText('what I hummed', HX0, TOP - 22);
    const reveal = HX0 + HXW * clamp01(t / Math.max(0.1, intro - 0.3));
    const WASH = 46;
    let pen: HP | null = null;
    for (const seg of humSegs) {
      if (seg[0].x > reveal) break;
      let pts = seg;
      let open = false;
      if (seg[seg.length - 1].x > reveal) {
        // Cut exactly at the pen, between samples.
        let k = 0;
        while (k < seg.length - 1 && seg[k + 1].x <= reveal) k++;
        const a = seg[k];
        const b = seg[Math.min(seg.length - 1, k + 1)];
        const f = b.x > a.x ? clamp01((reveal - a.x) / (b.x - a.x)) : 0;
        pts = seg.slice(0, k + 1);
        pts.push({ x: reveal, y: a.y + (b.y - a.y) * f });
        open = true;
        pen = pts[pts.length - 1];
      }
      // A soft ribbon under the line, following it down and fading.
      let y0 = Infinity;
      let y1 = -Infinity;
      for (const p of pts) {
        y0 = Math.min(y0, p.y);
        y1 = Math.max(y1, p.y);
      }
      const wash = g.createLinearGradient(0, y0, 0, y1 + WASH);
      wash.addColorStop(0, rgba(C.accent, V === 'dark' ? 0.08 : 0.12));
      wash.addColorStop(1, rgba(C.accent, 0));
      g.fillStyle = wash;
      g.beginPath();
      g.moveTo(pts[0].x, pts[0].y);
      for (const p of pts) g.lineTo(p.x, p.y);
      for (let k = pts.length - 1; k >= 0; k--) g.lineTo(pts[k].x, pts[k].y + WASH * (0.3 + 0.7 * smooth(Math.min(pts[k].x - pts[0].x, pts[pts.length - 1].x - pts[k].x) / 18)));
      g.closePath();
      g.fill();
      g.fillStyle = C.line;
      taper(g, pts, 2.8, open);
    }
    if (pen) {
      g.fillStyle = C.accent;
      g.beginPath();
      g.arc(pen.x, pen.y, 3.4, 0, Math.PI * 2);
      g.fill();
      g.fillStyle = C.bg;
      g.beginPath();
      g.arc(pen.x, pen.y, 1.2, 0, Math.PI * 2);
      g.fill();
    }
    g.restore();
  }

  /** One note pill: the part past the playhead is lit, the rest waits; a little light on top. */
  function notePill(g: Ctx, n: { midi: number; start: number; duration: number }, now: number): void {
    const x = xOf(n.start, now);
    const w = Math.max(10, (n.duration / beat) * PX - 6);
    const y = yOf(n.midi);
    if (x > W + 10 || x + w < -10) return;
    const age = now - n.start;
    const after = age - n.duration;
    const dim = V === 'dark';
    const top = y - PH / 2;
    const lab = w > 18 ? NAMES[((n.midi % 12) + 12) % 12] : '';
    const ea = edge(x + w / 2, 28);
    g.globalAlpha = ea * (dim ? 0.42 : 1);
    // Waiting.
    pill(g, x, top, w, PH);
    g.fillStyle = V === 'dream' ? rgba(C.surface, 0.7) : rgba(C.surface, 0.94);
    g.fill();
    g.strokeStyle = rgba(C.note, V === 'dream' ? 0.45 : 0.5);
    g.lineWidth = HAIR * 1.25;
    g.stroke();
    if (lab) {
      g.fillStyle = rgba(C.note, 0.8);
      g.fillText(lab, x + 6, y + 0.4);
    }
    // Sung: left of the playhead.
    if (x < HEAD) {
      const lit = after < 0 ? C.line : mix(C.line, C.note, smooth(after / 0.5));
      g.globalAlpha = ea * (dim ? (after < 0 ? 0.88 : 0.88 - 0.3 * smooth(after / 0.8)) : 1);
      g.save();
      g.beginPath();
      g.rect(x - 2, top - 2, HEAD - x + 2, PH + 4);
      g.clip();
      pill(g, x, top, w, PH);
      g.fillStyle = lit;
      g.fill();
      if (lab) {
        g.fillStyle = C.bg;
        g.fillText(lab, x + 6, y + 0.4);
      }
      g.restore();
    }
    // Inner shading: light from above, a breath of shade below.
    const sh = g.createLinearGradient(0, top, 0, top + PH);
    sh.addColorStop(0, 'rgba(255,255,255,0.16)');
    sh.addColorStop(0.45, 'rgba(255,255,255,0)');
    sh.addColorStop(1, 'rgba(0,0,0,0.14)');
    pill(g, x, top, w, PH);
    g.fillStyle = sh;
    g.fill();
    g.globalAlpha = 1;
  }

  /** What each vibe does around a note once it has started. */
  function noteMotion(g: Ctx, n: { midi: number; start: number; duration: number }, now: number): void {
    const age = now - n.start;
    if (age < 0) return;
    const x = xOf(n.start, now);
    const w = Math.max(10, (n.duration / beat) * PX - 6);
    const y = yOf(n.midi);
    if (V === 'cool' && age < 1.0) {
      g.lineWidth = HAIR;
      for (const [d, a0] of [
        [0, 0.42],
        [0.14, 0.22],
      ]) {
        const a = age - d;
        if (a < 0 || a > 0.86) continue;
        const p = a / 0.86;
        g.strokeStyle = rgba(C.line, a0 * Math.pow(1 - p, 1.6));
        g.beginPath();
        g.arc(Math.max(x, HEAD), y, 8 + easeOut(p) * 30, 0, Math.PI * 2);
        g.stroke();
      }
    }
    if (V === 'soft' && age < 1.2) {
      const p = age / 1.2;
      g.fillStyle = rgba(C.accent, 0.13 * (1 - p) * (1 - p));
      g.beginPath();
      g.arc(Math.max(x, HEAD) + 4, y, 9 + easeOut(p) * 24, 0, Math.PI * 2);
      g.fill();
      g.fillStyle = rgba(C.keys, 0.1 * (1 - p));
      g.beginPath();
      g.arc(Math.max(x, HEAD) + 4, y, 7 + easeOut(p, 4) * 12, 0, Math.PI * 2);
      g.fill();
    }
    if (V === 'dream') {
      const gap = 0.75 * beat; // the voice echo's own delay
      for (let k = 1; k <= 3; k++) {
        const ea = age - k * gap * 0.5;
        if (ea < 0 || ea > 1.8) continue;
        const p = ea / 1.8;
        g.fillStyle = rgba(C.note, (0.2 / k) * (1 - p) * (1 - p) * edge(x + k * 10));
        pill(g, x + k * 10, y - PH / 2 - easeOut(p) * 30 - k * 4, w, PH);
        g.fill();
      }
    }
    if (V === 'dark') {
      const tail = Math.min(170, age * 90, Math.max(0, HEAD - (x + w)));
      if (tail > 1) {
        const tg = g.createLinearGradient(x + w - 4, 0, x + w + tail, 0);
        tg.addColorStop(0, rgba(C.note, 0.32));
        tg.addColorStop(1, rgba(C.note, 0));
        g.fillStyle = tg;
        hbar(g, x + w - 4, tail + 4, y, HAIR);
      }
    }
  }

  function roll(g: Ctx, t: number, kickK: number): void {
    const now = takeAt(t);
    const beats = (now - i.firstBeat) / beat;
    const inA = easeOut((t - intro + 0.1) / 0.45);
    g.save();
    g.globalAlpha = inA;
    g.translate(18 * (1 - inA), 0);
    const sc = V === 'cool' ? 1 + 0.02 * kickK : V === 'dream' ? 1 + 0.007 * kickK : 1;
    g.translate(HEAD, (TOP + BOT) / 2);
    g.scale(sc, sc);
    g.translate(-HEAD, -(TOP + BOT) / 2);

    // Beat lines (the hats make them tick in Cool), fading at the edges.
    const hatK = V === 'cool' ? env(hats, t, 13, 0.015) : 0;
    for (let b = Math.floor(beats) - 3; b < beats + 6; b++) {
      const x = HEAD + (b - beats) * PX;
      if (x < 0 || x > W) continue;
      const base = 0.05 + 0.07 * hatK;
      g.fillStyle = rgba(C.line, (b % 4 === 0 ? base * 1.9 : base) * edge(x));
      g.fillRect(x - HAIR / 2, TOP - 18, HAIR, BOT - TOP + 36);
    }
    // Chord names along the top, each over a thin span; the one playing is lit and fills as it goes.
    g.font = `600 15px ${SERIF}`;
    g.textAlign = 'left';
    g.textBaseline = 'alphabetic';
    const yb = snap(TOP - 23);
    chords.forEach((c, j) => {
      const x0 = xOf(c.start, now);
      const x1 = xOf(c.start + c.duration, now);
      if (x1 < -10 || x0 > W) return;
      const lit = now >= c.start && now < c.start + c.duration;
      const sinceOn = now - c.start;
      // The chord playing stays in view at the left until the next one pushes it out.
      let tx = x0 + 4;
      if (lit) {
        const next = j + 1 < chords.length ? xOf(chords[j + 1].start, now) + 4 : Infinity;
        tx = Math.min(Math.max(tx, 12), next - g.measureText(c.name).width - 12);
      }
      g.globalAlpha = inA * (lit ? 1 : edge(tx + 10, 40));
      g.fillStyle = lit ? mix(C.muted, C.accent, smooth(sinceOn / 0.25)) : rgba(C.muted, 0.8);
      g.fillText(c.name, tx, TOP - 30);
      const sx = Math.max(-10, x0 + 4);
      const ex = Math.min(W + 10, x1 - 4);
      if (ex > sx) {
        g.fillStyle = rgba(C.muted, 0.2);
        g.fillRect(sx, yb - HAIR / 2, ex - sx, HAIR);
        if (lit) {
          g.fillStyle = rgba(C.accent, 0.75);
          g.fillRect(sx, yb - HAIR / 2, Math.max(0, Math.min(ex, HEAD) - sx), HAIR);
        }
      }
    });
    g.globalAlpha = inA;
    // The playhead: a crisp line that fades at both ends, with a small bead on top.
    const ph = g.createLinearGradient(0, TOP - 20, 0, BOT + 20);
    ph.addColorStop(0, rgba(C.accent, 0));
    ph.addColorStop(0.12, rgba(C.accent, 0.95));
    ph.addColorStop(0.88, rgba(C.accent, 0.95));
    ph.addColorStop(1, rgba(C.accent, 0));
    g.fillStyle = ph;
    vbar(g, HEAD, 4 / 3, TOP - 20, BOT - TOP + 40);

    for (const n of notes) {
      const x = xOf(n.start, now);
      if (x > W + 10 || x < -260) continue;
      noteMotion(g, n, now);
    }
    g.font = `600 8.5px ${SANS}`;
    g.textBaseline = 'middle';
    for (const n of notes) notePill(g, n, now);
    g.textBaseline = 'alphabetic';
    g.globalAlpha = inA;
    g.fillStyle = C.accent;
    g.beginPath();
    g.arc(HEAD, TOP - 14, 2.4, 0, Math.PI * 2);
    g.fill();
    g.restore();

    if (V === 'soft') {
      // Six strings, plucked one at a time on the eighths: a damped standing wave on each.
      const order = [0, 3, 2, 4, 1, 4, 2, 5];
      const eighth = beat / 2;
      const k8 = Math.floor((now - i.firstBeat) / eighth);
      const gauge = [1.7, 1.45, 1.25, 1.0, 0.85, 0.7];
      for (let s = 0; s < 6; s++) {
        let amp = 0;
        let ph = 0;
        for (let back = 0; back < 8; back++) {
          const k = k8 - back;
          if (order[((k % 8) + 8) % 8] !== s) continue;
          const a = now - (i.firstBeat + k * eighth);
          if (a < 0 || t < intro) continue;
          amp = 3.2 * Math.exp(-a * 4.5) * smooth(a / 0.02);
          ph = a;
          break;
        }
        const y = snap(530 + s * 9.5);
        const lw = Math.max(1, Math.round(gauge[s] * S * 0.75)) / S;
        g.globalAlpha = inA;
        g.strokeStyle = mix(C.keys, C.line, amp * 0.12, 0.26 + amp * 0.07);
        g.fillStyle = g.strokeStyle;
        if (amp < 0.05) {
          hbar(g, 28, 304, y, lw);
        } else {
          g.lineWidth = lw;
          g.lineCap = 'round';
          g.beginPath();
          const hz = 7 + s * 0.8;
          for (let x = 28; x <= 332; x += 3) {
            const f = (x - 28) / 304;
            const yy = y + amp * (Math.sin(f * Math.PI) * Math.cos(ph * hz * Math.PI * 2) + 0.3 * Math.sin(f * Math.PI * 2) * Math.cos(ph * hz * 2 * Math.PI * 2 + s));
            if (x === 28) g.moveTo(x, yy);
            else g.lineTo(x, yy);
          }
          g.stroke();
        }
      }
      // The bridge and nut: two small posts.
      g.fillStyle = rgba(C.keys, 0.3);
      vbar(g, 26, HAIR * 1.5, 525, 57);
      vbar(g, 334, HAIR * 1.5, 525, 57);
      g.globalAlpha = 1;
    } else {
      // Four beat dots; the one just played lights and settles back.
      const b = Math.floor(beats);
      const bIn = wrap(b, 4);
      const playing = t > intro && t < musicEnd + 0.2;
      for (let k = 0; k < 4; k++) {
        const ageB = beats - (b - wrap(bIn - k, 4));
        const lit = playing ? Math.exp(-ageB * 1.6) : 0;
        g.globalAlpha = inA;
        g.fillStyle = mix(C.muted, C.accent, lit, 0.35 + 0.65 * lit);
        g.beginPath();
        g.arc(W / 2 - 27 + k * 18, 548, 2.5 + 1.2 * lit, 0, Math.PI * 2);
        g.fill();
      }
      g.globalAlpha = 1;
    }
  }

  function endCard(g: Ctx, t: number): void {
    const e = t - musicEnd;
    if (e <= -0.6) return;
    const a = smooth((e + 0.6) / 0.9);
    g.globalAlpha = a;
    g.drawImage(backdrop as CanvasImageSource, 0, 0, W, H);
    g.globalAlpha = 1;
    const cx = W / 2;
    const cy = 254;
    // A record, settling in, its label turning slowly.
    const rin = easeOut((e + 0.25) / 1.2, 5);
    if (rin > 0) {
      g.save();
      g.globalAlpha = rin;
      g.translate(cx, cy);
      g.scale(0.9 + 0.1 * rin, 0.9 + 0.1 * rin);
      g.fillStyle = mix(C.bg, C.surface, 0.9);
      g.beginPath();
      g.arc(0, 0, 54, 0, Math.PI * 2);
      g.fill();
      g.lineWidth = HAIR * 0.5;
      for (let k = 0; k <= 10; k++) {
        const r = 26 + k * 2.6;
        g.strokeStyle = rgba(C.line, k % 3 === 0 ? 0.05 : 0.03);
        g.beginPath();
        g.arc(0, 0, r, 0, Math.PI * 2);
        g.stroke();
      }
      // Light on the grooves: two still wedges.
      g.fillStyle = rgba(C.line, 0.04);
      for (const a0 of [-0.9, Math.PI - 0.9]) {
        g.beginPath();
        g.moveTo(0, 0);
        g.arc(0, 0, 53, a0, a0 + 0.42);
        g.closePath();
        g.fill();
      }
      const spin = e * 0.9;
      g.rotate(spin);
      g.fillStyle = C.accent;
      g.beginPath();
      g.arc(0, 0, 20, 0, Math.PI * 2);
      g.fill();
      // Two printed lines on the label, opposite each other, so the turning shows.
      g.strokeStyle = rgba(C.bg, 0.28);
      g.lineWidth = HAIR;
      g.lineCap = 'round';
      for (const a0 of [0, Math.PI]) {
        g.beginPath();
        g.arc(0, 0, 13.5, a0 - 0.55, a0 + 0.55);
        g.stroke();
      }
      g.fillStyle = C.bg;
      g.beginPath();
      g.arc(0, 0, 2, 0, Math.PI * 2);
      g.fill();
      g.restore();
      // A thin ring draws itself around, then breathes on the beat.
      const sweep = easeInOut((e - 0.05) / 1.3);
      if (sweep > 0) {
        const pulse = Math.pow(Math.max(0, Math.cos((Math.PI * Math.max(0, e - 1.2)) / beat)), 8) * smooth((e - 1.2) / 0.5);
        g.strokeStyle = rgba(C.accent, 0.3 + 0.15 * pulse);
        g.lineWidth = HAIR;
        g.beginPath();
        g.arc(cx, cy, 66 + 2 * pulse, -Math.PI / 2, -Math.PI / 2 + sweep * Math.PI * 2);
        g.stroke();
      }
    }
    const wa = easeOut((e - 0.15) / 0.9);
    if (wa > 0) {
      g.globalAlpha = wa;
      wordmark(g, C, W / 2, 360 + 8 * (1 - wa), 32, 1, 'center');
    }
    const ta = easeOut((e - 0.45) / 0.9);
    if (ta > 0) {
      g.globalAlpha = ta;
      g.textAlign = 'center';
      g.fillStyle = C.muted;
      g.font = `400 14px ${SANS}`;
      g.fillText('hum anything  →  lo-fi beat', W / 2, 394 + 6 * (1 - ta));
    }
    g.globalAlpha = 1;
    g.textAlign = 'left';
  }

  function grain(g: Ctx): void {
    let p = patterns.get(g);
    if (p === undefined) patterns.set(g, (p = g.createPattern(grainTile as CanvasImageSource, 'repeat')));
    if (!p) return;
    g.save();
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.fillStyle = p;
    g.fillRect(0, 0, SW, SH);
    g.restore();
  }

  return {
    duration,
    draw(g, t) {
      g.globalAlpha = 1;
      g.globalCompositeOperation = 'source-over';
      g.drawImage(backdrop as CanvasImageSource, 0, 0, W, H);
      const kickK = env(kicks, t, V === 'dark' ? 2.2 : 6.5);
      const scroll = rolled(t) * (PX / beat) + t * 4;
      room(g, t, scroll, kickK);

      // The name.
      g.textAlign = 'left';
      g.textBaseline = 'alphabetic';
      g.fillStyle = C.line;
      g.font = `600 26px ${SERIF}`;
      g.fillText(fit(g, i.name, 304), 28, 66);
      g.fillStyle = C.muted;
      g.font = `400 12.5px ${SANS}`;
      g.fillText(i.sub, 28, 90);

      if (t < intro + 0.15) hum(g, t);
      if (t > intro - 0.1 && t < musicEnd + 0.8) roll(g, t, kickK);
      weather(g, t, scroll);
      if (i.mark && t < musicEnd) wordmark(g, C, 336, 618, 12, 0.38, 'right');
      endCard(g, t);
      grain(g);
    },
  };
}

function fit(g: Ctx, s: string, max: number): string {
  if (g.measureText(s).width <= max) return s;
  let t = s;
  while (t.length > 1 && g.measureText(`${t}…`).width > max) t = t.slice(0, -1);
  return `${t.trimEnd()}…`;
}

/** "lo-fi your life": upright then italic, in the accent's company. */
function wordmark(g: Ctx, C: ClipColors, x: number, y: number, size: number, alpha: number, align: 'right' | 'center'): void {
  g.textAlign = 'left';
  g.font = `600 ${size}px ${SERIF}`;
  const w1 = g.measureText('lo-fi ').width;
  g.font = `italic 400 ${size}px ${SERIF}`;
  const w2 = g.measureText('your life').width;
  const x0 = align === 'right' ? x - w1 - w2 : x - (w1 + w2) / 2;
  g.font = `600 ${size}px ${SERIF}`;
  g.fillStyle = rgba(C.line, alpha);
  g.fillText('lo-fi ', x0, y);
  g.font = `italic 400 ${size}px ${SERIF}`;
  g.fillStyle = align === 'center' ? C.accent : rgba(C.line, alpha);
  g.fillText('your life', x0 + w1, y);
}

/** The clip's sound: the hum alone, then the beat. */
function clipAudio(i: ClipInput, duration: number): { rate: number; ch: Float32Array[] } {
  const rate = i.beat.sampleRate;
  const len = Math.ceil(duration * rate);
  const ch = [new Float32Array(len), new Float32Array(len)];
  const { samples, sampleRate, from, to } = i.hum;
  const n = Math.floor((to - from) * rate);
  const fadeIn = 0.04 * rate;
  const fadeOut = 0.25 * rate;
  const at = Math.round(0.1 * rate);
  for (let k = 0; k < n && at + k < len; k++) {
    const p = (from + k / rate) * sampleRate;
    const j = Math.floor(p);
    const f = p - j;
    const v = (samples[j] ?? 0) * (1 - f) + (samples[j + 1] ?? 0) * f;
    const env = Math.min(1, k / fadeIn, (n - k) / fadeOut);
    ch[0][at + k] = v * env;
    ch[1][at + k] = v * env;
  }
  // The dry hum is quieter than a mix: bring it up to sit near the beat.
  let peak = 0;
  for (let k = 0; k < n; k++) peak = Math.max(peak, Math.abs(ch[0][at + k] ?? 0));
  const gain = peak > 0 ? Math.min(4, 0.7 / peak) : 1;
  for (let k = 0; k < n; k++) {
    ch[0][at + k] *= gain;
    ch[1][at + k] *= gain;
  }
  const start = Math.round((duration - i.beat.duration) * rate);
  for (let c = 0; c < 2; c++) {
    const src = i.beat.getChannelData(Math.min(c, i.beat.numberOfChannels - 1));
    ch[c].set(src.subarray(0, len - start), start);
  }
  return { rate, ch };
}

/** 1080p where the phone can encode it (High, Main, then Baseline at level 4.0), else 720p. */
async function pickVideo(maxScale: number): Promise<{ cfg: VideoEncoderConfig; scale: number }> {
  const tries: [number, string[], number][] = [
    [3, ['avc1.640028', 'avc1.4d0028', 'avc1.420028'], 6_000_000], // ~12 MB for 20 s: under chat apps' 16 MB limit
    [2, ['avc1.42001f', 'avc1.4d0028', 'avc1.640028', 'avc1.42e01f'], 4_500_000],
  ];
  for (const [scale, codecs, bitrate] of tries) {
    if (scale > maxScale) continue;
    for (const codec of codecs) {
      const cfg: VideoEncoderConfig = { codec, width: W * scale, height: H * scale, bitrate, framerate: FPS, avc: { format: 'avc' } };
      if ((await VideoEncoder.isConfigSupported(cfg).catch(() => null))?.supported) return { cfg, scale };
    }
  }
  throw new Error("this phone can't make videos");
}
async function pickAudio(rate: number): Promise<{ cfg: AudioEncoderConfig; codec: 'aac' | 'opus' }> {
  const aac: AudioEncoderConfig = { codec: 'mp4a.40.2', sampleRate: rate, numberOfChannels: 2, bitrate: 160_000 };
  if ((await AudioEncoder.isConfigSupported(aac).catch(() => null))?.supported) return { cfg: aac, codec: 'aac' };
  const opus: AudioEncoderConfig = { codec: 'opus', sampleRate: 48000, numberOfChannels: 2, bitrate: 160_000 };
  if ((await AudioEncoder.isConfigSupported(opus).catch(() => null))?.supported) return { cfg: opus, codec: 'opus' };
  throw new Error("this phone can't make videos");
}

function resample(ch: Float32Array[], from: number, to: number): Float32Array[] {
  if (from === to) return ch;
  return ch.map((c) => {
    const n = Math.floor((c.length * to) / from);
    const out = new Float32Array(n);
    for (let k = 0; k < n; k++) {
      const p = (k * from) / to;
      const j = Math.floor(p);
      const f = p - j;
      out[k] = (c[j] ?? 0) * (1 - f) + (c[j + 1] ?? 0) * f;
    }
    return out;
  });
}

const breathe = (): Promise<void> => new Promise((r) => setTimeout(r));

/** Make the MP4. `progress` goes 0 → 1. */
export async function makeClip(i: ClipInput, progress?: (f: number) => void): Promise<Blob> {
  if (!canMakeClip()) throw new Error("this phone can't make videos");
  await Promise.all(['600 26px Fraunces', 'italic 400 26px Fraunces'].map((f) => document.fonts?.load(f).catch(() => undefined)));
  const picked = await pickVideo(3);
  try {
    return await encodeClip(i, picked, progress);
  } catch (e) {
    // Some phones say yes to 1080p and then fail while encoding: try again at 720p.
    if (picked.scale === 2) throw e;
    return encodeClip(i, await pickVideo(2), progress);
  }
}

async function encodeClip(i: ClipInput, picked: { cfg: VideoEncoderConfig; scale: number }, progress?: (f: number) => void): Promise<Blob> {
  const { Muxer, ArrayBufferTarget } = await import('mp4-muxer');
  const { cfg: vcfg, scale } = picked;
  const painter = clipPainter(i, scale);
  const audio = clipAudio(i, painter.duration);
  const { cfg: acfg, codec: acodec } = await pickAudio(audio.rate);
  const pcm = resample(audio.ch, audio.rate, acfg.sampleRate);
  const VW = W * scale;
  const VH = H * scale;

  const muxer = new Muxer({
    target: new ArrayBufferTarget(),
    video: { codec: 'avc', width: VW, height: VH, frameRate: FPS },
    audio: { codec: acodec, numberOfChannels: 2, sampleRate: acfg.sampleRate },
    fastStart: 'in-memory',
    firstTimestampBehavior: 'offset',
  });
  let failed: unknown = null;
  const venc = new VideoEncoder({ output: (c, m) => muxer.addVideoChunk(c, m), error: (e) => (failed = e) });
  venc.configure(vcfg);
  const aenc = new AudioEncoder({ output: (c, m) => muxer.addAudioChunk(c, m), error: (e) => (failed = e) });
  aenc.configure(acfg);

  try {
    // The sound first (quick), then the pictures.
    const BLOCK = 1024;
    const sr = acfg.sampleRate;
    for (let k = 0; k < pcm[0].length; k += BLOCK) {
      const n = Math.min(BLOCK, pcm[0].length - k);
      const data = new Float32Array(n * 2);
      data.set(pcm[0].subarray(k, k + n), 0);
      data.set(pcm[1].subarray(k, k + n), n);
      const ad = new AudioData({ format: 'f32-planar', sampleRate: sr, numberOfFrames: n, numberOfChannels: 2, timestamp: Math.round((k / sr) * 1e6), data });
      aenc.encode(ad);
      ad.close();
    }

    const canvas = makeCanvas(VW, VH);
    const g = canvas.getContext('2d', { alpha: false }) as Ctx | null;
    if (!g) throw new Error("couldn't draw the video");
    g.imageSmoothingQuality = 'high';
    g.scale(scale, scale);
    const frames = Math.ceil(painter.duration * FPS);
    for (let f = 0; f < frames; f++) {
      if (failed) throw failed;
      painter.draw(g, f / FPS);
      const vf = new VideoFrame(canvas, { timestamp: Math.round((f / FPS) * 1e6), duration: Math.round(1e6 / FPS) });
      venc.encode(vf, { keyFrame: f % (FPS * 4) === 0 });
      vf.close();
      if (venc.encodeQueueSize > 6 || f % 8 === 7) {
        progress?.(f / frames);
        while (venc.encodeQueueSize > 6) await new Promise((r) => setTimeout(r, 5));
        await breathe();
      }
    }
    await Promise.all([venc.flush(), aenc.flush()]);
    if (failed) throw failed;
  } finally {
    if (venc.state !== 'closed') venc.close();
    if (aenc.state !== 'closed') aenc.close();
  }
  muxer.finalize();
  progress?.(1);
  return new Blob([muxer.target.buffer], { type: 'video/mp4' });
}
