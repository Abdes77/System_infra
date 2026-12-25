// The tenant path of `sendEmail` (T09CS05, design part 9, 2.24, 2.29, 2.33; KC5): every message
// sent for a tenant leaves exactly one `email_messages` row, sent or refused; a repeat of a key
// sends once and answers the first outcome; a crash between the send and the row is repaired by
// the retry with the same key; only a sent message is counted as `emails_sent`; no row, audit
// detail, outbox payload or tag holds the subject or a body.
import { getTenantDb, platformApi } from '@erp/db';
import { newId } from '@erp/db/id';
import { withConn } from '@erp/db/testing';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { EmailSendError, readFakeInbox, sendEmail } from '../../src/adapters/index.ts';
import { addressHash } from '../../src/email/hash.ts';
import { emailMessage } from '../../src/email/tenant-mail.ts';
import {
  address,
  content,
  dropTenant,
  freshEnv,
  inTenant,
  messageRows,
  restoreEnv,
  setLimits,
  suppress,
  tenant,
  usageSpy,
} from './tenant-support.ts';

// A crash between the send and the row: the next `commitChange` rejects once.
const crash = vi.hoisted(() => ({ next: false }));
vi.mock('@erp/db', async (importOriginal) => {
  const real = await importOriginal<typeof import('@erp/db')>();
  return {
    ...real,
    commitChange: ((db, change) => {
      if (crash.next) {
        crash.next = false;
        return Promise.reject(new Error('injected crash after the send'));
      }
      return real.commitChange(db, change);
    }) as typeof real.commitChange,
  };
});

let a: { tenantId: string; subdomain: string };
let held: { tenantId: string; subdomain: string };
let paused: { tenantId: string; subdomain: string };
let limited: { tenantId: string; subdomain: string };

beforeAll(async () => {
  [a, held, paused, limited] = await Promise.all([
    tenant('a'),
    tenant('held'),
    tenant('paused'),
    tenant('limited'),
  ]);
  await setLimits(held.tenantId, { 'email.external': 0 });
  await setLimits(limited.tenantId, { 'email.perDay': 0 });
  await platformApi().email_tenant_pause(paused.tenantId, 'staff');
}, 60_000);
afterAll(async () => {
  for (const t of [a, held, paused, limited]) await dropTenant(t?.tenantId);
});
beforeEach(freshEnv);
afterEach(() => {
  crash.next = false;
  restoreEnv();
});

const external = (id: string) => ({ id, audience: 'external' as const, kind: 'workflow' });
const member = (id: string) => ({ id, audience: 'member' as const, kind: 'invitation' });

const auditOf = (tenantId: string, messageId: string) =>
  inTenant(tenantId, (q) =>
    q(
      `select action, object_kind, object_id, detail, actor_user_id from tenant.audit_log
        where object_kind = 'email_message' and object_id = $1`,
      [messageId],
    ),
  );
const outboxOf = (tenantId: string, messageId: string) =>
  inTenant(tenantId, (q) =>
    q(`select topic, payload from tenant.outbox where payload->>'messageId' = $1`, [messageId]),
  );
const sendsOf = (messageId: string) =>
  withConn('migrator', 'platform', (c) =>
    c.query(`select tenant_id::text, provider_id from platform.email_sends where message_id = $1`, [
      messageId,
    ]),
  );

