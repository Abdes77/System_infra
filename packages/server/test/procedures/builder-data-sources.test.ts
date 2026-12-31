// Data sources at the API (T09FS01, design part 9, 2.39 and 4.6; configuration.md §5.12, §7.3):
// every operation of `builder.draftApply` on one needs `config.edit.workflows`, the grant that
// manages connections, and the feature `datasources.core`; `config.resolved` gives one to the
// holders of its roles only, and to nobody with the feature off.
import type { ConfigObject } from '@erp/config';
import { applyDraftOps, commitVersion, getDraft, loadConfigInput } from '@erp/config/server';
import { newId } from '@erp/db/id';
import { withConn } from '@erp/db/testing';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { DATA_SOURCES_FEATURE, featureIssue } from '../../src/procedures/builder.ts';
import { testApp } from '../../src/testing.ts';
import { type GrantWorkspace, grantWorkspace, overrideFeatures } from '../permissions/support.ts';
import { unique } from '../request-path/support.ts';
import { answer, crmWorkspace, type Member, ROLE_IDS, type Workspace } from './support.ts';

const sourceBody = (name = 'Orders') => ({
  name: { en: name },
  kind: 'connector',
  connectionKey: 'planted_connection_word',
  operation: 'planted_operation_word',
  input: { path: '/planted_input_word/{{param:customer}}' },
  params: [{ name: 'customer', type: 'text', required: true }],
  rows: { format: 'json', pointer: '/planted_pointer_word' },
  columns: [{ key: 'number', name: { en: 'Number' }, type: 'text', from: '/planted_from_word' }],
});
const addSource = (id = newId()) => ({
  op: 'add' as const,
  object: { id, kind: 'data_source', key: `x_source_${id.slice(-8)}`, body: sourceBody() },
});
/** A workflow without steps: the other kind of the grant, it needs `workflows.core` only. */
const workflowBody = () => ({
  name: { en: 'Extra' },
  enabled: false,
  trigger: { kind: 'button', roles: [ROLE_IDS.sales] },
  runAs: { kind: 'trigger' },
  steps: [],
});
const addWorkflow = (id = newId()) => ({
  op: 'add' as const,
  object: { id, kind: 'workflow', key: `x_flow_${id.slice(-8)}`, body: workflowBody() },
});

const seedActor = { userId: null, staffId: null, requestId: 'builder-data-sources-seed' };

/** The CRM template with one data source more, published for this file. */
const TEMPLATE = newId();
const FROM_TEMPLATE = newId();
async function publishTemplate(g: GrantWorkspace): Promise<void> {
  const crm = (await loadConfigInput(g.ws.tenantId)).layers[0]?.doc;
  if (!crm) throw new Error('the workspace has no template');
  const doc = {
    ...crm,
    objects: [
      ...crm.objects,
      { id: FROM_TEMPLATE, kind: 'data_source', key: 'orders', rev: 1, body: sourceBody() },
    ],
  };
  await withConn('admin', 'platform', async (c) => {
    const key = unique('ds');
    await c.query('insert into platform.templates (id, key, name) values ($1::uuid, $2, $3)', [
      TEMPLATE,
      key,
      `Data sources ${key}`,
    ]);
    await c.query(
      `insert into platform.template_versions (template_id, version, status, doc, published_at)
       values ($1::uuid, 1, 'published', $2::jsonb, now())`,
      [TEMPLATE, JSON.stringify(doc)],
    );
  });
}
/** Moves the workspace to that template (a tenant has one pin); its own objects stay. */
async function pinTemplate(g: GrantWorkspace): Promise<void> {
  const view = await getDraft(g.ws.db);
  if (!view || view.open) throw new Error('the workspace has no configuration, or an open draft');
  await commitVersion(g.ws.db, seedActor, {
    source: 'upgrade',
    expectedVersion: view.baseVersion,
    pins: [{ templateId: TEMPLATE, version: 1 }],
    doc: view.doc,
  });
}

