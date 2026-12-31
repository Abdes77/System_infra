// What `scratchDatabases` leaves and takes: a slow drop never holds a file's hook up, a drop that
// fails is said, and only databases of the same prefix that a killed run left are swept.
import { randomBytes } from 'node:crypto';
import { afterAll, describe, expect, it } from 'vitest';
import { dropDatabase } from '../../../../tools/db/lib.mjs';
import { dropWithin, leftBehind, psql, SCRATCH_TIMEOUT_MS, scratchDatabases } from './scratch.ts';

const own = `erp_scratchtest_${randomBytes(3).toString('hex')}_`;
const made: string[] = [];
const make = (name: string): string => {
  psql(`create database "${name}"`);
  made.push(name);
  return name;
};
const exists = (name: string): boolean =>
  psql(`select count(*) from pg_database where datname = '${name}'`) === '1';
const aged = (hours: number): string =>
  `${own}${Math.floor(Date.now() / 1000) - hours * 3600}_${randomBytes(4).toString('hex')}`;

afterAll(async () => {
  for (const name of made) await dropDatabase(name);
}, SCRATCH_TIMEOUT_MS);

describe('the scratch databases of a test file', () => {
  it('a drop that outlasts the wait goes on without the hook, whatever becomes of it', async () => {
    let fail = (_: Error) => {};
    const begun: string[] = [];
    const slow = (name: string) => {
      begun.push(name);
      return new Promise<void>((_, reject) => {
        fail = reject;
      });
    };
    // Every drop is begun before the wait, none waits for the one before it.
    await dropWithin(['one', 'two'], 20, slow);
    expect(begun).toEqual(['one', 'two']);
    // Nobody listens any more: a late failure ends no process.
    fail(new Error('too late'));
    await new Promise((resolve) => setImmediate(resolve));
  });

  it(
    'waits for a drop that ends within the wait, and says one that fails',
    async () => {
      const name = make(aged(0));
      await dropWithin([name], 60_000);
      expect(exists(name)).toBe(false);
      const failing = () => Promise.reject(new Error('cannot drop it'));
      await expect(dropWithin(['x'], 60_000, failing)).rejects.toThrow('cannot drop it');
    },
    SCRATCH_TIMEOUT_MS,
  );

  it(
    'names what a killed run of the same file left hours ago, and nothing else',
    () => {
      const old = make(aged(3));
      make(aged(1));
      make(`${own}x_${Math.floor(Date.now() / 1000) - 3 * 3600}_0123abcd`);
      expect(leftBehind(own)).toEqual([old]);
    },
    SCRATCH_TIMEOUT_MS,
  );
});

// The hook belongs to the block that called `scratchDatabases`: it has run when the next one starts.
const hooked = `erp_scratchtest_${randomBytes(3).toString('hex')}_`;
const ofHook: string[] = [];
describe('a file that makes scratch databases', () => {
  const dbs = scratchDatabases(hooked);
  it(
    'makes one with a client in it, beside one a killed run left',
    async () => {
      const db = dbs.create();
      const old = `${hooked}${Math.floor(Date.now() / 1000) - 3 * 3600}_0123abcd`;
      ofHook.push(db.name, make(old));
      await db.connect()`select 1`;
      expect(ofHook.map(exists)).toEqual([true, true]);
    },
    SCRATCH_TIMEOUT_MS,
  );
});

describe('after that file', () => {
  it(
    'both are gone',
    async () => {
      expect(ofHook).toHaveLength(2);
      await expect
        .poll(() => ofHook.map(exists), { timeout: 60_000, interval: 200 })
        .toEqual([false, false]);
    },
    SCRATCH_TIMEOUT_MS,
  );
});