describe('a sent message', () => {
  it('leaves one row, its audit, outbox and email_sends rows, and counts emails_sent once', async () => {
    const to = address();
    const usage = usageSpy();
    const result = await sendEmail(
      {
        ...content(to),
        tenant: { ...external(a.tenantId), ref: { kind: 'invoice', id: 'INV-1' } },
        attachments: [
          { filename: 'a.pdf', contentType: 'application/pdf', content: new Uint8Array(3) },
          { filename: 'b.txt', contentType: 'text/plain', content: new Uint8Array(4) },
        ],
      },
      { usage },
    );
    expect(result.status).toBe('sent');
    if (result.status !== 'sent') return;
    const messageId = result.messageId as string;
    expect(messageId).toMatch(/^[0-9a-f-]{36}$/);

    const rows = await messageRows(a.tenantId);
    const row = rows.find((r) => r.id === messageId);
    expect(row).toMatchObject({
      idempotency_key: messageId,
      kind: 'workflow',
      audience: 'external',
      ref_kind: 'invoice',
      ref_id: 'INV-1',
      recipient: to,
      recipient_hash: addressHash(a.tenantId, to),
      sender: 'platform@example.test',
      via: 'fallback',
      status: 'sent',
      provider_id: result.providerId,
      error_code: null,
      attachments: 2,
      bytes: 7,
    });

    const [mail, ...more] = await readFakeInbox(to);
    expect(more).toEqual([]);
    expect(mail).toMatchObject({
      from: `"Test ${a.subdomain} via ERP" <platform@example.test>`,
      tenantId: a.tenantId,
      attachments: ['a.pdf', 'b.txt'],
    });

    expect(await auditOf(a.tenantId, messageId)).toEqual([
      expect.objectContaining({ action: 'email.send', object_id: messageId, actor_user_id: null }),
    ]);
    expect((await outboxOf(a.tenantId, messageId)).map((r) => [r.topic, r.payload])).toEqual([
      [
        'email.status',
        { messageId, status: 'sent', kind: 'workflow', ref: { kind: 'invoice', id: 'INV-1' } },
      ],
    ]);
    expect(await sendsOf(messageId)).toEqual([
      { tenant_id: a.tenantId, provider_id: result.providerId },
    ]);
    expect(usage.mock.calls.map(([batch]) => batch)).toEqual([
      [
        {
          tenantId: a.tenantId,
          day: new Date().toISOString().slice(0, 10),
          metric: 'emails_sent',
          value: 1,
        },
      ],
    ]);
    expect(await emailMessage(getTenantDb(a.tenantId), messageId)).toMatchObject({
      status: 'sent',
      sender: 'platform@example.test',
      via: 'fallback',
      recipient: to,
    });
  });

  it('keeps no subject or body in any column, audit detail or outbox payload', async () => {
    const to = address();
    const message = content(to);
    const result = await sendEmail({ ...message, tenant: member(a.tenantId) });
    const id = result.messageId as string;
    const stored = JSON.stringify([
      (await messageRows(a.tenantId)).find((r) => r.id === id),
      await auditOf(a.tenantId, id),
      await outboxOf(a.tenantId, id),
    ]);
    expect(stored).toContain(to);
    for (const secret of ['secret-subject', 'secret-html', 'secret-text', message.subject]) {
      expect(stored).not.toContain(secret);
    }
  });

  it('is counted for tenant.id even when the caller sets another tenantId', async () => {
    const usage = usageSpy();
    await sendEmail(
      { ...content(address()), tenant: member(a.tenantId), tenantId: held.tenantId },
      { usage },
    );
    expect(usage.mock.calls.map(([batch]) => batch.map((item) => item.tenantId))).toEqual([
      [a.tenantId],
    ]);
  });

  it('emailMessage answers null for an unknown or malformed id', async () => {
    expect(await emailMessage(getTenantDb(a.tenantId), newId())).toBeNull();
    expect(await emailMessage(getTenantDb(a.tenantId), 'not-an-id')).toBeNull();
  });
});

