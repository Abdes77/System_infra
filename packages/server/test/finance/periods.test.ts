// Period locks (docs/design/part-15.md D9 and 4.4, step T15DS03): `finance.periods.*` through the
// API with every refusal, `assertPeriodOpen` against the guard of migration 1510 over one table of
// cases, and the races between a posting and a locking on two connections. Every case makes its own
// companies, so none depends on another.
import {
  commitChange,
  type JsonObject,
  type SqlRunner,
  type TenantWriteTx,
  ValidationError,
} from '@erp/db';
import { newId } from '@erp/db/id';
import { withConn } from '@erp/db/testing';
import { lockEntityCurrency } from '@erp/records/entities';
import { beforeAll, describe, expect, it } from 'vitest';
import {
  draftInvoice,
  lockPeriod as insertLock,
  newEntity,
  OK,
  postOutcome,
  setTenant,
} from '../../../db/test/documents/support.ts';
import { tenantRows } from '../../../db/test/tenant-rows.ts';
import {
  assertPeriodOpen,
  fiscalPeriodOf,
  lockPeriod,
  PeriodConflict,
  PeriodNotFound,
  reopenPeriod,
} from '../../src/finance/periods.ts';
import { testApp } from '../../src/testing.ts';
import { answer, crmWorkspace, type RoleName, type Workspace } from '../procedures/support.ts';

interface Lock {
  legalEntityId: string;
  area: string;
  lockedThrough: string;
  reason: string;
  version: number;
}
interface List {
  locks: Lock[];
  areas: string[];
}
interface Refusal {
  code: string;
  data?: { issues?: { path: string; code: string }[]; reason?: string };
}

const KEY = 'finance.periods';
const app = testApp();
/** `finance.periods` on. */
let ws: Workspace;
/** The key off, as in every plan; its companies are the foreign ones. */
let bare: Workspace;

beforeAll(async () => {
  [ws, bare] = await Promise.all([crmWorkspace(), crmWorkspace()]);
  await withConn('migrator', 'platform', async (c) => {
    await c.query('insert into platform.features (key) values ($1) on conflict do nothing', [KEY]);
    await c.query(
      `insert into platform.tenant_overrides (tenant_id, features) values ($1, $2::text::jsonb)
       on conflict (tenant_id) do update
         set features = platform.tenant_overrides.features || excluded.features`,
      [ws.tenantId, JSON.stringify({ [KEY]: true })],
    );
  });
}, 180_000);

const call = <T = Lock>(path: string, input?: unknown, role: RoleName = 'admin', at = ws) =>
  answer<T>(app.as(at.members[role].session, at.host).call(`finance.periods.${path}`, input));

/** The body of a call that must pass. */
async function passed<T = Lock>(path: string, input?: unknown, role?: RoleName): Promise<T> {
  const res = await call<T>(path, input, role);
  expect(res.status, JSON.stringify(res.data)).toBe(200);
  return res.data;
}

/** What a refused call answered: its code, with the issues or the reason of a conflict. */
async function refused(path: string, input: unknown, role?: RoleName, at?: Workspace) {
  const { status, data } = await call<Refusal>(path, input, role, at);
  const { issues, reason } = data.data ?? {};
  return { status, code: data.code, ...(issues ? { issues } : {}), ...(reason ? { reason } : {}) };
}
const invalid = (...issues: [path: string, code: string][]) => ({
  status: 422,
  code: 'VALIDATION',
  issues: issues.map(([path, code]) => ({ path, code })),
});
const NOT_FOUND = { status: 404, code: 'NOT_FOUND' };
const NOT_FOUND_ANSWER = { status: 404, data: { code: 'NOT_FOUND' } };
const STALE = { status: 409, code: 'CONFLICT', reason: 'version' };

/** Runs `fn` in a transaction of the tenant as `role`, and commits it. */
const inTenant = <T>(role: 'admin' | 'client', fn: (c: SqlRunner) => Promise<T>, at = ws) =>
  withConn(role, 'tenant', async (c) => {
    await c.query('begin');
    await setTenant(c, at.tenantId);
    const out = await fn(c);
    await c.query('commit');
    return out;
  });

/** A new company; answers its id. */
async function company(over: JsonObject = {}, at = ws): Promise<string> {
  const row = { ...(tenantRows.legal_entities?.(at.tenantId).row as JsonObject), ...over };
  const names = Object.keys(row);
  await inTenant(
    'admin',
    (c) =>
      c.query(
        `insert into tenant.legal_entities (${names.join(', ')})
         values (${names.map((_, i) => `$${i + 1}`).join(', ')})`,
        Object.values(row),
      ),
    at,
  );
  return String(row.id);
}

