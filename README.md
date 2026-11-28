# Voice Memo → DAW

Press record, sing or hum an idea, press stop. The app gives you the settings to continue in a DAW:
BPM and first-beat offset, key (top 3 + audio key), tuning offset (cents / A4 Hz), and the melody as notes.
You can export .mid, .wav, .json and .txt.

```bash
npm install
npm run dev        # http://localhost:5173  (debug page: /debug.html)
npm test           # Vitest, synthesized signals
npm run build      # typecheck + production build
```

## Layout

| Path | What |
| --- | --- |
| `src/audio/recorder.ts`, `recorder-worklet.ts` | getUserMedia (AEC/NS/AGC off) → AudioWorklet → mono Float32Array at the native rate |
| `src/analysis/pitch.ts` | YIN f0 tracker (decimates to ~16 kHz, 5 ms hop, parabolic interpolation) |
| `src/analysis/tuning.ts` | Circular-median cents offset of stable voiced frames → cents + A4 Hz |
| `src/analysis/notes.ts` | Median filter, split on >70 c jumps / voicing gaps / energy dips, drop <80 ms, quantise after tuning removal |
| `src/analysis/key.ts` | Krumhansl–Schmuckler on the duration-weighted pitch-class histogram |
| `src/analysis/tempo.ts` | Continuous-time IOI autocorrelation + comb, least-squares grid fit, fold into 70–160 |
| `src/analysis/pipeline.ts` | Pure `analyze(samples, sampleRate, externalInputs?)` |
| `src/analysis/worker.ts`, `client.ts` | Web Worker host + main-thread client |
| `src/export/midi.ts`, `wav.ts`, `summary.ts` | SMF writer (first downbeat = bar 1, pickups shifted into a leading bar), WAV enc/dec, summaries |
| `src/storage/db.ts` | IndexedDB (metadata and audio in separate stores) |
| `src/ui/*` | App shell, canvas piano roll, player with click track |

## Notes on engines

Everything is pure TypeScript (no WASM). essentia.js was removed in 2026-11: it is AGPL-3.0, which does not fit a paid
closed app, and an A/B run on 36 sung takes gave the same key and tempo without it, about twice as fast.

- **Pitch / f0:** pure-TS YIN.
- **Key:** note-based Krumhansl–Schmuckler; with fewer than 6 notes, KS on the voiced f0 frames.
- **Tempo:** note-IOI estimate + grid fit, folded into 70–160 BPM.

## Mobile / Capacitor caveats

- Downloads use `<a download>`. In a Capacitor shell, swap this for the Filesystem/Share plugins.
- iOS needs the AudioContext started from a user gesture; the Record button does this.
