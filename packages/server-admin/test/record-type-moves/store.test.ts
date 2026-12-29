// The store of the type moves on the two platform tables (TS10SS04; docs/design/part-33.md 2.13
// and 4.2, Q33.21 to Q33.23), as erp_admin on a platform database of the file's own
// (scratch-moves.ts says why). The reports of a tenant's job run as erp_client, as in the product.
import { recordTypeMoveStateSchema } from '@erp/api-contract-admin';
import { platformApi, RECORD_TYPE_MOVE_STATES, type RecordTypeMoveState } from '@erp/db';
import { newId } from '@erp/db/id';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { decodeMoveCursor, type MoveRequest } from '../../src/record-type-moves/rules.ts';
import {
  listMoves,
  MoveStateError,
  moveListQuery,
  readMoveSettings,
  requestMove,
  UnknownTenantError,
  writeMoveSettings,
} from '../../src/record-type-moves/store.ts';
import { SCRATCH_TIMEOUT_MS } from '../staff-roles/scratch.ts';
import {
  BY,
  createMoveScratch,
  type MoveKey,
  type MoveScratch,
  manyMoves,
  reportOn,
} from './scratch-moves.ts';

type Row = Record<string, unknown>;

const STAFF = newId();
const OLD = '2026-01-02T00:00:00.123456Z';
const REQUESTS: MoveRequest[] = ['prepare', 'confirm', 'cancel', 'retry'];
/** Waits for a lock on second connections; a busy machine needs more than the 5 s of a test. */
const LOCK_TEST_MS = 30_000;

let moves: MoveScratch;
let tenant = '';

beforeAll(async () => {
  moves = await createMoveScratch('movestore');
  tenant = moves.tenantIds[0] as string;
}, SCRATCH_TIMEOUT_MS);
afterAll(() => moves?.scratch.drop(), SCRATCH_TIMEOUT_MS);
beforeEach(() => moves.clear());

const ask = (request: MoveRequest, key: MoveKey, staffId = STAFF, conn = moves.scratch.admin) =>
  requestMove(request, key, staffId, conn);

/** A planted move in `state`, or only its key when there is to be no row. */
async function moveIn(state: RecordTypeMoveState | null): Promise<MoveKey> {
  const key = { tenantId: tenant, typeId: newId() };
  if (state) await moves.plant([{ ...key, state, updatedAt: OLD }]);
  return key;
}

/** The names of the columns whose values differ. */
const changed = (before: Row, after: Row): string[] =>
  Object.keys(after)
    .filter((column) => JSON.stringify(before[column]) !== JSON.stringify(after[column]))
    .sort();

/** True when every one of `times` of the row is later than `than` (compared by PostgreSQL). */
async function later(key: MoveKey, times: string[], than: string): Promise<boolean> {
  const row = (await moves.rowOf(key)) as Row;
  const [answer] = await moves.sql<{ later: boolean }>(
    `select bool_and(t::timestamptz > $2::timestamptz) as later from unnest($1::text[]) t`,
    [times.map((column) => row[column]), than],
  );
  return answer?.later === true;
}

const databaseClock = async (
  conn = moves.scratch.admin as Pick<MoveScratch['scratch']['admin'], 'query'>,
) => (await conn.query<{ at: string }>('select clock_timestamp()::text as at'))[0]?.at as string;