describe('refusals', () => {
  const cases: [string, () => string, (to: string) => Parameters<typeof sendEmail>[0], string][] = [
    [
      'held',
      () => held.tenantId,
      (to) => ({ ...content(to), tenant: external(held.tenantId) }),
      'held',
    ],
    [
      'paused',
      () => paused.tenantId,
      (to) => ({ ...content(to), tenant: external(paused.tenantId) }),
      'paused',
    ],
    [
      'limited',
      () => limited.tenantId,
      (to) => ({ ...content(to), tenant: external(limited.tenantId) }),
      'limited',
    ],
    [
      'an address with a space',
      () => a.tenantId,
      (to) => ({ ...content(`x ${to}`), tenant: member(a.tenantId) }),
      'invalid',
    ],
    [
      'an address with two @',
      () => a.tenantId,
      (to) => ({ ...content(`x@${to}`), tenant: member(a.tenantId) }),
      'invalid',
    ],
    [
      'an address over 254 characters',
      () => a.tenantId,
      (to) => ({ ...content(`${'x'.repeat(250)}${to}`), tenant: member(a.tenantId) }),
      'invalid',
    ],
    [
      'an address with a line break',
      () => a.tenantId,
      (to) => ({ ...content(`${to}\nBcc: y@example.test`), tenant: member(a.tenantId) }),
      'invalid',
    ],
    [
      'an address in angle brackets',
      () => a.tenantId,
      (to) => ({ ...content(`<${to}>`), tenant: member(a.tenantId) }),
      'invalid',
    ],
    [
      '11 attachments',
      () => a.tenantId,
      (to) => ({
        ...content(to),
        tenant: member(a.tenantId),
        attachments: Array.from({ length: 11 }, (_, i) => ({
          filename: `${i}.txt`,
          contentType: 'text/plain',
          content: new Uint8Array(1),
        })),
      }),
      'invalid',
    ],
    [
      'attachments over 10,485,760 bytes',
      () => a.tenantId,
      (to) => ({
        ...content(to),
        tenant: member(a.tenantId),
        attachments: [
          {
            filename: 'a.bin',
            contentType: 'application/octet-stream',
            content: new Uint8Array(10_485_760),
          },
          {
            filename: 'b.bin',
            contentType: 'application/octet-stream',
            content: new Uint8Array(1),
          },
        ],
      }),
      'invalid',
    ],
  ];

  it.each(cases)(
    '%s: one row with its status, nothing sent, no emails_sent',
    async (_what, tenantOf, make, status) => {
      const to = address();
      const usage = usageSpy();
      const log = vi.spyOn(console, 'info').mockImplementation(() => {});
      const message = make(to);
      const result = await sendEmail(message, { usage });
      expect(result.status).toBe(status);
      const rows = (await messageRows(tenantOf())).filter((r) => r.id === result.messageId);
      expect(rows).toEqual([
        expect.objectContaining({
          status,
          sender: null,
          via: null,
          provider_id: null,
          recipient: message.to,
        }),
      ]);
      expect(await readFakeInbox(to)).toEqual([]);
      expect(usage).not.toHaveBeenCalled();
      expect(
        (await outboxOf(tenantOf(), result.messageId as string)).map((r) => r.payload),
      ).toEqual([{ messageId: result.messageId, status, kind: message.tenant?.kind, ref: null }]);
      // One log line with the status, the tenant and the message id, never the address.
      const lines = log.mock.calls.map((c) => c.join(' '));
      expect(lines).toEqual([`email: ${status} tenant=${tenantOf()} message=${result.messageId}`]);
      expect(lines.join('')).not.toContain(to);
    },
  );

  it('a 10-attachment message of exactly 10,485,760 bytes is sent', async () => {
    const to = address();
    const result = await sendEmail({
      ...content(to),
      tenant: member(a.tenantId),
      attachments: Array.from({ length: 10 }, (_, i) => ({
        filename: `${i}.bin`,
        contentType: 'application/octet-stream',
        content: new Uint8Array(1_048_576),
      })),
    });
    expect(result.status).toBe('sent');
    const row = (await messageRows(a.tenantId)).find((r) => r.id === result.messageId);
    expect(row).toMatchObject({ attachments: 10, bytes: 10_485_760 });
  });

  it('suppressed: one row, nothing sent, no emails_sent', async () => {
    const to = address();
    await suppress(a.tenantId, to);
    const usage = usageSpy();
    vi.spyOn(console, 'info').mockImplementation(() => {});
    const result = await sendEmail({ ...content(to), tenant: member(a.tenantId) }, { usage });
    expect(result.status).toBe('suppressed');
    expect((await messageRows(a.tenantId)).filter((r) => r.id === result.messageId)).toHaveLength(
      1,
    );
    expect(await readFakeInbox(to)).toEqual([]);
    expect(usage).not.toHaveBeenCalled();
  });

  it('a message the table cannot hold is refused before anything is read or sent', async () => {
    const to = address();
    for (const tenantMail of [
      { ...member(a.tenantId), kind: 'Invoice' },
      { ...member(a.tenantId), ref: { kind: 'invoice', id: 'x'.repeat(101) } },
      { ...member('tenant-1') },
    ]) {
      await expect(sendEmail({ ...content(to), tenant: tenantMail })).rejects.toMatchObject({
        name: 'EmailSendError',
        transient: false,
        code: 'invalid_message',
      });
    }
    await expect(
      sendEmail({ ...content(to), tenant: member(a.tenantId), idempotencyKey: 'k'.repeat(201) }),
    ).rejects.toMatchObject({ code: 'invalid_message' });
    expect(await readFakeInbox(to)).toEqual([]);
  });
});

