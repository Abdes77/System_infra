// A database made by `createDatabase` is like an ordinary tenant database (TS6BS12; Q30.29,
// docs/design/part-30.md 5.2): the same privileges for every role, the same owners and structure,
// today's layouts, its own id, and a wrong routing refused. The same cases run over one database
// of the host `local` and one of the Neon stand-in. The measure is `erp_multi_a`, `main` of target
// `multi`, which the global setup migrates: like a created database it holds the tenant files
// only. It is read and never written. A slow test: ERP_SLOW_TESTS=1.
import { readFileSync } from 'node:fs';
import type postgres from 'postgres';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { type Change, DatabaseMismatchError } from '../../src/contract.ts';
import { DATABASE_ROLES } from '../../src/hosts/roles.ts';
import { newId } from '../../src/id.ts';
import { defaultMigrationsDir, readMigrationFiles } from '../../src/migrate.ts';
import { resetRegistryCaches } from '../../src/registry.ts';
import { setCredential, setDatabase } from '../../src/registry-write.ts';
import { loadKeyRings } from '../../src/seal.ts';
import { endTenantPools, tenantDbFor } from '../../src/tenant-db.ts';
import { commitChange } from '../../src/write-path.ts';
import { on, openScene, type Scene, superuserUrl } from './support.ts';

const HOOK_MS = 180_000;
const CASE_MS = 60_000;
const MAIN = 'erp_multi_a';
const HOSTS = ['local', 'neon'] as const;
type Host = (typeof HOSTS)[number];
type Queryable = Pick<postgres.Sql, 'unsafe'>;
const APP_ROLES = ['client', 'admin'] as const;

// ---------- what the frozen contract test asks, read from its file so that the two never drift ----------

const CONTRACT = readFileSync(new URL('../contract/client-role.test.ts', import.meta.url), 'utf8');

/** Its `PRIVILEGES` query, with the role's name as `$1`. */
const PRIVILEGES = (() => {
  const query = /const PRIVILEGES = `([^`]+)`;/.exec(CONTRACT)?.[1] ?? '';
  const parts = query.split(`'erp_client'`);
  if (parts.length !== 2) throw new Error('the contract test has another PRIVILEGES query');
  return parts.join('$1');
})();

/** Its `REFUSED` lists: statements of one transaction, of which the last must be refused. */
const REFUSED = (() => {
  const block = /const REFUSED: string\[\]\[\] = \[\n([\s\S]*?)\n\];/.exec(CONTRACT)?.[1] ?? '';
  return block.split('\n').map((line) => {
    const texts = [...line.matchAll(/(['`])(.*?)\1(?=, |\])/g)];
    // Nothing of the line may be left over: a list read only in part would prove less.
    if (texts.length === 0 || line !== `  [${texts.map((m) => m[0]).join(', ')}],`) {
      throw new Error('a REFUSED line of the contract test cannot be read');
    }
    return texts.map((m) => m[2] ?? '');
  });
})();

// ---------- a database as sorted lines, compared with those of main ----------

/** The parts of the dated tables are named by day or month, and each database began on its own day. */
const PERIOD = /_(?:y\d{4}m\d{2}|d\d{8}|\d{8})(?=_|\b)/g;
const SCHEMAS = `n.nspname !~ '^(pg_catalog|information_schema|pg_toast|pg_temp)'`;
/**
 * What other files of a run make in the databases of `multi` and take away again: the bookkeeping
 * schema of an online step (`meta_t_…`) and generated tables, of which a created database has none
 * (a case of its own).
 */
const OTHERS = /\b(?:meta_t_[0-9a-z]+|tenant\.rt_m_\w+)/;

const aclOf = (acl: string, fallback: string): string =>
  `(select coalesce(string_agg(a::text, ' ' order by a::text collate "C"), 'nobody')
      from unnest(coalesce(${acl}, ${fallback})) a)`;

