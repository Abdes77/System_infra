// @vitest-environment node
// Q41.1586 and Q41.1591: what the fixtures of `readState` and `setRun` do not show, and the schedule
// `setRun` and `setGroupTotal` share, over 2,000 generated inputs each.
import { describe, expect, it } from 'vitest';
import { LINKEDIN_NOTES, linkedinAds, wire } from '../src/index.ts';
import type { WireContext, WireRequest } from '../src/wire.ts';
import { BASE_CONTEXT } from './fixtures.ts';
import { mulberry32 } from './random.ts';

const { readState, setGroupTotal, setRun } = linkedinAds;

const ID = '140000001';
const GROUP = '610000001';
const API = 'https://api.linkedin.com/rest/adAccounts/510000001/';
const NOW = Date.parse(BASE_CONTEXT.now);
const PAST = Date.parse('2026-12-01T09:30:00.123Z');
const RUN = { adGroupId: ID, startAt: PAST, endDay: '2027-01-10', startAgain: false };
const TOTAL = { campaignId: GROUP, startAt: PAST, endDay: '2027-01-10', totalMinor: 300_000 };

const setOf = (request: WireRequest) => JSON.parse(String(request.body)).patch.$set;
const responseOf = (status: number, body: unknown = '') => ({
  status,
  headers: {},
  body: new TextEncoder().encode(typeof body === 'string' ? body : JSON.stringify(body)),
});
const UNREADABLE = { ok: false, error: { class: 'unknown', code: 'unreadable' } };

describe('readState', () => {
  const ASKED = { kind: 'ad_group', id: ID } as const;
  const OBJECT = { id: 140000001, status: 'ACTIVE', runSchedule: { start: PAST, end: NOW } };
  const read = (change: object, input: Parameters<typeof readState.build>[1] = ASKED) =>
    readState.parse(BASE_CONTEXT, input, responseOf(200, { ...OBJECT, ...change }));

  it.each(['ad', 'keyword', 'constructor', undefined])('refuses the kind %s', (kind) => {
    const input = { kind, id: ID } as never;
    expect(() => readState.build(BASE_CONTEXT, input)).toThrow(TypeError);
    for (const status of [200, 404]) {
      const answer = readState.parse(BASE_CONTEXT, input, responseOf(status, OBJECT));
      expect(answer).toMatchObject(UNREADABLE);
    }
  });

  it.each(['', `urn:li:sponsoredCampaign:${ID}`, '1/../2', null])('refuses the id %s', (id) => {
    for (const kind of ['campaign', 'ad_group'] as const) {
      expect(() => readState.build(BASE_CONTEXT, { kind, id: id as string })).toThrow(TypeError);
    }
  });

  it.each([
    ...['ACTIVE', 'PAUSED', 'ARCHIVED', 'COMPLETED', 'CANCELED', 'CANCELLED', 'DRAFT', 'REMOVED'],
    ...['PENDING_DELETION', 'A_WORD_NOBODY_KNOWS', 'A', 'A'.repeat(40)],
  ])('gives the word %s as LinkedIn writes it, and nothing else', (status) => {
    const value = { id: ID, word: status, startAt: PAST, endAt: NOW };
    expect(read({ status, name: 'x' })).toStrictEqual({ ok: true, value });
  });

  it.each([
    ...[undefined, null, '', 'active', 'Active', ' ACTIVE', 'ACTIVE\n', '_ACTIVE', 'ACTIVE2'],
    ...['A'.repeat(41), 'ACTIVE PAUSED', 1, true, ['ACTIVE'], {}],
  ])('cannot read the word %j', (status) => {
    expect(read({ status })).toMatchObject(UNREADABLE);
  });

  it.each<[string, unknown, number | null, number | null]>([
    ['no schedule', undefined, null, null],
    ['a schedule that is null', null, null, null],
    ['an empty schedule', {}, null, null],
    ['no end', { start: PAST }, PAST, null],
    ['an end that is null', { start: PAST, end: null }, PAST, null],
    ['no start', { end: NOW }, null, NOW],
    ['the end of the page, in the year 2282', { start: 1, end: 9876543210123 }, 1, 9876543210123],
  ])('reads %s', (_, runSchedule, startAt, endAt) => {
    const value = { id: ID, word: 'ACTIVE', startAt, endAt };
    expect(read({ runSchedule })).toStrictEqual({ ok: true, value });
  });

  it.each([0, -1, 1.5, 2 ** 53, 1e300, '', '1799625600000', true, [], {}, [NOW]])(
    'never reads %j in the schedule as "none"',
    (wrong) => {
      expect(read({ runSchedule: { start: PAST, end: wrong } })).toMatchObject(UNREADABLE);
      expect(read({ runSchedule: { start: wrong, end: NOW } })).toMatchObject(UNREADABLE);
    },
  );

  it.each([0, '', 'none', false, [], [PAST, NOW]])('cannot read the schedule %j', (runSchedule) => {
    expect(read({ runSchedule })).toMatchObject(UNREADABLE);
  });

  it('takes the id as a number, a text or a URN of the kind, and refuses another', () => {
    for (const id of [140000001, ID, `urn:li:sponsoredCampaign:${ID}`]) {
      expect(read({ id })).toMatchObject({ ok: true, value: { id: ID } });
    }
    const others = [140000002, undefined, null, `0${ID}`, `urn:li:sponsoredCampaignGroup:${ID}`];
    for (const id of others) expect(read({ id })).toMatchObject(UNREADABLE);
    const group = { kind: 'campaign', id: ID } as const;
    expect(read({ id: `urn:li:sponsoredCampaign:${ID}` }, group)).toMatchObject(UNREADABLE);
    expect(read({ id: `urn:li:sponsoredCampaignGroup:${ID}` }, group)).toMatchObject({ ok: true });
  });

  it('is null only at 404', () => {
    for (let status = 100; status < 600; status += 1) {
      const answer = readState.parse(BASE_CONTEXT, ASKED, responseOf(status));
      if (status === 404) expect(answer).toStrictEqual({ ok: true, value: null });
      else expect(answer.ok, `${status}`).toBe(false);
    }
  });
});

