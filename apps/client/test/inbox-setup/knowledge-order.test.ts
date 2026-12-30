// The order of the knowledge page (TUI18S11): over random lists with equal, mixed and spaced
// positions, the writes of a move give the wanted order as the server sorts it, no smaller number
// of writes does (a search over all choices on short lists), and nothing outside the fact's
// category and kind is written.
import { describe, expect, it } from 'vitest';
import { byDisplayOrder } from '../../../../packages/knowledge/src/rank.ts';
import { MAX_ITEM_POSITION } from '../../../../packages/server/src/knowledge/items.ts';
import {
  type Direction,
  MAX_POSITION,
  movableGroup,
  moveWrites,
  type Ordered,
  type Placed,
  type Write,
  writesFor,
} from '../../src/views/settings/inbox-setup/knowledge/order';

/** A small seeded generator, so that a failure can be run again. */
function random(seed: number) {
  let state = seed;
  return (below: number) => {
    state = (state * 48271) % 2147483647;
    return state % below;
  };
}

const fact = (id: string, position: number, over: Partial<Ordered> = {}): Ordered => ({
  id,
  position,
  category: 'faq',
  origin: 'manual',
  archived: false,
  ...over,
});

const ordered = (facts: readonly Ordered[]) => [...facts].sort(byDisplayOrder).map((f) => f.id);

const applied = <F extends Placed>(facts: readonly F[], writes: readonly Write[]): F[] =>
  facts.map((f) => {
    const write = writes.find((w) => w.id === f.id);
    return write === undefined ? f : { ...f, position: write.position };
  });

const isSorted = (list: readonly Placed[]) =>
  list.every((f, i) => {
    const before = list[i - 1];
    return (
      before === undefined ||
      before.position < f.position ||
      (before.position === f.position && before.id < f.id)
    );
  });

/** Whether `k` writes, of any facts to any positions, can give the order. */
function possible(wanted: readonly Placed[], k: number, top: number): boolean {
  const list = wanted.map((f) => ({ ...f }));
  const choose = (from: number, left: number): boolean => {
    if (left === 0) return isSorted(list);
    for (let i = from; i <= list.length - left; i++) {
      const item = list[i] as Placed;
      const was = item.position;
      for (let position = 0; position <= top; position++) {
        item.position = position;
        if (choose(i + 1, left - 1)) return true;
      }
      item.position = was;
    }
    return false;
  };
  return choose(0, k);
}

/** 1 to `size` facts of one group with random ids; positions equal, mixed or spaced out. */
function someFacts(next: (below: number) => number, size: number): Ordered[] {
  const count = 1 + next(size);
  const spread = [1, 2, 4, 12][next(4)] as number;
  const ids = 'abcdefghij'.split('');
  return Array.from({ length: count }, () =>
    fact(ids.splice(next(ids.length), 1)[0] as string, next(spread)),
  );
}

