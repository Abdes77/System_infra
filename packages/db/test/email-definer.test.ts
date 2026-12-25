// The SECURITY DEFINER functions of track T09C (migrations `09xx` of both databases) ignore the
// caller's temporary types (step T09CS17, the security rule of the chain session until track
// TSEC1 is merged). Without `pg_temp` named last in a function's search path, PostgreSQL looks up
// type names in the caller's temporary schema first, so erp_client could create a temporary type
// named like a built-in one whose check or cast runs its own code inside the definer function,
// as the function's owner. Two tests: the catalog rule (search path ends with `pg_temp`, no type
// name without a schema in the body), and the attack itself.
import { readdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import type { DbRole, DbTarget } from '../src/contract.ts';
import { newId } from '../src/id.ts';
import {
  createTestTenant,
  newTenantId,
  tenantDatabases,
  withConn,
  withTempObjects,
} from '../src/testing.ts';

const MIGRATIONS = fileURLToPath(new URL('../migrations/', import.meta.url));
const RUN = newId().replaceAll('-', '').slice(-10);
/** The nine functions of 0910 (re-created by 0912 and 0913): the floor of the list from the files. */
const EMAIL = `email_domain_add email_domain_set email_domain_remove email_domains_of
  email_domains_due email_send_note email_send_find email_tenant_info email_tenant_pause`
  .trim()
  .split(/\s+/)
  .map((n) => `platform_api.${n}`);
/** Built-in type names that must not appear without a schema in a definer body (TSEC1's list and
 * their internal names). */
const TYPES = `date text uuid jsonb json numeric int int2 int4 int8 integer smallint bigint
  timestamptz timestamp interval boolean bool citext`
  .trim()
  .split(/\s+/);
const UNQUALIFIED = new RegExp(`(?<![\\w."$])(${TYPES.join('|')})(?![\\w"$])`, 'gi');

/** `schema.name` of every function a `09xx` migration file of one database creates. */
function functionsOf(kind: 'platform' | 'tenant'): string[] {
  const dir = `${MIGRATIONS}${kind}/`;
  const names = new Set<string>();
  for (const file of readdirSync(dir).filter((f) => /^09\d\d_.*\.sql$/.test(f))) {
    const text = readFileSync(`${dir}${file}`, 'utf8').replace(/--[^\n]*/g, '');
    for (const m of text.matchAll(/create\s+(?:or\s+replace\s+)?function\s+(\w+)\.(\w+)\s*\(/gi)) {
      names.add(`${m[1]}.${m[2]}`.toLowerCase());
    }
  }
  return [...names].sort();
}

interface DefinerRow {
  name: string;
  definer: boolean;
  config: string[] | null;
  src: string;
  client: boolean;
  admin: boolean;
}
const CATALOG = `
  select n.nspname || '.' || p.proname as name, p.prosecdef as definer, p.proconfig as config,
         p.prosrc as src,
         has_function_privilege('erp_client', p.oid, 'EXECUTE') as client,
         has_function_privilege('erp_admin', p.oid, 'EXECUTE') as admin
    from pg_proc p join pg_namespace n on n.oid = p.pronamespace
   where n.nspname || '.' || p.proname = any($1::text[])
   order by 1`;
const catalog = (target: DbTarget, names: string[]): Promise<DefinerRow[]> =>
  withConn('migrator', target, (c) =>
    c.query<DefinerRow & Record<string, unknown>>(CATALOG, [names]),
  );

/** The schemas of a function's `search_path` setting, in order; none when it sets no path. */
function searchPath(config: string[] | null): string[] {
  const entry = (config ?? []).find((e) => e.startsWith('search_path='));
  if (!entry) return [];
  return entry
    .slice('search_path='.length)
    .split(',')
    .map((s) => s.trim().replace(/^"|"$/g, ''));
}

/** The type names of a body written without a schema (string literals and comments ignored). */
function unqualifiedTypes(src: string): string[] {
  const code = src
    .replace(/--[^\n]*/g, ' ')
    .replace(/\/\*[\s\S]*?\*\//g, ' ')
    .replace(/'(?:[^']|'')*'/g, "''");
  return [...code.matchAll(UNQUALIFIED)].map((m) => m[1] ?? '');
}

describe('the definer functions of track T09C', () => {
  it('end their search path with pg_temp and name every type with its schema', async () => {
    const databases: { kind: 'platform' | 'tenant'; target: DbTarget }[] = [
      { kind: 'platform', target: 'platform' },
      ...tenantDatabases().map((db) => ({ kind: 'tenant' as const, target: db.target })),
    ];
    const definers: string[] = [];
    for (const { kind, target } of databases) {
      const names = functionsOf(kind);
      const rows = await catalog(target, names);
      // Every function a file creates exists in the database.
      expect([...new Set(rows.map((r) => r.name))].sort(), target).toEqual(names);
      for (const r of rows.filter((x) => x.definer)) {
        definers.push(r.name);
        expect(searchPath(r.config).at(-1), `${r.name}: ${r.config}`).toBe('pg_temp');
        expect(unqualifiedTypes(r.src), r.name).toEqual([]);
      }
    }
    expect(definers).toEqual(expect.arrayContaining(EMAIL));
  });

  it('the rule check sees an unqualified type and a path without pg_temp', () => {
    expect(
      unqualifiedTypes(`declare v jsonb := '{}'::jsonb; w pg_catalog.text := 'text';`),
    ).toEqual(['jsonb', 'jsonb']);
    expect(
      unqualifiedTypes(`select (x ->> 'at')::timestamptz, y::"date", z::pg_catalog.uuid`),
    ).toEqual(['timestamptz']);
    expect(searchPath(['search_path=pg_catalog, platform']).at(-1)).toBe('platform');
    expect(searchPath(['search_path=pg_catalog, platform, pg_temp']).at(-1)).toBe('pg_temp');
  });
});

/** The shadow types: a temporary domain over the built-in type of the same name. */
const SHADOWS: [name: string, base: string, control: string][] = [
  ['text', 'pg_catalog.text', `select 'x'::text`],
  ['uuid', 'pg_catalog.uuid', `select gen_random_uuid()::uuid`],
  ['jsonb', 'pg_catalog.jsonb', `select '{}'::jsonb`],
  ['date', 'pg_catalog.date', `select now()::date`],
  ['boolean', 'pg_catalog.bool', `select 'true'::pg_temp."boolean"`],
  ['integer', 'pg_catalog.int4', `select 1::pg_temp."integer"`],
  ['bigint', 'pg_catalog.int8', `select 1::pg_temp."bigint"`],
  ['timestamptz', 'pg_catalog.timestamptz', `select '2026-12-09T00:00:00Z'::timestamptz`],
];

/**
 * The attacker's set-up, as the caller: a counter per shadow type (sequences, so a hit stays
 * counted when the call that made it fails and rolls back), a function that counts a hit, and a
 * temporary domain per type whose check calls it. PostgreSQL ignores a cast to a domain, so the
 * domain's check is the "logging cast": it runs on every literal, cast, assignment or coercion
 * into the type, from any source type. `boolean`, `integer` and `bigint` are SQL keywords that
 * PostgreSQL always reads as `pg_catalog` types; they are shadowed too, as the attack would try.
 */
const SETUP = [
  `create function pg_temp.shadow_hit(p_type pg_catalog.text) returns pg_catalog.bool
     language plpgsql as $f$
     begin
       perform pg_catalog.nextval(('pg_temp.hit_' || p_type)::pg_catalog.regclass);
       return true;
     end $f$`,
  `grant execute on function pg_temp.shadow_hit(pg_catalog.text) to public`,
  ...SHADOWS.flatMap(([name, base]) => [
    `create sequence pg_temp.hit_${name}`,
    `grant usage, select, update on sequence pg_temp.hit_${name} to public`,
    `create domain pg_temp."${name}" as ${base} check (pg_temp.shadow_hit('${name}'))`,
    `grant usage on domain pg_temp."${name}" to public`,
  ]),
];
const HITS = `select ${SHADOWS.map(
  ([name]) => `(select (last_value - 1 + is_called::pg_catalog.int4)::pg_catalog.int4
     from pg_temp.hit_${name}) as "${name}"`,
).join(', ')}`;

type Call = [sql: string, params: unknown[]];
/** Valid and invalid calls of each client- or admin-executable definer function of the track. */
function callsOf(t: string, other: string, run: string): Record<string, Call[]> {
  const d = `shadow-${run}.example.test`;
  const later = '2026-12-09T10:00:00Z';
  const patch = JSON.stringify({
    status: 'verified',
    provider_id: `p-${run}`,
    records: [{ type: 'TXT', name: d, value: 'v=spf1' }],
    dmarc: 'none',
    verified_at: later,
    checked_at: later,
    next_check_at: later,
    failed_since: null,
  });
  const fn = (name: string, args: string) => `select * from platform_api.${name}(${args})`;
  const uuid = '$1::pg_catalog.uuid';
  // The functions of 0901 (API key hours, T09AS01) are in the same number block: their cases.
  const at = (n: number) => `$${n}::pg_catalog.timestamptz`;
  const add = fn(
    'api_key_usage_add',
    `${uuid}, $2::pg_catalog.uuid, ${at(3)}, $4::pg_catalog.int4, $5::pg_catalog.int4, $6`,
  );
  const usageOf = fn('api_key_usage_of', `${uuid}, ${at(2)}, ${at(3)}`);
  const key = newId();
  return {
    'platform_api.api_key_usage_add': [
      [add, [t, key, later, 1, 0, '192.0.2.1']],
      [add, [t, key, later, 1, 1, '192.0.2.2']],
      [add, [t, key, '2026-12-09T10:00:01Z', 1, 0, null]],
      [add, [t, key, later, -1, 0, null]],
      [add, [other, key, later, 1, 0, null]],
    ],
    'platform_api.api_key_usage_of': [
      [usageOf, [t, later, '2026-12-10T10:00:00Z']],
      [usageOf, [t, later, '2027-03-01T00:00:00Z']],
      [usageOf, [other, later, '2026-12-10T10:00:00Z']],
    ],
    'platform_api.api_key_usage_prune': [
      [fn('api_key_usage_prune', uuid), [t]],
      [fn('api_key_usage_prune', uuid), [other]],
    ],
    'platform_api.email_domain_add': [
      [fn('email_domain_add', `${uuid}, $2, $3`), [t, d, 'resend']],
      [fn('email_domain_add', `${uuid}, $2, $3`), [t, d, 'resend']],
      [fn('email_domain_add', `${uuid}, $2, $3`), [t, 'NOT A DOMAIN', 'resend']],
      [fn('email_domain_add', `${uuid}, $2, $3`), [other, `x-${d}`, 'resend']],
    ],
    'platform_api.email_domain_set': [
      [fn('email_domain_set', `${uuid}, $2, $3::pg_catalog.text::pg_catalog.jsonb`), [t, d, patch]],
      [fn('email_domain_set', `${uuid}, $2, $3::pg_catalog.text::pg_catalog.jsonb`), [t, d, '[1]']],
      [
        fn('email_domain_set', `${uuid}, $2, $3::pg_catalog.text::pg_catalog.jsonb`),
        [t, d, JSON.stringify({ verified_at: 'not a time' })],
      ],
      [
        fn('email_domain_set', `${uuid}, $2, $3::pg_catalog.text::pg_catalog.jsonb`),
        [other, d, patch],
      ],
    ],
    'platform_api.email_domains_of': [
      [fn('email_domains_of', uuid), [t]],
      [fn('email_domains_of', uuid), [other]],
    ],
    'platform_api.email_domains_due': [
      [fn('email_domains_due', uuid), [t]],
      [fn('email_domains_due', uuid), [other]],
    ],
    'platform_api.email_send_note': [
      [fn('email_send_note', `${uuid}, $2::pg_catalog.uuid, $3`), [t, newId(), `s-${run}`]],
      [fn('email_send_note', `${uuid}, $2::pg_catalog.uuid, $3`), [t, newId(), null]],
      [fn('email_send_note', `${uuid}, $2::pg_catalog.uuid, $3`), [other, newId(), `o-${run}`]],
    ],
    'platform_api.email_send_find': [
      [fn('email_send_find', '$1'), [`s-${run}`]],
      [fn('email_send_find', '$1'), [`unknown-${run}`]],
    ],
    'platform_api.email_tenant_info': [
      [fn('email_tenant_info', uuid), [t]],
      [fn('email_tenant_info', uuid), [other]],
    ],
    'platform_api.email_tenant_pause': [
      [fn('email_tenant_pause', `${uuid}, $2`), [t, 'staff']],
      [fn('email_tenant_pause', `${uuid}, $2`), [t, 'bounce_rate']],
      [fn('email_tenant_pause', `${uuid}, $2`), [t, 'not a reason']],
      [fn('email_tenant_pause', `${uuid}, $2`), [t, null]],
    ],
    'platform_api.email_domain_remove': [
      [fn('email_domain_remove', `${uuid}, $2`), [other, d]],
      [fn('email_domain_remove', `${uuid}, $2`), [t, d]],
    ],
  };
}

describe('the definer functions of track T09C, called with shadowed types', () => {
  it("ignore the caller's temporary types: the log holds only the control's rows", {
    timeout: 60_000,
  }, async () => {
    const names = functionsOf('platform');
    const reachable = (await catalog('platform', names))
      .filter((r) => r.definer && (r.client || r.admin))
      .map((r) => r.name);
    expect(reachable).toEqual(expect.arrayContaining(EMAIL));

    for (const role of ['client', 'admin'] as DbRole[]) {
      const tenant = await createTestTenant();
      const run = `${RUN}-${role}`;
      const calls = callsOf(tenant.tenantId, newTenantId(), run);
      // A case for every reachable definer function of the track's files: a later one needs its own.
      expect(Object.keys(calls).sort(), role).toEqual([...reachable].sort());

      // TSEC1 took TEMP from the app roles; the attack plants its shadows in a session that may
      // (withTempObjects: TEMP granted inside one transaction that is always rolled back).
      await withTempObjects(role as 'client' | 'admin', 'platform', async (c) => {
        for (const statement of SETUP) await c.query(statement);
        const zero = Object.fromEntries(SHADOWS.map(([name]) => [name, 0]));
        expect((await c.query(HITS))[0], role).toEqual(zero);

        // The control: the caller's own statements reach each shadow, so the shadow is live.
        for (const [, , control] of SHADOWS) await c.query(control);
        const controls = (await c.query(HITS))[0] as Record<string, unknown>;
        for (const [name] of SHADOWS) expect(Number(controls[name]), `${role} ${name}`).toBe(1);

        const outcomes: string[] = [];
        for (const [name, list] of Object.entries(calls)) {
          for (const [text, params] of list) {
            // Each call in a savepoint: a refused one does not end the session's transaction.
            const result = await c.attempt(text, params);
            const outcome = result.ok ? 'ok' : result.code;
            outcomes.push(`${name}: ${outcome}`);
          }
        }
        // The calls ran (valid ones answered, invalid ones were refused) and none reached a shadow.
        expect(outcomes, role).toContain('platform_api.email_domain_add: ok');
        expect(outcomes, role).toContain('platform_api.email_domain_set: ok');
        expect(outcomes, role).toContain('platform_api.email_domain_set: 22007');
        expect(outcomes, role).toContain('platform_api.email_tenant_pause: 23514');
        expect(outcomes, role).toContain('platform_api.email_tenant_info: P0001');
        expect(outcomes, role).toContain('platform_api.api_key_usage_add: ok');
        expect(outcomes, role).toContain('platform_api.api_key_usage_add: P0001');
        expect(outcomes, role).toContain('platform_api.api_key_usage_of: ok');
        expect(outcomes, role).toContain('platform_api.api_key_usage_of: P0001');
        expect(outcomes, role).toContain('platform_api.api_key_usage_prune: ok');
        expect((await c.query(HITS))[0], `${role}\n${outcomes.join('\n')}`).toEqual(controls);
      });
    }
  });
});
