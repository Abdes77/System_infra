// The request-path pieces the portal API shares with the member API (T20AS03, docs/design/part-20.md
// 4.2): the bundle of the shared modules (with `allowance.ts`, T06B) holds no sign-in library and
// no `auth/`, `billing/` or `procedures/` file; `runtimeReaderWith` uses the limits function it is
// given; `TtlCache.delete` drops one entry; the helpers of `common.ts` answer the way `createApp`
// needs them; the file answer is the one the member route sends.
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';
import { Hono } from 'hono';
import { describe, expect, it } from 'vitest';
import type { StoredFile } from '../../src/adapters/files.ts';
import { ttlCache } from '../../src/middleware/cache.ts';
import {
  bodyLimitStage,
  foreignOrigin,
  originStage,
  requestIdStage,
  securityHeadersStage,
} from '../../src/middleware/common.ts';
import type { AppEnv } from '../../src/middleware/context.ts';
import { stageRefusal as stageRefusalOfRpc } from '../../src/middleware/rpc.ts';
import { stageRefusal } from '../../src/middleware/stage.ts';
import { fileAnswer } from '../../src/routes/files.ts';

const src = (name: string): string =>
  fileURLToPath(new URL(`../../src/middleware/${name}`, import.meta.url));

describe('the shared modules load no member-only code', () => {
  it('bundles common, stage, runtime and allowance without better-auth, auth/, billing/ or procedures/', async () => {
    const result = await build({
      entryPoints: [src('common.ts'), src('stage.ts'), src('runtime.ts'), src('allowance.ts')],
      bundle: true,
      write: false,
      metafile: true,
      outdir: 'out',
      platform: 'node',
      format: 'esm',
      packages: 'bundle',
      logLevel: 'silent',
    });
    const inputs = Object.keys(result.metafile.inputs);
    expect(inputs.some((f) => f.includes('/middleware/common.ts'))).toBe(true);
    expect(inputs.some((f) => f.includes('/middleware/runtime.ts'))).toBe(true);
    expect(inputs.some((f) => f.includes('/middleware/allowance.ts'))).toBe(true);
    const offending = inputs.filter(
      (f) =>
        /better-auth/.test(f) ||
        /packages\/server\/src\/(auth|billing|procedures)\//.test(f.replaceAll('\\', '/')),
    );
    expect(offending).toEqual([]);
  }, 60_000);
});

describe('stageRefusal', () => {
  it('is the same function from rpc.ts and stage.ts', () => {
    expect(stageRefusalOfRpc).toBe(stageRefusal);
    expect(stageRefusal({ effect: 'change' }, 'shut')).toBe('TENANT_LOCKED');
    expect(stageRefusal({ effect: 'read' }, 'restricted')).toBeNull();
    expect(stageRefusal({}, 'restricted')).toBe('TENANT_READ_ONLY');
    expect(stageRefusal({ lockExempt: true }, 'shut')).toBeNull();
  });
});

describe('TtlCache.delete', () => {
  it('drops one entry and leaves the others', () => {
    const cache = ttlCache<number>(1000, () => 0);
    cache.set('a', 1);
    cache.set('b', 2);
    cache.delete('a');
    cache.delete('missing');
    expect(cache.get('a')).toBeUndefined();
    expect(cache.get('b')).toBe(2);
  });
});

describe('common.ts helpers', () => {
  function appWith(
    options: {
      make?: (() => string) | undefined;
      extra?: readonly (readonly [string, string])[];
    } = {},
  ): Hono<AppEnv> {
    const app = new Hono<AppEnv>();
    app.use('/api/*', requestIdStage(options.make));
    app.use('/api/*', securityHeadersStage(options.extra));
    app.use('/api/*', originStage());
    app.use(
      '/api/*',
      bodyLimitStage((_method, path) => (path === '/api/big' ? 100 : 10)),
    );
    app.all('/api/*', async (c) => {
      await c.req.text();
      return c.text(c.get('requestId'));
    });
    return app;
  }

  it('keeps a valid sent request id, else makes one; a maker decides', async () => {
    const app = appWith();
    const kept = await app.request('https://x.test/api/a', {
      headers: { 'x-request-id': 'abcdefgh-1234' },
    });
    expect(kept.headers.get('x-request-id')).toBe('abcdefgh-1234');
    const bad = await app.request('https://x.test/api/a', { headers: { 'x-request-id': 'no' } });
    expect(bad.headers.get('x-request-id')).not.toBe('no');
    const portal = appWith({ make: () => 'p-fixed' });
    const res = await portal.request('https://x.test/api/a', {
      headers: { 'x-request-id': 'abcdefgh-1234' },
    });
    expect(res.headers.get('x-request-id')).toBe('p-fixed');
    expect(await res.text()).toBe('p-fixed');
  });

  it('adds the security headers and the extra pairs of one app', async () => {
    const res = await appWith({ extra: [['x-robots-tag', 'noindex, nofollow']] }).request(
      'https://x.test/api/a',
    );
    expect(res.headers.get('x-content-type-options')).toBe('nosniff');
    expect(res.headers.get('x-frame-options')).toBe('DENY');
    expect(res.headers.get('referrer-policy')).toBe('no-referrer');
    expect(res.headers.get('x-robots-tag')).toBe('noindex, nofollow');
  });

  it('refuses a state-changing call from a foreign origin, not a read or a same-host call', async () => {
    const app = appWith();
    const foreign = await app.request('https://x.test/api/a', {
      method: 'POST',
      headers: { origin: 'https://evil.test' },
    });
    expect(foreign.status).toBe(403);
    const same = await app.request('https://x.test:8443/api/a', {
      method: 'POST',
      headers: { origin: 'https://X.test' },
    });
    expect(same.status).toBe(200);
    const read = await app.request('https://x.test/api/a', {
      headers: { origin: 'https://evil.test' },
    });
    expect(read.status).toBe(200);
    expect(foreignOrigin('not a url', 'x.test')).toBe(true);
  });

  it('answers 413 for a body over the limit of its path', async () => {
    const app = appWith();
    const small = await app.request('https://x.test/api/a', {
      method: 'POST',
      body: 'x'.repeat(11),
    });
    expect(small.status).toBe(413);
    const big = await app.request('https://x.test/api/big', {
      method: 'POST',
      body: 'x'.repeat(11),
    });
    expect(big.status).toBe(200);
    const over = await app.request('https://x.test/api/big', {
      method: 'POST',
      body: 'x'.repeat(101),
    });
    expect(over.status).toBe(413);
  });
});

describe('fileAnswer', () => {
  it('sends the headers of the stored file', async () => {
    const file = {
      kind: 'logo',
      contentType: 'image/png',
      size: 3,
      bytes: new Uint8Array([1, 2, 3]),
    } as unknown as StoredFile;
    const res = fileAnswer(file, 'req-1');
    expect(res.status).toBe(200);
    expect(res.headers.get('content-type')).toBe('image/png');
    expect(res.headers.get('content-length')).toBe('3');
    expect(res.headers.get('cache-control')).toBe('public, max-age=300');
    expect(res.headers.get('x-content-type-options')).toBe('nosniff');
    expect(res.headers.get('x-request-id')).toBe('req-1');
    expect([...new Uint8Array(await res.arrayBuffer())]).toEqual([1, 2, 3]);
  });
});
