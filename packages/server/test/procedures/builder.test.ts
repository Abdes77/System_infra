// `builder.*` (step S059): the gates, a draft that changes nothing for other users, the preview
// for the editor only, publish and rollback, one winner of two editors on one `draft_rev`, and the
// audit rows of the writes.
import type { DraftView, LoadedConfig } from '@erp/config/server';
import type { TenantDb } from '@erp/db';
import { newId } from '@erp/db/id';
import { withConn } from '@erp/db/testing';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { type DraftReads, draftWithLayers } from '../../src/procedures/builder.ts';
import { seedTenant, signInAs, testApp } from '../../src/testing.ts';
import { type GrantWorkspace, grantWorkspace, pageOp } from '../permissions/support.ts';
import { seedPlan, unique } from '../request-path/support.ts';
import {
  answer,
  COMPANY,
  crmWorkspace,
  DEAL,
  type Member,
  NAME,
  objectOf,
  ROLE_IDS,
  STAGE,
  type Workspace,
} from './support.ts';

interface View {
  open: boolean;
  baseVersion: number;
  rev: number;
  doc: { objects: { id: string; key: string }[] };
  issues: unknown[];
}
interface Info {
  version: number;
  source: string;
  note: string | null;
}
interface Resolved {
  version: number;
  config: { recordTypes: { id: string; fields: { key: string }[] }[]; pages: { key: string }[] };
}

let ws: Workspace;
const app = testApp();
const as = (m: Member) => app.as(m.session, ws.host);
const admin = () => ws.members.admin;

const addField = (key: string) => ({
  op: 'add' as const,
  object: {
    id: newId(),
    kind: 'field' as const,
    key,
    body: { typeId: DEAL, type: 'text', name: { en: key }, order: 100 },
  },
});

/** `config.resolved` as a member, with or without the preview header. */
async function resolved(m: Member, preview = false) {
  const res = await app.fetch(
    new Request(`https://${ws.host}/api/rpc/config/resolved`, {
      method: 'POST',
      headers: {
        origin: `https://${ws.host}`,
        cookie: m.session.cookie,
        'content-type': 'application/json',
        ...(preview ? { 'x-config-preview': '1' } : {}),
      },
      body: JSON.stringify({ json: {} }),
    }),
  );
  const body = (await res.json()) as { json: Resolved };
  return {
    status: res.status,
    version: body.json.version,
    keys: body.json.config.recordTypes.find((t) => t.id === DEAL)?.fields.map((f) => f.key) ?? [],
    pages: body.json.config.pages.map((p) => p.key),
  };
}

const draft = async () =>
  (await answer<{ draft: View }>(as(admin()).call('builder.draftGet'))).data.draft;
const configVersionOf = async (m: Member) =>
  (await answer<{ configVersion: number }>(as(m).call('me.get'))).data.configVersion;

async function apply(...ops: (ReturnType<typeof addField> | ReturnType<typeof pageOp>)[]) {
  const d = await draft();
  return answer<View>(as(admin()).call('builder.draftApply', { expectedRev: d.rev, ops }));
}
async function discardIfOpen() {
  const d = await draft();
  if (d.open) await as(admin()).call('builder.draftDiscard', { expectedRev: d.rev });
}

beforeAll(async () => {
  ws = await crmWorkspace();
});
afterAll(discardIfOpen);

describe('the gates', () => {
  it('answers 404 without the feature builder and 403 without the grant customize', async () => {
    const plan = await seedPlan(['core']);
    const email = `${unique('nob')}@example.test`;
    const tenant = await seedTenant({ subdomain: unique('nob'), plan, users: [email] });
    const client = app.as(await signInAs(email, tenant.host), tenant.host);
    for (const name of ['builder.draftGet', 'builder.versions']) {
      expect((await client.call(name)).status, name).toBe(404);
    }
    expect((await client.call('builder.draftDiscard', { expectedRev: 0 })).status).toBe(404);

    for (const role of ['sales', 'viewer', 'limited'] as const) {
      const c = as(ws.members[role]);
      expect((await c.call('builder.draftGet')).status, role).toBe(403);
      expect((await c.call('builder.versions')).status, role).toBe(403);
      expect(
        (await c.call('builder.draftApply', { expectedRev: 0, ops: [addField('x_no')] })).status,
        role,
      ).toBe(403);
      expect((await c.call('builder.draftDiscard', { expectedRev: 0 })).status, role).toBe(403);
      expect(
        (await c.call('builder.publish', { baseVersion: 1, expectedRev: 0 })).status,
        role,
      ).toBe(403);
      expect((await c.call('builder.rollback', { toVersion: 1 })).status, role).toBe(403);
    }
    expect((await as(admin()).call('builder.draftGet')).status).toBe(200);
  });
});

