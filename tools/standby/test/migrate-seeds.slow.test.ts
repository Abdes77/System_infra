// Migrations that write rows on a streaming pair (tools/standby/seeds.mjs, docs/design/part-31.md
// 2.4), on two private clusters and with the real `migrate()` of @erp/db. Extra files seed existing
// tables (a random id with a second unique key, an identity key, forced row security, both forms of
// `on conflict`), update rows, point existing rows at a seeded parent and create seeded tables, while
// a writer keeps inserting on the primary. After every run the subscription was never disabled, every
// table is copied, both sides have equal digests and the primary's values, and no mark is left. A
// run that fails (a file half-way, the purge, the source missing, the primaries) leaves the copy
// enabled and its mark, and the next run finishes it. A standby never set up keeps every row. Last,
// a pair set up with the first migrations only gets all the others of the repository.
import { randomUUID } from 'node:crypto';
import { cpSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import postgres from 'postgres';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { defaultMigrationsDir, migrate } from '../../../packages/db/src/migrate.ts';
import { loadStandbyConfig } from '../config.mjs';
import { standbyMigrate } from '../migrate.mjs';
import { envOf, startCluster, waitFor } from '../pg-local.mjs';
import { pendingSeeds, sinceBoundary } from '../seeds.mjs';
import { standbyInit } from '../setup.mjs';
import { subscriptionName } from '../sync.mjs';
import { standbyTables, tableDigests } from '../tables.mjs';
import { standbyResume } from '../watch.mjs';
import { usePair } from './support.ts';

const CASE_MS = 240_000;
const COPY_MS = 120_000;
const OK = 'standby:migrate: ok, standbys and primaries migrated and in step (main)';
const TENANT = randomUUID();
const started = usePair();
/** The pair the helpers work on: the file's, or the one of the last describe. */
let other: Pick<ReturnType<typeof started>, 'a' | 'b' | 'primaryEnv' | 'standbyVars'> | undefined;
const pair = () => other ?? started();
const dir = mkdtempSync(join(tmpdir(), 'standby-seeds-'));

type Side = 'a' | 'b';
type Migrate = typeof migrate;

const env = (overrides: Record<string, string> = {}): Record<string, string> => ({
  ...pair().primaryEnv,
  ...pair().standbyVars,
  ...overrides,
});
const config = () => loadStandbyConfig(env());
const query = (side: Side, text: string) => pair()[side].query('erp', text);

async function withSql<T>(url: string, run: (sql: postgres.Sql) => Promise<T>): Promise<T> {
  const sql = postgres(url, { max: 1, connect_timeout: 5, prepare: false, onnotice: () => {} });
  try {
    return await run(sql);
  } finally {
    await sql.end({ timeout: 1 });
  }
}

/** Writes the migration file `name` and returns its `--extra` arguments. */
function file(name: string, text: string): string[] {
  const path = join(dir, name);
  writeFileSync(path, text);
  return ['--extra', `tenant=${path}`];
}

async function run(
  argv: string[],
  { migrateFn = migrate as Migrate, vars = env() }: { migrateFn?: Migrate; vars?: object } = {},
) {
  const lines: string[] = [];
  const code = await standbyMigrate({
    env: vars as Record<string, string>,
    argv,
    migrateFn,
    log: (l: string) => lines.push(l),
  });
  return { code, lines, last: lines.at(-1) ?? '' };
}

const mark = () =>
  withSql(pair().b.url('erp', 'migrator'), (sql) => pendingSeeds(sql, 'main')) as Promise<{
    phase: string;
    files: string[];
  } | null>;

async function enabled(): Promise<boolean> {
  const [row] = await query(
    'b',
    `select subenabled as on from pg_subscription where subname = '${subscriptionName('main')}'`,
  );
  return row?.on === true;
}

const digests = (side: Side) =>
  withSql(pair()[side].url('erp', 'replicator'), async (sql) =>
    tableDigests(sql, await standbyTables(sql)),
  );

/** The pair streams, every table is copied, both sides hold the same rows, and no mark is left. */
async function expectEqual() {
  const want = await digests('a');
  await waitFor(async () => JSON.stringify(await digests('b')) === JSON.stringify(want), {
    timeoutMs: COPY_MS,
    label: 'the standby to hold the rows of its primary',
  });
  expect(await digests('b')).toEqual(want);
  const states = await query('b', 'select distinct srsubstate as s from pg_subscription_rel');
  expect(states.map((r) => r.s)).toEqual(['r']);
  expect(await enabled()).toBe(true);
  expect(await mark()).toBeNull();
}

/**
 * Inserts notes on the primary every few milliseconds, deletes every second one again, and polls
 * the subscription, until `stop`.
 */
function startLoad() {
  const sql = postgres(pair().a.url('erp', 'migrator'), { max: 1, prepare: false });
  const seen = { notes: 0, polls: 0, disabled: 0 };
  let running = true;
  const until = async (step: () => Promise<void>, pauseMs: number) => {
    while (running) {
      await step();
      await new Promise((resolve) => setTimeout(resolve, pauseMs));
    }
  };
  const loops = Promise.all([
    until(async () => {
      await sql`insert into synth.notes (tenant_id, note) values (${TENANT}, ${`w${seen.notes}`})`;
      if (seen.notes % 2 === 1) {
        await sql`delete from synth.notes where note = ${`w${seen.notes - 1}`}`;
      }
      seen.notes++;
    }, 5),
    until(async () => {
      if (!(await enabled())) seen.disabled++;
      seen.polls++;
    }, 50),
  ]);
  // The failure is thrown by `stop`; until then it is only kept.
  loops.catch(() => {});
  return {
    seen,
    async stop() {
      running = false;
      try {
        await loops;
      } finally {
        await sql.end({ timeout: 1 });
      }
      return seen;
    },
  };
}

beforeAll(async () => {
  const tables = `set role erp_migrator;
    create schema synth;
    create table synth.kinds (
      id uuid primary key default gen_random_uuid(),
      code text not null unique,
      label text not null,
      changed_at timestamptz not null default now()
    );
    create table synth.notes (
      tenant_id uuid not null,
      id bigint generated always as identity,
      note text not null,
      kind_id uuid references synth.kinds,
      primary key (tenant_id, id)
    );
    create table synth.trail (id uuid primary key default gen_random_uuid(), code text);
    create function synth.leave_trail() returns trigger language plpgsql as
      $$ begin insert into synth.trail (code) values (old.code); return old; end $$;
    create trigger trail before delete on synth.kinds for each row execute function synth.leave_trail();
    create table synth.guarded (tenant_id uuid not null, name text, primary key (tenant_id, name));
    alter table synth.guarded enable row level security;
    alter table synth.guarded force row level security;
    create policy own on synth.guarded
      using (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid);
    reset role`;
  await Promise.all([query('a', tables), query('b', tables)]);
}, CASE_MS);

afterAll(() => {
  rmSync(dir, { recursive: true, force: true });
});

describe('a standby before its first standby:init', () => {
  it(
    'is migrated, never marked, and keeps every row it holds',
    async () => {
      await query('b', `insert into synth.kinds (code, label) values ('live', 'a live row')`);
      const seed = file(
        '9980_before_init.sql',
        `insert into synth.kinds (code, label) values ('first', 'seeded');`,
      );
      const r = await run(seed, { vars: env({ STANDBY_SOURCE_URLS: '' }) });
      expect(r.code, r.lines.join('\n')).toBe(0);
      expect(r.last).toMatch(/not set up yet: main, run pnpm standby:init$/);
      const kept = await query('b', 'select code from synth.kinds order by code');
      expect(kept.map((k) => k.code)).toEqual(['first', 'live']);
      expect(await mark()).toBeNull();
    },
    CASE_MS,
  );
});

describe('a streaming standby', () => {
  let load: ReturnType<typeof startLoad> | undefined;

  beforeAll(async () => {
    await standbyInit(config(), { log: () => {}, timeoutMs: COPY_MS });
    await query(
      'a',
      `insert into synth.kinds (code, label) values ('a', 'app'), ('b', 'app'), ('c', 'app');
       insert into synth.notes (tenant_id, note) select '${TENANT}', 'old' || n from generate_series(1, 5) n;
       insert into synth.guarded values ('${TENANT}', 'app')`,
    );
    await expectEqual();
  }, CASE_MS);

  beforeEach(() => {
    load = startLoad();
  });
  // Every case runs under load, and no case may ever see the subscription disabled.
  afterEach(async () => {
    const seen = await load?.stop();
    expect(seen?.notes).toBeGreaterThan(0);
    expect(seen?.polls).toBeGreaterThan(0);
    expect(seen?.disabled).toBe(0);
  });

  /** The end of a case: the writer stops, then both sides are compared. */
  async function settled() {
    await load?.stop();
    await expectEqual();
  }

  it(
    'takes the seed rows of existing and new tables from the primary only',
    async () => {
      const argv = [
        ...file(
          '9981_seed_existing.sql',
          `insert into synth.kinds (code, label) values ('seed', 'random id, second unique key');
           insert into synth.kinds (code, label) values ('a', 'ignored'), ('nothing', 'new')
             on conflict (code) do nothing;
           insert into synth.kinds (code, label) values ('b', 'replaced'), ('update', 'new')
             on conflict (code) do update set label = excluded.label, changed_at = now();
           update synth.kinds set label = 'updated', changed_at = clock_timestamp() where code = 'c';
           insert into synth.notes (tenant_id, note) select '${TENANT}', 'seed' || n from generate_series(1, 3) n;
           update synth.notes set kind_id = (select id from synth.kinds where code = 'seed') where note = 'old1';
           select set_config('app.tenant_id', '${TENANT}', true);
           insert into synth.guarded values ('${TENANT}', 'seed');
           do $$ begin
             insert into synth.kinds (code, label) values ('sub', 'in a subtransaction');
           exception when unique_violation then null; end $$;`,
        ),
        ...file(
          '9982_seed_new.sql',
          `create table synth.groups (id uuid primary key default gen_random_uuid(), name text not null unique);
           create table synth.members (
             id bigint generated always as identity primary key,
             group_id uuid not null references synth.groups on delete cascade,
             lead_id bigint references synth.members,
             name text not null
           );
           insert into synth.groups (name) values ('first'), ('second');
           insert into synth.members (group_id, name) select id, 'm-' || name from synth.groups;
           update synth.members set lead_id = (select min(id) from synth.members);
           alter table synth.notes add column group_id uuid references synth.groups on delete cascade;
           update synth.notes set group_id = (select id from synth.groups where name = 'first') where note in ('old2', 'old3');`,
        ),
      ];
      const r = await run(argv);
      expect(r.code, r.lines.join('\n')).toBe(0);
      expect(r.last).toBe(OK);
      expect(r.lines.join('\n')).toMatch(/seed rows deleted on the standby \(.*synth\.kinds 4/);
      await settled();
      for (const text of [
        'select * from synth.kinds order by code',
        `select * from synth.notes where note ~ '^(seed|old)' order by id`,
        'select * from synth.guarded order by name',
        'select * from synth.groups order by name',
        'select * from synth.members order by id',
      ]) {
        const onPrimary = [...(await query('a', text))];
        expect(onPrimary.length).toBeGreaterThan(1);
        expect([...(await query('b', text))]).toEqual(onPrimary);
      }
      const labels = await query('b', 'select code, label from synth.kinds');
      expect(Object.fromEntries(labels.map((k) => [k.code, k.label]))).toMatchObject({
        a: 'app',
        b: 'replaced',
        c: 'updated',
        seed: 'random id, second unique key',
        sub: 'in a subtransaction',
      });
      const linked = await query('b', 'select 1 from synth.notes where group_id is not null');
      expect(linked).toHaveLength(2);
    },
    CASE_MS,
  );

  it(
    'keeps an existing row that the copy changes while its seeded parent is purged',
    async () => {
      const seed = file(
        '9988_seeded_parent.sql',
        `create table synth.teams (id uuid primary key default gen_random_uuid(), name text not null);
         insert into synth.teams (name) values ('one');
         alter table synth.notes add column team_id uuid references synth.teams on delete cascade;
         update synth.notes set team_id = (select id from synth.teams) where note = 'old4';`,
      );
      // An update of the row from a primary without the new column leaves that column as it is. This
      // session makes one, open until the purge waits for it.
      const copy = postgres(pair().b.url('erp', 'migrator'), { max: 1, prepare: false });
      let change: Promise<unknown> | undefined;
      const migrateFn: Migrate = async (o) => {
        const result = await migrate(o);
        if (change) return result;
        await new Promise<void>((updated, failed) => {
          change = copy.begin(async (tx) => {
            await tx`update synth.notes set note = note where note = 'old4'`;
            updated();
            await waitFor(
              async () =>
                (
                  await query(
                    'b',
                    `select 1 from pg_stat_activity
                      where application_name = 'erp-standby-migrate' and wait_event_type = 'Lock'`,
                  )
                ).length > 0,
              { timeoutMs: COPY_MS, intervalMs: 20, label: 'the purge to wait for the row' },
            );
          });
          change.catch(failed);
        });
        return result;
      };
      try {
        const r = await run(seed, { migrateFn });
        await change;
        expect(r.code, r.lines.join('\n')).toBe(0);
        expect(r.last).toBe(OK);
        await settled();
        const kept = await query('b', `select team_id from synth.notes where note = 'old4'`);
        expect(kept).toHaveLength(1);
        expect(kept[0]?.team_id).not.toBeNull();
      } finally {
        await copy.end({ timeout: 1 });
      }
    },
    CASE_MS,
  );

  it(
    'finishes a run whose second file failed, and standby:resume names the command',
    async () => {
      const good = file(
        '9983_good.sql',
        `insert into synth.kinds (code, label) values ('half', 'kept until the next run');`,
      );
      const seed = `insert into synth.kinds (code, label) values ('later', 'x');`;
      const failed = await run([...good, ...file('9984_bad.sql', `${seed} select 1 / 0;`)]);
      expect(failed.code).toBe(1);
      expect(failed.last).toMatch(/^standby:migrate failed at the standbys: division by zero; run/);
      expect(await mark()).toEqual({ phase: 'migrating', files: [] });
      expect(await enabled()).toBe(true);
      expect(await query('b', `select 1 from synth.kinds where code = 'half'`)).toHaveLength(1);

      const lines: string[] = [];
      await standbyResume(config(), { log: (l: string) => lines.push(l) });
      expect(lines.at(-1)).toMatch(/run pnpm standby:migrate to finish it$/);

      const r = await run([...good, ...file('9984_bad.sql', seed)]);
      expect(r.code, r.lines.join('\n')).toBe(0);
      expect(r.last).toBe(OK);
      await settled();
      const both = await query('b', `select 1 from synth.kinds where code in ('half', 'later')`);
      expect(both).toHaveLength(2);
    },
    CASE_MS,
  );

  it(
    'finishes a run whose purge failed and one whose primaries failed',
    async () => {
      const seed = file(
        '9985_purge_fails.sql',
        `insert into synth.kinds (code, label) values ('purge', 'x');`,
      );
      await query(
        'b',
        `create function synth.no() returns trigger language plpgsql as
           $$ begin raise exception 'refused by a guard'; end $$;
         create trigger no before delete on synth.kinds for each row execute function synth.no()`,
      );
      const refused = await run(seed);
      expect(refused.code).toBe(1);
      expect(refused.last).toMatch(
        /^standby:migrate failed at the seed rows of the standbys: the seed rows of synth\.kinds on the standby could not be deleted: refused by a guard/,
      );
      expect(await mark()).toEqual({ phase: 'migrating', files: [] });
      expect(await enabled()).toBe(true);
      expect(await query('a', `select 1 from synth.kinds where code = 'purge'`)).toHaveLength(0);
      await query('b', 'drop trigger no on synth.kinds; drop function synth.no()');

      const primaryUrl = pair().primaryEnv.MIGRATOR_TENANT_DATABASE_URL;
      const failing: Migrate = async (o) => {
        if (o?.env?.MIGRATOR_TENANT_DATABASE_URL === primaryUrl) throw new Error('primaries down');
        return migrate(o);
      };
      const stopped = await run(seed, { migrateFn: failing });
      expect(stopped.code).toBe(1);
      expect(stopped.last).toBe(
        'standby:migrate failed at the primaries: primaries down; run pnpm standby:migrate again ' +
          'and do not switch over before: the standby (main) lacks rows that its applied files seed',
      );
      expect(await mark()).toEqual({ phase: 'purged', files: ['tenant/9985_purge_fails.sql'] });
      expect(await enabled()).toBe(true);
      expect(await query('b', `select 1 from synth.kinds where code = 'purge'`)).toHaveLength(0);

      const r = await run(seed);
      expect(r.code, r.lines.join('\n')).toBe(0);
      expect(r.last).toBe(OK);
      await settled();
      expect(await query('b', `select 1 from synth.kinds where code = 'purge'`)).toHaveLength(1);
    },
    CASE_MS,
  );

  it(
    'needs STANDBY_SOURCE_URLS only for the purge, and that it is the primary',
    async () => {
      const without = env({ STANDBY_SOURCE_URLS: '' });
      const idle = await run([], { vars: without });
      expect(idle.code, idle.lines.join('\n')).toBe(0);
      expect(idle.last).toBe(OK);
      expect(await mark()).toBeNull();

      const seed = file(
        '9986_no_source.sql',
        `insert into synth.kinds (code, label) values ('source', 'x');`,
      );
      const stopped = await run(seed, { vars: without });
      expect(stopped.code).toBe(1);
      expect(stopped.last).toMatch(/at the seed rows of the standbys: STANDBY_SOURCE_URLS has no/);
      expect(await query('a', `select 1 from synth.kinds where code = 'source'`)).toHaveLength(0);

      const wrong = env({ STANDBY_SOURCE_URLS: `main=${pair().b.url('erp', 'replicator')}` });
      const refused = await run(seed, { vars: wrong });
      expect(refused.code).toBe(1);
      expect(refused.last).toMatch(/of STANDBY_SOURCE_URLS does not reach the primary's database/);
      expect(await mark()).toEqual({ phase: 'migrating', files: [] });

      const r = await run(seed);
      expect(r.code, r.lines.join('\n')).toBe(0);
      await settled();
    },
    CASE_MS,
  );

  it(
    'compares transaction ids across a wraparound',
    async () => {
      const start = 2n ** 33n - 3n;
      const since = (xid: string) => sinceBoundary(`'${xid}'::xid`, String(start));
      const [row] = await query(
        'b',
        `select ${since('4294967292')} as before, ${since('4294967293')} as at,
                ${since('4294967295')} as after, ${since('5')} as wrapped,
                ${since('2147483600')} as far, ${since('2147483700')} as old`,
      );
      expect({ ...row }).toEqual({
        before: false,
        at: true,
        after: true,
        wrapped: true,
        far: true,
        old: false,
      });
    },
    CASE_MS,
  );
});

describe('a seed row the standby refuses to delete', () => {
  it(
    'stops before the primaries; standby:init --rebuild and a further run end equal',
    async () => {
      const seed = file(
        '9987_published_template.sql',
        `insert into platform.templates (id, key, name) values ('${randomUUID()}', 'seeded', 'x');
         insert into platform.template_versions (template_id, version, status, doc)
           select id, 1, 'published', '{}' from platform.templates where key = 'seeded';
         create table synth.fresh (name text primary key);
         insert into synth.fresh values ('one');`,
      );
      const refused = await run(seed);
      expect(refused.code).toBe(1);
      expect(refused.last).toMatch(
        /seed rows of platform\.template_versions .* published .*standby:init --names main --rebuild/,
      );
      expect(await enabled()).toBe(true);
      await standbyInit(config(), { rebuild: true, log: () => {}, timeoutMs: COPY_MS });
      expect(await mark()).toBeNull();
      const r = await run(seed);
      expect(r.code, r.lines.join('\n')).toBe(0);
      expect(r.last).toBe(OK);
      await expectEqual();
      expect(await query('b', 'select 1 from platform.template_versions')).toHaveLength(1);
      expect(await query('b', 'select 1 from synth.fresh')).toHaveLength(1);
    },
    CASE_MS,
  );
});

describe('the migrations of the repository', () => {
  it(
    'all reach a pair that already streams, seed rows included',
    async () => {
      const [a, b] = await Promise.all([startCluster(), startCluster()]);
      await Promise.all([a.createDatabase('erp'), b.createDatabase('erp')]);
      other = {
        a,
        b,
        primaryEnv: envOf(a),
        standbyVars: {
          STANDBY_URLS: `main=${b.url('erp', 'migrator')}`,
          STANDBY_REPLICATOR_URLS: `main=${b.url('erp', 'replicator')}`,
          STANDBY_SOURCE_URLS: `main=${a.url('erp', 'replicator')}`,
        },
      };
      // What `standby:init` needs: the schemas, platform.tenants, the standby's own tables and, since
      // T12HS15c, the record of which role holds the staff rights (tenant/0000).
      const migrationsDir = join(dir, 'first');
      cpSync(defaultMigrationsDir, migrationsDir, {
        recursive: true,
        filter: (path) => !path.endsWith('.sql') || /000[012]_|_standby\.sql$/.test(path),
      });
      const log = () => {};
      await Promise.all([a, b].map((c) => migrate({ env: envOf(c), migrationsDir, log })));
      await standbyInit(config(), { log, timeoutMs: COPY_MS });
      const r = await run([]);
      expect(r.code, r.lines.join('\n')).toBe(0);
      expect(r.last).toBe(OK);
      expect(r.lines.join('\n')).toMatch(
        /deleted on the standby \(.*platform\.reserved_subdomains/,
      );
      await expectEqual();
      const [{ n }] = await query('b', 'select count(*)::int as n from meta.schema_migrations');
      const files = ['platform', 'tenant'].flatMap((kind) =>
        readdirSync(join(defaultMigrationsDir, kind)).filter((f) => f.endsWith('.sql')),
      );
      expect(n).toBe(files.length);
      await Promise.all([a.stop(), b.stop()]);
    },
    CASE_MS,
  );
});
