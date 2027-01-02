// The CRM upgrade that brings the page Today (TUI01S06): a tenant on the CRM version before it, with
// a menu item of its own, its own change to the dashboard and its own name for the field `priority`,
// is offered the new version through the staff API. The change list holds exactly the page, its menu
// item and the two fields flagged `indexed`; after `upgrades.apply` the tenant's users have Today
// first in the menu, both fields are indexed and the tenant's own work is kept. The template is the
// test's own, made from the `templates/crm` folder, as in `crm-upgrade.test.ts`.
import { join } from 'node:path';
import {
  type ConfigDoc,
  type ConfigObject,
  DRAFT_OPS_MAX,
  parseConfigDoc,
  stackIssues,
} from '@erp/config';
import {
  applyDraftOps,
  commitVersion,
  loadAccess,
  publish,
  resetLoaderCaches,
} from '@erp/config/server';
import { getTenantDb } from '@erp/db';
import { newId } from '@erp/db/id';
import { createTestTenant, purgeTenant } from '@erp/db/testing';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { opsBetween, readTemplate, templatesDir } from '../../../tools/seed/templates.mjs';
import { type StaffTestSession, signInStaff, staffApp } from '../src/testing.ts';
import { useOwnDatabase } from './staff-tasks/beside.ts';

useOwnDatabase();

const app = staffApp();
const P = '0190f200-0000-7000-8000-';
const TODAY = `${P}000000003050`;
const NAV_TODAY = `${P}000000004050`;
const DASHBOARD = `${P}000000003001`;
const ASSIGNEE = `${P}000000011404`;
const OWNER = `${P}000000011308`;
const PRIORITY = `${P}000000011405`;
const SALES = `${P}000000002002`;
const FLAGGED = [ASSIGNEE, OWNER];
const provisioner = { userId: null, staffId: null, requestId: 'crm-upgrade-today' };
const tenantUser = { userId: newId(), staffId: null, requestId: 'crm-upgrade-today' };

/** "After": the CRM folder as it is. "Before": without the page, its menu item and the two flags. */
const after = readTemplate(join(templatesDir, 'crm')).doc as ConfigDoc;
const before: ConfigDoc = {
  ...after,
  objects: after.objects
    .filter((o) => o.id !== TODAY && o.id !== NAV_TODAY)
    .map((o) => {
      if (!FLAGGED.includes(o.id)) return o;
      const { indexed: _flag, ...body } = o.body as Record<string, unknown>;
      return { ...o, body } as unknown as ConfigObject;
    }),
};

interface Outcome {
  ok: boolean;
  issues?: unknown[];
  items?: { id: string; kind: string; key: string; change: string; units?: unknown[] }[];
}

let owner: StaffTestSession;
let tenantId = '';
let templateId = '';
const OWN_ITEM = newId();

async function ok<T>(name: string, input: unknown): Promise<T> {
  const r = await app.call(name, input, owner.cookie);
  expect(r.status, `${name} ${JSON.stringify(r.data)}`).toBe(200);
  return r.data as T;
}
/** Applies the operations in calls of at most `DRAFT_OPS_MAX`; answers the draft's revision. */
async function applyAll(rev: number, ops: ReturnType<typeof opsBetween>): Promise<number> {
  let draftRev = rev;
  for (let at = 0; at < ops.length; at += DRAFT_OPS_MAX) {
    const some = ops.slice(at, at + DRAFT_OPS_MAX);
    await ok('templates.draftApply', { templateId, draftRev, ops: some });
    draftRev += 1;
  }
  return draftRev;
}
const upgradeInput = () => ({ tenantIds: [tenantId], target: { templateId, version: 2 } });
const bodyOf = (id: string) =>
  before.objects.find((o) => o.id === id)?.body as Record<string, unknown>;

