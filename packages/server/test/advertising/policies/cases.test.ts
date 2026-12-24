// The cases of the pace are the specification of the steps that build it. This file checks the cases
// themselves: exact members and types of every function's arguments and answer, and that every
// function, line, row and answer the spec names has its cases.
import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import { attackCase, type BaseCase, cases, type PaceVerdictCase } from './cases/cases.ts';

const minor = z.int().nonnegative();
const id = z.string().min(1);
const instant = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/)
  .refine((s) => Number.isFinite(Date.parse(s)) && new Date(s).toISOString() === s);
const day = z.iso.date();
const flag = z.boolean();

const item = z.strictObject({
  id,
  active: flag,
  dailyMinor: minor,
  lastRaiseAt: instant.nullable(),
});
const pace = z.strictObject({
  now: instant,
  fullDailyMinor: minor,
  firstActiveAt: instant.nullable(),
  items: z.array(item),
  sumAgoMinor: minor,
  idle: flag,
});
const sum = z.strictObject({ at: instant, minor });
const sums = z.array(sum);
const campaign = z.strictObject({ id, dailyMinor: minor });

const named = { id: z.string().regex(/^[A-Z]+-\d+$/), title: id, why: z.string().regex(/\S/) };
const call = <A extends z.ZodType, R extends z.ZodType>(
  fn: string,
  args: A,
  answer: R,
  more = {},
) => z.strictObject({ ...named, fn: z.literal(fn), args, expect: answer, ...more });
const free = { step: z.literal('TADPS04a') };

const SHAPES = {
  pace: z.discriminatedUnion('fn', [
    call(
      'fullDaily',
      z.tuple([z.strictObject({ platform: z.literal('google'), limitMinor: minor, today: day })]),
      minor,
      { step: z.literal('TADPS05b') },
    ),
    call('slowStartUntil', z.tuple([pace]), instant.nullable(), free),
    call('mostAccount', z.tuple([pace]), minor, free),
    call('mostDaily', z.tuple([pace, id]), minor, free),
    call('mayRun', z.tuple([pace, campaign]), flag, free),
    call(
      'splitLimits',
      z.tuple([
        z.strictObject({
          totalMinor: minor,
          accounts: z.array(
            z.strictObject({
              id,
              share: z.number().nonnegative(),
              floorMinor: minor,
              lockedMinor: minor.nullable(),
            }),
          ),
        }),
      ]),
      z.record(id, minor).nullable(),
      free,
    ),
  ]),
  'pace-state': z.strictObject({
    ...named,
    rows: z.strictObject({
      now: instant,
      today: day,
      fullDailyMinor: minor,
      firstActiveAt: instant.nullable(),
      campaigns: z.array(
        z.strictObject({
          id,
          ours: flag,
          active: flag,
          heldBySafety: flag,
          dailyMinor: minor.nullable(),
          endDay: day.nullable(),
        }),
      ),
      changes: z.array(
        z.strictObject({
          campaignId: id,
          to: z.union([
            z.strictObject({ active: flag }),
            z.strictObject({ dailyMinor: minor }),
            z.strictObject({ endDay: day.nullable() }),
          ]),
          state: z.enum(['in_flight', 'applied']),
          sentAt: instant,
          raise: flag,
        }),
      ),
      sums,
    }),
    expect: z.strictObject({ known: flag, pace, settled: z.array(item), runningMinor: minor }),
  }),
  'pace-sums': z.discriminatedUnion('fn', [
    call('sumAgo', z.tuple([sums, instant]), z.strictObject({ sumAgoMinor: minor, idle: flag })),
    call('withSum', z.tuple([sums, sum, instant]), sums),
    call('paceAt', z.tuple([pace, sums, instant]), pace),
  ]),
  'pace-verdict': z.strictObject({
    ...named,
    question: z.strictObject({
      action: z.discriminatedUnion('kind', [
        z.strictObject({ kind: z.literal('budget'), campaignId: id, toMinor: minor }),
        z.strictObject({ kind: z.literal('start'), campaignId: id }),
        z.strictObject({ kind: z.literal('end_day'), campaignId: id, wasPast: flag }),
        z.strictObject({ kind: z.literal('other') }),
      ]),
      basis: z.enum(['plan', 'policy', 'staff', 'undo', 'test', 'runner', 'safety']),
      presentMinor: minor,
      pace,
      settled: z.array(item),
      sums,
      overtaken: flag,
      rule: z
        .strictObject({
          on: flag,
          ageDays: z.int().nonnegative(),
          set: z.strictObject({ decided: z.int(), inForce: z.int() }),
          tenantRule: z.strictObject({
            decided: z.int().nullable(),
            inForce: z.int().nullable(),
          }),
        })
        .nullable(),
    }),
    expect: z.discriminatedUnion('answer', [
      z.strictObject({ answer: z.literal('go_on') }),
      z.strictObject({ answer: z.literal('waiting'), until: instant }),
      z.strictObject({
        answer: z.literal('refused'),
        pace: z.enum(['raise_too_large', 'start_too_large']),
        largestMinor: minor,
      }),
      z.strictObject({
        answer: z.literal('cancelled'),
        reason: z.enum(['rules_off', 'rules_changed', 'stale_decision', 'overtaken']),
      }),
    ]),
  }),
  'pace-launch': z.strictObject({
    ...named,
    launch: z.strictObject({ pace, sums, after: z.array(campaign) }),
    expect: z
      .strictObject({
        code: z.literal('pace_too_large'),
        campaigns: z.array(z.strictObject({ id, wantedMinor: minor, largestMinor: minor })),
        until: instant.nullable(),
      })
      .nullable(),
  }),
};
const LEAST = {
  pace: 25,
  'pace-state': 20,
  'pace-sums': 15,
  'pace-verdict': 40,
  'pace-launch': 8,
};
const NAMES = Object.keys(SHAPES) as (keyof typeof SHAPES)[];

