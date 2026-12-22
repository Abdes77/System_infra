// K1, cases 5 and 6 of design part 4 (section 5): the public surface of the theme. Both tenants
// of the isolation world publish a theme with their own name, colours, logo and icons. On A's
// hostname the install manifest, `branding.get` and `/api/branding/colors` carry A's theme and
// nothing of B's, signed in or not; B's icon through `/api/files/:id` on A's hostname is not found,
// and a file of another kind is not found on its own host either. `builder.themeUpload` as A
// stores only A's rows, and refuses what is no image or an icon of the wrong size.
// The design pack (TDSNS08): B has the feature `design.packs` and its own pack and mode (dark) in a
// row, A has neither; A's host answers A's pack (the platform default) and no mode, never B's,
// and the app host's
// `/api/design/default` answers the platform default (set inside `withPlatformDesignPack`).
import './faults.ts';
import { getTenantDb } from '@erp/db';
import { newId } from '@erp/db/id';
import { withConn } from '@erp/db/testing';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { brandingColors, designDefault } from '../../../../apps/client/server/index.ts';
import { storeFile } from '../../src/adapters/index.ts';
import { DESIGN_PACKS_FEATURE } from '../../src/design.ts';
import { routes } from '../../src/routes/index.ts';
import { testApp, withPlatformDesignPack } from '../../src/testing.ts';
import { b64, jpeg, notAnImage, png } from '../branding/images.ts';
import { APP_HOST } from '../request-path/support.ts';
import { callAs } from './api.ts';
import { changed, createWorld, fingerprint, leaksOf, type Tenant, type World } from './world.ts';

vi.mock('../../src/middleware/session.ts', async (importOriginal) =>
  (await import('./faults.ts')).sessionModule(await importOriginal()),
);
vi.mock('../../src/routes/handoff.ts', async (importOriginal) =>
  (await import('./faults.ts')).handoffModule(await importOriginal()),
);

/**
 * The client API with the client server's colours and default-design routes, as
 * `apps/client/server` mounts them.
 */
const app = testApp({ routes: [...routes, brandingColors, designDefault] });
/** B's own design pack; A has none and shows the platform default. */
const B_PACK = 'compact-dark-topbar';
/** B's fixed mode (Settings, Design): A's host must never answer it. */
const B_MODE = 'light';
let w: World;
let before: Record<string, string>;
const savedEnv = process.env.APP_ENV;

interface Published {
  appName: string;
  shortName: string;
  primary: string;
  accent: string;
  logo: string;
  icons: { s192: string; s512: string; maskable512: string };
}
const themes: Record<'a' | 'b', Published> = {} as Record<'a' | 'b', Published>;

const as = (t: Tenant) => ({ host: t.ids.host, cookie: t.owner.cookie });
async function uploadAs(t: Tenant, purpose: string, bytes: Uint8Array, type = 'image/png') {
  return callAs(app, as(t), 'builder.themeUpload', {
    purpose,
    contentType: type,
    data: b64(bytes),
  });
}
async function fileOf(t: Tenant, purpose: string, bytes: Uint8Array): Promise<string> {
  const res = await uploadAs(t, purpose, bytes);
  if (res.status !== 200) throw new Error(`upload answered ${res.status}`);
  return (res.data as { fileId: string }).fileId;
}

