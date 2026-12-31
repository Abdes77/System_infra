// The type moves of the platform database (docs/design/part-33.md 2.13 and 3.1, Q33.1):
// `platform.record_type_moves` and `platform.record_type_move_settings`, reached by the app roles
// only through `platform_api.record_type_move_report` and `platform_api.record_type_moves_for`,
// called here as erp_client. The report mirrors what a tenant's jobs know and never writes a
// staff request or confirmation; any other shape is INVALID_BATCH and writes nothing; the read
// answers the settings, the generated tables counted on the tenant's own database, and the
// requests of that tenant alone.
//
// erp_test is shared and lasts across runs: the file makes its own tenants on two database ids
// of its own, so the count of each database is exact, and deletes every row it wrote (the
// tenants, their move rows by cascade, the database ids) in afterAll. No row with
// `ddl_pending = true` outlives its test: the generated phase runs on `test` at every verify.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { DbRole, RecordTypeMoveReport } from '../../src/contract.ts';
import { newId } from '../../src/id.ts';
import { PlatformApiError, platformApi } from '../../src/index.ts';
import { withConn } from '../../src/testing.ts';

type Row = Record<string, unknown>;
const sql = (text: string, params: unknown[] = [], role: DbRole = 'migrator') =>
  withConn(role, 'platform', (c) => c.query(text, params));
const api = platformApi('client');

/** The PlatformApiError code a call fails with, otherwise 'resolved' or what it threw. */
const failure = (p: Promise<unknown>): Promise<string> =>
  p.then(
    () => 'resolved',
    (e: unknown) => (e instanceof PlatformApiError ? e.code : String(e)),
  );

const token = newId().replaceAll('-', '').slice(-10);
const DB_A = `rtm${token}a`;
const DB_C = `rtm${token}c`;
/** A and A2 share database DB_A; C is alone on DB_C. */
const A = newId();
const A2 = newId();
const C = newId();
const TENANTS = [A, A2, C];

/** The states in which a row can hold a generated table (counted), and the others. */
const COUNTED = [
  'created',
  'copying',
  'ready',
  'switching',
  'moved',
  'failed',
  'cancelled',
  'reverting',
  'reverted',
] as const;

const ROW = `
  select x.type_id::text as type_id, x.type_key, x.state, x.ddl_pending, x.live_count::text as live_count,
         x.counted_at, x.copied::text as copied, x.total::text as total, x.last_error, x.window_ms,
         x.moved_at, x.cleaned_at, x.requested_at, x.requested_by::text as requested_by,
         x.confirmed_at, x.confirmed_by::text as confirmed_by, x.cancel_requested_at,
         x.cancel_requested_by::text as cancel_requested_by, x.retry_requested_at,
         x.retry_requested_by::text as retry_requested_by, x.reported_at, x.updated_at
    from platform.record_type_moves x where x.tenant_id = $1::uuid order by x.type_id`;
const rowsOf = (tenantId: string): Promise<Row[]> => sql(ROW, [tenantId]);

/** The report called as erp_client with any JSON (the typed method needs an array). */
const reportRaw = (tenantId: string, batch: unknown): Promise<string> =>
  sql(
    'select platform_api.record_type_move_report($1::uuid, $2::jsonb)',
    [tenantId, JSON.stringify(batch)],
    'client',
  ).then(
    () => 'resolved',
    (e: { code?: unknown; message?: unknown }) => `${String(e.code)} ${String(e.message)}`,
  );

beforeAll(async () => {
  await withConn('migrator', 'platform', async (c) => {
    await c.query(
      `insert into platform.plans (key, name) values ('testing', 'Testing') on conflict (key) do nothing`,
    );
    await c.query(
      `insert into platform.databases (id, region, note)
       select x.id, d.region, 'record-type-moves test'
         from platform.databases d, unnest($1::text[]) as x(id) where d.id = 'main'`,
      [[DB_A, DB_C]],
    );
    await c.query(
      `insert into platform.tenants (id, name, subdomain, status, region, database_id, plan_key)
       select t.id, 'Moves ' || t.sub, t.sub, 'active', d.region, d.id, 'testing'
         from unnest($1::uuid[], $2::text[], $3::text[]) as t(id, sub, db)
         join platform.databases d on d.id = t.db`,
      [TENANTS, ['a', 'b', 'c'].map((s) => `rtm${token}${s}`), [DB_A, DB_A, DB_C]],
    );
  });
});

