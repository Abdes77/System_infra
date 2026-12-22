// F-10 (docs/security/findings.json): a statement of a tenant transaction that runs longer than
// TENANT_STATEMENT_TIMEOUT_MS is cancelled (SQLSTATE 57014); the setting ends with the
// transaction, and the migrator role is not limited.
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Change, TestTenant } from '../../src/contract.ts';
import { commitChange, getTenantDb } from '../../src/index.ts';
import {
  createTestTenant,
  newTenantId,
  poolProbe,
  purgeTenant,
  withConn,
} from '../../src/testing.ts';

// Undone after the last case, so the file can share its worker with other files
// (UNDOABLE_REASONS of vitest.config.ts).
afterAll(() => {
  vi.unstubAllEnvs();
});

const COUNT = `select (select count(*) from tenant.audit_log where request_id = $1)::int as audit,
  (select count(*) from tenant.outbox where payload->>'request' = $1)::int as outbox,
  (select count(*) from tenant.files where kind = $1)::int as files`;

describe('F-10: statement timeout of tenant transactions', () => {
  let tenant: TestTenant;
  const saved = process.env.TENANT_STATEMENT_TIMEOUT_MS;
  beforeAll(async () => {
    tenant = await createTestTenant();
  });
  afterAll(async () => {
    await purgeTenant(tenant.tenantId);
  });
  beforeEach(() => {
    vi.stubEnv('TENANT_STATEMENT_TIMEOUT_MS', '200');
  });
  afterEach(() => {
    vi.stubEnv('TENANT_STATEMENT_TIMEOUT_MS', saved);
  });

  const stored = (request: string) =>
    withConn('admin', tenant.target, async (c) => {
      await c.query('begin');
      await c.query(`select set_config('app.tenant_id', $1, true)`, [tenant.tenantId]);
      const rows = await c.query(COUNT, [request]);
      await c.query('rollback');
      return rows[0];
    });

  const codeOf = (p: Promise<unknown>): Promise<string> =>
    p.then(
      () => 'accepted',
      (e: { code?: string }) => String(e.code),
    );

  it('F-10: a read running pg_sleep(1) is cancelled with SQLSTATE 57014', async () => {
    const started = Date.now();
    const code = await codeOf(
      getTenantDb(tenant.tenantId).read((tx) => tx.query('select pg_sleep(1)')),
    );
    expect(code).toBe('57014');
    expect(Date.now() - started).toBeLessThan(900);
  });

  it('F-10: a commitChange whose apply sleeps 1 s is cancelled and leaves no row, audit or outbox entry', async () => {
    const request = newTenantId();
    const change: Change<string> = {
      actor: { userId: null, staffId: newTenantId(), requestId: request },
      action: 'test.write',
      object: { kind: 'test', id: request },
      authorize: async () => {},
      validate: async () => {},
      apply: async (tx) => {
        // The row is written first, so "no row" afterwards proves the rollback.
        await tx.query(
          `insert into tenant.files (tenant_id, id, kind, content_type, size, bytes)
           values ($1::uuid, $2::uuid, $3, 'text/plain', 1, 'x'::bytea)`,
          [tenant.tenantId, newTenantId(), request],
        );
        await tx.query('select pg_sleep(1)');
        return 'done';
      },
      audit: (r) => ({ r }),
      events: () => [{ topic: 'test.write', payload: { request } }],
    };
    expect(await codeOf(commitChange(getTenantDb(tenant.tenantId), change))).toBe('57014');
    expect(await stored(request)).toEqual({ audit: 0, outbox: 0, files: 0 });
  });

  it('F-10: the migrator role is not limited', async () => {
    const rows = await getTenantDb(tenant.tenantId, 'migrator').read((tx) =>
      tx.query<{ slept: boolean }>(`select pg_sleep(0.5) is not null as slept`),
    );
    expect(rows).toEqual([{ slept: true }]);
  });

  it('F-10: the pooled connection keeps the server default afterwards', async () => {
    await getTenantDb(tenant.tenantId).read((tx) => tx.query('select 1'));
    const [fresh] = await withConn('migrator', tenant.target, (c) =>
      c.query<{ t: string }>(`select current_setting('statement_timeout') as t`),
    );
    expect(fresh?.t).toBeTypeOf('string');
    for (let i = 0; i < 12; i++) {
      const [row] = await poolProbe<{ t: string }>(
        tenant.databaseId,
        "select current_setting('statement_timeout') as t",
      );
      expect(row?.t).toBe(fresh?.t);
    }
  });

  it('F-10: without the variable the limit is 10 s', async () => {
    vi.stubEnv('TENANT_STATEMENT_TIMEOUT_MS', undefined);
    const rows = await getTenantDb(tenant.tenantId).read((tx) =>
      tx.query<{ t: string }>(`show statement_timeout`),
    );
    expect(rows).toEqual([{ statement_timeout: '10s' }]);
  });
});
