// The CRM upgrade that brings quotes, quote lines, interactions and the quote print template (step
// T10DS04; design part 10, 2.32; spec Q10.77): a tenant on the CRM version before track T10D, with
// a field of its own on `deal` and its own change to the dashboard page, is offered the new
// version through the staff API. Its change list holds exactly the track's additions and the three
// roles as changed, with no issue, conflict or choice; after `upgrades.apply` the tenant's users
// get the three record types with their fields, the role rules on them (each role's answers on the
// new types are its answers on `deal`; `viewer` does not see quote money) and the quote print
// template, and the tenant's own field and page change are kept. The template is the test's own,
// made from the `templates/crm` folder, so the shared `crm` template other files seed is untouched.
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
  getPublished,
  loadAccess,
  publish,
  resetLoaderCaches,
} from '@erp/config/server';
import { getTenantDb } from '@erp/db';
import { newId } from '@erp/db/id';
import { createTestTenant, purgeTenant } from '@erp/db/testing';
import type { RoleCache } from '@erp/permissions/server';
import { listTemplates } from '@erp/server/print';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { opsBetween, readTemplate, templatesDir } from '../../../tools/seed/templates.mjs';
import { type StaffTestSession, signInStaff, staffApp } from '../src/testing.ts';

const app = staffApp();
const P = '0190f200-0000-7000-8000-';
const DEAL = `${P}000000000103`;
const QUOTE = `${P}000000000106`;
const QUOTE_LINE = `${P}000000000107`;
const INTERACTION = `${P}000000000108`;
const NEW_TYPES = [QUOTE, QUOTE_LINE, INTERACTION];
const QUOTE_PRINT = `${P}000000003018`;
const DASHBOARD = `${P}000000003001`;
const ROLE = { admin: `${P}000000002001`, viewer: `${P}000000002003` } as const;
/** The quote money fields `viewer` may not see (T10DS01): total, unit price, amount. */
const MONEY = {
  [QUOTE]: [`${P}000000011609`],
  [QUOTE_LINE]: [`${P}000000011706`, `${P}000000011708`],
} as Record<string, string[]>;
const FEATURES = ['core', 'print.templates'];
const provisioner = { userId: null, staffId: null, requestId: 'crm-upgrade-test' };
const tenantUser = { userId: newId(), staffId: null, requestId: 'crm-upgrade-test' };

const typeIdOf = (o: ConfigObject): string | undefined => (o.body as { typeId?: string }).typeId;
const isNew = (o: ConfigObject): boolean =>
  NEW_TYPES.includes(o.id) || NEW_TYPES.includes(typeIdOf(o) ?? '') || o.id === QUOTE_PRINT;

const crm = readTemplate(join(templatesDir, 'crm'));
/** "After": the CRM folder as it is. */
const after = crm.doc;
/** The objects of this track, which "before" does not have. */
const removedIds = after.objects.filter(isNew).map((o) => o.id);

/** "Before": the CRM document without the track's types, their fields, the page and role rules. */
function withoutTrack(doc: ConfigDoc): ConfigDoc {
  const objects = doc.objects
    .filter((o) => !isNew(o))
    .map((o) => {
      if (o.kind !== 'role') return o;
      const body = o.body as { rules: Record<string, unknown> };
      const rules = Object.fromEntries(
        Object.entries(body.rules).filter(([typeId]) => !NEW_TYPES.includes(typeId)),
      );
      return { ...o, body: { ...body, rules } } as ConfigObject;
    });
  return { ...doc, objects };
}
const before = withoutTrack(after);

interface Item {
  id: string;
  kind: string;
  key: string;
  change: string;
  units?: unknown[];
}
interface Outcome {
  tenantId: string;
  ok: boolean;
  code?: string;
  issues?: unknown[];
  items?: Item[];
  version?: number;
  to?: { version: number };
}

/** A role cache that knows the roles of each user as given. */
const rolesOf = (table: Record<string, string[]>): RoleCache => ({
  get: async (_db, userId) => [...(table[userId] ?? [])],
  clear: () => undefined,
});

let owner: StaffTestSession;
let templateId = '';
let tenantId = '';
const OWN_FIELD = newId();
const OWN_TITLE = 'Our sales dashboard';

