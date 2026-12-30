// TS10AS03: the tenant tables of design part 33, 3.2 (migration 3301) and the triggers that decide
// who moves a placement or a column row from one state to another (2.10, 2.11; Q33.2, Q33.3).
// One tenant on the `test` target (no generated table is made). Every attempt runs in a savepoint
// that is rolled back, so the rows the matrices start from stay as they are; the rows are written
// as the migrator in `beforeAll` and deleted, every one, in `afterAll`.
import { createHash } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { DbRole, SqlRunner } from '../../src/contract.ts';
import { newId } from '../../src/id.ts';
import { newTenantId, withConn } from '../../src/testing.ts';

const PLACEMENT_STATES = [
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
type PlacementState = (typeof PLACEMENT_STATES)[number];
const COLUMN_STATES = ['requested', 'added', 'filling', 'live'] as const;
type ColumnState = (typeof COLUMN_STATES)[number];
const INDEX_STATES = ['none', 'requested', 'ready', 'failed'] as const;
type IndexState = (typeof INDEX_STATES)[number];

/** The roles of this file: the client app's role, the admin app's role and the migrator. */
type Role = Extract<DbRole, 'client' | 'admin' | 'migrator'>;
const ROLES: Role[] = ['client', 'admin', 'migrator'];
const APP_ROLES: Role[] = ['client', 'admin'];

// The transition tables of the brief (design 2.10, 2.11), written out as pairs.
const PLACEMENT_ANY = new Set([
  'flagged>planned',
  'created>copying',
  'copying>ready',
  'ready>switching',
  'switching>moved',
  'switching>ready',
  'copying>failed',
  'ready>failed',
  'failed>created',
  'planned>cancelled',
  'created>cancelled',
  'copying>cancelled',
  'ready>cancelled',
  'failed>cancelled',
  'cancelled>flagged',
  'reverted>flagged',
]);
const PLACEMENT_MIGRATOR = new Set(['planned>created', 'moved>reverting', 'reverting>reverted']);
const PLACEMENT_APP_DELETE = new Set<PlacementState>(['flagged', 'cancelled', 'reverted']);
const COLUMN_ANY = new Set(['added>filling', 'filling>live']);
const COLUMN_MIGRATOR = new Set(['requested>added', 'requested>live']);
const INDEX_ANY = new Set(['none>requested', 'requested>none', 'failed>requested']);

const OK = 'ok';
const TRANSITION = 'P0001 RECORD_TYPE_TRANSITION';
const MIGRATOR_ONLY = 'P0001 RECORD_TYPE_MIGRATOR_ONLY';
const DELETE_REFUSED = 'P0001 RECORD_TYPE_DELETE';

const tableName = () => `rt_m_${createHash('sha1').update(newId()).digest('hex')}`;

const tenant = newTenantId();
/** One placement per state, its type id by state. */
const placementOf = {} as Record<PlacementState, string>;
/** The placement every column row of the matrices belongs to (state `moved`). */
const parentType = newId();
/** One column row per state under `parentType`, its field id by state. */
const columnOf = {} as Record<ColumnState, string>;
/** One column row per index state (column state `live`) under `parentType`. */
const indexOf = {} as Record<IndexState, string>;
/** The `rev` of `parentType` once its column rows are written (each insert bumped it). */
let parentRev = 0;
/** What a change of one of the parent's column rows answers: its rev, one up. */
const bumped = () => `${OK} rev ${parentRev + 1}`;

/** One transaction as `role` with the tenant set; committed when `commit`, else rolled back. */
function inTx<T>(role: Role, fn: (c: SqlRunner) => Promise<T>, commit = false): Promise<T> {
  return withConn(role, 'tenant', async (c) => {
    await c.query('begin');
    await c.query(`select set_config('app.tenant_id', $1, true)`, [tenant]);
    try {
      return await fn(c);
    } finally {
      await c.query(commit ? 'commit' : 'rollback');
    }
  });
}

/**
 * Runs a statement in a savepoint that is always rolled back. Answers `ok` (followed by what
 * `after` answers, read inside the savepoint), or the SQLSTATE and message it failed with.
 */
async function attempt(
  c: SqlRunner,
  text: string,
  params: readonly unknown[],
  after?: () => Promise<string>,
): Promise<string> {
  await c.query('savepoint attempt');
  try {
    await c.query(text, params);
    return after ? `${OK} ${await after()}` : OK;
  } catch (e) {
    const err = e as { code?: unknown; message?: unknown };
    return `${String(err.code)} ${String(err.message)}`;
  } finally {
    await c.query('rollback to savepoint attempt');
  }
}

const placementRev = async (c: SqlRunner, typeId: string): Promise<string> => {
  const [row] = await c.query<{ rev: string }>(
    `select rev::text as rev from tenant.record_type_placements
      where tenant_id = $1::uuid and type_id = $2::uuid`,
    [tenant, typeId],
  );
  return `rev ${row?.rev ?? 'none'}`;
};

const updatePlacement = `update tenant.record_type_placements set state = $3
  where tenant_id = $1::uuid and type_id = $2::uuid`;
const updateColumn = (column: 'state' | 'index_state' | 'index_attempts') =>
  `update tenant.record_type_columns set ${column} = $4
    where tenant_id = $1::uuid and type_id = $2::uuid and field_id = $3::uuid`;
const insertPlacement = `insert into tenant.record_type_placements
  (tenant_id, type_id, state, table_name, table_created_at) values ($1::uuid, $2::uuid, $3, $4, $5)`;
const insertColumn = `insert into tenant.record_type_columns
  (tenant_id, type_id, field_id, kind, state, index_state, index_attempts)
  values ($1::uuid, $2::uuid, $3::uuid, 'text', $4, $5, $6)`;

beforeAll(async () => {
  await inTx(
    'migrator',
    async (c) => {
      for (const state of PLACEMENT_STATES) {
        placementOf[state] = newId();
        const hasTable = !['flagged', 'planned'].includes(state);
        await c.query(insertPlacement, [
          tenant,
          placementOf[state],
          state,
          hasTable ? tableName() : null,
          hasTable ? '2026-12-18T10:00:00Z' : null,
        ]);
      }
      await c.query(insertPlacement, [
        tenant,
        parentType,
        'moved',
        tableName(),
        '2026-12-18T10:00:00Z',
      ]);
      for (const state of COLUMN_STATES) {
        columnOf[state] = newId();
        await c.query(insertColumn, [tenant, parentType, columnOf[state], state, 'none', 0]);
      }
      for (const state of INDEX_STATES) {
        indexOf[state] = newId();
        await c.query(insertColumn, [tenant, parentType, indexOf[state], 'live', state, 1]);
      }
      parentRev = Number((await placementRev(c, parentType)).split(' ')[1]);
    },
    true,
  );
});

afterAll(async () => {
  await inTx(
    'migrator',
    async (c) => {
      for (const table of [
        'record_type_columns',
        'record_type_placements',
        'record_type_move_dirty',
      ]) {
        await c.query(`delete from tenant.${table} where tenant_id = $1::uuid`, [tenant]);
      }
    },
    true,
  );
  const left = await inTx('migrator', (c) =>
    c.query<{ n: number }>(
      `select ((select count(*) from tenant.record_type_placements)
             + (select count(*) from tenant.record_type_columns)
             + (select count(*) from tenant.record_type_move_dirty))::int as n`,
    ),
  );
  expect(Number(left[0]?.n)).toBe(0);
});

describe('tenant.record_type_placements (design 2.10)', () => {
  it('an app role inserts only a flagged placement without a table; the migrator any state', async () => {
    const found: string[] = [];
    for (const role of ROLES) {
      await inTx(role, async (c) => {
        for (const state of PLACEMENT_STATES) {
          const typeId = newId();
          const got = await attempt(c, insertPlacement, [tenant, typeId, state, null, null], () =>
            placementRev(c, typeId),
          );
          const want = role === 'migrator' || state === 'flagged' ? `${OK} rev 1` : TRANSITION;
          if (got !== want) found.push(`${role} insert ${state}: ${got}, want ${want}`);
        }
        for (const [name, created] of [
          [tableName(), null],
          [null, '2026-12-18T10:00:00Z'],
        ]) {
          const got = await attempt(c, insertPlacement, [
            tenant,
            newId(),
            'flagged',
            name,
            created,
          ]);
          const want = role === 'migrator' ? OK : MIGRATOR_ONLY;
          if (got !== want) found.push(`${role} insert flagged with a table: ${got}, want ${want}`);
        }
      });
    }
    expect(found).toEqual([]);
  });

  it('every change of state follows the table for every role; three are the migrator’s; each bumps rev', async () => {
    const found: string[] = [];
    for (const role of ROLES) {
      await inTx(role, async (c) => {
        for (const from of PLACEMENT_STATES) {
          for (const to of PLACEMENT_STATES) {
            if (from === to) continue;
            const move = `${from}>${to}`;
            const typeId = placementOf[from];
            const got = await attempt(c, updatePlacement, [tenant, typeId, to], () =>
              placementRev(c, typeId),
            );
            const want = PLACEMENT_ANY.has(move)
              ? `${OK} rev 2`
              : PLACEMENT_MIGRATOR.has(move)
                ? role === 'migrator'
                  ? `${OK} rev 2`
                  : MIGRATOR_ONLY
                : TRANSITION;
            if (got !== want) found.push(`${role} ${move}: ${got}, want ${want}`);
          }
        }
      });
    }
    expect(found).toEqual([]);
  });

  it('names the code and the states of a refused transition', async () => {
    const err = await inTx('migrator', async (c) =>
      c.query(updatePlacement, [tenant, placementOf.moved, 'flagged']).then(
        () => null,
        (e: unknown) => e as { code?: string; message?: string; detail?: string },
      ),
    );
    expect([err?.code, err?.message, err?.detail]).toEqual([
      'P0001',
      'RECORD_TYPE_TRANSITION',
      'placement: moved -> flagged',
    ]);
  });

  it('an update that keeps the state is allowed for every role in every state and bumps rev and updated_at', async () => {
    const found: string[] = [];
    for (const role of ROLES) {
      await inTx(role, async (c) => {
        for (const state of PLACEMENT_STATES) {
          const typeId = placementOf[state];
          const got = await attempt(
            c,
            `update tenant.record_type_placements
                set plan = '{"n":1}', progress = '{"copied":1}', rev = 99,
                    updated_at = '2000-01-01T00:00:00Z'
              where tenant_id = $1::uuid and type_id = $2::uuid`,
            [tenant, typeId],
            async () => {
              const [row] = await c.query<{ rev: string; fresh: boolean }>(
                `select rev::text as rev, updated_at = now() as fresh
                   from tenant.record_type_placements
                  where tenant_id = $1::uuid and type_id = $2::uuid`,
                [tenant, typeId],
              );
              return `rev ${row?.rev} fresh ${row?.fresh}`;
            },
          );
          const want = `${OK} rev 2 fresh true`;
          if (got !== want) found.push(`${role} keep ${state}: ${got}, want ${want}`);
        }
      });
    }
    expect(found).toEqual([]);
  });

  it('a change of table_name or table_created_at is the migrator’s alone', async () => {
    const found: string[] = [];
    for (const role of ROLES) {
      await inTx(role, async (c) => {
        for (const state of PLACEMENT_STATES) {
          for (const [column, value] of [
            ['table_name', tableName()],
            ['table_created_at', '2026-12-18T11:00:00Z'],
            ['table_name', null],
          ] as const) {
            const got = await attempt(
              c,
              `update tenant.record_type_placements set ${column} = $3
                where tenant_id = $1::uuid and type_id = $2::uuid`,
              [tenant, placementOf[state], value],
            );
            const unchanged = value === null && ['flagged', 'planned'].includes(state);
            const want = role === 'migrator' || unchanged ? OK : MIGRATOR_ONLY;
            if (got !== want)
              found.push(`${role} ${state} ${column}=${value}: ${got}, want ${want}`);
          }
        }
      });
    }
    expect(found).toEqual([]);
  });

  it('a change of type_id is the migrator’s alone (it would carry a state and a table to another type)', async () => {
    const found: string[] = [];
    for (const role of ROLES) {
      await inTx(role, async (c) => {
        for (const state of PLACEMENT_STATES) {
          const got = await attempt(
            c,
            `update tenant.record_type_placements set type_id = $3::uuid
              where tenant_id = $1::uuid and type_id = $2::uuid`,
            [tenant, placementOf[state], newId()],
          );
          const want = role === 'migrator' ? OK : MIGRATOR_ONLY;
          if (got !== want) found.push(`${role} ${state} type_id: ${got}, want ${want}`);
        }
      });
    }
    expect(found).toEqual([]);
  });

  it('an app role deletes only flagged, cancelled and reverted placements; the migrator any', async () => {
    const found: string[] = [];
    for (const role of ROLES) {
      await inTx(role, async (c) => {
        for (const state of PLACEMENT_STATES) {
          const got = await attempt(
            c,
            `delete from tenant.record_type_placements where tenant_id = $1::uuid and type_id = $2::uuid`,
            [tenant, placementOf[state]],
            () => placementRev(c, placementOf[state]),
          );
          const want =
            role === 'migrator' || PLACEMENT_APP_DELETE.has(state)
              ? `${OK} rev none`
              : DELETE_REFUSED;
          if (got !== want) found.push(`${role} delete ${state}: ${got}, want ${want}`);
        }
      });
    }
    expect(found).toEqual([]);
  });
});

describe('tenant.record_type_columns (design 2.11)', () => {
  it('an app role inserts only a requested row with no index result; the migrator any; the placement’s rev +1', async () => {
    const found: string[] = [];
    for (const role of ROLES) {
      await inTx(role, async (c) => {
        const cases: [ColumnState, IndexState, number][] = [
          ...COLUMN_STATES.map((s): [ColumnState, IndexState, number] => [s, 'none', 0]),
          ...INDEX_STATES.map((s): [ColumnState, IndexState, number] => ['requested', s, 0]),
          ['requested', 'requested', 2],
        ];
        for (const [state, index, attempts] of cases) {
          const got = await attempt(
            c,
            insertColumn,
            [tenant, parentType, newId(), state, index, attempts],
            () => placementRev(c, parentType),
          );
          const appMay =
            state === 'requested' && ['none', 'requested'].includes(index) && !attempts;
          const want = role === 'migrator' || appMay ? bumped() : MIGRATOR_ONLY;
          if (got !== want)
            found.push(`${role} insert ${state}/${index}/${attempts}: ${got}, want ${want}`);
        }
        // A column row without a placement bumps nothing and is not refused.
        const lone = await attempt(c, insertColumn, [
          tenant,
          newId(),
          newId(),
          'requested',
          'none',
          0,
        ]);
        if (lone !== OK) found.push(`${role} insert without a placement: ${lone}`);
      });
    }
    expect(found).toEqual([]);
  });

  it('every change of a column state follows the table for every role; each bumps the placement’s rev', async () => {
    const found: string[] = [];
    for (const role of ROLES) {
      await inTx(role, async (c) => {
        for (const from of COLUMN_STATES) {
          for (const to of COLUMN_STATES) {
            if (from === to) continue;
            const move = `${from}>${to}`;
            const got = await attempt(
              c,
              updateColumn('state'),
              [tenant, parentType, columnOf[from], to],
              () => placementRev(c, parentType),
            );
            const want = COLUMN_ANY.has(move)
              ? bumped()
              : COLUMN_MIGRATOR.has(move)
                ? role === 'migrator'
                  ? bumped()
                  : MIGRATOR_ONLY
                : TRANSITION;
            if (got !== want) found.push(`${role} column ${move}: ${got}, want ${want}`);
          }
        }
      });
    }
    expect(found).toEqual([]);
  });

  it('every change of an index state follows the table; ready, failed and the attempts are the migrator’s', async () => {
    const found: string[] = [];
    for (const role of ROLES) {
      await inTx(role, async (c) => {
        for (const from of INDEX_STATES) {
          for (const to of INDEX_STATES) {
            if (from === to) continue;
            const move = `${from}>${to}`;
            const got = await attempt(
              c,
              updateColumn('index_state'),
              [tenant, parentType, indexOf[from], to],
              () => placementRev(c, parentType),
            );
            const want = INDEX_ANY.has(move)
              ? bumped()
              : ['ready', 'failed'].includes(to)
                ? role === 'migrator'
                  ? bumped()
                  : MIGRATOR_ONLY
                : TRANSITION;
            if (got !== want) found.push(`${role} index ${move}: ${got}, want ${want}`);
          }
          const got = await attempt(
            c,
            updateColumn('index_attempts'),
            [tenant, parentType, indexOf[from], 2],
            () => placementRev(c, parentType),
          );
          const want = role === 'migrator' ? bumped() : MIGRATOR_ONLY;
          if (got !== want) found.push(`${role} index_attempts on ${from}: ${got}, want ${want}`);
        }
      });
    }
    expect(found).toEqual([]);
  });

  it('an update that keeps both states is allowed for every role and bumps the placement’s rev', async () => {
    const found: string[] = [];
    for (const role of ROLES) {
      await inTx(role, async (c) => {
        for (const state of COLUMN_STATES) {
          const got = await attempt(
            c,
            `update tenant.record_type_columns set updated_at = now()
              where tenant_id = $1::uuid and type_id = $2::uuid and field_id = $3::uuid`,
            [tenant, parentType, columnOf[state]],
            () => placementRev(c, parentType),
          );
          if (got !== bumped()) found.push(`${role} keep ${state}: ${got}`);
        }
      });
    }
    expect(found).toEqual([]);
  });

  // Migration 3302 (TS10BS09): the column of the generated table was made from both.
  const FIXED: [string, string][] = [
    ['kind', `'numeric'`],
    ['text_class', 'not text_class'],
  ];
  const setFixed = (assignment: string) =>
    `update tenant.record_type_columns set ${assignment}
      where tenant_id = $1::uuid and type_id = $2::uuid and field_id = $3::uuid`;

  it('kind and text_class are free while requested and fixed afterwards', async () => {
    const found: string[] = [];
    for (const role of APP_ROLES) {
      await inTx(role, async (c) => {
        for (const state of COLUMN_STATES) {
          for (const [column, value] of FIXED) {
            const got = await attempt(
              c,
              setFixed(`${column} = ${value}`),
              [tenant, parentType, columnOf[state]],
              () => placementRev(c, parentType),
            );
            const want = state === 'requested' ? bumped() : MIGRATOR_ONLY;
            if (got !== want) found.push(`${role} ${state} ${column}: ${got}, want ${want}`);
          }
        }
        // Nor together with a change of state an app role may make.
        const along = await attempt(c, setFixed(`state = 'filling', kind = 'jsonb'`), [
          tenant,
          parentType,
          columnOf.added,
        ]);
        if (along !== MIGRATOR_ONLY) found.push(`${role} added>filling with kind: ${along}`);
      });
    }
    expect(found).toEqual([]);
    const err = await inTx('client', async (c) =>
      c.query(setFixed(`kind = 'date'`), [tenant, parentType, columnOf.live]).then(
        () => null,
        (e: unknown) => e as { code?: string; message?: string; detail?: string },
      ),
    );
    expect([err?.code, err?.message, err?.detail]).toEqual([
      'P0001',
      'RECORD_TYPE_MIGRATOR_ONLY',
      'column: kind and text_class are fixed once the column exists',
    ]);
  });

  it('the migrator may still set them', async () => {
    const found: string[] = [];
    await inTx('migrator', async (c) => {
      for (const state of COLUMN_STATES) {
        for (const [column, value] of FIXED) {
          const got = await attempt(
            c,
            setFixed(`${column} = ${value}`),
            [tenant, parentType, columnOf[state]],
            () => placementRev(c, parentType),
          );
          if (got !== bumped()) found.push(`${state} ${column}: ${got}`);
        }
      }
    });
    expect(found).toEqual([]);
  });

  it('a full update of a live column row that changes neither passes', async () => {
    for (const role of ROLES) {
      const got = await inTx(role, (c) =>
        attempt(
          c,
          `update tenant.record_type_columns
              set tenant_id = $1::uuid, type_id = $2::uuid, field_id = $3::uuid, kind = 'text',
                  text_class = false, state = 'live', index_state = 'requested',
                  index_attempts = 0, updated_at = now()
            where tenant_id = $1::uuid and type_id = $2::uuid and field_id = $3::uuid`,
          [tenant, parentType, columnOf.live],
          () => placementRev(c, parentType),
        ),
      );
      expect([role, got]).toEqual([role, bumped()]);
    }
  });

  it('a change of type_id or field_id is the migrator’s alone (it would carry a column to another field)', async () => {
    const found: string[] = [];
    for (const role of ROLES) {
      await inTx(role, async (c) => {
        for (const state of COLUMN_STATES) {
          for (const column of ['type_id', 'field_id'] as const) {
            const got = await attempt(
              c,
              `update tenant.record_type_columns set ${column} = $4::uuid
                where tenant_id = $1::uuid and type_id = $2::uuid and field_id = $3::uuid`,
              [tenant, parentType, columnOf[state], newId()],
              () => placementRev(c, parentType),
            );
            const want = role === 'migrator' ? bumped() : MIGRATOR_ONLY;
            if (got !== want) found.push(`${role} ${state} ${column}: ${got}, want ${want}`);
          }
        }
      });
    }
    expect(found).toEqual([]);
  });

  it('an app role deletes only requested rows; the migrator any; the placement’s rev +1', async () => {
    const found: string[] = [];
    for (const role of ROLES) {
      await inTx(role, async (c) => {
        for (const state of COLUMN_STATES) {
          const got = await attempt(
            c,
            `delete from tenant.record_type_columns
              where tenant_id = $1::uuid and type_id = $2::uuid and field_id = $3::uuid`,
            [tenant, parentType, columnOf[state]],
            () => placementRev(c, parentType),
          );
          const want = role === 'migrator' || state === 'requested' ? bumped() : DELETE_REFUSED;
          if (got !== want) found.push(`${role} delete ${state}: ${got}, want ${want}`);
        }
      });
    }
    expect(found).toEqual([]);
  });

  it('commits a rev of +1 per change: placement update, column insert, column update, column delete', async () => {
    // The migrator's eight column inserts of `beforeAll` bumped their placement eight times.
    expect(parentRev).toBe(1 + COLUMN_STATES.length + INDEX_STATES.length);
    const typeId = newId();
    const fieldId = newId();
    const rev = () => inTx('client', (c) => placementRev(c, typeId));
    await inTx(
      'client',
      (c) => c.query(insertPlacement, [tenant, typeId, 'flagged', null, null]),
      true,
    );
    expect(await rev()).toBe('rev 1');
    await inTx('client', (c) => c.query(updatePlacement, [tenant, typeId, 'planned']), true);
    expect(await rev()).toBe('rev 2');
    await inTx(
      'client',
      (c) => c.query(insertColumn, [tenant, typeId, fieldId, 'requested', 'requested', 0]),
      true,
    );
    expect(await rev()).toBe('rev 3');
    await inTx(
      'migrator',
      (c) => c.query(updateColumn('state'), [tenant, typeId, fieldId, 'added']),
      true,
    );
    expect(await rev()).toBe('rev 4');
    await inTx(
      'client',
      (c) => c.query(updateColumn('state'), [tenant, typeId, fieldId, 'filling']),
      true,
    );
    expect(await rev()).toBe('rev 5');
    await inTx(
      'migrator',
      (c) =>
        c.query(
          `delete from tenant.record_type_columns where tenant_id = $1::uuid and field_id = $2::uuid`,
          [tenant, fieldId],
        ),
      true,
    );
    expect(await rev()).toBe('rev 6');
  });
});

describe('tenant.record_type_move_dirty', () => {
  it('both app roles insert, read and delete noted ids, with or without the whole key', async () => {
    for (const role of APP_ROLES) {
      const typeId = newId();
      const rows = await inTx(role, async (c) => {
        await c.query(
          `insert into tenant.record_type_move_dirty (tenant_id, type_id, id)
           values ($1::uuid, $2::uuid, $3::uuid)`,
          [tenant, typeId, newId()],
        );
        await c.query(
          `insert into tenant.record_type_move_dirty (tenant_id, seq, type_id, id)
           values ($1::uuid, 4000000000000, $2::uuid, $3::uuid)`,
          [tenant, typeId, newId()],
        );
        const found = await c.query<{ n: number }>(
          `select count(*)::int as n from tenant.record_type_move_dirty
            where tenant_id = $1::uuid and type_id = $2::uuid`,
          [tenant, typeId],
        );
        await c.query(
          `delete from tenant.record_type_move_dirty where tenant_id = $1::uuid and type_id = $2::uuid`,
          [tenant, typeId],
        );
        return found;
      });
      expect([role, rows[0]?.n]).toEqual([role, 2]);
    }
  });
});
