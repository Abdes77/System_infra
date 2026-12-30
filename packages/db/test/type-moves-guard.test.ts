// TS10BS09: the guard on the shared records of a type that moves to its own table (migration 3302;
// docs/design/part-33.md 2.8). Placements and records are plain rows on the `test` database: no
// platform row and no generated table is made. One record and one placement per state; every
// attempt runs in a savepoint that is rolled back, so the rows the matrices start from stay as they
// are. Each transaction has a connection of its own, so "the setting unset" is a session that never
// had it.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { DbRole, SqlRunner } from '../src/contract.ts';
import { newId } from '../src/id.ts';
import { RESTORE_SWAP_SQL, restoreStagePut } from '../src/restore.ts';
import { recordsLockKey } from '../src/storage.ts';
import { createTestTenant, newTenantId, purgeTenant, withConn } from '../src/testing.ts';
import { inTenant } from './contract/support.ts';

const STATES = [
  'flagged',
  'planned',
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
type State = (typeof STATES)[number];
/** The states in which the guard does nothing. */
const QUIET = STATES.filter(
  (s) => !['copying', 'ready', 'switching', 'moved', 'reverting'].includes(s),
);
type Role = Extract<DbRole, 'client' | 'admin' | 'migrator'>;
const ROLES: Role[] = ['client', 'admin', 'migrator'];
const APP_ROLES: Role[] = ['client', 'admin'];

/** Every way a row of a type can be written; the last two change the type of a row. */
const OPS = ['insert', 'update', 'upsert', 'delete', 'enter', 'leave'] as const;
type Op = (typeof OPS)[number];

const OK = 'ok';
const NOTED = 'ok, noted';
const MOVED = 'P0001 RECORD_TYPE_MOVED (records of this type moved to their own table)';
const moving = (state: State) => `P0001 RECORD_TYPE_MOVING (placement: ${state})`;

const INSERT = `insert into tenant.records_v2 (tenant_id, id, type_id, data)
  values ($1::uuid, $2::uuid, $3::uuid, '{"n":1}')`;
const PLACE = `insert into tenant.record_type_placements (tenant_id, type_id, state)
  values ($1::uuid, $2::uuid, $3)`;
const SET_STATE = `update tenant.record_type_placements set state = $3
  where tenant_id = $1::uuid and type_id = $2::uuid`;

interface Seeded {
  tenant: string;
  /** The type of each state, and a type without a placement. */
  type: Record<State, string>;
  plainType: string;
  /** One record of each type. */
  record: Record<State, string>;
  plainRecord: string;
}

/** One transaction with the setting `erp.type_moves` as given (null: never set). */
const inTx = <T>(
  role: Role,
  tenant: string,
  setting: string | null,
  fn: (c: SqlRunner) => Promise<T>,
  commit = false,
): Promise<T> =>
  inTenant(
    role,
    'tenant',
    tenant,
    async (c) => {
      if (setting !== null) await set(c, 'erp.type_moves', setting);
      return fn(c);
    },
    commit,
  );

const set = (c: SqlRunner, name: string, value: string) =>
  c.query('select set_config($1, $2, true)', [name, value]);

/** A tenant with a record of every type; the records first, the placements then. */
async function seed(tenant: string): Promise<Seeded> {
  const ids = () => Object.fromEntries(STATES.map((s) => [s, newId()])) as Record<State, string>;
  const seeded: Seeded = {
    tenant,
    type: ids(),
    plainType: newId(),
    record: ids(),
    plainRecord: newId(),
  };
  await inTx(
    'migrator',
    tenant,
    null,
    async (c) => {
      await c.query(INSERT, [tenant, seeded.plainRecord, seeded.plainType]);
      for (const s of STATES) {
        await c.query(INSERT, [tenant, seeded.record[s], seeded.type[s]]);
        await c.query(PLACE, [tenant, seeded.type[s], s]);
      }
    },
    true,
  );
  return seeded;
}

/** The notes of the transaction's tenant that it can see: `type/id`, in the order drawn. */
const notes = async (c: SqlRunner): Promise<string[]> =>
  (
    await c.query<{ note: string }>(
      `select type_id::text || '/' || id::text as note from tenant.record_type_move_dirty order by seq`,
    )
  ).map((r) => r.note);

const failure = (e: unknown): string => {
  const err = e as { code?: string; message?: string; detail?: string };
  return `${err.code} ${err.message}${err.detail ? ` (${err.detail})` : ''}`;
};

/** Runs a statement in a savepoint that is rolled back: `ok` and what it noted, or its failure. */
async function attempt(
  c: SqlRunner,
  text: string,
  params: readonly unknown[],
): Promise<{ got: string; noted: string[] }> {
  await c.query('savepoint attempt');
  try {
    const rows = await c.query(`${text} returning id`, params);
    if (rows.length === 0) return { got: 'no row', noted: [] };
    return { got: OK, noted: await notes(c) };
  } catch (e) {
    return { got: failure(e), noted: [] };
  } finally {
    await c.query('rollback to savepoint attempt');
  }
}

/** One write of a record of the type in `state`, as `op` says; `ok, noted` when it noted that id. */
async function write(c: SqlRunner, s: Seeded, state: State, op: Op): Promise<string> {
  const { tenant } = s;
  const [type, id] = [s.type[state], s.record[state]];
  const fresh = newId();
  const byId = 'where tenant_id = $1::uuid and id = $2::uuid';
  const statement: Record<Op, [string, unknown[], string]> = {
    insert: [INSERT, [tenant, fresh, type], fresh],
    update: [`update tenant.records_v2 set version = version + 1 ${byId}`, [tenant, id], id],
    upsert: [
      `${INSERT} on conflict (tenant_id, id) do update set data = excluded.data`,
      [tenant, id, type],
      id,
    ],
    delete: [`delete from tenant.records_v2 ${byId}`, [tenant, id], id],
    enter: [
      `update tenant.records_v2 set type_id = $3::uuid ${byId}`,
      [tenant, s.plainRecord, type],
      s.plainRecord,
    ],
    leave: [
      `update tenant.records_v2 set type_id = $3::uuid ${byId}`,
      [tenant, id, s.plainType],
      id,
    ],
  };
  const [text, params, changed] = statement[op];
  const { got, noted } = await attempt(c, text, params);
  if (got !== OK || noted.length === 0) return got;
  return noted.join() === `${type}/${changed}` ? NOTED : `${OK}, noted ${noted.join()}`;
}

/** What the design's table says of one write, when the guard looks. */
function expected(role: Role, state: State, op: Op): string {
  const migrator = role === 'migrator';
  if (state === 'copying' || state === 'ready') return NOTED;
  if (state === 'switching') return moving(state);
  if (state === 'reverting') return migrator ? OK : moving(state);
  if (state === 'moved') return migrator && op === 'delete' ? OK : MOVED;
  return OK;
}

let a: Seeded;

/** Every op on the types of `states`, for each role and setting, against `want`. */
async function matrix(
  states: readonly State[],
  settings: readonly (string | null)[],
  want: (role: Role, state: State, op: Op) => string,
  roles: readonly Role[] = ROLES,
): Promise<void> {
  const found: string[] = [];
  let tried = 0;
  for (const role of roles) {
    for (const setting of settings) {
      await inTx(role, a.tenant, setting, async (c) => {
        const [row] = await c.query<{ value: string | null }>(
          `select current_setting('erp.type_moves', true) as value`,
        );
        expect(row?.value).toBe(setting);
        for (const state of states) {
          for (const op of OPS) {
            tried += 1;
            const got = await write(c, a, state, op);
            const wanted = want(role, state, op);
            if (got !== wanted)
              found.push(`${role} ${setting} ${state} ${op}: ${got}, want ${wanted}`);
          }
        }
      });
    }
  }
  expect(found).toEqual([]);
  expect(tried).toBe(states.length * settings.length * roles.length * OPS.length);
}

beforeAll(async () => {
  a = await seed(newTenantId());
});
afterAll(async () => {
  await purgeTenant(a.tenant);
});

describe('the guard on tenant.records_v2, by the state of the type', () => {
  it('in copying and ready every changed row is noted', async () => {
    await matrix(['copying', 'ready'], ['1'], expected);
    // A statement over rows of both types notes each row once; so does a second change of a row.
    for (const role of ROLES) {
      await inTx(role, a.tenant, '1', async (c) => {
        for (const _ of [1, 2]) {
          await c.query(
            `update tenant.records_v2 set version = version + 1
              where tenant_id = $1::uuid and type_id = any ($2::uuid[])`,
            [a.tenant, [a.type.copying, a.type.ready, a.type.created, a.plainType]],
          );
        }
        const both = [`${a.type.copying}/${a.record.copying}`, `${a.type.ready}/${a.record.ready}`];
        expect((await notes(c)).sort(), role).toEqual([...both, ...both].sort());
      });
      // A row that goes from one type to the other, or gets another id, is noted as both.
      await inTx(role, a.tenant, '1', async (c) => {
        const renamed = newId();
        await c.query(
          `update tenant.records_v2 set type_id = $3::uuid, id = $4::uuid
            where tenant_id = $1::uuid and id = $2::uuid`,
          [a.tenant, a.record.copying, a.type.ready, renamed],
        );
        expect(await notes(c), role).toEqual([
          `${a.type.copying}/${a.record.copying}`,
          `${a.type.ready}/${renamed}`,
        ]);
      });
      // A write that changes no row notes nothing.
      await inTx(role, a.tenant, '1', async (c) => {
        await c.query(`${INSERT} on conflict do nothing`, [
          a.tenant,
          a.record.copying,
          a.type.copying,
        ]);
        expect(await notes(c), role).toEqual([]);
      });
    }
  });

  it('in switching every role is refused, in reverting only the app roles', async () => {
    await matrix(['switching', 'reverting'], ['1'], expected);
    // The settings of the cleaning and of the restore open neither state.
    const found: string[] = [];
    for (const role of ROLES) {
      for (const state of ['switching', 'reverting'] as const) {
        await inTx(role, a.tenant, '1', async (c) => {
          await set(c, 'erp.type_move_clean', a.type[state]);
          await set(c, 'erp.type_move_restore', '1');
          for (const op of OPS) {
            const got = await write(c, a, state, op);
            if (got !== expected(role, state, op)) found.push(`${role} ${state} ${op}: ${got}`);
          }
        });
      }
    }
    expect(found).toEqual([]);
  });

  it('in moved a write is refused, the cleaning of that very type passes', async () => {
    await matrix(['moved'], ['1'], expected, APP_ROLES);
    for (const role of APP_ROLES) {
      await inTx(role, a.tenant, '1', async (c) => {
        await set(c, 'erp.type_move_clean', a.type.moved);
        const got: Partial<Record<Op, string>> = {};
        for (const op of OPS) got[op] = await write(c, a, 'moved', op);
        expect(got, role).toEqual({
          insert: MOVED,
          update: MOVED,
          upsert: MOVED,
          delete: OK,
          enter: MOVED,
          leave: MOVED,
        });
      });
    }
  });

  it('in moved the migrator may delete, and write only as a restore', async () => {
    await matrix(['moved'], ['1'], expected, ['migrator']);
    const found: string[] = [];
    for (const role of ROLES) {
      for (const restore of ['1', '0', '', 'true']) {
        await inTx(role, a.tenant, '1', async (c) => {
          await set(c, 'erp.type_move_restore', restore);
          for (const op of OPS) {
            const got = await write(c, a, 'moved', op);
            const want = role === 'migrator' && restore === '1' ? OK : expected(role, 'moved', op);
            if (got !== want) found.push(`${role} restore=${restore} ${op}: ${got}, want ${want}`);
          }
        });
      }
    }
    expect(found).toEqual([]);
  });

  it('the cleaning setting of another type deletes nothing', async () => {
    const values = [a.type.ready, a.plainType, newId(), '', '1', a.type.moved.toUpperCase()];
    for (const role of APP_ROLES) {
      await inTx(role, a.tenant, '1', async (c) => {
        for (const value of values) {
          await set(c, 'erp.type_move_clean', value);
          expect(await write(c, a, 'moved', 'delete'), `${role} ${value}`).toBe(MOVED);
        }
        // One statement over the cleaned type and a type that switches: refused whole.
        await set(c, 'erp.type_move_clean', a.type.moved);
        const both = await attempt(
          c,
          'delete from tenant.records_v2 where tenant_id = $1::uuid and type_id = any ($2::uuid[])',
          [a.tenant, [a.type.moved, a.type.switching]],
        );
        expect(both.got, role).toBe(moving('switching'));
      });
    }
    const left = await inTx('migrator', a.tenant, null, (c) =>
      c.query(`select from tenant.records_v2 where tenant_id = $1::uuid`, [a.tenant]),
    );
    expect(left).toHaveLength(STATES.length + 1);
  });
});

describe('the setting erp.type_moves', () => {
  it('without the setting the guard looks for itself', async () => {
    await matrix(STATES, [null, ''], expected);
    // In every other state, and for a type without a placement, it does nothing.
    await matrix(QUIET, [null, '1'], () => OK);
    for (const role of ROLES) {
      await inTx(role, a.tenant, null, async (c) => {
        await c.query(INSERT, [a.tenant, newId(), a.plainType]);
        await c.query(INSERT, [a.tenant, newId(), newId()]);
        expect(await notes(c)).toEqual([]);
      });
    }
  });

  it('with the setting 0 the guard does not run', async () => {
    await matrix(STATES, ['0'], () => OK);
    // Nor does it take the lock of the migrator's writes.
    for (const [setting, held] of [
      ['0', 0],
      ['1', 1],
    ] as const) {
      const locks = await inTx('migrator', a.tenant, setting, async (c) => {
        await c.query(INSERT, [a.tenant, newId(), a.plainType]);
        return c.query(
          `select from pg_locks where locktype = 'advisory' and pid = pg_backend_pid()
              and mode = 'ShareLock' and granted`,
        );
      });
      expect(locks, setting).toHaveLength(held);
    }
  });
});

describe('the fence', () => {
  const lock = `select pg_advisory_xact_lock(${recordsLockKey(1)})`;
  /** Waits until the session `pid` waits for an advisory lock of `mode`. */
  const waits = (pid: number, mode: 'ExclusiveLock' | 'ShareLock') =>
    withConn('migrator', 'tenant', async (c) => {
      for (let round = 0; round < 2000; round += 1) {
        const rows = await c.query(
          `select from pg_locks where locktype = 'advisory' and pid = $1 and mode = $2 and not granted`,
          [pid, mode],
        );
        if (rows.length > 0) return;
        await new Promise((r) => setTimeout(r, 5));
      }
      throw new Error(`session ${pid} does not wait for the lock (${mode})`);
    });
  const pidOf = async (c: SqlRunner) =>
    Number((await c.query<{ pid: number }>('select pg_backend_pid() as pid'))[0]?.pid);
  const begin = async (c: SqlRunner, tenant: string) => {
    await c.query('begin');
    await set(c, 'app.tenant_id', tenant);
  };

  it('a migrator write held open holds up the fence and is noted after it', async () => {
    const tenant = newTenantId();
    const type = newId();
    const [first, second, third] = [newId(), newId(), newId()];
    await inTx('migrator', tenant, null, (c) => c.query(PLACE, [tenant, type, 'created']), true);
    try {
      await withConn('migrator', 'tenant', (writer) =>
        withConn('migrator', 'tenant', async (fence) => {
          const writerPid = await pidOf(writer);
          const fencePid = await pidOf(fence);

          // The write is open: the fence is not granted, and gives up at its lock timeout.
          await begin(writer, tenant);
          await writer.query(INSERT, [tenant, first, type]);
          await begin(fence, tenant);
          await set(fence, 'lock_timeout', '50ms');
          expect(await fence.query(lock, [tenant]).then(() => 'granted', failure)).toMatch(
            /^55P03 /,
          );
          await fence.query('rollback');

          // Waiting on, it is granted once the write has ended, and the copy then sees its row.
          await begin(fence, tenant);
          const granted = fence.query(lock, [tenant]);
          await waits(fencePid, 'ExclusiveLock');
          await writer.query('commit');
          await granted;
          expect(await fence.query('select id::text as id from tenant.records_v2')).toEqual([
            { id: first },
          ]);
          expect(await notes(fence)).toEqual([]);
          await fence.query(SET_STATE, [tenant, type, 'copying']);

          // A write that meets the fence waits, then sees `copying` and is noted. The fence's own
          // writes do not wait for its lock.
          await fence.query(INSERT, [tenant, newId(), newId()]);
          await begin(writer, tenant);
          const noted = writer.query(INSERT, [tenant, second, type]);
          await waits(writerPid, 'ShareLock');
          await fence.query('commit');
          await noted;
          await writer.query('commit');
          await begin(fence, tenant);
          expect(await notes(fence)).toEqual([`${type}/${second}`]);
          await fence.query(SET_STATE, [tenant, type, 'ready']);
          await fence.query('commit');

          // The same at the switch: the write waits, then is refused.
          await begin(fence, tenant);
          await fence.query(lock, [tenant]);
          await fence.query(SET_STATE, [tenant, type, 'switching']);
          await begin(writer, tenant);
          const refused = writer.query(INSERT, [tenant, third, type]).then(() => OK, failure);
          await waits(writerPid, 'ShareLock');
          await fence.query('commit');
          expect(await refused).toBe(moving('switching'));
          await writer.query('rollback');
        }),
      );
    } finally {
      await purgeTenant(tenant);
    }
  });

  it('F-TS10B-1: a snapshot older than the state is not trusted: no write in repeatable read or serializable', async () => {
    // TS10BS19. The fence rests on a new snapshot after the wait for the lock, which only `read
    // committed` gives. A transaction that keeps its first snapshot still reads `ready` after the
    // switch began: before the repair its write was noted, behind the last copy, and passed.
    const tenant = newTenantId();
    const [type, plain] = [newId(), newId()];
    const [record, other] = [newId(), newId()];
    await inTx(
      'migrator',
      tenant,
      null,
      async (c) => {
        await c.query(INSERT, [tenant, record, type]);
        await c.query(INSERT, [tenant, other, plain]);
        await c.query(PLACE, [tenant, type, 'ready']);
      },
      true,
    );
    const stateSeen = async (c: SqlRunner) =>
      (
        await c.query<{ state: string }>(
          'select state from tenant.record_type_placements where type_id = $1::uuid',
          [type],
        )
      )[0]?.state;
    const tried = async (c: SqlRunner, text: string, params: readonly unknown[]) => {
      await c.query('savepoint tried');
      const got = await c.query(text, params).then(() => OK, failure);
      await c.query('rollback to savepoint tried');
      return got;
    };
    const byId = 'where tenant_id = $1::uuid and id = $2::uuid';
    try {
      for (const level of ['repeatable read', 'serializable']) {
        const refused = `P0001 RECORD_TYPE_MOVING (isolation: ${level})`;
        for (const role of ROLES) {
          for (const setting of [null, '1']) {
            const where = `${level} ${role} ${setting}`;
            await withConn(role, 'tenant', (writer) =>
              withConn('migrator', 'tenant', async (fence) => {
                // The writer's snapshot is taken while the type is `ready`.
                await writer.query(`begin isolation level ${level}`);
                await set(writer, 'app.tenant_id', tenant);
                if (setting !== null) await set(writer, 'erp.type_moves', setting);
                expect(await stateSeen(writer), where).toBe('ready');
                // The switch begins behind the exclusive lock and commits.
                await begin(fence, tenant);
                await fence.query(lock, [tenant]);
                await fence.query(SET_STATE, [tenant, type, 'switching']);
                await fence.query('commit');
                try {
                  // The writer cannot see it, so the guard does not look: every write is refused,
                  // of the type that switches and of one without a placement.
                  expect(await stateSeen(writer), where).toBe('ready');
                  const got = [
                    await tried(writer, INSERT, [tenant, newId(), type]),
                    await tried(
                      writer,
                      `update tenant.records_v2 set version = version + 1 ${byId}`,
                      [tenant, record],
                    ),
                    await tried(writer, `delete from tenant.records_v2 ${byId}`, [tenant, record]),
                    await tried(writer, INSERT, [tenant, newId(), plain]),
                    await tried(writer, `delete from tenant.records_v2 ${byId}`, [tenant, other]),
                  ];
                  expect(got, where).toEqual(Array(5).fill(refused));
                  expect(await notes(writer), where).toEqual([]);
                } finally {
                  await writer.query('rollback');
                  await begin(fence, tenant);
                  await fence.query(SET_STATE, [tenant, type, 'ready']);
                  await fence.query('commit');
                }
              }),
            );
          }
        }
      }
      // Nothing was written and nothing noted; in `read committed` the same write is noted.
      await inTx('migrator', tenant, null, async (c) => {
        expect(await c.query('select id::text as id from tenant.records_v2 order by id')).toEqual(
          [record, other].sort().map((id) => ({ id })),
        );
        expect(await notes(c)).toEqual([]);
      });
      for (const role of ROLES) {
        await inTx(role, tenant, null, async (c) => {
          await c.query(INSERT, [tenant, newId(), type]);
          expect(await notes(c), role).toHaveLength(1);
        });
      }
    } finally {
      await purgeTenant(tenant);
    }
  });

  it('a write of B is never touched by a move of A', async () => {
    const b = newTenantId();
    const mine = newId();
    try {
      // B has a type with the id of each type of A, and no placement; one placement of its own.
      await inTx(
        'migrator',
        b,
        null,
        async (c) => {
          await c.query(PLACE, [b, mine, 'copying']);
          for (const state of STATES) await c.query(INSERT, [b, newId(), a.type[state]]);
        },
        true,
      );
      // The fence of A is held while B writes: B neither waits, nor is refused, nor noted.
      await withConn('migrator', 'tenant', async (fence) => {
        await begin(fence, a.tenant);
        await fence.query(lock, [a.tenant]);
        for (const role of ROLES) {
          for (const setting of [null, '1']) {
            await inTx(role, b, setting, async (c) => {
              await set(c, 'lock_timeout', '2s');
              const changed = await c.query(
                `update tenant.records_v2 set version = version + 1 where tenant_id = $1::uuid
                 returning id`,
                [b],
              );
              expect(changed).toHaveLength(STATES.length);
              expect(await notes(c)).toEqual([]);
              const own = newId();
              await c.query(INSERT, [b, own, mine]);
              expect(await notes(c)).toEqual([`${mine}/${own}`]);
            });
          }
        }
        expect(await notes(fence)).toEqual([]);
        await fence.query('rollback');
      });
    } finally {
      await purgeTenant(b);
    }
  });
});

describe('the owner functions', () => {
  it('purge and the restore swap still work on a tenant with a moved type', async () => {
    const tenant = (await createTestTenant()).tenantId;
    const count = (table: string) =>
      inTx('migrator', tenant, null, async (c) =>
        Number(
          (await c.query<{ n: number }>(`select count(*)::int as n from tenant.${table}`))[0]?.n,
        ),
      );
    const ids = () =>
      inTx('migrator', tenant, null, async (c) =>
        (
          await c.query<{ id: string }>('select id::text as id from tenant.records_v2 order by id')
        ).map((r) => r.id),
      );
    try {
      // A type that moved and is not cleaned yet, and one that did not move.
      const [moved, plain, other] = [newId(), newId(), newId()];
      await inTx(
        'migrator',
        tenant,
        null,
        async (c) => {
          await c.query(INSERT, [tenant, newId(), moved]);
          await c.query(INSERT, [tenant, newId(), plain]);
          await c.query(PLACE, [tenant, moved, 'moved']);
          await c.query(PLACE, [tenant, other, 'created']);
        },
        true,
      );
      const swap = async (rows: { id: string; type: string }[], restore: string | null) => {
        const run = newId();
        await restoreStagePut(
          tenant,
          run,
          'records_v2',
          0,
          ['tenant_id', 'id', 'type_id'],
          JSON.stringify(rows.map((r) => ({ tenant_id: tenant, id: r.id, type_id: r.type }))),
        );
        return withConn('admin', 'tenant', async (c) => {
          await c.query('begin');
          if (restore !== null) await set(c, 'erp.type_move_restore', restore);
          const got = await c.query(RESTORE_SWAP_SQL, [tenant, run, ['records_v2'], '{}']).then(
            ([row]) => row?.result,
            (e: unknown) => failure(e),
          );
          await c.query(typeof got === 'string' ? 'rollback' : 'commit');
          return got;
        });
      };
      // Rows of the type that did not move: the old rows of both types go, the new one comes.
      const kept = newId();
      expect(await swap([{ id: kept, type: plain }], null)).toEqual({
        records_v2: { deleted: 2, inserted: 1 },
      });
      expect(await ids()).toEqual([kept]);
      // Rows of the moved type come back only when the swap says it is a restore of them.
      const back = newId();
      const page = [
        { id: kept, type: plain },
        { id: back, type: moved },
      ];
      expect(await swap(page, null)).toBe(MOVED);
      expect(await ids()).toEqual([kept]);
      expect(await swap(page, '1')).toEqual({ records_v2: { deleted: 1, inserted: 2 } });
      expect(await ids()).toEqual([kept, back].sort());
    } finally {
      await purgeTenant(tenant);
    }
    expect(await count('records_v2')).toBe(0);

    // The purge of a tenant with a record of a type in every state, a note and a column row.
    const s = await seed(tenant);
    await inTx(
      'migrator',
      tenant,
      '1',
      async (c) => {
        await c.query(INSERT, [tenant, newId(), s.type.copying]);
        await c.query(
          `insert into tenant.record_type_columns (tenant_id, type_id, field_id, kind, state)
           values ($1::uuid, $2::uuid, $3::uuid, 'text', 'live')`,
          [tenant, s.type.moved, newId()],
        );
      },
      true,
    );
    expect(await count('records_v2')).toBe(STATES.length + 2);
    expect(await count('record_type_move_dirty')).toBe(1);
    await purgeTenant(tenant);
    for (const table of [
      'records_v2',
      'record_type_placements',
      'record_type_columns',
      'record_type_move_dirty',
    ]) {
      expect(await count(table), table).toBe(0);
    }
  });
});
