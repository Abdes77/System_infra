// K1, the sales tax nexus alerts (docs/design/part-15.md R6 and R7). Case 1: the table has a row
// factory and is in the catalog of every tenant database with row security on and forced, so the
// table-driven suite (tables.test.ts) covers it. Case 2: B's alert cannot be closed from A, and its
// id is answered as one that does not exist.
import './faults.ts';
import { newId } from '@erp/db/id';
import { newTenantId, tenantDatabases, withConn } from '@erp/db/testing';
import { beforeAll, describe, expect, it } from 'vitest';
import { testApp } from '../../src/testing.ts';
import { callAs } from './api.ts';
import { tenantRows } from './registry.ts';
import {
  asTableOwner,
  changed,
  createWorld,
  fingerprint,
  leaksOf,
  type Tenant,
  type World,
} from './world.ts';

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

  describe('of two tenants', () => {
    const app = testApp();
    let w: World;
    beforeAll(async () => {
      w = await createWorld(app);
    }, 180_000);

    const acknowledge = (side: Tenant, alertId: string) =>
      callAs(app, { host: side.ids.host, cookie: side.owner.cookie }, 'finance.nexus.acknowledge', {
        alertId,
      });
    /** What a tenant holds of its alerts: the rows, their audit rows and their events. */
    const nexusOf = async (side: Tenant) => {
      const [row] = await asTableOwner(
        side.ids.tenantId,
        `select (select json_agg(a order by a.id) from tenant.${TABLE} a) as alerts,
                (select json_agg(l order by l.id) from tenant.audit_log l
                  where l.object_kind = 'nexus_alert') as audit,
                (select json_agg(o order by o.id) from tenant.outbox o
                  where o.topic like 'finance.nexus.%') as events`,
      );
      return row;
    };

    it("T15N case 2: acknowledge in A with B's alert id is the NOT_FOUND of an unknown id, and B's row, audit log and events stay the same", async () => {
      const { nexusAlertId: ofB } = w.b.ids;
      const [before, alerts] = [await fingerprint(w.b), await nexusOf(w.b)];
      expect(alerts).toMatchObject({ alerts: [{ id: ofB, acknowledged_at: null }] });

      const unknown = await acknowledge(w.a, newId());
      expect(unknown).toMatchObject({ status: 404, data: { code: 'NOT_FOUND' } });
      for (const id of [ofB, ofB.toUpperCase()]) {
        expect(await acknowledge(w.a, id)).toEqual(unknown);
      }
      expect(await nexusOf(w.b)).toEqual(alerts);
      expect(changed(before, await fingerprint(w.b)), 'what of tenant B changed').toEqual([]);

      // The control: A closes its own alert, of the same state and period as B's, and B its own.
      const own = await acknowledge(w.a, w.a.ids.nexusAlertId);
      expect(own).toMatchObject({
        status: 200,
        data: { id: w.a.ids.nexusAlertId, acknowledgedBy: w.a.ids.ownerId },
      });
      expect(leaksOf(own, w.b), 'B in the answer').toEqual([]);
      expect(await nexusOf(w.b)).toEqual(alerts);
      expect(changed(before, await fingerprint(w.b)), 'what of tenant B changed').toEqual([]);
      expect((await acknowledge(w.b, ofB)).status, "B's id is a valid one").toBe(200);
    });
  });
});
