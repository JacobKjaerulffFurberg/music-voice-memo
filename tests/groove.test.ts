import { describe, expect, it } from 'vitest';
import type { Chord } from '../src/music/arrange';
import { bassLine, BOSSA, bossa, bossaDrums, CLAVE, DEFAULT_VIBE, dustOf, genreOf, grooveDrums, grooveTempo, latinDrums, montuno, pads, VIBES, vibeOf, wearVibe } from '../src/music/groove';
import { lofiDrums } from '../src/music/lofi';

const chord = (start: number, duration: number, root: number, voicing: number[]): Chord => ({
  start,
  duration,
  root,
  quality: 'maj',
  name: '',
  numeral: '',
  voicing,
  bass: 36 + root,
});

describe('groove: genres and vibes', () => {
  it('defaults to lo-fi and keeps lo-fi exactly as it was', () => {
    expect(genreOf(null)).toBe('lofi');
    expect(genreOf({ genre: 'latin' })).toBe('latin');
    expect(grooveTempo('lofi', 149)).toBe(74.5);
    expect(grooveDrums('lofi', 80, 0, 12, 2)).toEqual(lofiDrums(80, 0, 12, 2));
  });

  it('counts latin at 56–112, the pulse of the take', () => {
    expect(grooveTempo('latin', 90)).toBe(90);
    expect(grooveTempo('latin', 180)).toBe(90);
    expect(grooveTempo('latin', 120)).toBe(60);
    expect(grooveTempo('latin', 50)).toBe(100);
  });

  it('every vibe is a full preset with a known genre', () => {
    expect(VIBES.map((v) => v.id)).toEqual(['cool', 'soft', 'dream', 'dark']);
    expect(vibeOf({ vibe: 'soft' })?.genre).toBe('bossa');
    expect(vibeOf({ vibe: 'hot' })).toBeNull(); // gone: an old take that wore it just has no vibe
    expect(vibeOf({})).toBeNull();
    // A new take starts cool, with everything the vibe decides written onto it.
    const take: { vibe?: string; genre?: string; spice?: number; drums?: boolean; rain?: boolean } = {};
    wearVibe(take, VIBES.find((v) => v.id === DEFAULT_VIBE)!);
    expect(take).toMatchObject({ vibe: 'cool', genre: 'lofi', spice: 2, drums: true, rain: false });
    // Dust: the take's own amount, else the vibe's, else a little.
    expect(dustOf({ dust: 0.8, vibe: 'dark' })).toBe(0.8);
    expect(dustOf({ vibe: 'dark' })).toBe(0.5);
    expect(dustOf({})).toBe(0.3);
    expect(dustOf({ dust: 0 })).toBe(0);
  });
});

describe('groove: latin percussion', () => {
  it('plays the 3-2 son clave, straight, every bar', () => {
    // 120 BPM: bar 2 s, 16th 0.125 s.
    const claves = latinDrums(120, 0, 4, 1)
      .filter((h) => h.kind === 'clave')
      .map((h) => h.time);
    const one = CLAVE.map((s) => s * 0.125);
    expect(claves).toEqual([...one, ...one.map((t) => t + 2)]);
  });

  it('has three feels and stays inside the span', () => {
    const count = (feel: number): number => latinDrums(100, 0.3, 9.6, feel).length;
    expect(count(0)).toBeLessThan(count(1) / 1.5);
    expect(count(2)).toBeGreaterThan(count(1) * 1.2);
    const all = latinDrums(100, 0.3, 9.6, 2);
    expect(all.every((h) => h.time >= 0 && h.time < 9.6)).toBe(true);
    expect(latinDrums(100, 0.3, 9.6, 0).every((h) => ['kick', 'clave', 'conga', 'slap'].includes(h.kind))).toBe(true);
    // The singer's pulse is always stated: a kick on 1 and 3, and a bell on every beat from the normal feel.
    const one = latinDrums(120, 0, 2, 1);
    expect(one.filter((h) => h.kind === 'kick').map((h) => h.time)).toEqual([0, 1]);
    expect(one.filter((h) => h.kind === 'cowbell').map((h) => h.time)).toEqual([0, 0.5, 1, 1.5]);
    expect(all.some((h) => h.kind === 'cowbell')).toBe(true);
  });
});

