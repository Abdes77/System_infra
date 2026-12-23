import { describe, expect, it } from 'vitest';
import {
  afterPass,
  afterRead,
  beginPass,
  type FeedState,
  nextScan,
  onGap,
  PASS_LIMIT,
  type PassCursor,
  type PassPage,
  type ReadShape,
  startOf,
} from '../../../src/advertising/results/cursor.ts';
import { factsOf, resultAttack } from './attacks/cases.ts';

const NOW = '2026-07-01T12:00:00.000Z';
const SINCE = '2026-06-01T00:00:00.000Z';

const state = (more: Partial<FeedState> = {}): FeedState => ({
  feed_cursor: '1000',
  feed_epoch: 1,
  checked_at: '2026-07-01T11:59:00.000Z',
  epoch: 1,
  horizon: '2000',
  ...more,
});

const rows = (count: number, txid: bigint) => Array.from({ length: count }, () => ({ txid }));

describe('startOf', () => {
  it('knows a first run, a cursor to go on from, and a cursor at the horizon', () => {
    expect(startOf(state({ feed_cursor: null, checked_at: null }), NOW)).toEqual({ kind: 'first' });
    expect(startOf(state(), NOW)).toEqual({ kind: 'go', from: '1000' });
    expect(startOf(state({ feed_cursor: '2000', horizon: 2000n }), NOW)).toEqual({
      kind: 'go',
      from: '2000',
    });
  });

  it('expires after 13 days and one second, not at 13 days', () => {
    expect(startOf(state({ checked_at: '2026-06-18T12:00:00.000Z' }), NOW).kind).toBe('go');
    expect(startOf(state({ checked_at: '2026-06-18T11:59:59.000Z' }), NOW)).toEqual({
      kind: 'gap',
      why: 'expired',
    });
  });

  it('expires for a cursor that stood while runs went on: only what was read counts', () => {
    // Runs went on every hour with nothing bound, so neither the cursor nor `checked_at` moved.
    const stood = state({ checked_at: '2026-06-10T00:00:00.000Z' });
    expect(startOf(stood, '2026-06-23T00:00:00.000Z').kind).toBe('go');
    expect(startOf(stood, '2026-06-23T01:00:00.000Z')).toEqual({ kind: 'gap', why: 'expired' });
  });

  it('takes a cursor without an instant as expired', () => {
    expect(startOf(state({ checked_at: null }), NOW)).toEqual({ kind: 'gap', why: 'expired' });
  });

  it('sees a raised epoch and a cursor above the horizon, past the numbers of JavaScript', () => {
    expect(startOf(state({ epoch: 2 }), NOW)).toEqual({ kind: 'gap', why: 'epoch' });
    expect(
      startOf(state({ feed_cursor: '9007199254740993', horizon: '9007199254740992' }), NOW),
    ).toEqual({ kind: 'gap', why: 'above' });
  });
});

describe('afterRead', () => {
  it('goes to the horizon without overflow', () => {
    expect(afterRead({ horizon: 2000n, rows: [], overflow: false }, '1000')).toEqual({
      next: '2000',
      more: false,
      stuck: false,
    });
  });

  it('reads the last number again, twice in a row', () => {
    const first = afterRead(
      { horizon: '9000', rows: [...rows(1500, 1000n), ...rows(500, 1001n)], overflow: true },
      '1000',
    );
    expect(first).toEqual({ next: '1001', more: true, stuck: false });
    const second = afterRead(
      { horizon: '9000', rows: [...rows(600, 1001n), ...rows(1400, 1002n)], overflow: true },
      first.next,
    );
    expect(second).toEqual({ next: '1002', more: true, stuck: false });
  });

  it('is stuck on one transaction of 5,000 rows, at the read it fills', () => {
    const fills = { horizon: '9000', rows: rows(2000, 1005n), overflow: true };
    // From below, the number is reached first; the read from it says stuck.
    const reached = afterRead(fills, '1000');
    expect(reached).toEqual({ next: '1005', more: true, stuck: false });
    expect(afterRead(fills, reached.next)).toEqual({ next: '1005', more: true, stuck: true });
  });

  it('does not move on an overflow without a row', () => {
    expect(afterRead({ horizon: '9', rows: [], overflow: true }, 5n)).toEqual({
      next: '5',
      more: true,
      stuck: true,
    });
  });

  it('skips no row of 1,000 generated feeds cut into reads of any size, or says stuck', () => {
    let seed = 41_1705;
    const under = (n: number) => {
      seed = (seed * 48_271) % 2_147_483_647;
      return seed % n;
    };
    let stuckFeeds = 0;
    let wholeFeeds = 0;
    let filled = 0;
    for (let feed = 0; feed < 1000; feed += 1) {
      const limit = 1 + under(30);
      const huge = under(2) === 0;
      const written: { id: number; txid: bigint }[] = [];
      const seen = new Set<number>();
      let txid = 9_007_199_254_740_990n;
      let cursor = txid.toString();
      let stuck = false;
      // Several scans; between two of them the horizon rises over new transactions.
      for (let scan = 0; scan < 4 && !stuck; scan += 1) {
        const added = 1 + under(8);
        const at = under(added);
        for (let n = 0; n < added; n += 1) {
          txid += BigInt(1 + under(3));
          const size = huge && scan === 2 && n === at ? limit + under(3 * limit) : under(limit);
          for (let row = 0; row < size; row += 1) written.push({ id: written.length, txid });
        }
        const horizon = txid + 1n;
        for (let more = true; more; ) {
          const from = BigInt(cursor);
          const range = written.filter((row) => row.txid >= from && row.txid < horizon);
          const read: ReadShape = {
            horizon,
            rows: range.slice(0, limit),
            overflow: range.length > limit,
          };
          for (const row of range.slice(0, limit)) seen.add(row.id);
          const after = afterRead(read, cursor);
          // Stuck exactly at a read that one transaction fills from its own number.
          expect(after.stuck).toBe(read.overflow && read.rows.every((row) => row.txid === from));
          // Nothing below the next cursor is left unread.
          if (!after.stuck) {
            const next = BigInt(after.next);
            expect(written.filter((row) => row.txid < next && !seen.has(row.id))).toEqual([]);
            expect(next > from || !after.more).toBe(true);
          }
          cursor = after.next;
          stuck = after.stuck;
          more = after.more && !after.stuck;
        }
      }
      if (huge && written.length > 0) filled += 1;
      if (stuck) stuckFeeds += 1;
      else {
        expect(seen.size).toBe(written.length);
        wholeFeeds += 1;
      }
    }
    expect(filled).toBeGreaterThan(300);
    expect(stuckFeeds).toBeGreaterThan(200);
    expect(wholeFeeds).toBeGreaterThan(200);
  });
});