const storedLocks = (entityId: string) =>
  inTenant('admin', (c) =>
    c.query(
      `select area, locked_through::text as through, reason, version, updated_by::text as by
         from tenant.period_locks where legal_entity_id = $1::uuid order by area`,
      [entityId],
    ),
  );

/** The audit rows and the events of one company's locks, oldest first. */
const trailOf = (entityId: string) =>
  inTenant('admin', async (c) => ({
    audit: await c.query(
      `select action, object_kind as kind, object_id as id, detail, actor_user_id::text as by
         from tenant.audit_log where object_id like $1 || ':%' order by at, id`,
      [entityId],
    ),
    events: await c.query(
      `select topic, payload from tenant.outbox where payload->>'legalEntityId' = $1 order by id`,
      [entityId],
    ),
  }));

const lockInput = (legalEntityId: string, through: string, area = 'sales') => ({
  legalEntityId,
  area,
  through,
});

const actor = { userId: newId(), staffId: null, requestId: 'test.finance.periods' };
/** The call context of the functions, with a clock. */
const ctxAt = (now: string) => ({ db: ws.db, actor, now: () => new Date(now) });

/** The issues or the name of the error a call rejects with. */
const errorOf = (p: Promise<unknown>) =>
  p.then(
    () => 'no error',
    (e: unknown) => (e instanceof ValidationError ? e.issues : (e as Error).name),
  );

// ---------- fiscalPeriodOf ----------

describe('fiscalPeriodOf', () => {
  it.each([
    [1, '2026-01-01', 'FY2026-P01', '2026-01-01', '2026-01-31'],
    [1, '2026-12-31', 'FY2026-P12', '2026-12-01', '2026-12-31'],
    [4, '2026-06-15', 'FY2027-P03', '2026-06-01', '2026-06-30'],
    [4, '2027-03-31', 'FY2027-P12', '2027-03-01', '2027-03-31'],
    [4, '2027-04-01', 'FY2028-P01', '2027-04-01', '2027-04-30'],
    [12, '2026-11-30', 'FY2026-P12', '2026-11-01', '2026-11-30'],
    [12, '2026-12-01', 'FY2027-P01', '2026-12-01', '2026-12-31'],
    [12, '2027-01-31', 'FY2027-P02', '2027-01-01', '2027-01-31'],
  ])('periods fiscal: start month %i, day %s is %s', (month, day, label, start, end) => {
    expect(fiscalPeriodOf(month, day)).toEqual({ label, start, end });
  });

  it('periods fiscal: February ends on the 29th in a leap year only', () => {
    expect(fiscalPeriodOf(1, '2028-02-29').end).toBe('2028-02-29');
    expect(fiscalPeriodOf(4, '2028-02-01').end).toBe('2028-02-29');
    expect(fiscalPeriodOf(12, '2027-02-01').end).toBe('2027-02-28');
    expect(() => fiscalPeriodOf(1, '2027-02-29')).toThrow(RangeError);
  });

  it('periods fiscal: the twelve periods of a year follow each other from its start to its end', () => {
    for (const month of [1, 4, 12]) {
      let day = fiscalPeriodOf(month, `2026-${String(month).padStart(2, '0')}-01`).start;
      for (let n = 1; n <= 12; n++) {
        const period = fiscalPeriodOf(month, day);
        expect(period.start).toBe(day);
        expect(period.label).toBe(`FY${month === 1 ? 2026 : 2027}-P${String(n).padStart(2, '0')}`);
        day = new Date(Date.parse(period.end) + 86_400_000).toISOString().slice(0, 10);
      }
    }
  });
});

// ---------- the procedures ----------

