// probeIsolation (docs/design/part-11.md 2.22 and 4.2): the clean test databases give no
// defect for any role; then every defect kind is planted in a scratch schema `tenant_selftest`
// and with scratch roles, and each is reported with its code and where. After every probe no
// pooled connection keeps a tenant setting and the planted objects are unchanged.
//
// What the file reads is the cluster's, so two things are kept out of it (TFX1S05): a second
// run of this same file (another `pnpm test` on the cluster) waits for this one to end, as the
// clean databases are only clean without the other's planted schema; and the snapshot compares
// the roles this run owns (the app roles of `pnpm db:setup` and the scratch roles of PREFIX), not
// every `erp_*` role, since other files make and drop roles of their own (tools/backup/test).
//
// The defects are planted in a copy of the planted database's own (TVSP2S06c), so no shared
// database ever names a scratch role: a capture of a restore test (tools/tenant-restore/capture.ts)
// copied the planted table with its owner and grants, and then the role could not be dropped here,
// or was missing there when the capture was restored.
import postgres from 'postgres';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import type { DbRole, SqlRunner } from '../src/contract.ts';
import { DATABASE_ROLES } from '../src/hosts/database-roles.ts';
import { newId } from '../src/id.ts';
import { type IsolationProbeOptions, type IsolationReport, probeIsolation } from '../src/index.ts';
import { endTenantPools, tenantPool } from '../src/tenant-db.ts';
import { tenantDatabases, unsafeDbEnv } from '../src/testing.ts';
import { SCRATCH_TIMEOUT_MS, type ScratchDb, scratchDatabases } from './dated/scratch.ts';

const SCHEMA = 'tenant_selftest';
const ROLES: DbRole[] = ['admin', 'client', 'migrator'];
const databases = tenantDatabases();
// Under `pnpm test:split` the defects go into `b` only; `main` must stay clean.
const planted = databases.at(-1) ?? databases[0];
if (!planted) throw new Error('no tenant database is configured');
const others = databases.filter((d) => d.id !== planted.id);
// Roles are shared by the cluster: the prefix names the databases of this run, so a run of
// `pnpm test` and one of `pnpm test:split` never drop each other's roles. Never `erp_`.
const PREFIX = `isoprobe_${databases[0]?.name ?? 'x'}_`.slice(0, 40);
const scratch = {
  bypass: `${PREFIX}bypass`,
  member: `${PREFIX}member`,
  group: `${PREFIX}group`,
  owner: `${PREFIX}owner`,
  client: `${PREFIX}client`,
  backup: `${PREFIX}backup`,
};
/** The app roles `pnpm db:setup` makes (tools/db/lib.mjs): the ones the snapshot compares. */
const SETUP_ROLES = ['erp_admin', 'erp_client', 'erp_dispatch', 'erp_migrator', 'erp_ops'];
const SNAPSHOT_ROLES = `(r.rolname in (${SETUP_ROLES.map((n) => `'${n}'`).join(', ')})
  or left(r.rolname, ${PREFIX.length}) = '${PREFIX}')`;
/** Held from the first hook to the last: a second run of this file waits for it to be released. */
const FILE_LOCK = `hashtextextended('packages/db/test/isolation-probe.test.ts', 0)`;
const POLICY = `tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid`;
const LEAKY_ROW = { tenantId: newId(), id: newId() };
// T11AS09: the grants of tenancy §1.5 on the objects of part 11 are planted for the real client
// role, so on a scratch database of its own (a copy of the global setup's template), never on the
// shared test databases, whose grants other files read at the same time.
const scratchDbs = scratchDatabases('erp_isoprobe_t11a_');
/** The copy of the planted database that holds the defects; none until they are planted. */
const PLANTED_PREFIX = 'erp_isoprobe_defects_';
const plantedDbs = scratchDatabases(PLANTED_PREFIX);
let plantedIn: ScratchDb | undefined;