/** One query per kind of fact, each answering lines `fact`. */
const FACTS = {
  schemas: `
    select format('%s owner=%s acl=%s', n.nspname, pg_get_userbyid(n.nspowner),
                  ${aclOf('n.nspacl', `acldefault('n', n.nspowner)`)}) as fact
      from pg_namespace n where ${SCHEMAS}`,
  relations: `
    select format('%s.%s kind=%s owner=%s rls=%s/%s part=%s acl=%s', n.nspname, c.relname, c.relkind,
                  pg_get_userbyid(c.relowner), c.relrowsecurity, c.relforcerowsecurity,
                  c.relispartition,
                  ${aclOf('c.relacl', `acldefault((case c.relkind when 'S' then 's' else 'r' end)::"char", c.relowner)`)}) as fact
      from pg_class c join pg_namespace n on n.oid = c.relnamespace
     where ${SCHEMAS} and c.relkind in ('r', 'p', 'v', 'm', 'f', 'S')`,
  columns: `
    select format('%s.%s.%s %s null=%s default=%s identity=%s generated=%s acl=%s', n.nspname,
                  c.relname, t.attname, format_type(t.atttypid, t.atttypmod), not t.attnotnull,
                  pg_get_expr(d.adbin, d.adrelid), t.attidentity, t.attgenerated, t.attacl) as fact
      from pg_attribute t join pg_class c on c.oid = t.attrelid
           join pg_namespace n on n.oid = c.relnamespace
           left join pg_attrdef d on d.adrelid = t.attrelid and d.adnum = t.attnum
     where ${SCHEMAS} and c.relkind in ('r', 'p', 'v', 'm', 'f') and t.attnum > 0
           and not t.attisdropped`,
  constraints: `
    select format('%s.%s %s valid=%s %s', n.nspname, c.relname, k.conname, k.convalidated,
                  pg_get_constraintdef(k.oid)) as fact
      from pg_constraint k join pg_class c on c.oid = k.conrelid
           join pg_namespace n on n.oid = c.relnamespace where ${SCHEMAS}`,
  indexes: `
    select format('valid=%s %s', i.indisvalid, pg_get_indexdef(i.indexrelid)) as fact
      from pg_index i join pg_class c on c.oid = i.indrelid
           join pg_namespace n on n.oid = c.relnamespace where ${SCHEMAS}`,
  policies: `
    select format('%s.%s %s %s %s to=%s using=%s check=%s', schemaname, tablename, policyname,
                  permissive, cmd, roles, qual, with_check) as fact
      from pg_policies`,
  triggers: `
    select format('%s %s', t.tgenabled, pg_get_triggerdef(t.oid)) as fact
      from pg_trigger t join pg_class c on c.oid = t.tgrelid
           join pg_namespace n on n.oid = c.relnamespace where ${SCHEMAS} and not t.tgisinternal`,
  functions: `
    select format('%s.%s(%s) owner=%s definer=%s config=%s body=%s acl=%s', n.nspname, p.proname,
                  pg_get_function_identity_arguments(p.oid), pg_get_userbyid(p.proowner),
                  p.prosecdef, p.proconfig, md5(p.prosrc),
                  ${aclOf('p.proacl', `acldefault('f', p.proowner)`)}) as fact
      from pg_proc p join pg_namespace n on n.oid = p.pronamespace where ${SCHEMAS}`,
  defaults: `
    select format('%s in %s on %s: %s', pg_get_userbyid(d.defaclrole),
                  coalesce(n.nspname, 'every schema'), d.defaclobjtype,
                  ${aclOf('d.defaclacl', `'{}'::aclitem[]`)}) as fact
      from pg_default_acl d left join pg_namespace n on n.oid = d.defaclnamespace`,
  database: `
    select format('owner=%s acl=%s encoding=%s collate=%s ctype=%s', pg_get_userbyid(d.datdba),
                  ${aclOf('d.datacl', `acldefault('d', d.datdba)`)},
                  pg_encoding_to_char(d.encoding), d.datcollate, d.datctype) as fact
      from pg_database d where d.datname = current_database()
    union all
    select format('%s %s=%s', r.rolname, v.verb, has_database_privilege(r.oid, d.oid, v.verb))
      from pg_database d, pg_roles r, (values ('CREATE'), ('TEMPORARY'), ('CONNECT')) v (verb)
     where d.datname = current_database() and r.rolname ~ '^erp_[a-z]+$'
    union all
    select format('extension %s %s', extname, extversion) from pg_extension`,
  migrations: `select format('%s/%s %s', kind, name, checksum) as fact from meta.schema_migrations`,
} as const;
type Kind = keyof typeof FACTS;

const linesOf = (rows: Iterable<{ fact?: unknown }>): string[] => [
  ...new Set(
    [...rows]
      .map((r) => String(r.fact))
      .filter((fact) => !OTHERS.test(fact))
      .map((fact) => fact.replace(PERIOD, '_<period>')),
  ),
];

const factsOf = async (sql: Queryable, kind: Kind): Promise<string[]> =>
  linesOf(await sql.unsafe(FACTS[kind]));