describe('finance.periods.list', () => {
  it('periods list: every member reads the locks by company then area, and the areas', async () => {
    const [a, b] = (await Promise.all([company(), company()])).sort() as [string, string];
    await passed('lock', lockInput(b, '2025-01-31', 'sales'));
    await passed('lock', lockInput(a, '2025-02-28', 'sales'));
    await passed('lock', lockInput(a, '2025-03-31', 'payroll'));
    const lock = { reason: '', version: 1 };
    const ofA = [
      { ...lockInput(a, '', 'payroll'), lockedThrough: '2025-03-31', ...lock },
      { ...lockInput(a, '', 'sales'), lockedThrough: '2025-02-28', ...lock },
    ].map(({ through: _, ...rest }) => rest);
    const ofB = { legalEntityId: b, area: 'sales', lockedThrough: '2025-01-31', ...lock };

    const all = await passed<List>('list', undefined, 'viewer');
    expect(all.locks.filter((l) => l.legalEntityId === a || l.legalEntityId === b)).toEqual([
      ...ofA,
      ofB,
    ]);
    // One company's locks; the areas stay those of the whole tenant.
    const one = await passed<List>('list', { legalEntityId: b.toUpperCase() }, 'viewer');
    expect(one.locks).toEqual([ofB]);
    for (const { areas } of [all, one]) {
      expect(areas.slice(0, 5)).toEqual(['sales', 'purchases', 'inventory', 'ledger', 'all']);
      expect(areas).toContain('payroll');
      expect(new Set(areas).size).toBe(areas.length);
    }
  });

  it('periods list: an unknown, a malformed and a foreign company answer the same, no lock', async () => {
    const foreign = await company({}, bare);
    await inTenant('admin', (c) => insertLock(c, bare.tenantId, foreign, '2025-01-31'), bare);
    for (const id of [foreign, newId(), 'no-uuid', '']) {
      expect((await passed<List>('list', { legalEntityId: id })).locks, id).toEqual([]);
    }
    const all = await passed<List>('list');
    expect(all.locks.map((l) => l.legalEntityId)).not.toContain(foreign);
  });
});

describe('finance.periods.lock', () => {
  it('periods lock: the first lock is stored and audited, with its event', async () => {
    const id = await company();
    const lock = await passed('lock', lockInput(id.toUpperCase(), '2025-01-31'));
    expect(lock).toEqual({
      legalEntityId: id,
      area: 'sales',
      lockedThrough: '2025-01-31',
      reason: '',
      version: 1,
    });
    const by = ws.members.admin.userId;
    expect(await storedLocks(id)).toEqual([
      { area: 'sales', through: '2025-01-31', reason: '', version: 1, by },
    ]);
    expect(await trailOf(id)).toEqual({
      audit: [
        {
          action: 'finance.period.lock',
          kind: 'period_lock',
          id: `${id}:sales`,
          detail: { changes: { lockedThrough: [null, '2025-01-31'], reason: [null, ''] } },
          by,
        },
      ],
      events: [
        {
          topic: 'finance.period.locked',
          payload: { legalEntityId: id, area: 'sales', through: '2025-01-31' },
        },
      ],
    });
  });

  it('periods lock: a second lock moves on, never back or to the same day', async () => {
    const id = await company();
    await passed('lock', lockInput(id, '2025-01-31'));
    for (const day of ['2025-01-31', '2024-12-31']) {
      expect(await refused('lock', lockInput(id, day))).toEqual(invalid(['through', 'not_later']));
    }
    const next = await passed('lock', { ...lockInput(id, '2025-03-31'), expectedVersion: 1 });
    expect(next).toMatchObject({ lockedThrough: '2025-03-31', version: 2 });
    const { audit, events } = await trailOf(id);
    expect(audit.map((a) => a.detail)).toEqual([
      { changes: { lockedThrough: [null, '2025-01-31'], reason: [null, ''] } },
      { changes: { lockedThrough: ['2025-01-31', '2025-03-31'], reason: ['', ''] } },
    ]);
    expect(events).toHaveLength(2);
  });

  it('periods lock: a wrong area or day is refused with its code, nothing written', async () => {
    const id = await company({ fiscal_year_start_month: 4 });
    for (const area of ['', 'Sales', 'sa les', '1sales', `a${'b'.repeat(20)}`, 'sales\n']) {
      expect(await refused('lock', lockInput(id, '2025-01-31', area)), area).toEqual(
        invalid(['area', 'invalid_area']),
      );
    }
    for (const day of ['', '2025-02-30', '2025-1-31', '2025-01-31T00:00:00Z', 'infinity']) {
      expect(await refused('lock', lockInput(id, day)), day).toEqual(
        invalid(['through', 'invalid_day']),
      );
    }
    for (const day of ['2025-01-30', '2025-02-01', '2028-02-28', '0001-01-30']) {
      expect(await refused('lock', lockInput(id, day)), day).toEqual(
        invalid(['through', 'not_period_end']),
      );
    }
    expect(await refused('lock', lockInput(id, '2199-12-31'))).toEqual(
      invalid(['through', 'in_future']),
    );
    expect(await refused('lock', lockInput(id, 'x', 'X'))).toEqual(
      invalid(['area', 'invalid_area'], ['through', 'invalid_day']),
    );
    expect(await storedLocks(id)).toEqual([]);
    expect(await trailOf(id)).toEqual({ audit: [], events: [] });
  });

  it("periods lock: today is the day in the company's time zone", async () => {
    // 31 March 23:30 in New York, 1 April 12:30 in Tokyo.
    const now = ctxAt('2026-04-01T03:30:00Z');
    const west = await company({ time_zone: 'America/New_York' });
    const east = await company({ time_zone: 'Asia/Tokyo' });
    expect(await lockPeriod(now, lockInput(west, '2026-03-31'))).toMatchObject({ version: 1 });
    expect(await lockPeriod(now, lockInput(east, '2026-03-31'))).toMatchObject({ version: 1 });
    // 29 April 23:30 in New York, 30 April 12:30 in Tokyo.
    const next = ctxAt('2026-04-30T03:30:00Z');
    expect(await lockPeriod(next, lockInput(east, '2026-04-30'))).toMatchObject({ version: 2 });
    expect(await errorOf(lockPeriod(next, lockInput(west, '2026-04-30')))).toEqual([
      { path: 'through', code: 'in_future' },
    ]);
  });

  it('periods lock: the area `all` is a lock of its own, and an archived company can be locked', async () => {
    const id = await company({ archived_at: '2025-06-01T00:00:00Z' });
    await passed('lock', lockInput(id, '2025-03-31', 'sales'));
    expect(await passed('lock', lockInput(id, '2025-01-31', 'all'))).toMatchObject({
      area: 'all',
      version: 1,
    });
    expect(await storedLocks(id)).toMatchObject([
      { area: 'all', through: '2025-01-31' },
      { area: 'sales', through: '2025-03-31' },
    ]);
  });

  it('periods lock: a stale version is a conflict; 0 says that no lock was seen', async () => {
    const id = await company();
    const at = (day: string, expectedVersion: number) => ({
      ...lockInput(id, day),
      expectedVersion,
    });
    expect(await refused('lock', at('2025-01-31', 1))).toEqual(STALE);
    expect(await passed('lock', at('2025-01-31', 0))).toMatchObject({ version: 1 });
    for (const version of [0, 2, -1, 2 ** 40]) {
      expect(await refused('lock', at('2025-02-28', version)), String(version)).toEqual(STALE);
    }
    await expect(lockPeriod(ctxAt('2026-01-01T00:00:00Z'), at('2025-02-28', 3))).rejects.toThrow(
      PeriodConflict,
    );
    expect(await passed('lock', at('2025-02-28', 1))).toMatchObject({ version: 2 });
  });

  it('periods lock: an unknown, a malformed and a foreign company are one NOT_FOUND', async () => {
    const foreign = await company({}, bare);
    const first = await call<Refusal>('lock', lockInput(foreign, '2025-01-31'));
    expect(first).toMatchObject(NOT_FOUND_ANSWER);
    for (const id of [newId(), 'no-uuid', '', `${newId()}\u0000`]) {
      expect(await call('lock', lockInput(id, '2025-01-31')), id).toEqual(first);
    }
    await expect(
      lockPeriod(ctxAt('2026-01-01T00:00:00Z'), lockInput(foreign, '2025-01-31')),
    ).rejects.toThrow(PeriodNotFound);
    expect(
      await inTenant(
        'admin',
        (c) => c.query('select 1 from tenant.period_locks where legal_entity_id = $1', [foreign]),
        bare,
      ),
    ).toEqual([]);
  });
});