/** The variables `env` with the planted database's URLs naming its copy, once there is one. */
function withPlanted(env: Record<string, string | undefined>): Record<string, string | undefined> {
  if (!plantedIn) return env;
  const suffix = planted?.id === 'main' ? '' : `_${planted?.id.toUpperCase()}`;
  const out = { ...env };
  for (const role of ['ADMIN', 'CLIENT', 'MIGRATOR']) {
    const name = `${role}_TENANT_DATABASE_URL${suffix}`;
    const value = env[name];
    // `unsafeDbEnv` gives the superuser's URLs under the client's names only.
    if (!value) continue;
    const url = new URL(value);
    url.pathname = `/${plantedIn.name}`;
    out[name] = url.toString();
  }
  return out;
}

/** Runs `fn` on one connection of the migrator to a scratch database. */
async function asMigrator(db: ScratchDb, fn: (c: SqlRunner) => Promise<void>): Promise<void> {
  const sql = db.connect('migrator');
  await fn({ query: async (text) => (await sql.unsafe(text)).map((row) => ({ ...row })) as never });
}

/** One statement per call as the local superuser, on one tenant database of this run. */
async function asSuperuser<T = Record<string, unknown>>(databaseId: string, statements: string[]) {
  const env = withPlanted(unsafeDbEnv('superuser'));
  const name =
    databaseId === 'main'
      ? 'CLIENT_TENANT_DATABASE_URL'
      : `CLIENT_TENANT_DATABASE_URL_${databaseId.toUpperCase()}`;
  const sql = postgres(env[name] ?? '', { max: 1, onnotice: () => {} });
  const results: T[][] = [];
  try {
    for (const statement of statements) {
      results.push((await sql.unsafe(statement)).map((row) => ({ ...row })) as T[]);
    }
  } finally {
    await sql.end({ timeout: 5 });
  }
  return results;
}

/** Drops the scratch schema and every scratch role of this run, also those of a crashed run. */
async function dropScratch(): Promise<void> {
  let roles: string[] = [];
  // The copy a crashed run left still names its roles. Only this file makes such a database, and
  // only the run that holds FILE_LOCK names roles of PREFIX, so one that does is not in use.
  const [left = []] = await asSuperuser<{ name: string }>(databases[0]?.id ?? 'main', [
    `select distinct d.datname::text as name from pg_shdepend s
       join pg_database d on d.oid = s.dbid
       join pg_roles r on s.refclassid = 'pg_authid'::regclass and r.oid = s.refobjid
      where left(d.datname, ${PLANTED_PREFIX.length}) = '${PLANTED_PREFIX}'
        and left(r.rolname, ${PREFIX.length}) = '${PREFIX}'
        and d.datname <> '${plantedIn?.name ?? ''}'`,
  ]);
  await asSuperuser(
    databases[0]?.id ?? 'main',
    left.map((d) => `drop database if exists "${d.name}" with (force)`),
  );
  for (const db of databases) {
    const [, found = []] = await asSuperuser<{ name: string }>(db.id, [
      `drop schema if exists ${SCHEMA} cascade`,
      `select rolname::text as name from pg_roles where left(rolname, ${PREFIX.length}) = '${PREFIX}'`,
    ]);
    roles = found.map((r) => r.name);
    await asSuperuser(
      db.id,
      roles.map((r) => `drop owned by "${r}"`),
    );
  }
  await asSuperuser(
    databases[0]?.id ?? 'main',
    roles.map((r) => `drop role if exists "${r}"`),
  );
}

type Snapshot = Record<string, unknown>;

