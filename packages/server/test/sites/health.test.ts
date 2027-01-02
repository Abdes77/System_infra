// The process of apps/site (step TWS1S08b, packages/server/src/sites/health.ts; autobuild/SPEC.md
// Q45.106, Q45.112): it starts whatever is missing and says in `/api/health` what is wrong, holds no
// secret that does not belong there, and answers a request nobody's browser sends without reading
// it. The second half asks the entry itself, in a process of its own with the limits of the database
// it sets, over HTTP: the addresses of the files as a browser sends them, two hosts or none, and
// pages while the door asks for both connections of the platform (item 9 of the step).
import { type ChildProcess, spawn } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { request as httpRequest, type IncomingHttpHeaders } from 'node:http';
import { connect } from 'node:net';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { type RoleHearer, UnsafeDbRoleError, WrongRegionError } from '@erp/db';
import { newId } from '@erp/db/id';
import { closeConnections, pollUntil, purgeTenant, unsafeDbEnv, withConn } from '@erp/db/testing';
import { siteCss } from '@erp/site';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { newPortalToken } from '../../src/portal/session.ts';
import { contentHash, pictureAddress, styleAddress } from '../../src/sites/addresses.ts';
import { createSiteApp } from '../../src/sites/app.ts';
import { siteAssets } from '../../src/sites/assets.ts';
import { counterKey, mac } from '../../src/sites/door/keys.ts';
import { TABLE_MS } from '../../src/sites/door/table.ts';
import {
  FOREIGN_SECRETS,
  foreignSecrets,
  ROLE_RETRY_MS,
  ROLE_TTL_MS,
  ROLE_UNSEEN_MS,
  ROLE_WAIT_MS,
  SITE_HEALTH_PATH,
  SITE_SECRETS,
  type SiteDatabase,
  siteEntry,
} from '../../src/sites/health.ts';
import { PREVIEW_PATH } from '../../src/sites/preview.ts';
import { useLocalStore } from '../files/support.ts';
import {
  addPicture,
  example,
  freeName,
  headersOf,
  type Online,
  onlineSite,
  SITES,
  withPicture,
} from './serve-support.ts';
import { removeSiteNames } from './support.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
  await closeConnections();
  vi.resetModules();
});

const root = resolve(__dirname, '../../../..');
const childFile = fileURLToPath(new URL('./health.child.ts', import.meta.url));
const SIGNING_KEY = 'made-up-signing-key-of-this-test-0123456789';
const DOOR_KEYS = [1, 2].map((n) => `held${n}:${newId()}`);
const START_MS = 60_000;
/**
 * The addresses of the test database as the role `client`, under their plain names as on a hosted
 * project (`PLATFORM_...` for `CLIENT_PLATFORM_...`), read before anything here changes the
 * environment.
 */
const DATABASE = Object.fromEntries(
  Object.entries(process.env).flatMap(([name, url = '']) =>
    /^CLIENT_.*_URL(_|$)/.test(name) ? [[name.slice('CLIENT_'.length), url]] : [],
  ),
);
// Without these the entry would work on the local development database, and say nothing of it.
for (const kind of ['PLATFORM', 'TENANT']) {
  if (!Object.keys(DATABASE).some((name) => name.startsWith(`${kind}_`))) {
    throw new Error(`the environment of the tests has no address of the client, ${kind}`);
  }
}
/** The names of every address in the environment of the tests, of whatever role. */
const URLS = Object.keys(process.env).filter((name) => /DATABASE.URL/.test(name));

/**
 * The environment of the site's process: that of the tests without what does not belong there. With
 * none of the plain names and none of the migrator's, `commandEnv` of @erp/db takes the local
 * development database.
 */
const ownEnv = (over: Record<string, string> = {}): NodeJS.ProcessEnv => ({
  ...process.env,
  ...Object.fromEntries([...FOREIGN_SECRETS, ...URLS].map((name) => [name, ''])),
  ...DATABASE,
  // The pages are JSX of another package, which tsx reads with these settings only.
  TSX_TSCONFIG_PATH: resolve(root, 'tools/dev/tsconfig.json'),
  SITES_DOMAIN: SITES,
  SITES_SIGNING_KEY: SIGNING_KEY,
  ...over,
});

const online: Online[] = [];
afterAll(async () => {
  await removeSiteNames();
  await withConn('migrator', 'platform', (c) =>
    c.query('delete from platform.door_marks where key = any($1::text[])', [stored()]),
  );
  for (const { t } of online) await purgeTenant(t.tenantId);
});
/** The door's names for `DOOR_KEYS` in its table. */
const stored = (): string[] =>
  DOOR_KEYS.map((key) => mac(counterKey(ownEnv()), [key]).toString('hex'));