describe('finance.periods.reopen', () => {
  const reopen = (legalEntityId: string, through: string, over: JsonObject = {}) => ({
    ...lockInput(legalEntityId, through),
    reason: 'A late invoice',
    expectedVersion: 1,
    ...over,
  });
  const locked = async (through = '2025-06-30', over: JsonObject = {}) => {
    const id = await company(over);
    await passed('lock', lockInput(id, through));
    return id;
  };

  it('periods reopen: moves the lock back and audits both days and the reason', async () => {
    const id = await locked();
    const lock = await passed('reopen', reopen(id, '2025-03-31', { reason: '  A late invoice\n' }));
    expect(lock).toEqual({
      legalEntityId: id,
      area: 'sales',
      lockedThrough: '2025-03-31',
      reason: 'A late invoice',
      version: 2,
    });
    const { audit, events } = await trailOf(id);
    expect(audit[1]).toEqual({
      action: 'finance.period.reopen',
      kind: 'period_lock',
      id: `${id}:sales`,
      detail: {
        changes: {
          lockedThrough: ['2025-06-30', '2025-03-31'],
          reason: ['', 'A late invoice'],
        },
      },
      by: ws.members.admin.userId,
    });
    expect(events[1]).toEqual({
      topic: 'finance.period.reopened',
      payload: { legalEntityId: id, area: 'sales', through: '2025-03-31' },
    });
    // Locked again: the reason of the reopening stays in the audit row only.
    expect(await passed('lock', lockInput(id, '2025-06-30'))).toMatchObject({
      reason: '',
      version: 3,
    });
  });

  it('periods reopen: a day that is not an earlier period end is refused with its code', async () => {
    const id = await locked('2025-06-30', { archived_at: '2025-07-01T00:00:00Z' });
    const cases = [
      ['2025-06-30', 'not_earlier'],
      ['2025-07-31', 'not_earlier'],
      ['2025-05-30', 'not_period_end'],
      ['2025-02-29', 'invalid_day'],
    ] as const;
    for (const [day, code] of cases) {
      expect(await refused('reopen', reopen(id, day)), day).toEqual(invalid(['through', code]));
    }
    expect(await refused('reopen', reopen(id, '2025-05-31', { area: 'A' }))).toEqual(
      invalid(['area', 'invalid_area']),
    );
    expect(await storedLocks(id)).toMatchObject([{ through: '2025-06-30', version: 1 }]);
    // An archived company can be reopened.
    await passed('reopen', reopen(id, '2025-05-31'));
  });

  it('periods reopen: the reason has 1 to 500 characters PostgreSQL can store', async () => {
    const id = await locked();
    const cases = [
      ['', 'required'],
      [' \n\t ', 'required'],
      ['x'.repeat(501), 'too_long'],
      ['a\u0000b', 'invalid_value'],
      ['a\ud800b', 'invalid_value'],
    ] as const;
    for (const [reason, code] of cases) {
      expect(
        await errorOf(
          reopenPeriod(
            ctxAt('2026-01-01T00:00:00Z'),
            reopen(id, '2025-03-31', { reason }) as never,
          ),
        ),
        code,
      ).toEqual([{ path: 'reason', code }]);
      expect(await refused('reopen', reopen(id, '2025-03-31', { reason })), code).toMatchObject({
        status: 422,
        code: 'VALIDATION',
      });
    }
    // Characters, not UTF-16 units, and after the trimming.
    const reason = '\u{1F4C5}'.repeat(500);
    expect(
      await passed('reopen', reopen(id, '2025-03-31', { reason: ` ${reason} ` })),
    ).toMatchObject({ reason });
  });

  it('periods reopen: a stale version is a conflict, a missing one is refused', async () => {
    const id = await locked();
    for (const expectedVersion of [0, 2]) {
      expect(await refused('reopen', reopen(id, '2025-03-31', { expectedVersion }))).toEqual(STALE);
    }
    const { expectedVersion: _, ...without } = reopen(id, '2025-03-31');
    expect((await call('reopen', without)).status).toBeGreaterThanOrEqual(400);
    expect(await storedLocks(id)).toMatchObject([{ through: '2025-06-30', version: 1 }]);
  });

  it('periods reopen: no lock, an unknown, a malformed and a foreign company are one NOT_FOUND', async () => {
    const foreign = await company({}, bare);
    await inTenant('admin', (c) => insertLock(c, bare.tenantId, foreign, '2025-06-30'), bare);
    const id = await locked();
    const first = await call<Refusal>('reopen', reopen(foreign, '2025-03-31'));
    expect(first).toMatchObject(NOT_FOUND_ANSWER);
    const others = [
      reopen(newId(), '2025-03-31'),
      reopen('no-uuid', '2025-03-31'),
      reopen(id, '2025-03-31', { area: 'purchases' }),
      reopen(id, '2025-03-31', { area: 'purchases', expectedVersion: 0 }),
    ];
    for (const input of others) expect(await call('reopen', input)).toEqual(first);
    expect(
      await inTenant(
        'admin',
        (c) =>
          c.query<{ through: string }>(
            `select locked_through::text as through from tenant.period_locks
              where legal_entity_id = $1`,
            [foreign],
          ),
        bare,
      ),
    ).toEqual([{ through: '2025-06-30' }]);
  });
});

