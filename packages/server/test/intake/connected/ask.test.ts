// Asking a source for a list, page by page (src/intake/connected/ask.ts): at its pace, again after a
// refusal, and to an end, whatever the vendor gives. The connection is one of the source kit, the
// lists are made up here; the time is a number that moves by what `askPage` says.
import { closeConnections } from '@erp/db/testing';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import {
  type AskedPage,
  type Asking,
  askAccount,
  askPage,
  firstAsking,
  type Listed,
} from '../../../src/intake/connected/ask.ts';
import { jsonOf, READ_MAX, stateOf } from '../../../src/intake/connected/state.ts';
import {
  type IntakeSource,
  type OpenSource,
  openSource,
  type ReadState,
  readSlice,
  SOURCE_LIMITS,
  type SourceErrorCode,
} from '../../../src/intake/sources/index.ts';
import { sample, sampleFake } from '../sources/fakes/sample.ts';
import { faults, kitClock, prepareKit, type StartedSource, startSource } from '../sources/kit.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
let s: StartedSource;
beforeAll(async () => {
  await prepareKit();
  s = await startSource(sample, sampleFake);
}, 60_000);
afterAll(async () => {
  await s?.close();
  await closeConnections();
  vi.resetModules();
});

const LISTS: readonly Listed[] = ['objects', 'fields', 'pipelines', 'users', 'files'];
const PACE = { ...sample.pace, maxCalls: 2, minIntervalMs: 1_500 };
const START = Date.parse('2026-12-30T08:00:00.000Z');
const HOUR = 3_600;
const at = (seconds: number): Date => new Date(START + seconds * 1_000);
const isoAt = (seconds: number): string => at(seconds).toISOString();

/** What the vendor gives for the cursor of a question: the next cursor, or the code of a refusal. */
type Vendor = (cursor: string | null) => { next: string | null } | { code: SourceErrorCode };

/** The sample with every list answered by `vendor`, opened; the cursors it was asked with. */
async function listing(vendor: Vendor, pace: Partial<IntakeSource['pace']> = {}) {
  const asked: (string | null)[] = [];
  const answer = async (_ctx: unknown, { cursor }: { cursor: string | null }) => {
    asked.push(cursor);
    const said = vendor(cursor);
    if ('code' in said) return { ok: false, code: said.code } as never;
    const notices = [{ code: 'left_out', count: asked.length }];
    return { ok: true, value: { items: [], cursor: said.next, notices } } as never;
  };
  const lists = Object.fromEntries(LISTS.map((what) => [what, answer]));
  const source = { ...sample, ...lists, pace: { ...PACE, ...pace } } as IntakeSource;
  const { connectionId, features } = s;
  const opened = await openSource(s.db, s.actor, { connectionId, source, features });
  if (!opened.ok) throw new Error(`openSource answers ${opened.code}`);
  const open: OpenSource = opened.value;
  return {
    asked,
    page: (what: Listed, place: Asking, now: Date) =>
      askPage(open, source, what, { params: {}, object: 'people' }, place, now),
  };
}
type Listing = Awaited<ReturnType<typeof listing>>;

/** Asks until the list ends: its last answer, the pages and the waits after a refusal. */
async function walk(l: Listing, what: Listed = 'objects', from: Asking = firstAsking) {
  let [place, seconds, pages] = [from, 0, 0];
  const waits: number[] = [];
  for (;;) {
    const got: AskedPage<unknown> = await l.page(what, place, at(seconds));
    if (got.state === 'page') pages += 1;
    if (got.state === 'wait') {
      if (got.code !== undefined) waits.push(got.afterSeconds);
      seconds += got.afterSeconds;
    }
    if (got.state === 'stopped' || got.next === null) return { got, pages, waits, seconds };
    place = got.next;
  }
}

