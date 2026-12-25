// An idempotency key that comes again with another message (part 43, TAB6S04a). A provider keeps a
// key for a day and refuses it for other words (409 `invalid_idempotent_request`), and while its
// first request still runs (409 `concurrent_idempotent_requests`). The Resend driver names the
// error; the fake refuses as Resend does; `sendEmail` takes the first for a repeat only when the
// message says that its key names the notice and the reader (`sameKeyMeansSent`, the billing
// notice), and the second for "try again". Two callers whose key names no reader, the alert and the
// notice of a deletion, never take somebody else's mail for theirs.
import { mkdtemp, readdir, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { platformApi } from '@erp/db';
import { newId } from '@erp/db/id';
import { createTestTenant, withConn } from '@erp/db/testing';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { defineAlertRule, evaluateRules } from '../../../server-admin/src/fleet/alerts.ts';
import { createAutoDeletions } from '../../../server-admin/src/lifecycle/auto.ts';
import {
  type EmailMessage,
  EmailProviderError,
  EmailSendError,
  fakeEmailProvider,
  type ProviderMessage,
  readFakeInbox,
  resendEmailProvider,
  sendEmail,
} from '../../src/adapters/index.ts';
import { findOrCreateUser } from '../../src/auth/index.ts';
import { billingNoticeMailKey, sendBillingNotice } from '../../src/jobs/billing-notice.ts';
import {
  billingUserTenant,
  dayOf,
  daysAgo,
  platformSql,
  setBilling,
} from '../billing/advance-support.ts';
import { type ResendStub, type StubAnswer, startResendStub } from './resend-stub.ts';

const USED = 'invalid_idempotent_request';
const RUNNING = 'concurrent_idempotent_requests';
const RULE = `test_${newId().replaceAll('-', '').slice(-10)}_repeat`;
const realFetch = globalThis.fetch;

let stub: ResendStub;
let dir: string;
const closed: string[] = [];

beforeAll(async () => {
  stub = await startResendStub();
});
beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), 'inbox-repeated-'));
  vi.stubEnv('FAKE_INBOX_DIR', dir);
  vi.stubEnv('RESEND_API_KEY', undefined);
  vi.stubEnv('EMAIL_FROM', 'Platform <platform@example.test>');
  stub.requests.length = 0;
});
// Undone at the top level, so the file can share its worker (UNDOABLE_REASONS of vitest.config.ts).
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});
afterAll(async () => {
  await stub.close();
  await withConn('admin', 'platform', (c) =>
    c.query('delete from platform.alerts where rule = $1', [RULE]),
  );
  await platformSql('delete from platform.tenant_operations where tenant_id = any($1::uuid[])', [
    closed,
  ]);
});

/** Resend's keys: the first answer again for the same body, a refusal for another one. */
function resendKeys(): { sent: () => number } {
  const held = new Map<string, { body: string; id: string }>();
  stub.answer(({ headers, body }): StubAnswer => {
    const key = String(headers['idempotency-key']);
    const text = JSON.stringify(body);
    const first = held.get(key);
    if (!first) {
      const id = `email_${held.size + 1}`;
      held.set(key, { body: text, id });
      return { json: { id } };
    }
    if (first.body === text) return { json: { id: first.id } };
    return { status: 409, json: { statusCode: 409, name: USED, message: `body ${text}` } };
  });
  return { sent: () => held.size };
}

const refuse = (status: number, json?: unknown) => stub.answer(() => ({ status, json }));

/** `sendEmail` through the Resend driver, whose address is the stub. */
function throughResend(): void {
  vi.stubEnv('RESEND_API_KEY', 're_test_key');
  vi.stubGlobal('fetch', (url: string, init: RequestInit) =>
    realFetch(url.replace('https://api.resend.com', stub.baseUrl), init),
  );
}

const providerMessage = (over: Partial<ProviderMessage> = {}): ProviderMessage => ({
  from: 'Acme <mail@acme.test>',
  to: 'someone@example.test',
  replyTo: 'answers@acme.test',
  subject: 'Hello',
  html: '<b>hi</b>',
  text: 'hi',
  attachments: [{ filename: 'a.pdf', contentType: 'application/pdf', content: Buffer.from('1') }],
  headers: {},
  idempotencyKey: 'key-1',
  tags: { a: '1', b: '2' },
  ...over,
});

const failureOf = async (run: Promise<unknown>): Promise<unknown> =>
  run.then(
    () => expect.unreachable('it was not refused'),
    (error: unknown) => error,
  );

const inboxFiles = async () => (await readdir(dir)).filter((n) => n.endsWith('.json'));