beforeAll(async () => {
  owner = await signInStaff('owner');
  const key = `crmtoday_${crypto.randomUUID().replaceAll('-', '').slice(0, 10)}`;
  templateId = (await ok<{ id: string }>('templates.create', { key, name: key })).id;
  const empty = { schemaVersion: after.schemaVersion, objects: [] };
  const rev = await applyAll(0, opsBetween(empty, before));
  await ok('templates.publish', { templateId });

  ({ tenantId } = await createTestTenant());
  const db = getTenantDb(tenantId);
  await commitVersion(db, provisioner, {
    source: 'provision',
    expectedVersion: null,
    pins: [{ templateId, version: 1 }],
    doc: empty,
    storage: 1,
  });
  // The tenant's own work.
  const draft = await applyDraftOps(db, tenantUser, {
    expectedRev: 0,
    ops: [
      {
        op: 'add',
        object: {
          id: OWN_ITEM,
          kind: 'nav_item',
          key: 'x_ours',
          body: { label: { en: 'Ours' }, order: 1, pageId: DASHBOARD },
        },
      },
      { op: 'update', id: DASHBOARD, body: { ...bodyOf(DASHBOARD), title: { en: 'Our numbers' } } },
      { op: 'update', id: PRIORITY, body: { ...bodyOf(PRIORITY), name: { en: 'Urgency' } } },
    ] as never,
  });
  await publish(db, tenantUser, { baseVersion: 1, expectedRev: draft.rev });

  await applyAll(rev, opsBetween(before, after));
  await ok('templates.publish', { templateId });
}, 60_000);

afterAll(async () => {
  if (tenantId) await purgeTenant(tenantId);
});

async function configOfSales() {
  resetLoaderCaches();
  const roles = { get: async () => [SALES], clear: () => undefined };
  const user = { id: newId() };
  return (await loadAccess({ tenantId, user, features: ['core'], roles })).config;
}

describe('a tenant on the CRM version before Today moves to the new one', () => {
  it('"before" is a sound earlier version, and its users have no page Today', async () => {
    const layer = { templateId: newId(), version: 1, doc: parseConfigDoc(before) };
    expect(stackIssues({ layers: [layer], doc: { schemaVersion: 1, objects: [] } })).toEqual([]);
    expect((await configOfSales()).pages.map((p) => p.key)).not.toContain('today');
  });

  it('is offered exactly the page, the menu item and the two field flags', async () => {
    const { results } = await ok<{ results: Outcome[] }>('upgrades.plan', upgradeInput());
    expect(results[0]).toMatchObject({ ok: true, issues: [] });
    const items = results[0]?.items ?? [];
    expect(items.map((i) => [i.kind, i.key, i.change]).sort()).toEqual([
      ['field', 'assignee', 'changed'],
      ['field', 'owner', 'changed'],
      ['nav_item', 'nav_today', 'added'],
      ['page', 'today', 'added'],
    ]);
    expect(new Set(items.map((i) => i.id))).toEqual(new Set([TODAY, NAV_TODAY, ...FLAGGED]));
  });

  it('applies: Today for the users, both fields indexed, the tenant’s own work kept', async () => {
    const { results } = await ok<{ results: Outcome[] }>('upgrades.apply', upgradeInput());
    expect(results[0], JSON.stringify(results[0])).toMatchObject({ ok: true });
    const config = await configOfSales();
    expect(config.navigation.slice(0, 3).map((i) => [i.id, i.pageId])).toEqual([
      [OWN_ITEM, DASHBOARD],
      [NAV_TODAY, TODAY],
      [`${P}000000004001`, DASHBOARD],
    ]);
    expect(config.pages.find((p) => p.id === TODAY)?.key).toBe('today');
    expect(config.pages.find((p) => p.id === DASHBOARD)?.title).toEqual({ en: 'Our numbers' });
    const fields = config.recordTypes.flatMap((t) => t.fields);
    for (const id of FLAGGED) expect(fields.find((f) => f.id === id)?.indexed, id).toBe(true);
    expect(fields.find((f) => f.id === PRIORITY)?.name).toEqual({ en: 'Urgency' });
  });
});
