// The money procedures called the way a careless or hostile client calls them (step T14ES12,
// docs/design/part-14.md section 5): malformed ids, impossible days, rates and cursors, text
// PostgreSQL cannot store, extra members and oversized lists, through the real request path as an
// admin of a workspace with both money features on. Every such call is refused with a 4xx code of
// the contract (400 for the input schema, 404, 409, 422) and never a server error; what is refused
// writes nothing. A malformed or unknown entity id is the same NOT_FOUND as a valid one of no row.
import { withConn } from '@erp/db/testing';
import { ensureDefaultEntity } from '@erp/records/entities';
import { beforeAll, describe, expect, it } from 'vitest';
import { testApp } from '../../src/testing.ts';
import { AMOUNT, answer, crmWorkspace, DEAL, type Workspace } from '../procedures/support.ts';

const KEYS = ['money.entities', 'money.currencies'] as const;
const seedActor = { userId: null, staffId: null, requestId: 'test.money.careless-caller' };
const app = testApp();
let ws: Workspace;
let entityId = '';

beforeAll(async () => {
  ws = await crmWorkspace();
  const on = JSON.stringify(Object.fromEntries(KEYS.map((k) => [k, true])));
  await withConn('migrator', 'platform', async (c) => {
    for (const key of KEYS) {
      await c.query('insert into platform.features (key) values ($1) on conflict do nothing', [
        key,
      ]);
    }
    await c.query(
      `insert into platform.tenant_overrides (tenant_id, features)
       values ($1, $2::text::jsonb)
       on conflict (tenant_id) do update
         set features = platform.tenant_overrides.features || excluded.features`,
      [ws.tenantId, on],
    );
  });
  entityId = (await ensureDefaultEntity(ws.db, seedActor, { name: 'Careless' })).id;
}, 180_000);

const call = (path: string, input?: unknown) =>
  answer<{ code?: string; data?: { issues?: { path: string; code: string }[] } }>(
    app.as(ws.members.admin.session, ws.host).call(path, input),
  );

/** What the tenant holds of the money tables, audit and outbox, to prove a refusal wrote nothing. */
const holdings = () =>
  withConn('migrator', 'tenant', async (c) => {
    await c.query('begin');
    await c.query(`select set_config('app.tenant_id', $1, true)`, [ws.tenantId]);
    const [row] = await c.query(
      `select (select count(*) from tenant.legal_entities)::int as entities,
              (select string_agg(id::text || ':' || version, ',' order by id)
                 from tenant.legal_entities) as versions,
              (select count(*) from tenant.currencies)::int as currencies,
              (select count(*) from tenant.exchange_rates)::int as rates,
              (select count(*) from tenant.audit_log where action like 'money.%')::int as audit,
              (select count(*) from tenant.outbox where topic like 'money.%')::int as events`,
    );
    await c.query('commit');
    return row;
  });

const NUL = 'a\u0000b';
const HALF = 'a\ud800b';
const UNKNOWN_ID = '0190f300-0000-7000-8000-00000000dead';
const cursorOf = (value: unknown) => Buffer.from(JSON.stringify(value)).toString('base64url');

