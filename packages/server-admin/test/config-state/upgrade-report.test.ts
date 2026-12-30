// T12HS06: the report `applyUpgrade` makes after the tenant's transaction, with something between the
// two. A version the tenant published and its job reported meanwhile stays, and a report the
// platform does not take changes nothing of the upgrade's outcome: the version is written, and the
// next report says it.
import { commitVersion, getPublished } from '@erp/config/server';
import { getTenantDb, platformApi } from '@erp/db';
import { newId } from '@erp/db/id';
import { createTestTenant, purgeTenant, withConn } from '@erp/db/testing';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import {
  applyUpgrade,
  createTemplate,
  publishTemplateVersion,
  saveTemplateDraft,
} from '../../src/config/index.ts';

const hooks = vi.hoisted(() => ({
  /** Runs once, right after the next upgrade of a tenant committed. */
  committed: null as null | (() => Promise<void>),
  /** The next report of the staff side fails. */
  refuse: false,
}));
vi.mock('@erp/config/server', async (importActual) => {
  const actual = await importActual<typeof import('@erp/config/server')>();
  return {
    ...actual,
    commitVersion: async (...args: Parameters<typeof actual.commitVersion>) => {
      const info = await actual.commitVersion(...args);
      const then = info.source === 'upgrade' ? hooks.committed : null;
      if (then) {
        hooks.committed = null;
        await then();
      }
      return info;
    },
  };
});
vi.mock('@erp/db', async (importActual) => {
  const actual = await importActual<typeof import('@erp/db')>();
  return {
    ...actual,
    reportConfigStates: async (...args: Parameters<typeof actual.reportConfigStates>) => {
      if (hooks.refuse) {
        hooks.refuse = false;
        throw new Error('the platform database does not answer');
      }
      return actual.reportConfigStates(...args);
    },
  };
});

const actor = { userId: null, staffId: null, requestId: 't12h-upgrade-report' };
const tenants: string[] = [];
let templateId = '';

const doc = { schemaVersion: 1 as const, objects: [] };
async function tenant() {
  const { tenantId } = await createTestTenant();
  tenants.push(tenantId);
  const db = getTenantDb(tenantId);
  const pins = [{ templateId, version: 1 }];
  await commitVersion(db, actor, { source: 'provision', expectedVersion: null, pins, doc });
  return db;
}
const rowOf = async (tenantId: string) =>
  (
    await withConn('admin', 'platform', (c) =>
      c.query(
        `select published_version as version, reported_by as by
           from platform.tenant_config_state where tenant_id = $1::uuid`,
        [tenantId],
      ),
    )
  )[0];

beforeAll(async () => {
  await withConn('admin', 'platform', async (conn) => {
    const key = `t12h_up_${newId().slice(-10)}`;
    templateId = (await createTemplate(conn, actor, { key, name: 'Report' })).id;
    for (const name of ['thing', 'other']) {
      const body = { name: { en: name }, pluralName: { en: name }, storage: 'json' };
      await saveTemplateDraft(conn, actor, templateId, [
        { op: 'add', object: { id: newId(), kind: 'record_type', key: name, body } },
      ] as Parameters<typeof saveTemplateDraft>[3]);
      await publishTemplateVersion(conn, actor, templateId);
    }
  });
});
afterAll(async () => {
  for (const id of tenants) await purgeTenant(id);
});

describe('the report of an upgrade', () => {
  it('leaves a newer version alone that the tenant published and reported meanwhile', async () => {
    const db = await tenant();
    hooks.committed = async () => {
      const now = await getPublished(db);
      const info = await commitVersion(db, actor, {
        source: 'upgrade',
        expectedVersion: 2,
        pins: now?.pins ?? [],
        doc,
      });
      await platformApi('client').tenant_config_report(db.tenantId, info.version, info.pins, null);
    };
    const [outcome] = await applyUpgrade([db.tenantId], { templateId, version: 2 }, actor);
    expect(outcome).toMatchObject({ ok: true, version: 2 });
    expect(await rowOf(db.tenantId)).toEqual({ version: 3, by: 'erp_client' });
  });

  it('that fails leaves the upgrade written and told as such', async () => {
    const db = await tenant();
    const logged = vi.spyOn(console, 'error').mockImplementation(() => {});
    try {
      hooks.refuse = true;
      const [outcome] = await applyUpgrade([db.tenantId], { templateId, version: 2 }, actor);
      expect(outcome).toMatchObject({ ok: true, version: 2 });
      expect(logged.mock.calls.map((c) => c[0])).toEqual([
        `upgrade: reporting tenant ${db.tenantId} failed`,
      ]);
    } finally {
      logged.mockRestore();
    }
    expect((await getPublished(db))?.version).toBe(2);
    expect(await rowOf(db.tenantId)).toBeUndefined();
  });
});
