// The `credits.*` procedures of the staff API (T11CS04, Q11.35): each validation rule, answered
// before anything is looked up, and a month through the API: the figure typed, computed until
// `done`, the month and its rows, one credit waived, a held month refusing to apply, the rest
// applied once. The procedures use the default `stripeClient()`, pointed at this file's stand-in
// before the first call. Months 2016; the month's work runs inside `creditsLock`.
import { closeConnections, restoreProcessEnv } from '@erp/db/testing';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import type { StaffAuditEntry } from '../../src/audit.ts';
import { monthOf } from '../../src/credits/calendar.ts';
import { ADMIN_TEST_HOST, adminTestApp } from '../../src/testing.ts';
import {
  clearMonths,
  creditsLock,
  DEFAULT_BANDS,
  newId,
  plant,
  SLOW,
  type StripeMock,
  standIn,
  tenantWithCustomer,
} from './support.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
const envBefore = vi.hoisted(() => {
  vi.resetModules();
  return { ...process.env };
});
afterAll(async () => {
  restoreProcessEnv(envBefore);
  await closeConnections();
  vi.resetModules();
});

/** The month the API works through. */
const MONTH = '2016-03';
/** A month that is over and never has a figure. */
const EMPTY = '2016-01';
/** A month that only gets a typed figure (the multipart call). */
const TYPED = '2016-05';

let mock: StripeMock;
let stripe: Awaited<ReturnType<typeof standIn>>['stripe'];
const app = adminTestApp({
  session: { staffId: newId(), roleKey: 'owner', secondFactor: true },
});

beforeAll(async () => {
  ({ mock, stripe } = await standIn());
  process.env.STRIPE_MOCK_URL = mock.url;
  await clearMonths(MONTH, EMPTY, TYPED);
});

afterAll(async () => {
  await clearMonths(MONTH, EMPTY, TYPED);
  await mock.close();
});

type Body = { code?: string; data?: { issues?: { path: string; code: string }[] } };

/** The issues of a `VALIDATION` answer (422); fails on any other answer. */
async function issuesOf(path: string, input: unknown): Promise<{ path: string; code: string }[]> {
  const res = await app.call(path, input);
  expect(res.status, `${path}: ${JSON.stringify(res.data)}`).toBe(422);
  const body = res.data as Body;
  expect(body.code).toBe('VALIDATION');
  return body.data?.issues ?? [];
}

const one = (path: string, code: string) => [{ path, code }];

