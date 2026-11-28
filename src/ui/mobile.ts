/**
 * Minimal phone page: press the big button, sing, stop. You get key, tempo,
 * your pitch line over the notes it was heard as, and floaty keys playing
 * chords that follow the melody. Chords can be spiced up, or changed one by
 * one (tap = pick, swipe up/down = try the next best); the key can be fixed.
 *
 * Shares takes (IndexedDB), analysis and playback with the DAW page.
 */

import { analyzeInWorker } from '../analysis/client';
import { liveGuess, newLiveState } from '../analysis/live';
import { hzToMidi, keyName, noteName, scalePitchClasses } from '../analysis/music';
import { fitGridAtBpm, onsetsFromNotes, tempoNearHint } from '../analysis/tempo';
import type { Note } from '../analysis/types';
import { micPermissionGranted, Recorder } from '../audio/recorder';
import { effectiveAnalysis, effectiveSettings, newId, type Layer, type Settings, type StoredRecording } from '../model';
import { chordChoices, flavours, prefersSharps, SPICE_LEVELS, type Chord, type ChordChoice } from '../music/arrange';
import { bassLine, bossa, DEFAULT_VIBE, dustOf, GENRES, genreOf, grooveDrums, grooveTempo, montuno, pads, VIBES, vibeOf, wearVibe } from '../music/groove';
import { foldOntoLoop, roughLevel } from '../music/layers';
import { cancelBleed, findDelay } from '../audio/bleed';
import { alignToGrid, lofiDownbeat } from '../music/lofi';
import { takeChords } from '../music/progression';
import { keyChoices } from '../music/wand';
import type { Mode } from '../analysis/types';
import { velocityOf } from '../analysis/velocity';
import { beatPulse } from '../haptics';
import { appendDraft, clearDraft, deleteRecording, listRecordings, loadRecording, saveRecording as storeRecording, takeDraft } from '../storage/db';
import { Player, type PlayOptions } from './player';
import { tuneVoice } from '../music/tune';
import { encodeMp3, fileName, handOver, isNativeApp } from '../export/mp3';
import { buildLabel, checkForUpdate, installApk, installWebUpdate, markAppReady, type UpdateState } from '../app-update';
import { buyUnlock, FREE_IDEAS, initUnlock, restoreUnlock, unlocked, unlockPrice } from '../unlock';

/** Colours of the sung layers' lines and chips, in order. */
const LAYER_COLOURS = ['--accent', '--keys', '--note'];

/** The loading tune: how high each of its notes sits (px above the line). */
const LOAD_TUNE = [0, 8, 16, 8, 20, 12, 4, 14, 24, 10];

/** Height of the chord-name band along the top of the melody (a touch target). */
const HEAD = 44;


type View = 'idle' | 'recording' | 'analyzing' | 'result';

const ICON = {
  list: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><path d="M4 7h16M4 12h16M4 17h10"/></svg>',
  more: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><path d="M4 8h9M19 8h1M4 16h1M11 16h9"/><circle cx="16" cy="8" r="2.2"/><circle cx="8" cy="16" r="2.2"/></svg>',
  loop: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M17 3l3 3-3 3"/><path d="M4 11V9a3 3 0 0 1 3-3h13"/><path d="M7 21l-3-3 3-3"/><path d="M20 13v2a3 3 0 0 1-3 3H4"/></svg>',
  drums: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><ellipse cx="12" cy="10" rx="8" ry="3.2"/><path d="M4 10v6.5c0 1.8 3.6 3.2 8 3.2s8-1.4 8-3.2V10"/><path d="M8.5 12.8v6.3M15.5 12.8v6.3"/><path d="M3 3.5l6.5 5M21 3.5l-6.5 5"/></svg>',
  keys: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="5" width="18" height="14" rx="2"/><path d="M9 13v6M15 13v6"/><path d="M7.5 5v8h3V5M13.5 5v8h3V5"/></svg>',
  play: '<svg viewBox="0 0 24 24" fill="currentColor"><path d="M8 5.5v13a1 1 0 0 0 1.5.86l10.5-6.5a1 1 0 0 0 0-1.72L9.5 4.64A1 1 0 0 0 8 5.5z"/></svg>',
  wand: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="m21.64 3.64-1.28-1.28a1.21 1.21 0 0 0-1.72 0L2.36 18.64a1.21 1.21 0 0 0 0 1.72l1.28 1.28a1.2 1.2 0 0 0 1.72 0L21.64 5.36a1.2 1.2 0 0 0 0-1.72"/><path d="m14 7 3 3"/><path d="M5 6v4"/><path d="M19 14v4"/><path d="M10 2v2"/><path d="M7 8H3"/><path d="M21 16h-4"/><path d="M11 3H9"/></svg>',
  undo: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M9 14L4 9l5-5"/><path d="M4 9h10.5a5.5 5.5 0 0 1 0 11H11"/></svg>',
  mic: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M12 19v3"/><path d="M19 10v2a7 7 0 0 1-14 0v-2"/><rect x="9" y="2" width="6" height="13" rx="3"/></svg>',
  stop: '<svg viewBox="0 0 24 24" fill="currentColor"><rect x="6.5" y="6.5" width="11" height="11" rx="2"/></svg>',
  sparkle: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect x="9" y="3" width="6" height="11" rx="3"/><path d="M6 11a6 6 0 0 0 12 0M12 17v4"/><path d="M20 4l.5 1.5L22 6l-1.5.5L20 8l-.5-1.5L18 6l1.5-.5z" fill="currentColor"/></svg>',
  cup: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M4 10h13v4a6 6 0 0 1-6 6H10a6 6 0 0 1-6-6z"/><path d="M17 11h1.5a2.5 2.5 0 0 1 0 5H16.5"/><path d="M8 3c-.6 1 .6 2 0 3M12 3c-.6 1 .6 2 0 3"/></svg>',
};

const TEMPLATE = `
<div class="m" id="m">
  <header class="m-top">
    <button class="m-icon" id="m-takes" aria-label="Takes">${ICON.list}</button>
    <span class="m-title" id="m-title" aria-label="Rename"></span>
    <span class="m-top-r">
      <button class="m-icon" id="m-undo" aria-label="Undo" hidden>${ICON.undo}</button>
      <button class="m-icon" id="m-adv" aria-label="More controls" aria-pressed="false">${ICON.more}</button>
    </span>
  </header>

  <section class="m-stage" id="m-stage">
    <div class="m-stage-top"><canvas class="m-roll" id="m-roll"></canvas><div class="m-room" aria-hidden="true"><b>lo-fi <span>your life</span></b></div></div>
    <button class="m-rec" id="m-rec" aria-label="Record"><span></span></button>
    <div class="m-stage-bot">
      <div class="m-live" id="m-live"></div>
      <div class="m-timer" id="m-timer"></div>
      <button class="m-tap" id="m-tap" aria-label="Tap the tempo four times, then sing after four clicks"><span class="m-tap-dots" id="m-tap-dots"><i></i><i></i><i></i><i></i></span><b id="m-tap-label">tap tempo</b></button>
      <p class="m-hint" id="m-hint"></p>
    </div>
  </section>

  <section class="m-result" id="m-result" hidden>
    <div class="m-facts m-more">
      <button class="m-fact" id="m-key-fact" aria-label="Change the key"><b id="m-key">—</b><span id="m-mode">key</span></button>
      <button class="m-fact" id="m-bpm-fact" aria-label="Halve or double the tempo"><b id="m-bpm">—</b><span>bpm</span></button>
      <button class="m-fact m-enh" id="m-enhance" aria-label="Enhance: slower, more careful analysis">✦</button>
      <button class="m-fact m-exp" id="m-export" aria-label="Export as MP3"><span>MP3</span></button>
      <a class="m-fact m-daw" href="./" aria-label="Open the full editor"><span>DAW</span></a>
    </div>
    <div class="m-melody-wrap">
      <canvas class="m-melody" id="m-melody"></canvas>
      <div class="m-lays" id="m-lays"></div>
      <button class="m-wand" id="m-wand" aria-label="Magic wand: try the song in another key it fits">${ICON.wand}</button>
      <button class="m-vfx" id="m-vfx" aria-label="Voice effects">${ICON.sparkle}<span class="m-pips" id="m-vfx-pips"></span></button>
      <button class="m-chill" id="m-chill" aria-label="Chill the chords">${ICON.cup}<span class="m-pips" id="m-chill-pips"></span></button>
      <div class="m-toast" id="m-toast" aria-live="polite"></div>
    </div>
    <div class="m-chords m-more" id="m-chords"></div>
    <div class="m-track" id="m-vibes">${VIBES.map((v) => `<button class="m-vibe" data-vibe="${v.id}" aria-pressed="false"><i></i>${v.label}</button>`).join('')}</div>
    <div class="m-dials m-more">
      <button class="m-dial m-part" id="m-drums" aria-label="Drums" aria-pressed="false">${ICON.drums}</button>
      <button class="m-dial m-part" id="m-chordsbtn" aria-label="Chords" aria-pressed="true">${ICON.keys}</button>
      <button class="m-dial" id="m-spice" aria-label="Spice up the chords"><span class="m-peppers" id="m-peppers"></span></button>
    </div>
    <div class="m-track m-more">
      <button class="m-feel" id="m-drumfeel" aria-label="How much the drums do">${ICON.drums}<span class="m-pips" id="m-drumfeel-pips"></span></button>
      <button class="m-feel" id="m-keysfeel" aria-label="How much the piano does">${ICON.keys}<span class="m-pips" id="m-keysfeel-pips"></span></button>
      <button class="m-feel" id="m-genre" aria-label="Genre">Lo-fi</button>
    </div>
    <div class="m-track m-more">
      <button class="m-toggle" id="t-voice" aria-pressed="true">Voice</button>
      <button class="m-toggle" id="t-tune" aria-pressed="false" aria-label="Tune the voice onto its notes">Tune</button>
      <button class="m-toggle" id="t-melody" aria-pressed="false">Melody</button>
      <button class="m-toggle" id="t-rain" aria-pressed="false">Rain</button>
      <button class="m-toggle" id="t-loop" aria-pressed="true">Loop</button>
    </div>
    <div class="m-track m-more m-upd">
      <span class="m-ver" id="m-ver"></span>
      <a class="m-ver" href="https://jacobkjaerulfffurberg.github.io/music-voice-memo/privacy.html" target="_blank" rel="noopener">Privacy</a>
      <button class="m-toggle" id="m-update" hidden>Check for update</button>
    </div>
    <label class="m-track m-more m-dust"><span>Dust</span><input type="range" id="m-dust" min="0" max="100" step="1" aria-label="Dust"></label>
    <div class="m-track m-more" id="m-layers" hidden></div>
    <div class="m-controls">
      <button class="m-side rec" id="m-new" aria-label="Record a new idea"><span></span></button>
      <button class="m-play" id="m-play" aria-label="Play">${ICON.play}</button>
      <button class="m-side m-layer" id="m-layer" aria-label="Sing over it">${ICON.mic}<span class="m-layer-n" id="m-layer-n"></span></button>
    </div>
  </section>

  <div class="m-sheet" id="m-sheet" hidden>
    <div class="m-sheet-panel"><div class="m-sheet-grip"></div><div id="m-list"></div></div>
  </div>
  <div class="m-gone" id="m-gone" hidden><span id="m-gone-name"></span><button id="m-gone-undo">Undo</button></div>
  <div class="m-sheet" id="m-picker" hidden>
    <div class="m-sheet-panel"><div class="m-sheet-grip"></div><div id="m-picker-body"></div></div>
  </div>
  <button class="m-upd-pill" id="m-upd-pill" hidden>New version · update</button>
  <div class="m-busy" id="m-busy" hidden>
    <div class="m-load" id="m-busy-load"></div>
    <p class="m-hint" id="m-busy-word"></p>
    <div class="m-busy-acts" id="m-busy-acts" hidden>
      <button class="m-busy-go" id="m-busy-share">Share</button>
      <button class="m-busy-x" id="m-busy-done">Done</button>
    </div>
  </div>
  <div class="m-sheet" id="m-keys" hidden>
    <div class="m-sheet-panel"><div class="m-sheet-grip"></div><div id="m-keys-body"></div></div>
  </div>
  <div class="m-sheet" id="m-pay" hidden>
    <div class="m-sheet-panel"><div class="m-sheet-grip"></div><div id="m-pay-body"></div></div>
  </div>
</div>`;

const fmt = (sec: number): string => {
  const s = Math.max(0, Math.floor(sec));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
};

/**
 * Notes that were heard outside the key and moved into it ("fit to key"):
 * where each was actually sung, and which shown note it became. Drawn dotted;
 * tapping one puts the note back there.
 */
function heardOutside(raw: Note[], shown: Note[], scale: Set<number> | null): { i: number; midi: number }[] {
  if (!scale) return [];
  const out: { i: number; midi: number }[] = [];
  for (const r of raw) {
    if (scale.has(((r.midi % 12) + 12) % 12)) continue;
    let best = -1;
    let most = 0;
    shown.forEach((e, i) => {
      const o = Math.min(r.start + r.duration, e.start + e.duration) - Math.max(r.start, e.start);
      if (o > most) {
        most = o;
        best = i;
      }
    });
    if (best >= 0 && shown[best].midi !== r.midi && Math.abs(shown[best].midi - r.midi) <= 2) out.push({ i: best, midi: r.midi });
  }
  return out;
}

/** A note carried through a time map (start and end both moved). */
function moved(n: Note, map: (t: number) => number): Note {
  const start = map(n.start);
  return { ...n, start, duration: Math.max(0.02, map(n.start + n.duration) - start) };
}

