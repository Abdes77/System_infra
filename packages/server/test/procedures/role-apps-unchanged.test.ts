// Q4.21 (track T04, step T04S24): a workspace that uses none of what part 4 adds notices nothing.
// A tenant on the CRM template whose plan has none of `builder.role_apps`, `builder.role_preview`
// and `builder.theme`, with no home page, no block roles, no theme and no patch: `config.resolved`
// is what `resolveConfig` makes of its stack, with no `homePageId` and no block limited to roles;
// `branding.get` and the install manifest give its stored name and logo and the static values; a
// holder of `customize` reaches every builder procedure the plan has; and the one difference to
// before the track is that a preview refuses a record write until the header is `live`.
import { type ConfigDoc, isPatchEntry, resolveConfig } from '@erp/config';
import { getPublished, loadConfigInput } from '@erp/config/server';
import { platformApi } from '@erp/db';
import { newId } from '@erp/db/id';
import { withConn } from '@erp/db/testing';
import { createRoleCache } from '@erp/permissions/server';
import { beforeAll, describe, expect, it } from 'vitest';
import { testApp } from '../../src/testing.ts';
import {
  crmWorkspace,
  DEAL,
  LIMITED_ROLE,
  type Member,
  NAME,
  objectOf,
  ROLE_IDS,
  type RoleName,
  STAGE,
  type Workspace,
} from './support.ts';

