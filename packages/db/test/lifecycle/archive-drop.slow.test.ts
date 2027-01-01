// T11FS02: the drop of an archived month, `dropArchivedPartOn` on an owner connection, on one
// scratch database (docs/design/part-11.md 2.16 as the "T11F plan" line of docs/DECISIONS.md
// changes it: an owner run, no `tenant_fn.dated_part_drop`). The owner run with `from` 16 months
// back makes the old month parts of `tenant.audit_log_v2`; rows of tenants with ids of those
// months are planted as the migrator with each tenant set. Exact counts drop the part and leave
// the parent and every other part as they were; a wrong count, an orphan tenant and a missing
// tenant refuse with `unexpected_rows` and leave the part attached, forced and with every row; a
// refused lock on the part or on the parent leaves it the same way (`lock_timeout`), and a lock
// freed before the third try lets the drop through; a part of 12 months ago is `too_recent`; the
// default part and an outbox day are `not_archive_part`; an `erp_admin` connection is
// `owner_required`; a malformed `expected` is `invalid_expected`. The order of the locks
// (T11FS14a): a read through the parent that arrives during the count finishes and does not stop
// the drop; while the drop waits for the parent it holds the part in `share` mode only, forced
// again, and a write to the part waits; a parent freed before the third try is dropped from with
// one count; a deletion that holds the parent and waits for the part goes first and is not ended
// by a deadlock; a row that such a writer adds is counted, so the drop refuses. Every case runs on
// the one scratch database of `../dated/scratch.ts`, in order.
import type postgres from 'postgres';
import { beforeAll, describe, expect, it } from 'vitest';
import {
  DatedPartsError,
  dropArchivedPartOn,
  maintainDatedPartsOn,
} from '../../src/dated-parts.ts';
import { newId } from '../../src/id.ts';
import { dayName, expectAllForced, idAt } from '../dated/parts-support.ts';
import { SCRATCH_TIMEOUT_MS, type ScratchDb, scratchDatabases } from '../dated/scratch.ts';

const dbs = scratchDatabases('erp_t11f_drop_');
const TENANT_A = newId();
const TENANT_B = newId();
const TENANT_C = newId();
const TENANT_D = newId();
const LOCK_CASE_MS = 30_000;

let db: ScratchDb;
let mig: postgres.Sql;
let now: Date;

const monthStart = (k: number) =>
  new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + k, 1));
const monthName = (k: number) => {
  const t = monthStart(k);
  return `tenant_time.audit_log_v2_y${t.getUTCFullYear()}m${String(t.getUTCMonth() + 1).padStart(2, '0')}`;
};
/** The tenth day of month `k`, noon: well inside its part. */
const inMonth = (k: number) => new Date(monthStart(k).getTime() + 9 * 86_400_000 + 43_200_000);

/** Rows of tenant `tenantId` made at `at` (ids of that millisecond), inserted as the migrator. */
async function plantAudit(tenantId: string, at: Date, count: number): Promise<void> {
  await mig.begin(async (tx) => {
    await tx.unsafe(`select set_config('app.tenant_id', $1, true)`, [tenantId]);
    await tx.unsafe(
      `insert into tenant.audit_log_v2 (tenant_id, id, at, action, object_kind, object_id)
       select $1::uuid, ${idAt('$2::timestamptz')}, $2::timestamptz, 'test.plant', 'test', g::text
         from generate_series(1, $3::int) g`,
      [tenantId, at.toISOString(), count],
    );
  });
}

/** The parts attached to `tenant.audit_log_v2` (superuser view). */
const attached = (): string[] =>
  db
    .psql(
      `select string_agg(c.oid::regclass::text, ',' order by c.relname)
         from pg_inherits i join pg_class c on c.oid = i.inhrelid
        where i.inhparent = 'tenant.audit_log_v2'::regclass`,
    )
    .split(',');

