// `workflowHooks.*` (docs/design/part-08.md 2.39, 4.5; step T08ES20): an administrator lists, adds,
// rotates and removes the incoming endpoints of a webhook workflow. The secret is in the answer of
// `create` and `rotate` only, never in `list`, the row (a sealed box) or the audit; the URL's host
// is the host the route `POST /api/hooks/:hookId` resolves the tenant from, so a call signed with
// the secret to that URL answers 202; after `rotate` the old secret is refused, after `remove`
// every call is 404. Without the grant `config.edit.workflows` every procedure is `FORBIDDEN`,
// without the feature `workflows.incoming` `NOT_FOUND`; only a published webhook workflow takes an
// endpoint.
import type { ConfigObject } from '@erp/config';
import { newId } from '@erp/db/id';
import { withConn } from '@erp/db/testing';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { tenantDomain } from '../../src/domain.ts';
import { runtimeReader } from '../../src/middleware/tenant-state.ts';
import { testApp } from '../../src/testing.ts';
import { SIGNATURE_HEADER, signWebhookBody } from '../../src/workflows/hook-signature.ts';
import { setHookRuntime } from '../../src/workflows/testing.ts';
import { overrideFeatures } from '../permissions/support.ts';
import { answer, crmWorkspace, ROLE_IDS, type Workspace } from './support.ts';

interface Item {
  id: string;
  url: string;
  createdAt: string;
  rotatedAt: string | null;
  disabled: boolean;
}
interface Made {
  id: string;
  url: string;
  secret: string;
}

const W = { hook: newId(), button: newId(), other: newId() };
function workflow(key: keyof typeof W, trigger: Record<string, unknown>): ConfigObject {
  const start = newId();
  return {
    id: W[key],
    kind: 'workflow',
    key: `x_wf_hooks_${key}`,
    rev: 1,
    body: {
      name: { en: `Hooks ${key}` },
      enabled: true,
      start,
      trigger,
      runAs: { kind: 'role', roleId: ROLE_IDS.sales },
      steps: [{ id: start, type: 'condition', when: { formula: '1 = 1' } }],
    },
  } as ConfigObject;
}

const app = testApp();
let ws: Workspace;
/** A tenant with the same workflows but without the feature `workflows.incoming`. */
let plain: Workspace;

beforeAll(async () => {
  const objects = [
    workflow('hook', { kind: 'webhook', inputs: [{ name: 'note', type: 'text' }] }),
    workflow('button', { kind: 'button' }),
  ];
  ws = await crmWorkspace('standard', objects);
  // `plain` also publishes a webhook workflow of its own: another tenant's, as `ws` sees it.
  plain = await crmWorkspace('standard', [
    ...objects,
    workflow('other', { kind: 'webhook', inputs: [] }),
  ]);
  await overrideFeatures(ws.tenantId, { 'workflows.core': true, 'workflows.incoming': true });
  await overrideFeatures(plain.tenantId, { 'workflows.core': true, 'workflows.incoming': false });
  setHookRuntime(runtimeReader());
}, 120_000);

afterAll(() => {
  setHookRuntime(null);
});

const call = <T = unknown>(procedure: string, input?: unknown, w: Workspace = ws) =>
  answer<T>(app.as(w.members.admin.session, w.host).call(procedure, input));
const codeOf = (data: unknown) => (data as { code?: string } | undefined)?.code;
const listed = async (workflowId = W.hook): Promise<Item[]> => {
  const res = await call<{ items: Item[] }>('workflowHooks.list', { workflowId });
  expect(res.status, JSON.stringify(res.data)).toBe(200);
  return res.data.items;
};
const create = async (): Promise<Made> => {
  const res = await call<Made>('workflowHooks.create', { id: newId(), workflowId: W.hook });
  expect(res.status, JSON.stringify(res.data)).toBe(200);
  return res.data;
};

