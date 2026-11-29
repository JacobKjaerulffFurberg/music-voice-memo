/**
 * Beat lock: where the beat really is in a take. Two audio clocks are involved (the clicks you
 * hear, the mic you sing into), each with its own delay. Both are put on the page's clock
 * (performance.now), and one measured number covers the rest: how long after a click is heard it
 * shows up in a recording. It is measured once by playing clicks and listening for them.
 */

/** When context time `t` is heard, on the page's clock (ms). */
export function perfAt(ctx: BaseAudioContext, t: number): number {
  const ts = (ctx as AudioContext).getOutputTimestamp?.();
  if (ts && typeof ts.contextTime === 'number' && typeof ts.performanceTime === 'number' && ts.performanceTime > 0) {
    return ts.performanceTime + (t - ts.contextTime) * 1000;
  }
  return performance.now() + (t - ctx.currentTime) * 1000;
}

/**
 * How long after each click was heard it shows up in the recording (ms): the median over the
 * clicks, or null when they can't be told apart from the room (too quiet, headphones on, noise).
 * `startPerf`: the recording's first sample on the page's clock; `clickPerfs`: each click, heard.
 */
export function clickDelay(samples: Float32Array, sampleRate: number, startPerf: number, clickPerfs: number[]): number | null {
  const ds: number[] = [];
  for (const P of clickPerfs) {
    const e = Math.round(((P - startPerf) / 1000) * sampleRate);
    const a = Math.max(0, e - Math.round(0.03 * sampleRate));
    const b = Math.min(samples.length, e + Math.round(0.55 * sampleRate));
    if (b - a < 100) continue;
    let peak = 0;
    for (let i = a; i < b; i++) peak = Math.max(peak, Math.abs(samples[i]));
    // The room just before: the click must stand well clear of it.
    const n0 = Math.max(0, a - Math.round(0.1 * sampleRate));
    let e2 = 0;
    for (let i = n0; i < a; i++) e2 += samples[i] * samples[i];
    const noise = a > n0 ? Math.sqrt(e2 / (a - n0)) : 0;
    if (peak < 0.01 || peak < noise * 8) continue;
    const th = peak * 0.35;
    let i = a;
    while (i < b && Math.abs(samples[i]) < th) i++;
    ds.push(startPerf + (i / sampleRate) * 1000 - P);
  }
  if (ds.length < 3) return null;
  ds.sort((x, y) => x - y);
  const med = ds[ds.length >> 1];
  const dev = ds.map((d) => Math.abs(d - med)).sort((x, y) => x - y)[ds.length >> 1];
  return dev > 10 ? null : med;
}

/**
 * Where the first bar line falls in a take (s, within the first bar): the count-in's bar line
 * (heard at `barPerf`), plus the measured delay, from the recording's first sample.
 */
export function lockedFirstBeat(barPerf: number, delayMs: number, startPerf: number, beatSec: number): number {
  const bar = 4 * beatSec;
  const t = (barPerf + delayMs - startPerf) / 1000;
  return ((t % bar) + bar) % bar;
}