describe('onGap', () => {
  const settled = (more: { pass_cursor?: PassCursor | null; checked_at?: string | null } = {}) => ({
    ...state({ checked_at: '2026-06-17T12:00:00.000Z', epoch: 3, horizon: 5000n }),
    pass_cursor: null,
    ...more,
  });

  it.each(['expired', 'epoch', 'above', 'stuck'] as const)(
    'empties the people cursor and begins a pass: %s',
    (why) => {
      expect(onGap(settled(), why, NOW)).toEqual({
        feed_cursor: '5000',
        feed_epoch: 3,
        checked_at: NOW,
        people_done: false,
        people_cursor: null,
        pass_cursor: { cause: 'gap', since: '2026-06-17T12:00:00.000Z', cursor: null, count: 0 },
      });
    },
  );

  it('keeps the earlier since of a second gap in the middle of a pass', () => {
    const first = onGap(settled({ checked_at: SINCE }), 'expired', NOW).pass_cursor;
    const middle = { ...first, cursor: 'c7', count: 1400 };
    expect(onGap(settled({ pass_cursor: middle }), 'stuck', NOW).pass_cursor).toEqual(first);
  });

  it('keeps the cause binding of a pass that has not ended', () => {
    const binding: PassCursor = { cause: 'binding', since: NOW, cursor: 'c2', count: 400 };
    expect(onGap(settled({ pass_cursor: binding }), 'epoch', NOW).pass_cursor).toEqual({
      cause: 'binding',
      since: '2026-06-17T12:00:00.000Z',
      cursor: null,
      count: 0,
    });
  });

  it('lets a new binding take over an unfinished pass with the earliest since', () => {
    const gap: PassCursor = { cause: 'gap', since: SINCE, cursor: 'c2', count: 400 };
    expect(beginPass('binding', NOW, gap)).toEqual({
      cause: 'binding',
      since: SINCE,
      cursor: null,
      count: 0,
    });
  });

  it('passes over nothing when no instant was stored', () => {
    expect(onGap(settled({ checked_at: null }), 'expired', NOW).pass_cursor.since).toBe(
      '1970-01-01T00:00:00.000Z',
    );
  });
});

describe('nextScan', () => {
  it('waits an hour after a change and doubles up to six hours without one', () => {
    expect(nextScan(null, false)).toBe(3600);
    expect(nextScan(0, false)).toBe(3600);
    expect(nextScan(3600, false)).toBe(7200);
    expect(nextScan(14_400, false)).toBe(21_600);
    expect(nextScan(21_600, false)).toBe(21_600);
    expect(nextScan(21_600, true)).toBe(3600);
    expect(nextScan(null, true)).toBe(3600);
  });
});

