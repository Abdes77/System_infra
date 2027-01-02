// `trials.running` (TOF3S01, Q42.301): the companies whose trial runs, without a card and with one, by
// their last day, in pages of 50. The list is compared with `billing_state`, asked company by company.
import type { RunningTrial } from '@erp/api-contract-admin';
import type { SqlRunner } from '@erp/db';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { decodeTrialCursor, RUNNING_PAGE, runningTrials } from '../../src/auth/trial-figures.ts';
import { signInStaff, staffApp } from '../../src/testing.ts';
import { issuesOf } from '../plans/support.ts';
import {
  createScratchPlatform,
  SCRATCH_TIMEOUT_MS,
  type ScratchPlatform,
} from '../staff-roles/scratch.ts';
import { type FiguresData, figuresData, PLAN, uuid } from './figures-support.ts';

let scratch: ScratchPlatform;
let data: FiguresData;

beforeAll(async () => {
  scratch = createScratchPlatform('running');
  data = figuresData(scratch);
  await data.base();
}, SCRATCH_TIMEOUT_MS);
afterAll(() => scratch?.drop(), SCRATCH_TIMEOUT_MS);

type Filter = { offerFamily?: string; cardRequired?: boolean };
/** Every page, from the first to the one without a next; `between` runs after each page. */
async function walk(filter: Filter = {}, between?: (page: number) => Promise<void>) {
  const pages: RunningTrial[][] = [];
  let cursor: string | undefined;
  do {
    const at = cursor === undefined ? undefined : decodeTrialCursor(cursor);
    if (at === null) throw new Error('our own cursor was refused');
    const { trials, next } = await runningTrials(
      { ...filter, ...(at ? { after: at } : {}) },
      data.admin,
    );
    pages.push(trials);
    await between?.(pages.length);
    cursor = next ?? undefined;
  } while (cursor !== undefined);
  return { pages, all: pages.flat() };
}
const ids = (trials: RunningTrial[]) => trials.map((t) => t.tenantId);
const clear = () =>
  data
    .sql(
      `update platform.tenant_billing set trial_ends_at = null, trial_offer_id = null, past_due_since = null`,
    )
    .then(() => data.sql(`update auth.subscription set status = 'canceled'`));

