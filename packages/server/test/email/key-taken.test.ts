// What a key the provider already holds means, and a provider call that never answers (TAS5S06a),
// against a local stub that keeps key and payload as Resend does: the same payload answers the
// first id again, another payload answers 409 `invalid_idempotent_request`, and a call beside a
// running one answers 409 `concurrent_idempotent_requests`.
import { createServer, type Server, type ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';
import { newId } from '@erp/db/id';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { EmailSendError, resendEmailProvider, sendEmail } from '../../src/adapters/index.ts';
import {
  address,
  content,
  dropTenant,
  freshEnv,
  messageRows,
  restoreEnv,
  tenant,
  usageSpy,
} from './tenant-support.ts';

/** One request that reached the stub. */
interface Arrived {
  key: string;
  payload: string;
}
/** Answers a request in the place of the stub's own rules. */
type Answer = (res: ServerResponse, request: Arrived) => void;

const conflict =
  (body: string): Answer =>
  (res) => {
    res.writeHead(409, { 'content-type': 'application/json' });
    res.end(body);
  };
const named = (name: unknown): Answer =>
  conflict(JSON.stringify({ statusCode: 409, name, message: 'secret-provider-text' }));

/** The keys the stub holds, each with its payload and the id it answered. */
const held = new Map<string, { payload: string; id: string }>();
const running = new Set<string>();
let arrived: Arrived[] = [];
let override: Answer | null = null;

const keeping: Answer = (res, { key, payload }) => {
  if (running.has(key)) return named('concurrent_idempotent_requests')(res, { key, payload });
  const known = held.get(key);
  if (known && known.payload !== payload) {
    return named('invalid_idempotent_request')(res, { key, payload });
  }
  const id = known?.id ?? `re_${newId()}`;
  held.set(key, { payload, id });
  res.writeHead(200, { 'content-type': 'application/json' });
  res.end(JSON.stringify({ id }));
};

const realFetch = globalThis.fetch;
let server: Server;
let baseUrl: string;
let a: { tenantId: string; subdomain: string };

beforeAll(async () => {
  a = await tenant('keyt');
  server = createServer((req, res) => {
    const chunks: Buffer[] = [];
    req.on('data', (chunk: Buffer) => chunks.push(chunk));
    req.on('end', () => {
      const request = {
        key: String(req.headers['idempotency-key']),
        payload: Buffer.concat(chunks).toString('utf8'),
      };
      arrived.push(request);
      (override ?? keeping)(res, request);
    });
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
}, 60_000);
afterAll(async () => {
  await new Promise<void>((resolve) => {
    server.close(() => resolve());
    server.closeAllConnections();
  });
  await dropTenant(a?.tenantId);
});
beforeEach(async () => {
  await freshEnv();
  held.clear();
  running.clear();
  arrived = [];
  override = null;
  vi.stubEnv('RESEND_API_KEY', 're_test_key');
  vi.stubGlobal('fetch', (url: string, init: RequestInit) =>
    realFetch(url.replace('https://api.resend.com', baseUrl), init),
  );
});
afterEach(restoreEnv);

const mail = () => ({
  ...content(address()),
  tenant: { id: a.tenantId, audience: 'external' as const, kind: 'screen.share' },
  idempotencyKey: `share:${newId()}`,
  messageId: newId(),
});
type Mail = ReturnType<typeof mail>;
const rowsOf = async (m: Mail) =>
  (await messageRows(a.tenantId)).filter((r) => r.idempotency_key === m.idempotencyKey);
const failure = (work: Promise<unknown>) =>
  work.then(
    () => {
      throw new Error('the send did not fail');
    },
    (e: unknown) => e as EmailSendError,
  );
/** An attempt of the same key that the provider took and whose process then died: no row. */
const deadAttempt = (m: Mail) =>
  held.set(`${a.tenantId}:${m.idempotencyKey}`, { payload: 'the payload of before', id: 're_1' });

describe('a key the provider holds', () => {
  it('used with another payload: told as other_payload, transient, no row, not counted', async () => {
    const m = mail();
    deadAttempt(m);
    const usage = usageSpy();
    const error = await failure(sendEmail(m, { usage }));
    expect(error).toBeInstanceOf(EmailSendError);
    expect(error).toMatchObject({
      transient: true,
      code: 'provider_409',
      keyConflict: 'other_payload',
      message: 'email: Resend answered 409',
    });
    expect(await rowsOf(m)).toEqual([]);
    expect(usage).not.toHaveBeenCalled();
  });

  it('with a call under way: told as in_flight, also with the option transient and no row', async () => {
    const m = mail();
    running.add(`${a.tenantId}:${m.idempotencyKey}`);
    const usage = usageSpy();
    for (const option of [{}, { keyTaken: 'sent' as const }]) {
      expect(await failure(sendEmail({ ...m, ...option }, { usage }))).toMatchObject({
        transient: true,
        code: 'provider_409',
        keyConflict: 'in_flight',
      });
    }
    expect(await rowsOf(m)).toEqual([]);
    expect(usage).not.toHaveBeenCalled();
  });

  it.each([
    ['no name', conflict('{"message":"no"}')],
    ['a name nobody knows', named('another_conflict')],
    ['a name that is not text', named(['invalid_idempotent_request'])],
    ['no JSON', conflict('<html>invalid_idempotent_request</html>')],
    ['JSON null', conflict('null')],
    ['no body', conflict('')],
  ])('%s: no conflict is told, and the option changes nothing', async (_name, answer) => {
    override = answer;
    const m = mail();
    const error = await failure(sendEmail({ ...m, keyTaken: 'sent' }));
    expect(error).toMatchObject({ transient: true, code: 'provider_409' });
    expect(error.keyConflict).toBeUndefined();
    expect(await rowsOf(m)).toEqual([]);
  });

  it('a body of 1 MB is not read to its end, and tells nothing', async () => {
    const body = JSON.stringify({
      name: 'invalid_idempotent_request',
      message: 'x'.repeat(1024 * 1024),
    });
    let read = 0;
    const pieces = Buffer.from(body);
    // One kilobyte per read, so the count is what the driver asked for.
    const stream = new ReadableStream<Uint8Array>(
      {
        pull(controller) {
          controller.enqueue(new Uint8Array(pieces.subarray(read, read + 1024)));
          read += 1024;
        },
      },
      { highWaterMark: 0 },
    );
    const provider = resendEmailProvider({
      apiKey: 're_test_key',
      fetch: async () => new Response(stream, { status: 409 }),
    });
    const { from, to, subject, html, text } = { from: 'a@example.test', ...content(address()) };
    const error = await failure(
      provider.send({ from, to, subject, html, text, headers: {}, idempotencyKey: 'k', tags: {} }),
    );
    expect(error).toMatchObject({ status: 409, keyConflict: undefined });
    expect(read).toBeLessThanOrEqual(5 * 1024);
    // The same over the wire, with the option.
    override = conflict(body);
    const m = mail();
    expect((await failure(sendEmail({ ...m, keyTaken: 'sent' }))).keyConflict).toBeUndefined();
    expect(await rowsOf(m)).toEqual([]);
  });

  it('a 409 whose body never ends holds no caller up', async () => {
    override = (res) => {
      res.writeHead(409, { 'content-type': 'application/json' });
      res.write('{"name":');
    };
    const error = await failure(sendEmail(mail()));
    expect(error).toMatchObject({ transient: true, code: 'provider_409' });
    expect(error.keyConflict).toBeUndefined();
  }, 20_000);

  it('nothing of the body is logged or kept in the error', async () => {
    const logs = (['log', 'info', 'warn', 'error'] as const).map((level) =>
      vi.spyOn(console, level).mockImplementation(() => {}),
    );
    const m = mail();
    deadAttempt(m);
    const error = await failure(sendEmail(m));
    const cause = error.cause as Error;
    const kept = [error, cause].flatMap((e) => [
      e.message,
      e.stack,
      ...Object.values(e).map(String),
    ]);
    expect(kept.join('\n')).not.toContain('secret-provider-text');
    expect(JSON.stringify(logs.flatMap((l) => l.mock.calls))).not.toContain('secret-provider-text');
  });

  it('with the option: one sent row without a provider id, counted once, and a repeat answers it', async () => {
    const m = { ...mail(), keyTaken: 'sent' as const };
    deadAttempt(m);
    const usage = usageSpy();
    const result = await sendEmail(m, { usage });
    expect(result).toEqual({ status: 'sent', messageId: m.messageId, providerId: null });
    expect(await rowsOf(m)).toEqual([
      expect.objectContaining({
        id: m.messageId,
        status: 'sent',
        provider_id: null,
        error_code: null,
        sender: 'platform@example.test',
        via: 'fallback',
      }),
    ]);
    expect(usage).toHaveBeenCalledTimes(1);
    expect(usage).toHaveBeenCalledWith([
      expect.objectContaining({ tenantId: a.tenantId, metric: 'emails_sent', value: 1 }),
    ]);
    expect(await sendEmail(m, { usage })).toEqual(result);
    expect(arrived).toHaveLength(1);
    expect(await rowsOf(m)).toHaveLength(1);
    expect(usage).toHaveBeenCalledTimes(1);
  });

  it('with the option: an unchanged mail still answers the id of its first attempt', async () => {
    const m = { ...mail(), keyTaken: 'sent' as const };
    // The first attempt reaches the provider and dies before its answer.
    override = (res, request) => {
      held.set(request.key, { payload: request.payload, id: 're_first' });
      res.destroy();
    };
    expect(await failure(sendEmail(m))).toMatchObject({ transient: true, code: 'network_error' });
    override = null;
    expect(await sendEmail(m, { usage: usageSpy() })).toEqual({
      status: 'sent',
      messageId: m.messageId,
      providerId: 're_first',
    });
  });

  it('with the option: a row another call wrote first is the answer, and nothing is counted twice', async () => {
    const m = mail();
    const usage = usageSpy();
    let first: unknown;
    // While the second call waits for the provider, the first one of the key writes its row.
    override = (res, request) => {
      override = null;
      void sendEmail(m, { usage }).then((result) => {
        first = result;
        named('invalid_idempotent_request')(res, request);
      });
    };
    const second = await sendEmail({ ...m, messageId: newId(), keyTaken: 'sent' }, { usage });
    expect(second).toMatchObject({ status: 'sent', messageId: m.messageId });
    expect(second).toEqual(first);
    expect((second as { providerId: string | null }).providerId).toMatch(/^re_/);
    expect(await rowsOf(m)).toHaveLength(1);
    expect(usage).toHaveBeenCalledTimes(1);
  });

  it('platform mail: the conflict is told and stays a refusal, whatever the option', async () => {
    override = named('invalid_idempotent_request');
    const error = await failure(
      sendEmail({ ...content(address()), platform: true, idempotencyKey: 'k', keyTaken: 'sent' }),
    );
    expect(error).toMatchObject({
      transient: false,
      code: 'provider_409',
      keyConflict: 'other_payload',
    });
  });

  it('another status tells no conflict, whatever its body says', async () => {
    override = (res) => {
      res.writeHead(422, { 'content-type': 'application/json' });
      res.end('{"name":"invalid_idempotent_request"}');
    };
    const m = mail();
    const error = await failure(sendEmail({ ...m, keyTaken: 'sent' }));
    expect(error).toMatchObject({ transient: false, code: 'provider_422' });
    expect(error.keyConflict).toBeUndefined();
    expect(await rowsOf(m)).toEqual([expect.objectContaining({ status: 'failed' })]);
  });
});

describe('a call that never answers', () => {
  it('ends at the signal: transient network_error, no row, not counted', async () => {
    const stop = new AbortController();
    // The provider has the request and says nothing.
    override = () => stop.abort();
    const m = mail();
    const usage = usageSpy();
    const error = await failure(
      sendEmail({ ...m, signal: stop.signal, keyTaken: 'sent' }, { usage }),
    );
    expect(error).toBeInstanceOf(EmailSendError);
    expect(error).toMatchObject({ transient: true, code: 'network_error' });
    expect(error.keyConflict).toBeUndefined();
    expect(arrived).toHaveLength(1);
    expect(await rowsOf(m)).toEqual([]);
    expect(usage).not.toHaveBeenCalled();
  });

  it('ends platform mail at the signal too', async () => {
    const stop = new AbortController();
    override = () => stop.abort();
    expect(
      await failure(sendEmail({ ...content(address()), platform: true, signal: stop.signal })),
    ).toMatchObject({ transient: true, code: 'network_error' });
    expect(arrived).toHaveLength(1);
  });

  it('aborted before the call: the same error, and no call is made', async () => {
    const m = mail();
    const signal = AbortSignal.abort();
    const { to, subject, html, text } = m;
    // With the driver and with the fake, which knows no signal.
    for (const key of ['re_test_key', undefined]) {
      vi.stubEnv('RESEND_API_KEY', key);
      for (const message of [
        { ...m, signal },
        { to, subject, html, text, platform: true as const, signal },
      ]) {
        expect(await failure(sendEmail(message))).toMatchObject({
          transient: true,
          code: 'network_error',
        });
      }
    }
    expect(arrived).toEqual([]);
    expect(await rowsOf(m)).toEqual([]);
    vi.stubEnv('RESEND_API_KEY', 're_test_key');
    expect((await sendEmail(m, { usage: usageSpy() })).status).toBe('sent');
  });

  it('an answer that came is still written when the signal fires after it', async () => {
    const stop = new AbortController();
    vi.stubGlobal('fetch', async (url: string, init: RequestInit) => {
      const response = await realFetch(url.replace('https://api.resend.com', baseUrl), init);
      const body = await response.text();
      stop.abort();
      return new Response(body, { status: response.status });
    });
    const m = mail();
    const usage = usageSpy();
    const result = await sendEmail({ ...m, signal: stop.signal }, { usage });
    expect(result).toEqual({
      status: 'sent',
      messageId: m.messageId,
      providerId: held.get(`${a.tenantId}:${m.idempotencyKey}`)?.id,
    });
    expect(await rowsOf(m)).toEqual([expect.objectContaining({ status: 'sent' })]);
    expect(usage).toHaveBeenCalledTimes(1);
  });

  it('a mail the provider accepted is written although the signal cuts the body off', async () => {
    const stop = new AbortController();
    vi.stubGlobal('fetch', async (url: string, init: RequestInit) => {
      const response = await realFetch(url.replace('https://api.resend.com', baseUrl), init);
      setTimeout(() => stop.abort(), 20);
      return response;
    });
    override = (res) => {
      res.writeHead(200, { 'content-type': 'application/json' });
      res.write('{"id":');
    };
    const m = mail();
    expect(await sendEmail({ ...m, signal: stop.signal }, { usage: usageSpy() })).toEqual({
      status: 'sent',
      messageId: m.messageId,
      providerId: null,
    });
    expect(await rowsOf(m)).toEqual([expect.objectContaining({ status: 'sent' })]);
  });
});