/** Schedules that both must refuse. */
const REFUSED: [string, Partial<WireContext>, object][] = [
  ...[null, undefined, 0, -1, 0.5, Number.NaN, Number.POSITIVE_INFINITY, 2 ** 53, `${PAST}`].map(
    (startAt): [string, object, object] => [`the start ${startAt}`, {}, { startAt }],
  ),
  ...[null, undefined, '', '2027-02-30', '2027-1-10', '2027-01-10T00:00:00Z', '9999-12-31'].map(
    (endDay): [string, object, object] => [`the end day ${endDay}`, {}, { endDay }],
  ),
  ['an end before the start', {}, { startAt: Date.parse('2027-02-01T00:00:00Z') }],
  ['an end at the start', {}, { startAt: Date.parse('2027-01-11T00:00:00Z') }],
  ['an end before now', {}, { endDay: '2026-12-19' }],
  ['an end at this instant', { now: '2027-01-11T00:00:00.000Z' }, {}],
  ['a clock without its zone', { now: '2026-12-21T10:00:00.000' }, {}],
  ['an account that is no number', { accountId: '1/../2' }, {}],
];
const WRONG_IDS = ['', '1/../2', '1,2', `urn:li:sponsoredAccount:999`, null, undefined];

describe('setRun', () => {
  it('sends a start that has passed unchanged, and the end of the last day', () => {
    const request = setRun.build(BASE_CONTEXT, RUN);
    expect(request.url).toBe(`${API}adCampaigns/${ID}`);
    const end = Date.parse('2027-01-11T00:00:00.000Z');
    expect(JSON.parse(String(request.body))).toStrictEqual({
      patch: { $set: { runSchedule: { start: PAST, end } } },
    });
    const later = NOW + 86_400_123;
    expect(setOf(setRun.build(BASE_CONTEXT, { ...RUN, startAt: later })).runSchedule).toStrictEqual(
      { start: later, end },
    );
  });

  it('takes today as the last day: it runs in full', () => {
    const { runSchedule } = setOf(setRun.build(BASE_CONTEXT, { ...RUN, endDay: '2026-12-21' }));
    expect(runSchedule.end).toBe(Date.parse('2026-12-22T00:00:00.000Z'));
  });

  it('sends a status only with `startAgain: true`', () => {
    const still = setRun.build(BASE_CONTEXT, RUN);
    expect(Object.keys(setOf(still))).toEqual(['runSchedule']);
    expect(String(still.body)).not.toMatch(/status|ACTIVE/);
    const again = setOf(setRun.build(BASE_CONTEXT, { ...RUN, startAgain: true }));
    expect(again).toStrictEqual({ ...setOf(still), status: 'ACTIVE' });
  });

  it('says in its note that a later end can start spending without `startAgain` too', () => {
    expect(LINKEDIN_NOTES.setRun?.note).toContain('a later end alone may bring back an ad group');
  });

  it.each([undefined, null, 'true', 'false', 1, 0, {}])('refuses startAgain %j', (startAgain) => {
    const input = { ...RUN, startAgain } as never;
    expect(() => setRun.build(BASE_CONTEXT, input)).toThrow(TypeError);
  });

  it.each(REFUSED)('refuses %s', (_, ctx, change) => {
    for (const startAgain of [false, true]) {
      const input = { ...RUN, startAgain, ...change };
      expect(() => setRun.build({ ...BASE_CONTEXT, ...ctx }, input)).toThrow(TypeError);
    }
  });

  it.each(WRONG_IDS)('refuses the id %s', (adGroupId) => {
    const input = { ...RUN, adGroupId } as never;
    expect(() => setRun.build(BASE_CONTEXT, input)).toThrow(TypeError);
  });
});

