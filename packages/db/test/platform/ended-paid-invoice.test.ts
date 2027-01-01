// Migration 5993, decision D16 of autobuild/SPEC.md: only the invoice that was paid counts, for the period it
// was for. First random stories, told to the database twice: as the servers tell them now, and as those of
// before told them to the bodies of 5990, which are put back in a transaction that is rolled back. What was
// paid is known from the story alone, so each day that is gone is held against it. Then the cases by name.
// Through the events of Stripe: packages/server/test/billing/paid-invoice.test.ts. Times are seconds from now
// (ended-support.ts).
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import type { SqlRunner } from '../../src/contract.ts';
import {
  type Answer,
  clock,
  DAY,
  hold,
  invoicePaid,
  ownDatabase,
  paidFor,
  paidUnclocked,
  pass,
  read,
  rolledBack,
  type Sub,
  save,
  seed,
  setPass,
  sub,
  type Time,
  type World,
  world,
} from './ended-support.ts';

ownDatabase();

const text5990 = readFileSync(
  new URL('../../migrations/platform/5990_workspace_end.sql', import.meta.url),
  'utf8',
);
/** Puts back the bodies of 5990 that 5993 replaces. */
async function bodiesOfBefore(c: SqlRunner): Promise<void> {
  await c.query(
    `drop function platform_api.billing_clock_save(uuid, timestamptz, timestamptz, timestamptz, text)`,
  );
  for (const [name, end] of [
    ['platform.subscription_end', '\n$fn$;'],
    ['platform_api.billing_clock_save', '\n$fn$;'],
    ['platform_api.billing_end_hold', '\n$fn$;'],
    ['platform_api.auth_subscription_save', '\n$$;'],
  ] as const) {
    const [, body, ...more] = text5990.split(
      new RegExp(`^create (?:or replace )?function ${name.replace('.', '\\.')}\\(`, 'm'),
    );
    if (!body || more.length > 0) throw new Error(`5990 has no ${name}`);
    await c.query(
      `create or replace function ${name}(${body.slice(0, body.indexOf(end) + end.length)}`,
    );
  }
}

// ---------- the stories ----------

/** What a server is told, in the order of one story. */
type Step =
  | { what: 'pass'; by: number }
  | { what: 'save'; sub: Sub; settles: boolean }
  | { what: 'fail'; since: number }
  /** `until`: the period the invoice names. `clock`: what the server does with the clock then. */
  | { what: 'paid'; sub: Sub; until: Time; clock: 'stops' | 'none runs' | 'stands' | 'known' };
interface Story {
  w: World;
  steps: Step[];
  /** Each payment comes to a server of before 5993, which names nothing. */
  oldServer: boolean;
}
interface Bill {
  of: Sub;
  /** The last day of its period from the start of the story; null: it names none (zero, a proration, a fee). */
  until: Time;
  kind: 'its own' | 'an older one' | 'a small one';
  open: boolean;
}

const generator = (start: number) => () => {
  let a = start;
  start = (start + 0x6d2b79f5) | 0;
  a = Math.imul(start ^ (start >>> 15), 1 | start);
  a = (a + Math.imul(a ^ (a >>> 7), 61 | a)) ^ a;
  return ((a ^ (a >>> 14)) >>> 0) / 4_294_967_296;
};

/**
 * One or two subscriptions, each with the invoice of its period, paid or not, and perhaps an older and a small
 * one; Stripe gives up, ends and gets paid in any order; each event is told late or at once, once or twice.
 */