describe('the Resend driver', () => {
  const send = (over?: Partial<ProviderMessage>) =>
    resendEmailProvider({ apiKey: 're_test_key', baseUrl: stub.baseUrl }).send(
      providerMessage(over),
    );

  it('names the refusal of a key that was used with another message, and only names it', async () => {
    const keys = resendKeys();
    const first = await send();
    expect(await send()).toEqual(first);
    const error = await failureOf(send({ subject: 'Other words' }));
    expect(error).toBeInstanceOf(EmailProviderError);
    expect(error).toMatchObject({
      message: 'email: Resend answered 409',
      status: 409,
      reason: USED,
    });
    expect(JSON.stringify(error)).not.toContain('Other words');
    expect(keys.sent()).toBe(1);
  });

  it('names a request that still runs, and any other 409 by its own name', async () => {
    for (const name of [RUNNING, 'resource_in_use']) {
      refuse(409, { name });
      expect(await failureOf(send())).toMatchObject({ status: 409, reason: name });
    }
  });

  it('gives no reason without a readable name, or for another status', async () => {
    const bodies = [
      undefined,
      null,
      'text',
      [],
      {},
      { name: 7 },
      { name: '' },
      { name: 'Someone <a@b.test>' },
      { name: `${USED}\n` },
      { name: 'a'.repeat(61) },
    ];
    for (const json of bodies) {
      refuse(409, json);
      const error = await failureOf(send());
      expect(error).toMatchObject({ message: 'email: Resend answered 409', status: 409 });
      expect((error as EmailProviderError).reason).toBeUndefined();
    }
    for (const status of [400, 422, 429, 500]) {
      refuse(status, { name: USED });
      const error = await failureOf(send());
      expect(error).toMatchObject({ status });
      expect((error as EmailProviderError).reason).toBeUndefined();
    }
  });
});

/** Platform mail of one key, counted for a tenant. */
const mail = (to: string, over: Partial<EmailMessage> = {}): EmailMessage =>
  ({
    to,
    subject: 'Hello',
    html: '<p>Hi</p>',
    text: 'Hi',
    platform: true,
    tenantId: newId(),
    idempotencyKey: `notice:${to}`,
    ...over,
  }) as EmailMessage;

function counter() {
  const counted: string[] = [];
  return {
    counted,
    usage: async (items: { metric: string }[]) => {
      counted.push(...items.map((i) => i.metric));
    },
  };
}

describe('sendEmail', () => {
  const address = () => `${newId()}@example.test`;

  for (const driver of ['Resend', 'the fake'] as const) {
    describe(`through ${driver}`, () => {
      /** The mails that went out. */
      let sent: () => Promise<number>;
      beforeEach(() => {
        if (driver === 'the fake') {
          sent = async () => (await inboxFiles()).length;
          return;
        }
        const keys = resendKeys();
        sent = async () => keys.sent();
        throughResend();
      });

      it('with sameKeyMeansSent other words under the key are the repeat: one mail, counted once', async () => {
        const to = address();
        const { counted, usage } = counter();
        const first = await sendEmail(mail(to, { sameKeyMeansSent: true }), { usage });
        expect(first).toMatchObject({ status: 'sent', providerId: expect.any(String) });
        for (const subject of ['Other words', 'And others']) {
          expect(await sendEmail(mail(to, { subject, sameKeyMeansSent: true }), { usage })).toEqual(
            { status: 'sent', messageId: null, providerId: null },
          );
        }
        expect(await sent()).toBe(1);
        expect(counted).toEqual(['emails_sent']);
      });

      it('without it the answer stays a refusal for good', async () => {
        const to = address();
        const { counted, usage } = counter();
        await sendEmail(mail(to), { usage });
        const error = await failureOf(sendEmail(mail(to, { subject: 'Other words' }), { usage }));
        expect(error).toBeInstanceOf(EmailSendError);
        expect(error).toMatchObject({ transient: false, code: 'provider_409' });
        expect(await sent()).toBe(1);
        expect(counted).toEqual(['emails_sent']);
      });
    });
  }

  it('a first request that still runs is tried again, with and without the member', async () => {
    throughResend();
    refuse(409, { name: RUNNING });
    const { counted, usage } = counter();
    for (const over of [{}, { sameKeyMeansSent: true }] as Partial<EmailMessage>[]) {
      expect(await failureOf(sendEmail(mail(address(), over), { usage }))).toMatchObject({
        name: 'EmailSendError',
        message: 'email: Resend answered 409',
        transient: true,
        code: 'provider_409',
      });
    }
    expect(counted).toEqual([]);
  });

  it('another 409, or one without a readable body, is a refusal for good, also with the member', async () => {
    throughResend();
    for (const json of [{ name: 'resource_in_use' }, undefined, { name: `${USED} ` }]) {
      refuse(409, json);
      for (const over of [{}, { sameKeyMeansSent: true }] as Partial<EmailMessage>[]) {
        expect(await failureOf(sendEmail(mail(address(), over)))).toMatchObject({
          transient: false,
          code: 'provider_409',
        });
      }
    }
  });
});

