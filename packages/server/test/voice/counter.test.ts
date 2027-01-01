// A person's daily sum of seconds (TAS3S03a, Q46.75): an amount is added as a whole or not at all,
// or filled up to the limit, exactly, however many calls come at once. The counting of single
// calls, which every present caller uses, stays as it was.
import { describe, expect, it } from 'vitest';
import { countDailyKey, fillDailyKey } from '../../src/ai-limit.ts';
import { keyUuid } from '../../src/auth/adapter.ts';
import { sql, unique } from '../auth/support.ts';

const LIMIT = 1800;
const NOW = new Date();
const TODAY = NOW.toISOString().slice(0, 10);
const newKey = () => unique('voice-test:');

const rowsOf = async (key: string, day = TODAY): Promise<{ id: string; value: string }[]> => {
  const identifier = `rate-limit:${key}:${day}`;
  const rows = await sql('select id, value from auth.verification where identifier = $1', [
    identifier,
  ]);
  return rows as { id: string; value: string }[];
};
/** The sum stored for a key; null without a row. */
const stored = async (key: string, day = TODAY): Promise<number | null> => {
  const rows = await rowsOf(key, day);
  expect(rows.length).toBeLessThanOrEqual(1);
  return rows[0] ? Number(rows[0].value) : null;
};
const atOnce = <T>(n: number, call: (i: number) => Promise<T>): Promise<T[]> =>
  Promise.all(Array.from({ length: n }, (_, i) => call(i)));
const yes = (answers: boolean[]) => answers.filter(Boolean).length;

describe('countDailyKey with an amount', () => {
  it('40 calls at once of 110 with limit 1,800: 16 allowed, 1,760 stored', async () => {
    const key = newKey();
    const answers = await atOnce(40, () => countDailyKey(key, LIMIT, NOW, 110));
    expect(yes(answers)).toBe(16);
    expect(await stored(key)).toBe(1760);
  });

  it('reaches the limit to the last second and not one more', async () => {
    const key = newKey();
    expect(await countDailyKey(key, LIMIT, NOW, 1799)).toBe(true);
    expect(await countDailyKey(key, LIMIT, NOW, 2)).toBe(false);
    expect(await stored(key)).toBe(1799);
    expect(await fillDailyKey(key, LIMIT, 1, NOW)).toEqual({ added: 1, used: 1800 });
    expect(await countDailyKey(key, LIMIT, NOW, 2)).toBe(false);
    expect(await stored(key)).toBe(1800);
  });

  it('a refused call leaves the stored value as it was, also at the same moment as others', async () => {
    const key = newKey();
    expect(await countDailyKey(key, 100, NOW, 60)).toBe(true);
    expect(yes(await atOnce(20, () => countDailyKey(key, 100, NOW, 50)))).toBe(0);
    expect(await stored(key)).toBe(60);
    // 50 never fits, 40 fits once: whatever the order, the sum is exactly 100.
    const mixed = await atOnce(30, (i) => countDailyKey(key, 100, NOW, i === 15 ? 40 : 50));
    expect(mixed.map((ok, i) => (ok ? i : -1)).filter((i) => i >= 0)).toEqual([15]);
    expect(await stored(key)).toBe(100);
  });

  it('a refused first call stores no row', async () => {
    const key = newKey();
    expect(await countDailyKey(key, 100, NOW, 101)).toBe(false);
    expect(await countDailyKey(key, 0, NOW, 2)).toBe(false);
    expect(await stored(key)).toBeNull();
  });

  it('a limit larger than any sum is no error', async () => {
    const key = newKey();
    expect(await countDailyKey(key, Number.MAX_SAFE_INTEGER, NOW, 3600)).toBe(true);
    expect(await stored(key)).toBe(3600);
  });

  it('starts again when the window of the row is over', async () => {
    const key = newKey();
    expect(await countDailyKey(key, 100, NOW, 90)).toBe(true);
    await sql(
      `update auth.verification set expires_at = now() - interval '1 second' where identifier = $1`,
      [`rate-limit:${key}:${TODAY}`],
    );
    expect(await countDailyKey(key, 100, NOW, 80)).toBe(true);
    expect(await stored(key)).toBe(80);
  });
});