export function mountMobile(root: HTMLElement): void {
  root.innerHTML = TEMPLATE;
  // The app is the phone page only: no desktop editor to open.
  if (isNativeApp()) root.querySelector('.m-daw')?.remove();
  const $ = <T extends HTMLElement>(id: string): T => root.querySelector<T>(`#${id}`) as T;
  const stage = $<HTMLElement>('m-stage');
  const result = $<HTMLElement>('m-result');
  const recBtn = $<HTMLButtonElement>('m-rec');
  root.addEventListener('pointerdown', (e) => {
    const b = (e.target as HTMLElement).closest<HTMLElement>('.m-rec, .m-play, .m-side');
    if (!b) return;
    const ring = document.createElement('i');
    ring.className = 'm-ripple';
    ring.addEventListener('animationend', () => ring.remove());
    b.appendChild(ring);
  });
  const live = $<HTMLDivElement>('m-live');
  const timer = $<HTMLDivElement>('m-timer');
  const hint = $<HTMLParagraphElement>('m-hint');
  const title = $<HTMLSpanElement>('m-title');
  const canvas = $<HTMLCanvasElement>('m-melody');
  const chordsEl = $<HTMLDivElement>('m-chords');
  const playBtn = $<HTMLButtonElement>('m-play');
  const sheet = $<HTMLDivElement>('m-sheet');
  const listEl = $<HTMLDivElement>('m-list');
  const toggles = {
    voice: $<HTMLButtonElement>('t-voice'),
    melody: $<HTMLButtonElement>('t-melody'),
    loop: $<HTMLButtonElement>('t-loop'),
  };

  const player = new Player();
  let view: View = 'idle';
  let current: StoredRecording | null = null;
  let chords: Chord[] = [];
  /** The melody as the chords and playback use it (interpreted, or hand-edited). */
  let shown: Note[] = [];
  let ghosts: { i: number; midi: number }[] = [];
  let drag: { i: number; y: number; from: number; midi: number; moved: boolean; ghost: number | null } | null = null;
  let cue = 0;
  let recStart = 0;
  let starting = false;
  /** Singing over the loop right now: the looped span, where playback was when the mic started, and the round-trip delay. */
  let layering: { lp: [number, number]; p0: number; lat: number } | null = null;
  /** The live pitch line while singing over: where on the take, which pitch, when. */
  const jam: { t: number; m: number; at: number }[] = [];
  /** The note whose name is shown for a moment (tapped or being dragged). */
  let tapInfo: { i: number; midi: number; until: number } | null = null;

  const on = (b: HTMLButtonElement): boolean => b.getAttribute('aria-pressed') === 'true';

  // What plays along, per take: chords (on by default), lo-fi drums, rain.
  // With drums on, the recording is also slid and gently stretched onto their grid.
  const drumsOn = (r: { drums?: boolean } | null = current): boolean => !!r?.drums;
  const keysOn = (r: { keys?: boolean } | null = current): boolean => r?.keys !== false;
  const rainOn = (r: { rain?: boolean } | null = current): boolean => !!r?.rain;
  const drumsBtn = $<HTMLButtonElement>('m-drums');
  const keysBtn = $<HTMLButtonElement>('m-chordsbtn');
  const rainBtn = $<HTMLButtonElement>('t-rain');
  drumsBtn.addEventListener('click', () => {
    if (!current) return;
    current.drums = !drumsOn();
    cue = 0; // the recording moved onto / off the grid: old positions no longer mean the same
    refresh();
    if (!player.playing) player.seek(cue);
  });
  keysBtn.addEventListener('click', () => {
    if (!current) return;
    current.keys = !keysOn();
    refresh();
  });
  // A word over the melody for a moment: what a tap just changed.
  const toast = $<HTMLDivElement>('m-toast');
  let toastTimer: ReturnType<typeof setTimeout> | null = null;
  function flashHint(text: string): void {
    toast.textContent = text;
    toast.classList.add('show');
    if (toastTimer) clearTimeout(toastTimer);
    toastTimer = setTimeout(() => toast.classList.remove('show'), 1600);
  }
  // Chill (on the melody, always there): calmer chord changes, per take. Tap = calmer, then back.
  const CHILL = ['as sung', 'chill: one a bar', 'extra chill: one every two bars'];
  const chillOf = (r: { chill?: number } | null): number => Math.max(0, Math.min(2, r?.chill ?? 0));
  $<HTMLButtonElement>('m-chill').addEventListener('click', () => {
    if (!current) return;
    current.chill = (chillOf(current) + 1) % 3;
    refresh();
    // Say what it is now, for a moment, where the hints go.
    flashHint(CHILL[current.chill]);
  });
  // Voice effects (on the melody, always there): tap to crank them, per take.
  const VFX = ['voice: natural', 'voice: warm room', 'voice: old radio + echo'];
  const vfxOf = (r: { voiceFx?: number } | null): number => Math.max(0, Math.min(2, r?.voiceFx ?? 1));
  $<HTMLButtonElement>('m-vfx').addEventListener('click', () => {
    if (!current) return;
    current.voiceFx = (vfxOf(current) + 1) % 3;
    refresh();
    flashHint(VFX[current.voiceFx]);
  });
  // How much each player does, per take: 0 sparse · 1 normal (default) · 2 busy.
  const FEEL = ['Super chill', 'Normal', 'Busy'];
  const feelOf = (v: number | undefined): number => Math.max(0, Math.min(2, v ?? 1));
  $<HTMLButtonElement>('m-drumfeel').addEventListener('click', () => {
    if (!current) return;
    current.drumFeel = (feelOf(current.drumFeel) + 1) % 3;
    refresh();
  });
  $<HTMLButtonElement>('m-keysfeel').addEventListener('click', () => {
    if (!current) return;
    current.keysFeel = (feelOf(current.keysFeel) + 1) % 3;
    refresh();
  });
  // Genre (in More): which band plays along. Tap = the next one.
  $<HTMLButtonElement>('m-genre').addEventListener('click', () => {
    if (!current) return;
    const at = GENRES.findIndex((g) => g.id === genreOf(current));
    current.genre = GENRES[(at + 1) % GENRES.length].id;
    refresh();
  });

  // Vibes: one word sets the app's colour, how the take is read and the band. Tap the lit one to let go of it.
  const vibesEl = $<HTMLDivElement>('m-vibes');
  function paint(id: string | undefined): void {
    const rootEl = document.documentElement;
    if (id) rootEl.dataset.vibe = id;
    else delete rootEl.dataset.vibe;
    try {
      localStorage.setItem('hum-vibe', id ?? '');
    } catch {
      // Private mode: just not remembered.
    }
    document.querySelector('meta[name="theme-color"]')?.setAttribute('content', getComputedStyle(rootEl).getPropertyValue('--bg').trim());
    vibesEl.querySelectorAll<HTMLElement>('.m-vibe').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.vibe === id)));
  }
  try {
    paint(localStorage.getItem('hum-vibe') || undefined);
  } catch {
    // No storage: the plain look.
  }
  vibesEl.addEventListener('click', (e) => {
    const b = (e.target as HTMLElement).closest<HTMLButtonElement>('.m-vibe');
    const v = VIBES.find((x) => x.id === b?.dataset.vibe);
    if (!current || !v) return;
    if (v.id !== 'cool' && !unlocked()) return void paywall(`${v.label} is in the full version`);
    if (current.vibe === v.id) delete current.vibe;
    else {
      const moved = v.drums !== drumsOn();
      wearVibe(current, v);
      if (moved) {
        cue = 0; // the recording moved onto / off the grid
        if (!player.playing) player.seek(0);
      }
    }
    refresh();
  });