describe('access to finance.periods', () => {
  const inputs = (id: string): [path: string, input: unknown][] => [
    ['list', undefined],
    ['lock', lockInput(id, '2025-01-31')],
    ['reopen', { ...lockInput(id, '2024-12-31'), reason: 'r', expectedVersion: 1 }],
  ];

  it('periods access: with the feature off every procedure is NOT_FOUND, for an admin too', async () => {
    const id = await company({}, bare);
    for (const [path, input] of inputs(id)) {
      expect(await refused(path, input, 'admin', bare), path).toEqual(NOT_FOUND);
    }
  });

  it('periods access: without `customize` the two changes are FORBIDDEN, the list answers', async () => {
    const id = await company();
    await passed('lock', lockInput(id, '2025-01-31'));
    for (const role of ['sales', 'viewer', 'limited'] as const) {
      for (const [path, input] of inputs(id).slice(1)) {
        expect(await refused(path, input, role), `${role} ${path}`).toMatchObject({
          status: 403,
          code: 'FORBIDDEN',
        });
      }
      await passed<List>('list', { legalEntityId: id }, role);
    }
    expect(await storedLocks(id)).toMatchObject([{ through: '2025-01-31', version: 1 }]);
  });

  it('periods access: a member the input does not have is refused', async () => {
    const id = await company();
    for (const [path, input] of inputs(id)) {
      const res = await call(path, { ...(input as object), tenantId: bare.tenantId });
      expect(res.status, path).toBeGreaterThanOrEqual(400);
      expect(res.status, path).toBeLessThan(500);
    }
    expect(await storedLocks(id)).toEqual([]);
  });
});