/** The scratch objects as the superuser sees them, in every database of this run. */
async function snapshot(): Promise<Snapshot> {
  const out: Snapshot = {};
  for (const db of databases) {
    const [[catalog] = []] = await asSuperuser(db.id, [
      `select
         (select count(*)::int from pg_class c join pg_namespace n on n.oid = c.relnamespace
           where n.nspname = '${SCHEMA}') as relations,
         (select count(*)::int from pg_policy p join pg_class c on c.oid = p.polrelid
            join pg_namespace n on n.oid = c.relnamespace where n.nspname = '${SCHEMA}') as policies,
         (select coalesce(string_agg(c.relname || ':' || c.relowner::regrole::text || ':'
                   || coalesce(c.relacl::text, '') || ':' || c.relrowsecurity || c.relforcerowsecurity,
                   ';' order by c.relname), '')
            from pg_class c join pg_namespace n on n.oid = c.relnamespace
           where n.nspname = '${SCHEMA}') as acl,
         (select count(*)::int from pg_roles where left(rolname, ${PREFIX.length}) = '${PREFIX}') as roles,
         (select count(*)::int from pg_auth_members m join pg_roles r on r.oid = m.member
           where left(r.rolname, ${PREFIX.length}) = '${PREFIX}') as memberships,
         (select count(*)::int from pg_db_role_setting s
           where s.setdatabase in (0, (select oid from pg_database where datname = current_database()))
             and (s.setrole = 0 or s.setrole in (select r.oid from pg_roles r where ${SNAPSHOT_ROLES})))
           as role_settings,
         (select string_agg(r.rolname || r.rolbypassrls || r.rolsuper, ',' order by r.rolname)
            from pg_roles r where r.rolname ~ '^erp_' and ${SNAPSHOT_ROLES}) as app_roles`,
    ]);
    const relations = Number((catalog as { relations?: number } | undefined)?.relations ?? 0);
    const [rows = []] =
      relations > 0 && db.id === planted?.id
        ? await asSuperuser(db.id, [
            `select tenant_id::text, id::text from ${SCHEMA}.leaky order by 1, 2`,
          ])
        : [[]];
    out[db.id] = { catalog, rows };
  }
  return out;
}

let before: Snapshot = {};

/** Runs the probe, then checks that it left no tenant setting and changed nothing. */
async function probe(opts: IsolationProbeOptions = {}): Promise<IsolationReport> {
  const env = withPlanted(process.env);
  const report = await probeIsolation({ env, ...opts });
  const role = opts.role ?? 'admin';
  for (const db of report.databases) {
    const settings = await Promise.all(
      Array.from({ length: 10 }, () =>
        tenantPool(db.id, role, env).unsafe<{ t: string | null }[]>(
          "select current_setting('app.tenant_id', true) as t, pg_sleep(0.05)",
        ),
      ),
    );
    expect(settings.flat().map((r) => r.t ?? '')).toEqual(settings.map(() => ''));
  }
  expect(await snapshot()).toEqual(before);
  return report;
}

// The defects planted in `tenant_selftest`, as `pairs` lists them.
const r = (code: string, t: string) => `${code} ${SCHEMA}.${t} -`;
const RELATION_DEFECTS = [
  r('not_table', 'a_view'),
  r('rls_off', 'rls_off'),
  r('rls_not_forced', 'not_forced'),
  r('policy_count', 'two_policies'),
  r('policy_text', 'bad_name'),
  r('policy_text', 'bad_using'),
  r('first_key', 'bad_key'),
  r('policy_text', 'leaky'),
  r('rows_visible', 'leaky'),
].sort();

const pairs = (report: IsolationReport, id: string): string[] =>
  (report.databases.find((d) => d.id === id)?.defects ?? [])
    .map((d) => `${d.code} ${d.relation ?? '-'} ${d.role ?? '-'}`)
    .sort();

/** The connection that holds FILE_LOCK for as long as this file runs. */
let lockHolder: postgres.Sql | undefined;
/** Set once FILE_LOCK is held: until then the scratch objects are another run's, not this one's. */
let locked = false;

beforeAll(async () => {
  const env = unsafeDbEnv('superuser');
  lockHolder = postgres(env.CLIENT_TENANT_DATABASE_URL ?? '', { max: 1, onnotice: () => {} });
  // Waits until a run of this file elsewhere on the cluster has dropped its scratch objects.
  await lockHolder.unsafe(`select pg_advisory_lock(${FILE_LOCK})`);
  locked = true;
  await dropScratch();
  before = await snapshot();
});
afterAll(async () => {
  // A run whose wait for the lock failed must not drop the scratch objects of the run holding it.
  try {
    if (locked) await dropScratch();
  } finally {
    if (locked) await lockHolder?.unsafe(`select pg_advisory_unlock(${FILE_LOCK})`);
    await lockHolder?.end({ timeout: 5 });
  }
});