describe('afterPass', () => {
  const pass = (more: Partial<PassCursor> = {}): PassCursor => ({
    cause: 'gap',
    since: SINCE,
    cursor: null,
    count: 0,
    ...more,
  });
  const record = (id: string, updatedAt = '2026-06-10T10:00:00.000Z') => ({
    id,
    createdAt: '2026-03-03T10:00:00.000Z',
    updatedAt,
  });
  const page = (count: number, nextCursor: string | null): PassPage => ({
    records: Array.from({ length: count }, (_, n) => record(`r${n}`)),
    nextCursor,
  });

  it('looks at a sale made 120 days ago and won in the gap, and at one updated at since', () => {
    const got = afterPass(pass(), {
      records: [record('old'), record('edge', SINCE), record('quiet', '2026-05-31T23:59:59.999Z')],
    });
    expect(got).toEqual({ look: ['old', 'edge'], next: null, end: 'all' });
  });

  it('ends with all at exactly 10,000 and with cut when there is one more', () => {
    const last = pass({ count: PASS_LIMIT - 200 });
    expect(afterPass(last, page(200, null)).end).toBe('all');
    expect(afterPass(last, page(200, 'c')).end).toBe('cut');
    const beyond = afterPass(pass({ count: PASS_LIMIT - 1 }), page(3, null));
    expect(beyond).toEqual({ look: ['r0'], next: null, end: 'cut' });
  });

  it('goes on below the limit, and past an empty page', () => {
    expect(afterPass(pass(), page(200, 'c1')).next).toEqual(pass({ cursor: 'c1', count: 200 }));
    expect(afterPass(pass(), page(0, null))).toEqual({ look: [], next: null, end: 'all' });
    expect(afterPass(pass(), page(0, 'c1')).next).toEqual(pass({ cursor: 'c1' }));
  });
});

describe('frozen attack cases', () => {
  const start = (id: string) => {
    const attack = resultAttack(id);
    const facts = factsOf(attack, 'startOf') as unknown as FeedState & { now: string };
    const want = JSON.parse((attack.expect[0] as string).replace('startOf returns ', ''));
    expect(startOf(facts, facts.now)).toEqual(want);
  };

  it('shape-24: 13 days are no gap', () => start(resultAttack('shape-24').id));
  it('shape-25: 13 days and one second', () => start(resultAttack('shape-25').id));
  it('shape-26: a new epoch', () => start(resultAttack('shape-26').id));
  it('shape-27: a cursor above the horizon', () => start(resultAttack('shape-27').id));
  it('shape-28: a cursor beyond a JavaScript number', () => start(resultAttack('shape-28').id));

  const read = (id: string) => {
    const facts = factsOf(resultAttack(id), 'afterRead') as unknown as ReadShape & { from: string };
    return afterRead(facts, facts.from);
  };

  it('shape-29: more changes than one read holds', () => {
    expect(read(resultAttack('shape-29').id)).toEqual({ next: '1001', more: true, stuck: false });
  });

  it('shape-30: one transaction fills a read', () => {
    expect(read(resultAttack('shape-30').id).stuck).toBe(true);
  });

  const gap = (id: string) => {
    const facts = factsOf(resultAttack(id), 'onGap') as unknown as Parameters<typeof onGap>[0] & {
      why: Parameters<typeof onGap>[1];
      now: string;
    };
    return onGap(facts, facts.why, facts.now);
  };
  const emptied = { feed_cursor: '2000', people_done: false, people_cursor: null };

  it('shape-31: every gap empties the people cursor', () => {
    expect(gap(resultAttack('shape-31').id)).toMatchObject({
      ...emptied,
      feed_epoch: 1,
      pass_cursor: { cursor: null, count: 0, since: '2026-06-17T12:00:00.000Z' },
    });
  });

  it('shape-32: a second gap while the pass is not finished', () => {
    expect(gap(resultAttack('shape-32').id)).toMatchObject({
      ...emptied,
      feed_epoch: 1,
      pass_cursor: { cursor: null, count: 0, since: SINCE },
    });
  });

  it('shape-33: a gap while the pass of a new binding is not finished', () => {
    expect(gap(resultAttack('shape-33').id)).toMatchObject({
      ...emptied,
      feed_epoch: 2,
      pass_cursor: { cause: 'binding', cursor: null, count: 0, since: SINCE },
    });
  });

  const step = (id: string) => {
    const facts = factsOf(resultAttack(id), 'afterPass') as unknown as {
      pass: PassCursor;
      page: PassPage;
    };
    return afterPass(facts.pass, facts.page);
  };

  it('shape-8: 60,000 records in a full pass', () => {
    const got = step(resultAttack('shape-8').id);
    expect(got.look).toHaveLength(200);
    expect(got).toMatchObject({ next: null, end: 'cut' });
  });

  it('shape-9: a sale made 120 days ago and won inside the gap', () => {
    expect(step(resultAttack('shape-9').id)).toMatchObject({
      look: ['r1'],
      next: { cursor: 'c1', count: 2 },
      end: null,
    });
  });

  it('shape-11: a new binding looks at every sale', () => {
    expect(step(resultAttack('shape-11').id)).toEqual({ look: ['r1'], next: null, end: 'all' });
  });
});
