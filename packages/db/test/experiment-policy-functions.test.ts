// The two reading functions of the brake of the test engine (TAB3S02a, platform migration 4321),
// called as erp_client: `experiment_policy` answers the row of one kind and the rows of the
// families as one state, `experiment_touch_counts` the refusals of one test of one tenant and
// nothing for any other pair. A temporary table of the caller named like one of theirs changes
// nothing. The family rows are the same for every process that uses this database, so the cases
// that write one run in a transaction that is rolled back.
import { describe, expect, it } from 'vitest';
import type { SqlRunner } from '../src/contract.ts';
import { newId } from '../src/id.ts';
import { platformApi } from '../src/platform-api.ts';
import { newTenantId, withConn, withTempObjects } from '../src/testing.ts';

const TIMEOUT = 60_000;
const NAMES = ['experiment_policy', 'experiment_touch_counts'];
const newKind = (): string => `test.${newId().replaceAll('-', '')}`;
const sql = (text: string, params: unknown[] = []) =>
  withConn('migrator', 'platform', (c) => c.query(text, params));

/** Removes what a case committed: the kinds and the touches of the tests it made. */
async function cleaned<T>(kind: string, fn: () => Promise<T>): Promise<T> {
  try {
    return await fn();
  } finally {
    await sql('delete from platform.experiment_kinds where kind = $1', [kind]);
    await sql('delete from platform.experiment_touches where kind = $1', [kind]);
  }
}

describe('the functions of 4321', () => {
  it('are stable, security definer with pg_temp last, granted by name only', async () => {
    const rows = await sql(
      `select p.proname::text as name, p.prosecdef as definer, p.provolatile::text as volatile,
              pg_get_userbyid(p.proowner)::text as owner,
              array_to_string(p.proconfig, ';') as config,
              (select string_agg(coalesce(nullif(a.grantee, 0)::regrole::text, 'public'), ' '
                                 order by a.grantee::regrole::text)
                 from aclexplode(p.proacl) a where a.grantee <> p.proowner) as grantees
         from pg_proc p join pg_namespace n on n.oid = p.pronamespace
        where n.nspname = 'platform_api' and p.proname = any($1::text[]) order by 1`,
      [NAMES],
    );
    expect(rows).toEqual(
      NAMES.map((name) => ({
        name,
        definer: true,
        volatile: 's',
        owner: 'erp_migrator',
        config: 'search_path=pg_catalog, platform, pg_temp',
        grantees: 'erp_admin erp_client',
      })),
    );
  });
});

