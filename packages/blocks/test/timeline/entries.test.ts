// The timeline's entries without React: feeds from comments, events and versions, how many show and
// which one feed is loaded for more, replies under their comment, and the people named.
import { describe, expect, it } from 'vitest';
import {
  arrange,
  changeFeed,
  commentFeed,
  type Entry,
  type Feed,
  PEOPLE_MAX,
  peopleIn,
  showMore,
} from '../../src/blocks/timeline/entries.ts';
import {
  ago,
  BEN,
  change,
  comment,
  dealType,
  event,
  HIDDEN,
  NOTES,
  SARA,
  STATUS,
  VALUE,
} from './helpers.tsx';

const all = { comments: true, events: true };
const loaded = <E>(entries: E[], hasMore = false) => ({ entries, hasMore });
/** A feed of events at these minutes ago, named `<name>-<minutes>`. */
const feedOf = (name: string, minutes: number[], hasMore = false): Feed => ({
  ...commentFeed(
    loaded(
      minutes.map((m) => event(`${name}-${m}`, m, name)),
      hasMore,
    ),
    all,
  ),
  name,
});
const idsOf = (feeds: Feed[], limit: number) =>
  arrange(feeds, limit).threads.map((t) => [t.entry.id, ...t.replies.map((r) => r.id)].join('<'));

describe('the feeds', () => {
  it('leaves out the kind the block does not show, and still says there is more', () => {
    const both = loaded([comment('c1', 1), event('e1', 2, 'Assigned')], true);
    const kinds = (show: typeof all) => commentFeed(both, show).page.entries.map((e) => e.kind);
    expect(kinds(all)).toEqual(['comment', 'event']);
    expect(kinds({ comments: true, events: false })).toEqual(['comment']);
    expect(kinds({ comments: false, events: true })).toEqual(['event']);
    expect(commentFeed(both, { comments: true, events: false }).page.hasMore).toBe(true);
  });

  it("gives a version's fields in the type's order, without one the type does not have", () => {
    const { page } = changeFeed(
      loaded([
        change(3, 1, {
          changes: {
            [HIDDEN]: ['secret', 'more secret'],
            [NOTES]: [null, 'x'],
            [STATUS]: ['new', null],
          },
        }),
        change(2, 2, { changes: { [HIDDEN]: ['secret', null] } }),
      ]),
      dealType(),
    );
    const [first, second] = page.entries as Extract<Entry, { kind: 'change' }>[];
    expect(first?.id).toBe('version-3');
    expect(first?.fields.map((f) => [f.field.id, f.old, f.now])).toEqual([
      [STATUS, 'new', null],
      [NOTES, null, 'x'],
    ]);
    expect(second?.fields).toEqual([]);
    expect(JSON.stringify(page.entries)).not.toContain('secret');
  });

  it('marks the fields whose value was erased, and no other', () => {
    const changes = { [STATUS]: [null, null], [NOTES]: [null, 'x'] } as const;
    const { page } = changeFeed(
      loaded([
        change(3, 1, { changes: { ...changes } as never, erased: [STATUS, HIDDEN] }),
        change(2, 2, { changes: { ...changes } as never }),
      ]),
      dealType(),
    );
    const [first, second] = page.entries as Extract<Entry, { kind: 'change' }>[];
    expect(first?.fields.map((f) => [f.field.id, f.erased])).toEqual([
      [STATUS, true],
      [NOTES, undefined],
    ]);
    for (const f of second?.fields ?? []) expect(f).not.toHaveProperty('erased');
  });
});

describe('how much shows, and what is loaded for more', () => {
  it('shows the newest first, over three feeds, and asks the one feed that has more', () => {
    const feeds = [feedOf('a', [1, 4], true), feedOf('b', [2, 9]), feedOf('c', [3, 10])];
    // The feed `a` may still hold something newer than 9: nothing older shows before it is loaded.
    expect(idsOf(feeds, 25)).toEqual(['a-1', 'b-2', 'c-3', 'a-4']);
    expect(arrange(feeds, 25)).toMatchObject({ hidden: false, next: 'a' });
    expect(showMore(feeds, 25, 25)).toEqual({ limit: 29, load: 'a' });
  });

  it('shows five of 25 loaded without a request, and five more', () => {
    const feeds = [
      feedOf('a', []),
      feedOf(
        'b',
        Array.from({ length: 25 }, (_, i) => i),
        true,
      ),
    ];
    expect(idsOf(feeds, 5)).toEqual(['b-0', 'b-1', 'b-2', 'b-3', 'b-4']);
    expect(arrange(feeds, 5).hidden).toBe(true);
    expect(showMore(feeds, 5, 5)).toEqual({ limit: 10, load: null });
    expect(showMore(feeds, 20, 5)).toEqual({ limit: 25, load: null });
    expect(showMore(feeds, 25, 5)).toEqual({ limit: 30, load: 'b' });
  });

  it('counts from what shows, so that a press never saves up entries', () => {
    const feeds = [feedOf('a', [1, 2], true)];
    expect(showMore(feeds, 50, 5)).toEqual({ limit: 7, load: 'a' });
  });

  it('ends when nothing is hidden and every feed has ended', () => {
    expect(arrange([feedOf('a', [1])], 5)).toMatchObject({ hidden: false, next: null });
    expect(arrange([], 5)).toEqual({ threads: [], hidden: false, next: null });
  });
});

