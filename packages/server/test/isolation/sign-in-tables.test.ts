// K1, the platform database as erp_client: on each table of `auth` the verbs the contract does
// not grant are refused (SQLSTATE 42501), and on every table of `platform` and `staff` every verb
// is refused. The tables come from the catalog; the grants from the contract's list.
import './faults.ts';
import { withConn } from '@erp/db/testing';
import { describe, expect, it } from 'vitest';
import { listedPrivileges } from './privileges.ts';

const DENIED = '42501';
const VERBS = ['SELECT', 'INSERT', 'UPDATE', 'DELETE', 'TRUNCATE'] as const;

const catalog = await withConn('migrator', 'platform', (c) =>
  c.query(
    `select n.nspname::text as schema, c.relname::text as name,
            (select a.attname::text from pg_attribute a
              where a.attrelid = c.oid and a.attnum > 0 and not a.attisdropped
              order by a.attnum limit 1) as col
       from pg_class c join pg_namespace n on n.oid = c.relnamespace
      where n.nspname in ('auth', 'platform', 'staff') and c.relkind in ('r', 'p', 'v', 'm')
      order by 1, 2`,
  ),
);
const listed = new Set(listedPrivileges());

const statement = (verb: (typeof VERBS)[number], table: string, col: string): string => {
  switch (verb) {
    case 'SELECT':
      return `select 1 from ${table} limit 0`;
    case 'INSERT':
      return `insert into ${table} default values`;
    case 'UPDATE':
      return `update ${table} set "${col}" = "${col}" where false`;
    case 'DELETE':
      return `delete from ${table} where false`;
    default:
      return `truncate ${table}`;
  }
};

/** The SQLSTATE of the statement as erp_client, in a transaction that is rolled back. */
const codeOf = (text: string): Promise<string> =>
  withConn('client', 'platform', async (c) => {
    await c.query('begin');
    const code = await c.query(text).then(
      () => 'accepted',
      (e: { code?: string }) => String(e.code),
    );
    await c.query('rollback');
    return code;
  });

describe('the platform database, as erp_client', () => {
  it('reads the tables of auth, platform and staff from the catalog', () => {
    expect(catalog.filter((t) => t.schema === 'auth').length).toBeGreaterThan(0);
    expect(catalog.filter((t) => t.schema === 'platform').length).toBeGreaterThan(0);
  });
  for (const { schema, name, col } of catalog as { schema: string; name: string; col: string }[]) {
    const table = `${schema}.${name}`;
    const refused = VERBS.filter((v) => !listed.has(`${v} on ${table}`));
    const title =
      schema === 'auth'
        ? `sign-in table ${table}: the verbs the contract does not grant are refused (${refused.join(', ') || 'none'})`
        : `${schema} table ${table}: erp_client is refused every verb`;
    it(title, async () => {
      if (schema !== 'auth') expect(refused).toEqual([...VERBS]);
      const answers: Record<string, string> = {};
      for (const verb of refused) answers[verb] = await codeOf(statement(verb, table, col));
      expect(answers).toEqual(Object.fromEntries(refused.map((v) => [v, DENIED])));
    });
  }
});