function story(random: () => number, oldServer: boolean): Story {
  const pick = <T>(list: readonly T[]): T => list[Math.floor(random() * list.length)] as T;
  const chance = (p: number) => random() < p;
  const day = () => pick([25, 60, 300]) * DAY + Math.floor(random() * 1000);
  const subs = Array.from({ length: chance(0.5) ? 2 : 1 }, () =>
    sub('active', { periodEnd: day() }),
  );
  const bills: Bill[] = [];
  const steps: Step[] = [];
  /** Time since the start of the story, at Stripe. */
  let time = 0;
  let clockRuns = false;
  const owed = () => bills.some((b) => b.open);
  const shown = (s: Sub): Sub => ({
    ...s,
    ended: s.ended === null ? null : s.ended - time,
    periodEnd: (s.periodEnd as number) - time,
  });
  const paid = (b: Bill, again: boolean) => {
    const how = clockRuns ? (owed() ? 'stands' : 'stops') : again ? 'known' : 'none runs';
    if (how === 'stops') clockRuns = false;
    const until = b.until === null ? null : b.until - time;
    steps.push({ what: 'paid', sub: b.of, until, clock: how });
  };
  for (const of of subs) {
    const own: Bill = { of, until: of.periodEnd, kind: 'its own', open: chance(0.7) };
    bills.push(own);
    if (!own.open) steps.push({ what: 'paid', sub: of, until: own.until, clock: 'known' });
    if (chance(0.5) || !own.open) bills.push({ of, until: null, kind: 'a small one', open: true });
    if (chance(0.4)) {
      const until = (of.periodEnd as number) - pick([30, 58, 200, 365]) * DAY;
      bills.push({ of, until, kind: 'an older one', open: true });
    }
  }
  // What happens at Stripe, each at some time; and what is told of it.
  const facts: (() => (() => void)[])[] = [];
  const told = (s: Sub) => () => {
    const settles = clockRuns && !owed();
    if (settles) clockRuns = false;
    steps.push({ what: 'save', sub: shown(s), settles });
  };
  if (chance(0.4)) {
    facts.push(() => [
      () => {
        if (clockRuns || !owed()) return;
        clockRuns = true;
        steps.push({ what: 'fail', since: -pick([0, 1, 5]) * DAY });
      },
    ]);
  }
  for (const s of subs) {
    const givesUp = () => {
      if (s.status === 'active') s.status = pick(['unpaid', 'unpaid', 'unpaid', 'paused']);
      return [told(s)];
    };
    const ends = () => {
      if (s.status !== 'canceled') Object.assign(s, { status: 'canceled', ended: time });
      if (chance(0.15)) s.atPeriodEnd = true;
      return [told(s)];
    };
    if (chance(0.9)) facts.push(givesUp);
    if (chance(0.95)) facts.push(ends);
  }
  for (const b of bills.filter((one) => one.open && chance(0.7))) {
    facts.push(() => {
      b.open = false;
      let first = true;
      const events = [
        () => {
          paid(b, !first);
          first = false;
        },
      ];
      const settled = !bills.some((one) => one.of === b.of && one.open);
      if (settled && b.of.status === 'unpaid' && chance(0.3)) {
        b.of.status = 'active';
        events.push(told(b.of));
      }
      return events;
    });
  }
  // Mostly in the order they are written down here (given up, ended, paid), at times in any.
  if (chance(0.6)) facts.sort(() => random() - 0.5);
  const late: (() => void)[] = [];
  const tell = () => late.splice(Math.floor(random() * late.length), 1)[0]?.();
  for (const fact of facts) {
    for (const event of fact()) late.push(event, ...(chance(0.3) ? [event] : []));
    while (late.length > 0 && chance(0.6)) tell();
    if (chance(0.5)) {
      const by = pick([1, 2, 6, 13, 20]) * DAY;
      time += by;
      steps.push({ what: 'pass', by });
    }
  }
  while (late.length > 0) tell();
  const seeded = subs.map((s) => ({ ...s, status: 'active', ended: null, atPeriodEnd: false }));
  const old = { ended: -300 * DAY, periodEnd: -300 * DAY, asked: true };
  return {
    w: world([...seeded, ...(chance(0.4) ? [sub('canceled', old)] : [])]),
    steps,
    oldServer,
  };
}

