import { describe, expect, it } from 'vitest';
import {
  type Answer,
  type Place,
  type Step,
  step,
} from '../../../src/intake/sources/notion-window.ts';

const BASE = Date.UTC(2026, 0, 1);
/** The n-th minute of the made-up time line. */
const at = (n: number): string => new Date(BASE + n * 60_000).toISOString();

const START: Place<string> = { w: null, t: null, c: null, held: 0 };
const place = (over: Partial<Place<string>> = {}): Place<string> => ({
  ...START,
  ...over,
});
const answer = (minutes: number[], next: string | null = null, capped = false): Answer<string> => ({
  created: minutes.map(at),
  next,
  capped,
});

describe('rule', () => {
  it('1: a page without results follows its cursor and keeps all else', () => {
    const before = place({ w: at(3), t: at(4), c: 'a', held: 7 });
    for (const capped of [false, true]) {
      expect(step(before, answer([], 'b', capped))).toEqual({
        hand: 0,
        next: { w: at(3), t: at(4), c: 'b', held: 7 },
        gone: 0,
      });
    }
  });

  it('1: capped without a cursor is refused while a minute is followed, else a bad answer', () => {
    expect(step(place({ w: at(1), t: at(2), c: 'a' }), answer([], null, true))).toEqual({
      stop: 'refused',
    });
    expect(step(place({ w: at(1), held: 2 }), answer([], null, true))).toEqual({
      stop: 'bad_answer',
    });
  });

  it('1: the end without results counts what was held back as gone', () => {
    expect(step(place({ w: at(3), held: 7 }), answer([]))).toEqual({
      hand: 0,
      next: null,
      gone: 7,
    });
    expect(step(START, answer([]))).toEqual({ hand: 0, next: null, gone: 0 });
  });

  it('2: without more, all is handed on and the read ends', () => {
    expect(step(START, answer([1, 2, 2]))).toEqual({
      hand: 3,
      next: null,
      gone: 0,
    });
    expect(step(place({ w: at(1), t: at(1), c: 'a' }), answer([3]))).toEqual({
      hand: 1,
      next: null,
      gone: 0,
    });
  });

  it('3: only the minutes before the last are handed on, and a new query starts there', () => {
    const expected = {
      hand: 3,
      next: { w: at(5), t: null, c: null, held: 2 },
      gone: 0,
    };
    expect(step(START, answer([1, 1, 2, 5, 5], 'b'))).toEqual(expected);
    expect(step(START, answer([1, 1, 2, 5, 5], null, true))).toEqual(expected);
    expect(step(START, answer([1, 1, 2, 5, 5], 'b', true))).toEqual(expected);
    expect(step(place({ w: at(1), t: at(1), c: 'a' }), answer([1, 1, 2, 5, 5], 'b'))).toEqual(
      expected,
    );
  });

  it('4: one minute on the first results or the followed one follows the cursor', () => {
    expect(step(place({ w: at(1), held: 2 }), answer([1, 1], 'b'))).toEqual({
      hand: 2,
      next: { w: at(1), t: at(1), c: 'b', held: 0 },
      gone: 0,
    });
    expect(step(place({ w: at(1), t: at(4), c: 'b' }), answer([4, 4], 'd', true))).toEqual({
      hand: 2,
      next: { w: at(1), t: at(4), c: 'd', held: 0 },
      gone: 0,
    });
    expect(step(START, answer([4], 'b'))).toEqual({
      hand: 1,
      next: { w: null, t: at(4), c: 'b', held: 0 },
      gone: 0,
    });
  });

  it('4: one minute that the query cannot finish is refused', () => {
    expect(step(START, answer([4, 4], null, true))).toEqual({
      stop: 'refused',
    });
    expect(step(place({ w: at(4), t: at(4), c: 'a' }), answer([4], null, true))).toEqual({
      stop: 'refused',
    });
  });

  it('5: one later minute than the followed one is held back whole', () => {
    const before = place({ w: at(1), t: at(2), c: 'a' });
    const expected = {
      hand: 0,
      next: { w: at(6), t: null, c: null, held: 3 },
      gone: 0,
    };
    expect(step(before, answer([6, 6, 6], 'b'))).toEqual(expected);
    expect(step(before, answer([6, 6, 6], null, true))).toEqual(expected);
  });

  it('takes any ISO time and cuts it to the minute', () => {
    const created = ['2026-01-01T01:05:59.999+01:00', '2026-01-01T00:05:00Z'];
    expect(step(place({ w: at(5) }), { created, next: 'b', capped: false })).toEqual({
      hand: 2,
      next: { w: at(5), t: at(5), c: 'b', held: 0 },
      gone: 0,
    });
  });

  it('answers a bad answer for a time that is none', () => {
    for (const bad of ['', 'soon', '2026-01-02', '2026-13-01T00:00:00Z', '2026-01-02T00:00:00']) {
      expect(step(START, { created: [at(0), bad], next: null, capped: false })).toEqual({
        stop: 'bad_answer',
      });
    }
  });

  it('answers a bad answer for a time before w, before t or before the one above', () => {
    const stop = { stop: 'bad_answer' };
    expect(step(place({ w: at(5) }), answer([4, 6]))).toEqual(stop);
    expect(step(place({ w: at(1), t: at(5), c: 'a' }), answer([4], 'b'))).toEqual(stop);
    expect(step(START, answer([2, 3, 2], 'b'))).toEqual(stop);
  });

  it('gone: the first results of a new query without the minute w, in rules 2, 3 and 4', () => {
    const before = place({ w: at(3), held: 4 });
    expect(step(before, answer([5, 6]))).toEqual({
      hand: 2,
      next: null,
      gone: 4,
    });
    expect(step(before, answer([5, 6], 'b'))).toEqual({
      hand: 1,
      next: { w: at(6), t: null, c: null, held: 1 },
      gone: 4,
    });
    expect(step(before, answer([5, 5], 'b'))).toEqual({
      hand: 2,
      next: { w: at(3), t: at(5), c: 'b', held: 0 },
      gone: 4,
    });
    expect(step(before, answer([3, 6]))).toEqual({
      hand: 2,
      next: null,
      gone: 0,
    });
  });

  it('gone: counted after a page without results, never on a followed minute', () => {
    const empty = step(place({ w: at(3), held: 4 }), answer([], 'b'));
    const next = 'next' in empty ? empty.next : null;
    expect(next).toEqual({ w: at(3), t: null, c: 'b', held: 4 });
    expect(step(next ?? START, answer([5]))).toEqual({
      hand: 1,
      next: null,
      gone: 4,
    });
    expect(step(next ?? START, answer([]))).toEqual({
      hand: 0,
      next: null,
      gone: 4,
    });
    expect(step(place({ w: at(1), t: at(3), c: 'a', held: 4 }), answer([5]))).toEqual({
      hand: 1,
      next: null,
      gone: 0,
    });
  });
});