describe('groove: montuno', () => {
  // 120 BPM: bar 2 s, 16th 0.125 s. C for a bar, then F for a bar.
  const chords = [chord(0, 2, 0, [60, 64, 67]), chord(2, 2, 5, [60, 65, 69])];
  const notes = montuno(chords, 120, 0, 4, 1);
  const piano = notes.filter((n) => !n.bass);
  const bass = notes.filter((n) => n.bass);

  it('plays beat 1, beat 2, then the off-beats, as short stabs', () => {
    const steps = [...new Set(piano.filter((n) => n.start < 2 - 1e-6).map((n) => Math.round(n.start / 0.125)))];
    expect(steps).toEqual([0, 2, 3, 5, 7, 9, 11, 13, 15]);
    expect(piano.every((n) => n.duration <= 0.2)).toBe(true);
    // Octaves on the outside.
    const first = piano.filter((n) => n.start === 0).map((n) => n.midi);
    expect(first).toEqual([60, 72]);
  });

  it('lands the harmony with the singer, and only the busy feel reaches ahead', () => {
    const pcs = (t: number): number[] => piano.filter((n) => Math.abs(n.start - t) < 1e-6).map((n) => n.midi % 12);
    expect(pcs(2 + 2 * 0.125).sort()).toEqual([5, 9]); // inside of F on beat 2 of bar 2
    expect(pcs(2 * 0.125).sort()).toEqual([4, 7]); // inside of C on beat 2 of bar 1
    const at = (list: typeof bass, step: number): number | undefined => list.find((n) => Math.abs(n.start - step * 0.125) < 1e-6)?.midi;
    // Bass: root on 1 and 3, fifth on 2-and, root on 4; F arrives on bar 2, not before.
    expect(at(bass, 0)).toBe(36);
    expect(at(bass, 3)).toBe(43);
    expect(at(bass, 8)).toBe(36);
    expect(at(bass, 14)).toBe(36);
    expect(at(bass, 16)).toBe(41);
    // Busy: the tumbao, with F's root already on beat 4 of bar 1.
    const busy = montuno(chords, 120, 0, 4, 2).filter((n) => n.bass);
    expect(at(busy, 14)).toBe(41);
    expect(at(busy, 16)).toBeUndefined();
  });

  it('has a sparse and a busy way, and nothing without chords', () => {
    expect(montuno(chords, 120, 0, 4, 0).length).toBeLessThan(notes.length);
    expect(montuno(chords, 120, 0, 4, 2).length).toBeGreaterThan(notes.length);
    expect(montuno([], 120, 0, 4)).toEqual([]);
    expect(notes.every((n) => n.start >= 0 && n.start < 4)).toBe(true);
  });
});

describe('groove: bossa and dream', () => {
  const chords = [chord(0, 2, 0, [60, 64, 67]), chord(2, 2, 5, [60, 65, 69])];

  it('bossa keeps the beat under a rim click on the bossa pattern', () => {
    // 120 BPM: bar 2 s, 16th 0.125 s.
    const hits = bossaDrums(120, 0, 2, 1);
    expect(hits.filter((h) => h.kind === 'shell').map((h) => h.time)).toEqual(BOSSA.map((s) => s * 0.125));
    const loud = hits.filter((h) => h.kind === 'kick' && h.velocity >= 0.4).map((h) => h.time);
    expect(loud).toEqual([0, 0.5, 1, 1.5]);
    expect(bossaDrums(120, 0, 8, 0).length).toBeLessThan(bossaDrums(120, 0, 8, 1).length);
    expect(grooveDrums('bossa', 120, 0, 2, 1)).toEqual(hits);
  });

  it('the guitar plucks the chord that is sounding, with root and fifth under it', () => {
    const notes = bossa(chords, 120, 0, 4, 1);
    const bass = notes.filter((n) => n.bass);
    expect(bass.map((n) => n.midi)).toEqual([36, 43, 36, 43, 41, 48, 41, 48]);
    // Bar 2 plucks F (F A C), never C's E or G.
    const bar2 = notes.filter((n) => !n.bass && n.start >= 2).map((n) => n.midi % 12);
    expect(new Set(bar2)).toEqual(new Set([0, 5, 9]));
    expect(bossa([], 120, 0, 4)).toEqual([]);
  });

  it('the sparse feel is a ballad played by a person: picked chord tones, root on 1, no two bars alike', () => {
    const long = Array.from({ length: 8 }, (_, i) => chord(i * 2, 2, i % 2 ? 5 : 0, i % 2 ? [60, 65, 69] : [60, 64, 67]));
    const notes = bossa(long, 120, 0, 16, 0);
    // Every note that rings belongs to the chord sounding then (suspensions, grace and passing notes are short).
    for (const n of notes.filter((x) => !x.bass && x.duration > 0.3)) {
      const c = long.find((x) => n.start >= x.start - 0.05 && n.start < x.start + x.duration + 0.05)!;
      expect(c.voicing.some((m) => m % 12 === n.midi % 12) || long.some((x) => x.voicing.includes(n.midi))).toBe(true);
    }
    // The root on (about) beat 1 of every bar.
    for (let k = 0; k < 8; k++) expect(notes.some((n) => n.bass && Math.abs(n.start - 2 * k) < 0.06)).toBe(true);
    // Bars are picked in different ways, and velocities spread like a hand, not a sequencer.
    const shape = (k: number): string => notes.filter((n) => !n.bass && n.start >= 2 * k && n.start < 2 * k + 2).map((n) => Math.round((n.start - 2 * k) / 0.125)).join();
    expect(new Set([0, 1, 2, 3, 4, 5, 6, 7].map(shape)).size).toBeGreaterThan(3);
    const v = notes.filter((n) => !n.bass).map((n) => n.velocity);
    expect(Math.max(...v) / Math.min(...v)).toBeGreaterThan(1.6);
    // The same take plays the same way every time.
    expect(bossa(long, 120, 0, 16, 0)).toEqual(notes);
    expect(bossaDrums(120, 0, 2, 0).filter((h) => h.kind === 'kick').map((h) => h.time)).toEqual([0, 1]);
  });

  it('dream keeps a quiet, sparse beat and holds each chord into the next', () => {
    const d = grooveDrums('dream', 80, 0, 12, 2);
    const plain = grooveDrums('lofi', 80, 0, 12, 0);
    expect(d.length).toBe(plain.length); // always the sparsest beat, whatever the feel
    expect(Math.max(...d.map((h) => h.velocity))).toBeLessThan(Math.max(...plain.map((h) => h.velocity)));
    expect(grooveTempo('dream', 149)).toBe(74.5);
    const p = pads(chords, 4, 0).filter((n) => !n.bell);
    expect(p.filter((n) => n.start === 0).map((n) => n.midi)).toEqual([36, 60, 64, 67]);
    expect(p.every((n) => n.duration > 2)).toBe(true);
    expect(p.every((n) => n.duration < 2.5)).toBe(true); // and lets go soon after
    // The normal feel adds weight underneath, nothing on top.
    const more = pads(chords, 4, 1).filter((n) => !n.bell);
    expect(more.length).toBe(p.length + 2);
    expect(Math.max(...more.map((n) => n.midi))).toBe(69);
    // Twinkles: a few high chord tones per chord, off the beat.
    const bells = pads(chords, 4, 1, 120).filter((n) => n.bell);
    expect(bells.length).toBeGreaterThan(0);
    for (const b of bells) {
      expect(b.midi).toBeGreaterThanOrEqual(79);
      const c = chords.find((x) => b.start >= x.start && b.start < x.start + x.duration)!;
      expect(c.voicing.map((m) => m % 12)).toContain(b.midi % 12);
    }
  });
});