/** The stories, told step by step; what is answered about each after each step. */
async function tell(stories: Story[], before: boolean): Promise<Answer[][]> {
  return rolledBack(async (c) => {
    if (before) await bodiesOfBefore(c);
    await setPass(c, 'done');
    const worlds = stories.map((s) => s.w);
    await seed(c, worlds);
    await c.query(
      'analyze auth.subscription, platform.tenants, platform.tenant_billing, platform.tenant_overrides',
    );
    const out: Answer[][] = [await read(c, worlds)];
    const length = Math.max(...stories.map((s) => s.steps.length));
    for (let n = 0; n < length; n += 1) {
      const now = stories.flatMap(({ w, steps, oldServer }) => {
        const step = steps[n];
        return step ? [{ w, step, oldServer }] : [];
      });
      const of = <K extends Step['what']>(what: K) =>
        now.flatMap(({ w, step, oldServer }) =>
          step.what === what
            ? [
                {
                  w,
                  step: step as Extract<Step, { what: K }>,
                  names: !before && !oldServer,
                  oldServer,
                },
              ]
            : [],
        );
      await pass(
        c,
        of('pass').map(({ w, step }) => [w, step.by]),
      );
      await save(
        c,
        of('save').map(({ w, step }) => [w, step.sub]),
      );
      await clock(
        c,
        of('fail').map(({ w, step }) => [w, step.since]),
      );
      const paid = of('paid');
      await invoicePaid(
        c,
        paid
          .filter(({ step, names }) => names && step.until !== null)
          .map(({ w, step }) => [w, step.sub, step.until]),
      );
      const stops = [
        ...of('save').filter(({ step }) => step.settles),
        ...paid.filter(({ step }) => step.clock === 'stops'),
      ];
      // A server from before 5990, too, stops the clock without a word before.
      await hold(
        c,
        stops.filter((s) => !s.oldServer).map(({ w }) => [w, null]),
      );
      await clock(
        c,
        stops.map(({ w }) => [w, null]),
      );
      const none = paid.filter(({ step }) => step.clock === 'none runs');
      await paidFor5993(
        c,
        none.filter(({ names }) => names).map(({ w, step }) => [w, step.sub]),
      );
      await paidUnclocked(c, ...none.filter(({ names }) => !names).map(({ w }) => w));
      out.push(await read(c, worlds));
    }
    return out;
  });
}
const paidFor5993 = async (c: SqlRunner, list: [World, Sub][]) => {
  if (list.length > 0) await paidFor(c, list);
};

/** The last moment at which it can be used, as it stands; Infinity: nothing ends it. */
const usable = (a: Answer): number =>
  a.openUntil ?? a.shut ?? (a.stage === 'ok' ? Infinity : (a.restricted ?? Infinity));

const show = (s: Story, n: number, was: Answer, is: Answer) =>
  JSON.stringify(
    {
      subs: s.w.subs.map((x) => [x.id.slice(-4), x.status, x.periodEnd]),
      steps: s.steps
        .slice(0, n)
        .map((x) =>
          'sub' in x
            ? { ...x, sub: [x.sub.id.slice(-4), x.sub.status, x.sub.ended, x.sub.atPeriodEnd] }
            : x,
        ),
      was: usable(was),
      is: usable(is),
    },
    (_, v) =>
      typeof v === 'number' && Math.abs(v) >= DAY
        ? `${Math.round((v / DAY) * 100) / 100}d`
        : v === Infinity
          ? 'inf'
          : v,
  );