/** The rows of a part per tenant, `tenant:n` sorted (the superuser sees past row security). */
const rowsOf = (part: string): string =>
  db.psql(
    `select coalesce(string_agg(tenant_id::text || ':' || n, ',' order by tenant_id), '')
       from (select tenant_id, count(*) as n from ${part} group by tenant_id) s`,
  );

/** `<part>=<rowsOf(part)>` of every part, read in one psql call (one call per part took seconds). */
const rowsOfAll = (parts: string[]): string =>
  db.psql(
    parts
      .map(
        (part) => `select '${part}=' || coalesce(string_agg(tenant_id::text || ':' || n, ','
                            order by tenant_id), '')
       from (select tenant_id, count(*) as n from ${part} group by tenant_id) s`,
      )
      .join(' union all '),
  );

/** The part is attached, enabled and forced with its one policy, and holds `rows`. */
async function expectIntact(part: string, rows: string): Promise<void> {
  expect(attached()).toContain(part);
  expect(db.psql(`select relforcerowsecurity from pg_class where oid = '${part}'::regclass`)).toBe(
    't',
  );
  expect(rowsOf(part)).toBe(rows);
  await expectAllForced((text) => mig.unsafe(text) as Promise<unknown[]>);
}

const counts = (pairs: [string, number][]): string =>
  pairs
    .filter(([, n]) => n > 0)
    .sort(([x], [y]) => (x < y ? -1 : 1))
    .map(([t, n]) => `${t}:${n}`)
    .join(',');

/** The refusal of a call, as a `DatedPartsError`. */
async function refusalOf(p: Promise<unknown>): Promise<DatedPartsError> {
  const e = await p.then(
    () => new Error('accepted'),
    (err: unknown) => err,
  );
  expect(e).toBeInstanceOf(DatedPartsError);
  return e as DatedPartsError;
}

/**
 * Runs `during` while another migrator session holds `lock` (a `lock table` statement) in an open
 * transaction, until `releaseAfterMs` or, when null, until `during` settled.
 */
async function holding<T>(
  lock: string,
  releaseAfterMs: number | null,
  during: () => Promise<T>,
): Promise<T> {
  const other = db.connect('migrator');
  let locked: () => void = () => {};
  let release: () => void = () => {};
  const ready = new Promise<void>((r) => {
    locked = r;
  });
  const released = new Promise<void>((r) => {
    release = r;
  });
  const holder = other.begin(async (tx) => {
    await tx.unsafe(lock);
    locked();
    await released;
  });
  await ready;
  const timer = releaseAfterMs === null ? null : setTimeout(release, releaseAfterMs);
  try {
    return await during();
  } finally {
    if (timer) clearTimeout(timer);
    release();
    await holder;
  }
}

beforeAll(async () => {
  db = await dbs.createMigrated();
  mig = db.connect('migrator');
  const [row] = await mig.unsafe('select now() as now');
  now = new Date(row?.now as string | Date);
  await maintainDatedPartsOn(mig, { from: monthStart(-16) });
  // Month -16: A 3, B 2 (the exact drop). Month -15: A 3, B 2, C 1 (the refusals). Month -14: A 2
  // (the lock cases). Month -12: A 1 (too recent).
  await plantAudit(TENANT_A, inMonth(-16), 3);
  await plantAudit(TENANT_B, inMonth(-16), 2);
  await plantAudit(TENANT_A, inMonth(-15), 3);
  await plantAudit(TENANT_B, inMonth(-15), 2);
  await plantAudit(TENANT_C, inMonth(-15), 1);
  await plantAudit(TENANT_A, inMonth(-14), 2);
  await plantAudit(TENANT_A, inMonth(-12), 1);
}, SCRATCH_TIMEOUT_MS);