// ---------- assertPeriodOpen and the guard of 1510 ----------

/** The locks of the company, of area `sales` unless named; `other`: they are another company's. */
interface OpenCase {
  name: string;
  locks: [through: string, area?: string][];
  other?: boolean;
  day: string;
  open: boolean;
}
const OPEN_CASES: OpenCase[] = [
  { name: 'no lock', locks: [], day: '2026-03-15', open: true },
  { name: 'the last closed day', locks: [['2026-03-31']], day: '2026-03-31', open: false },
  { name: 'the day after it', locks: [['2026-03-31']], day: '2026-04-01', open: true },
  { name: 'years before it', locks: [['2026-03-31']], day: '1999-01-01', open: false },
  { name: 'a leap day', locks: [['2028-02-29']], day: '2028-02-29', open: false },
  { name: 'the area all', locks: [['2026-03-31', 'all']], day: '2026-03-31', open: false },
  { name: 'after the area all', locks: [['2026-03-31', 'all']], day: '2026-04-01', open: true },
  { name: 'another area', locks: [['2026-12-31', 'purchases']], day: '2026-03-15', open: true },
  {
    name: 'sales open, all closed',
    locks: [['2026-01-31'], ['2026-03-31', 'all']],
    day: '2026-02-15',
    open: false,
  },
  {
    name: 'sales closed, all open',
    locks: [['2026-03-31'], ['2026-01-31', 'all']],
    day: '2026-02-15',
    open: false,
  },
  {
    name: 'another company',
    locks: [['2026-12-31', 'all']],
    other: true,
    day: '2026-03-15',
    open: true,
  },
];

const writeTx = (c: SqlRunner) =>
  ({ tenantId: ws.tenantId, query: c.query.bind(c) }) as unknown as TenantWriteTx;
const LOCKED = [{ path: 'issue_date', code: 'period_locked' }];
const openOf = (c: SqlRunner, entityId: string, day: string) =>
  assertPeriodOpen(writeTx(c), entityId, 'sales', day, 'issue_date').then(
    () => OK,
    (e: unknown) => (e instanceof ValidationError ? e.issues : Promise.reject(e)),
  );

describe('assertPeriodOpen and the guard', () => {
  it.each(OPEN_CASES)('periods open: $name, both sides', ({ locks, other, day, open }) =>
    inTenant('client', async (c) => {
      const id = await newEntity(c, ws.tenantId);
      const lockedId = other ? await newEntity(c, ws.tenantId) : id;
      for (const [through, area] of locks) {
        await insertLock(c, ws.tenantId, lockedId, through, area);
      }
      expect(await openOf(c, id, day)).toEqual(open ? OK : LOCKED);
      const invoice = await draftInvoice(c, ws.tenantId, id, { issue_date: day });
      expect(await postOutcome(c, invoice)).toBe(open ? OK : 'PERIOD_LOCKED');
    }),
  );

  it('periods open: an unknown, a malformed and a foreign company are unknown_entity', async () => {
    const foreign = await company({}, bare);
    await inTenant('client', async (c) => {
      for (const id of [foreign, newId(), 'no-uuid']) {
        expect(await openOf(c, id, '2026-03-15'), id).toEqual([
          { path: 'issue_date', code: 'unknown_entity' },
        ]);
      }
    });
  });

  it('periods open: a day that is none is refused, and an area no lock can name is an error', async () => {
    const id = await company();
    await inTenant('client', async (c) => {
      for (const day of ['', '2026-02-30', 'infinity']) {
        expect(await openOf(c, id, day), day).toEqual([
          { path: 'issue_date', code: 'invalid_day' },
        ]);
      }
      await expect(
        assertPeriodOpen(writeTx(c), id, 'Sales', '2026-03-15', 'issue_date'),
      ).rejects.toThrow(RangeError);
    });
  });

  it('periods open: with a snapshot older than the wait both sides count the period as locked', () =>
    withConn('client', 'tenant', async (c) => {
      for (const level of ['repeatable read', 'serializable']) {
        await c.query(`begin isolation level ${level}`);
        await setTenant(c, ws.tenantId);
        const id = await newEntity(c, ws.tenantId);
        expect(await openOf(c, id, '2026-03-15'), level).toEqual(LOCKED);
        const invoice = await draftInvoice(c, ws.tenantId, id);
        expect(await postOutcome(c, invoice), level).toBe('PERIOD_LOCKED');
        await c.query('rollback');
      }
    }));
});