describe('a repeat of an idempotency key', () => {
  it('sends once and answers the first outcome, counted once', async () => {
    const to = address();
    const usage = usageSpy();
    const idempotencyKey = `job-${newId()}`;
    const first = await sendEmail(
      { ...content(to), tenant: member(a.tenantId), idempotencyKey },
      { usage },
    );
    const second = await sendEmail(
      { ...content(to), tenant: member(a.tenantId), idempotencyKey },
      { usage },
    );
    expect(first.status).toBe('sent');
    expect(second).toEqual(first);
    expect(await readFakeInbox(to)).toHaveLength(1);
    expect(
      (await messageRows(a.tenantId)).filter((r) => r.idempotency_key === idempotencyKey),
    ).toHaveLength(1);
    expect(usage).toHaveBeenCalledTimes(1);
  });

  it('answers a refusal again with the same message id and writes no second row', async () => {
    const idempotencyKey = `job-${newId()}`;
    vi.spyOn(console, 'info').mockImplementation(() => {});
    const message = { ...content('not an address'), tenant: member(a.tenantId), idempotencyKey };
    const first = await sendEmail(message);
    const second = await sendEmail(message);
    expect(first.status).toBe('invalid');
    expect(second).toEqual(first);
    expect(
      (await messageRows(a.tenantId)).filter((r) => r.idempotency_key === idempotencyKey),
    ).toHaveLength(1);
  });

  it('a caller key that is an id is the message id', async () => {
    const idempotencyKey = newId();
    const result = await sendEmail({
      ...content(address()),
      tenant: member(a.tenantId),
      idempotencyKey,
    });
    expect(result).toMatchObject({ status: 'sent', messageId: idempotencyKey });
  });
});