describe('askPage', () => {
  it('paced: the next page waits for all calls of the one before, and is not asked for earlier', async () => {
    const l = await listing((cursor) => ({ next: cursor === null ? 'b' : null }));
    for (const what of LISTS) {
      l.asked.length = 0;
      const first = await l.page(what, firstAsking, at(0));
      const next = { ...firstAsking, cursor: 'b', kept: 'b', pages: 1, notBefore: isoAt(3) };
      const notices = [{ code: 'left_out', count: 1 }];
      expect(first).toEqual({ state: 'page', items: [], notices, next });
      expect(await l.page(what, next, at(0.5))).toEqual({ state: 'wait', next, afterSeconds: 3 });
      expect(await l.page(what, next, at(2.999))).toEqual({ state: 'wait', next, afterSeconds: 1 });
      expect(l.asked).toEqual([null]);
      expect(await l.page(what, next, at(3))).toMatchObject({ state: 'page', next: null });
      expect(l.asked).toEqual([null, 'b']);
    }
  });

  it('paced: a source without a pace is asked at once', async () => {
    const l = await listing(() => ({ next: 'b' }), { minIntervalMs: 0 });
    const got = await l.page('objects', firstAsking, at(0));
    expect(got).toMatchObject({ next: { cursor: 'b', notBefore: null } });
  });

  it('refused: asked again from the same place after 30, 60, 120 s and more; a page ends the count', async () => {
    let refusals = 3;
    const l = await listing((cursor) => {
      if (cursor === 'b' && refusals > 0) {
        refusals -= 1;
        return { code: refusals === 1 ? 'unavailable' : 'rate_limited' };
      }
      return { next: cursor === null ? 'b' : 'c' };
    });
    let place: Asking = { ...firstAsking, cursor: 'b', kept: 'b', pages: 1 };
    let seconds = 0;
    for (const [i, code] of (['rate_limited', 'unavailable', 'rate_limited'] as const).entries()) {
      const got = await l.page('users', place, at(seconds));
      if (got.state !== 'wait') throw new Error(got.state);
      const least = 30 * 2 ** i;
      expect(got.code).toBe(code);
      expect(got.afterSeconds).toBeGreaterThanOrEqual(least);
      expect(got.afterSeconds).toBeLessThanOrEqual(least * 1.1);
      const notBefore = isoAt(seconds + got.afterSeconds);
      expect(got.next).toEqual({ ...place, tries: i + 1, firstRefusedAt: isoAt(0), notBefore });
      place = got.next;
      // Too early: no call, and the refusals stand as they were.
      const calls = l.asked.length;
      expect(await l.page('users', place, at(seconds + 1))).toMatchObject({
        state: 'wait',
        next: place,
      });
      expect(l.asked).toHaveLength(calls);
      seconds += got.afterSeconds;
    }
    expect(await l.page('users', place, at(seconds))).toMatchObject({
      state: 'page',
      next: { cursor: 'c', pages: 2, tries: 0, firstRefusedAt: null },
    });
  });

  it.each([
    ['rate_limited', 'quota_spent'],
    ['unavailable', 'unavailable'],
  ] as const)('refused: for good with %s it ends with %s after a day', async (code, end) => {
    const l = await listing(() => ({ code }));
    const { got, waits, seconds } = await walk(l);
    expect(got).toEqual({ state: 'stopped', code: end });
    expect(seconds).toBeGreaterThanOrEqual(24 * HOUR);
    expect(seconds).toBeLessThan(26 * HOUR);
    expect(waits.length).toBeLessThan(40);
    expect(l.asked).toHaveLength(waits.length + 1);
  });

  it('refused: a wait is never shorter than the pace', async () => {
    const l = await listing(() => ({ code: 'rate_limited' }), { minIntervalMs: 60_000 });
    expect(await l.page('files', firstAsking, at(0))).toMatchObject({
      state: 'wait',
      afterSeconds: 120,
      next: { notBefore: isoAt(120) },
    });
  });

  it('refused: any other code is answered as it is, at once', async () => {
    const codes = [
      'cursor_expired',
      'signed_out',
      'not_allowed',
      'too_large',
      'bad_answer',
    ] as const;
    for (const code of codes) {
      const l = await listing(() => ({ code }));
      const place = { ...firstAsking, cursor: 'b', kept: 'b', pages: 1 };
      expect(await l.page('objects', place, at(0))).toEqual({ state: 'stopped', code });
    }
  });

  /** Pages `1` to `runIn`, then a circle of `length` cursors. */
  const circle =
    (length: number, runIn = 0): Vendor =>
    (cursor) => {
      const n = Number(cursor ?? 0);
      return { next: String(n + 1 >= runIn + length + 1 ? runIn + 1 : n + 1) };
    };

  it('bounded: the cursor just used is a bad answer', async () => {
    const { got, pages } = await walk(await listing(circle(1)));
    expect(got).toEqual({ state: 'stopped', code: 'bad_answer' });
    expect(pages).toBe(1);
  });

  it.each([
    [2, 0],
    [3, 0],
    [2, 9],
    [3, 100],
    [57, 5],
  ])(
    'bounded: %i cursors that take turns after %i others are a bad answer',
    async (length, runIn) => {
      const { got, pages } = await walk(await listing(circle(length, runIn)), 'users');
      expect(got).toEqual({ state: 'stopped', code: 'bad_answer' });
      expect(pages).toBeGreaterThanOrEqual(length + runIn);
      expect(pages).toBeLessThanOrEqual(3 * (length + runIn));
    },
  );

  it('bounded: the last page a list may have is good; one with a place after it has too many', async () => {
    const most = READ_MAX.listPages.fields;
    const upTo = (last: number): Vendor => {
      return (cursor) => ({
        next: Number(cursor ?? 0) + 1 === last ? null : `${Number(cursor ?? 0) + 1}`,
      });
    };
    const honest = await listing(upTo(most));
    expect(await walk(honest, 'fields')).toMatchObject({ got: { state: 'page' }, pages: most });
    const endless = await listing(upTo(most + 1));
    const { got, pages } = await walk(endless, 'fields');
    expect(got).toEqual({ state: 'stopped', code: 'too_many_items' });
    expect(pages).toBe(most);
    expect(endless.asked).toHaveLength(most);
  }, 60_000);

  it('bounded: every list has its own number of pages, held before the vendor is asked', async () => {
    const l = await listing(() => ({ next: null }));
    for (const what of LISTS) {
      const place = { ...firstAsking, cursor: 'x', kept: 'y', pages: READ_MAX.listPages[what] };
      const tooMany = { state: 'stopped', code: 'too_many_items' };
      expect(await l.page(what, place, at(0))).toEqual(tooMany);
      expect(l.asked).toEqual([]);
      const last = { ...place, pages: place.pages - 1 };
      expect(await l.page(what, last, at(0))).toMatchObject({ state: 'page', next: null });
      l.asked.length = 0;
    }
  });

  it('bounded: a time that no page left behind starts the list anew, without a call', async () => {
    const l = await listing(() => ({ next: null }));
    const day = SOURCE_LIMITS.waitMs / 1_000;
    const refused = { ...firstAsking, tries: 1, firstRefusedAt: isoAt(0) };
    for (const place of [
      { ...firstAsking, notBefore: isoAt(day + HOUR + 1) },
      { ...firstAsking, notBefore: 'soon' },
      { ...refused, firstRefusedAt: isoAt(HOUR + 1) },
    ]) {
      const got = await l.page('objects', place, at(0));
      expect(got).toEqual({ state: 'stopped', code: 'cursor_expired' });
    }
    expect(l.asked).toEqual([]);
    // The clock of another worker may be a little ahead.
    const ahead = { ...refused, firstRefusedAt: isoAt(HOUR) };
    expect(await l.page('objects', ahead, at(0))).toMatchObject({ state: 'page' });
  });

  it('asks the source itself, through the connection', async () => {
    const got = await askPage(
      await s.open(),
      sample,
      'objects',
      { params: {} },
      firstAsking,
      at(0),
    );
    if (got.state !== 'page') throw new Error(got.state);
    expect(got.items.map(({ key }) => key)).toEqual(
      expect.arrayContaining([sampleFake.objects[0]?.key]),
    );
  });
});

