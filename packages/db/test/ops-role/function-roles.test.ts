// A function that asks for its caller by name must know erp_ops wherever it knows erp_admin
// (T12HS03b): `ops-reach.ts` compares rights and policies, never a role that stands in the text of a
// function, so a guard that names erp_admin alone lets erp_ops pass (it was so in 4531 and 4533) or
// shuts it out. This test reads those texts from the catalog of a migrated database: every function
// and every policy of the schemas in which erp_ops is made equal to erp_admin (the "tenant side" of
// `COMPARE` in ops-reach.ts).
//
// It says that both names stand in one text, not that they are treated the same. A name that is put
// together while the function runs is not seen.
import { readFileSync } from 'node:fs';
import type postgres from 'postgres';
import { beforeAll, describe, expect, it } from 'vitest';
import type { SqlRunner } from '../../src/contract.ts';
import { tenantDatabases, withConn } from '../../src/testing.ts';
import { SCRATCH_TIMEOUT_MS, type ScratchDb, scratchDatabases } from '../dated/scratch.ts';

/** What may name erp_admin alone, by the line this test prints, each with its reason. None today. */
const ALLOWED: Record<string, string> = {};

/**
 * The texts, a policy in its three parts: a role list that names both must not cover a condition
 * that names one. An aggregate has no text of its own.
 */
const TEXTS = `
  with ns as (
    select n.oid as id, n.nspname from pg_catalog.pg_namespace n
     where n.nspname !~ '^pg_' and n.nspname not in ('information_schema', 'public')
       and n.nspname not in ('auth', 'staff', 'platform', 'platform_api')
  )
  select ns.nspname::text as schema, 'function ' || p.oid::regprocedure::text as name,
         pg_catalog.pg_get_functiondef(p.oid) as text
    from pg_catalog.pg_proc p join ns on ns.id = p.pronamespace
   where p.prokind <> 'a'
  union all
  select ns.nspname::text, pg_catalog.format('policy %I on %I.%I: %s', p.polname, ns.nspname,
                                             c.relname, part.name), part.text
    from pg_catalog.pg_policy p
         join pg_catalog.pg_class c on c.oid = p.polrelid
         join ns on ns.id = c.relnamespace,
         lateral (values
           ('roles', (select pg_catalog.string_agg(r.rolname::text, ', ')
                        from pg_catalog.pg_roles r where r.oid = any (p.polroles))),
           ('using', pg_catalog.pg_get_expr(p.polqual, p.polrelid)),
           ('check', pg_catalog.pg_get_expr(p.polwithcheck, p.polrelid))) part (name, text)
   where part.text is not null
   order by 1, 2`;

interface Text {
  schema: string;
  name: string;
  text: string;
}

/** `sql` without its comments; what looks like one inside a string or a quoted name stays. */
const withoutComments = (sql: string): string =>
  sql.replace(
    /(\be'(?:[^'\\]|\\.|'')*'|'(?:[^']|'')*'|"[^"]*")|--[^\n]*|\/\*[\s\S]*?\*\//gi,
    (_all, kept: string | undefined) => kept ?? ' ',
  );
const names = (text: string, role: string): boolean => new RegExp(`\\b${role}\\b`).test(text);

/** Every text that names erp_admin and not erp_ops. */
const forgetful = (texts: Text[]): string[] =>
  texts
    .filter(({ text }) => {
      const code = withoutComments(text);
      return names(code, 'erp_admin') && !names(code, 'erp_ops');
    })
    .map(({ name }) => name);

const textsOf = (c: SqlRunner): Promise<Text[]> => c.query<Text & Record<string, unknown>>(TEXTS);
const runner = (sql: postgres.ISql): SqlRunner => ({
  query: async (text, params = []) => [...(await sql.unsafe(text, params as never[]))] as never[],
});

describe('the shared databases of the run', () => {
  it.each(tenantDatabases())(
    '$name: no function and no policy names erp_admin alone',
    async (d) => {
      const texts = await withConn('migrator', d.target, textsOf);
      expect(forgetful(texts)).toEqual(Object.keys(ALLOWED));
      // What the answer is worth: the schemas, functions and policies were read.
      expect([...new Set(texts.map((t) => t.schema))]).toEqual(
        expect.arrayContaining(['feed', 'jobs', 'staff_reach', 'tenant', 'tenant_fn']),
      );
      expect(texts.map((t) => t.name)).toEqual(
        expect.arrayContaining([
          'function staff_reach.staff_role()',
          'function tenant_fn.payment_refunds_guard()',
          'function tenant_fn.payments_guard()',
          'policy due_insert_admin on jobs.due: roles',
        ]),
      );
    },
  );
});

