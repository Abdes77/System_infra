// How tenants that exist get the narrower rule of chain F repair F3 (the lines of a quote follow
// the quote): by the ordinary template upgrade. "Before" is the CRM folder with the three rules of
// the role `sales` for `quote_line` as they were (no link to the quote); "after" is the folder as
// it is. A tenant that left the role alone is offered exactly one change, the role `sales`, with no
// issue, conflict or choice, and holds the new rules once the upgrade is applied. A tenant that
// replaced the role with its own keeps its own (configuration.md §10.2, row 4): the plan lists it
// as `kept`, `overridden`, which is how staff see who still has the wider rule. The template is
// the test's own, made from the `templates/crm` folder, so the shared `crm` template is untouched.
import { join } from 'node:path';
import {
  type ConfigDoc,
  type ConfigObject,
  DRAFT_OPS_MAX,
  effectiveConfig,
  parseConfigDoc,
  rolesOf,
} from '@erp/config';
import {
  applyDraftOps,
  commitVersion,
  getPublished,
  loadConfigInput,
  publish,
  resetLoaderCaches,
} from '@erp/config/server';
import { getTenantDb } from '@erp/db';
import { newId } from '@erp/db/id';
import { createTestTenant, purgeTenant } from '@erp/db/testing';
import { buildAccessPolicy } from '@erp/permissions';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { opsBetween, readTemplate, templatesDir } from '../../../tools/seed/templates.mjs';
import { type StaffTestSession, signInStaff, staffApp } from '../src/testing.ts';
import { useOwnDatabase } from './staff-tasks/beside.ts';

useOwnDatabase();

const app = staffApp();
const P = '0190f200-0000-7000-8000-';
const QUOTE_LINE = `${P}000000000107`;
const LINE_QUOTE = `${P}000000011701`;
const SALES = `${P}000000002002`;
const USER = newId();
const provisioner = { userId: null, staffId: null, requestId: 'crm-upgrade-lines-test' };
const tenantUser = { userId: newId(), staffId: null, requestId: 'crm-upgrade-lines-test' };

const crm = readTemplate(join(templatesDir, 'crm'));
/** "After": the CRM folder as it is. */
const after: ConfigDoc = crm.doc;
type Rule = { allow: boolean; when?: unknown; via?: unknown };
type RoleBody = { name: unknown; rules: Record<string, Record<string, Rule>> };
const salesOf = (doc: ConfigDoc): ConfigObject =>
  doc.objects.find((o) => o.id === SALES) as ConfigObject;
const lineRules = (o: ConfigObject) =>
  (o.body as RoleBody).rules[QUOTE_LINE] as Record<string, Rule>;

/** "Before": the same document with the link taken off the three rules of `sales` for a line. */
function withoutLink(doc: ConfigDoc): ConfigDoc {
  const objects = doc.objects.map((o) => {
    if (o.id !== SALES) return o;
    const body = structuredClone(o.body) as RoleBody;
    for (const action of ['create', 'update', 'delete']) {
      delete (body.rules[QUOTE_LINE] as Record<string, Rule>)[action]?.via;
    }
    return { ...o, body } as ConfigObject;
  });
  return { ...doc, objects };
}
const before = withoutLink(after);
const VIA = [{ field: LINE_QUOTE, action: 'update' }];
const OWN = { v: 1, root: { op: 'eq', left: { field: 'ownerId' }, right: { var: 'user.id' } } };

interface Item {
  id: string;
  kind: string;
  key: string;
  change: string;
  reason?: string;
  units?: unknown[];
}
interface Outcome {
  tenantId: string;
  ok: boolean;
  issues?: unknown[];
  items?: Item[];
  to?: { version: number };
}

let owner: StaffTestSession;
let templateId = '';
/** A tenant that left the role alone, and one that replaced it with its own. */
let plain = '';
let changed = '';

async function ok<T>(res: Promise<{ status: number; data: unknown }>, label: string): Promise<T> {
  const r = await res;
  expect(r.status, `${label} ${JSON.stringify(r.data)}`).toBe(200);
  return r.data as T;
}
/** Applies the operations in calls of at most `DRAFT_OPS_MAX`; answers the draft's revision. */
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
const call = (name: string, input: unknown) => app.call(name, input, owner.cookie);
const upgradeInput = () => ({ tenantIds: [plain, changed], target: { templateId, version: 2 } });
/** The policy a member with the role `sales` alone gets for a quote line, from what is published. */
async function salesLinePolicy(tenantId: string) {
  resetLoaderCaches();
  const { layers, doc } = await loadConfigInput(tenantId);
  const roles = rolesOf(effectiveConfig({ layers, doc: parseConfigDoc(doc) }), [SALES]);
  return buildAccessPolicy(roles, { id: USER }).types[QUOTE_LINE];
}
async function provision(): Promise<string> {
  const { tenantId } = await createTestTenant();
  await commitVersion(getTenantDb(tenantId), provisioner, {
    source: 'provision',
    expectedVersion: null,
    pins: [{ templateId, version: 1 }],
    doc: { schemaVersion: after.schemaVersion, objects: [] },
    storage: 1,
  });
  return tenantId;
}

