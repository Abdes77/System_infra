// K1, part 15 (docs/design/part-15.md section 5, as changed by R1 and R7). Case 1: the three tax
// tables of the tenant database (migrations 1500 to 1502) have row factories, and the table-driven
// suite of isolation/tables.test.ts, which reads the catalog, lists them.
import './faults.ts';
import { readFileSync } from 'node:fs';
import { newId } from '@erp/db/id';
import { withConn } from '@erp/db/testing';
import { describe, expect, it } from 'vitest';
import { tenantRows } from './registry.ts';

describe('part 15: the tax tables of the tenant database', () => {
  const TAX_TABLES = ['tax_entity_settings', 'tax_registrations', 'tax_vat_checks'];

  it('part 15 case 1: the three tax tables have row factories, so isolation/tables.test.ts covers them', async () => {
    const tenantId = newId();
    for (const table of TAX_TABLES) {
      expect(typeof tenantRows[table], `the row factory of ${table}`).toBe('function');
      expect(tenantRows[table]?.(tenantId).row.tenant_id, table).toBe(tenantId);
    }
    // The suite reads the catalog (it lists every table of schema tenant that has a factory),
    // so the guard is that the catalog holds the tables and each is protected for it to apply.
    const catalog = await withConn('migrator', 'tenant', (c) =>
      c.query(
        `select c.relname::text as name, c.relrowsecurity as rls, c.relforcerowsecurity as forced
           from pg_class c join pg_namespace n on n.oid = c.relnamespace
          where n.nspname = 'tenant' and c.relkind in ('r', 'p') and c.relname = any($1::text[])
          order by c.relname`,
        [TAX_TABLES],
      ),
    );
    expect(catalog).toEqual(TAX_TABLES.map((name) => ({ name, rls: true, forced: true })));
    const suite = readFileSync(new URL('./tables.test.ts', import.meta.url), 'utf8');
    expect(suite).toContain("n.nspname = 'tenant'");
    expect(suite).toContain('tenantRows[name]');
  });
});