describe('what is answered before the websites', () => {
  const served = vi.fn(async (_request: Request) => new Response('a page'));
  const good = (): SiteDatabase => ({ role: async () => {}, ping: async () => {} });
  const entry = (database = good()) => siteEntry({ fetch: served }, database);
  const get = (path = SITE_HEALTH_PATH, init: RequestInit = {}) =>
    new Request(`https://bakery.${SITES}${path}`, init);
  const problemsOf = async (answer: Response): Promise<string[]> =>
    ((await answer.json()) as { problems?: string[] }).problems ?? [];

  beforeAll(() => {
    for (const [name, value] of Object.entries(ownEnv())) {
      if (process.env[name] !== value) vi.stubEnv(name, value);
    }
  });
  afterEach(() => {
    served.mockClear();
    vi.restoreAllMocks();
  });
  // What follows works on the test database, under the names the tests know it by.
  afterAll(() => {
    vi.unstubAllEnvs();
  });
  /** One variable otherwise for the time of `run`. */
  async function withEnv(over: Record<string, string>, run: () => Promise<void>): Promise<void> {
    const before = Object.keys(over).map((name) => [name, process.env[name] ?? ''] as const);
    for (const [name, value] of Object.entries(over)) vi.stubEnv(name, value);
    try {
      await run();
    } finally {
      for (const [name, value] of before) vi.stubEnv(name, value);
    }
  }

  it('is 200 on every host, says how the door and the files are, and is kept by nobody', async () => {
    const answers = [
      await entry()(get()),
      await entry()(get(`${SITE_HEALTH_PATH}?x=1`)),
      await entry()(new Request('http://127.0.0.1:3103/api/health')),
      await entry()(new Request('https://stranger.example.test/api/health')),
    ];
    for (const answer of answers) {
      expect(answer.status).toBe(200);
      expect(headersOf(answer)).toMatchObject({
        'cache-control': 'no-store',
        'content-type': 'application/json',
        'x-robots-tag': 'noindex, nofollow',
      });
      expect(answer.headers.has('vercel-cdn-cache-control')).toBe(false);
      const assets = { missing: siteAssets().missing };
      expect(await answer.json()).toEqual({ ok: true, door: 'open', assets });
    }
    expect((await entry()(get(SITE_HEALTH_PATH, { method: 'HEAD' }))).status).toBe(200);
    expect(served).not.toHaveBeenCalled();
    // Nothing else is taken from the websites.
    for (const [path, init] of [
      ['/api/health/', {}],
      ['/api/health/ready', {}],
      ['/api', {}],
      [SITE_HEALTH_PATH, { method: 'POST' }],
    ] as const) {
      expect(await (await entry()(get(path, init))).text(), path).toBe('a page');
    }
  });

  it('a closed door is told and is no reason for a 503', async () => {
    await withEnv({ SITES_SIGNING_KEY: '' }, async () => {
      const answer = await entry()(get());
      expect(answer.status).toBe(200);
      expect(await answer.json()).toMatchObject({ ok: true, door: 'door_closed' });
    });
  });

  it.each([
    ['sites_domain_missing', { SITES_DOMAIN: '' }],
    ['sites_domain_missing', { SITES_DOMAIN: ' ' }],
    ['sites_domain_invalid', { SITES_DOMAIN: 'https://sites.example.test' }],
    [
      'sites_domain_invalid',
      { APP_ENV: 'production', APP_DOMAIN: 'example.test', SITES_DOMAIN: 'sites.example.test' },
    ],
    ['app_region_invalid', { APP_REGION: 'mars' }],
    ['app_region_invalid', { APP_REGION: 'ca' }],
  ])('%s with %j: every address is a 503', async (problem, env) => {
    await withEnv(env, async () => {
      const health = await entry()(get());
      expect(health.status).toBe(503);
      const text = await health.text();
      expect(JSON.parse(text)).toMatchObject({ ok: false, problems: [problem] });
      expect(text).not.toMatch(/example\.test|mars/);
      for (const path of ['/', '/legal', '/robots.txt', '/_s/style/x.css', '/api/other']) {
        const answer = await entry()(get(path));
        expect([answer.status, await answer.text()], path).toEqual([503, '503']);
        expect(answer.headers.get('cache-control'), path).toBe('no-store');
        expect(answer.headers.has('vercel-cdn-cache-control'), path).toBe(false);
        // A search engine that comes back later finds the page as it was.
        expect(answer.headers.has('x-robots-tag'), path).toBe(false);
      }
      // The address of a private link opens something, so no answer there is kept or listed.
      for (const path of [`${PREVIEW_PATH}${newPortalToken()}`, '/%5Fs/preview/x/legal']) {
        const answer = await entry()(get(path));
        expect(answer.status, path).toBe(503);
        expect(headersOf(answer), path).toMatchObject({
          'cache-control': 'no-store',
          'referrer-policy': 'no-referrer',
          'x-robots-tag': 'noindex, nofollow',
        });
      }
      expect(served).not.toHaveBeenCalled();
    });
  });

  it('another region needs a key to the addresses of its databases', async () => {
    await withEnv({ APP_REGION: 'na', DATABASE_SECRET_KEYS: '' }, async () => {
      expect(await problemsOf(await entry()(get()))).toEqual(['database_keys_missing']);
    });
  });

  it('a secret that does not belong here is told once, and its name in the log only; pages are served', async () => {
    const value = 'made-up-value-0123456789';
    const said = vi.spyOn(console, 'error').mockImplementation(() => {});
    const names = [...FOREIGN_SECRETS].sort();
    await withEnv(Object.fromEntries(names.map((name) => [name, value])), async () => {
      const answer = await entry()(get());
      expect(answer.status).toBe(503);
      const text = await answer.text();
      expect(JSON.parse(text).problems).toEqual(['foreign_key']);
      for (const name of names) expect(text).not.toContain(name);
      // Each name once in the life of the process, whatever asks for its health again.
      await entry()(get());
      const lines = said.mock.calls.map(([line]) => line);
      expect(lines).toEqual(names.map((name) => `site app: ${name} does not belong here`));
      expect(text + lines.join()).not.toContain(value);
      expect(await (await entry()(get('/'))).text()).toBe('a page');
    });
    // An address of the migrator is one too; which others are: packages/db/test/env-urls.test.ts.
    const strong = URLS.find((name) => name.startsWith('MIGRATOR_')) ?? '';
    await withEnv({ [strong]: value }, async () => {
      expect(await problemsOf(await entry()(get()))).toEqual(['foreign_key']);
    });
    expect(said).toHaveBeenLastCalledWith(`site app: ${strong} does not belong here`);
    said.mockRestore();
    expect(foreignSecrets({ STRIPE_SECRET_KEY: ' ', AUTH_SECRET: '' })).toEqual([]);
    expect(foreignSecrets(Object.fromEntries(SITE_SECRETS.map((name) => [name, value])))).toEqual(
      [],
    );
  });

  it("the owner's addresses a database gives its project by itself are found, each alone", async () => {
    const said = vi.spyOn(console, 'error').mockImplementation(() => {});
    for (const name of [
      'DATABASE_URL',
      'DATABASE_URL_UNPOOLED',
      'PGPASSWORD',
      'POSTGRES_PASSWORD',
      'POSTGRES_PRISMA_URL',
      'POSTGRES_URL',
      'POSTGRES_URL_NON_POOLING',
      'POSTGRES_URL_NO_SSL',
    ]) {
      await withEnv({ [name]: 'postgres://owner:made-up@db.example.test/main' }, async () => {
        const text = await (await entry()(get())).text();
        expect(JSON.parse(text).problems, name).toEqual(['foreign_key']);
        expect(text).not.toContain(name);
        expect(foreignSecrets()).toEqual([name]);
      });
    }
    expect(said.mock.calls.join()).not.toMatch(/made-up|db\.example/);
    said.mockRestore();
    // Names of the same kind that open nothing.
    expect(
      foreignSecrets({ PGHOST: 'x', PGUSER: 'x', POSTGRES_USER: 'x', POSTGRES_DATABASE: 'x' }),
    ).toEqual([]);
  });

  it('every secret of .env.example is in one of the two lists, and none in both', () => {
    const example = readFileSync(resolve(root, '.env.example'), 'utf8');
    // Also one that stands there as a comment, as the secrets of some connectors do.
    const secret = [...example.matchAll(/^(?:# *)?([A-Z_][A-Z0-9_]*)=/gm)]
      .map(([, name = '']) => name)
      .filter((name) => /KEY|SECRET|TOKEN|PASSWORD/.test(name));
    expect(secret.length).toBeGreaterThan(50);
    const listed = [...SITE_SECRETS, ...FOREIGN_SECRETS];
    // A new secret: say in packages/server/src/sites/secrets.json whether the websites may hold it.
    expect(secret.filter((name) => !listed.includes(name))).toEqual([]);
    // Nor is one left out that only its sentences name, or only the documents of the operator.
    const named = (example.match(/(?<![\w<])[A-Z][A-Z0-9]*(?:_[A-Z0-9]+)+(?![\w<])/g) ?? []).filter(
      (name) => /KEY|SECRET|TOKEN|PASSWORD/.test(name),
    );
    expect(named).toContain('VERCEL_TOKEN');
    expect(named.filter((name) => !listed.includes(name))).toEqual([]);
    for (const name of ['RENDER_API_KEY', 'GITHUB_TOKEN', 'OAUTH_FORTNOX_CLIENT_SECRET']) {
      expect(FOREIGN_SECRETS).toContain(name);
    }
    expect(new Set(listed).size).toBe(listed.length);
    for (const name of ['VISITOR_TOKEN_KEY', 'SITES_SIGNING_KEY', 'DATABASE_SECRET_KEYS']) {
      expect(SITE_SECRETS).toContain(name);
    }
    for (const name of ['WITHDRAW_LINK_KEY', 'FILES_SIGNING_SECRET', 'CRON_SECRET']) {
      expect(FOREIGN_SECRETS).toContain(name);
    }
    // The addresses of the operator's roles hold a password too, and no word in the name says so.
    const addresses = [...example.matchAll(/^((?:BACKUP|STANDBY)_[A-Z_]*(?:URLS?|DATABASES))=/gm)]
      .map(([, name = '']) => name)
      .filter((name) => !name.endsWith('_HEARTBEAT_URL'));
    expect(addresses).toHaveLength(6);
    for (const name of addresses) expect(FOREIGN_SECRETS).toContain(name);
  });

  it('the database: away, back again, an unsafe role; many questions at once are one', async () => {
    const said = vi.spyOn(console, 'error').mockImplementation(() => {});
    const role = vi.fn(async () => {});
    const ping = vi.fn(async () => {});
    const ask = entry({ role, ping });
    ping.mockRejectedValueOnce(new Error('connect ECONNREFUSED 10.0.0.1'));
    const away = await ask(get());
    expect(away.status).toBe(503);
    expect(await problemsOf(away)).toEqual(['database']);
    expect((await ask(get())).status).toBe(200);
    expect([role.mock.calls.length, ping.mock.calls.length]).toEqual([1, 2]);

    ping.mockClear();
    let answer = () => {};
    ping.mockImplementationOnce(() => new Promise<void>((done) => (answer = done)));
    const many = Array.from({ length: 20 }, () => ask(get()));
    await vi.waitFor(() => expect(ping).toHaveBeenCalled());
    answer();
    expect((await Promise.all(many)).map(({ status }) => status)).toEqual(Array(20).fill(200));
    expect(ping).toHaveBeenCalledTimes(1);

    const unsafe = vi.fn(async () => {
      throw new UnsafeDbRoleError('superuser');
    });
    const unasked = vi.fn(async () => {});
    const refused = entry({ role: unsafe, ping: unasked });
    for (let i = 0; i < 2; i += 1) {
      expect(await problemsOf(await refused(get()))).toEqual(['database']);
    }
    expect([unsafe.mock.calls.length, unasked.mock.calls.length]).toEqual([1, 0]);
    expect(said.mock.calls).toEqual([['site app: unsafe database role (superuser)']]);
  });

  it('an unsafe role is refused on every address; a database that is away is not', async () => {
    const said = vi.spyOn(console, 'error').mockImplementation(() => {});
    // Both clocks: the check goes by the one nobody can set, and `advanceTimersByTime` moves both.
    vi.useFakeTimers({ toFake: ['Date', 'performance'] });
    try {
      const ping = vi.fn(async () => {});
      const role = vi.fn(async (): Promise<void> => {
        throw new Error('connect ECONNREFUSED 10.0.0.1');
      });
      const ask = entry({ role, ping });
      // Away: the websites answer for themselves, and it is asked once a second, not by each visitor.
      for (let i = 0; i < 3; i += 1) expect(await (await ask(get('/'))).text()).toBe('a page');
      expect(role).toHaveBeenCalledTimes(1);

      role.mockImplementation(async () => {
        throw new UnsafeDbRoleError('bypassrls');
      });
      vi.advanceTimersByTime(ROLE_RETRY_MS);
      served.mockClear();
      for (const path of ['/', '/legal', '/_s/style/x.css', `${PREVIEW_PATH}x`]) {
        const answer = await ask(get(path));
        expect([answer.status, await answer.text()], path).toEqual([503, '503']);
        expect(answer.headers.get('cache-control'), path).toBe('no-store');
      }
      expect(role).toHaveBeenCalledTimes(2);
      expect(said).toHaveBeenCalledTimes(1);
      expect(await problemsOf(await ask(get()))).toEqual(['database']);
      // Still refused while it is asked again, and until that says it is safe.
      role.mockImplementation(async () => {});
      vi.advanceTimersByTime(60_000);
      expect((await ask(get('/'))).status).toBe(503);
      expect(served).not.toHaveBeenCalled();
      await vi.waitFor(async () => expect((await ask(get('/'))).status).toBe(200));
      // Safe: for a minute no visitor's request asks again.
      vi.advanceTimersByTime(59_000);
      for (let i = 0; i < 5; i += 1) await ask(get('/'));
      expect(role).toHaveBeenCalledTimes(3);
    } finally {
      vi.useRealTimers();
    }
  });

  it('a page waits one second for the role; when it is asked again', () => {
    expect([ROLE_WAIT_MS, ROLE_RETRY_MS, ROLE_UNSEEN_MS, ROLE_TTL_MS]).toEqual([
      1_000, 1_000, 5_000, 60_000,
    ]);
  });

  it('a clock that is set back or forth stops no retry and keeps no finding longer', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    vi.useFakeTimers({ toFake: ['Date', 'performance'] });
    try {
      const role = vi.fn(async (): Promise<void> => {
        throw new Error('connect ECONNREFUSED 10.0.0.1');
      });
      const ask = entry({ role, ping: async () => {} });
      await ask(get('/'));
      // A day back, right after a check that found nothing out: the next second asks again.
      vi.setSystemTime(Date.now() - 86_400_000);
      vi.advanceTimersByTime(ROLE_RETRY_MS);
      role.mockImplementation(async () => {
        throw new UnsafeDbRoleError('bypassrls');
      });
      expect((await ask(get('/'))).status).toBe(503);
      expect(role).toHaveBeenCalledTimes(2);

      // Nor does a clock that jumps forth make each visitor ask.
      for (let day = 0; day < 3; day += 1) {
        vi.setSystemTime(Date.now() + 86_400_000);
        expect((await ask(get('/'))).status).toBe(503);
      }
      expect(role).toHaveBeenCalledTimes(2);

      // What was found is kept a minute, not until the clock comes back to where it was.
      role.mockImplementation(async () => {});
      vi.setSystemTime(Date.now() - 30 * 86_400_000);
      vi.advanceTimersByTime(60_000);
      await vi.waitFor(async () => expect((await ask(get())).status).toBe(200));
      role.mockImplementation(async () => {
        throw new UnsafeDbRoleError('superuser');
      });
      vi.setSystemTime(Date.now() - 86_400_000);
      vi.advanceTimersByTime(60_000);
      expect(await problemsOf(await ask(get()))).toEqual(['database']);
      expect((await ask(get('/'))).status).toBe(503);
    } finally {
      vi.useRealTimers();
    }
  });

  it('no page of a new process goes out before the role is known, however many ask at once', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    for (const unsafe of [true, false]) {
      let end = () => {};
      const role = vi.fn(async () => {
        await new Promise<void>((done) => (end = done));
        if (unsafe) throw new UnsafeDbRoleError('superuser');
      });
      const ask = entry({ role, ping: async () => {} });
      served.mockClear();
      const paths = ['/', '/robots.txt', '/_s/style/x.css', `${PREVIEW_PATH}x`];
      const first = Array.from({ length: 40 }, (_, i) => ask(get(paths[i % paths.length])));
      first.push(ask(get('/_s/form', { method: 'POST' })));
      await new Promise((done) => setTimeout(done, 50));
      // Nor does the app do anything for them.
      expect(served).not.toHaveBeenCalled();
      end();
      const answers = await Promise.all(first);
      expect(new Set(answers.map(({ status }) => status))).toEqual(new Set([unsafe ? 503 : 200]));
      if (unsafe) {
        for (const { headers } of answers) {
          expect(headers.get('cache-control')).toBe('no-store');
          expect(headers.has('vercel-cdn-cache-control')).toBe(false);
        }
      }
      expect(served).toHaveBeenCalledTimes(unsafe ? 0 : first.length);
      expect(role).toHaveBeenCalledTimes(1);
    }
  });

  it('a check that does not end holds the pages of its first second only, and counts when it ends', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    let end = () => {};
    const role = vi.fn(async () => {
      await new Promise<void>((done) => (end = done));
      throw new UnsafeDbRoleError('bypassrls');
    });
    const ask = entry({ role, ping: async () => {} });
    const from = performance.now();
    expect(await (await ask(get('/'))).text()).toBe('a page');
    const waited = performance.now() - from;
    expect(waited).toBeGreaterThanOrEqual(ROLE_WAIT_MS - 20);
    // Whoever comes later does not wait for the same check again.
    const later = performance.now();
    for (let i = 0; i < 20; i += 1) expect((await ask(get('/'))).status).toBe(200);
    expect(performance.now() - later).toBeLessThan(ROLE_WAIT_MS / 2);
    expect(role).toHaveBeenCalledTimes(1);
    end();
    await vi.waitFor(async () => expect((await ask(get('/'))).status).toBe(503));
  });

  it('an unsafe role counts from the moment it is found, not from the end of the check', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    let end = () => {};
    const role = vi.fn(async (hear?: RoleHearer) => {
      await new Promise((done) => setTimeout(done, 50));
      hear?.({ found: 'unsafe', databaseId: null });
      await new Promise<void>((done) => (end = done));
      throw new UnsafeDbRoleError('bypassrls');
    });
    const ask = entry({ role, ping: async () => {} });
    served.mockClear();
    const from = performance.now();
    const answers = await Promise.all(Array.from({ length: 5 }, () => ask(get('/'))));
    expect(answers.map(({ status }) => status)).toEqual(Array(5).fill(503));
    expect(performance.now() - from).toBeLessThan(ROLE_WAIT_MS);
    expect((await ask(get('/legal'))).status).toBe(503);
    expect(served).not.toHaveBeenCalled();
    end();
    await new Promise((done) => setTimeout(done, 0));
    expect((await ask(get('/'))).status).toBe(503);
    expect(role).toHaveBeenCalledTimes(1);
  });

  it('a safe role is asked again after a minute, by one check beside the pages', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    vi.useFakeTimers({ toFake: ['Date', 'performance'] });
    try {
      let end = () => {};
      const role = vi.fn(async (_hear?: RoleHearer) => {});
      const ask = entry({ role, ping: async () => {} });
      expect((await ask(get('/'))).status).toBe(200);
      role.mockImplementation(async () => {
        await new Promise<void>((done) => (end = done));
        throw new UnsafeDbRoleError('superuser');
      });
      vi.advanceTimersByTime(ROLE_TTL_MS - 1);
      expect((await ask(get('/'))).status).toBe(200);
      expect(role).toHaveBeenCalledTimes(1);
      // No page waits for the check, and there is one at a time however long it takes.
      for (let i = 0; i < 5; i += 1) {
        vi.advanceTimersByTime(ROLE_RETRY_MS);
        const pages = await Promise.all(Array.from({ length: 10 }, () => ask(get('/'))));
        expect(new Set(pages.map(({ status }) => status))).toEqual(new Set([200]));
      }
      expect(role).toHaveBeenCalledTimes(2);
      end();
      await vi.waitFor(async () => expect((await ask(get('/'))).status).toBe(503));
      // One that fails later says nothing of the role: the refusal stands.
      role.mockRejectedValue(new Error('connect ECONNREFUSED 10.0.0.1'));
      vi.advanceTimersByTime(ROLE_TTL_MS);
      for (let i = 0; i < 3; i += 1) expect((await ask(get('/'))).status).toBe(503);
      expect(role).toHaveBeenCalledTimes(3);
    } finally {
      vi.useRealTimers();
    }
  });

  it('a check that did not see all is made again soon, until one did', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    vi.useFakeTimers({ toFake: ['Date', 'performance'] });
    try {
      const unseen = (databaseId: string | null) => async (hear?: RoleHearer) =>
        hear?.({ found: 'unseen', databaseId });
      const role = vi.fn(unseen(null));
      const ask = entry({ role, ping: async () => {} });
      const pages = async (ms: number) => {
        vi.advanceTimersByTime(ms);
        const all = await Promise.all(Array.from({ length: 10 }, () => ask(get('/'))));
        await new Promise((done) => setTimeout(done, 0));
        return [...new Set(all.map(({ status }) => status))];
      };
      // It refuses nothing, and is not made again by every page.
      expect(await pages(0)).toEqual([200]);
      expect(await pages(ROLE_UNSEEN_MS - 1)).toEqual([200]);
      expect(role).toHaveBeenCalledTimes(1);
      role.mockImplementation(unseen('eu2'));
      expect(await pages(1)).toEqual([200]);
      expect(role).toHaveBeenCalledTimes(2);
      role.mockImplementation(async () => {});
      expect(await pages(ROLE_UNSEEN_MS)).toEqual([200]);
      expect(role).toHaveBeenCalledTimes(3);
      expect(await pages(ROLE_UNSEEN_MS)).toEqual([200]);
      expect(role).toHaveBeenCalledTimes(3);
    } finally {
      vi.useRealTimers();
    }
  });

  it('a refusal stands until the database it was about was seen again', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    vi.useFakeTimers({ toFake: ['Date', 'performance'] });
    try {
      const role = vi.fn(async (hear?: RoleHearer): Promise<void> => {
        hear?.({ found: 'unsafe', databaseId: 'eu2' });
        throw new UnsafeDbRoleError('bypassrls');
      });
      const ask = entry({ role, ping: async () => {} });
      const after = async (ms: number) => {
        vi.advanceTimersByTime(ms);
        await ask(get('/'));
        await new Promise((done) => setTimeout(done, 0));
        return (await ask(get('/'))).status;
      };
      expect(await after(0)).toBe(503);
      for (const [n, databaseId] of [null, 'eu2'].entries()) {
        role.mockImplementation(async (hear) => hear?.({ found: 'unseen', databaseId }));
        expect(await after(ROLE_TTL_MS), String(databaseId)).toBe(503);
        expect(role).toHaveBeenCalledTimes(n + 2);
      }
      // Another one that is away is no reason.
      role.mockImplementation(async (hear) => hear?.({ found: 'unseen', databaseId: 'na1' }));
      expect(await after(ROLE_UNSEEN_MS)).toBe(200);
    } finally {
      vi.useRealTimers();
    }
  });

  it('a refusal stands for each database it was about until that one was seen, whatever else was found', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    vi.useFakeTimers({ toFake: ['Date', 'performance'] });
    try {
      for (const word of [
        { found: 'unseen', databaseId: 'eu2' },
        { found: 'unseen', databaseId: null },
      ] as const) {
        const role = vi.fn(async (_hear?: RoleHearer): Promise<void> => {});
        const ask = entry({ role, ping: async () => {} });
        const after = async (ms: number, check: (hear: RoleHearer) => void, unsafe: boolean) => {
          role.mockImplementation(async (hear) => {
            if (hear) check(hear);
            if (unsafe) throw new UnsafeDbRoleError('bypassrls');
          });
          vi.advanceTimersByTime(ms);
          await ask(get('/'));
          await new Promise((done) => setTimeout(done, 0));
          return (await ask(get('/'))).status;
        };
        const unsafeAt =
          (databaseId: string, ...more: Parameters<RoleHearer>[0][]) =>
          (hear: RoleHearer) => {
            for (const said of [{ found: 'unsafe', databaseId } as const, ...more]) hear(said);
          };
        const statuses = [
          await after(0, unsafeAt('eu2'), true),
          // Another one is refused, and the first was not looked at.
          await after(ROLE_TTL_MS, unsafeAt('na1', word), true),
          await after(ROLE_TTL_MS, (hear) => hear({ ...word, databaseId: 'eu2' }), false),
          // Seen safe, and so it is no more part of a later refusal.
          await after(ROLE_TTL_MS, () => {}, false),
          await after(ROLE_TTL_MS, unsafeAt('na1', word), true),
          await after(ROLE_TTL_MS, (hear) => hear({ ...word, databaseId: 'eu2' }), false),
        ];
        expect(statuses, JSON.stringify(word)).toEqual([503, 503, 503, 200, 503, 200]);
      }
    } finally {
      vi.useRealTimers();
    }
  });

  it('once the role was known, a check that fails is made again after 5 s, whoever asks', async () => {
    vi.useFakeTimers({ toFake: ['Date', 'performance'] });
    try {
      const role = vi.fn(async (): Promise<void> => {});
      const ask = entry({ role, ping: async () => {} });
      expect((await ask(get('/'))).status).toBe(200);
      role.mockRejectedValue(new Error('connect ECONNREFUSED 10.0.0.1'));
      vi.advanceTimersByTime(ROLE_TTL_MS);
      const second = async () => {
        const page = (await ask(get('/'))).status;
        await new Promise((done) => setTimeout(done, 0));
        const told = await problemsOf(await ask(get()));
        vi.advanceTimersByTime(1_000);
        return [page, told, role.mock.calls.length];
      };
      for (const checks of [2, 2, 2, 2, 2, 3]) {
        expect(await second()).toEqual([200, ['database'], checks]);
      }
      role.mockImplementation(async () => {});
      vi.advanceTimersByTime(ROLE_UNSEEN_MS);
      expect((await ask(get())).status).toBe(200);
    } finally {
      vi.useRealTimers();
    }
  });

  it('what names two hosts or an address with dots in its path is not read', async () => {
    const sent = (url: string, rawHeaders: string[] = ['Host', `bakery.${SITES}`]) =>
      entry()(get('/'), { incoming: { url, rawHeaders } });
    const two = ['Host', `bakery.${SITES}`, 'hOST', `other.${SITES}`];
    const refused = [
      await sent('/', two),
      await sent(SITE_HEALTH_PATH, two),
      ...(await Promise.all(
        [
          ...['/./', '/a/../b', '/..', '/_s/i/%2e%2E/x', '/.%2e?x=1', '/%2e', '/a/.#x'],
          ...[`http://other.${SITES}/`, '*', ''],
        ].map((url) => sent(url)),
      )),
    ];
    for (const answer of refused) {
      expect([answer.status, await answer.text()]).toEqual([400, '400']);
      expect(headersOf(answer)).toMatchObject({
        'cache-control': 'no-store',
        'content-security-policy': expect.stringContaining("default-src 'none'"),
        'x-robots-tag': 'noindex, nofollow',
      });
    }
    expect(served).not.toHaveBeenCalled();
    for (const url of ['/a..b', '/.well-known/x', '/...', '/a?b=/../c', '/a%2eb/']) {
      expect((await sent(url)).status, url).toBe(200);
    }
  });
});