function on(g: GrantWorkspace) {
  /** `draftApply` as the mover on the current draft; the draft before the call. */
  const apply = async (ops: unknown[]) => {
    const before = await g.draft();
    const res = await g.call(g.ws.mover, 'builder.draftApply', { expectedRev: before.rev, ops });
    return { ...res, before };
  };
  type Applied = Awaited<ReturnType<typeof apply>>;
  const untouched = async (res: Applied, label: string) => {
    const after = await g.draft();
    expect(after.rev, `${label}: nothing applied`).toBe(res.before.rev);
    expect(after.doc, `${label}: nothing applied`).toEqual(res.before.doc);
  };
  const forbidden = async (ops: unknown[], label: string) => {
    const res = await apply(ops);
    expect(res.status, `${label} ${JSON.stringify(res.data)}`).toBe(403);
    expect(res.data, label).toMatchObject({ code: 'FORBIDDEN' });
    await untouched(res, label);
  };
  const refusedAt = async (ops: unknown[], index: number, code: string, label: string) => {
    const res = await apply(ops);
    expect(res.status, `${label} ${JSON.stringify(res.data)}`).toBe(422);
    expect((res.data as { data?: unknown }).data, label).toEqual({
      issues: [{ path: `ops.${index}`, code, message: 'datasources.core' }],
    });
    await untouched(res, label);
  };
  const applied = async (ops: unknown[], label: string) => {
    const res = await apply(ops);
    expect(res.status, `${label} ${JSON.stringify(res.data)}`).toBe(200);
    expect((await g.draft()).rev, label).toBeGreaterThan(res.before.rev);
  };
  /** Puts a data source into the draft through the store itself, past every check of the request. */
  const plant = async () => {
    const op = addSource();
    const draft = await getDraft(g.ws.db);
    await applyDraftOps(g.ws.db, seedActor, { expectedRev: draft?.rev ?? 0, ops: [op as never] });
    return op.object.id;
  };
  const entryOf = async (id: string) => (await g.draft()).doc.objects.find((o) => o.id === id);
  return { forbidden, refusedAt, applied, plant, entryOf };
}

/** `workflows.core` only, so that what is refused is refused for `datasources.core`. */
let off: GrantWorkspace;
let keyed: GrantWorkspace;
beforeAll(async () => {
  off = await grantWorkspace({ features: { 'workflows.core': true } });
  keyed = await grantWorkspace({
    features: { 'workflows.core': true, [DATA_SOURCES_FEATURE]: true },
  });
  await publishTemplate(off);
  await pinTemplate(off);
  await pinTemplate(keyed);
}, 180_000);
afterAll(async () => {
  await off?.discard();
  await keyed?.discard();
});

describe('the grant of a data source', () => {
  it.each(['config.edit.pages', 'config.edit.data'] as const)(
    'F1-13 with only %s every operation on a data source is FORBIDDEN',
    async (grant) => {
      const w = on(keyed);
      await keyed.discard();
      const id = await w.plant();
      await keyed.hold(grant);
      await w.forbidden([addSource()], 'add');
      await w.forbidden([{ op: 'update', id, body: sourceBody('Other') }], 'update');
      await w.forbidden([{ op: 'remove', id }], 'remove');
      await w.forbidden([{ op: 'restore', id }], 'restore');
      // The same for the one of the template, which the draft holds no entry of.
      const own = { op: 'update', id: FROM_TEMPLATE, body: sourceBody('Other') };
      await w.forbidden([own], 'update of the template object');
      await w.forbidden([{ op: 'remove', id: FROM_TEMPLATE }], 'remove of the template object');
      await w.forbidden([{ op: 'restore', id: FROM_TEMPLATE }], 'restore of the template object');
    },
  );

  it('F1-13 with config.edit.workflows an add, an update, a remove and a restore are applied', async () => {
    const w = on(keyed);
    await keyed.discard();
    await keyed.hold('config.edit.workflows');
    const id = newId();
    await w.applied([addSource(id)], 'add');
    expect((await w.entryOf(id))?.body).toEqual(sourceBody());
    await w.applied([{ op: 'update', id, body: sourceBody('Other') }], 'update');
    // The whole body is written: no form of another kind strips it.
    expect((await w.entryOf(id))?.body).toEqual(sourceBody('Other'));
    await w.applied([{ op: 'remove', id }], 'remove');
    expect(await w.entryOf(id)).toBeUndefined();
    // The template's: a tombstone hides it, the restore shows it again.
    await w.applied([{ op: 'remove', id: FROM_TEMPLATE }], 'remove of the template object');
    expect(await w.entryOf(FROM_TEMPLATE)).toMatchObject({ removed: true });
    await w.applied([{ op: 'restore', id: FROM_TEMPLATE }], 'restore');
    expect(await w.entryOf(FROM_TEMPLATE)).toBeUndefined();
  });
});

