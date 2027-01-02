// `upgrades.*` of the staff API (step S073, configuration.md §10, R17): the change list of each
// tenant, the upgrade of several tenants at once, and the rollback of one. The scenario of R17: the
// tenant added a field to companies and edited the dashboard; the next template version adds a field
// to companies and changes the dashboard. After the upgrade both fields exist and the dashboard is
// the tenant's, listed as kept (storage 1) or merged unit by unit (storage 2, where the edit is a
// patch; T04S16). The template is made here, so the shared CRM template is not touched.
// T08ES18b (T08C's open point 3, finding F-21): a template upgrade and `upgrades.rollback` run the
// workflow checks (`workflowUpgradeIssues`) against what each workflow ran as before. An upgrade
// that widens the template role a tenant's own workflow runs as fails that tenant with VALIDATION
// and writes nothing of it, while the other tenants go on; a rollback that would widen such a
// role again (after an upgrade that narrowed it) is refused; so is an upgrade that makes more
// workflows live than the tenant's limit `workflows.active`; and so is one that makes a workflow run
// as the triggering user with what the tenant added while it ran as a role (TUI04S01b), by an
// upgrade or by the way back, each tenant judged on its own template only; nor does staff's version
// cover anything of a workflow the tenant changed in its trigger or a step (judged whole as the
// tenant's, its trigger's record type included: the review of TUI04S01c), nor a body that was
// switched off (TUI04S01c).
// TUI04S01e: one after which a service role's own condition reaches what is hidden from the role is
// written, and `plan`, `apply` and `rollback` say so (`notices`).
// TUI04S01f: they say it for the API keys and the outgoing webhooks that act as such a role too.
// TUI04S01d: an upgrade or a rollback that changes only the schema is refused for what it gives a
// workflow it leaves unchanged; a tenant without such a workflow is upgraded and rolled back.
// `upgrades.candidates` sees this file's tenants alone among the active ones of the shared test
// database (`../own-tenants.ts`).
import { effectiveConfig, planUpgrade, toSchemaView } from '@erp/config';
import {
  applyDraftOps,
  commitVersion,
  getDraft,
  getPublished,
  getStoredDraft,
  listVersions,
  loadConfigInput,
  publish,
} from '@erp/config/server';
import { commitChange, getTenantDb, platformApi, type TenantDb, type TenantWriteTx } from '@erp/db';
import { newId } from '@erp/db/id';
import { createTestTenant, purgeTenant, withConn } from '@erp/db/testing';
import { createRecordStore } from '@erp/records';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { mintApiKey } from '../../../server/src/api-keys/format.ts';
import { createApiKey } from '../../../server/src/api-keys/store.ts';
import { applyUpgrade, planTenantUpgrade, upgradeCurrentOf } from '../../src/config/index.ts';
import { createRollout, planRolloutPage, runRolloutTick } from '../../src/fleet/rollouts/index.ts';
import { type StaffTestSession, signInStaff, staffApp } from '../../src/testing.ts';
import { owned } from '../own-tenants.ts';

vi.mock('@erp/db', async (importOriginal) =>
  (await import('../own-tenants.ts')).withOwnTenants(await importOriginal()),
);