it('a database of another region that is found late is the plain 404, and nobody is told', async () => {
  vi.stubEnv('SITES_DOMAIN', SITES);
  const warned = vi.spyOn(console, 'warn').mockImplementation(() => {});
  const site = await onlineSite(example('consultancy'));
  online.push(site);
  const reported = vi.fn();
  const app = createSiteApp({
    routes: [
      {
        method: 'GET',
        path: '/_s/late',
        needs: 'live',
        feature: null,
        handle: async () => {
          throw new Error('wrapped', { cause: new WrongRegionError('na1', 'na') });
        },
      },
    ],
    reportError: reported,
  });
  const answer = await app.fetch(new Request(`https://${site.host}/_s/late`));
  expect([answer.status, await answer.text()]).toEqual([404, '404']);
  expect(answer.headers.has('x-request-id')).toBe(false);
  expect(reported).not.toHaveBeenCalled();
  expect(warned.mock.calls.join()).toContain('region.misrouted');
  warned.mockRestore();
});

/** A process of the entry; `port` once it listens. */
async function startEntry(env: NodeJS.ProcessEnv): Promise<{ child: ChildProcess; port: number }> {
  const child = spawn(process.execPath, ['--import', 'tsx', childFile], {
    cwd: root,
    env,
    stdio: ['ignore', 'ignore', 'pipe', 'ipc'],
  });
  let log = '';
  child.stderr?.on('data', (part) => {
    log += part;
  });
  const port = await new Promise<number>((done, fail) => {
    child.once('message', (told: { port: number }) => done(told.port));
    child.once('exit', (code) => fail(new Error(`the entry ended with ${code}: ${log}`)));
  });
  return { child, port };
}

