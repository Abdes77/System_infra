// @vitest-environment node
// sendEnvelope (contract section 8) against one local listener on 127.0.0.1.
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  createEnvelope,
  generateKeyPair,
  loadPrivateKey,
  loadPublicKeys,
  MAX_ANSWER_BYTES,
  RegionMessageError,
  type SendResult,
  sendEnvelope,
  verifyEnvelope,
} from '../src/index.ts';

const pair = generateKeyPair({ kid: 'na1' });
const key = loadPrivateKey(pair.privateKey);
const keys = loadPublicKeys(pair.publicKey);
const now = new Date();
const envelope = createEnvelope(
  { from: 'na', to: 'eu', kind: 'usage', tenantId: null, body: { rows: 1 } },
  now,
);
const SECRET = 'probe-secret-9f3a';
const PRIVATE_PART = pair.privateKey.split(':')[1] as string;

type Seen = { method?: string; url: string; headers: Record<string, unknown>; body: string };
const seen: Seen[] = [];
const count = (url: string) => seen.filter((x) => x.url === url).length;
let server: Server;
let base = '';

beforeAll(async () => {
  server = createServer((req, res) => {
    const url = String(req.url).split('?')[0] as string;
    if (url === '/stall') {
      res.writeHead(200, { 'content-type': 'text/plain' });
      res.write('par');
      return;
    }
    const chunks: Buffer[] = [];
    req.on('data', (c: Buffer) => chunks.push(c));
    req.on('end', () => {
      seen.push({
        method: req.method,
        url,
        headers: req.headers,
        body: Buffer.concat(chunks).toString('utf8'),
      });
      if (url === '/ok') res.end('applied');
      else if (url === '/busy') {
        res.statusCode = 503;
        res.end('busy');
      } else if (url === '/deny') {
        res.statusCode = 401;
        res.end('bad_signature');
      } else if (url === '/move') {
        res.statusCode = 307;
        res.setHeader('location', '/moved');
        res.end('moving');
      } else if (url === '/big') res.end(Buffer.alloc(MAX_ANSWER_BYTES + 1, 97));
      else if (url === '/moved') res.end('moved');
      // '/hang' never answers
    });
  });
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});

afterAll(async () => {
  server.closeAllConnections();
  await new Promise((r) => server.close(r));
});

/** A result holds neither the query nor any part of the private key. */
function clean(result: SendResult) {
  const text = JSON.stringify(result);
  expect(text).not.toContain(SECRET);
  expect(text).not.toContain(PRIVATE_PART.slice(0, 20));
  expect(text).not.toContain(PRIVATE_PART.slice(-20));
}