describe('the feature of a data source', () => {
  it('F1-14 without datasources.core each operation is feature_off at its index, nothing applied', async () => {
    const w = on(off);
    await off.discard();
    await off.hold('config.edit.workflows');
    const id = await w.plant();
    await w.refusedAt([addSource()], 0, 'feature_off', 'add');
    await w.refusedAt([addWorkflow(), addSource()], 1, 'feature_off', 'a mixed add');
    const update = { op: 'update', id, body: sourceBody('Other') };
    await w.refusedAt([addWorkflow(), update], 1, 'feature_off', 'update');
    await w.refusedAt([addWorkflow(), { op: 'remove', id }], 1, 'feature_off', 'remove');
    await w.refusedAt([{ op: 'restore', id }], 0, 'feature_off', 'restore');
    // An add that states another kind under the id of a data source touches it all the same.
    await w.refusedAt([addWorkflow(id)], 0, 'feature_off', 'a workflow under its id');
    // The template's, which the draft holds no entry of; an add that reuses its id included.
    const T = FROM_TEMPLATE;
    const change = { op: 'update', id: T, body: sourceBody('Other') };
    await w.refusedAt([addWorkflow(), change], 1, 'feature_off', 'update below');
    await w.refusedAt([{ op: 'remove', id: T }], 0, 'feature_off', 'remove below');
    await w.refusedAt([{ op: 'restore', id: T }], 0, 'feature_off', 'restore below');
    await w.refusedAt([addWorkflow(), addWorkflow(T)], 1, 'feature_off', 'an add of its id');
    // The same operation on its own kind passes: only the data source was refused.
    await w.applied([addWorkflow()], 'the workflow alone');
  });

  it('F1-14 a data source of the layers below is judged the same, an add reusing its id included', () => {
    const [BELOW, HIDDEN, COVERED] = [newId(), newId(), newId()];
    const entry = (id: string, kind = 'data_source') => ({ id, kind, key: 'k', rev: 1, body: {} });
    const target = {
      layers: [
        {
          templateId: newId(),
          version: 1,
          doc: { objects: [entry(BELOW), entry(HIDDEN), entry(COVERED)] },
        },
      ],
      doc: {
        schemaVersion: 2,
        objects: [
          { id: HIDDEN, kind: 'data_source', key: 'k', rev: 2, base: {}, removed: true },
          { ...entry(COVERED, 'workflow'), base: {} },
        ],
      },
    } as never;
    const base = ['builder', 'workflows.core', 'builder.theme', 'builder.role_apps', 'views.core'];
    const withKey = [...base, DATA_SOURCES_FEATURE];
    for (const id of [BELOW, HIDDEN, COVERED]) {
      for (const op of [
        { op: 'add', object: entry(id, 'page') },
        { op: 'update', id, body: {} },
        { op: 'remove', id },
        { op: 'restore', id },
      ] as never[]) {
        expect(featureIssue(target, [op], base), JSON.stringify(op)).toBe(0);
        expect(featureIssue(target, [op], withKey), JSON.stringify(op)).toBeNull();
      }
    }
    const fresh = newId();
    const added = { op: 'add', object: entry(fresh) } as never;
    const nav = { op: 'add', object: entry(newId(), 'nav_item') } as never;
    expect(featureIssue(target, [nav, added], base)).toBe(1);
    expect(featureIssue(target, [added, { op: 'remove', id: fresh }], withKey)).toBeNull();
  });
});

describe('config.resolved and data sources', () => {
  const FOR_SALES = newId();
  const published = {
    id: FOR_SALES,
    kind: 'data_source',
    key: 'x_orders',
    rev: 1,
    body: { ...sourceBody(), roles: [ROLE_IDS.sales] },
  } as ConfigObject;
  let ws: Workspace;
  beforeAll(async () => {
    ws = await crmWorkspace('standard', [published]);
  }, 120_000);

  const resolvedFor = async (app: ReturnType<typeof testApp>, m: Member) => {
    const res = await answer<{ config: { dataSources?: unknown[] } }>(
      app.as(m.session, ws.host).call('config.resolved'),
    );
    expect(res.status, JSON.stringify(res.data)).toBe(200);
    return res.data.config;
  };

  it('F1-15 gives it to the holder of its role only, and to nobody with the feature off', async () => {
    const roles = ['admin', 'sales', 'viewer', 'limited'] as const;
    const before = testApp();
    for (const role of roles) {
      expect('dataSources' in (await resolvedFor(before, ws.members[role])), role).toBe(false);
    }
    await overrideFeatures(ws.tenantId, { [DATA_SOURCES_FEATURE]: true });
    // A new app reads the tenant's features again.
    const app = testApp();
    const sales = await resolvedFor(app, ws.members.sales);
    expect(sales.dataSources).toEqual([
      {
        id: FOR_SALES,
        key: 'x_orders',
        name: { en: 'Orders' },
        params: [{ name: 'customer', type: 'text', required: true }],
        columns: [{ key: 'number', name: { en: 'Number' }, type: 'text' }],
      },
    ]);
    expect(JSON.stringify(sales)).not.toContain('planted_');
    for (const role of roles) {
      if (role === 'sales') continue;
      const config = await resolvedFor(app, ws.members[role]);
      expect('dataSources' in config, role).toBe(false);
      expect(JSON.stringify(config), role).not.toContain(FOR_SALES);
    }
  });
});