/** Discards the tenant's open draft, adds its theme and publishes it, all as its owner. */
async function publishTheme(t: Tenant, which: 'a' | 'b', primary: string, accent: string) {
  const theme: Published = {
    appName: `Theme ${t.sentinel}`,
    shortName: which === 'a' ? 'Ayy' : 'Bee',
    primary,
    accent,
    logo: await fileOf(t, 'logo', png(30 + (which === 'a' ? 1 : 2), 10)),
    icons: {
      s192: await fileOf(t, 'icon192', png(192, 192)),
      s512: await fileOf(t, 'icon512', png(512, 512)),
      maskable512: await fileOf(t, 'iconMaskable512', png(512, 512)),
    },
  };
  const call = (path: string, input?: unknown) => callAs(app, as(t), path, input);
  const draft = async () =>
    (
      (await call('builder.draftGet')).data as {
        draft: { open: boolean; rev: number; baseVersion: number };
      }
    ).draft;
  let d = await draft();
  if (d.open) {
    const res = await call('builder.draftDiscard', { expectedRev: d.rev });
    if (res.status !== 200) throw new Error(`discard answered ${res.status}`);
    d = await draft();
  }
  const id = newId();
  const applied = await call('builder.draftApply', {
    expectedRev: d.rev,
    ops: [
      {
        op: 'add',
        object: {
          id,
          kind: 'theme',
          key: 'x_theme',
          body: {
            appName: theme.appName,
            shortName: theme.shortName,
            colors: { primary, accent },
            logoFileId: theme.logo,
            icons: theme.icons,
          },
        },
      },
    ],
  });
  if (applied.status !== 200) throw new Error(`draftApply answered ${applied.status}`);
  d = await draft();
  const published = await call('builder.publish', {
    baseVersion: d.baseVersion,
    expectedRev: d.rev,
  });
  if (published.status !== 200) throw new Error(`publish answered ${published.status}`);
  return theme;
}

/** Every value of B's theme that is B's alone. */
const bValues = (): string[] => {
  const b = themes.b;
  return [b.appName, b.primary, b.accent, b.logo, b.icons.s192, b.icons.s512, b.icons.maskable512];
};
/** What of B an answer on A's host holds: B's sentinel, B's ids, B's theme values. */
function leaks(answer: unknown): string[] {
  const text = typeof answer === 'string' ? answer : JSON.stringify(answer ?? null);
  return [...leaksOf(text, w.b), ...bValues().filter((v) => text.includes(v))];
}
const get = (host: string, path: string, cookie?: string) =>
  app.fetch(
    new Request(`https://${host}${path}`, {
      headers: { origin: `https://${host}`, ...(cookie ? { cookie } : {}) },
      redirect: 'manual',
    }),
  );
/** Grants B the feature `design.packs` and stores B's own pack and mode, in B's tenant context. */
async function chooseB(): Promise<void> {
  const tenantId = w.b.ids.tenantId;
  await withConn('migrator', 'platform', async (c) => {
    await c.query('insert into platform.features (key) values ($1) on conflict do nothing', [
      DESIGN_PACKS_FEATURE,
    ]);
    await c.query(
      `insert into platform.tenant_overrides (tenant_id, features)
       values ($1, $2::jsonb)
       on conflict (tenant_id) do update
         set features = platform.tenant_overrides.features || $2::jsonb`,
      [tenantId, JSON.stringify({ [DESIGN_PACKS_FEATURE]: true })],
    );
  });
  await withConn('migrator', 'tenant', async (c) => {
    await c.query('begin');
    await c.query(`select set_config('app.tenant_id', $1, true)`, [tenantId]);
    await c.query(
      `insert into tenant.design_settings (tenant_id, pack, mode, updated_by)
       values ($1, $2, $3, null)
       on conflict (tenant_id) do update
         set pack = excluded.pack, mode = excluded.mode, updated_at = now()`,
      [tenantId, B_PACK, B_MODE],
    );
    await c.query('commit');
  });
}
const expectBUnchanged = async () => {
  expect(changed(before, await fingerprint(w.b)), 'what of tenant B changed').toEqual([]);
};

beforeAll(async () => {
  w = await createWorld(app);
  themes.a = await publishTheme(w.a, 'a', '#a1a1a1', '#a2a2a2');
  themes.b = await publishTheme(w.b, 'b', '#b1b1b1', '#b2b2b2');
  await chooseB();
  before = await fingerprint(w.b);
}, 240_000);
afterAll(() => {
  process.env.APP_ENV = savedEnv;
});