const FORTNIGHT = 14 * DAY;
/** What is known of a story without any answer of the database; days from now. */
class Known {
  /** The period each subscription has, and the last day of each one that was paid. */
  periods: Map<string, number>;
  paidDays: number[] = [];
  /** When a payment was told, when an end was, and since when a debt runs. */
  payments: number[] = [];
  ends: number[] = [];
  debt: number | null = null;
  lastPaid = '';
  constructor(subs: Sub[]) {
    this.periods = new Map(subs.map((s) => [s.id, s.periodEnd as number]));
  }
  hears(step: Step): void {
    if (step.what === 'pass') {
      const back = (list: number[]) => list.map((d) => d - step.by);
      this.periods = new Map([...this.periods].map(([id, d]) => [id, d - step.by]));
      this.paidDays = back(this.paidDays);
      this.payments = back(this.payments);
      this.ends = back(this.ends);
      if (this.debt !== null) this.debt -= step.by;
    } else if (step.what === 'fail') this.debt = step.since;
    else if (step.what === 'save') {
      if (step.sub.status === 'canceled') this.ends.push(0);
      if (step.settles) this.debt = null;
    } else {
      this.lastPaid = step.sub.id;
      this.payments.push(0);
      if (step.until !== null) this.paidDays.push(step.until);
      if (step.clock === 'stops') this.debt = null;
    }
  }
  /** What the difference between two last days is; in capitals: nothing explains it. */
  kindOf(then: number, today: number): string {
    const longest = Math.max(-Infinity, ...this.paidDays);
    const whose = [...this.periods].filter(([, d]) => d === then).map(([id]) => id);
    // 14 days until it is restricted, 16 more until it is shut.
    const stages = this.debt === null ? null : this.debt + 30 * DAY;
    if (today < then) {
      if (today < longest) return 'LESS THAN WAS PAID';
      if (whose.includes(this.lastPaid)) return 'less: its period, by another invoice of it';
      if (whose.length > 0) return 'less: the period of a subscription that nobody paid';
      if (then === stages) return 'less: the stages of a new debt, in a period nobody paid';
      if (this.ends.some((d) => d + FORTNIGHT === then))
        return 'less: 14 days a second time, by the payment of another subscription';
      return 'LESS';
    }
    if (today === longest) return 'more: the period that was paid';
    if (today === stages && longest > (this.debt as number))
      return 'more: the stages of a new debt, in a period that was paid';
    if (this.payments.some((d) => d + FORTNIGHT === today))
      return 'more: 14 days from a payment beside another debt';
    return 'MORE';
  }
}

/** The kinds of differences, in how many stories each; and what no payment explains. */
async function judged(start: number, count: number) {
  const random = generator(start);
  const stories = Array.from({ length: count }, (_, n) => story(random, n % 4 === 3));
  const [before, now] = [await tell(stories, true), await tell(stories, false)];
  const wrong: string[] = [];
  const kinds: Record<string, number> = {};
  const seen = { payments: 0, over: 0 };
  for (const [i, s] of stories.entries()) {
    const known = new Known(s.w.subs);
    const mine = new Set<string>();
    for (const [n, step] of s.steps.entries()) {
      known.hears(step);
      const [was, is] = [before[n + 1]?.[i] as Answer, now[n + 1]?.[i] as Answer];
      if (step.what === 'paid') seen.payments += 1;
      if (is.endedAt !== null) seen.over += 1;
      const [then, today] = [usable(was), usable(is)];
      if (!s.oldServer && is.endedAt !== null && today < Math.max(-Infinity, ...known.paidDays)) {
        wrong.push(`PAID AND SHUT ${show(s, n + 1, was, is)}`);
      }
      if (then === today) continue;
      const kind = `${s.oldServer ? 'OLD SERVER: ' : ''}${known.kindOf(then, today)}`;
      mine.add(kind);
      if (/[A-Z]{4}/.test(kind)) wrong.push(`${kind} ${show(s, n + 1, was, is)}`);
    }
    for (const kind of mine) kinds[kind] = (kinds[kind] ?? 0) + 1;
  }
  return { wrong, kinds, seen };
}

