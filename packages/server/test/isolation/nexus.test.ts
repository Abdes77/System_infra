// K1, the sales tax nexus alerts (docs/design/part-15.md R6 and R7). Case 1: the table has a row
// factory and is in the catalog of every tenant database with row security on and forced, so the
// table-driven suite (tables.test.ts) covers it.
import './faults.ts';
import { newTenantId, tenantDatabases, withConn } from '@erp/db/testing';
import { describe, expect, it } from 'vitest';
import { tenantRows } from './registry.ts';

const TABLE = 'tax_nexus_alerts';

describe('T15N: the nexus alerts', () => {
  it('T15N case 1: tax_nexus_alerts has a row factory and forced row security, so isolation/tables.test.ts covers it', async () => {
    const tenant = newTenantId();
    const rows = [tenantRows[TABLE]?.(tenant).row, tenantRows[TABLE]?.(tenant).row];
    expect(rows.map((r) => r?.tenant_id)).toEqual([tenant, tenant]);
    expect(rows[0]?.legal_entity_id, 'a new entity per row').not.toBe(rows[1]?.legal_entity_id);
    for (const { id, target } of tenantDatabases()) {
      const catalog = await withConn('migrator', target, (c) =>
        c.query(
          `select c.relrowsecurity as enabled, c.relforcerowsecurity as forced
             from pg_class c join pg_namespace n on n.oid = c.relnamespace
            where n.nspname = 'tenant' and c.relkind in ('r', 'p') and c.relname = $1`,
          [TABLE],
        ),
      );
      expect(catalog, id).toEqual([{ enabled: true, forced: true }]);
    }
  });
});