describe('a provider failure', () => {
  const failWith = (status: number) => {
    process.env.RESEND_API_KEY = 're_test_key';
    const fetchSpy = vi.fn(async () => new Response('{"message":"no"}', { status }));
    vi.stubGlobal('fetch', fetchSpy);
    return fetchSpy;
  };

  it('permanent: a failed row with its code, then a repeat rethrows without sending', async () => {
    const fetchSpy = failWith(422);
    const usage = usageSpy();
    const idempotencyKey = `job-${newId()}`;
    const message = { ...content(address()), tenant: external(a.tenantId), idempotencyKey };
    const first = await sendEmail(message, { usage }).catch((e: unknown) => e);
    expect(first).toBeInstanceOf(EmailSendError);
    expect(first).toMatchObject({ transient: false, code: 'provider_422' });
    expect(fetchSpy).toHaveBeenCalledTimes(1);
    const rows = (await messageRows(a.tenantId)).filter(
      (r) => r.idempotency_key === idempotencyKey,
    );
    expect(rows).toEqual([
      expect.objectContaining({
        status: 'failed',
        error_code: 'provider_422',
        sender: null,
        via: null,
      }),
    ]);
    const again = await sendEmail(message, { usage }).catch((e: unknown) => e);
    expect(again).toBeInstanceOf(EmailSendError);
    expect(again).toMatchObject({ transient: false, code: 'provider_422' });
    expect(fetchSpy).toHaveBeenCalledTimes(1);
    expect(usage).not.toHaveBeenCalled();
    expect(await outboxOf(a.tenantId, rows[0]?.id as string)).toHaveLength(1);
  });

  it('transient: thrown with no row, and the retry with the same key sends and writes one', async () => {
    failWith(503);
    const to = address();
    const idempotencyKey = `job-${newId()}`;
    const message = { ...content(to), tenant: member(a.tenantId), idempotencyKey };
    await expect(sendEmail(message)).rejects.toMatchObject({
      transient: true,
      code: 'provider_503',
    });
    expect(
      (await messageRows(a.tenantId)).filter((r) => r.idempotency_key === idempotencyKey),
    ).toEqual([]);
    vi.unstubAllGlobals();
    delete process.env.RESEND_API_KEY;
    expect((await sendEmail(message)).status).toBe('sent');
    expect(await readFakeInbox(to)).toHaveLength(1);
    expect(
      (await messageRows(a.tenantId)).filter((r) => r.idempotency_key === idempotencyKey),
    ).toHaveLength(1);
  });
});

describe('the provider request', () => {
  it('carries the key behind the tenant id, the message id as header and tag, and no other tag', async () => {
    process.env.RESEND_API_KEY = 're_test_key';
    const calls: { headers: Record<string, string>; body: Record<string, unknown> }[] = [];
    vi.stubGlobal(
      'fetch',
      vi.fn(async (_url: string, init: { headers: Record<string, string>; body: string }) => {
        calls.push({ headers: init.headers, body: JSON.parse(init.body) });
        return new Response(JSON.stringify({ id: `re_${newId()}` }), { status: 200 });
      }),
    );
    const to = address();
    const idempotencyKey = `job:${newId()}`;
    const result = await sendEmail(
      {
        ...content(to),
        replyTo: 'reply@example.test',
        tenant: external(a.tenantId),
        idempotencyKey,
      },
      { usage: usageSpy() },
    );
    expect(result.status).toBe('sent');
    expect(calls).toHaveLength(1);
    const [call] = calls;
    expect(call?.headers['Idempotency-Key']).toBe(`${a.tenantId}:${idempotencyKey}`);
    expect(call?.body).toMatchObject({
      from: `"Test ${a.subdomain} via ERP" <platform@example.test>`,
      to: [to],
      reply_to: 'reply@example.test',
      headers: { 'x-erp-message': result.messageId },
    });
    expect(call?.body.tags).toEqual([
      { name: 'erp_tenant', value: a.tenantId },
      { name: 'erp_message', value: result.messageId },
    ]);
    // The subject and the bodies travel in their own members only.
    const { subject: _s, html: _h, text: _t, ...rest } = call?.body ?? {};
    expect(JSON.stringify([rest, call?.headers])).not.toContain('secret-');
  });
});

describe('one key in two tenants', () => {
  it("is two messages: one tenant's key never answers for another tenant's message", async () => {
    const idempotencyKey = `job:shared-${newId()}`;
    const toA = address('a');
    const toB = address('b');
    const first = await sendEmail({
      ...content(toA),
      tenant: member(a.tenantId),
      idempotencyKey,
    });
    const second = await sendEmail({
      ...content(toB),
      tenant: member(paused.tenantId),
      idempotencyKey,
    });
    expect([first.status, second.status]).toEqual(['sent', 'sent']);
    const [inA, inB] = [await readFakeInbox(toA), await readFakeInbox(toB)];
    expect(inA.map((m) => m.tenantId)).toEqual([a.tenantId]);
    expect(inB.map((m) => m.tenantId)).toEqual([paused.tenantId]);
    const rowB = (await messageRows(paused.tenantId)).find((r) => r.id === second.messageId);
    expect(rowB).toMatchObject({ status: 'sent', provider_id: inB[0]?.id, recipient: toB });
    expect(rowB?.provider_id).not.toBe(inA[0]?.id);
    expect(await sendsOf(second.messageId as string)).toEqual([
      { tenant_id: paused.tenantId, provider_id: inB[0]?.id },
    ]);
  });
});