describe('dropArchivedPartOn', () => {
  it('drops a month over 13 months old whose counts are exact; the parent and the other parts stay', async () => {
    const part = monthName(-16);
    expect(attached()).toContain(part);
    const before = attached();
    const others = rowsOfAll(before.filter((p) => p !== part));
    expect(others.split('\n')).toHaveLength(before.length - 1);
    // D has no row: an expected 0 matches.
    const out = await dropArchivedPartOn(mig, {
      part,
      expected: { [TENANT_A]: 3, [TENANT_B]: 2, [TENANT_D]: 0 },
    });
    expect(out).toEqual({ part, rows: 5 });
    expect(db.psql(`select to_regclass('${part}') is null`)).toBe('t');
    expect(db.psql(`select count(*) from pg_class where relname = '${part.split('.')[1]}'`)).toBe(
      '0',
    );
    expect(db.psql(`select to_regclass('tenant.audit_log_v2') is not null`)).toBe('t');
    expect(attached()).toEqual(before.filter((p) => p !== part));
    expect(rowsOfAll(attached())).toBe(others);
    await expectAllForced((text) => mig.unsafe(text) as Promise<unknown[]>);
  });

  it('refuses a wrong count, an orphan tenant and a missing tenant with unexpected_rows; the part stays attached, forced and whole', async () => {
    const part = monthName(-15);
    const rows = counts([
      [TENANT_A, 3],
      [TENANT_B, 2],
      [TENANT_C, 1],
    ]);
    expect(rowsOf(part)).toBe(rows);
    const cases: [string, Record<string, number>, string][] = [
      // One wrong count.
      [
        'wrong count',
        { [TENANT_A]: 3, [TENANT_B]: 1, [TENANT_C]: 1 },
        `${TENANT_B} expected 1, found 2`,
      ],
      // C's row is an orphan: the archive does not hold it.
      ['orphan', { [TENANT_A]: 3, [TENANT_B]: 2 }, `${TENANT_C} expected 0, found 1`],
      // D is expected with rows the part does not hold.
      [
        'missing',
        { [TENANT_A]: 3, [TENANT_B]: 2, [TENANT_C]: 1, [TENANT_D]: 4 },
        `${TENANT_D} expected 4, found 0`,
      ],
      // Nothing expected at all.
      ['empty', {}, ''],
    ];
    for (const [label, expected, detail] of cases) {
      const e = await refusalOf(dropArchivedPartOn(mig, { part, expected }));
      expect(e.code, label).toBe('unexpected_rows');
      if (detail) expect(e.detail, label).toBe(detail);
      else expect(e.detail?.split('; ')).toHaveLength(3);
      await expectIntact(part, rows);
    }
    // The detail names tenant ids and counts only.
    const e = await refusalOf(
      dropArchivedPartOn(mig, { part, expected: { [TENANT_A]: 1, [TENANT_B]: 2, [TENANT_C]: 1 } }),
    );
    expect(e.detail).toMatch(/^[0-9a-f-]{36} expected \d+, found \d+$/);
  });

  it(
    'a lock refused on the part or on the parent rolls everything back (lock_timeout) after three tries; a lock freed before the last try lets the drop through',
    async () => {
      const part = monthName(-14);
      const rows = counts([[TENANT_A, 2]]);
      const expected = { [TENANT_A]: 2 };
      // The part itself is held: step 1 waits 500 ms, three times, a second apart.
      const t0 = performance.now();
      const onPart = await holding(`lock table ${part} in access share mode`, null, () =>
        refusalOf(dropArchivedPartOn(mig, { part, expected })),
      );
      expect(onPart.code).toBe('lock_timeout');
      expect(performance.now() - t0).toBeGreaterThan(2_000);
      await expectIntact(part, rows);
      // Only the parent is held: the count passes, the detach waits at most 150 ms, three times.
      const t1 = performance.now();
      const onParent = await holding(
        'lock table only tenant.audit_log_v2 in access share mode',
        null,
        () => refusalOf(dropArchivedPartOn(mig, { part, expected })),
      );
      expect(onParent.code).toBe('lock_timeout');
      // Three tries of at most 150 ms on the parent and two pauses of a second.
      expect(performance.now() - t1).toBeLessThan(2_000 + 3 * 500);
      await expectIntact(part, rows);
      // The parent is freed after 700 ms: the second try drops the part.
      const out = await holding(
        'lock table only tenant.audit_log_v2 in access share mode',
        700,
        () => dropArchivedPartOn(mig, { part, expected }),
      );
      expect(out).toEqual({ part, rows: 2 });
      expect(attached()).not.toContain(part);
    },
    LOCK_CASE_MS,
  );

  it('refuses a part of 12 months ago with too_recent, and counts from now when given', async () => {
    const recent = monthName(-12);
    const e = await refusalOf(
      dropArchivedPartOn(mig, { part: recent, expected: { [TENANT_A]: 1 } }),
    );
    expect(e.code).toBe('too_recent');
    await expectIntact(recent, counts([[TENANT_A, 1]]));
    // Month -15 is old enough today, too recent seen from two months ago.
    const old = monthName(-15);
    const early = await refusalOf(
      dropArchivedPartOn(mig, {
        part: old,
        expected: { [TENANT_A]: 3, [TENANT_B]: 2, [TENANT_C]: 1 },
        now: monthStart(-2),
      }),
    );
    expect(early.code).toBe('too_recent');
    expect(attached()).toContain(old);
  });

  it('refuses the default part, an outbox day, the parent, an unknown part and a name outside tenant_time with not_archive_part', async () => {
    const today = `tenant_time.outbox_v2_d${dayName(now)}`;
    expect(db.psql(`select to_regclass('${today}') is not null`)).toBe('t');
    for (const part of [
      'tenant_time.audit_log_v2_default',
      'tenant_time.outbox_v2_default',
      today,
      'tenant.audit_log_v2',
      'tenant_time.audit_log_v2_y1999m01',
      'tenant_time."audit_log_v2_default"',
      'audit_log_v2_default',
      '',
    ]) {
      const e = await refusalOf(dropArchivedPartOn(mig, { part, expected: {} }));
      expect(e.code, part).toBe('not_archive_part');
    }
    expect(attached()).toContain('tenant_time.audit_log_v2_default');
    expect(db.psql(`select to_regclass('${today}') is not null`)).toBe('t');
    await expectAllForced((text) => mig.unsafe(text) as Promise<unknown[]>);
  });

  it('refuses an erp_admin or erp_client connection with owner_required and changes nothing', async () => {
    const part = monthName(-15);
    const rows = rowsOf(part);
    const expected = { [TENANT_A]: 3, [TENANT_B]: 2, [TENANT_C]: 1 };
    for (const role of ['admin', 'client'] as const) {
      const conn = db.connect(role);
      const e = await refusalOf(dropArchivedPartOn(conn, { part, expected }));
      expect(e.code, role).toBe('owner_required');
      const bad = await refusalOf(dropArchivedPartOn(conn, { part: 'x', expected }));
      expect(bad.code, role).toBe('owner_required');
    }
    await expectIntact(part, rows);
  });

  it('refuses a malformed expected with invalid_expected before any work', async () => {
    const part = monthName(-15);
    const rows = rowsOf(part);
    const malformed: unknown[] = [
      null,
      undefined,
      [],
      [[TENANT_A, 3]],
      'x',
      3,
      new Map([[TENANT_A, 3]]),
      { [TENANT_A.toUpperCase()]: 3 },
      { 'not-a-uuid': 3 },
      { [TENANT_A]: -1 },
      { [TENANT_A]: 1.5 },
      { [TENANT_A]: '3' },
      { [TENANT_A]: Number.NaN },
      { [TENANT_A]: Number.POSITIVE_INFINITY },
      { [TENANT_A]: null },
    ];
    for (const expected of malformed) {
      const e = await refusalOf(
        dropArchivedPartOn(mig, { part, expected: expected as Record<string, number> }),
      );
      expect(e.code, JSON.stringify(expected) ?? String(expected)).toBe('invalid_expected');
    }
    await expect(
      dropArchivedPartOn(mig, { part, expected: {}, now: new Date(Number.NaN) }),
    ).rejects.toBeInstanceOf(TypeError);
    await expectIntact(part, rows);
  });

  it('finally drops month -15 once the archive holds exactly its rows', async () => {
    const part = monthName(-15);
    const out = await dropArchivedPartOn(mig, {
      part,
      expected: { [TENANT_A]: 3, [TENANT_B]: 2, [TENANT_C]: 1 },
    });
    expect(out).toEqual({ part, rows: 6 });
    expect(attached()).not.toContain(part);
    await expectAllForced((text) => mig.unsafe(text) as Promise<unknown[]>);
  });
});

