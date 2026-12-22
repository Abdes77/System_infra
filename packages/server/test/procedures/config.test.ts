// `me.get` and `config.resolved` (step S040): what each role of a seeded CRM tenant is told about
// itself, the grant check of a procedure's `meta`, the preview of an open draft, and a tenant that
// has no configuration yet.
import { applyDraftOps, discardDraft, getDraft } from '@erp/config/server';
import { newId } from '@erp/db/id';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { seedTenant, signInAs, testApp } from '../../src/testing.ts';
import { unique } from '../request-path/support.ts';
import {
  AMOUNT,
  answer,
  crmWorkspace,
  DEAL,
  type Member,
  ROLE_IDS,
  type RoleName,
  type Workspace,
} from './support.ts';

interface Me {
  roles: { id: string; key: string }[];
  grants: { customize: boolean; manageMembers: boolean };
  configVersion: number;
  permissionsVersion: number;
}
interface ResolvedBody {
  version: number;
  config: {
    heldRoleIds: string[];
    grants: Record<string, boolean>;
    recordTypes: { id: string; fields: { id: string }[] }[];
  };
}

let ws: Workspace;
const app = testApp();
const as = (m: Member) => app.as(m.session, ws.host);
const actor = { userId: null, staffId: null, requestId: 'config-test' };

beforeAll(async () => {
  ws = await crmWorkspace();
});

/** `config.resolved` with the preview header, which the test client cannot send. */
async function resolved(m: Member, preview: boolean) {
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
  const body = (await res.json()) as {
    json: {
      version: number;
      config: {
        recordTypes: { id: string; fields: { key: string; unpublished?: boolean }[] }[];
        pages: { key: string }[];
      };
    };
  };
  return { status: res.status, ...body.json };
}

describe('me.get and config.resolved', () => {
  const expected: Record<RoleName, { key: string; customize: boolean }> = {
    admin: { key: 'admin', customize: true },
    sales: { key: 'sales', customize: false },
    viewer: { key: 'viewer', customize: false },
    limited: { key: 'x_limited', customize: false },
  };
  for (const role of Object.keys(expected) as RoleName[]) {
    it(`gives the ${role} their roles, grants and versions`, async () => {
      const m = ws.members[role];
      const me = (await answer<Me>(as(m).call('me.get'))).data;
      expect(me.roles.map((r) => r.key)).toEqual([expected[role].key]);
      expect(me.grants.customize).toBe(expected[role].customize);
      expect(me.grants.manageMembers).toBe(expected[role].customize);
      expect(me.configVersion).toBe(1);
      expect(Number.isInteger(me.permissionsVersion) && me.permissionsVersion > 0).toBe(true);

      const res = await answer<ResolvedBody>(as(m).call('config.resolved'));
      expect(res.status).toBe(200);
      expect(res.data.version).toBe(1);
      expect(res.data.config.heldRoleIds).toEqual(me.roles.map((r) => r.id));
      expect(res.data.config.grants).toEqual(me.grants);
      const fields = res.data.config.recordTypes
        .find((t) => t.id === DEAL)
        ?.fields.map((f) => f.id);
      expect(fields?.includes(AMOUNT)).toBe(role === 'admin' || role === 'sales');
    });
  }

  it('gives different roles different permissionsVersion values', async () => {
    const versions = await Promise.all(
      (['admin', 'sales', 'viewer'] as const).map(
        async (r) =>
          (await answer<{ permissionsVersion: number }>(as(ws.members[r]).call('me.get'))).data
            .permissionsVersion,
      ),
    );
    expect(new Set(versions).size).toBe(3);
  });

  it('refuses a procedure whose grant the user does not hold, and lets the holder through', async () => {
    for (const role of ['sales', 'viewer', 'limited'] as const) {
      expect((await as(ws.members[role]).call('builder.versions')).status, role).toBe(403);
    }
    expect((await as(ws.members.admin).call('builder.versions')).status).not.toBe(403);
  });
});

