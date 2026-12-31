// Deletion, export and archive of a tenant or database another region serves (TS7B's refusal of
// `tenants.delete` and `tenants.export`, joined with T11F by track TS7E; finding TS7B-F4): the
// staff server has the stores of the EU only, so both runners refuse whoever made the operation,
// and the hourly parts make none. The procedures' own refusal: test/export-delete/export-delete.test.ts.
import type { DatedPartStatus } from '@erp/db';
import { newId } from '@erp/db/id';
import { withConn } from '@erp/db/testing';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { createArchiveRuns } from '../../src/lifecycle/archive.ts';
import { autoDeletions, createAutoDeletions } from '../../src/lifecycle/auto.ts';
import {
  createOperation,
  type OperationKind,
  servedByStaffSql,
  servedElsewhere,
} from '../../src/lifecycle/operations.ts';
import { runOperationInline } from '../../src/lifecycle/tick.ts';
import {
  auditLog,
  giveBillingUser,
  newTenant,
  operationRow,
  plantAudit,
  setAutoDelete,
  stubStores,
  useFakeInbox,
} from './delete-support.ts';

// Without a mail provider the hourly part makes nothing for anybody.
useFakeInbox();

const DAY = 86_400_000;
const sql = (text: string, params: unknown[] = []) =>
  withConn('migrator', 'platform', (c) => c.query(text, params));
const inRegion = (tenantId: string, region: string) =>
  sql('update platform.tenants set region = $2 where id = $1::uuid', [tenantId, region]);

let tenantId: string;
let stores: ReturnType<typeof stubStores>;
const object = () => ({ tenantId, fileId });
const fileId = newId();

beforeAll(async () => {
  stores = stubStores();
  ({ tenantId } = await newTenant('far'));
  await plantAudit(tenantId, [
    { table: 'audit_log', id: newId(), at: new Date(Date.now() - DAY).toISOString() },
  ]);
  await stores.objects.write({
    ...object(),
    bytes: new TextEncoder().encode('kept'),
    contentType: 'text/plain',
  });
});

afterAll(async () => {
  await sql('delete from platform.tenant_operations where tenant_id = $1::uuid', [tenantId]);
  vi.unstubAllEnvs();
});

/** Makes an operation without the procedure and runs it once; what it ended as. */
async function ended(kind: OperationKind) {
  const made = await createOperation(tenantId, kind, { notBefore: new Date() });
  await runOperationInline(made.id, 20_000);
  const row = await operationRow(made.id);
  return [row?.state, row?.error_code];
}

describe('a tenant another region serves', () => {
  it('servedByStaffSql and servedElsewhere are each other’s opposite, an unknown region included', async () => {
    const rows = await sql(
      `select t.region, ${servedByStaffSql('t')} as here
         from (values ('eu'), ('na'), ('ca'), ('mars')) t (region)`,
    );
    expect(rows.filter((r) => r.here).map((r) => r.region)).toEqual(['eu']);
    for (const { region, here } of rows)
      expect(servedElsewhere(String(region)), String(region)).toBe(!here);
  });

  it.each(['na', 'ca'])('in %s: both runners end other_region, nothing gone or kept', async (r) => {
    const before = await auditLog(tenantId);
    expect(before.size).toBeGreaterThan(0);
    await inRegion(tenantId, r);
    expect(await ended('delete')).toEqual(['failed', 'other_region']);
    expect(await ended('export')).toEqual(['failed', 'other_region']);
    expect(await auditLog(tenantId)).toEqual(before);
    expect(await stores.objects.read(object())).not.toBeNull();
    const kept = await sql('select 1 from platform.retained_archives where tenant_id = $1::uuid', [
      tenantId,
    ]);
    expect(kept).toEqual([]);
  });

  it('gets no automatic deletion; the same tenant in the EU does', async () => {
    // Its days are counted from a time more than a year ahead, as auto.test.ts does, so that a part
    // run on the real time by another file never finds it due.
    const now = new Date(Date.now() + 400 * DAY);
    await sql('delete from platform.tenant_operations where tenant_id = $1::uuid', [tenantId]);
    await sql('update platform.tenants set closed_at = $2::timestamptz where id = $1::uuid', [
      tenantId,
      new Date(now.getTime() - 100 * DAY).toISOString(),
    ]);
    const context = {
      now,
      left: () => 60_000,
      cursorPrefix: 'ts7e',
      tenantIds: [tenantId],
      databaseNow: async () => now,
    };
    const run = () => autoDeletions(context);
    const nothingElsewhere = async () => {
      for (const region of ['na', 'ca']) {
        await inRegion(tenantId, region);
        const { detail } = await run();
        expect(detail).toMatchObject({ created: 0, noticesSent: 0, noBillingUser: 0 });
      }
      await inRegion(tenantId, 'eu');
    };
    await setAutoDelete(tenantId);
    // Nobody can be told: counted in the EU only.
    await nothingElsewhere();
    expect((await run()).detail).toMatchObject({ created: 0, noBillingUser: 1 });
    await giveBillingUser(tenantId);
    // Without a store the EU says aloud that a deletion waits, and only for a tenant of its own.
    const said = vi.spyOn(console, 'error').mockImplementation(() => {});
    try {
      const waits = async (region: string) => {
        await inRegion(tenantId, region);
        said.mockClear();
        const { detail } = await createAutoDeletions({ store: () => null })(context);
        expect(detail).toMatchObject({ skipped: 'no_store' });
        return said.mock.calls.flat().filter((l) => String(l).includes('auto_deletion.skipped'));
      };
      expect(await waits('na')).toEqual([]);
      expect(await waits('ca')).toEqual([]);
      expect(await waits('eu')).toEqual(['lifecycle: auto_deletion.skipped no_store']);
    } finally {
      said.mockRestore();
    }
    await nothingElsewhere();
    expect((await run()).detail).toMatchObject({ created: 1 });
  });
});

describe('a database another region serves', () => {
  it('gets no archive run: its audit log is not copied to the store of the EU', async () => {
    const [near, far] = ['near', 'far'].map((n) => `ts7e_${n}_${newId().slice(-8)}`);
    // Retired, so no list of databases in use names them while this test runs.
    await sql(
      `insert into platform.databases (id, region, state, accepts_new, note)
       values ($1, 'eu', 'retired', false, 'TS7E test'), ($2, 'na', 'retired', false, 'TS7E test')`,
      [near, far],
    );
    const ids = [near, far] as string[];
    try {
      const looked: string[] = [];
      const status = async (id: string): Promise<DatedPartStatus[]> => {
        looked.push(id);
        return [];
      };
      const part = createArchiveRuns({ configuredIds: () => ids, status });
      const report = await part({ now: new Date(), left: () => 60_000, cursorPrefix: 'ts7e' });
      expect(report).toEqual({ ran: true, units: 0 });
      expect(looked).toEqual([near]);
    } finally {
      await sql('delete from platform.databases where id = any($1::text[])', [ids]);
    }
  });
});
