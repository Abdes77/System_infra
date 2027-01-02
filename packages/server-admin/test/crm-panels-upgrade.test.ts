// The CRM upgrade that brings the block with a record's panels to the detail pages of company,
// contact and deal (step TIP14S04; Q48.1403; docs/contracts/configuration.md 10.2, row 4), on a
// real database. Two tenants on the CRM version before the block have changed their company page in
// the same way. The one whose configuration is stored as rows per object (storage 2) keeps its
// change as a patch: the page is merged, and its users get the change and the block. The one stored
// as whole documents (storage 1) keeps its own page as it is, without the block. Both get the block
// on the two pages they did not change. The template is the test's own, made from the
// `templates/crm` folder, so the shared `crm` template other files seed is untouched.
import { join } from 'node:path';
import {
  type BlockNode,
  type ConfigDoc,
  type ConfigObject,
  DRAFT_OPS_MAX,
  nodesOf,
  type PageBody,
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
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { opsBetween, readTemplate, templatesDir } from '../../../tools/seed/templates.mjs';
import { type StaffTestSession, signInStaff, staffApp } from '../src/testing.ts';
import { useOwnDatabase } from './staff-tasks/beside.ts';

useOwnDatabase();

const app = staffApp();
const P = '0190f200-0000-7000-8000-';
const ADMIN = `${P}000000002001`;
const KEYS = ['company_detail', 'contact_detail', 'deal_detail'];
const TAB_NAME = { en: 'Our facts' };
const provisioner = { userId: null, staffId: null, requestId: 'crm-panels-upgrade-test' };
const tenantUser = { userId: newId(), staffId: null, requestId: 'crm-panels-upgrade-test' };

const isPanels = (node: BlockNode) => node.type === 'module_panels';
const isPage = (o: ConfigObject) => o.kind === 'page' && KEYS.includes(o.key);
const bodyOf = (doc: ConfigDoc, key: string) =>
  structuredClone(doc.objects.find((o) => isPage(o) && o.key === key)?.body) as PageBody;

/** "After": the CRM folder as it is. */
const after = readTemplate(join(templatesDir, 'crm')).doc as ConfigDoc;
/** "Before": the same without the block. */
const before: ConfigDoc = {
  ...after,
  objects: after.objects.map((o) => {
    if (!isPage(o)) return o;
    const body = structuredClone(o.body) as PageBody;
    const { slots } = body.root;
    body.root.slots = { ...slots, details: (slots?.details ?? []).filter((n) => !isPanels(n)) };
    return { ...o, body } as ConfigObject;
  }),
};
/** What both tenants do to their company page: another name for its first tab. */
function renamed(body: PageBody): PageBody {
  const next = structuredClone(body);
  const { tabs } = next.root.settings as { tabs: { label: Record<string, string> }[] };
  if (tabs[0]) tabs[0].label = TAB_NAME;
  return next;
}

interface Outcome {
  tenantId: string;
  ok: boolean;
  issues?: unknown[];
  items?: { kind: string; key: string; change: string; reason?: string }[];
}

let owner: StaffTestSession;
let templateId = '';
let draftRev = 0;
/** The tenant in each storage. */
const tenants = { 1: '', 2: '' };
const made: string[] = [];

async function ok<T>(name: string, input: unknown): Promise<T> {
  const r = await app.call(name, input, owner.cookie);
  expect(r.status, `${name} ${JSON.stringify(r.data)}`).toBe(200);
  return r.data as T;
}
/** Publishes the next template version: one call takes at most `DRAFT_OPS_MAX` operations. */
async function publishTemplate(from: ConfigDoc, to: ConfigDoc, version: number): Promise<void> {
  const ops = opsBetween(from, to);
  for (let i = 0; i < ops.length; i += DRAFT_OPS_MAX) {
    await ok('templates.draftApply', {
      templateId,
      draftRev,
      ops: ops.slice(i, i + DRAFT_OPS_MAX),
    });
    draftRev += 1;
  }
  expect(await ok('templates.publish', { templateId })).toMatchObject({ version });
}
const upgradeInput = () => ({
  tenantIds: [tenants[1], tenants[2]],
  target: { templateId, version: 2 },
});
const changesOf = (outcome: Outcome | undefined) =>
  (outcome?.items ?? []).map((i) => [i.kind, i.key, i.change, i.reason ?? null]);
const EXPECTED = (company: [string, string | null]) => [
  ['page', 'company_detail', ...company],
  ['page', 'contact_detail', 'changed', null],
  ['page', 'deal_detail', 'changed', null],
];

/** The three pages as an admin of the tenant gets them, by key. */
async function pagesOf(tenantId: string): Promise<Record<string, BlockNode>> {
  resetLoaderCaches();
  const user = newId();
  const roles: RoleCache = {
    get: async (_db, userId) => (userId === user ? [ADMIN] : []),
    clear: () => undefined,
  };
  const { config } = await loadAccess({ tenantId, user: { id: user }, features: ['core'], roles });
  const pages = config.pages.filter((p) => KEYS.includes(p.key));
  return Object.fromEntries(pages.map((p) => [p.key, p.root]));
}

beforeAll(async () => {
  owner = await signInStaff('owner');
  const key = `crmpan_${crypto.randomUUID().replaceAll('-', '').slice(0, 10)}`;
  const { id } = await ok<{ id: string }>('templates.create', { key, name: `CRM panels ${key}` });
  templateId = id;
  await publishTemplate({ schemaVersion: after.schemaVersion, objects: [] }, before, 1);

  const page = before.objects.find((o) => isPage(o) && o.key === 'company_detail');
  for (const storage of [1, 2] as const) {
    const { tenantId } = await createTestTenant();
    tenants[storage] = tenantId;
    made.push(tenantId);
    const db = getTenantDb(tenantId);
    await commitVersion(db, provisioner, {
      source: 'provision',
      expectedVersion: null,
      pins: [{ templateId, version: 1 }],
      doc: { schemaVersion: after.schemaVersion, objects: [] },
      storage,
    });
    const body = renamed(bodyOf(before, 'company_detail'));
    const draft = await applyDraftOps(db, tenantUser, {
      expectedRev: 0,
      ops: [{ op: 'update', id: page?.id, body }] as never,
    });
    await publish(db, tenantUser, { baseVersion: 1, expectedRev: draft.rev });
  }
  await publishTemplate(before, after, 2);
}, 60_000);

afterAll(async () => {
  for (const tenantId of made) await purgeTenant(tenantId);
});

describe('tenants with a changed company page move to the CRM version with the block', () => {
  it('the change is stored as a whole body in storage 1 and as a patch in storage 2', async () => {
    const entryOf = async (tenantId: string) =>
      (await getPublished(getTenantDb(tenantId)))?.doc.objects;
    const whole = await entryOf(tenants[1]);
    expect(whole).toHaveLength(1);
    expect(whole?.[0]).toMatchObject({ body: renamed(bodyOf(before, 'company_detail')) });
    const patched = await entryOf(tenants[2]);
    expect(patched).toHaveLength(1);
    expect(patched?.[0]).toHaveProperty('patch');
    expect(patched?.[0]).not.toHaveProperty('body');
    for (const tenantId of made) {
      const pages = await pagesOf(tenantId);
      expect(Object.keys(pages).sort()).toEqual(KEYS);
      expect(pages.company_detail).toEqual(renamed(bodyOf(before, 'company_detail')).root);
      expect(Object.values(pages).flatMap(nodesOf).filter(isPanels)).toEqual([]);
    }
  });

  it('plans the company page as kept or merged, the two others as changed, nothing else', async () => {
    const { results } = await ok<{ results: Outcome[] }>('upgrades.plan', upgradeInput());
    expect(results.map((r) => [r.tenantId, r.ok, r.issues])).toEqual([
      [tenants[1], true, []],
      [tenants[2], true, []],
    ]);
    expect(changesOf(results[0])).toEqual(EXPECTED(['kept', 'overridden']));
    expect(changesOf(results[1])).toEqual(EXPECTED(['merged', null]));
  });

  it('applies: the change stays for both, the block arrives where it is a patch', async () => {
    const { results } = await ok<{ results: Outcome[] }>('upgrades.apply', upgradeInput());
    expect(
      results.map((r) => [r.tenantId, r.ok]),
      JSON.stringify(results),
    ).toEqual([
      [tenants[1], true],
      [tenants[2], true],
    ]);
    for (const tenantId of made) {
      expect(await getPublished(getTenantDb(tenantId))).toMatchObject({
        pins: [{ templateId, version: 2 }],
      });
    }
    const contact = bodyOf(after, 'contact_detail').root;
    const deal = bodyOf(after, 'deal_detail').root;
    for (const root of [contact, deal]) expect(nodesOf(root).filter(isPanels)).toHaveLength(1);

    const patched = renamed(bodyOf(after, 'company_detail')).root;
    expect(nodesOf(patched).filter(isPanels)).toHaveLength(1);
    expect(await pagesOf(tenants[2])).toEqual({
      company_detail: patched,
      contact_detail: contact,
      deal_detail: deal,
    });
    expect(await pagesOf(tenants[1])).toEqual({
      company_detail: renamed(bodyOf(before, 'company_detail')).root,
      contact_detail: contact,
      deal_detail: deal,
    });
  });
});
