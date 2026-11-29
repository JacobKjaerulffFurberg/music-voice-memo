import { describe, expect, it } from 'vitest';
import { groupSongs, ideaCount, joinParts, moveItem, newPartLabel, nextLabel, partsOf, partAt, restAt } from '../src/song';

const take = (id: string, createdAt: number, song?: string, order?: number) => ({ id, createdAt, song, order });

describe('song parts', () => {
  it('labels cycle and new parts follow verse / chorus', () => {
    expect(nextLabel('Verse')).toBe('Chorus');
    expect(nextLabel('Outro')).toBe('Intro');
    expect(nextLabel(undefined)).toBe('Intro');
    expect([0, 1, 2, 3].map(newPartLabel)).toEqual(['Verse', 'Chorus', 'Verse', 'Bridge']);
    expect(newPartLabel(20)).toBe('Verse');
  });

  it('groups takes into songs, parts in order, newest song first', () => {
    const all = [take('a', 1, 'a', 0), take('b', 2), take('c', 3, 'a', 2), take('d', 4, 'a', 1)];
    expect(partsOf(all, 'a').map((r) => r.id)).toEqual(['a', 'd', 'c']);
    expect(groupSongs(all).map((g) => g.map((r) => r.id))).toEqual([['a', 'd', 'c'], ['b']]);
    expect(ideaCount(all)).toBe(2);
  });

  it('a song outlives its first part', () => {
    const all = [take('d', 4, 'a', 1), take('c', 3, 'a', 2)];
    expect(groupSongs(all)).toHaveLength(1);
    expect(ideaCount(all)).toBe(1);
  });

  it('moves an item', () => {
    expect(moveItem(['a', 'b', 'c'], 0, 2)).toEqual(['b', 'c', 'a']);
    expect(moveItem(['a', 'b', 'c'], 2, 0)).toEqual(['c', 'a', 'b']);
    expect(moveItem(['a', 'b'], 5, 0)).toEqual(['a', 'b']);
  });

  it('joins parts end to end on their bars, tails fading under the next', () => {
    const part = (v: number) => ({ channels: [new Float32Array(2 + 4 + 4).fill(v)], lead: 2, len: 4 });
    const { channels, starts } = joinParts([part(1), part(2)], 2);
    expect(starts).toEqual([0, 4]);
    const d = Array.from(channels[0]);
    expect(d.length).toBe(4 + 8);
    expect(d.slice(0, 4)).toEqual([1, 1, 1, 1]);
    // The first part's tail (1, then 0.5) under the second part (2).
    expect(d[4]).toBeCloseTo(3);
    expect(d[5]).toBeCloseTo(2.5);
    expect(d.slice(6)).toEqual([2, 2, 2, 2, 2, 2]);
  });

  it('rests between parts where it was left, never partway onto a (+) end', () => {
    expect(restAt(1.5, 3)).toBe(1.5);
    expect(restAt(2.04, 3)).toBe(2);
    expect(restAt(1.96, 3)).toBe(2);
    expect(restAt(0.4, 3)).toBe(0);
    expect(restAt(0.6, 3)).toBe(1);
    expect(restAt(3.3, 3)).toBe(3);
    expect(restAt(3.7, 3)).toBe(4);
    expect(restAt(-0.3, 3)).toBe(0);
    expect(restAt(9, 3)).toBe(4);
  });

  it('knows which part is in the middle', () => {
    expect(partAt(0, 3)).toBe(0);
    expect(partAt(1.4, 3)).toBe(0);
    expect(partAt(1.6, 3)).toBe(1);
    expect(partAt(4, 3)).toBe(2);
  });
});