describe('experiment_policy', () => {
  /** The function's rows inside an open transaction. */
  const policy = (c: SqlRunner, kind: string | null) =>
    c.query('select * from platform_api.experiment_policy($1::text)', [kind]);
  /**
   * A transaction that starts without any family row (rolled back, like all it writes). It takes the
   * six rows as every writer does, one after the other in the order of their keys and a missing one
   * made at its turn (`lockRows` of @erp/server-admin), so that it neither meets a test file beside
   * it the other way round nor sees a row that one makes meanwhile.
   */
  const alone = <T>(fn: (c: SqlRunner) => Promise<T>): Promise<T> =>
    withConn('migrator', 'platform', async (c) => {
      await c.query('begin');
      try {
        for (const family of ['automation', 'offer', 'plan', 'price', 'site', 'text']) {
          const key = [`family:${family}`];
          await c.query(
            'insert into platform.experiment_kinds (kind) values ($1) on conflict do nothing',
            key,
          );
          await c.query('select 1 from platform.experiment_kinds where kind = $1 for update', key);
        }
        await c.query(`delete from platform.experiment_kinds where kind like 'family:%'`);
        return await fn(c);
      } finally {
        await c.query('rollback');
      }
    });
  const kindRow = (kind: string) => ({
    kind,
    mode: 'ai_applies',
    limits: { floor: 100, 'floor:eur': '9.50' },
    limits_rev: 3,
    confirmed: true,
    rev: 5,
  });
  const familyRow = (kind: string, mode: string) => ({
    kind,
    mode,
    limits: {},
    limits_rev: 0,
    confirmed: false,
    rev: 2,
  });
  const plantKind = (c: SqlRunner, kind: string) =>
    c.query(
      `insert into platform.experiment_kinds
         (kind, mode, limits, limits_rev, confirmed_at, confirmed_by, rev)
       values ($1, 'ai_applies', '{"floor": 100, "floor:eur": "9.50"}', 3, now(), $2::uuid, 5)`,
      [kind, newId()],
    );
  const plantFamily = (c: SqlRunner, kind: string, mode: string) =>
    c.query('insert into platform.experiment_kinds (kind, mode, rev) values ($1, $2, 2)', [
      kind,
      mode,
    ]);

  it('a kind without a row and no family: nothing; a null kind too', async () => {
    const got = await alone(async (c) => [
      await policy(c, newKind()),
      await policy(c, 'family:plan'),
      await policy(c, null),
    ]);
    expect(got).toEqual([[], [], []]);
  });

  it('a family row alone, both, and never another kind', async () => {
    const [kind, other] = [newKind(), newKind()];
    await alone(async (c) => {
      await plantFamily(c, 'family:offer', 'ai_applies');
      const offer = familyRow('family:offer', 'ai_applies');
      expect(await policy(c, kind)).toEqual([offer]);
      expect(await policy(c, null)).toEqual([offer]);
      // Asked for a family by name: its row once.
      expect(await policy(c, 'family:offer')).toEqual([offer]);

      await plantKind(c, kind);
      await plantKind(c, other);
      await plantFamily(c, 'family:price', 'staff_first');
      const families = [offer, familyRow('family:price', 'staff_first')];
      expect(await policy(c, kind)).toEqual([...families, kindRow(kind)]);
      expect(await policy(c, newKind())).toEqual(families);
      // A crafted kind is a value, never a pattern.
      expect(await policy(c, 'test.%')).toEqual(families);
      expect(await policy(c, `${kind}' or true --`)).toEqual(families);
    });
  });

  it('a row that only a lock made answers rev 0 and the defaults', async () => {
    const kind = newKind();
    const got = await alone(async (c) => {
      await c.query('insert into platform.experiment_kinds (kind) values ($1)', [kind]);
      return policy(c, kind);
    });
    expect(got).toEqual([
      { kind, mode: null, limits: {}, limits_rev: 0, confirmed: false, rev: 0 },
    ]);
  });

  it('the wrapper, as erp_client: the row in its own names, never who confirmed it', async () => {
    const kind = newKind();
    await cleaned(kind, async () => {
      const mine = async () =>
        (await platformApi('client').experiment_policy(kind)).filter((r) => r.kind === kind);
      expect(await mine()).toEqual([]);
      await withConn('migrator', 'platform', (c) => plantKind(c, kind));
      expect(await mine()).toEqual([
        {
          kind,
          mode: 'ai_applies',
          limits: { floor: 100, 'floor:eur': '9.50' },
          limitsRev: 3,
          confirmed: true,
          rev: 5,
        },
      ]);
    });
  });

  it('a temporary table of the caller named like the table changes nothing', {
    timeout: TIMEOUT,
  }, async () => {
    const kind = newKind();
    await cleaned(kind, async () => {
      await withConn('migrator', 'platform', (c) => plantKind(c, kind));
      for (const role of ['client', 'admin'] as const) {
        const got = await withTempObjects(role, 'platform', async (c) => {
          await c.query(
            `create temp table experiment_kinds (kind text, mode text, limits jsonb,
               limits_rev int, confirmed_at timestamptz, rev int)`,
          );
          await c.query(
            `insert into pg_temp.experiment_kinds
             values ($1, 'staff_first', '{"planted": 1}', 99, null, 99)`,
            [kind],
          );
          return (await policy(c, kind)).filter((r) => r.kind === kind);
        });
        expect(got, role).toEqual([kindRow(kind)]);
      }
    });
  });
});

