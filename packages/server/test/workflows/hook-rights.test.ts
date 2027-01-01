// Who may be given the secret of an incoming address (docs/design/part-08.md 2.25, 2.39): whoever
// holds it starts the workflow as its role, with their own input. So `workflowHooks.create` and
// `rotate` ask of the caller what publishing that workflow would ask: all of the role's rights, in
// the published configuration. What is refused changes nothing and keeps the address working.
import type { ConfigObject, EffectiveConfig } from '@erp/config';
import { applyDraftOps, getDraft, publish } from '@erp/config/server';
import type { SqlRunner } from '@erp/db';
import { newId } from '@erp/db/id';
import { withConn } from '@erp/db/testing';
import { setUserRoles } from '@erp/permissions/server';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { runtimeReader } from '../../src/middleware/tenant-state.ts';
import { testApp } from '../../src/testing.ts';
import { actingIssues, NOBODY } from '../../src/workflows/caller-holder.ts';
import { SIGNATURE_HEADER, signWebhookBody } from '../../src/workflows/hook-signature.ts';
import { publishedConfig } from '../../src/workflows/principal.ts';
import { setHookRuntime } from '../../src/workflows/testing.ts';
import { overrideFeatures } from '../permissions/support.ts';
import { answer, COMPANY, crmWorkspace, objectOf, type Workspace } from '../procedures/support.ts';

const NAME = objectOf('field', 'name', COMPANY).id;
const ADDRESS = objectOf('field', 'address', COMPANY).id;
const [EDITOR, COVERS, BOT, SEES, GONE] = [newId(), newId(), newId(), newId(), newId()];
const W = { bot: newId(), sees: newId(), off: newId() };
const all = { allow: true };
const role = (id: string, key: string, grants: object, rules: object = {}) =>
  ({ id, kind: 'role', key, rev: 1, body: { name: { en: key }, grants, rules } }) as ConfigObject;
const edits = { 'config.edit.workflows': true };
/** A workflow an incoming call starts, which writes a company as the role `roleId`. */
const flow = (id: string, key: string, roleId: string, enabled = true) => {
  const step = newId();
  return {
    id,
    kind: 'workflow',
    key,
    rev: 1,
    body: {
      name: { en: key },
      enabled,
      start: step,
      trigger: { kind: 'webhook', inputs: [{ name: 'title', type: 'text' }] },
      runAs: { kind: 'role', roleId },
      steps: [
        {
          id: step,
          type: 'createRecord',
          typeId: COMPANY,
          values: { [NAME]: { formula: 'input.title' } },
        },
      ],
    },
  } as ConfigObject;
};

const app = testApp();
let ws: Workspace;
const seedActor = { userId: null, staffId: null, requestId: 'hook-rights-seed' };

beforeAll(async () => {
  ws = await crmWorkspace('standard', [
    role(EDITOR, 'x_hr_editor', edits),
    role(COVERS, 'x_hr_covers', edits, {
      [COMPANY]: { read: all, create: all, fields: { [ADDRESS]: 'hidden' } },
    }),
    role(
      BOT,
      'x_hr_bot',
      {},
      {
        [COMPANY]: { read: all, create: all, fields: { [ADDRESS]: 'hidden' } },
      },
    ),
    role(SEES, 'x_hr_sees', {}, { [COMPANY]: { read: all, create: all } }),
    role(GONE, 'x_hr_gone', {}),
    flow(W.bot, 'x_hr_flow_bot', BOT),
    flow(W.sees, 'x_hr_flow_sees', SEES),
    flow(W.off, 'x_hr_flow_off', SEES, false),
  ]);
  await overrideFeatures(ws.tenantId, { 'workflows.core': true, 'workflows.incoming': true });
  setHookRuntime(runtimeReader());
}, 120_000);

beforeEach(async () => {
  await setUserRoles(ws.db, seedActor, ws.members.sales.userId, [EDITOR]);
  await setUserRoles(ws.db, seedActor, ws.members.viewer.userId, [COVERS]);
});