describe('the states and the privileges', () => {
  it('contract states equal table states', async () => {
    expect(recordTypeMoveStateSchema.options).toEqual([...RECORD_TYPE_MOVE_STATES]);
    await moves.plant(
      recordTypeMoveStateSchema.options.map((state) => ({
        tenantId: tenant,
        typeId: newId(),
        state,
        updatedAt: OLD,
      })),
    );
    const rows = await moves.sql('select state from platform.record_type_moves');
    expect(rows.map((r) => r.state).sort()).toEqual([...recordTypeMoveStateSchema.options].sort());
    await expect(moveIn('deleted' as RecordTypeMoveState)).rejects.toMatchObject({ code: '23514' });
  });

  it('erp_admin reads and writes both tables', async () => {
    const { admin } = moves.scratch;
    expect(await admin.query('select current_user::text as role')).toEqual([{ role: 'erp_admin' }]);
    const params = [tenant, newId()];
    const where = 'where tenant_id = $1::uuid and type_id = $2::uuid returning state';
    expect(
      await admin.query(
        `insert into platform.record_type_moves (tenant_id, type_id, state)
         values ($1::uuid, $2::uuid, 'flagged') returning state`,
        params,
      ),
    ).toEqual([{ state: 'flagged' }]);
    expect(
      await admin.query(`update platform.record_type_moves set state = 'planned' ${where}`, params),
    ).toEqual([{ state: 'planned' }]);
    expect(await admin.query(`delete from platform.record_type_moves ${where}`, params)).toEqual([
      { state: 'planned' },
    ]);
    expect(await admin.query('select * from platform.record_type_moves')).toEqual([]);
    // The settings: all four verbs in one transaction, which is taken back.
    await moves.holding(
      'admin',
      async (conn) => {
        const settings = 'platform.record_type_move_settings';
        await conn.query(`update ${settings} set quiet_from = 3`);
        expect(await conn.query(`delete from ${settings} returning quiet_from`)).toEqual([
          { quiet_from: 3 },
        ]);
        await conn.query(`insert into ${settings} default values`);
        expect(await conn.query(`select id, quiet_from from ${settings}`)).toEqual([
          { id: 1, quiet_from: 2 },
        ]);
      },
      (held) => held.end('rollback'),
    );
  });
});