afterAll(async () => {
  await withConn('migrator', 'platform', async (c) => {
    await c.query('delete from platform.tenants where id = any($1::uuid[])', [TENANTS]);
    await c.query('delete from platform.databases where id = any($1::text[])', [[DB_A, DB_C]]);
  });
});

describe('record_type_move_report', () => {
  it('upserts every reported column per (tenant, type), sets reported_at and updated_at, and leaves the requests as planted', async () => {
    const [t1, t2, staff, recordId, fieldId] = [newId(), newId(), newId(), newId(), newId()];
    // A row with every request and confirmation set, as the staff page writes it.
    await sql(
      `insert into platform.record_type_moves
         (tenant_id, type_id, state, requested_at, requested_by, confirmed_at, confirmed_by,
          cancel_requested_at, cancel_requested_by, retry_requested_at, retry_requested_by,
          updated_at)
       values ($1::uuid, $2::uuid, 'requested', '2026-01-02T03:04:05Z', $3::uuid,
               '2026-01-03T00:00:00Z', $3::uuid, '2026-01-04T00:00:00Z', $3::uuid,
               '2026-01-05T00:00:00Z', $3::uuid, '2020-01-01T00:00:00Z')`,
      [A, t1, staff],
    );
    const planted = (await rowsOf(A))[0] as Row;
    const requests = (r: Row) =>
      Object.fromEntries(Object.entries(r).filter(([k]) => /requested|confirmed/.test(k)));
    expect(requests(planted).requested_by).toBe(staff);

    const countedAt = new Date('2026-12-01T10:00:00.123Z');
    const movedAt = new Date('2026-12-02T11:00:00Z');
    const full: RecordTypeMoveReport = {
      typeId: t1,
      typeKey: 'big_orders',
      state: 'copying',
      ddlPending: true,
      liveCount: 3_000_000_000,
      countedAt,
      copied: 120_000,
      total: 3_000_000_000,
      lastError: { code: 'value_not_castable', recordId, fieldId },
      windowMs: 1_250,
      movedAt,
      cleanedAt: null,
    };
    const [before] = await sql('select now() as at');
    await api.record_type_move_report(A, [full, { typeId: t2, state: 'flagged' }]);
    const [one, two] = (await rowsOf(A)).sort((x, y) =>
      x.type_id === t1 ? -1 : y.type_id === t1 ? 1 : 0,
    ) as [Row, Row];
    expect(one).toMatchObject({
      type_id: t1,
      type_key: 'big_orders',
      state: 'copying',
      ddl_pending: true,
      live_count: '3000000000',
      counted_at: countedAt,
      copied: '120000',
      total: '3000000000',
      last_error: { code: 'value_not_castable', recordId, fieldId },
      window_ms: 1_250,
      moved_at: movedAt,
      cleaned_at: null,
    });
    expect(requests(one)).toEqual(requests(planted));
    expect((one.reported_at as Date).getTime()).toBeGreaterThanOrEqual(
      ((before as Row).at as Date).getTime(),
    );
    expect(one.updated_at).toEqual(one.reported_at);
    // The type reported for the first time: a new row with the defaults, no request.
    expect(two).toMatchObject({
      type_id: t2,
      type_key: null,
      state: 'flagged',
      ddl_pending: false,
      live_count: null,
      counted_at: null,
      copied: '0',
      total: '0',
      last_error: null,
      window_ms: null,
      moved_at: null,
      cleaned_at: null,
      requested_at: null,
      confirmed_at: null,
      cancel_requested_at: null,
      retry_requested_at: null,
    });

    // A report is the whole mirror: what it leaves out is written as its default, and the
    // requests still stay as planted (and ddl_pending is false again).
    await api.record_type_move_report(A, [
      { typeId: t1, state: 'ready', liveCount: null, lastError: null },
    ]);
    const again = (await rowsOf(A)).find((r) => r.type_id === t1) as Row;
    expect(again).toMatchObject({
      type_key: null,
      state: 'ready',
      ddl_pending: false,
      live_count: null,
      counted_at: null,
      copied: '0',
      total: '0',
      last_error: null,
      window_ms: null,
      moved_at: null,
    });
    expect(requests(again)).toEqual(requests(planted));
    expect((again.reported_at as Date).getTime()).toBeGreaterThanOrEqual(
      (one.reported_at as Date).getTime(),
    );

    // An unknown tenant: nothing is written, nothing refused; an empty batch writes nothing.
    const unknown = newId();
    await api.record_type_move_report(unknown, [{ typeId: newId(), state: 'flagged' }]);
    await api.record_type_move_report(A, []);
    const [count] = await sql(
      `select count(*)::int as n from platform.record_type_moves where tenant_id = $1::uuid`,
      [unknown],
    );
    expect(count?.n).toBe(0);
    expect((await rowsOf(A)).length).toBe(2);
    await sql('delete from platform.record_type_moves where tenant_id = $1::uuid', [A]);
  });

  it('refuses any other shape with INVALID_BATCH and writes nothing; 50 items pass', async () => {
    const valid = () => ({ typeId: newId(), state: 'flagged' });
    const uuid = newId();
    const cases: Record<string, unknown> = {
      'not an array': { typeId: uuid, state: 'flagged' },
      null: null,
      '51 items': Array.from({ length: 51 }, valid),
      'an item that is not an object': [valid(), 1],
      'an item that is an array': [valid(), [valid()]],
      'no typeId': [valid(), { state: 'flagged' }],
      'a malformed typeId': [valid(), { typeId: 'not-a-uuid', state: 'flagged' }],
      'an upper-case typeId': [valid(), { typeId: uuid.toUpperCase(), state: 'flagged' }],
      'a typeId twice': [
        { typeId: uuid, state: 'flagged' },
        { typeId: uuid, state: 'planned' },
      ],
      'no state': [valid(), { typeId: newId() }],
      'an unknown state': [valid(), { typeId: newId(), state: 'deleted' }],
      'a negative count': [valid(), { typeId: newId(), state: 'copying', copied: -1 }],
      'a negative live count': [valid(), { typeId: newId(), state: 'flagged', liveCount: -5 }],
      'a fractional count': [valid(), { typeId: newId(), state: 'copying', total: 1.5 }],
      'a count as text': [valid(), { typeId: newId(), state: 'copying', total: '10' }],
      'a null copied': [valid(), { typeId: newId(), state: 'copying', copied: null }],
      'a window over int4': [valid(), { typeId: newId(), state: 'moved', windowMs: 2 ** 31 }],
      'an unknown member': [valid(), { typeId: newId(), state: 'flagged', requestedAt: null }],
      'a confirmation member': [valid(), { typeId: newId(), state: 'flagged', confirmedBy: uuid }],
      'a ddlPending as text': [valid(), { typeId: newId(), state: 'flagged', ddlPending: 'yes' }],
      'a type key with upper case': [
        valid(),
        { typeId: newId(), state: 'flagged', typeKey: 'Big' },
      ],
      'a time without a zone': [
        valid(),
        { typeId: newId(), state: 'moved', movedAt: '2026-12-01T10:00:00' },
      ],
      'a zone offset out of range': [
        valid(),
        { typeId: newId(), state: 'moved', movedAt: '2026-12-01T10:00:00+99:00' },
      ],
      'an impossible time': [
        valid(),
        { typeId: newId(), state: 'moved', movedAt: '2026-02-30T10:00:00Z' },
      ],
      'an error with text': [
        valid(),
        { typeId: newId(), state: 'failed', lastError: { code: 'check_failed', message: 'x' } },
      ],
      'an error without a code': [
        valid(),
        { typeId: newId(), state: 'failed', lastError: { recordId: uuid } },
      ],
      'an error with a malformed id': [
        valid(),
        { typeId: newId(), state: 'failed', lastError: { code: 'check_failed', fieldId: 'f1' } },
      ],
    };
    const outcomes: Record<string, string> = {};
    for (const [name, batch] of Object.entries(cases)) outcomes[name] = await reportRaw(A2, batch);
    expect(outcomes).toEqual(
      Object.fromEntries(Object.keys(cases).map((n) => [n, 'P0001 INVALID_BATCH'])),
    );
    expect(await rowsOf(A2)).toEqual([]);
    // Through platformApi the refusal is a PlatformApiError.
    expect(
      await failure(
        api.record_type_move_report(A2, [
          { typeId: 'x', state: 'flagged' } as RecordTypeMoveReport,
        ]),
      ),
    ).toBe('INVALID_BATCH');

    // 50 items pass.
    await api.record_type_move_report(
      A2,
      Array.from({ length: 50 }, () => ({ typeId: newId(), state: 'flagged' as const })),
    );
    expect((await rowsOf(A2)).length).toBe(50);
    await sql('delete from platform.record_type_moves where tenant_id = $1::uuid', [A2]);
  });
});

