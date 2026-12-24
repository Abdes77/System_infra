// The connection the tenant helpers of `@erp/db/testing` keep between two calls (`createTestTenant`,
// `purgeTenant`, `grantTenantFeature`): used again instead of opened again, closed soon after the
// last call and at once when a helper fails, so no test meets what an earlier one left.
import { subscribe, unsubscribe } from 'node:diagnostics_channel';
import type { Socket } from 'node:net';
import {
  createTestTenant,
  pollUntil,
  purgeTenant,
  tenantDatabases,
  withConn,
} from '@erp/db/testing';
import { describe, expect, it } from 'vitest';

describe('the connection the tenant helpers keep', () => {
  it('serves one call after another, and is closed soon after the last', async () => {
    const opened: Socket[] = [];
    const note = (message: unknown) => {
      opened.push((message as { socket: Socket }).socket);
    };
    subscribe('net.client.socket', note);
    try {
      for (let i = 0; i < 5; i++) await purgeTenant((await createTestTenant()).tenantId);
    } finally {
      unsubscribe('net.client.socket', note);
    }
    // The migrator on the platform and on `main`, the admin on every tenant database.
    expect(opened.length).toBeLessThanOrEqual(2 + tenantDatabases().length);
    await pollUntil(() => opened.every((socket) => socket.destroyed));
  });

  it('ends with a call that fails: nothing of it stays, and the next call works', async () => {
    const first = await createTestTenant();
    await expect(createTestTenant({ subdomain: first.subdomain })).rejects.toMatchObject({
      code: '23505',
    });
    const next = await createTestTenant();
    const rows = await withConn('migrator', 'platform', (c) =>
      c.query('select id::text as id from platform.tenants where subdomain = any($1::text[])', [
        [first.subdomain, next.subdomain],
      ]),
    );
    expect(rows.map((r) => r.id).sort()).toEqual([first.tenantId, next.tenantId].sort());
    for (const t of [first, next]) await purgeTenant(t.tenantId);
  });
});
