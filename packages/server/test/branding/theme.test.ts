// The theme on the server (design part 4, 2.11, 2.12 and 4.5): `brandingOf` answers from the
// published theme over the tenant's stored branding, never from a draft; the install manifest and
// `branding.get` carry it on the tenant's host and today's values elsewhere; `builder.themeUpload`
// stores logos and app icons judged by their bytes, behind its grant and both features; and
// `builder.draftApply` refuses an operation on a theme without `builder.theme`.
import { getTenantDb } from '@erp/db';
import { newId } from '@erp/db/id';
import { closeConnections, restoreProcessEnv } from '@erp/db/testing';
import { createRoleCache } from '@erp/permissions/server';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { readFile, storeFile } from '../../src/adapters/index.ts';
import { brandingOf } from '../../src/branding.ts';
import type { TenantInfo } from '../../src/middleware/context.ts';
import { THEME_FILE_MAX_BASE64 } from '../../src/procedures/builder.ts';
import { testApp } from '../../src/testing.ts';
import { APP_HOST } from '../isolation/world.ts';
import { type GrantWorkspace, grantWorkspace, overrideFeatures } from '../permissions/support.ts';
import type { Member } from '../procedures/support.ts';
import { applePng, b64, jpeg, notAnImage, png, webp } from './images.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
const envBefore = vi.hoisted(() => {
  vi.resetModules();
  return { ...process.env };
});
afterAll(async () => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  restoreProcessEnv(envBefore);
  await closeConnections();
  vi.resetModules();
});

