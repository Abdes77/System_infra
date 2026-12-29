// What the request alone proves to reduce spending (`reduces.ts`, step TADHS16e). The door with it, at
// the billing stages of a real workspace, is in `send-wire.test.ts` and `managed.test.ts`.
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { closeConnections } from '@erp/db/testing';
import { afterAll, describe, expect, it, vi } from 'vitest';
import type { BuiltAdsPlatform } from '../../../src/advertising/transport/platforms.ts';
import { onlyReduces } from '../../../src/advertising/transport/reduces.ts';
import type { AdsPlatform, WireRequest } from '../../../src/advertising/transport/wire-types.ts';
import { OVERRIDE_HEADERS, RAISING, REDUCING, SAMPLES } from './requests.ts';
import { DISCOVERY_SAMPLES, PLATFORMS } from './support.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  vi.unstubAllEnvs();
  await closeConnections();
  vi.resetModules();
});

const PACKAGES = fileURLToPath(new URL('../../../../', import.meta.url));

/** Every request that the fixtures of a wire build, with the status it was asked for. */
function built(
  platform: BuiltAdsPlatform,
): { file: string; status: string; request: WireRequest }[] {
  const root = join(PACKAGES, `ads-wire-${platform}`, 'test', 'fixtures');
  // A wire that is not on this branch yet is proven here as soon as it is.
  if (!existsSync(root)) return [];
  const files = readdirSync(root, { recursive: true, encoding: 'utf8' });
  return files
    .filter((file) => /\/build[^/]*\.json$/.test(file))
    .flatMap((file) => {
      const { request, input } = JSON.parse(readFileSync(join(root, file), 'utf8'));
      // An input that the wire refuses.
      if (request === undefined) return [];
      const { json, body = json, ...rest } = request;
      // A fixture writes a long bare number as `{"$int":"..."}`; the wire sends the number.
      const bare = JSON.stringify(body)?.replace(/\{"\$int":"(\d+)"\}/g, '$1');
      const text = typeof body === 'string' ? body : bare;
      const isStatus = /(?:^|\.)setStatus\//.test(file);
      // LinkedIn removes a draft with an operation of its own, whose input has no status (TADL2 Q41.1586).
      const isDraft = platform === 'linkedin' && file.startsWith('deleteDraft/');
      const isKeyword = platform === 'google' && input?.kind === 'keyword';
      return [
        {
          file,
          status: isDraft ? 'draft' : isStatus && !isKeyword ? input.status : 'none',
          request: { headers: {}, ...rest, ...(body ? { body: text } : {}) },
        },
      ];
    });
}

describe.each(PLATFORMS)('%s', (platform) => {
  const pauses = REDUCING[platform];

  it('every plain pause and removal of the samples, and nothing else of them', () => {
    const known = new Set(pauses);
    expect(SAMPLES[platform].filter((s) => known.has(s)).length).toBeGreaterThan(1);
    for (const s of [...pauses, ...SAMPLES[platform]])
      expect(onlyReduces(platform, s.request), `${s.operation} ${String(s.request.body)}`).toBe(
        known.has(s),
      );
    for (const s of DISCOVERY_SAMPLES) expect(onlyReduces(platform, s.request)).toBe(false);
  });

  it('every pause and removal its wire really builds, and nothing else', () => {
    const requests = built(platform);
    if (['meta', 'tiktok', 'linkedin'].includes(platform))
      expect(requests.filter(({ status }) => /^(?:paused|removed)$/.test(status)).length).toBe(2);
    if (platform === 'linkedin')
      expect(requests.filter(({ status }) => status === 'draft').length).toBe(3);
    for (const { file, status, request } of requests)
      expect(onlyReduces(platform, request), file).toBe(/^(?:paused|removed|draft)$/.test(status));
  });

  it.each(RAISING[platform].map(({ what, sample }) => [what, sample] as const))(
    'not: %s',
    (_, { request }) => {
      expect(onlyReduces(platform, request)).toBe(false);
    },
  );

  it('not with an id that is written twice, in another place or in another form', () => {
    let seen = 0;
    for (const { what, request } of pauses.flatMap(({ swapped }) => swapped)) {
      // A plain foreign id, or one in a header, is the affair of the account check.
      if (/ in header /.test(what)) continue;
      if (!/repeated|override|nested|letter case|encoded|trailing/.test(what)) continue;
      seen += 1;
      expect(onlyReduces(platform, request), `${what}: ${request.url} ${request.body}`).toBe(false);
    }
    expect(seen).toBeGreaterThan(20);
  });

  it('not with another method, host, version or a header that changes the method', () => {
    for (const { request } of pauses) {
      const others: Partial<WireRequest>[] = [
        ...(['GET', 'POST', 'PUT', 'PATCH', 'DELETE'] as const)
          .filter((method) => method !== request.method)
          .map((method) => ({ method })),
        { url: request.url.replace('https://', 'http://') },
        { url: request.url.replace('https://', 'https://other.') },
        { url: request.url.replace(/\/v[\d.]+\//, '/v1/').replace('/rest/', '/v2/') },
        { url: `${request.url}#x` },
        { url: undefined as unknown as string },
        { headers: undefined as unknown as Record<string, string> },
        ...OVERRIDE_HEADERS.map((name) => ({ headers: { ...request.headers, [name]: 'POST' } })),
        ...Object.keys(request.headers).map((name) => ({
          headers: { ...request.headers, [name.toUpperCase()]: 'x', [name.toLowerCase()]: 'y' },
        })),
      ];
      for (const change of others)
        expect(
          onlyReduces(platform, { ...request, ...change }),
          `${request.method} ${request.url} ${JSON.stringify(change)}`,
        ).toBe(false);
    }
  });

  it('reads the bytes of a body as its text, and no bytes that are none', () => {
    for (const { request } of pauses) {
      if (request.body === undefined) continue;
      const bytes = Buffer.from(String(request.body));
      expect(onlyReduces(platform, { ...request, body: new Uint8Array(bytes) })).toBe(true);
      for (const body of [
        Buffer.concat([Buffer.from([0xef, 0xbb, 0xbf]), bytes]),
        Buffer.concat([bytes, Buffer.from([0xff])]),
        Buffer.from(String(request.body), 'utf16le'),
      ])
        expect(onlyReduces(platform, { ...request, body: new Uint8Array(body) })).toBe(false);
    }
  });

  it('not at another platform', () => {
    const others = [...PLATFORMS.filter((p) => p !== platform), 'amazon', 'constructor'];
    for (const { request } of pauses)
      for (const other of others)
        expect(onlyReduces(other as AdsPlatform, request), other).toBe(false);
  });
});

it('LinkedIn: the removal of a draft has no body', () => {
  const draft = REDUCING.linkedin.find(({ request }) => request.method === 'DELETE');
  if (draft === undefined) throw new Error('no draft');
  expect(onlyReduces('linkedin', draft.request)).toBe(true);
  for (const body of ['', '{}', '{"status":"ACTIVE"}'])
    expect(onlyReduces('linkedin', { ...draft.request, body })).toBe(false);
});