/** The three feature keys of part 4; the tenant's plan has none of them. */
const NEW_FEATURES = ['builder.role_apps', 'builder.role_preview', 'builder.theme'] as const;
const ROLE_OF: Record<RoleName, string> = { ...ROLE_IDS, limited: LIMITED_ROLE };
const STATIC_MANIFEST = {
  id: '/',
  start_url: '/',
  scope: '/',
  display: 'standalone',
  background_color: '#ffffff',
  description: 'Your workspace',
  theme_color: '#0f172a',
  icons: [
    { src: '/icon-192.png', sizes: '192x192', type: 'image/png' },
    { src: '/icon-512.png', sizes: '512x512', type: 'image/png' },
    { src: '/icon-maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
  ],
};

let ws: Workspace;
let app: ReturnType<typeof testApp>;
let features: readonly string[];
const logoFileId = newId();
let storedName = '';

async function call(
  m: Member | null,
  procedure: string,
  input?: unknown,
  headers: Record<string, string> = {},
): Promise<{ status: number; data: unknown }> {
  const res = await app.fetch(
    new Request(`https://${ws.host}/api/rpc/${procedure.split('.').join('/')}`, {
      method: 'POST',
      headers: {
        origin: `https://${ws.host}`,
        'content-type': 'application/json',
        ...(m ? { cookie: m.session.cookie } : {}),
        ...headers,
      },
      body: JSON.stringify({ json: input }),
    }),
  );
  const text = await res.text();
  return { status: res.status, data: text ? (JSON.parse(text) as { json?: unknown }).json : {} };
}
const ok = async (m: Member, procedure: string, input?: unknown) => {
  const res = await call(m, procedure, input);
  expect(res.status, `${procedure} ${JSON.stringify(res.data)}`).toBe(200);
  return res.data as Record<string, unknown>;
};
const admin = (): Member => ws.members.admin;

/** Every node of a page tree: the root, its `children` and its `slots`, at any depth. */
function nodesOf(node: unknown): Record<string, unknown>[] {
  if (node === null || typeof node !== 'object') return [];
  const n = node as { children?: unknown[]; slots?: Record<string, unknown[]> };
  const below = [...(n.children ?? []), ...Object.values(n.slots ?? {}).flat()];
  return [node as Record<string, unknown>, ...below.flatMap(nodesOf)];
}

beforeAll(async () => {
  ws = await crmWorkspace();
  // The stored branding the workspace had before the track: a logo, no theme.
  storedName = await withConn('migrator', 'platform', async (c) => {
    await c.query('update platform.tenants set branding = $2::jsonb where id = $1', [
      ws.tenantId,
      JSON.stringify({ logoFileId }),
    ]);
    const rows = await c.query('select name from platform.tenants where id = $1', [ws.tenantId]);
    return (rows[0] as { name: string }).name;
  });
  // An app made after the branding was stored (the host stage keeps a tenant for a while).
  app = testApp({ roles: createRoleCache({ ttlMs: 0 }) });
  const runtime = await platformApi().tenant_runtime(ws.tenantId);
  features = runtime?.features ?? [];
}, 120_000);

describe('a workspace without the features of part 4', () => {
  it('has none of the three feature keys and stores no theme, home page, block role or patch', async () => {
    expect(features).toContain('builder');
    for (const key of NEW_FEATURES) expect(features, key).not.toContain(key);
    const published = await getPublished(ws.db);
    expect(published).not.toBeNull();
    const entries = ((published?.doc as ConfigDoc | undefined)?.objects ?? []) as unknown[];
    expect(entries.length).toBeGreaterThan(0);
    expect(entries.some((e) => isPatchEntry(e as never))).toBe(false);
    const loaded = await loadConfigInput(ws.tenantId);
    const objects = [...loaded.layers.flatMap((l) => l.doc.objects), ...loaded.doc.objects] as {
      kind: string;
      body?: { homePageId?: unknown; root?: unknown };
    }[];
    expect(objects.some((o) => o.kind === 'theme')).toBe(false);
    expect(objects.some((o) => o.kind === 'role' && o.body?.homePageId !== undefined)).toBe(false);
    const pageNodes = objects
      .filter((o) => o.kind === 'page')
      .flatMap((o) => nodesOf(o.body?.root));
    expect(pageNodes.length).toBeGreaterThan(0);
    expect(pageNodes.some((n) => 'roles' in n)).toBe(false);
  });

  for (const role of ['admin', 'sales', 'viewer', 'limited'] as const) {
    it(`gives the ${role} what resolveConfig makes of the stack, without homePageId or block roles`, async () => {
      const m = ws.members[role];
      const got = await ok(m, 'config.resolved');
      const config = got.config as {
        homePageId?: unknown;
        pages: { key: string; root: unknown }[];
      };
      expect('homePageId' in config).toBe(false);
      // The limited role is the tenant's own: every page of the template but Today is for its
      // three roles.
      if (role === 'limited') expect(config.pages.map((p) => p.key)).toEqual(['today']);
      else expect(config.pages.length, role).toBeGreaterThan(1);
      expect(
        config.pages.flatMap((p) => nodesOf(p.root)).some((n) => 'roles' in n),
        role,
      ).toBe(false);
      const loaded = await loadConfigInput(ws.tenantId);
      const expected = resolveConfig(
        { layers: loaded.layers, doc: loaded.doc, features },
        [ROLE_OF[role]],
        { id: m.userId },
      );
      expect(config).toEqual(JSON.parse(JSON.stringify(expected)));
      expect(got.version).toBe(loaded.version);
    });
  }

  it('ignores a preview as roles: the feature is off', async () => {
    const preview = { 'x-config-preview': '1' };
    const own = await call(admin(), 'config.resolved', undefined, preview);
    const asViewer = await call(admin(), 'config.resolved', undefined, {
      ...preview,
      'x-config-preview-roles': ROLE_IDS.viewer,
    });
    expect(own.status).toBe(200);
    expect(asViewer).toEqual(own);
    const held = (asViewer.data as { config: { heldRoleIds: string[] } }).config.heldRoleIds;
    expect(held).toEqual([ROLE_IDS.admin]);
  });
});

describe('branding and the install manifest', () => {
  it('branding.get gives the stored name and logo, before and after sign-in', async () => {
    const expected = {
      name: storedName,
      logoUrl: `/api/files/${logoFileId}`,
      shortName: storedName,
    };
    expect(await call(null, 'branding.get')).toEqual({ status: 200, data: expected });
    expect(await call(admin(), 'branding.get')).toEqual({ status: 200, data: expected });
  });

  it('the manifest gives the static values with the stored name', async () => {
    for (const cookie of [undefined, admin().session.cookie]) {
      const res = await app.fetch(
        new Request(`https://${ws.host}/api/manifest.webmanifest`, {
          headers: cookie ? { cookie } : {},
        }),
      );
      expect(res.status).toBe(200);
      expect(await res.json()).toEqual({
        ...STATIC_MANIFEST,
        name: storedName,
        short_name: storedName,
      });
    }
  });
});

describe('the builder for a holder of customize', () => {
  const FIELD = newId();
  const addField = (id: string, key: string) => ({
    op: 'add',
    object: {
      id,
      kind: 'field',
      key,
      body: { typeId: DEAL, type: 'text', name: { en: key }, order: 950 },
    },
  });

  it('reaches every builder procedure of the plan', async () => {
    const draft = (await ok(admin(), 'builder.draftGet')).draft as { rev: number };
    const versions = (await ok(admin(), 'builder.versions')).versions as { version: number }[];
    const first = Math.max(...versions.map((v) => v.version));

    let view = await ok(admin(), 'builder.draftApply', {
      expectedRev: draft.rev,
      ops: [addField(newId(), 'x_discarded')],
    });
    await ok(admin(), 'builder.draftDiscard', { expectedRev: view.rev });

    const again = (await ok(admin(), 'builder.draftGet')).draft as { rev: number };
    view = await ok(admin(), 'builder.draftApply', {
      expectedRev: again.rev,
      ops: [addField(FIELD, 'x_published')],
    });
    await ok(admin(), 'builder.publish', { baseVersion: view.baseVersion, expectedRev: view.rev });
    await ok(admin(), 'builder.rollback', { toVersion: first });
    const deal = (
      (await ok(admin(), 'config.resolved')).config as {
        recordTypes: { id: string; fields: { id: string }[] }[];
      }
    ).recordTypes.find((t) => t.id === DEAL);
    expect(deal?.fields.map((f) => f.id)).not.toContain(FIELD);
  });

  it('refuses only what the three features gate: a theme, its upload, block roles, a home page', async () => {
    const draft = (await ok(admin(), 'builder.draftGet')).draft as { rev: number };
    const page = objectOf('page', 'dashboard') as { id: string; body: { root: unknown } };
    const role = objectOf('role', 'sales') as { id: string; body: Record<string, unknown> };
    const gated = [
      {
        op: 'add',
        object: { id: newId(), kind: 'theme', key: 'x_theme', body: { appName: 'Other' } },
      },
      {
        op: 'update',
        id: page.id,
        body: {
          ...page.body,
          root: { ...(page.body.root as object), roles: [ROLE_IDS.sales] },
        },
      },
      { op: 'update', id: role.id, body: { ...role.body, homePageId: page.id } },
    ];
    for (const op of gated) {
      const res = await call(admin(), 'builder.draftApply', { expectedRev: draft.rev, ops: [op] });
      expect(res.status, JSON.stringify(res.data)).toBe(422);
      expect(JSON.stringify(res.data)).toContain('feature_off');
    }
    expect(((await ok(admin(), 'builder.draftGet')).draft as { open: boolean }).open).toBe(false);
    const upload = await call(admin(), 'builder.themeUpload', {
      purpose: 'logo',
      contentType: 'image/png',
      data: 'AAAA',
    });
    expect(upload.status).toBe(404);
  });
});

describe('the one difference: a preview is read-only until the header is live', () => {
  const values = (name: string) => ({ [NAME]: name, [STAGE]: 'lead' });

  it('refuses a record write in a read-only preview and allows it outside one or when live', async () => {
    const readOnly = await call(
      admin(),
      'records.create',
      { typeId: DEAL, values: values('read-only preview') },
      { 'x-config-preview': '1' },
    );
    expect(readOnly.status, JSON.stringify(readOnly.data)).toBe(403);
    const plain = await call(admin(), 'records.create', { typeId: DEAL, values: values('plain') });
    expect(plain.status, JSON.stringify(plain.data)).toBe(200);
    const live = await call(
      admin(),
      'records.create',
      { typeId: DEAL, values: values('live preview') },
      { 'x-config-preview': 'live' },
    );
    expect(live.status, JSON.stringify(live.data)).toBe(200);
    // Reading is the same in a read-only preview as outside one.
    const list = { typeId: DEAL, limit: 50 };
    const outside = await call(admin(), 'records.list', list);
    const inPreview = await call(admin(), 'records.list', list, { 'x-config-preview': '1' });
    expect(outside.status).toBe(200);
    expect(inPreview).toEqual(outside);
  });
});