describe('a draft and its preview', () => {
  const key = 'x_drafted';
  const page = 'x_drafted_page';
  afterAll(discardIfOpen);

  it('opens from the published version and carries the layers under it', async () => {
    const res = await answer<{ draft: View; layers: { templateId: string }[] }>(
      as(admin()).call('builder.draftGet'),
    );
    expect(res.status).toBe(200);
    expect(res.data.draft).toMatchObject({ open: false, baseVersion: 1 });
    expect(res.data.layers.map((l) => l.templateId)).toEqual([ws.pin.templateId]);
  });

  it('changes nothing for other users and shows only to its editor', async () => {
    const before = await configVersionOf(ws.members.sales);
    const res = await apply(addField(key), pageOp(newId(), page));
    expect(res.status).toBe(200);
    expect(res.data).toMatchObject({ open: true, baseVersion: 1, issues: [] });

    for (const role of ['admin', 'sales', 'viewer', 'limited'] as const) {
      const r = await resolved(ws.members[role]);
      expect(r.keys, role).not.toContain(key);
      expect(r.pages, role).not.toContain(page);
    }
    // The editor's preview draws the draft's page and its field (§8.3).
    const own = await resolved(admin(), true);
    expect(own.pages).toContain(page);
    expect(own.keys).toContain(key);
    for (const role of ['sales', 'viewer', 'limited'] as const) {
      const r = await resolved(ws.members[role], true);
      expect(r.status, role).toBe(200);
      expect(r.keys, role).not.toContain(key);
      expect(r.pages, role).not.toContain(page);
    }
    expect(await configVersionOf(ws.members.sales)).toBe(before);
    const versions = await answer<{ versions: Info[] }>(as(admin()).call('builder.versions'));
    expect(versions.data.versions.map((v) => v.version)).toEqual([1]);
  });

  it('is discarded without a trace in what others see', async () => {
    const d = await draft();
    const res = await answer<View>(
      as(admin()).call('builder.draftDiscard', { expectedRev: d.rev }),
    );
    expect(res.data.open).toBe(false);
    const own = await resolved(admin(), true);
    expect(own.keys).not.toContain(key);
    expect(own.pages).not.toContain(page);
  });

  it('refuses a bad operation with VALIDATION and a stale revision with CONFLICT', async () => {
    const bad = await as(admin()).call('builder.draftApply', {
      expectedRev: (await draft()).rev,
      ops: [{ op: 'remove', id: newId() }],
    });
    expect(bad.status).toBe(422);
    const stale = await as(admin()).call('builder.draftApply', {
      expectedRev: (await draft()).rev + 5,
      ops: [addField('x_stale')],
    });
    expect(stale.status).toBe(409);
    expect(stale.data).toMatchObject({ code: 'CONFLICT', data: { reason: 'draft_rev' } });
    const none = await as(admin()).call('builder.publish', {
      baseVersion: 1,
      expectedRev: (await draft()).rev,
    });
    expect(none.status).toBe(409);
    expect(none.data).toMatchObject({ data: { reason: 'no_draft' } });
  });

  it('gives one CONFLICT to two editors on the same draft_rev', async () => {
    const rev = (await draft()).rev;
    const call = (k: string) =>
      as(admin()).call('builder.draftApply', { expectedRev: rev, ops: [addField(k)] });
    const results = await Promise.all([call('x_first'), call('x_second')]);
    expect(results.map((r) => r.status).sort()).toEqual([200, 409]);
    const loser = results.find((r) => r.status === 409);
    expect(loser?.data).toMatchObject({ data: { reason: 'draft_rev' } });
    await discardIfOpen();
  });
});