/** Calls a careless client makes: path, input, the codes it may be answered with. */
const careless: [string, string, () => unknown, number[]][] = [
  [
    'an id that is no UUID',
    'money.entities.update',
    () => ({ id: 'x', expectedVersion: 1, patch: {} }),
    [404],
  ],
  ['an empty id', 'money.entities.setArchived', () => ({ id: '', archived: true }), [404]],
  ['a path as id', 'money.entities.setDefault', () => ({ id: '../../etc/passwd' }), [404]],
  ['an id with a NUL', 'money.entities.setDefault', () => ({ id: `${UNKNOWN_ID}\u0000` }), [404]],
  [
    'an unknown UUID',
    'money.entities.setArchived',
    () => ({ id: UNKNOWN_ID, archived: true }),
    [404],
  ],
  [
    'an upper-case unknown UUID',
    'money.entities.update',
    () => ({ id: UNKNOWN_ID.toUpperCase(), expectedVersion: 1, patch: { name: 'x' } }),
    [404],
  ],
  [
    'a version beyond a safe integer',
    'money.entities.update',
    () => ({ id: entityId, expectedVersion: 2 ** 60, patch: {} }),
    [400, 409, 422],
  ],
  [
    'a version as text',
    'money.entities.update',
    () => ({ id: entityId, expectedVersion: '1', patch: {} }),
    [400],
  ],
  [
    'isDefault in a patch',
    'money.entities.update',
    () => ({ id: entityId, expectedVersion: 1, patch: { isDefault: true } }),
    [400],
  ],
  [
    'a NUL in a name',
    'money.entities.create',
    () => ({ code: 'NUL1', name: NUL, baseCurrency: 'EUR' }),
    [422],
  ],
  [
    'half a surrogate pair in an address line',
    'money.entities.create',
    () => ({ code: 'HALF1', name: 'x', baseCurrency: 'EUR', address: { city: HALF } }),
    [422],
  ],
  [
    'an unknown address member',
    'money.entities.create',
    () => ({ code: 'ADR1', name: 'x', baseCurrency: 'EUR', address: { street: 'x' } }),
    [400],
  ],
  [
    'a code of SQL',
    'money.entities.create',
    () => ({ code: "A'; drop table x; --", name: 'x', baseCurrency: 'EUR' }),
    [422],
  ],
  [
    'an unknown currency of the right shape',
    'money.entities.create',
    () => ({ code: 'XQ1', name: 'x', baseCurrency: 'QQQ' }),
    [422],
  ],
  [
    'a time zone of 5,000 characters',
    'money.entities.create',
    () => ({ code: 'TZ1', name: 'x', baseCurrency: 'EUR', timeZone: 'A'.repeat(5_000) }),
    [422],
  ],
  [
    'a fiscal month of 13',
    'money.entities.create',
    () => ({ code: 'FM1', name: 'x', baseCurrency: 'EUR', fiscalYearStartMonth: 13 }),
    [422],
  ],
  [
    '5,000 codes',
    'money.currencies.set',
    () => ({ codes: Array.from({ length: 5_000 }, () => 'QQQ') }),
    [422],
  ],
  ['a code that is a number', 'money.currencies.set', () => ({ codes: [1] }), [400]],
  ['a cursor that is no base64', 'money.rates.list', () => ({ cursor: '%%%' }), [422]],
  [
    'a cursor of another shape',
    'money.rates.list',
    () => ({ cursor: cursorOf({ tenantId: ws.tenantId }) }),
    [422],
  ],
  [
    'a cursor naming SQL',
    'money.rates.list',
    () => ({ cursor: cursorOf(["2026-01-01' or 1=1 --", 'USD', 'SEK', 'spot']) }),
    [422],
  ],
  ['a cursor of 400 characters', 'money.rates.list', () => ({ cursor: 'A'.repeat(400) }), [422]],
  ['a cursor of 401 characters', 'money.rates.list', () => ({ cursor: 'A'.repeat(401) }), [400]],
  ['a limit of 0', 'money.rates.list', () => ({ limit: 0 }), [422]],
  ['a limit of 201', 'money.rates.list', () => ({ limit: 201 }), [422]],
  ['a day that does not exist', 'money.rates.list', () => ({ from: '2026-02-30' }), [422]],
  ['a lower-case base', 'money.rates.table', () => ({ base: 'usd' }), [422]],
  ['a day of nines', 'money.rates.table', () => ({ day: '9999-99-99' }), [422]],
  ['a rate type with a space', 'money.rates.table', () => ({ rateType: 'a b' }), [422]],
  [
    'a rate of 0',
    'money.rates.set',
    () => ({ base: 'USD', quote: 'SEK', day: '2026-01-05', rate: '0' }),
    [422],
  ],
  [
    'a rate in exponent form',
    'money.rates.set',
    () => ({ base: 'USD', quote: 'SEK', day: '2026-01-05', rate: '1e400' }),
    [422],
  ],
  [
    'a rate of 13 integer digits',
    'money.rates.set',
    () => ({ base: 'USD', quote: 'SEK', day: '2026-01-05', rate: '9999999999999' }),
    [422],
  ],
  [
    'a rate as a number',
    'money.rates.set',
    () => ({ base: 'USD', quote: 'SEK', day: '2026-01-05', rate: 1.5 }),
    [400],
  ],
  [
    'a NUL in a note',
    'money.rates.set',
    () => ({ base: 'USD', quote: 'SEK', day: '2026-01-05', rate: '1.5', note: NUL }),
    [422],
  ],
  [
    'a day before 1990',
    'money.rates.set',
    () => ({ base: 'USD', quote: 'SEK', day: '1989-12-31', rate: '1.5' }),
    [422],
  ],
  [
    'a pair of one currency',
    'money.rates.set',
    () => ({ base: 'USD', quote: 'USD', day: '2026-01-05', rate: '1' }),
    [422],
  ],
  [
    'a key of no row',
    'money.rates.remove',
    () => ({ base: 'USD', quote: 'SEK', day: '2026-01-05' }),
    [404],
  ],
  [
    'a key with a time',
    'money.rates.remove',
    () => ({ base: 'USD', quote: 'SEK', day: '2026-01-05T00:00:00Z' }),
    [422],
  ],
  [
    'convert with an impossible day',
    'records.totals',
    () => ({
      typeId: DEAL,
      measures: [{ fn: 'sum', field: AMOUNT }],
      convert: { day: '2026-02-30' },
    }),
    [422],
  ],
  [
    'convert with an unknown currency',
    'records.totals',
    () => ({
      typeId: DEAL,
      measures: [{ fn: 'sum', field: AMOUNT }],
      convert: { currency: 'QQQ' },
    }),
    [422],
  ],
  [
    'convert with moneyCounts',
    'records.totals',
    () => ({
      typeId: DEAL,
      measures: [{ fn: 'sum', field: AMOUNT }],
      convert: { moneyCounts: true },
    }),
    [400],
  ],
];