const HOUR = 3_600_000;
const plus = (at: string, ms: number) => new Date(Date.parse(at) + ms).toISOString();
const json = (value: unknown) => JSON.stringify(value);
/** Every case that a condition of the brief names: one at least, else the title of the condition is reported. */
function occur<C extends BaseCase>(list: C[], wanted: Record<string, (c: C) => boolean>) {
  const missing = Object.keys(wanted).filter((title) => !list.some(wanted[title] as never));
  expect(missing).toEqual([]);
}

/** Every copy of `value` with one member of one object taken out, renamed, added or of another type. */
function* spoilt(value: unknown, whole = (v: unknown): unknown => v): Generator<[string, unknown]> {
  if (Array.isArray(value)) {
    for (const [i, v] of value.entries()) {
      yield* spoilt(v, (x) => whole(value.map((y, j) => (i === j ? x : y))));
    }
  } else if (value !== null && typeof value === 'object') {
    const members = Object.entries(value);
    yield ['one more member', whole({ ...value, surplus: 1 })];
    for (const [name, v] of members) {
      const others = Object.fromEntries(members.filter(([n]) => n !== name));
      yield [`without ${name}`, whole(others)];
      yield [`${name} misspelt`, whole({ ...others, [`${name}x`]: v })];
      yield [`${name} of another type`, whole({ ...value, [name]: { other: true } })];
      yield* spoilt(v, (x) => whole({ ...value, [name]: x }));
    }
  }
}