describe('random stories, told to the bodies of before and of now', () => {
  /** Another `START` tells others; 8,000 more were told when this was written. */
  const STORIES = 1000;
  const START = 5993;
  it('who paid has every day he paid for; each day that is gone was paid by nobody', async () => {
    const wrong: string[] = [];
    const kinds: Record<string, number> = {};
    const seen = { payments: 0, over: 0 };
    for (let n = 0; n < STORIES; n += 500) {
      const some = await judged(START + n, Math.min(500, STORIES - n));
      wrong.push(...some.wrong);
      seen.payments += some.seen.payments;
      seen.over += some.seen.over;
      for (const [kind, of] of Object.entries(some.kinds)) kinds[kind] = (kinds[kind] ?? 0) + of;
    }
    console.log(`${STORIES} stories: ${JSON.stringify({ seen, kinds })}`);
    expect(wrong.slice(0, 5).join('\n'), `${wrong.length} differences`).toBe('');
    // The stories went where the two differ.
    expect(kinds['less: its period, by another invoice of it']).toBeGreaterThan(10);
    expect(kinds['less: the period of a subscription that nobody paid']).toBeGreaterThan(10);
    expect(seen.over).toBeGreaterThan(STORIES);
  }, 240_000);
});

const days = (n: number) => n * DAY;
const about = (c: SqlRunner, w: World): Promise<Answer> =>
  read(c, [w]).then((list) => list[0] as Answer);
async function put(c: SqlRunner, subs: Sub[], more: Partial<World> = {}): Promise<World> {
  const w = world(subs, more);
  await seed(c, [w]);
  return w;
}
const gone = (s: Sub, more: Partial<Sub> = {}): Sub => ({
  ...s,
  status: 'canceled',
  ended: 0,
  ...more,
});
const left = (s: Sub, more: Partial<Sub> = {}): Sub => ({ ...s, status: 'unpaid', ...more });
/** What is noted of a subscription; days from now. */
const noted = async (c: SqlRunner, s: Sub) => {
  const [row] = await c.query(
    `select debt_heard_at is not null as heard, debt_known as known, paid_at is not null as paid,
            round(extract(epoch from (paid_until - now())) / 86400)::int as until
       from platform.billing_end_checks where stripe_subscription_id = $1`,
    [s.id],
  );
  return row ?? null;
};