// Dust: one slider for how worn it all sounds. Heard as you drag.
  const dustEl = $<HTMLInputElement>('m-dust');
  dustEl.addEventListener('input', () => {
    if (!current) return;
    current.dust = Number(dustEl.value) / 100;
    player.setDust(current.dust);
  });
  dustEl.addEventListener('change', () => {
    if (current) void saveRecording(current, false).catch(() => undefined);
  });

  rainBtn.addEventListener('click', () => {
    if (!current) return;
    current.rain = !rainOn();
    refresh();
  });
  // Tune: the voice nudged onto its notes, per take.
  const tuneBtn = $<HTMLButtonElement>('t-tune');
  tuneBtn.addEventListener('click', () => {
    if (!current) return;
    current.tune = !current.tune;
    refresh();
  });

  // Updates (in More, and a sticker on launch when there is one): the app fetches the newest
  // version itself. On the website the newest always loads, so there it only says which build this is.
  const verEl = $<HTMLSpanElement>('m-ver');
  const updBtn = $<HTMLButtonElement>('m-update');
  const updPill = $<HTMLButtonElement>('m-upd-pill');
  verEl.textContent = `Version ${buildLabel()}`;
  let upd: UpdateState = { kind: 'current' };
  const showUpdate = (u: UpdateState): void => {
    upd = u;
    const news = u.kind === 'web' || u.kind === 'apk';
    updBtn.setAttribute('aria-pressed', String(news));
    updBtn.textContent = u.kind === 'web' ? 'Update now' : u.kind === 'apk' ? 'Get the new app' : u.kind === 'offline' ? 'Offline · retry' : 'Up to date ✓';
    updPill.hidden = !news;
  };
  /** The new app (the shell changed): fetched and installed from in here, with the same loader. */
  async function runApkUpdate(url: string): Promise<void> {
    stopPlayback();
    updPill.hidden = true;
    busy.hidden = false;
    busyActs.hidden = true;
    busyWord.classList.remove('ready');
    busyLoad.innerHTML = LOAD_TUNE.map((y) => `<i style="--y:${y}px"></i>`).join('');
    const dots = [...busyLoad.querySelectorAll<HTMLElement>('i')];
    busyWord.textContent = 'fetching the new app';
    try {
      const how = await installApk(url, (p) => dots.forEach((d, k) => d.classList.toggle('on', k < Math.round(p * dots.length))));
      busyWord.textContent =
        how === 'installing' ? 'tap Update to finish' : how === 'allow-first' ? 'allow updates for this app, then tap Update again' : 'opening the download';
    } catch (e) {
      busyWord.textContent = `couldn't get it: ${e instanceof Error ? e.message : String(e)}`;
    }
    busyShare.hidden = true;
    busyActs.hidden = false;
  }
  async function runUpdate(): Promise<void> {
    if (upd.kind === 'apk') return runApkUpdate(upd.url);
    let u: UpdateState = upd;
    if (u.kind !== 'web') {
      // Not known to be newer yet: ask first. A new app shell then waits for one more tap.
      updBtn.textContent = 'Checking…';
      u = await checkForUpdate();
      showUpdate(u);
      if (u.kind !== 'web') return; // a new app: the button now says so; the next tap gets it
    }
    stopPlayback();
    updPill.hidden = true;
    busy.hidden = false;
    busyActs.hidden = true;
    busyWord.classList.remove('ready');
    busyLoad.innerHTML = LOAD_TUNE.map((y) => `<i style="--y:${y}px"></i>`).join('');
    const dots = [...busyLoad.querySelectorAll<HTMLElement>('i')];
    busyWord.textContent = 'fetching the new version';
    try {
      await installWebUpdate(u, (p) => dots.forEach((d, k) => d.classList.toggle('on', k < Math.round(p * dots.length))));
      busyWord.textContent = 'restarting'; // the app reloads into the new build
    } catch (e) {
      // In-place didn't work: the whole new app always does (it installs over this one, takes kept).
      busyWord.textContent = `couldn't update here: ${e instanceof Error ? e.message : String(e)}`;
      busyShare.hidden = false;
      busyShare.textContent = 'Install the new app';
      const apkUrl = u.apk;
      busyShare.onclick = () => void runApkUpdate(apkUrl);
      busyActs.hidden = false;
    }
  }
  if (isNativeApp()) {
    updBtn.hidden = false;
    markAppReady();
    updBtn.addEventListener('click', () => void runUpdate());
    updPill.addEventListener('click', () => void runUpdate());
    // A quiet look on launch; the sticker only shows when there is something newer.
    void checkForUpdate().then((u) => {
      if (u.kind !== 'offline') showUpdate(u);
    });
  }

  // "More": key, tempo, the chord chips and the part toggles stay hidden until asked for.
  const page = $<HTMLElement>('m');
  const advBtn = $<HTMLButtonElement>('m-adv');
  function setMore(show: boolean): void {
    page.classList.toggle('adv', show);
    advBtn.setAttribute('aria-pressed', String(show));
    try {
      localStorage.setItem('hum-more', show ? '1' : '');
    } catch {
      // Private mode: just not remembered.
    }
    requestAnimationFrame(() => draw());
  }
  advBtn.addEventListener('click', () => setMore(!page.classList.contains('adv')));
  try {
    if (localStorage.getItem('hum-more')) setMore(true);
  } catch {
    // No storage: start simple.
  }

  // ---------- live pitch while recording ----------
  const roll = $<HTMLCanvasElement>('m-roll');
  const rollPts: { t: number; m: number }[] = [];
  let rollLo = 50;
  let rollHi = 70;
  function drawRoll(): void {
    const c = roll.getContext('2d');
    if (!c) return;
    const r = roll.getBoundingClientRect();
    const dpr = window.devicePixelRatio || 1;
    if (roll.width !== Math.round(r.width * dpr) || roll.height !== Math.round(r.height * dpr)) {
      roll.width = Math.round(r.width * dpr);
      roll.height = Math.round(r.height * dpr);
    }
    c.setTransform(dpr, 0, 0, dpr, 0, 0);
    c.clearRect(0, 0, r.width, r.height);
    if (view !== 'recording') return;
    const cs = getComputedStyle(root);
    const now = (performance.now() - recStart) / 1000;
    const win = 8; // seconds on screen, newest at the right
    while (rollPts.length && rollPts[0].t < now - win - 1) rollPts.shift();
    // The pitch range follows what is being sung, easing so the rows don't jump.
    if (rollPts.length) {
      let lo = Math.min(...rollPts.map((p) => p.m)) - 3;
      let hi = Math.max(...rollPts.map((p) => p.m)) + 3;
      while (hi - lo < 16) {
        lo -= 0.5;
        hi += 0.5;
      }
      rollLo += (lo - rollLo) * 0.08;
      rollHi += (hi - rollHi) * 0.08;
    }
    const W = r.width;
    const H = r.height;
    const head = W - 28;
    const x = (t: number): number => head - ((now - t) / win) * head;
    const y = (m: number): number => 10 + ((rollHi - m) / (rollHi - rollLo)) * (H - 20);
    c.font = '10px system-ui, sans-serif';
    c.textBaseline = 'middle';
    for (let m = Math.ceil(rollLo); m <= rollHi; m++) {
      const isC = ((m % 12) + 12) % 12 === 0;
      c.fillStyle = cs.getPropertyValue('--faint').trim();
      c.fillRect(0, Math.round(y(m)), W, isC ? 2 : 1);
      if (isC) {
        c.fillStyle = cs.getPropertyValue('--muted').trim();
        c.fillText(noteName(m), W - 22, y(m) - 8);
      }
    }
    // Tapped in: the beat you set runs under the singing, a stronger line on each bar's one.
    if (pulse && clickCtx) {
      const lag = clickCtx.currentTime - heardLag() - now; // click clock (as heard) → roll clock
      const first = Math.ceil((now - win - 0.5 + lag - pulse.t0) / pulse.beat);
      const last = Math.floor((now + lag - pulse.t0) / pulse.beat);
      for (let n = first; n <= last; n++) {
        const bx = Math.round(x(pulse.t0 + n * pulse.beat - lag));
        if (bx < 0) continue;
        const one = (((n - 1) % 4) + 4) % 4 === 0; // the count-in's accent was beat one
        c.fillStyle = cs.getPropertyValue(one ? '--muted' : '--faint').trim();
        c.globalAlpha = one ? 0.55 : 1;
        c.fillRect(bx, 0, one ? 2 : 1, H);
      }
      c.globalAlpha = 1;
    }
    c.strokeStyle = cs.getPropertyValue('--fg').trim();
    c.lineWidth = 3;
    c.lineJoin = 'round';
    c.lineCap = 'round';
    c.beginPath();
    let prev: { t: number; m: number } | null = null;
    for (const p of rollPts) {
      if (prev && p.t - prev.t < 0.25 && Math.abs(p.m - prev.m) < 2.5) c.lineTo(x(p.t), y(p.m));
      else {
        c.moveTo(x(p.t), y(p.m));
        c.lineTo(x(p.t) + 0.1, y(p.m));
      }
      prev = p;
    }
    c.stroke();
    if (prev && now - prev.t < 0.25) {
      c.fillStyle = cs.getPropertyValue('--accent').trim();
      c.beginPath();
      c.arc(x(prev.t), y(prev.m), 5, 0, Math.PI * 2);
      c.fill();
    }
    requestAnimationFrame(drawRoll);
  }

  stage.dataset.view = view;
  /** Replay the stage's entrance (on each view change, and when the intro hands over). */
  function arrive(): void {
    stage.classList.remove('m-swap');
    void stage.offsetWidth;
    stage.classList.add('m-swap');
  }
  document.addEventListener('intro-done', arrive);
  function setView(v: View): void {
    if (v !== view) arrive();
    view = v;
    stage.hidden = v === 'result';
    stage.dataset.view = v;
    result.hidden = v !== 'result';
    recBtn.classList.toggle('on', v === 'recording');
    recBtn.hidden = v === 'analyzing';
    recBtn.setAttribute('aria-label', v === 'recording' ? 'Stop' : 'Record');
    if (v === 'analyzing') {
      // A little tune that writes itself: one note lands for every tenth of the work done.
      live.innerHTML = `<div class="m-load">${LOAD_TUNE.map((y) => `<i style="--y:${y}px"></i>`).join('')}</div>`;
      timer.textContent = '';
    }
    if (v === 'idle') {
      live.textContent = '';
      timer.textContent = '';
      hint.textContent = '';
      title.textContent = '';
      title.classList.remove('can');
    }
    if (v === 'recording') hint.textContent = '';
    paintUndo();
    root.querySelector('#m-adv')?.classList.toggle('away', v !== 'result');
  }


  // ---------- recording ----------
  const recorder = new Recorder({
    onLevel: (peak) => recBtn.style.setProperty('--lvl', String(1 + Math.min(0.45, peak * 1.6))),
    // A call or another app took the mic: keep what was sung so far.
    onCutOff: () => {
      if (layering) void finishLayer(false);
      else if (view === 'recording') {
        cutOff = true;
        void toggleRecord();
      }
    },
  });
  let cutOff = false;
  /** Friendly words for why the mic won't open. */
  function micTrouble(e: unknown): string {
    const n = e instanceof DOMException ? e.name : '';
    if (n === 'NotAllowedError' || n === 'SecurityError') return 'Allow the mic in settings';
    if (n === 'NotFoundError' || n === 'OverconstrainedError') return 'No mic found';
    if (n === 'NotReadableError' || n === 'AbortError') return 'The mic is busy in another app';
    return 'The mic isn\'t available';
  }
  const ideaName = (d: Date): string =>
    `Idea ${d.toLocaleDateString(undefined, { month: 'short', day: 'numeric' })} ${d.toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' })}`;

  // While recording, the take is saved piece by piece: if the app is closed, crashes or
  // the phone kills it mid-take, it comes back as a take the next time the app opens.
  let draftAt = 0;
  let flushed = 0;
  let drafting: Promise<unknown> = Promise.resolve();
  function flushDraft(): void {
    if (view !== 'recording' || !recorder.isRecording) return;
    const fresh = recorder.chunksFrom(flushed);
    const sr = recorder.sampleRate;
    if (!fresh.length || !sr) return;
    flushed += fresh.length;
    const at = draftAt;
    drafting = drafting.then(() => appendDraft(at, sr, fresh)).catch(() => undefined);
  }
  function dropDraft(at: number): void {
    drafting = drafting.then(() => clearDraft(at)).catch(() => undefined);
  }
  setInterval(flushDraft, 3000);
  window.addEventListener('pagehide', flushDraft);
  void (async () => {
    const d = await takeDraft();
    if (!d) return;
    if (d.samples.length >= d.sampleRate * 0.6) {
      const rec: StoredRecording = { id: newId(), name: ideaName(new Date(d.startedAt)), createdAt: d.startedAt, sampleRate: d.sampleRate, samples: d.samples, analysis: null, overrides: {} };
      const start = VIBES.find((v) => v.id === DEFAULT_VIBE);
      if (start) wearVibe(rec, start);
      await storeRecording(rec);
      if (view === 'idle') hint.textContent = 'Your last idea was saved';
    }
    await clearDraft(d.startedAt);
  })().catch(() => undefined);
  void micPermissionGranted().then((ok) => {
    if (ok) void recorder.warm().catch(() => undefined);
  });
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) flushDraft();
    if (document.hidden && !recorder.isRecording) recorder.release();
  });

  const liveState = newLiveState();
  setInterval(() => {
    if (layering && view === 'result') {
      const spec = recorder.readSpectrum();
      if (!spec) return;
      const g = liveGuess(spec.mags, spec.sampleRate, spec.fftSize, spec.rms, liveState);
      if (g.kind === 'note' && g.notes.length) jam.push({ t: player.position - layering.lat, m: g.notes[0] + (g.cents ?? 0) / 100, at: performance.now() });
      return;
    }
    if (view === 'recording') {
      timer.textContent = fmt((performance.now() - recStart) / 1000);
      const spec = recorder.readSpectrum();
      if (!spec) return;
      const g = liveGuess(spec.mags, spec.sampleRate, spec.fftSize, spec.rms, liveState);
      if (g.kind === 'none') live.textContent = '';
      else live.innerHTML = g.label;
      if (g.kind === 'note' && g.notes.length) rollPts.push({ t: (performance.now() - recStart) / 1000, m: g.notes[0] + (g.cents ?? 0) / 100 });
    }
  }, 100);

  async function toggleRecord(): Promise<void> {
    if (starting || view === 'analyzing') return;
    if (layering) await finishLayer(false);
    if (!recorder.isRecording) {
      if (!unlocked() && (await listRecordings().catch(() => [])).length >= FREE_IDEAS) {
        return void paywall(`Free keeps ${FREE_IDEAS} ideas. Delete one, or unlock.`);
      }
      starting = true;
      stopPlayback();
      setView('recording');
      recStart = performance.now();
      rollPts.length = 0;
      requestAnimationFrame(drawRoll);
      try {
        const warm = recorder.isWarm;
        await recorder.start();
        if (!warm) recStart = performance.now();
        draftAt = Date.now();
        flushed = 0;
      } catch (e) {
        setView('idle');
        hint.textContent = micTrouble(e);
      } finally {
        starting = false;
      }
      return;
    }
    const { samples, sampleRate } = await recorder.stop();
    const wasCut = cutOff;
    cutOff = false;
    const at = draftAt;
    if (samples.length < sampleRate * 0.6) {
      dropDraft(at);
      tappedBpm = null;
      pulse = null;
      resetTap();
      setView('idle');
      hint.textContent = 'Too short';
      return;
    }
    const d = new Date();
    current = {
      id: newId(),
      name: ideaName(d),
      createdAt: Date.now(),
      sampleRate,
      samples,
      analysis: null,
      overrides: {},
    };
    // Every new idea starts cool.
    const start = VIBES.find((v) => v.id === DEFAULT_VIBE);
    if (start) {
      wearVibe(current, start);
      paint(start.id);
    }
    const bpm = tappedBpm;
    tappedBpm = null;
    pulse = null;
    resetTap();
    // Saved for real: the pieces aren't needed any more.
    if (await storeRecording(current).then(() => true, () => false)) dropDraft(at);
    await analyze('normal');
    if (bpm && current?.analysis) {
      // The tap is a hint: the tempo is read from the singing, near what was tapped.
      const t = tempoNearHint(onsetsFromNotes(current.analysis.notes), bpm);
      current.overrides.bpm = t.bpm;
      current.tapBpm = bpm;
      if (t.firstBeat !== null) {
        current.overrides.firstBeatMs = Math.round(t.firstBeat * 1000);
        current.overrides.firstBeatAuto = true;
      }
      await saveRecording(current, false).catch(() => undefined);
      render();
    }
    resetUndo();
    if (wasCut) flashHint('The mic cut out, kept what you sang');
  }
  // ---------- tap tempo + count-in ----------
  // Four taps on "tap tempo" set the beat; four clicks follow at that tempo, and recording starts on
  // the next beat. The tap is then a hint: the take's tempo is read from the singing near it.
  const tapBtn = $<HTMLButtonElement>('m-tap');
  const tapDots = [...$<HTMLElement>('m-tap-dots').querySelectorAll('i')];
  const tapLabel = $<HTMLElement>('m-tap-label');
  let clickCtx: AudioContext | null = null;
  let taps: number[] = [];
  let countIn: number[] = [];
  /** Tempo for the next take, from the taps (null = let the analysis find it). */
  let tappedBpm: number | null = null;
  /** The beat the taps set, on clickCtx's clock: the dots keep it while recording. */
  let pulse: { t0: number; beat: number } | null = null;
  /**
   * How long after it is scheduled a click comes out of the speaker. The buzz, the ring, the dots
   * and the beat lines all follow the click as it is heard, not as it is scheduled.
   */
  const heardLag = (): number => (clickCtx ? (clickCtx.outputLatency || 0) + (clickCtx.baseLatency || 0) : 0);
  /** A buzz is felt a little after it is asked for (the bridge to the phone, the motor spinning up). */
  const BUZZ_LEAD = isNativeApp() ? 0.03 : 0.015;
  let buzzTimer: ReturnType<typeof setTimeout> | undefined;
  /** Buzz (and ring) on the next beat, then the one after, through the count-in and the take. */
  function armBuzz(): void {
    clearTimeout(buzzTimer);
    if (!pulse || !clickCtx || !(countIn.length || view === 'recording')) return;
    const P = pulse;
    const now = clickCtx.currentTime;
    const at = (n: number): number => P.t0 + n * P.beat + heardLag();
    let n = Math.max(1, Math.ceil((now - heardLag() - P.t0) / P.beat));
    while (at(n) - BUZZ_LEAD < now + 0.004) n++;
    buzzTimer = setTimeout(() => {
      if (pulse !== P || !(countIn.length || view === 'recording')) return;
      const one = (((n - 1) % 4) + 4) % 4 === 0; // the count-in's accented click is the one
      beatPulse(one);
      // The ring shows the beat as it is heard: it leaves when the buzz lands.
      setTimeout(() => (view === 'recording' ? beatRing(one, P.beat) : undefined), BUZZ_LEAD * 1000);
      armBuzz();
    }, Math.max(0, (at(n) - BUZZ_LEAD - now) * 1000));
  }
  /** A ring that leaves the record button and runs out over the whole screen. */
  function beatRing(one: boolean, beat: number): void {
    const b = recBtn.getBoundingClientRect();
    const cx = b.left + b.width / 2;
    const cy = b.top + b.height / 2;
    const reach = 2 * Math.hypot(Math.max(cx, innerWidth - cx), Math.max(cy, innerHeight - cy));
    const ring = document.createElement('i');
    ring.className = one ? 'm-beat one' : 'm-beat';
    ring.style.cssText = `left:${cx}px;top:${cy}px;--from:${b.width}px;--to:${reach}px;--beat:${Math.min(1.4, beat * 1.6)}s`;
    ring.addEventListener('animationend', () => ring.remove());
    document.body.appendChild(ring);
  }
  function keepPulse(): void {
    if (!pulse || !clickCtx || view !== 'recording') {
      tapBtn.classList.remove('live');
      return;
    }
    tapBtn.classList.add('live');
    const n = Math.floor((clickCtx.currentTime - heardLag() - pulse.t0) / pulse.beat + 0.03);
    const on = ((n % 4) + 4) % 4;
    if (tapBtn.dataset.n !== String(n)) {
      tapBtn.dataset.n = String(n);
      tapDots.forEach((d, i) => d.classList.toggle('hot', i === on));
      tapBtn.classList.remove('beat');
      void tapBtn.offsetWidth;
      tapBtn.classList.add('beat');
    }
    requestAnimationFrame(keepPulse);
  }
  function click(at: number, accent: boolean): void {
    if (!clickCtx) return;
    const o = clickCtx.createOscillator();
    const g = clickCtx.createGain();
    o.frequency.value = accent ? 1760 : 1175;
    g.gain.setValueAtTime(0.0001, at);
    g.gain.exponentialRampToValueAtTime(0.5, at + 0.002);
    g.gain.exponentialRampToValueAtTime(0.0001, at + 0.06);
    o.connect(g).connect(clickCtx.destination);
    o.start(at);
    o.stop(at + 0.08);
  }
  function lightDots(n: number): void {
    tapDots.forEach((d, i) => d.classList.toggle('hot', i < n));
    tapBtn.classList.remove('beat');
    void tapBtn.offsetWidth;
    tapBtn.classList.add('beat');
  }
  function resetTap(): void {
    countIn.forEach((t) => clearTimeout(t));
    countIn = [];
    taps = [];
    tapBtn.classList.remove('counting');
    tapDots.forEach((d) => d.classList.remove('hot'));
    tapLabel.textContent = tappedBpm ? `♩ ${Math.round(tappedBpm)}` : 'tap tempo';
  }
  tapBtn.addEventListener('pointerdown', (e) => {
    e.preventDefault();
    if (view !== 'idle') return;
    if (countIn.length) {
      // Tapping again mid count-in starts over.
      tappedBpm = null;
      resetTap();
    }
    clickCtx ??= new AudioContext({ latencyHint: 'interactive' });
    void clickCtx.resume();
    void recorder.warm().catch(() => undefined); // so recording can start on the beat
    const now = clickCtx.currentTime;
    if (taps.length && now - taps[taps.length - 1] > 2) taps = [];
    taps.push(now);
    click(now, taps.length === 1);
    lightDots(taps.length);
    if (taps.length < 4) {
      tapLabel.textContent = taps.length === 1 ? 'tap' : 'tap…';
      return;
    }
    // The beat: the average gap of the taps, in a singable range.
    const P = (taps[3] - taps[0]) / 3;
    tappedBpm = Math.max(40, Math.min(220, 60 / P));
    const beat = 60 / tappedBpm;
    tapLabel.textContent = `♩ ${Math.round(tappedBpm)}`;
    tapBtn.classList.add('counting');
    const t0 = taps[3];
    taps = [];
    pulse = { t0, beat };
    // Four clicks, then record on the beat after.
    for (let k = 1; k <= 5; k++) {
      const at = t0 + k * beat;
      if (k <= 4) click(at, k === 1);
      countIn.push(
        window.setTimeout(
          () => {
            if (k <= 4) {
              lightDots(5 - k);
              hint.textContent = String(5 - k);
            } else {
              countIn = [];
              tapBtn.classList.remove('counting');
              void toggleRecord().then(() => requestAnimationFrame(keepPulse));
            }
          },
          Math.max(0, (at + (k <= 4 ? heardLag() : 0) - (clickCtx?.currentTime ?? 0)) * 1000 - (k === 5 ? 40 : 0)),
        ),
      );
    }
    armBuzz();
  });

  recBtn.addEventListener('click', () => {
    // Record during a count-in: start now, keep the tapped tempo.
    if (countIn.length) {
      countIn.forEach((t) => clearTimeout(t));
      countIn = [];
      tapBtn.classList.remove('counting');
    }
    void toggleRecord().then(() => requestAnimationFrame(keepPulse));
  });
  $<HTMLButtonElement>('m-new').addEventListener('click', async () => {
    if (layering) await finishLayer(false);
    stopPlayback();
    setView('idle');
  });

  async function analyze(quality: 'normal' | 'high'): Promise<void> {
    const rec = current;
    if (!rec) return;
    setView('analyzing');
    // Progress follows the real analysis stages; within a stage the bar eases toward that stage's end.
    const STAGES: [match: string, words: string[], upTo: number][] = [
      ['Loading', ['ears on'], 0.12],
      ['pitch', ['chasing your notes', 'catching the tune', 'following the hum'], 0.55],
      ['Key', ['guessing the key', 'which key was that'], 0.68],
      ['Rhythm', ['tapping my foot', 'counting one two three'], 0.82],
      ['Notes', ['writing it down', 'waking the band'], 0.96],
      ['High quality', ['listening again, slowly'], 0.96],
    ];
    const dots = [...live.querySelectorAll<HTMLElement>('.m-load i')];
    let upTo = 0.12;
    let at = 0;
    hint.textContent = '';
    const tick = setInterval(() => {
      at += (upTo - at) * 0.06;
      const done = Math.floor(at * dots.length + 0.001);
      dots.forEach((d, k) => {
        d.classList.toggle('on', k < done);
        d.classList.toggle('next', k === done);
      });
    }, 50);
    // Every step gets its moment on screen, however fast the work behind it went:
    // steps queue up and each is shown for at least STEP_MS before the next.
    const STEP_MS = 850;
    const queue: (typeof STAGES)[number][] = [];
    let showing = false;
    let idle: (() => void) | null = null;
    const next = (): void => {
      const s = queue.shift();
      if (!s) {
        showing = false;
        idle?.();
        return;
      }
      showing = true;
      at = Math.max(at, upTo * 0.9); // the stage before is done
      upTo = Math.max(upTo, s[2]);
      hint.textContent = s[1][Math.floor(Math.random() * s[1].length)];
      setTimeout(next, STEP_MS);
    };
    const onStage = (stage: string): void => {
      const s = STAGES.find(([m]) => stage.includes(m));
      if (!s || queue.includes(s)) return;
      queue.push(s);
      if (!showing) next();
    };
    try {
      rec.analysis = await analyzeInWorker(rec.samples, rec.sampleRate, onStage, rec.source ?? 'auto', quality);
      delete rec.editedNotes;
      await saveRecording(rec, false).catch(() => undefined);
      // Let the steps still waiting have their turn, then the last notes of the tune land.
      if (showing) await new Promise<void>((r) => (idle = r));
      upTo = 1.05;
      at = Math.max(at, 0.9);
      await new Promise((r) => setTimeout(r, 450));
      cue = 0;
      player.seek(0);
      setView('result');
      render();
    } catch (e) {
      setView('idle');
      hint.textContent = `Couldn't analyse: ${e instanceof Error ? e.message : String(e)}`;
    } finally {
      clearInterval(tick);
    }
  }
  $<HTMLButtonElement>('m-enhance').addEventListener('click', () => void analyze('high'));

  // ---------- result ----------
  let lofi: { src: StoredRecording['analysis']; key: string; samples: Float32Array; analysis: NonNullable<StoredRecording['analysis']>; map: (t: number) => number } | null = null;
  let lofiEdited: { from: Note[]; to: Note[] } | null = null;
  /** Chords the wand just changed, and when: they light up for a moment. */
  let wandLit = new Set<number>();
  let wandAt = -1e9;

  /**
   * The take as it is heard and drawn. Normally the take itself. With Lo-fi on:
   * the same take with its phrases slid and gently stretched onto the beat grid
   * (audio, notes and pitch line all moved together). Derived, never stored.
   */
  // ---------- trim ----------
  // A take can be trimmed at either end (the fumbling before, the "ok that's it" after). The trimmed
  // view is silent outside and has no notes there, so chords, loop, drums and export all follow it.
  let trimMemo: { src: NonNullable<StoredRecording['analysis']>; samples: Float32Array; edited?: Note[]; key: string; part: Pick<StoredRecording, 'samples' | 'analysis' | 'editedNotes'> } | null = null;
  function trimmedView(rec: StoredRecording): StoredRecording {
    const tr = rec.trim;
    const a = rec.analysis;
    if (!tr || !a) return rec;
    const key = `${tr.start}|${tr.end}`;
    if (trimMemo?.src === a && trimMemo.samples === rec.samples && trimMemo.edited === rec.editedNotes && trimMemo.key === key) return { ...rec, ...trimMemo.part };
    const inside = (n: Note): boolean => {
      const mid = n.start + n.duration / 2;
      return mid >= tr.start && mid <= tr.end;
    };
    const sr = rec.sampleRate;
    const i0 = Math.max(0, Math.floor(tr.start * sr));
    const i1 = Math.min(rec.samples.length, Math.ceil(tr.end * sr));
    const samples = new Float32Array(rec.samples.length);
    samples.set(rec.samples.subarray(i0, i1), i0);
    const fade = Math.min(Math.round(0.015 * sr), (i1 - i0) >> 1);
    for (let k = 0; k < fade; k++) {
      samples[i0 + k] *= k / fade;
      samples[i1 - 1 - k] *= k / fade;
    }
    const p = a.pitch;
    const f0Hz = Float32Array.from(p.f0Hz, (f, i) => (p.times[i] >= tr.start && p.times[i] <= tr.end ? f : 0));
    const part = { samples, analysis: { ...a, notes: a.notes.filter(inside), pitch: { ...p, f0Hz } }, editedNotes: rec.editedNotes?.filter(inside) };
    trimMemo = { src: a, samples: rec.samples, edited: rec.editedNotes, key, part };
    return { ...rec, ...part };
  }
  /** Recording time → where it is drawn (the drums slide the singing onto their grid), and back. */
  function shownTime(t: number): number {
    return drumsOn() && lofi ? lofi.map(t) : t;
  }
  function recTime(x: number): number {
    if (!current) return x;
    let lo = 0;
    let hi = current.samples.length / current.sampleRate;
    if (!(drumsOn() && lofi)) return Math.max(lo, Math.min(hi, x));
    for (let k = 0; k < 40; k++) {
      const mid = (lo + hi) / 2;
      if (shownTime(mid) < x) lo = mid;
      else hi = mid;
    }
    return (lo + hi) / 2;
  }
  /** While a trim handle is held: which one, and where it is (recording time). Applied on release. */
  let trimDrag: { end: 'start' | 'end'; t: number } | null = null;

  function take(): StoredRecording | null {
    const rec0 = current;
    if (!rec0 || !rec0.analysis) return rec0;
    const rec = trimmedView(rec0);
    if (!drumsOn(rec) || !rec.analysis) return rec;
    const s0 = effectiveSettings(rec.analysis, rec.overrides);
    const key = `${rec.id}|${s0.bpm}|${s0.firstBeatMs}|${rec0.trim?.start}|${rec0.trim?.end}`;
    if (!lofi || lofi.src !== rec.analysis || lofi.key !== key) {
      const a = rec.analysis;
      const w = alignToGrid(rec.samples, rec.sampleRate, a.notes, s0.bpm, s0.firstBeatMs / 1000);
      lofi = {
        src: a,
        key,
        samples: w.samples,
        map: w.map,
        analysis: {
          ...a,
          durationSec: w.durationSec,
          notes: a.notes.map((n) => moved(n, w.map)),
          pitch: { ...a.pitch, times: Float32Array.from(a.pitch.times, (t) => w.map(t)) },
        },
      };
      lofiEdited = null;
    }
    let editedNotes: Note[] | undefined;
    if (rec.editedNotes) {
      const map = lofi.map;
      if (lofiEdited?.from !== rec.editedNotes) lofiEdited = { from: rec.editedNotes, to: rec.editedNotes.map((n) => moved(n, map)) };
      editedNotes = lofiEdited.to;
    }
    return { ...rec, samples: lofi.samples, analysis: lofi.analysis, editedNotes };
  }

  function settings(): Settings | null {
    const r = take();
    return r ? effectiveSettings(effectiveAnalysis(r), r.overrides) : null;
  }

  function computeChords(s: Settings): Chord[] {
    const r = take();
    // Lo-fi keys drift with the singing; a Latin band changes chords on the grid.
    // Chill: fewer changes. As sung (as the melody asks, up to two a bar) → one a bar → one every two bars.
    const rate = (['auto', 1, 0.5] as const)[chillOf(current)];
    return r ? takeChords(r, s, { chordsPerBar: rate, floaty: genreOf(current) === 'lofi' || genreOf(current) === 'dream', seed: 1 }) : [];
  }

  /**
   * The section that loops: whole bars on the take's grid, from the bar line
   * under the first sung note to the bar line after the last one. A phrase that
   * stops mid-bar gets the rest of that bar as silence (it may run past the end
   * of the recording), so the loop always comes round in time.
   */
  function loopSpan(): [number, number] | null {
    const s = settings();
    if (!s || shown.length === 0) return null;
    const beat = 60 / s.bpm;
    const bar = 4 * beat;
    const first = Math.min(...shown.map((n) => n.start));
    const last = Math.max(...shown.map((n) => n.start + n.duration));
    const fb = s.firstBeatMs / 1000;
    // A note a hair before or after a bar line still belongs to that bar.
    let start = fb + Math.floor((first + 0.25 * beat - fb) / bar) * bar;
    if (start < 0) start += bar * Math.ceil(-start / bar - 1e-9);
    const bars = Math.max(1, Math.ceil((last - 0.25 * beat - start) / bar));
    return [start, start + bars * bar];
  }

  /** Visible time span: the sung part with a little air, and the whole loop section. */
  function span(): [number, number] {
    const r = take();
    const dur = r ? r.samples.length / r.sampleRate : 1;
    if (!r?.analysis || shown.length === 0) return [0, dur];
    const first = Math.min(...shown.map((n) => n.start));
    const last = Math.max(...shown.map((n) => n.start + n.duration));
    const lp = loopSpan();
    let lo = Math.max(0, Math.min(first - 0.35, lp ? lp[0] - 0.1 : Infinity));
    let hi = Math.max(Math.min(dur, last + 0.5), lp ? lp[1] + 0.1 : 0);
    const all = current?.trim ? (effectiveAnalysis(current)?.notes ?? []) : [];
    if (all.length) {
      lo = Math.max(0, Math.min(lo, shownTime(Math.min(...all.map((n) => n.start))) - 0.35));
      hi = Math.max(hi, Math.min(dur, shownTime(Math.max(...all.map((n) => n.start + n.duration))) + 0.5));
    }
    return [lo, hi];
  }

  function render(): void {
    const rec = take();
    const s = settings();
    if (!rec || !s || !rec.analysis) return;
    drumsBtn.setAttribute('aria-pressed', String(drumsOn()));
    keysBtn.setAttribute('aria-pressed', String(keysOn()));
    rainBtn.setAttribute('aria-pressed', String(rainOn()));
    tuneBtn.setAttribute('aria-pressed', String(!!current?.tune));
    paint(vibeOf(current)?.id);
    dustEl.value = String(Math.round(dustOf(current) * 100));
    const layers = current?.layers ?? [];
    $<HTMLElement>('m-layer-n').innerHTML = layers.slice(0, 5).map((l) => `<i class="${l.muted ? '' : 'hot'}"></i>`).join('');
    // Each layer is a small chip on the melody in the colour of its line: tap it and the layer is gone (undo brings it back).
    laysEl.innerHTML = layers.map((l, i) => `<button class="m-lay${l.muted ? ' off' : ''}" data-i="${i}" style="--c:var(${LAYER_COLOURS[i % LAYER_COLOURS.length]})" aria-label="Remove layer ${i + 1}">✕</button>`).join('');
    layersEl.hidden = layers.length === 0;
    layersEl.innerHTML = layers.map((l, i) => `<button class="m-toggle" data-layer="${i}" aria-pressed="${!l.muted}" aria-label="Layer ${i + 1}">${i + 1}</button>`).join('');
    const genre = GENRES.find((g) => g.id === genreOf(current)) ?? GENRES[0];
    $<HTMLElement>('m-genre').textContent = genre.label;
    $<HTMLElement>('m-genre').setAttribute('aria-label', `Genre: ${genre.label}`);
    for (const [id, v] of [
      ['m-drumfeel', feelOf(current?.drumFeel)],
      ['m-keysfeel', feelOf(current?.keysFeel)],
    ] as const) {
      $<HTMLElement>(id).setAttribute('aria-label', `${id === 'm-drumfeel' ? 'Drums' : 'Piano'}: ${FEEL[v]}`);
      // One dot = super chill, two = normal, three = busy.
      $<HTMLElement>(`${id}-pips`).innerHTML = [0, 1, 2].map((k) => `<i class="${k <= v ? 'hot' : ''}"></i>`).join('');
    }
    if (!renaming) title.textContent = rec.name + (rec.analysis.quality === 'high' ? ' ✦' : '');
    title.classList.add('can');
    const [tonic, mode] = s.key ? [s.key.name.split(' ')[0], s.key.name.split(' ')[1] ?? ''] : ['—', 'key'];
    $<HTMLElement>('m-key').textContent = tonic;
    $<HTMLElement>('m-mode').textContent = mode;
    $<HTMLElement>('m-bpm').textContent = String(Math.round(s.bpm));
    const level = current?.spice ?? 0;
    $<HTMLElement>('m-spice').setAttribute('aria-label', `Chord spice: ${SPICE_LEVELS[level]}`);
    $<HTMLElement>('m-peppers').innerHTML = [1, 2, 3].map((k) => `<i class="${k <= level ? 'hot' : ''}"></i>`).join('');
    $<HTMLElement>('m-wand').classList.toggle('lit', !!current?.wand && level > 0);
    const vfx = vfxOf(current);
    const vfxBtn = $<HTMLElement>('m-vfx');
    vfxBtn.setAttribute('aria-label', `Voice effects: ${VFX[vfx]}`);
    vfxBtn.classList.toggle('lit', vfx > 0);
    $<HTMLElement>('m-vfx-pips').innerHTML = [1, 2].map((k) => `<i class="${k <= vfx ? 'hot' : ''}"></i>`).join('');
    const chill = chillOf(current);
    const chillBtn = $<HTMLElement>('m-chill');
    chillBtn.setAttribute('aria-label', `Chord changes: ${CHILL[chill]}`);
    chillBtn.classList.toggle('lit', chill > 0);
    $<HTMLElement>('m-chill-pips').innerHTML = [1, 2].map((k) => `<i class="${k <= chill ? 'hot' : ''}"></i>`).join('');
    chords = computeChords(s);
    shown =effectiveAnalysis(rec)?.notes ?? [];
    ghosts = heardOutside(rec.analysis.notes, shown, s.key ? scalePitchClasses(s.key.tonic, s.key.mode) : null);
    const edits = rec.chordEdits ?? {};
    chordsEl.innerHTML = chords
      .map((c, i) => `<button class="m-chord${c.slot && edits[c.slot] ? ' edited' : ''}" data-i="${i}" style="--h:${hue(c.root)}">${c.name}</button>`)
      .join('');
    draw();
  }

  /**
   * A chord's colour: hue steps round the circle of fifths from the key's tonic,
   * so chords close to home look alike and far-out ones stand out.
   */
  function hue(root: number): number {
    const tonic = settings()?.key?.tonic ?? 0;
    const steps = ((((root - tonic) * 7) % 12) + 12) % 12;
    const v = vibeOf(current);
    if (!v) return (265 + steps * 30) % 360;
    // In a vibe the chords stay inside its own colours: a few degrees either side of home.
    return (((v.hue + (steps > 6 ? steps - 12 : steps) * v.spread) % 360) + 360) % 360;
  }

  // ---------- chords: chromatic, spice, pick, swipe ----------