describe('which companies are in the list', () => {
  it('exactly those that billing_state calls trialing, asked one by one', async () => {
    await clear();
    const made: Record<string, string> = {
      cardless: await data.company({ trialEnds: 48 }),
      over: await data.company({ trialEnds: -1 }),
      closed: await data.company({ trialEnds: 48, status: 'closed' }),
      overdue: await data.company({ trialEnds: 48, pastDue: 2 }),
      none: await data.company(),
      noRow: await data.company({ noBilling: true }),
      'on an offer without an end': await data.company({
        offer: await data.offer({ days: null }),
      }),
    };
    for (const status of [
      'incomplete',
      'incomplete_expired',
      'paused',
      'trialing',
      'active',
      'past_due',
      'unpaid',
      'canceled',
    ]) {
      made[`cardless, then ${status}`] = await data.company({ trialEnds: 72 });
      await data.subscription(made[`cardless, then ${status}`] as string, { status });
      made[`card, ${status}`] = await data.company();
      await data.subscription(made[`card, ${status}`] as string, { status });
    }
    for (const [name, c] of Object.entries({
      'card, no billing row': { noBilling: true },
      'card, overdue': { pastDue: 1 },
      'card, closed': { status: 'closed' as const },
    })) {
      made[name] = await data.company(c);
      await data.subscription(made[name] as string, { status: 'trialing' });
    }
    // Two current subscriptions: the newest one decides, whichever was stored first.
    for (const [name, trial, paid] of [
      ['two, the trial is newer', -1, -500],
      ['two, the trial is older', -500, -1],
      ['two, the trial has no beginning', null, -1],
    ] as const) {
      made[name] = await data.company();
      await data.subscription(made[name] as string, { status: 'trialing', began: trial });
      await data.subscription(made[name] as string, { status: 'active', began: paid });
    }
    // Both on trial: one row, with the end of the newer. Begun at the same moment: the greater id.
    made['two trials'] = await data.company();
    for (const [began, trialEnds] of [
      [-500, 30],
      [-1, 90],
    ] as const) {
      await data.subscription(made['two trials'] as string, {
        status: 'trialing',
        began,
        trialEnds,
      });
    }
    for (const [name, greater, smaller] of [
      ['two at once, the trial has the greater id', 'trialing', 'active'],
      ['two at once, the trial has the smaller id', 'active', 'trialing'],
    ] as const) {
      made[name] = await data.company();
      const subs = [
        await data.subscription(made[name] as string, { status: 'trialing' }),
        await data.subscription(made[name] as string, { status: 'trialing' }),
      ].sort();
      for (const [i, status] of [smaller, greater].entries()) {
        await data.sql(
          `update auth.subscription set status = $2, period_start = date_trunc('day', now()) where id = $1::uuid`,
          [subs[i], status],
        );
      }
    }
    // No period yet: the beginning of the trial stands for it.
    made['two, the trial is newer and has no period'] = await data.company();
    const unbilled = made['two, the trial is newer and has no period'];
    await data.subscription(unbilled, { status: 'active', began: -500 });
    const noPeriod = await data.subscription(unbilled, { status: 'trialing', began: -1 });
    await data.sql('update auth.subscription set period_start = null where id = $1::uuid', [
      noPeriod,
    ]);
    made['card, the end is past'] = await data.company();
    await data.subscription(made['card, the end is past'] as string, {
      status: 'trialing',
      trialEnds: -3,
    });
    made['card, no end'] = await data.company();
    await data.subscription(made['card, no end'] as string, {
      status: 'trialing',
      trialEnds: null,
    });

    const { all } = await walk();
    const trialing: string[] = [];
    const ends: Record<string, string | null> = {};
    for (const [name, id] of Object.entries(made)) {
      const [state] = await data.admin.query<{ state: string; trial_ends_at: Date | null }>(
        'select state, trial_ends_at from platform_api.billing_state($1::uuid)',
        [id],
      );
      if (state?.state === 'trialing') {
        trialing.push(name);
        ends[name] = state.trial_ends_at?.toISOString() ?? null;
      }
    }
    const listed = Object.entries(made).filter(([, id]) => ids(all).includes(id));
    expect(listed.map(([name]) => name)).toEqual(trialing);
    expect(all).toHaveLength(trialing.length);
    // The comparison says something: both kinds are there, and most companies are not.
    expect(trialing).toEqual(
      expect.arrayContaining([
        'cardless',
        'card, trialing',
        'cardless, then incomplete',
        'card, no end',
        'two trials',
        'two at once, the trial has the greater id',
        'two, the trial is newer and has no period',
      ]),
    );
    expect(trialing).not.toContain('two at once, the trial has the smaller id');
    expect(trialing).not.toContain('two, the trial is older');
    // An offer without an end has no last day and is not a running trial (Q42.301).
    expect(ids(all)).not.toContain(made['on an offer without an end']);
    for (const [name, id] of listed) {
      expect(all.find((t) => t.tenantId === id)?.lastDay, name).toBe(ends[name]);
    }
    expect(all.at(-1)).toMatchObject({ tenantId: made['card, no end'], lastDay: null });
  });

  it('says company, plan, offer, last day and whether a card was needed, and nothing else', async () => {
    await clear();
    const first = await data.offer({ title: { en: 'Spring', de: 'Frühling' }, offered: false });
    const second = await data.offer({ family: first });
    const old = await data.company({ name: 'Old version', trialEnds: 10, offer: first });
    const now = await data.company({ name: 'New version', trialEnds: 20, offer: second });
    const bare = await data.company({ name: 'No offer stored', trialEnds: 30 });
    const card = await data.company({ name: 'With a card', offer: second });
    await data.subscription(card, { status: 'trialing', trialEnds: 40 });
    const { all } = await walk();
    const code = (id: string) => `fig-${id.slice(-12)}`;
    const row = { planKey: PLAN, lastDay: expect.any(String) };
    expect(all).toEqual([
      {
        ...row,
        tenantId: old,
        name: 'Old version',
        offer: {
          id: first,
          family: first,
          code: code(first),
          title: { en: 'Spring', de: 'Frühling' },
        },
        cardRequired: false,
      },
      {
        ...row,
        tenantId: now,
        name: 'New version',
        offer: { id: second, family: first, code: code(second), title: null },
        cardRequired: false,
      },
      { ...row, tenantId: bare, name: 'No offer stored', offer: null, cardRequired: false },
      {
        ...row,
        tenantId: card,
        name: 'With a card',
        offer: { id: second, family: first, code: code(second), title: null },
        cardRequired: true,
      },
    ]);
    expect(ids((await walk({ offerFamily: first })).all)).toEqual([old, now, card]);
    expect(ids((await walk({ cardRequired: true })).all)).toEqual([card]);
    expect(ids((await walk({ cardRequired: false })).all)).toEqual([old, now, bare]);
    expect(ids((await walk({ offerFamily: first, cardRequired: false })).all)).toEqual([old, now]);
    expect((await walk({ offerFamily: uuid() })).all).toEqual([]);
  });
});