describe('what an invoice paid', () => {
  it('only a later day takes the place of the one that is noted; told again it is no news', async () => {
    await rolledBack(async (c) => {
      const s = sub('active', { periodEnd: days(300) });
      const w = await put(c, [s]);
      const say = async (until: Time) => (await invoicePaid(c, [[w, s, until]]))[0];
      expect(await say(days(25))).toBe(true);
      expect(await say(days(25))).toBe(false);
      expect(await say(days(-40))).toBe(false);
      expect(await say(null)).toBe(false);
      expect(await noted(c, s)).toMatchObject({ until: 25 });
      expect(await say(days(300))).toBe(true);
      expect(await noted(c, s)).toMatchObject({ until: 300, heard: false, paid: false });
    });
  });

  it('a subscription of another workspace, or none that is known: nothing is noted', async () => {
    await rolledBack(async (c) => {
      const [mine, other] = [sub('unpaid', { periodEnd: days(9) }), sub('unpaid')];
      const [w, x] = [await put(c, [mine]), await put(c, [other])];
      expect(await invoicePaid(c, [[w, other, days(9)]])).toEqual([false]);
      expect(await invoicePaid(c, [[x, mine, days(9)]])).toEqual([false]);
      expect(await invoicePaid(c, [[w, sub('active'), days(9)]])).toEqual([false]);
      expect(await invoicePaid(c, [[world(), mine, days(9)]])).toEqual([false]);
      expect([await noted(c, mine), await noted(c, other)]).toEqual([null, null]);
    });
  });

  it('told before the workspace is there: noted by the subscription alone, while nobody has it', async () => {
    await rolledBack(async (c) => {
      const s = sub('active', { periodEnd: days(300) });
      const say = async (id: string | null, until: Time) => {
        const [row] = await c.query(
          `select platform_api.billing_invoice_paid(
             null, $1::text, now() + make_interval(secs => $2::float8)) as noted`,
          [id, until],
        );
        return row?.noted;
      };
      expect(await say(s.id, days(300))).toBe(true);
      expect(await say(s.id, days(300))).toBe(false);
      expect(await say(s.id, days(25))).toBe(false);
      expect([await say(null, days(9)), await say('', days(9)), await say(s.id, null)]).toEqual([
        false,
        false,
        false,
      ]);
      const w = await put(c, []);
      await save(c, [[w, s]]);
      // It is somebody's now: without his name nothing is noted.
      expect(await say(s.id, days(400))).toBe(false);
      expect(await noted(c, s)).toMatchObject({ until: 300 });
      await save(c, [[w, left(s)]]);
      await save(c, [[w, gone(s)]]);
      expect(await about(c, w)).toMatchObject({ stage: 'ok', openUntil: days(300) });
    });
  });

  it('never beyond the period of the row: what was changed or credited since is not paid', async () => {
    await rolledBack(async (c) => {
      const year = sub('active', { periodEnd: days(300) });
      const w = await put(c, [year]);
      await invoicePaid(c, [[w, year, days(300)]]);
      // Changed to a month, which nobody pays.
      const month = { ...year, periodEnd: days(25) };
      await save(c, [[w, left(month)]]);
      await save(c, [[w, gone(month)]]);
      expect(await about(c, w)).toMatchObject({ endedAt: days(25), openUntil: days(25) });
    });
  });

  it('a hold that stands goes on standing when the row learns of the period that was paid', async () => {
    await rolledBack(async (c) => {
      const s = sub('active', { periodEnd: days(-1) });
      const old = sub('canceled', { ended: days(-90), periodEnd: days(-90), asked: true });
      const w = await put(c, [old, s]);
      await save(c, [[w, left(s)]]);
      // Told before the row has the new period.
      await invoicePaid(c, [[w, s, days(6)]]);
      await paidFor(c, [[w, s]]);
      expect(await about(c, w)).toMatchObject({ stage: 'ok', openUntil: days(14) });
      for (const now of [left(s, { periodEnd: days(6) }), gone(s, { periodEnd: days(6) })]) {
        await save(c, [[w, now]]);
        expect(await about(c, w), now.status).toMatchObject({ stage: 'ok', openUntil: days(14) });
      }
    });
  });

  it('of two that were given up only the debt of the one that was paid is over', async () => {
    await rolledBack(async (c) => {
      const [a, b] = [
        sub('active', { periodEnd: days(300) }),
        sub('active', { periodEnd: days(25) }),
      ];
      const w = await put(c, [a, b]);
      await save(c, [[w, left(a)]]);
      await save(c, [[w, left(b)]]);
      await invoicePaid(c, [[w, b, days(25)]]);
      await paidFor(c, [[w, b]]);
      expect(await noted(c, a)).toEqual({ heard: true, known: false, paid: false, until: null });
      expect(await noted(c, b)).toEqual({ heard: false, known: false, paid: false, until: 25 });
      await save(c, [[w, gone(a)]]);
      await save(c, [[w, gone(b)]]);
      expect(await about(c, w)).toMatchObject({ endedAt: days(25), openUntil: days(25) });
      // A server of before names none: both, and no fewer days than it gave.
      await paidUnclocked(c, w);
      expect(await about(c, w)).toMatchObject({ endedAt: days(300) });
    });
  });
});