describe('the requests', () => {
  // Written out from design 4.2, not taken from MOVE_REQUEST_STATES.
  const ALLOWED: Record<MoveRequest, (RecordTypeMoveState | null)[]> = {
    prepare: [null, 'cancelled', 'reverted'],
    confirm: ['ready'],
    cancel: ['requested', 'flagged', 'planned', 'created', 'copying', 'ready', 'failed'],
    retry: ['failed'],
  };
  /** The columns a request writes, besides `updated_at`, `CLEARED` and, for `prepare`, `state`. */
  const COLUMN: Record<MoveRequest, string> = {
    prepare: 'requested',
    confirm: 'confirmed',
    cancel: 'cancel_requested',
    retry: 'retry_requested',
  };
  /** The older requests a new one sets to null, time and staff id. */
  const CLEARED: Record<MoveRequest, string[]> = {
    prepare: [
      'confirmed_at',
      'confirmed_by',
      'cancel_requested_at',
      'cancel_requested_by',
      'retry_requested_at',
      'retry_requested_by',
    ],
    confirm: [],
    cancel: [],
    retry: ['confirmed_at', 'confirmed_by'],
  };

  it('store: every state against every request', async () => {
    const states = [...RECORD_TYPE_MOVE_STATES, null];
    const cases = states.flatMap((state) => REQUESTS.map((request) => ({ state, request })));
    expect(cases).toHaveLength(52);
    await Promise.all(
      cases.map(async ({ state, request }) => {
        const name = `${request} in ${state ?? 'no row'}`;
        const key = await moveIn(state);
        const before = await moves.rowOf(key);
        const since = await databaseClock();
        const answer = await ask(request, key).catch((error: unknown) => error);
        const after = await moves.rowOf(key);
        if (!ALLOWED[request].includes(state)) {
          expect(answer, name).toBeInstanceOf(MoveStateError);
          expect(after, name).toEqual(before);
          return;
        }
        const [at, by] = [`${COLUMN[request]}_at`, `${COLUMN[request]}_by`];
        expect(after, name).toMatchObject({
          [by]: STAFF,
          state: request === 'prepare' ? 'requested' : state,
        });
        expect(await later(key, [at, 'updated_at'], since), name).toBe(true);
        if (before) {
          expect(changed(before, after as Row), name).toEqual(
            [
              at,
              by,
              'updated_at',
              ...CLEARED[request],
              ...(request === 'prepare' ? ['state'] : []),
            ].sort(),
          );
          for (const column of CLEARED[request]) {
            expect((after as Row)[column], `${name}, ${column}`).toBeNull();
          }
        } else {
          // A new row holds the request and the table's defaults.
          const filled = Object.entries(after as Row).filter(([, value]) => value !== null);
          expect(Object.fromEntries(filled), name).toEqual({
            tenant_id: key.tenantId,
            type_id: key.typeId,
            state: 'requested',
            ddl_pending: false,
            copied: 0,
            total: 0,
            requested_at: expect.any(String),
            requested_by: STAFF,
            updated_at: expect.any(String),
          });
        }
        // The answer is the item after the request, as the list shows it.
        const { items } = await listMoves(
          { tenantId: key.tenantId, cursor: null, limit: 200 },
          moves.scratch.admin,
        );
        expect(answer, name).toEqual(items.find((item) => item.typeId === key.typeId));
        expect(answer, name).toMatchObject({ tenantName: moves.tenants.get(key.tenantId) });
      }),
    );
  });

  it('an old click never acts on a new round', async () => {
    const api = platformApi('client', moves.scratch.env);
    /** What the tenant's job reads of the type. */
    const readByJob = async (key: MoveKey) =>
      (await api.record_type_moves_for(key.tenantId)).items.find((i) => i.typeId === key.typeId);
    const none = { confirmedAt: null, cancelRequestedAt: null, retryRequestedAt: null };
    for (const state of ['cancelled', 'reverted'] as const) {
      // The row holds a confirmation, a cancel and a retry of the round before.
      const key = await moveIn(state);
      expect(await readByJob(key), state).not.toMatchObject(none);
      expect(await ask('prepare', key), state).toMatchObject({ state: 'requested', ...none });
      expect(await readByJob(key), state).toMatchObject(none);
      // The new round reaches `ready`: nothing stands as confirmed.
      await api.record_type_move_report(key.tenantId, [{ typeId: key.typeId, state: 'ready' }]);
      expect(await readByJob(key), state).toMatchObject(none);
      expect(await moves.rowOf(key), state).toMatchObject({ state: 'ready', confirmed_by: null });
    }
    // A retry leads to a new `ready`, so the confirmation before it goes; a cancel stays.
    const failed = await moveIn('failed');
    const before = (await moves.rowOf(failed)) as Row;
    const kept = {
      requested_at: before.requested_at,
      cancel_requested_at: before.cancel_requested_at,
      cancel_requested_by: BY,
    };
    expect(await ask('retry', failed)).toMatchObject({ confirmedAt: null });
    expect(await moves.rowOf(failed)).toMatchObject({
      ...kept,
      confirmed_at: null,
      confirmed_by: null,
    });
    // `confirm` clears nothing, a waiting cancel least of all.
    const ready = await moveIn('ready');
    await ask('confirm', ready);
    expect(await moves.rowOf(ready)).toMatchObject({ ...kept, retry_requested_by: BY });
  });

  it(
    'a tenant that is not active is refused',
    async () => {
      const closing = moves.tenantIds[19] as string;
      const setStatus = `update platform.tenants set status = $2 where id = $1::uuid`;
      const allowed = [
        ['prepare', 'cancelled'],
        ['prepare', 'reverted'],
        ['confirm', 'ready'],
        ['cancel', 'copying'],
        ['retry', 'failed'],
      ] as const;
      const plantAll = async () => {
        const keys = allowed.map(([request, state]) => {
          return { request, state, tenantId: closing, typeId: newId(), updatedAt: OLD };
        });
        await moves.plant(keys);
        return keys;
      };
      const closed = await plantAll();
      const fresh = { tenantId: closing, typeId: newId() };
      await moves.sql(setStatus, [closing, 'closed']);
      try {
        for (const key of closed) {
          const before = await moves.rowOf(key);
          await expect(ask(key.request, key), key.state).rejects.toBeInstanceOf(UnknownTenantError);
          expect(await moves.rowOf(key), key.state).toEqual(before);
        }
        await expect(ask('prepare', fresh)).rejects.toBeInstanceOf(UnknownTenantError);
        expect(await moves.rowOf(fresh)).toBeUndefined();
        // Also in a state that refuses the request: the tenant is the reason that is told.
        await expect(ask('confirm', closed[0] as MoveKey)).rejects.toBeInstanceOf(
          UnknownTenantError,
        );
      } finally {
        await moves.sql(setStatus, [closing, 'active']);
      }

      // The tenant is being closed while the request is made: the request waits for the outcome.
      for (const how of ['commit', 'rollback'] as const) {
        for (const key of [...(await plantAll()), { ...fresh, request: 'prepare' as const }]) {
          const name = `${key.request}, ${how} of the closing`;
          const before = await moves.rowOf(key);
          await moves.holding(
            'admin',
            (conn) => conn.query(setStatus, [closing, 'closed']),
            async (held) => {
              const waiter = await moves.waiting((conn) =>
                requestMove(key.request, key, STAFF, conn),
              );
              await held.end(how);
              const answer = await waiter.settled;
              if (how === 'commit') expect(answer, name).toBeInstanceOf(UnknownTenantError);
              else expect(answer, name).toMatchObject({ typeId: key.typeId });
            },
          );
          if (how === 'commit') {
            expect(await moves.rowOf(key), name).toEqual(before);
            await moves.sql(setStatus, [closing, 'active']);
          }
        }
      }
    },
    LOCK_TEST_MS,
  );

  it('a waiting cancel and a waiting retry are shown', async () => {
    const api = platformApi('client', moves.scratch.env);
    const key = { tenantId: tenant, typeId: newId() };
    const shown = async () =>
      (await listMoves({ tenantId: tenant, cursor: null, limit: 50 }, moves.scratch.admin)).items;
    const time = expect.stringMatching(/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/);
    await ask('prepare', key);
    expect(await shown()).toMatchObject([{ cancelRequestedAt: null, retryRequestedAt: null }]);
    await api.record_type_move_report(tenant, [{ typeId: key.typeId, state: 'failed' }]);
    const retried = await ask('retry', key);
    expect(retried).toMatchObject({ cancelRequestedAt: null, retryRequestedAt: time });
    const cancelled = await ask('cancel', key);
    expect(cancelled).toMatchObject({
      state: 'failed',
      cancelRequestedAt: time,
      retryRequestedAt: retried.retryRequestedAt,
    });
    expect(await shown()).toEqual([cancelled]);
  });

  it('prepare for an unknown tenant', async () => {
    const key = { tenantId: newId(), typeId: newId() };
    await expect(ask('prepare', key)).rejects.toBeInstanceOf(UnknownTenantError);
    expect(await moves.rowOf(key)).toBeUndefined();
    // Another failure of the database stays what it is.
    await expect(ask('prepare', { ...key, tenantId: 'x' })).rejects.toMatchObject({
      code: '22P02',
    });
  });

  it(
    'two requests at once',
    async () => {
      const OTHER = newId();
      // Two `prepare` of one new type: the second waits for the first.
      for (const how of ['commit', 'rollback'] as const) {
        const key = await moveIn(null);
        await moves.holding(
          'admin',
          (conn) => requestMove('prepare', key, STAFF, conn),
          async (held) => {
            const second = await moves.waiting((conn) => requestMove('prepare', key, OTHER, conn));
            await held.end(how);
            const answer = await second.settled;
            if (how === 'commit') expect(answer).toBeInstanceOf(MoveStateError);
            else expect(answer).toMatchObject({ typeId: key.typeId, state: 'requested' });
          },
        );
        expect(await moves.rowOf(key)).toMatchObject({
          state: 'requested',
          requested_by: how === 'commit' ? STAFF : OTHER,
        });
      }
      // A request that waits for a report which leaves the state that allows it.
      const races = [
        ['confirm', 'ready', 'switching'],
        ['cancel', 'ready', 'moved'],
        ['retry', 'failed', 'copying'],
      ] as const;
      for (const [request, from, to] of races) {
        for (const how of ['commit', 'rollback'] as const) {
          const name = `${request}, ${how} of ${to}`;
          const key = await moveIn(from);
          const before = (await moves.rowOf(key)) as Row;
          await moves.holding(
            'client',
            (conn) => reportOn(conn, key.tenantId, [{ typeId: key.typeId, state: to }]),
            async (held) => {
              const waiter = await moves.waiting((conn) => requestMove(request, key, STAFF, conn));
              await held.end(how);
              const answer = await waiter.settled;
              if (how === 'commit') expect(answer, name).toBeInstanceOf(MoveStateError);
              else expect(answer, name).toMatchObject({ typeId: key.typeId, state: from });
            },
          );
          const after = (await moves.rowOf(key)) as Row;
          const by = `${COLUMN[request]}_by`;
          expect(after, name).toMatchObject(
            how === 'commit' ? { state: to, [by]: BY } : { state: from, [by]: STAFF },
          );
          if (how === 'commit') {
            const at = `${COLUMN[request]}_at`;
            expect(after[at], name).toBe(before[at]);
          }
        }
      }
    },
    LOCK_TEST_MS,
  );

  it(
    'prepare waits for a report that cancels and is newer than it',
    async () => {
      const key = await moveIn('copying');
      let read = '';
      await moves.holding(
        'client',
        (conn) => reportOn(conn, key.tenantId, [{ typeId: key.typeId, state: 'cancelled' }]),
        async (held) => {
          const waiter = await moves.waiting((conn) => requestMove('prepare', key, STAFF, conn));
          read = await databaseClock(held.conn);
          await held.end('commit');
          expect(await waiter.settled).toMatchObject({ typeId: key.typeId, state: 'requested' });
        },
      );
      const row = (await moves.rowOf(key)) as Row;
      expect(await later(key, ['requested_at', 'updated_at'], read)).toBe(true);
      expect(await later(key, ['requested_at'], row.reported_at as string)).toBe(true);
    },
    LOCK_TEST_MS,
  );

  it(
    'confirm, cancel and retry that waited for a report are newer than it',
    async () => {
      const cases = [
        ['confirm', 'ready'],
        ['cancel', 'copying'],
        ['retry', 'failed'],
      ] as const;
      for (const [request, state] of cases) {
        const key = await moveIn(state);
        let read = '';
        await moves.holding(
          'client',
          // The state stays; the row is written all the same.
          (conn) => reportOn(conn, key.tenantId, [{ typeId: key.typeId, state }]),
          async (held) => {
            const waiter = await moves.waiting((conn) => requestMove(request, key, STAFF, conn));
            read = await databaseClock(held.conn);
            await held.end('commit');
            expect(await waiter.settled, request).toMatchObject({ typeId: key.typeId, state });
          },
        );
        expect(await later(key, [`${COLUMN[request]}_at`, 'updated_at'], read), request).toBe(true);
      }
    },
    LOCK_TEST_MS,
  );

  it('a request leaves what a report writes, and a report leaves the request', async () => {
    const api = platformApi('client', moves.scratch.env);
    const key = { tenantId: tenant, typeId: newId() };
    const isRequest = (column: string) =>
      /^(requested|confirmed|\w+_requested)_(at|by)$/.test(column);
    const reported = (row: Row) =>
      Object.fromEntries(
        Object.entries(row).filter(([c]) => !isRequest(c) && c !== 'updated_at' && c !== 'state'),
      );
    const requested = (row: Row) =>
      Object.fromEntries(Object.entries(row).filter(([c]) => isRequest(c)));
    const steps = [
      // In the order of one round: `prepare` and `retry` clear older requests.
      ['prepare', 'cancelled'],
      ['retry', 'failed'],
      ['cancel', 'copying'],
      ['confirm', 'ready'],
    ] as const;
    for (const [i, [request, state]] of steps.entries()) {
      const before = await moves.rowOf(key);
      await api.record_type_move_report(key.tenantId, [
        {
          typeId: key.typeId,
          state,
          typeKey: 'big_orders',
          ddlPending: true,
          liveCount: 3_000_000_000 + i,
          countedAt: new Date('2026-12-01T10:00:00.123Z'),
          copied: 100 + i,
          total: 3_000_000_000,
          lastError: { code: 'check_failed', recordId: newId() },
          windowMs: 1_250 + i,
          movedAt: new Date('2026-12-02T10:00:00Z'),
          cleanedAt: new Date('2026-12-03T10:00:00Z'),
        },
      ]);
      const afterReport = (await moves.rowOf(key)) as Row;
      expect(afterReport).toMatchObject({ state, copied: 100 + i });
      if (before) expect(requested(afterReport), request).toEqual(requested(before));
      await ask(request, key);
      const afterRequest = (await moves.rowOf(key)) as Row;
      expect(reported(afterRequest), request).toEqual(reported(afterReport));
      expect(afterRequest[`${COLUMN[request]}_by`]).toBe(STAFF);
    }
    // All four requests stand after a last report.
    const last = (await moves.rowOf(key)) as Row;
    await api.record_type_move_report(key.tenantId, [{ typeId: key.typeId, state: 'copying' }]);
    const end = (await moves.rowOf(key)) as Row;
    expect(requested(end)).toEqual(requested(last));
    expect(Object.values(requested(end))).toHaveLength(8);
    expect(Object.values(requested(end))).not.toContain(null);
  });
});

