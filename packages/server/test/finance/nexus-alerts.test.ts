// The store of the economic nexus alerts (track T15N, step T15NS03): an alert is raised once, also
// when many callers raise it together, the newest alert per region is read with the greatest
// period end, and an acknowledgement closes the alert with the older open ones, once. Every change
// has one audit row and one event with exactly the named keys, and tenants never meet.
import { getTenantDb, type TenantDb, type TestTenant } from '@erp/db';
import { newId } from '@erp/db/id';
import { createTestTenant, purgeTenant, withConn } from '@erp/db/testing';
import type { NexusRange } from '@erp/tax';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { inTenant } from '../../../db/test/contract/support.ts';
import {
  acknowledgeNexusAlert,
  type NexusAlertContext,
  NexusAlertNotFound,
  type NexusAudience,
  newestNexusAlerts,
  raiseNexusAlert,
} from '../../src/finance/nexus-alerts.ts';

const REACHED = 'finance.nexus.reached';
const CLOSED = 'finance.nexus.acknowledged';
const DAY = '2026-12-23';
const LAST_YEAR: NexusRange = { from: '2025-01-01', to: '2025-12-31' };
const THIS_YEAR: NexusRange = { from: '2026-01-01', to: DAY };
const PACK = '2026.1';
/** Nobody is told in this file: `nexus-notice.test.ts` has the notices. */
const NOBODY: NexusAudience = { userIds: [], features: [] };

let a: TestTenant;
let b: TestTenant;
let dbA: TenantDb;
let dbB: TenantDb;

beforeAll(async () => {
  a = await createTestTenant();
  b = await createTestTenant();
  dbA = getTenantDb(a.tenantId);
  dbB = getTenantDb(b.tenantId);
});
afterAll(async () => {
  for (const t of [a, b]) if (t) await purgeTenant(t.tenantId);
});

const as = (db: TenantDb, userId: string | null = newId()): NexusAlertContext => ({
  db,
  actor: { userId, staffId: null, requestId: 'test.finance.nexus-alerts' },
});

/** Raises for the company, with the day and the pack of this file unless told otherwise. */
const raise = (
  legalEntityId: string,
  region: string,
  range: NexusRange,
  { db = dbA, day = DAY, packVersion = PACK } = {},
) =>
  raiseNexusAlert(as(db), {
    legalEntityId,
    region,
    range,
    day,
    packVersion,
    audience: NOBODY,
  });

async function raised(...args: Parameters<typeof raise>): Promise<string> {
  const alert = await raise(...args);
  if (alert === null) throw new Error('the alert was not raised');
  return alert.id;
}

const admin = <T = Record<string, unknown>>(t: TestTenant, text: string, params: unknown[] = []) =>
  inTenant('admin', t.target, t.tenantId, (c) => c.query(text, params)) as Promise<T[]>;

/** The stored rows of a company, every column but the tenant and the time of creation. */
const rowsOf = (legalEntityId: string, t = a) =>
  admin<Record<string, unknown> & { id: string }>(
    t,
    `select id::text as id, region, reached_on::text as reached_on,
            period_from::text as period_from, period_to::text as period_to, pack_version,
            notified_at, acknowledged_at is not null as closed,
            acknowledged_by::text as acknowledged_by
       from tenant.tax_nexus_alerts where legal_entity_id = $1::uuid
      order by region, period_from`,
    [legalEntityId],
  );
const auditOf = (legalEntityId: string, action = REACHED, t = a) =>
  admin<{ object_kind: string; object_id: string; user: string | null; detail: unknown }>(
    t,
    `select object_kind, object_id, actor_user_id::text as user, detail from tenant.audit_log
      where action = $1 and detail->>'legalEntityId' = $2 order by at, id`,
    [action, legalEntityId],
  );
const eventsOf = (legalEntityId: string, topic = REACHED, t = a) =>
  admin<{ payload: unknown }>(
    t,
    `select payload from tenant.outbox
      where topic = $1 and payload->>'legalEntityId' = $2 order by id`,
    [topic, legalEntityId],
  );