const actor = { userId: null, staffId: null, requestId: 'theme-test' };
const STATIC_ICONS = [
  { src: '/icon-192.png', sizes: '192x192', type: 'image/png' },
  { src: '/icon-512.png', sizes: '512x512', type: 'image/png' },
  { src: '/icon-maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
];
const STATIC_PART = {
  id: '/',
  start_url: '/',
  scope: '/',
  display: 'standalone',
  background_color: '#ffffff',
  description: 'Your workspace',
};

let g: GrantWorkspace;
/** An app made after the features were last set (tenant state is cached per app). */
let app: ReturnType<typeof testApp>;
let storedName: string;
const admin = (): Member => g.ws.members.admin;

const newApp = () => testApp({ roles: createRoleCache({ ttlMs: 0 }) });
async function setFeatures(features: Record<string, boolean>): Promise<void> {
  await overrideFeatures(g.ws.tenantId, features);
  app = newApp();
}
async function call(m: Member | null, procedure: string, input?: unknown, host = g.ws.host) {
  const res = await app.fetch(
    new Request(`https://${host}/api/rpc/${procedure.split('.').join('/')}`, {
      method: 'POST',
      headers: {
        origin: `https://${host}`,
        'content-type': 'application/json',
        ...(m ? { cookie: m.session.cookie } : {}),
      },
      body: JSON.stringify({ json: input }),
    }),
  );
  const text = await res.text();
  return { status: res.status, data: text ? (JSON.parse(text) as { json?: unknown }).json : {} };
}
const get = (host: string, path: string, cookie?: string) =>
  app.fetch(new Request(`https://${host}${path}`, { headers: cookie ? { cookie } : {} }));
async function manifest(host = g.ws.host, cookie?: string) {
  const res = await get(host, '/api/manifest.webmanifest', cookie);
  expect(res.status).toBe(200);
  return { res, body: (await res.json()) as Record<string, unknown> };
}
/** The tenant of the workspace as the host stage gives it, with stored branding of our choice. */
const tenantInfo = (branding: TenantInfo['branding'] = {}): TenantInfo => ({
  id: g.ws.tenantId,
  name: storedName,
  subdomain: g.ws.host.split('.')[0] as string,
  host: g.ws.host,
  databaseId: 'unused',
  region: 'unused',
  branding,
});

async function upload(m: Member, purpose: string, bytes: Uint8Array, contentType: string) {
  return call(m, 'builder.themeUpload', { purpose, contentType, data: b64(bytes) });
}
async function uploaded(purpose: string, bytes: Uint8Array, contentType = 'image/png') {
  const res = await upload(admin(), purpose, bytes, contentType);
  expect(res.status, JSON.stringify(res.data)).toBe(200);
  return (res.data as { fileId: string }).fileId;
}
async function apply(ops: unknown[]) {
  const before = await g.draft();
  const res = await call(admin(), 'builder.draftApply', { expectedRev: before.rev, ops });
  return { ...res, before };
}
async function publishDraft(): Promise<void> {
  const d = await g.draft();
  const res = await call(admin(), 'builder.publish', {
    baseVersion: d.baseVersion,
    expectedRev: d.rev,
  });
  expect(res.status, JSON.stringify(res.data)).toBe(200);
}
function expectInvalid(res: { status: number; data: unknown }, code: string, label: string) {
  expect(res.status, `${label} ${JSON.stringify(res.data)}`).toBe(422);
  const issues = (res.data as { data?: { issues?: { code: string }[] } }).data?.issues ?? [];
  expect(
    issues.map((i) => i.code),
    label,
  ).toContain(code);
}

const THEME_ID = newId();
const icons: { s192: string; s512: string; maskable512: string } = {
  s192: '',
  s512: '',
  maskable512: '',
};
let logoId = '';
const theme = () => ({
  appName: 'Theme Works',
  shortName: 'Works',
  colors: { primary: '#123abc', accent: '#fedcba' },
  logoFileId: logoId,
  icons,
});

beforeAll(async () => {
  g = await grantWorkspace({ features: { 'builder.theme': true } });
  app = newApp();
  const own = await call(null, 'branding.get');
  expect(own.status).toBe(200);
  storedName = (own.data as { name: string }).name;
}, 120_000);
afterAll(async () => {
  await g.discard();
});

describe('builder.themeUpload', () => {
  it('stores each purpose with its kind and serves it before sign-in', async () => {
    const cases: [string, Uint8Array, string, string][] = [
      ['logo', png(40, 20), 'image/png', 'logo'],
      ['logo', jpeg(), 'image/jpeg', 'logo'],
      ['logo', webp(), 'image/webp', 'logo'],
      ['icon192', png(192, 192), 'image/png', 'app_icon'],
      ['icon512', png(512, 512), 'image/png', 'app_icon'],
      ['iconMaskable512', png(512, 512), 'image/png', 'app_icon'],
    ];
    for (const [purpose, bytes, type, kind] of cases) {
      const id = await uploaded(purpose, bytes, type);
      const file = await readFile(getTenantDb(g.ws.tenantId), id);
      expect(file?.kind, purpose).toBe(kind);
      expect(file?.contentType, purpose).toBe(type);
      expect(Buffer.from(file?.bytes ?? [])).toEqual(Buffer.from(bytes));
      const res = await get(g.ws.host, `/api/files/${id}`);
      expect(res.status, purpose).toBe(200);
      expect(res.headers.get('content-type')).toBe(type);
      if (purpose === 'logo' && type === 'image/png') logoId = id;
      if (purpose === 'icon192') icons.s192 = id;
      if (purpose === 'icon512') icons.s512 = id;
      if (purpose === 'iconMaskable512') icons.maskable512 = id;
    }
  });

  it('refuses a file over 512 kB, before and after decoding', async () => {
    // One byte over: its base64 text is still as long as that of 512 kB, the decoded bytes not.
    const head = png(1, 1);
    const big = Buffer.concat([head, Buffer.alloc(512 * 1024 + 1 - head.byteLength)]);
    expect(b64(big).length).toBeLessThanOrEqual(THEME_FILE_MAX_BASE64);
    expectInvalid(await upload(admin(), 'logo', big, 'image/png'), 'file_size', 'logo');
    expectInvalid(await upload(admin(), 'icon512', big, 'image/png'), 'file_size', 'icon');
    // A base64 text longer than any file of 512 kB is refused before it is decoded.
    const long = await call(admin(), 'builder.themeUpload', {
      purpose: 'logo',
      contentType: 'image/png',
      data: 'A'.repeat(THEME_FILE_MAX_BASE64 + 4),
    });
    expectInvalid(long, 'file_size', 'long text');
    // Exactly 512 kB passes.
    const exact = Buffer.concat([head, Buffer.alloc(512 * 1024 - head.byteLength)]);
    expect((await upload(admin(), 'logo', exact, 'image/png')).status).toBe(200);
  });

  it('refuses what is not an image, whatever contentType says', async () => {
    for (const purpose of ['logo', 'icon192', 'icon512', 'iconMaskable512']) {
      for (const type of ['image/png', 'image/jpeg', 'image/svg+xml']) {
        const res = await upload(admin(), purpose, notAnImage(), type);
        expect(res.status, `${purpose} as ${type}`).toBe(422);
      }
    }
    // A PNG stated as a JPEG, and a JPEG stated as a PNG: the bytes decide.
    expectInvalid(await upload(admin(), 'logo', png(10, 10), 'image/jpeg'), 'file_content', 'png');
    expectInvalid(await upload(admin(), 'logo', jpeg(), 'image/png'), 'file_content', 'jpeg');
    // Text that is not base64.
    const bad = await call(admin(), 'builder.themeUpload', {
      purpose: 'logo',
      contentType: 'image/png',
      data: '%%%%',
    });
    expectInvalid(bad, 'invalid_base64', 'not base64');
    expectInvalid(await upload(admin(), 'logo', new Uint8Array(), 'image/png'), 'file_empty', '0');
  });

  it('refuses a JPEG or WebP as an icon and a PNG of the wrong size', async () => {
    for (const purpose of ['icon192', 'icon512', 'iconMaskable512']) {
      expectInvalid(await upload(admin(), purpose, jpeg(), 'image/jpeg'), 'file_content', purpose);
      expectInvalid(await upload(admin(), purpose, jpeg(), 'image/png'), 'file_content', purpose);
      expectInvalid(await upload(admin(), purpose, webp(), 'image/webp'), 'file_content', purpose);
    }
    expectInvalid(await upload(admin(), 'icon192', png(200, 200), 'image/png'), 'icon_size', '200');
    expectInvalid(await upload(admin(), 'icon192', png(192, 191), 'image/png'), 'icon_size', '191');
    expectInvalid(await upload(admin(), 'icon192', png(512, 512), 'image/png'), 'icon_size', '512');
    expectInvalid(await upload(admin(), 'icon512', png(192, 192), 'image/png'), 'icon_size', 's');
    expectInvalid(
      await upload(admin(), 'iconMaskable512', png(511, 512), 'image/png'),
      'icon_size',
      'maskable',
    );
    // A PNG icon stated as another type.
    expectInvalid(await upload(admin(), 'icon192', png(192, 192), 'image/webp'), 'file_type', 'w');
  });

  it("refuses Apple's CgBI variant of a PNG as an icon, whatever size its header says", async () => {
    // It starts with the PNG signature and its header chunk says the right size, but the header
    // is not the first chunk: no browser draws it.
    for (const [purpose, side] of [
      ['icon192', 192],
      ['icon512', 512],
      ['iconMaskable512', 512],
    ] as const) {
      const res = await upload(admin(), purpose, applePng(side, side), 'image/png');
      expectInvalid(res, 'file_content', purpose);
      // Control: the same picture as a plain PNG is taken.
      expect((await upload(admin(), purpose, png(side, side), 'image/png')).status).toBe(200);
    }
  });

  it('needs config.edit.pages', async () => {
    const icon = png(192, 192);
    for (const [set, status] of [
      ['none', 403],
      ['config.edit.data', 403],
      ['config.edit.roles', 403],
      ['config.publish', 403],
      ['config.edit.pages', 200],
      ['customize', 200],
    ] as const) {
      await g.hold(set);
      const res = await upload(g.ws.mover, 'icon192', icon, 'image/png');
      expect(res.status, `${set} ${JSON.stringify(res.data)}`).toBe(status);
    }
    // Signed out: no session.
    const res = await call(null, 'builder.themeUpload', {
      purpose: 'icon192',
      contentType: 'image/png',
      data: b64(icon),
    });
    expect(res.status).toBe(401);
  });

  it('is not found without builder.theme or without builder', async () => {
    const icon = png(192, 192);
    const filesBefore = await countFiles();
    try {
      await setFeatures({ 'builder.theme': false });
      expect((await upload(admin(), 'icon192', icon, 'image/png')).status).toBe(404);
      await setFeatures({ 'builder.theme': true, builder: false });
      expect((await upload(admin(), 'icon192', icon, 'image/png')).status).toBe(404);
      expect(await countFiles()).toBe(filesBefore);
    } finally {
      await setFeatures({ 'builder.theme': true, builder: true });
    }
    expect((await upload(admin(), 'icon192', icon, 'image/png')).status).toBe(200);
  });
});

async function countFiles(): Promise<number> {
  const rows = await getTenantDb(g.ws.tenantId).read((tx) =>
    tx.query<{ n: number }>('select count(*)::int as n from tenant.files'),
  );
  return Number(rows[0]?.n ?? 0);
}

describe('builder.draftApply and the feature builder.theme', () => {
  const page = () => {
    const id = newId();
    return {
      op: 'add',
      object: {
        id,
        kind: 'page',
        key: `x_p_${id.slice(-8)}`,
        body: {
          title: { en: 'P' },
          params: [],
          vars: [],
          root: { id: newId(), type: 'text', v: 1, settings: { text: { en: 'Hi' } } },
        },
      },
    };
  };
  const addTheme = (id: string) => ({
    op: 'add',
    object: { id, kind: 'theme', key: `x_theme_${id.slice(-8)}`, body: { appName: 'Off' } },
  });
  async function expectFeatureOff(ops: unknown[], index: number, label: string) {
    const res = await apply(ops);
    expect(res.status, `${label} ${JSON.stringify(res.data)}`).toBe(422);
    expect(res.data, label).toMatchObject({
      data: { issues: [{ path: `ops.${index}`, code: 'feature_off', message: 'builder.theme' }] },
    });
    const after = await g.draft();
    expect(after.rev, `${label}: nothing applied`).toBe(res.before.rev);
    expect(after.doc, `${label}: nothing applied`).toEqual(res.before.doc);
  }

  it('refuses an operation on a theme without the feature, and lets the rest through', async () => {
    await g.discard();
    const own = newId();
    try {
      await setFeatures({ 'builder.theme': false });
      await expectFeatureOff([addTheme(newId())], 0, 'add');
      await expectFeatureOff([page(), addTheme(newId())], 1, 'page then theme');
      // Control: a page alone passes.
      const pageOnly = await apply([page()]);
      expect(pageOnly.status, JSON.stringify(pageOnly.data)).toBe(200);
      // With the feature the theme is added; without it, it cannot be changed, removed or
      // restored, and its id cannot be taken by another kind.
      await setFeatures({ 'builder.theme': true });
      expect((await apply([addTheme(own)])).status).toBe(200);
      await setFeatures({ 'builder.theme': false });
      await expectFeatureOff([{ op: 'update', id: own, body: { appName: 'Changed' } }], 0, 'upd');
      await expectFeatureOff([{ op: 'remove', id: own }], 0, 'remove');
      await expectFeatureOff([page(), { op: 'remove', id: own }], 1, 'remove second');
    } finally {
      await setFeatures({ 'builder.theme': true });
    }
    // With the feature: removed, then restore of an own entry is refused by the store, not here.
    expect((await apply([{ op: 'remove', id: own }])).status).toBe(200);
    await g.discard();
  });
});

describe('brandingOf, branding.get and the manifest', () => {
  it('without a published theme: the stored name and branding, and the static manifest', async () => {
    const stored = { logoFileId: newId(), colors: { primary: '#000001', background: '#000002' } };
    expect(await brandingOf(tenantInfo(stored))).toEqual({
      name: storedName,
      shortName: storedName,
      logoFileId: stored.logoFileId,
      colors: stored.colors,
    });
    expect(await brandingOf(tenantInfo())).toEqual({
      name: storedName,
      shortName: storedName,
      colors: {},
    });
    const got = await call(null, 'branding.get');
    expect(got).toEqual({
      status: 200,
      data: { name: storedName, logoUrl: null, shortName: storedName },
    });
    const { body } = await manifest();
    expect(body).toEqual({
      ...STATIC_PART,
      name: storedName,
      short_name: storedName,
      theme_color: '#0f172a',
      icons: STATIC_ICONS,
    });
  });

  it('a theme only in the draft is never used', async () => {
    await g.discard();
    const before = await manifest();
    const res = await apply([
      { op: 'add', object: { id: THEME_ID, kind: 'theme', key: 'x_theme', body: theme() } },
    ]);
    expect(res.status, JSON.stringify(res.data)).toBe(200);
    expect(await brandingOf(tenantInfo())).toEqual({
      name: storedName,
      shortName: storedName,
      colors: {},
    });
    expect((await manifest()).body).toEqual(before.body);
    const got = await call(null, 'branding.get');
    expect(got.data).toEqual({ name: storedName, logoUrl: null, shortName: storedName });
    // Not even a signed-in builder's preview header changes the public answers.
    const res2 = await app.fetch(
      new Request(`https://${g.ws.host}/api/manifest.webmanifest`, {
        headers: { cookie: admin().session.cookie, 'x-config-preview': 'live' },
      }),
    );
    expect(await res2.json()).toEqual(before.body);
  });

  it('a published theme: its members over the stored branding', async () => {
    await publishDraft();
    const stored = { logoFileId: newId(), colors: { primary: '#000001', background: '#000002' } };
    expect(await brandingOf(tenantInfo(stored))).toEqual({
      name: 'Theme Works',
      shortName: 'Works',
      logoFileId: logoId,
      colors: { primary: '#123abc', accent: '#fedcba', background: '#000002' },
      icons,
    });
    const got = await call(null, 'branding.get');
    expect(got).toEqual({
      status: 200,
      data: {
        name: 'Theme Works',
        logoUrl: `/api/files/${logoId}`,
        shortName: 'Works',
        iconUrl: `/api/files/${icons.s192}`,
      },
    });
    const { res, body } = await manifest();
    expect(body).toEqual({
      ...STATIC_PART,
      name: 'Theme Works',
      short_name: 'Works',
      theme_color: '#123abc',
      icons: [
        { src: `/api/files/${icons.s192}`, sizes: '192x192', type: 'image/png' },
        { src: `/api/files/${icons.s512}`, sizes: '512x512', type: 'image/png' },
        {
          src: `/api/files/${icons.maskable512}`,
          sizes: '512x512',
          type: 'image/png',
          purpose: 'maskable',
        },
      ],
    });
    expect(res.headers.get('content-type')).toBe('application/manifest+json');
    expect(res.headers.get('cache-control')).toBe('public, max-age=300');
    expect(res.headers.get('vary')).toBe('host');
    expect(res.headers.get('x-content-type-options')).toBe('nosniff');
    expect(res.headers.getSetCookie()).toEqual([]);
    // Every icon it names is served on the host before sign-in.
    for (const icon of body.icons as { src: string }[]) {
      expect((await get(g.ws.host, icon.src)).status, icon.src).toBe(200);
    }
  });

  it('the manifest is the same for a signed-in and a signed-out request', async () => {
    const out = await manifest();
    const signedIn = await manifest(g.ws.host, admin().session.cookie);
    expect(signedIn.body).toEqual(out.body);
    expect(signedIn.res.headers.getSetCookie()).toEqual([]);
    expect(signedIn.res.headers.get('cache-control')).toBe('public, max-age=300');
    // A cookie that is no session at all changes nothing either.
    const junk = await manifest(g.ws.host, 'better-auth.session_token=nonsense');
    expect(junk.body).toEqual(out.body);
  });

  it('a theme without icons keeps the static icons; a rollback brings the old answer back', async () => {
    const res = await apply([{ op: 'update', id: THEME_ID, body: { appName: 'Plain' } }]);
    expect(res.status, JSON.stringify(res.data)).toBe(200);
    await publishDraft();
    const { body } = await manifest();
    expect(body).toMatchObject({
      name: 'Plain',
      short_name: 'Plain',
      theme_color: '#0f172a',
      icons: STATIC_ICONS,
    });
    const versions = (await call(admin(), 'builder.versions')).data as {
      versions: { version: number }[];
    };
    const previous = (versions.versions[1] as { version: number }).version;
    expect((await call(admin(), 'builder.rollback', { toVersion: previous })).status).toBe(200);
    expect((await manifest()).body).toMatchObject({ name: 'Theme Works', theme_color: '#123abc' });
  });

  it('the app host answers the static manifest', async () => {
    const { res, body } = await manifest(APP_HOST);
    expect(body).toEqual({
      ...STATIC_PART,
      name: 'Workspace',
      short_name: 'Workspace',
      theme_color: '#0f172a',
      icons: STATIC_ICONS,
    });
    expect(res.headers.get('vary')).toBe('host');
    expect(res.headers.getSetCookie()).toEqual([]);
  });

  it('serves logo and app_icon files only, of the host tenant', async () => {
    const db = getTenantDb(g.ws.tenantId);
    const other = await storeFile(db, actor, {
      kind: 'attachment',
      contentType: 'image/png',
      bytes: png(192, 192),
    });
    expect((await get(g.ws.host, `/api/files/${other}`)).status).toBe(404);
    expect((await get(g.ws.host, `/api/files/${icons.s192}`)).status).toBe(200);
    expect((await get(APP_HOST, `/api/files/${icons.s192}`)).status).toBe(404);
  });

  it('without builder.theme a published theme is still shown, and cannot be edited', async () => {
    // The feature gates editing only (design part 4, 4.5): what is published is always drawn.
    const shown = (await manifest()).body;
    expect(shown).toMatchObject({ name: 'Theme Works', theme_color: '#123abc' });
    try {
      await setFeatures({ 'builder.theme': false });
      expect((await manifest()).body).toEqual(shown);
      expect((await call(null, 'branding.get')).data).toMatchObject({
        name: 'Theme Works',
        logoUrl: `/api/files/${logoId}`,
        iconUrl: `/api/files/${icons.s192}`,
      });
      expect((await get(g.ws.host, `/api/files/${icons.s192}`)).status).toBe(200);
      // The published theme has no entry in a draft of its own yet: its kind is still read from
      // what is stored, and every operation on it is refused.
      for (const op of [
        { op: 'update', id: THEME_ID, body: { appName: 'Taken' } },
        { op: 'remove', id: THEME_ID },
      ]) {
        const res = await apply([op]);
        expect(res.status, `${op.op} ${JSON.stringify(res.data)}`).toBe(422);
        expect(res.data, op.op).toMatchObject({
          data: { issues: [{ path: 'ops.0', code: 'feature_off' }] },
        });
        expect((await g.draft()).doc, `${op.op}: nothing applied`).toEqual(res.before.doc);
      }
      expect((await manifest()).body).toEqual(shown);
    } finally {
      await setFeatures({ 'builder.theme': true });
    }
  });
});