/** POSTs `body` to `url`, signed with `secret` now. */
function post(url: string, secret: string, body = '{"note":"hello"}'): Promise<Response> {
  return app.fetch(
    new Request(url, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        [SIGNATURE_HEADER]: signWebhookBody(secret, body, new Date()),
      },
      body,
    }),
  );
}

/** The audit entries of the endpoints, read as the table owner. */
const hookAudit = () =>
  withConn('migrator', 'tenant', async (c) => {
    await c.query('begin');
    await c.query(`select set_config('app.tenant_id', $1, true)`, [ws.tenantId]);
    const rows = await c.query(
      `select action, detail from tenant.audit_log
        where tenant_id = $1::uuid and action like 'workflow.hook.%'`,
      [ws.tenantId],
    );
    await c.query('commit');
    return rows;
  });

describe('workflowHooks', () => {
  it('create answers the URL on the workspace host and the secret, which signs a call (202)', async () => {
    const made = await create();
    expect(Object.keys(made).sort()).toEqual(['id', 'secret', 'url']);
    expect(made.secret).toMatch(/^whsec_[A-Za-z0-9_-]{43}$/);
    const url = new URL(made.url);
    const subdomain = ws.host.split('.')[0];
    expect(made.url).toBe(`https://${subdomain}.${tenantDomain()}/api/hooks/${made.id}`);
    // The host the route resolves the tenant from.
    expect(url.hostname).toBe(ws.host);
    const res = await post(made.url, made.secret);
    expect(res.status, await res.clone().text()).toBe(202);
    expect(await res.json()).toMatchObject({ runId: expect.any(String) });
  });

  it('list shows the endpoints without the secret; the row holds a box, never the secret', async () => {
    const made = await create();
    const items = await listed();
    const item = items.find((i) => i.id === made.id);
    expect(item).toEqual({
      id: made.id,
      url: made.url,
      createdAt: expect.any(String),
      rotatedAt: null,
      disabled: false,
    });
    expect(JSON.stringify(items)).not.toContain('whsec_');
    expect(JSON.stringify(items)).not.toContain(made.secret);
    expect(await listed(W.button)).toEqual([]);

    const rows = await ws.db.read((tx) =>
      tx.query<{ secret_box: unknown }>(
        'select secret_box from tenant.workflow_hooks where tenant_id = $1::uuid and id = $2::uuid',
        [tx.tenantId, made.id],
      ),
    );
    expect(rows).toHaveLength(1);
    expect(rows[0]?.secret_box).toMatchObject({ v: 1 });
    expect(JSON.stringify(rows)).not.toContain(made.secret);
    const audit = await hookAudit();
    expect(audit.map((a) => a.action)).toContain('workflow.hook.create');
    expect(JSON.stringify(audit)).not.toContain('whsec_');
  });

  it('rotate answers only a new secret; the old one is refused by the route, the new one accepted', async () => {
    const made = await create();
    const res = await call<{ secret: string }>('workflowHooks.rotate', { id: made.id });
    expect(res.status, JSON.stringify(res.data)).toBe(200);
    expect(Object.keys(res.data)).toEqual(['secret']);
    const fresh = res.data.secret;
    expect(fresh).toMatch(/^whsec_/);
    expect(fresh).not.toBe(made.secret);
    expect((await post(made.url, made.secret)).status).toBe(404);
    expect((await post(made.url, fresh, '{"note":"after"}')).status).toBe(202);
    const item = (await listed()).find((i) => i.id === made.id);
    expect(item?.rotatedAt).toEqual(expect.any(String));
    expect(JSON.stringify(await listed())).not.toContain(fresh);
    const rows = await ws.db.read((tx) =>
      tx.query<{ secret_box: unknown }>(
        'select secret_box from tenant.workflow_hooks where tenant_id = $1::uuid and id = $2::uuid',
        [tx.tenantId, made.id],
      ),
    );
    expect(JSON.stringify(rows)).not.toContain(fresh);
    expect(JSON.stringify(await hookAudit())).not.toContain('whsec_');
  });

  it('remove answers ok; the route then answers 404 and the endpoint is listed as disabled', async () => {
    const made = await create();
    expect((await post(made.url, made.secret)).status).toBe(202);
    const res = await call('workflowHooks.remove', { id: made.id });
    expect(res.status, JSON.stringify(res.data)).toBe(200);
    expect(res.data).toEqual({ ok: true });
    expect((await post(made.url, made.secret, '{"note":"gone"}')).status).toBe(404);
    expect((await listed()).find((i) => i.id === made.id)?.disabled).toBe(true);
    // A removed endpoint is not found for either change.
    expect((await call('workflowHooks.rotate', { id: made.id })).status).toBe(404);
    expect((await call('workflowHooks.remove', { id: made.id })).status).toBe(404);
  });

  it('create takes only a published webhook workflow, and an id once', async () => {
    for (const workflowId of [W.button, newId()]) {
      const res = await call('workflowHooks.create', { id: newId(), workflowId });
      expect(res.status, workflowId).toBe(404);
      expect(codeOf(res.data)).toBe('NOT_FOUND');
    }
    const made = await create();
    const again = await call('workflowHooks.create', { id: made.id, workflowId: W.hook });
    expect(again.status).toBe(422);
    expect(again.data).toMatchObject({
      code: 'VALIDATION',
      data: { issues: [{ path: 'id', code: 'id_taken' }] },
    });
    for (const path of ['workflowHooks.rotate', 'workflowHooks.remove']) {
      expect((await call(path, { id: newId() })).status, path).toBe(404);
    }
  });

  it("create refuses another tenant's published webhook workflow (NOT_FOUND) and writes nothing", async () => {
    const res = await call('workflowHooks.create', { id: newId(), workflowId: W.other });
    expect(res.status, JSON.stringify(res.data)).toBe(404);
    expect(codeOf(res.data)).toBe('NOT_FOUND');
    expect(await listed(W.other)).toEqual([]);
    for (const w of [ws, plain]) {
      const rows = await w.db.read((tx) =>
        tx.query(
          'select id from tenant.workflow_hooks where tenant_id = $1::uuid and workflow_id = $2::uuid',
          [tx.tenantId, W.other],
        ),
      );
      expect(rows).toEqual([]);
    }
  });

  it('answers FORBIDDEN without the grant config.edit.workflows, and changes nothing', async () => {
    const made = await create();
    const viewer = app.as(ws.members.viewer.session, ws.host);
    const calls: [string, unknown][] = [
      ['workflowHooks.list', { workflowId: W.hook }],
      ['workflowHooks.create', { id: newId(), workflowId: W.hook }],
      ['workflowHooks.rotate', { id: made.id }],
      ['workflowHooks.remove', { id: made.id }],
    ];
    for (const [path, input] of calls) {
      const res = await viewer.call(path, input);
      expect(res.status, path).toBe(403);
      expect(codeOf(res.data), path).toBe('FORBIDDEN');
    }
    expect((await listed()).find((i) => i.id === made.id)).toMatchObject({
      rotatedAt: null,
      disabled: false,
    });
    expect((await post(made.url, made.secret)).status).toBe(202);
  });

  it('answers NOT_FOUND without the feature workflows.incoming', async () => {
    const calls: [string, unknown][] = [
      ['workflowHooks.list', { workflowId: W.hook }],
      ['workflowHooks.create', { id: newId(), workflowId: W.hook }],
      ['workflowHooks.rotate', { id: newId() }],
      ['workflowHooks.remove', { id: newId() }],
    ];
    for (const [path, input] of calls) {
      const res = await call(path, input, plain);
      expect(res.status, path).toBe(404);
      expect(codeOf(res.data), path).toBe('NOT_FOUND');
    }
    const rows = await plain.db.read((tx) =>
      tx.query('select id from tenant.workflow_hooks where tenant_id = $1::uuid', [tx.tenantId]),
    );
    expect(rows).toEqual([]);
  });
});