describe('sendEnvelope', () => {
  it('posts once and the receiver verifies it', async () => {
    const result = await sendEnvelope(`${base}/ok`, envelope, key, { timeoutMs: 5000 });
    expect(result).toEqual({ ok: true, status: 200, body: 'applied' });
    expect(count('/ok')).toBe(1);
    const got = seen.find((x) => x.url === '/ok');
    expect(got?.method).toBe('POST');
    expect(got?.headers['content-type']).toBe('application/json');
    const back = verifyEnvelope(
      got?.body ?? '',
      got?.headers['x-erp-region-signature'] as string,
      keys,
      { expectTo: 'eu', expectFrom: 'na', now },
    );
    expect(back.id).toBe(envelope.id);
  });

  it('returns 401 and 503 with their bodies, once each, without a throw', async () => {
    const busy = await sendEnvelope(`${base}/busy?token=${SECRET}`, envelope, key);
    expect(busy).toEqual({ ok: false, status: 503, body: 'busy' });
    expect(count('/busy')).toBe(1);
    clean(busy);
    const denied = await sendEnvelope(`${base}/deny?token=${SECRET}`, envelope, key);
    expect(denied).toEqual({ ok: false, status: 401, body: 'bad_signature' });
    expect(count('/deny')).toBe(1);
    clean(denied);
  });

  it('ends as timeout with no answer', async () => {
    const result = await sendEnvelope(`${base}/hang?token=${SECRET}`, envelope, key, {
      timeoutMs: 200,
    });
    expect(result).toEqual({ ok: false, status: 0, body: '', reason: 'timeout' });
    clean(result);
  });

  it('ends as timeout when the answer stalls after its head', async () => {
    const result = await sendEnvelope(`${base}/stall?token=${SECRET}`, envelope, key, {
      timeoutMs: 200,
    });
    expect(result).toEqual({ ok: false, status: 0, body: '', reason: 'timeout' });
    clean(result);
  });

  it('ends as network on a closed port', async () => {
    const closed = createServer();
    await new Promise<void>((r) => closed.listen(0, '127.0.0.1', r));
    const port = (closed.address() as AddressInfo).port;
    await new Promise((r) => closed.close(r));
    const result = await sendEnvelope(
      `http://127.0.0.1:${port}/ok?token=${SECRET}`,
      envelope,
      key,
      {
        timeoutMs: 2000,
      },
    );
    expect(result).toEqual({ ok: false, status: 0, body: '', reason: 'network' });
    clean(result);
  });

  it('does not follow a 307', async () => {
    const result = await sendEnvelope(`${base}/move?token=${SECRET}`, envelope, key);
    expect(result).toEqual({ ok: false, status: 307, body: '', reason: 'redirect' });
    clean(result);
    await new Promise((r) => setTimeout(r, 50));
    expect(count('/moved')).toBe(0);
  });

  it('refuses an answer over the cap', async () => {
    const result = await sendEnvelope(`${base}/big?token=${SECRET}`, envelope, key);
    expect(result).toEqual({ ok: false, status: 200, body: '', reason: 'too_large' });
    clean(result);
  });

  it('throws too_large for a body over 1 MiB and sends nothing', async () => {
    const before = seen.length;
    const big = { ...envelope, body: 'x'.repeat(1_048_576) };
    const error = await sendEnvelope(`${base}/ok`, big, key).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(RegionMessageError);
    expect((error as RegionMessageError).code).toBe('too_large');
    await new Promise((r) => setTimeout(r, 50));
    expect(seen.length).toBe(before);
  });

  it('throws RangeError for a timeoutMs out of range', async () => {
    for (const timeoutMs of [0, 60_001, 1.5, Number.NaN, -1]) {
      await expect(sendEnvelope(`${base}/ok`, envelope, key, { timeoutMs })).rejects.toBeInstanceOf(
        RangeError,
      );
    }
  });

  it('refuses unusable URLs as invalid_url without sending', async () => {
    const before = seen.length;
    for (const url of [
      'not a url',
      `ftp://127.0.0.1/x?token=${SECRET}`,
      `http://user:${SECRET}@127.0.0.1/`,
      `http://example.test/?token=${SECRET}`,
      'http://10.0.0.1/',
      'http://localhost.example.test/',
    ]) {
      const result = await sendEnvelope(url, envelope, key, { timeoutMs: 1000 });
      expect(result).toEqual({ ok: false, status: 0, body: '', reason: 'invalid_url' });
      clean(result);
    }
    expect(seen.length).toBe(before);
  });

  it('lets https and http of a loopback host through the URL check', async () => {
    const closed = createServer();
    await new Promise<void>((r) => closed.listen(0, '127.0.0.1', r));
    const port = (closed.address() as AddressInfo).port;
    await new Promise((r) => closed.close(r));
    const urls = [
      `https://127.0.0.1:${port}/`,
      `http://localhost:${port}/`,
      `http://LOCALHOST:${port}/`,
      `http://region.localhost:${port}/`,
      `http://127.0.0.2:${port}/`,
      `http://[::1]:${port}/`,
    ];
    const results = await Promise.all(
      urls.map((url) => sendEnvelope(url, envelope, key, { timeoutMs: 1000 })),
    );
    for (const result of results) {
      expect(result.ok).toBe(false);
      expect(['network', 'timeout']).toContain(result.reason);
    }
  });
});