// ---------- races ----------

/** A promise and the function that ends it. */
function gate(): { done: Promise<void>; open: () => void } {
  let open!: () => void;
  const done = new Promise<void>((resolve) => {
    open = resolve;
  });
  return { done, open };
}

const pidOf = async (c: Pick<SqlRunner, 'query'>): Promise<number> =>
  Number((await c.query<{ pid: number }>('select pg_backend_pid() as pid'))[0]?.pid);

/** Waits until `n` backends wait for `pid`, directly or behind each other (10 s at most). */
const waitUntilBlocked = (pid: number, n = 1): Promise<void> =>
  withConn('admin', 'tenant', async (c) => {
    const until = Date.now() + 10_000;
    while (Date.now() < until) {
      const [row] = await c.query<{ n: number }>(
        `with recursive waits as (
           select pid, pg_blocking_pids(pid) as holders from pg_stat_activity
         ), behind (pid) as (
           select $1::int union select w.pid from waits w join behind b on b.pid = any (w.holders)
         )
         select count(*)::int - 1 as n from behind`,
        [pid],
      );
      if ((row?.n ?? 0) >= n) return;
      await new Promise((resolve) => setTimeout(resolve, 20));
    }
    throw new Error(`fewer than ${n} waited for backend ${pid}`);
  });

/**
 * Runs `fn` while another connection holds what `hold` took; `fn` gets its pid and `release`, which
 * rolls that connection back.
 */
async function whileHeld<T>(
  hold: (c: SqlRunner) => Promise<unknown>,
  fn: (pid: number, release: () => Promise<void>) => Promise<T>,
): Promise<T> {
  const ready = gate();
  const end = gate();
  let pid = 0;
  const held = withConn('client', 'tenant', async (c) => {
    await c.query('begin');
    await setTenant(c, ws.tenantId);
    await hold(c);
    pid = await pidOf(c);
    ready.open();
    await end.done;
    await c.query('rollback');
  });
  const release = async () => {
    end.open();
    await held;
  };
  await Promise.race([ready.done, held]);
  try {
    return await fn(pid, release);
  } finally {
    await release();
  }
}

/** A posting: one change that asks for the day, then for `then`, as a posting does. */
const posting = (
  entityId: string,
  day: string,
  then: (tx: TenantWriteTx) => Promise<void> = async () => {},
) =>
  commitChange(ws.db, {
    actor,
    action: 'test.post',
    object: { kind: 'test', id: entityId },
    authorize: async () => {},
    validate: async (tx) => {
      await assertPeriodOpen(tx, entityId, 'sales', day, 'issue_date');
    },
    apply: then,
    audit: () => ({}),
    events: () => [{ topic: 'test.posted', payload: {} }],
  });

const LATER = '2025-06-30';

/** A posting of a day in June that is open waits; a lock through June must wait for its end. */
async function postingFirst(id: string, version: number): Promise<void> {
  const asked = gate();
  const commit = gate();
  let pid = 0;
  const order: string[] = [];
  const post = posting(id, '2025-06-15', async (tx) => {
    pid = await pidOf(tx);
    asked.open();
    await commit.done;
    order.push('posted');
  });
  await Promise.race([asked.done, post]);
  const lock = passed('lock', lockInput(id, LATER)).then((l) => {
    order.push('locked');
    return l;
  });
  try {
    await waitUntilBlocked(pid);
    expect(order).toEqual([]);
  } finally {
    commit.open();
  }
  await post;
  expect(await lock).toMatchObject({ lockedThrough: LATER, version });
  expect(order).toEqual(['posted', 'locked']);
  expect(await errorOf(posting(id, '2025-06-15'))).toEqual(LOCKED);
}

/**
 * A lock through June is under way: it holds the company's row and is stopped at the lock row, which
 * another connection holds. A posting of a day in June that starts now must wait, then be refused.
 */