describe('the pages', () => {
  it('by last day, then company, also where a page ends among equal days and among trials without an end', async () => {
    await clear();
    const same = new Date(Date.now() + 5 * 86_400_000).toISOString().replace('Z', '123Z');
    const equal: string[] = [];
    for (let i = 0; i < RUNNING_PAGE + 5; i++) {
      // Every third one runs with a card, so the two halves of the statement are mixed.
      if (i % 3 > 0) equal.push(await data.company({ trialEnds: same }));
      else {
        const id = await data.company();
        const sub = await data.subscription(id, { status: 'trialing' });
        await data.sql(
          'update auth.subscription set trial_end = $2::timestamptz where id = $1::uuid',
          [sub, same],
        );
        equal.push(id);
      }
    }
    const before = await data.company({ trialEnds: 1 });
    const endless: string[] = [];
    for (let i = 0; i < RUNNING_PAGE; i++) {
      const id = await data.company();
      await data.subscription(id, { status: 'trialing', trialEnds: null });
      endless.push(id);
    }
    const { pages, all } = await walk();
    expect(pages.map((p) => p.length)).toEqual([50, 50, 6]);
    expect(ids(all)).toEqual([before, ...equal.sort(), ...endless.sort()]);
    expect((await walk({ cardRequired: false })).pages.map((p) => p.length)).toEqual([
      1 + equal.length - Math.ceil(equal.length / 3),
    ]);
  });

  it('exactly one full page has no next, and a page is one statement', async () => {
    await clear();
    for (let i = 0; i < RUNNING_PAGE; i++) await data.company({ trialEnds: 24 + i });
    const query = vi.fn(data.admin.query);
    expect((await runningTrials({}, { query } as SqlRunner)).trials).toHaveLength(RUNNING_PAGE);
    expect(query).toHaveBeenCalledTimes(1);
    expect((await walk()).pages.map((p) => p.length)).toEqual([50]);
  });

  it('a trial extended, bought, ended or closed between two pages neither repeats nor hides another', async () => {
    await clear();
    const made: string[] = [];
    for (let i = 0; i < RUNNING_PAGE * 2; i++) made.push(await data.company({ trialEnds: 24 + i }));
    const [extended, bought, shown, ended, closed] = [2, 3, 4, 60, 61].map(
      (i) => made[i] as string,
    );
    const { all } = await walk({}, async (page) => {
      if (page > 1) return;
      await data.sql(
        `update platform.tenant_billing set trial_ends_at = now() + interval '60 days' where tenant_id = $1::uuid`,
        [extended],
      );
      await data.subscription(bought as string, { status: 'active' });
      for (const id of [shown, ended]) {
        await data.sql(
          'update platform.tenant_billing set trial_ends_at = now() where tenant_id = $1::uuid',
          [id],
        );
      }
      await data.sql(`update platform.tenants set status = 'closed' where id = $1::uuid`, [closed]);
    });
    const others = made.filter((id) => ![extended, ended, closed].includes(id));
    expect(ids(all).filter((id) => others.includes(id))).toEqual(others);
    // The one that was extended stands where it stood and once more at its new day.
    expect(ids(all).filter((id) => id === extended)).toHaveLength(2);
    expect(ids(all)).not.toContain(ended);
    expect(ids(all)).not.toContain(closed);
  });
});

describe('the call', () => {
  const staff = staffApp();
  it('a cursor that is not ours and a family that is no id are refused', async () => {
    const owner = await signInStaff('owner');
    const code = (text: string) => Buffer.from(text).toString('base64url');
    const id = uuid();
    for (const cursor of [
      '',
      'x',
      'no base64url!',
      code('infinity'),
      code(`infinity|${id}|`),
      code('infinity|not-an-id'),
      code(`2027-02-30T00:00:00.000000Z|${id}`),
      // A year JavaScript knows and PostgreSQL does not.
      code(`0000-01-01T00:00:00.000000Z|${id}`),
      code(`2027-01-01|${id}`),
      code(`-infinity|${id}`),
      `${code(`infinity|${id}`)}=`,
    ]) {
      const res = await staff.call('trials.running', { cursor }, owner.cookie);
      expect(issuesOf(res), cursor).toEqual([{ path: 'cursor', code: 'invalid_cursor' }]);
    }
    const res = await staff.call('trials.running', { offerFamily: 'spring' }, owner.cookie);
    expect(issuesOf(res)).toEqual([{ path: 'offerFamily', code: 'invalid_id' }]);
    const last = code(`infinity|${'f'.repeat(8)}-ffff-ffff-ffff-${'f'.repeat(12)}`);
    expect((await staff.call('trials.running', { cursor: last }, owner.cookie)).data).toEqual({
      trials: [],
      next: null,
    });
  });

  it('support reads it (who may not: figures.test.ts)', async () => {
    const support = await signInStaff('support');
    const res = await staff.call('trials.running', {}, support.cookie);
    expect(res.status).toBe(200);
    expect(Object.keys(res.data as object).sort()).toEqual(['next', 'trials']);
  });
});