describe('what is planted', () => {
  const scratch = scratchDatabases('erp_t12h_names_');
  let db: ScratchDb;
  beforeAll(async () => {
    db = await scratch.createMigrated();
  }, SCRATCH_TIMEOUT_MS);

  /** What the test finds in a database where `sql` was run; rolled back. */
  async function found(sql: string): Promise<string[]> {
    let out: string[] = [];
    const undo = new Error('undo');
    await db
      .connect()
      .begin(async (tx) => {
        await tx.unsafe(sql).simple();
        out = forgetful(await textsOf(runner(tx)));
        throw undo;
      })
      .catch((error: unknown) => {
        if (error !== undo) throw error;
      });
    return out;
  }
  const guard = (body: string): string =>
    `create function tenant_fn.planted() returns pg_catalog.trigger language plpgsql as $fn$
     begin
       ${body}
       return new;
     end
     $fn$`;
  const FOUND = ['function tenant_fn.planted()'];
  /** The statement that made a guard in the file that came with it. */
  const madeIn = (file: string, name: string): string => {
    const url = new URL(`../../migrations/tenant/${file}`, import.meta.url);
    const made = new RegExp(`create (function tenant_fn\\.${name}\\(\\)[\\s\\S]*?\\n\\$fn\\$;)`);
    const [, text] = made.exec(readFileSync(url, 'utf8')) ?? [];
    if (text === undefined) throw new Error(`${file} does not make ${name}`);
    return `create or replace ${text}`;
  };

  it('nothing is found where nothing was planted', async () => {
    expect(await found('select 1')).toEqual([]);
  });

  it('the two guards of the payments, as 4531 and 4533 made them, are found', async () => {
    const old =
      madeIn('4531_payments.sql', 'payments_guard') +
      madeIn('4533_payment_refunds.sql', 'payment_refunds_guard');
    expect(await found(old)).toEqual([
      'function tenant_fn.payment_refunds_guard()',
      'function tenant_fn.payments_guard()',
    ]);
  });

  it.each<[string, string, string[]]>([
    [
      'a test of the caller',
      guard(`if current_user = 'erp_admin' then return null; end if;`),
      FOUND,
    ],
    [
      'one whose comments alone know erp_ops',
      guard(`-- erp_ops too
             /* erp_ops */ if current_user = 'erp_admin' then return null; end if;`),
      FOUND,
    ],
    [
      'one after a string that looks like a comment',
      guard(`raise notice '-- it''s /* '; perform 'erp_admin';`),
      FOUND,
    ],
    [
      'a role whose name only begins like erp_ops',
      guard(`perform current_user in ('erp_admin', 'erp_ops_local');`),
      FOUND,
    ],
    [
      'a body that is stored parsed',
      `create function tenant_fn.planted() returns pg_catalog.bool language sql
         begin atomic select current_user = 'erp_admin'; end`,
      FOUND,
    ],
    [
      'the default of a parameter',
      `create function lifecycle.planted(who pg_catalog.text default 'erp_admin')
         returns pg_catalog.text language sql as 'select who'`,
      ['function lifecycle.planted(text)'],
    ],
    [
      'a policy whose condition names one, though its roles are both',
      `create policy planted on tenant.payments to erp_admin, erp_ops
         using (current_user = 'erp_admin') with check (current_user = 'erp_admin')`,
      ['policy planted on tenant.payments: check', 'policy planted on tenant.payments: using'],
    ],
    [
      'a policy for erp_admin alone',
      'create policy planted on tenant.payments to erp_client, erp_admin using (true)',
      ['policy planted on tenant.payments: roles'],
    ],
  ])('%s is found', async (_what, sql, lines) => {
    expect(await found(sql)).toEqual(lines);
  });

  it.each<[string, string]>([
    ['one that names both', guard(`perform current_user in ('erp_admin', 'erp_ops');`)],
    ['one that names erp_ops alone', guard(`perform current_user = 'erp_ops';`)],
    [
      'one that names erp_admin in comments alone',
      guard(`-- erp_admin
             /* or
                erp_admin */ perform 1;`),
    ],
    [
      'one of the platform side',
      `create function platform.planted() returns pg_catalog.text language sql
         as $fn$ select 'erp_admin' $fn$`,
    ],
  ])('%s is not', async (_what, sql) => {
    expect(await found(sql)).toEqual([]);
  });
});