afterAll(() => setHookRuntime(null));

type Who = 'admin' | 'sales' | 'viewer';
interface Made {
  id: string;
  url: string;
  secret: string;
}
const call = <T = unknown>(who: Who, procedure: string, input?: unknown) =>
  answer<T>(app.as(ws.members[who].session, ws.host).call(`workflowHooks.${procedure}`, input));
const create = (who: Who, workflowId: string) =>
  call<Made>(who, 'create', { id: newId(), workflowId });
const made = async (workflowId: string): Promise<Made> => {
  const res = await create('admin', workflowId);
  expect(res.status, JSON.stringify(res.data)).toBe(200);
  return res.data;
};
const codeOf = (data: unknown) => (data as { code?: string }).code;

let sent = 0;
function post({ url }: Made, secret: string): Promise<Response> {
  const body = JSON.stringify({ title: `Call ${++sent}` });
  const headers = {
    'content-type': 'application/json',
    [SIGNATURE_HEADER]: signWebhookBody(secret, body, new Date()),
  };
  return app.fetch(new Request(url, { method: 'POST', headers, body }));
}

function asOwner<T>(fn: (tx: SqlRunner) => Promise<T>): Promise<T> {
  return withConn('migrator', 'tenant', async (c) => {
    await c.query('begin');
    await c.query(`select set_config('app.tenant_id', $1, true)`, [ws.tenantId]);
    const out = await fn({ query: (sql, params) => c.query(sql, params) });
    await c.query('commit');
    return out;
  });
}
const hooks = () =>
  asOwner((tx) =>
    tx.query('select id, rotated_at from tenant.workflow_hooks where tenant_id = $1 order by id', [
      ws.tenantId,
    ]),
  );
const listed = async (who: Who, workflowId: string) => {
  const res = await call<{ items: unknown[]; mayIssue: boolean }>(who, 'list', { workflowId });
  expect(res.status, JSON.stringify(res.data)).toBe(200);
  return res.data;
};

