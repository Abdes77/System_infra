// `upgrades.*` of the staff API (step S073, configuration.md §10, R17): the change list of each
// tenant, the upgrade of several tenants at once, and the rollback of one. The scenario of R17: the
// tenant added a field to companies and edited the dashboard; the next template version adds a field
// to companies and changes the dashboard. After the upgrade both fields exist and the dashboard is
// the tenant's, listed as kept (storage 1) or merged unit by unit (storage 2, where the edit is a
// patch; T04S16). The template is made here, so the shared CRM template is not touched.
// T08ES18 (T08C's open point 3) pins that both staff paths stay without the builder's check and
// make nothing live that a member's check is then not met by: `upgrades.rollback` restores the
// live workflows and roles of the version before the upgrade, and a template upgrade that widens a
// template role a tenant's own workflow runs as is applied, while the tenant's next publish that
// changes that workflow is cover-checked against the widened role.
import { type ConfigStack, effectiveConfig, planUpgrade } from '@erp/config';
import {
  applyDraftOps,
  commitVersion,
  discardDraft,
  getDraft,
  getPublished,
  getStoredDraft,
  listVersions,
  publish,
} from '@erp/config/server';
import { getTenantDb, ValidationError } from '@erp/db';
import { newId } from '@erp/db/id';
import { createTestTenant, purgeTenant, withConn } from '@erp/db/testing';
import { setUserRoles } from '@erp/permissions/server';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { publishCheck } from '../../../server/src/procedures/builder.ts';
import { upgradeCurrentOf } from '../../src/config/index.ts';
import { type StaffTestSession, signInStaff, staffApp } from '../../src/testing.ts';

const app = staffApp();
const unique = (prefix: string): string =>
  `${prefix}${crypto.randomUUID().replaceAll('-', '').slice(0, 10)}`;

const TYPE = newId();
const NAME = newId();
const INDUSTRY = newId();
const PAGE = newId();
const staffUser = { userId: null, staffId: null, requestId: 'upgrades-test' };
const userActor = { userId: newId(), staffId: null, requestId: 'upgrades-test' };

const dashboard = (title: string) => ({
  title: { en: title },
  params: [],
  vars: [],
  root: { id: newId(), type: 'text', v: 1, settings: { text: { en: title } } },
});
const add = (id: string, kind: string, key: string, body: unknown) => ({
  op: 'add',
  object: { id, kind, key, body },
});
const field = (typeId: string, name: string, order: number) => ({
  typeId,
  name: { en: name },
  type: 'text',
  order,
});

interface Item {
  id: string;
  kind: string;
  key: string;
  change: string;
  reason?: string;
  units?: Unit[];
}
interface Issue {
  path: string;
  code: string;
}
type Titled = { body: { title: { en: string } } };
const plain = (issues: Issue[]) => issues.map(({ path, code }) => ({ path, code }));
interface Unit {
  unit: string;
  status: string;
  take: string;
}
interface PlanResult {
  tenantId: string;
  ok: boolean;
  code?: string;
  from?: { version: number };
  to?: { version: number };
  items?: Item[];
  issues?: unknown[];
  hasDraft?: boolean;
}