describe('two sends of one key at once', () => {
  it('one provider message, one row, the same answer, emails_sent once', async () => {
    const to = address();
    const usage = usageSpy();
    // A job's key is an id: it is the message's id and tag too, so both sends are one payload.
    const idempotencyKey = newId();
    const message = { ...content(to), tenant: external(a.tenantId), idempotencyKey };
    const [first, second] = await Promise.all([
      sendEmail(message, { usage }),
      sendEmail(message, { usage }),
    ]);
    expect(first.status).toBe('sent');
    expect(second).toEqual(first);
    expect(await readFakeInbox(to)).toHaveLength(1);
    const rows = (await messageRows(a.tenantId)).filter(
      (r) => r.idempotency_key === idempotencyKey,
    );
    expect(rows).toEqual([expect.objectContaining({ id: first.messageId, status: 'sent' })]);
    expect(await outboxOf(a.tenantId, first.messageId as string)).toHaveLength(1);
    expect(usage).toHaveBeenCalledTimes(1);
  });

  it('with a key that is no id: one provider message and row; the other call is told to retry, and then answers it', async () => {
    // Each call has a message id of its own in the tag `erp_message`, so to the provider the second
    // is another payload under the key: 409, unless the first one's row was there before.
    const to = address();
    const usage = usageSpy();
    const idempotencyKey = `job:${newId()}`;
    const message = { ...content(to), tenant: external(a.tenantId), idempotencyKey };
    const both = await Promise.allSettled([
      sendEmail(message, { usage }),
      sendEmail(message, { usage }),
    ]);
    const answers = both.flatMap((r) => (r.status === 'fulfilled' ? [r.value] : []));
    const refusals = both.flatMap((r) => (r.status === 'rejected' ? [r.reason] : []));
    expect(answers.length).toBeGreaterThanOrEqual(1);
    for (const refusal of refusals) {
      expect(refusal).toBeInstanceOf(EmailSendError);
      expect(refusal).toMatchObject({ transient: true, code: 'provider_409' });
    }
    // The retry, like every other answer, is that of the one message sent.
    answers.push(await sendEmail(message, { usage }));
    const [sent] = answers;
    expect(sent?.status).toBe('sent');
    for (const answer of answers) expect(answer).toEqual(sent);
    expect(await readFakeInbox(to)).toHaveLength(1);
    const rows = (await messageRows(a.tenantId)).filter(
      (r) => r.idempotency_key === idempotencyKey,
    );
    expect(rows).toEqual([expect.objectContaining({ id: sent?.messageId, status: 'sent' })]);
    expect(usage).toHaveBeenCalledTimes(1);
  });

  it('a key the provider already holds (409) is retried, never logged as failed', async () => {
    // Resend answers 409 while another request of the key is in flight: that call sends and
    // writes the row, so this one must leave no `failed` row in its way.
    process.env.RESEND_API_KEY = 're_test_key';
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response('{"name":"concurrent_idempotent_requests"}', { status: 409 })),
    );
    const to = address();
    const usage = usageSpy();
    const idempotencyKey = `job:${newId()}`;
    const message = { ...content(to), tenant: external(a.tenantId), idempotencyKey };
    const lost = await sendEmail(message, { usage }).catch((e: unknown) => e);
    expect(lost).toBeInstanceOf(EmailSendError);
    expect(lost).toMatchObject({ transient: true, code: 'provider_409' });
    expect(
      (await messageRows(a.tenantId)).filter((r) => r.idempotency_key === idempotencyKey),
    ).toEqual([]);
    expect(usage).not.toHaveBeenCalled();
    // The call that held the key finishes; the retry answers its row.
    vi.unstubAllGlobals();
    delete process.env.RESEND_API_KEY;
    const winner = await sendEmail(message, { usage });
    const retry = await sendEmail(message, { usage });
    expect(winner.status).toBe('sent');
    expect(retry).toEqual(winner);
    expect(await readFakeInbox(to)).toHaveLength(1);
    expect(usage).toHaveBeenCalledTimes(1);
  });
});

