// The reasons of `NOT_COMPARED` (whole.ts), held by the catalog of the test database: a table a
// fingerprint leaves out because "staff code alone writes it" is one that the server's role
// (`erp_client`) cannot touch, by no privilege on it or of another role, by no view and by no
// function it may execute, the functions those call and the platform's trigger functions included. A
// migration that gives the role such a way turns this red: the table then needs its entry in
// `readFingerprint`.
import type { SqlRunner } from '@erp/db';
import { tenantDatabases, withConn } from '@erp/db/testing';
import { describe, expect, it } from 'vitest';
import { NOT_COMPARED } from './whole.ts';

const TABLES = Object.keys(NOT_COMPARED);
const PRIVILEGES = ['SELECT', 'INSERT', 'UPDATE', 'DELETE', 'TRUNCATE', 'REFERENCES', 'TRIGGER'];
const onPlatform = <T>(fn: (c: SqlRunner) => Promise<T>) => withConn('migrator', 'platform', fn);

/** What the role may do to `table`, a privilege on a single column included. */
const privilegesOn = (c: SqlRunner, table: string) =>
  c.query<{ p: string }>(
    `select p from unnest($2::text[]) p
      where case when p in ('SELECT', 'INSERT', 'UPDATE', 'REFERENCES')
                 then has_any_column_privilege('erp_client', $1::regclass, p)
                 else has_table_privilege('erp_client', $1::regclass, p) end`,
    [table, PRIVILEGES],
  );

/** Views (and rules of tables) over `table`, whoever may use them: one could be read through another. */
const viewsOver = (c: SqlRunner, table: string) =>
  c.query<{ name: string }>(
    `select distinct v.oid::regclass::text as name
       from pg_depend d join pg_rewrite r on r.oid = d.objid and d.classid = 'pg_rewrite'::regclass
       join pg_class v on v.oid = r.ev_class
      where d.refobjid = $1::regclass and v.oid <> $1::regclass`,
    [table],
  );

interface Fn {
  name: string;
  /** The definition as it stands, and without its comments. */
  text: string;
  body: string;
  client: boolean;
  trigger: boolean;
  dynamic: boolean;
}
/** Every function of the product's schemas, with its text without comments. */
const functionsIn = (c: SqlRunner) =>
  c.query<Fn & Record<string, unknown>>(
    `select f.name, f.text, f.body, f.client, f.trigger, f.body ~* '\\mexecute\\M' as dynamic
       from (select p.proname::text as name, pg_get_functiondef(p.oid) as text,
                    regexp_replace(regexp_replace(pg_get_functiondef(p.oid), '/\\*.*?\\*/', '', 'g'),
                                   '--[^\\n]*', '', 'g') as body,
                    has_function_privilege('erp_client', p.oid, 'execute')
                      and has_schema_privilege('erp_client', n.oid, 'usage') as client,
                    p.prorettype = 'trigger'::regtype as trigger
               from pg_proc p join pg_namespace n on n.oid = p.pronamespace
              where n.nspname !~ '^(pg_|information_schema)' and p.prokind in ('f', 'p')
                and not exists (select 1 from pg_depend e
                                 where e.objid = p.oid and e.deptype = 'e')) f`,
  );
/**
 * Those of the platform and of every tenant database, each once: on some targets one database holds
 * both kinds, on others (`moved`, `split`) each its own.
 */
async function functions(): Promise<Fn[]> {
  const found = new Map<string, Fn>();
  for (const target of ['platform' as const, ...tenantDatabases().map((d) => d.target)]) {
    for (const f of await withConn('migrator', target, functionsIn)) {
      const known = found.get(f.text);
      found.set(f.text, { ...f, client: f.client || known?.client === true });
    }
  }
  return [...found.values()];
}
const mentions = (body: string, name: string) => new RegExp(`\\b${name}\\b`, 'i').test(body);

/** The functions the role reaches: those it may execute, trigger functions, and all they name. */
function reached(all: readonly Fn[]): Fn[] {
  const seen = new Set(all.filter((f) => f.client || f.trigger));
  for (const f of seen) {
    for (const other of all) if (!seen.has(other) && mentions(f.body, other.name)) seen.add(other);
  }
  return [...seen];
}

