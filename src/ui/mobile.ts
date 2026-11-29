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
import { alignToGrid, lofiDownbeat } from '../music/lofi';
import { takeChords } from '../music/progression';
import { keyChoices } from '../music/wand';
import type { Mode } from '../analysis/types';
import { velocityOf } from '../analysis/velocity';
import { beatPulse, buzzLevel, setBuzzLevel } from '../haptics';
import { appendDraft, clearDraft, deleteRecording, listRecordings, loadRecording, patchMeta, saveRecording as storeRecording, takeDraft, type RecordingMeta } from '../storage/db';
import { nudge, partEnergy, withJoins } from '../music/sections';
import { mountBackdrop } from './backdrop';
import { clickDelay, lockedFirstBeat, perfAt } from '../audio/latency';
import { groupSongs, ideaCount, joinParts, newPartLabel, nextLabel, partAt, partsOf, restAt, songOf } from '../song';
import { Player, type PlayOptions } from './player';
import { hardTune, tuneVoice } from '../music/tune';
import { encodeMp3, fileName, handOver, isNativeApp } from '../export/mp3';
import { buildLabel, checkForUpdate, installApk, installWebUpdate, markAppReady, type UpdateState } from '../app-update';
import { canMakeClip, type ClipColors, makeClip } from '../export/clip';
import { buyUnlock, FREE_IDEAS, initUnlock, restoreUnlock, unlocked, unlockPrice } from '../unlock';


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
  // Auto-tune: a wobbly line that lands flat on its note.
  tune: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M3 12c1.5-4 3-4 4.5 0s3 4 4.5 0"/><path d="M12 12h9"/><circle cx="21" cy="12" r="0.6" fill="currentColor"/></svg>',
  // Save / send the beat: out of the box, up.
  share: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M12 15V3"/><path d="M7.5 7.5L12 3l4.5 4.5"/><path d="M5 12v6a3 3 0 0 0 3 3h8a3 3 0 0 0 3-3v-6"/></svg>',
  // Song parts: blocks stacked into a song.
  parts: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect x="4" y="3.5" width="16" height="5" rx="1.6"/><rect x="4" y="10.5" width="16" height="5" rx="1.6"/><path d="M12 17.5v4M10 19.5h4"/></svg>',
  plus: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M12 5v14M5 12h14"/></svg>',
  grip: '<svg viewBox="0 0 24 24" fill="currentColor"><circle cx="9" cy="7" r="1.5"/><circle cx="15" cy="7" r="1.5"/><circle cx="9" cy="12" r="1.5"/><circle cx="15" cy="12" r="1.5"/><circle cx="9" cy="17" r="1.5"/><circle cx="15" cy="17" r="1.5"/></svg>',
  beat: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"><path d="M5 5v14M12 5v14M19 5v14" opacity=".45"/><circle cx="12" cy="12" r="3.2" fill="currentColor" stroke="none"/><path d="M7.2 12h1.4"/></svg>',
  swing: '<svg viewBox="0 0 24 24" fill="currentColor"><circle cx="4.5" cy="16" r="2.1"/><circle cx="13" cy="16" r="2.1"/><circle cx="19.5" cy="16" r="2.1"/><path d="M4.5 10.5q4.25-5 8.5 0q3.25-3.6 6.5 0" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"/></svg>',
  cup: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M4 10h13v4a6 6 0 0 1-6 6H10a6 6 0 0 1-6-6z"/><path d="M17 11h1.5a2.5 2.5 0 0 1 0 5H16.5"/><path d="M8 3c-.6 1 .6 2 0 3M12 3c-.6 1 .6 2 0 3"/></svg>',
};