describe('the list', () => {
  it(
    'pages meet without a gap or a repeat',
    async () => {
      const planted = manyMoves(600, moves.tenantIds, ['flagged', 'ready', 'copying', 'moved']);
      await moves.plant(planted);
      const ordered = [...planted].sort(
        (a, b) =>
          -Number(a.updatedAt > b.updatedAt) ||
          Number(a.updatedAt < b.updatedAt) ||
          (`${a.tenantId}${a.typeId}` < `${b.tenantId}${b.typeId}` ? -1 : 1),
      );
      const filters: { states?: RecordTypeMoveState[]; tenantId?: string }[] = [
        {},
        { states: ['ready'] },
        { states: ['flagged', 'moved'] },
        { tenantId: tenant },
        { states: ['flagged', 'copying'], tenantId: tenant },
      ];
      for (const filter of filters) {
        const expected = ordered.filter(
          (m) =>
            (!filter.states || filter.states.includes(m.state)) &&
            (!filter.tenantId || filter.tenantId === m.tenantId),
        );
        expect(expected.length).toBeGreaterThan(7);
        for (const limit of [1, 7, 200]) {
          const name = `${JSON.stringify(filter)} by ${limit}`;
          const found: string[] = [];
          let pages = 0;
          let next: string | null = null;
          do {
            const cursor: ReturnType<typeof decodeMoveCursor> = next
              ? decodeMoveCursor(next)
              : null;
            const page = await listMoves({ ...filter, cursor, limit }, moves.scratch.admin);
            expect(page.items.length, name).toBeLessThanOrEqual(limit);
            for (const item of page.items) {
              found.push(item.typeId);
              expect(item.tenantName).toBe(moves.tenants.get(item.tenantId));
            }
            next = page.next;
            pages++;
          } while (next !== null && pages <= expected.length);
          expect(found, name).toEqual(expected.map((m) => m.typeId));
          expect(pages, name).toBe(Math.ceil(expected.length / limit));
        }
      }
    },
    LOCK_TEST_MS,
  );

  it('no move answers an empty page', async () => {
    expect(await listMoves({ cursor: null, limit: 50 }, moves.scratch.admin)).toEqual({
      items: [],
      next: null,
    });
  });

  it(
    'at most 201 rows reach the join with the names',
    async () => {
      await moves.plant(manyMoves(10_000, moves.tenantIds, RECORD_TYPE_MOVE_STATES));
      await moves.sql('analyze platform.record_type_moves');
      type Plan = Row & { Plans?: Plan[] };
      const nodes = (plan: Plan): Plan[] => [plan, ...(plan.Plans ?? []).flatMap(nodes)];
      const cursor = {
        u: '2026-12-01T10:00:00.999999Z',
        t: moves.tenantIds[10] as string,
        y: newId(),
      };
      for (const input of [
        { cursor: null },
        { cursor },
        { cursor: null, states: ['moved'] as const },
        { cursor: null, states: ['moved', 'ready', 'failed'] as const },
      ]) {
        const { text, params } = moveListQuery({ ...input, limit: 200 });
        const [explained] = await moves.scratch.admin.query<{ 'QUERY PLAN': { Plan: Plan }[] }>(
          `explain (analyze, format json) ${text}`,
          params,
        );
        const root = explained?.['QUERY PLAN'][0]?.Plan as Plan;
        const joins = nodes(root).filter((node) => node['Join Type'] !== undefined);
        expect(joins).toHaveLength(1);
        const sides = (joins[0]?.Plans ?? []).filter((side) =>
          nodes(side).some((node) => node['Relation Name'] === 'record_type_moves'),
        );
        expect(sides).toHaveLength(1);
        const [side] = sides as [Plan];
        const reached = Number(side['Actual Rows']) * Number(side['Actual Loops']);
        expect(reached).toBe(201);
      }
    },
    LOCK_TEST_MS,
  );
});