describe('replies', () => {
  const feeds = (...entries: ReturnType<typeof comment>[]) => [commentFeed(loaded(entries), all)];

  it('stand under their comment, oldest first, and do not count', () => {
    const list = feeds(
      comment('r2', 1, { parentId: 'c1' }),
      comment('c2', 2),
      comment('r1', 3, { parentId: 'c1' }),
      comment('c1', 4),
      comment('c0', 5),
    );
    expect(idsOf(list, 25)).toEqual(['c2', 'c1<r1<r2', 'c0']);
    // The comment that takes its reply in fits where the reply stood.
    expect(idsOf(list, 3)).toEqual(['c2', 'c1<r1<r2', 'c0']);
    expect(idsOf(list, 2)).toEqual(['r2', 'c2']);
  });

  it('stand alone while their comment does not show', () => {
    const list = feeds(comment('r1', 1, { parentId: 'c1' }), comment('c2', 2), comment('c1', 3));
    expect(idsOf(list, 1)).toEqual(['r1']);
    expect(idsOf(list, 2)).toEqual(['c2', 'c1<r1']);
    expect(idsOf(feeds(comment('r1', 1, { parentId: 'never loaded' })), 5)).toEqual(['r1']);
  });

  it('never hang under a reply', () => {
    const list = feeds(
      comment('r2', 1, { parentId: 'r1' }),
      comment('r1', 2, { parentId: 'c1' }),
      comment('c1', 3),
    );
    expect(idsOf(list, 5)).toEqual(['r2', 'c1<r1']);
  });

  it('hold: every loaded entry shows exactly once, whatever the limit', () => {
    const entries = Array.from({ length: 40 }, (_, i) =>
      comment(`c${i}`, i, i % 3 === 0 && i + 7 < 40 ? { parentId: `c${i + 7}` } : {}),
    );
    for (let limit = 1; limit <= 45; limit += 1) {
      const { threads, hidden } = arrange(feeds(...entries), limit);
      const shown = threads.flatMap((t) => [t.entry.id, ...t.replies.map((r) => r.id)]);
      expect(new Set(shown).size).toBe(shown.length);
      expect(threads.length).toBeLessThanOrEqual(limit);
      // What shows is the newest part of what is loaded, without a gap.
      expect(new Set(shown)).toEqual(new Set(entries.slice(0, shown.length).map((e) => e.id)));
      expect(hidden).toBe(shown.length < entries.length);
    }
  });
});

describe('the people named', () => {
  const idAt = (i: number) => `0190a2c4-0000-7000-8000-${String(i).padStart(12, '0')}`;

  it('are who made a change, then authors and mentioned people, each once', () => {
    const { threads } = arrange(
      [
        commentFeed(
          loaded([
            comment('r', 1, { parentId: 'c', author: { id: idAt(1), name: 'R' } }),
            comment('c', 2, { body: `@[${idAt(2)}] @[${SARA}]` }),
            comment('d', 3, { deleted: true, author: { id: idAt(9), name: '' }, body: '' }),
          ]),
          all,
        ),
        changeFeed(
          loaded([
            change(4, 4, { actor: { userId: BEN, staff: false, system: false } }),
            change(3, 5, { actor: { userId: idAt(8), staff: true, system: false } }),
            change(2, 6, { actor: { userId: null, staff: false, system: true } }),
          ]),
          dealType(),
        ),
      ],
      25,
    );
    expect(peopleIn(threads)).toEqual([BEN, SARA, idAt(2), idAt(1)]);
  });

  it('are at most a hundred, who made a change before the others', () => {
    const comments = Array.from({ length: 60 }, (_, i) =>
      comment(`c${i}`, i, { author: { id: idAt(i), name: 'A' } }),
    );
    const changes = Array.from({ length: 60 }, (_, i) =>
      change(100 - i, i, { actor: { userId: idAt(500 + i), staff: false, system: false } }),
    );
    const { threads } = arrange(
      [commentFeed(loaded(comments), all), changeFeed(loaded(changes), dealType())],
      200,
    );
    const ids = peopleIn(threads);
    expect(ids).toHaveLength(PEOPLE_MAX);
    expect(ids.slice(0, 60)).toEqual(changes.map((c) => c.actor.userId));
  });
});

it('keeps the time and the values of an entry as the server gave them', () => {
  const money = { amount: 1050, currency: 'EUR' };
  const { page } = changeFeed(
    loaded([change(2, 7, { changes: { [VALUE]: [null, money] } })]),
    dealType(),
  );
  expect(page.entries[0]).toMatchObject({ at: ago(7), fields: [{ old: null, now: money }] });
});