// The wand: a new take on the chords. Other colours, and other chords that carry the melody
  // just as well. Of a dozen rolls it keeps the one that changes the most, so a tap is always heard.
  const wandBtn = $<HTMLButtonElement>('m-wand');
  function sparkle(el: HTMLElement): void {
    for (let k = 0; k < 14; k++) {
      const p = document.createElement('i');
      p.className = 'm-spark';
      const a = (k / 14) * Math.PI * 2 + Math.random() * 0.5;
      const d = 36 + Math.random() * 44;
      p.style.setProperty('--dx', `${(Math.cos(a) * d).toFixed(0)}px`);
      p.style.setProperty('--dy', `${(Math.sin(a) * d).toFixed(0)}px`);
      p.style.setProperty('--c', ['var(--keys)', 'var(--note)', 'var(--accent)'][k % 3]);
      el.appendChild(p);
      setTimeout(() => p.remove(), 750);
    }
  }
  // The wand jams on where home is: each tap moves the song to the next key the melody also fits
  // (G major → E minor → A minor → C major …), and round again with fresh chord colours.
  wandBtn.addEventListener('click', () => {
    if (!unlocked()) return void paywall('The wand is in the full version');
    const s0 = settings();
    const a = current ? effectiveAnalysis(current) : null;
    if (!current || !s0 || !a) return;
    const before = chords.map((c) => c.name);
    if (!current.spice) current.spice = 2;
    const heard = a.key.chosen ? { tonic: a.key.chosen.tonic, mode: a.key.chosen.mode } : s0.key ? { tonic: s0.key.tonic, mode: s0.key.mode } : null;
    const keys = keyChoices(a.notes, heard);
    if (!keys.length) return;
    const now = s0.key ? keys.findIndex((k) => k.tonic === s0.key?.tonic && k.mode === s0.key?.mode) : -1;
    const next = keys[(now + 1) % keys.length];
    const o = current.overrides;
    if (heard && next.tonic === heard.tonic && next.mode === heard.mode) {
      // Back home: the heard key, with new colours this time round.
      delete o.keyTonic;
      delete o.keyMode;
      current.wand = 2 + Math.floor(Math.random() * 1e6);
    } else {
      o.keyTonic = next.tonic;
      o.keyMode = next.mode;
    }
    delete current.chordEdits;
    flashHint(keyName(next.tonic, next.mode));
    wandBtn.classList.remove('spin');
    void wandBtn.offsetWidth; // restart the animation
    wandBtn.classList.add('spin');
    sparkle(wandBtn);
    refresh();
    // The chords that changed light up for a moment, and it plays so the change is heard.
    wandLit = new Set(chords.flatMap((c, i) => (c.name !== before[i] ? [i] : [])));
    wandAt = performance.now();
    const glow = (): void => {
      draw();
      if (performance.now() - wandAt < 900) requestAnimationFrame(glow);
    };
    requestAnimationFrame(glow);
    if (!player.playing) {
      const [t0] = span();
      void startPlayback(Math.max(cue, t0 - 0.2));
    }
  });

  // The name in the top bar: tap it (there is a small pencil) and type a new one.
  let renaming = false;
  title.addEventListener('click', () => {
    const rec = current;
    if (!rec || view !== 'result' || renaming) return;
    renaming = true;
    const input = document.createElement('input');
    input.className = 'm-rename';
    input.value = rec.name;
    input.maxLength = 60;
    input.enterKeyHint = 'done';
    input.setAttribute('aria-label', 'Name');
    title.replaceChildren(input);
    title.classList.add('editing');
    input.focus();
    input.select();
    const done = (keep: boolean): void => {
      if (!renaming) return;
      renaming = false;
      title.classList.remove('editing');
      const name = input.value.replace(/\s+/g, ' ').trim();
      if (keep && name && name !== rec.name) {
        rec.name = name;
        void saveRecording(rec, false).catch(() => undefined);
      }
      if (current === rec) render();
    };
    input.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') done(true);
      else if (e.key === 'Escape') done(false);
    });
    input.addEventListener('blur', () => done(true));
  });

  // ---------- undo ----------
  // Every change to a take goes through saveRecording, which keeps the state from before it.
  // Changes a moment apart (a drag, a slider) count as one. Opening another take starts afresh.
  type Snap = { data: string; analysis: StoredRecording['analysis']; layers: Layer[]; lkey: string };
  function snapOf(r: StoredRecording): Snap {
    const { samples: _s, analysis, layers, ...rest } = r;
    void _s;
    const ls = (layers ?? []).map((l) => ({ ...l }));
    return { data: JSON.stringify(rest), analysis, layers: ls, lkey: ls.map((l) => `${l.id}${l.muted ? '-' : '+'}`).join() };
  }
  const sameSnap = (a: Snap, b: Snap): boolean => a.data === b.data && a.analysis === b.analysis && a.lkey === b.lkey;
  let undos: Snap[] = [];
  let base: Snap | null = null;
  let baseId = '';
  /** Set while a finger swipes through chords: everything it changes undoes as one step. */
  let gesture: number | null = null;
  let lastGesture: number | null = null;
  const undoBtn = $<HTMLButtonElement>('m-undo');
  function paintUndo(): void {
    undoBtn.hidden = !(view === 'result' && undos.length > 0 && current?.id === baseId);
  }
  /** Start the history afresh from the take as it is now. */
  function resetUndo(): void {
    undos = [];
    base = current?.analysis ? snapOf(current) : null;
    baseId = current?.id ?? '';
    paintUndo();
  }
  function saveRecording(rec: StoredRecording, includeAudio = true): Promise<void> {
    if (rec === current && rec.analysis) {
      const now = snapOf(rec);
      if (!base || baseId !== rec.id) {
        undos = [];
        baseId = rec.id;
      } else if (!sameSnap(now, base)) {
        if (gesture === null || gesture !== lastGesture || !undos.length) undos.push(base);
        if (undos.length > 60) undos.shift();
        lastGesture = gesture;
      }
      base = now;
      paintUndo();
    }
    return storeRecording(rec, includeAudio);
  }
  /** In a word, what an undo step changes back. */
  const UNDO_WORDS: Record<string, string> = {
    name: 'name', wand: 'wand', spice: 'spice', chill: 'chill', chordEdits: 'chord', editedNotes: 'note',
    overrides: 'key / tempo', vibe: 'vibe', genre: 'genre', drums: 'drums', keys: 'chords on/off',
    drumFeel: 'drums feel', keysFeel: 'piano feel', dust: 'dust', rain: 'rain', tune: 'tune', voiceFx: 'voice fx', trim: 'trim',
  };
  function undoneWhat(now: Snap | null, prev: Snap): string {
    if (!now) return 'change';
    if (now.lkey !== prev.lkey) return 'layer';
    if (now.analysis !== prev.analysis) return 'enhance';
    const a = JSON.parse(now.data) as Record<string, unknown>;
    const b = JSON.parse(prev.data) as Record<string, unknown>;
    // A vibe sets several things at once: call it the vibe. The wand (and the key sheet) move the key.
    if (JSON.stringify(a.vibe) !== JSON.stringify(b.vibe)) return 'vibe';
    const keyOf = (x: Record<string, unknown>): string => JSON.stringify([(x.overrides as Record<string, unknown> | undefined)?.keyTonic, (x.overrides as Record<string, unknown> | undefined)?.keyMode]);
    if (keyOf(a) !== keyOf(b)) return 'key';
    for (const k of new Set([...Object.keys(a), ...Object.keys(b)])) {
      if (JSON.stringify(a[k]) !== JSON.stringify(b[k])) return UNDO_WORDS[k] ?? 'change';
    }
    return 'change';
  }
  undoBtn.addEventListener('click', () => {
    const prev = undos.pop();
    const rec = current;
    if (!prev || !rec || rec.id !== baseId) return paintUndo();
    const layersMoved = base?.lkey !== prev.lkey;
    const keep = { id: rec.id, createdAt: rec.createdAt, sampleRate: rec.sampleRate, samples: rec.samples };
    for (const k of Object.keys(rec)) delete (rec as unknown as Record<string, unknown>)[k];
    Object.assign(rec, JSON.parse(prev.data), keep, { analysis: prev.analysis, layers: prev.layers.map((l) => ({ ...l })) });
    const what = undoneWhat(base, prev);
    base = snapOf(rec);
    lastGesture = null;
    paintUndo();
    void storeRecording(rec, layersMoved).catch(() => undefined);
    render();
    if (player.playing) void startPlayback(player.position);
    flashHint(`undid ${what}${undos.length ? ` · ${undos.length} more` : ''}`);
  });

  function save(): void {
    if (current) void saveRecording(current, false).catch(() => undefined);
  }
  function refresh(): void {
    save();
    render();
    if (player.playing) void startPlayback(player.position);
  }

  $<HTMLButtonElement>('m-spice').addEventListener('click', () => {
    if (!current) return;
    current.spice = ((current.spice ?? 0) + 1) % SPICE_LEVELS.length;
    refresh();
    const first = chords[0];
    const s = settings();
    if (first && s && !player.playing) void player.previewChord(first.voicing, first.bass, on(toggles.voice) ? s.tuningCents : 0);
  });

  /** Best chords for a slot (fit to the melody there), with the current one marked. */
  function choicesFor(c: Chord): ChordChoice[] {
    const s = settings();
    const r = take();
    const eff = r ? effectiveAnalysis(r) : null;
    if (!s?.key || !eff) return [];
    return chordChoices(eff.notes, s.key, c.start, c.start + c.duration);
  }

  function setChord(i: number, root: number, quality: Chord['quality'] | null): void {
    const c = chords[i];
    if (!current || !c?.slot) return;
    const edits = (current.chordEdits ??= {});
    if (quality === null) delete edits[c.slot];
    else edits[c.slot] = { root, quality };
    refresh();
    const now = chords[i];
    const s = settings();
    if (now && s && !player.playing) void player.previewChord(now.voicing, now.bass, on(toggles.voice) ? s.tuningCents : 0);
  }

  const picker = $<HTMLDivElement>('m-picker');
  /** Slide a sheet away, then hide it. */
  function closeSheet(el: HTMLElement): void {
    if (el.hidden || el.classList.contains('out')) return;
    el.classList.add('out');
    setTimeout(() => {
      el.hidden = true;
      el.classList.remove('out');
    }, 230);
  }
  const pickerBody = $<HTMLDivElement>('m-picker-body');
  function openPicker(i: number): void {
    const c = chords[i];
    const s = settings();
    if (!c || !s) return;
    const bar = Math.floor((c.start - s.firstBeatMs / 1000) / ((4 * 60) / s.bpm)) + 1;
    const choices = choicesFor(c);
    const edited = !!(c.slot && current?.chordEdits?.[c.slot]);
    const chip = (x: ChordChoice, cls = ''): string =>
      `<button class="m-pick${x.root === c.root && x.quality === c.quality ? ' cur' : ''} ${cls}" data-root="${x.root}" data-q="${x.quality}"><b>${x.name}</b>${x.numeral ? `<span>${x.numeral}</span>` : ''}</button>`;
    pickerBody.innerHTML = `
      <div class="m-sheet-title"><b>${c.name}</b><span>bar ${Math.max(1, bar)}</span>${edited ? '<button class="m-link" data-auto>Auto</button>' : ''}</div>
      <div class="m-sub">Fits</div>
      <div class="m-picks">${choices.slice(0, 8).map((x) => chip(x)).join('')}</div>
      <div class="m-sub">Flavour</div>
      <div class="m-picks">${flavours(c.root, c.quality, prefersSharps(s.key)).map((x) => chip(x, 'flav')).join('')}</div>`;
    pickerBody.onclick = (e) => {
      const t = e.target as HTMLElement;
      if (t.closest('[data-auto]')) {
        setChord(i, c.root, null);
        openPicker(i);
        return;
      }
      const b = t.closest<HTMLButtonElement>('.m-pick');
      if (!b) return;
      setChord(i, Number(b.dataset.root), b.dataset.q as Chord['quality']);
      openPicker(i);
    };
    picker.hidden = false;
  }
  picker.addEventListener('click', (e) => {
    if (e.target === picker) closeSheet(picker);
  });

  // The one-time unlock. Free: the Cool vibe and three ideas. Tapping anything locked opens this.
  const pay = $<HTMLDivElement>('m-pay');
  const payBody = $<HTMLDivElement>('m-pay-body');
  let price: string | null = null;
  /** Locked things look a little quieter. */
  function paintLocks(): void {
    const free = unlocked();
    vibesEl.querySelectorAll<HTMLElement>('.m-vibe').forEach((b) => b.classList.toggle('m-locked', !free && b.dataset.vibe !== 'cool'));
    for (const id of ['m-wand', 'm-layer', 'm-export']) $<HTMLElement>(id).classList.toggle('m-locked', !free);
  }
  /** Open the unlock sheet; `why` is the one line on top. Returns false (so a gate can `return`). */
  function paywall(why: string): false {
    const draw = (note = ''): void => {
      payBody.innerHTML = `
        <div class="m-sheet-title"><b>Unlock all</b></div>
        <p class="m-pay-why">${why}</p>
        <p class="m-pay-what">Every vibe · Wand · Sing over · MP3 · Unlimited ideas</p>
        <button class="m-pay-buy" data-buy>Unlock${price ? ` · ${price}` : ''}</button>
        <div class="m-pay-foot"><span>${note}</span><button class="m-link" data-restore>Restore</button></div>`;
    };
    draw();
    if (!price) void unlockPrice().then((p) => {
      if (p && !pay.hidden) {
        price = p;
        draw();
      }
    });
    payBody.onclick = async (e) => {
      const t = e.target as HTMLElement;
      const buy = t.closest('[data-buy]');
      const restore = t.closest('[data-restore]');
      if (!buy && !restore) return;
      pay.classList.add('busy');
      const ok = buy ? await buyUnlock() : await restoreUnlock();
      pay.classList.remove('busy');
      if (ok) {
        closeSheet(pay);
        paintLocks();
        flashHint('unlocked · thank you');
      } else draw(buy ? '' : 'Nothing to restore');
    };
    pay.hidden = false;
    return false;
  }
  pay.addEventListener('click', (e) => {
    if (e.target === pay) closeSheet(pay);
  });
  paintLocks();
  void initUnlock().then(paintLocks);

  // Tap a chord = pick it; swipe it up / down = the next / previous best fit.
  let swipe: { i: number; x: number; y: number; moved: boolean } | null = null;
  chordsEl.addEventListener('pointerdown', () => (gesture = performance.now()), { capture: true });
  chordsEl.addEventListener('pointerup', () => (gesture = null), { capture: true });
  chordsEl.addEventListener('pointercancel', () => (gesture = null), { capture: true });
  chordsEl.addEventListener('pointerdown', (e) => {
    const b = (e.target as HTMLElement).closest<HTMLButtonElement>('.m-chord');
    if (!b) return;
    swipe = { i: Number(b.dataset.i), x: e.clientX, y: e.clientY, moved: false };
  });
  chordsEl.addEventListener('pointermove', (e) => {
    if (!swipe || swipe.moved) return;
    const dx = e.clientX - swipe.x;
    const dy = e.clientY - swipe.y;
    if (Math.abs(dx) > 12 && Math.abs(dx) > Math.abs(dy)) {
      swipe = null; // horizontal: the row scrolls
      return;
    }
    if (Math.abs(dy) < 22) return;
    swipe.moved = true;
    const c = chords[swipe.i];
    const list = c ? choicesFor(c) : [];
    if (!c || !list.length) return;
    const exact = list.findIndex((x) => x.root === c.root && x.quality === c.quality);
    const at = exact >= 0 ? exact : list.findIndex((x) => x.root === c.root);
    const next = list[(Math.max(0, at) + (dy < 0 ? 1 : list.length - 1)) % list.length];
    setChord(swipe.i, next.root, next.quality);
    const el = chordsEl.querySelector<HTMLElement>(`.m-chord[data-i="${swipe.i}"]`);
    el?.classList.add(dy < 0 ? 'bump-up' : 'bump-down');
  });
  chordsEl.addEventListener('pointerup', () => {
    if (swipe && !swipe.moved) openPicker(swipe.i);
    swipe = null;
  });
  chordsEl.addEventListener('pointercancel', () => (swipe = null));

  // ---------- key ----------
  const keysSheet = $<HTMLDivElement>('m-keys');
  const keysBody = $<HTMLDivElement>('m-keys-body');
  function openKeys(): void {
    const a = current?.analysis;
    const s = settings();
    if (!a || !s) return;
    const detected = a.key.chosen;
    const cur = s.key ? `${s.key.tonic}:${s.key.mode}` : '';
    const seen = new Set<string>();
    const guesses = [...(a.key.fromNotes?.candidates ?? []), ...(a.key.fromAudio ? [a.key.fromAudio] : [])].filter((k) => {
      const id = `${k.tonic}:${k.mode}`;
      if (seen.has(id) || (detected && id === `${detected.tonic}:${detected.mode}`)) return false;
      seen.add(id);
      return true;
    });
    const btn = (t: number, m: Mode, label = keyName(t, m)): string =>
      `<button class="m-pick${cur === `${t}:${m}` ? ' cur' : ''}" data-t="${t}" data-m="${m}"><b>${label}</b></button>`;
    const names = ['C', 'Db', 'D', 'Eb', 'E', 'F', 'F#', 'G', 'Ab', 'A', 'Bb', 'B'];
    keysBody.innerHTML = `
      <div class="m-sheet-title"><b>Key</b>${current?.overrides.keyTonic !== undefined ? '<button class="m-link" data-auto>Auto</button>' : ''}</div>
      <div class="m-sub">Heard</div>
      <div class="m-picks">${detected ? btn(detected.tonic, detected.mode) : ''}${guesses.slice(0, 4).map((k) => btn(k.tonic, k.mode)).join('')}</div>
      <div class="m-sub">Major</div>
      <div class="m-picks grid">${names.map((n, t) => btn(t, 'major', n)).join('')}</div>
      <div class="m-sub">Minor</div>
      <div class="m-picks grid">${names.map((n, t) => btn(t, 'minor', n + 'm')).join('')}</div>`;
    keysSheet.hidden = false;
  }
  keysBody.addEventListener('click', (e) => {
    if (!current) return;
    const t = e.target as HTMLElement;
    const o = current.overrides;
    if (t.closest('[data-auto]')) {
      delete o.keyTonic;
      delete o.keyMode;
    } else {
      const b = t.closest<HTMLButtonElement>('.m-pick');
      if (!b) return;
      o.keyTonic = Number(b.dataset.t);
      o.keyMode = b.dataset.m === 'minor' ? 'minor' : 'major';
    }
    delete current.chordEdits;
    refresh();
    openKeys();
  });
  keysSheet.addEventListener('click', (e) => {
    if (e.target === keysSheet) closeSheet(keysSheet);
  });
  $<HTMLButtonElement>('m-key-fact').addEventListener('click', openKeys);

  function setBpm(factor: number): void {
    const s = settings();
    if (!current || !s) return;
    const bpm = Math.max(30, Math.min(300, s.bpm * factor));
    const o = current.overrides;
    o.bpm = bpm;
    if (o.firstBeatMs === undefined || o.firstBeatAuto) {
      const fb = fitGridAtBpm(onsetsFromNotes(current.analysis?.notes ?? []), bpm);
      if (fb !== null) {
        o.firstBeatMs = Math.round(fb * 1000);
        o.firstBeatAuto = true;
      }
    }
    void saveRecording(current, false).catch(() => undefined);
    render();
    if (player.playing) void startPlayback(player.position);
  }
  $<HTMLButtonElement>('m-bpm-fact').addEventListener('click', () => {
    const s = settings();
    if (s) setBpm(s.bpm >= 120 ? 0.5 : 2);
  });

  for (const b of Object.values(toggles)) {
    b.addEventListener('click', () => {
      b.setAttribute('aria-pressed', String(!on(b)));
      if (player.playing) void startPlayback(player.position);
      else draw();
    });
  }

  // ---------- melody canvas ----------
  function colors(): Record<string, string> {
    const cs = getComputedStyle(root);
    const v = (n: string): string => cs.getPropertyValue(n).trim();
    return { fg: v('--fg'), muted: v('--muted'), faint: v('--faint'), accent: v('--accent'), note: v('--note'), line: v('--line'), keys: v('--keys') };
  }

  function geometry(): { W: number; H: number; x: (t: number) => number; t: (x: number) => number; y: (m: number) => number; lo: number; hi: number; top: number } {
    const r = canvas.getBoundingClientRect();
    const W = r.width;
    const H = r.height;
    const [t0, t1] = span();
    const notes = [...(take()?.analysis?.notes ?? []), ...shown];
    let lo = Math.min(...notes.map((n) => n.midi), 60) - 2;
    let hi = Math.max(...notes.map((n) => n.midi), 60) + 2;
    if (notes.length) {
      lo = Math.min(...notes.map((n) => n.midi)) - 2;
      hi = Math.max(...notes.map((n) => n.midi)) + 2;
    }
    while (hi - lo < 20) {
      lo--;
      hi++;
    }
    const top = HEAD + 8;
    const bottom = 30;
    const padX = 14;
    const x = (t: number): number => padX + ((t - t0) / (t1 - t0)) * (W - 2 * padX);
    const tAt = (px: number): number => t0 + ((px - padX) / (W - 2 * padX)) * (t1 - t0);
    const y = (m: number): number => top + ((hi - m) / (hi - lo)) * (H - top - bottom);
    return { W, H, x, t: tAt, y, lo, hi, top };
  }

  /**
   * The sung pitch as MIDI, smoothed over ~180 ms (about one vibrato cycle) so vibrato reads as
   * where the pitch sits, not a scribble. Worked out once per take, not on every frame.
   */
  let smoothMemo: { tr: object; tune: number; m: Float64Array } | null = null;
  function smoothPitch(tr: { f0Hz: ArrayLike<number>; confidence: ArrayLike<number>; hopSec: number }, tune: number): Float64Array {
    if (smoothMemo?.tr === tr && smoothMemo.tune === tune) return smoothMemo.m;
    const raw = Array.from(tr.f0Hz, (f, i) => (f > 0 && tr.confidence[i] >= 0.3 ? hzToMidi(f) - tune : NaN));
    const half = Math.max(1, Math.round(0.09 / tr.hopSec));
    const m = new Float64Array(raw.length).fill(NaN);
    for (let i = 0; i < raw.length; i++) {
      if (Number.isNaN(raw[i])) continue;
      let sum = 0;
      let k = 0;
      for (let j = Math.max(0, i - half); j <= Math.min(raw.length - 1, i + half); j++) {
        if (Number.isNaN(raw[j]) || Math.abs(raw[j] - raw[i]) > 1) continue;
        sum += raw[j];
        k++;
      }
      m[i] = sum / k;
    }
    smoothMemo = { tr, tune, m };
    return m;
  }

  function draw(): void {
    const rec = take();
    const a = rec?.analysis;
    const s = settings();
    const c = canvas.getContext('2d');
    if (!rec || !a || !s || !c) return;
    const dpr = window.devicePixelRatio || 1;
    const g = geometry();
    if (canvas.width !== Math.round(g.W * dpr) || canvas.height !== Math.round(g.H * dpr)) {
      canvas.width = Math.round(g.W * dpr);
      canvas.height = Math.round(g.H * dpr);
    }
    c.setTransform(dpr, 0, 0, dpr, 0, 0);
    c.clearRect(0, 0, g.W, g.H);
    const col = colors();
    const sat = (pct: number): number => Math.min(100, Math.round(pct * (vibeOf(current)?.sat ?? 1)));
    const scale = s.key ? scalePitchClasses(s.key.tonic, s.key.mode) : null;

    // Key rows: faint lines on scale notes, labelled tonics.
    c.font = '10px system-ui, sans-serif';
    c.textBaseline = 'middle';
    for (let m = Math.ceil(g.lo); m <= g.hi; m++) {
      const pc = ((m % 12) + 12) % 12;
      if (scale && !scale.has(pc)) continue;
      const yy = Math.round(g.y(m)) + 0.5;
      const tonic = s.key && pc === s.key.tonic;
      c.strokeStyle = col.faint;
      c.lineWidth = tonic ? 2 : 1;
      c.beginPath();
      c.moveTo(0, yy);
      c.lineTo(g.W, yy);
      c.stroke();
      if (tonic) {
        c.fillStyle = col.muted;
        c.fillText(noteName(m), g.W - 26, yy - 7);
      }
    }

    // Chords: a faint line at each change (names live on the chips below); the one sounding now is lit.
    // Each chord's stretch is washed in its colour; the one sounding now is brighter.
    const pos = player.playing ? player.heardPosition : -1;
    for (const ch of chords) {
      const xx = g.x(ch.start);
      const w = g.x(ch.start + ch.duration) - xx;
      if (xx > g.W || xx + w < 0) continue;
      const now = pos >= ch.start && pos < ch.start + ch.duration;
      const lit = wandLit.has(chords.indexOf(ch)) ? Math.max(0, 1 - (performance.now() - wandAt) / 900) : 0;
      c.fillStyle = `hsl(${hue(ch.root)} ${sat(55)}% 60% / ${(now ? 0.2 : 0.07) + 0.4 * lit})`;
      c.fillRect(xx, 0, w, g.H);
      c.fillStyle = col.faint;
      c.fillRect(Math.round(xx), 0, 1, g.H);
      c.font = `700 ${(15 + 4 * lit).toFixed(1)}px system-ui, sans-serif`;
      c.fillStyle = `hsl(${hue(ch.root)} ${sat(80)}% 84%)`;
      c.fillText(ch.name, Math.max(6, xx + 7), HEAD / 2, Math.max(12, w - 10));
    }

    // The pulse: a small tick on every beat along the bottom, taller on each bar's one.
    {
      const beat = 60 / s.bpm;
      const fb = s.firstBeatMs / 1000;
      const [t0, t1] = [g.t(0), g.t(g.W)];
      c.fillStyle = col.faint;
      for (let k = Math.ceil((t0 - fb) / beat); fb + k * beat <= t1; k++) {
        const bx = Math.round(g.x(fb + k * beat));
        const one = ((k % 4) + 4) % 4 === 0;
        c.fillRect(bx, g.H - (one ? 12 : 7), one ? 2 : 1, one ? 12 : 7);
      }
    }

    // Notes as soft pills: the melody the chords follow. Dotted = where a note was
    // heard before it was pulled into the key (tap it to put the note there).
    const rowH = Math.max(8, Math.min(18, (g.y(g.lo) - g.y(g.lo + 1)) * 0.95));
    c.lineWidth = 1.5;
    shown.forEach((n, i) => {
      const x0 = g.x(n.start);
      const w = Math.max(rowH, g.x(n.start + n.duration) - x0);
      const held = drag?.moved && drag.i === i;
      const yy = g.y(held && drag ? drag.midi : n.midi);
      // A note takes the colour of the chord it sits in.
      const mid = n.start + n.duration / 2;
      const under = chords.find((ch) => mid >= ch.start && mid < ch.start + ch.duration);
      const tone = under ? `hsl(${hue(under.root)} ${sat(70)}% 72%)` : col.note;
      c.strokeStyle = tone;
      c.fillStyle = tone;
      c.globalAlpha = held ? 0.6 : 0.3;
      pill(c, x0 + 1, yy - rowH / 2 + 1, w - 2, rowH - 2);
      c.fill();
      c.globalAlpha = held ? 1 : 0.85;
      c.stroke();
      // Its name, small, just above it (clear of the voice line that runs through it).
      if (rowH >= 9) {
        c.globalAlpha = 0.75;
        c.fillStyle = tone;
        c.font = '600 10px system-ui, sans-serif';
        c.fillText(noteName(held && drag ? drag.midi : n.midi).replace(/-?\d+$/, ''), x0 + 2, yy - rowH / 2 - 6);
      }
      const gh = held ? undefined : ghosts.find((x) => x.i === i);
      if (gh) {
        c.globalAlpha = 0.6;
        c.setLineDash([3, 3]);
        pill(c, x0 + 1, g.y(gh.midi) - rowH / 2 + 1, w - 2, rowH - 2);
        c.stroke();
        c.setLineDash([]);
      }
      c.globalAlpha = 1;
    });

    // Your voice: the scribble on top of the notes.
    const tune = a.tuning.cents / 100;
    const tr = a.pitch;
    // Your voice over the notes: bright where it sits on its note, warm where it drifts
    // off it (sharp or flat), quiet where it slides between notes.
    const smooth = smoothPitch(tr, tune);
    const byStart = [...shown].sort((p, q) => p.start - q.start);
    const offTone = `hsl(22 ${sat(85)}% 68%)`;
    const style = { on: [col.fg, 2.4, 0.95], off: [offTone, 2.4, 0.95], free: [col.line, 1.5, 0.45] } as const;
    c.lineJoin = 'round';
    c.lineCap = 'round';
    let kind: keyof typeof style | null = null;
    let pen = false;
    let prevM = NaN;
    let prevX = NaN;
    let prevY = NaN;
    let ni = 0;
    const begin = (k: keyof typeof style): void => {
      if (kind) c.stroke();
      kind = k;
      const [stroke, width, alpha] = style[k];
      c.strokeStyle = stroke;
      c.lineWidth = width;
      c.globalAlpha = alpha;
      c.beginPath();
    };
    for (let i = 0; i < smooth.length; i++) {
      const m = smooth[i];
      const t = tr.times[i];
      const xx = g.x(t);
      if (Number.isNaN(m) || m < g.lo - 1 || m > g.hi + 1) {
        pen = false;
        continue;
      }
      while (ni < byStart.length && byStart[ni].start + byStart[ni].duration < t) ni++;
      const note = ni < byStart.length && byStart[ni].start <= t ? byStart[ni] : null;
      // Sliding into or out of a note isn't singing it out of tune: only a held pitch counts.
      const back = smooth[Math.max(0, i - 3)];
      const moving = !Number.isNaN(back) && Math.abs(m - back) > 0.25;
      const dev = note ? Math.abs(m - note.midi) : Infinity;
      const k: keyof typeof style = !note || moving || dev > 1.2 ? 'free' : dev < 0.35 ? 'on' : 'off';
      const joined = pen && Math.abs(m - prevM) < 1.5 && xx - prevX < 8;
      if (k !== kind) {
        begin(k);
        if (joined) c.moveTo(prevX, prevY);
      }
      if (joined) c.lineTo(xx, g.y(m));
      else c.moveTo(xx, g.y(m));
      pen = true;
      prevM = m;
      prevX = xx;
      prevY = g.y(m);
    }
    if (kind) c.stroke();
    c.globalAlpha = 1;

    // What was sung over it: one line per layer, in the colour of its chip.
    (current?.layers ?? []).forEach((l, li) => {
      if (!l.trail?.length) return;
      c.strokeStyle = [col.accent, col.keys, col.note][li % 3];
      c.lineWidth = 2.5;
      c.lineJoin = 'round';
      c.lineCap = 'round';
      c.globalAlpha = l.muted ? 0.2 : 0.85;
      c.beginPath();
      let prev: { t: number; m: number } | null = null;
      for (const p of l.trail) {
        if (p.m < g.lo - 1 || p.m > g.hi + 1) {
          prev = null;
          continue;
        }
        if (prev && p.t - prev.t < 0.3 && Math.abs(p.m - prev.m) < 2.5) c.lineTo(g.x(p.t), g.y(p.m));
        else {
          c.moveTo(g.x(p.t) - 0.1, g.y(p.m));
          c.lineTo(g.x(p.t), g.y(p.m));
        }
        prev = p;
      }
      c.stroke();
      c.globalAlpha = 1;
    });

    // Singing over it: your pitch right now, as a line that fades behind you.
    if (layering && jam.length) {
      const nowMs = performance.now();
      const keep = (layering.lp[1] - layering.lp[0]) * 1000;
      while (jam.length && nowMs - jam[0].at > keep) jam.shift();
      c.strokeStyle = col.accent;
      c.lineWidth = 3;
      c.lineJoin = 'round';
      c.lineCap = 'round';
      let prev: { t: number; m: number; at: number } | null = null;
      for (const p of jam) {
        if (p.m < g.lo - 1 || p.m > g.hi + 1) {
          prev = null;
          continue;
        }
        c.globalAlpha = Math.max(0.15, 1 - (nowMs - p.at) / keep);
        c.beginPath();
        if (prev && p.t > prev.t && p.t - prev.t < 0.3 && Math.abs(p.m - prev.m) < 2.5) c.moveTo(g.x(prev.t), g.y(prev.m));
        else c.moveTo(g.x(p.t) - 0.1, g.y(p.m));
        c.lineTo(g.x(p.t), g.y(p.m));
        c.stroke();
        prev = p;
      }
      c.globalAlpha = 1;
    }

    // Loop on: what lies outside the looped bars is dimmed.
    const lp = on(toggles.loop) ? loopSpan() : null;
    if (lp) {
      c.fillStyle = getComputedStyle(root).getPropertyValue('--bg').trim();
      c.globalAlpha = 0.6;
      c.fillRect(0, 0, Math.max(0, g.x(lp[0])), g.H);
      c.fillRect(g.x(lp[1]), 0, Math.max(0, g.W - g.x(lp[1])), g.H);
      c.globalAlpha = 1;
    }

    // Trim: what is cut off is dimmed; a slim handle at each end (at the view's edge when untrimmed).
    {
      const own = current ?? rec; // the recording itself (the drums may have stretched rec)
      const dur0 = own.samples.length / own.sampleRate;
      const tr = current?.trim;
      const ts = trimDrag?.end === 'start' ? trimDrag.t : (tr?.start ?? 0);
      const te = trimDrag?.end === 'end' ? trimDrag.t : (tr?.end ?? dur0);
      const xs = Math.max(4, Math.min(g.W - 4, g.x(shownTime(ts))));
      const xe = Math.max(4, Math.min(g.W - 4, g.x(shownTime(te))));
      c.fillStyle = getComputedStyle(root).getPropertyValue('--bg').trim();
      c.globalAlpha = 0.72;
      if (ts > 0.01) c.fillRect(0, 0, xs, g.H);
      if (te < dur0 - 0.01) c.fillRect(xe, 0, g.W - xe, g.H);
      for (const [x, which] of [
        [xs, 'start'],
        [xe, 'end'],
      ] as const) {
        const held = trimDrag?.end === which;
        c.globalAlpha = held ? 0.9 : 0.35;
        c.fillStyle = held ? col.accent : col.muted;
        c.fillRect(Math.round(x) - 0.5, HEAD, 1.5, g.H - HEAD);
        c.globalAlpha = held ? 1 : 0.8;
        pill(c, x - 4, g.H / 2 - 16, 8, 32);
        c.fill();
      }
      c.globalAlpha = 1;
    }

    // Start marker + playhead.
    const xc = g.x(cue);
    c.fillStyle = col.muted;
    c.beginPath();
    c.moveTo(xc - 5, g.H - 26);
    c.lineTo(xc + 5, g.H - 26);
    c.lineTo(xc, g.H - 32);
    c.closePath();
    c.fill();
    if (player.playing) {
      const xp = g.x(player.heardPosition);
      c.strokeStyle = col.accent;
      c.lineWidth = 2;
      c.beginPath();
      c.moveTo(xp, HEAD);
      c.lineTo(xp, g.H - 26);
      c.stroke();
    }

    // What you tapped: the note's name.
    const named = tapInfo && performance.now() < tapInfo.until ? shown[tapInfo.i] : undefined;
    if (tapInfo && named) {
      c.font = '600 12px system-ui, sans-serif';
      c.fillStyle = col.fg;
      c.textAlign = 'center';
      const nx = (g.x(named.start) + Math.max(g.x(named.start) + rowH, g.x(named.start + named.duration))) / 2;
      c.fillText(noteName(tapInfo.midi), Math.max(16, Math.min(g.W - 16, nx)), g.y(tapInfo.midi) - rowH / 2 - 9);
      c.textAlign = 'start';
    }
  }

  /** Change one note's pitch by hand. The key is held where it was, and the chords re-fit. */
  function setNote(i: number, midi: number): void {
    const s = settings();
    if (!current || !s) return;
    if (!current.editedNotes) {
      const o = current.overrides;
      if (o.keyTonic === undefined && s.key) {
        o.keyTonic = s.key.tonic;
        o.keyMode = s.key.mode;
      }
      const own = drumsOn() ? (effectiveAnalysis(trimmedView(current))?.notes ?? []) : shown;
      current.editedNotes = own.map((n) => ({ ...n }));
    }
    const n = current.editedNotes[i];
    if (!n) return;
    current.editedNotes[i] = { ...n, midi, cents: 0 };
    refresh();
  }
  /**
   * Swap a chord for the next one that makes sense under that stretch of melody:
   * the best fits first (relative minor / major, subdominant, dominant, then
   * borrowed colours), round and round back to where it started.
   */
  function nextChord(ci: number): void {
    const c = chords[ci];
    const list = c ? choicesFor(c).slice(0, 6) : [];
    if (!c || list.length < 2) return;
    const exact = list.findIndex((x) => x.root === c.root && x.quality === c.quality);
    const at = exact >= 0 ? exact : list.findIndex((x) => x.root === c.root);
    const next = list[(at + 1) % list.length];
    setChord(ci, next.root, next.quality);
  }
  function hear(i: number, midi: number): void {
    const s = settings();
    tapInfo = { i, midi, until: performance.now() + 2500 };
    setTimeout(draw, 2600);
    if (s && !player.playing) void player.preview(midi, on(toggles.voice) ? s.tuningCents : 0);
  }

  // Tap a note = start there. Drag it up / down = change its pitch. Tap a dotted one = move the note there.
  canvas.addEventListener('pointerdown', (e) => {
    if (!current?.analysis) return;
    const r = canvas.getBoundingClientRect();
    const g = geometry();
    const t = g.t(e.clientX - r.left);
    const y = e.clientY - r.top;
    if (y < HEAD) {
      const ci = chords.findIndex((ch) => t >= ch.start && t < ch.start + ch.duration);
      if (ci >= 0) nextChord(ci);
      return;
    }
    // A trim handle (they win over notes: they sit at the very ends).
    {
      const dur0 = current.samples.length / current.sampleRate;
      const x = e.clientX - r.left;
      const xs = Math.max(4, Math.min(g.W - 4, g.x(shownTime(current.trim?.start ?? 0))));
      const xe = Math.max(4, Math.min(g.W - 4, g.x(shownTime(current.trim?.end ?? dur0))));
      const ds = Math.abs(x - xs);
      const de = Math.abs(x - xe);
      if (Math.min(ds, de) < 18) {
        trimDrag = ds <= de ? { end: 'start', t: current.trim?.start ?? 0 } : { end: 'end', t: current.trim?.end ?? dur0 };
        try {
          canvas.setPointerCapture(e.pointerId);
        } catch {
          // No capture: the drag still works while it stays on the canvas.
        }
        draw();
        return;
      }
    }
    const i = shown.findIndex((nn) => t >= nn.start - 0.05 && t <= nn.start + nn.duration + 0.05);
    if (i < 0) {
      setCue(Math.max(0, t));
      return;
    }
    const gh = ghosts.find((x) => x.i === i);
    const onGhost = !!gh && Math.abs(y - g.y(gh.midi)) < Math.abs(y - g.y(shown[i].midi));
    drag = { i, y: e.clientY, from: shown[i].midi, midi: shown[i].midi, moved: false, ghost: gh && onGhost ? gh.midi : null };
    try {
      canvas.setPointerCapture(e.pointerId);
    } catch {
      // No capture (synthetic pointer): the drag still works while it stays on the canvas.
    }
  });
  canvas.addEventListener('pointermove', (e) => {
    if (trimDrag && current) {
      const r = canvas.getBoundingClientRect();
      const g = geometry();
      const dur0 = current.samples.length / current.sampleRate;
      const t = recTime(g.t(e.clientX - r.left));
      // At least half a second stays.
      trimDrag.t = trimDrag.end === 'start' ? Math.max(0, Math.min(t, (current.trim?.end ?? dur0) - 0.5)) : Math.min(dur0, Math.max(t, (current.trim?.start ?? 0) + 0.5));
      draw();
      return;
    }
    if (!drag) return;
    const dy = drag.y - e.clientY;
    if (!drag.moved && Math.abs(dy) < 10) return;
    drag.moved = true;
    const g = geometry();
    const row = g.y(0) - g.y(1);
    const m = Math.max(Math.ceil(g.lo), Math.min(Math.floor(g.hi), drag.from + Math.round(dy / row)));
    if (m !== drag.midi) {
      drag.midi = m;
      hear(drag.i, m);
    }
    draw();
  });
  canvas.addEventListener('pointerup', () => {
    if (trimDrag && current) {
      const dur0 = current.samples.length / current.sampleRate;
      const tr = { start: current.trim?.start ?? 0, end: current.trim?.end ?? dur0, [trimDrag.end]: trimDrag.t };
      trimDrag = null;
      // Dragged back to the very ends: no trim at all.
      if (tr.start <= 0.02 && tr.end >= dur0 - 0.02) delete current.trim;
      else current.trim = { start: Math.round(tr.start * 1000) / 1000, end: Math.round(tr.end * 1000) / 1000 };
      refresh();
      return;
    }
    const d = drag;
    drag = null;
    const n = d ? shown[d.i] : undefined;
    if (!d || !n) return;
    if (d.moved) {
      if (d.midi !== d.from) setNote(d.i, d.midi);
      else draw();
    } else if (d.ghost !== null) {
      hear(d.i, d.ghost);
      setNote(d.i, d.ghost);
    } else {
      tapInfo = { i: d.i, midi: n.midi, until: performance.now() + 2500 };
      setTimeout(draw, 2600);
      setCue(Math.max(0, n.start));
    }
  });
  canvas.addEventListener('pointercancel', () => {
    trimDrag = null;
    drag = null;
    draw();
  });
  new ResizeObserver(() => draw()).observe(canvas);

  // ---------- playback ----------
  function setCue(t: number): void {
    cue = t;
    if (player.playing) void startPlayback(cue);
    else {
      player.seek(cue);
      draw();
    }
  }

  /** The voice as it is heard: the take, or with Tune on the take with every note nudged onto its pitch. */
  let tuned: { key: string; from: Float32Array; samples: Float32Array } | null = null;
  function voiceOf(rec: StoredRecording, s: Settings): Float32Array {
    if (!current?.tune || shown.length === 0) return rec.samples;
    const key = `${s.tuningCents}|${shown.map((n) => `${n.start.toFixed(3)},${n.duration.toFixed(3)},${n.midi},${n.hz.toFixed(2)}`).join(';')}`;
    if (tuned?.from !== rec.samples || tuned.key !== key) tuned = { key, from: rec.samples, samples: tuneVoice(rec.samples, rec.sampleRate, shown, s.tuningCents) };
    return tuned.samples;
  }

  /** Everything the player needs to play (or render) the take from `from`, looping `lp` if given. */
  function playOptions(from: number, lp: [number, number] | null): { samples: Float32Array; sampleRate: number; o: PlayOptions } | null {
    const s = settings();
    const rec = take();
    if (!current || !rec || !s) return null;
    const last = chords[chords.length - 1];
    const backing = lp && last && last.start + last.duration < lp[1] ? [...chords.slice(0, -1), { ...last, duration: lp[1] - last.start }] : chords;
    // The band: its own (slow) bar on the take's grid, starting where the singing leans on it.
    const genre = genreOf(current);
    // Tapped: the band plays at the tempo you felt, fast or slow. Otherwise each style picks its own octave.
    const gBpm = current.tapBpm ? s.bpm : grooveTempo(genre, s.bpm);
    const gFirst = lofiDownbeat(shown, s.bpm, s.firstBeatMs / 1000, gBpm);
    const end = lp ? lp[1] : rec.samples.length / rec.sampleRate;
    const o: PlayOptions = {
      from,
      click: false,
      voice: on(toggles.voice),
      bpm: s.bpm,
      firstBeatMs: s.firstBeatMs,
      beatsPerBar: 4,
      clickGain: 0,
      notes: on(toggles.melody)
        ? shown.map((n) => ({ midi: n.midi, start: n.start, duration: n.duration, velocity: velocityOf(n) }))
        : [],
      notesTuningCents: on(toggles.voice) ? s.tuningCents : 0,
      notesGain: on(toggles.voice) ? 0.16 : 0.28,
      drums: drumsOn() ? grooveDrums(genre, gBpm, gFirst, end, feelOf(current.drumFeel)) : [],
      drumStyle: genre === 'lofi' || genre === 'dream' ? 'lofi' : 'latin',
      rain: rainOn(),
      keysFeel: feelOf(current.keysFeel),
      chords: keysOn() && genre === 'lofi' ? backing : [],
      comp: !keysOn()
        ? []
        : genre === 'latin'
          ? montuno(backing, gBpm, gFirst, end, feelOf(current.keysFeel))
          : genre === 'bossa'
            ? bossa(backing, gBpm, gFirst, end, feelOf(current.keysFeel))
            : genre === 'dream'
              ? pads(backing, end, feelOf(current.keysFeel))
              : [],
      compSound: genre === 'dream' ? 'pad' : 'keys',
      // A warm bass under the chords (it comes and goes with them).
      bass: keysOn() ? bassLine(genre, backing, gBpm, gFirst, end, feelOf(current.drumFeel)) : [],
      layers: (current.layers ?? []).filter((l) => !l.muted),
      keysTone: vibeOf(current)?.tone,
      dust: dustOf(current),
      voiceRoom: vibeOf(current)?.room,
      voiceEcho: vibeOf(current)?.echo,
      voiceFx: vfxOf(current),
      backing: vibeOf(current)?.backing,
      drumDark: vibeOf(current)?.drumDark,
      backingTuningCents: on(toggles.voice) ? s.tuningCents : 0,
      chordStyle: 'floaty',
      loop: lp ? { start: lp[0], end: lp[1] } : null,
    };
    return { samples: voiceOf(rec, s), sampleRate: rec.sampleRate, o };
  }

  async function startPlayback(from: number): Promise<void> {
    const p = playOptions(from, on(toggles.loop) || layering ? loopSpan() : null);
    if (!p) return;
    await player.play(p.samples, p.sampleRate, p.o);
    playBtn.innerHTML = ICON.stop;
    playBtn.setAttribute('aria-label', 'Stop');
    follow();
  }
  // Export: what you hear, as an MP3, on whole bars so it drops into anything and loops clean.
  // Loop on: the loop twice over. Loop off: the whole idea once, from its first bar line to the
  // bar line after the last note. Then the last chord rings out.
  const exportBtn = $<HTMLButtonElement>('m-export');
  let exporting = false;
  exportBtn.addEventListener('click', () => {
    if (exporting || !current) return;
    if (!unlocked()) return void paywall('MP3 is in the full version');
    stopPlayback();
    const lp = loopSpan();
    const passes = on(toggles.loop) ? 2 : 1;
    const p = playOptions(lp ? lp[0] : 0, lp);
    if (!p) return;
    const name = fileName(current.name);
    exporting = true;
    exportBtn.classList.add('busy');
    // The same little tune as while listening: one note lands per tenth of the work, the words follow the steps.
    busy.hidden = false;
    busyActs.hidden = true;
    busyWord.classList.remove('ready');
    busyLoad.innerHTML = LOAD_TUNE.map((y) => `<i style="--y:${y}px"></i>`).join('');
    const dots = [...busyLoad.querySelectorAll<HTMLElement>('i')];
    let done = 0;
    let shown = 0;
    const word = (w: string): void => {
      if (busyWord.textContent !== w) busyWord.textContent = w;
    };
    word('mixing it down');
    const tick = setInterval(() => {
      shown += (done - shown) * 0.12;
      const n = Math.floor(shown * dots.length + 0.001);
      dots.forEach((d, k) => {
        d.classList.toggle('on', k < n);
        d.classList.toggle('next', k === n);
      });
    }, 50);
    void (async () => {
      try {
        // Rendering is most of the work (to 75%), then the MP3.
        const buf = await player.render(p.samples, p.sampleRate, p.o, passes, (f) => {
          done = 0.75 * f;
          if (f > 0.5) word('pressing the vinyl');
        });
        word('wrapping your mp3');
        const channels = Array.from({ length: buf.numberOfChannels }, (_, ch) => buf.getChannelData(ch));
        const blob = await encodeMp3({ sampleRate: buf.sampleRate, channels }, 192, (f) => (done = 0.75 + 0.25 * f));
        done = 1.05;
        await new Promise((r) => setTimeout(r, 450));
        // Sharing needs a fresh tap (the one on MP3 is too long ago by now): offer it.
        word('ready');
        busyWord.classList.add('ready');
        busyShare.textContent = isNativeApp() || typeof navigator.canShare === 'function' ? 'Share' : 'Save';
        busyActs.hidden = false;
        busyShare.hidden = false;
        busyShare.onclick = () => {
          handOver(blob, name)
            .then((how) => {
              if (how !== 'cancelled') busy.hidden = true;
            })
            .catch((e: unknown) => word(`couldn't share: ${e instanceof Error ? e.message : String(e)}`));
        };
      } catch (e) {
        busy.hidden = true;
        title.textContent = `Couldn't export: ${e instanceof Error ? e.message : String(e)}`;
      } finally {
        clearInterval(tick);
        exporting = false;
        exportBtn.classList.remove('busy');
      }
    })();
  });
  const busy = $<HTMLDivElement>('m-busy');
  const busyLoad = $<HTMLDivElement>('m-busy-load');
  const busyWord = $<HTMLParagraphElement>('m-busy-word');
  const busyActs = $<HTMLDivElement>('m-busy-acts');
  const busyShare = $<HTMLButtonElement>('m-busy-share');
  $<HTMLButtonElement>('m-busy-done').addEventListener('click', () => (busy.hidden = true));

  function stopPlayback(): void {
    if (layering) void finishLayer(false);
    player.stop();
    player.seek(cue);
    playBtn.innerHTML = ICON.play;
    playBtn.setAttribute('aria-label', 'Play');
    draw();
  }
  player.onEnded = () => {
    player.seek(cue);
    playBtn.innerHTML = ICON.play;
    playBtn.setAttribute('aria-label', 'Play');
    draw();
  };
  // While playing: the playhead moves at about 30 frames a second (plenty for a line crawling
  // across), and the chord chips are only touched when the chord changes. Leaves the phone
  // its breath for the sound.
  let followAt = 0;
  let followIdx = -2;
  let following = false;
  function follow(): void {
    if (following) return; // already running (playback restarted while playing)
    following = true;
    requestAnimationFrame(followFrame);
  }
  function followFrame(): void {
    if (!player.playing) {
      following = false;
      followIdx = -2;
      return;
    }
    requestAnimationFrame(followFrame);
    const nowMs = performance.now();
    if (nowMs - followAt < 30) return;
    followAt = nowMs;
    const p = player.heardPosition;
    let idx = -1;
    chords.forEach((c, i) => {
      if (p >= c.start && p < c.start + c.duration) idx = i;
    });
    const chips = chordsEl.getElementsByClassName('m-chord');
    if (idx !== followIdx || (idx >= 0 && !chips[idx]?.classList.contains('now'))) {
      followIdx = idx;
      chordsEl.querySelectorAll<HTMLElement>('.m-chord').forEach((el, i) => {
        const now = i === idx;
        if (now && !el.classList.contains('now')) el.scrollIntoView({ inline: 'center', block: 'nearest', behavior: 'smooth' });
        el.classList.toggle('now', now);
      });
    }
    draw();
  }
