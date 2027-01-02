// T12HS06: `tenants.get`, `templates.versions` and `upgrades.candidates` answer from
// `platform.tenant_config_state`, through the staff app: a new workspace and an upgrade show in the
// next call with no worker; an active tenant, a closed one, one without a configuration and one that
// never reported; a row a client filled with what is no pin; and what the health refresh reports of
// the page it read.
import { join } from 'node:path';
import { commitVersion } from '@erp/config/server';
import { getTenantDb, platformApi, type TenantDb } from '@erp/db';
import { newId } from '@erp/db/id';
import { createTestTenant, purgeTenant, withConn } from '@erp/db/testing';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { seedTemplate, templatesDir } from '../../../../tools/seed/templates.mjs';
import { refreshHealthPage } from '../../src/fleet/health.ts';
import { type StaffTestSession, signInStaff, staffApp } from '../../src/testing.ts';
import { useOwnDatabase } from '../staff-tasks/beside.ts';

useOwnDatabase();

const app = staffApp();
const SUFFIX = newId().replaceAll('-', '').slice(-10);
const KEY = `t12h_${SUFFIX}`;
const actor = { userId: null, staffId: null, requestId: 't12h-readers' };
const TYPE = newId();

let owner: StaffTestSession;
let templateId = '';
const tenants: string[] = [];

const call = async <T>(name: string, input: unknown): Promise<T> => {
  const answer = await app.call(name, input, owner.cookie);
  expect(answer.status, `${name}: ${JSON.stringify(answer.data)}`).toBe(200);
  return answer.data as T;
};
type Config = { version: number; pins: { templateId: string; key: string; version: number }[] };
const configOf = async (tenantId: string) =>
  (await call<{ id: string; config: Config | null }>('tenants.get', { tenantId })).config;
/** This file's tenants that `upgrades.candidates` offers, with their version. */
const candidates = async (version = 2) =>
  (
    await call<{ tenants: { id: string; version: number }[] }>('upgrades.candidates', {
      templateId,
      version,
    })
  ).tenants.map((t) => [t.id, t.version]);
/** How many tenants pin each version of this file's template. */
const pinned = async () =>
  Object.fromEntries(
    (
      await call<{ versions: { version: number; pinnedBy: number }[] }>('templates.versions', {
        templateId,
      })
    ).versions.map((v) => [v.version, v.pinnedBy]),
  );
const config = (version: number, pin: number): Config => ({
  version,
  pins: [{ templateId, key: KEY, version: pin }],
});

const platform = (text: string, params: unknown[]) =>
  withConn('migrator', 'platform', (c) => c.query(text, params));
const rowOf = async (tenantId: string) =>
  (
    await platform(
      `select published_version as version, pins, reported_by as by
         from platform.tenant_config_state where tenant_id = $1::uuid`,
      [tenantId],
    )
  )[0];

const close = (id: string) =>
  platform(`update platform.tenants set status = 'closed' where id = $1::uuid`, [id]);

const doc = { schemaVersion: 1 as const, objects: [] };
/** A tenant with version 1 on version 1 of the template; not reported yet. */
async function tenant(): Promise<TenantDb> {
  const { tenantId } = await createTestTenant();
  tenants.push(tenantId);
  const db = getTenantDb(tenantId);
  const pins = [{ templateId, version: 1 }];
  await commitVersion(db, actor, { source: 'provision', expectedVersion: null, pins, doc });
  return db;
}
const NOW = new Date();
const refresh = (ids: string[], tenantDb?: (id: string) => TenantDb) =>
  refreshHealthPage(ids, { now: NOW, deps: tenantDb ? { tenantDb } : {} });

beforeAll(async () => {
  owner = await signInStaff('owner');
  templateId = (await call<{ id: string }>('templates.create', { key: KEY, name: KEY })).id;
  const body = { name: { en: 'Thing' }, pluralName: { en: 'Things' }, storage: 'json' };
  const first = await call<{ draftRev: number }>('templates.draftApply', {
    templateId,
    draftRev: 0,
    ops: [{ op: 'add', object: { id: TYPE, kind: 'record_type', key: 'thing', body } }],
  });
  await call('templates.publish', { templateId });
  const field = { typeId: TYPE, name: { en: 'Code' }, type: 'text', order: 10 };
  await call('templates.draftApply', {
    templateId,
    draftRev: 0,
    ops: [{ op: 'add', object: { id: newId(), kind: 'field', key: 'code', body: field } }],
  });
  expect(first).toBeDefined();
  await call('templates.publish', { templateId });
}, 60_000);
afterAll(async () => {
  for (const id of tenants) await purgeTenant(id);
}, 60_000);