async function ok<T>(res: Promise<{ status: number; data: unknown }>, label: string): Promise<T> {
  const r = await res;
  expect(r.status, `${label} ${JSON.stringify(r.data)}`).toBe(200);
  return r.data as T;
}
const call = (name: string, input: unknown) => app.call(name, input, owner.cookie);
/**
 * Applies the operations to the draft of the template in calls of at most `DRAFT_OPS_MAX`, as the
 * builder does; answers the draft's revision, which each call raises by one.
 */
async function applyAll(
  rev: number,
  ops: ReturnType<typeof opsBetween>,
  label: string,
): Promise<number> {
  let draftRev = rev;
  for (let at = 0; at < ops.length; at += DRAFT_OPS_MAX) {
    const some = ops.slice(at, at + DRAFT_OPS_MAX);
    await ok(call('templates.draftApply', { templateId, draftRev, ops: some }), label);
    draftRev += 1;
  }
  return draftRev;
}
const upgradeInput = () => ({ tenantIds: [tenantId], target: { templateId, version: 2 } });

beforeAll(async () => {
  owner = await signInStaff('owner');
  const key = `crmup_${crypto.randomUUID().replaceAll('-', '').slice(0, 10)}`;
  const made = await ok<{ id: string }>(
    call('templates.create', { key, name: `CRM upgrade ${key}` }),
    'create',
  );
  templateId = made.id;
  // Version 1: the CRM as it was before this track.
  const empty = { schemaVersion: after.schemaVersion, objects: [] };
  const rev = await applyAll(0, opsBetween(empty, before), 'draftApply v1');
  expect(await ok(call('templates.publish', { templateId }), 'publish v1')).toMatchObject({
    version: 1,
  });

  // A tenant on version 1 that publishes work of its own: a field on deal and its own dashboard.
  ({ tenantId } = await createTestTenant());
  const db = getTenantDb(tenantId);
  await commitVersion(db, provisioner, {
    source: 'provision',
    expectedVersion: null,
    pins: [{ templateId, version: 1 }],
    doc: { schemaVersion: after.schemaVersion, objects: [] },
    storage: 1,
  });
  const dashboard = before.objects.find((o) => o.id === DASHBOARD) as ConfigObject;
  const dashboardBody = dashboard.body as { title: Record<string, string> };
  const draft = await applyDraftOps(db, tenantUser, {
    expectedRev: 0,
    ops: [
      {
        op: 'add',
        object: {
          id: OWN_FIELD,
          kind: 'field',
          key: 'x_region',
          body: { typeId: DEAL, type: 'text', name: { en: 'Region' }, order: 900 },
        },
      },
      { op: 'update', id: DASHBOARD, body: { ...dashboardBody, title: { en: OWN_TITLE } } },
    ] as never,
  });
  await publish(db, tenantUser, { baseVersion: 1, expectedRev: draft.rev });

  // Version 2: the CRM folder as it is now; the procedures bump each changed object's `rev`.
  await applyAll(rev, opsBetween(before, after), 'draftApply v2');
  expect(await ok(call('templates.publish', { templateId }), 'publish v2')).toMatchObject({
    version: 2,
  });
}, 60_000);

afterAll(async () => {
  if (tenantId) await purgeTenant(tenantId);
});