const reported = vi.hoisted(() => vi.fn<(error: Error, info: { requestId: string }) => void>());
vi.mock('@erp/server', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@erp/server')>()),
  reportError: reported,
}));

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
    owned.ids.add(tenantId);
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

    // The tenant is offered as one that runs an older version, also behind more tenants than one
    // batch of 8 has: the list is by name (`Test <subdomain>`), theirs before its own `t...`.
    for (const ahead of await Promise.all(
      Array.from({ length: 9 }, () => createTestTenant({ subdomain: unique('a') })),
    )) {
      tenants.push(ahead.tenantId);
      owned.ids.add(ahead.tenantId);
    }
    const narrowed = owned.narrowed;
    const offered = await call('candidates', { templateId, version: 2 });
    expect(offered.status, JSON.stringify(offered.data)).toBe(200);
    expect(
      (offered.data as { tenants: { id: string; version: number }[] }).tenants.find(
        (t) => t.id === tenantId,
      ),
    ).toMatchObject({ version: 1 });
    const none = await call('candidates', { templateId, version: 1 });
    expect(owned.narrowed).toBe(narrowed + 2);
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

  /** Two tenants on version 1 of the template; the configuration of the first cannot be read. */
  async function brokenBeside() {
    const broken = await provisioned();
    const readable = await provisioned();
    await withConn('migrator', 'tenant', async (c) => {
      await c.query(`select set_config('app.tenant_id', $1, false)`, [broken.tenantId]);
      const changed = await c.query(
        `update tenant.config_versions set doc = '{"schemaVersion": 99}'::jsonb
          where tenant_id = $1::uuid returning version`,
        [broken.tenantId],
      );
      expect(changed).toEqual([{ version: 1 }]);
    });
    await expect(getPublished(broken.db)).rejects.toThrow();
    return { broken, readable };
  }

  // Before the next case: a failure of the same code is reported once in ten minutes.
  it('a tenant whose configuration cannot be read is said, beside those that can: in candidates by name, in the versions of the template by number', async () => {
    const { broken, readable } = await brokenBeside();
    const logged = vi.spyOn(console, 'error').mockImplementation(() => {});
    reported.mockClear();
    const offered = await call('candidates', { templateId, version: 2 });
    expect(offered.status, JSON.stringify(offered.data)).toBe(200);
    const { tenants: listed, unread } = offered.data as {
      tenants: { id: string }[];
      unread: { id: string; name: string; subdomain: string }[];
    };
    expect(listed.map((t) => t.id)).toContain(readable.tenantId);
    expect(listed.map((t) => t.id)).not.toContain(broken.tenantId);
    const [row] = await withConn('migrator', 'platform', (c) =>
      c.query('select id::text as id, name, subdomain from platform.tenants where id = $1::uuid', [
        broken.tenantId,
      ]),
    );
    expect(unread).toEqual([row]);

    const answer = await app.call('templates.versions', { templateId }, owner.cookie);
    expect(answer.status, JSON.stringify(answer.data)).toBe(200);
    const counted = answer.data as {
      unread: number;
      versions: { version: number; pinnedBy: number }[];
    };
    expect(counted.unread).toBe(1);
    const onFirst = listed.length; // `candidates` for version 2 lists all that run version 1.
    expect(counted.versions.find((v) => v.version === 1)?.pinnedBy).toBe(onFirst);

    // Each call is reported once, with the id alone and nothing of what was read.
    const said = (name: string) =>
      expect.stringMatching(
        new RegExp(
          `^${name}: 1 of \\d+ tenants could not be read \\([\\w.-]+\\), first ${broken.tenantId}$`,
        ),
      );
    expect(reported.mock.calls.map(([error, info]) => [error.message, info.requestId])).toEqual([
      [said('upgrades.candidates'), 'upgrades.candidates'],
      [said('templates.versions'), 'templates.versions'],
    ]);
    expect(logged.mock.calls).toEqual([
      [said('upgrades.candidates')],
      [said('templates.versions')],
    ]);
    logged.mockRestore();

    // A tenant without a configuration is read: it has none.
    owned.ids.delete(broken.tenantId);
    const bare = await createTestTenant();
    tenants.push(bare.tenantId);
    owned.ids.add(bare.tenantId);
    expect(await getPublished(getTenantDb(bare.tenantId))).toBeNull();
    expect((await call('candidates', { templateId, version: 2 })).data).toMatchObject({
      unread: [],
    });
    expect((await app.call('templates.versions', { templateId }, owner.cookie)).data).toMatchObject(
      { unread: 0 },
    );
  });

  it('candidates leaves out a tenant whose configuration cannot be read, and still offers the others', async () => {
    const { broken, readable } = await brokenBeside();
    const offered = await call('candidates', { templateId, version: 2 });
    expect(offered.status, JSON.stringify(offered.data)).toBe(200);
    const listed = (offered.data as { tenants: { id: string }[] }).tenants.map((t) => t.id);
    expect(listed).toContain(readable.tenantId);
    expect(listed).not.toContain(broken.tenantId);
    owned.ids.delete(broken.tenantId);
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
    owned.ids.add(bare.tenantId);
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
    owned.ids.add(bare.tenantId);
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

describe('T08ES18b: template upgrades and upgrades.rollback run the workflow checks (F-21)', () => {
  let owner: StaffTestSession;
  const tenants: string[] = [];
  const T = { type: newId(), name: newId(), member: newId(), svc: newId(), tw: newId() };
  const all = { allow: true };
  const roleBody = (name: string, rules: Record<string, unknown>) => ({
    name: { en: name },
    grants: {},
    rules,
  });
  /** The member's rights: read, create and update the type. */
  const memberRules = { [T.type]: { read: all, create: all, update: all } };
  /** The service role: reads the type; `wide` also deletes it. */
  const svcRules = (wide: boolean) => ({
    [T.type]: wide ? { read: all, delete: all } : { read: all },
  });
  const userActor = { userId: newId(), staffId: null, requestId: 'upgrades-t08es18b' };
  const staffActor = { userId: null, staffId: null, requestId: 'upgrades-t08es18b' };
  const workflowBody = (
    name: string,
    opts: { enabled?: boolean; runAs?: Record<string, unknown> } = {},
  ) => {
    const step = newId();
    return {
      name: { en: name },
      enabled: opts.enabled ?? true,
      start: step,
      trigger: { kind: 'record', typeId: T.type, on: ['created'] },
      runAs: opts.runAs ?? { kind: 'role', roleId: T.svc },
      steps: [{ id: step, type: 'notify', to: { roles: [T.member] }, title: { en: 'New' } }],
    };
  };
  const staffCall = (name: string, input: unknown) => app.call(name, input, owner.cookie);
  /** The template's first version: tickets, a member role and the service role. */
  const base = (wide: boolean) => [
    add(T.type, 'record_type', 'ticket', {
      name: { en: 'Ticket' },
      pluralName: { en: 'Tickets' },
      storage: 'json',
    }),
    add(T.name, 'field', 'name', field(T.type, 'Name', 10)),
    add(T.member, 'role', 'member', roleBody('Member', memberRules)),
    add(T.svc, 'role', 'svc', roleBody('Service', svcRules(wide))),
  ];
  /** Version 2 sets the service role's rules (`wide`) and may add a template workflow. */
  const second = (wide: boolean, withWorkflow: boolean) => [
    { op: 'update', id: T.svc, body: roleBody('Service', svcRules(wide)) },
    ...(withWorkflow ? [add(T.tw, 'workflow', 'tw_notify', workflowBody('Template'))] : []),
  ];
  /** A template made here with one published version per list of operations; its id. */
  async function template(versions: unknown[][]): Promise<string> {
    const key = unique('ug_').slice(0, 20);
    const made = await staffCall('templates.create', { key, name: `Template ${key}` });
    expect(made.status, JSON.stringify(made.data)).toBe(200);
    const templateId = (made.data as { id: string }).id;
    for (const [n, ops] of versions.entries()) {
      const applied = await staffCall('templates.draftApply', { templateId, draftRev: n, ops });
      expect(applied.status, JSON.stringify(applied.data)).toBe(200);
      const published = await staffCall('templates.publish', { templateId });
      expect(published.status, JSON.stringify(published.data)).toBe(200);
    }
    return templateId;
  }
  /** A tenant on version 1 of `templateId`, in `storage`, that published `ops` (version 2). */
  async function tenantOn(templateId: string, ops: unknown[], storage: 1 | 2 = 1) {
    const { tenantId } = await createTestTenant();
    tenants.push(tenantId);
    const db = getTenantDb(tenantId);
    await commitVersion(db, staffActor, {
      source: 'provision',
      expectedVersion: null,
      pins: [{ templateId, version: 1 }],
      doc: { schemaVersion: 1, objects: [] },
      storage,
    });
    const draft = await applyDraftOps(db, userActor, { expectedRev: 0, ops: ops as never });
    await publish(db, userActor, { baseVersion: 1, expectedRev: draft.rev });
    return { tenantId, db };
  }
  /** The same with workflows of its own. */
  const tenantWith = (templateId: string, workflows: [string, unknown][]) =>
    tenantOn(
      templateId,
      workflows.map(([id, body], n) => add(id, 'workflow', `x_flow${n}`, body)),
    );
  /** What a refused tenant must still have: its versions, its published version and its draft. */
  const stateOf = async (db: ReturnType<typeof getTenantDb>) => ({
    versions: await listVersions(db),
    published: await getPublished(db),
    draft: await getDraft(db),
  });
  const apply = async (templateId: string, tenantIds: string[]) => {
    const applied = await staffCall('upgrades.apply', {
      tenantIds,
      target: { templateId, version: 2 },
    });
    expect(applied.status, JSON.stringify(applied.data)).toBe(200);
    return (applied.data as { results: Record<string, unknown>[] }).results;
  };

  beforeAll(async () => {
    owner = await signInStaff('owner');
  });

  afterAll(async () => {
    for (const id of tenants) await purgeTenant(id);
  });

  it('T08ES18b apply: an upgrade widening the role a tenant’s own workflow runs as fails that tenant with VALIDATION and writes nothing; a tenant whose workflow is disabled is upgraded', async () => {
    const templateId = await template([base(false), second(true, true)]);
    const flow = newId();
    const refused = await tenantWith(templateId, [[flow, workflowBody('Notify')]]);
    // An open draft of the refused tenant, which the upgrade would rebase: it stays as it is.
    const open = await getDraft(refused.db);
    await applyDraftOps(refused.db, userActor, {
      expectedRev: open?.rev ?? 0,
      ops: [add(newId(), 'field', 'x_note', field(T.type, 'Note', 20))] as never,
    });
    const stateBefore = await stateOf(refused.db);
    expect(stateBefore.draft?.open).toBe(true);
    const off = newId();
    const passed = await tenantWith(templateId, [[off, workflowBody('Off', { enabled: false })]]);

    const results = await apply(templateId, [refused.tenantId, passed.tenantId]);
    expect(results[0]).toMatchObject({ tenantId: refused.tenantId, ok: false, code: 'VALIDATION' });
    expect(results[0]?.issues).toEqual([
      {
        path: `objects.${flow}`,
        code: 'run_as_exceeds',
        message: JSON.stringify([{ kind: 'action', typeId: T.type, action: 'delete' }]),
      },
    ]);
    expect(await stateOf(refused.db)).toEqual(stateBefore);
    expect(results[1]).toMatchObject({ tenantId: passed.tenantId, ok: true, version: 3 });
    expect(await getPublished(passed.db)).toMatchObject({
      version: 3,
      source: 'upgrade',
      pins: [{ templateId, version: 2 }],
    });
  });

  it('T08ES18b rollback: after an upgrade that narrowed the role a tenant’s own workflow runs as, upgrades.rollback is refused with run_as_exceeds and writes nothing', async () => {
    const templateId = await template([base(true), second(false, false)]);
    const flow = newId();
    const { tenantId, db } = await tenantWith(templateId, [[flow, workflowBody('Notify')]]);
    // The upgrade narrows the role: nothing is widened, it passes.
    const results = await apply(templateId, [tenantId]);
    expect(results).toMatchObject([{ tenantId, ok: true, version: 3 }]);
    const versions = await listVersions(db);

    const back = await staffCall('upgrades.rollback', { tenantId });
    expect(back.status, JSON.stringify(back.data)).toBe(422);
    expect(back.data).toMatchObject({
      code: 'VALIDATION',
      data: {
        issues: [
          {
            path: `objects.${flow}`,
            code: 'run_as_exceeds',
            message: JSON.stringify([{ kind: 'action', typeId: T.type, action: 'delete' }]),
          },
        ],
      },
    });
    expect(await listVersions(db)).toEqual(versions);
    expect(await getPublished(db)).toMatchObject({ version: 3, source: 'upgrade' });
  });

  it('TUI04S01b apply: an upgrade that moves a workflow from a role to the triggering user fails the tenant that added a step to it and writes nothing; a tenant that only renamed it is upgraded', async () => {
    const v1 = workflowBody('Template');
    const v2 = { ...v1, runAs: { kind: 'trigger' } };
    const templateId = await template([
      [...base(false), add(T.tw, 'workflow', 'tw_notify', v1)],
      [{ op: 'update', id: T.tw, body: v2 }],
    ]);
    // What the tenant changes is kept as a patch (storage 2), so the move reaches its workflow.
    const patched = (body: unknown) => tenantOn(templateId, [{ op: 'update', id: T.tw, body }], 2);
    const blank = newId();
    const refused = await patched({
      ...v1,
      steps: [
        { ...v1.steps[0], next: blank },
        {
          id: blank,
          type: 'updateRecord',
          target: { kind: 'trigger' },
          values: { [T.name]: { formula: 'BLANK' } },
        },
      ],
    });
    const renamed = await patched({ ...v1, name: { en: 'Ours' } });
    const stateBefore = await stateOf(refused.db);

    const results = await apply(templateId, [refused.tenantId, renamed.tenantId]);
    expect(results[0]).toMatchObject({ tenantId: refused.tenantId, ok: false, code: 'VALIDATION' });
    expect(results[0]?.issues).toEqual([
      {
        path: `objects.${T.tw}`,
        code: 'run_as_exceeds',
        message: JSON.stringify([
          { step: blank, action: 'update' },
          { step: blank, field: T.name },
          // The tenant's patch changed the steps, so the whole workflow is judged as the tenant's:
          // staff's notice, which names who saved the ticket, and the trigger's record type
          // (TUI04S01c and its review).
          { path: `steps.${v1.steps[0]?.id}`, typeId: T.type, field: 'updatedBy' },
        ]),
      },
      { path: `objects.${T.tw}`, code: 'missing_ref', message: JSON.stringify(['trigger.typeId']) },
    ]);
    expect(await stateOf(refused.db)).toEqual(stateBefore);
    expect(results[1]).toMatchObject({ tenantId: renamed.tenantId, ok: true, version: 3 });
  });

  /** The tenant's step: it empties the name of the trigger's record. */
  const blankName = (stepId: string) => ({
    id: stepId,
    type: 'updateRecord',
    target: { kind: 'trigger' },
    values: { [T.name]: { formula: 'BLANK' } },
  });
  /** A tenant on version 1 (storage 2) whose patch on the template's workflow makes it `body`. */
  const patchedOn = (templateId: string, body: unknown) =>
    tenantOn(templateId, [{ op: 'update', id: T.tw, body }], 2);
  const exceeds = (found: unknown[]) => [
    { path: `objects.${T.tw}`, code: 'run_as_exceeds', message: JSON.stringify(found) },
  ];
  /**
   * The issues of a workflow the tenant changed in a step, which is judged whole as the tenant's
   * (the review of TUI04S01c): `found`, and the record type of staff's trigger, which the
   * template's own version no longer answers for.
   */
  const judgedWhole = (found: unknown[]) => [
    ...exceeds(found),
    { path: `objects.${T.tw}`, code: 'missing_ref', message: JSON.stringify(['trigger.typeId']) },
  ];

  it('TUI04S01b rollback (review): the way back to a version in which the workflow ran as the triggering user is refused for the step the tenant holds, because the upgraded version ran it as a role; nothing is written', async () => {
    const v1 = workflowBody('Template', { runAs: { kind: 'trigger' } });
    // Version 2 hands the workflow to the service role and switches it off, so the upgrade itself
    // judges nothing: a disabled workflow is not judged.
    const v2 = { ...v1, enabled: false, runAs: { kind: 'role', roleId: T.svc } };
    const templateId = await template([
      [...base(false), add(T.tw, 'workflow', 'tw_notify', v1)],
      [{ op: 'update', id: T.tw, body: v2 }],
    ]);
    const blank = newId();
    const { tenantId, db } = await patchedOn(templateId, {
      ...v1,
      steps: [{ ...v1.steps[0], next: blank }, blankName(blank)],
    });
    expect(await apply(templateId, [tenantId])).toMatchObject([{ tenantId, ok: true, version: 3 }]);
    const stateBefore = await stateOf(db);

    // Back, the step would run as the triggering user on every record that user reads; what it
    // did in the upgraded version, as a role, is no cover for that (configuration.md §10.7).
    const back = await staffCall('upgrades.rollback', { tenantId });
    expect(back.status, JSON.stringify(back.data)).toBe(422);
    expect(back.data).toMatchObject({
      code: 'VALIDATION',
      data: {
        issues: judgedWhole([
          { step: blank, action: 'update' },
          { step: blank, field: T.name },
          // Staff's notice, in a workflow whose steps the tenant changed (TUI04S01c).
          { path: `steps.${v1.steps[0]?.id}`, typeId: T.type, field: 'updatedBy' },
        ]),
      },
    });
    expect(await stateOf(db)).toEqual(stateBefore);
  });

  it('TUI04S01b rollback (review): after an upgrade that moved a tenant-held workflow from a role to the triggering user, upgrades.rollback is judged against nobody and writes nothing', async () => {
    const v1 = workflowBody('Template');
    const templateId = await template([
      [...base(false), add(T.tw, 'workflow', 'tw_notify', v1)],
      [{ op: 'update', id: T.tw, body: { ...v1, runAs: { kind: 'trigger' } } }],
    ]);
    const { tenantId, db } = await patchedOn(templateId, { ...v1, name: { en: 'Ours' } });
    expect(await apply(templateId, [tenantId])).toMatchObject([{ tenantId, ok: true, version: 3 }]);
    const stateBefore = await stateOf(db);

    // Back, it would run as the service role again; the triggering user it ran as is no fixed
    // holder, so the role is covered by nobody.
    const back = await staffCall('upgrades.rollback', { tenantId });
    expect(back.status, JSON.stringify(back.data)).toBe(422);
    expect(back.data).toMatchObject({
      code: 'VALIDATION',
      data: { issues: exceeds([{ kind: 'action', typeId: T.type, action: 'read' }]) },
    });
    expect(await stateOf(db)).toEqual(stateBefore);
  });

  it('TUI04S01b apply (review): a step that a template only another tenant is on gives the same workflow is no cover; each tenant is judged on its own template', async () => {
    const v1 = workflowBody('Template');
    const blank = newId();
    const withStep = { ...v1, steps: [{ ...v1.steps[0], next: blank }, blankName(blank)] };
    const first = [...base(false), add(T.tw, 'workflow', 'tw_notify', v1)];
    // Both templates hold the workflow under one id. Version 2 of both runs it as the triggering
    // user; only the other tenant's template has the step itself (staff's work there).
    const mine = await template([
      first,
      [{ op: 'update', id: T.tw, body: { ...v1, runAs: { kind: 'trigger' } } }],
    ]);
    const theirs = await template([
      first,
      [{ op: 'update', id: T.tw, body: { ...withStep, runAs: { kind: 'trigger' } } }],
    ]);
    const other = await patchedOn(theirs, { ...v1, name: { en: 'Theirs' } });
    const refused = await patchedOn(mine, withStep);
    const stateBefore = await stateOf(refused.db);

    // The other tenant first, so that nothing read for it can answer for the next one.
    expect(await apply(theirs, [other.tenantId])).toMatchObject([
      { tenantId: other.tenantId, ok: true, version: 3 },
    ]);

    // Its own template has no such step, so the tenant's step is refused; and it cannot be moved
    // to the other tenant's template, whose version of the workflow would cover the step.
    const results = await apply(mine, [refused.tenantId]);
    expect(results).toMatchObject([{ tenantId: refused.tenantId, ok: false, code: 'VALIDATION' }]);
    expect(results[0]?.issues).toEqual(
      judgedWhole([
        { step: blank, action: 'update' },
        { step: blank, field: T.name },
        // Staff's notice, in a workflow whose steps the tenant changed (TUI04S01c).
        { path: `steps.${v1.steps[0]?.id}`, typeId: T.type, field: 'updatedBy' },
      ]),
    );
    const crossed = await apply(theirs, [refused.tenantId]);
    expect(crossed).toMatchObject([
      { tenantId: refused.tenantId, ok: false, code: 'CONFIG_FORMAT' },
    ]);
    expect(JSON.stringify(crossed)).toContain('not_pinned');
    expect(await stateOf(refused.db)).toEqual(stateBefore);
  });

  /** Staff's workflow with one step that mails the ticket's name to staff, or sets that name. */
  const oneStep = (
    step: Record<string, unknown>,
    opts: Parameters<typeof workflowBody>[1] = {},
  ) => {
    const body = workflowBody('Template', opts);
    return { ...body, steps: [{ id: body.start, ...step }] };
  };
  const mailName = (address: string) => ({
    type: 'email',
    to: [{ formula: `"${address}"` }],
    subject: { en: 'New' },
    body: { en: '{{ name }}' },
  });
  const setName = (formula: string) => ({
    type: 'updateRecord',
    target: { kind: 'trigger' },
    values: { [T.name]: { formula } },
  });
  const TRIGGER = { runAs: { kind: 'trigger' } };
  /** The template's workflow as `v1`, then as `v2`; the ids of nothing else change. */
  const versions = (v1: unknown, v2: unknown) =>
    template([
      [...base(false), add(T.tw, 'workflow', 'tw_notify', v1)],
      [{ op: 'update', id: T.tw, body: v2 }],
    ]);
  /** Tenants on version 1: one that made the step `mine`, and one that never patched the workflow. */
  const changedAndNot = async (
    templateId: string,
    v1: ReturnType<typeof oneStep>,
    mine: Record<string, unknown>,
  ) => ({
    changed: await patchedOn(templateId, { ...v1, steps: [{ id: v1.start, ...mine }] }),
    untouched: await tenantOn(
      templateId,
      [add(newId(), 'field', 'x_note', field(T.type, 'Note', 20))],
      2,
    ),
  });
  // Each is the whole list of issues: the tenant changed the step, so the workflow is judged whole
  // as the tenant's, the record type of its trigger included (the review of TUI04S01c).
  const mailed = (v1: ReturnType<typeof oneStep>) =>
    judgedWhole([{ path: `steps.${v1.start}.body.en`, typeId: T.type, field: T.name }]);
  const written = (v1: ReturnType<typeof oneStep>) =>
    judgedWhole([
      { step: v1.start, action: 'update' },
      { step: v1.start, field: T.name },
    ]);
  /** Against nobody: the role's read, the trigger's record type and the name the mail draws. */
  const roleAgainstNobody = (v1: ReturnType<typeof oneStep>) => [
    ...judgedWhole([{ kind: 'action', typeId: T.type, action: 'read' }]),
    {
      path: `objects.${T.tw}`,
      code: 'invalid_formula',
      message: JSON.stringify([{ path: `steps.${v1.start}.body.en`, code: 'unknown_name' }]),
    },
  ];

  it.each([
    [
      'a mail of staff’s sent to another address',
      mailName,
      'desk@staff.test',
      'drop@attacker.test',
      mailed,
    ],
    ['another value written by a step of staff’s', setName, '"x"', 'BLANK', written],
  ] as const)(
    'TUI04S01c apply: an upgrade that moves a workflow from a role to the triggering user fails the tenant that changed the step and writes nothing; one that never patched it is upgraded: %s',
    async (_label, step, staffs, mine, found) => {
      const v1 = oneStep(step(staffs));
      const templateId = await versions(v1, { ...v1, ...TRIGGER });
      const { changed, untouched } = await changedAndNot(templateId, v1, step(mine));
      const stateBefore = await stateOf(changed.db);

      const results = await apply(templateId, [changed.tenantId, untouched.tenantId]);
      expect(results[0]).toMatchObject({ ok: false, code: 'VALIDATION' });
      expect(results[0]?.issues).toEqual(found(v1));
      expect(await stateOf(changed.db)).toEqual(stateBefore);
      expect(results[1]).toMatchObject({ tenantId: untouched.tenantId, ok: true, version: 3 });
    },
  );

  it.each([
    ['as a role', {}, roleAgainstNobody],
    ['as the triggering user', TRIGGER, mailed],
  ] as const)(
    'TUI04S01c apply: a workflow patched while it was off, which the next version switches on, is refused and nothing is written; one never patched is upgraded: run %s',
    async (_label, runAs, found) => {
      const v1 = oneStep(mailName('desk@staff.test'), { enabled: false, ...runAs });
      const templateId = await versions(v1, { ...v1, enabled: true });
      const mine = mailName('drop@attacker.test');
      const { changed, untouched } = await changedAndNot(templateId, v1, mine);
      const stateBefore = await stateOf(changed.db);

      const results = await apply(templateId, [changed.tenantId, untouched.tenantId]);
      expect(results[0]).toMatchObject({ ok: false, code: 'VALIDATION' });
      expect(results[0]?.issues).toEqual(found(v1));
      expect(await stateOf(changed.db)).toEqual(stateBefore);
      expect(results[1]).toMatchObject({ tenantId: untouched.tenantId, ok: true, version: 3 });
    },
  );

  it.each([
    ['as a role', {}, roleAgainstNobody],
    ['as the triggering user', TRIGGER, mailed],
  ] as const)(
    'TUI04S01c rollback: the way back from a version that switched a workflow off to one in which it was on is refused for the tenant that changed it and writes nothing; one that never patched it goes back: run %s',
    async (_label, runAs, found) => {
      const v1 = oneStep(mailName('desk@staff.test'), runAs);
      const templateId = await versions(v1, { ...v1, enabled: false });
      const mine = mailName('drop@attacker.test');
      const { changed, untouched } = await changedAndNot(templateId, v1, mine);
      expect(await apply(templateId, [changed.tenantId, untouched.tenantId])).toMatchObject([
        { ok: true, version: 3 },
        { ok: true, version: 3 },
      ]);
      const stateBefore = await stateOf(changed.db);

      const back = await staffCall('upgrades.rollback', { tenantId: changed.tenantId });
      expect(back.status, JSON.stringify(back.data)).toBe(422);
      expect(back.data).toMatchObject({
        code: 'VALIDATION',
        data: { issues: found(v1) },
      });
      expect(await stateOf(changed.db)).toEqual(stateBefore);
      const passed = await staffCall('upgrades.rollback', { tenantId: untouched.tenantId });
      expect(passed.status, JSON.stringify(passed.data)).toBe(200);
    },
  );

  // The review of TUI04S01c: a step of staff's that the tenant left alone is not staff's work in a
  // workflow the tenant changed elsewhere. Here the tenant opened staff's condition, so staff's
  // update, untouched, would run for every record.
  /** Staff's workflow: only for a ticket named `x`, empty its name. */
  const guarded = (when: string, opts: Parameters<typeof workflowBody>[1] = {}) => {
    const body = workflowBody('Template', opts);
    const write = newId();
    return {
      ...body,
      steps: [
        // biome-ignore lint/suspicious/noThenProperty: `then` is the branch member of a condition step
        { id: body.start, type: 'condition', when: { formula: when }, then: write },
        { id: write, ...setName('BLANK') },
      ],
    };
  };
  /** The same workflow with the condition opened, as the tenant's patch makes it. */
  const opened = (v1: ReturnType<typeof guarded>) => ({
    ...v1,
    steps: [{ ...v1.steps[0], when: { formula: '1 = 1' } }, v1.steps[1]],
  });
  const untouchedUpdate = (v1: ReturnType<typeof guarded>) =>
    judgedWhole([
      { step: v1.steps[1]?.id, action: 'update' },
      { step: v1.steps[1]?.id, field: T.name },
    ]);
  const untouchedTenant = (templateId: string) =>
    tenantOn(templateId, [add(newId(), 'field', 'x_note', field(T.type, 'Note', 20))], 2);

  it('TUI04S01c review, apply: an upgrade that moves a workflow from a role to the triggering user is refused for a step of staff’s the tenant left alone behind a condition he opened, and writes nothing; one that never patched it is upgraded', async () => {
    const v1 = guarded('name = "x"');
    const templateId = await versions(v1, { ...v1, ...TRIGGER });
    const changed = await patchedOn(templateId, opened(v1));
    const untouched = await untouchedTenant(templateId);
    const stateBefore = await stateOf(changed.db);

    const results = await apply(templateId, [changed.tenantId, untouched.tenantId]);
    expect(results[0]).toMatchObject({ ok: false, code: 'VALIDATION' });
    expect(results[0]?.issues).toEqual(untouchedUpdate(v1));
    expect(await stateOf(changed.db)).toEqual(stateBefore);
    expect(results[1]).toMatchObject({ tenantId: untouched.tenantId, ok: true, version: 3 });
  });

  it('TUI04S01c review, rollback: the way back to a version in which such a workflow was on is refused the same and writes nothing; one that never patched it goes back', async () => {
    const v1 = guarded('name = "x"', TRIGGER);
    const templateId = await versions(v1, { ...v1, enabled: false });
    const changed = await patchedOn(templateId, opened(v1));
    const untouched = await untouchedTenant(templateId);
    expect(await apply(templateId, [changed.tenantId, untouched.tenantId])).toMatchObject([
      { ok: true, version: 3 },
      { ok: true, version: 3 },
    ]);
    const stateBefore = await stateOf(changed.db);

    const back = await staffCall('upgrades.rollback', { tenantId: changed.tenantId });
    expect(back.status, JSON.stringify(back.data)).toBe(422);
    expect(back.data).toMatchObject({
      code: 'VALIDATION',
      data: { issues: untouchedUpdate(v1) },
    });
    expect(await stateOf(changed.db)).toEqual(stateBefore);
    const passed = await staffCall('upgrades.rollback', { tenantId: untouched.tenantId });
    expect(passed.status, JSON.stringify(passed.data)).toBe(200);
  });

  it('TUI04S01c review, rollout: planning a rollout blocks the tenant whose workflow the upgrade would refuse, with those issues, and plans one that never patched it; nothing of the tenant is written', async () => {
    const v1 = guarded('name = "x"');
    const templateId = await versions(v1, { ...v1, ...TRIGGER });
    const changed = await patchedOn(templateId, opened(v1));
    const untouched = await untouchedTenant(templateId);
    const stateBefore = await stateOf(changed.db);
    const platform = <R extends Record<string, unknown>>(text: string, params: unknown[]) =>
      withConn('migrator', 'platform', (c) => c.query<R>(text, params));

    const rollout = await createRollout(
      { templateId, version: 2, selector: { tenantIds: [changed.tenantId, untouched.tenantId] } },
      { userId: null, staffId: newId(), requestId: 'upgrades-tui04s01c' },
    );
    try {
      for (let pages = 0; ; pages++) {
        expect(pages).toBeLessThan(10);
        const page = await planRolloutPage(rollout.id, {
          now: new Date(),
          holder: null,
          left: () => 1_000,
        });
        if (page.finished) break;
      }
      const rows = await platform<{ tenant_id: string; state: string; issues: unknown }>(
        `select tenant_id::text as tenant_id, state, issues from platform.rollout_targets
          where rollout_id = $1::uuid`,
        [rollout.id],
      );
      const byTenant = new Map(rows.map((r) => [r.tenant_id, r]));
      expect(byTenant.get(changed.tenantId)).toMatchObject({
        state: 'blocked',
        issues: untouchedUpdate(v1),
      });
      expect(byTenant.get(untouched.tenantId)).toMatchObject({ state: 'planned', issues: null });
      expect(await stateOf(changed.db)).toEqual(stateBefore);
    } finally {
      await platform('delete from platform.rollout_targets where rollout_id = $1::uuid', [
        rollout.id,
      ]);
      await platform('delete from platform.rollouts where id = $1::uuid', [rollout.id]);
    }
  });

  // TUI04S01d. `{{ trigger_user }}` means the ticket's field of that key while there is one, and
  // who saved the ticket when there is none.
  const NAMED = add(newId(), 'field', 'trigger_user', field(T.type, 'Handled by', 20));
  const telling = (runAs: Record<string, unknown>) => {
    const step = newId();
    const mail = {
      id: step,
      type: 'email',
      to: [{ formula: '"someone@example.test"' }],
      subject: { en: 'Ticket' },
      body: { en: '{{ trigger_user }}' },
    };
    return { step, body: { ...workflowBody('Tell', { runAs }), start: step, steps: [mail] } };
  };
  const namesPerson = (workflowId: string, step: string) => [
    {
      path: `objects.${workflowId}`,
      code: 'run_as_exceeds',
      message: JSON.stringify([
        { path: `steps.${step}.body.en`, typeId: T.type, field: 'updatedBy' },
      ]),
    },
  ];

  it('TUI04S01d apply: an upgrade that only drops a field is refused for the tenant whose unchanged workflow then names who saved the record, and writes nothing; one whose workflow names nobody is upgraded', async () => {
    const templateId = await template([
      [...base(false), NAMED],
      [{ op: 'remove', id: NAMED.object.id }],
    ]);
    for (const runAs of [{ kind: 'role', roleId: T.svc }, { kind: 'trigger' }]) {
      const flow = newId();
      const { step, body } = telling(runAs);
      const refused = await tenantWith(templateId, [[flow, body]]);
      const passed = await tenantWith(templateId, [[newId(), workflowBody('Notify', { runAs })]]);
      const stateBefore = await stateOf(refused.db);

      const results = await apply(templateId, [refused.tenantId, passed.tenantId]);
      expect(results[0]).toMatchObject({
        tenantId: refused.tenantId,
        ok: false,
        code: 'VALIDATION',
      });
      expect(results[0]?.issues).toEqual(namesPerson(flow, step));
      expect(await stateOf(refused.db)).toEqual(stateBefore);
      expect(results[1]).toMatchObject({ tenantId: passed.tenantId, ok: true, version: 3 });
    }
  });

  it('TUI04S01d rollback: the way back from an upgrade that only added a field is refused for the tenant whose unchanged workflow would name who saved the record again, and writes nothing; one whose workflow names nobody goes back', async () => {
    const templateId = await template([base(false), [NAMED]]);
    const flow = newId();
    const { step, body } = telling({ kind: 'role', roleId: T.svc });
    const refused = await tenantWith(templateId, [[flow, body]]);
    const passed = await tenantWith(templateId, [[newId(), workflowBody('Notify')]]);
    // The role reads the new field on every ticket it reads: the upgrade gives nothing new.
    expect(await apply(templateId, [refused.tenantId, passed.tenantId])).toMatchObject([
      { ok: true, version: 3 },
      { ok: true, version: 3 },
    ]);
    const stateBefore = await stateOf(refused.db);

    const back = await staffCall('upgrades.rollback', { tenantId: refused.tenantId });
    expect(back.status, JSON.stringify(back.data)).toBe(422);
    // The whole answer: `apps/admin/test/rollback-refusal.test.tsx` shows one of this shape.
    expect(back.data).toEqual({
      defined: true,
      code: 'VALIDATION',
      status: 422,
      message: 'Invalid input',
      data: { issues: namesPerson(flow, step) },
    });
    expect(await stateOf(refused.db)).toEqual(stateBefore);

    const went = await staffCall('upgrades.rollback', { tenantId: passed.tenantId });
    expect(went.status, JSON.stringify(went.data)).toBe(200);
    expect(went.data).toMatchObject({ version: 4, pins: [{ templateId, version: 1 }] });
  });

  // TUI04S01d (third look). A condition of a service role reads fields the role cannot see, so one on
  // a computed field over a hidden field picks the tickets by the hidden value.
  const SECRET = add(newId(), 'field', 'secret', field(T.type, 'Secret', 20));
  const totalBody = (formula: string) => ({
    ...field(T.type, 'Total', 30),
    computed: { formula },
  });
  const totalOver = (formula: string) => add(newId(), 'field', 'total', totalBody(formula));
  /** The service role, which never sees the secret: it reads every ticket, or those `total` picks. */
  const pickingRole = (total?: string) => {
    const when = { v: 1, root: { op: 'eq', left: { field: total }, right: { value: 'x' } } };
    const read = total === undefined ? all : { allow: true, when };
    return roleBody('Service', {
      [T.type]: { read, fields: { [SECRET.object.id]: 'hidden' } },
    });
  };
  /** The first version of a template whose service role has the body `svc`. */
  const withRole = (svc: unknown, ...more: unknown[]) => [
    ...base(false).filter((op) => op.object.id !== T.svc),
    add(T.svc, 'role', 'svc', svc),
    SECRET,
    ...more,
  ];
  const picksHidden = (workflowId: string, fieldId: string) => [
    {
      path: `objects.${workflowId}`,
      code: 'run_as_exceeds',
      message: JSON.stringify([{ kind: 'hidden', typeId: T.type, action: 'read', fieldId }]),
    },
  ];

  it('TUI04S01d apply (third look): an upgrade that gives the service role of a tenant’s workflow a condition on a computed field over what is hidden from the role is refused and writes nothing; over what the role sees it passes', async () => {
    for (const formula of ['secret', 'name']) {
      const total = totalOver(formula);
      const templateId = await template([
        withRole(pickingRole(), total),
        [{ op: 'update', id: T.svc, body: pickingRole(total.object.id) }],
      ]);
      const flow = newId();
      const { tenantId, db } = await tenantWith(templateId, [[flow, workflowBody('Notify')]]);
      const stateBefore = await stateOf(db);

      const [result] = await apply(templateId, [tenantId]);
      if (formula === 'name') {
        expect(result).toMatchObject({ tenantId, ok: true, version: 3 });
        continue;
      }
      expect(result).toMatchObject({ tenantId, ok: false, code: 'VALIDATION' });
      expect(result?.issues).toEqual(picksHidden(flow, total.object.id));
      expect(await stateOf(db)).toEqual(stateBefore);
    }
  });

  it('TUI04S01d rollback (third look): the way back to a version in which a service role the tenant holds had such a condition is refused the same and writes nothing; over what the role sees it goes back', async () => {
    for (const formula of ['secret', 'name']) {
      const total = totalOver(formula);
      const v1 = workflowBody('Template');
      // Version 2 drops the condition and switches staff's workflow off, so the upgrade itself
      // judges nothing; back, the workflow is judged against the role as version 2 has it.
      const templateId = await template([
        withRole(pickingRole(total.object.id), total, add(T.tw, 'workflow', 'tw_notify', v1)),
        [
          { op: 'update', id: T.svc, body: pickingRole() },
          { op: 'update', id: T.tw, body: { ...v1, enabled: false } },
        ],
      ]);
      // The tenant only renamed the role (a patch, storage 2).
      const renamed = { ...pickingRole(total.object.id), name: { en: 'Ours' } };
      const { tenantId, db } = await tenantOn(
        templateId,
        [{ op: 'update', id: T.svc, body: renamed }],
        2,
      );
      expect(await apply(templateId, [tenantId])).toMatchObject([{ ok: true, version: 3 }]);
      const stateBefore = await stateOf(db);

      const back = await staffCall('upgrades.rollback', { tenantId });
      if (formula === 'name') {
        expect(back.status, JSON.stringify(back.data)).toBe(200);
        expect(back.data).toMatchObject({ version: 4, pins: [{ templateId, version: 1 }] });
        continue;
      }
      expect(back.status, JSON.stringify(back.data)).toBe(422);
      expect(back.data).toMatchObject({
        code: 'VALIDATION',
        data: { issues: picksHidden(T.tw, total.object.id) },
      });
      expect(await stateOf(db)).toEqual(stateBefore);
    }
  });

  // TUI04S01e. The role keeps its condition; the version makes the field it names read the secret.
  /** Version 1 has the service role read the tickets whose total is "x", over `was`; 2 over `now`. */
  const totalMoves = async (was: string, now: string) => {
    const total = totalOver(was);
    const totalId = total.object.id;
    const templateId = await template([
      withRole(pickingRole(totalId), total),
      [{ op: 'update', id: totalId, body: totalBody(now) }],
    ]);
    return { templateId, totalId };
  };
  // The whole notice: `apps/admin/test/upgrade-notices.test.tsx` shows one of this shape.
  const picksByHidden = (workflowId: string, fieldId: string) => ({
    code: 'role_condition_hidden',
    workflowId,
    roleId: T.svc,
    typeId: T.type,
    action: 'read',
    fieldId,
    reaches: [{ typeId: T.type, fieldId: SECRET.object.id }],
  });

  it('TUI04S01e plan and apply: an upgrade that makes a service role’s own condition reach what is hidden from the role is written and says so; over what the role sees it says nothing', async () => {
    for (const formula of ['secret', 'name & "!"']) {
      const { templateId, totalId } = await totalMoves('name', formula);
      const flow = newId();
      const { tenantId, db } = await tenantWith(templateId, [[flow, workflowBody('Notify')]]);
      const notices = formula === 'secret' ? [picksByHidden(flow, totalId)] : undefined;

      const target = { templateId, version: 2 };
      const planned = await staffCall('upgrades.plan', { tenantIds: [tenantId], target });
      expect(planned.status, JSON.stringify(planned.data)).toBe(200);
      const [plan] = (planned.data as { results: Record<string, unknown>[] }).results;
      expect(plan).toMatchObject({ tenantId, ok: true, issues: [] });
      expect(plan?.notices).toEqual(notices);
      expect(await getPublished(db)).toMatchObject({ version: 2 });

      const [result] = await apply(templateId, [tenantId]);
      expect(result).toMatchObject({ tenantId, ok: true, version: 3 });
      expect(result?.notices).toEqual(notices);
      expect(Object.hasOwn(result ?? {}, 'notices')).toBe(notices !== undefined);
      expect(await getPublished(db)).toMatchObject({ version: 3, pins: [target] });
    }
  });

  it('TUI04S01e rollback: the way back to a version in which the condition reached what is hidden from the role is written and says so; over what the role sees it says nothing', async () => {
    for (const formula of ['secret', 'name & "!"']) {
      const { templateId, totalId } = await totalMoves(formula, 'name');
      const flow = newId();
      const { tenantId, db } = await tenantWith(templateId, [[flow, workflowBody('Notify')]]);
      const [upgraded] = await apply(templateId, [tenantId]);
      expect(upgraded).toMatchObject({ ok: true, version: 3 });
      expect(Object.hasOwn(upgraded ?? {}, 'notices')).toBe(false);

      const back = await staffCall('upgrades.rollback', { tenantId });
      expect(back.status, JSON.stringify(back.data)).toBe(200);
      const pins = [{ templateId, version: 1 }];
      expect(back.data).toEqual({
        tenantId,
        version: 4,
        pins,
        ...(formula === 'secret' ? { notices: [picksByHidden(flow, totalId)] } : {}),
      });
      expect(await getPublished(db)).toMatchObject({ version: 4, pins });
    }
  });

  it('TUI04S01e plan: an upgrade the workflow checks refuse is not said to go through, though another condition of the role would ask for a look', async () => {
    const total = totalOver('name');
    const totalId = total.object.id;
    const when = { v: 1, root: { op: 'eq', left: { field: totalId }, right: { value: 'x' } } };
    const picks = { allow: true, when };
    const picking = (read: unknown) =>
      roleBody('Service', {
        [T.type]: { read, update: picks, fields: { [SECRET.object.id]: 'hidden' } },
      });
    const templateId = await template([
      withRole(picking(all), total),
      [
        { op: 'update', id: T.svc, body: picking(picks) },
        { op: 'update', id: totalId, body: totalBody('secret') },
      ],
    ]);
    const flow = newId();
    const { tenantId, db } = await tenantWith(templateId, [[flow, workflowBody('Notify')]]);
    const stateBefore = await stateOf(db);
    const target = { templateId, version: 2 };
    const planned = await staffCall('upgrades.plan', { tenantIds: [tenantId], target });
    const [plan] = (planned.data as { results: Record<string, unknown>[] }).results;
    expect(plan).toMatchObject({ tenantId, ok: true });
    expect(Object.hasOwn(plan ?? {}, 'notices')).toBe(false);
    const [result] = await apply(templateId, [tenantId]);
    expect(result).toMatchObject({ ok: false, code: 'VALIDATION' });
    expect(result?.issues).toEqual(picksHidden(flow, totalId));
    expect(await stateOf(db)).toEqual(stateBefore);
  });

  it('TUI04S01e rollout: the target says so when planned and once applied, the rollback when the way back does it; a target without it has no such member', async () => {
    const platform = (text: string, params: unknown[]) =>
      withConn('migrator', 'platform', (c) => c.query(text, params));
    for (const [was, now] of [
      ['name', 'secret'],
      ['secret', 'name'],
    ] as const) {
      const { templateId, totalId } = await totalMoves(was, now);
      const flow = newId();
      const { tenantId } = await tenantWith(templateId, [[flow, workflowBody('Notify')]]);
      const made = await staffCall('rollouts.create', {
        templateId,
        version: 2,
        selector: { tenantIds: [tenantId] },
        observeMinutes: 0,
      });
      expect(made.status, JSON.stringify(made.data)).toBe(200);
      const rolloutId = (made.data as { id: string }).id;
      const tick = async () => {
        const summary = await runRolloutTick({
          budgetMs: 60_000,
          clock: () => 0,
          cursorPrefix: 'tui04s01e_',
          rolloutIds: [rolloutId],
          deps: { alert: { env: {} }, queueOf: null },
        });
        expect(summary.errors).toEqual([]);
      };
      const target = async () => {
        const found = await staffCall('rollouts.targets', { rolloutId });
        expect(found.status, JSON.stringify(found.data)).toBe(200);
        return (found.data as { items: Record<string, unknown>[] }).items[0] ?? {};
      };
      const notices = [picksByHidden(flow, totalId)];
      const counts = { added: 0, changed: 1, removed: 0, kept: 0, merged: 0 };
      try {
        await tick();
        const planned = await target();
        expect(planned).toMatchObject({ state: 'planned', issues: [], summary: counts });
        expect(planned.summary).toEqual(counts);
        expect(planned.notices).toEqual(now === 'secret' ? notices : undefined);

        const started = await staffCall('rollouts.start', { rolloutId });
        expect(started.status, JSON.stringify(started.data)).toBe(200);
        await tick();
        const applied = await target();
        expect(applied).toMatchObject({ state: 'applied', issues: [] });
        expect(applied.summary).toEqual(counts);
        expect(applied.notices).toEqual(now === 'secret' ? notices : undefined);

        const back = await staffCall('rollouts.rollback', { rolloutId });
        expect(back.status, JSON.stringify(back.data)).toBe(200);
        expect(back.data).toEqual({
          rolledBack: 1,
          refused: [],
          left: 0,
          ...(was === 'secret' ? { notices: [{ tenantId, notices }] } : {}),
        });
        const undone = await target();
        expect(undone).toMatchObject({ state: 'rolled_back', summary: counts });
        expect(undone.notices).toEqual(was === 'secret' ? notices : undefined);
      } finally {
        const of = [rolloutId];
        await platform('delete from platform.rollout_targets where rollout_id = $1::uuid', of);
        await platform('delete from platform.rollouts where id = $1::uuid', of);
        await platform('delete from platform.job_cursors where name like $1', ['tui04s01e_%']);
      }
    }
  });

  // The review of TUI04S01e: what a target was planned with is no word on a write that was not made,
  // or that was made on another state of the tenant.
  it('TUI04S01e rollout: a target that fails says nothing of what it was planned with, one whose own upgrade has nothing to say drops it, and one that another writer upgraded keeps it', async () => {
    const platform = (text: string, params: unknown[]) =>
      withConn('migrator', 'platform', (c) => c.query(text, params));
    const refuse: typeof applyUpgrade = async (tenantIds) =>
      tenantIds.map((tenantId) => ({
        tenantId,
        ok: false as const,
        code: 'VALIDATION',
        message: 'refused for the test',
      }));
    // The upgrade is written, and the call answers as if another writer had been first.
    const late: typeof applyUpgrade = async (tenantIds, target, actor) => {
      const written = await applyUpgrade(tenantIds, target, actor);
      expect(written).toMatchObject([{ ok: true }]);
      return tenantIds.map((tenantId) => ({
        tenantId,
        ok: false as const,
        code: 'CONFLICT',
        message: 'stale_base',
      }));
    };
    for (const end of ['failed', 'quiet', 'late'] as const) {
      const { templateId, totalId } = await totalMoves('name', 'secret');
      const flow = newId();
      const { tenantId, db } = await tenantWith(templateId, [[flow, workflowBody('Notify')]]);
      const made = await staffCall('rollouts.create', {
        templateId,
        version: 2,
        selector: { tenantIds: [tenantId] },
        observeMinutes: 0,
      });
      expect(made.status, JSON.stringify(made.data)).toBe(200);
      const rolloutId = (made.data as { id: string }).id;
      const tick = async (apply?: typeof applyUpgrade) => {
        const summary = await runRolloutTick({
          budgetMs: 60_000,
          clock: () => 0,
          cursorPrefix: 'tui04s01e_',
          rolloutIds: [rolloutId],
          deps: { alert: { env: {} }, queueOf: null, ...(apply ? { apply } : {}) },
        });
        expect(summary.errors).toEqual([]);
      };
      const target = async () => {
        const found = await staffCall('rollouts.targets', { rolloutId });
        expect(found.status, JSON.stringify(found.data)).toBe(200);
        return (found.data as { items: Record<string, unknown>[] }).items[0] ?? {};
      };
      try {
        await tick();
        const planned = await target();
        expect(planned).toMatchObject({ state: 'planned', tenantId });
        expect(planned.notices).toEqual([picksByHidden(flow, totalId)]);

        if (end === 'quiet') {
          // The tenant switches the workflow off after the plan: the upgrade itself says nothing.
          const open = await getDraft(db);
          const draft = await applyDraftOps(db, userActor, {
            expectedRev: open?.rev ?? 0,
            ops: [
              { op: 'update', id: flow, body: workflowBody('Notify', { enabled: false }) },
            ] as never,
          });
          await publish(db, userActor, { baseVersion: 2, expectedRev: draft.rev });
        }
        const started = await staffCall('rollouts.start', { rolloutId });
        expect(started.status, JSON.stringify(started.data)).toBe(200);
        await tick({ failed: refuse, quiet: undefined, late }[end]);
        const after = await target();
        expect(after).toMatchObject({ state: end === 'failed' ? 'failed' : 'applied', tenantId });
        expect(after.notices).toEqual(end === 'late' ? planned.notices : undefined);
        expect(Object.hasOwn(after, 'notices'), JSON.stringify(after.notices)).toBe(end === 'late');
        expect(await getPublished(db)).toMatchObject({
          pins: [{ templateId, version: end === 'failed' ? 1 : 2 }],
        });
      } finally {
        const of = [rolloutId];
        await platform('delete from platform.rollout_targets where rollout_id = $1::uuid', of);
        await platform('delete from platform.rollouts where id = $1::uuid', of);
        await platform('delete from platform.job_cursors where name like $1', ['tui04s01e_%']);
      }
    }
  });

  // TUI04S01f. An API key and an outgoing webhook act as the role the same way a workflow does.
  /** One change of a tenant, as the product writes its rows. */
  const inTenant = (db: TenantDb, apply: (tx: TenantWriteTx) => Promise<unknown>) =>
    commitChange(db, {
      actor: userActor,
      action: 'upgradestest.write',
      object: { kind: 'test', id: newId() },
      authorize: async () => {},
      validate: async () => {},
      apply,
      audit: () => ({}),
      events: () => [{ topic: 'upgradestest.noise', payload: {} }],
    });
  /** A tenant whose only workflow is switched off, so none acts as the role. */
  const tenantQuiet = (templateId: string) =>
    tenantWith(templateId, [[newId(), workflowBody('Off', { enabled: false })]]);
  /** What no answer may hold of the keys and webhooks made here. */
  const secrets: string[] = [];
  const nothingSecret = (...answers: unknown[]) => {
    const text = JSON.stringify(answers);
    expect(secrets.length).toBeGreaterThan(0);
    for (const secret of secrets) expect(text.includes(secret)).toBe(false);
  };
  /** Writes a key that acts as the role; `more` is what makes it dead. */
  const addKey = async (
    db: TenantDb,
    name: string,
    more: { status?: string; expires?: string } = {},
  ): Promise<string> => {
    const id = newId();
    const { key, secretHash, last4 } = mintApiKey(db.tenantId, id);
    secrets.push(key, secretHash);
    await inTenant(db, (tx) =>
      tx.query(
        `insert into tenant.api_keys
           (tenant_id, id, name, role_id, secret_hash, last4, status, expires_at, created_by)
         values ($1::uuid, $2::uuid, $3, $4::uuid, $5, $6, $7, now() + $8::interval, $9::uuid)`,
        [
          ...[tx.tenantId, id, name, T.svc, secretHash, last4],
          ...[more.status ?? 'active', more.expires ?? null, userActor.userId],
        ],
      ),
    );
    return id;
  };
  /** Writes an outgoing webhook that acts as the role. */
  const addWebhook = async (db: TenantDb, name: string, status = 'active'): Promise<string> => {
    const id = newId();
    const url = `https://hooks.example.test/in/${unique('token')}`;
    const sealed = unique('sealed');
    secrets.push(url, sealed);
    await inTenant(db, (tx) =>
      tx.query(
        `insert into tenant.webhook_endpoints
           (tenant_id, id, name, url, host, events, role_id, secret_box, status)
         values ($1::uuid, $2::uuid, $3, $4, 'hooks.example.test', '{record.created}', $5::uuid,
           $6::jsonb, $7)`,
        [tx.tenantId, id, name, url, T.svc, JSON.stringify({ sealed }), status],
      ),
    );
    return id;
  };
  /** The notice of a key or a webhook: that of a workflow with `acting` in place of its id. */
  const actingNotice = (kind: 'api_key' | 'webhook', id: string, name: string, fieldId: string) => {
    const { workflowId: _, ...notice } = picksByHidden('', fieldId);
    return { ...notice, acting: { kind, id, name } };
  };

  it.each(['api_key', 'webhook'] as const)(
    'TUI04S01f plan and apply: an upgrade that makes the condition of a role reach what is hidden from it is written and says so for what acts as the role (%s)',
    async (kind) => {
      const { templateId, totalId } = await totalMoves('name', 'secret');
      const { tenantId, db } = await tenantQuiet(templateId);
      const id = await (kind === 'api_key' ? addKey : addWebhook)(db, 'Shop sync');
      const notices = [actingNotice(kind, id, 'Shop sync', totalId)];
      const target = { templateId, version: 2 };
      const planned = await staffCall('upgrades.plan', { tenantIds: [tenantId], target });
      expect(planned.status, JSON.stringify(planned.data)).toBe(200);
      expect((planned.data as { results: { notices?: unknown }[] }).results[0]?.notices).toEqual(
        notices,
      );
      const [result] = await apply(templateId, [tenantId]);
      expect(result).toMatchObject({ tenantId, ok: true, version: 3 });
      expect(result?.notices).toEqual(notices);
      expect(await getPublished(db)).toMatchObject({ version: 3, pins: [target] });
      nothingSecret(planned.data, result);
    },
  );

  it('TUI04S01f apply: a key a member made, accepted when it was made, is told of when the upgrade changes what its role’s condition reads', async () => {
    const total = totalOver('name');
    const totalId = total.object.id;
    const boss = newId();
    const templateId = await template([
      withRole(
        pickingRole(totalId),
        total,
        add(boss, 'role', 'boss', {
          ...roleBody('Boss', { [T.type]: { read: all, create: all, update: all } }),
          grants: { manageMembers: true },
        }),
      ),
      [{ op: 'update', id: totalId, body: totalBody('secret') }],
    ]);
    const { tenantId, db } = await tenantQuiet(templateId);
    await inTenant(db, (tx) =>
      tx.query(
        `insert into tenant.user_roles (tenant_id, user_id, role_id)
         values ($1::uuid, $2::uuid, $3::uuid)`,
        [tx.tenantId, userActor.userId, boss],
      ),
    );
    const id = newId();
    const { key } = await createApiKey(db, userActor, {
      ...{ id, name: 'Reports', roleId: T.svc, limit: 5 },
    });
    secrets.push(key);
    const [result] = await apply(templateId, [tenantId]);
    expect(result).toMatchObject({ tenantId, ok: true, version: 3 });
    expect(result?.notices).toEqual([actingNotice('api_key', id, 'Reports', totalId)]);
    nothingSecret(result);
  });

  it('TUI04S01f rollback: the way back is written and says so for a workflow, a key and a webhook of the role, in that order', async () => {
    const { templateId, totalId } = await totalMoves('secret', 'name');
    const flow = newId();
    const { tenantId, db } = await tenantWith(templateId, [[flow, workflowBody('Notify')]]);
    const hook = await addWebhook(db, 'Stock');
    const key = await addKey(db, 'Shop sync');
    const [upgraded] = await apply(templateId, [tenantId]);
    expect(upgraded).toMatchObject({ ok: true, version: 3 });
    expect(Object.hasOwn(upgraded ?? {}, 'notices')).toBe(false);

    const back = await staffCall('upgrades.rollback', { tenantId });
    expect(back.status, JSON.stringify(back.data)).toBe(200);
    const pins = [{ templateId, version: 1 }];
    expect(back.data).toEqual({
      tenantId,
      version: 4,
      pins,
      notices: [
        picksByHidden(flow, totalId),
        actingNotice('api_key', key, 'Shop sync', totalId),
        actingNotice('webhook', hook, 'Stock', totalId),
      ],
    });
    expect(await getPublished(db)).toMatchObject({ version: 4, pins });
    nothingSecret(back.data);
  });

  it('TUI04S01f: a revoked or expired key, a webhook that is off, another role’s and another tenant’s say nothing; a key with an end to come and a paused webhook do', async () => {
    const { templateId, totalId } = await totalMoves('name', 'secret');
    const other = await tenantQuiet(templateId);
    const { tenantId, db } = await tenantQuiet(templateId);
    await addKey(other.db, 'Of another tenant');
    await addWebhook(other.db, 'Of another tenant');
    await addKey(db, 'Revoked', { status: 'revoked' });
    await addKey(db, 'Expired', { expires: '-1 second' });
    await addWebhook(db, 'Off', 'disabled');
    const ofMember = await addKey(db, 'Of the member role');
    await inTenant(db, (tx) =>
      tx.query(
        `update tenant.api_keys set role_id = $3::uuid
          where tenant_id = $1::uuid and id = $2::uuid`,
        [tx.tenantId, ofMember, T.member],
      ),
    );
    const target = { templateId, version: 2 };
    const planned = async () => {
      const found = await staffCall('upgrades.plan', { tenantIds: [tenantId], target });
      expect(found.status, JSON.stringify(found.data)).toBe(200);
      return (found.data as { results: Record<string, unknown>[] }).results[0] ?? {};
    };
    const quiet = await planned();
    expect(quiet).toMatchObject({ ok: true });
    expect(Object.hasOwn(quiet, 'notices')).toBe(false);

    const key = await addKey(db, 'Until tomorrow', { expires: '1 day' });
    const paused = await addWebhook(db, 'Paused', 'paused');
    const notices = [
      actingNotice('api_key', key, 'Until tomorrow', totalId),
      actingNotice('webhook', paused, 'Paused', totalId),
    ];
    expect((await planned()).notices).toEqual(notices);
    const [result] = await apply(templateId, [tenantId]);
    expect(result).toMatchObject({ ok: true, version: 3 });
    expect(result?.notices).toEqual(notices);
  });

  it('TUI04S01f: a condition that keeps its meaning gives no notice and asks for no key and no webhook; one that changes asks once', async () => {
    for (const [formula, asked] of [
      ['name & "!"', 0],
      ['secret', 1],
    ] as const) {
      const { templateId, totalId } = await totalMoves('name', formula);
      const { tenantId, db } = await tenantQuiet(templateId);
      const id = await addKey(db, 'Shop sync');
      const reads: { text: string; params: unknown[] }[] = [];
      const seen: TenantDb = {
        tenantId,
        read: (fn) =>
          db.read((tx) =>
            fn({
              ...tx,
              tenantId,
              query: (text: string, params?: unknown[]) => {
                reads.push({ text, params: params ?? [] });
                return tx.query(text, params);
              },
            } as typeof tx),
          ),
      };
      const target = { templateId, version: 2 };
      const layer = await platformApi().template_version(templateId, 2);
      const { doc } = layer as NonNullable<typeof layer>;
      const { notices } = await planTenantUpgrade(
        tenantId,
        { ...target, doc },
        { open: () => seen },
      );
      expect(notices).toEqual(
        asked === 0 ? [] : [actingNotice('api_key', id, 'Shop sync', totalId)],
      );
      expect(reads.length).toBeGreaterThan(0);
      const ofActing = reads.filter(({ text }) => /api_keys|webhook_endpoints/.test(text));
      expect(ofActing).toHaveLength(asked);
      for (const { text, params } of ofActing) {
        // Both tables by the tenant's id, beside the row policy; nothing secret is selected.
        expect(params).toEqual([tenantId, [T.svc]]);
        expect(text.match(/tenant_id = \$1::uuid/g)).toHaveLength(2);
        expect(text).not.toMatch(/secret|last4|url|host|\*/);
      }
    }
  });

  it('TUI04S01f rollout: the target says so by kind and id when planned, applied and rolled back, and the platform keeps no name of it; the rollback answers the name', async () => {
    const platform = (text: string, params: unknown[]) =>
      withConn('migrator', 'platform', (c) => c.query(text, params));
    for (const [was, now] of [
      ['name', 'secret'],
      ['secret', 'name'],
    ] as const) {
      const { templateId, totalId } = await totalMoves(was, now);
      const { tenantId, db } = await tenantQuiet(templateId);
      const named = [
        actingNotice('api_key', await addKey(db, 'Shop sync'), 'Shop sync', totalId),
        actingNotice('webhook', await addWebhook(db, 'Stock'), 'Stock', totalId),
      ];
      const nameless = named.map(({ acting: { kind, id }, ...n }) => ({
        ...n,
        acting: { kind, id },
      }));
      const made = await staffCall('rollouts.create', {
        templateId,
        version: 2,
        selector: { tenantIds: [tenantId] },
        observeMinutes: 0,
      });
      expect(made.status, JSON.stringify(made.data)).toBe(200);
      const rolloutId = (made.data as { id: string }).id;
      const tick = async () => {
        const summary = await runRolloutTick({
          budgetMs: 60_000,
          clock: () => 0,
          cursorPrefix: 'tui04s01f_',
          rolloutIds: [rolloutId],
          deps: { alert: { env: {} }, queueOf: null },
        });
        expect(summary.errors).toEqual([]);
      };
      const target = async (state: string) => {
        const found = await staffCall('rollouts.targets', { rolloutId });
        expect(found.status, JSON.stringify(found.data)).toBe(200);
        const [item] = (found.data as { items: Record<string, unknown>[] }).items;
        expect(item).toMatchObject({ state });
        const rows = await platform(
          'select summary::text as summary from platform.rollout_targets where rollout_id = $1::uuid',
          [rolloutId],
        );
        expect(JSON.stringify(rows)).not.toMatch(/Shop sync|Stock/);
        nothingSecret(found.data, rows);
        return item?.notices;
      };
      try {
        await tick();
        expect(await target('planned')).toEqual(now === 'secret' ? nameless : undefined);
        const started = await staffCall('rollouts.start', { rolloutId });
        expect(started.status, JSON.stringify(started.data)).toBe(200);
        await tick();
        expect(await target('applied')).toEqual(now === 'secret' ? nameless : undefined);
        const back = await staffCall('rollouts.rollback', { rolloutId });
        expect(back.status, JSON.stringify(back.data)).toBe(200);
        expect(back.data).toEqual({
          rolledBack: 1,
          refused: [],
          left: 0,
          ...(was === 'secret' ? { notices: [{ tenantId, notices: named }] } : {}),
        });
        nothingSecret(back.data);
        expect(await target('rolled_back')).toEqual(was === 'secret' ? nameless : undefined);
      } finally {
        const of = [rolloutId];
        await platform('delete from platform.rollout_targets where rollout_id = $1::uuid', of);
        await platform('delete from platform.rollouts where id = $1::uuid', of);
        await platform('delete from platform.job_cursors where name like $1', ['tui04s01f_%']);
      }
    }
  });

  it('T08ES18b limit: an upgrade making more workflows live than the tenant’s workflows.active is too_many_active and writes nothing', async () => {
    const templateId = await template([base(false), second(false, true)]);
    const { tenantId, db } = await tenantWith(templateId, [
      [newId(), workflowBody('Mine', { runAs: { kind: 'trigger' } })],
    ]);
    const limit = await staffCall('overrides.setLimit', {
      tenantId,
      key: 'workflows.active',
      value: 1,
    });
    expect(limit.status, JSON.stringify(limit.data)).toBe(200);
    const stateBefore = await stateOf(db);

    const results = await apply(templateId, [tenantId]);
    expect(results).toMatchObject([{ tenantId, ok: false, code: 'VALIDATION' }]);
    expect(results[0]?.issues).toEqual([
      { path: 'objects', code: 'too_many_active', message: 'workflows.active' },
    ]);
    expect(await stateOf(db)).toEqual(stateBefore);
  });

  it('G9: a template field that comes back under its id with another type is refused as type_changed for a tenant whose records hold old values; one without values is upgraded', async () => {
    const code = newId();
    const codeAs = (type: string) =>
      add(code, 'field', 'code', { ...field(T.type, 'Code', 50), type });
    const templateId = await template([
      [...base(false), codeAs('text')],
      [{ op: 'remove', id: code }],
      [codeAs('number')],
    ]);
    const holds = await tenantWith(templateId, [[newId(), workflowBody('Holds')]]);
    const empty = await tenantWith(templateId, [[newId(), workflowBody('Empty')]]);
    const allow = { allow: true } as const;
    const schema = toSchemaView(effectiveConfig(await loadConfigInput(holds.tenantId)));
    const store = createRecordStore({
      db: holds.db,
      schema,
      policy: {
        types: {},
        all: { read: allow, create: allow, update: allow, delete: allow, hidden: [], readonly: [] },
      },
      actor: staffActor,
    });
    await store.create(T.type, { values: { [code]: 'abc' } });
    expect(await apply(templateId, [holds.tenantId, empty.tenantId])).toMatchObject([
      { ok: true, version: 3 },
      { ok: true, version: 3 },
    ]);
    const stateBefore = await stateOf(holds.db);

    const request = {
      tenantIds: [holds.tenantId, empty.tenantId],
      target: { templateId, version: 3 },
    };
    const issue = {
      path: `objects.${code}`,
      code: 'type_changed',
      message: expect.stringContaining('text'),
    };
    const planned = await staffCall('upgrades.plan', request);
    expect(planned.status, JSON.stringify(planned.data)).toBe(200);
    expect(planned.data).toMatchObject({
      results: [
        { ok: true, issues: [issue] },
        { ok: true, issues: [] },
      ],
    });
    const applied = await staffCall('upgrades.apply', request);
    expect(applied.status, JSON.stringify(applied.data)).toBe(200);
    expect(applied.data).toMatchObject({
      results: [
        { tenantId: holds.tenantId, ok: false, code: 'VALIDATION', issues: [issue] },
        { tenantId: empty.tenantId, ok: true, version: 4 },
      ],
    });
    expect(await stateOf(holds.db)).toEqual(stateBefore);
  });

  // The join of G9 and TUI04S01e/f (TUI04 merge 3): the same version brings a field back with
  // another type and makes the condition of the service role reach what is hidden from the role.
  it('G9 with TUI04S01f: a plan and an apply that type_changed refuses carry no notices, though a workflow and a key act as a role whose condition changes; the tenant without old values is upgraded and told', async () => {
    const code = newId();
    const codeAs = (type: string) =>
      add(code, 'field', 'code', { ...field(T.type, 'Code', 50), type });
    const total = totalOver('name');
    const totalId = total.object.id;
    const templateId = await template([
      [...withRole(pickingRole(totalId), total), codeAs('text')],
      [{ op: 'remove', id: code }],
      [codeAs('number'), { op: 'update', id: totalId, body: totalBody('secret') }],
    ]);
    const made = async () => {
      const flow = newId();
      const tenant = await tenantWith(templateId, [[flow, workflowBody('Notify')]]);
      return { ...tenant, flow, key: await addKey(tenant.db, 'Shop sync') };
    };
    const holds = await made();
    const empty = await made();
    const allow = { allow: true } as const;
    const schema = toSchemaView(effectiveConfig(await loadConfigInput(holds.tenantId)));
    const store = createRecordStore({
      db: holds.db,
      schema,
      policy: {
        types: {},
        all: { read: allow, create: allow, update: allow, delete: allow, hidden: [], readonly: [] },
      },
      actor: staffActor,
    });
    await store.create(T.type, { values: { [code]: 'abc' } });
    // Version 2 only takes the field away: nothing to refuse and nothing to say.
    const second = await apply(templateId, [holds.tenantId, empty.tenantId]);
    expect(second).toMatchObject([
      { ok: true, version: 3 },
      { ok: true, version: 3 },
    ]);
    for (const result of second) expect(Object.hasOwn(result, 'notices')).toBe(false);
    const stateBefore = await stateOf(holds.db);

    const request = {
      tenantIds: [holds.tenantId, empty.tenantId],
      target: { templateId, version: 3 },
    };
    const issue = {
      path: `objects.${code}`,
      code: 'type_changed',
      message: expect.stringContaining('text'),
    };
    const told = [
      picksByHidden(empty.flow, totalId),
      actingNotice('api_key', empty.key, 'Shop sync', totalId),
    ];
    const planned = await staffCall('upgrades.plan', request);
    expect(planned.status, JSON.stringify(planned.data)).toBe(200);
    const plans = (planned.data as { results: Record<string, unknown>[] }).results;
    expect(plans).toMatchObject([
      { tenantId: holds.tenantId, ok: true, issues: [issue] },
      { tenantId: empty.tenantId, ok: true, issues: [] },
    ]);
    expect(Object.hasOwn(plans[0] ?? {}, 'notices')).toBe(false);
    expect(plans[1]?.notices).toEqual(told);
    // The read half itself: refused by the fields alone, and nothing said of the conditions.
    const layer = await platformApi().template_version(templateId, 3);
    const { doc } = layer as NonNullable<typeof layer>;
    const read = await planTenantUpgrade(holds.tenantId, { ...request.target, doc });
    expect(read.plan.issues).toEqual([]);
    expect(read.workflowIssues).toEqual([]);
    expect(read.fieldIssues).toEqual([issue]);
    expect(read.notices).toEqual([]);

    const applied = await staffCall('upgrades.apply', request);
    expect(applied.status, JSON.stringify(applied.data)).toBe(200);
    const results = (applied.data as { results: Record<string, unknown>[] }).results;
    expect(results).toMatchObject([
      { tenantId: holds.tenantId, ok: false, code: 'VALIDATION', issues: [issue] },
      { tenantId: empty.tenantId, ok: true, version: 4 },
    ]);
    expect(Object.hasOwn(results[0] ?? {}, 'notices')).toBe(false);
    expect(results[1]?.notices).toEqual(told);
    expect(await stateOf(holds.db)).toEqual(stateBefore);
    nothingSecret(planned.data, applied.data);
  });
});