describe('the writes of a move', () => {
  it('use the server’s highest position', () => {
    expect(MAX_POSITION).toBe(MAX_ITEM_POSITION);
  });

  it('give the wanted order, with the fewest writes of all choices', () => {
    const next = random(7);
    const seen = new Set<number>();
    for (let run = 0; run < 1500; run++) {
      const facts = someFacts(next, 5);
      const group = movableGroup(facts, facts[0] as Ordered);
      const at = next(group.length);
      const direction: Direction = next(2) === 0 ? 'up' : 'down';
      const to = direction === 'up' ? at - 1 : at + 1;
      const moved = group[at] as Ordered;
      const writes = moveWrites(group, moved.id, direction);
      const where = `${JSON.stringify(group.map((f) => [f.id, f.position]))} ${moved.id} ${direction}`;
      if (to < 0 || to >= group.length) {
        expect(writes, where).toEqual([]);
        continue;
      }
      const wanted = group.map((f) => f.id);
      [wanted[at], wanted[to]] = [wanted[to] as string, wanted[at] as string];
      expect(ordered(applied(facts, writes)), where).toEqual(wanted);
      for (const w of writes) {
        expect(Number.isInteger(w.position) && w.position >= 0 && w.position <= MAX_POSITION).toBe(
          true,
        );
        expect(group.find((f) => f.id === w.id)?.position, where).not.toBe(w.position);
      }
      const byWanted = wanted.map((id) => group.find((f) => f.id === id) as Ordered);
      const top = Math.max(...group.map((f) => f.position)) + group.length;
      expect(possible(byWanted, writes.length - 1, top), where).toBe(false);
      seen.add(writes.length);
    }
    // The runs reach one write and several.
    expect([...seen].sort()).toEqual(expect.arrayContaining([1, 2, 3]));
  });

  it('keep the order right in long lists at the ends of the range', () => {
    const next = random(11);
    for (let run = 0; run < 300; run++) {
      const base = [0, MAX_POSITION - 3][next(2)] as number;
      const facts = Array.from({ length: 2 + next(40) }, (_, i) =>
        fact(`${next(10)}${i}`, base + next(4)),
      );
      const group = movableGroup(facts, facts[0] as Ordered);
      const at = 1 + next(group.length - 1);
      const writes = moveWrites(group, (group[at] as Ordered).id, 'up');
      const wanted = group.map((f) => f.id);
      [wanted[at - 1], wanted[at]] = [wanted[at] as string, wanted[at - 1] as string];
      expect(ordered(applied(facts, writes))).toEqual(wanted);
      expect(writes.every((w) => w.position >= 0 && w.position <= MAX_POSITION)).toBe(true);
    }
  });

  it('swap two neighbours with different positions in two writes, or one where one will do', () => {
    // 'b' fits nowhere between 'c' at 1 and 'a' at 2, so both change places.
    const tight = [fact('b', 0), fact('c', 1), fact('a', 2)];
    expect(moveWrites(tight, 'c', 'up')).toEqual([
      { id: 'c', position: 0 },
      { id: 'b', position: 1 },
    ]);
    // Where one fact alone can take the other side, one write does it.
    expect(moveWrites([fact('a', 10), fact('b', 20)], 'b', 'up')).toEqual([
      { id: 'a', position: 21 },
    ]);
  });

  it('swap nothing to a position above the highest one', () => {
    // The server puts a new fact after the last one, so one may stand above the highest position.
    const facts = [fact('a', MAX_POSITION), fact('b', MAX_POSITION), fact('c', MAX_POSITION + 1)];
    const writes = moveWrites(facts, 'c', 'up');
    expect(ordered(applied(facts, writes))).toEqual(['a', 'c', 'b']);
    expect(writes.every((w) => w.position <= MAX_POSITION)).toBe(true);
  });

  it('renumber the following facts of a run of equal positions', () => {
    const run = [fact('a', 5), fact('b', 5), fact('c', 5), fact('d', 5)];
    expect(moveWrites(run, 'c', 'up')).toEqual([
      { id: 'b', position: 6 },
      { id: 'd', position: 6 },
    ]);
  });

  it('never write a fact of the other kind, another category or the archive', () => {
    const next = random(3);
    for (let run = 0; run < 500; run++) {
      const facts = Array.from({ length: 2 + next(8) }, (_, i) =>
        fact(`f${i}`, next(3), {
          category: ['faq', 'team'][next(2)] as string,
          origin: ['manual', 'website', 'import'][next(3)] as string,
          archived: next(5) === 0,
        }),
      );
      const moved = facts[next(facts.length)] as Ordered;
      if (moved.archived) continue;
      const group = movableGroup(facts, moved);
      const writes = [...moveWrites(group, moved.id, 'up'), ...moveWrites(group, moved.id, 'down')];
      for (const w of writes) {
        const written = facts.find((f) => f.id === w.id) as Ordered;
        expect(written.category).toBe(moved.category);
        expect(written.origin === 'website').toBe(moved.origin === 'website');
        expect(written.archived).toBe(false);
      }
    }
  });

  it('count an imported fact as hand-written', () => {
    const facts = [fact('a', 1, { origin: 'import' }), fact('b', 2)];
    expect(movableGroup(facts, facts[1] as Ordered).map((f) => f.id)).toEqual(['a', 'b']);
  });

  it('write nothing where the order holds already', () => {
    expect(writesFor([fact('a', 1), fact('b', 1), fact('c', 4)])).toEqual([]);
  });
});