describe('the lock order of dropArchivedPartOn', () => {
  const PARENT = 'tenant.audit_log_v2';
  let watch: postgres.Sql;
  let other: postgres.Sql;
  let dropPid: number;
  let otherPid: number;

  const pidOf = async (conn: postgres.Sql): Promise<number> => {
    const [row] = await conn.unsafe('select pg_backend_pid() as pid');
    return Number(row?.pid);
  };

  /** The table locks of a session on `table`, `mode` or `mode (waits)`, sorted. */
  const locksOf = async (pid: number, table: string): Promise<string[]> => {
    const rows = await watch.unsafe(
      `select mode || case when granted then '' else ' (waits)' end as lock
         from pg_locks where pid = $1 and relation = $2::regclass order by 1`,
      [pid, table],
    );
    return rows.map((r) => String(r.lock));
  };

  /** Resolves once session `pid` has `lock` on `table`; fails after five seconds. */
  const untilLock = async (pid: number, table: string, lock: string): Promise<void> => {
    const end = performance.now() + 5_000;
    while (!(await locksOf(pid, table)).includes(lock)) {
      if (performance.now() > end) throw new Error(`session ${pid} never had ${lock} on ${table}`);
      await new Promise((r) => setTimeout(r, 2));
    }
  };

  /** `mig`, whose count of a part starts only once `beforeCount` resolved (the locks are held). */
  const migCounting = (beforeCount: () => Promise<void>): postgres.Sql => {
    const wrap = (tx: postgres.TransactionSql): postgres.TransactionSql =>
      new Proxy(tx, {
        get(target, key) {
          if (key === 'unsafe') {
            return (text: string, params?: never[]) =>
              text.includes('count(*)')
                ? beforeCount().then(() => target.unsafe(text, params))
                : target.unsafe(text, params);
          }
          if (key === 'savepoint') {
            return (fn: (sp: postgres.TransactionSql) => Promise<unknown>) =>
              target.savepoint((sp) => fn(wrap(sp)));
          }
          return Reflect.get(target, key);
        },
      });
    return {
      begin: (fn: (tx: postgres.TransactionSql) => Promise<unknown>) =>
        mig.begin((tx) => fn(wrap(tx))),
    } as unknown as postgres.Sql;
  };

  beforeAll(async () => {
    watch = db.connect('migrator');
    other = db.connect('migrator');
    dropPid = await pidOf(mig);
    otherPid = await pidOf(other);
    // Months -21 (the added row), -20 (the deletion), -19 (the read), -18 (the write), -17 (the
    // refused parent), A 3 and B 2 each.
    await maintainDatedPartsOn(mig, { from: monthStart(-21) });
    for (const k of [-21, -20, -19, -18, -17]) {
      await plantAudit(TENANT_A, inMonth(k), 3);
      await plantAudit(TENANT_B, inMonth(k), 2);
    }
  }, SCRATCH_TIMEOUT_MS);

  const expected = { [TENANT_A]: 3, [TENANT_B]: 2 };

  it(
    'a read through the parent that starts during the count finishes, and the same call drops the month',
    async () => {
      const part = monthName(-19);
      const staff = db.connect('admin');
      const staffPid = await pidOf(staff);
      const reads: Promise<unknown>[] = [];
      const out = await dropArchivedPartOn(
        migCounting(async () => {
          expect(await locksOf(dropPid, part)).toContain('AccessExclusiveLock');
          // As `audit.list` reads: the parent is locked first, then every part.
          const read = staff.unsafe(`select count(*)::int as n from ${PARENT}`).execute();
          reads.push(read.then((rows) => rows.length));
          await untilLock(staffPid, part, 'AccessShareLock (waits)');
          expect(await locksOf(staffPid, PARENT)).toEqual(['AccessShareLock']);
        }),
        { part, expected },
      );
      expect(out).toEqual({ part, rows: 5 });
      // One count, so one read; it finished with its row.
      expect(await Promise.all(reads)).toEqual([1]);
      expect(attached()).not.toContain(part);
      await expectAllForced((text) => mig.unsafe(text) as Promise<unknown[]>);
    },
    LOCK_CASE_MS,
  );

  it(
    'while the drop waits for the parent the part is forced again and read freely, and a write to it waits',
    async () => {
      const part = monthName(-18);
      let write: Promise<unknown> = Promise.resolve();
      let drop: Promise<unknown> = Promise.resolve();
      await holding(`lock table only ${PARENT} in access share mode`, null, async () => {
        drop = dropArchivedPartOn(mig, { part, expected });
        await untilLock(dropPid, PARENT, 'AccessExclusiveLock (waits)');
        // The exclusive lock of the count is given back; the one that keeps the count true stays.
        expect(await locksOf(dropPid, part)).toEqual(['ShareLock']);
        // Forced, and the switch-off is undone, not only unseen: its (sub)transaction is aborted.
        const [row] = await watch.unsafe(
          `select relforcerowsecurity as forced, pg_xact_status(xmax::text::xid8) as switch
             from pg_class where oid = $1::regclass`,
          [part],
        );
        expect(row).toEqual({ forced: true, switch: 'aborted' });
        // A read of the part goes on.
        await watch.unsafe(`select count(*) from ${part}`);
        write = other
          .begin(async (tx) => {
            await tx.unsafe(`select set_config('app.tenant_id', $1, true)`, [TENANT_A]);
            await tx.unsafe(
              `insert into ${part} (tenant_id, id, at, action, object_kind, object_id)
               select $1::uuid, ${idAt('$2::timestamptz')}, $2::timestamptz, 'test.late', 'test', 'x'`,
              [TENANT_A, inMonth(-18).toISOString()],
            );
          })
          .then(
            () => 'written',
            (e: { code?: string }) => e.code,
          );
        await untilLock(otherPid, part, 'RowExclusiveLock (waits)');
        expect(rowsOf(part)).toBe(
          counts([
            [TENANT_A, 3],
            [TENANT_B, 2],
          ]),
        );
      });
      // The parent is free: the month goes with the rows that were counted, the write finds no table.
      expect(await drop).toEqual({ part, rows: 5 });
      expect(await write).toBe('42P01');
      expect(attached()).not.toContain(part);
    },
    LOCK_CASE_MS,
  );

  it(
    'a parent refused at first and freed before the last try lets the drop through with one count; a save meanwhile waits under 500 ms',
    async () => {
      const part = monthName(-17);
      let countings = 0;
      const t0 = performance.now();
      // Freed between the second try (after about 1.2 s) and the third (after about 2.3 s).
      const out = await holding(
        `lock table only ${PARENT} in access share mode`,
        1_700,
        async () => {
          const drop = dropArchivedPartOn(
            migCounting(async () => {
              countings++;
            }),
            { part, expected },
          );
          await untilLock(dropPid, PARENT, 'AccessExclusiveLock (waits)');
          const asked = performance.now();
          await other.begin(async (tx) => {
            await tx.unsafe(`select set_config('app.tenant_id', $1, true)`, [TENANT_B]);
            await tx.unsafe(
              `insert into ${PARENT} (tenant_id, id, at, action, object_kind, object_id)
               select $1::uuid, ${idAt('now()')}, now(), 'test.save', 'test', 'x'`,
              [TENANT_B],
            );
          });
          expect(performance.now() - asked).toBeLessThan(500);
          expect(await locksOf(dropPid, part)).toEqual(['ShareLock']);
          return drop;
        },
      );
      expect(out).toEqual({ part, rows: 5 });
      expect(performance.now() - t0).toBeGreaterThan(2_000);
      expect(countings).toBe(1);
      expect(attached()).not.toContain(part);
      await expectAllForced((text) => mig.unsafe(text) as Promise<unknown[]>);
    },
    LOCK_CASE_MS,
  );

  it(
    'a tenant deletion that locks the parent and then waits for the counted part is not ended by a deadlock: the drop lets it through, counts again and drops the month',
    async () => {
      const part = monthName(-20);
      const staff = db.connect('admin');
      const staffPid = await pidOf(staff);
      // A tenant that is closed and has no row in the table: a deletion locks the parent and every part all the same.
      const gone = newId();
      await staff.unsafe('select tenant_fn.close_tenant_writes($1::uuid)', [gone]);
      const purge = (): Promise<unknown> =>
        staff
          .unsafe('select tenant_fn.purge_tenant_batch($1::uuid, $2, 10) as n', [
            gone,
            'audit_log_v2',
          ])
          .then(
            (rows) => rows[0]?.n,
            (e: { code?: string }) => e.code,
          );
      let countings = 0;
      let drop: Promise<unknown> = Promise.resolve();
      await holding(`lock table only ${PARENT} in access share mode`, null, async () => {
        drop = dropArchivedPartOn(
          migCounting(async () => {
            countings++;
          }),
          { part, expected },
        );
        await untilLock(dropPid, PARENT, 'AccessExclusiveLock (waits)');
        // The first try on the parent is refused; the deletion arrives while the drop pauses, so
        // its deadlock check (after a second) would fall into the drop's second try.
        while ((await locksOf(dropPid, PARENT)).length > 0) {
          await new Promise((r) => setTimeout(r, 2));
        }
      });
      await new Promise((r) => setTimeout(r, 60));
      const purged = purge();
      await untilLock(staffPid, part, 'RowExclusiveLock (waits)');
      expect(await purged).toBe(0);
      expect(await drop).toEqual({ part, rows: 5 });
      expect(countings).toBe(2);
      expect(attached()).not.toContain(part);
      await expectAllForced((text) => mig.unsafe(text) as Promise<unknown[]>);
    },
    LOCK_CASE_MS,
  );

  it(
    'a row added through the parent by a writer that waited for the counted part is not lost: the drop lets it through, counts again and refuses',
    async () => {
      const part = monthName(-21);
      let countings = 0;
      let write: Promise<unknown> = Promise.resolve();
      const e = await refusalOf(
        dropArchivedPartOn(
          migCounting(async () => {
            if (++countings > 1) return;
            write = other.begin(async (tx) => {
              await tx.unsafe(`select set_config('app.tenant_id', $1, true)`, [TENANT_B]);
              await tx.unsafe(
                `insert into ${PARENT} (tenant_id, id, at, action, object_kind, object_id)
                 select $1::uuid, ${idAt('$2::timestamptz')}, $2::timestamptz, 'test.late', 'test', 'x'`,
                [TENANT_B, inMonth(-21).toISOString()],
              );
            });
            await untilLock(otherPid, part, 'RowExclusiveLock (waits)');
          }),
          { part, expected },
        ),
      );
      await write;
      expect(e.code).toBe('unexpected_rows');
      expect(e.detail).toBe(`${TENANT_B} expected 2, found 3`);
      expect(countings).toBe(2);
      await expectIntact(
        part,
        counts([
          [TENANT_A, 3],
          [TENANT_B, 3],
        ]),
      );
    },
    LOCK_CASE_MS,
  );
});