describe('what was paid before the release', () => {
  const [, ...data] = readFileSync(
    new URL('../../migrations/platform/5993_paid_invoice.sql', import.meta.url),
    'utf8',
  ).split(/^-- DATA:.*$/m);
  const release = async (c: SqlRunner) => {
    for (const part of data) await c.query(part.replace(/^\s*--.*$/gm, ''));
  };
  const began = (c: SqlRunner, id: string | undefined, ago: string) =>
    c.query(
      `update auth.subscription set period_start = now() - $2::interval
        where stripe_subscription_id = $1`,
      [id, ago],
    );
  /** A line of an invoice of the workspace that was paid, from `from` ago to the end of the row's period. */
  const revenue = (c: SqlRunner, s: Sub, from: string, source = 'invoice', amount = 9000) =>
    c.query(
      `insert into platform.revenue_entries
         (source, source_id, line, tenant_id, amount_minor, currency, paid_at, period_from, period_to)
       select $3, $1 || '_' || $3, 'il_1', x.reference_id, $4::bigint, 'EUR', now(),
              now() - $2::interval, x.period_end
         from auth.subscription x where x.stripe_subscription_id = $1`,
      [s.id, from, source, amount],
    );

  it('the period of each one that is active is noted; of no other, and not of one that just began', async () => {
    await rolledBack(async (c) => {
      const year = { periodEnd: days(300) };
      const active = sub('active', year);
      const others = [
        sub('active', year),
        sub('active', { periodEnd: days(-1) }),
        ...['trialing', 'past_due', 'unpaid', 'paused', 'canceled'].map((s) => sub(s, year)),
      ];
      const w = await put(c, [active]);
      const worlds: World[] = [w];
      for (const s of others) worlds.push(await put(c, [s]));
      for (const s of [active, ...others]) await began(c, s.id, '30 days');
      await began(c, others[0]?.id, '1 hour');
      const was = await read(c, worlds);
      await release(c);
      expect(await read(c, worlds)).toEqual(was);
      expect(await noted(c, active)).toEqual({
        heard: false,
        known: false,
        paid: false,
        until: 300,
      });
      expect(await Promise.all(others.map((s) => noted(c, s)))).toEqual(others.map(() => null));
      // He paid the year; a small invoice fails now, he pays it, and the end is told of a row that is `unpaid`.
      await save(c, [[w, left(active)]]);
      await paidFor(c, [[w, active]]);
      await save(c, [[w, gone(active)]]);
      expect(await about(c, w)).toMatchObject({ stage: 'ok', openUntil: days(300) });
    });
  });

  it('one that began a moment ago or owes: noted where its whole period stands among what was paid', async () => {
    await rolledBack(async (c) => {
      const year = { periodEnd: days(300) };
      const all = ['active', 'past_due', 'unpaid', 'paused'].flatMap((status) =>
        (['paid', 'a proration', 'given back', 'nothing'] as const).map((what) => ({
          what,
          s: sub(status, year),
        })),
      );
      for (const { s, what } of all) {
        await put(c, [s]);
        await began(c, s.id, '1 hour');
        if (what === 'paid') await revenue(c, s, '1 hour');
        if (what === 'a proration') await revenue(c, s, '10 minutes');
        if (what === 'given back') await revenue(c, s, '1 hour', 'refund', -9000);
      }
      await release(c);
      for (const { s, what } of all) {
        const until = (await noted(c, s))?.until ?? null;
        expect(until, `${s.status}, ${what}`).toBe(what === 'paid' ? 300 : null);
      }
    });
  });

  it('left behind beside one that ended, its period paid: the hold that stands goes on standing', async () => {
    await rolledBack(async (c) => {
      const old = sub('canceled', { ended: days(-90), periodEnd: days(-90), asked: true });
      const s = sub('unpaid', { periodEnd: days(3) });
      const w = await put(c, [old, s], { hold: { for: days(-90), at: 0, until: Infinity } });
      await began(c, s.id, '27 days');
      await revenue(c, s, '27 days');
      const was = await about(c, w);
      expect(was).toMatchObject({ stage: 'ok', held: true });
      await release(c);
      expect(await noted(c, s)).toMatchObject({ until: 3 });
      expect(await about(c, w)).toMatchObject({ stage: 'ok', held: true });
    });
  });
});