describe('experiment_touch_counts', () => {
  const touch = (
    c: SqlRunner,
    kind: string,
    row: {
      test: string;
      tenant: string | null;
      day: string;
      n: number;
      version?: string;
      code?: string;
    },
  ) =>
    c.query(
      `insert into platform.experiment_touches
         (kind, test_id, version, code, day, tenant_id, count, last_at)
       values ($1, $2::uuid, $3, $4, $5::date, $6::uuid, $7::int8, now())`,
      [kind, row.test, row.version ?? 'b', row.code ?? 'floor', row.day, row.tenant, row.n],
    );
  /** Two tenants with one test each and a test of the platform, committed for `fn`. */
  const planted = async (
    fn: (w: {
      kind: string;
      a: string;
      b: string;
      testA: string;
      testB: string;
      own: string;
    }) => Promise<void>,
  ) => {
    const w = {
      kind: newKind(),
      a: newTenantId(),
      b: newTenantId(),
      testA: newId(),
      testB: newId(),
      own: newId(),
    };
    await cleaned(w.kind, async () => {
      await withConn('migrator', 'platform', async (c) => {
        const { a, b, testA, testB, own, kind } = w;
        await touch(c, kind, { test: testA, tenant: a, day: '2030-01-06', n: 1 });
        await touch(c, kind, { test: testA, tenant: a, day: '2030-01-07', n: 2 });
        await touch(c, kind, { test: testA, tenant: a, day: '2030-01-08', n: 4 });
        await touch(c, kind, { test: testA, tenant: a, day: '2030-01-08', n: 8, code: 'ceiling' });
        await touch(c, kind, { test: testA, tenant: a, day: '2030-01-08', n: 16, version: 'a' });
        await touch(c, kind, { test: testB, tenant: b, day: '2030-01-07', n: 32 });
        await touch(c, kind, { test: own, tenant: null, day: '2030-01-07', n: 64 });
      });
      await fn(w);
    });
  };
  const counts = platformApi('client').experiment_touch_counts;

  it('sums per version and code from the first day on, that day included', async () => {
    await planted(async ({ a, testA }) => {
      const later = [
        { version: 'a', code: 'floor', refused: 16 },
        { version: 'b', code: 'ceiling', refused: 8 },
      ];
      expect(await counts(a, testA, '2030-01-06')).toEqual([
        ...later,
        { version: 'b', code: 'floor', refused: 7 },
      ]);
      expect(await counts(a, testA, '2030-01-07')).toEqual([
        ...later,
        { version: 'b', code: 'floor', refused: 6 },
      ]);
      expect(await counts(a, testA, '2030-01-08')).toEqual([
        ...later,
        { version: 'b', code: 'floor', refused: 4 },
      ]);
      expect(await counts(a, testA, '2030-01-09')).toEqual([]);
    });
  });

  it('answers only the pair that belongs together, and nothing for a null', async () => {
    await planted(async ({ a, b, testA, testB, own }) => {
      const since = '2030-01-01';
      expect(await counts(b, testB, since)).toEqual([{ version: 'b', code: 'floor', refused: 32 }]);
      for (const [what, tenant, test] of [
        ['A with B’s test', a, testB],
        ['B with A’s test', b, testA],
        ['A with a test of the platform', a, own],
        ['no tenant with a test of the platform', null, own],
        ['no tenant with A’s test', null, testA],
        ['A without a test', a, null],
        ['an unknown tenant', newTenantId(), testA],
      ] as const) {
        expect(await counts(tenant as string, test as string, since), what).toEqual([]);
      }
      expect(await counts(a, testA, null as never), 'no first day').toEqual([]);
    });
  });

  it('a temporary table of the caller named like the table changes nothing', {
    timeout: TIMEOUT,
  }, async () => {
    await planted(async ({ a, testA, testB }) => {
      for (const role of ['client', 'admin'] as const) {
        const got = await withTempObjects(role, 'platform', async (c) => {
          await c.query(
            `create temp table experiment_touches (kind text, test_id uuid, version text, code text,
               day date, tenant_id uuid, count int8, last_at timestamptz)`,
          );
          await c.query(
            `insert into pg_temp.experiment_touches
             values ('x', $1::uuid, 'b', 'floor', '2030-01-08', $2::uuid, 1000, now()),
                    ('x', $3::uuid, 'b', 'floor', '2030-01-08', $2::uuid, 1000, now())`,
            [testA, a, testB],
          );
          const call = (test: string) =>
            c.query(
              `select version, code, refused::int as refused
                 from platform_api.experiment_touch_counts($1::uuid, $2::uuid, '2030-01-08')`,
              [a, test],
            );
          return [await call(testA), await call(testB)];
        });
        expect(got, role).toEqual([
          [
            { version: 'a', code: 'floor', refused: 16 },
            { version: 'b', code: 'ceiling', refused: 8 },
            { version: 'b', code: 'floor', refused: 4 },
          ],
          [],
        ]);
      }
    });
  });
});
