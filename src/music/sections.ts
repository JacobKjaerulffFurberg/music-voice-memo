/**
 * What makes the parts of a song sound like one track that goes somewhere: each kind of part has
 * its own energy (a quiet intro, a fuller chorus), and the drums lead from one part into the next
 * (a fill at the end of a part, an accent on the first beat of the next). Pure: no audio nodes.
 */
import type { DrumHit } from './arrange';

export interface Energy {
  /** Added to the drums' feel (0 super chill … 2 busy). */
  drums: number;
  /** Added to the piano's feel. */
  keys: number;
  /** The band's level next to the voice (1 = as set). */
  level: number;
}

const ENERGY: Record<string, Energy> = {
  Intro: { drums: -1, keys: 0, level: 0.85 },
  Verse: { drums: 0, keys: 0, level: 1 },
  Chorus: { drums: 1, keys: 1, level: 1.12 },
  Bridge: { drums: -1, keys: 1, level: 0.95 },
  Outro: { drums: -1, keys: 0, level: 0.9 },
};

/** How a kind of part plays (anything unknown plays as set). */
export function partEnergy(label: string | undefined): Energy {
  return ENERGY[label ?? ''] ?? ENERGY.Verse;
}

/** A feel nudged by a part's energy, kept in 0…2. */
export const nudge = (feel: number, by: number): number => Math.max(0, Math.min(2, feel + by));

export interface Joins {
  /** The part's whole bars: [first bar line, bar line after the last bar). */
  bars: [number, number];
  bpm: number;
  /** Another part follows: a fill in the last two beats. */
  fillOut: boolean;
  /** Another part came before: an accent on the first beat. */
  accentIn: boolean;
  /** Which drum the fill is played on (a timbale for salsa). */
  fillOn?: DrumHit['kind'];
  /** How loud the fill and the accent are (1 = full; a quiet kit plays them softer). */
  level?: number;
}

/**
 * The drums with the joins to the parts either side: the last two beats give way to a fill that
 * builds (the kick on beat three, then 16ths that get louder), and the first beat gets a fuller
 * kick and an open hat.
 */
export function withJoins(hits: DrumHit[], j: Joins): DrumHit[] {
  const beat = 60 / j.bpm;
  const [a, b] = j.bars;
  if (!(b - a > 2 * beat)) return hits;
  const v = j.level ?? 1;
  let out = hits;
  if (j.fillOut) {
    const from = b - 2 * beat - 0.02;
    const drum = j.fillOn ?? 'snare';
    out = out.filter((h) => !(h.time >= from && h.time < b && (h.kind === 'hat' || h.kind === 'openhat' || h.kind === drum || h.kind === 'shaker')));
    const step = beat / 4;
    const steps = [0, 2, 3, 4, 5, 6, 7];
    out.push({ time: b - 2 * beat, kind: 'kick', velocity: 0.8 * v });
    steps.forEach((s, i) => out.push({ time: b - 2 * beat + s * step, kind: drum, velocity: (0.3 + (0.55 * i) / (steps.length - 1)) * v }));
  }
  if (j.accentIn) {
    const kick = out.find((h) => h.kind === 'kick' && Math.abs(h.time - a) < 0.03);
    out = out.map((h) => (h === kick ? { ...h, velocity: Math.max(h.velocity, v) } : h));
    if (!kick) out.push({ time: a, kind: 'kick', velocity: v });
    out.push({ time: a, kind: 'openhat', velocity: 0.7 * v });
  }
  return out === hits ? hits : out.sort((x, y) => x.time - y.time);
}
