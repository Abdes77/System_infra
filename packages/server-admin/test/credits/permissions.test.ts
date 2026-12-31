// The staff rows of the nine `credits.*` procedures (T11CS04, Q11.37): no session is 401 on each;
// the owner passes the gate on each; `support` passes the three reads and is refused the six
// writes with 403 and no audit row, through a fake session and through the seeded support role
// signed in for real; every owner write that succeeds leaves one `platform.staff_audit` row with
// its action. Months 2015; the owner's writes run inside `creditsLock`.
import { adminContract, contractToJson } from '@erp/api-contract-admin';
import { closeConnections, restoreProcessEnv, withConn } from '@erp/db/testing';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { changesSomething, type StaffAuditEntry } from '../../src/audit.ts';
import { readSchedule } from '../../src/credits/schedule.ts';
import { readCreditMonth, setManualUptime } from '../../src/credits/store.ts';
import { adminTestApp, type StaffTestSession, signInStaff, staffApp } from '../../src/testing.ts';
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

/** The owner's writes. */
const MONTH = '2015-06';
/** Never given a figure: a write that got through would show here. */
const UNTOUCHED = '2015-01';
/** A month with a typed figure, for the reads of the real support session. */
const READ_MONTH = '2015-02';

const READS = ['credits.months', 'credits.month', 'credits.schedule'];
const WRITES = [
  'credits.setSchedule',
  'credits.setUptime',
  'credits.compute',
  'credits.apply',
  'credits.hold',
  'credits.waive',
];

/** Inputs every procedure refuses after the gate, before anything is looked up or written. */
const malformed: Record<string, unknown> = {
  'credits.months': {},
  'credits.month': { month: 'x' },
  'credits.schedule': undefined,
  'credits.setSchedule': { bands: [] },
  'credits.setUptime': { month: 'x', availabilityPct: 1 },
  'credits.compute': { month: 'x' },
  'credits.apply': { month: 'x' },
  'credits.hold': { month: 'x', held: true },
  'credits.waive': { tenantId: 'x', month: 'x', reason: 'x' },
};

/** Well-formed writes on `UNTOUCHED`: refused at the gate, they must change nothing. */
const writesOn = (month: string): Record<string, unknown> => ({
  'credits.setSchedule': { bands: [{ belowPct: 50, creditPct: 100 }] },
  'credits.setUptime': { month, availabilityPct: 10, note: 'support' },
  'credits.compute': { month },
  'credits.apply': { month },
  'credits.hold': { month, held: true },
  'credits.waive': { tenantId: newId(), month, reason: 'support' },
});

const fakeSession = (roleKey: string) => ({
  staffId: newId(),
  roleKey,
  secondFactor: true as const,
});

let mock: StripeMock;
let stripe: Awaited<ReturnType<typeof standIn>>['stripe'];

beforeAll(async () => {
  ({ mock, stripe } = await standIn());
  // The procedures use the default client, made on its first use.
  process.env.STRIPE_MOCK_URL = mock.url;
  await clearMonths(MONTH, UNTOUCHED, READ_MONTH);
  await setManualUptime(READ_MONTH, 99.5, 'support reads');
});

afterAll(async () => {
  await clearMonths(MONTH, UNTOUCHED, READ_MONTH);
  await mock.close();
});

/** Nothing reached the store: no figure for `UNTOUCHED`, the default bands (inside `creditsLock`). */
async function nothingWritten(): Promise<void> {
  expect(await readCreditMonth(UNTOUCHED)).toBeNull();
  expect(await readSchedule()).toEqual(DEFAULT_BANDS);
}

describe('credits: the gate', () => {
  it('names credits.read on the three reads and credits.manage on the six writes', () => {
    expect(READS.length + WRITES.length).toBe(Object.keys(malformed).length);
    const named = Object.fromEntries(
      contractToJson(adminContract)
        .procedures.filter((p) => p.path.startsWith('credits.'))
        .map((p) => [p.path, (p.meta as { permission: string }).permission]),
    );
    expect(named).toEqual({
      ...Object.fromEntries(READS.map((p) => [p, 'credits.read'])),
      ...Object.fromEntries(WRITES.map((p) => [p, 'credits.manage'])),
    });
    // The reads leave no audit row; every write leaves one.
    for (const path of READS) expect(changesSomething(path), path).toBe(false);
    for (const path of WRITES) expect(changesSomething(path), path).toBe(true);
  });

  it('refuses each procedure without a session with 401', async () => {
    const app = adminTestApp({ session: null });
    for (const path of [...READS, ...WRITES]) {
      const res = await app.call(path, malformed[path]);
      expect(res.status, path).toBe(401);
      expect(res.data, path).toMatchObject({ code: 'UNAUTHENTICATED' });
    }
  });

  it('lets the owner through the gate on each procedure', async () => {
    const written: StaffAuditEntry[] = [];
    const app = adminTestApp({
      session: fakeSession('owner'),
      audit: async (entry) => void written.push(entry),
    });
    for (const path of [...READS, ...WRITES]) {
      const res = await app.call(path, malformed[path]);
      expect(res.status, `${path}: ${JSON.stringify(res.data)}`).not.toBe(401);
      expect(res.status, path).not.toBe(403);
      expect(res.status, path).not.toBe(404);
      expect(res.status, path).not.toBe(501);
      expect(res.status, path).toBeLessThan(500);
    }
    // Every write was refused by its handler, so none left a row.
    expect(written).toEqual([]);
  });
});