describe('the schedule of setGroupTotal', () => {
  it.each(REFUSED)('refuses %s', (_, ctx, change) => {
    const input = { ...TOTAL, ...change };
    expect(() => setGroupTotal.build({ ...BASE_CONTEXT, ...ctx }, input)).toThrow(TypeError);
  });

  it.each(WRONG_IDS)('refuses the id %s', (campaignId) => {
    const input = { ...TOTAL, campaignId } as never;
    expect(() => setGroupTotal.build(BASE_CONTEXT, input)).toThrow(TypeError);
  });

  it('is the one of setRun', () => {
    const { runSchedule } = setOf(setGroupTotal.build(BASE_CONTEXT, TOTAL));
    expect(runSchedule).toStrictEqual(setOf(setRun.build(BASE_CONTEXT, RUN)).runSchedule);
  });
});

describe('the answer to setRun and setGroupTotal', () => {
  it.each([
    ['setRun', ID, (r: ReturnType<typeof responseOf>) => setRun.parse(BASE_CONTEXT, RUN, r)],
    [
      'setGroupTotal',
      GROUP,
      (r: ReturnType<typeof responseOf>) => setGroupTotal.parse(BASE_CONTEXT, TOTAL, r),
    ],
  ] as const)('%s: only 204 is ok, and only a refusal changed nothing', (_, id, parse) => {
    expect(parse(responseOf(204))).toStrictEqual({ ok: true, value: { id } });
    for (let status = 100; status < 600; status += 1) {
      if (status === 204) continue;
      const certain = status >= 400 && status < 500 && status !== 408;
      const outcome = certain ? 'not_applied' : 'unknown';
      for (const body of ['', { id, status: 204 }]) {
        const answer = parse(responseOf(status, body));
        expect(answer, `${status}`).toMatchObject({ ok: false, error: { outcome } });
      }
    }
  });

  it('is an error, not an exception, also without an input', () => {
    for (const { parse } of [setRun, setGroupTotal]) {
      expect(parse(BASE_CONTEXT, undefined as never, responseOf(204))).toMatchObject(UNREADABLE);
      expect(parse(BASE_CONTEXT, RUN as never, undefined as never)).toMatchObject(UNREADABLE);
    }
  });
});

describe('the account of the three', () => {
  const requests = (ctx: WireContext, id: string) => [
    readState.build(ctx, { kind: 'campaign', id }),
    readState.build(ctx, { kind: 'ad_group', id }),
    setRun.build(ctx, { ...RUN, adGroupId: id }),
    setRun.build(ctx, { ...RUN, adGroupId: id, startAgain: true }),
    setGroupTotal.build(ctx, { ...TOTAL, campaignId: id }),
  ];

  it('is the one of the context, also with the id of an object or an account elsewhere', () => {
    for (const accountId of ['510000001', '999']) {
      // Here `999` is an id of the input that is the number of another account.
      for (const id of [ID, '999', '510000001']) {
        for (const request of requests({ ...BASE_CONTEXT, accountId }, id)) {
          expect(wire.accountOf(request)).toBe(accountId);
          expect(request.url).toMatch(new RegExp(`/adAccounts/${accountId}/[A-Za-z]+/${id}$`));
        }
      }
    }
  });
});

// ---------- 2,000 generated inputs ----------

const DAY = 86_400_000;
const isoDay = (ms: number) => new Date(ms).toISOString().slice(0, 10);