// `probe` fills the product pool of a role in every tenant database (10 connections each). A
// shared worker would keep up to 60 of them idle for 20 s, which under `pnpm test:split` brought
// the server to its 100 connections (TS6A merge of main): each case ends the pools it checked.
afterEach(async () => {
  await endTenantPools();
});

describe('probeIsolation on the clean test databases (runs before anything is planted)', () => {
  it.each(ROLES)('finds no defect as %s with the defaults', async (role) => {
    const report = await probe({ role });
    expect(report.ok).toBe(true);
    expect(report.databases.map((d) => d.id).sort()).toEqual(databases.map((d) => d.id).sort());
    for (const db of report.databases) {
      expect(db.relations, db.id).toBeGreaterThan(0);
      expect(db.defects, db.id).toEqual([]);
    }
    expect(new Date(report.checkedAt).toISOString()).toBe(report.checkedAt);
    expect(report.durationMs).toBeGreaterThanOrEqual(0);
  });

  it('probes only the databases it is given', async () => {
    const report = await probe({ role: 'admin', databaseIds: [planted.id] });
    expect(report.databases.map((d) => d.id)).toEqual([planted.id]);
  });
});

describe('probeIsolation reports each planted defect', () => {
  beforeAll(async () => {
    plantedIn = await plantedDbs.createMigrated();
    const protect = (t: string) => `select tenant_fn.protect('${SCHEMA}.${t}')`;
    const table = (t: string, key = 'tenant_id, id') =>
      `create table ${SCHEMA}.${t} (tenant_id uuid not null, id uuid not null, primary key (${key}))`;
    const policy = (t: string, name: string, using: string, check: string) =>
      `create policy ${name} on ${SCHEMA}.${t} for all to public using (${using}) with check (${check})`;
    await asMigrator(plantedIn, async (c) => {
      for (const statement of [
        `create schema ${SCHEMA}`,
        table('clean'),
        protect('clean'),
        // not_table
        `create view ${SCHEMA}.a_view as select * from ${SCHEMA}.clean`,
        // rls_off: forced, with the right policy, but not enabled
        table('rls_off'),
        policy('rls_off', 'tenant_isolation', POLICY, POLICY),
        `alter table ${SCHEMA}.rls_off force row level security`,
        // rls_not_forced: enabled, with the right policy, but not forced
        table('not_forced'),
        policy('not_forced', 'tenant_isolation', POLICY, POLICY),
        `alter table ${SCHEMA}.not_forced enable row level security`,
        // policy_count: a second policy
        table('two_policies'),
        protect('two_policies'),
        policy('two_policies', 'second', 'false', 'false'),
        // policy_text: another name, and another USING expression
        table('bad_name'),
        `alter table ${SCHEMA}.bad_name enable row level security`,
        `alter table ${SCHEMA}.bad_name force row level security`,
        policy('bad_name', 'tenant_rule', POLICY, POLICY),
        table('bad_using'),
        `alter table ${SCHEMA}.bad_using enable row level security`,
        `alter table ${SCHEMA}.bad_using force row level security`,
        policy('bad_using', 'tenant_isolation', 'tenant_id is null', POLICY),
        // first_key
        table('bad_key', 'id, tenant_id'),
        protect('bad_key'),
        // rows_visible: protected-looking, but the policy lets every row through
        table('leaky'),
        `alter table ${SCHEMA}.leaky enable row level security`,
        `alter table ${SCHEMA}.leaky force row level security`,
        policy('leaky', 'tenant_isolation', 'true', 'true'),
        `insert into ${SCHEMA}.leaky values ('${LEAKY_ROW.tenantId}', '${LEAKY_ROW.id}')`,
        // role_owns: a sound table handed to a scratch role below
        table('owned'),
        protect('owned'),
      ]) {
        await c.query(statement);
      }
    });
    await asSuperuser(planted.id, [
      `create role ${scratch.bypass} nologin bypassrls`,
      `create role ${scratch.group} nologin`,
      `create role ${scratch.member} nologin`,
      `grant ${scratch.group} to ${scratch.member}`,
      `create role ${scratch.owner} nologin`,
      `alter table ${SCHEMA}.owned owner to ${scratch.owner}`,
      `create role ${scratch.client} nologin`,
      `grant truncate on ${SCHEMA}.clean to ${scratch.client}`,
    ]);
    before = await snapshot();
  });

  it('reports every relation defect with its code and relation, as migrator', async () => {
    const report = await probe({ role: 'migrator', schemas: [SCHEMA] });
    expect(report.ok).toBe(false);
    const db = report.databases.find((d) => d.id === planted.id);
    expect(db?.relations).toBe(10);
    expect(pairs(report, planted.id)).toEqual(RELATION_DEFECTS);
    for (const d of db?.defects ?? []) expect(d.detail).toMatch(/^\S.*\.$/);
    for (const other of others) {
      expect(report.databases.find((d) => d.id === other.id)).toEqual({
        id: other.id,
        relations: 0,
        defects: [],
      });
    }
  });

  it('examines every tenant* schema by default, so the scratch schema is found without naming it', async () => {
    const scoped = await probe({ role: 'migrator', schemas: [SCHEMA] });
    const report = await probe({ role: 'migrator' });
    expect(pairs(report, planted.id)).toEqual(RELATION_DEFECTS);
    const db = report.databases.find((d) => d.id === planted.id);
    const scratchOnly = scoped.databases.find((d) => d.id === planted.id);
    // The scratch relations come on top of those of tenant, tenant_part, tenant_time, ...
    expect(db?.relations).toBeGreaterThan(scratchOnly?.relations ?? 0);
    for (const other of others) {
      expect(report.databases.find((d) => d.id === other.id)?.defects).toEqual([]);
    }
  });

  it('reads no row it may not see: as admin and client the scratch schema is not readable', async () => {
    for (const role of ['admin', 'client'] as const) {
      const report = await probe({ role, schemas: [SCHEMA] });
      const codes = pairs(report, planted.id);
      expect(
        codes.filter((p) => p.startsWith('rows_visible')),
        role,
      ).toEqual([]);
      expect(codes, role).toContain(`not_table ${SCHEMA}.a_view -`);
      expect(codes, role).toContain(`first_key ${SCHEMA}.bad_key -`);
    }
  });

  it('reports role attributes, ownership and forbidden client privileges of the given roles', async () => {
    const report = await probe({
      role: 'migrator',
      schemas: [],
      appRoles: [scratch.bypass, scratch.member, scratch.owner],
      clientRole: scratch.client,
    });
    expect(report.ok).toBe(false);
    expect(pairs(report, planted.id)).toEqual(
      [
        `client_privilege ${SCHEMA}.clean ${scratch.client}`,
        `role_attribute - ${scratch.bypass}`,
        `role_attribute - ${scratch.member}`,
        `role_owns ${SCHEMA}.owned ${scratch.owner}`,
      ].sort(),
    );
    const defects = report.databases.find((d) => d.id === planted.id)?.defects ?? [];
    expect(defects.find((d) => d.role === scratch.bypass)?.detail).toContain('BYPASSRLS');
    expect(defects.find((d) => d.role === scratch.member)?.detail).toContain(scratch.group);
    expect(defects.find((d) => d.code === 'client_privilege')?.detail).toContain('TRUNCATE');
    // Roles belong to the cluster; ownership and grants belong to one database.
    for (const other of others) {
      expect(pairs(report, other.id)).toEqual(
        [`role_attribute - ${scratch.bypass}`, `role_attribute - ${scratch.member}`].sort(),
      );
    }
  });

  it('compares a role that has a line of its own, as the backup role has, with exactly that line', async () => {
    const line = DATABASE_ROLES.find((role) => role.bypassRls);
    if (!line) throw new Error('no role with a line of its own');
    expect(line).toMatchObject({ name: 'erp_backup', memberOf: ['pg_read_all_data'] });
    // Under a scratch name: a real one would be seen by every other test of the cluster.
    const name = scratch.backup;
    await asSuperuser(planted.id, [
      `create role ${name} login bypassrls`,
      `grant pg_read_all_data to ${name}`,
    ]);
    before = await snapshot();
    const defects = async (more: Partial<IsolationProbeOptions> = {}) => {
      const report = await probe({
        role: 'migrator',
        databaseIds: [planted.id],
        schemas: [],
        appRoles: [name],
        roleLines: [{ ...line, name }],
        ...more,
      });
      expect(report.ok).toBe(report.databases.every((d) => d.defects.length === 0));
      return (report.databases[0]?.defects ?? []).map((d) => [d.code, d.role, d.detail]);
    };
    expect(await defects()).toEqual([]);
    // Without its line it is judged as every other role.
    const strict = [
      ['role_attribute', name, `Role ${name} has BYPASSRLS (§1.1).`],
      [
        'role_attribute',
        name,
        `Role ${name} is a member of role pg_read_all_data, and an app role is a member of no role (§1.1).`,
      ],
    ];
    expect(await defects({ roleLines: [] })).toEqual(strict);
    expect(await defects({ roleLines: [{ ...line, name: scratch.group }] })).toEqual(strict);

    // One thing more, or one less, than the line says.
    for (const [change, undo, code, detail] of [
      [
        `alter role ${name} createrole`,
        `alter role ${name} nocreaterole`,
        'role_attribute',
        'has CREATEROLE',
      ],
      [
        `alter role ${name} createdb`,
        `alter role ${name} nocreatedb`,
        'role_attribute',
        'has CREATEDB',
      ],
      [
        `alter role ${name} replication`,
        `alter role ${name} noreplication`,
        'role_attribute',
        'has REPLICATION',
      ],
      [
        `alter role ${name} superuser`,
        `alter role ${name} nosuperuser`,
        'role_attribute',
        'is a superuser',
      ],
      [
        `alter role ${name} nobypassrls`,
        `alter role ${name} bypassrls`,
        'role_attribute',
        'lacks BYPASSRLS',
      ],
      [
        `grant ${scratch.group} to ${name}`,
        `revoke ${scratch.group} from ${name}`,
        'role_attribute',
        `is a member of role ${scratch.group}`,
      ],
      [
        `revoke pg_read_all_data from ${name}`,
        `grant pg_read_all_data to ${name}`,
        'role_attribute',
        'is no member of role pg_read_all_data',
      ],
      [
        `alter table ${SCHEMA}.owned owner to ${name}`,
        `alter table ${SCHEMA}.owned owner to ${scratch.owner}`,
        'role_owns',
        'owns 2 objects',
      ],
    ] as const) {
      await asSuperuser(planted.id, [change]);
      before = await snapshot();
      const found = await defects();
      expect(
        found.map(([c, role]) => [c, role]),
        change,
      ).toContainEqual([code, name]);
      expect(found.map((d) => d[2]).join(' '), change).toContain(detail);
      await asSuperuser(planted.id, [undo]);
      before = await snapshot();
    }
    expect(await defects()).toEqual([]);
    // By default the one line is that of `erp_backup`; the owner role of a hosted project has none.
    await asSuperuser(planted.id, [`drop owned by ${name}`, `drop role ${name}`]);
    before = await snapshot();
  });

  it('finds no defect in schema tenant with the default roles (scratch roles are not app roles)', async () => {
    const report = await probe({
      role: 'admin',
      schemas: ['tenant'],
    });
    expect(report.ok).toBe(true);
  });
});

