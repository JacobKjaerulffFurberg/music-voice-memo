/**
 * The beat you can feel: a short buzz on each beat, a little stronger on the one. Silent, so it
 * never ends up in the recording (most people sing without headphones). In the app: the native
 * haptics (Android and iOS). In a browser: the vibration API (Android; iPhone browsers have none).
 */
import { isNativeApp } from './export/mp3';

let native: Promise<typeof import('@capacitor/haptics')> | null = null;

const KEY = 'hum-buzz';
/** How strong the beat buzz is, 0 (off) to 1. Default a bit over half. */
export function buzzLevel(): number {
  try {
    const v = localStorage.getItem(KEY);
    return v === null || v === '' ? 0.6 : Math.max(0, Math.min(1, Number(v)));
  } catch {
    return 0.6;
  }
}
export function setBuzzLevel(v: number): void {
  try {
    localStorage.setItem(KEY, String(Math.max(0, Math.min(1, v))));
  } catch {
    // Private mode: just not remembered.
  }
}

export function beatPulse(one: boolean): void {
  const level = buzzLevel();
  if (level <= 0.02) return;
  try {
    if (isNativeApp()) {
      native ??= import('@capacitor/haptics');
      void native
        .then(({ Haptics, ImpactStyle }) => {
          // Three steps of the motor's own strengths; the one is always a step above the others.
          const steps = [ImpactStyle.Light, ImpactStyle.Medium, ImpactStyle.Heavy];
          const base = level >= 0.75 ? 1 : 0;
          const style = steps[Math.min(2, base + (one ? 1 : 0))];
          // The softest setting buzzes the one only, lightly.
          if (level < 0.34 && !one) return;
          return Haptics.impact({ style: level < 0.34 ? ImpactStyle.Light : style });
        })
        .catch(() => undefined);
      return;
    }
    navigator.vibrate?.(Math.round((one ? 35 : 15) * (0.4 + 1.2 * level)));
  } catch {
    // No motor, or not allowed: the beat is still on screen.
  }
}