describe('the preview of an open draft', () => {
  const NICK = newId();
  const keysOf = (r: Awaited<ReturnType<typeof resolved>>) =>
    r.config.recordTypes.find((t) => t.id === DEAL)?.fields.map((f) => f.key) ?? [];
  const pagesOf = (r: Awaited<ReturnType<typeof resolved>>) => r.config.pages.map((p) => p.key);

  beforeAll(async () => {
    const draft = await getDraft(ws.db);
    await applyDraftOps(ws.db, actor, {
      expectedRev: draft?.rev ?? 0,
      ops: [
        {
          op: 'add',
          object: {
            id: NICK,
            kind: 'field',
            key: 'x_nickname',
            body: { typeId: DEAL, type: 'text', name: { en: 'Nickname' }, order: 100 },
          },
        },
        {
          op: 'add',
          object: {
            id: newId(),
            kind: 'page',
            key: 'x_nickname_page',
            body: {
              title: { en: 'Nicknames' },
              params: [],
              vars: [],
              root: { id: newId(), type: 'text', v: 1, settings: { text: { en: 'Hi' } } },
            },
          },
        },
      ],
    });
  });
  afterAll(async () => {
    const draft = await getDraft(ws.db);
    if (draft?.open) await discardDraft(ws.db, actor, { expectedRev: draft.rev });
  });

  it('draws the pages of the draft for a user with the customize grant, only when asked, and its new field marked', async () => {
    const published = await resolved(ws.members.admin, false);
    expect(pagesOf(published)).not.toContain('x_nickname_page');
    expect(keysOf(published)).not.toContain('x_nickname');
    const preview = await resolved(ws.members.admin, true);
    expect(pagesOf(preview)).toContain('x_nickname_page');
    expect(keysOf(preview)).toEqual([...keysOf(published), 'x_nickname']);
    // Drawn, not published: every other field is as without the header (§8.3).
    const marked = preview.config.recordTypes.flatMap((t) => t.fields).filter((f) => f.unpublished);
    expect(marked).toEqual([expect.objectContaining({ id: NICK, readonly: true })]);
  });

  it('is ignored for a user without the customize grant', async () => {
    for (const role of ['sales', 'viewer', 'limited'] as const) {
      const res = await resolved(ws.members[role], true);
      expect(res.status, role).toBe(200);
      expect(keysOf(res), role).not.toContain('x_nickname');
      expect(pagesOf(res), role).not.toContain('x_nickname_page');
    }
  });
});

describe('a page with a runWorkflow action', () => {
  const PAGE = newId();
  const WORKFLOW = newId();
  const BUTTON = newId();
  const STEP = newId();
  afterAll(async () => {
    const draft = await getDraft(ws.db);
    if (draft?.open) await discardDraft(ws.db, actor, { expectedRev: draft.rev });
  });

  it('is answered whole by config.resolved (the output schema accepts the action)', async () => {
    const draft = await getDraft(ws.db);
    const action = { do: 'runWorkflow', workflowId: WORKFLOW, recordId: { field: 'id' } };
    await applyDraftOps(ws.db, actor, {
      expectedRev: draft?.rev ?? 0,
      ops: [
        {
          op: 'add',
          object: {
            id: WORKFLOW,
            kind: 'workflow',
            key: 'x_alert',
            body: {
              name: { en: 'Alert' },
              enabled: true,
              trigger: { kind: 'record', typeId: DEAL, on: ['created'] },
              runAs: { kind: 'trigger' },
              start: STEP,
              steps: [
                {
                  id: STEP,
                  type: 'notify',
                  to: { roles: [ROLE_IDS.viewer] },
                  title: { en: '{record}' },
                },
              ],
            },
          },
        },
        {
          op: 'add',
          object: {
            id: PAGE,
            kind: 'page',
            key: 'x_run',
            body: {
              title: { en: 'Run' },
              params: [],
              vars: [],
              root: {
                id: newId(),
                type: 'stack',
                v: 1,
                settings: {},
                children: [
                  { id: BUTTON, type: 'button', v: 1, settings: {}, on: { press: action } },
                ],
              },
            },
          },
        },
      ],
    });
    const res = await app.fetch(
      new Request(`https://${ws.host}/api/rpc/config/resolved`, {
        method: 'POST',
        headers: {
          origin: `https://${ws.host}`,
          cookie: ws.members.admin.session.cookie,
          'content-type': 'application/json',
          'x-config-preview': '1',
        },
        body: JSON.stringify({ json: {} }),
      }),
    );
    expect(res.status).toBe(200);
    const body = (await res.json()) as {
      json: {
        config: { pages: { id: string; root: { children: { id: string; on: unknown }[] } }[] };
      };
    };
    const page = body.json.config.pages.find((p) => p.id === PAGE);
    expect(page?.root.children.find((c) => c.id === BUTTON)?.on).toEqual({ press: action });
  });
});

describe('a tenant without a configuration', () => {
  it('answers with no record type, no grant and no role', async () => {
    const email = `${unique('bare')}@example.test`;
    const tenant = await seedTenant({
      subdomain: unique('bare'),
      plan: 'standard',
      users: [email],
    });
    const session = await signInAs(email, tenant.host);
    const client = app.as(session, tenant.host);
    const me = await answer<Me>(client.call('me.get'));
    expect(me.status).toBe(200);
    expect(me.data).toMatchObject({ roles: [], configVersion: 0 });
    expect(me.data.grants).toEqual({
      customize: false,
      manageMembers: false,
      'config.edit.pages': false,
      'config.edit.data': false,
      'config.edit.workflows': false,
      'config.edit.roles': false,
      'config.publish': false,
    });
    const res = await answer<{ version: number; config: { recordTypes: unknown[] } }>(
      client.call('config.resolved'),
    );
    expect(res.data.config.recordTypes).toEqual([]);
    expect((await client.call('records.list', { typeId: DEAL })).status).toBe(404);
  });
});
