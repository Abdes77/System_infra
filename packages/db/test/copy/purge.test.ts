// The purge of the copy a move leaves behind (`copy/purge.ts`, TS6DS07c): it empties one named
// database, and only while the tenant lives in another one. On three databases of this file. Each case
// compares the rows that must stay, the live copy and those of a neighbour in both databases, before
// and after (`keeping`). `open.ts` is wrapped, so a case sees every statement of the purge and can
// act, wait or end the backend right before or after one.
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, beforeAll, beforeEach, describe, expect, it, onTestFinished, vi } from 'vitest';
import type { SqlRunner } from '../../src/contract.ts';
import { type HostingState, readHosting, setHosting } from '../../src/copy/hosting.ts';
import type { TableName } from '../../src/copy/policies.ts';
import { emptyTenant, MoveSafetyError } from '../../src/copy/purge.ts';
import { type CopySide, writeTenant } from '../../src/copy/session.ts';
import { applyGeneratedMigrations } from '../../src/generated/apply.ts';
import { fieldColumn, type TypeTablePlan } from '../../src/generated/plan.ts';
import { newId } from '../../src/id.ts';
import { platformRunner } from '../../src/move-guard.ts';
import { pollUntil } from '../../src/testing.ts';
import { seedPlanned } from '../generated/support.ts';
import { createMultiTenant } from '../multi.ts';
import {
  addRows,
  insertRow,
  newRow,
  rowsByTable,
  rowsOf,
  SKIPPED_TENANT_TABLES,
  scratchMulti,
  seedEveryTable,
  setHosted,
} from './kit.ts';

type On = 'platform' | 'database';
interface Statement {
  on: On;
  text: string;
  params: readonly unknown[];
  pid: number;
}
type Tap = (statement: Statement) => Promise<void> | void;

const tap = vi.hoisted(() => ({
  before: undefined as Tap | undefined,
  after: undefined as Tap | undefined,
  /** The backends the purge opened in this case. */
  pids: [] as number[],
  /** The ids `openCopySide` was asked for in this case. */
  opened: [] as string[],
}));

vi.mock('../../src/copy/open.ts', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../src/copy/open.ts')>();
  const tapped = async (on: On, runner: SqlRunner): Promise<SqlRunner> => {
    const [row] = await runner.query<{ pid: number }>('select pg_backend_pid() as pid');
    const pid = row?.pid as number;
    tap.pids.push(pid);
    return {
      async query(text, params = []) {
        const statement = { on, text, params, pid };
        await tap.before?.(statement);
        const rows = await runner.query(text, params);
        await tap.after?.(statement);
        return rows as never;
      },
    };
  };
  const openPlatformLane: typeof actual.openPlatformLane = async (env) => {
    const lane = await actual.openPlatformLane(env);
    return { ...lane, runner: await tapped('platform', lane.runner) };
  };
  const openCopySide: typeof actual.openCopySide = async (databaseId, env, lanes) => {
    tap.opened.push(databaseId);
    const side = await actual.openCopySide(databaseId, env, lanes);
    return {
      ...side,
      lanes: await Promise.all(side.lanes.map((lane) => tapped('database', lane))),
    };
  };
  return { ...actual, openPlatformLane, openCopySide };
});

const multi = scratchMulti('purge');
type Db = 'main' | 'b';
type Hosted = HostingState | null;
type Expect = 'moved' | 'incoming';
const ROLES: TableName = 'tenant.user_roles';
const STATES: Hosted[] = ['active', 'read_only', 'incoming', 'moved', 'restored', null];

/** Connections of the test itself, beside those of the purge. */
let sides: Record<Db, CopySide>;
let platform: SqlRunner;
let order: string[];
/** A tenant with rows in both databases that no case names. */
let neighbour: string;

const laneOf = (db: Db): SqlRunner => sides[db].lanes[0] as SqlRunner;

beforeAll(async () => {
  const side = (databaseId: Db): CopySide => ({
    databaseId,
    lanes: [platformRunner(multi[databaseId].connect())],
  });
  sides = { main: side('main'), b: side('b') };
  platform = platformRunner(multi.platform.connect());
  const tables = await laneOf('main').query<{ name: string }>(
    'select t as name from tenant_fn.purge_order() t',
  );
  order = tables.map(({ name }) => name);
  neighbour = (await createMultiTenant(multi.env, 'main')).tenantId;
  await seedEveryTable(laneOf('main'), neighbour);
  await seedEveryTable(laneOf('b'), neighbour);
}, 60_000);

beforeEach(() => {
  tap.pids = [];
  tap.opened = [];
});
afterEach(async () => {
  tap.before = undefined;
  tap.after = undefined;
  // However a purge ended, it left no connection.
  await pollUntil(async () => {
    const left = await platform.query(
      `select 1 from pg_stat_activity
        where pid in (select value::int from json_array_elements_text($1::text::json))`,
      [JSON.stringify(tap.pids)],
    );
    return left.length === 0;
  }, 4_000);
});