describe('credits: validation', () => {
  const thisMonth = monthOf(new Date());

  it('a malformed month is refused before anything is looked up', async () => {
    // `0000-01` has the shape, but the database has no year 0000: refused, never a 500.
    for (const month of ['x', '2016-13', '2016-3', '16-03', '2016-03-01', '', '0000-01']) {
      expect(await issuesOf('credits.month', { month })).toEqual(one('month', 'invalid_month'));
      expect(await issuesOf('credits.compute', { month })).toEqual(one('month', 'invalid_month'));
      expect(await issuesOf('credits.apply', { month })).toEqual(one('month', 'invalid_month'));
      expect(await issuesOf('credits.hold', { month, held: true })).toEqual(
        one('month', 'invalid_month'),
      );
      expect(
        await issuesOf('credits.setUptime', { month, availabilityPct: 99, note: null }),
      ).toEqual(one('month', 'invalid_month'));
      expect(await issuesOf('credits.waive', { tenantId: newId(), month, reason: 'r' })).toEqual(
        one('month', 'invalid_month'),
      );
    }
  });

  it('a note another staff member typed in the same browser is refused, nothing written', async () => {
    const res = await app.call('credits.setUptime', {
      month: EMPTY,
      availabilityPct: 99,
      note: 'typed by another',
      staffId: newId(),
    });
    expect([res.status, JSON.stringify(res.data)]).toEqual([
      409,
      expect.stringContaining('other_staff'),
    ]);
    const months = await app.call('credits.months', { limit: 200 });
    expect(JSON.stringify(months.data)).not.toContain('typed by another');
  });

  it('cursors and `after` are checked', async () => {
    for (const cursor of ['x', '0000-12']) {
      expect(await issuesOf('credits.months', { cursor })).toEqual(one('cursor', 'invalid_month'));
    }
    expect(await issuesOf('credits.month', { month: MONTH, cursor: 'x' })).toEqual(
      one('cursor', 'invalid_cursor'),
    );
    expect(await issuesOf('credits.compute', { month: MONTH, after: 'x' })).toEqual(
      one('after', 'invalid_cursor'),
    );
    expect(await issuesOf('credits.apply', { month: MONTH, after: 'x' })).toEqual(
      one('after', 'invalid_cursor'),
    );
  });

  it('`limit` is 1 to 200', async () => {
    for (const limit of [0, 201, 1.5]) {
      expect((await app.call('credits.months', { limit })).status, String(limit)).toBe(400);
      expect((await app.call('credits.month', { month: MONTH, limit })).status, String(limit)).toBe(
        400,
      );
    }
    expect((await app.call('credits.months', { limit: 200 })).status).toBe(200);
  });

  it('a typed figure is for a month that is over, 0 to 100, with a note of at most 500 characters', async () => {
    expect(await issuesOf('credits.setUptime', { month: thisMonth, availabilityPct: 99 })).toEqual(
      one('month', 'month_not_over'),
    );
    expect(await issuesOf('credits.setUptime', { month: '2999-01', availabilityPct: 99 })).toEqual(
      one('month', 'month_not_over'),
    );
    for (const availabilityPct of [-0.1, 100.01, 101]) {
      expect(await issuesOf('credits.setUptime', { month: EMPTY, availabilityPct })).toEqual(
        one('availabilityPct', 'out_of_range'),
      );
    }
    expect(
      await issuesOf('credits.setUptime', {
        month: EMPTY,
        availabilityPct: 99,
        note: 'n'.repeat(501),
      }),
    ).toEqual(one('note', 'too_long'));
    expect(
      await issuesOf('credits.setUptime', {
        month: 'x',
        availabilityPct: 101,
        note: 'n'.repeat(501),
      }),
    ).toEqual([
      { path: 'month', code: 'invalid_month' },
      { path: 'availabilityPct', code: 'out_of_range' },
      { path: 'note', code: 'too_long' },
    ]);
  });

  it('the bands are 1 to 10, in range, distinct, with credit ascending as availability falls', async () => {
    expect(await issuesOf('credits.setSchedule', { bands: [] })).toEqual(one('bands', 'count'));
    const eleven = Array.from({ length: 11 }, (_, i) => ({ belowPct: 99 - i, creditPct: i + 1 }));
    expect(await issuesOf('credits.setSchedule', { bands: eleven })).toEqual(one('bands', 'count'));
    expect(
      await issuesOf('credits.setSchedule', { bands: [{ belowPct: 101, creditPct: 10 }] }),
    ).toEqual(one('bands.0', 'out_of_range'));
    expect(
      await issuesOf('credits.setSchedule', {
        bands: [
          { belowPct: 99, creditPct: 10 },
          { belowPct: 99, creditPct: 20 },
        ],
      }),
    ).toEqual(one('bands.1', 'duplicate_band'));
    const notAscending = await issuesOf('credits.setSchedule', {
      bands: [
        { belowPct: 99.9, creditPct: 25 },
        { belowPct: 99, creditPct: 10 },
      ],
    });
    expect(notAscending.map((i) => i.code)).toEqual(['credit_not_ascending']);
    expect(notAscending[0]?.path).toMatch(/^bands\.\d$/);
  });

  it('a waiver names a tenant id and a reason of 1 to 500 characters', async () => {
    expect(await issuesOf('credits.waive', { tenantId: 'x', month: EMPTY, reason: 'r' })).toEqual(
      one('tenantId', 'invalid_id'),
    );
    for (const reason of ['', '   ']) {
      expect(await issuesOf('credits.waive', { tenantId: newId(), month: EMPTY, reason })).toEqual(
        one('reason', 'required'),
      );
    }
    expect(
      await issuesOf('credits.waive', { tenantId: newId(), month: EMPTY, reason: 'r'.repeat(501) }),
    ).toEqual(one('reason', 'too_long'));
  });

  it('a month without a figure: not found to read, hold and waive; refused to compute and apply', async () => {
    expect((await app.call('credits.month', { month: EMPTY })).status).toBe(404);
    expect((await app.call('credits.hold', { month: EMPTY, held: true })).status).toBe(404);
    const waive = await app.call('credits.waive', {
      tenantId: newId(),
      month: EMPTY,
      reason: 'r',
    });
    expect(waive.status).toBe(404);
    expect(waive.data).toMatchObject({ code: 'NOT_FOUND' });
    expect(await issuesOf('credits.compute', { month: EMPTY })).toEqual(one('month', 'no_uptime'));
    expect(await issuesOf('credits.apply', { month: EMPTY })).toEqual(one('month', 'not_computed'));
    expect(await issuesOf('credits.compute', { month: thisMonth })).toEqual(
      one('month', 'month_not_over'),
    );
  });
});