describe('askAccount', () => {
  it('answers the account, or the code of the refusal', async () => {
    const open = await s.open();
    expect(await askAccount(open, sample)).toEqual({ ok: true, value: sampleFake.account });
    s.fault = () => ({ status: 401, headers: {}, body: '{}' });
    expect(await askAccount(open, sample)).toEqual({ ok: false, code: 'signed_out' });
    s.fault = null;
  });

  it('refuses another source than the opened one, as askPage does', async () => {
    const open = await s.open();
    const other = { ...sample, key: 'other' };
    expect(() => askAccount(open, other)).toThrow(TypeError);
    const page = askPage(open, other, 'objects', { params: {} }, firstAsking, at(0));
    await expect(page).rejects.toThrow(TypeError);
  });
});

describe('the place of a read', () => {
  it('round trip: takes every state the runner hands on, as it is', async () => {
    const read: ReadState[] = [];
    for (const { key } of sampleFake.objects) {
      const { end } = await s.drive(key, {
        cut: true,
        afterPage: ({ state }) => {
          if (state !== null) read.push(state);
        },
      });
      read.push(end.read);
    }
    // One the vendor refuses, and one that is over.
    for (const status of [429, 401]) {
      s.fault = faults.status(status);
      const q = { object: 'people', fields: [], params: {}, since: null, state: null };
      const got = await readSlice(await s.open(), q, { clock: kitClock(), onPage: async () => {} });
      s.fault = null;
      read.push(got.read);
    }
    expect(read.some(({ cursor }) => cursor !== null)).toBe(true);
    expect(read.some(({ done }) => done)).toBe(true);
    expect(read.some(({ mark }) => mark !== null)).toBe(true);
    expect(read.some(({ refusals }) => refusals !== null)).toBe(true);

    for (const one of read) {
      const { progress, place } = stateOf({}, {});
      progress.order = ['people'];
      progress.objects.people = { state: 'reading', rows: 0, gone: 0, restarts: 0, notices: {} };
      place.now = {
        object: 'people',
        part: 'rows',
        startedAt: isoAt(0),
        from: null,
        asking: firstAsking,
        read: one,
        size: null,
        staged: 0,
        failures: 0,
        seq: 0,
      };
      const saved = jsonOf({ progress, place });
      expect(stateOf(saved.progress, saved.cursor).place.now).toMatchObject({ read: one });
    }
  });
});
