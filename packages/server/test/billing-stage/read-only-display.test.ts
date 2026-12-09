// The display of the read-only stage (docs/design/part-01.md 2.5): in `restricted` the output of
// `config.resolved` is read-only (create, update and delete access off, every field read-only,
// every grant off, the builder's `config.*` grants included); in `ok`, `past_due` and `shut` it is the configuration as the member has it.
// Display only: `matrix.test.ts` proves the enforcement.
import { platformApi } from '@erp/db';
import { withConn } from '@erp/db/testing';
import { GRANT_KEYS } from '@erp/permissions';
import { beforeAll, describe, expect, it } from 'vitest';
import { readOnlyView } from '../../src/procedures/config.ts';
import { testApp } from '../../src/testing.ts';
import { answer, crmWorkspace, DEAL, type Workspace } from '../procedures/support.ts';

const DAY = 86_400_000;

interface Resolved {
  version: number;
  config: {
    heldRoleIds: string[];
    grants: Record<string, boolean>;
    navigation: unknown[];
    pages: unknown[];
    recordTypes: {
      id: string;
      access: Record<'read' | 'create' | 'update' | 'delete', { allow: boolean }>;
      fields: { id: string; readonly: boolean }[];
    }[];
  };
}

async function overdueFor(tenantId: string, days: number | null): Promise<void> {
  await withConn('migrator', 'platform', (c) =>
    c.query(
      `insert into platform.tenant_billing (tenant_id, past_due_since, updated_at)
       values ($1::uuid, $2, now())
       on conflict (tenant_id) do update set past_due_since = $2, updated_at = now()`,
      [tenantId, days === null ? null : new Date(Date.now() - days * DAY)],
    ),
  );
}

let ws: Workspace;
// A new app for each call: its tenant state is read fresh (the real one is cached for 30 seconds).
const resolvedAs = async (role: 'admin' | 'sales') =>
  (await answer<Resolved>(testApp().as(ws.members[role].session, ws.host).call('config.resolved')))
    .data;

beforeAll(async () => {
  ws = await crmWorkspace();
}, 60_000);

describe('config.resolved by stage', () => {
  it('is the configuration as the member has it while ok, past due and shut', async () => {
    const baseline = await resolvedAs('admin');
    const deal = baseline.config.recordTypes.find((t) => t.id === DEAL);
    expect(deal?.access.create.allow).toBe(true);
    expect(deal?.access.update.allow).toBe(true);
    expect(deal?.access.delete.allow).toBe(true);
    expect(deal?.fields.some((f) => !f.readonly)).toBe(true);
    // The admin holds every grant (`customize` implies the builder's `config.*` grants).
    expect(baseline.config.grants).toEqual(Object.fromEntries(GRANT_KEYS.map((k) => [k, true])));

    for (const [days, stage] of [
      [null, 'ok'],
      [3, 'past_due'],
    ] as const) {
      await overdueFor(ws.tenantId, days);
      expect((await platformApi().billing_stage(ws.tenantId)).stage).toBe(stage);
      expect(await resolvedAs('admin')).toEqual(baseline);
    }
    // `shut` refuses `config.resolved` itself (TENANT_LOCKED): there is nothing to display.
    await overdueFor(ws.tenantId, 31);
    expect((await platformApi().billing_stage(ws.tenantId)).stage).toBe('shut');
    const shut = await answer(
      testApp().as(ws.members.admin.session, ws.host).call('config.resolved'),
    );
    expect(shut.status).toBe(402);
    expect(shut.data).toMatchObject({ code: 'TENANT_LOCKED' });
  });

  it('is read-only in restricted: no create, update or delete, every field read-only, no grants', async () => {
    await overdueFor(ws.tenantId, null);
    const baseline = await resolvedAs('admin');
    await overdueFor(ws.tenantId, 15);
    expect((await platformApi().billing_stage(ws.tenantId)).stage).toBe('restricted');
    const restricted = await resolvedAs('admin');

    expect(restricted.config.recordTypes.length).toBe(baseline.config.recordTypes.length);
    for (const type of restricted.config.recordTypes) {
      const before = baseline.config.recordTypes.find((t) => t.id === type.id);
      expect(type.access.create).toEqual({ allow: false });
      expect(type.access.update).toEqual({ allow: false });
      expect(type.access.delete).toEqual({ allow: false });
      // Reading is as it was, and every field is still there, now read-only.
      expect(type.access.read).toEqual(before?.access.read);
      expect(type.fields.map((f) => f.id)).toEqual(before?.fields.map((f) => f.id));
      expect(type.fields.every((f) => f.readonly)).toBe(true);
    }
    expect(restricted.config.grants).toEqual(Object.fromEntries(GRANT_KEYS.map((k) => [k, false])));
    // Everything else is untouched.
    expect(restricted.version).toBe(baseline.version);
    expect(restricted.config.navigation).toEqual(baseline.config.navigation);
    expect(restricted.config.pages).toEqual(baseline.config.pages);
    expect(restricted.config.heldRoleIds).toEqual(baseline.config.heldRoleIds);

    // A member who could not change anything before is told the same.
    const sales = await resolvedAs('sales');
    expect(sales.config.grants).toEqual(Object.fromEntries(GRANT_KEYS.map((k) => [k, false])));

    // Paid again: the next answer is the configuration again.
    await overdueFor(ws.tenantId, null);
    expect(await resolvedAs('admin')).toEqual(baseline);
  });
});

describe('readOnlyView', () => {
  it('does not change its input', async () => {
    await overdueFor(ws.tenantId, null);
    const { config } = await resolvedAs('admin');
    const copy = structuredClone(config);
    const view = readOnlyView(config as never);
    expect(config).toEqual(copy);
    expect(view).not.toEqual(copy);
  });
});