describe('the case files', () => {
  it('have ids that are unique in all files', () => {
    const ids = NAMES.flatMap((name) => cases(name).map((c) => c.id));
    expect(ids.filter((x, i) => ids.indexOf(x) !== i)).toEqual([]);
  });

  it.each(NAMES)('%s: enough cases, each with exactly the members and types', (name) => {
    const list = cases(name);
    expect(list.length).toBeGreaterThanOrEqual(LEAST[name]);
    for (const c of list) {
      const read = SHAPES[name].safeParse(c);
      expect(read.success ? '' : `${c.id}: ${z.prettifyError(read.error)}`).toBe('');
    }
  });

  it.each(NAMES)('%s: a missing, extra, misspelt or wrong member is found', (name) => {
    // One case of each function, or of each kind of question and answer, is enough.
    const kinds = new Map<string, unknown>();
    for (const c of cases(name)) {
      const { fn, question } = c as { fn?: string; question?: PaceVerdictCase['question'] };
      const answer = (c.expect as { answer?: string } | null)?.answer;
      const kind = json([
        fn,
        question?.action.kind,
        question?.rule === null,
        answer,
        c.expect === null,
      ]);
      if (!kinds.has(kind)) kinds.set(kind, c);
    }
    const passed: string[] = [];
    let tried = 0;
    for (const c of kinds.values()) {
      // The answer of `splitLimits` has the ids of the accounts as members; the last test compares them.
      const { fn, args } = c as { fn?: string; args?: unknown };
      const copies =
        fn === 'splitLimits' ? spoilt(args, (x) => ({ ...(c as object), args: x })) : spoilt(c);
      for (const [what, bad] of copies) {
        tried += 1;
        if (SHAPES[name].safeParse(bad).success) passed.push(`${(c as BaseCase).id}: ${what}`);
      }
    }
    expect(tried).toBeGreaterThan(20);
    expect(passed).toEqual([]);
  });

  it('are read afresh, and an unknown name or id throws', () => {
    const list = cases('pace');
    const { length } = list;
    list.pop();
    expect(cases('pace')).toHaveLength(length);
    expect(() => cases('nothing')).toThrow('nothing');
    expect(() => cases('../cases/pace')).toThrow('pace');
    const unknown = 'A-0';
    expect(() => attackCase(unknown)).toThrow();
  });
});