const lockingFirst = (id: string, hold: (c: SqlRunner) => Promise<unknown>) =>
  whileHeld(hold, async (holder, release) => {
    const lock = passed('lock', lockInput(id, LATER));
    await waitUntilBlocked(holder);
    const post = errorOf(posting(id, '2025-06-15'));
    await waitUntilBlocked(holder, 2);
    await release();
    expect(await lock).toMatchObject({ lockedThrough: LATER });
    expect(await post).toEqual(LOCKED);
  });

describe('postings and lockings at once', () => {
  it('periods race: no lock row yet, the posting first: the lock waits for it', async () => {
    await postingFirst(await company(), 1);
  });

  it('periods race: no lock row yet, the lock first: the posting waits and is refused', async () => {
    const id = await company();
    await lockingFirst(id, (c) => insertLock(c, ws.tenantId, id, '2020-01-31'));
    expect(await storedLocks(id)).toMatchObject([{ through: LATER, version: 1 }]);
  });

  it('periods race: a lock row is there, the posting first: the lock waits for it', async () => {
    const id = await company();
    await passed('lock', lockInput(id, '2025-05-31'));
    await postingFirst(id, 2);
  });

  it('periods race: a lock row is there, the lock first: the posting waits and is refused', async () => {
    const id = await company();
    await passed('lock', lockInput(id, '2025-05-31'));
    await lockingFirst(id, (c) =>
      c.query('select 1 from tenant.period_locks where legal_entity_id = $1::uuid for update', [
        id,
      ]),
    );
    expect(await storedLocks(id)).toMatchObject([{ through: LATER, version: 2 }]);
  });

  it('periods race: two postings of a company whose currency is locked do not wait', async () => {
    const id = await company();
    await posting(id, '2025-06-15', (tx) => lockEntityCurrency(tx, id));
    const asked = gate();
    const commit = gate();
    let firstOpen = true;
    const first = posting(id, '2025-06-15', async (tx) => {
      await lockEntityCurrency(tx, id);
      asked.open();
      await commit.done;
      firstOpen = false;
    });
    await Promise.race([asked.done, first]);
    try {
      // A wait of the second one, in either call, ends it with 55P03.
      await commitChange(ws.db, {
        actor,
        action: 'test.post',
        object: { kind: 'test', id },
        authorize: async () => {},
        validate: async (tx) => {
          await tx.query(`select set_config('lock_timeout', '2s', true)`);
          await assertPeriodOpen(tx, id, 'sales', '2025-06-16', 'issue_date');
        },
        apply: (tx) => lockEntityCurrency(tx, id),
        audit: () => ({}),
        events: () => [{ topic: 'test.posted', payload: {} }],
      });
      expect(firstOpen).toBe(true);
    } finally {
      commit.open();
    }
    await first;
  });

  it.each([
    ['no lock row yet', false],
    ['a lock row is there', true],
  ])('periods race: two locks at once, %s: one is stored, the other refused', async (_, there) => {
    const start = async () => {
      const id = await company();
      if (there) await passed('lock', lockInput(id, '2025-01-31'));
      return id;
    };
    /** Both calls wait for the company's row, which is then let go; what each answered. */
    const atOnce = (id: string, inputs: JsonObject[]) =>
      whileHeld(
        (c) => c.query('select 1 from tenant.legal_entities where id = $1::uuid for update', [id]),
        async (holder, release) => {
          const calls = inputs.map((over) =>
            call<Lock & Refusal>('lock', { ...lockInput(id, LATER), ...over }),
          );
          await waitUntilBlocked(holder, 2);
          await release();
          return Promise.all(calls);
        },
      );
    const seen = there ? 1 : 0;
    const statuses = (answers: { status: number }[]) => answers.map((a) => a.status).sort();

    // The same version: the second is a conflict, whatever its day.
    const a = await start();
    const byVersion = await atOnce(a, [
      { expectedVersion: seen },
      { through: '2025-07-31', expectedVersion: seen },
    ]);
    expect(statuses(byVersion)).toEqual([200, 409]);
    const won = byVersion.find((r) => r.status === 200)?.data;
    expect(await storedLocks(a)).toMatchObject([
      { through: won?.lockedThrough, version: seen + 1 },
    ]);

    // Without a version and with the same day: the second is not later.
    const b = await start();
    const byDay = await atOnce(b, [{}, {}]);
    expect(statuses(byDay)).toEqual([200, 422]);
    expect(byDay.find((r) => r.status === 422)?.data.data?.issues).toEqual([
      { path: 'through', code: 'not_later' },
    ]);
    expect(await storedLocks(b)).toMatchObject([{ through: LATER, version: seen + 1 }]);
    expect((await trailOf(b)).audit).toHaveLength(seen + 1);
  });
});