describe('probeIsolation reports the grants tenancy §1.5 forbids on the objects of part 11 (T11A)', () => {
  it(
    'reports no defect for SELECT held on tenant.audit_log and tenant.audit_log_v2 (migration 1220, T12GS03a)',
    async () => {
      const db = await scratchDbs.createMigrated();
      const held = db.psql(
        `select string_agg(c.relname || ':' || a.privilege_type, ',' order by 1)
           from pg_class c join pg_namespace n on n.oid = c.relnamespace,
                aclexplode(c.relacl) a join pg_roles r on r.oid = a.grantee
          where n.nspname = 'tenant' and c.relname in ('audit_log', 'audit_log_v2')
            and r.rolname = 'erp_client'`,
      );
      expect(held).toBe(
        'audit_log:INSERT,audit_log:SELECT,audit_log_v2:INSERT,audit_log_v2:SELECT',
      );
      const report = await probeIsolation({ role: 'migrator', env: db.env, databaseIds: ['main'] });
      expect(report.databases.map((d) => d.defects)).toEqual([[]]);
      expect(report.ok).toBe(true);
    },
    SCRATCH_TIMEOUT_MS,
  );

  it(
    'reports more than SELECT and INSERT on tenant.audit_log_v2, any grant in schema tenant_time and anything but SELECT on lifecycle.settings to erp_client; a clean copy gives no defect',
    async () => {
      const db = await scratchDbs.createMigrated();
      const opts: IsolationProbeOptions = { role: 'migrator', env: db.env, databaseIds: ['main'] };
      const clean = await probeIsolation(opts);
      expect(clean.databases.map((d) => d.defects)).toEqual([[]]);
      expect(clean.databases[0]?.relations).toBeGreaterThan(70);
      expect(clean.ok).toBe(true);

      const dayPart = db.psql(
        `select c.oid::regclass::text from pg_inherits i join pg_class c on c.oid = i.inhrelid
          where i.inhparent = 'tenant.outbox_v2'::regclass and c.relname like 'outbox\\_v2\\_d%'
          order by 1 limit 1`,
      );
      expect(dayPart).toMatch(/^tenant_time\.outbox_v2_d\d{8}$/);
      // What the contract allows (SELECT and INSERT on audit_log_v2, SELECT on lifecycle.settings) is held
      // already and stays unreported; each grant below breaks one clause of §1.5.
      for (const statement of [
        'grant update on tenant.audit_log_v2 to erp_client',
        'grant usage on schema tenant_time to erp_client',
        'grant select on tenant_time.audit_log_v2_default to erp_client',
        `grant delete on ${dayPart} to erp_client`,
        'grant insert, update on lifecycle.settings to erp_client',
      ]) {
        db.psql(statement);
      }
      const report = await probeIsolation(opts);
      expect(report.ok).toBe(false);
      const found = (report.databases[0]?.defects ?? []).map((d) => ({
        code: d.code,
        relation: d.relation,
        role: d.role,
        rule: d.detail.replace(/^.*tenancy §1\.5 says /, ''),
        what: d.detail.replace(/^Role erp_client holds (\w+) on (.+?), and .*$/, '$1 $2'),
      }));
      const want = (what: string, relation: string, rule: string) => ({
        code: 'client_privilege',
        relation,
        role: 'erp_client',
        rule: `${rule}.`,
        what,
      });
      const sortKey = (d: { what: string }) => d.what;
      expect(found.sort((x, y) => sortKey(x).localeCompare(sortKey(y)))).toEqual(
        [
          want(
            'UPDATE tenant.audit_log_v2',
            'tenant.audit_log_v2',
            'nothing but SELECT and INSERT on tenant.audit_log_v2',
          ),
          want('USAGE schema tenant_time', 'tenant_time', 'nothing in schema tenant_time'),
          want(
            'SELECT tenant_time.audit_log_v2_default',
            'tenant_time.audit_log_v2_default',
            'nothing in schema tenant_time',
          ),
          want(`DELETE ${dayPart}`, dayPart, 'nothing in schema tenant_time'),
          want(
            'INSERT lifecycle.settings',
            'lifecycle.settings',
            'nothing but SELECT on lifecycle.settings',
          ),
          want(
            'UPDATE lifecycle.settings',
            'lifecycle.settings',
            'nothing but SELECT on lifecycle.settings',
          ),
        ].sort((x, y) => sortKey(x).localeCompare(sortKey(y))),
      );
    },
    SCRATCH_TIMEOUT_MS,
  );
});
