/**
 * The share clip: a 9:16 MP4 of an idea. First the hum as it was sung (a thin line drawn as it is
 * heard), then the beat with the melody sliding past a playhead, then an end card with the name.
 * Each vibe moves in its own way, on the drums you hear:
 *   Cool   the melody breathes on the kick; each note sends out a ring; beat lines tick with the hats.
 *   Soft   six strings along the bottom, plucked on the picking; notes open up warmly.
 *   Dream  every note leaves echoes that drift up and fade; big pale pads change with the chords.
 *   Dark   rain; the kick lifts the room; notes come in dim and leave a long thin tail.
 *
 * Frames are drawn on a canvas and pressed with WebCodecs (H.264 + AAC, or Opus where AAC can't be
 * made) into an MP4 with mp4-muxer, faster than real time.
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
const SCALE = 2; // 720 × 1280
const FPS = 30;
const SERIF = 'Fraunces, Georgia, serif';
const SANS = 'system-ui, -apple-system, "Segoe UI", Roboto, sans-serif';
const NAMES = ['C', 'C♯', 'D', 'D♯', 'E', 'F', 'F♯', 'G', 'G♯', 'A', 'A♯', 'B'];

const ease = (x: number): number => 1 - Math.pow(1 - Math.min(1, Math.max(0, x)), 3);
function rgba(color: string, a: number): string {
  const c = color.trim();
  const m = /^#([0-9a-f]{6})$/i.exec(c);
  if (m) {
    const n = parseInt(m[1], 16);
    return `rgba(${n >> 16},${(n >> 8) & 255},${n & 255},${a})`;
  }
  const r = /rgba?\(([^)]+)\)/.exec(c);
  if (r) {
    const [x, y, z] = r[1].split(',').map((s) => s.trim());
    return `rgba(${x},${y},${z},${a})`;
  }
  return c;
}

/** Everything that moves, worked out once; `draw(t)` then paints the frame at clip time t. */
export function clipPainter(i: ClipInput): { duration: number; draw: (g: CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D, t: number) => void } {
  const C = i.colors;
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
  const kicks = i.drums.filter((d) => d.kind === 'kick' && inLoop(d.time)).map((d) => clipAt(d.time));
  const hats = i.drums.filter((d) => /hat|shaker|ride/.test(d.kind) && inLoop(d.time)).map((d) => clipAt(d.time));
  const since = (list: number[], t: number): number => {
    let best = 99;
    for (const x of list) {
      if (x > t) break;
      best = t - x;
    }
    return best;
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

  // The ambient bits, the same in every frame.
  let seed = 7;
  const rnd = (): number => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const dust = Array.from({ length: 46 }, () => ({ x: rnd() * W, y: rnd() * H, r: 0.5 + rnd() * 1.1, sp: 2 + rnd() * 6, ph: rnd() * 6 }));
  const rain = Array.from({ length: 70 }, () => ({ x: rnd() * W, y: rnd() * H, l: 10 + rnd() * 18, sp: 260 + rnd() * 160 }));
  const pads = Array.from({ length: 4 }, (_, k) => ({ x: 60 + k * 80 + rnd() * 30, y: 230 + rnd() * 210, r: 70 + rnd() * 60, ph: rnd() * 6 }));

  // The hum line: the sung pitch over the intro (or the notes, joined, when there's no pitch track).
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

  return {
    duration,
    draw(g, t) {
      const now = takeAt(t);
      const beats = (now - i.firstBeat) / beat;
      g.fillStyle = C.bg;
      g.fillRect(0, 0, W, H);
      const kickK = Math.exp(-since(kicks, t) * (i.vibe === 'dark' ? 2.2 : 7));

      if (i.vibe === 'dark' && t > intro) {
        g.fillStyle = rgba(C.s2, 0.55 * kickK);
        g.fillRect(0, 0, W, H);
      }
      if (i.vibe === 'dream') {
        const ci = Math.max(0, i.chords.findIndex((c) => now >= c.start && now < c.start + c.duration));
        pads.forEach((p, k) => {
          const r = p.r * (1 + 0.06 * Math.sin(t * 0.6 + p.ph)) * (t > intro ? 1 : 0.7);
          g.fillStyle = rgba(k % 2 ? C.keys : C.note, 0.045 + (k === ci % 4 && t > intro ? 0.03 : 0));
          g.beginPath();
          g.arc(p.x + 14 * Math.sin(t * 0.2 + p.ph), p.y + 10 * Math.cos(t * 0.17 + p.ph), r, 0, 7);
          g.fill();
        });
      }

      // The name.
      g.textAlign = 'left';
      g.fillStyle = C.line;
      g.font = `600 26px ${SERIF}`;
      g.fillText(fit(g, i.name, 304), 28, 66);
      g.fillStyle = C.muted;
      g.font = `400 12.5px ${SANS}`;
      g.fillText(i.sub, 28, 90);

      if (t < intro + 0.35) {
        // The hum, drawn as it is heard.
        g.globalAlpha = t < intro ? 1 : Math.max(0, 1 - (t - intro) / 0.35);
        g.fillStyle = C.muted;
        g.font = `400 12.5px ${SANS}`;
        g.fillText('what I hummed', 28, TOP - 22);
        const reveal = Math.min(1, t / Math.max(0.1, intro - 0.3));
        g.strokeStyle = C.line;
        g.lineWidth = 2.2;
        g.lineCap = 'round';
        g.lineJoin = 'round';
        g.beginPath();
        let pen = false;
        for (const p of humPts) {
          if (p.f > reveal) break;
          if (!Number.isFinite(p.m)) {
            pen = false;
            continue;
          }
          const x = 28 + p.f * 304;
          const y = yOf(p.m);
          if (pen) g.lineTo(x, y);
          else g.moveTo(x, y);
          pen = true;
        }
        g.stroke();
        g.globalAlpha = 1;
      }

      if (t > intro - 0.05 && t < musicEnd + 0.8) {
        const inA = ease((t - intro) / 0.45);
        g.save();
        g.globalAlpha = inA;
        const sc = i.vibe === 'cool' ? 1 + 0.022 * kickK : i.vibe === 'dream' ? 1 + 0.008 * kickK : 1;
        g.translate(W / 2, (TOP + BOT) / 2);
        g.scale(sc, sc);
        g.translate(-W / 2, -(TOP + BOT) / 2);

        // Beat lines (the hats make them tick in Cool).
        const hatA = i.vibe === 'cool' ? 0.05 + 0.07 * Math.exp(-since(hats, t) * 14) : 0.05;
        for (let b = Math.floor(beats) - 3; b < beats + 6; b++) {
          const x = HEAD + (b - beats) * PX;
          if (x < 0 || x > W) continue;
          g.fillStyle = rgba(C.line, b % 4 === 0 ? hatA * 1.8 : hatA);
          g.fillRect(x, TOP - 18, 1, BOT - TOP + 36);
        }
        // Chord names along the top; the one playing is lit.
        g.font = `600 15px ${SERIF}`;
        for (const c of i.chords) {
          const x = xOf(c.start, now) + 4;
          if (x < -40 || x > W) continue;
          const lit = now >= c.start && now < c.start + c.duration;
          g.fillStyle = lit ? C.accent : rgba(C.muted, 0.8);
          g.fillText(c.name, x, TOP - 30);
        }
        g.fillStyle = rgba(C.accent, 0.9);
        g.fillRect(HEAD - 1, TOP - 20, 2, BOT - TOP + 40);

        for (const n of notes) {
          const x = xOf(n.start, now);
          const w = Math.max(10, (n.duration / beat) * PX - 6);
          const y = yOf(n.midi);
          if (x > W + 10 || x + w < -200) continue;
          const age = now - n.start;
          const on = age >= 0 && age < n.duration;
          const done = age >= n.duration;
          if (age >= 0) {
            if (i.vibe === 'cool' && age < 0.7) {
              g.strokeStyle = rgba(C.line, 0.5 * (1 - age / 0.7));
              g.lineWidth = 1.2;
              g.beginPath();
              g.arc(Math.max(x, HEAD), y, 9 + age * 34, 0, 7);
              g.stroke();
            }
            if (i.vibe === 'soft' && age < 1.1) {
              g.fillStyle = rgba(C.accent, 0.16 * (1 - age / 1.1));
              g.beginPath();
              g.arc(Math.max(x, HEAD) + 6, y, 10 + ease(age / 1.1) * 26, 0, 7);
              g.fill();
            }
            if (i.vibe === 'dream') {
              const gap = 0.75 * beat; // the voice echo's own delay
              for (let k = 1; k <= 3; k++) {
                const ea = age - k * gap * 0.5;
                if (ea < 0 || ea > 1.6) continue;
                g.fillStyle = rgba(C.note, (0.22 / k) * (1 - ea / 1.6));
                pill(g, x + k * 10, y - 7 - ea * 26 - k * 4, w, 14);
                g.fill();
              }
            }
            if (i.vibe === 'dark') {
              const tail = Math.min(160, age * 90, Math.max(0, HEAD - (x + w)));
              g.fillStyle = rgba(C.note, 0.25);
              g.fillRect(x + w - 4, y - 0.5, tail, 1);
            }
          }
          const a = i.vibe === 'dark' ? (on ? 0.85 : done ? 0.55 : 0.35) : 1;
          g.globalAlpha = inA * a;
          pill(g, x, y - 7, w, 14);
          const fill = on ? C.line : done ? C.note : null;
          if (fill) {
            g.fillStyle = fill;
            g.fill();
          } else {
            g.fillStyle = rgba(C.surface, 0.9);
            g.fill();
            g.strokeStyle = rgba(C.note, 0.55);
            g.lineWidth = 1.4;
            g.stroke();
          }
          if (w > 18) {
            g.fillStyle = fill ? C.bg : rgba(C.note, 0.8);
            g.font = `500 9px ${SANS}`;
            g.fillText(NAMES[((n.midi % 12) + 12) % 12], x + 6, y + 3.2);
          }
          g.globalAlpha = inA;
        }
        g.restore();

        if (i.vibe === 'soft') {
          // Six strings, plucked one at a time on the eighths.
          const order = [0, 3, 2, 4, 1, 4, 2, 5];
          const eighth = beat / 2;
          const k8 = Math.floor((now - i.firstBeat) / eighth);
          for (let s = 0; s < 6; s++) {
            let amp = 0;
            let ph = 0;
            for (let back = 0; back < 8; back++) {
              const k = k8 - back;
              if (order[((k % 8) + 8) % 8] !== s) continue;
              const a = now - (i.firstBeat + k * eighth);
              if (a < 0 || t < intro) continue;
              amp = 4 * Math.exp(-a * 5);
              ph = a;
              break;
            }
            const y = 528 + s * 10;
            g.strokeStyle = rgba(C.keys, 0.22 + amp * 0.08);
            g.lineWidth = 1;
            g.globalAlpha = inA;
            g.beginPath();
            for (let x = 28; x <= 332; x += 4) {
              const f = (x - 28) / 304;
              const yy = y + amp * Math.sin(f * Math.PI) * Math.sin(ph * 60 + s);
              if (x === 28) g.moveTo(x, yy);
              else g.lineTo(x, yy);
            }
            g.stroke();
            g.globalAlpha = 1;
          }
        } else {
          const bIn = ((Math.floor(beats) % 4) + 4) % 4;
          for (let k = 0; k < 4; k++) {
            const lit = k === bIn && t > intro && t < musicEnd;
            g.fillStyle = lit ? C.accent : rgba(C.muted, 0.35);
            g.globalAlpha = inA;
            g.beginPath();
            g.arc(W / 2 - 27 + k * 18, 548, lit ? 3.6 : 2.6, 0, 7);
            g.fill();
            g.globalAlpha = 1;
          }
        }
      }

      // Weather on top.
      if (i.vibe === 'dark') {
        g.strokeStyle = rgba(C.line, 0.13);
        g.lineWidth = 1;
        for (const d of rain) {
          const y = ((d.y + t * d.sp) % (H + 40)) - 20;
          g.beginPath();
          g.moveTo(d.x - 2, y);
          g.lineTo(d.x, y + d.l);
          g.stroke();
        }
      } else {
        for (const d of dust) {
          const a = (0.12 + 0.1 * Math.sin(t * 3 + d.ph)) * (i.vibe === 'soft' ? 1.2 : 0.8);
          if (a <= 0) continue;
          g.fillStyle = rgba(C.line, a);
          g.beginPath();
          g.arc(d.x, (((d.y - t * d.sp) % H) + H) % H, d.r, 0, 7);
          g.fill();
        }
      }

      if (i.mark && t < musicEnd) wordmark(g, C, 336, 618, 12, 0.38, 'right');

      // The end card.
      const e = t - musicEnd;
      if (e > -0.6) {
        const a = ease((e + 0.6) / 0.7);
        g.fillStyle = rgba(C.bg, 0.96 * a);
        g.fillRect(0, 0, W, H);
        g.globalAlpha = a;
        const pulse = 1 + 0.05 * Math.max(0, Math.sin((e * Math.PI) / beat));
        g.fillStyle = rgba(C.accent, 0.18);
        g.beginPath();
        g.arc(W / 2, 268, 40 * pulse, 0, 7);
        g.fill();
        g.fillStyle = C.accent;
        g.beginPath();
        g.arc(W / 2, 268, 24, 0, 7);
        g.fill();
        wordmark(g, C, W / 2, 352, 32, 1, 'center');
        g.textAlign = 'center';
        g.fillStyle = C.muted;
        g.font = `400 14px ${SANS}`;
        g.fillText('hum anything  →  lo-fi beat', W / 2, 386);
        g.globalAlpha = 1;
      }
    },
  };
}

type Ctx = CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D;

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

async function pickVideo(): Promise<VideoEncoderConfig> {
  for (const codec of ['avc1.42001f', 'avc1.4d0028', 'avc1.640028', 'avc1.42e01f']) {
    const cfg: VideoEncoderConfig = { codec, width: W * SCALE, height: H * SCALE, bitrate: 4_000_000, framerate: FPS, avc: { format: 'avc' } };
    if ((await VideoEncoder.isConfigSupported(cfg).catch(() => null))?.supported) return cfg;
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
  const { Muxer, ArrayBufferTarget } = await import('mp4-muxer');
  const painter = clipPainter(i);
  const vcfg = await pickVideo();
  const audio = clipAudio(i, painter.duration);
  const { cfg: acfg, codec: acodec } = await pickAudio(audio.rate);
  const pcm = resample(audio.ch, audio.rate, acfg.sampleRate);

  const muxer = new Muxer({
    target: new ArrayBufferTarget(),
    video: { codec: 'avc', width: W * SCALE, height: H * SCALE, frameRate: FPS },
    audio: { codec: acodec, numberOfChannels: 2, sampleRate: acfg.sampleRate },
    fastStart: 'in-memory',
    firstTimestampBehavior: 'offset',
  });
  let failed: unknown = null;
  const venc = new VideoEncoder({ output: (c, m) => muxer.addVideoChunk(c, m), error: (e) => (failed = e) });
  venc.configure(vcfg);
  const aenc = new AudioEncoder({ output: (c, m) => muxer.addAudioChunk(c, m), error: (e) => (failed = e) });
  aenc.configure(acfg);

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

  const canvas: OffscreenCanvas | HTMLCanvasElement =
    typeof OffscreenCanvas === 'function' ? new OffscreenCanvas(W * SCALE, H * SCALE) : Object.assign(document.createElement('canvas'), { width: W * SCALE, height: H * SCALE });
  const g = canvas.getContext('2d') as Ctx | null;
  if (!g) throw new Error("couldn't draw the video");
  g.scale(SCALE, SCALE);
  const frames = Math.ceil(painter.duration * FPS);
  for (let f = 0; f < frames; f++) {
    if (failed) throw failed;
    painter.draw(g, f / FPS);
    const vf = new VideoFrame(canvas, { timestamp: Math.round((f / FPS) * 1e6), duration: Math.round(1e6 / FPS) });
    venc.encode(vf, { keyFrame: f % (FPS * 2) === 0 });
    vf.close();
    if (venc.encodeQueueSize > 6 || f % 8 === 7) {
      progress?.(f / frames);
      while (venc.encodeQueueSize > 6) await new Promise((r) => setTimeout(r, 5));
      await breathe();
    }
  }
  await Promise.all([venc.flush(), aenc.flush()]);
  if (failed) throw failed;
  venc.close();
  aenc.close();
  muxer.finalize();
  progress?.(1);
  return new Blob([muxer.target.buffer], { type: 'video/mp4' });
}