describe('publish and rollback', () => {
  it('publishes for everyone, then a rollback restores the earlier configuration', async () => {
    const key = 'x_published';
    const earlier = await resolved(ws.members.sales);
    expect(earlier.keys).not.toContain(key);
    const metaBefore = await configVersionOf(ws.members.sales);

    const opened = await apply(addField(key));
    expect(opened.status).toBe(200);
    const published = await answer<Info>(
      as(admin()).call('builder.publish', {
        baseVersion: 1,
        expectedRev: opened.data.rev,
        note: 'add a field',
      }),
    );
    expect(published.status).toBe(200);
    expect(published.data).toMatchObject({ version: 2, source: 'publish', note: 'add a field' });
    expect((await draft()).open).toBe(false);

    for (const role of ['sales', 'viewer', 'admin'] as const) {
      const r = await resolved(ws.members[role]);
      expect(r.keys, role).toContain(key);
      expect(r.version).toBe(2);
    }
    const metaAfter = await configVersionOf(ws.members.sales);
    expect(metaAfter).not.toBe(metaBefore);

    // Decided on version 1, while a colleague published version 2 meanwhile: theirs stays live.
    const late = await answer<{ code: string; data?: { reason?: string } }>(
      as(admin()).call('builder.rollback', { toVersion: 1, expectedVersion: 1 }),
    );
    expect(late.status).toBe(409);
    expect((await resolved(ws.members.sales)).version).toBe(2);

    const back = await answer<Info>(
      as(admin()).call('builder.rollback', { toVersion: 1, expectedVersion: 2, note: 'undo' }),
    );
    expect(back.data).toMatchObject({ version: 3, source: 'rollback', note: 'undo' });
    const restored = await resolved(ws.members.sales);
    expect(restored.keys).toEqual(earlier.keys);
    expect(restored.version).toBe(3);
    expect(await configVersionOf(ws.members.sales)).not.toBe(metaAfter);

    // The same step sent again, its answer lost: nothing more is published.
    const again = await answer<unknown>(
      as(admin()).call('builder.rollback', { toVersion: 1, expectedVersion: 2, note: 'undo' }),
    );
    expect(again.status).toBe(409);

    const versions = await answer<{ versions: Info[] }>(as(admin()).call('builder.versions'));
    expect(versions.data.versions.map((v) => [v.version, v.source])).toEqual([
      [3, 'rollback'],
      [2, 'publish'],
      [1, 'provision'],
    ]);

    const bad = await as(admin()).call('builder.rollback', { toVersion: 3 });
    expect(bad.status).toBe(422);
    const rows = await withConn('admin', 'tenant', async (c) => {
      await c.query('begin');
      await c.query(`select set_config('app.tenant_id', $1, true)`, [ws.tenantId]);
      const found = await c.query(
        `select action, actor_user_id::text as user_id, detail::text as detail
           from tenant.audit_log
          where object_kind = 'config' and object_id = $1
            and action in ('config.publish', 'config.rollback')
          order by at, id`,
        [ws.tenantId],
      );
      await c.query('commit');
      return found;
    });
    expect(rows.map((r) => r.action)).toEqual(['config.publish', 'config.rollback']);
    expect(rows.map((r) => r.user_id)).toEqual([admin().userId, admin().userId]);
    expect(JSON.parse(String(rows[0]?.detail))).toMatchObject({ version: 2, baseVersion: 1 });
    expect(JSON.parse(String(rows[1]?.detail))).toMatchObject({ version: 3, toVersion: 1 });
  });
});

describe('the layers of draftGet', () => {
  const tenantDb = { tenantId: newId() } as TenantDb;
  const pinA = { templateId: newId(), version: 1 };
  const pinB = { templateId: newId(), version: 2 };
  const doc = { schemaVersion: 1, objects: [] };
  const view = (pins: { templateId: string; version: number }[]) =>
    ({
      open: true,
      baseVersion: 1,
      pins,
      doc,
      rev: 1,
      updatedBy: null,
      updatedAt: null,
      issues: [],
    }) as unknown as DraftView;
  const stack = (pins: { templateId: string; version: number }[]) =>
    ({
      version: 1,
      pins,
      draft: true,
      doc,
      layers: pins.map((p) => ({ ...p, doc })),
    }) as unknown as LoadedConfig;

  it('reads again when the configuration changed between its two reads', async () => {
    let reads = 0;
    const changing: DraftReads = {
      getDraft: async () => view([pinB, pinA]),
      loadConfigInput: async () => {
        reads += 1;
        return stack(reads === 1 ? [pinA] : [pinA, pinB]);
      },
    };
    const found = await draftWithLayers(tenantDb, changing);
    expect(reads).toBe(2);
    expect(found?.layers.map((l) => l.templateId)).toEqual([pinB.templateId, pinA.templateId]);
  });

  it('never answers with fewer layers than the draft has pins', async () => {
    const stale: DraftReads = {
      getDraft: async () => view([pinA, pinB]),
      loadConfigInput: async () => stack([pinA]),
    };
    await expect(draftWithLayers(tenantDb, stale)).rejects.toThrow(/kept changing/);
  });
});

