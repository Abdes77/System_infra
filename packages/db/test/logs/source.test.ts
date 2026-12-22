// The readers' side of logs.ts (T11AS03, design part-11 2.3 and 4.1): `AUDIT_LOG_SOURCE` shows a
// row present in both audit tables once (the v2 twin), with the columns of `audit_log` in order;
// `OUTBOX_SOURCE` is both outbox tables; the table lists are v2 first. The signatures later steps
// build on (T11AS04, T11AS05) are pinned here.
import { afterAll, beforeAll, describe, expect, expectTypeOf, it } from 'vitest';
import type { SqlRunner, TestTenant } from '../../src/contract.ts';
import { newId } from '../../src/id.ts';
import {
  AUDIT_LOG_SOURCE,
  AUDIT_TABLES,
  type LogTables,
  type LogTx,
  logTables,
  OUTBOX_SOURCE,
  OUTBOX_TABLES,
  type OutboxRow,
  type OutboxRowSet,
  outboxRow,
  resetLogFlagCache,
  settleOutboxRows,
  updateOutboxRow,
} from '../../src/index.ts';
import { createTestTenant, purgeTenant } from '../../src/testing.ts';
import { type AuditName, asAdmin, seedOutbox } from './support.ts';

describe('the signatures of logs.ts', () => {
  it('are pinned: later steps build on them', () => {
    expectTypeOf(logTables).toEqualTypeOf<(tx: LogTx) => Promise<LogTables>>();
    expectTypeOf<LogTables>().toEqualTypeOf<{
      readonly audit: 'tenant.audit_log' | 'tenant.audit_log_v2';
      readonly outbox: 'tenant.outbox' | 'tenant.outbox_v2';
    }>();
    expectTypeOf<LogTx>().toMatchTypeOf<SqlRunner & { readonly tenantId: string }>();
    expectTypeOf(resetLogFlagCache).toEqualTypeOf<() => void>();
    expectTypeOf(outboxRow).toEqualTypeOf<
      (tx: LogTx, id: string, options?: { lock?: boolean }) => Promise<OutboxRow | null>
    >();
    expectTypeOf(updateOutboxRow).toEqualTypeOf<
      (tx: LogTx, id: string, set: OutboxRowSet) => Promise<boolean>
    >();
    expectTypeOf<OutboxRowSet>().toEqualTypeOf<{
      processedAt?: 'now';
      attempts?: number;
      availableAt?: 'now';
    }>();
    expectTypeOf(settleOutboxRows).toEqualTypeOf<
      (tx: LogTx, ids: readonly string[]) => Promise<string[]>
    >();
    expectTypeOf(AUDIT_LOG_SOURCE).toEqualTypeOf<string>();
    expectTypeOf(OUTBOX_SOURCE).toEqualTypeOf<string>();
    expect([logTables.length, outboxRow.length, updateOutboxRow.length]).toEqual([1, 2, 3]);
    expect(settleOutboxRows.length).toBe(2);
    expect(AUDIT_TABLES).toEqual(['tenant.audit_log_v2', 'tenant.audit_log']);
    expect(OUTBOX_TABLES).toEqual(['tenant.outbox_v2', 'tenant.outbox']);
    expect(Object.isFrozen(AUDIT_TABLES) && Object.isFrozen(OUTBOX_TABLES)).toBe(true);
  });
});

describe('AUDIT_LOG_SOURCE and OUTBOX_SOURCE', () => {
  let tenant: TestTenant;
  let other: TestTenant;
  beforeAll(async () => {
    tenant = await createTestTenant();
    other = await createTestTenant();
  });
  afterAll(async () => {
    await purgeTenant(tenant.tenantId);
    await purgeTenant(other.tenantId);
  });

  const auditRow = (t: TestTenant, table: AuditName, id: string, detail: unknown) =>
    asAdmin(t, (q) =>
      q(
        `insert into ${table} (tenant_id, id, actor_user_id, action, object_kind, object_id,
           detail, request_id)
         values ($1::uuid, $2::uuid, $1::uuid, 'test.source', 'test', $2, $3::jsonb, 'r')`,
        [t.tenantId, id, JSON.stringify(detail)],
      ),
    );

  it('shows a row present in both tables once, the v2 one, and every other row of both', async () => {
    const twin = newId();
    const onlyOld = newId();
    const onlyV2 = newId();
    await auditRow(tenant, 'tenant.audit_log', twin, { from: 'old' });
    await auditRow(tenant, 'tenant.audit_log_v2', twin, { from: 'v2' });
    await auditRow(tenant, 'tenant.audit_log', onlyOld, { from: 'old' });
    await auditRow(tenant, 'tenant.audit_log_v2', onlyV2, { from: 'v2' });
    // Another tenant's twin of the same id is its own row, and invisible here.
    await auditRow(other, 'tenant.audit_log_v2', onlyOld, { from: 'other' });
    const rows = await asAdmin(tenant, (q) =>
      q<{ id: string; detail: { from: string } }>(
        `select a.id::text, a.detail from ${AUDIT_LOG_SOURCE} a
          where a.tenant_id = $1::uuid and a.action = 'test.source' order by a.id`,
        [tenant.tenantId],
      ),
    );
    expect(rows).toEqual(
      [
        { id: twin, detail: { from: 'v2' } },
        { id: onlyOld, detail: { from: 'old' } },
        { id: onlyV2, detail: { from: 'v2' } },
      ].sort((x, y) => (x.id < y.id ? -1 : 1)),
    );
  });

  it('gives the columns of audit_log in their order', async () => {
    await auditRow(tenant, 'tenant.audit_log_v2', newId(), {});
    const { source, table } = await asAdmin(tenant, async (q) => ({
      source: Object.keys(
        (
          await q(`select * from ${AUDIT_LOG_SOURCE} a where a.tenant_id = $1 limit 1`, [
            tenant.tenantId,
          ])
        )[0] ?? {},
      ),
      table: (
        await q<{ name: string }>(
          `select column_name as name from information_schema.columns
            where table_schema = 'tenant' and table_name = 'audit_log' order by ordinal_position`,
        )
      ).map((r) => r.name),
    }));
    expect(table).toHaveLength(10);
    expect(source).toEqual(table);
  });

  it('OUTBOX_SOURCE holds the rows of both outbox tables, with the columns of outbox', async () => {
    const topic = `test.logs.source.${newId().replaceAll('-', '')}`;
    const inV2 = await seedOutbox(tenant, 'tenant.outbox_v2', topic);
    const inOld = await seedOutbox(tenant, 'tenant.outbox', topic);
    await seedOutbox(other, 'tenant.outbox_v2', topic);
    const { rows, table } = await asAdmin(tenant, async (q) => ({
      rows: await q(`select * from ${OUTBOX_SOURCE} o where o.topic = $1 order by o.id`, [topic]),
      table: (
        await q<{ name: string }>(
          `select column_name as name from information_schema.columns
            where table_schema = 'tenant' and table_name = 'outbox' order by ordinal_position`,
        )
      ).map((r) => r.name),
    }));
    expect(rows.map((r) => r.id).sort()).toEqual([inV2, inOld].sort());
    expect(Object.keys(rows[0] ?? {})).toEqual(table);
  });
});