describe("K1 case 5: the public theme on A's host", () => {
  const cookies = () => [undefined, w.a.owner.cookie, w.dual.onA.cookie, w.b.owner.cookie];

  it("theme-public: the manifest on A's host carries A's theme and nothing of B", async () => {
    const answers: string[] = [];
    for (const cookie of cookies()) {
      const res = await get(w.a.ids.host, '/api/manifest.webmanifest', cookie);
      expect(res.status).toBe(200);
      expect(res.headers.getSetCookie()).toEqual([]);
      expect(res.headers.get('vary')).toBe('host');
      const text = await res.text();
      expect(leaks(text)).toEqual([]);
      answers.push(text);
      const body = JSON.parse(text) as { name: string; theme_color: string; icons: unknown[] };
      expect(body.name).toBe(themes.a.appName);
      expect(body.theme_color).toBe(themes.a.primary);
      expect(text).toContain(themes.a.icons.s192);
    }
    // The same answer whoever asks.
    expect(new Set(answers).size).toBe(1);
    // Control: B's host answers B's theme.
    const onB = (await (await get(w.b.ids.host, '/api/manifest.webmanifest')).json()) as {
      name: string;
    };
    expect(onB.name).toBe(themes.b.appName);
    await expectBUnchanged();
  });

  it("theme-public: branding.get on A's host carries A's theme and nothing of B", async () => {
    for (const cookie of cookies()) {
      const res = await callAs(app, { host: w.a.ids.host, cookie }, 'branding.get');
      expect(res.status).toBe(200);
      expect(res.data).toEqual({
        name: themes.a.appName,
        logoUrl: `/api/files/${themes.a.logo}`,
        shortName: themes.a.shortName,
        iconUrl: `/api/files/${themes.a.icons.s192}`,
      });
      expect(leaks(res.data)).toEqual([]);
    }
    const onB = await callAs(app, { host: w.b.ids.host }, 'branding.get');
    expect((onB.data as { name: string }).name).toBe(themes.b.appName);
    await expectBUnchanged();
  });

  it("theme-public: /api/branding/colors on A's host carries A's colours and nothing of B", async () => {
    for (const cookie of cookies()) {
      const res = await get(w.a.ids.host, '/api/branding/colors', cookie);
      expect(res.status).toBe(200);
      const body = (await res.json()) as { colors: Record<string, string> };
      expect(body.colors).toMatchObject({ primary: themes.a.primary, accent: themes.a.accent });
      expect(leaks(body)).toEqual([]);
    }
    const onB = (await (await get(w.b.ids.host, '/api/branding/colors')).json()) as {
      colors: Record<string, string>;
    };
    expect(onB.colors.primary).toBe(themes.b.primary);
    await expectBUnchanged();
  });

  it("theme-public: /api/branding/colors on A's host carries A's design pack, never B's", async () => {
    await withPlatformDesignPack(null, async () => {
      for (const cookie of cookies()) {
        const res = await get(w.a.ids.host, '/api/branding/colors', cookie);
        expect(res.status).toBe(200);
        expect(res.headers.get('cache-control')).toBe('no-cache');
        const body = (await res.json()) as {
          colors: Record<string, string>;
          design: string;
          mode: string | null;
        };
        expect(Object.keys(body).sort()).toEqual(['colors', 'design', 'mode']);
        expect(body.design).toBe('default');
        expect(body.design).not.toBe(B_PACK);
        expect(body.mode).toBeNull();
        expect(leaks(body)).toEqual([]);
      }
      // Control: B's host answers B's own pack.
      const onB = (await (await get(w.b.ids.host, '/api/branding/colors')).json()) as {
        design: string;
        mode: string | null;
      };
      expect(onB.design).toBe(B_PACK);
      expect(onB.mode).toBe(B_MODE);
    });
    await expectBUnchanged();
  });

  it("theme-public: the app host's /api/design/default answers the platform default", async () => {
    for (const pack of [null, B_PACK] as const) {
      await withPlatformDesignPack(pack, async () => {
        const want = pack ?? 'default';
        for (const cookie of [undefined, w.a.owner.cookie, w.b.owner.cookie]) {
          const res = await get(APP_HOST, '/api/design/default', cookie);
          expect(res.status).toBe(200);
          expect(res.headers.get('cache-control')).toBe('no-cache');
          expect(await res.json()).toEqual({ design: want });
        }
        // The route answers on a workspace host too, with the platform's pack, not the tenant's.
        expect(await (await get(w.b.ids.host, '/api/design/default')).json()).toEqual({
          design: want,
        });
      });
    }
    // A host without a tenant still has no colours.
    expect((await get(APP_HOST, '/api/branding/colors')).status).toBe(404);
    await expectBUnchanged();
  });

  it("theme-public: B's icons and logo through /api/files/:id on A's host are not found", async () => {
    const ofB = [themes.b.logo, ...Object.values(themes.b.icons)];
    for (const id of ofB) {
      for (const cookie of cookies()) {
        const res = await get(w.a.ids.host, `/api/files/${id}`, cookie);
        expect(res.status, id).toBe(404);
        expect(leaks(await res.text())).toEqual([]);
      }
      // Control: served on B's own host.
      expect((await get(w.b.ids.host, `/api/files/${id}`)).status, id).toBe(200);
    }
    await expectBUnchanged();
  });

  it('theme-public: a file of another kind stays not found on its own host', async () => {
    const other = await storeFile(
      getTenantDb(w.a.ids.tenantId),
      { userId: null, staffId: null, requestId: 'k1-theme-public' },
      { kind: 'attachment', contentType: 'image/png', bytes: png(192, 192) },
    );
    for (const cookie of [undefined, w.a.owner.cookie]) {
      expect((await get(w.a.ids.host, `/api/files/${other}`, cookie)).status).toBe(404);
    }
    expect((await get(w.a.ids.host, `/api/files/${themes.a.icons.s192}`)).status).toBe(200);
  });

  it('theme-public: the preview parameter in production mode does not move the manifest to B', async () => {
    process.env.APP_ENV = 'production';
    try {
      const own = await (await get(w.a.ids.host, '/api/manifest.webmanifest')).text();
      const query = `?__tenant=${w.b.ids.subdomain}`;
      const res = await app.fetch(
        new Request(`https://${w.a.ids.host}/api/manifest.webmanifest${query}`, {
          headers: { 'x-tenant': w.b.ids.subdomain },
        }),
      );
      const text = await res.text();
      expect(text).toBe(own);
      expect(leaks(text)).toEqual([]);
    } finally {
      process.env.APP_ENV = savedEnv;
    }
  });
});