interface Told {
  status: number;
  headers: IncomingHttpHeaders;
  body: Buffer;
}
/** One request over HTTP with the address as it is given, which `fetch` would tidy up. */
const askPort = (
  port: number,
  host: string,
  path: string,
  { method = 'GET', headers = {} }: { method?: string; headers?: Record<string, string> } = {},
): Promise<Told> =>
  new Promise((done, fail) => {
    const sent = httpRequest(
      { host: '127.0.0.1', port, path, method, headers: { host, ...headers }, agent: false },
      (answer) => {
        const parts: Buffer[] = [];
        answer.on('data', (part) => parts.push(part));
        answer.on('end', () =>
          done({
            status: answer.statusCode ?? 0,
            headers: answer.headers,
            body: Buffer.concat(parts),
          }),
        );
        answer.on('error', fail);
      },
    );
    sent.on('error', fail);
    sent.end();
  });

/** What comes back for a message written by hand. */
const askRaw = (port: number, lines: readonly string[]): Promise<string> =>
  new Promise((done, fail) => {
    const socket = connect(port, '127.0.0.1', () => socket.write(`${lines.join('\r\n')}\r\n\r\n`));
    let text = '';
    socket.on('data', (part) => {
      text += part;
    });
    socket.on('end', () => done(text));
    socket.on('error', fail);
  });