describe('upgrades', () => {
  let owner: StaffTestSession;
  let support: StaffTestSession;
  let templateId = '';
  const tenants: string[] = [];

  const call = (name: string, input: unknown, session = owner) =>
    app.call(`upgrades.${name}`, input, session.cookie);
  const target = (version: number) => ({ templateId, version });
  const audit = (action: string, target: string) =>
    withConn('migrator', 'platform', (c) =>
      c.query('select action from platform.staff_audit where action = $1 and target = $2', [
        action,
        target,
      ]),
    );

  /** A tenant on version 1 of the template with an empty document of its own, in `storage`. */
  async function provisioned(storage: 1 | 2 = 1) {
    const { tenantId } = await createTestTenant();
    tenants.push(tenantId);
    const db = getTenantDb(tenantId);
    await commitVersion(db, staffUser, {
      source: 'provision',
      expectedVersion: null,
      pins: [{ templateId, version: 1 }],
      doc: { schemaVersion: 1, objects: [] },
      storage,
    });
    return { tenantId, db };
  }

  beforeAll(async () => {
    owner = await signInStaff('owner');
    support = await signInStaff('support');
    const key = unique('up_').slice(0, 20);
    const made = await app.call('templates.create', { key, name: `Template ${key}` }, owner.cookie);
    expect(made.status, JSON.stringify(made.data)).toBe(200);
    templateId = (made.data as { id: string }).id;
    const first = await app.call(
      'templates.draftApply',
      {
        templateId,
        draftRev: 0,
        ops: [
          add(TYPE, 'record_type', 'company', {
            name: { en: 'Company' },
            pluralName: { en: 'Companies' },
            storage: 'json',
          }),
          add(NAME, 'field', 'name', field(TYPE, 'Name', 10)),
          add(PAGE, 'page', 'dashboard', dashboard('Dashboard')),
        ],
      },
      owner.cookie,
    );
    expect(first.status, JSON.stringify(first.data)).toBe(200);
    const v1 = await app.call('templates.publish', { templateId }, owner.cookie);
    expect(v1.status, JSON.stringify(v1.data)).toBe(200);
    // Version 2 adds a field to companies and changes the dashboard.
    const second = await app.call(
      'templates.draftApply',
      {
        templateId,
        draftRev: 1,
        ops: [
          add(INDUSTRY, 'field', 'industry', field(TYPE, 'Industry', 20)),
          { op: 'update', id: PAGE, body: dashboard('Dashboard, new version') },
        ],
      },
      owner.cookie,
    );
    expect(second.status, JSON.stringify(second.data)).toBe(200);
    const v2 = await app.call('templates.publish', { templateId }, owner.cookie);
    expect(v2.status, JSON.stringify(v2.data)).toBe(200);
  });

  afterAll(async () => {
    for (const id of tenants) await purgeTenant(id);
  });

  /** The tenant adds a field to companies and edits the dashboard, and publishes it (version 2). */
  async function customize(db: ReturnType<typeof getTenantDb>): Promise<string> {
    const own = newId();
    const draft = await applyDraftOps(db, userActor, {
      expectedRev: 0,
      ops: [
        add(own, 'field', 'x_region', field(TYPE, 'Region', 90)),
        { op: 'update', id: PAGE, body: dashboard('Our dashboard') },
      ] as never,
    });
    await publish(db, userActor, { baseVersion: 1, expectedRev: draft.rev });
    return own;
  }

  it('R17: plan lists what changes and what is kept, apply keeps the tenant’s work, rollback restores the pins', async () => {
    const { tenantId, db } = await provisioned();
    const own = await customize(db);
    const before = await getPublished(db);
    expect(before).toMatchObject({ version: 2, pins: [{ templateId, version: 1 }] });

    // The tenant is offered as one that runs an older version.
    const offered = await call('candidates', { templateId, version: 2 });
    expect(offered.status, JSON.stringify(offered.data)).toBe(200);
    expect(
      (offered.data as { tenants: { id: string; version: number }[] }).tenants.find(
        (t) => t.id === tenantId,
      ),
    ).toMatchObject({ version: 1 });
    const none = await call('candidates', { templateId, version: 1 });
    expect((none.data as { tenants: { id: string }[] }).tenants.map((t) => t.id)).not.toContain(
      tenantId,
    );

    // The change list: the new field is added, the dashboard stays the tenant's.
    const planned = await call('plan', { tenantIds: [tenantId], target: target(2) });
    expect(planned.status, JSON.stringify(planned.data)).toBe(200);
    const [plan] = (planned.data as { results: PlanResult[] }).results;
    expect(plan).toMatchObject({
      tenantId,
      ok: true,
      from: { version: 1 },
      to: { version: 2 },
      issues: [],
      hasDraft: false,
    });
    expect(plan?.items).toEqual([
      { id: INDUSTRY, kind: 'field', key: 'industry', change: 'added', toRev: 1 },
      {
        id: PAGE,
        kind: 'page',
        key: 'dashboard',
        change: 'kept',
        reason: 'overridden',
        fromRev: 1,
        toRev: 2,
      },
    ]);
    // Planning wrote nothing and left no audit row.
    expect((await listVersions(db)).map((v) => v.version)).toEqual([2, 1]);
    expect(await audit('upgrades.plan', `tenants:${tenantId}`)).toEqual([]);

    const applied = await call('apply', { tenantIds: [tenantId], target: target(2) });
    expect(applied.status, JSON.stringify(applied.data)).toBe(200);
    const [result] = (applied.data as { results: (PlanResult & { version?: number })[] }).results;
    expect(result).toMatchObject({ tenantId, ok: true, version: 3, to: { version: 2 } });
    expect(result?.items?.map((i) => [i.key, i.change])).toEqual([
      ['industry', 'added'],
      ['dashboard', 'kept'],
    ]);
    const upgraded = await getPublished(db);
    expect(upgraded).toMatchObject({ version: 3, source: 'upgrade', pins: [target(2)] });
    const live = effectiveConfig({
      layers: [await layerOf(2)],
      doc: upgraded?.doc,
    }).objects;
    const keys = live.filter((o) => o.kind === 'field').map((o) => o.key);
    expect(keys).toEqual(expect.arrayContaining(['name', 'industry', 'x_region']));
    expect(live.find((o) => o.id === own)).toBeTruthy();
    const page = live.find((o) => o.id === PAGE) as unknown as { body: { title: { en: string } } };
    expect(page.body.title.en).toBe('Our dashboard');
    expect(await audit('upgrades.apply', `tenants:${tenantId}`)).toHaveLength(1);

    // Rolled back: the pins and the tenant's document of version 2 are current again.
    const back = await call('rollback', { tenantId });
    expect(back.status, JSON.stringify(back.data)).toBe(200);
    expect(back.data).toEqual({ tenantId, version: 4, pins: [target(1)] });
    expect(await getPublished(db)).toMatchObject({
      version: 4,
      source: 'rollback',
      pins: [target(1)],
      doc: before?.doc,
    });
    expect(await audit('upgrades.rollback', `tenant:${tenantId}`)).toHaveLength(1);

    // Nothing left to undo: the newest version is a rollback.
    const again = await call('rollback', { tenantId });
    expect(again.status).toBe(409);
    expect(JSON.stringify(again.data)).toContain('not_upgraded');
    expect((await listVersions(db)).map((v) => v.version)).toEqual([4, 3, 2, 1]);
  });

  /** The layer of one published version of the template, as the tenant's stack has it. */
  async function layerOf(version: number) {
    const rows = await withConn('migrator', 'platform', (c) =>
      c.query(
        'select doc from platform.template_versions where template_id = $1 and version = $2',
        [templateId, version],
      ),
    );
    const doc = rows[0]?.doc;
    return { templateId, version, doc: typeof doc === 'string' ? JSON.parse(doc) : doc };
  }

  it('storage 2 with an open draft: plan lists the merged page with its units, apply takes the choices, the draft is the one planned (3.4, §10.5)', async () => {
    const { tenantId, db } = await provisioned(2);
    await customize(db);
    const stored = (await getPublished(db))?.doc.objects.find((o) => o.id === PAGE);
    expect(stored).toHaveProperty('patch');
    // An open draft: it changes the dashboard again (a patch it touched) and adds a field.
    const open = await getDraft(db);
    await applyDraftOps(db, userActor, {
      expectedRev: open?.rev ?? 0,
      ops: [
        { op: 'update', id: PAGE, body: dashboard('Draft dashboard') },
        add(newId(), 'field', 'x_sector', field(TYPE, 'Sector', 95)),
      ] as never,
    });

    const planned = await call('plan', { tenantIds: [tenantId], target: target(2) });
    expect(planned.status, JSON.stringify(planned.data)).toBe(200);
    const [plan] = (planned.data as { results: (PlanResult & { draftIssues: Issue[] })[] }).results;
    expect(plan).toMatchObject({ ok: true, issues: [], hasDraft: true });
    const page = plan?.items?.find((i) => i.id === PAGE);
    expect(page).toMatchObject({ kind: 'page', key: 'dashboard', change: 'merged', draft: 'kept' });
    // The tenant replaced the root node and changed the title; version 2 did both too.
    expect(page?.units?.map((u) => [u.unit, u.status, u.take])).toEqual([
      ['/root', 'both', 'tenant'],
      ['/title/en', 'both', 'tenant'],
    ]);
    expect(page?.units?.[1]).toEqual({
      unit: '/title/en',
      status: 'both',
      take: 'tenant',
      base: 'Dashboard',
      template: 'Dashboard, new version',
      tenant: 'Our dashboard',
    });

    // What the store will hold: the plan of the same tenant with the same choices.
    const choices = { [PAGE]: { '/title/en': 'template' as const } };
    const { current } = await upgradeCurrentOf(db);
    const expected = planUpgrade(current, await layerOf(2), choices);

    // A choice for a tenant outside the call refuses the whole call.
    const outside = await call('apply', {
      tenantIds: [tenantId],
      target: target(2),
      choices: { [newId()]: choices },
    });
    expect(outside.status).toBe(422);
    expect(JSON.stringify(outside.data)).toContain('invalid_shape');
    expect((await listVersions(db)).map((v) => v.version)).toEqual([2, 1]);

    const applied = await call('apply', {
      tenantIds: [tenantId],
      target: target(2),
      choices: { [tenantId]: choices },
    });
    expect(applied.status, JSON.stringify(applied.data)).toBe(200);
    const [result] = (applied.data as { results: (PlanResult & { version?: number })[] }).results;
    expect(result).toMatchObject({ tenantId, ok: true, version: 3 });
    expect(result?.items?.find((i) => i.id === PAGE)?.units?.map((u) => [u.unit, u.take])).toEqual([
      ['/root', 'tenant'],
      ['/title/en', 'template'],
    ]);
    // The tenant gave its title up: the live page is the template's.
    const live = effectiveConfig({
      layers: [await layerOf(2)],
      doc: (await getPublished(db))?.doc,
    });
    const title = (live.objects.find((o) => o.id === PAGE) as unknown as Titled).body.title.en;
    expect(title).toBe('Dashboard, new version');
    // The open draft after the upgrade is the planned one, and shows the planned issues.
    expect(await getStoredDraft(db)).toEqual(expected.draft);
    const after = await getDraft(db);
    expect(after).toMatchObject({ open: true, baseVersion: 3, pins: [target(2)] });
    expect(plain(after?.issues ?? [])).toEqual(plain(plan?.draftIssues ?? []));
    expect(plain(expected.draftIssues)).toEqual(plain(plan?.draftIssues ?? []));
    const draftPage = after?.doc.objects.find((o) => o.id === PAGE) as unknown as Titled;
    expect(draftPage.body.title.en).toBe('Draft dashboard');
  });

  it('upgrades several tenants at once; one that fails is reported and stops nobody', async () => {
    const a = await provisioned();
    const b = await provisioned();
    await customize(a.db);
    const bare = await createTestTenant();
    tenants.push(bare.tenantId);
    const missing = newId();

    const ids = [a.tenantId, bare.tenantId, b.tenantId, missing, 'not-an-id', a.tenantId];
    const planned = await call('plan', { tenantIds: ids, target: target(2) });
    const results = (planned.data as { results: PlanResult[] }).results;
    expect(results.map((r) => [r.tenantId, r.ok ? 'ok' : r.code])).toEqual([
      [a.tenantId, 'ok'],
      [bare.tenantId, 'CONFLICT'],
      [b.tenantId, 'ok'],
      [missing, 'TENANT_NOT_FOUND'],
      ['not-an-id', 'ERROR'],
    ]);
    // `b` changed nothing: both template changes come as they are.
    expect(results[2]?.items?.map((i) => [i.key, i.change])).toEqual([
      ['industry', 'added'],
      ['dashboard', 'changed'],
    ]);

    const applied = await call('apply', { tenantIds: ids, target: target(2) });
    expect(applied.status, JSON.stringify(applied.data)).toBe(200);
    const outcomes = (applied.data as { results: (PlanResult & { version?: number })[] }).results;
    expect(outcomes.map((r) => [r.tenantId, r.ok ? r.version : r.code])).toEqual([
      [a.tenantId, 3],
      [bare.tenantId, 'CONFLICT'],
      [b.tenantId, 2],
      [missing, 'TENANT_NOT_FOUND'],
      ['not-an-id', 'ERROR'],
    ]);
    expect(await getPublished(b.db)).toMatchObject({ version: 2, pins: [target(2)] });
    expect(await getPublished(getTenantDb(bare.tenantId))).toBeNull();

    // Tenants on the target are no longer offered.
    const offered = await call('candidates', { templateId, version: 2 });
    const listed = (offered.data as { tenants: { id: string }[] }).tenants.map((t) => t.id);
    expect(listed).not.toContain(a.tenantId);
    expect(listed).not.toContain(b.tenantId);

    // Planning again says the target is not newer, for each tenant.
    const stale = await call('plan', { tenantIds: [b.tenantId], target: target(2) });
    expect((stale.data as { results: PlanResult[] }).results).toMatchObject([
      { tenantId: b.tenantId, ok: false, code: 'CONFIG_FORMAT' },
    ]);
  });

  it('refuses a bad list, an unknown target and a bad tenant id as a whole', async () => {
    const empty = await call('plan', { tenantIds: [], target: target(2) });
    expect(empty.status).toBe(422);
    expect(JSON.stringify(empty.data)).toContain('out_of_range');
    const many = await call('apply', {
      tenantIds: Array.from({ length: 101 }, () => newId()),
      target: target(2),
    });
    expect(many.status).toBe(422);
    const unknown = await call('apply', { tenantIds: [newId()], target: target(99) });
    expect(unknown.status).toBe(422);
    expect(JSON.stringify(unknown.data)).toContain('unknown_template_version');
    expect((await call('rollback', { tenantId: 'x' })).status).toBe(422);
    expect((await call('rollback', { tenantId: newId() })).status).toBe(404);
    const bare = await createTestTenant();
    tenants.push(bare.tenantId);
    const none = await call('rollback', { tenantId: bare.tenantId });
    expect(none.status).toBe(409);
    expect(JSON.stringify(none.data)).toContain('not_provisioned');
    expect((await call('candidates', { templateId: 'x', version: 2 })).status).toBe(422);
  });

  it('is for staff who may run upgrades: support is refused every procedure', async () => {
    const input = { tenantIds: [newId()], target: target(2) };
    for (const [name, body] of [
      ['candidates', { templateId, version: 2 }],
      ['plan', input],
      ['apply', input],
      ['rollback', { tenantId: newId() }],
    ] as const) {
      expect((await call(name, body, support)).status, name).toBe(403);
    }
  });
});