describe('the fair-use limits come from the plan and the override of the request (T04S12)', () => {
  const dashboard = objectOf('nav_item', 'nav_dashboard');
  const limitsOf = (limits: Record<string, number> | null) =>
    withConn('migrator', 'platform', (c) =>
      limits === null
        ? c.query('delete from platform.tenant_overrides where tenant_id = $1', [ws.tenantId])
        : c.query(
            `insert into platform.tenant_overrides (tenant_id, limits) values ($1, $2::text::jsonb)
             on conflict (tenant_id) do update set limits = excluded.limits`,
            [ws.tenantId, JSON.stringify(limits)],
          ),
    );
  const under = () => ({
    op: 'add' as const,
    object: {
      id: newId(),
      kind: 'nav_item' as const,
      key: 'x_under_dashboard',
      body: { label: { en: 'Under' }, order: 1, parentId: dashboard.id },
    },
  });
  afterAll(async () => {
    await limitsOf(null);
    await discardIfOpen();
  });

  it('shows and applies the override, never a limit stated in the request', async () => {
    await discardIfOpen();
    await limitsOf({ 'config.navDepth': 1, 'config.rolesPerItem': 2 });
    // A fresh app: the runtime of the tenant (plan and override) is cached per app.
    const fresh = testApp().as(admin().session, ws.host);
    const shown = await answer<{ draft: View & { limits: unknown } }>(
      fresh.call('builder.draftGet'),
    );
    expect(shown.data.draft.limits).toEqual({
      objects: 5000,
      rolesPerItem: 2,
      pageNodes: 2000,
      navDepth: 1,
    });
    const rev = shown.data.draft.rev;

    const deep = await fresh.call('builder.draftApply', {
      expectedRev: rev,
      ops: [under()],
      limits: { navDepth: 50 },
    });
    expect(deep.status).toBe(422);
    expect(deep.data).toMatchObject({
      code: 'VALIDATION',
      data: { issues: [{ path: 'ops.0', code: 'too_large' }] },
    });
    expect(JSON.stringify(deep.data)).toContain('config.navDepth');

    // The template's item names three roles: an override of it writes a list over the limit.
    const roles = await fresh.call('builder.draftApply', {
      expectedRev: rev,
      ops: [{ op: 'update', id: dashboard.id, body: dashboard.body }],
    });
    expect(roles.status).toBe(422);
    expect(JSON.stringify(roles.data)).toContain('config.rolesPerItem');

    // A sales member has no grant to edit: refused for that before any limit is looked at.
    const sales = testApp().as(ws.members.sales.session, ws.host);
    expect(
      (await sales.call('builder.draftApply', { expectedRev: rev, ops: [under()] })).status,
    ).toBe(403);

    // Raised by the override, the same write goes through, and every answer shows the limits.
    await limitsOf({ 'config.navDepth': 3, 'config.rolesPerItem': 2 });
    const raised = testApp().as(admin().session, ws.host);
    const applied = await answer<View & { limits: { navDepth: number } }>(
      raised.call('builder.draftApply', { expectedRev: rev, ops: [under()] }),
    );
    expect(applied.data.limits.navDepth).toBe(3);
    const discarded = await answer<View & { limits: { navDepth: number } }>(
      raised.call('builder.draftDiscard', { expectedRev: applied.data.rev }),
    );
    expect(discarded.data.open).toBe(false);
    expect(discarded.data.limits.navDepth).toBe(3);
  });
});