/** What the contract test's query says `role` holds (or PUBLIC holds), default grants included. */
const privilegesOf = async (sql: Queryable, role: string): Promise<string[]> =>
  linesOf(await sql.unsafe(PRIVILEGES.replace('as privilege', 'as fact'), [role]));

interface Difference {
  missing: string[];
  extra: string[];
}
const SAME: Difference = { missing: [], extra: [] };

function difference(created: readonly string[], main: readonly string[]): Difference {
  // Two empty answers would be alike as well.
  if (main.length === 0) throw new Error(`nothing was read from ${MAIN}`);
  const [here, there] = [new Set(created), new Set(main)];
  return {
    missing: main.filter((line) => !here.has(line)).sort(),
    extra: created.filter((line) => !there.has(line)).sort(),
  };
}

// ---------- the two databases ----------

interface Made {
  id: string;
  /** Its name on the server. */
  name: string;
  /** The opened credentials by role. */
  urls: Record<string, string>;
}

let s: Scene;
const made = {} as Record<Host, Made>;

beforeAll(async () => {
  s = await openScene('erp_ts6a_likemain_');
  for (const host of HOSTS) {
    const id = s.id();
    expect(await s.create({ id, host })).toMatchObject({ already: false });
    const project = s.neon.projects()[0]?.database;
    const name = host === 'local' ? `erp_db_${id}` : String(project);
    made[host] = { id, name, urls: await s.urls(id) };
  }
}, HOOK_MS);

afterAll(async () => {
  resetRegistryCaches();
  await endTenantPools();
  await s?.close();
}, HOOK_MS);

/** Runs `fn` on a superuser's connection to the created database and one to `main`. */
const beside = <T>(
  host: Host,
  fn: (created: postgres.Sql, main: postgres.Sql) => Promise<T>,
): Promise<T> =>
  on(superuserUrl(made[host].name), (created) =>
    on(superuserUrl(MAIN), (main) => fn(created, main)),
  );

/** How each kind of fact differs from `main`. */
const compared = (host: Host, kinds: readonly Kind[]): Promise<Record<string, Difference>> =>
  beside(host, async (created, main) => {
    const out: Record<string, Difference> = {};
    for (const kind of kinds) {
      out[kind] = difference(await factsOf(created, kind), await factsOf(main, kind));
    }
    return out;
  });
const allSame = (kinds: readonly Kind[]) => Object.fromEntries(kinds.map((kind) => [kind, SAME]));

/** `<message>` of a raised exception, else the SQLSTATE; 'accepted' without an error. */
const codeOf = (work: Promise<unknown>): Promise<string> =>
  work.then(
    () => 'accepted',
    (e: { code?: string; message?: string }) =>
      e.code === 'P0001' ? String(e.message) : String(e.code),
  );

class Undo extends Error {}

describe('the comparison itself', { timeout: CASE_MS }, () => {
  it('reads the lists of the contract test, and names what is missing and what is extra', async () => {
    expect(REFUSED.length).toBeGreaterThanOrEqual(12);
    expect(REFUSED).toContainEqual([
      'set local row_security = off',
      'select count(*) from tenant.files',
    ]);
    await beside('local', async (created, main) => {
      const changed = created.begin(async (tx) => {
        await tx.unsafe('grant select on meta.generated_migrations to erp_client');
        await tx.unsafe('grant update (id) on tenant.files to erp_dispatch');
        await tx.unsafe('revoke insert on tenant.audit_log from erp_client');
        await tx.unsafe('alter table standby.state owner to erp_client');
        await tx.unsafe(
          'alter default privileges for role erp_migrator in schema tenant grant truncate on tables to erp_admin',
        );
        const of = async (role: string) =>
          difference(await privilegesOf(tx, role), await privilegesOf(main, role));
        expect(await of('erp_client')).toEqual({
          missing: ['INSERT on tenant.audit_log'],
          extra: [
            'DELETE on standby.state',
            'INSERT on standby.state',
            'REFERENCES on standby.state',
            'SELECT on meta.generated_migrations',
            'SELECT on standby.state',
            'TRIGGER on standby.state',
            'TRUNCATE on standby.state',
            'UPDATE on standby.state',
          ],
        });
        expect(await of('erp_dispatch')).toEqual({
          missing: [],
          extra: ['UPDATE on tenant.files.id'],
        });
        for (const [kind, text] of [
          ['relations', 'standby.state kind=r owner=erp_client '],
          ['defaults', 'erp_migrator in tenant on r: '],
          ['columns', 'tenant.files.id '],
        ] as const) {
          const found = difference(await factsOf(tx, kind), await factsOf(main, kind));
          expect(found.extra.filter((line) => line.startsWith(text))).toHaveLength(1);
        }
        throw new Undo();
      });
      await expect(changed).rejects.toBeInstanceOf(Undo);
    });
  });
});