// ---------- singing over it ----------
  // The band loops; tap the mic and sing. A line shows your pitch as you go. Tap again
  // and what you sang stays on the loop as a layer (every pass you sang is laid on top
  // of the last). Undo, in More, takes it off again.
  const layerBtn = $<HTMLButtonElement>('m-layer');
  const layersEl = $<HTMLDivElement>('m-layers');
  /** The phone's speaker → mic delay, as last measured from a layer (null: not yet). */
  function roundTrip(): number | null {
    try {
      const v = Number(localStorage.getItem('hum-roundtrip'));
      return v > 0 && v < 1 ? v : null;
    } catch {
      return null;
    }
  }
  /**
   * What the speakers played while the layer was sung, lined up with the recording as if there
   * were no delay: recording sample i ↔ take time p0 + (i − preRoll)/sr, folded onto the loop.
   */
  async function playedAlong(L: { lp: [number, number]; p0: number }, preRoll: number, n: number, sr: number): Promise<Float32Array | null> {
    const p = playOptions(L.lp[0], L.lp);
    if (!p) return null;
    const len = L.lp[1] - L.lp[0];
    const u0 = ((((L.p0 - preRoll / sr - L.lp[0]) % len) + len) % len);
    const passes = Math.ceil((u0 + n / sr) / len) + 2;
    const buf = await new Player().render(p.samples, p.sampleRate, p.o, passes);
    const R = buf.sampleRate;
    const a = buf.getChannelData(0);
    const b = buf.numberOfChannels > 1 ? buf.getChannelData(1) : a;
    // Start a pass in, so the room's tail from the pass before is there too.
    const start = (0.05 + len + u0) * R;
    const out = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      const t = start + (i * R) / sr;
      const j = Math.floor(t);
      if (j + 1 >= a.length) break;
      const f = t - j;
      out[i] = 0.5 * ((a[j] + b[j]) * (1 - f) + (a[j + 1] + b[j + 1]) * f);
    }
    return out;
  }
  async function startLayer(): Promise<void> {
    const lp = loopSpan();
    if (!current || !lp || starting || layering) return;
    starting = true;
    try {
      await recorder.warm();
      layering = { lp, p0: lp[0], lat: 0 };
      if (!player.playing) await startPlayback(lp[0]);
      else if (!on(toggles.loop)) await startPlayback(player.position);
      await recorder.start();
      // What is sung now is heard against what left the speakers a moment ago, and reaches us a moment later.
      layering.p0 = player.position;
      layering.lat = roundTrip() ?? player.latency + 0.02;
      jam.length = 0;
      layerBtn.classList.add('on');
      layerBtn.setAttribute('aria-label', 'Keep what I sang');
    } catch (e) {
      layering = null; // no microphone
      flashHint(micTrouble(e));
    } finally {
      starting = false;
    }
  }
  async function finishLayer(resume = true): Promise<void> {
    const L = layering;
    if (!L || !current) return;
    layering = null;
    const trail = jam.map(({ t, m }) => ({ t, m })).sort((a, b) => a.t - b.t);
    jam.length = 0;
    layerBtn.classList.remove('on');
    layerBtn.setAttribute('aria-label', 'Sing over it');
    let take;
    try {
      take = await recorder.stop();
    } catch {
      return;
    }
    const sr = take.sampleRate;
    const x = take.samples;
    const len = L.lp[1] - L.lp[0];
    // Too short, or nobody sang (just jamming along): nothing to keep.
    if (x.length - take.preRollSamples < sr * 0.4 || roughLevel(x, take.preRollSamples) < 0.004) {
      draw();
      return;
    }
    // Without headphones the mic heard the song too. Find it in the recording: that is the
    // phone's real delay (remembered for next time), and the song is then taken out again.
    let voice = x;
    let lat = L.lat;
    try {
      flashHint('cleaning up');
      const ref = await playedAlong(L, take.preRollSamples, x.length, sr);
      if (ref) {
        const fit = Math.min(x.length, Math.round(sr * 12));
        const d = findDelay(x.subarray(0, fit), ref.subarray(0, fit), sr);
        if (d.strength > 0.12) {
          lat = d.sec;
          try {
            localStorage.setItem('hum-roundtrip', String(d.sec));
          } catch {
            // Not remembered; measured again next time.
          }
          voice = cancelBleed(x, ref, Math.round(d.sec * sr));
        }
      }
    } catch {
      // Keep the recording as it is.
    }
    // Lay it on the loop: each sample goes where the band was when it was sung, pass over pass.
    const out = foldOntoLoop(voice, sr, L.p0 - L.lp[0] - lat - take.preRollSamples / sr, len);
    (current.layers ??= []).push({ id: newId(), samples: out, sampleRate: sr, start: L.lp[0], trail });
    void saveRecording(current).catch(() => undefined);
    render();
    if (resume && player.playing) void startPlayback(player.position);
  }
