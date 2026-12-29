// The policy member `maxRequestBytes` on the server side (autobuild/SPEC.md Q41.414, step
// TADHS11): the file stand-in of the gate follows it like the gate; no connector, OAuth or
// revocation policy carries it; and only the advertising transport and the stand-in may name it,
// which a test reads from the sources. The gate is packages/egress/test/max-request-bytes.test.ts.
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { type Actor, getTenantDb, type TenantDb } from '@erp/db';
import { newId } from '@erp/db/id';
import { closeConnections } from '@erp/db/testing';
import { EgressError, type EgressPolicy } from '@erp/egress';
import { createTestEgress, startTestServer, type TestServer } from '@erp/egress/testing';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { egress, readFakeEgress, setEgressForTests } from '../../src/adapters/egress.ts';
import {
  callConnector,
  createConnection,
  defineConnector,
  revokeRequest,
  type TokenGrant,
  tokenRequest,
} from '../../src/connectors/index.ts';
import { connectorTypes, policyFor } from '../../src/connectors/registry.ts';
import { seedTenant } from '../../src/testing.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  vi.unstubAllEnvs();
  await closeConnections();
  vi.resetModules();
});

const DEFAULT = 262_144;
const CEILING = 6_291_456;
const HOST = 'api.tadhs11.example.com';

/** The built-in connectors, read before this file registers one of its own. */
const BUILT_IN = [...connectorTypes()];

describe('the file stand-in of the gate', () => {
  let dir: string;
  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'erp-max-request-'));
    vi.stubEnv('FAKE_EGRESS_DIR', dir);
    setEgressForTests(null);
  });
  afterEach(() => {
    vi.unstubAllEnvs();
    rmSync(dir, { recursive: true, force: true });
  });

  const send = (body: string | Uint8Array, maxRequestBytes?: number) => {
    const policy: EgressPolicy = { hosts: [HOST] };
    if (maxRequestBytes !== undefined) policy.maxRequestBytes = maxRequestBytes;
    return egress().request({ method: 'POST', url: `https://${HOST}/upload`, body }, policy);
  };
  const utf8 = (text: string) => new Uint8Array(Buffer.from(text, 'utf8'));

  const CASES: [name: string, limit: number, member: number | undefined][] = [
    ['without the member', DEFAULT, undefined],
    ['with the ceiling', CEILING, CEILING],
    ['with a member below the default', 1000, 1000],
  ];
  it.each(CASES)(
    '%s: the limit passes, one byte more does not',
    async (_n, limit, member) => {
      const within = [
        'x'.repeat(limit),
        `${'x'.repeat(limit - 2)}é`,
        utf8(`${'x'.repeat(limit - 2)}é`),
      ];
      const over = [
        'x'.repeat(limit + 1),
        `${'x'.repeat(limit - 1)}é`,
        utf8(`${'x'.repeat(limit - 1)}é`),
      ];
      for (const body of within) expect((await send(body, member)).status).toBe(200);
      const calls = await readFakeEgress(dir);
      expect(calls).toHaveLength(within.length);
      // A large body is written whole, with the policy it went out under.
      calls.forEach((call, i) => {
        const body = within[i] as string | Uint8Array;
        const text = typeof body === 'string' ? body : Buffer.from(body).toString('utf8');
        expect(call.request.body === text).toBe(true);
        expect(call.policy.maxRequestBytes).toBe(member);
      });

      for (const body of over) {
        const error = await send(body, member).then(
          () => null,
          (e: unknown) => e,
        );
        expect(error).toBeInstanceOf(EgressError);
        expect((error as EgressError).code).toBe('body_too_large');
      }
      // A refused request left no call behind.
      expect(await readFakeEgress(dir)).toHaveLength(within.length);
    },
    30_000,
  );

  it('refuses a member the gate refuses, and writes nothing', async () => {
    for (const bad of [0, -1, 1.5, Number.NaN, Number.POSITIVE_INFINITY, CEILING + 1]) {
      await expect(send('x', bad)).rejects.toThrow(TypeError);
    }
    await expect(send('x', '10' as unknown as number)).rejects.toThrow(TypeError);
    expect(await readFakeEgress(dir)).toEqual([]);
  });
});

describe('the policies of the server', () => {
  const client = { id: 'client-id', secret: 'client-secret' };
  const redirectUri = 'https://app.example.com/api/connections/oauth/callback';
  const code: TokenGrant = {
    type: 'authorization_code',
    code: 'code',
    verifier: 'v'.repeat(43),
    redirectUri,
  };

  it('no policy of a registered connector has the member', () => {
    expect(BUILT_IN.length).toBeGreaterThanOrEqual(8);
    for (const def of BUILT_IN) {
      const policy = policyFor(def, { baseUrl: `https://${HOST}/v1` });
      expect(policy, def.key).not.toHaveProperty('maxRequestBytes');
    }
  });

  it('no policy of a token or revocation request has the member', () => {
    const withOAuth = BUILT_IN.filter((def) => def.oauth !== undefined);
    expect(withOAuth.length).toBeGreaterThanOrEqual(5);
    let refreshes = 0;
    for (const def of withOAuth) {
      const first: TokenGrant = def.oauth?.flow === 'code' ? code : { type: 'client_credentials' };
      expect(tokenRequest(def, client, first).policy, def.key).not.toHaveProperty(
        'maxRequestBytes',
      );
      // TikTok exchanges a code only: it has no refresh grant.
      if (def.key !== 'tiktok_ads' && def.oauth?.flow === 'code') {
        const grant: TokenGrant = { type: 'refresh_token', refreshToken: 'refresh' };
        expect(tokenRequest(def, client, grant).policy, def.key).not.toHaveProperty(
          'maxRequestBytes',
        );
        refreshes++;
      }
      if (def.oauth?.revokeUrl !== undefined) {
        const { policy } = revokeRequest(def, client, 'token', 'access_token');
        expect(policy, def.key).not.toHaveProperty('maxRequestBytes');
      }
    }
    expect(refreshes).toBeGreaterThan(0);
  });
});