const setRoute = (tenantId: string, to: Db, on: SqlRunner = platform): Promise<unknown> =>
  on.query('update platform.tenants set database_id = $2 where id = $1::uuid', [tenantId, to]);

/** Five rows in one table, for the cases that count batches. */
const fiveRows = (db: Db, tenantId: string): Promise<void> =>
  addRows(
    sides[db],
    ROLES,
    Array.from({ length: 5 }, () => newRow(ROLES, tenantId)),
  );

interface Place {
  route: Db;
  main: Hosted;
  b: Hosted;
}
/** What a move from `main` to `b` leaves: the live copy in `b`, the old one in `main`. */
const SWITCHED: Place = { route: 'b', main: 'moved', b: 'active' };
/** A move that is given up before its switch: the live copy in `main`, a part of it in `b`. */
const COPYING: Place = { route: 'main', main: 'active', b: 'incoming' };

async function place(tenantId: string, { route, main, b }: Place): Promise<void> {
  await setRoute(tenantId, route);
  await setHosted(multi.env, tenantId, main, b);
}

/** A tenant with rows of its own in both databases, placed as said. */
async function plant(at: Place, seed = fiveRows): Promise<string> {
  const { tenantId } = await createMultiTenant(multi.env, 'main');
  await seed('main', tenantId);
  await seed('b', tenantId);
  await place(tenantId, at);
  return tenantId;
}

/** Expects `fn` to change no row of the neighbour, nor of the tenant in the databases `live`. */
async function keeping(tenantId: string, live: readonly Db[], fn: () => Promise<void>) {
  const kept: [Db, string][] = [
    ['main', neighbour],
    ['b', neighbour],
    ...live.map((db): [Db, string] => [db, tenantId]),
  ];
  const read = () => Promise.all(kept.map(([db, id]) => rowsIn(db, id)));
  const before = await read();
  for (const copy of before) {
    expect(Object.values(copy).flat().length).toBeGreaterThan(0);
  }
  await fn();
  expect(await read()).toEqual(before);
}
// One lane per side: one reading of it at a time.
const reading: Record<Db, Promise<unknown>> = { main: Promise.resolve(), b: Promise.resolve() };
const rowsIn = (db: Db, tenantId: string): ReturnType<typeof rowsByTable> => {
  const next = reading[db].then(() => rowsByTable(sides[db], tenantId));
  reading[db] = next.catch(() => {});
  return next;
};

type Options = Partial<Parameters<typeof emptyTenant>[0]>;
const purge = (tenantId: string, databaseId: string, of: Expect, options: Options = {}) =>
  emptyTenant({ databaseId, tenantId, expect: of, env: multi.env, ...options });

/** Expects the purge to refuse with this code, and answers the error. */
async function refused(running: Promise<unknown>, code: string): Promise<MoveSafetyError> {
  const error = await running.then(
    () => new Error('it did not refuse'),
    (reason: unknown) => reason,
  );
  expect(error).toBeInstanceOf(MoveSafetyError);
  expect(error).toMatchObject({ code });
  return error as MoveSafetyError;
}

/** How many rows the tenant has in each table that has one. */
async function countsOf(db: Db, tenantId: string): Promise<Record<string, number>> {
  const rows = await rowsByTable(
    sides[db],
    tenantId,
    order.map((name): TableName => `tenant.${name}`),
  );
  return Object.fromEntries(
    Object.entries(rows).flatMap(([name, of]) =>
      of.length > 0 ? [[name.slice('tenant.'.length), of.length]] : [],
    ),
  );
}

/** The statement that names the tables with rows. */
const isLook = ({ text }: Statement): boolean => text.includes(' union all (select ');
const isBatch = ({ text }: Statement): boolean => text.includes('purge_tenant_batch');
/** Calls `then` once the purge has committed its `n`-th batch of `ROLES` on both sides. */
function afterBatch(n: number, then: () => Promise<void> | void): void {
  let batches = 0;
  tap.after = async (statement) => {
    if (isBatch(statement) && statement.params[1] === 'user_roles') batches += 1;
    if (batches === n && statement.on === 'platform' && statement.text === 'commit') {
      batches += 1;
      tap.after = undefined;
      await then();
    }
  };
}

