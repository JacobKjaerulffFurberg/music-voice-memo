/**
 * Songs made of parts (phone page). A song is the takes that share a `song` id (the first part's
 * id), in `order`. A take on its own is a song of one part. Pure logic: no storage, no audio nodes.
 */

export const PART_LABELS = ['Intro', 'Verse', 'Chorus', 'Bridge', 'Outro'] as const;

/** The label a tap on a part's label moves to (round again after Outro). */
export function nextLabel(label: string | undefined): string {
  const at = PART_LABELS.indexOf((label ?? '') as (typeof PART_LABELS)[number]);
  return PART_LABELS[(at + 1) % PART_LABELS.length];
}

/** What the n-th part (0 = the first) is likely to be: verse, chorus, verse, bridge, chorus, outro. */
const PLAN = ['Verse', 'Chorus', 'Verse', 'Bridge', 'Chorus', 'Outro'];
export function newPartLabel(n: number): string {
  return PLAN[n] ?? 'Verse';
}

export interface PartLike {
  id: string;
  createdAt: number;
  song?: string;
  order?: number;
}

export const songOf = (r: PartLike): string => r.song ?? r.id;

const byOrder = (a: PartLike, b: PartLike): number => (a.order ?? 0) - (b.order ?? 0) || a.createdAt - b.createdAt;

/** The parts of one song, in order. */
export function partsOf<T extends PartLike>(all: T[], song: string): T[] {
  return all.filter((r) => songOf(r) === song).sort(byOrder);
}

/** Every song, newest first (by its newest part), each with its parts in order. */
export function groupSongs<T extends PartLike>(all: T[]): T[][] {
  const map = new Map<string, T[]>();
  for (const r of all) {
    const k = songOf(r);
    const g = map.get(k);
    if (g) g.push(r);
    else map.set(k, [r]);
  }
  const newest = (g: T[]): number => Math.max(...g.map((r) => r.createdAt));
  return [...map.values()].map((g) => g.sort(byOrder)).sort((a, b) => newest(b) - newest(a));
}

/** How many ideas count against the free version: a song of many parts is one idea. */
export function ideaCount(all: PartLike[]): number {
  return new Set(all.map(songOf)).size;
}

/** The list with the item at `from` moved to `to`. */
export function moveItem<T>(list: T[], from: number, to: number): T[] {
  const out = [...list];
  if (from < 0 || from >= out.length) return out;
  const [x] = out.splice(from, 1);
  out.splice(Math.max(0, Math.min(out.length, to)), 0, x);
  return out;
}

/** One part rendered: its channels, `lead` samples of air first, then `len` samples of whole bars, then its ring-out. */
export interface RenderedPart {
  channels: Float32Array[];
  lead: number;
  len: number;
}

/**
 * The parts one after another, each starting where the last one's bars end. A part's ring-out
 * (the last chord, the room) carries on under the next one and fades away over `fade` samples;
 * the last part rings out in full. Returns the channels and where each part starts (in samples).
 */
export function joinParts(parts: RenderedPart[], fade: number): { channels: Float32Array[]; starts: number[] } {
  const nch = Math.max(1, ...parts.map((p) => p.channels.length));
  const starts: number[] = [];
  let at = 0;
  for (const p of parts) {
    starts.push(at);
    at += p.len;
  }
  const last = parts[parts.length - 1];
  const total = last ? starts[starts.length - 1] + Math.max(last.len, (last.channels[0]?.length ?? 0) - last.lead) : 0;
  const channels = Array.from({ length: nch }, () => new Float32Array(total));
  parts.forEach((p, i) => {
    const isLast = i === parts.length - 1;
    const body = (p.channels[0]?.length ?? 0) - p.lead;
    const n = isLast ? body : Math.min(body, p.len + fade);
    for (let ch = 0; ch < nch; ch++) {
      const src = p.channels[Math.min(ch, p.channels.length - 1)];
      const dst = channels[ch];
      const o = starts[i];
      for (let k = 0; k < n; k++) {
        const g = isLast || k < p.len ? 1 : 1 - (k - p.len) / fade;
        dst[o + k] += src[p.lead + k] * g;
      }
    }
  });
  return { channels, starts };
}

/**
 * Where the parts strip comes to rest after the finger lets go (slots: 0 = the (+) before the
 * parts, 1…n the parts, n + 1 the (+) after them). Between two parts it stays where it was left,
 * unless it is a hair off one (then it settles onto it). Partway onto a (+) end it never stays: it
 * goes onto the (+) or back onto the part, whichever is nearer.
 */
export function restAt(pos: number, n: number, snap = 0.08): number {
  const max = n + 1;
  const p = Math.max(0, Math.min(max, pos));
  if (p < 1 || p > n) return Math.round(p);
  const r = Math.round(p);
  return Math.abs(p - r) < snap ? r : p;
}

/** The part (0-based) whose card is nearest the middle of the strip at `pos`. */
export function partAt(pos: number, n: number): number {
  return Math.max(0, Math.min(n - 1, Math.round(pos) - 1));
}
