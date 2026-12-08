// The store of the nightly copies with its `file` driver: the keys of an ordinary day and of the
// first of a month, overwrite refused, deletion refused before the retain-until date and done
// after it, keys outside the rules refused (none leaves the folder), and latestCopy in each case.
import { readdirSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import {
  dailyKey,
  isComplete,
  keysFor,
  latestCopy,
  monthlyKey,
  openStore,
  RETENTION_DAYS,
} from '../store.mjs';
import { tempFolder } from './support.ts';

const DAY = 24 * 60 * 60 * 1000;
const cleanups: (() => void)[] = [];
afterEach(() => {
  for (const c of cleanups.splice(0)) c();
});

/** A store in a fresh folder with a clock the test moves. */
function fresh(start = '2026-12-07T02:00:00.000Z') {
  const { dir, remove } = tempFolder('store');
  cleanups.push(remove);
  const clock = { at: new Date(start) };
  const folder = join(dir, 'copies');
  const store = openStore(`file:${folder}`, { now: () => clock.at });
  return { store, clock, dir, folder };
}

async function code(p: Promise<unknown>): Promise<string> {
  try {
    await p;
  } catch (e) {
    return (e as { code?: string }).code ?? `no code: ${(e as Error).message}`;
  }
  return 'resolved';
}

/** A copy as the run writes it: the dump, then its sidecar. */
async function putCopy(
  store: ReturnType<typeof openStore>,
  key: string,
  takenAt: string,
  withSidecar = true,
) {
  await store.put(key, { body: `dump of ${key}` });
  if (withSidecar) {
    await store.put(`${key}.json`, { body: JSON.stringify({ version: 1, key, takenAt }) });
  }
}

describe('keys', () => {
  it('an ordinary day has the daily key only', () => {
    expect(keysFor('crm', new Date('2026-12-07T23:59:59Z'))).toEqual(['crm/daily/2026-12-07.dump']);
    expect(dailyKey('crm', new Date('2026-12-07T00:00:00Z'))).toBe('crm/daily/2026-12-07.dump');
  });

  it('the first of a month (UTC) has the daily and the monthly key', () => {
    expect(keysFor('crm', new Date('2026-12-01T00:30:00Z'))).toEqual([
      'crm/daily/2026-12-01.dump',
      'crm/monthly/2026-12.dump',
    ]);
    // 1 December in UTC+02:00 is still 30 November in UTC.
    expect(keysFor('crm', new Date('2026-12-01T01:00:00+02:00'))).toEqual([
      'crm/daily/2026-11-30.dump',
    ]);
    expect(monthlyKey('platform-1', new Date('2027-01-15T12:00:00Z'))).toBe(
      'platform-1/monthly/2027-01.dump',
    );
  });

  it('retention is 30 days for daily copies and 93 for monthly ones', () => {
    expect(RETENTION_DAYS).toEqual({ daily: 30, monthly: 93 });
  });
});

describe('the file driver', () => {
  it('writes, reads, lists and refuses to overwrite a key', async () => {
    const { store, clock, dir } = fresh();
    const key = 'crm/daily/2026-12-07.dump';
    const put = await store.put(key, { body: 'first' });
    expect(put).toEqual({
      key,
      size: 5,
      retainUntil: new Date(clock.at.getTime() + 30 * DAY),
    });
    expect(await code(store.put(key, { body: 'second' }))).toBe('KEY_EXISTS');
    const source = join(dir, 'source.dump');
    writeFileSync(source, 'third');
    expect(await code(store.put(key, { file: source }))).toBe('KEY_EXISTS');
    expect((await store.read(key)).toString()).toBe('first');
    expect(await store.head(key)).toEqual({ size: 5, retainUntil: put.retainUntil });

    await store.put('crm/monthly/2026-12.dump', { file: source });
    expect((await store.read('crm/monthly/2026-12.dump')).toString()).toBe('third');
    await store.put('erp/daily/2026-12-07.dump', { body: 'x' });
    expect(await store.list('crm/')).toEqual([
      'crm/daily/2026-12-07.dump',
      'crm/monthly/2026-12.dump',
    ]);
    expect(await store.list('crm/daily/')).toEqual(['crm/daily/2026-12-07.dump']);
    expect(await store.list()).toHaveLength(3);

    const copy = join(dir, 'copy.dump');
    await store.get(key, copy);
    expect(statSync(copy).mode & 0o777).toBe(0o600);
    expect(await code(store.get('crm/daily/2026-12-06.dump', copy))).toBe('NOT_FOUND');
    expect(await code(store.read('crm/daily/2026-12-06.dump'))).toBe('NOT_FOUND');
    expect(await store.head('crm/daily/2026-12-06.dump')).toBeNull();
  });

  it('refuses deletion before the retain-until date and deletes after it', async () => {
    const { store, clock } = fresh();
    const daily = 'crm/daily/2026-12-07.dump';
    const monthly = 'crm/monthly/2026-12.dump';
    await store.put(daily, { body: 'd' });
    await store.put(`${daily}.json`, { body: '{}' });
    await store.put(monthly, { body: 'm' });
    const start = clock.at.getTime();

    expect(await code(store.remove(daily))).toBe('RETAINED');
    clock.at = new Date(start + 30 * DAY - 1);
    expect(await code(store.remove(daily))).toBe('RETAINED');
    expect(await code(store.remove(`${daily}.json`))).toBe('RETAINED');
    clock.at = new Date(start + 30 * DAY);
    await store.remove(daily);
    await store.remove(`${daily}.json`);
    expect(await store.head(daily)).toBeNull();
    expect(await code(store.remove(daily))).toBe('NOT_FOUND');

    expect(await code(store.remove(monthly))).toBe('RETAINED');
    clock.at = new Date(start + 93 * DAY - 1);
    expect(await code(store.remove(monthly))).toBe('RETAINED');
    clock.at = new Date(start + 93 * DAY);
    await store.remove(monthly);
    expect(await store.list()).toEqual([]);
  });

  it('refuses keys outside the rules, and none leaves the folder', async () => {
    const { store, dir, folder } = fresh();
    const bad = [
      '../outside/daily/2026-12-07.dump',
      'crm/daily/../../../outside.dump',
      'crm/daily/2026-12-07.dump/../../x',
      '/etc/daily/2026-12-07.dump',
      'Crm/daily/2026-12-07.dump',
      '-crm/daily/2026-12-07.dump',
      'crm/weekly/2026-12-07.dump',
      'crm/daily/2026-13-01.dump',
      'crm/daily/2026-02-30.dump',
      'crm/monthly/2026-12-01.dump',
      'crm/daily/2026-12-07.sql',
      'crm/daily/2026-12-07.dump.retain',
      'crm/daily/2026-12-07.dump.json.json',
      '',
    ];
    for (const key of bad) {
      expect(await code(store.put(key, { body: 'x' })), key).toBe('BAD_KEY');
      expect(await code(store.read(key)), key).toBe('BAD_KEY');
      expect(await code(store.head(key)), key).toBe('BAD_KEY');
      expect(await code(store.remove(key)), key).toBe('BAD_KEY');
      expect(await code(store.get(key, join(dir, 'out'))), key).toBe('BAD_KEY');
    }
    for (const prefix of ['../', 'crm/../..', '/', 'crm/daily/..']) {
      expect(await code(store.list(prefix)), prefix).toBe('BAD_KEY');
    }
    for (const name of ['../x', 'Crm', 'a/b', '', 'crm.dump']) {
      expect(() => keysFor(name, new Date()), name).toThrow(
        expect.objectContaining({ code: 'BAD_KEY' }),
      );
    }
    expect(() => keysFor('crm', new Date('nonsense'))).toThrow(
      expect.objectContaining({ code: 'BAD_KEY' }),
    );
    // Nothing was written, inside or next to the folder.
    expect(readdirSync(dir)).toEqual([]);
    expect(() => readdirSync(folder)).toThrow();
  });

  it('refuses an unknown driver', () => {
    for (const spec of ['ftp://host/x', 'nothing', '', 'toString:x', '__proto__:x']) {
      expect(() => openStore(spec), spec).toThrow(
        expect.objectContaining({ code: 'UNKNOWN_DRIVER' }),
      );
    }
  });

  it('a copy is complete only with its sidecar', async () => {
    const { store } = fresh();
    const key = 'crm/daily/2026-12-07.dump';
    expect(await isComplete(store, key)).toBe(false);
    await store.put(key, { body: 'd' });
    expect(await isComplete(store, key)).toBe(false);
    await store.put(`${key}.json`, { body: '{}' });
    expect(await isComplete(store, key)).toBe(true);
  });
});

describe('latestCopy', () => {
  it('without a date: the newest complete daily copy', async () => {
    const { store } = fresh();
    await putCopy(store, 'crm/daily/2026-12-05.dump', '2026-12-05T02:00:00.000Z');
    await putCopy(store, 'crm/daily/2026-12-06.dump', '2026-12-06T02:00:00.000Z');
    // Today's run stopped before the sidecar: never taken for a copy.
    await putCopy(store, 'crm/daily/2026-12-07.dump', '2026-12-07T02:00:00.000Z', false);
    await putCopy(store, 'crm/monthly/2026-12.dump', '2026-12-01T02:00:00.000Z');
    await putCopy(store, 'other/daily/2026-12-07.dump', '2026-12-07T02:00:00.000Z');
    const found = await latestCopy(store, 'crm');
    expect(found?.key).toBe('crm/daily/2026-12-06.dump');
    expect(found?.sidecar).toEqual({
      version: 1,
      key: 'crm/daily/2026-12-06.dump',
      takenAt: '2026-12-06T02:00:00.000Z',
    });
    expect(await latestCopy(store, 'nobody')).toBeNull();
  });

  it('without a date, when no daily copy is left: the newest complete monthly copy', async () => {
    const { store, clock } = fresh('2026-10-01T02:00:00.000Z');
    await putCopy(store, 'crm/daily/2026-10-01.dump', '2026-10-01T02:00:00.000Z');
    await putCopy(store, 'crm/monthly/2026-10.dump', '2026-10-01T02:00:00.000Z');
    clock.at = new Date('2026-11-01T02:00:00.000Z');
    await putCopy(store, 'crm/monthly/2026-11.dump', '2026-11-01T02:00:00.000Z');
    await store.put('crm/monthly/2026-12.dump', { body: 'no sidecar' });
    clock.at = new Date('2026-12-07T02:00:00.000Z');
    await store.remove('crm/daily/2026-10-01.dump');
    await store.remove('crm/daily/2026-10-01.dump.json');
    expect((await latestCopy(store, 'crm'))?.key).toBe('crm/monthly/2026-11.dump');
  });

  it('with a day: that day, or the monthly copy of that month taken that day', async () => {
    const { store, clock } = fresh('2026-11-01T02:00:00.000Z');
    await putCopy(store, 'crm/daily/2026-11-01.dump', '2026-11-01T02:00:00.000Z');
    await putCopy(store, 'crm/monthly/2026-11.dump', '2026-11-01T02:00:00.000Z');
    clock.at = new Date('2026-11-02T02:00:00.000Z');
    await putCopy(store, 'crm/daily/2026-11-02.dump', '2026-11-02T02:00:00.000Z');
    // A monthly copy written late (on the 2nd, after a failed night): not the copy of the 1st.
    await putCopy(store, 'crm/monthly/2026-12.dump', '2026-12-02T02:00:00.000Z');

    expect((await latestCopy(store, 'crm', '2026-11-01'))?.key).toBe('crm/daily/2026-11-01.dump');
    expect((await latestCopy(store, 'crm', '2026-11-02'))?.key).toBe('crm/daily/2026-11-02.dump');
    expect(await latestCopy(store, 'crm', '2026-11-03')).toBeNull();

    clock.at = new Date('2026-12-15T02:00:00.000Z');
    await store.remove('crm/daily/2026-11-01.dump');
    await store.remove('crm/daily/2026-11-01.dump.json');
    const monthly = await latestCopy(store, 'crm', '2026-11-01');
    expect(monthly?.key).toBe('crm/monthly/2026-11.dump');
    expect(monthly?.sidecar.takenAt).toBe('2026-11-01T02:00:00.000Z');
    expect(await latestCopy(store, 'crm', '2026-12-01')).toBeNull();
    expect(await code(latestCopy(store, 'crm', '2026-11-31'))).toBe('BAD_KEY');
  });

  it('with a month: the monthly copy of that month', async () => {
    const { store } = fresh('2026-11-01T02:00:00.000Z');
    await putCopy(store, 'crm/daily/2026-11-01.dump', '2026-11-01T02:00:00.000Z');
    await putCopy(store, 'crm/monthly/2026-11.dump', '2026-11-01T02:00:00.000Z');
    expect((await latestCopy(store, 'crm', '2026-11'))?.key).toBe('crm/monthly/2026-11.dump');
    expect(await latestCopy(store, 'crm', '2026-10')).toBeNull();
    expect(await code(latestCopy(store, 'crm', '2026-13'))).toBe('BAD_KEY');
  });
});