describe('credits: support', () => {
  it('a fake support session passes the reads', async () => {
    const app = adminTestApp({ session: fakeSession('support'), audit: async () => undefined });
    expect((await app.call('credits.months', {})).status).toBe(200);
    expect((await app.call('credits.schedule')).status).toBe(200);
    const month = await app.call('credits.month', { month: READ_MONTH });
    expect(month.status, JSON.stringify(month.data)).toBe(200);
    expect(month.data).toMatchObject({ month: READ_MONTH, availabilityPct: 99.5 });
  });

  it(
    'a fake support session is refused each write with 403 and no audit row',
    async () => {
      const written: StaffAuditEntry[] = [];
      const app = adminTestApp({
        session: fakeSession('support'),
        audit: async (entry) => void written.push(entry),
      });
      const inputs = writesOn(UNTOUCHED);
      await creditsLock(async () => {
        for (const path of WRITES) {
          for (const input of [inputs[path], malformed[path]]) {
            const res = await app.call(path, input);
            expect(res.status, path).toBe(403);
            expect(res.data, path).toMatchObject({ code: 'FORBIDDEN', status: 403 });
          }
        }
        await nothingWritten();
      });
      expect(written).toEqual([]);
    },
    SLOW,
  );

  describe('signed in for real', () => {
    const staff = staffApp();
    let support: StaffTestSession;

    beforeAll(async () => {
      support = await signInStaff('support');
    });

    it('the seeded support role reads the months, a month and the schedule', async () => {
      const months = await staff.call('credits.months', { limit: 200 }, support.cookie);
      expect(months.status).toBe(200);
      const items = (months.data as { items: { month: string }[] }).items;
      expect(items.map((m) => m.month)).toContain(READ_MONTH);
      const month = await staff.call('credits.month', { month: READ_MONTH }, support.cookie);
      expect(month.status).toBe(200);
      const schedule = await staff.call('credits.schedule', undefined, support.cookie);
      expect(schedule.status).toBe(200);
      expect(schedule.data).toEqual({ bands: DEFAULT_BANDS });
    });

    it(
      'the seeded support role is refused each write and leaves no audit row',
      async () => {
        const inputs = writesOn(UNTOUCHED);
        await creditsLock(async () => {
          for (const path of WRITES) {
            const res = await staff.call(path, inputs[path], support.cookie);
            expect(res.status, path).toBe(403);
            expect(res.data, path).toMatchObject({ code: 'FORBIDDEN' });
          }
          await nothingWritten();
        });
        const rows = await withConn('migrator', 'platform', (c) =>
          c.query('select action from platform.staff_audit where staff_id = $1', [support.staffId]),
        );
        expect(rows).toEqual([]);
      },
      SLOW,
    );
  });
});

describe('credits: the owner', () => {
  const staff = staffApp();
  let owner: StaffTestSession;

  beforeAll(async () => {
    owner = await signInStaff('owner');
  });

  it(
    'each write that succeeds leaves one audit row with its action',
    async () => {
      await creditsLock(async () => {
        const kept = await tenantWithCustomer(stripe);
        const waived = await tenantWithCustomer(stripe);
        await plant(mock, { customer: kept.customer, amount_excluding_tax: 10_000, month: MONTH });
        await plant(mock, {
          customer: waived.customer,
          amount_excluding_tax: 20_000,
          month: MONTH,
        });
        const calls: Record<string, number> = {};
        const call = async (path: string, input: unknown) => {
          const res = await staff.call(path, input, owner.cookie);
          expect(res.status, `${path}: ${JSON.stringify(res.data)}`).toBe(200);
          calls[path] = (calls[path] ?? 0) + 1;
          return res.data as Record<string, unknown>;
        };

        // The default bands written back.
        expect(await call('credits.setSchedule', { bands: DEFAULT_BANDS })).toEqual({
          bands: DEFAULT_BANDS,
        });
        await call('credits.setUptime', { month: MONTH, availabilityPct: 98, note: 'owner' });
        let page = await call('credits.compute', { month: MONTH });
        while (!page.done) {
          page = await call('credits.compute', { month: MONTH, after: page.next });
        }
        const row = await call('credits.waive', {
          tenantId: waived.tenantId,
          month: MONTH,
          reason: 'goodwill',
        });
        expect(row).toMatchObject({ state: 'waived', reason: 'goodwill' });
        await call('credits.hold', { month: MONTH, held: true });
        await call('credits.hold', { month: MONTH, held: false });
        let applied = await call('credits.apply', { month: MONTH });
        let total = applied.applied as number;
        while (!applied.done) {
          applied = await call('credits.apply', { month: MONTH, after: applied.next });
          total += applied.applied as number;
        }
        expect(total).toBe(1);

        const rows = await withConn('migrator', 'platform', (c) =>
          c.query<{ action: string; target: string | null }>(
            `select action, target from platform.staff_audit
              where staff_id = $1 order by at`,
            [owner.staffId],
          ),
        );
        const counts: Record<string, number> = {};
        for (const r of rows) counts[r.action] = (counts[r.action] ?? 0) + 1;
        expect(counts).toEqual(calls);
        expect(Object.keys(counts).sort()).toEqual([...WRITES].sort());
        expect(rows.find((r) => r.action === 'credits.waive')?.target).toBe(
          `tenant:${waived.tenantId}`,
        );
      });
    },
    SLOW,
  );

  it('a write the handler refuses leaves no audit row', async () => {
    const before = await withConn('migrator', 'platform', (c) =>
      c.query('select id from platform.staff_audit where staff_id = $1', [owner.staffId]),
    );
    for (const path of WRITES) {
      const res = await staff.call(path, malformed[path], owner.cookie);
      expect(res.status, path).toBe(422);
    }
    const after = await withConn('migrator', 'platform', (c) =>
      c.query('select id from platform.staff_audit where staff_id = $1', [owner.staffId]),
    );
    expect(after).toEqual(before);
    expect(await readCreditMonth(UNTOUCHED)).toBeNull();
  });
});
