// Totals a caller hands in, for a test whose results the engine does not measure itself.
import type { VersionKey } from '@erp/experiments';
import { expect } from 'vitest';
import {
  evenly,
  type FigureStory,
  type FiguresHome,
  goal,
  type HandedRow,
  having,
  money,
  type ShortRow,
  totalsAre,
} from './home.ts';

type PutHome = FiguresHome & Required<Pick<FiguresHome, 'put'>>;

const story = (id: string, title: string, tell: (home: PutHome) => Promise<void>): FigureStory => ({
  id,
  group: 'handed',
  title,
  run: (home) => tell(having(home, 'put')),
});

/** `n` units of which `hits` have the value 1, so that sum, squares and hits are one number. */
const shares = (version: VersionKey, n: number, hits: number, stage = 1): HandedRow => ({
  goal: 'clicked',
  stage,
  version,
  n,
  sum: hits,
  squares: hits,
  hits,
});
/** `n` units that each paid `each`. */
const paid = (version: VersionKey, n: number, each: number, key = 'paid'): HandedRow => ({
  goal: key,
  stage: 1,
  version,
  n,
  sum: n * each,
  squares: n * each * each,
  hits: n,
});
/** As `totalsAre` tells it. */
const told = (source: string, r: HandedRow): ShortRow => [
  r.goal,
  r.stage,
  r.version,
  source,
  r.n,
  r.sum,
  r.squares,
  r.hits,
];

const openOutside = (home: FiguresHome): Promise<string> =>
  home.open({
    ...evenly,
    goals: [goal('clicked'), money('paid', { role: 'guard' })],
    units: [],
    delivery: 'outside',
  });

export const HANDED: readonly FigureStory[] = [
  story(
    'FS08',
    'two sources stand side by side; an equal seq sets the rows again, a lower one changes nothing',
    async (home) => {
      const id = await openOutside(home);
      const other = shares('a', 7, 3);
      await home.put(id, { source: 'ads', seq: 5, rows: [shares('a', 100, 10)] });
      await home.put(id, { source: 'shop', seq: 1, rows: [other] });
      await totalsAre(home, id, [told('ads', shares('a', 100, 10)), told('shop', other)]);

      // The same number again: set, not added.
      await home.put(id, { source: 'ads', seq: 5, rows: [shares('a', 120, 11)] });
      await totalsAre(home, id, [told('ads', shares('a', 120, 11)), told('shop', other)]);

      // A lower one comes too late. That is no error.
      await home.put(id, { source: 'ads', seq: 4, rows: [shares('a', 90, 9)] });
      await totalsAre(home, id, [told('ads', shares('a', 120, 11)), told('shop', other)]);

      // Each source has its own numbers: 2 is a step for one, whatever the other one has reached.
      const newer = shares('a', 8, 4);
      await home.put(id, { source: 'shop', seq: 2, rows: [newer] });
      await home.put(id, { source: 'ads', seq: 6, rows: [shares('a', 130, 12)] });
      await totalsAre(home, id, [told('ads', shares('a', 130, 12)), told('shop', newer)]);
    },
  ),

  story('FS09', 'one row that cannot be refuses all that were handed in with it', async (home) => {
    const id = await openOutside(home);
    const good = [shares('a', 100, 10), paid('a', 4, 500), paid('a', 4, 600, 'paid:uncut')];
    await home.put(id, { source: 'ads', seq: 1, rows: good });
    const before = good.map((row) => told('ads', row));

    const wrong: Record<string, HandedRow[]> = {
      'an amount without its second total': [paid('b', 4, 500)],
      'an amount whose second total is of another version': [
        paid('b', 4, 500),
        paid('a', 4, 500, 'paid:uncut'),
      ],
      'a goal the test does not have': [{ ...shares('b', 10, 1), goal: 'other' }],
      'a second total of a goal that is no amount': [
        { ...shares('b', 10, 1), goal: 'clicked:uncut' },
      ],
      // Only units the engine keeps itself can be missing.
      'missing units': [{ ...shares('b', 10, 0), goal: 'clicked:missing' }],
      'a stage the test does not have': [shares('b', 10, 1, 2)],
      'a version the test does not have': [shares('c', 10, 1)],
    };
    const refused = async (what: string, source: string, rows: HandedRow[]) => {
      const [answer] = await Promise.allSettled([home.put(id, { source, seq: 9, rows })]);
      expect(answer.status, what).toBe('rejected');
      const { code } = (answer as PromiseRejectedResult).reason as { code?: unknown };
      // A code of the engine, in words; not the number of an error of the database.
      expect(code, what).toMatch(/^[a-z][a-z_]+$/);
      await totalsAre(home, id, before);
    };
    for (const [what, rows] of Object.entries(wrong)) {
      await refused(what, 'ads', [shares('a', 200, 20), ...rows]);
    }
    await refused('the source of the engine itself', 'units', [shares('a', 200, 20)]);

    // The 9 of the refused ones was not kept either: 2 is still the next number.
    await home.put(id, { source: 'ads', seq: 2, rows: [shares('b', 50, 5)] });
    await totalsAre(home, id, [told('ads', shares('b', 50, 5))]);
  }),

  story('FS10', 'what a source leaves out the next time is gone', async (home) => {
    const id = await openOutside(home);
    const other = shares('b', 7, 3);
    await home.put(id, { source: 'shop', seq: 1, rows: [other] });
    await home.put(id, {
      source: 'ads',
      seq: 1,
      rows: [
        shares('a', 100, 10),
        shares('b', 100, 12),
        paid('b', 4, 500),
        paid('b', 4, 600, 'paid:uncut'),
      ],
    });
    await home.put(id, { source: 'ads', seq: 2, rows: [shares('b', 140, 15)] });
    // One row of the four is left, with its new figures; the other source has what it had.
    await totalsAre(home, id, [told('ads', shares('b', 140, 15)), told('shop', other)]);
  }),
];