describe('a workflow in the draft (part 8, configuration.md §2.10, §7.3)', () => {
  let g: GrantWorkspace;
  beforeAll(async () => {
    // A workflow needs the feature `workflows.core` besides the grant (design part 8, 2.29).
    g = await grantWorkspace({ features: { 'workflows.core': true } });
  }, 120_000);
  afterAll(async () => {
    await g.discard();
  });

  const step = newId();
  const workflow = {
    id: newId(),
    kind: 'workflow' as const,
    key: 'x_tell_viewers',
    body: {
      name: { en: 'Tell the viewers' },
      description: { en: 'A new deal reaches every viewer.' },
      enabled: true,
      trigger: { kind: 'record', typeId: DEAL, on: ['created'] },
      runAs: { kind: 'trigger' },
      start: step,
      steps: [
        {
          id: step,
          type: 'notify',
          to: { roles: [ROLE_IDS.viewer] },
          title: { en: '{actor} created {record}' },
          record: 'trigger',
        },
      ],
    },
  };
  type Entry = { id: string; kind: string; key: string; rev: number; body?: unknown };
  const entryOf = (view: { doc: { objects: Entry[] } }) =>
    view.doc.objects.find((o) => o.id === workflow.id);

  it('a member with config.edit.workflows adds one; draftApply and draftGet answer it whole', async () => {
    await g.hold('config.edit.workflows');
    const before = await g.draft();
    const applied = await answer<{ rev: number; doc: { objects: Entry[] } }>(
      g.call(g.ws.mover, 'builder.draftApply', {
        expectedRev: before.rev,
        ops: [{ op: 'add', object: workflow }],
      }),
    );
    expect(applied.status, JSON.stringify(applied.data)).toBe(200);
    expect(entryOf(applied.data)).toEqual({ ...workflow, rev: 1 });

    const got = await answer<{ draft: { rev: number; doc: { objects: Entry[] } } }>(
      g.call(g.ws.mover, 'builder.draftGet'),
    );
    expect(got.status).toBe(200);
    expect(got.data.draft.rev).toBe(applied.data.rev);
    expect(entryOf(got.data.draft)).toEqual({ ...workflow, rev: 1 });
  });

  it('an update keeps the whole workflow body (the API takes it as a workflow, not a theme)', async () => {
    const before = await g.draft();
    const body = { ...workflow.body, enabled: false, name: { en: 'Tell the viewers later' } };
    const applied = await answer<{ rev: number; doc: { objects: Entry[] } }>(
      g.call(g.ws.mover, 'builder.draftApply', {
        expectedRev: before.rev,
        ops: [{ op: 'update', id: workflow.id, body }],
      }),
    );
    expect(applied.status, JSON.stringify(applied.data)).toBe(200);
    expect(entryOf(applied.data)?.body).toEqual(body);
  });

  it('a member without it may not add one, and nothing is applied', async () => {
    await g.discard();
    await g.hold('config.edit.pages');
    const before = await g.draft();
    const res = await g.call(g.ws.mover, 'builder.draftApply', {
      expectedRev: before.rev,
      ops: [{ op: 'add', object: { ...workflow, id: newId() } }],
    });
    expect(res.status).toBe(403);
    expect((await g.draft()).rev).toBe(before.rev);
  });
});