describe('the tables a fingerprint leaves out', () => {
  it('are tables of the platform database, each for the one reason that is held here', async () => {
    expect(TABLES.length).toBeGreaterThan(0);
    expect(new Set(Object.values(NOT_COMPARED)).size).toBe(1);
  });

  it('erp_client is a member of no role whose privileges it could take', async () => {
    const roles = await onPlatform((c) =>
      c.query(
        `select roleid::regrole::text from pg_auth_members where member = 'erp_client'::regrole`,
      ),
    );
    expect(roles).toEqual([]);
  });

  // `platform.tenant_operations` is compared, since two functions read it (migration 4534); the role
  // itself still reaches no row of it.
  it.each([...TABLES, 'platform.tenant_operations'])(
    '%s: erp_client has no privilege on it and no view is over it',
    async (table) => {
      await onPlatform(async (c) => {
        expect((await privilegesOn(c, table)).map((r) => r.p)).toEqual([]);
        expect((await viewsOver(c, table)).map((r) => r.name)).toEqual([]);
      });
    },
  );

  it('no function erp_client reaches names one of them', async () => {
    const all = await functions();
    const mine = reached(all);
    // Controls: the reading sees the functions, and a table such a function writes.
    expect(all.filter((f) => f.client).length).toBeGreaterThan(50);
    expect(mine.some((f) => f.name === 'usage_add' && mentions(f.body, 'usage_daily'))).toBe(true);
    const named = mine.flatMap((f) =>
      TABLES.filter((t) => mentions(f.body, t.split('.')[1] as string)).map(
        (t) => `${f.name}: ${t}`,
      ),
    );
    expect(named).toEqual([]);
    // A statement put together at run time could name a table its text does not show. Four do that:
    // `expire` empties parts of the change feed named by the clock, `records_legacy_guard` (a trigger)
    // writes `tenant.records_copy_dirty`; neither takes a table name from its caller. `document_guard`
    // and `document_line_guard` (triggers) read the column defaults of their own table, and the second
    // locks the document of a line, in the table its trigger names: the next case holds these.
    expect(
      mine
        .filter((f) => f.dynamic)
        .map((f) => f.name)
        .sort(),
    ).toEqual(['document_guard', 'document_line_guard', 'expire', 'records_legacy_guard']);
  });

  it('the guards of posted documents put together three statements, and none names one of them', async () => {
    const guards = (await functions()).filter((f) => /^document_(line_)?guard$/.test(f.name));
    const texts = (pattern: RegExp) =>
      guards
        .flatMap((f) =>
          [...f.body.matchAll(pattern)].map(
            (m) => `${f.name}: ${m[1]?.replace(/\s+/g, ' ').trim()}`,
          ),
        )
        .sort();
    const count = (f: Fn, word: RegExp) => (f.text.match(word) ?? []).length;
    const defaults = "'select to_jsonb(d) from (select ' || v_list || ') d'";
    expect(texts(/\bexecute\s+([^;]*?)(?:\binto\b|\busing\b|;)/gi)).toEqual([
      `document_guard: ${defaults}`,
      `document_line_guard: ${defaults}`,
      "document_line_guard: format('select d.status::pg_catalog.text from tenant.%I d'" +
        " || ' where d.tenant_id = $1 and d.id = any ($2) order by d.id for share', tg_argv[0])",
    ]);
    // What goes into `v_list`: the defaults of the guard's own table, as the catalog has them.
    const list =
      "select string_agg(format('%s as %I', coalesce(pg_get_expr(d.adbin, d.adrelid), 'null')," +
      " a.attname), ', ') into v_list from pg_attribute a" +
      ' left join pg_attrdef d on d.adrelid = a.attrelid and d.adnum = a.attnum' +
      " where a.attrelid = tg_relid and a.attnum > 0 and a.attgenerated = ''" +
      ' and a.attname::pg_catalog.text = any (v_system)';
    expect(texts(/(select\s+string_agg\([^;]*?\binto\s+v_list\b[^;]*);/gi)).toEqual([
      `document_guard: ${list} and a.attname <> 'status'`,
      `document_line_guard: ${list}`,
    ]);
    // Counted in the text as it stands, comments included, so that nothing escapes the readings
    // above: every `execute` is one of the three, and `v_list` is declared, filled once, asked for
    // null and used once.
    expect(
      guards.map((f) => [f.name, count(f, /\bexecute\b/gi), count(f, /\bv_list\b/gi)]).sort(),
    ).toEqual([
      ['document_guard', 1, 4],
      ['document_line_guard', 2, 4],
    ]);
    // The one name put in is a table of the schema `tenant`; none of the tables left out is there.
    expect(TABLES.filter((t) => t.startsWith('tenant.'))).toEqual([]);
  });
});