describe('fillDailyKey', () => {
  it('40 at once store exactly 1,800, and what they added sums to it', async () => {
    const key = newKey();
    const answers = await atOnce(40, () => fillDailyKey(key, LIMIT, 110, NOW));
    expect(answers.reduce((sum, a) => sum + a.added, 0)).toBe(1800);
    expect(await stored(key)).toBe(1800);
    // One after the other: 16 whole ones, one of the 40 left, then nothing.
    expect(answers.map((a) => a.added).sort((a, b) => b - a)).toEqual([
      ...Array(16).fill(110),
      40,
      ...Array(23).fill(0),
    ]);
    for (const a of answers) expect(a.used % 110 === 0 || a.used === 1800).toBe(true);
  });

  it('filling and counting share one sum, at the same moment too', async () => {
    const key = newKey();
    const added = await atOnce(40, async (i) =>
      i % 2
        ? (await fillDailyKey(key, LIMIT, 70, NOW)).added
        : (await countDailyKey(key, LIMIT, NOW, 110))
          ? 110
          : 0,
    );
    expect(added.reduce((a, b) => a + b, 0)).toBe(1800);
    expect(await stored(key)).toBe(1800);
  });

  it('answers what was added and the sum after it', async () => {
    const key = newKey();
    expect(await fillDailyKey(key, 100, 60, NOW)).toEqual({ added: 60, used: 60 });
    expect(await fillDailyKey(key, 100, 60, NOW)).toEqual({ added: 40, used: 100 });
    expect(await fillDailyKey(key, 100, 60, NOW)).toEqual({ added: 0, used: 100 });
    // A limit lowered during the day takes nothing away.
    expect(await fillDailyKey(key, 50, 1, NOW)).toEqual({ added: 0, used: 100 });
  });
});

describe('whose sum it is', () => {
  it('another key and another day have their own', async () => {
    const [a, b] = [newKey(), newKey()];
    const other = new Date('2031-05-06T23:59:59.999Z');
    expect(await countDailyKey(a, 100, NOW, 100)).toBe(true);
    expect(await countDailyKey(b, 100, NOW, 70)).toBe(true);
    expect(await countDailyKey(a, 100, other, 80)).toBe(true);
    expect(await fillDailyKey(a, 100, 5, new Date('2031-05-07T00:00:00Z'))).toEqual({
      added: 5,
      used: 5,
    });
    expect(await stored(a)).toBe(100);
    expect(await stored(b)).toBe(70);
    expect(await stored(a, '2031-05-06')).toBe(80);
    expect(await stored(a, '2031-05-07')).toBe(5);
  });

  it('a key is a text, not a pattern', async () => {
    const key = newKey();
    expect(await countDailyKey(key, 100, NOW, 100)).toBe(true);
    const near = [key.toUpperCase(), key.slice(0, -1), `${key.slice(0, -1)}%`, `${key}' or '1'='1`];
    for (const other of near) {
      expect(await fillDailyKey(other, 100, 7, NOW), other).toEqual({ added: 7, used: 7 });
    }
    expect(await stored(key)).toBe(100);
  });
});

describe('the amount', () => {
  it.each([0, -1, 1.5, 3601, Number.NaN, Number.POSITIVE_INFINITY])(
    '%s is a RangeError and stores nothing',
    async (amount) => {
      const key = newKey();
      await expect(countDailyKey(key, LIMIT, NOW, amount)).rejects.toThrow(RangeError);
      await expect(fillDailyKey(key, LIMIT, amount, NOW)).rejects.toThrow(RangeError);
      expect(await stored(key)).toBeNull();
    },
  );
});

describe('calls with two or three arguments', () => {
  it('count one call each on the row they always had, a refused one included', async () => {
    const key = newKey();
    const answers: boolean[] = [];
    for (let i = 0; i < 5; i++) answers.push(await countDailyKey(key, 3, NOW));
    expect(answers).toEqual([true, true, true, false, false]);
    expect(await rowsOf(key)).toEqual([{ id: keyUuid(`rate-limit:${key}:${TODAY}`), value: '5' }]);
    // An amount of 1 is the same call.
    expect(await countDailyKey(key, 6, NOW, 1)).toBe(true);
    expect(await countDailyKey(key, 6, NOW, 1)).toBe(false);
    expect(await stored(key)).toBe(7);
  });

  it('take today without a date', async () => {
    const key = newKey();
    const days = [new Date().toISOString().slice(0, 10)];
    expect(await countDailyKey(key, 1)).toBe(true);
    days.push(new Date().toISOString().slice(0, 10));
    const sums = await Promise.all([...new Set(days)].map((day) => stored(key, day)));
    expect(sums.filter((n) => n !== null)).toEqual([1]);
  });

  it('40 at once with limit 16: 16 allowed, all 40 counted', async () => {
    const key = newKey();
    expect(yes(await atOnce(40, () => countDailyKey(key, 16, NOW)))).toBe(16);
    expect(await stored(key)).toBe(40);
  });
});