describe('the fake', () => {
  const others: Partial<ProviderMessage>[] = [
    { from: 'Other <mail@acme.test>' },
    { to: 'other@example.test' },
    { subject: 'Other' },
    { html: '<b>other</b>' },
    { text: 'other' },
    { replyTo: undefined },
    { attachments: [] },
    { attachments: [{ filename: 'b.pdf', contentType: 'x/y', content: Buffer.from('1') }] },
    { tags: { a: '1' } },
    { tags: { a: '1', b: '3' } },
  ];

  it('refuses the key for every part of the message that differs, and keeps the first', async () => {
    const first = await fakeEmailProvider().send(providerMessage());
    const [name] = (await inboxFiles()) as [string];
    const before = await readFile(join(dir, name), 'utf8');
    for (const over of others) {
      const error = await failureOf(fakeEmailProvider().send(providerMessage(over)));
      expect(error, JSON.stringify(over)).toBeInstanceOf(EmailProviderError);
      expect(error).toMatchObject({ status: 409, reason: USED });
    }
    // Nothing is left behind, not even a temporary file.
    expect((await readdir(dir)).sort()).toEqual(['.keys', name].sort());
    expect(await readFile(join(dir, name), 'utf8')).toBe(before);
    expect(await fakeEmailProvider().send(providerMessage())).toEqual({
      providerId: first.providerId,
      repeated: true,
    });
  });

  it('takes the same message for a repeat, whatever the order of its tags and its headers', async () => {
    const first = await fakeEmailProvider().send(providerMessage());
    const again = await fakeEmailProvider().send(
      providerMessage({ tags: { b: '2', a: '1' }, headers: { 'x-other': '1' } }),
    );
    expect(again).toEqual({ providerId: first.providerId, repeated: true });
  });

  it('puts the message of a send that died back, for the same message and for another', async () => {
    for (const over of [{}, { subject: 'Other' }]) {
      const idempotencyKey = newId();
      const to = `${idempotencyKey}@example.test`;
      const files = await inboxFiles();
      const first = await fakeEmailProvider().send(providerMessage({ idempotencyKey, to }));
      const name = (await inboxFiles()).find((n) => !files.includes(n)) as string;
      await rename(join(dir, name), join(dir, `.${name}.tmp`));
      expect(await readFakeInbox(to)).toEqual([]);

      const [retry] = await Promise.allSettled([
        fakeEmailProvider().send(providerMessage({ idempotencyKey, to, ...over })),
      ]);
      if ('subject' in over) {
        expect(retry).toMatchObject({ status: 'rejected', reason: { status: 409, reason: USED } });
      } else {
        expect(retry).toMatchObject({ value: { providerId: first.providerId, repeated: true } });
      }
      expect((await readFakeInbox(to)).map((m) => [m.id, m.subject])).toEqual([
        [first.providerId, 'Hello'],
      ]);
    }
  });

  it('a marker of an older fake, which holds only an id, answers the repeat', async () => {
    await fakeEmailProvider().send(providerMessage());
    const [marker] = (await readdir(join(dir, '.keys'))) as [string];
    await rm(join(dir, '.keys', marker));
    await writeFile(join(dir, '.keys', marker), 'old-id', 'utf8');
    expect(await fakeEmailProvider().send(providerMessage({ subject: 'Other' }))).toEqual({
      providerId: 'old-id',
      repeated: true,
    });
  });
});

describe('a billing notice tried again with other words', () => {
  it('is mailed once and marked sent', async () => {
    const t = await billingUserTenant('rk');
    const since = daysAgo(0);
    await setBilling(t.tenantId, { pastDueSince: since });
    const notice = { key: `past_due:${dayOf(since)}:d0`, kind: 'payment_failed' as const };
    const real = platformApi();
    const marked: string[] = [];
    /** The first try dies before the notice is marked; the second names another day. */
    const platform = (day: string, dies: boolean) => ({
      ...real,
      billing_state: async (id: string) => ({
        ...(await real.billing_state(id)),
        restrictedAt: new Date(`${day}T00:00:00.000Z`),
      }),
      billing_notice_sent: async (_id: string, key: string) => {
        if (dies) throw new Error('the worker died');
        marked.push(key);
      },
    });
    await expect(
      sendBillingNotice(t.tenantId, notice, { platform: platform('2027-01-10', true) }),
    ).rejects.toThrow('the worker died');
    expect(marked).toEqual([]);
    expect(
      await sendBillingNotice(t.tenantId, notice, { platform: platform('2027-01-11', false) }),
    ).toEqual({ outcome: 'mailed', recipients: [t.userIds[0]] });
    expect(marked).toEqual([notice.key]);
    const inbox = await readFakeInbox(t.emails[0] as string);
    expect(inbox).toHaveLength(1);
    expect(inbox[0]?.text).toContain('2027-01-10');
    // The key names the tenant, the notice and the reader.
    expect(billingNoticeMailKey(t.tenantId, notice.key, 'u')).toBe(
      `billing-notice:${t.tenantId}:${notice.key}:u`,
    );
  });
});