describe('a view in the draft (part 9, configuration.md §2.11, §7.3)', () => {
  let g: GrantWorkspace;
  beforeAll(async () => {
    // A view needs the feature `views.core` besides the grant (design part 9, 4.5); its refusal
    // is tested in builder-views.test.ts.
    g = await grantWorkspace({ features: { 'views.core': true } });
  }, 120_000);
  afterAll(async () => {
    await g.discard();
  });

  const view = {
    id: newId(),
    kind: 'view' as const,
    key: 'x_open_deals',
    body: {
      name: { en: 'Deals by name' },
      typeId: DEAL,
      filter: { v: 1, root: { op: 'empty', arg: { field: NAME } } },
      sort: [{ field: NAME, dir: 'asc' }],
      columns: [NAME, 'createdAt'],
      roles: [ROLE_IDS.viewer],
    },
  };
  type Entry = { id: string; kind: string; key: string; rev: number; body?: unknown };
  const entryOf = (draft: { doc: { objects: Entry[] } }) =>
    draft.doc.objects.find((o) => o.id === view.id);

  it('a member with config.edit.pages adds one; draftApply and draftGet answer it whole', async () => {
    await g.hold('config.edit.pages');
    const before = await g.draft();
    const applied = await answer<{ rev: number; doc: { objects: Entry[] } }>(
      g.call(g.ws.mover, 'builder.draftApply', {
        expectedRev: before.rev,
        ops: [{ op: 'add', object: view }],
      }),
    );
    expect(applied.status, JSON.stringify(applied.data)).toBe(200);
    expect(entryOf(applied.data)).toEqual({ ...view, rev: 1 });

    const got = await answer<{ draft: { rev: number; doc: { objects: Entry[] } } }>(
      g.call(g.ws.mover, 'builder.draftGet'),
    );
    expect(got.status).toBe(200);
    expect(got.data.draft.rev).toBe(applied.data.rev);
    expect(entryOf(got.data.draft)).toEqual({ ...view, rev: 1 });
  });

  it('an update keeps the whole view body (the API takes it as a view, not a theme)', async () => {
    const before = await g.draft();
    const body = { ...view.body, name: { en: 'Deals' }, groupBy: { field: NAME } };
    const applied = await answer<{ rev: number; doc: { objects: Entry[] } }>(
      g.call(g.ws.mover, 'builder.draftApply', {
        expectedRev: before.rev,
        ops: [{ op: 'update', id: view.id, body: { ...body, measures: [{ fn: 'count' }] } }],
      }),
    );
    expect(applied.status, JSON.stringify(applied.data)).toBe(200);
    expect(entryOf(applied.data)?.body).toEqual({ ...body, measures: [{ fn: 'count' }] });
  });

  it('a member with only config.edit.data may not add one, and nothing is applied', async () => {
    await g.discard();
    await g.hold('config.edit.data');
    const before = await g.draft();
    const res = await g.call(g.ws.mover, 'builder.draftApply', {
      expectedRev: before.rev,
      ops: [{ op: 'add', object: { ...view, id: newId() } }],
    });
    expect(res.status).toBe(403);
    expect(res.data).toMatchObject({ code: 'FORBIDDEN' });
    expect((await g.draft()).rev).toBe(before.rev);
  });
});