describe('the readers of the staff side', () => {
  it('tenants.create, then tenants.get in the next call: version 1 on the newest template', async () => {
    await platform(
      `insert into platform.plans (key, name) values ('standard', 'Standard') on conflict do nothing`,
      [],
    );
    await withConn('admin', 'platform', (conn) =>
      seedTemplate(conn, actor, join(templatesDir, 'crm')),
    );
    const made = await call<{ id: string }>('tenants.create', {
      name: `Company ${SUFFIX}`,
      subdomain: `r${SUFFIX}`,
      ownerEmail: `owner.${SUFFIX}@example.test`,
      planKey: 'standard',
    });
    const newest = await platformApi('admin').latest_template('crm');
    expect(await configOf(made.id)).toEqual({
      version: 1,
      pins: [{ templateId: newest?.templateId, key: 'crm', version: newest?.version }],
    });
  }, 60_000);

  it('upgrades.apply and rollback, then upgrades.candidates in the next call: the new version', async () => {
    const db = await tenant();
    await refresh([db.tenantId]);
    expect(await candidates()).toEqual([[db.tenantId, 1]]);
    expect(await pinned()).toEqual({ 1: 1, 2: 0 });

    const target = { templateId, version: 2 };
    await call('upgrades.apply', { tenantIds: [db.tenantId], target });
    expect(await candidates()).toEqual([]);
    expect(await configOf(db.tenantId)).toEqual(config(2, 2));
    expect(await pinned()).toEqual({ 1: 0, 2: 1 });

    await call('upgrades.rollback', { tenantId: db.tenantId });
    expect(await candidates()).toEqual([[db.tenantId, 1]]);
    expect(await configOf(db.tenantId)).toEqual(config(3, 1));
    await close(db.tenantId);
  }, 60_000);

  it('a normal, a closed, an unreported tenant and one without a configuration', async () => {
    const [normal, closed, unreported] = [await tenant(), await tenant(), await tenant()];
    const empty = (await createTestTenant()).tenantId;
    tenants.push(empty);
    await refresh([normal.tenantId, closed.tenantId, empty]);
    await close(closed.tenantId);

    expect(await rowOf(empty)).toEqual({ version: 0, pins: [], by: 'erp_admin' });
    expect(await rowOf(unreported.tenantId)).toBeUndefined();
    expect(await configOf(normal.tenantId)).toEqual(config(1, 1));
    expect(await configOf(closed.tenantId)).toEqual(config(1, 1));
    expect(await configOf(unreported.tenantId)).toBeNull();
    expect(await configOf(empty)).toBeNull();
    // Closed tenants are never upgraded and do not count.
    expect(await candidates()).toEqual([[normal.tenantId, 1]]);
    expect(await candidates(1)).toEqual([]);
    expect(await pinned()).toEqual({ 1: 1, 2: 0 });

    // A tenant whose database no process here can open is a row like any other.
    await platform(
      `insert into platform.databases (id, region, note)
       select $1, region, 'readers.test' from platform.databases where id = 'main'`,
      [`rd_${SUFFIX}`],
    );
    const moveTo = (id: string) =>
      platform('update platform.tenants set database_id = $2 where id = $1::uuid', [
        normal.tenantId,
        id,
      ]);
    const [home] = await platform(
      'select database_id as id from platform.tenants where id = $1::uuid',
      [normal.tenantId],
    );
    await moveTo(`rd_${SUFFIX}`);
    try {
      expect(await configOf(normal.tenantId)).toEqual(config(1, 1));
      expect(await candidates()).toEqual([[normal.tenantId, 1]]);
      expect(await pinned()).toEqual({ 1: 1, 2: 0 });
    } finally {
      await moveTo(String(home?.id));
      await platform('delete from platform.databases where id = $1', [`rd_${SUFFIX}`]);
    }
  }, 60_000);

  it('a row of a client that holds no pins breaks no page', async () => {
    const db = await tenant();
    const forge = (pins: unknown) =>
      platformApi('client').tenant_config_report(db.tenantId, 7, pins as never, null);
    await forge([
      null,
      5,
      'x',
      { templateId: 'no uuid', version: 1 },
      { templateId, version: 'one' },
      { templateId, version: 1.5 },
      { templateId, version: -1 },
    ]);
    expect(await configOf(db.tenantId)).toEqual({ version: 7, pins: [] });
    const others = (await candidates()).filter(([id]) => id === db.tenantId);
    expect(others).toEqual([]);
    await pinned();
  }, 60_000);
});

describe('what the health refresh reports', () => {
  it('a page in one go; a tenant it could not read reports nothing', async () => {
    const [a, b, broken] = [await tenant(), await tenant(), await tenant()];
    const ids = [a.tenantId, b.tenantId, broken.tenantId];
    const unreadable: TenantDb = {
      tenantId: broken.tenantId,
      read: () => Promise.reject(new Error('the tenant database cannot be read')),
    };
    const answer = await refresh(ids, (id) =>
      id === broken.tenantId ? unreadable : getTenantDb(id, 'admin'),
    );
    expect(answer).toEqual({ refreshed: 3, unreadable: 1 });
    for (const db of [a, b]) {
      expect(await rowOf(db.tenantId)).toEqual({
        version: 1,
        pins: [{ templateId, version: 1 }],
        by: 'erp_admin',
      });
    }
    expect(await rowOf(broken.tenantId)).toBeUndefined();
  }, 60_000);

  it('a tenant that publishes and reports between the read and the statement keeps its newer row', async () => {
    const [moving, other] = [await tenant(), await tenant()];
    await refresh([moving.tenantId, other.tenantId]);
    const meanwhile = (id: string): TenantDb => {
      const db = getTenantDb(id, 'admin');
      if (id !== moving.tenantId) return db;
      return {
        ...db,
        async read(fn) {
          const result = await db.read(fn);
          const info = await commitVersion(moving, actor, {
            source: 'upgrade',
            expectedVersion: 1,
            pins: [{ templateId, version: 2 }],
            doc,
          });
          await platformApi('client').tenant_config_report(id, info.version, info.pins, null);
          return result;
        },
      };
    };
    await platformApi('client').tenant_config_report(other.tenantId, 9, [], null);
    await refresh([moving.tenantId, other.tenantId], meanwhile);
    expect(await rowOf(moving.tenantId)).toEqual({
      version: 2,
      pins: [{ templateId, version: 2 }],
      by: 'erp_client',
    });
    // The rest of the page is written all the same: a wrong report from before is put right.
    expect(await rowOf(other.tenantId)).toMatchObject({ version: 1, by: 'erp_admin' });
  }, 60_000);
});