layerBtn.addEventListener('click', () => void (layering ? finishLayer() : !unlocked() ? paywall('Sing over is in the full version') : startLayer()));
  const laysEl = $<HTMLDivElement>('m-lays');
  function layersChanged(): void {
    if (!current) return;
    void saveRecording(current).catch(() => undefined);
    render();
    if (player.playing) void startPlayback(player.position);
  }
  laysEl.addEventListener('click', (e) => {
    const t = e.target as HTMLElement;
    if (!current) return;
    const b = t.closest<HTMLButtonElement>('.m-lay');
    const layers = current.layers;
    if (!b || !layers) return;
    layers.splice(Number(b.dataset.i), 1);
    layersChanged();
  });
  layersEl.addEventListener('click', (e) => {
    const t = e.target as HTMLElement;
    const layers = current?.layers;
    if (!current || !layers?.length) return;
    const b = t.closest<HTMLButtonElement>('[data-layer]');
    if (b) {
      const l = layers[Number(b.dataset.layer)];
      l.muted = !l.muted;
    } else return;
    void saveRecording(current).catch(() => undefined);
    render();
    if (player.playing) void startPlayback(player.position);
  });

  playBtn.addEventListener('click', () => {
    if (player.playing) stopPlayback();
    else {
      const [t0] = span();
      void startPlayback(Math.max(cue, t0 - 0.2));
    }
  });
  window.addEventListener('keydown', (e) => {
    if (e.code !== 'Space') return;
    e.preventDefault();
    if (view === 'result') playBtn.click();
    else recBtn.click();
  });

  // ---------- takes ----------
  async function openSheet(): Promise<void> {
    const takes = await listRecordings();
    listEl.innerHTML = takes.length ? '' : '<div class="m-empty">No ideas yet</div>';
    for (const [idx, m] of takes.entries()) {
      const s = effectiveSettings(m.analysis, m.overrides);
      const row = document.createElement('div');
      row.className = 'm-take' + (m.id === current?.id ? ' cur' : '');
      row.style.setProperty('--i', String(idx));
      const main = document.createElement('button');
      main.className = 'm-take-main';
      const b = document.createElement('b');
      b.textContent = m.name;
      const meta = document.createElement('span');
      meta.textContent = m.analysis ? `${s.key?.name ?? '—'} · ${Math.round(s.bpm)} · ${fmt(m.durationSec)}` : fmt(m.durationSec);
      main.append(b, meta);
      main.addEventListener('click', () => void open(m.id));
      const del = document.createElement('button');
      del.className = 'm-take-del';
      del.textContent = '✕';
      del.setAttribute('aria-label', `Delete ${m.name}`);
      del.addEventListener('click', () => void removeTake(row, m.id, m.name));
      // Swipe the row left to delete it.
      let sx: { x: number; y: number; id: number } | null = null;
      let dx = 0;
      row.addEventListener('pointerdown', (e) => {
        sx = { x: e.clientX, y: e.clientY, id: e.pointerId };
        dx = 0;
      });
      row.addEventListener('pointermove', (e) => {
        if (!sx || e.pointerId !== sx.id) return;
        const x = e.clientX - sx.x;
        if (dx === 0 && Math.abs(e.clientY - sx.y) > Math.abs(x)) return void (sx = null); // scrolling
        dx = Math.min(0, x);
        if (dx < -8) {
          row.setPointerCapture(e.pointerId);
          row.classList.add('dragging');
          row.style.transform = `translateX(${dx}px)`;
        }
      });
      const letGo = (): void => {
        if (!sx) return;
        sx = null;
        row.classList.remove('dragging');
        if (dx < -Math.min(110, row.offsetWidth * 0.3)) void removeTake(row, m.id, m.name);
        else row.style.transform = '';
      };
      row.addEventListener('pointerup', letGo);
      row.addEventListener('pointercancel', letGo);
      // A swipe isn't a tap on the take.
      main.addEventListener('click', (e) => {
        if (dx < -8) e.stopImmediatePropagation();
      }, { capture: true });
      row.append(main, del);
      listEl.appendChild(row);
    }
    sheet.hidden = false;
  }
  const goneBar = $<HTMLDivElement>('m-gone');
  let goneTake: { rec: StoredRecording; timer: ReturnType<typeof setTimeout> } | null = null;
  async function removeTake(row: HTMLElement, id: string, name: string): Promise<void> {
    const rec = await loadRecording(id);
    if (!rec) return;
    row.classList.add('leaving');
    row.style.transform = 'translateX(-110%)';
    await deleteRecording(id);
    if (current?.id === id) {
      stopPlayback();
      current = null;
      setView('idle');
    }
    if (goneTake) clearTimeout(goneTake.timer);
    goneTake = { rec, timer: setTimeout(() => ((goneTake = null), (goneBar.hidden = true)), 6000) };
    $<HTMLSpanElement>('m-gone-name').textContent = `Deleted ${name}`;
    goneBar.hidden = false;
    setTimeout(() => void (sheet.hidden ? undefined : openSheet()), 260);
  }
  $<HTMLButtonElement>('m-gone-undo').addEventListener('click', () => {
    const g = goneTake;
    if (!g) return;
    clearTimeout(g.timer);
    goneTake = null;
    goneBar.hidden = true;
    void storeRecording(g.rec).then(() => (sheet.hidden ? undefined : openSheet()));
  });

  async function open(id: string): Promise<void> {
    closeSheet(sheet);
    stopPlayback();
    const rec = await loadRecording(id);
    if (!rec) return;
    current = rec;
    cue = 0;
    if (!rec.analysis) await analyze('normal');
    else {
      setView('result');
      render();
    }
    resetUndo();
  }
  $<HTMLButtonElement>('m-takes').addEventListener('click', () => void openSheet());
  sheet.addEventListener('click', (e) => {
    if (e.target === sheet) closeSheet(sheet);
  });

  setView('idle');
}

function pill(c: CanvasRenderingContext2D, x: number, y: number, w: number, h: number): void {
  const r = Math.min(h / 2, w / 2);
  c.beginPath();
  c.moveTo(x + r, y);
  c.arcTo(x + w, y, x + w, y + h, r);
  c.arcTo(x + w, y + h, x, y + h, r);
  c.arcTo(x, y + h, x, y, r);
  c.arcTo(x, y, x + w, y, r);
  c.closePath();
}
