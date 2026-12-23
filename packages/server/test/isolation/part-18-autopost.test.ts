// K1, part 18, automatic posting (docs/design/part-18.md section 5, T18A). Its own file beside
// `part-18.test.ts` of the ledger core. Case 6: the two tables of migrations 1810 and 1811 have
// row factories and are protected, so the table-driven suite (tables.test.ts) covers them.
import { readFileSync } from 'node:fs';
import { withConn } from '@erp/db/testing';
import { describe, expect, it } from 'vitest';
import { tenantRows } from './registry.ts';

describe('part 18: the tables of automatic posting', () => {
  const AUTOPOST_TABLES = ['ledger_tax_accounts', 'ledger_postings'];

  it('part 18 case 6: the two tables have row factories, so isolation/tables.test.ts covers them', async () => {
    for (const table of AUTOPOST_TABLES) {
      expect(typeof tenantRows[table], `the row factory of ${table}`).toBe('function');
      const made = tenantRows[table]?.('00000000-0000-4000-8000-000000000000');
      expect(made?.row.tenant_id, table).toBe('00000000-0000-4000-8000-000000000000');
    }
    // The suite lists the tables of schema tenant from the catalog, so the guard is that the
    // catalog holds both, each with row-level security on and forced.
    const catalog = await withConn('migrator', 'tenant', (c) =>
      c.query(
        `select c.relname::text as name, c.relrowsecurity as rls, c.relforcerowsecurity as forced
           from pg_class c join pg_namespace n on n.oid = c.relnamespace
          where n.nspname = 'tenant' and c.relkind in ('r', 'p') and c.relname = any($1::text[])
          order by c.relname`,
        [AUTOPOST_TABLES],
      ),
    );
    expect(catalog).toEqual([
      { name: 'ledger_postings', rls: true, forced: true },
      { name: 'ledger_tax_accounts', rls: true, forced: true },
    ]);
    const suite = readFileSync(new URL('./tables.test.ts', import.meta.url), 'utf8');
    expect(suite).toContain("n.nspname = 'tenant'");
    expect(suite).toContain('tenantRows[name]');
  });
});