describe('what the cases cover', () => {
  it('pace: every function, and every line of Q41.1303 with its numbers', () => {
    const list = cases('pace');
    const at = (c: (typeof list)[number]) =>
      c.fn === 'splitLimits' || c.fn === 'fullDaily' ? null : c.args[0];
    /** How long ago the first start was, and the raise of the campaign asked about. */
    const since = (c: (typeof list)[number], from: string | null | undefined) =>
      from ? Date.parse(at(c)?.now ?? '') - Date.parse(from) : null;
    const raised = (c: (typeof list)[number]) =>
      c.fn === 'mostDaily'
        ? since(c, c.args[0].items.find((x) => x.id === c.args[1])?.lastRaiseAt)
        : null;
    /** Does `dailyMinor` run beside `running`, with `sumAgo` 48 hours ago? */
    const runs =
      (dailyMinor: number, running: number, sumAgo: number, idle: boolean, answer: boolean) =>
      (c: (typeof list)[number]) =>
        c.fn === 'mayRun' &&
        c.args[1].dailyMinor === dailyMinor &&
        c.args[0].items.reduce(
          (n, x) => n + (x.active && x.id !== c.args[1].id ? x.dailyMinor : 0),
          0,
        ) === running &&
        c.args[0].sumAgoMinor === sumAgo &&
        c.args[0].idle === idle &&
        c.expect === answer;
    const splits = (c: (typeof list)[number]) => (c.fn === 'splitLimits' ? c.args[0].accounts : []);
    occur(list, {
      '1: 60,000 at Google': (c) =>
        c.fn === 'fullDaily' && c.args[0].limitMinor === 60_000 && c.expect === 1714,
      '2: never active': (c) => c.fn === 'slowStartUntil' && c.args[0].firstActiveAt === null,
      '2: the last second, until': (c) =>
        c.fn === 'slowStartUntil' &&
        since(c, c.args[0].firstActiveAt) === 168 * HOUR - 1000 &&
        c.expect !== null,
      '2: the slow start is over, until': (c) =>
        c.fn === 'slowStartUntil' &&
        since(c, c.args[0].firstActiveAt) === 168 * HOUR &&
        c.expect === null,
      '2: the last second': (c) =>
        c.fn === 'mostAccount' &&
        since(c, c.args[0].firstActiveAt) === 168 * HOUR - 1000 &&
        c.expect === 857,
      '2: the slow start is over': (c) =>
        c.fn === 'mostAccount' &&
        since(c, c.args[0].firstActiveAt) === 168 * HOUR &&
        c.expect === 1020,
      '2: idle, 1.2 times is the smaller': (c) =>
        c.fn === 'mostAccount' && c.args[0].idle && c.expect === 1200,
      '2: idle, the half is the smaller': (c) =>
        c.fn === 'mostAccount' &&
        c.args[0].idle &&
        c.args[0].sumAgoMinor === 1000 &&
        c.expect === 857,
      '2: no sum is known': (c) =>
        c.fn === 'mostAccount' &&
        c.args[0].firstActiveAt !== null &&
        c.args[0].sumAgoMinor === 0 &&
        c.expect === 857,
      '3: 47 h 59 min 59 s': (c) => raised(c) === 48 * HOUR - 1000,
      '3: 48 h': (c) => raised(c) === 48 * HOUR,
      '3: a budget of 0': (c) => c.fn === 'mostDaily' && c.expect === 0,
      '4: may run': (c) => c.fn === 'mayRun' && c.expect,
      '4: may not run': (c) => c.fn === 'mayRun' && !c.expect,
      '4: counts already, and is above the bound': (c) =>
        c.fn === 'mayRun' &&
        c.expect &&
        c.args[1].dailyMinor === 900 &&
        c.args[0].items[0]?.active === true,
      '4: counts already, asked with more than it has': (c) =>
        c.fn === 'mayRun' &&
        !c.expect &&
        c.args[0].items.some(
          (x) => x.id === c.args[1].id && x.active && x.dailyMinor < c.args[1].dailyMinor,
        ),
      '5: a tie': (c) =>
        c.fn === 'splitLimits' &&
        c.args[0].totalMinor === 101 &&
        json(c.expect) === '{"a":51,"b":50}',
      '5: a floor': (c) => splits(c).some((x) => x.floorMinor > 0) && c.expect !== null,
      '5: a lock': (c) => splits(c).some((x) => x.lockedMinor !== null) && c.expect !== null,
      '5: null': (c) => c.fn === 'splitLimits' && c.expect === null,
      '6: two of 850 with a start in flight': (c) => runs(850, 850, 0, true, false)(c),
      '6: two of 850 with a pause in flight': (c) => runs(850, 850, 850, false, false)(c),
      '7: 1,714 for 1,000': runs(1714, 0, 1000, false, false),
      '7: 1,200 for 1,000': runs(1200, 0, 1000, false, true),
      '7: two days later 1,440': runs(1440, 0, 1200, false, true),
      '7: two days later 1,441': runs(1441, 0, 1200, false, false),
      '7: the first of ten': runs(200, 1000, 1000, false, true),
      '7: the second of ten': runs(200, 1200, 1000, false, false),
      '7: 1,440 at 48 h 1 s': (c) =>
        runs(1440, 0, 1000, true, false)(c) && at(c)?.now === '2026-12-10T12:00:01.000Z',
      '7: 1,440 48 hours after the 1,200': (c) =>
        runs(1440, 0, 1200, false, true)(c) && at(c)?.now === '2026-12-12T11:59:00.000Z',
      '7: a gap, 1,200': runs(1200, 0, 1000, true, true),
      '7: a gap, more than 1,200': runs(1201, 0, 1000, true, false),
      '7: a gap, more than the half': runs(858, 0, 1000, true, false),
    });
  });

  it('pace-state: each kind in flight, end days, safety, persons and unknown budgets', () => {
    const list = cases('pace-state');
    type C = (typeof list)[number];
    const first = (c: C, member: 'active' | 'dailyMinor' | 'endDay') =>
      c.rows.changes.find((x) => x.state === 'in_flight' && member in x.to);
    const mirror = (c: C, campaignId = '') => c.rows.campaigns.find((x) => x.id === campaignId);
    const running = (items: C['expect']['settled']) =>
      items.reduce((n, x) => n + (x.active ? x.dailyMinor : 0), 0);
    /** What the pace counts, what is left when all has ended, and what is noted. */
    const three = (c: C) =>
      json([running(c.expect.pace.items), running(c.expect.settled), c.expect.runningMinor]);
    const only = (c: C) => c.rows.changes.length === 1;
    const ends = (endDay: string) => (c: C) =>
      c.rows.changes.length === 0 && c.rows.campaigns.some((x) => x.active && x.endDay === endDay);
    const safety = (c: C) => c.rows.campaigns.find((x) => x.heldBySafety);
    occur(list, {
      'a start': (c) =>
        only(c) &&
        json(first(c, 'active')?.to) === '{"active":true}' &&
        three(c) === '[800,500,500]',
      'a pause': (c) =>
        only(c) &&
        json(first(c, 'active')?.to) === '{"active":false}' &&
        three(c) === '[800,500,800]',
      'a raise': (c) =>
        only(c) && first(c, 'dailyMinor')?.raise === true && three(c) === '[600,500,500]',
      'a cut': (c) =>
        only(c) && first(c, 'dailyMinor')?.raise === false && three(c) === '[500,300,500]',
      'an end day': (c) =>
        only(c) && first(c, 'endDay') !== undefined && three(c) === '[800,500,500]',
      'start A confirmed, start B unknown': (c) => only(c) && three(c) === '[1000,200,200]',
      'start B failed': (c) =>
        c.rows.changes.length === 0 &&
        c.rows.campaigns.length === 2 &&
        three(c) === '[200,200,200]',
      'two of 850 with past end days, the first in flight': (c) =>
        only(c) && c.rows.campaigns.length === 2 && three(c) === '[850,0,0]',
      'a safety pause the plan names': (c) =>
        safety(c)?.active === false && c.rows.changes.length === 0 && three(c) === '[800,800,800]',
      'a pause the plan does not name': (c) =>
        /safety/.test(c.title) && !safety(c) && three(c) === '[500,500,500]',
      'the end day passed yesterday': ends('2026-12-09'),
      'the end day is today': ends('2026-12-10'),
      'the end day is tomorrow': ends('2026-12-11'),
      "a person's campaign": (c) =>
        c.rows.campaigns.some((x) => !x.ours && x.dailyMinor !== null) &&
        c.expect.pace.items.length === 1,
      'an unknown budget': (c) =>
        !c.expect.known && c.rows.campaigns.some((x) => x.dailyMinor === null && x.active),
      'an applied raise': (c) =>
        c.rows.changes.some((x) => x.state === 'applied') &&
        c.expect.settled.some((x) => x.lastRaiseAt !== null),
      'an end day in flight that is past by now': (c) =>
        only(c) && first(c, 'endDay') !== undefined && three(c) === '[300,0,300]',
      'an unknown budget that does not run any more': (c) =>
        c.expect.known && c.rows.campaigns.some((x) => x.dailyMinor === null && x.active && x.ours),
    });
    for (const c of list) {
      // Every campaign of ours, in the order of the ids; a change names a campaign of the case.
      const ours = c.rows.campaigns.filter((x) => x.ours).map((x) => x.id);
      expect([c.id, ours]).toEqual([c.id, [...ours].sort()]);
      expect([c.id, c.expect.pace.items.map((x) => x.id)]).toEqual([c.id, ours]);
      expect([c.id, c.expect.settled.map((x) => x.id)]).toEqual([c.id, ours]);
      for (const x of c.rows.changes) expect(mirror(c, x.campaignId)).toBeDefined();
    }
  });

  it('pace-sums: the list named in the brief', () => {
    const list = cases('pace-sums');
    type C = (typeof list)[number];
    const ago =
      (test: (entries: { at: string; minor: number }[], now: string) => boolean) => (c: C) =>
        c.fn === 'sumAgo' && test(c.args[0], c.args[1]);
    const add =
      (
        test: (
          entries: { at: string; minor: number }[],
          next: { at: string; minor: number },
        ) => boolean,
      ) =>
      (c: C) =>
        c.fn === 'withSum' && test(c.args[0], c.args[1]);
    occur(list, {
      'no entry': ago((x) => x.length === 0),
      'only a 0': ago((x) => x.length === 1 && x[0]?.minor === 0),
      'just younger than 48 hours': ago(
        (x, now) => x.length === 1 && x[0]?.at === plus(now, -48 * HOUR + 1000),
      ),
      'just older than 48 hours': ago((x, now) => x.at(-1)?.at === plus(now, -48 * HOUR - 1000)),
      'a gap of 60 days': ago(
        (x, now) => x.at(-1)?.at === plus(now, -60 * 24 * HOUR) && x.at(-1)?.minor === 0,
      ),
      'the first start after a gap': ago(
        (x, now) => x.at(-2)?.at === plus(now, -60 * 24 * HOUR) && x.at(-2)?.minor === 0,
      ),
      'two changes in one second': add(
        (x, next) => x.at(-1)?.at !== next.at && x.at(-1)?.at.slice(0, 19) === next.at.slice(0, 19),
      ),
      'two changes in one instant': add((x, next) => x.at(-1)?.at === next.at),
      '201 entries': (c) =>
        add((x) => x.length === 200)(c) && (c.expect as unknown[]).length === 200,
      'offered before the last one': add((x, next) => (x.at(-1)?.at ?? '') > next.at),
      'an unchanged sum': (c) => c.fn === 'withSum' && json(c.args[0]) === json(c.expect),
      'old entries go': (c) =>
        c.fn === 'withSum' &&
        c.args[0].length < 200 &&
        c.expect.length <= c.args[0].length &&
        c.expect[0]?.at !== c.args[0][0]?.at,
      'an unchanged sum, old entries go': (c) =>
        c.fn === 'withSum' &&
        c.args[0].at(-1)?.minor === c.args[1].minor &&
        c.expect.length < c.args[0].length,
      // Of 0 and 500 the 500 are the higher, but without them the 1,000 before the 0 would answer.
      '201 entries with a 0 among the oldest': (c) =>
        add((x) => x.length === 200 && x[1]?.minor === 0)(c) &&
        json((c.expect as { minor: number }[]).slice(0, 4).map((x) => x.minor)) ===
          '[1000,0,500,0]',
      paceAt: (c) => c.fn === 'paceAt',
    });
  });

  it('pace-verdict: every row of the table, every basis, every answer', () => {
    const list = cases('pace-verdict');
    type C = PaceVerdictCase;
    const go = (c: C) => c.expect.answer === 'go_on';
    const until = (c: C) => (c.expect.answer === 'waiting' ? c.expect.until : null);
    const last = (c: C) => c.question.sums.at(-1)?.at ?? c.question.pace.now;
    const raise = (c: C) =>
      c.question.action.kind === 'budget' && c.question.action.toMinor > c.question.presentMinor;
    const cut = (c: C) => c.question.action.kind === 'budget' && !raise(c);
    const start = (c: C) => c.question.action.kind === 'start';
    const moved = (wasPast: boolean) => (c: C) =>
      c.question.action.kind === 'end_day' && c.question.action.wasPast === wasPast;
    const minute = (c: C) => until(c) === plus(c.question.pace.now, 60_000);
    const in48 = (c: C) => until(c) === plus(last(c), 48 * HOUR);
    const slowEnd = (c: C) =>
      c.question.pace.firstActiveAt !== null &&
      until(c) === plus(c.question.pace.firstActiveAt, 168 * HOUR);
    const refused = (code: string) => (c: C) =>
      c.expect.answer === 'refused' && c.expect.pace === code;
    const cancelled = (reason: string) => (c: C) =>
      c.expect.answer === 'cancelled' && c.expect.reason === reason;
    const basis = (name: string) => (c: C) => c.question.basis === name;
    const age = (days: number) => (c: C) => c.question.rule?.ageDays === days;
    const crowd = (c: C) => moved(true)(c) && c.question.presentMinor === 850;
    const all =
      (...tests: ((c: C) => boolean)[]) =>
      (c: C) =>
        tests.every((test) => test(c));
    const wanted: Record<string, (c: C) => boolean> = {
      'row 1: safety is not judged, a raise': all(raise, go, basis('safety')),
      'row 1: a cut': all(cut, go),
      'row 1: a pause, a create, a bid': (c) => c.question.action.kind === 'other' && go(c),
      'row 2: an undo free of gap and step': (c) =>
        all(raise, go, basis('undo'))(c) &&
        (c.question.action as { toMinor: number }).toMinor > 1.2 * c.question.presentMinor,
      'row 2: an undo above the sum': (c) => all(raise, basis('undo'))(c) && until(c) !== null,
      'row 3: the gap': (c) =>
        raise(c) &&
        c.question.pace.items.some(
          (x) => x.lastRaiseAt && until(c) === plus(x.lastRaiseAt, 48 * HOUR),
        ),
      'row 3: the step': all(raise, refused('raise_too_large')),
      'row 3: the sum, a minute': all(raise, minute),
      'row 3: the sum, 48 hours': all(raise, in48),
      'row 3: the sum, the slow start': all(raise, slowEnd),
      'row 4: a minute': all(start, minute),
      'row 4: 48 hours': all(start, in48),
      'row 4: the slow start': all(start, slowEnd),
      'row 4: never': all(start, refused('start_too_large')),
      'row 5: passes': all(moved(true), go),
      'row 5: waits': all(moved(true), slowEnd),
      'row 5: two of 850, the second while the first is in flight': all(crowd, minute),
      'row 5: two of 850, the second afterwards': all(crowd, refused('start_too_large')),
      'row 6: any other end day': all(moved(false), go),
      'rules off, a cut': (c) => cut(c) && go(c) && c.question.rule?.on === false,
      'overtaken, a raise': all(raise, cancelled('overtaken')),
      'overtaken, a cut goes on': (c) => cut(c) && go(c) && c.question.overtaken,
      'overtaken, an undo': all(raise, basis('undo'), cancelled('overtaken')),
      'overtaken, a past end day': all(moved(true), cancelled('overtaken')),
      'rules off, a past end day': all(moved(true), cancelled('rules_off')),
      'row 3: a raise of a campaign that does not run': (c) =>
        all(raise, slowEnd)(c) &&
        c.question.pace.items.some((x) => !x.active && x.dailyMinor === c.question.presentMinor),
      'row 3: neither instant passes, both are ahead': (c) =>
        all(raise, basis('undo'), in48)(c) &&
        c.question.pace.firstActiveAt !== null &&
        plus(c.question.pace.firstActiveAt, 168 * HOUR) > c.question.pace.now,
      'row 4: nothing at all fits, the account is above its pace': (c) =>
        all(start, refused('start_too_large'))(c) &&
        (c.expect as { largestMinor: number }).largestMinor === 0 &&
        c.question.pace.items.some((x) => x.active && x.dailyMinor === 900),
    };
    for (const [kind, is] of Object.entries({ raise, start })) {
      for (const name of ['plan', 'policy', 'staff', 'test', 'runner', 'undo', 'safety']) {
        wanted[`${kind}, basis ${name}: passes`] = all(is, basis(name), go);
        if (name !== 'safety')
          wanted[`${kind}, basis ${name}: does not`] = (c) => is(c) && basis(name)(c) && !go(c);
      }
      for (const reason of ['rules_off', 'rules_changed', 'stale_decision'])
        wanted[`row 7, ${kind}: ${reason}`] = all(is, cancelled(reason));
      wanted[`row 7, ${kind}: 2 days`] = all(is, age(2), go);
      wanted[`row 7, ${kind}: 3 days`] = all(is, age(3), cancelled('stale_decision'));
    }
    occur(list, wanted);
    // The three ways of a start: a later pause, a plan that ended, a version that does not name it.
    expect(list.filter(all(start, cancelled('overtaken'))).length).toBeGreaterThanOrEqual(3);

    for (const c of list) {
      const { action, basis: by, pace: now, settled, rule, presentMinor } = c.question;
      expect([c.id, rule !== null]).toEqual([c.id, by === 'policy']);
      expect([c.id, settled.map((x) => x.id)]).toEqual([c.id, now.items.map((x) => x.id)]);
      if (action.kind !== 'other') {
        const own = now.items.find((x) => x.id === action.campaignId);
        expect([c.id, own?.dailyMinor]).toEqual([c.id, presentMinor]);
      }
      const end = until(c);
      if (end !== null) expect([c.id, end > now.now]).toEqual([c.id, true]);
      // An account's sum never refuses a raise.
      if (raise(c)) expect([c.id, refused('start_too_large')(c)]).toEqual([c.id, false]);
    }
  });

  it('pace-launch: the launches named in the brief', () => {
    const list = cases('pace-launch');
    type C = (typeof list)[number];
    const largest = (c: C) => c.expect?.campaigns.map((x) => x.largestMinor);
    const before = (c: C, campaignId: string) =>
      c.launch.pace.items.find((x) => x.id === campaignId && x.active)?.dailyMinor ?? 0;
    const grows = (c: C) => c.launch.after.some((x) => x.dailyMinor > before(c, x.id));
    occur(list, {
      'a swap of equal size': (c) =>
        c.expect === null &&
        json(c.launch.after) === '[{"id":"b","dailyMinor":1000}]' &&
        before(c, 'a') === 1000,
      '1,000 for 1,714': (c) =>
        c.expect?.campaigns[0]?.wantedMinor === 1714 &&
        json(largest(c)) === '[1200]' &&
        c.expect.until === null,
      'ten new ones of 200 beside 1,000': (c) =>
        c.launch.after.length === 11 && json(largest(c)) === json([1000, ...Array(10).fill(20)]),
      'only pauses': (c) =>
        c.expect === null &&
        !grows(c) &&
        c.launch.after.every((x) => x.dailyMinor === before(c, x.id)),
      'a raise of 25 % beside a cut': (c) => json(largest(c)) === '[1200,750]',
      'the slow start': (c) =>
        c.launch.pace.firstActiveAt === null && json(largest(c)) === '[428,428]',
      'a raise 10 hours after another': (c) =>
        c.launch.pace.items.some((x) => x.lastRaiseAt !== null) &&
        c.expect?.until === plus(c.launch.pace.now, 38 * HOUR),
      'a paused campaign that comes back with a raise of 40 %': (c) =>
        json(largest(c)) === '[1000,600]' && before(c, 'b') === 0,
      'a new campaign that is not among the items': (c) =>
        json(largest(c)) === '[1000,200]' && c.launch.pace.items.length === 1,
      'what runs is above the pace': (c) => json(largest(c)) === '[900,0]',
      'more fits later, though not all': (c) =>
        c.expect?.campaigns.at(-1)?.wantedMinor === 300 && c.expect.until !== null,
    });
    for (const c of list) {
      if (!c.expect) continue;
      expect([
        c.id,
        c.expect.campaigns.map((x) => ({ id: x.id, dailyMinor: x.wantedMinor })),
      ]).toEqual([c.id, c.launch.after]);
      expect([c.id, c.expect.campaigns.some((x) => x.largestMinor < x.wantedMinor)]).toEqual([
        c.id,
        true,
      ]);
      expect([c.id, grows(c)]).toEqual([c.id, true]);
    }
  });

  it('splitLimits: the answer names exactly the accounts and never passes the total', () => {
    for (const c of cases('pace')) {
      if (c.fn !== 'splitLimits' || c.expect === null) continue;
      const [{ totalMinor, accounts }] = c.args;
      expect([c.id, Object.keys(c.expect).sort()]).toEqual([
        c.id,
        accounts.map((x) => x.id).sort(),
      ]);
      const total = Object.values(c.expect).reduce((n, x) => n + x, 0);
      expect([c.id, total <= totalMinor]).toEqual([c.id, true]);
    }
  });
});