describe('text the row or the provider request cannot hold', () => {
  it('an address with a control character or that is not text is invalid, with its row', async () => {
    vi.spyOn(console, 'info').mockImplementation(() => {});
    const to = address();
    for (const [bad, stored] of [
      [`x\u0000${to}`, `x${to}`],
      [`x\u0007${to}`, `x\u0007${to}`],
      [undefined as unknown as string, ''],
    ] as const) {
      const result = await sendEmail({ ...content(bad), tenant: member(a.tenantId) });
      expect(result.status).toBe('invalid');
      const row = (await messageRows(a.tenantId)).find((r) => r.id === result.messageId);
      expect(row).toMatchObject({ status: 'invalid', recipient: stored, sender: null });
    }
    expect(await readFakeInbox(to)).toEqual([]);
    expect(await readFakeInbox(`x${to}`)).toEqual([]);
  });

  it('a reference with a control character or a key that is no header value is refused unsent', async () => {
    const to = address();
    for (const message of [
      {
        ...content(to),
        tenant: { ...member(a.tenantId), ref: { kind: 'invoice', id: 'a\u0000b' } },
      },
      { ...content(to), tenant: { ...member(a.tenantId), ref: { kind: 'in\nvoice', id: 'ab' } } },
      { ...content(to), tenant: member(a.tenantId), idempotencyKey: 'job:\u65e5\u672c' },
      { ...content(to), tenant: member(a.tenantId), idempotencyKey: 'job:1\r\nx-evil: 1' },
      { ...content(to), tenant: member(a.tenantId), idempotencyKey: 'job:\u0000' },
    ]) {
      await expect(sendEmail(message)).rejects.toMatchObject({
        name: 'EmailSendError',
        transient: false,
        code: 'invalid_message',
      });
    }
    expect(await readFakeInbox(to)).toEqual([]);
    expect((await messageRows(a.tenantId)).filter((r) => r.recipient === to)).toEqual([]);
  });
});

describe('a crash between the send and the row', () => {
  it('the retry with the same key: one provider message, one row, emails_sent once', async () => {
    const to = address();
    const usage = usageSpy();
    const idempotencyKey = newId();
    const message = { ...content(to), tenant: external(a.tenantId), idempotencyKey };
    crash.next = true;
    // Thrown as a transient EmailSendError with the crash as its cause (T09CS13): every exit of
    // the tenant path is a row or a transient error with none.
    await expect(sendEmail(message, { usage })).rejects.toMatchObject({
      name: 'EmailSendError',
      transient: true,
      code: 'unavailable',
      cause: expect.objectContaining({ message: 'injected crash after the send' }),
    });
    expect(await readFakeInbox(to)).toHaveLength(1);
    expect(
      (await messageRows(a.tenantId)).filter((r) => r.idempotency_key === idempotencyKey),
    ).toEqual([]);
    expect(usage).not.toHaveBeenCalled();

    const retry = await sendEmail(message, { usage });
    expect(retry).toMatchObject({ status: 'sent', messageId: idempotencyKey });
    const inbox = await readFakeInbox(to);
    expect(inbox).toHaveLength(1);
    expect(retry.status === 'sent' && retry.providerId).toBe(inbox[0]?.id);
    const rows = (await messageRows(a.tenantId)).filter(
      (r) => r.idempotency_key === idempotencyKey,
    );
    expect(rows).toEqual([expect.objectContaining({ status: 'sent', provider_id: inbox[0]?.id })]);
    expect(await sendsOf(idempotencyKey)).toEqual([
      { tenant_id: a.tenantId, provider_id: inbox[0]?.id },
    ]);
    expect(usage).toHaveBeenCalledTimes(1);
  });
});