/** A seeded generator (mulberry32): a failure is found again by its seed. */
function random(seed: number): (below: number) => number {
  let state = seed;
  return (below) => {
    state = (state + 0x6d2b79f5) | 0;
    let x = Math.imul(state ^ (state >>> 15), state | 1);
    x ^= x + Math.imul(x ^ (x >>> 7), x | 61);
    return Math.floor((((x ^ (x >>> 14)) >>> 0) / 4294967296) * below);
  };
}

interface Row {
  id: number;
  minute: number;
  trashed: boolean;
}

/** Where a query stands: its own order among equal times, its last row and how many it gave. */
interface Cursor {
  salt: number;
  after: Row;
  given: number;
}

interface Made {
  rows: Row[];
  limit: number;
  /** The vendor says `capped` on every page of a cut query, or on its last one only. */
  everyPage: boolean;
}

const rank = (row: Row, salt: number): number => Math.imul(row.id ^ salt, 0x9e3779b1) >>> 0;
const order = (a: Row, b: Row, salt: number): number =>
  a.minute - b.minute || rank(a, salt) - rank(b, salt);

/** One page of the made-up vendor: a chain of cursors gives each row once, at most `limit`. */
function serve(
  table: Made,
  from: Place<Cursor>,
  size: number,
  salt: number,
): { page: Row[]; answer: Answer<Cursor> } {
  const cursor = from.c;
  const own = cursor?.salt ?? salt;
  const given = cursor?.given ?? 0;
  const start = from.w === null ? -Infinity : (Date.parse(from.w) - BASE) / 60_000;
  const left = table.rows
    .filter((row) => !row.trashed && row.minute >= start)
    .filter((row) => cursor === null || order(row, cursor.after, own) > 0)
    .sort((a, b) => order(a, b, own));
  const room = table.limit - given;
  const page = left.slice(0, Math.min(size, room));
  const cut = left.length > room;
  const lastRow = page.at(-1);
  const open = lastRow !== undefined && page.length < Math.min(left.length, room);
  const next = open ? { salt: own, after: lastRow, given: given + page.length } : null;
  return {
    page,
    answer: {
      created: page.map((row) => at(row.minute)),
      next,
      capped: cut && (table.everyPage || next === null),
    },
  };
}

