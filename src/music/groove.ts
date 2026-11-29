/**
 * Phone page: what plays along, by genre, and the big "vibes" that pick a
 * genre, a colour and a way of reading the take in one tap.
 *
 *  - lofi:  the lazy swung kit (lofi.ts) under floaty electric piano.
 *  - latin: salsa. Clave, congas, cáscara, bell; the piano plays a montuno
 *           and the bass a tumbao, both pushing ahead of the chord changes.
 *
 * Everything here is pure (times in seconds), so it can be tested without audio.
 */

import { chordTones, type Chord, type DrumHit } from './arrange';
import { lofiDrums, lofiTempo } from './lofi';

export type Genre = 'lofi' | 'latin' | 'bossa' | 'dream';
export const GENRES: { id: Genre; label: string }[] = [
  { id: 'lofi', label: 'Lo-fi' },
  { id: 'bossa', label: 'Bossa' },
  { id: 'dream', label: 'Dream' },
  { id: 'latin', label: 'Latin' },
];

export function genreOf(rec: { genre?: string } | null | undefined): Genre {
  return GENRES.find((g) => g.id === rec?.genre)?.id ?? 'lofi';
}

/**
 * A vibe: one vague word that sets the colour of the app, how the take is read
 * (chord spice, how far outside the key) and what plays along (genre, how busy).
 * Picking one just writes these values onto the take; each can still be changed by hand.
 */
export interface Vibe {
  /** How worn it sounds, 0–1 (crackle, tape wobble, dull top, the band ducking under the kick). */
  dust: number;
  /** How much room is put on the voice (reverb send, 0–1). */
  room: number;
  id: string;
  label: string;
  /** Where the chord colours start on the colour wheel (the tonic's hue). */
  hue: number;
  genre: Genre;
  drumFeel: number;
  keysFeel: number;
  spice: number;
  chroma: number;
  /** How bright the keys are (low-pass, Hz). */
  tone: number;
  /** Drums on or off with it (on also slides the recording onto the grid). */
  drums: boolean;
  /** Rain comes with it (and goes with the others). */
  rain?: boolean;
  /** Degrees of hue between neighbouring chords: small keeps every chord inside the vibe's own colours. */
  spread: number;
  /** How colourful the chords are drawn (1 = normal). */
  sat: number;
  /** How dark the kit is, 0–1: muffled, tuned down, further back. Default 0: the kit as recorded. */
  drumDark?: number;
  /** An echo on the voice, 0–1: repeats that trail off into the room. Default 0. */
  echo?: number;
  /** How loud the band is next to the voice (1 = normal, the default). */
  backing?: number;
}

export const VIBES: Vibe[] = [
  // Airy and wide: warm chords (7ths and 9ths, nothing clever), a relaxed beat, a clear piano that keeps moving.
  { id: 'cool', dust: 0.35, label: 'Cool', hue: 200, genre: 'lofi', drumFeel: 1, keysFeel: 2, spice: 2, chroma: 0, tone: 3400, room: 0.14, drums: true, spread: 9, sat: 1, backing: 0.6 },
  // Tender: a nylon guitar picking each chord one string at a time over brushes, the voice in a warm room.
  { id: 'soft', dust: 0.3, label: 'Soft', hue: 36, genre: 'bossa', drumFeel: 0, keysFeel: 0, spice: 2, chroma: 0, tone: 2200, room: 0.22, drums: true, spread: 8, sat: 0.9 },
  // Hazy: soft pads over a quiet, sparse beat, the voice in a gentle room with a faint echo.
  { id: 'dream', dust: 0.25, label: 'Dream', hue: 285, genre: 'dream', drumFeel: 0, keysFeel: 1, spice: 2, chroma: 0, tone: 1900, room: 0.3, drums: true, spread: 10, sat: 0.9, echo: 0.12 },
  // Late night: half-time on a muffled, deep kit, one soft touch per chord, chords that wander out of the key, rain, the voice far off in a big room.
  { id: 'dark', dust: 0.5, label: 'Dark', hue: 258, genre: 'lofi', drumFeel: 0, keysFeel: 0, spice: 2, chroma: 2, tone: 1250, room: 0.38, drums: true, rain: true, spread: 6, sat: 0.4, drumDark: 1 },
];