describe('the secret of an incoming address', () => {
  it('is given to nobody who may not do what the workflow does', async () => {
    const before = await made(W.bot);
    const rows = await hooks();
    for (const [name, input] of [
      ['create', { id: newId(), workflowId: W.bot }],
      ['rotate', { id: before.id }],
    ] as const) {
      const res = await call('sales', name, input);
      expect([res.status, codeOf(res.data)], name).toEqual([403, 'FORBIDDEN']);
      expect(JSON.stringify(res.data)).not.toContain('whsec_');
    }
    expect(await hooks()).toEqual(rows);
    // The address the administrator made goes on working, and the editor sees and removes it.
    expect((await post(before, before.secret)).status).toBe(202);
    expect(await listed('sales', W.bot)).toMatchObject({ mayIssue: false });
    expect((await call('sales', 'remove', { id: before.id })).status).toBe(200);
  });

  it('is given to who holds all of the role, and not for a role that sees one field more', async () => {
    const own = await create('viewer', W.bot);
    expect(own.status, JSON.stringify(own.data)).toBe(200);
    expect((await call('viewer', 'rotate', { id: own.data.id })).status).toBe(200);
    expect(await listed('viewer', W.bot)).toMatchObject({ mayIssue: true });
    // A workflow that is switched off is judged as well: it may be switched on again.
    for (const workflowId of [W.sees, W.off]) {
      expect(codeOf((await create('viewer', workflowId)).data)).toBe('FORBIDDEN');
      const { id } = await made(workflowId);
      expect(codeOf((await call('viewer', 'rotate', { id })).data)).toBe('FORBIDDEN');
      expect(await listed('viewer', workflowId)).toMatchObject({ mayIssue: false });
      expect(await listed('admin', workflowId)).toMatchObject({ mayIssue: true });
    }
  });

  it('is judged again in the transaction: a right taken while the call waits counts', async () => {
    const hook = await made(W.bot);
    // All roles taken; or one left: with all of the workflow's role and not the grant, or the reverse.
    for (const [name, input, left] of [
      ['rotate', { id: hook.id }, null],
      ['rotate', { id: hook.id }, BOT],
      ['rotate', { id: hook.id }, EDITOR],
      ['create', { id: newId(), workflowId: W.bot }, BOT],
    ] as const) {
      await setUserRoles(ws.db, seedActor, ws.members.viewer.userId, [COVERS]);
      const before = await hooks();
      await withConn('migrator', 'tenant', async (c) => {
        await c.query('begin');
        await c.query(`select set_config('app.tenant_id', $1, true)`, [ws.tenantId]);
        // As a publish holds it: the call has been judged once and waits here.
        await c.query('select 1 from tenant.config_state where tenant_id = $1 for update', [
          ws.tenantId,
        ]);
        const waiting = call('viewer', name, input);
        const [own] = (await c.query('select pg_current_xact_id()::text as xid')) as {
          xid: string;
        }[];
        // Until somebody waits for this transaction.
        await vi.waitFor(
          async () => {
            const rows = await c.query(
              `select 1 from pg_locks where not granted and locktype = 'transactionid'
                and transactionid::text = $1`,
              [own?.xid],
            );
            expect(rows).toHaveLength(1);
          },
          { timeout: 10_000, interval: 20 },
        );
        await c.query('delete from tenant.user_roles where tenant_id = $1 and user_id = $2', [
          ws.tenantId,
          ws.members.viewer.userId,
        ]);
        if (left !== null) {
          await c.query(
            'insert into tenant.user_roles (tenant_id, user_id, role_id) values ($1, $2, $3)',
            [ws.tenantId, ws.members.viewer.userId, left],
          );
        }
        await c.query('commit');
        expect(codeOf((await waiting).data), name).toBe('FORBIDDEN');
      });
      expect(await hooks()).toEqual(before);
    }
  }, 60_000);

  it('is given for no role that is not live for members', async () => {
    const published = (await publishedConfig(ws.tenantId))?.effective;
    if (!published) throw new Error('nothing is published');
    expect(actingIssues(published, newId())(NOBODY)).toBeNull();
    const portal = published.objects.map((o) =>
      o.id === GONE ? { ...o, body: { ...o.body, audience: 'portal' } } : o,
    );
    expect(actingIssues(published, GONE)(NOBODY)).toEqual([]);
    expect(actingIssues({ objects: portal } as EffectiveConfig, GONE)(NOBODY)).toBeNull();
  });

  it('is judged by the rights held now', async () => {
    const { id } = await made(W.bot);
    expect((await call('viewer', 'rotate', { id })).status).toBe(200);
    await setUserRoles(ws.db, seedActor, ws.members.viewer.userId, [EDITOR]);
    expect(codeOf((await call('viewer', 'rotate', { id })).data)).toBe('FORBIDDEN');
  });

  it('is not renewed once its workflow is no longer published', async () => {
    const publishOps = async (ops: unknown[]) => {
      const draft = await getDraft(ws.db);
      const view = await applyDraftOps(ws.db, seedActor, {
        expectedRev: draft?.rev ?? 0,
        ops: ops as never,
      });
      await publish(ws.db, seedActor, { baseVersion: view.baseVersion, expectedRev: view.rev });
    };
    const id = newId();
    const { rev: _rev, ...added } = flow(id, 'x_hr_flow_short', GONE) as ConfigObject & {
      rev: number;
    };
    await publishOps([{ op: 'add', object: added }]);
    const hook = await made(id);
    await publishOps([{ op: 'remove', id }]);
    for (const who of ['sales', 'admin'] as const) {
      const res = await call(who, 'rotate', { id: hook.id });
      expect([res.status, codeOf(res.data)], who).toEqual([404, 'NOT_FOUND']);
    }
    expect((await call('admin', 'remove', { id: hook.id })).status).toBe(200);
  });
});