interface Outcome {
  end: 'whole' | 'refused' | 'bad_answer';
  handed: number[];
  questions: number;
  restarts: number;
  /** All rows counted as held back and never come. */
  gone: number;
  /** The minute that was refused. */
  minute: string | null;
}

/** Carries the rule out; `ask` gives the page for a place, `bound` stops an endless read. */
function read<C>(
  ask: (place: Place<C>) => { page: Row[]; answer: Answer<C> },
  bound: () => number,
): Outcome {
  let now: Place<C> = { w: null, t: null, c: null, held: 0 };
  const handed: number[] = [];
  let restarts = 0;
  let gone = 0;
  for (let questions = 1; ; questions += 1) {
    if (questions > bound()) throw new Error('the read does not end');
    const { page, answer: got } = ask(now);
    const done: Step<C> = step(now, got);
    if ('stop' in done) {
      const minute = got.created.at(-1) ?? now.t;
      return { end: done.stop, handed, questions, restarts, gone, minute };
    }
    gone += done.gone;
    for (let i = 0; i < done.hand; i += 1) handed.push(page[i]?.id ?? -1);
    if (done.next === null) {
      return { end: 'whole', handed, questions, restarts, gone, minute: null };
    }
    if (done.next.c === null) restarts += 1;
    now = done.next;
  }
}

/** One made table, read while rows are trashed and made between the pages. */
function trial(rand: (below: number) => number): {
  end: Outcome['end'];
  restarts: number;
} {
  const rows: Row[] = [];
  let clock = 0;
  const make = (): void => {
    rows.push({ id: rows.length, minute: clock, trashed: false });
  };
  const count = rand(60);
  const spread = 1 + rand(8);
  for (let i = 0; i < count; i += 1) {
    if (rand(spread) === 0) clock += 1 + rand(3);
    make();
  }
  const table: Made = { rows, limit: 1 + rand(14), everyPage: rand(2) === 0 };
  const sizes = 1 + rand(table.limit + 3);
  const changes = rand(3) !== 0;
  const throughout = new Set(rows.map((row) => row.id));
  let toMake = changes ? 20 : 0;
  let empties = 6;

  const outcome = read<Cursor>(
    (now) => {
      if (changes) {
        for (let i = rand(3); i > 0 && rows.length > 0; i -= 1) {
          if (rand(2) === 0) {
            const row = rows[rand(rows.length)];
            if (row !== undefined) {
              row.trashed = true;
              throughout.delete(row.id);
            }
          } else if (toMake > 0) {
            toMake -= 1;
            if (rand(2) === 0) clock += 1;
            make();
          }
        }
      }
      // A page may hold nothing although more remain.
      if (empties > 0 && rand(10) === 0) {
        const more = serve(table, now, 1, rand(1000)).page.length > 0;
        if (more && now.c !== null) {
          empties -= 1;
          return {
            page: [],
            answer: { created: [], next: now.c, capped: false },
          };
        }
      }
      return serve(table, now, 1 + rand(sizes), rand(1_000_000));
    },
    // Each question hands a row on, starts at a later minute, or is one of the empty ones.
    () => rows.length + 2 * new Set(rows.map((row) => row.minute)).size + 8,
  );

  expect(outcome.end).not.toBe('bad_answer');
  expect(new Set(outcome.handed).size).toBe(outcome.handed.length);
  if (outcome.end === 'whole') {
    const got = new Set(outcome.handed);
    expect([...throughout].filter((id) => !got.has(id))).toEqual([]);
  } else {
    // The refused minute itself, not just any minute of the table, holds the limit.
    const full = rows.filter((row) => at(row.minute) === outcome.minute);
    expect(full.length).toBeGreaterThanOrEqual(table.limit);
  }
  // Only a trashed row can be held back and never come.
  expect(outcome.gone).toBeLessThanOrEqual(rows.filter((row) => row.trashed).length);
  return { end: outcome.end, restarts: outcome.restarts };
}