describe('a tenant on the CRM version before quotes moves to the new one', () => {
  it('"before" is a sound earlier version of the CRM template', () => {
    expect(removedIds).toEqual(expect.arrayContaining([...NEW_TYPES, QUOTE_PRINT]));
    expect(before.objects.length).toBe(after.objects.length - removedIds.length);
    // No object, rule or reference of "before" names a removed id.
    const text = JSON.stringify(before);
    for (const id of removedIds) expect(text, id).not.toContain(id);
    const layer = { templateId: newId(), version: 1, doc: parseConfigDoc(before) };
    expect(stackIssues({ layers: [layer], doc: { schemaVersion: 1, objects: [] } })).toEqual([]);
  });

  it('plans exactly the additions and the three changed roles, without an issue', async () => {
    const planned = await ok<{ results: Outcome[] }>(call('upgrades.plan', upgradeInput()), 'plan');
    const [plan] = planned.results;
    expect(plan).toMatchObject({ tenantId, ok: true, issues: [], to: { version: 2 } });
    const items = plan?.items ?? [];
    const added = items.filter((i) => i.change === 'added');
    expect(new Set(added.map((i) => i.id))).toEqual(new Set(removedIds));
    expect(added).toHaveLength(removedIds.length);
    const others = items.filter((i) => i.change !== 'added');
    expect(others.map((i) => [i.kind, i.key, i.change]).sort()).toEqual([
      ['role', 'admin', 'changed'],
      ['role', 'sales', 'changed'],
      ['role', 'viewer', 'changed'],
    ]);
    // No conflict, nothing merged that would need a choice; the tenant's own work is not named.
    for (const item of items) {
      expect(item.change, item.key).not.toMatch(/conflict|merged/);
      expect(item.units, item.key).toBeUndefined();
    }
    const named = items.map((i) => i.id);
    expect(named).not.toContain(OWN_FIELD);
    expect(named).not.toContain(DASHBOARD);
  });

  it('applies: the types, the role answers and the print template, the tenant’s work kept', async () => {
    const applied = await ok<{ results: Outcome[] }>(
      call('upgrades.apply', upgradeInput()),
      'apply',
    );
    const [result] = applied.results;
    expect(result, JSON.stringify(result)).toMatchObject({
      tenantId,
      ok: true,
      to: { version: 2 },
    });
    expect(await getPublished(getTenantDb(tenantId))).toMatchObject({
      pins: [{ templateId, version: 2 }],
    });

    resetLoaderCaches();
    const [ADMIN_USER, VIEWER_USER] = [newId(), newId()];
    const roles = rolesOf({ [ADMIN_USER]: [ROLE.admin], [VIEWER_USER]: [ROLE.viewer] });
    const configOf = async (user: string) =>
      (await loadAccess({ tenantId, user: { id: user }, features: FEATURES, roles })).config;
    const want = (typeId: string) =>
      after.objects.filter((o) => o.kind === 'field' && typeIdOf(o) === typeId).map((o) => o.id);

    for (const [name, user] of [
      ['admin', ADMIN_USER],
      ['viewer', VIEWER_USER],
    ] as const) {
      const config = await configOf(user);
      const typeOf = (id: string) => config.recordTypes.find((t) => t.id === id);
      const deal = typeOf(DEAL);
      expect(deal, name).toBeTruthy();
      // The tenant's own field and page change are kept.
      expect(deal?.fields.find((f) => f.id === OWN_FIELD)?.key, name).toBe('x_region');
      expect(config.pages.find((p) => p.id === DASHBOARD)?.title, name).toEqual({ en: OWN_TITLE });
      for (const typeId of NEW_TYPES) {
        const type = typeOf(typeId);
        expect(type, `${name} ${typeId}`).toBeTruthy();
        // Each role's access on the new types equals its access on deal.
        expect(type?.access, `${name} ${typeId}`).toEqual(deal?.access);
        const hidden = name === 'viewer' ? (MONEY[typeId] ?? []) : [];
        const fields = type?.fields.map((f) => f.id) ?? [];
        expect(new Set(fields), `${name} ${typeId}`).toEqual(
          new Set(want(typeId).filter((id) => !hidden.includes(id))),
        );
        for (const id of MONEY[typeId] ?? []) {
          if (name === 'admin') expect(fields, `admin ${id}`).toContain(id);
          else expect(fields, `viewer ${id}`).not.toContain(id);
        }
      }
      if (name === 'admin') {
        expect(deal?.access.create.allow).toBe(true);
        expect(deal?.access.update.allow).toBe(true);
      } else {
        expect(deal?.access.read.allow).toBe(true);
        expect(deal?.access.create.allow).toBe(false);
        expect(deal?.access.update.allow).toBe(false);
        expect(deal?.access.delete.allow).toBe(false);
      }
      expect(listTemplates(config, QUOTE, 'en'), name).toEqual([
        { pageId: QUOTE_PRINT, title: 'Quote' },
      ]);
    }
  });
});