describe('a key that names no reader', () => {
  /** A day later the provider has forgotten its keys. */
  const forgetKeys = () => rm(join(dir, '.keys'), { recursive: true });

  it('an alert whose addresses changed between two tries is tried again until the new one has it', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const [first, second, newcomer] = ['a', 'b', 'c'].map(
      (n) => `${n}-${newId()}@example.test`,
    ) as [string, string, string];
    const rule = defineAlertRule({
      code: RULE,
      severity: 'critical',
      subjectKind: 'platform',
      everySeconds: 60,
      params: { open: 'count' },
      evaluate: async () => [{ key: RULE, subjectId: null, params: { open: 1 } }],
    });
    let minute = 0;
    const evaluate = async (addresses: string[], send: typeof sendEmail = sendEmail) => {
      const now = new Date(Date.UTC(2026, 11, 17, 10, minute++));
      const deps = { env: { ALERT_EMAILS: addresses.join(',') }, send };
      const { emailed } = await evaluateRules({ rules: [rule], now, deps });
      const [row] = await withConn('admin', 'platform', (c) =>
        c.query<{ notified_at: Date | null }>(
          'select notified_at from platform.alerts where rule = $1',
          [RULE],
        ),
      );
      return { emailed, notified: row?.notified_at !== null };
    };
    // The second address fails, so the alert stays open for another try.
    const failing: typeof sendEmail = async (message, options) => {
      if (message.to === second) throw new Error('provider unreachable');
      return sendEmail(message, options);
    };
    expect(await evaluate([first, second], failing)).toEqual({ emailed: 1, notified: false });

    // The key of the first place went to `first`; the newcomer in that place had nothing.
    expect(await evaluate([newcomer, second])).toEqual({ emailed: 1, notified: false });
    expect(await readFakeInbox(newcomer)).toEqual([]);

    await forgetKeys();
    expect(await evaluate([newcomer, second])).toEqual({ emailed: 2, notified: true });
    expect(await readFakeInbox(newcomer)).toHaveLength(1);
    expect(await readFakeInbox(first)).toHaveLength(1);
  });

  it('a notice of a deletion whose reader changed is not marked sent', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    // More than a year ahead, so that no run of the part on the real time finds the tenant due.
    const now = new Date(Date.now() + 400 * 86_400_000);
    const { tenantId } = await createTestTenant({ status: 'closed' });
    closed.push(tenantId);
    await platformSql('update platform.tenants set closed_at = $2 where id = $1::uuid', [
      tenantId,
      new Date(now.getTime() - 23 * 86_400_000).toISOString(),
    ]);
    const readers = [`old-${newId()}@example.test`, `new-${newId()}@example.test`] as const;
    const answersFor = async (email: string) =>
      setBilling(tenantId, { billingUserId: await findOrCreateUser(email) });
    const run = async (send: typeof sendEmail = sendEmail) => {
      const { detail } = await createAutoDeletions({ send })({
        now,
        left: () => 60_000,
        cursorPrefix: 'tab6s04a',
        tenantIds: [tenantId],
      });
      const [op] = (await platformSql(
        'select notice_sent_at from platform.tenant_operations where tenant_id = $1::uuid',
        [tenantId],
      )) as { notice_sent_at: Date | null }[];
      return { detail, marked: op?.notice_sent_at !== null };
    };

    // The mail goes out to the first reader, then the run dies before it is marked.
    await answersFor(readers[0]);
    const died: typeof sendEmail = async (message, options) => {
      await sendEmail(message, options);
      throw new Error('the worker died');
    };
    expect(await run(died)).toMatchObject({ detail: { noticesFailed: 1 }, marked: false });
    expect(await readFakeInbox(readers[0])).toHaveLength(1);

    await answersFor(readers[1]);
    expect(await run()).toMatchObject({
      detail: { noticesSent: 0, noticesFailed: 1 },
      marked: false,
    });
    expect(await readFakeInbox(readers[1])).toEqual([]);

    await forgetKeys();
    expect(await run()).toMatchObject({ detail: { noticesSent: 1 }, marked: true });
    expect(await readFakeInbox(readers[1])).toHaveLength(1);
  });
});
