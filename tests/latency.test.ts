import { describe, expect, it } from 'vitest';
import { clickDelay, lockedFirstBeat } from '../src/audio/latency';

const SR = 48000;
/** A quiet room with clicks arriving `delay` ms after each one is heard. */
function room(clicks: number[], startPerf: number, delay: number, level = 0.4, noise = 0.002): Float32Array {
  const x = new Float32Array(SR * 5);
  for (let i = 0; i < x.length; i++) x[i] = (Math.random() * 2 - 1) * noise;
  for (const P of clicks) {
    const at = Math.round(((P + delay - startPerf) / 1000) * SR);
    for (let k = 0; k < 0.04 * SR && at + k < x.length; k++) x[at + k] += level * Math.sin((2 * Math.PI * 1760 * k) / SR) * Math.exp(-k / (0.01 * SR));
  }
  return x;
}

describe('beat lock', () => {
  const start = 10_000;
  const clicks = [0, 1, 2, 3, 4, 5].map((k) => start + 500 + k * 600);

  it('finds how late the clicks come back', () => {
    expect(clickDelay(room(clicks, start, 87), SR, start, clicks)).toBeCloseTo(87, -0.5);
    expect(clickDelay(room(clicks, start, 310), SR, start, clicks)).toBeCloseTo(310, -0.5);
  });

  it('gives up when the clicks can not be heard', () => {
    expect(clickDelay(room(clicks, start, 87, 0), SR, start, clicks)).toBeNull();
    expect(clickDelay(room(clicks, start, 87, 0.01, 0.01), SR, start, clicks)).toBeNull();
  });

  it('puts the bar line where it was heard, plus the delay', () => {
    // Bar heard 1.3 s after the recording began, 100 ms delay, 120 BPM (2 s bars).
    expect(lockedFirstBeat(start + 1300, 100, start, 0.5)).toBeCloseTo(1.4, 6);
    expect(lockedFirstBeat(start + 3300, 100, start, 0.5)).toBeCloseTo(1.4, 6);
  });
});