beforeAll(async () => {
  owner = await signInStaff('owner');
  const key = `crmln_${crypto.randomUUID().replaceAll('-', '').slice(0, 10)}`;
  const made = await ok<{ id: string }>(
    call('templates.create', { key, name: `CRM lines ${key}` }),
    'create',
  );
  templateId = made.id;
  const empty = { schemaVersion: after.schemaVersion, objects: [] };
  const rev = await applyAll(0, opsBetween(empty, before), 'draftApply v1');
  expect(await ok(call('templates.publish', { templateId }), 'publish v1')).toMatchObject({
    version: 1,
  });
  plain = await provision();
  changed = await provision();
  // The second tenant publishes its own `sales` role: another name, the rules as they were.
  const body = structuredClone(salesOf(before).body) as RoleBody;
  const db = getTenantDb(changed);
  const draft = await applyDraftOps(db, tenantUser, {
    expectedRev: 0,
    ops: [{ op: 'update', id: SALES, body: { ...body, name: { en: 'Field sales' } } }] as never,
  });
  await publish(db, tenantUser, { baseVersion: 1, expectedRev: draft.rev });
  await applyAll(rev, opsBetween(before, after), 'draftApply v2');
  expect(await ok(call('templates.publish', { templateId }), 'publish v2')).toMatchObject({
    version: 2,
  });
}, 90_000);

afterAll(async () => {
  for (const tenantId of [plain, changed]) if (tenantId) await purgeTenant(tenantId);
});

describe('tenants on the CRM version before the lines of a quote followed the quote', () => {
  it('"before" differs from the folder in the three rules of sales for a line, and in nothing else', () => {
    const ops = opsBetween(before, after) as { op: string; id?: string }[];
    expect(ops.map((op) => [op.op, op.id])).toEqual([['update', SALES]]);
    expect(lineRules(salesOf(before))).toEqual({
      read: { allow: true },
      create: { allow: true },
      update: { allow: true, when: OWN },
      delete: { allow: true, when: OWN },
    });
    expect(lineRules(salesOf(after))).toEqual({
      read: { allow: true },
      create: { allow: true, via: VIA },
      update: { allow: true, when: OWN, via: VIA },
      delete: { allow: true, when: OWN, via: VIA },
    });
  });

  it('before the upgrade both hold the wider rule', async () => {
    for (const tenantId of [plain, changed]) {
      expect((await salesLinePolicy(tenantId))?.create).toEqual({ allow: true });
    }
  });

  it('the plan: one changed role for the tenant that left it alone, the other keeps its own', async () => {
    const planned = await ok<{ results: Outcome[] }>(call('upgrades.plan', upgradeInput()), 'plan');
    const of = (tenantId: string) => planned.results.find((r) => r.tenantId === tenantId);
    expect(of(plain)).toMatchObject({ ok: true, issues: [], to: { version: 2 } });
    expect(of(plain)?.items?.map((i) => [i.kind, i.key, i.change, i.reason, i.units])).toEqual([
      ['role', 'sales', 'changed', undefined, undefined],
    ]);
    // Staff see who still has a role of their own: it is listed, kept, with the reason.
    expect(of(changed)).toMatchObject({ ok: true, issues: [], to: { version: 2 } });
    expect(of(changed)?.items?.map((i) => [i.kind, i.key, i.change, i.reason])).toEqual([
      ['role', 'sales', 'kept', 'overridden'],
    ]);
  });

  it('applied: the first tenant’s sellers follow the quote, the second keeps its own rule', async () => {
    const applied = await ok<{ results: Outcome[] }>(
      call('upgrades.apply', upgradeInput()),
      'apply',
    );
    for (const result of applied.results) {
      expect(result, JSON.stringify(result)).toMatchObject({ ok: true, to: { version: 2 } });
    }
    for (const tenantId of [plain, changed]) {
      expect(await getPublished(getTenantDb(tenantId))).toMatchObject({
        pins: [{ templateId, version: 2 }],
      });
    }
    const FALSE = { v: 1, root: { op: 'or', args: [] } };
    const policy = await salesLinePolicy(plain);
    expect(policy?.read).toEqual({ allow: true });
    expect(policy?.create).toEqual({ allow: true, when: FALSE, via: VIA });
    const branch = [{ ...VIA[0], when: OWN }];
    expect(policy?.update).toEqual({ allow: true, when: FALSE, via: branch });
    expect(policy?.delete).toEqual({ allow: true, when: FALSE, via: branch });
    // The tenant with its own role: unchanged, the wider rule (configuration.md §10.2, row 4).
    expect((await salesLinePolicy(changed))?.create).toEqual({ allow: true });
  });
});