describe('record_type_moves_for', () => {
  it('answers the default settings, the tables of the tenant’s own database, and the requests of that tenant only', async () => {
    const staff = newId();
    // Rows of A and A2 (database DB_A): one per counted state, split between them, and one row
    // of A in each state outside the set; C (DB_C) holds three counted rows of its own.
    const plant: [string, string, string][] = [];
    for (const [i, state] of COUNTED.entries()) plant.push([i % 2 === 0 ? A : A2, newId(), state]);
    for (const state of ['requested', 'flagged', 'planned']) plant.push([A, newId(), state]);
    for (const state of ['moved', 'copying', 'failed']) plant.push([C, newId(), state]);
    await sql(
      `insert into platform.record_type_moves
         (tenant_id, type_id, state, requested_at, requested_by, confirmed_at, confirmed_by)
       select p.tenant_id, p.type_id, p.state, '2026-12-10T08:00:00Z', $4::uuid,
              case when p.state = 'flagged' then null else '2026-12-11T09:30:00Z'::timestamptz end,
              $4::uuid
         from unnest($1::uuid[], $2::uuid[], $3::text[]) as p(tenant_id, type_id, state)`,
      [plant.map((p) => p[0]), plant.map((p) => p[1]), plant.map((p) => p[2]), staff],
    );

    const [ofA, ofA2, ofC, ofUnknown] = await Promise.all(
      [A, A2, C, newId()].map((t) => api.record_type_moves_for(t)),
    );
    const settings = { autoSwitch: false, quietFrom: 2, quietTo: 5, maxTablesPerDatabase: 200 };
    for (const answer of [ofA, ofA2, ofC, ofUnknown]) expect(answer?.settings).toEqual(settings);
    expect([ofA, ofA2, ofC, ofUnknown].map((x) => x?.tablesInDatabase)).toEqual([
      COUNTED.length,
      COUNTED.length,
      3,
      0,
    ]);
    expect(ofUnknown?.items).toEqual([]);

    const typesOf = (tenantId: string) =>
      plant
        .filter((p) => p[0] === tenantId)
        .map((p) => p[1])
        .sort();
    expect(ofA?.items.map((i) => i.typeId)).toEqual(typesOf(A));
    expect(ofA2?.items.map((i) => i.typeId)).toEqual(typesOf(A2));
    expect(ofC?.items.map((i) => i.typeId)).toEqual(typesOf(C));
    const flagged = plant.find((p) => p[2] === 'flagged')?.[1];
    const moved = plant.find((p) => p[0] === A && p[2] === 'moved')?.[1];
    expect(ofA?.items.find((i) => i.typeId === flagged)).toEqual({
      typeId: flagged,
      requestedAt: new Date('2026-12-10T08:00:00Z'),
      confirmedAt: null,
      cancelRequestedAt: null,
      retryRequestedAt: null,
    });
    expect(ofA?.items.find((i) => i.typeId === moved)?.confirmedAt).toEqual(
      new Date('2026-12-11T09:30:00Z'),
    );
    // Ids only: no member names a staff member or a state.
    expect(JSON.stringify(ofA)).not.toContain(staff);

    // The read changes nothing.
    const [n] = await sql(
      `select count(*)::int as n from platform.record_type_moves where tenant_id = any($1::uuid[])
          and reported_at is null and not ddl_pending`,
      [TENANTS],
    );
    expect(n?.n).toBe(plant.length);
    await sql('delete from platform.record_type_moves where tenant_id = any($1::uuid[])', [
      TENANTS,
    ]);
  });
});

describe('the tables, as erp_client', () => {
  it('select, insert, update and delete on both tables are refused with 42501', async () => {
    const statements = [
      'select * from platform.record_type_moves',
      `insert into platform.record_type_moves (tenant_id, type_id, state)
       values ('${A}', '${newId()}', 'flagged')`,
      `update platform.record_type_moves set requested_at = now() where tenant_id = '${A}'`,
      `delete from platform.record_type_moves where tenant_id = '${A}'`,
      'select * from platform.record_type_move_settings',
      'insert into platform.record_type_move_settings (id) values (2)',
      'update platform.record_type_move_settings set auto_switch = true',
      'delete from platform.record_type_move_settings',
    ];
    const codes = await withConn('client', 'platform', async (c) => {
      const out: string[] = [];
      for (const text of statements) {
        out.push(
          await c.query(text).then(
            () => 'accepted',
            (e: { code?: unknown }) => String(e.code),
          ),
        );
      }
      return out;
    });
    expect(codes).toEqual(statements.map(() => '42501'));
  });
});