/** How many rows, audit rows and events the raised alerts of a company have. */
const countsOf = async (legalEntityId: string, t = a) => ({
  rows: (await rowsOf(legalEntityId, t)).length,
  audit: (await auditOf(legalEntityId, REACHED, t)).length,
  events: (await eventsOf(legalEntityId, REACHED, t)).length,
});
const all = (n: number) => ({ rows: n, audit: n, events: n });

/** Every audit row and event of the tenant's alerts, whatever they hold. */
const logOf = async (t: TestTenant) => ({
  audit: await admin(
    t,
    `select id::text as id from tenant.audit_log where action like 'finance.nexus.%' order by id`,
  ),
  events: await admin(
    t,
    `select id::text as id from tenant.outbox where topic like 'finance.nexus.%' order by id`,
  ),
});

const errorOf = (work: Promise<unknown>) =>
  work.then(
    () => 'no error was thrown',
    (e: unknown) => e,
  );
const times = <T>(n: number, fn: (i: number) => Promise<T>) =>
  Promise.all(Array.from({ length: n }, (_, i) => fn(i)));
const two = (n: number) => String(n).padStart(2, '0');

describe('raiseNexusAlert', () => {
  it('writes one row, one audit row and one event, with no key but those named', async () => {
    const company = newId();
    const user = newId();
    // What a careless caller may hand over with the input reaches no stored text.
    const input = {
      legalEntityId: company.toUpperCase(),
      region: 'CA',
      range: { ...THIS_YEAR, sales: 77_123_456, transactions: 4321 },
      day: DAY,
      packVersion: PACK,
      sales: 77_123_456,
      audience: NOBODY,
    };
    const answer = await raiseNexusAlert(as(dbA, user), input);
    const id = answer?.id as string;
    expect(answer).toEqual({ id: expect.stringMatching(/^[0-9a-f-]{36}$/) });
    expect(await rowsOf(company)).toEqual([
      {
        id,
        region: 'CA',
        reached_on: DAY,
        period_from: '2026-01-01',
        period_to: DAY,
        pack_version: PACK,
        notified_at: null,
        closed: false,
        acknowledged_by: null,
      },
    ]);
    expect(await auditOf(company)).toStrictEqual([
      {
        object_kind: 'nexus_alert',
        object_id: id,
        user,
        detail: {
          legalEntityId: company,
          region: 'CA',
          periodFrom: '2026-01-01',
          periodTo: DAY,
          packVersion: PACK,
        },
      },
    ]);
    expect(await eventsOf(company)).toStrictEqual([
      { payload: { legalEntityId: company, region: 'CA' } },
    ]);
  });

  it('answers null and writes nothing for a range an alert covers', async () => {
    const company = newId();
    await raised(company, 'TX', { from: '2025-12-24', to: DAY });
    const before = await logOf(a);
    const covered: [string, NexusRange, string][] = [
      ['the same again', { from: '2025-12-24', to: DAY }, DAY],
      ['the same start a day later', { from: '2025-12-24', to: '2026-12-24' }, '2026-12-24'],
      ['the rolling range a day later', { from: '2025-12-25', to: '2026-12-24' }, '2026-12-24'],
      [
        'a rolling range that starts on the last day',
        { from: DAY, to: '2027-12-22' },
        '2027-12-22',
      ],
      ['an earlier period', LAST_YEAR, DAY],
    ];
    for (const [name, range, day] of covered) {
      expect(await raise(company, 'TX', range, { day }), name).toBeNull();
    }
    expect(await countsOf(company)).toEqual(all(1));
    expect(await logOf(a)).toEqual(before);
  });

  it('raises again for a range that starts the day after the last period ends', async () => {
    const company = newId();
    await raised(company, 'TX', { from: '2025-12-24', to: DAY });
    const next = { from: '2026-12-24', to: '2027-12-23' };
    expect(await raise(company, 'TX', next, { day: next.to })).not.toBeNull();
    expect(await countsOf(company)).toEqual(all(2));
  });

  it('keeps two regions, two companies and two tenants apart', async () => {
    const [one, other] = [newId(), newId()];
    await raised(one, 'CA', THIS_YEAR);
    expect(await raise(one, 'NY', THIS_YEAR)).not.toBeNull();
    expect(await raise(other, 'CA', THIS_YEAR)).not.toBeNull();
    expect(await raise(one, 'CA', THIS_YEAR, { db: dbB })).not.toBeNull();
    expect(await countsOf(one)).toEqual(all(2));
    expect(await countsOf(other)).toEqual(all(1));
    expect(await countsOf(one, b)).toEqual(all(1));
  });

  it('raises one alert for twenty calls at once with the same range', async () => {
    const company = newId();
    const answers = await times(20, () => raise(company, 'CA', THIS_YEAR));
    expect(answers.filter((x) => x !== null)).toHaveLength(1);
    expect(await countsOf(company)).toEqual(all(1));
  });

  it('raises one alert for twenty calls at once whose ranges overlap but start on other days', async () => {
    const company = newId();
    const answers = await times(20, (i) =>
      raise(company, 'TX', { from: `2025-12-${two(i + 1)}`, to: `2026-11-${two(i + 1)}` }),
    );
    expect(answers.filter((x) => x !== null)).toHaveLength(1);
    expect(await countsOf(company)).toEqual(all(1));
  });

  it('raises for ten companies in two regions at once, without a deadlock', async () => {
    const companies = Array.from({ length: 10 }, () => newId());
    const answers = await Promise.all(
      companies.flatMap((company, i) =>
        (i % 2 ? ['CA', 'NY'] : ['NY', 'CA']).map((region) => raise(company, region, THIS_YEAR)),
      ),
    );
    expect(answers.every((x) => x !== null)).toBe(true);
    for (const company of companies) expect(await countsOf(company)).toEqual(all(2));
  });

  it('answers null when the unique key refuses the row, the second guard behind the lock', async () => {
    const company = newId();
    // A writer that does not take the lock: its row is not committed when the store looks.
    const blocked = await withConn('admin', a.target, async (c) => {
      await c.query('begin');
      await c.query(`select set_config('app.tenant_id', $1, true)`, [a.tenantId]);
      await c.query(
        `insert into tenant.tax_nexus_alerts
           (tenant_id, id, legal_entity_id, region, reached_on, period_from, period_to, pack_version)
         values ($1::uuid, $2::uuid, $3::uuid, 'CA', $4::date, $5::date, $4::date, 'other')`,
        [a.tenantId, newId(), company, DAY, THIS_YEAR.from],
      );
      const answer = raise(company, 'CA', THIS_YEAR);
      const deadline = Date.now() + 10_000;
      for (;;) {
        const [row] = await c.query<{ n: number }>(
          `select count(*)::int as n from pg_locks w
             join pg_locks h on h.locktype = 'transactionid'
              and h.transactionid = w.transactionid and h.granted and h.pid = pg_backend_pid()
            where w.locktype = 'transactionid' and not w.granted`,
        );
        if (Number(row?.n) > 0) break;
        if (Date.now() > deadline) throw new Error('the raise never waited for the other row');
        await new Promise((resolve) => setTimeout(resolve, 20));
      }
      await c.query('commit');
      return await answer;
    });
    expect(blocked).toBeNull();
    expect(await countsOf(company)).toEqual({ rows: 1, audit: 0, events: 0 });
  });

  it('leaves nothing when the change fails, and can be raised afterwards', async () => {
    const company = newId();
    const before = await logOf(a);
    // `apply` throws: the table refuses the pack version.
    const long = { packVersion: 'x'.repeat(41) };
    expect(await errorOf(raise(company, 'CA', THIS_YEAR, long))).toMatchObject({ code: '23514' });
    // The audit row fails after the alert was inserted: the insert is undone with it.
    const input = {
      legalEntityId: company,
      region: 'CA',
      range: THIS_YEAR,
      day: DAY,
      packVersion: PACK,
      audience: NOBODY,
    };
    expect(await errorOf(raiseNexusAlert(as(dbA, 'nobody'), input))).toMatchObject({
      code: '22P02',
    });
    expect(await rowsOf(company)).toEqual([]);
    expect(await logOf(a)).toEqual(before);
    expect(await raise(company, 'CA', THIS_YEAR)).not.toBeNull();
    expect(await countsOf(company)).toEqual(all(1));
  });
});