function maker(seed: number) {
  const random = mulberry32(seed);
  const below = (n: number) => Math.floor(random() * n);
  const pick = <T>(from: readonly T[]): T => from[below(from.length)] as T;
  /** Mostly a right value, now and then a wrong one. */
  const mostly = (right: () => unknown, wrong: readonly unknown[]) =>
    random() < 0.93 ? right() : pick(wrong);
  return () => {
    // Every third now is a midnight, where an end can fall on it exactly.
    const now = NOW + (random() < 0.33 ? 14 * 3_600_000 : below(900 * DAY));
    const at = random() < 0.2 ? pick([now, now - (now % DAY), now - (now % DAY) + DAY]) : null;
    return {
      ctx: { ...BASE_CONTEXT, accountId: `${1 + below(1e9)}`, now: new Date(now).toISOString() },
      now,
      id: mostly(() => `${1 + below(1e9)}`, ['', 'x', '1/2', 7, null]),
      startAt: mostly(
        () => at ?? now + below(120 * DAY) - 90 * DAY,
        [null, 0, -1, 0.5, Number.NaN, 2 ** 60, 'x', `${now}`, 9e15],
      ),
      endDay: mostly(
        () => isoDay(now + (below(60) - 10) * DAY),
        ['', '2027-02-30', '2027-1-1', null, '9999-12-31', '0000-01-01', 'x', now],
      ),
      startAgain: mostly(() => random() < 0.5, [undefined, null, 'true', 1]),
      totalMinor: mostly(() => 1 + below(1e9), [0, -1, 0.5, null, '5', 2 ** 53, Number.NaN]),
    };
  };
}
type Made = ReturnType<ReturnType<typeof maker>>;

/** What must come out, worked out in another way than in `src`; null when the input is refused. */
function wanted({ now, id, startAt, endDay }: Made): { start: number; end: number } | null {
  if (typeof id !== 'string' || !/^[0-9]+$/.test(id)) return null;
  if (typeof startAt !== 'number' || !Number.isSafeInteger(startAt) || startAt < 1) return null;
  const [, y, m, d] = /^([0-9]{4})-([0-9]{2})-([0-9]{2})$/.exec(String(endDay)) ?? [];
  if (y === undefined || Number(y) < 100 || endDay === '9999-12-31') return null;
  if (isoDay(Date.UTC(Number(y), Number(m) - 1, Number(d))) !== endDay) return null;
  const end = Date.UTC(Number(y), Number(m) - 1, Number(d) + 1);
  return end > startAt && end > now ? { start: startAt, end } : null;
}

describe('2,000 generated inputs', () => {
  it.each([
    {
      name: 'setRun',
      build: ({ ctx, id, ...made }: Made) => setRun.build(ctx, { ...made, adGroupId: id } as never),
      others: ({ startAgain }: Made) =>
        typeof startAgain !== 'boolean' ? null : startAgain ? { status: 'ACTIVE' } : {},
    },
    {
      name: 'setGroupTotal',
      build: ({ ctx, id, ...made }: Made) =>
        setGroupTotal.build(ctx, { ...made, campaignId: id } as never),
      others: ({ totalMinor: n }: Made) =>
        typeof n === 'number' && Number.isSafeInteger(n) && n > 0
          ? {
              totalBudget: {
                amount: `${Math.floor(n / 100)}.${`${n % 100}`.padStart(2, '0')}`,
                currencyCode: 'USD',
              },
            }
          : null,
    },
  ])('of $name: a TypeError, or exactly what was asked', ({ build, others }) => {
    const make = maker(41_1586);
    let sent = 0;
    for (let i = 0; i < 2_000; i += 1) {
      const made = make();
      const runSchedule = wanted(made);
      const more = others(made);
      const said = JSON.stringify(made);
      if (runSchedule === null || more === null) {
        expect(() => build(made), said).toThrow(TypeError);
        continue;
      }
      sent += 1;
      const request = build(made);
      const { start, end } = setOf(request).runSchedule;
      expect(start, said).toBe(made.startAt);
      expect(end > start && end > made.now, said).toBe(true);
      expect(JSON.parse(String(request.body)), said).toStrictEqual({
        patch: { $set: { runSchedule, ...more } },
      });
      expect(wire.accountOf(request), said).toBe(made.ctx.accountId);
    }
    // Both ways are tried often.
    expect(sent).toBeGreaterThan(800);
    expect(sent).toBeLessThan(1_800);
  });
});