describe('K1 case 6: builder.themeUpload from A', () => {
  it('theme-public: an upload as A writes only A rows', async () => {
    const res = await uploadAs(w.a, 'icon192', png(192, 192));
    expect(res.status, JSON.stringify(res.data)).toBe(200);
    expect(leaks(res.data)).toEqual([]);
    const id = (res.data as { fileId: string }).fileId;
    expect((await get(w.a.ids.host, `/api/files/${id}`)).status).toBe(200);
    expect((await get(w.b.ids.host, `/api/files/${id}`)).status).toBe(404);
    await expectBUnchanged();
  });

  it('theme-public: what is no PNG, JPEG or WebP, and an icon of the wrong size, are refused', async () => {
    for (const [purpose, bytes, type] of [
      ['logo', notAnImage(), 'image/png'],
      ['icon192', notAnImage(), 'image/png'],
      ['icon192', jpeg(), 'image/jpeg'],
      ['icon192', png(200, 200), 'image/png'],
      ['icon512', png(192, 192), 'image/png'],
      ['iconMaskable512', png(512, 500), 'image/png'],
    ] as const) {
      const res = await uploadAs(w.a, purpose, bytes, type);
      expect(res.status, `${purpose} ${JSON.stringify(res.data)}`).toBe(422);
    }
    await expectBUnchanged();
  });
});