describe('generated', () => {
  const TABLES = 300;
  const run = (seed: number): void => {
    const rand = random(seed);
    let whole = 0;
    let refused = 0;
    let restarts = 0;
    for (let i = 0; i < TABLES; i += 1) {
      const done = trial(rand);
      if (done.end === 'whole') whole += 1;
      else refused += 1;
      restarts += done.restarts;
    }
    // The tables reach both ends and the new queries, so the checks above are not empty.
    expect(whole).toBeGreaterThan(TABLES / 4);
    expect(refused).toBeGreaterThan(TABLES / 20);
    expect(restarts).toBeGreaterThan(TABLES);
  };

  it('300 tables, seed 1', () => {
    run(1);
  });
  it('300 tables, seed 2', () => {
    run(2);
  });
  it('300 tables, seed 3', () => {
    run(3);
  });
  it('300 tables, seed 4', () => {
    run(4);
  });
  it('300 tables, seed 5', () => {
    run(5);
  });
  it('300 tables, seed 6', () => {
    run(6);
  });
  it('300 tables, seed 7', () => {
    run(7);
  });
  it('300 tables, seed 8', () => {
    run(8);
  });
});

describe('real size', () => {
  const LIMIT = 10_000;
  const PAGE = 100;
  /** Rows of other minutes beside the big one: not whole pages, so no boundary falls on it. */
  const OTHERS = 250;

  /** A still table with `size` rows of one minute, read at the vendor's real sizes. */
  function big(size: number, where: 'start' | 'middle' | 'end'): { rows: number; out: Outcome } {
    const rows: Row[] = [];
    const add = (count: number, minuteOf: (i: number) => number): void => {
      for (let i = 0; i < count; i += 1) {
        rows.push({ id: rows.length, minute: minuteOf(i), trashed: false });
      }
    };
    if (where !== 'start') add(OTHERS, (i) => Math.floor(i / 7));
    add(size, () => 100);
    if (where !== 'end') add(OTHERS, (i) => 200 + Math.floor(i / 7));
    // The rows stand in order, so a page is a slice and the cursor the place behind it.
    const firstAt = (w: string | null): number =>
      w === null ? 0 : rows.findIndex((row) => at(row.minute) >= w);
    const out = read<number>(
      (now) => {
        const begin = firstAt(now.w);
        const end = Math.min(rows.length, begin + LIMIT);
        const from = now.c ?? begin;
        const page = rows.slice(from, Math.min(from + PAGE, end));
        const next = from + page.length < end ? from + page.length : null;
        const capped = rows.length - begin > LIMIT;
        return {
          page,
          answer: { created: page.map((row) => at(row.minute)), next, capped },
        };
      },
      () => rows.length,
    );
    return { rows: rows.length, out };
  }

  const whole = (size: number, where: 'start' | 'middle' | 'end'): void => {
    const { rows, out } = big(size, where);
    expect(out.end).toBe('whole');
    expect(out.handed).toEqual(Array.from({ length: rows }, (_, id) => id));
  };
  const refused = (size: number, where: 'start' | 'middle' | 'end'): void => {
    expect(big(size, where).out.end).toBe('refused');
  };

  it('9,999 rows of one minute at the start are whole', () => {
    whole(9_999, 'start');
  });
  it('9,999 rows of one minute in the middle are whole', () => {
    whole(9_999, 'middle');
  });
  it('9,999 rows of one minute at the end are whole', () => {
    whole(9_999, 'end');
  });
  it('10,000 rows of one minute at the end are whole', () => {
    whole(10_000, 'end');
  });
  it('10,000 rows of one minute at the start are refused', () => {
    refused(10_000, 'start');
  });
  it('10,000 rows of one minute in the middle are refused', () => {
    refused(10_000, 'middle');
  });
  it('10,001 rows of one minute at the start are refused', () => {
    refused(10_001, 'start');
  });
  it('10,001 rows of one minute in the middle are refused', () => {
    refused(10_001, 'middle');
  });
  it('10,001 rows of one minute at the end are refused', () => {
    refused(10_001, 'end');
  });
});
