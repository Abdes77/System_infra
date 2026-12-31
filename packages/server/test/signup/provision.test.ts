// provision(signupId): one tenant however often it runs, the first configuration version on
// the newest CRM template, the owner's role and billing user, funnel events, and the duration.
import { CONFIG_SCHEMA_VERSION } from '@erp/config';
import { getPublished } from '@erp/config/server';
import { getTenantDb, platformApi } from '@erp/db';
import { closeConnections } from '@erp/db/testing';
import { getUserRoleIds } from '@erp/permissions/server';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { provision } from '../../src/provision.ts';
import { signInAs, testApp } from '../../src/testing.ts';
import {
  DOMAIN,
  ensureCrmTemplate,
  ensureStandardPlan,
  funnelCount,
  funnelOf,
  isVerified,
  leftoversOf,
  signupOf,
  startSignup,
} from './support.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  await closeConnections();
  vi.resetModules();
});

beforeAll(async () => {
  await ensureStandardPlan();
  await ensureCrmTemplate();
});

describe('provision', () => {
  it('makes a working workspace, and a second run gives the same one', async () => {
    const signup = await startSignup();
    await platformApi().funnel_track(signup.id, null, 'signup_started');

    const first = await provision(signup.id);
    const second = await provision(signup.id);
    expect(second.tenantId).toBe(first.tenantId);
    expect(first.host).toBe(`${signup.subdomain}.${DOMAIN}`);
    expect(await leftoversOf(first.tenantId)).toEqual({
      tenants: 1,
      domains: 1,
      organizations: 1,
      members: 1,
    });

    const after = await signupOf(signup.id);
    expect(after).toMatchObject({ status: 'provisioned', tenantId: first.tenantId });
    expect(await platformApi().resolve_host(first.host)).toMatchObject({
      tenantId: first.tenantId,
      status: 'active',
    });
    // The billing user is the owner.
    expect((await platformApi().tenant_runtime(first.tenantId))?.billingUserId).toBe(signup.userId);

    // One configuration version, pinned to the newest CRM template, made by provisioning.
    const crm = await platformApi().latest_template('crm');
    const db = getTenantDb(first.tenantId);
    const published = await getPublished(db);
    expect(published).toMatchObject({
      version: 1,
      source: 'provision',
      pins: [{ templateId: crm?.templateId, version: crm?.version }],
    });

    // The owner holds the template's admin role.
    const adminRole = (
      (crm as { doc: unknown }).doc as { objects: { kind: string; key: string; id: string }[] }
    ).objects.find((o) => o.kind === 'role' && o.key === 'admin');
    expect(await getUserRoleIds(db, signup.userId as string)).toEqual([adminRole?.id]);

    // The owner's address stays unproven: the first sign-in is by code (S046).
    expect(await isVerified(signup.userId as string)).toBe(false);
  });

  it('lets the owner sign in by code on the workspace, as a first sign-in', async () => {
    const signup = await startSignup();
    const { host } = await provision(signup.id);
    const session = await signInAs(signup.email, host);
    const me = await testApp().as(session, host).call('me.get');
    expect(me.status).toBe(200);
    expect((me.data as { user: { email: string } }).user.email).toBe(signup.email);
  });

  it('records payment_completed once, with the tenant id', async () => {
    const signup = await startSignup();
    const { tenantId } = await provision(signup.id);
    await provision(signup.id);
    expect(await funnelOf(signup.id)).toEqual({ payment_completed: tenantId });
    expect(await funnelCount(signup.id)).toBe(1);
  });

  it('finishes in under five seconds and reports how long it took', async () => {
    const signup = await startSignup();
    const wall = performance.now();
    const { durationMs } = await provision(signup.id);
    const elapsed = performance.now() - wall;
    expect(durationMs).toBeGreaterThan(0);
    expect(durationMs).toBeLessThan(5000);
    expect(durationMs).toBeLessThanOrEqual(Math.ceil(elapsed));
  });

  it('starts a new tenant in storage 2 (rows per object), or in 1 when asked for (T04S06)', async () => {
    const formOf = (tenantId: string) =>
      getTenantDb(tenantId).read((tx) =>
        tx.query(
          `select s.storage, v.doc ? 'objects' as whole,
                  (select count(*)::int from tenant.config_object_revs) as revs
             from tenant.config_state s
             join tenant.config_versions v
               on v.tenant_id = s.tenant_id and v.version = s.published_version`,
        ),
      );
    const crm = await platformApi().latest_template('crm');
    const pins = [{ templateId: crm?.templateId, version: crm?.version }];
    const rows = await provision((await startSignup()).id);
    expect(await formOf(rows.tenantId)).toEqual([{ storage: 2, whole: false, revs: 0 }]);
    const documents = await provision((await startSignup()).id, { configStorage: 1 });
    expect(await formOf(documents.tenantId)).toEqual([{ storage: 1, whole: true, revs: 0 }]);
    // Both read the same through the store.
    for (const { tenantId } of [rows, documents]) {
      expect(await getPublished(getTenantDb(tenantId))).toMatchObject({
        version: 1,
        pins,
        doc: { schemaVersion: CONFIG_SCHEMA_VERSION, objects: [] },
      });
    }
  });

  it('refuses a signup that does not exist', async () => {
    await expect(provision('0190f300-0000-7000-8000-00000000dead')).rejects.toMatchObject({
      reason: 'signup_not_found',
    });
  });
});