describe('the entry as it is started', () => {
  let child: ChildProcess;
  let port: number;
  let kept: Online;
  let unseen: Online;
  let picture: string;

  beforeAll(async () => {
    vi.stubEnv('SITES_DOMAIN', SITES);
    useLocalStore();
    const t = online[0]?.t;
    if (t === undefined) throw new Error('no tenant');
    const siteId = newId();
    picture = newId();
    kept = await onlineSite(withPicture(picture), { t, siteId });
    await addPicture(t, siteId, 'shop', [480, 960], picture);
    unseen = await onlineSite(example('consultancy'), { t });
    ({ child, port } = await startEntry(ownEnv()));
  }, START_MS);
  afterAll(() => {
    child?.kill('SIGKILL');
  });

  it('is healthy, with the environment of a hosted project', async () => {
    const { status, body } = await askPort(port, 'whoever.example.test', SITE_HEALTH_PATH);
    expect([status, JSON.parse(body.toString())]).toEqual([
      200,
      { ok: true, door: 'open', assets: { missing: siteAssets().missing } },
    ]);
  });

  it('serves a page and its files at their addresses; 304, HEAD, an unknown host', async () => {
    const page = await askPort(port, kept.host, '/');
    expect(page.status).toBe(200);
    expect(page.headers).toMatchObject({
      'content-type': 'text/html; charset=utf-8',
      'permissions-policy': 'camera=(), microphone=(), geolocation=()',
    });
    // The front page waits for a loader nobody has registered yet; this one is made without any.
    const legal = await askPort(port, kept.host, '/foretagsuppgifter');
    expect([legal.status, legal.headers['vercel-cdn-cache-control']]).toEqual([
      200,
      'max-age=60, stale-if-error=600',
    ]);
    const css = siteCss(withPicture(picture).design);
    const style = styleAddress(kept.versionId, contentHash(css));
    expect(page.body.toString()).toContain(style);
    const files = {
      [style]: 'text/css; charset=utf-8',
      [pictureAddress(picture, 480)]: 'image/webp',
      '/_s/style/fonts/manrope-wght.woff2': 'font/woff2',
    };
    for (const [path, type] of Object.entries(files)) {
      const file = await askPort(port, kept.host, path);
      expect([file.status, file.headers['content-type']], path).toEqual([200, type]);
      const headers = { 'if-none-match': file.headers.etag ?? '' };
      const again = await askPort(port, kept.host, path, { headers });
      expect([again.status, again.body.length], path).toEqual([304, 0]);
      const head = await askPort(port, kept.host, path, { method: 'HEAD' });
      expect([head.status, head.body.length, head.headers.etag], path).toEqual([
        200,
        0,
        file.headers.etag,
      ]);
      // As the network would keep it a second time.
      expect((await askPort(port, kept.host, `${path}?x`)).status, path).toBe(404);
      const [, first, ...rest] = path.split('/');
      const dotted = ['', first, 'x', '..', ...rest].join('/');
      expect((await askPort(port, kept.host, dotted)).status, dotted).toBe(400);
    }
    expect((await askPort(port, kept.host, style)).body.toString()).toBe(css);
    for (const path of ['/', '/api/internal/cron', '/api/auth/get-session']) {
      const answer = await askPort(port, freeName(), path);
      expect([answer.status, answer.body.toString()], path).toEqual([404, '404']);
    }
  });

  it('two hosts, no host, a host or an address that is none: 400, never a website', async () => {
    const { host } = kept;
    const close = 'Connection: close';
    const cases: Record<string, string[]> = {
      'two hosts': ['GET / HTTP/1.1', `Host: ${host}`, `Host: ${unseen.host}`, close],
      'the same host twice': ['GET / HTTP/1.1', `Host: ${host}`, `host: ${host}`, close],
      'no host': ['GET / HTTP/1.1', close],
      'no host, HTTP/1.0': ['GET / HTTP/1.0'],
      'an empty host': ['GET / HTTP/1.1', 'Host:', close],
      'a host with a path': ['GET / HTTP/1.1', `Host: ${host}/x`, close],
      'two hosts in one': ['GET / HTTP/1.1', `Host: ${host}, ${unseen.host}`, close],
      'a second host in the address': [
        `GET http://${unseen.host}/ HTTP/1.1`,
        `Host: ${host}`,
        close,
      ],
      'no path': ['OPTIONS * HTTP/1.1', `Host: ${host}`, close],
      'a backslash': [`GET ${PREVIEW_PATH}x\\y HTTP/1.1`, `Host: ${host}`, close],
    };
    for (const [name, lines] of Object.entries(cases)) {
      const answer = await askRaw(port, lines);
      expect(answer, name).toMatch(/^HTTP\/1\.1 400 Bad Request\r\n/);
      expect(answer, name).not.toMatch(/<html|max-age=60/i);
    }
    // Node itself refuses a message without a host; what reaches us has our headers.
    expect(await askRaw(port, cases['a backslash'] ?? [])).toMatch(/x-robots-tag: noindex/i);
    // The same message with one host is a page.
    expect(
      await askRaw(port, ['GET / HTTP/1.1', `Host: ${host.toUpperCase()}:443`, close]),
    ).toMatch(/^HTTP\/1\.1 200 OK\r\n/);
  });

  it('pages answer while the door holds both connections of the platform for 1.5 s', async () => {
    const count = (key: string) =>
      new Promise<{ how: string; ms: number }>((done) => {
        const heard = (told: { count?: string; how: string; ms: number }) => {
          if (told.count !== key) return;
          child.off('message', heard);
          done(told);
        };
        child.on('message', heard);
        child.send({ count: key });
      });
    // The two rows, and everything about the first site in the memory of the process.
    for (const key of DOOR_KEYS) expect((await count(key)).how).toBe('counted');
    expect((await askPort(port, kept.host, '/')).status).toBe(200);

    const timed = async (host: string) => {
      const from = performance.now();
      const { status } = await askPort(port, host, '/');
      return { status, ms: Math.round(performance.now() - from), whileHeld };
    };
    let whileHeld = true;
    const { pages, door } = await withConn('migrator', 'platform', async (c) => {
      await c.query('begin');
      await c.query('select 1 from platform.door_marks where key = any($1::text[]) for update', [
        stored(),
      ]);
      const held = Promise.all(DOOR_KEYS.map(count)).then((ends) => {
        whileHeld = false;
        return ends;
      });
      // The door asks for both connections and gets one (TWS1S11b): one call stands at the rows, the
      // other waits in this process, and the second connection is left to the pages.
      const standing = async () => {
        const [row] = await c.query(
          'select count(*)::int as n from pg_stat_activity where pg_backend_pid() = any(pg_blocking_pids(pid))',
        );
        return row?.n;
      };
      await pollUntil(async () => (await standing()) === 1);
      const asked = await Promise.all([kept.host, unseen.host, freeName()].map(timed));
      expect(await standing()).toBe(1);
      const ends = await held;
      await c.query('rollback');
      return { pages: asked, door: ends };
    });
    expect(door.map(({ how }) => how)).toEqual(['DoorUnavailable', 'DoorUnavailable']);
    for (const { ms } of door) expect(ms).toBeGreaterThanOrEqual(TABLE_MS - 20);
    // The host and the switch of the first are kept, so it needs a tenant connection only. The others
    // need the platform several times, and none of them waits for the door to end.
    console.log(`door held: ${JSON.stringify({ pages, door })}`);
    expect(pages.map(({ status }) => status)).toEqual([200, 200, 404]);
    expect(pages.map((page) => page.whileHeld)).toEqual([true, true, true]);
  });
});