describe.each(HOSTS)('a database created on the host %s', { timeout: CASE_MS }, (host) => {
  const other: Host = host === 'local' ? 'neon' : 'local';
  const asRole = <T>(role: string, fn: (sql: postgres.Sql) => Promise<T>): Promise<T> =>
    on(made[host].urls[role] ?? '', fn);

  it('gives every role the privileges it has on main', async () => {
    await beside(host, async (created, main) => {
      const roles = await main.unsafe(
        `select rolname::text as name from pg_roles where rolname ~ '^erp_[a-z]+$'
            and rolname <> 'erp_migrator' order by 1`,
      );
      const names = roles.map((r) => String(r.name));
      expect(names).toEqual(expect.arrayContaining(['erp_admin', 'erp_client', 'erp_dispatch']));
      const found: Record<string, Difference> = {};
      for (const name of names) {
        found[name] = difference(await privilegesOf(created, name), await privilegesOf(main, name));
      }
      expect(found).toEqual(Object.fromEntries(names.map((name) => [name, SAME])));
      // One right of each role that the query must have seen, a default grant to PUBLIC among them.
      const client = await privilegesOf(created, 'erp_client');
      expect(client).toEqual(
        expect.arrayContaining(['SELECT on tenant.audit_log', 'USAGE on schema public']),
      );
      expect(await privilegesOf(created, 'erp_admin')).toContain('SELECT on meta.online_steps');
      expect(await privilegesOf(created, 'erp_dispatch')).toContain('USAGE on schema pgboss');
    });
  });

  it('has the grants on itself, the default privileges and the owners of main', async () => {
    const kinds = ['database', 'defaults', 'schemas', 'functions'] as const;
    expect(await compared(host, kinds)).toEqual(allSame(kinds));
    const facts = await on(superuserUrl(made[host].name), (sql) => factsOf(sql, 'database'));
    for (const role of ['erp_client', 'erp_admin', 'erp_dispatch']) {
      expect(facts).toEqual(
        expect.arrayContaining([`${role} CREATE=f`, `${role} TEMPORARY=f`, `${role} CONNECT=t`]),
      );
    }
  });

  it('has the schemas and tables of main, with their columns, constraints and rules', async () => {
    const kinds = [
      'schemas',
      'relations',
      'columns',
      'constraints',
      'indexes',
      'policies',
      'triggers',
    ] as const;
    expect(await compared(host, kinds)).toEqual(allSame(kinds));
    await beside(host, async (created, main) => {
      // `standby` and `meta` are part of it, and nothing of the platform is.
      const tables = await created.unsafe(
        `select n.nspname || '.' || c.relname as fact from pg_class c
           join pg_namespace n on n.oid = c.relnamespace
          where n.nspname in ('standby', 'meta', 'platform', 'staff', 'auth', 'platform_api')
            and c.relkind = 'r' order by 1`,
      );
      expect(linesOf(tables)).toEqual([
        'meta.generated_migrations',
        'meta.online_steps',
        'meta.schema_migrations',
        'standby.heartbeat',
        'standby.state',
      ]);
      // The comparison leaves out the dates of the parts: every part main has from today on is here.
      const today = new Date().toISOString().slice(0, 10).replaceAll('-', '');
      const ahead = async (sql: postgres.Sql) => {
        const rows = await sql.unsafe(
          `select relname::text as name from pg_class
            where relnamespace = 'tenant_time'::regnamespace and relkind = 'r'`,
        );
        return rows
          .map((r) => String(r.name))
          .filter((name) => {
            const period = (name.match(PERIOD)?.[0] ?? '').replace(/\D/g, '');
            return period !== '' && period >= today.slice(0, period.length);
          });
      };
      const [here, there] = [await ahead(created), await ahead(main)];
      expect(there.length).toBeGreaterThan(0);
      expect(there.filter((name) => !here.includes(name))).toEqual([]);
    });
  });

  it('is served by roles as tenancy 1.1 wants them', async () => {
    await on(superuserUrl(made[host].name), async (sql) => {
      for (const role of DATABASE_ROLES) {
        const [row] = await sql.unsafe(
          `select r.rolcanlogin as login, r.rolbypassrls as bypass,
                  r.rolsuper or r.rolcreaterole or r.rolcreatedb or r.rolreplication as powerful,
                  array(select pg_get_userbyid(m.roleid)::text from pg_auth_members m
                         where m.member = r.oid order by 1) as member_of,
                  -- Every object of this database and the database itself, whatever its kind.
                  exists (select 1 from pg_shdepend o, pg_database d
                           where d.datname = current_database() and o.deptype = 'o'
                             and o.refclassid = 'pg_authid'::regclass and o.refobjid = r.oid
                             and (o.dbid = d.oid
                                  or o.classid = 'pg_database'::regclass and o.objid = d.oid)) as owns,
                  has_database_privilege(r.oid, current_database(), 'create, temporary') as makes
             from pg_roles r where r.rolname = $1`,
          [role.name],
        );
        if (!row && !role.required) continue;
        expect({ name: role.name, ...row }).toEqual({
          name: role.name,
          login: true,
          bypass: role.bypassRls,
          powerful: false,
          // The roles of this server, which pnpm db:setup made.
          member_of: [...role.memberOf, ...(role.mayJoin ?? [])],
          owns: role.ownsDatabase,
          makes: role.ownsDatabase,
        });
      }
    });
  });

  it('refuses erp_client every statement of the contract (tenancy 1.6)', async () => {
    const answers = await asRole('client', async (sql) => {
      const out: string[][] = [];
      for (const statements of REFUSED) {
        const run = sql.begin(async (tx) => {
          for (const text of statements.slice(0, -1)) await tx.unsafe(text);
          return await tx.savepoint((last) => last.unsafe(statements.at(-1) ?? ''));
        });
        out.push([statements.at(-1) ?? '', await codeOf(run)]);
      }
      return out;
    });
    expect(answers).toEqual(REFUSED.map((statements) => [statements.at(-1), '42501']));
  });

  it('gives nobody but its owner a right in schema standby', async () => {
    await on(superuserUrl(made[host].name), async (sql) => {
      const rows = await sql.unsafe(
        `select distinct case a.grantee when 0 then 'public' else pg_get_userbyid(a.grantee) end as name
           from (select coalesce(proacl, acldefault('f', proowner)) as acl from pg_proc
                  where pronamespace = 'standby'::regnamespace
                 union all
                 select coalesce(relacl, acldefault('r', relowner)) from pg_class
                  where relnamespace = 'standby'::regnamespace and relkind = 'r'
                 union all
                 select coalesce(nspacl, acldefault('n', nspowner)) from pg_namespace
                  where nspname = 'standby') held, aclexplode(held.acl) a`,
      );
      expect(rows.map((r) => r.name)).toEqual(['erp_migrator']);
    });
    for (const role of ['client', 'admin', 'dispatch']) {
      const answer = asRole(role, (sql) => codeOf(sql.unsafe('select * from standby.beat()')));
      expect(await answer, role).toBe('42501');
    }
  });

  it('holds what a new database holds, on the layouts of today', async () => {
    await beside(host, async (created, main) => {
      const rows = async (text: string) => (await created.unsafe(text)).map((r) => ({ ...r }));
      expect(await rows('select id, role, pair from standby.state')).toEqual([
        { id: 1, role: 'none', pair: null },
      ]);
      expect(await rows('select id, seq::int as seq from standby.heartbeat')).toEqual([
        { id: 1, seq: 0 },
      ]);
      expect(await rows('select name from meta.generated_migrations')).toEqual([]);
      expect(
        await rows(
          `select relname from pg_class where relname ~ '^rt_m_' and relkind in ('r', 'p')`,
        ),
      ).toEqual([]);
      expect(await rows('select key, value from storage.defaults')).toEqual([
        { key: 'records', value: 'split' },
      ]);
      expect(await rows('select key, value from lifecycle.settings')).toEqual([
        { key: 'logs', value: 'v2' },
      ]);
      expect(await rows('select key, value from hosting.settings')).toEqual([
        { key: 'database_id', value: made[host].id },
      ]);
      const recorded = await factsOf(created, 'migrations');
      expect(difference(recorded, await factsOf(main, 'migrations'))).toEqual(SAME);
      const files = readMigrationFiles(defaultMigrationsDir, 'tenant');
      expect(recorded.sort()).toEqual(files.map((f) => `tenant/${f.name} ${f.checksum}`).sort());
    });
  });

  it('refuses another id in hosting.enter as client and admin, before a row is read', async () => {
    const enter = (role: string, id: string, write: boolean) =>
      asRole(role, (sql) =>
        codeOf(
          sql.begin(async (tx) => {
            await tx.unsafe(`set local lock_timeout = '200ms'`);
            await tx.unsafe('select hosting.enter($1::uuid, $2, $3)', [newId(), id, write]);
          }),
        ),
      );
    // With the table of the tenants locked, whoever reads a row of it runs into the timeout.
    const locked = on(superuserUrl(made[host].name), (sql) =>
      sql.begin(async (tx) => {
        await tx.unsafe('lock table hosting.tenants in access exclusive mode');
        for (const role of APP_ROLES) {
          for (const write of [false, true]) {
            for (const id of ['main', made[other].id]) {
              expect(await enter(role, id, write), role).toBe('DATABASE_MISMATCH');
            }
            expect(await enter(role, made[host].id, write), role).toBe('55P03');
          }
        }
        throw new Undo();
      }),
    );
    await expect(locked).rejects.toBeInstanceOf(Undo);
    for (const role of APP_ROLES) {
      expect(await enter(role, made[host].id, true), role).toBe('accepted');
    }
  });

  it('serves a tenant placed there, and refuses a credential that points at the other database', async () => {
    const { id, urls } = made[host];
    const afresh = async () => {
      resetRegistryCaches();
      await endTenantPools();
    };
    await setDatabase(
      s.sql,
      { id, acceptsNew: true },
      { vars: s.env, ...loadKeyRings(s.env), secrets: [] },
    );
    const tenantId = newId();
    await s.sql`insert into platform.plans (key, name) values ('testing', 'Testing')
                on conflict (key) do nothing`;
    const [placed] = await s.sql`
      insert into platform.tenants (id, name, subdomain, status, region, database_id, plan_key)
      select ${tenantId}, 'Like main', ${`lm${tenantId.replaceAll('-', '').slice(-14)}`}, 'active',
             region, id, 'testing' from platform.databases where id = ${id}
      returning database_id`;
    expect(placed?.database_id).toBe(id);

    const write = (role: (typeof APP_ROLES)[number], request: string) => {
      const change: Change<string> = {
        actor: { userId: null, staffId: null, requestId: request },
        action: 'test.like_main',
        object: { kind: 'test', id: request },
        authorize: async () => {},
        validate: async () => {},
        apply: async () => 'written',
        audit: () => ({ request }),
        events: () => [{ topic: 'test.like_main', payload: { request } }],
      };
      return commitChange(tenantDbFor(tenantId, role, s.env), change);
    };
    /** Where the reads of `role` arrive, and the requests written so far, in the layout of today. */
    const read = (role: (typeof APP_ROLES)[number], started = () => {}) =>
      tenantDbFor(tenantId, role, s.env).read(async (tx) => {
        started();
        const [db] = await tx.query<{ name: string }>('select current_database()::text as name');
        const rows = await tx.query<{ request_id: string }>(
          `select request_id from tenant.audit_log_v2 where action = 'test.like_main' order by 1`,
        );
        return [db?.name, ...rows.map((r) => r.request_id)];
      });
    const all = [made[host].name, 'by admin', 'by client'];
    for (const role of APP_ROLES) expect(await write(role, `by ${role}`)).toBe('written');
    for (const role of APP_ROLES) expect(await read(role)).toEqual(all);

    for (const role of APP_ROLES) {
      await setCredential(s.sql, { id, role }, made[other].urls[role] ?? '', s.keys);
    }
    await afresh();
    let reached = 0;
    for (const role of APP_ROLES) {
      for (const run of [() => read(role, () => void reached++), () => write(role, 'astray')]) {
        const error = await run().then(
          () => null,
          (e: unknown) => e,
        );
        expect(error).toBeInstanceOf(DatabaseMismatchError);
        expect(error).toMatchObject({ routedId: id, ownId: made[other].id });
        s.expectClean(error, `${(error as Error).stack}`);
      }
    }
    expect(reached).toBe(0);
    // Not even the row that says who is served there was made in the other database.
    const strays = await on(
      superuserUrl(made[other].name),
      (sql) => sql`select 1 from hosting.tenants where tenant_id = ${tenantId}`,
    );
    expect(strays).toHaveLength(0);

    for (const role of APP_ROLES)
      await setCredential(s.sql, { id, role }, urls[role] ?? '', s.keys);
    await afresh();
    for (const role of APP_ROLES) expect(await read(role)).toEqual(all);
  });
});