describe('emptyTenant', () => {
  it('empties every table of the tenant in the named database and answers the rows of each', async () => {
    const tenantId = await plant(SWITCHED, async (db, id) => {
      await seedEveryTable(laneOf(db), id);
      // The tables a move does not copy, too.
      for (const name of SKIPPED_TENANT_TABLES) {
        await writeTenant(laneOf(db), id, (tx) => insertRow(tx, name, newRow(name, id)));
      }
      await fiveRows(db, id);
    });
    // As the superuser: the migrator may add to the queue and not read it.
    const beside = (): unknown[][] =>
      JSON.parse(
        multi.main.psql(
          `select json_build_array(${['jobs.due', 'jobs.failures', 'hosting.tenants']
            .map(
              (name) =>
                `(select coalesce(json_agg(t), '[]') from ${name} t where tenant_id = '${tenantId}')`,
            )
            .join(', ')})`,
        ),
      );
    await writeTenant(laneOf('main'), tenantId, async (tx) => {
      await tx.query(
        `insert into jobs.due (tenant_id, topic, outbox_id) values ($1::uuid, 'test.done', $2::uuid)`,
        [tenantId, newId()],
      );
      await tx.query(
        `insert into jobs.failures (id, queue, job, tenant_id, attempts, code, message)
         values ($2::uuid, 'events', 'test', $1::uuid, 3, 'test', 'a failure')`,
        [tenantId, newId()],
      );
    });
    const kept = beside();
    expect(kept.map((rows) => rows.length)).toEqual([1, 1, 1]);
    const before = await countsOf('main', tenantId);
    // Every table has a row, so none is passed over unseen.
    expect(Object.keys(before).sort()).toEqual([...order].sort());
    const names: string[] = [];
    await keeping(tenantId, ['b'], async () => {
      const gone = await purge(tenantId, 'main', 'moved', {
        limit: 3,
        beforeTable: (name) => void names.push(name),
      });
      expect(gone).toEqual(before);
    });
    expect(await countsOf('main', tenantId)).toEqual({});
    // One pass that empties, one that finds nothing.
    expect(names).toEqual([...order, ...order]);
    expect(tap.opened).toEqual(['main']);
    expect(beside()).toEqual(kept);
    // Again it finds nothing, and is no error.
    const again = await purge(tenantId, 'main', 'moved');
    expect(Object.keys(again).sort()).toEqual([...order].sort());
    expect(Object.values(again).every((rows) => rows === 0)).toBe(true);
  });

  it('empties the target of a move that is given up', async () => {
    const tenantId = await plant(COPYING);
    await keeping(tenantId, ['main'], async () => {
      expect(await purge(tenantId, 'b', 'incoming')).toMatchObject({ user_roles: 5 });
    });
    expect(await countsOf('b', tenantId)).toEqual({});
    expect(await readHosting(laneOf('b'), tenantId)).toMatchObject({ state: 'incoming' });
  });

  it('empties a generated table and leaves the table and its ledger', async () => {
    const plan: TypeTablePlan = {
      v: 1,
      typeId: newId(),
      columns: [{ fieldId: newId(), kind: 'numeric', text: false, indexed: false }],
    };
    const { tenantId } = await createMultiTenant(multi.env, 'main');
    const name = await seedPlanned(tenantId, plan, 'tenant', multi.env);
    const table: TableName = `tenant.${name}`;
    // The other cases know the tables of `order`.
    onTestFinished(() => void multi.main.psql(`drop table if exists tenant."${name}"`));
    const made = await applyGeneratedMigrations({
      env: multi.env,
      tenantIds: [tenantId],
      log: () => {},
      retryPauseMs: 50,
    });
    expect(made.failed).toEqual([]);
    await addRows(
      sides.main,
      table,
      [1, 2, 3].map((value) => ({
        ...newRow('tenant.records_v2', tenantId),
        type_id: plan.typeId,
        ...Object.fromEntries(plan.columns.map((c) => [fieldColumn(c.fieldId), value])),
      })),
    );
    await fiveRows('b', tenantId);
    await place(tenantId, SWITCHED);
    const ledger = () =>
      laneOf('main').query(
        'select * from meta.generated_migrations where tenant_id = $1::uuid order by name',
        [tenantId],
      );
    const steps = await ledger();
    expect(steps.length).toBeGreaterThan(0);
    await keeping(tenantId, ['b'], async () => {
      const gone = await purge(tenantId, 'main', 'moved', { limit: 2 });
      expect(gone[name]).toBe(3);
      expect(gone.record_type_placements).toBe(1);
    });
    expect(await rowsOf(sides.main, tenantId, table)).toEqual([]);
    expect(await countsOf('main', tenantId)).toEqual({});
    expect(await ledger()).toEqual(steps);
  });

  it('goes over the tables again until one whole pass found nothing', async () => {
    const tenantId = await plant(SWITCHED);
    const late = newRow(ROLES, tenantId);
    let passes = 0;
    await keeping(tenantId, ['b'], async () => {
      const gone = await purge(tenantId, 'main', 'moved', {
        async beforeTable(name) {
          if (name === order[0]) passes += 1;
          // Behind the back of the purge, in a table it has done in this pass.
          if (passes === 1 && name === order.at(-1)) await addRows(sides.main, ROLES, [late]);
        },
      });
      expect(gone.user_roles).toBe(6);
    });
    expect(order.at(-1)).not.toBe('user_roles');
    expect(passes).toBe(3);
    expect(await countsOf('main', tenantId)).toEqual({});
  });

  it('asks once in each pass which tables have rows, and goes to no other with a batch', async () => {
    const tenantId = await plant(SWITCHED);
    const sent: Statement[] = [];
    tap.before = (statement) => void sent.push(statement);
    await keeping(tenantId, ['b'], async () => {
      const gone = await purge(tenantId, 'main', 'moved');
      expect(gone).toEqual({
        ...Object.fromEntries(order.map((name) => [name, 0])),
        user_roles: 5,
      });
    });
    expect(sent.filter(isBatch).map(({ params }) => params[1])).toEqual(['user_roles']);
    const looks = sent.flatMap((statement, at) => (isLook(statement) ? [at] : []));
    expect(looks).toHaveLength(2);
    // Under the locks and the conditions of a batch, and shown to have been so until its end.
    for (const at of looks) {
      const before = sent.slice(at - 10, at).map(({ text }) => text);
      expect(before[2]).toMatch(/platform\.tenants .* for share$/s);
      expect(before[7]).toMatch(/^select pg_advisory_xact_lock\(/);
      expect(before[8]).toMatch(/hosting\.settings.*hosting\.tenants/s);
      const after = sent.slice(at + 1, at + 5).map(({ on, text }) => [on, text.slice(0, 22)]);
      expect(after).toEqual([
        ['platform', 'select current_setting'],
        ['database', 'select current_setting'],
        ['database', 'commit'],
        ['platform', 'commit'],
      ]);
    }
    // Nothing of the database is asked after the last look but its proof.
    expect(sent.slice((looks[1] as number) + 5)).toEqual([]);
  });

  it('refuses a tenant that lives there, or in another state, when it has no row either', async () => {
    const { tenantId } = await createMultiTenant(multi.env, 'main');
    await refused(purge(tenantId, 'main', 'moved'), 'lives_here');
    await place(tenantId, { ...SWITCHED, main: 'active' });
    await refused(purge(tenantId, 'main', 'moved'), 'state_differs');
  });

  it.each(['platform', 'database'] as const)(
    'a connection to the %s lost in the last look is no empty database',
    async (on) => {
      const tenantId = await plant(SWITCHED);
      let looks = 0;
      tap.after = async (statement) => {
        if (!isLook(statement)) return;
        looks += 1;
        if (looks < 2) return;
        const [platformPid, databasePid] = tap.pids;
        const [db, pid] =
          on === 'platform' ? [multi.platform, platformPid] : [multi.main, databasePid];
        expect(db.psql(`select pg_terminate_backend(${pid}, 5000)`)).toBe('t');
      };
      await expect(purge(tenantId, 'main', 'moved')).rejects.toMatchObject({
        code: expect.stringMatching(/^(CONNECTION_CLOSED|CONNECTION_ENDED|57P01|ECONNRESET)$/),
      });
      expect(looks).toBe(2);
      tap.after = undefined;
      expect(await purge(tenantId, 'main', 'moved')).toMatchObject({ user_roles: 0 });
    },
  );

  it.each([
    ['no expect', { expect: undefined }],
    ['a state that is live', { expect: 'active' }],
    ['no row expected', { expect: null }],
    ['a limit of 0', { limit: 0 }],
    ['a limit above 10,000', { limit: 10_001 }],
    ['a limit that is no whole number', { limit: 1.5 }],
    // For the database 0 means no limit: the batch would wait without end, the route locked.
    ['a wait for a lock of 0 ms', { lockMs: 0 }],
    ['a wait for a lock below 0', { lockMs: -1 }],
    ['a wait for a lock that is no number', { lockMs: Number.NaN }],
  ])('refuses %s before it opens anything', async (_what, options) => {
    const tenantId = newId();
    const running = purge(tenantId, 'main', 'moved', options as Options);
    await expect(running).rejects.toBeInstanceOf(TypeError);
    expect(tap.pids).toEqual([]);
  });
});

describe('while the tenant lives in the named database', () => {
  let tenantId: string;
  beforeAll(async () => {
    tenantId = await plant({ route: 'main', main: 'active', b: null });
  });

  // With `moved` the registry and the database disagree.
  it.each(STATES.flatMap((state) => (['moved', 'incoming'] as const).map((of) => ({ state, of }))))(
    'nothing is deleted: state $state, expect $of',
    async ({ state, of }) => {
      await place(tenantId, { route: 'main', main: state, b: null });
      await keeping(tenantId, ['main', 'b'], async () => {
        const error = await refused(purge(tenantId, 'main', of), 'lives_here');
        expect(error).toMatchObject({ databaseId: 'main', tenantId, livesIn: 'main' });
      });
    },
  );

  it('nothing is deleted there under a second id of the database either', async () => {
    const env = {
      ...multi.env,
      MIGRATOR_TENANT_DATABASE_URL_C: multi.env.MIGRATOR_TENANT_DATABASE_URL,
    };
    for (const [state, of] of [
      ['active', 'moved'],
      ['moved', 'moved'],
      ['incoming', 'incoming'],
    ] as const) {
      await place(tenantId, { route: 'main', main: state, b: null });
      await keeping(tenantId, ['main', 'b'], async () => {
        const error = await refused(purge(tenantId, 'c', of, { env }), 'own_id_differs');
        expect(error).toMatchObject({ databaseId: 'c', ownId: 'main', livesIn: 'main' });
      });
    }
  });
});

describe('while the tenant lives in another database', () => {
  let tenantId: string;
  beforeAll(async () => {
    tenantId = await plant(SWITCHED);
  });

  it.each(
    STATES.flatMap((state) =>
      (['moved', 'incoming'] as const).flatMap((of) => (state === of ? [] : [{ state, of }])),
    ),
  )('nothing is deleted: state $state, expect $of', async ({ state, of }) => {
    await place(tenantId, { ...SWITCHED, main: state });
    await keeping(tenantId, ['main', 'b'], async () => {
      const error = await refused(purge(tenantId, 'main', of), 'state_differs');
      expect(error).toMatchObject({ databaseId: 'main', tenantId, livesIn: 'b', state });
      expect(error.message).toContain(tenantId);
      expect(error.message).toContain(String(state ?? 'none'));
    });
  });

  it('nothing is deleted in a database that does not know its own id', async () => {
    await place(tenantId, SWITCHED);
    multi.main.psql(`delete from hosting.settings where key = 'database_id'`);
    try {
      await keeping(tenantId, ['main', 'b'], async () => {
        const error = await refused(purge(tenantId, 'main', 'moved'), 'own_id_differs');
        expect(error.ownId).toBeNull();
      });
    } finally {
      multi.main.psql(`insert into hosting.settings (key, value) values ('database_id', 'main')`);
    }
  });

  it('nothing is deleted of a tenant the registry does not have', async () => {
    const unknown = newId();
    await fiveRows('main', unknown);
    await setHosted(multi.env, unknown, 'moved');
    await keeping(unknown, ['main'], async () => {
      const error = await refused(purge(unknown, 'main', 'moved'), 'tenant_unknown');
      expect(error).toMatchObject({ databaseId: 'main', tenantId: unknown, livesIn: null });
    });
  });
});

describe('a move that was turned round', () => {
  it('rolled back between the switch and the cleaning: nothing live is deleted', async () => {
    const tenantId = await plant(SWITCHED);
    await place(tenantId, { route: 'main', main: 'active', b: null });
    await keeping(tenantId, ['main', 'b'], async () => {
      await refused(purge(tenantId, 'main', 'moved'), 'lives_here');
      // The other copy is no longer the live one; nobody said that it may go.
      await refused(purge(tenantId, 'b', 'moved'), 'state_differs');
    });
  });

  it('put back on one side only: nothing is deleted', async () => {
    const tenantId = await plant(SWITCHED);
    await keeping(tenantId, ['main', 'b'], async () => {
      await place(tenantId, { ...SWITCHED, main: 'active' });
      await refused(purge(tenantId, 'main', 'moved'), 'state_differs');
      await place(tenantId, { ...SWITCHED, route: 'main' });
      await refused(purge(tenantId, 'main', 'moved'), 'lives_here');
    });
  });

  it('A to B to A: the purge of A for the first move is refused, that of B empties B only', async () => {
    const tenantId = await plant(SWITCHED);
    await place(tenantId, { route: 'main', main: 'active', b: 'moved' });
    await keeping(tenantId, ['main', 'b'], async () => {
      await refused(purge(tenantId, 'main', 'moved'), 'lives_here');
    });
    await keeping(tenantId, ['main'], async () => {
      expect(await purge(tenantId, 'b', 'moved')).toMatchObject({ user_roles: 5 });
    });
    expect(await countsOf('b', tenantId)).toEqual({});
  });
});

describe('a change beside the purge', () => {
  const pidOf = async (lane: SqlRunner): Promise<number> =>
    (await lane.query<{ pid: number }>('select pg_backend_pid() as pid'))[0]?.pid as number;
  /** Resolves once the backend `pid` waits for a lock of the backend `holder`. */
  const waitsFor = async (pid: number, holder: number): Promise<void> => {
    await pollUntil(async () => {
      const [row] = await platform.query<{ by: number[] }>('select pg_blocking_pids($1) as by', [
        pid,
      ]);
      return row?.by.includes(holder) === true;
    }, 3_000);
  };

  it.each<[string, On, string, (tx: SqlRunner, tenantId: string) => Promise<unknown>]>([
    ['the route', 'platform', 'lives_here', (tx, id) => setRoute(id, 'main', tx)],
    [
      'the state',
      'database',
      'state_differs',
      async (tx, id) => {
        await tx.query(
          `select pg_advisory_xact_lock(hashtextextended('erp:hosting:' || $1::text, 0))`,
          [id],
        );
        await tx.query(`select hosting.set_state($1::uuid, 'active', null)`, [id]);
      },
    ],
  ])('%s is about to change: the purge waits, and sees it', async (_what, on, code, change) => {
    const tenantId = await plant(SWITCHED);
    const changer = platformRunner(multi[on === 'platform' ? 'platform' : 'main'].connect());
    const holder = await pidOf(changer);
    await changer.query('begin');
    await change(changer, tenantId);
    await keeping(tenantId, ['main', 'b'], async () => {
      const running = purge(tenantId, 'main', 'moved');
      running.catch(() => {});
      await pollUntil(async () => tap.pids.length === 2, 3_000);
      await waitsFor(tap.pids[on === 'platform' ? 0 : 1] as number, holder);
      await changer.query('commit');
      await refused(running, code);
    });
  });

  it.each<[string, string, (tenantId: string) => Promise<unknown>]>([
    ['the state', 'state_differs', (id) => setHosted(multi.env, id, 'active')],
    ['the route', 'lives_here', (id) => setRoute(id, 'main')],
  ])('%s between two batches: only the batches before it are gone', async (_what, code, change) => {
    const tenantId = await plant(SWITCHED);
    await keeping(tenantId, ['b'], async () => {
      const before = await rowsOf(sides.main, tenantId, ROLES);
      let left: string[] = [];
      afterBatch(2, async () => {
        await change(tenantId);
        left = await rowsOf(sides.main, tenantId, ROLES);
      });
      await refused(purge(tenantId, 'main', 'moved', { limit: 2 }), code);
      expect(left).toHaveLength(1);
      expect(before).toEqual(expect.arrayContaining(left));
      expect(await rowsOf(sides.main, tenantId, ROLES)).toEqual(left);
    });
  });

  it('during a batch: the state and the route wait until it has committed', async () => {
    const tenantId = await plant(SWITCHED);
    const other = platformRunner(multi.main.connect());
    const mover = platformRunner(multi.platform.connect());
    const [otherPid, moverPid] = [await pidOf(other), await pidOf(mover)];
    const settled: string[] = [];
    const seen: Record<string, string[]> = {};
    let changes: Promise<unknown>[] = [];
    let left: string[] | undefined;
    tap.before = async (statement) => {
      const { on, text } = statement;
      if (changes.length === 0 && isBatch(statement) && statement.params[1] === 'user_roles') {
        // Both conditions were read and nothing is deleted yet.
        changes = [
          setHosting(other, tenantId, 'active', null, { lockMs: 4_000 }).then(() =>
            settled.push('state'),
          ),
          setRoute(tenantId, 'main', mover).then(() => settled.push('route')),
        ];
        const [platformPid, databasePid] = tap.pids as [number, number];
        await waitsFor(otherPid, databasePid);
        await waitsFor(moverPid, platformPid);
      } else if (changes.length > 0 && left === undefined && text === 'commit') {
        seen[on] = [...settled];
      }
    };
    tap.after = async ({ on, text }) => {
      if (changes.length === 0 || left !== undefined || on !== 'platform' || text !== 'commit')
        return;
      await Promise.all(changes);
      left = await rowsOf(sides.main, tenantId, ROLES);
    };
    await keeping(tenantId, ['b'], async () => {
      await refused(purge(tenantId, 'main', 'moved', { limit: 2 }), 'lives_here');
    });
    expect(seen.database).toEqual([]);
    expect(seen.platform).not.toContain('route');
    expect(settled.sort()).toEqual(['route', 'state']);
    expect(left).toHaveLength(3);
    expect(await rowsOf(sides.main, tenantId, ROLES)).toEqual(left);
  });

  it('a write of the tenant that is still open is waited for, again and again', async () => {
    const tenantId = await plant(SWITCHED);
    const holder = platformRunner(multi.main.connect());
    await holder.query('begin');
    await holder.query(
      `select pg_advisory_xact_lock_shared(hashtextextended('erp:hosting:' || $1::text, 0))`,
      [tenantId],
    );
    let tries = 0;
    let held = true;
    let early = 0;
    tap.before = async (statement) => {
      if (held && isBatch(statement)) early += 1;
      if (!held || statement.on !== 'platform' || statement.text !== 'begin') return;
      tries += 1;
      if (tries < 3) return;
      await holder.query('rollback');
      held = false;
    };
    await keeping(tenantId, ['b'], async () => {
      const gone = await purge(tenantId, 'main', 'moved', { lockMs: 100 });
      expect(gone.user_roles).toBe(5);
    });
    expect({ tries, early }).toEqual({ tries: 3, early: 0 });
  });

  it('two purges at once: each row goes once, and no other row', async () => {
    const tenantId = await plant(SWITCHED);
    const before = await countsOf('main', tenantId);
    expect(before.user_roles).toBe(5);
    const holder = platformRunner(multi.main.connect());
    const held = await pidOf(holder);
    await holder.query('begin');
    await holder.query(
      `select pg_advisory_xact_lock_shared(hashtextextended('erp:hosting:' || $1::text, 0))`,
      [tenantId],
    );
    await keeping(tenantId, ['b'], async () => {
      const both = [1, 2].map(() => purge(tenantId, 'main', 'moved', { limit: 1 }));
      for (const running of both) running.catch(() => {});
      // Both are in their first batch and wait for the tenant's lock: from here on they take turns.
      await pollUntil(async () => {
        const [row] = await platform.query<{ waiting: number }>(
          `select count(*)::int as waiting
             from json_array_elements_text($2::text::json) as backend(pid)
            where $1::int = any (pg_blocking_pids(backend.pid::int))`,
          [held, JSON.stringify(tap.pids)],
        );
        return row?.waiting === 2;
      }, 3_000);
      await holder.query('rollback');
      const [one = {}, two = {}] = await Promise.all(both);
      for (const [name, rows] of Object.entries(before)) {
        expect((one[name] ?? 0) + (two[name] ?? 0), name).toBe(rows);
      }
    });
    expect(await countsOf('main', tenantId)).toEqual({});
  });

  it('a lock it does not get holds neither the route nor the signal', async () => {
    const tenantId = await plant(SWITCHED);
    const holder = platformRunner(multi.main.connect());
    await holder.query('begin');
    await holder.query(
      `select pg_advisory_xact_lock_shared(hashtextextended('erp:hosting:' || $1::text, 0))`,
      [tenantId],
    );
    const stop = new AbortController();
    await keeping(tenantId, ['main', 'b'], async () => {
      const options = { lockMs: 100, signal: stop.signal };
      const first = purge(tenantId, 'main', 'moved', options);
      first.catch(() => {});
      await pollUntil(async () => tap.pids.length === 2, 3_000);
      stop.abort(new Error('stopped'));
      await expect(first).rejects.toThrow('stopped');

      const second = purge(tenantId, 'main', 'moved', { lockMs: 100 });
      second.catch(() => {});
      await pollUntil(async () => tap.pids.length === 4, 3_000);
      await setRoute(tenantId, 'main');
      await refused(second, 'lives_here');
    });
    await holder.query('rollback');
  });
});

describe('stopped and started again', () => {
  it('by the signal between two batches', async () => {
    const tenantId = await plant(SWITCHED);
    const stop = new AbortController();
    await keeping(tenantId, ['b'], async () => {
      afterBatch(1, () => stop.abort(new Error('stopped')));
      const options = { limit: 2, signal: stop.signal };
      await expect(purge(tenantId, 'main', 'moved', options)).rejects.toThrow('stopped');
      expect(await rowsOf(sides.main, tenantId, ROLES)).toHaveLength(3);
      expect(await purge(tenantId, 'main', 'moved')).toMatchObject({ user_roles: 3 });
    });
    expect(await countsOf('main', tenantId)).toEqual({});
  });

  it('by beforeTable, awaited before each table', async () => {
    const tenantId = await plant(SWITCHED, async (db, id) => {
      await fiveRows(db, id);
      await addRows(sides[db], 'tenant.files', [newRow('tenant.files', id)]);
    });
    expect(order.indexOf('files')).toBeLessThan(order.indexOf('user_roles'));
    await keeping(tenantId, ['b'], async () => {
      const beforeTable = async (name: string) => {
        await new Promise((resolve) => setImmediate(resolve));
        if (name === 'user_roles') throw new Error('an archive runs');
      };
      const stopped = purge(tenantId, 'main', 'moved', { beforeTable });
      await expect(stopped).rejects.toThrow('an archive runs');
      expect(await countsOf('main', tenantId)).toEqual({ user_roles: 5 });
      expect(await purge(tenantId, 'main', 'moved')).toMatchObject({ files: 0, user_roles: 5 });
    });
  });
});

describe('a lost connection', () => {
  /** Every statement of one batch, in order. */
  const STATEMENTS: [On, string, RegExp][] = [
    ['platform', 'begin', /^begin$/],
    ['platform', 'settings', /^select set_config\('app\.tenant_id'/],
    ['platform', 'route', /^select .* from platform\.tenants .* for share$/s],
    ['database', 'begin', /^begin$/],
    ['database', 'settings', /^select set_config\('app\.tenant_id'/],
    ['database', 'replica mode', /^set local session_replication_role/],
    ['database', 'limit of the lock', /^select set_config\('lock_timeout'/],
    ['database', 'lock', /^select pg_advisory_xact_lock\(/],
    ['database', 'state', /hosting\.settings.*hosting\.tenants/s],
    ['database', 'batch', /purge_tenant_batch/],
    ['platform', 'proof', /^select current_setting\('app\.tenant_id'/],
    ['database', 'proof', /^select current_setting\('app\.tenant_id'/],
    ['database', 'commit', /^commit$/],
    ['platform', 'commit', /^commit$/],
  ];
  /** Ends the backend of a statement, before it is sent or before its answer is heard. */
  const cut = async ({ on, pid }: Statement): Promise<void> => {
    const db = on === 'platform' ? multi.platform : multi.main;
    expect(db.psql(`select pg_terminate_backend(${pid}, 5000)`)).toBe('t');
  };

  /** Calls `at` at each statement of the first batch of `ROLES`, with its number. */
  const inBatch = (at: (n: number, statement: Statement) => Promise<void> | void) => {
    let reached = false;
    let n = -1;
    return {
      beforeTable: (name: string): void => {
        reached ||= name === 'user_roles';
      },
      step: async (statement: Statement): Promise<void> => {
        if (!reached || n >= STATEMENTS.length) return;
        n += 1;
        if (n < STATEMENTS.length) await at(n, statement);
      },
    };
  };

  it('the statements of a batch are those the next cases go through', async () => {
    const tenantId = await plant(SWITCHED);
    const sent: Statement[] = [];
    const { beforeTable, step } = inBatch((_n, statement) => void sent.push(statement));
    tap.before = step;
    await keeping(tenantId, ['b'], async () => {
      await purge(tenantId, 'main', 'moved', { limit: 2, beforeTable });
    });
    expect(sent.map(({ on }) => on)).toEqual(STATEMENTS.map(([on]) => on));
    sent.forEach(({ text }, n) => {
      expect(text).toMatch(STATEMENTS[n]?.[2] as RegExp);
    });
  });

  /** The connection is lost while it is idle, and the driver knows before the statement is sent. */
  const SEEN = 'before, and the driver has seen it,';
  type When = 'before' | 'after' | typeof SEEN;
  const points = STATEMENTS.flatMap(([on, name], n) => {
    const left = on === 'platform' && name === 'commit' ? 3 : 5;
    const at = (when: When, rows: number) => ({ n, on, name, when, left: rows });
    return [
      at('before', left),
      // No other backend may take the place of the lost one: there the delete would run without the
      // lock and the conditions, and commit by itself.
      at(SEEN, left),
      ...(name === 'commit' ? [at('after', 3)] : []),
    ];
  });
  it.each(points)(
    'of the $on, $when "$name" (statement $n): $left of 5 rows are left',
    async ({ n, when, left }) => {
      const tenantId = await plant(SWITCHED);
      let cuts = 0;
      const { beforeTable, step } = inBatch(async (now, statement) => {
        if (now !== n) return;
        cuts += 1;
        await cut(statement);
        if (when === 'after') throw Object.assign(new Error('lost'), { code: 'CONNECTION_CLOSED' });
        if (when === SEEN) await new Promise((resolve) => setTimeout(resolve, 150));
      });
      const side = when === 'after' ? 'after' : 'before';
      tap[side] = step;
      await keeping(tenantId, ['b'], async () => {
        const lost = purge(tenantId, 'main', 'moved', { limit: 2, beforeTable });
        await expect(lost).rejects.toMatchObject({
          // A loss the driver has seen is its own refusal: the statement was not sent anywhere.
          code:
            when === SEEN
              ? 'CONNECTION_CLOSED'
              : expect.stringMatching(/^(CONNECTION_CLOSED|CONNECTION_ENDED|57P01|ECONNRESET)$/),
        });
        expect(cuts).toBe(1);
        // No other connection was opened in the place of the lost one.
        expect(tap.pids).toHaveLength(2);
        expect(await rowsOf(sides.main, tenantId, ROLES)).toHaveLength(left);
        tap[side] = undefined;
        expect(await purge(tenantId, 'main', 'moved')).toMatchObject({ user_roles: left });
      });
      expect(await countsOf('main', tenantId)).toEqual({});
    },
  );
});

describe('the source of the engine', () => {
  const COPY = fileURLToPath(new URL('../../src/copy/', import.meta.url));
  const TOOL = fileURLToPath(new URL('../../../../tools/db/move.mjs', import.meta.url));
  const files = [
    ...readdirSync(COPY).map((name) => join(COPY, name)),
    ...(existsSync(TOOL) ? [TOOL] : []),
  ];

  it('never names a deletion that looks the database up, nor the one in one call', () => {
    expect(files.length).toBeGreaterThan(15);
    for (const file of files) {
      const text = readFileSync(file, 'utf8');
      expect(text, file).not.toMatch(/\b(purgeTenantBatch|purgeOrder|purgeTenantData)\b/);
      expect(text, file).not.toMatch(/\bpurge_tenant\b/);
      if (!file.endsWith('/purge.ts')) expect(text, file).not.toMatch(/purge_tenant_batch/);
    }
  });
});