describe('groove: bass', () => {
  // One bar each of C and F at 60 bpm (a bar = 4 s).
  const two = [chord(0, 4, 0, [60, 64, 67]), chord(4, 4, 5, [60, 65, 69])];

  it('plays the root as each chord lands, low and round', () => {
    const b = bassLine('lofi', two, 60, 0, 8, 0);
    expect(b.map((n) => n.midi)).toEqual([36, 41]);
    // A hair behind the beat, like a player.
    b.forEach((n, i) => {
      expect(n.start - 4 * i).toBeGreaterThan(0.004);
      expect(n.start - 4 * i).toBeLessThan(0.03);
    });
    expect(b.every((n) => n.midi >= 33 && n.midi <= 45 && n.bass)).toBe(true);
    expect(b.every((n) => n.duration <= 1.6 + 1e-9)).toBe(true); // a bass note, not a pad
  });

  it('adds beat 3 at the normal feel, the fifth and a walk-up when busy', () => {
    const near = <T extends { start: number }>(ns: T[], t: number): T | undefined => ns.find((n) => Math.abs(n.start - t) < 0.04);
    const normal = bassLine('lofi', two, 60, 0, 8, 1).filter((n) => n.velocity > 0.35); // ghost notes aside
    expect(normal.map((n) => Math.round(n.start))).toEqual([0, 2, 4, 6]);
    expect(normal[1].midi % 12).toBe(0); // C (maybe popped up an octave)
    const busy = bassLine('lofi', two, 60, 0, 8, 2);
    expect(near(busy, 2)?.midi).toBe(43); // G under C
    expect(near(busy, 3.5)?.midi).toBe(40); // E, just below the F that comes next
    // Not a sequencer: the velocities differ.
    expect(new Set(normal.map((n) => n.velocity.toFixed(3))).size).toBe(normal.length);
  });

  it('holds one root per chord in Dream, and leaves Latin and bossa their own bass', () => {
    const d = bassLine('dream', two, 60, 0, 8, 2);
    expect(d.map((n) => n.start)).toEqual([0, 4]);
    expect(d[0].duration).toBeGreaterThan(3.5);
    expect(bassLine('latin', two, 60, 0, 8, 1)).toEqual([]);
    expect(bassLine('bossa', two, 60, 0, 8, 1)).toEqual([]);
  });
});