describe('the money procedures called carelessly', () => {
  it.each(careless)(
    '%s (%s) is refused with a 4xx code, writing nothing',
    async (_what, path, input, codes) => {
      const before = await holdings();
      const res = await call(path, input());
      expect(codes, `${path} ${res.status} ${JSON.stringify(res.data).slice(0, 300)}`).toContain(
        res.status,
      );
      expect(await holdings()).toEqual(before);
    },
  );

  it('answers a malformed, an unknown and an upper-case unknown id with the same NOT_FOUND body', async () => {
    const bodies = await Promise.all(
      ['x', UNKNOWN_ID, UNKNOWN_ID.toUpperCase()].map((id) =>
        call('money.entities.setDefault', { id }),
      ),
    );
    for (const b of bodies) expect(b.status).toBe(404);
    const texts = bodies.map((b) => JSON.stringify(b.data));
    expect(new Set(texts).size, texts.join('\n')).toBe(1);
  });

  it('refuses 5,000 codes with one issue only', async () => {
    const res = await call('money.currencies.set', {
      codes: Array.from({ length: 5_000 }, () => 'QQQ'),
    });
    expect(res.status).toBe(422);
    expect(res.data.data?.issues).toEqual([{ path: 'codes', code: 'too_many' }]);
  });

  it('answers each control call of the same procedures (the refusals above are the inputs’)', async () => {
    expect((await call('money.rates.list', { limit: 200 })).status).toBe(200);
    expect((await call('money.rates.table', { base: 'USD', day: '2026-01-05' })).status).toBe(200);
    expect(
      (
        await call('records.totals', {
          typeId: DEAL,
          measures: [{ fn: 'sum', field: AMOUNT }],
          convert: { currency: 'EUR', day: '2026-01-05' },
        })
      ).status,
    ).toBe(200);
    expect((await call('money.entities.setDefault', { id: entityId })).status).toBe(200);
  });
});