describe('the start of the entry', () => {
  it(
    'goes on without a domain, with a foreign key and with no database',
    async () => {
      const nowhere = 'postgres://erp_client:made-up@127.0.0.1:1/none';
      const { child, port } = await startEntry(
        ownEnv({
          SITES_DOMAIN: '',
          STRIPE_SECRET_KEY: 'sk_test_made_up',
          ...Object.fromEntries(Object.keys(DATABASE).map((name) => [name, nowhere])),
        }),
      );
      try {
        const { status, body } = await askPort(port, 'a.example.test', SITE_HEALTH_PATH);
        expect(status).toBe(503);
        expect(JSON.parse(body.toString()).problems).toEqual([
          'sites_domain_missing',
          'foreign_key',
          'database',
        ]);
        expect(body.toString()).not.toMatch(/sk_test|STRIPE|127\.0\.0\.1/);
        expect((await askPort(port, 'a.example.test', '/')).status).toBe(503);
      } finally {
        child.kill('SIGKILL');
      }
    },
    START_MS,
  );

  it(
    'refuses a database role that could see across tenants, and nothing else',
    async () => {
      await expect(
        startEntry(ownEnv({ ...unsafeDbEnv('superuser') })).then(({ child }) =>
          child.kill('SIGKILL'),
        ),
      ).rejects.toThrow(/ended with 1: .*refuses to start: unsafe database role \(superuser\)/s);
    },
    START_MS,
  );
});