// What `callConnector` does with a member a connector's `build` returns: it spreads the
// operation's policy (only hosts and ports are its own), so the member reaches the gate. What
// keeps it out of connectors is the source test below.
describe('a connector operation whose build asks for a larger body', () => {
  const tag = newId().replaceAll('-', '').slice(-12);
  const connectionId = newId();
  let server: TestServer;
  let db: TenantDb;
  let actor: Actor;

  beforeAll(async () => {
    defineConnector({
      key: 'tadhs11_large',
      feature: 'connectors.http',
      nameKey: 'connectors:tadhs11.name',
      hosts: { fixed: [HOST] },
      settings: [],
      secrets: [],
      operations: ['plain', 'large'].map((key) => ({
        key,
        labelKey: `connectors:tadhs11.${key}`,
        input: [],
        output: [],
        build: () => ({
          method: 'POST' as const,
          url: `https://${HOST}/upload`,
          body: 'x'.repeat(DEFAULT + 1),
          ...(key === 'large' ? { policy: { maxRequestBytes: CEILING } } : {}),
        }),
        read: () => ({}),
      })),
    });
    server = await startTestServer(() => ({ status: 200, body: 'ok' }));
    setEgressForTests(
      createTestEgress({
        resolve: { [HOST]: ['127.0.0.1'] },
        allowAddresses: ['127.0.0.1'],
        connect: { [HOST]: { address: '127.0.0.1', port: server.port } },
      }),
    );
    const owner = `owner${tag}@example.test`;
    const tenant = await seedTenant({
      subdomain: `big${tag}`,
      plan: `plan${tag}`,
      users: [owner],
    });
    db = getTenantDb(tenant.tenantId);
    actor = { userId: tenant.users[owner] ?? null, staffId: null, requestId: `req-${tag}` };
    await createConnection(
      db,
      actor,
      {
        id: connectionId,
        key: `large_${tag}`,
        name: 'Large body',
        connector: 'tadhs11_large',
        settings: {},
      },
      { features: ['connectors.http'] },
    );
  }, 60_000);
  afterAll(async () => {
    setEgressForTests(null);
    await server.close();
  });

  const call = (operation: string) =>
    callConnector(db, actor, {
      connectionId,
      operation,
      input: {},
      source: 'test',
      features: ['connectors.http'],
    });

  it('is passed to the gate; without it the same body is body_too_large', async () => {
    expect(await call('plain')).toMatchObject({ ok: false, code: 'body_too_large' });
    expect(server.requests).toHaveLength(0);
    expect(await call('large')).toMatchObject({ ok: true, status: 200 });
    expect(server.requests.map((r) => r.body.length)).toEqual([DEFAULT + 1]);
  });
});

// ---------- only the advertising transport may name the member ----------

const MEMBER = 'maxRequestBytes';
const SRC = fileURLToPath(new URL('../../src', import.meta.url));
const mayName = (file: string) => file.startsWith('advertising/') || file === 'adapters/egress.ts';

const SOURCE = /\.[cm]?[jt]sx?$/;

/** Every source file under `root` (`.tsx` too), as a path from it, and those naming the member. */
function scan(root: string): { files: string[]; naming: string[]; offenders: string[] } {
  const files = readdirSync(root, { recursive: true, encoding: 'utf8' })
    .map((file) => file.replaceAll('\\', '/'))
    .filter((file) => SOURCE.test(file))
    .sort();
  const naming = files.filter((file) => readFileSync(join(root, file), 'utf8').includes(MEMBER));
  return { files, naming, offenders: naming.filter((file) => !mayName(file)) };
}

describe('the sources of packages/server', () => {
  it('name maxRequestBytes only under advertising/ and in adapters/egress.ts', () => {
    const { files, naming, offenders } = scan(SRC);
    expect(files.length).toBeGreaterThan(200);
    expect(files).toContain('connectors/call.ts');
    expect(files.some((file) => file.endsWith('.tsx'))).toBe(true);
    // The search finds the member where it is allowed to be.
    expect(naming).toContain('adapters/egress.ts');
    expect(offenders).toEqual([]);
  });

  it('the search fails for every other file', () => {
    const root = mkdtempSync(join(tmpdir(), 'erp-source-scan-'));
    const write = (file: string, text: string) => {
      mkdirSync(dirname(join(root, file)), { recursive: true });
      writeFileSync(join(root, file), text, 'utf8');
    };
    try {
      const planted = [
        'adapters/egress-copy.ts',
        'app.ts',
        'connectors/advertising/nested.ts',
        'connectors/types/meta-ads.ts',
        'print/page.tsx',
        'routes/advertising.ts',
      ];
      for (const file of planted) write(file, `export const p = { ${MEMBER}: 1 };\n`);
      write('advertising/transport/wire.ts', `export const p = { ${MEMBER}: 1 };\n`);
      write('adapters/egress.ts', `// ${MEMBER}\n`);
      write('connectors/clean.ts', 'export const p = {};\n');
      expect(scan(root).offenders).toEqual(planted);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });
});