/** The vibe a new take starts in. */
export const DEFAULT_VIBE = 'cool';

export function vibeOf(rec: { vibe?: string } | null | undefined): Vibe | null {
  return VIBES.find((v) => v.id === rec?.vibe) ?? null;
}

/** Put a vibe on a take: writes everything the vibe decides onto it. */
export function wearVibe(
  rec: { vibe?: string; genre?: string; drumFeel?: number; keysFeel?: number; spice?: number; chroma?: number; rain?: boolean; dust?: number; drums?: boolean },
  v: Vibe,
): void {
  rec.vibe = v.id;
  rec.genre = v.genre;
  rec.drumFeel = v.drumFeel;
  rec.keysFeel = v.keysFeel;
  rec.spice = v.spice;
  rec.chroma = v.chroma;
  rec.rain = !!v.rain;
  rec.dust = v.dust;
  rec.drums = v.drums;
}

/**
 * The tempo the groove counts its bar at, on the take's own grid (only ever
 * halved or doubled). Lo-fi sits at 50–100. Latin counts 56–112, the pulse the
 * singer feels, with the percussion filling in 16ths around it.
 */
export function grooveTempo(genre: Genre, bpm: number): number {
  if (genre === 'lofi' || genre === 'dream') return lofiTempo(bpm);
  let t = bpm;
  while (t >= 112) t /= 2;
  while (t < 56) t *= 2;
  return t;
}

/** `swing`: where the off-beat 8th falls in its beat (lo-fi and dream only): 0.5 straight … 0.66 a triplet. */
export function grooveDrums(genre: Genre, bpm: number, firstBeatSec: number, endSec: number, feel = 1, swing = 0.6): DrumHit[] {
  // Dream keeps time quietly: the sparsest lo-fi beat, softer.
  if (genre === 'dream') return lofiDrums(bpm, firstBeatSec, endSec, 0, swing).map((h) => ({ ...h, velocity: h.velocity * 0.6 }));
  if (genre === 'bossa') return bossaDrums(bpm, firstBeatSec, endSec, feel);
  return genre === 'latin' ? latinDrums(bpm, firstBeatSec, endSec, feel) : lofiDrums(bpm, firstBeatSec, endSec, feel, swing);
}

/** 3-2 son clave, in 16ths of the groove bar. */
export const CLAVE = [0, 3, 6, 10, 12];
/** Cáscara (the stick on the timbale shell), 3-2. */
const CASCARA = [0, 2, 3, 5, 7, 8, 10, 12, 13, 15];
/** The piano's montuno: beat 1, beat 2, then every off-beat. */
const MONTUNO = [0, 2, 3, 5, 7, 9, 11, 13, 15];

/**
 * Salsa percussion, straight (no swing), one clave cycle per bar. Covers [0, endSec).
 * The beat the singer feels is always stated (kick on 1 and 3, and from the normal
 * feel a bell on every beat), so the syncopation has something to lean against.
 * `feel`: 0 = kick, clave and a quiet conga · 1 = + bell and shaker · 2 = + cáscara, bell pairs, pushes, timbale fills.
 */
export function latinDrums(bpm: number, firstBeatSec: number, endSec: number, feel = 1): DrumHit[] {
  const beat = 60 / bpm;
  const bar = 4 * beat;
  const step = beat / 4;
  const hits: DrumHit[] = [];
  for (let k = Math.floor((0 - firstBeatSec) / bar); firstBeatSec + k * bar < endSec; k++) {
    const b = firstBeatSec + k * bar;
    const add = (kind: DrumHit['kind'], s: number, velocity: number): void => {
      const time = b + s * step;
      if (time >= 0 && time < endSec) hits.push({ time, kind, velocity });
    };
    add('kick', 0, 0.75);
    add('kick', 8, 0.5);
    for (const s of CLAVE) add('clave', s, feel <= 0 ? 0.45 : 0.55);
    // Conga tumbao, twice a bar: slap on 2, two open tones on 4 and 4-and.
    for (const h of [0, 8]) {
      add('slap', h + 2, feel <= 0 ? 0.3 : 0.45);
      add('conga', h + 6, feel <= 0 ? 0.5 : 0.8);
      add('conga', h + 7, feel <= 0 ? 0.4 : 0.65);
      if (feel >= 2) for (const s of [0, 1, 3, 4, 5]) add('conga', h + s, 0.14); // the quiet heel-toe in between
    }
    if (feel >= 1) {
      for (let s = 0; s < 16; s += 4) add('cowbell', s, s % 8 === 0 ? 0.5 : 0.32);
      for (let s = 0; s < 16; s += 2) add('shaker', s, s % 4 === 0 ? 0.45 : 0.25);
    }
    if (feel >= 2) {
      // The band opens up: the stick on the shell, bell pairs between the beats, a soft kick pushing into 1 and 3.
      for (const s of CASCARA) add('shell', s, s % 4 === 0 ? 0.5 : 0.32);
      for (const h of [0, 8]) {
        for (const s of [2, 3, 6, 7]) add('cowbell', h + s, 0.35);
        add('kick', h + 6, 0.5);
      }
      if (((k % 4) + 4) % 4 === 3) for (const [s, v] of [[12, 0.5], [13, 0.6], [14, 0.75], [15, 0.9]]) add('timbale', s, v);
    }
  }
  return hits.sort((x, y) => x.time - y.time);
}