const TEMPLATE = `
<div class="m" id="m">
  <header class="m-top">
    <button class="m-icon" id="m-takes" aria-label="Takes">${ICON.list}</button>
    <span class="m-title" id="m-title" aria-label="Rename"></span>
    <span class="m-top-r">
      <button class="m-icon" id="m-undo" aria-label="Undo" hidden>${ICON.undo}</button>
      <button class="m-icon" id="m-shr" aria-label="Share" hidden>${ICON.share}</button>
      <button class="m-icon" id="m-adv" aria-label="Settings" aria-pressed="false">${ICON.more}</button>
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
    <div class="m-deck" id="m-deck">
    <div class="m-deck-track" id="m-deck-track">
      <div class="m-melody-wrap"><canvas class="m-melody" id="m-melody"></canvas></div>
    </div>
    <div class="m-deck-ui" id="m-deck-ui">
      <button class="m-tune" id="m-tune" aria-label="Auto-tune">${ICON.tune}<span class="m-pips" id="m-tune-pips"></span></button>
      <button class="m-vfx" id="m-vfx" aria-label="Voice effects">${ICON.sparkle}<span class="m-pips" id="m-vfx-pips"></span></button>
      <button class="m-chill" id="m-chill" aria-label="Chill the chords">${ICON.cup}<span class="m-pips" id="m-chill-pips"></span></button>
      <button class="m-swing" id="m-swing" aria-label="Swing">${ICON.swing}<span class="m-pips" id="m-swing-pips"></span></button>
      <button class="m-snap" id="m-snap" aria-label="On the beat">${ICON.beat}<span class="m-pips" id="m-snap-pips"></span></button>
      <button class="m-wand" id="m-wand" aria-label="Magic wand: a new take on the whole beat">${ICON.wand}</button>
      <div class="m-pager" id="m-pager"></div>
      <div class="m-toast" id="m-toast" aria-live="polite"></div>
    </div>
    </div>
    <div class="m-track" id="m-vibes">${VIBES.map((v) => `<button class="m-vibe" data-vibe="${v.id}" aria-pressed="false"><i></i>${v.label}</button>`).join('')}</div>
    <div class="m-controls">
      <button class="m-side rec" id="m-new" aria-label="Record a new idea"><span></span></button>
      <button class="m-play" id="m-play" aria-label="Play">${ICON.play}</button>
      <button class="m-side m-parts" id="m-parts" aria-label="Song parts">${ICON.parts}<span class="m-parts-n" id="m-parts-n" hidden></span></button>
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
    <video class="m-busy-vid" id="m-busy-vid" playsinline loop muted hidden aria-label="Your video: tap for sound"></video>
    <p class="m-hint" id="m-busy-word"></p>
    <div class="m-busy-acts" id="m-busy-acts" hidden>
      <button class="m-busy-go" id="m-busy-share">Share</button>
      <button class="m-busy-x" id="m-busy-done">Done</button>
    </div>
  </div>
  <div class="m-sheet" id="m-keys" hidden>
    <div class="m-sheet-panel"><div class="m-sheet-grip"></div><div id="m-keys-body"></div></div>
  </div>
  <div class="m-sheet" id="m-settings" hidden>
    <div class="m-sheet-panel m-set">
      <div class="m-sheet-grip"></div>
      <p class="m-sub">Song</p>
      <div class="m-facts">
        <button class="m-fact" id="m-key-fact" aria-label="Change the key"><b id="m-key">—</b><span id="m-mode">key</span></button>
        <button class="m-fact" id="m-bpm-fact" aria-label="Halve or double the tempo"><b id="m-bpm">—</b><span>bpm</span></button>
        <button class="m-fact m-enh" id="m-enhance" aria-label="Enhance: slower, more careful analysis">✦</button>
        <a class="m-fact m-daw" href="./" aria-label="Open the full editor"><span>DAW</span></a>
      </div>
      <div class="m-chords" id="m-chords"></div>
      <div class="m-track">
        <button class="m-toggle" id="t-melody" aria-pressed="false">Melody</button>
        <button class="m-toggle" id="t-loop" aria-pressed="true">Loop</button>
      </div>
      <p class="m-sub">Band</p>
      <div class="m-dials">
        <button class="m-dial m-part" id="m-drums" aria-label="Drums" aria-pressed="false">${ICON.drums}</button>
        <button class="m-dial m-part" id="m-chordsbtn" aria-label="Chords" aria-pressed="true">${ICON.keys}</button>
        <button class="m-dial" id="m-spice" aria-label="Spice up the chords"><span class="m-peppers" id="m-peppers"></span></button>
      </div>
      <div class="m-track">
        <button class="m-feel" id="m-drumfeel" aria-label="How much the drums do">${ICON.drums}<span class="m-pips" id="m-drumfeel-pips"></span></button>
        <button class="m-feel" id="m-keysfeel" aria-label="How much the piano does">${ICON.keys}<span class="m-pips" id="m-keysfeel-pips"></span></button>
        <button class="m-feel" id="m-genre" aria-label="Genre">Lo-fi</button>
      </div>
      <p class="m-sub">Sound</p>
      <div class="m-track">
        <button class="m-toggle" id="t-voice" aria-pressed="true">Voice</button>
        <button class="m-toggle" id="t-rain" aria-pressed="false">Rain</button>
      </div>
      <label class="m-track m-dust m-bal"><span>Voice</span><input type="range" id="m-balance" min="0" max="100" step="1" aria-label="Voice against band"><span>Band</span></label>
      <label class="m-track m-dust"><span>Dust</span><input type="range" id="m-dust" min="0" max="100" step="1" aria-label="Dust"></label>
      <p class="m-sub">Phone</p>
      <div class="m-track"><button class="m-toggle" id="m-timing" aria-label="Check timing: plays a few clicks and listens for them, so takes land on the beat">Check timing</button></div>
      <label class="m-track m-dust"><span>Beat buzz</span><input type="range" id="m-buzz" min="0" max="100" step="1" aria-label="How strongly the phone buzzes on the beat while you record"></label>
      <div class="m-track m-upd">
        <span class="m-ver" id="m-ver"></span>
        <a class="m-ver" href="https://jacobkjaerulfffurberg.github.io/music-voice-memo/privacy.html" target="_blank" rel="noopener">Privacy</a>
        <button class="m-toggle" id="m-update" hidden>Check for update</button>
      </div>
    </div>
  </div>
  <div class="m-sheet" id="m-song" hidden>
    <div class="m-sheet-panel"><div class="m-sheet-grip"></div><div id="m-song-body"></div></div>
  </div>
  <div class="m-sheet" id="m-shr-sheet" hidden>
    <div class="m-sheet-panel">
      <div class="m-sheet-grip"></div>
      <div class="m-shr-rows">
        <button class="m-shr-row" id="m-clip">${ICON.play}<b>Video</b></button>
        <button class="m-shr-row" id="m-export">${ICON.share}<b>MP3</b></button>
      </div>
    </div>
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
  // The dream behind everything: it breathes on the beat of whatever is heard (the count-in and the
  // take while recording, the music while it plays).
  const backdrop = mountBackdrop(() => {
    try {
      if (pulse && clickCtx && (countIn.length || view === 'recording')) {
        const p = (clickCtx.currentTime - heardLag() - pulse.t0) / pulse.beat;
        return p - Math.floor(p);
      }
      if (!player.playing) return null;
      const s = settings();
      if (!s) return null;
      const p = (player.heardPosition - (songPlaying ? 0 : s.firstBeatMs / 1000)) / (60 / s.bpm);
      return p - Math.floor(p);
    } catch {
      return null; // not set up yet
    }
  });
  root.addEventListener('pointerdown', (e) => backdrop.touch(e.clientX, e.clientY), { passive: true });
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
  /** The parts of the song the open take belongs to, in order (just the take when it stands alone). */
  let songParts: RecordingMeta[] = [];
  /** Takes already loaded (the song's parts are loaded ahead, so moving between them is instant). */
  const partCache = new Map<string, StoredRecording>();
  /** A picture of each part's melody, for peeking at the parts either side. */
  const snaps = new Map<string, HTMLCanvasElement>();
  /** While a picture is taken: no playhead in it. */
  let snapping = false;
  /** The whole song, rendered (kept until a part changes), and whether it is what's playing. */
  type SongPart = { id: string; start: number; from: number; len: number };
  /** The whole song put together (kept for the MP3 until a part changes). */
  let songMix: { key: string; buf: AudioBuffer; starts: number[]; parts: SongPart[] } | null = null;
  /** The song as it plays: where each part comes in (song time), filled in as the parts are queued. */
  let songPlan: { parts: SongPart[] } | null = null;

  let songPlaying = false;
  let mixing = false;
  /** The next take recorded is another part of this song: its tempo, key, band and sound. */
  let pendingPart: {
    song: string;
    name: string;
    label: string;
    order: number;
    bpm: number;
    tapBpm?: number;
    key: { tonic: number; mode: Mode } | null;
    inherit: Partial<StoredRecording>;
  } | null = null;
  let chords: Chord[] = [];
  /** The melody as the chords and playback use it (interpreted, or hand-edited). */
  let shown: Note[] = [];
  let ghosts: { i: number; midi: number }[] = [];
  let drag: { i: number; y: number; from: number; midi: number; moved: boolean; ghost: number | null } | null = null;
  let cue = 0;
  let recStart = 0;
  let starting = false;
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
  // How far the singing is pulled onto the beat (with the drums on): as sung … right on it.
  const SNAP = ['as sung', 'a little', 'mostly', 'right on it'];
  const SNAP_PULL = [0, 0.35, 0.7, 1];
  // Swing: where the off-beat falls (lo-fi and dream drums). Song-wide, like the rest of the band.
  const SWING = [0.5, 0.55, 0.6, 0.66];
  const SWING_WORDS = ['straight', 'a touch', 'lazy', 'heavy'];
  const swingOf = (r: StoredRecording | null): number => Math.max(0, Math.min(3, r?.swing ?? 2));
  $<HTMLButtonElement>('m-swing').addEventListener('click', () => {
    if (!current) return;
    current.swing = (swingOf(current) + 1) % 4;
    flashHint(`swing: ${SWING_WORDS[current.swing]}`);
    refresh();
  });
  // The voice against the band: 50 is even; towards Voice the band steps back, and the other way.
  const balanceOf = (b: number | undefined): number => Math.max(0, Math.min(100, Math.round(b ?? 50)));
  const levels = (b: number | undefined): { voice: number; band: number } => {
    const x = (balanceOf(b) - 50) / 50; // -1 all voice … 1 all band
    return { voice: x > 0 ? 1 - 0.8 * x : 1 + 0.2 * -x, band: x < 0 ? 1 - 0.8 * -x : 1 + 0.2 * x };
  };
  /** A slider let go near the middle sits in the middle. */
  const settleBalance = (v: number): number => (Math.abs(v - 50) <= 4 ? 50 : v);
  const balanceEl = $<HTMLInputElement>('m-balance');
  balanceEl.addEventListener('input', () => {
    if (current) hearBalance(current.id, Number(balanceEl.value));
  });
  balanceEl.addEventListener('change', () => {
    if (!current) return;
    current.balance = settleBalance(Number(balanceEl.value));
    balanceEl.value = String(current.balance);
    hearBalance(current.id, current.balance);
    save();
    syncBalance();
  });
  /** The part's balance changed: the song's MP3 is put together again (no render needed). */
  function syncBalance(): void {
    songMix = null;
    const p = songParts.find((q) => q.id === current?.id);
    if (p && current) p.balance = current.balance;
  }
  const snapOfRec = (r: StoredRecording | null): number => Math.max(0, Math.min(3, r?.snap ?? 3));
  $<HTMLButtonElement>('m-snap').addEventListener('click', () => {
    if (!current) return;
    current.snap = (snapOfRec(current) + 1) % 4;
    flashHint(`on the beat: ${SNAP[current.snap]}`);
    refresh();
  });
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
    backdrop.recolor();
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
    shareBand();
  });

  rainBtn.addEventListener('click', () => {
    if (!current) return;
    current.rain = !rainOn();
    refresh();
  });
  // Auto-tune (the melody's top-left corner), per take. Tap = the next level, round again:
  // off · gentle (notes half way onto pitch) · on pitch (each note centred, vibrato and slides as sung)
  // · hard (every moment pulled onto pitch: the clean auto-tune sound).
  const TUNE = ['tune off', 'tune: gentle', 'tune: on pitch', 'tune: hard'];
  const TUNE_LABEL = ['Auto-tune: off', 'Auto-tune: gentle', 'Auto-tune: on pitch', 'Auto-tune: hard'];
  const tuneOf = (r: { tune?: boolean | number } | null): number => (r?.tune === true ? 2 : Math.max(0, Math.min(3, Number(r?.tune) || 0)));
  const tuneBtn = $<HTMLButtonElement>('m-tune');
  tuneBtn.addEventListener('click', () => {
    if (!current) return;
    current.tune = (tuneOf(current) + 1) % TUNE.length;
    refresh();
    flashHint(TUNE[current.tune]);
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

  // Settings: one sheet, in four groups (song, band, sound, phone). The chords live there too:
  // the main screen is just the melody, the vibes and three buttons.
  const advBtn = $<HTMLButtonElement>('m-adv');
  const settingsSheet = $<HTMLDivElement>('m-settings');
  advBtn.addEventListener('click', () => {
    settingsSheet.hidden = false;
    advBtn.setAttribute('aria-pressed', 'true');
  });
  settingsSheet.addEventListener('click', (e) => {
    if (e.target !== settingsSheet) return;
    closeSheet(settingsSheet);
    advBtn.setAttribute('aria-pressed', 'false');
  });
  // Beat buzz: how strongly the phone buzzes on each beat while you record after a tap. Moving the
  // slider buzzes once at the new strength, so you feel what you picked.
  const buzzEl = $<HTMLInputElement>('m-buzz');
  buzzEl.value = String(Math.round(buzzLevel() * 100));
  let buzzAt = 0;
  buzzEl.addEventListener('input', () => {
    setBuzzLevel(Number(buzzEl.value) / 100);
    const now = performance.now();
    if (now - buzzAt > 160) {
      buzzAt = now;
      beatPulse(true);
    }
  });
  buzzEl.addEventListener('change', () => beatPulse(true));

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
  /** The top bar, the round buttons and the part's buttons wear the part's colours. */
  let turnedTo = 0;
  const turned = [...root.querySelectorAll<HTMLElement>('.m-top, .m-controls, .m-deck-ui')];
  function turnTo(deg: number): void {
    const d = Math.round(deg * 2) / 2;
    if (d === turnedTo) return;
    turnedTo = d;
    const f = d ? `hue-rotate(${d}deg)` : '';
    for (const el of turned) el.style.filter = f;
  }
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
      title.classList.remove('can', 'back');
    }
    if (v === 'recording') hint.textContent = '';
    if (v !== 'idle' && title.classList.contains('back')) {
      title.classList.remove('back');
      if (v === 'recording') title.textContent = title.textContent?.replace(/^‹ /, '') ?? '';
    }
    // Away from the parts, the colours are the vibe's own.
    if (v !== 'result') turnTo(0);
    paintUndo();
    root.querySelector('#m-adv')?.classList.toggle('away', v !== 'result');
    $<HTMLElement>('m-shr').hidden = v !== 'result';
  }


  // ---------- recording ----------
  const recorder = new Recorder({
    onLevel: (peak) => recBtn.style.setProperty('--lvl', String(1 + Math.min(0.45, peak * 1.6))),
    // A call or another app took the mic: keep what was sung so far.
    onCutOff: () => {
      if (view === 'recording') {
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
    if (!recorder.isRecording) {
      // A song of many parts is one idea; another part of a song is never stopped here.
      if (!unlocked() && !pendingPart && ideaCount(await listRecordings().catch(() => [])) >= FREE_IDEAS) {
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
    const { samples, sampleRate, startPerf } = await recorder.stop();
    // The take's grid, from the count-in (when there was one) and the measured delay.
    const locked = lock && startPerf !== null ? { bpm: 60 / lock.beat, first: lockedFirstBeat(lock.barPerf, delayMs(), startPerf, lock.beat) } : null;
    lock = null;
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
    const part = pendingPart;
    pendingPart = null;
    if (part) {
      // Another part of a song: the same band, the same sound, the same name.
      Object.assign(current, part.inherit, { name: part.name, song: part.song, part: part.label, order: part.order });
      paint(current.vibe);
    } else {
      songParts = [];
      // Every new idea starts cool.
      const start = VIBES.find((v) => v.id === DEFAULT_VIBE);
      if (start) {
        wearVibe(current, start);
        paint(start.id);
      }
    }
    const bpm = tappedBpm;
    tappedBpm = null;
    pulse = null;
    resetTap();
    // Saved for real: the pieces aren't needed any more.
    if (await storeRecording(current).then(() => true, () => false)) dropDraft(at);
    await analyze('normal');
    if (part && current?.analysis) {
      // On the song's grid and in its key, so the parts follow on from each other.
      const o = current.overrides;
      o.bpm = part.bpm;
      const fb = locked ? locked.first : fitGridAtBpm(onsetsFromNotes(current.analysis.notes), part.bpm);
      if (locked) {
        o.firstBeatMs = Math.round(locked.first * 1000);
        o.firstBeatAuto = false;
      } else if (fb !== null) {
        o.firstBeatMs = Math.round(fb * 1000);
        o.firstBeatAuto = true;
      }
      if (part.key) {
        o.keyTonic = part.key.tonic;
        o.keyMode = part.key.mode;
      }
      if (part.tapBpm) current.tapBpm = part.tapBpm;
      await saveRecording(current, false).catch(() => undefined);
      await loadSong();
      render();
      land();
    } else if (bpm && current?.analysis) {
      // Beat lock: the tempo tapped and the bar line of the count-in. Without it, read from the singing.
      const t = locked ? { bpm: locked.bpm, firstBeat: locked.first } : tempoNearHint(onsetsFromNotes(current.analysis.notes), bpm);
      current.overrides.bpm = t.bpm;
      current.tapBpm = bpm;
      if (t.firstBeat !== null) {
        current.overrides.firstBeatMs = Math.round(t.firstBeat * 1000);
        current.overrides.firstBeatAuto = !locked;
      }
      await saveRecording(current, false).catch(() => undefined);
      render();
    }
    resetUndo();
    if (wasCut) flashHint('The mic cut out, kept what you sang');
  }
  // ---------- tap tempo + count-in ----------
  // Four taps on "tap tempo" set the beat; four clicks follow at that tempo, and recording starts on
  // the next beat. That count-in is the take's grid (beat lock); without one, it is read from the singing.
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
  /** Beat lock: the bar line the take starts on, as heard (page clock, ms), from the count-in. */
  let lock: { barPerf: number; beat: number } | null = null;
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
    lock = null;
    countIn.forEach((t) => clearTimeout(t));
    countIn = [];
    taps = [];
    tapBtn.classList.remove('counting');
    tapDots.forEach((d) => d.classList.remove('hot'));
    const b = tappedBpm ?? pendingPart?.bpm;
    tapLabel.textContent = b ? `${pendingPart ? 'count in · ' : ''}♩ ${Math.round(b)}` : 'tap tempo';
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
    lightDots(pendingPart ? 4 : taps.length);
    if (pendingPart) {
      // Another part of a song: its tempo is known, one tap starts the count-in.
      tappedBpm = pendingPart.bpm;
    } else if (taps.length < 4) {
      tapLabel.textContent = taps.length === 1 ? 'tap' : 'tap…';
      return;
    } else {
      // The beat: the average gap of the taps, in a singable range.
      const P = (taps[3] - taps[0]) / 3;
      tappedBpm = Math.max(40, Math.min(220, 60 / P));
    }
    const beat = 60 / tappedBpm;
    tapLabel.textContent = `♩ ${Math.round(tappedBpm)}`;
    tapBtn.classList.add('counting');
    const t0 = taps[taps.length - 1];
    taps = [];
    pulse = { t0, beat };
    // Recording starts on the bar line after the four clicks: that is where the take's grid is.
    lock = { barPerf: perfAt(clickCtx, t0 + 5 * beat), beat };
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

  // ---------- beat lock: the timing check ----------
  // Plays six clicks and listens for them through the mic: how long after a click is heard it
  // shows up in a recording. Kept on the phone; takes are then laid on the count-in's grid.
  const timingBtn = $<HTMLButtonElement>('m-timing');
  const DELAY_KEY = 'hum-delay-ms';
  function storedDelay(): number | null {
    try {
      const v = Number(localStorage.getItem(DELAY_KEY));
      return Number.isFinite(v) && v > 0 ? v : null;
    } catch {
      return null;
    }
  }
  function delayMs(): number {
    return storedDelay() ?? recorder.delayGuessMs;
  }
  function paintTiming(): void {
    const d = storedDelay();
    timingBtn.textContent = d === null ? 'Check timing' : `Timing · ${Math.round(d)} ms`;
  }
  paintTiming();
  let checking = false;
  timingBtn.addEventListener('click', () => void checkTiming());
  async function checkTiming(): Promise<void> {
    if (checking || recorder.isRecording) return;
    checking = true;
    stopPlayback();
    timingBtn.textContent = 'Listening…';
    timingBtn.classList.add('busy');
    try {
      clickCtx ??= new AudioContext({ latencyHint: 'interactive' });
      await clickCtx.resume();
      await recorder.start();
      const t0 = clickCtx.currentTime + 0.5;
      const heard: number[] = [];
      for (let k = 0; k < 6; k++) {
        click(t0 + k * 0.6, true);
        heard.push(perfAt(clickCtx, t0 + k * 0.6));
      }
      await new Promise((r) => setTimeout(r, (0.5 + 6 * 0.6 + 0.4) * 1000));
      const got = await recorder.stop();
      const d = got.startPerf === null ? null : clickDelay(got.samples, got.sampleRate, got.startPerf, heard);
      if (d === null) flashHint("couldn't hear the clicks: speaker up, no headphones, a quiet room");
      else {
        try {
          localStorage.setItem(DELAY_KEY, String(Math.round(d)));
        } catch {
          // Not kept: used for this session only.
        }
        flashHint(`timing set · ${Math.round(d)} ms`);
      }
    } catch (e) {
      flashHint(micTrouble(e));
    } finally {
      checking = false;
      timingBtn.classList.remove('busy');
      paintTiming();
    }
  }

  recBtn.addEventListener('click', () => {
    // Record during a count-in: start now, keep the tapped tempo.
    if (countIn.length) {
      countIn.forEach((t) => clearTimeout(t));
      countIn = [];
      tapBtn.classList.remove('counting');
    }
    void toggleRecord().then(() => requestAnimationFrame(keepPulse));
  });
  $<HTMLButtonElement>('m-new').addEventListener('click', () => {
    stopPlayback();
    pendingPart = null;
    tappedBpm = null;
    resetTap();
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
    const STEP_MS = 500;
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
      await new Promise((r) => setTimeout(r, 250));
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
  type Tuned = { key: string; from: Float32Array; samples: Float32Array };
  type LofiMemo = { src: StoredRecording['analysis']; key: string; samples: Float32Array; analysis: NonNullable<StoredRecording['analysis']>; map: (t: number) => number };
  let tuned: Tuned | null = null;
  let lofi: LofiMemo | null = null;
  let lofiEdited: { from: Note[]; to: Note[] } | null = null;
  /**
   * The derived audio (drums grid, auto-tune) is worked out for one take at a time. Moving
   * between the parts of a song would work it all out again: each take keeps its own here.
   */
  type Derived = { lofi: LofiMemo | null; lofiEdited: { from: Note[]; to: Note[] } | null; tuned: Tuned | null };
  const derived = new Map<string, Derived>();
  let derivedOwner = '';
  function ensureDerived(id: string): void {
    if (id === derivedOwner) return;
    if (derivedOwner) {
      derived.delete(derivedOwner);
      derived.set(derivedOwner, { lofi, lofiEdited, tuned });
      while (derived.size > 8) derived.delete(derived.keys().next().value as string);
    }
    const d = derived.get(id);
    lofi = d?.lofi ?? null;
    lofiEdited = d?.lofiEdited ?? null;
    tuned = d?.tuned ?? null;
    derivedOwner = id;
  }
  /** Chords the wand just changed, and when: they light up for a moment. */
  let wandLit = new Set<number>();
  let wandAt = -1e9;

  /** A tap on empty melody: the cue goes there when the finger lifts (unless it was a swipe). */
  let pendingCue: number | null = null;
  /** A tap on a chord name: it changes when the finger lifts (unless it was a swipe). */
  let pendingChord: number | null = null;

  /**
   * The take as it is heard and drawn. Normally the take itself. With Lo-fi on:
   * the same take with its phrases slid and gently stretched onto the beat grid
   * (audio, notes and pitch line all moved together). Derived, never stored.
   */
  function take(): StoredRecording | null {
    const rec0 = current;
    if (!rec0 || !rec0.analysis) return rec0;
    ensureDerived(rec0.id);
    const rec = rec0;
    if (!drumsOn(rec) || !rec.analysis) return rec;
    const s0 = effectiveSettings(rec.analysis, rec.overrides);
    const key = `${rec.id}|${s0.bpm}|${s0.firstBeatMs}|${snapOfRec(rec0)}`;
    if (!lofi || lofi.src !== rec.analysis || lofi.key !== key) {
      const a = rec.analysis;
      const w = alignToGrid(rec.samples, rec.sampleRate, a.notes, s0.bpm, s0.firstBeatMs / 1000, SNAP_PULL[snapOfRec(rec0)]);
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
    const lo = Math.max(0, Math.min(first - 0.35, lp ? lp[0] - 0.1 : Infinity));
    const hi = Math.max(Math.min(dur, last + 0.5), lp ? lp[1] + 0.1 : 0);
    return [lo, hi];
  }

  function render(): void {
    const rec = take();
    const s = settings();
    if (!rec || !s || !rec.analysis) return;
    drumsBtn.setAttribute('aria-pressed', String(drumsOn()));
    keysBtn.setAttribute('aria-pressed', String(keysOn()));
    rainBtn.setAttribute('aria-pressed', String(rainOn()));
    const tune = tuneOf(current);
    tuneBtn.setAttribute('aria-label', TUNE_LABEL[tune]);
    tuneBtn.classList.toggle('lit', tune > 0);
    $<HTMLElement>('m-tune-pips').innerHTML = [1, 2, 3].map((k) => `<i class="${k <= tune ? 'hot' : ''}"></i>`).join('');
    paint(vibeOf(current)?.id);
    dustEl.value = String(Math.round(dustOf(current) * 100));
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
    const sw = swingOf(current);
    const swingBtn = $<HTMLElement>('m-swing');
    swingBtn.setAttribute('aria-label', `Swing: ${SWING_WORDS[sw]}`);
    swingBtn.classList.toggle('off', !drumsOn() || genreOf(current) === 'latin' || genreOf(current) === 'bossa');
    $<HTMLElement>('m-swing-pips').innerHTML = [1, 2, 3].map((k) => `<i class="${k <= sw ? 'hot' : ''}"></i>`).join('');
    balanceEl.value = String(balanceOf(current?.balance));
    const sn = snapOfRec(current);
    const snapBtn = $<HTMLElement>('m-snap');
    snapBtn.setAttribute('aria-label', `On the beat: ${SNAP[sn]}`);
    snapBtn.classList.toggle('off', !drumsOn());
    $<HTMLElement>('m-snap-pips').innerHTML = [1, 2, 3].map((k) => `<i class="${k <= sn ? 'hot' : ''}"></i>`).join('');
    const inSong = songParts.length > 1;
    if (!renaming) title.textContent = rec.name + (inSong ? ` · ${rec.part ?? 'Verse'}` : '') + (rec.analysis.quality === 'high' ? ' ✦' : '');
    const partsN = $<HTMLElement>('m-parts-n');
    partsN.hidden = !inSong;
    partsN.textContent = String(songParts.length);
    syncDeck();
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
    // A fresh band too: how busy the drums and the piano are, and how often the chords change.
    const fresh = (now: number | undefined): number => {
      const was = feelOf(now);
      return (was + 1 + Math.floor(Math.random() * 2)) % 3;
    };
    current.drumFeel = fresh(current.drumFeel);
    current.keysFeel = fresh(current.keysFeel);
    current.chill = Math.floor(Math.random() * 3);
    flashHint(`${keyName(next.tonic, next.mode)} · new groove`);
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
    if (rec && view === 'idle' && pendingPart) {
      // Back to the song without recording a part.
      pendingPart = null;
      tappedBpm = null;
      resetTap();
      setView('result');
      render();
      return;
    }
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
        // A song has one name: every part takes it.
        for (const p of songParts) {
          p.name = name;
          if (p.id !== rec.id) void patchPart(p.id, { name }).catch(() => undefined);
        }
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
    // Which song it is in, its label and place are the song sheet's: undo leaves them be.
    const { samples: _s, analysis, layers, song: _g, part: _p, order: _o, ...rest } = r;
    void _s, void _g, void _p, void _o;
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
    balance: 'balance',
    swing: 'swing',
    snap: 'on the beat',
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
    const keep = { id: rec.id, createdAt: rec.createdAt, sampleRate: rec.sampleRate, samples: rec.samples, song: rec.song, part: rec.part, order: rec.order };
    for (const k of Object.keys(rec)) delete (rec as unknown as Record<string, unknown>)[k];
    Object.assign(rec, JSON.parse(prev.data), keep, { analysis: prev.analysis, layers: prev.layers.map((l) => ({ ...l })) });
    const what = undoneWhat(base, prev);
    base = snapOf(rec);
    lastGesture = null;
    paintUndo();
    void storeRecording(rec, layersMoved).catch(() => undefined);
    shareBand();
    render();
    liveUpdate();
    flashHint(`undid ${what}${undos.length ? ` · ${undos.length} more` : ''}`);
  });

  function save(): void {
    if (current) void saveRecording(current, false).catch(() => undefined);
  }
  function refresh(): void {
    save();
    shareBand();
    render();
    warmSong();
    liveUpdate();
  }
  /**
   * A change while it plays is heard at once, without a gap: the take crossfades into the new
   * settings at the very same place. While the song plays, the part is rendered again and swapped
   * in where it is.
   */
  function liveUpdate(): void {
    if (!player.playing) return;
    if (songPlaying) return void songPartChanged();
    const p = playOptions(player.position, on(toggles.loop) ? loopSpan() : null);
    if (p) void player.swap(p.samples, p.sampleRate, p.o);
  }
  /** While the song plays: the parts that changed (the one on screen first, then the ones still to come) are swapped in. */
  let swapping = false;
  let swapAgain = false;
  async function songPartChanged(): Promise<void> {
    if (swapping) return void (swapAgain = true);
    swapping = true;
    try {
      do {
        swapAgain = false;
        const plan = songPlan;
        const here = current?.id;
        if (!plan) return;
        const order = [...plan.parts].sort((x, y) => (x.id === here ? -1 : y.id === here ? 1 : x.start - y.start));
        for (const q of order) {
          if (songPlan !== plan || !songPlaying) return;
          const r = q.id === current?.id ? current : partCache.get(q.id);
          if (!r) continue;
          const before = partRenders.get(r.id);
          await renderPart(r).catch(() => undefined);
          const x = partRenders.get(r.id);
          const i = plan.parts.indexOf(q);
          if (!x || x === before || songPlan !== plan || !songPlaying) continue;
          // Same bars: swapped in where it plays. Longer or shorter (a new tempo): heard next time.
          if (Math.abs(x.len - q.len) < 1e-3) player.replaceChainPart(i, x);
        }
      } while (swapAgain);
    } finally {
      swapping = false;
    }
  }
  /** The voice against the band, heard as the fader moves (nothing is rendered again for it). */
  function hearBalance(id: string, b: number): void {
    if (!player.playing) return;
    const l = levels(b);
    if (songPlaying) {
      const i = songPlan?.parts.findIndex((q) => q.id === id) ?? -1;
      if (i >= 0) player.setChainLevels(i, l.voice, l.band);
    } else if (current?.id === id) player.setLevels(l.voice, l.band);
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
    el.querySelector<HTMLElement>('.m-sheet-panel')?.style.removeProperty('animation'); // after a swipe that sprang back
    el.classList.add('out');
    setTimeout(() => {
      el.hidden = true;
      el.classList.remove('out');
    }, 230);
  }
  /**
   * Every sheet can be swiped down to close, like any phone sheet: drag it (from the top of its
   * content) and it follows the finger; let go far or fast enough and it slides away, else it
   * springs back. Sideways moves (swiping an idea away) are left alone.
   */
  function swipeToClose(sh: HTMLElement): void {
    const panel = sh.querySelector<HTMLElement>('.m-sheet-panel');
    if (!panel) return;
    let x0 = 0;
    let y0 = -1;
    let dy = 0;
    let t0 = 0;
    let pulling = false;
    panel.addEventListener('touchstart', (e) => {
      y0 = panel.scrollTop > 0 ? -1 : e.touches[0].clientY;
      x0 = e.touches[0].clientX;
      dy = 0;
      t0 = performance.now();
      pulling = false;
    }, { passive: true });
    panel.addEventListener('touchmove', (e) => {
      if (y0 < 0) return;
      const ddx = e.touches[0].clientX - x0;
      const ddy = e.touches[0].clientY - y0;
      if (!pulling) {
        if (Math.abs(ddy) < 8 && Math.abs(ddx) < 8) return;
        if (ddy <= 0 || Math.abs(ddx) > Math.abs(ddy)) {
          y0 = -1; // a scroll or a sideways swipe: not ours
          return;
        }
        pulling = true;
        panel.style.animation = 'none';
        panel.style.transition = 'none';
      }
      dy = Math.max(0, ddy);
      panel.style.transform = `translateY(${dy}px)`;
    }, { passive: true });
    panel.addEventListener('touchend', () => {
      if (!pulling) return;
      pulling = false;
      y0 = -1;
      const fast = dy / Math.max(1, performance.now() - t0) > 0.6;
      panel.style.transition = 'transform 200ms ease';
      if (dy > 90 || (fast && dy > 30)) {
        panel.style.transform = 'translateY(100%)';
        setTimeout(() => {
          sh.hidden = true;
          panel.style.transform = '';
          panel.style.transition = '';
          panel.style.animation = '';
          if (sh.id === 'm-settings') $<HTMLButtonElement>('m-adv').setAttribute('aria-pressed', 'false');
        }, 200);
      } else {
        // Back up (its opening animation stays off until it closes, so it doesn't replay).
        panel.style.transform = '';
        setTimeout(() => (panel.style.transition = ''), 200);
      }
    });
  }
  queueMicrotask(() => document.querySelectorAll<HTMLElement>('.m-sheet').forEach(swipeToClose));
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
    for (const id of ['m-wand', 'm-export']) $<HTMLElement>(id).classList.toggle('m-locked', !free);
  }
  /** Open the unlock sheet; `why` is the one line on top. Returns false (so a gate can `return`). */
  function paywall(why: string): false {
    const draw = (note = ''): void => {
      payBody.innerHTML = `
        <div class="m-sheet-title"><b>Unlock all</b></div>
        <p class="m-pay-why">${why}</p>
        <p class="m-pay-what">Every vibe · Wand · Sing over · MP3 · Videos without the mark · Unlimited ideas</p>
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
    shareBand();
    render();
    warmSong();
    liveUpdate();
  }
  $<HTMLButtonElement>('m-bpm-fact').addEventListener('click', () => {
    const s = settings();
    if (s) setBpm(s.bpm >= 120 ? 0.5 : 2);
  });

  for (const b of Object.values(toggles)) {
    b.addEventListener('click', () => {
      b.setAttribute('aria-pressed', String(!on(b)));
      if (player.playing) liveUpdate();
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
    const pos = heardAt();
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
      // The chord's name along the top: tap it for the next chord that fits there.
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

    // On the beat: the beat lines through the melody, as clear as the singing is pulled onto them,
    // and from where each note was sung a thin thread to where it now lands.
    const pull = drumsOn() ? SNAP_PULL[snapOfRec(current)] : 0;
    if (pull > 0) {
      const beat = 60 / s.bpm;
      const fb = s.firstBeatMs / 1000;
      const [t0, t1] = [g.t(0), g.t(g.W)];
      c.fillStyle = col.faint;
      c.globalAlpha = 0.25 + 0.5 * pull;
      for (let k = Math.ceil((t0 - fb) / beat); fb + k * beat <= t1; k++) c.fillRect(Math.round(g.x(fb + k * beat)), HEAD, 1, g.H - HEAD - 14);
      c.globalAlpha = 1;
    }
    const sungAt = new Map<number, number>();
    if (pull > 0 && lofi?.src && lofi.src === current?.analysis) {
      // The take as a whole slides onto the grid; the threads show each note's own pull on top of that.
      const to = lofi.analysis.notes;
      const d = lofi.src.notes.map((n, k) => (to[k] ? to[k].start - n.start : 0)).sort((p, q) => p - q);
      const slide = d[Math.floor(d.length / 2)] ?? 0;
      lofi.src.notes.forEach((n, k) => {
        const m = to[k];
        if (m && Math.abs(m.start - n.start - slide) > 0.015) sungAt.set(Math.round(m.start * 1000), n.start + slide);
      });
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
      const sung = held ? undefined : sungAt.get(Math.round(n.start * 1000));
      if (sung !== undefined) {
        const xs = g.x(sung);
        c.globalAlpha = 0.55;
        c.fillStyle = tone;
        c.fillRect(Math.min(xs, x0 + 1), yy - 0.5, Math.abs(x0 + 1 - xs), 1);
        c.beginPath();
        c.arc(xs, yy, 1.8, 0, Math.PI * 2);
        c.fill();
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

    // Loop on: what lies outside the looped bars is dimmed.
    const lp = on(toggles.loop) ? loopSpan() : null;
    if (lp) {
      c.fillStyle = getComputedStyle(root).getPropertyValue('--bg').trim();
      c.globalAlpha = 0.6;
      c.fillRect(0, 0, Math.max(0, g.x(lp[0])), g.H);
      c.fillRect(g.x(lp[1]), 0, Math.max(0, g.W - g.x(lp[1])), g.H);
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
    if (heardAt() >= 0) {
      const xp = g.x(heardAt());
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
      const own = drumsOn() ? (effectiveAnalysis(current)?.notes ?? []) : shown;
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
    // The chord names along the top: the next chord when the finger lifts (unless it was a swipe).
    if (y < HEAD) {
      const ci = chords.findIndex((ch) => t >= ch.start && t < ch.start + ch.duration);
      if (ci >= 0) pendingChord = ci;
      return;
    }
    const i = shown.findIndex((nn) => t >= nn.start - 0.05 && t <= nn.start + nn.duration + 0.05);
    if (i < 0) {
      pendingCue = Math.max(0, t);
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
    if (pendingChord !== null) {
      const ci = pendingChord;
      pendingChord = null;
      nextChord(ci);
      return;
    }
    if (pendingCue !== null) {
      const t = pendingCue;
      pendingCue = null;
      setCue(t);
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
    pendingChord = null;
    pendingCue = null;
    drag = null;
    draw();
  });
  new ResizeObserver(() => {
    draw();
    snaps.clear();
    queueSnaps();
  }).observe(canvas);

  // ---------- playback ----------
  function setCue(t: number): void {
    cue = t;
    if (player.playing) void startPlayback(cue);
    else {
      player.seek(cue);
      draw();
    }
  }

  /** The voice as it is heard: the take, or auto-tuned at its level (worked out once, then kept). */
  function voiceOf(rec: StoredRecording, s: Settings): Float32Array {
    ensureDerived(rec.id);
    const level = tuneOf(current);
    if (!level || shown.length === 0) return rec.samples;
    const key = `${level}|${s.tuningCents}|${shown.map((n) => `${n.start.toFixed(3)},${n.duration.toFixed(3)},${n.midi},${n.hz.toFixed(2)}`).join(';')}`;
    if (tuned?.from !== rec.samples || tuned.key !== key) {
      const track = rec.analysis?.pitch;
      const samples =
        level === 3 && track
          ? hardTune(rec.samples, rec.sampleRate, shown, track, s.tuningCents, 0.95)
          : tuneVoice(rec.samples, rec.sampleRate, shown, s.tuningCents, level === 1 ? 0.5 : 1);
      tuned = { key, from: rec.samples, samples };
    }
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
    // In a song each kind of part has its own energy, and the drums lead from one part into the next.
    const at = songParts.length > 1 ? songParts.findIndex((p) => p.id === current?.id) : -1;
    const energy = partEnergy(at >= 0 ? (current.part ?? 'Verse') : undefined);
    const dFeel = nudge(feelOf(current.drumFeel), energy.drums);
    const kFeel = nudge(feelOf(current.keysFeel), energy.keys);
    const bars = lp ?? loopSpan();
    const groove = (): PlayOptions['drums'] => {
      const hits = grooveDrums(genre, gBpm, gFirst, end, dFeel, SWING[swingOf(current)]);
      if (at < 0 || !bars) return hits;
      const fillOn = genre === 'latin' ? 'timbale' : genre === 'bossa' ? 'conga' : 'snare';
      return withJoins(hits, { bars, bpm: gBpm, fillOut: at < songParts.length - 1, accentIn: at > 0, fillOn, level: genre === 'dream' ? 0.6 : 1 });
    };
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
      drums: drumsOn() ? groove() : [],
      drumStyle: genre === 'lofi' || genre === 'dream' ? 'lofi' : 'latin',
      rain: rainOn(),
      keysFeel: kFeel,
      chords: keysOn() && genre === 'lofi' ? backing : [],
      comp: !keysOn()
        ? []
        : genre === 'latin'
          ? montuno(backing, gBpm, gFirst, end, kFeel)
          : genre === 'bossa'
            ? bossa(backing, gBpm, gFirst, end, kFeel)
            : genre === 'dream'
              ? pads(backing, end, kFeel, gBpm)
              : [],
      compSound: genre === 'dream' ? 'pad' : 'keys',
      compRing: genre === 'bossa' ? 0.7 : undefined,
      // A warm bass under the chords (it comes and goes with them).
      bass: keysOn() ? bassLine(genre, backing, gBpm, gFirst, end, dFeel) : [],
      layers: [],
      keysTone: vibeOf(current)?.tone,
      dust: dustOf(current),
      voiceRoom: vibeOf(current)?.room,
      voiceEcho: vibeOf(current)?.echo,
      voiceFx: vfxOf(current),
      backing: (vibeOf(current)?.backing ?? 1) * energy.level,
      // The voice against the band: their own levels, changed live without touching anything else.
      voiceLevel: levels(current.balance).voice,
      bandLevel: levels(current.balance).band,
      drumDark: vibeOf(current)?.drumDark,
      backingTuningCents: on(toggles.voice) ? s.tuningCents : 0,
      chordStyle: 'floaty',
      loop: lp ? { start: lp[0], end: lp[1] } : null,
    };
    return { samples: voiceOf(rec, s), sampleRate: rec.sampleRate, o };
  }

  async function startPlayback(from: number): Promise<void> {
    const p = playOptions(from, on(toggles.loop) ? loopSpan() : null);
    if (!p) return;
    songPlaying = false;
    await player.play(p.samples, p.sampleRate, p.o);
    playBtn.innerHTML = ICON.stop;
    playBtn.setAttribute('aria-label', 'Stop');
    follow();
  }
  // Share: the header button opens a small sheet, Video or MP3.
  const shareSheet = $<HTMLDivElement>('m-shr-sheet');
  $<HTMLButtonElement>('m-shr').addEventListener('click', () => {
    if (!current || exporting) return;
    shareSheet.hidden = false;
  });
  shareSheet.addEventListener('click', (e) => {
    if (e.target === shareSheet) closeSheet(shareSheet);
  });

  // Export: what you hear, as an MP3, on whole bars so it drops into anything and loops clean.
  // Loop on: the loop twice over. Loop off: the whole idea once, from its first bar line to the
  // bar line after the last note. Then the last chord rings out.
  const exportBtn = $<HTMLButtonElement>('m-export');
  let exporting = false;
  exportBtn.addEventListener('click', () => {
    if (exporting || !current) return;
    closeSheet(shareSheet);
    if (!unlocked()) return void paywall('MP3 is in the full version');
    stopPlayback();
    const lp = loopSpan();
    const passes = on(toggles.loop) ? 2 : 1;
    const p = playOptions(lp ? lp[0] : 0, lp);
    if (!p) return;
    exportAudio(fileName(current.name), async (progress) => {
      await renderLock;
      return player.render(p.samples, p.sampleRate, p.o, passes, progress);
    });
  });

  // The video: the hum, then the beat with the melody moving to it, then the name. Free for
  // everyone (it's how others find the app); the free version has a small mark in the corner.
  $<HTMLButtonElement>('m-clip').addEventListener('click', () => {
    if (exporting || !current) return;
    closeSheet(shareSheet);
    const s = settings();
    const rec = take();
    const lp = loopSpan();
    if (!s || !rec || !lp || shown.length === 0) return;
    if (!canMakeClip()) return void flashHint("this phone can't make videos yet");
    stopPlayback();
    // At most about 24 s of beat: whole bars from the start of the loop.
    const bar = (4 * 60) / s.bpm;
    const bars = Math.max(1, Math.min(Math.round((lp[1] - lp[0]) / bar), Math.floor(24 / bar)));
    const loop: [number, number] = [lp[0], lp[0] + bars * bar];
    const p = playOptions(loop[0], loop);
    if (!p) return;
    // The hum: the first few sung notes, up to about three seconds.
    const sorted = [...shown].sort((a, b) => a.start - b.start);
    const from = Math.max(0, sorted[0].start - 0.12);
    const third = sorted[Math.min(2, sorted.length - 1)];
    const to = Math.min(from + 3.2, Math.max(from + 1.2, third.start + third.duration + 0.15));
    const tr = rec.analysis?.pitch;
    const pitch = tr ? { midi: Float32Array.from(smoothPitch(tr, (rec.analysis?.tuning.cents ?? 0) / 100)), hopSec: tr.hopSec } : undefined;
    const cs = getComputedStyle(document.documentElement);
    const v = (n: string): string => cs.getPropertyValue(n).trim();
    const colors: ClipColors = { bg: v('--bg'), surface: v('--surface'), s2: v('--surface-2'), muted: v('--muted'), accent: v('--accent'), keys: v('--keys'), note: v('--note'), line: v('--line') };
    const vibe = (['cool', 'soft', 'dream', 'dark'] as const).find((x) => x === document.documentElement.dataset.vibe) ?? 'cool';
    const name = current.name;
    const sub = `${s.key?.name ?? ''}${s.key ? ' · ' : ''}${Math.round(s.bpm)} bpm`;
    const notes = shown.map((n) => ({ midi: n.midi, start: n.start, duration: n.duration }));
    const chordList = chords.map((c) => ({ name: c.name, start: c.start, duration: c.duration }));
    exportFile(fileName(name, 'mp4'), async (progress, word) => {
      await renderLock;
      const beat = await player.render(p.samples, p.sampleRate, p.o, 1, (f) => progress(0.35 * f));
      word('drawing the notes');
      return makeClip(
        {
          name,
          sub,
          bpm: s.bpm,
          firstBeat: s.firstBeatMs / 1000,
          notes,
          chords: chordList,
          drums: p.o.drums,
          vibe,
          colors,
          hum: { samples: p.samples, sampleRate: p.sampleRate, from, to },
          pitch,
          beat,
          lead: 0.05,
          loopStart: loop[0],
          loopLen: loop[1] - loop[0],
          mark: !unlocked(),
        },
        (f) => {
          progress(0.35 + 0.65 * f);
          if (f > 0.7) word('wrapping your video');
        },
      );
    });
  });

  /** Make the sound (`make` reports how far it got, 0–1), press it into an MP3 and offer to share it. */
  function exportAudio(name: string, make: (progress: (f: number) => void) => Promise<AudioBuffer>): void {
    exportFile(name, async (progress, word) => {
      // Rendering is most of the work (to 75%), then the MP3.
      const buf = await make((f) => {
        progress(0.75 * f);
        if (f > 0.5) word('pressing the vinyl');
      });
      word('wrapping your mp3');
      const channels = Array.from({ length: buf.numberOfChannels }, (_, ch) => buf.getChannelData(ch));
      return encodeMp3({ sampleRate: buf.sampleRate, channels }, 192, (f) => progress(0.75 + 0.25 * f));
    });
  }
  /** Make a file (`make` reports how far it got, 0–1, and what it's doing), then offer to share it. */
  function exportFile(name: string, make: (progress: (f: number) => void, word: (w: string) => void) => Promise<Blob>): void {
    exporting = true;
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
        const blob = await make((f) => (done = f), word);
        done = 1.05;
        await new Promise((r) => setTimeout(r, 450));
        // Sharing needs a fresh tap (the one on Share is too long ago by now): offer it.
        word('ready');
        busyWord.classList.add('ready');
        // A video plays right here (quietly, round and round; a tap gives it sound), so you see it before it goes out.
        if (blob.type.startsWith('video/')) {
          busyLoad.hidden = true;
          busyWord.hidden = true;
          busyVid.src = URL.createObjectURL(blob);
          busyVid.muted = true;
          busyVid.hidden = false;
          void busyVid.play().catch(() => undefined);
        }
        busyShare.textContent = isNativeApp() || typeof navigator.canShare === 'function' ? 'Share' : 'Save';
        busyActs.hidden = false;
        busyShare.hidden = false;
        busyShare.onclick = () => {
          handOver(blob, name)
            .then((how) => {
              if (how !== 'cancelled') closeBusy();
            })
            .catch((e: unknown) => word(`couldn't share: ${e instanceof Error ? e.message : String(e)}`));
        };
      } catch (e) {
        closeBusy();
        title.textContent = `Couldn't export: ${e instanceof Error ? e.message : String(e)}`;
      } finally {
        clearInterval(tick);
        exporting = false;
      }
    })();
  }
  const busy = $<HTMLDivElement>('m-busy');
  const busyLoad = $<HTMLDivElement>('m-busy-load');
  const busyWord = $<HTMLParagraphElement>('m-busy-word');
  const busyActs = $<HTMLDivElement>('m-busy-acts');
  const busyShare = $<HTMLButtonElement>('m-busy-share');
  const busyVid = $<HTMLVideoElement>('m-busy-vid');
  busyVid.addEventListener('click', () => {
    busyVid.muted = !busyVid.muted;
    if (!busyVid.muted) busyVid.currentTime = 0;
    void busyVid.play().catch(() => undefined);
  });
  function closeBusy(): void {
    busy.hidden = true;
    busyVid.pause();
    busyVid.hidden = true;
    busyLoad.hidden = false;
    busyWord.hidden = false;
    if (busyVid.src) {
      URL.revokeObjectURL(busyVid.src);
      busyVid.removeAttribute('src');
      busyVid.load();
    }
  }
  $<HTMLButtonElement>('m-busy-done').addEventListener('click', closeBusy);

  /** Where the music you hear is, in the open take's time. While the song plays: -1 when it's in another part. */
  function heardAt(): number {
    if (!player.playing || snapping) return -1;
    const t = player.heardPosition;
    if (!songPlaying || !songPlan) return t;
    const q = songPartAt(t);
    return q && q.id === current?.id ? t - q.start + q.from : -1;
  }
  function songPartAt(t: number): SongPart | undefined {
    let q = songPlan?.parts[0];
    for (const x of songPlan?.parts ?? []) if (t >= x.start) q = x;
    return q;
  }
  /** Bumped on every stop: a song start still waiting on its render then knows to let go. */
  let songGen = 0;
  function stopPlayback(): void {
    songGen++;
    player.stop();
    if (songPlaying) {
      songPlaying = false;
      if (!songSheet.hidden) drawSong();
    }
    player.seek(cue);
    playBtn.innerHTML = ICON.play;
    playBtn.setAttribute('aria-label', 'Play');
    draw();
  }
  player.onEnded = () => {
    if (songPlaying) {
      songPlaying = false;
      if (!songSheet.hidden) drawSong();
    }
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
    const p = heardAt();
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
  playBtn.addEventListener('click', () => {
    if (player.playing) stopPlayback();
    else if (songParts.length > 1) void playSong();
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

  // ---------- song parts ----------
  // A song is takes in order (verse, chorus, bridge…). The third round button shows how many there
  // are and opens them: drag to reorder, tap a label to change it, swipe one away, record the next
  // part (on the song's tempo, key and band), and hear or save the whole song.
  const songSheet = $<HTMLDivElement>('m-song');
  const songBody = $<HTMLDivElement>('m-song-body');

  /** Read the open take's song from storage: its parts, in order. */
  async function loadSong(): Promise<void> {
    const rec = current;
    if (!rec) return void (songParts = []);
    const all = await listRecordings().catch(() => [] as RecordingMeta[]);
    if (current !== rec) return;
    songParts = partsOf(all, songOf(rec));
    if (view === 'result') render();
    void preloadSong();
  }

  /** Save the song bookkeeping (which song, label, order) without it becoming an undo step. */
  function quietSave(rec: StoredRecording): Promise<void> {
    return storeRecording(rec, false).catch(() => undefined);
  }

  /** Fields a new part takes from the song, so it sounds like the same band. */
  const INHERIT = ['vibe', 'genre', 'drums', 'keys', 'drumFeel', 'keysFeel', 'spice', 'chroma', 'rain', 'dust', 'voiceFx', 'tune', 'chill', 'wand', 'swing'] as const;

  async function recordPart(at: 'start' | 'end' = 'end'): Promise<void> {
    const rec = current;
    const s = settings();
    if (!rec || !s) return;
    await ensureSong(rec);
    await loadSong();
    const label = at === 'start' ? 'Intro' : newPartLabel(songParts.length);
    const inherit: Partial<StoredRecording> = {};
    for (const k of INHERIT) if (rec[k] !== undefined) (inherit as Record<string, unknown>)[k] = rec[k];
    pendingPart = {
      song: songOf(rec),
      name: rec.name,
      label,
      order: orderAt(at),
      bpm: s.bpm,
      tapBpm: rec.tapBpm,
      key: s.key ? { tonic: s.key.tonic, mode: s.key.mode } : null,
      inherit,
    };
    closeSheet(songSheet);
    stopPlayback();
    setView('idle');
    tappedBpm = null;
    resetTap();
    hint.textContent = label;
    title.textContent = `‹ ${rec.name}`;
    title.classList.add('back');
  }

  /**
   * The band is the song's: a change to its sound, tempo or key in one part is made in every part,
   * so the parts stay one track. What each part sings, and its own chords, stay its own.
   */
  function shareBand(): void {
    const rec = current;
    const s = settings();
    if (!rec || !s || songParts.length < 2) return;
    let changed = false;
    for (const m of songParts) {
      if (m.id === rec.id) continue;
      const patch: Partial<RecordingMeta> = {};
      for (const k of INHERIT) if (JSON.stringify(m[k]) !== JSON.stringify(rec[k])) (patch as Record<string, unknown>)[k] = rec[k];
      if (m.tapBpm !== rec.tapBpm) patch.tapBpm = rec.tapBpm;
      // Tempo and key: only when they really differ (each part keeps its own beat grid, refitted).
      const r = partCache.get(m.id);
      const a = r ? effectiveAnalysis(r) : null;
      if (r && a) {
        const rs = effectiveSettings(a, r.overrides);
        const o = { ...r.overrides };
        let moved = false;
        if (Math.abs(rs.bpm - s.bpm) > 0.5) {
          o.bpm = s.bpm;
          const fb = fitGridAtBpm(onsetsFromNotes(a.notes), s.bpm);
          if (fb !== null) {
            o.firstBeatMs = Math.round(fb * 1000);
            o.firstBeatAuto = true;
          }
          moved = true;
        }
        if (s.key && (rs.key?.tonic !== s.key.tonic || rs.key?.mode !== s.key.mode)) {
          o.keyTonic = s.key.tonic;
          o.keyMode = s.key.mode;
          moved = true;
        }
        if (moved) patch.overrides = o;
      }
      if (!Object.keys(patch).length) continue;
      Object.assign(m, patch);
      void patchPart(m.id, patch).catch(() => undefined);
      changed = true;
    }
    if (changed) {
      songMix = null;
      queueSnaps();
    }
  }

  /** The parts in this order, from now on. */
  function applyOrder(ids: string[]): void {
    const byId = new Map(songParts.map((p) => [p.id, p]));
    songParts = ids.map((id) => byId.get(id)).filter((p): p is RecordingMeta => !!p);
    songParts.forEach((p, i) => {
      if (p.order === i) return;
      p.order = i;
      if (current && p.id === current.id) {
        current.order = i;
        void quietSave(current);
      } else void patchPart(p.id, { order: i }).catch(() => undefined);
    });
    songMix = null;
    if (current) pos = slotOf(current.id);
    syncDeck();
  }

  function drawSong(): void {
    const rec = current;
    if (!rec) return;
    // The overview: the whole song as a strip of colours (each part as long as it lasts), then the
    // parts with a picture of each. Drag to reorder, tap a label to change it, swipe one away.
    snapCurrent();
    const parts = stripParts();
    // Pictures not drawn yet (opened right away): drawn now, so no row is blank.
    for (const p of parts) {
      const r = partCache.get(p.id);
      if (p.id !== rec.id && !snaps.has(p.id) && r?.analysis) snapPart(r);
    }
    const lenOf = (p: RecordingMeta): number => p.durationSec;
    const s = settings();
    const total = parts.reduce((t, p) => t + lenOf(p), 0);
    const facts = s ? `${s.key?.name ?? ''} · ${Math.round(s.bpm)} · ${fmt(total)}` : '';
    const seg = (p: RecordingMeta, i: number): string =>
      `<button class="m-map-seg${p.id === rec.id ? ' cur' : ''}" data-i="${i}" data-id="${p.id}" style="flex:${Math.max(0.6, lenOf(p)).toFixed(2)};filter:hue-rotate(${turnOf(labelOf(p))}deg)" aria-label="Go to the ${labelOf(p) ?? 'Verse'}"></button>`;
    songBody.innerHTML = `
      <div class="m-sheet-title"><b></b><span>${facts}</span></div>
      <div class="m-map">${parts.map(seg).join('')}<i class="m-map-head"></i></div>
      <div class="m-part-list"></div>
      ${parts.length > 1 ? `<div class="m-part-acts"><button class="m-part-act" data-play>${songPlaying ? ICON.stop : ICON.play}<span>Song</span></button><button class="m-part-act" data-mp3>${ICON.share}<span>MP3</span></button></div>` : ''}`;
    songBody.querySelector('.m-sheet-title b')!.textContent = rec.name;
    const list = songBody.querySelector<HTMLDivElement>('.m-part-list')!;
    songBody.querySelectorAll<HTMLElement>('.m-map-seg').forEach((b) =>
      b.addEventListener('click', () => {
        closeSheet(songSheet);
        glideTo(Number(b.dataset.i) + 1);
      }),
    );
    for (const p of parts) {
      const row = document.createElement('div');
      row.className = 'm-sect' + (p.id === rec.id ? ' cur' : '');
      row.dataset.id = p.id;
      const grip = document.createElement('button');
      grip.className = 'm-part-grip';
      grip.innerHTML = ICON.grip;
      grip.setAttribute('aria-label', 'Drag to move');
      const label = document.createElement('button');
      label.className = 'm-part-label';
      label.textContent = labelOf(p) ?? 'Verse';
      label.style.filter = `hue-rotate(${turnOf(labelOf(p))}deg)`;
      label.setAttribute('aria-label', `Part: ${label.textContent}. Tap to change`);
      const main = document.createElement('button');
      main.className = 'm-part-main';
      // A picture of the part, in its colours.
      const thumb = document.createElement('canvas');
      thumb.className = 'm-sect-thumb';
      thumb.style.filter = label.style.filter;
      const pic = snaps.get(p.id);
      if (pic) {
        thumb.width = pic.width;
        thumb.height = pic.height;
        thumb.getContext('2d')?.drawImage(pic, 0, 0);
      }
      const time = document.createElement('span');
      time.textContent = fmt(lenOf(p));
      main.append(thumb, time);
      main.setAttribute('aria-label', `Go to the ${label.textContent}`);
      // Its own mix, like a channel on a desk: the voice against the band.
      const mix = document.createElement('label');
      mix.className = 'm-sect-mix';
      mix.innerHTML = '<span>voice</span><input type="range" min="0" max="100" step="1" aria-label="Voice against band"><span>band</span>';
      const fader = mix.querySelector('input')!;
      fader.value = String(balanceOf(p.id === rec.id ? rec.balance : p.balance));
      for (const t of ['touchstart', 'touchmove', 'touchend'] as const) mix.addEventListener(t, (e) => e.stopPropagation(), { passive: true });
      mix.addEventListener('pointerdown', (e) => e.stopPropagation());
      fader.addEventListener('input', () => hearBalance(p.id, Number(fader.value)));
      fader.addEventListener('change', () => {
        const v = settleBalance(Number(fader.value));
        fader.value = String(v);
        hearBalance(p.id, v);
        p.balance = v;
        songMix = null;
        if (p.id === rec.id) {
          rec.balance = v;
          save();
          balanceEl.value = String(v);
        } else {
          const kept = partCache.get(p.id);
          if (kept) kept.balance = v;
          void patchMeta(p.id, { balance: v }).catch(() => undefined);
        }
      });
      row.append(grip, label, main, mix);
      list.appendChild(row);

      label.addEventListener('click', () => {
        const l = nextLabel(labelOf(p) ?? 'Verse');
        p.part = l;
        if (p.id === rec.id) {
          rec.part = l;
          void quietSave(rec);
          render();
        } else {
          void patchPart(p.id, { part: l }).catch(() => undefined);
          syncDeck();
        }
        drawSong(); // its colour changes with it
      });
      main.addEventListener('click', () => {
        if (dx < -8) return;
        closeSheet(songSheet);
        glideTo(slotOf(p.id));
      });

      // Drag the grip up or down to move the part. (Its touches are kept from the sheet's swipe-to-close.)
      for (const t of ['touchstart', 'touchmove', 'touchend'] as const) grip.addEventListener(t, (e) => e.stopPropagation(), { passive: true });
      grip.addEventListener('pointerdown', (e) => {
        if (parts.length < 2) return;
        e.preventDefault();
        try {
          grip.setPointerCapture(e.pointerId);
        } catch {
          // The pointer is already gone: the drag still follows its moves while over the grip.
        }
        row.classList.add('lifted');
        const before = [...list.children].map((r) => (r as HTMLElement).dataset.id ?? '');
        const move = (ev: PointerEvent): void => {
          const others = [...list.children].filter((r) => r !== row) as HTMLElement[];
          const next = others.find((r) => {
            const b = r.getBoundingClientRect();
            return ev.clientY < b.top + b.height / 2;
          });
          if (next) {
            if (row.nextSibling !== next) list.insertBefore(row, next);
          } else if (list.lastChild !== row) list.appendChild(row);
        };
        const up = (): void => {
          grip.removeEventListener('pointermove', move);
          grip.removeEventListener('pointerup', up);
          grip.removeEventListener('pointercancel', up);
          row.classList.remove('lifted');
          const ids = [...list.children].map((r) => (r as HTMLElement).dataset.id ?? '');
          if (ids.join() !== before.join()) applyOrder(ids);
        };
        grip.addEventListener('pointermove', move);
        grip.addEventListener('pointerup', up);
        grip.addEventListener('pointercancel', up);
      });

      // Swipe a part left to delete it (a song keeps at least one).
      let sx: { x: number; y: number; id: number } | null = null;
      let dx = 0;
      main.addEventListener('pointerdown', (e) => {
        sx = parts.length > 1 ? { x: e.clientX, y: e.clientY, id: e.pointerId } : null;
        dx = 0;
      });
      main.addEventListener('pointermove', (e) => {
        if (!sx || e.pointerId !== sx.id) return;
        const x = e.clientX - sx.x;
        if (dx === 0 && Math.abs(e.clientY - sx.y) > Math.abs(x)) return void (sx = null);
        dx = Math.min(0, x);
        if (dx < -8) {
          main.setPointerCapture(e.pointerId);
          row.classList.add('dragging');
          row.style.transform = `translateX(${dx}px)`;
        }
      });
      const letGo = (): void => {
        if (!sx) return;
        sx = null;
        row.classList.remove('dragging');
        if (dx < -Math.min(110, row.offsetWidth * 0.3)) {
          songMix = null;
          void removeTake(row, [p.id], p.part ?? 'part', () => {
            if (!songSheet.hidden) void loadSong().then(drawSong);
          });
        } else row.style.transform = '';
        setTimeout(() => (dx = 0), 0);
      };
      main.addEventListener('pointerup', letGo);
      main.addEventListener('pointercancel', letGo);
    }
    songBody.querySelector('[data-play]')?.addEventListener('click', () => void playSong(true));
    songBody.querySelector('[data-mp3]')?.addEventListener('click', () => {
      if (exporting || mixing) return;
      if (!unlocked()) return void paywall('MP3 is in the full version');
      stopPlayback();
      closeSheet(songSheet);
      exportAudio(fileName(rec.name), async (progress) => {
        const mix = await mixSong(progress);
        if (!mix) throw new Error('no parts to put together');
        return mix.buf;
      });
    });
    if (songPlaying) lightPart();
  }

  async function openSong(): Promise<void> {
    if (!current) return;
    if (stripParts().length < 2) return glideTo(lastSlot());
    await loadSong();
    drawSong();
    songSheet.hidden = false;
  }
  $<HTMLButtonElement>('m-parts').addEventListener('click', () => void openSong());
  songSheet.addEventListener('click', (e) => {
    if (e.target === songSheet) closeSheet(songSheet);
  });

  /**
   * The whole song: every part rendered on its own whole bars, then laid end to end. Each part's
   * render is kept until that part changes, and the song's parts are rendered ahead in the
   * background while nothing plays, so Play normally starts at once. The page works out one take
   * at a time (its notes, chords, band), so it borrows itself for each part in turn.
   */
  /** Each part rendered as two stems, its voice and its band, so their balance is set as they play. */
  const partRenders = new Map<string, { key: string; voice: AudioBuffer; band: AudioBuffer; len: number; from: number }>();
  /** One render at a time (they share the CPU); live playback never waits for one. */
  let renderLock: Promise<unknown> = Promise.resolve();
  let warming = false;
  const renderKeyOf = (r: StoredRecording): string => `${snapOf({ ...r, balance: undefined }).data}|${r.part}|${songParts.findIndex((p) => p.id === r.id)}/${songParts.length}|${on(toggles.voice)}|${on(toggles.melody)}|${r.analysis?.quality ?? ''}`;

  /** Render one part (if it changed since last time). */
  function renderPart(r: StoredRecording, progress?: (f: number) => void): Promise<void> {
    const job = renderLock.then(async () => {
      const key = renderKeyOf(r);
      if (partRenders.get(r.id)?.key === key || !r.analysis) return;
      const home = current;
      if (!home) return;
      let p: ReturnType<typeof playOptions> = null;
      let lp: [number, number] | null = null;
      const keepCue = cue;
      borrowing = true;
      try {
        current = r;
        render();
        lp = loopSpan();
        p = lp ? playOptions(lp[0], lp) : null;
      } finally {
        current = home;
        cue = keepCue;
        borrowing = false;
        render();
      }
      if (!p || !lp) return;
      // The band (and the melody synth, the rain) on one stem; the voice (and what is sung over it,
      // its room and echo) on the other, without a second crackle.
      const o = p.o;
      // Both at once: each file renders on its own thread.
      const [band, voice] = await Promise.all([
        player.render(p.samples, p.sampleRate, { ...o, voice: false, layers: [], voiceLevel: 1, bandLevel: 1 }, 1, progress),
        player.render(p.samples, p.sampleRate, { ...o, drums: [], chords: [], comp: [], bass: [], notes: [], rain: false, crackle: false, voiceLevel: 1, bandLevel: 1 }, 1),
      ]);
      partRenders.set(r.id, { key, voice, band, len: lp[1] - lp[0], from: lp[0] });
    });
    renderLock = job.catch(() => undefined);
    return job;
  }

  /** While nothing plays: render the song's parts ahead, a moment after the last change. */
  let warmTimer: ReturnType<typeof setTimeout> | null = null;
  function warmSong(delay = 1200): void {
    if (warmTimer) clearTimeout(warmTimer);
    warmTimer = setTimeout(() => {
      warmTimer = null;
      void (async () => {
        if (warming || stripParts().length < 2) return;
        warming = true;
        try {
          // The part on screen first (Play starts from it), then outwards from it.
          const here = stripParts().findIndex((m) => m.id === current?.id);
          const order = stripParts().map((m, i) => ({ m, d: Math.abs(i - here) + (i < here ? 0.5 : 0) })).sort((x, y) => x.d - y.d);
          for (const { m } of order) {
            // Playing, or busy with a finger: try again a bit later.
            if (player.playing || mixing || sw || drag || view !== 'result') return warmSong(1500);
            const r = m.id === current?.id ? current : await getTake(m.id);
            if (r) await renderPart(r);
          }
        } finally {
          warming = false;
        }
      })();
    }, delay);
  }

  async function mixSong(progress: (f: number) => void, fromId?: string): Promise<NonNullable<typeof songMix> | null> {
    const home = current;
    if (!home || songParts.length < 2) return null;
    let metas = songParts;
    const at = fromId ? metas.findIndex((m) => m.id === fromId) : 0;
    if (at > 0) metas = metas.slice(at);
    const recs = (await Promise.all(metas.map((m) => (m.id === home.id ? home : getTake(m.id))))).filter((r): r is StoredRecording => !!r?.analysis);
    const todo = recs.filter((r) => partRenders.get(r.id)?.key !== renderKeyOf(r));
    for (const [i, r] of todo.entries()) await renderPart(r, (f) => progress((i + f) / todo.length));
    await renderLock; // a part the background was busy with
    const out = recs.map((r) => ({ id: r.id, balance: r.balance, ...partRenders.get(r.id)! })).filter((x) => x.voice && x.band);
    if (!out.length) return null;
    const key = out.map((x) => `${x.id}:${x.key}:${balanceOf(x.balance)}`).join('|');
    if (songMix?.key === key) return songMix;
    const sr = out[0].band.sampleRate;
    const joined = joinParts(
      out.map(({ voice, band, len, balance }) => ({
        channels: Array.from({ length: band.numberOfChannels }, (_, c) => {
          const l = levels(balance);
          const v = voice.getChannelData(Math.min(c, voice.numberOfChannels - 1));
          const b = band.getChannelData(c);
          const m = new Float32Array(Math.max(v.length, b.length));
          for (let i = 0; i < m.length; i++) m[i] = (v[i] ?? 0) * l.voice + (b[i] ?? 0) * l.band;
          return m;
        }),
        lead: Math.round(0.05 * sr), // the render's bit of air before the first bar
        len: Math.round(len * sr),
      })),
      Math.round(0.8 * sr),
    );
    const buf = new AudioBuffer({ numberOfChannels: joined.channels.length, length: joined.channels[0].length, sampleRate: sr });
    joined.channels.forEach((d, c) => buf.copyToChannel(d as Float32Array<ArrayBuffer>, c));
    const starts = joined.starts.map((x) => x / sr);
    songMix = { key, buf, starts, parts: out.map((x, i) => ({ id: x.id, start: starts[i], from: x.from, len: x.len })) };
    return songMix;
  }

  /**
   * Play the song, left to right, from the part on screen (fromStart: from its first part). It
   * starts as soon as its first part is rendered (usually it already is); the others are rendered in
   * turn while it plays and each is queued to come in on its bars.
   */
  async function playSong(fromStart = false): Promise<void> {
    if (mixing) return;
    if (songPlaying) return stopPlayback();
    stopPlayback();
    const home = current;
    if (!home || songParts.length < 2) return;
    const btn = songBody.querySelector<HTMLElement>('[data-play]');
    mixing = true;
    btn?.classList.add('busy');
    // Only when there's real waiting: a ring round Play fills as the first part is put together.
    const ringAt = setTimeout(() => playBtn.classList.add('mixing'), 150);
    const show = (f: number): void => {
      btn?.style.setProperty('--p', f.toFixed(3));
      playBtn.style.setProperty('--p', f.toFixed(3));
    };
    let recs: StoredRecording[] = [];
    let plan: { parts: SongPart[] } | null = null;
    let t = 0;
    const gen = songGen;
    let live = false;
    const add = (r: StoredRecording): boolean => {
      const x = partRenders.get(r.id);
      if (!plan || songPlan !== plan || !x) return false;
      const start = player.chainPart(x, 0.05, t, 0.8, levels(r.balance));
      if (start === null) return false;
      plan.parts.push({ id: r.id, start, from: x.from, len: x.len });
      t = start + x.len;
      return true;
    };
    try {
      const at = fromStart ? 0 : Math.max(0, songParts.findIndex((m) => m.id === home.id));
      const metas = songParts.slice(at);
      recs = (await Promise.all(metas.map((m) => (m.id === home.id ? home : getTake(m.id))))).filter((r): r is StoredRecording => !!r?.analysis);
      if (!recs.length) return;
      const lp = loopSpan();
      const p = lp ? playOptions(Math.max(0, lp[0] - 0.05), null) : null;
      if (recs[0] === home && partRenders.get(home.id)?.key !== renderKeyOf(home) && p) {
        // Not rendered yet: the part starts at once, live, as a take does; it goes over to its
        // render (and the song carries on after it) as soon as that is ready.
        await player.play(p.samples, p.sampleRate, p.o);
        live = true;
        playBtn.innerHTML = ICON.stop;
        playBtn.setAttribute('aria-label', 'Stop');
        follow();
      } else {
        await renderPart(recs[0], show);
        if (current !== home) return;
        await player.startChain();
        plan = { parts: [] };
        songPlan = plan;
        if (!add(recs[0])) return;
        songPlaying = true;
        playBtn.innerHTML = ICON.stop;
        playBtn.setAttribute('aria-label', 'Stop');
        if (!songSheet.hidden) drawSong();
        follow();
        requestAnimationFrame(songScroll);
      }
    } catch (e) {
      flashHint(`couldn't play the song: ${e instanceof Error ? e.message : String(e)}`);
      return;
    } finally {
      clearTimeout(ringAt);
      mixing = false;
      playBtn.classList.remove('mixing');
      playBtn.style.removeProperty('--p');
      btn?.classList.remove('busy');
      btn?.style.removeProperty('--p');
    }
    if (live) {
      // The render the live start is waiting for (again, if something changed while it rendered).
      for (;;) {
        await renderPart(home).catch(() => undefined);
        if (gen !== songGen || !player.playing || songPlaying || current !== home) return;
        if (partRenders.get(home.id)?.key === renderKeyOf(home)) break;
      }
      const x = partRenders.get(home.id);
      if (!x) return;
      plan = { parts: [] };
      songPlan = plan;
      const start = player.handoff(x, 0.05, x.from, levels(home.balance));
      if (start === null) return void (songPlan = null);
      plan.parts.push({ id: home.id, start, from: x.from, len: x.len });
      t = start + x.len;
      songPlaying = true;
      if (!songSheet.hidden) drawSong();
      requestAnimationFrame(songScroll);
    }
    // The rest, one after another while the song plays.
    for (const r of recs.slice(1)) {
      if (songPlan !== plan || !songPlaying) return;
      await renderPart(r).catch(() => undefined);
      if (!add(r)) return;
    }
  }

  /** While the song plays: the part you hear is lit. */
  let lighting = false;
  let litId = '';
  /** Light the part you hear; false when the song isn't playing (or the sheet is shut). */
  function paintLit(force: boolean): boolean {
    if (!songPlaying || !songPlan || songSheet.hidden) {
      litId = '';
      songBody.querySelectorAll('.m-sect.now, .m-map-seg.now').forEach((r) => r.classList.remove('now'));
      songBody.querySelector('.m-map-head')?.classList.remove('on');
      return false;
    }
    const q = songPartAt(player.heardPosition);
    const id = q?.id ?? '';
    const head = songBody.querySelector<HTMLElement>('.m-map-head');
    const seg = songBody.querySelector<HTMLElement>(`.m-map-seg[data-id="${id}"]`);
    if (head && seg && q) {
      const f = Math.max(0, Math.min(1, (player.heardPosition - q.start) / Math.max(0.1, q.len)));
      head.style.transform = `translateX(${(seg.offsetLeft + f * seg.offsetWidth).toFixed(1)}px)`;
      head.classList.add('on');
    }
    if (id === litId && !force) return true;
    litId = id;
    songBody.querySelectorAll<HTMLElement>('.m-sect, .m-map-seg').forEach((r) => r.classList.toggle('now', r.dataset.id === id));
    return true;
  }
  function lightPart(): void {
    if (!paintLit(true) || lighting) return;
    lighting = true;
    const frame = (): void => {
      if (paintLit(false)) requestAnimationFrame(frame);
      else lighting = false;
    };
    requestAnimationFrame(frame);
  }

  // ---------- parts side by side ----------
  // One strip, left to right: (+), the parts, (+). Scroll it freely with a finger (a flick carries
  // on a little); the part in the middle is the one you work on, and its buttons float over the
  // strip. Each kind of part has its own colours, and the screen blends between them as you go.
  // While the song plays, the strip scrolls along with it.
  const melodyWrap = canvas.parentElement as HTMLElement;
  const deck = $<HTMLDivElement>('m-deck');
  const deckTrack = $<HTMLDivElement>('m-deck-track');
  const deckUi = $<HTMLDivElement>('m-deck-ui');
  const pagerEl = $<HTMLDivElement>('m-pager');
  /** Set while the page borrows itself to work out another part (a picture, the song mix). */
  let borrowing = false;

  /** A part that just came into the song settles in, so you see where it went. */
  function land(): void {
    melodyWrap.classList.remove('land');
    void melodyWrap.offsetWidth;
    melodyWrap.classList.add('land');
  }

  /** A take: kept, or loaded (and then kept). */
  async function getTake(id: string): Promise<StoredRecording | null> {
    const hit = partCache.get(id);
    if (hit) return hit;
    const r = await loadRecording(id);
    if (r) partCache.set(id, r);
    return r;
  }

  /** Change a few fields of a take that isn't open, in storage and in the copy kept here. */
  function patchPart(id: string, patch: Partial<RecordingMeta>): Promise<void> {
    const kept = partCache.get(id);
    if (kept && kept !== current) Object.assign(kept, patch);
    snaps.delete(id);
    return patchMeta(id, patch);
  }

  /** Load every part of the song ahead, then draw their pictures. */
  async function preloadSong(): Promise<void> {
    for (const p of songParts) await getTake(p.id);
    queueSnaps();
    warmSong(300);
  }

  /** A copy of what the melody shows now. */
  function copyCanvas(): HTMLCanvasElement {
    const c = document.createElement('canvas');
    c.width = canvas.width;
    c.height = canvas.height;
    c.getContext('2d')?.drawImage(canvas, 0, 0);
    return c;
  }
  /** Keep a picture of the part on screen (before leaving it), without the playhead. */
  function snapCurrent(): void {
    if (!current?.analysis || view !== 'result' || !canvas.width) return;
    snapping = true;
    try {
      draw();
      snaps.set(current.id, copyCanvas());
    } finally {
      snapping = false;
    }
    draw();
    paintCard(current.id);
  }
  /** Draw another part into the melody for a moment and keep the picture. */
  function snapPart(rec: StoredRecording): void {
    const home = current;
    if (!home || !rec.analysis || view !== 'result' || !canvas.width) return;
    const keepCue = cue;
    borrowing = true;
    snapping = true;
    try {
      current = rec;
      render();
      snaps.set(rec.id, copyCanvas());
    } finally {
      current = home;
      cue = keepCue;
      snapping = false;
      borrowing = false;
      render();
    }
    paintCard(rec.id);
  }
  /** Pictures of the parts not drawn yet, one at a time while the finger is off the screen: nearest first. */
  let snapTimer: ReturnType<typeof setTimeout> | null = null;
  function queueSnaps(): void {
    if (snapTimer) return;
    snapTimer = setTimeout(() => {
      snapTimer = null;
      if (view !== 'result' || !current) return;
      if (sw || drag || mixing || glide !== null) return queueSnaps();
      const parts = stripParts();
      const near = [...parts].sort((a, b) => Math.abs(slotOf(a.id) - pos) - Math.abs(slotOf(b.id) - pos));
      const todo = near.find((p) => p.id !== current?.id && !snaps.has(p.id) && partCache.get(p.id)?.analysis);
      if (!todo) return;
      snapPart(partCache.get(todo.id)!);
      queueSnaps();
    }, 90);
  }

  /** Each kind of part wears the vibe's colours turned round the colour wheel (every chorus alike). */
  const PART_TURN: Record<string, number> = { Intro: 290, Verse: 0, Chorus: 140, Bridge: 220, Outro: 60 };
  const turnOf = (label: string | undefined): number => PART_TURN[label ?? 'Verse'] ?? 0;
  const labelOf = (p: { id: string; part?: string }): string | undefined => (p.id === current?.id ? current.part : p.part);

  /** The parts in the strip: the song's, or the take on its own (also while a new part isn't listed yet). */
  function stripParts(): RecordingMeta[] {
    if (!current || songParts.some((p) => p.id === current?.id)) return songParts;
    const me = { id: current.id, part: current.part, order: current.order, song: current.song, createdAt: current.createdAt, durationSec: current.samples.length / current.sampleRate } as RecordingMeta;
    return current.song ? partsOf([...songParts, me], songOf(current)) : [me];
  }
  /** Slot 0 is the (+) before the first part, then the parts, then the (+) after them. */
  const slotOf = (id: string): number => stripParts().findIndex((p) => p.id === id) + 1;
  const lastSlot = (): number => stripParts().length + 1;
  const stepPx = (): number => deckTrack.clientWidth + 10;

  /** Where the strip is, in slots (fractions = between two). */
  let pos = 1;
  /** The take the strip was last laid out around (another one means: go to it). */
  let deckCurrent = '';
  let deckKey = '';
  const cards = new Map<string, HTMLElement>();

  function plusCard(at: 'start' | 'end'): HTMLElement {
    const el = document.createElement('div');
    el.className = `m-card m-card-plus ${at}`;
    const label = (at === 'start' ? 'Intro' : newPartLabel(stripParts().length)).toLowerCase();
    el.innerHTML = `<button class="m-plus-go" data-new>${ICON.mic}<span>Sing ${/^[aeiou]/.test(label) ? 'an' : 'a'} ${label}</span></button><button class="m-plus-go" data-add>${ICON.parts}<span>Copy a part</span></button>`;
    el.querySelector('[data-new]')?.addEventListener('click', () => void recordPart(at));
    el.querySelector('[data-add]')?.addEventListener('click', () => void openAddPart(at));
    return el;
  }
  function paintCard(id: string): void {
    const c = cards.get(id)?.querySelector('canvas');
    if (!c) return;
    const pic = snaps.get(id);
    if (!pic) {
      c.width = 1;
      c.height = 1;
      return;
    }
    c.width = pic.width;
    c.height = pic.height;
    c.getContext('2d')?.drawImage(pic, 0, 0);
  }

  /** Build the strip's cards (when the parts change) and put everything in place. */
  function syncDeck(): void {
    if (borrowing || !current) return;
    const parts = stripParts();
    const key = parts.map((p) => `${p.id}:${labelOf(p) ?? ''}`).join('|');
    if (key !== deckKey) {
      deckKey = key;
      deckTrack.querySelectorAll('.m-card').forEach((el) => el.remove());
      cards.clear();
      deckTrack.append(plusCard('start'));
      for (const p of parts) {
        const el = document.createElement('div');
        el.className = 'm-card';
        el.dataset.id = p.id;
        el.append(document.createElement('canvas'));
        // Tap a part off to the side: the strip glides to it.
        el.addEventListener('click', () => glideTo(slotOf(p.id)));
        cards.set(p.id, el);
        deckTrack.append(el);
        paintCard(p.id);
      }
      deckTrack.append(plusCard('end'));
    }
    layoutDeck();
    if (current.id !== deckCurrent) {
      // Opened from elsewhere (the list, a new recording): the strip goes to it.
      deckCurrent = current.id;
      if (!songPlaying) pos = slotOf(current.id);
    }
    paintPos();
    drawPager();
  }
  function layoutDeck(): void {
    if (!current) return;
    const step = stepPx();
    const parts = stripParts();
    deckTrack.querySelectorAll<HTMLElement>('.m-card').forEach((el) => {
      const k = el.classList.contains('start') ? 0 : el.classList.contains('end') ? parts.length + 1 : slotOf(el.dataset.id ?? '');
      el.style.left = `${k * step}px`;
      // A (+) wears the colours of the part next to it, like the buttons around it there.
      const p = parts[Math.max(0, Math.min(parts.length - 1, k - 1))];
      el.style.filter = p ? `hue-rotate(${turnOf(labelOf(p))}deg)` : '';
      el.classList.toggle('live', el.dataset.id === current?.id);
    });
    melodyWrap.style.left = `${slotOf(current.id) * step}px`;
    melodyWrap.style.filter = `hue-rotate(${turnOf(current.part)}deg)`;
  }
  new ResizeObserver(() => {
    layoutDeck();
    paintPos();
  }).observe(deckTrack);

  /** Move the strip; the colours blend, the buttons fade over the (+) ends. */
  function paintPos(): void {
    const parts = stripParts();
    const n = parts.length;
    deckTrack.style.transform = `translateX(${(-pos * stepPx()).toFixed(1)}px)`;
    const rotAt = (k: number): number => {
      const p = parts[Math.max(0, Math.min(n - 1, k - 1))];
      return p ? turnOf(labelOf(p)) : 0;
    };
    const lo = Math.floor(pos);
    const f = pos - lo;
    const a = rotAt(lo);
    const d = ((rotAt(lo + 1) - a + 540) % 360) - 180; // the short way round the wheel
    turnTo(a + d * f);
    const out = Math.max(0, 1 - pos, pos - n); // how far into a (+)
    const between = songPlaying ? 0 : Math.abs(pos - Math.round(pos)); // 0.5 = right between two parts
    const o = Math.max(0, Math.min(1 - out * 2.2, 1 - between * 0.9));
    deckUi.style.opacity = o.toFixed(2);
    deckUi.classList.toggle('away', o < 0.3);
  }
  /**
   * Move the strip. While it moves everything in it is a picture (cheap); the part in the middle
   * becomes the one you work on when the strip comes to rest (see settle). Not while the song plays:
   * then it's the one you hear.
   */
  function setPos(p: number): void {
    pos = p;
    paintPos();
    drawPager();
  }
  /** The strip came to rest: the part in the middle is the one you work on. */
  function settle(): void {
    if (songPlaying || !current || sw || glide !== null) return;
    const parts = stripParts();
    const part = parts[partAt(pos, parts.length)];
    if (part && part.id !== current.id) switchTo(part.id);
  }
  /** Make a part the one worked on: right away when it's loaded (it normally is). */
  function switchTo(id: string): void {
    const rec = partCache.get(id);
    if (!rec?.analysis || !current) {
      deckCurrent = id; // no jump when it arrives
      void open(id, false, songPlaying);
      return;
    }
    if (player.playing && !songPlaying) stopPlayback();
    snapCurrent();
    current = rec;
    deckCurrent = id;
    cue = 0;
    pendingPart = null;
    render();
    resetUndo();
    queueSnaps();
  }

  // Gliding (to a part, or carrying on after a flick).
  let glide: number | null = null;
  function stopGlide(): void {
    if (glide !== null) cancelAnimationFrame(glide);
    glide = null;
  }
  function glideTo(target: number, ms = 340): void {
    stopGlide();
    const from = pos;
    const t0 = performance.now();
    const f = (now: number): void => {
      const k = Math.min(1, (now - t0) / ms);
      setPos(from + (target - from) * (1 - Math.pow(1 - k, 3)));
      glide = k < 1 ? requestAnimationFrame(f) : null;
      if (k >= 1) settle();
    };
    glide = requestAnimationFrame(f);
  }
  /** Let go: a hair off a part it settles onto it, partway onto a (+) it goes onto it or back; between two parts it stays. */
  function comeToRest(ms: number): void {
    const to = restAt(pos, stripParts().length);
    if (Math.abs(to - pos) > 1e-3) glideTo(to, ms);
    else settle();
  }
  function fling(v: number): void {
    stopGlide();
    let last = performance.now();
    const f = (now: number): void => {
      const dt = Math.min(40, now - last);
      last = now;
      const p = pos + v * dt;
      v *= Math.pow(0.93, dt / 16);
      const max = lastSlot();
      if (p < 0 || p > max) return void glideTo(Math.max(0, Math.min(max, p)), 240);
      setPos(p);
      if (Math.abs(v) > 0.0002) glide = requestAnimationFrame(f);
      else {
        glide = null;
        comeToRest(160);
      }
    };
    glide = requestAnimationFrame(f);
  }

  let pagerKey = '';
  function drawPager(): void {
    if (borrowing) return;
    const parts = stripParts();
    const mid = songPlaying ? parts.findIndex((p) => p.id === current?.id) : partAt(pos, parts.length);
    const key = `${mid}|${parts.map((p) => labelOf(p) ?? '').join()}`;
    if (key === pagerKey) return;
    pagerKey = key;
    pagerEl.innerHTML =
      parts.length > 1
        ? parts
            .map((p, i) => {
              const here = i === mid;
              const label = labelOf(p) ?? 'Verse';
              return `<button class="m-dot${here ? ' cur' : ''}" data-i="${i}" aria-label="${label}">${here ? label : ''}</button>`;
            })
            .join('')
        : '';
  }
  pagerEl.addEventListener('click', (e) => {
    const b = (e.target as HTMLElement).closest<HTMLElement>('.m-dot');
    if (b) glideTo(Number(b.dataset.i) + 1);
  });

  // A sideways drag anywhere on the strip scrolls it with the finger. Notes move up and down, so
  // it's a sideways move that didn't move a note.
  let sw: { x: number; y: number; id: number; on: boolean; p0: number; hist: { t: number; x: number }[] } | null = null;
  let swiped = false;
  /** When the finger last moved the strip: the song's scrolling leaves it alone for a moment. */
  let userAt = 0;
  deck.addEventListener('pointerdown', (e) => {
    stopGlide();
    sw = { x: e.clientX, y: e.clientY, id: e.pointerId, on: false, p0: pos, hist: [] };
    swiped = false;
  });
  deck.addEventListener('pointermove', (e) => {
    if (!sw || e.pointerId !== sw.id || view !== 'result') return;
    const dx = e.clientX - sw.x;
    const dy = e.clientY - sw.y;
    if (!sw.on) {
      if (drag?.moved) return void (sw = null);
      if (Math.abs(dx) < 12 || Math.abs(dx) < Math.abs(dy) * 1.3) return;
      sw.on = true;
      sw.x = e.clientX; // no jump: the strip starts moving from here
      sw.p0 = pos;
      drag = null;
      pendingCue = null;
      pendingChord = null;
      try {
        deck.setPointerCapture(e.pointerId);
      } catch {
        // The drag still works while the finger stays over the strip.
      }
      return;
    }
    let p = sw.p0 - (e.clientX - sw.x) / stepPx();
    const max = lastSlot();
    if (p < 0) p *= 0.3; // past the ends it gives a little
    if (p > max) p = max + (p - max) * 0.3;
    setPos(p);
    userAt = performance.now();
    sw.hist.push({ t: e.timeStamp, x: e.clientX });
    if (sw.hist.length > 6) sw.hist.shift();
  });
  const swipeEnd = (e: PointerEvent): void => {
    const s = sw;
    sw = null;
    if (!s || !s.on || e.pointerId !== s.id) return;
    swiped = true;
    setTimeout(() => (swiped = false), 0); // only the click that ends this drag is swallowed
    userAt = performance.now();
    const h = s.hist.filter((x) => e.timeStamp - x.t < 100);
    const v = h.length > 1 ? -(h[h.length - 1].x - h[0].x) / Math.max(1, h[h.length - 1].t - h[0].t) / stepPx() : 0;
    const max = lastSlot();
    if (pos >= 0 && pos <= max && Math.abs(v) > 0.0004) fling(v);
    else comeToRest(260);
    queueSnaps();
  };
  deck.addEventListener('pointerup', swipeEnd);
  deck.addEventListener('pointercancel', swipeEnd);
  // A drag that ends on a button isn't a tap on it.
  deck.addEventListener('click', (e) => {
    if (!swiped) return;
    swiped = false;
    e.stopPropagation();
    e.preventDefault();
  }, { capture: true });

  /** While the song plays: the strip scrolls along with it, the part you hear in the middle. */
  function songScroll(): void {
    if (!songPlaying || !songPlan) return;
    requestAnimationFrame(songScroll);
    const q = songPartAt(player.heardPosition);
    if (!q) return;
    if (q.id !== current?.id) switchTo(q.id);
    if (sw || glide !== null || performance.now() - userAt < 1500) return;
    const f = Math.max(0, Math.min(1, (player.heardPosition - q.start) / Math.max(0.1, q.len)));
    const target = Math.max(1, Math.min(stripParts().length, slotOf(q.id) + f - 0.5));
    const p = pos + (target - pos) * 0.12;
    if (Math.abs(p - pos) > 1e-4) {
      pos = p;
      paintPos();
    }
  }

  /** The song becomes a song (the take it started as is its first part). */
  async function ensureSong(rec: StoredRecording): Promise<void> {
    if (rec.song) return;
    rec.song = rec.id;
    rec.order = 0;
    rec.part ??= 'Verse';
    await quietSave(rec);
  }
  /** Where a part added at the start or the end goes in the order. */
  function orderAt(at: 'start' | 'end'): number {
    const orders = stripParts().map((p) => p.order ?? 0);
    return at === 'start' ? Math.min(0, ...orders) - 1 : Math.max(0, ...orders) + 1;
  }

  /** Pick a part you already recorded (from any idea) to come in at the start or the end: a copy of it. */
  async function openAddPart(at: 'start' | 'end'): Promise<void> {
    const rec = current;
    if (!rec) return;
    const all = await listRecordings().catch(() => [] as RecordingMeta[]);
    const songs = groupSongs(all).sort((a, b) => Number(songOf(b[0]) === songOf(rec)) - Number(songOf(a[0]) === songOf(rec)));
    songBody.innerHTML = `<div class="m-sheet-title"><b>Add a part</b><span>${at === 'start' ? 'at the start' : 'at the end'}</span></div><div class="m-add-list"></div>`;
    const list = songBody.querySelector<HTMLDivElement>('.m-add-list')!;
    for (const g of songs) {
      const block = document.createElement('div');
      block.className = 'm-add-idea';
      const name = document.createElement('b');
      name.textContent = songOf(g[0]) === songOf(rec) ? 'This song' : g[0].name;
      const chips = document.createElement('div');
      chips.className = 'm-add-chips';
      for (const p of g) {
        const b = document.createElement('button');
        b.className = 'm-add-chip';
        b.style.filter = `hue-rotate(${turnOf(labelOf(p))}deg)`;
        b.textContent = `${labelOf(p) ?? (g.length > 1 ? 'Verse' : 'Idea')} · ${fmt(p.durationSec)}`;
        b.addEventListener('click', () => void copyPartIn(p.id, at));
        chips.append(b);
      }
      block.append(name, chips);
      list.append(block);
    }
    songSheet.hidden = false;
  }

  /** A copy of a part comes into the song, played by the song's band (its own tempo and key stay). */
  async function copyPartIn(id: string, at: 'start' | 'end'): Promise<void> {
    const rec = current;
    const src = await getTake(id);
    if (!rec || !src) return;
    await ensureSong(rec);
    await loadSong();
    const copy = structuredClone(src) as StoredRecording;
    for (const k of INHERIT) if (rec[k] !== undefined) (copy as unknown as Record<string, unknown>)[k] = rec[k];
    Object.assign(copy, {
      id: newId(),
      createdAt: Date.now(),
      name: rec.name,
      song: songOf(rec),
      order: orderAt(at),
      part: src.part ?? (at === 'start' ? 'Intro' : newPartLabel(stripParts().length)),
    });
    await storeRecording(copy);
    partCache.set(copy.id, copy);
    songMix = null;
    closeSheet(songSheet);
    await open(copy.id, false);
    land();
    snaps.delete(copy.id);
    queueSnaps();
  }

  // ---------- takes ----------
  async function openSheet(): Promise<void> {
    const takes = await listRecordings();
    listEl.innerHTML = takes.length ? '' : '<div class="m-empty">No ideas yet</div>';
    // A song of many parts is one row: its first part, and how many there are.
    for (const [idx, g] of groupSongs(takes).entries()) {
      const m = g[0];
      const ids = g.map((r) => r.id);
      const s = effectiveSettings(m.analysis, m.overrides);
      const row = document.createElement('div');
      row.className = 'm-take' + (current && ids.includes(current.id) ? ' cur' : '');
      row.style.setProperty('--i', String(idx));
      const main = document.createElement('button');
      main.className = 'm-take-main';
      const b = document.createElement('b');
      b.textContent = m.name;
      const meta = document.createElement('span');
      const dur = fmt(g.reduce((t, r) => t + r.durationSec, 0));
      meta.textContent = (g.length > 1 ? `${g.length} parts · ` : '') + (m.analysis ? `${s.key?.name ?? '—'} · ${Math.round(s.bpm)} · ${dur}` : dur);
      main.append(b, meta);
      main.addEventListener('click', () => void open(m.id));
      const del = document.createElement('button');
      del.className = 'm-take-del';
      del.textContent = '✕';
      del.setAttribute('aria-label', `Delete ${m.name}`);
      del.addEventListener('click', () => void removeTake(row, ids, m.name));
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
        if (dx < -Math.min(110, row.offsetWidth * 0.3)) void removeTake(row, ids, m.name);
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
  let goneTake: { recs: StoredRecording[]; timer: ReturnType<typeof setTimeout>; after: () => void } | null = null;
  /** Delete takes (a whole song, or one part of it), with a few seconds to undo it. `after` redraws the list they were in. */
  async function removeTake(row: HTMLElement, ids: string[], name: string, after: () => void = () => void (sheet.hidden ? undefined : openSheet())): Promise<void> {
    const recs = (await Promise.all(ids.map((id) => loadRecording(id)))).filter((r): r is StoredRecording => !!r);
    if (!recs.length) return;
    row.classList.add('leaving');
    row.style.transform = 'translateX(-110%)';
    for (const r of recs) {
      await deleteRecording(r.id);
      partCache.delete(r.id);
      snaps.delete(r.id);
    }
    if (current && ids.includes(current.id)) {
      stopPlayback();
      // A part of a song went: the song stays open on the part before it (or the next).
      const at = songParts.findIndex((p) => p.id === current?.id);
      const rest = songParts.filter((p) => !ids.includes(p.id));
      current = null;
      songParts = [];
      if (rest.length) void open(rest[Math.max(0, Math.min(rest.length - 1, at - 1))].id, false);
      else setView('idle');
    } else songParts = songParts.filter((p) => !ids.includes(p.id));
    if (goneTake) clearTimeout(goneTake.timer);
    goneTake = { recs, after, timer: setTimeout(() => ((goneTake = null), (goneBar.hidden = true)), 6000) };
    $<HTMLSpanElement>('m-gone-name').textContent = `Deleted ${name}`;
    goneBar.hidden = false;
    setTimeout(after, 260);
  }
  $<HTMLButtonElement>('m-gone-undo').addEventListener('click', () => {
    const g = goneTake;
    if (!g) return;
    clearTimeout(g.timer);
    goneTake = null;
    goneBar.hidden = true;
    void Promise.all(g.recs.map((r) => storeRecording(r)))
      .then(() => loadSong())
      .then(() => {
        render();
        g.after();
      });
  });

  async function open(id: string, close = true, keepPlaying = false): Promise<void> {
    if (close) {
      closeSheet(sheet);
      closeSheet(songSheet);
    }
    if (!keepPlaying) stopPlayback();
    const rec = await getTake(id);
    if (!rec) return;
    if (current && current !== rec) snapCurrent();
    current = rec;
    pendingPart = null;
    cue = 0;
    // Moving within the song: its parts are known already, show the part right away.
    if (!songParts.some((p) => p.id === rec.id)) await loadSong();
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
