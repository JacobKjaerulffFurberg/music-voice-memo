import { describe, expect, it } from 'vitest';
import type { DrumHit } from '../src/music/arrange';
import { nudge, partEnergy, withJoins } from '../src/music/sections';

const beat = 0.5; // 120 BPM
const bars: [number, number] = [1, 1 + 8 * beat]; // two bars
const groove: DrumHit[] = [];
for (let t = bars[0]; t < bars[1] - 1e-9; t += beat / 2) groove.push({ time: t, kind: 'hat', velocity: 0.5 });
for (let t = bars[0]; t < bars[1] - 1e-9; t += 4 * beat) groove.push({ time: t, kind: 'kick', velocity: 0.9 });

describe('sections', () => {
  it('a chorus is fuller than a verse, an intro calmer', () => {
    expect(partEnergy('Chorus').drums).toBeGreaterThan(partEnergy('Verse').drums);
    expect(partEnergy('Intro').level).toBeLessThan(1);
    expect(partEnergy('Whatever')).toEqual(partEnergy('Verse'));
    expect(nudge(2, 1)).toBe(2);
    expect(nudge(0, -1)).toBe(0);
  });

  it('fills the last two beats when another part follows', () => {
    const out = withJoins(groove, { bars, bpm: 120, fillOut: true, accentIn: false });
    const tail = out.filter((h) => h.time >= bars[1] - 2 * beat);
    expect(tail.some((h) => h.kind === 'hat')).toBe(false);
    const fill = tail.filter((h) => h.kind === 'snare');
    expect(fill.length).toBeGreaterThan(4);
    expect(fill[fill.length - 1].velocity).toBeGreaterThan(fill[0].velocity);
    expect(Math.max(...out.map((h) => h.time))).toBeLessThan(bars[1]);
    // Earlier bars are left alone.
    const early = (hs: DrumHit[]): string[] => hs.filter((h) => h.time < bars[1] - 2 * beat - 0.05).map((h) => `${h.time}${h.kind}${h.velocity}`).sort();
    expect(early(out)).toEqual(early(groove));
  });

  it('accents the first beat when a part came before, once', () => {
    const out = withJoins(groove, { bars, bpm: 120, fillOut: false, accentIn: true });
    const one = out.filter((h) => Math.abs(h.time - bars[0]) < 1e-6);
    expect(one.filter((h) => h.kind === 'kick')).toHaveLength(1);
    expect(one.find((h) => h.kind === 'kick')?.velocity).toBe(1);
    expect(one.some((h) => h.kind === 'openhat')).toBe(true);
  });

  it('a part on its own is untouched', () => {
    expect(withJoins(groove, { bars, bpm: 120, fillOut: false, accentIn: false })).toBe(groove);
  });
});