export interface CompNote {
  midi: number;
  start: number;
  duration: number;
  /** 0–1. */
  velocity: number;
  /** Left hand / bass: held, not stabbed. */
  bass?: boolean;
  /** A small high bell note over the top (Dream's twinkles). */
  bell?: boolean;
}

/**
 * Latin piano and bass over a chord progression, on the groove's 16th grid.
 * Piano: the montuno, octaves answering the inside of the chord. Bass: root on
 * the beat, fifth on 2-and, root again on 4, so the harmony always lands with the singer.
 * Only the busy feel plays it the salsa way, with piano and bass reaching the
 * next chord before it arrives.
 * `feel`: 0 = half the hits, bass on 1 and 3 · 1 = the montuno · 2 = anticipations, an octave on top, pickups.
 */
export function montuno(chords: Chord[], bpm: number, firstBeatSec: number, endSec: number, feel = 1): CompNote[] {
  if (!chords.length) return [];
  const beat = 60 / bpm;
  const bar = 4 * beat;
  const step = beat / 4;
  const from = chords[0].start;
  const to = Math.min(endSec, chords[chords.length - 1].start + chords[chords.length - 1].duration);
  const chordAt = (t: number): Chord | null => chords.find((c) => t >= c.start - 1e-6 && t < c.start + c.duration - 1e-6) ?? null;
  /** The chord a hit plays: the one that is about to arrive, if it changes on the next step. */
  const ahead = (t: number, steps: number): Chord | null => (feel >= 2 ? chordAt(t + steps * step) : null) ?? chordAt(t);
  const out: CompNote[] = [];
  const put = (midi: number, start: number, duration: number, velocity: number, bass = false): void => {
    if (start >= from - step - 1e-6 && start >= 0 && start < to) out.push({ midi, start, duration, velocity, ...(bass ? { bass } : {}) });
  };
  const pattern = feel <= 0 ? [0, 3, 7, 11, 15] : MONTUNO;
  let opened = false;
  for (let k = Math.floor((from - firstBeatSec) / bar); firstBeatSec + k * bar < to; k++) {
    const b = firstBeatSec + k * bar;
    pattern.forEach((s, i) => {
      const t = b + s * step;
      const c = ahead(t, s % 2 ? 1 : 0);
      if (!c) return;
      // The hand sits around middle C: the chord's lowest tone and its octave on the outside, the rest in between.
      const pcs = [...new Set(c.voicing.map((m) => ((m % 12) + 12) % 12))];
      const lo = 60 + pcs[0];
      const inside = pcs.slice(1).map((pc) => lo + ((pc - pcs[0] + 12) % 12));
      const outer = i % 2 === 0 || inside.length === 0;
      const dur = step * (feel >= 2 ? 0.85 : 1.6);
      if (outer) {
        const v = feel >= 2 ? (s === 0 ? 0.95 : 0.78) : s === 0 ? 0.7 : 0.55;
        put(lo, t, dur, v * 0.85);
        put(lo + 12, t, dur, v);
        if (feel >= 2) put(lo + 24, t, dur, v * 0.6);
      } else {
        inside.slice(0, 3).forEach((m) => put(m, t, dur, feel >= 2 ? 0.62 : 0.45));
      }
    });
    if (feel >= 2) {
      // A pickup run into the next bar.
      const t = b + 14 * step;
      const c = chordAt(t);
      if (c) put(72 + (((c.voicing[c.voicing.length - 1] % 12) + 12) % 12), t, step * 0.85, 0.5);
    }
    for (const h of [0, 8]) {
      const t0 = b + h * step;
      const c0 = chordAt(t0);
      // On the beat (the busy feel leaves it out after the first bar: its root already arrived early).
      if (c0 && (feel < 2 || !opened)) put(c0.bass, t0, (feel <= 0 ? 7 : 3) * step, 0.95, true);
      if (c0) opened = true;
      if (feel <= 0) continue;
      const t5 = b + (h + 3) * step;
      const c5 = chordAt(t5);
      if (c5) {
        const has5 = chordTones(c5.root, c5.quality).includes((c5.root + 7) % 12);
        const fifth = !has5 ? c5.bass : c5.bass + 7 > 55 ? c5.bass - 5 : c5.bass + 7;
        put(fifth, t5, 3 * step, 0.8, true);
      }
      const t1 = b + (h + 6) * step;
      const c1 = ahead(t1, 2);
      if (c1) put(c1.bass, t1, (feel >= 2 ? 5 : 2) * step, 0.9, true);
    }
  }
  return out.sort((x, y) => x.start - y.start);
}