describe('newestNexusAlerts', () => {
  it('answers the newest alert of each region with the greatest period end', async () => {
    const company = newId();
    await raised(company, 'NY', LAST_YEAR);
    const ny = await raised(company, 'NY', THIS_YEAR);
    const ca = await raised(company, 'CA', LAST_YEAR);
    await raised(newId(), 'TX', THIS_YEAR);
    const newest = await newestNexusAlerts(dbA, company);
    const open = {
      legalEntityId: company,
      reachedOn: DAY,
      packVersion: PACK,
      acknowledgedAt: null,
      acknowledgedBy: null,
    };
    expect([...newest]).toStrictEqual([
      [
        'CA',
        {
          alert: {
            id: ca,
            region: 'CA',
            periodFrom: '2025-01-01',
            periodTo: '2025-12-31',
            ...open,
          },
          lastPeriodTo: '2025-12-31',
        },
      ],
      [
        'NY',
        {
          alert: { id: ny, region: 'NY', periodFrom: '2026-01-01', periodTo: DAY, ...open },
          lastPeriodTo: DAY,
        },
      ],
    ]);
  });

  it('answers nothing for a company without an alert and for the company of another tenant', async () => {
    const company = newId();
    await raised(company, 'CA', THIS_YEAR);
    expect((await newestNexusAlerts(dbA, newId())).size).toBe(0);
    expect((await newestNexusAlerts(dbB, company)).size).toBe(0);
  });
});