describe('open point 3: staff paths stay exempt and make nothing live unchecked (T08ES18)', () => {
  let owner: StaffTestSession;
  let templateId = '';
  const tenants: string[] = [];
  const T = { type: newId(), name: newId(), member: newId(), svc: newId() };
  const all = { allow: true };
  const roleBody = (name: string, rules: Record<string, unknown>) => ({
    name: { en: name },
    grants: {},
    rules,
  });
  /** The member's rights: read, create and update the type. */
  const memberRules = { [T.type]: { read: all, create: all, update: all } };
  /** The service role: reads the type (version 1); version 2 adds delete. */
  const svcRules = (wide: boolean) => ({
    [T.type]: wide ? { read: all, delete: all } : { read: all },
  });
  const user = newId();
  const userActor = { userId: user, staffId: null, requestId: 'upgrades-open-point-3' };
  const staffActor = { userId: null, staffId: null, requestId: 'upgrades-open-point-3' };
  const workflowId = newId();
  const workflowBody = (name: string) => {
    const step = newId();
    return {
      name: { en: name },
      enabled: true,
      start: step,
      trigger: { kind: 'record', typeId: T.type, on: ['created'] },
      runAs: { kind: 'role', roleId: T.svc },
      steps: [{ id: step, type: 'notify', to: { roles: [T.member] }, title: { en: 'New' } }],
    };
  };
  const staffCall = (name: string, input: unknown) => app.call(name, input, owner.cookie);

  async function layerOf(version: number) {
    const rows = await withConn('migrator', 'platform', (c) =>
      c.query(
        'select doc from platform.template_versions where template_id = $1 and version = $2',
        [templateId, version],
      ),
    );
    const doc = rows[0]?.doc;
    return { templateId, version, doc: typeof doc === 'string' ? JSON.parse(doc) : doc };
  }
  /** The live workflows and roles of a published version of the tenant (its pins and its document). */
  async function liveOf(published: { pins: { version: number }[]; doc: unknown } | null) {
    expect(published).not.toBeNull();
    const layers = [];
    for (const pin of published?.pins ?? []) layers.push(await layerOf(pin.version));
    const stack = { layers, doc: published?.doc } as ConfigStack;
    return effectiveConfig(stack).objects.filter((o) => o.kind === 'workflow' || o.kind === 'role');
  }

  beforeAll(async () => {
    owner = await signInStaff('owner');
    const key = unique('op3_').slice(0, 20);
    const made = await staffCall('templates.create', { key, name: `Template ${key}` });
    expect(made.status, JSON.stringify(made.data)).toBe(200);
    templateId = (made.data as { id: string }).id;
    const first = await staffCall('templates.draftApply', {
      templateId,
      draftRev: 0,
      ops: [
        add(T.type, 'record_type', 'ticket', {
          name: { en: 'Ticket' },
          pluralName: { en: 'Tickets' },
          storage: 'json',
        }),
        add(T.name, 'field', 'name', field(T.type, 'Name', 10)),
        add(T.member, 'role', 'member', roleBody('Member', memberRules)),
        add(T.svc, 'role', 'svc', roleBody('Service', svcRules(false))),
      ],
    });
    expect(first.status, JSON.stringify(first.data)).toBe(200);
    expect((await staffCall('templates.publish', { templateId })).status).toBe(200);
    // Version 2 widens the service role: it may delete tickets, which the member may not.
    const second = await staffCall('templates.draftApply', {
      templateId,
      draftRev: 1,
      ops: [{ op: 'update', id: T.svc, body: roleBody('Service', svcRules(true)) }],
    });
    expect(second.status, JSON.stringify(second.data)).toBe(200);
    expect((await staffCall('templates.publish', { templateId })).status).toBe(200);
  });

  afterAll(async () => {
    for (const id of tenants) await purgeTenant(id);
  });

  it('open point 3: upgrades.rollback restores the live workflows and roles; an upgrade widening a role is applied, the next publish of the workflow is cover-checked', async () => {
    const { tenantId } = await createTestTenant();
    tenants.push(tenantId);
    const db = getTenantDb(tenantId);
    await commitVersion(db, staffActor, {
      source: 'provision',
      expectedVersion: null,
      pins: [{ templateId, version: 1 }],
      doc: { schemaVersion: 1, objects: [] },
    });
    await setUserRoles(db, staffActor, user, [T.member]);
    // The member publishes the tenant's own workflow, run as the template's service role, which
    // they hold all of in version 1: the builder's check passes.
    const draft = await applyDraftOps(db, userActor, {
      expectedRev: 0,
      ops: [add(workflowId, 'workflow', 'x_notify', workflowBody('Notify'))] as never,
    });
    const own = await publish(
      db,
      userActor,
      { baseVersion: 1, expectedRev: draft.rev },
      publishCheck(userActor, {}),
    );
    expect(own.version).toBe(2);
    const beforeUpgrade = await liveOf(await getPublished(db));
    expect(beforeUpgrade.map((o) => o.id)).toEqual(
      expect.arrayContaining([workflowId, T.member, T.svc]),
    );

    // Staff's upgrade widens the role under the tenant's workflow: applied, nothing checked.
    const upgrade = async (version: number) => {
      const applied = await app.call(
        'upgrades.apply',
        { tenantIds: [tenantId], target: { templateId, version: 2 } },
        owner.cookie,
      );
      expect(applied.status, JSON.stringify(applied.data)).toBe(200);
      expect((applied.data as { results: unknown[] }).results).toMatchObject([
        { tenantId, ok: true, version },
      ]);
    };
    await upgrade(3);
    const upgraded = await liveOf(await getPublished(db));
    const svc = upgraded.find((o) => o.id === T.svc) as { body: { rules: unknown } } | undefined;
    expect(svc?.body.rules).toEqual(svcRules(true));

    // Rolled back: exactly the workflows and roles live before the upgrade, nothing more.
    const back = await app.call('upgrades.rollback', { tenantId }, owner.cookie);
    expect(back.status, JSON.stringify(back.data)).toBe(200);
    expect(back.data).toMatchObject({ version: 4, pins: [{ templateId, version: 1 }] });
    expect(await liveOf(await getPublished(db))).toEqual(beforeUpgrade);

    // Upgraded again. The member's next publish that changes the workflow is judged against the
    // widened role, which they do not hold all of: run_as_exceeds, nothing written.
    await upgrade(5);
    const versions = await listVersions(db);
    const open = await getDraft(db);
    const renamed = await applyDraftOps(db, userActor, {
      expectedRev: open?.rev ?? 0,
      ops: [{ op: 'update', id: workflowId, body: workflowBody('Renamed') }] as never,
    });
    const refused = await publish(
      db,
      userActor,
      { baseVersion: 5, expectedRev: renamed.rev },
      publishCheck(userActor, {}),
    ).catch((error: unknown) => error);
    expect(refused).toBeInstanceOf(ValidationError);
    const issues = (refused as ValidationError).issues;
    expect(issues).toEqual([
      {
        path: `objects.${workflowId}`,
        code: 'run_as_exceeds',
        message: JSON.stringify([{ kind: 'action', typeId: T.type, action: 'delete' }]),
      },
    ]);
    expect(await listVersions(db)).toEqual(versions);
    // A publish that leaves the workflow as it is does not judge it again (staff's work).
    const discarded = await discardDraft(db, userActor, { expectedRev: renamed.rev });
    const other = await applyDraftOps(db, userActor, {
      expectedRev: discarded.rev,
      ops: [add(newId(), 'field', 'x_note', field(T.type, 'Note', 20))] as never,
    });
    const passed = await publish(
      db,
      userActor,
      { baseVersion: 5, expectedRev: other.rev },
      publishCheck(userActor, {}),
    );
    expect(passed.version).toBe(6);
  });
});