// ---------------------------------------------------------------- bossa + dream

/** The bossa rim click (and the guitar's chords with it), in 16ths of the groove bar. */
export const BOSSA = [0, 3, 6, 10, 13];

/** A seeded 0..1 random stream: the same take always plays the same way, but no two bars alike. */
export function seeded(seed: number): () => number {
  let a = (seed * 2654435761) >>> 0 || 1;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * The ways a hand picks a chord in the ballad, one bar each, never the same twice in a row.
 * Each: [16th step (fractions = pushed or dragged), string (0 = lowest of the top three, 3 = all of them), weight].
 */
const BALLAD: Record<string, [number, number, number][]> = {
  up: [[2, 0, 0.8], [4, 1, 0.9], [6, 2, 1], [10, 1, 0.75], [12, 2, 0.85], [14, 1, 0.62]],
  down: [[2, 2, 1], [4, 1, 0.78], [6, 0, 0.72], [10, 2, 0.9], [12, 1, 0.7], [14, 0, 0.58]],
  roll: [[0.3, 3, 0.95], [10, 2, 0.62], [14, 1, 0.45]],
  pairs: [[2, 1, 0.8], [2, 2, 0.85], [6, 1, 0.66], [6, 2, 0.7], [10, 1, 0.82], [10, 2, 0.88], [13, 0, 0.5]],
  lilt: [[3, 0, 0.7], [6, 2, 0.95], [9, 1, 0.72], [12, 2, 0.82], [15, 1, 0.48]],
};
const BALLAD_WAYS = Object.keys(BALLAD);

/**
 * Bossa nova, played quietly: brushes stirring, a soft kick on the beat with a
 * pickup before it, the rim click on the bossa pattern. Covers [0, endSec).
 * `feel`: 0 = brushes and a kick on 1 and 3, nothing else · 1 = kick on every beat, + rim and kick pickups · 2 = + a low conga answering.
 */
export function bossaDrums(bpm: number, firstBeatSec: number, endSec: number, feel = 1): DrumHit[] {
  const beat = 60 / bpm;
  const bar = 4 * beat;
  const step = beat / 4;
  const hits: DrumHit[] = [];
  for (let k = Math.floor((0 - firstBeatSec) / bar); firstBeatSec + k * bar < endSec; k++) {
    const b = firstBeatSec + k * bar;
    const add = (kind: DrumHit['kind'], s: number, velocity: number): void => {
      const time = b + s * step;
      if (time >= 0 && time < endSec) hits.push({ time, kind, velocity });
    };
    // Brushes: never two strokes alike, a little ahead or behind, and the odd one barely touched.
    const brush = seeded(k * 104729 + 3);
    for (let s = 0; s < 16; s += feel <= 0 ? 2 : 1) {
      const base = s % 4 === 0 ? 0.42 : s % 2 === 0 ? 0.28 : 0.16;
      const time = b + s * step + (brush() - 0.5) * 0.02;
      const v = base * (brush() < 0.12 ? 0.45 : 0.75 + 0.45 * brush());
      if (time >= 0 && time < endSec) hits.push({ time, kind: 'shaker', velocity: v });
    }
    if (feel <= 0) for (const s of [0, 8]) add('kick', s, s === 0 ? 0.5 : 0.4);
    else for (let s = 0; s < 16; s += 4) add('kick', s, s % 8 === 0 ? 0.55 : 0.4);
    if (feel >= 1) {
      for (const s of [3, 7, 11, 15]) add('kick', s, 0.22);
      for (const s of BOSSA) add('shell', s, 0.42 * (0.75 + 0.4 * brushRim(k, s)));
    }
    if (feel >= 2) for (const s of [6, 7, 14]) add('conga', s, 0.3);
  }
  return hits.sort((x, y) => x.time - y.time);
}

function brushRim(bar: number, s: number): number {
  return seeded(bar * 31 + s)();
}

function chordAtTime(chords: Chord[], t: number): Chord | null {
  return chords.find((c) => t >= c.start - 1e-6 && t < c.start + c.duration - 1e-6) ?? null;
}

/**
 * Bossa guitar over a chord progression: the thumb walks root and fifth on the
 * beats, the fingers pluck the chord on the bossa pattern. Everything lands
 * with the chord (nothing reaches ahead).
 * `feel`: 0 = a ballad: root on 1 and 3, the chord picked one string at a time in even 8ths, left to ring ·
 * 1 = the bossa pattern · 2 = + a pickup pluck.
 */
export function bossa(chords: Chord[], bpm: number, firstBeatSec: number, endSec: number, feel = 1): CompNote[] {
  if (!chords.length) return [];
  const beat = 60 / bpm;
  const bar = 4 * beat;
  const step = beat / 4;
  const from = chords[0].start;
  const last = chords[chords.length - 1];
  const to = Math.min(endSec, last.start + last.duration);
  const out: CompNote[] = [];
  const put = (midi: number, start: number, duration: number, velocity: number, bass = false): void => {
    if (start >= from - 1e-6 && start >= 0 && start < to) out.push({ midi, start, duration, velocity, ...(bass ? { bass } : {}) });
  };
  const plucks = feel <= 0 ? [] : feel >= 2 ? [...BOSSA, 15] : BOSSA;
  let lastWay = '';
  for (let k = Math.floor((from - firstBeatSec) / bar); firstBeatSec + k * bar < to; k++) {
    const b = firstBeatSec + k * bar;
    const c0 = chordAtTime(chords, Math.max(b, from));
    const rnd = seeded(k * 7919 + (c0?.root ?? 0) * 131 + 17);
    // Like Cool's piano: how hard this bar is played (mostly medium, sometimes a soft brush, now and
    // then a firmer push), and how far behind the beat the hand sits.
    const rr = rnd();
    const force = rr < 0.25 ? 0.72 + 0.1 * rnd() : rr > 0.86 ? 1.12 : 0.86 + 0.16 * rnd();
    const lay = 0.006 + 0.022 * rnd();
    if (feel <= 0) {
      let way = BALLAD_WAYS[Math.floor(rnd() * BALLAD_WAYS.length)];
      if (way === lastWay) way = BALLAD_WAYS[(BALLAD_WAYS.indexOf(way) + 1 + Math.floor(rnd() * 3)) % BALLAD_WAYS.length];
      lastWay = way;
      // Phrasing: four bars rise and fall like a sentence; the last one breathes (later, fewer notes).
      const inPhrase = (((k - Math.floor((from - firstBeatSec) / bar)) % 4) + 4) % 4;
      const arc = [0.86, 0.97, 1.07, 0.9][inPhrase];
      const ends = inPhrase === 3;
      const late = lay + (ends ? 0.012 : 0);
      const skip = rnd() < (ends ? 0.6 : 0.3) ? 1 + Math.floor(rnd() * 4) : -1; // now and then a note left out: a breath
      // The pedal: everything rings until the chord changes (then the dampers come down).
      const ringTo = (c: Chord, t: number): number => Math.max(0.3, c.start + c.duration - t + 0.06);
      /** The chord's third among these notes (index), for a suspension that resolves into it. */
      const thirdIn = (c: Chord, top: number[]): number => top.findIndex((m) => [(c.root + 3) % 12, (c.root + 4) % 12].includes(m % 12) && chordTones(c.root, c.quality).includes(m % 12));
      let suspended = false;
      BALLAD[way].forEach(([s, string, w], i) => {
        if (i === skip) return;
        const t = b + s * step + late + (rnd() - 0.5) * 0.026;
        const c = chordAtTime(chords, t);
        if (!c) return;
        const top = c.voicing.slice(-3);
        // The top voice sings (a touch louder), the inside ones stay soft.
        const voiceW = (j: number): number => (j === top.length - 1 ? 1.14 : j === 0 ? 0.86 : 0.94);
        const v = 0.44 * force * arc * w * (0.84 + 0.26 * rnd());
        if (string >= 3) {
          // A slow roll up the strings, a little uneven, like a hand.
          let at = t;
          top.forEach((m, j) => {
            put(m, at, ringTo(c, at), v * voiceW(j));
            at += 0.04 + 0.045 * rnd();
          });
          return;
        }
        const j = Math.min(string, top.length - 1);
        const m = top[j];
        // A suspension: the first time the third comes up in a bar (one bar in four or so), the note
        // above it is played first and falls onto the third an 8th later.
        const th = thirdIn(c, top);
        if (!suspended && j === th && rnd() < 0.28 && t - c.start < bar * 0.6) {
          suspended = true;
          const sus = m + ((m - c.root) % 12 === 3 || (m - c.root + 12) % 12 === 3 ? 2 : 1);
          put(sus, t, 2 * step, v * voiceW(j) * 1.05);
          put(m, t + 2 * step + rnd() * 0.02, ringTo(c, t + 2 * step), v * voiceW(j) * 0.85);
          return;
        }
        // A grace note into the top voice now and then: a quick touch a step below.
        if (j === top.length - 1 && rnd() < 0.14) put(m - 2, t - 0.05 - 0.02 * rnd(), 0.07, v * 0.45);
        put(m, t, ringTo(c, t), v * voiceW(j));
      });
      // Into the next chord: on the last 8th before a change, the top voice steps towards the next
      // chord's top note (a passing tone a step below it).
      const next = chords.find((n) => n.start > b + 2 * beat && n.start <= b + bar + 0.05);
      const cur = next ? chordAtTime(chords, next.start - 0.01) : null;
      if (next && cur && next !== cur && rnd() < 0.45) {
        const goal = next.voicing[next.voicing.length - 1];
        const t = next.start - 2 * step + late + rnd() * 0.02;
        if (t > b) put(goal - (rnd() < 0.5 ? 1 : 2), t, 2 * step, 0.4 * force * arc * (0.8 + 0.2 * rnd()));
      }
      // The thumb: the root on 1; on 3 the root or the fifth (sometimes a beat late, sometimes not at
      // all), and now and then a walk up into the next chord's root.
      const third = rnd();
      for (const [sb, vb] of [[0, 0.8], ...(third < 0.7 ? [[8, 0.58]] : third < 0.85 ? [[10, 0.5]] : [])] as [number, number][]) {
        const t = b + sb * step + late * 0.6 + rnd() * 0.012;
        const c = chordAtTime(chords, t);
        if (!c) continue;
        const has5 = chordTones(c.root, c.quality).includes((c.root + 7) % 12);
        const fifth = c.bass + 7 > 55 ? c.bass - 5 : c.bass + 7;
        const note = sb > 0 && has5 && rnd() < 0.35 ? fifth : c.bass;
        put(note, t, ringTo(c, t), vb * force * arc * (0.9 + 0.2 * rnd()), true);
      }
      if (next && cur && next !== cur && rnd() < 0.3) {
        const t = next.start - beat + late * 0.6;
        const below = next.bass - 1;
        if (t > b + 2 * beat) put(rnd() < 0.5 ? below : next.bass + 2, t, beat * 0.9, 0.48 * force, true);
      }
      continue;
    }
    for (const s of plucks) {
      const t = b + s * step;
      const c = chordAtTime(chords, t);
      if (!c) continue;
      // The fingers: the top three notes of the chord, the highest a touch louder.
      const top = c.voicing.slice(-3);
      top.forEach((m, i) => put(m, t + i * 0.008, 2.4 * step, (s === 0 ? 0.6 : 0.48) + (i === top.length - 1 ? 0.08 : 0)));
    }
    for (const s of [0, 4, 8, 12]) {
      const t = b + s * step;
      const c = chordAtTime(chords, t);
      if (!c) continue;
      const has5 = chordTones(c.root, c.quality).includes((c.root + 7) % 12);
      const fifth = !has5 ? c.bass : c.bass + 7 > 55 ? c.bass - 5 : c.bass + 7;
      put(s % 8 === 0 ? c.bass : fifth, t, 3.6 * step, s % 8 === 0 ? 0.75 : 0.55, true);
    }
  }
  // A person, not a sequencer: each note a few ms off and a touch louder or softer (the same every time).
  return out
    .map((n, i) => {
      const r = Math.sin(i * 12.9898 + n.midi * 78.233) * 43758.5453;
      const f = r - Math.floor(r);
      return { ...n, start: Math.max(0, n.start + (f - 0.5) * 0.016), velocity: Math.max(0.1, n.velocity * (0.85 + 0.3 * f)) };
    })
    .sort((x, y) => x.start - y.start);
}

/**
 * Dream: every chord as a held pad that lets go as the next one comes in, with a few small
 * bell notes twinkling high above it (chord tones, off the beat, never the same twice).
 * `feel`: 0 = the chord · 1 = + the fifth over the bass · 2 = + its top note an octave up, far away.
 */
export function pads(chords: Chord[], endSec: number, feel = 1, bpm = 70): CompNote[] {
  const out: CompNote[] = [];
  const beat = 60 / bpm;
  chords.forEach((c, ci) => {
    if (c.start >= endSec) return;
    const end = Math.min(endSec, c.start + c.duration);
    // Twinkles: one to three chord tones high up, on the off-beats, a little early or late.
    const rnd = seeded(ci * 6007 + c.root * 37 + 5);
    const high = [...c.voicing.slice(-3)].map((m) => {
      let x = m;
      while (x < 79) x += 12;
      while (x > 91) x -= 12;
      return x;
    });
    const spots = [1.5, 2.5, 3, 3.5, 4.5, 5.5, 6.5, 7].filter((b) => c.start + b * beat < end - 0.25);
    const count = Math.min(spots.length, 1 + Math.floor(rnd() * 3));
    for (let k = 0; k < count; k++) {
      const at = spots.splice(Math.floor(rnd() * spots.length), 1)[0];
      out.push({ midi: high[Math.floor(rnd() * high.length)], start: c.start + at * beat + (rnd() - 0.5) * 0.04, duration: 0.6, velocity: 0.28 + 0.22 * rnd(), bell: true });
    }
    const duration = end - c.start + 0.12; // just overlaps the next one
    out.push({ midi: c.bass, start: c.start, duration, velocity: 0.6, bass: true });
    c.voicing.forEach((m) => out.push({ midi: m, start: c.start, duration, velocity: 0.5 }));
    if (feel >= 1) out.push({ midi: c.bass + 7, start: c.start, duration, velocity: 0.35, bass: true });
    if (feel >= 2) out.push({ midi: c.voicing[c.voicing.length - 1] + 12, start: c.start, duration, velocity: 0.22 });
  });
  return out.sort((x, y) => x.start - y.start);
}

/** How much dust a take has: its own setting, else its vibe's, else a little (it is a lo-fi app). */
export function dustOf(rec: { dust?: number; vibe?: string } | null | undefined): number {
  return Math.max(0, Math.min(1, rec?.dust ?? vibeOf(rec)?.dust ?? 0.3));
}

/** Bass notes sit low and round: G1 to A2, where a lo-fi bass lives. */
function bassRange(m: number): number {
  let x = m;
  while (x > 45) x -= 12;
  while (x < 33) x += 12;
  return x;
}

/**
 * The bass under the band: warm, simple, on the groove's grid. Lo-fi: the root as each chord
 * lands, again on beat 3 (`feel` 1), plus the fifth and a little walk-up into the next chord
 * (`feel` 2); sparse (`feel` 0) plays only the roots. Dream: one long root per chord.
 * Latin and bossa already have their own bass (the piano's left hand, the guitarist's thumb).
 */
export function bassLine(genre: Genre, chords: Chord[], bpm: number, firstBeatSec: number, endSec: number, feel = 1): CompNote[] {
  if (!chords.length || genre === 'latin' || genre === 'bossa') return [];
  const last = chords[chords.length - 1];
  const from = chords[0].start;
  const to = Math.min(endSec, last.start + last.duration);
  if (genre === 'dream') {
    return chords
      .filter((c) => c.start < to)
      .map((c) => ({ midi: bassRange(c.bass), start: c.start, duration: Math.max(0.2, Math.min(c.start + c.duration, to) - c.start - 0.05), velocity: 0.5, bass: true }));
  }
  const beat = 60 / bpm;
  const bar = 4 * beat;
  const hits: { t: number; midi: number; v: number }[] = chords.filter((c) => c.start < to).map((c) => ({ t: c.start, midi: bassRange(c.bass), v: 0.82 }));
  const changeNear = (t: number, w: number): boolean => chords.some((c) => Math.abs(c.start - t) < w);
  if (feel >= 1) {
    for (let k = Math.floor((from - firstBeatSec) / bar); firstBeatSec + k * bar < to; k++) {
      const b = firstBeatSec + k * bar;
      for (const [beats, kind] of [[0, 'root'], [2, feel >= 2 ? 'fifth' : 'root'], ...(feel >= 2 ? [[3.5, 'walk']] : [])] as [number, string][]) {
        const t = b + beats * beat;
        if (t < from || t >= to || changeNear(t, 0.45 * beat)) continue;
        const c = chordAtTime(chords, t);
        if (!c) continue;
        if (kind === 'walk') {
          // Only into a chord change half a beat later: the note just below its root.
          const next = chords.find((n) => n.start > t && n.start - t < 0.75 * beat);
          if (next) hits.push({ t, midi: bassRange(next.bass) - 1, v: 0.5 });
          continue;
        }
        const has5 = chordTones(c.root, c.quality).includes((c.root + 7) % 12);
        const root = bassRange(c.bass);
        hits.push({ t, midi: kind === 'fifth' && has5 ? root + 7 - (root + 7 > 45 ? 12 : 0) : root, v: beats === 0 ? 0.72 : 0.62 });
      }
    }
  }
  hits.sort((x, y) => x.t - y.t);
  // A bass player, not a sequencer: each bar played a little harder or softer, every note sitting a hair
  // behind the beat, some notes held and some cut short, now and then a muted ghost note or a root
  // popped up an octave. Seeded, so a take always plays the same.
  const out: CompNote[] = [];
  hits.forEach((h, i) => {
    const k = Math.floor((h.t - firstBeatSec) / bar + 1e-6);
    const barRnd = seeded(k * 92821 + 7);
    const force = 0.84 + 0.24 * barRnd();
    const rnd = seeded(i * 7741 + h.midi * 13 + k);
    const next = i + 1 < hits.length ? hits[i + 1].t : to;
    const room = next - h.t - 0.04;
    const short = rnd() < 0.35 && room > 0.5 * beat;
    const onOne = Math.abs(((h.t - firstBeatSec) / bar) % 1) < 1e-6 || chords.some((c) => Math.abs(c.start - h.t) < 1e-6);
    const midi = !onOne && feel >= 1 && h.midi + 12 <= 57 && rnd() < 0.18 && h.v > 0.6 ? h.midi + 12 : h.midi;
    out.push({
      midi,
      start: h.t + 0.006 + 0.02 * rnd(),
      duration: Math.max(0.12, Math.min(1.6 * beat, short ? 0.45 * room : room)),
      velocity: Math.min(1, h.v * force * (0.88 + 0.24 * rnd())),
      bass: true,
    });
    // A ghost: a muted, barely-there note of the same root just before the next beat, when there is room.
    const ghostAt = h.t + 1.75 * beat;
    if (feel >= 1 && rnd() < 0.3 && ghostAt < next - 0.2 * beat && ghostAt < to) {
      out.push({ midi: h.midi, start: ghostAt + 0.01 * rnd(), duration: 0.09, velocity: 0.24 * force, bass: true });
    }
  });
  return out.sort((x, y) => x.start - y.start);
}