describe('credits: the audit row of a write sent as multipart', () => {
  it('names the month and the figure as the row of a JSON call does', async () => {
    const written: StaffAuditEntry[] = [];
    const audited = adminTestApp({
      session: { staffId: newId(), roleKey: 'owner', secondFactor: true },
      audit: async (entry) => void written.push(entry),
    });
    const input = { month: TYPED, availabilityPct: 97.5, note: 'typed' };
    const form = new FormData();
    form.set('data', JSON.stringify({ json: input, meta: [], maps: [] }));
    const res = await audited.fetch(
      new Request(`https://${ADMIN_TEST_HOST}/api/rpc/credits/setUptime`, {
        method: 'POST',
        body: form,
      }),
    );
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ json: { month: TYPED, availabilityPct: 97.5 } });
    expect(written).toHaveLength(1);
    expect(written[0]).toMatchObject({ procedure: 'credits.setUptime', input });
  });
});

describe('credits: a month through the API', () => {
  it(
    'types the figure, computes until done, waives one, refuses to apply while held, applies once',
    async () => {
      await creditsLock(async () => {
        const tenants = [
          await tenantWithCustomer(stripe),
          await tenantWithCustomer(stripe),
          await tenantWithCustomer(stripe),
        ].sort((a, b) => (a.tenantId < b.tenantId ? -1 : 1));
        const fees = [10_000, 20_000, 30_000];
        for (const [i, t] of tenants.entries()) {
          await plant(mock, {
            customer: t.customer,
            amount_excluding_tax: fees[i] as number,
            month: MONTH,
          });
        }
        const call = async (path: string, input: unknown, status = 200) => {
          const res = await app.call(path, input);
          expect(res.status, `${path}: ${JSON.stringify(res.data)}`).toBe(status);
          return res.data as Record<string, unknown>;
        };

        expect(await call('credits.schedule', undefined)).toEqual({ bands: DEFAULT_BANDS });

        // 98 % is below 99: a credit of 25 %.
        const typed = await call('credits.setUptime', {
          month: MONTH,
          availabilityPct: 98,
          note: 'typed by staff',
        });
        expect(typed).toMatchObject({
          month: MONTH,
          availabilityPct: 98,
          source: 'manual',
          held: false,
          computedAt: null,
          appliedAt: null,
        });

        let page = await call('credits.compute', { month: MONTH });
        let pages = 1;
        while (!page.done) {
          expect(typeof page.next).toBe('string');
          page = await call('credits.compute', { month: MONTH, after: page.next });
          pages++;
        }
        expect(pages).toBeLessThan(100);
        expect(page).toMatchObject({ month: MONTH, done: true, next: null });
        expect(typeof page.computedAt).toBe('string');
        // Tenants of other files have customers of other stand-ins: they fail by code only.
        for (const f of page.failed as Record<string, unknown>[]) {
          expect(Object.keys(f).sort()).toEqual(['code', 'tenantId']);
          expect(tenants.map((t) => t.tenantId)).not.toContain(f.tenantId);
        }

        const months = await call('credits.months', { limit: 200 });
        const listed = (months.items as { month: string }[]).find((m) => m.month === MONTH);
        expect(listed).toMatchObject({ month: MONTH, availabilityPct: 98, held: false });

        // The rows, one page of one at a time.
        const ours = new Set(tenants.map((t) => t.tenantId));
        const rows: Record<string, unknown>[] = [];
        let cursor: string | undefined;
        do {
          const res = await call('credits.month', {
            month: MONTH,
            limit: 1,
            ...(cursor ? { cursor } : {}),
          });
          expect(res).toMatchObject({ month: MONTH, availabilityPct: 98 });
          const items = res.items as Record<string, unknown>[];
          expect(items.length).toBeLessThanOrEqual(1);
          rows.push(...items);
          cursor = (res.nextCursor as string | null) ?? undefined;
        } while (cursor);
        const mine = rows.filter((r) => ours.has(r.tenantId as string));
        expect(mine).toHaveLength(3);
        for (const [i, t] of tenants.entries()) {
          expect(mine.find((r) => r.tenantId === t.tenantId)).toMatchObject({
            feeMinor: fees[i],
            currency: 'eur',
            creditPct: 25,
            creditMinor: (fees[i] as number) / 4,
            state: 'computed',
            appliedAt: null,
          });
        }
        const all = await call('credits.month', { month: MONTH, limit: 200 });
        expect((all.items as unknown[]).length).toBe(rows.length);

        const [first, second, third] = tenants as [
          (typeof tenants)[0],
          (typeof tenants)[0],
          (typeof tenants)[0],
        ];
        const waived = await call('credits.waive', {
          tenantId: second.tenantId,
          month: MONTH,
          reason: '  goodwill already given  ',
        });
        expect(waived).toMatchObject({
          tenantId: second.tenantId,
          state: 'waived',
          reason: 'goodwill already given',
          creditMinor: 5_000,
        });
        // A waived credit cannot be waived again.
        expect(
          await issuesOf('credits.waive', { tenantId: second.tenantId, month: MONTH, reason: 'r' }),
        ).toEqual(one('month', 'not_waivable'));

        expect(await call('credits.hold', { month: MONTH, held: true })).toMatchObject({
          month: MONTH,
          held: true,
        });
        expect(await issuesOf('credits.apply', { month: MONTH })).toEqual(
          one('month', 'month_held'),
        );
        expect(await call('credits.hold', { month: MONTH, held: false })).toMatchObject({
          held: false,
        });

        let applied = await call('credits.apply', { month: MONTH });
        let total = applied.applied as number;
        while (!applied.done) {
          applied = await call('credits.apply', { month: MONTH, after: applied.next });
          total += applied.applied as number;
        }
        expect(applied).toMatchObject({ done: true, next: null, failed: [] });
        expect(total).toBe(2);

        // Applied once: one balance transaction each, none for the waived tenant.
        const txns = (customer: string) => mock.state.balanceTransactions.get(customer) ?? [];
        expect(txns(first.customer).map((t) => t.amount)).toEqual([-2_500]);
        expect(txns(third.customer).map((t) => t.amount)).toEqual([-7_500]);
        expect(txns(second.customer)).toEqual([]);
        expect(await call('credits.apply', { month: MONTH })).toMatchObject({
          applied: 0,
          done: true,
        });
        expect(txns(first.customer)).toHaveLength(1);

        const after = await call('credits.month', { month: MONTH, limit: 200 });
        const states = Object.fromEntries(
          (after.items as { tenantId: string; state: string }[])
            .filter((r) => ours.has(r.tenantId))
            .map((r) => [r.tenantId, r.state]),
        );
        expect(states).toEqual({
          [first.tenantId]: 'applied',
          [second.tenantId]: 'waived',
          [third.tenantId]: 'applied',
        });
        const done = await call('credits.months', { limit: 200 });
        const month = (done.items as { month: string; appliedAt: string | null }[]).find(
          (m) => m.month === MONTH,
        );
        expect(typeof month?.appliedAt).toBe('string');
      });
    },
    SLOW,
  );
});