describe('a field that comes back under the id of a removed one (review G of chain F, G9)', () => {
  const field = (id: string, type: string, typeId = DEAL) => ({
    op: 'add' as const,
    object: {
      id,
      kind: 'field' as const,
      key: `x_again_${id.slice(-6)}`,
      body: { typeId, type, name: { en: 'Again' }, order: 100 },
    },
  });
  /** One change of the draft; answers the draft after it. */
  const change = async (op: unknown): Promise<View> => {
    const res = await answer<View>(
      as(admin()).call('builder.draftApply', { expectedRev: (await draft()).rev, ops: [op] }),
    );
    expect(res.status, JSON.stringify(res.data)).toBe(200);
    return res.data;
  };
  const publishDraft = async (v: View) =>
    answer<{ data?: { issues: { path: string; code: string; message?: string }[] } }>(
      as(admin()).call('builder.publish', { baseVersion: v.baseVersion, expectedRev: v.rev }),
    );
  const live = async (op: unknown) => {
    const res = await publishDraft(await change(op));
    expect(res.status, JSON.stringify(res.data)).toBe(200);
  };

  it('is refused with another type while records hold old values, and may come back as it was', async () => {
    const id = newId();
    await live(field(id, 'text'));
    const made = await answer<{ id: string; version: number }>(
      as(admin()).call('records.create', {
        typeId: DEAL,
        values: { [NAME]: 'Holds', [STAGE]: 'lead', [id]: 'abc' },
      }),
    );
    expect(made.status, JSON.stringify(made.data)).toBe(200);
    await live({ op: 'remove', id });

    const other = await change(field(id, 'number'));
    const refused = await publishDraft(other);
    expect(refused.status).toBe(422);
    expect(refused.data.data?.issues).toEqual([
      { path: `objects.${id}`, code: 'type_changed', message: expect.stringContaining('text') },
    ]);

    // The same field again: its values are there, and the record can be saved.
    await change({ op: 'remove', id });
    await live(field(id, 'text'));
    const saved = await answer<{ version: number; values: Record<string, unknown> }>(
      as(admin()).call('records.update', {
        typeId: DEAL,
        id: made.data.id,
        expectedVersion: made.data.version,
        values: { [id]: null },
      }),
    );
    expect(saved.status, JSON.stringify(saved.data)).toBe(200);

    // No record holds a value any more: the id may take another type.
    await live({ op: 'remove', id });
    await live(field(id, 'number'));
    const list = await answer<unknown>(
      as(admin()).call('records.list', { typeId: DEAL, sort: [{ field: id, dir: 'asc' }] }),
    );
    expect(list.status, JSON.stringify(list.data)).toBe(200);
  });

  it('what the id was on another record type in between does not hide the old values', async () => {
    const id = newId();
    const refusal = [
      { path: `objects.${id}`, code: 'type_changed', message: expect.stringContaining('text') },
    ];
    await live(field(id, 'number'));
    const asNumber = (await draft()).baseVersion;
    await live({ op: 'remove', id });
    await live(field(id, 'text'));
    const asText = (await draft()).baseVersion;
    const made = await answer<{ id: string }>(
      as(admin()).call('records.create', {
        typeId: DEAL,
        values: { [NAME]: 'Holds', [STAGE]: 'lead', [id]: 'abc' },
      }),
    );
    expect(made.status, JSON.stringify(made.data)).toBe(200);
    await live({ op: 'remove', id });

    // Companies hold no value of it: any type may be used there.
    await live(field(id, 'number', COMPANY));
    const onCompanies = (await draft()).baseVersion;
    await live({ op: 'remove', id });
    const refused = await publishDraft(await change(field(id, 'number')));
    expect(refused.status, JSON.stringify(refused.data)).toBe(422);
    expect(refused.data.data?.issues).toEqual(refusal);
    await change({ op: 'remove', id });

    // A rollback moves the live field from one record type to the other in one step.
    const back = (toVersion: number) =>
      answer<{ data?: { issues: unknown[] } }>(as(admin()).call('builder.rollback', { toVersion }));
    const toCompanies = await back(onCompanies);
    expect(toCompanies.status, JSON.stringify(toCompanies.data)).toBe(200);
    const toNumber = await back(asNumber);
    expect(toNumber.status, JSON.stringify(toNumber.data)).toBe(422);
    expect(toNumber.data.data?.issues).toEqual(refusal);
    const toText = await back(asText);
    expect(toText.status, JSON.stringify(toText.data)).toBe(200);
    const list = await answer<unknown>(
      as(admin()).call('records.list', { typeId: DEAL, sort: [{ field: id, dir: 'asc' }] }),
    );
    expect(list.status, JSON.stringify(list.data)).toBe(200);
  });

  it('a rollback to another type is refused too when the field is live on both sides', async () => {
    const id = newId();
    await live(field(id, 'number'));
    const old = (await draft()).baseVersion;
    await live({ op: 'remove', id });
    await live(field(id, 'text'));
    const newest = (await draft()).baseVersion;
    const made = await answer<{ id: string }>(
      as(admin()).call('records.create', {
        typeId: DEAL,
        values: { [NAME]: 'Holds text', [STAGE]: 'lead', [id]: 'abc' },
      }),
    );
    expect(made.status, JSON.stringify(made.data)).toBe(200);

    const refused = await answer<{ data?: { issues: unknown[] } }>(
      as(admin()).call('builder.rollback', { toVersion: old }),
    );
    expect(refused.status, JSON.stringify(refused.data)).toBe(422);
    expect(refused.data.data?.issues).toEqual([
      { path: `objects.${id}`, code: 'type_changed', message: expect.stringContaining('text') },
    ]);
    expect((await draft()).baseVersion).toBe(newest);
    const list = await answer<unknown>(
      as(admin()).call('records.list', { typeId: DEAL, sort: [{ field: id, dir: 'asc' }] }),
    );
    expect(list.status, JSON.stringify(list.data)).toBe(200);

    // The version in between has no such field: a rollback to it is as free as removing the field.
    const back = await answer<unknown>(
      as(admin()).call('builder.rollback', { toVersion: old + 1 }),
    );
    expect(back.status, JSON.stringify(back.data)).toBe(200);
  });
});
