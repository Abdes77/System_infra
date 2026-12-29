// The id a caller gives a tenant message (TAS5S06a): it is the id of the row, of the header
// `x-erp-message` and of the tag `erp_message`, so an attempt after a killed one sends the
// provider the same bytes under the same key. A key that is itself an id still wins, an id that
// is no UUID is refused before anything is read or sent, and without one every send has a new id.
import { newId } from '@erp/db/id';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { EmailSendError, sendEmail } from '../../src/adapters/index.ts';
import { type ResendStub, startResendStub } from './resend-stub.ts';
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

// This file shares its worker's modules: it puts back what it changes (vitest.config.ts).
afterAll(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

const realFetch = globalThis.fetch;
let a: { tenantId: string; subdomain: string };
let stub: ResendStub;
/** The body of each provider request as it left, byte for byte. */
let sent: string[];

beforeAll(async () => {
  [a, stub] = await Promise.all([tenant('mid'), startResendStub()]);
}, 60_000);
afterAll(async () => {
  await stub?.close();
  await dropTenant(a?.tenantId);
});
beforeEach(async () => {
  await freshEnv();
  sent = [];
  stub.requests.length = 0;
  stub.answer(() => ({ json: { id: `re_${newId()}` } }));
  vi.stubEnv('RESEND_API_KEY', 're_test_key');
  vi.stubGlobal('fetch', (url: string, init: RequestInit) => {
    sent.push(String(init.body));
    return realFetch(url.replace('https://api.resend.com', stub.baseUrl), init);
  });
});
afterEach(restoreEnv);

const member = () => ({ id: a.tenantId, audience: 'member' as const, kind: 'invitation' });
const rowsOf = async (key: string) =>
  (await messageRows(a.tenantId)).filter((r) => r.idempotency_key === key);
/** The ids the provider was given with the nth request. */
const idsSent = (n = 0) => {
  const body = JSON.parse(sent[n] as string) as {
    headers: Record<string, string>;
    tags: { name: string; value: string }[];
  };
  return {
    header: body.headers['x-erp-message'],
    tag: body.tags.find((t) => t.name === 'erp_message')?.value,
  };
};

describe('a given message id', () => {
  it('is the id of the row, of the header and of the tag', async () => {
    const messageId = newId();
    const idempotencyKey = `share:${newId()}`;
    const result = await sendEmail(
      { ...content(address()), tenant: member(), idempotencyKey, messageId },
      { usage: usageSpy() },
    );
    expect(result).toMatchObject({ status: 'sent', messageId });
    expect(idsSent()).toEqual({ header: messageId, tag: messageId });
    expect(await rowsOf(idempotencyKey)).toEqual([
      expect.objectContaining({ id: messageId, status: 'sent' }),
    ]);
    expect(stub.requests[0]?.headers['idempotency-key']).toBe(`${a.tenantId}:${idempotencyKey}`);
  });

  it('two attempts of one mail send equal bytes under one key', async () => {
    const idempotencyKey = `share:${newId()}`;
    const message = {
      ...content(address()),
      tenant: member(),
      idempotencyKey,
      messageId: newId(),
    };
    // The first attempt ends without a row, as one that is killed after the call does.
    stub.answer(() => ({ status: 503 }));
    await expect(sendEmail(message)).rejects.toMatchObject({ transient: true });
    expect(await rowsOf(idempotencyKey)).toEqual([]);
    stub.answer(() => ({ json: { id: 're_second' } }));
    expect(await sendEmail(message, { usage: usageSpy() })).toEqual({
      status: 'sent',
      messageId: message.messageId,
      providerId: 're_second',
    });
    expect(sent).toHaveLength(2);
    expect(sent[1]).toBe(sent[0]);
    expect(stub.requests[1]?.headers['idempotency-key']).toBe(
      stub.requests[0]?.headers['idempotency-key'],
    );
  });

  it('gives way to a key that is itself an id', async () => {
    const idempotencyKey = newId();
    const result = await sendEmail(
      { ...content(address()), tenant: member(), idempotencyKey, messageId: newId() },
      { usage: usageSpy() },
    );
    expect(result).toMatchObject({ status: 'sent', messageId: idempotencyKey });
    expect(idsSent()).toEqual({ header: idempotencyKey, tag: idempotencyKey });
    expect(await rowsOf(idempotencyKey)).toEqual([expect.objectContaining({ id: idempotencyKey })]);
  });

  it('is the key of a message without one, so a repeat sends once', async () => {
    const message = { ...content(address()), tenant: member(), messageId: newId() };
    const usage = usageSpy();
    const first = await sendEmail(message, { usage });
    expect(await sendEmail(message, { usage })).toEqual(first);
    expect(first).toMatchObject({ status: 'sent', messageId: message.messageId });
    expect(sent).toHaveLength(1);
    expect(usage).toHaveBeenCalledTimes(1);
    expect(await rowsOf(message.messageId)).toHaveLength(1);
  });

  it('that a row of another key holds gives way to a new one', async () => {
    const messageId = newId();
    const keys = [`share:${newId()}`, `share:${newId()}`] as const;
    const send = (idempotencyKey: string) =>
      sendEmail(
        { ...content(address()), tenant: member(), idempotencyKey, messageId },
        { usage: usageSpy() },
      );
    expect(await send(keys[0])).toMatchObject({ status: 'sent', messageId });
    const second = await send(keys[1]);
    expect(second.status).toBe('sent');
    expect(second.messageId).not.toBe(messageId);
    expect(await rowsOf(keys[1])).toEqual([expect.objectContaining({ id: second.messageId })]);
  });

  it.each([
    ['text', 'not-an-id'],
    ['empty', ''],
    ['an id in capitals', newId().toUpperCase().replace(/^./, 'A')],
    ['an id with a line break', `${newId()}\n`],
    ['not text', 7 as unknown as string],
  ])('that is not a UUID is refused, with no call and no row: %s', async (_name, messageId) => {
    const idempotencyKey = `share:${newId()}`;
    const refused = await sendEmail({
      ...content(address()),
      tenant: member(),
      idempotencyKey,
      messageId,
    }).catch((e: unknown) => e);
    expect(refused).toBeInstanceOf(EmailSendError);
    expect(refused).toMatchObject({ transient: false, code: 'invalid_message' });
    expect(sent).toEqual([]);
    expect(await rowsOf(idempotencyKey)).toEqual([]);
  });

  it('that is absent is a new one at each attempt', async () => {
    const message = {
      ...content(address()),
      tenant: member(),
      idempotencyKey: `share:${newId()}`,
    };
    stub.answer(() => ({ status: 503 }));
    await expect(sendEmail(message)).rejects.toMatchObject({ transient: true });
    await expect(sendEmail(message)).rejects.toMatchObject({ transient: true });
    const [first, second] = [idsSent(0), idsSent(1)];
    expect(first.header).toMatch(/^[0-9a-f-]{36}$/);
    expect(first.tag).toBe(first.header);
    expect(second.header).not.toBe(first.header);
  });

  it('is not part of platform mail, which has no id', async () => {
    const messageId = newId();
    expect(await sendEmail({ ...content(address()), platform: true, messageId })).toMatchObject({
      status: 'sent',
      messageId: null,
    });
    expect(sent[0]).not.toContain(messageId);
  });
});