describe('acknowledgeNexusAlert', () => {
  it('closes the alert once; a second call answers the stored row and writes nothing', async () => {
    const company = newId();
    const [first, second] = [newId(), newId()];
    const id = await raised(company, 'CA', THIS_YEAR);
    const alert = await acknowledgeNexusAlert(as(dbA, first), { alertId: id });
    expect(alert).toStrictEqual({
      id,
      legalEntityId: company,
      region: 'CA',
      reachedOn: DAY,
      periodFrom: '2026-01-01',
      periodTo: DAY,
      packVersion: PACK,
      acknowledgedAt: expect.stringMatching(/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/),
      acknowledgedBy: first,
    });
    const again = await acknowledgeNexusAlert(as(dbA, second), { alertId: id.toUpperCase() });
    expect(again).toStrictEqual(alert);
    expect((await newestNexusAlerts(dbA, company)).get('CA')?.alert).toStrictEqual(alert);
    expect(await auditOf(company, CLOSED)).toStrictEqual([
      {
        object_kind: 'nexus_alert',
        object_id: id,
        user: first,
        detail: { legalEntityId: company, region: 'CA', closed: [id] },
      },
    ]);
    expect(await eventsOf(company, CLOSED)).toStrictEqual([
      { payload: { legalEntityId: company, region: 'CA' } },
    ]);
  });

  it('closes once for twenty calls at once by two users, and the first user stays', async () => {
    const company = newId();
    const users = [newId(), newId()];
    const id = await raised(company, 'CA', THIS_YEAR);
    const answers = await times(20, (i) =>
      acknowledgeNexusAlert(as(dbA, users[i % 2]), { alertId: id }),
    );
    const audit = await auditOf(company, CLOSED);
    expect(audit).toHaveLength(1);
    expect(await eventsOf(company, CLOSED)).toHaveLength(1);
    const winner = audit[0]?.user;
    expect(users).toContain(winner);
    expect((await rowsOf(company)).map((r) => r.acknowledged_by)).toEqual([winner]);
    expect(new Set(answers.map((x) => x.acknowledgedBy))).toEqual(new Set([winner]));
    expect(new Set(answers.map((x) => x.acknowledgedAt)).size).toBe(1);
  });

  it('closes the older open alerts of the region in the same change, and no other', async () => {
    const [company, other] = [newId(), newId()];
    const user = newId();
    const old = await raised(company, 'CA', LAST_YEAR);
    const id = await raised(company, 'CA', THIS_YEAR);
    await raised(company, 'NY', LAST_YEAR);
    await raised(other, 'CA', LAST_YEAR);
    // The same company id in another tenant.
    await raised(company, 'CA', LAST_YEAR, { db: dbB });
    await acknowledgeNexusAlert(as(dbA, user), { alertId: id });
    const state = (rows: Record<string, unknown>[]) =>
      rows.map((r) => [r.region, r.period_from, r.closed, r.acknowledged_by]);
    expect(state(await rowsOf(company))).toEqual([
      ['CA', '2025-01-01', true, user],
      ['CA', '2026-01-01', true, user],
      ['NY', '2025-01-01', false, null],
    ]);
    expect(state(await rowsOf(other))).toEqual([['CA', '2025-01-01', false, null]]);
    expect(state(await rowsOf(company, b))).toEqual([['CA', '2025-01-01', false, null]]);
    expect((await auditOf(company, CLOSED)).map((r) => r.detail)).toStrictEqual([
      { legalEntityId: company, region: 'CA', closed: [id, old] },
    ]);
    expect(await eventsOf(company, CLOSED)).toHaveLength(1);
    // The older one is closed already: nothing more is written for it.
    const after = await acknowledgeNexusAlert(as(dbA), { alertId: old });
    expect(after.acknowledgedBy).toBe(user);
    expect(await auditOf(company, CLOSED)).toHaveLength(1);
  });

  it('leaves a newer alert open, and keeps who closed the older one', async () => {
    const company = newId();
    const [first, second] = [newId(), newId()];
    const old = await raised(company, 'CA', LAST_YEAR);
    const id = await raised(company, 'CA', THIS_YEAR);
    await acknowledgeNexusAlert(as(dbA, first), { alertId: old });
    expect((await rowsOf(company)).map((r) => r.acknowledged_by)).toEqual([first, null]);
    await acknowledgeNexusAlert(as(dbA, second), { alertId: id });
    expect((await rowsOf(company)).map((r) => r.acknowledged_by)).toEqual([first, second]);
    expect((await auditOf(company, CLOSED)).map((r) => r.detail)).toStrictEqual([
      { legalEntityId: company, region: 'CA', closed: [old] },
      { legalEntityId: company, region: 'CA', closed: [id] },
    ]);
  });

  it('closes only the alert it was asked for while the next period is raised', async () => {
    const companies = Array.from({ length: 5 }, () => newId());
    const user = newId();
    await Promise.all(
      companies.map(async (company) => {
        const old = await raised(company, 'CA', LAST_YEAR);
        const [alert, next] = await Promise.all([
          acknowledgeNexusAlert(as(dbA, user), { alertId: old }),
          raise(company, 'CA', THIS_YEAR),
        ]);
        expect(alert.acknowledgedBy).toBe(user);
        expect(next).not.toBeNull();
      }),
    );
    for (const company of companies) {
      expect((await rowsOf(company)).map((r) => r.acknowledged_by)).toEqual([user, null]);
      expect((await auditOf(company, CLOSED)).map((r) => r.detail)).toMatchObject([
        { closed: [expect.any(String)] },
      ]);
    }
  });

  it('leaves the alerts open when the change fails', async () => {
    const company = newId();
    const id = await raised(company, 'CA', THIS_YEAR);
    const before = await logOf(a);
    const failed = acknowledgeNexusAlert(as(dbA, 'nobody'), { alertId: id });
    expect(await errorOf(failed)).toMatchObject({ code: '22P02' });
    expect((await rowsOf(company)).map((r) => r.closed)).toEqual([false]);
    expect(await logOf(a)).toEqual(before);
  });

  it("answers another tenant's id as an unknown and a malformed one, and changes nothing", async () => {
    const company = newId();
    const id = await raised(company, 'CA', THIS_YEAR);
    const before = { rows: await rowsOf(company), a: await logOf(a), b: await logOf(b) };
    const errors: unknown[] = [];
    for (const alertId of [id, newId(), 'no-id', '']) {
      errors.push(await errorOf(acknowledgeNexusAlert(as(dbB), { alertId })));
    }
    for (const error of errors) {
      expect(error).toBeInstanceOf(NexusAlertNotFound);
      expect({ ...(error as Error), message: (error as Error).message }).toEqual({
        code: 'NOT_FOUND',
        name: 'NexusAlertNotFound',
        message: 'nexus alert not found',
      });
    }
    expect({ rows: await rowsOf(company), a: await logOf(a), b: await logOf(b) }).toEqual(before);
  });
});