describe('the settings', () => {
  it('settings are written with the staff id, and the table refuses values outside the bounds', async () => {
    const { admin } = moves.scratch;
    const raw = async () =>
      (await moves.sql('select to_jsonb(s) as row from platform.record_type_move_settings s'))[0]
        ?.row as Row;
    expect(await readMoveSettings(admin)).toMatchObject({
      autoSwitch: false,
      quietFrom: 2,
      quietTo: 5,
      maxTablesPerDatabase: 200,
      updatedBy: null,
    });
    const first = await raw();
    const input = { autoSwitch: true, quietFrom: 22, quietTo: 4, maxTablesPerDatabase: 350 };
    const written = await writeMoveSettings(input, STAFF, admin);
    expect(written).toEqual({ ...input, updatedAt: expect.any(String), updatedBy: STAFF });
    expect(await readMoveSettings(admin)).toEqual(written);
    expect(Date.parse(written.updatedAt)).toBeGreaterThan(Date.parse(first.updated_at as string));

    const before = await raw();
    for (const wrong of [
      { quietFrom: -1 },
      { quietFrom: 24 },
      { quietTo: -1 },
      { quietTo: 24 },
      { maxTablesPerDatabase: 0 },
      { maxTablesPerDatabase: 1001 },
    ]) {
      await expect(
        writeMoveSettings({ ...input, ...wrong }, newId(), admin),
        JSON.stringify(wrong),
      ).rejects.toMatchObject({ code: '23514' });
    }
    expect(await raw()).toEqual(before);
    // The bounds themselves pass, also a quiet time from an hour to the same hour.
    for (const edge of [
      { quietFrom: 0, quietTo: 0, maxTablesPerDatabase: 1 },
      { quietFrom: 23, quietTo: 23, maxTablesPerDatabase: 1000 },
    ]) {
      expect(await writeMoveSettings({ ...input, ...edge }, BY, admin)).toMatchObject({
        ...edge,
        updatedBy: BY,
      });
    }
  });

  it('the settings written last have the last time', async () => {
    const input = { autoSwitch: false, quietFrom: 2, quietTo: 5, maxTablesPerDatabase: 200 };
    await moves.holding(
      'admin',
      // Its transaction begins before the other change and writes after it.
      (conn) => conn.query('select 1'),
      async (held) => {
        const row = 'platform.record_type_move_settings';
        await writeMoveSettings(input, BY, moves.scratch.admin);
        const [first] = await moves.sql(`select updated_at::text as at from ${row}`);
        const last = await writeMoveSettings(input, STAFF, held.conn);
        await held.end('commit');
        expect(
          await moves.sql(`select updated_at > $1::text::timestamptz as later from ${row}`, [
            first?.at,
          ]),
        ).toEqual([{ later: true }]);
        expect(await readMoveSettings(moves.scratch.admin)).toEqual(last);
      },
    );
  });
});
