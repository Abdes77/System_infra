// `sendEmail` with the `EmailMessage` union (design part 9, 2.23 and 4.4): platform mail goes from
// EMAIL_FROM through `emailProvider()`, a provider's refusal is an `EmailSendError` that says
// whether a retry can help, and the type cases that make TypeScript refuse a send that does not
// choose stay in place.
import { readdirSync, readFileSync } from 'node:fs';
import { mkdtemp, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { newId } from '@erp/db/id';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  EmailSendError,
  emailProvider,
  readFakeInbox,
  sendEmail,
} from '../../src/adapters/index.ts';
import { addSender, domainOf, dropTenant, messageRows, tenant } from './tenant-support.ts';

// Undone after the last case, so the file can share its worker with other files
// (UNDOABLE_REASONS of vitest.config.ts).
afterAll(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

const here = dirname(fileURLToPath(import.meta.url));
const saved = {
  RESEND_API_KEY: process.env.RESEND_API_KEY,
  FAKE_INBOX_DIR: process.env.FAKE_INBOX_DIR,
  EMAIL_FROM: process.env.EMAIL_FROM,
};

beforeEach(async () => {
  vi.stubEnv('RESEND_API_KEY', undefined);
  vi.stubEnv('FAKE_INBOX_DIR', await mkdtemp(join(tmpdir(), 'inbox-union-')));
  vi.stubEnv('EMAIL_FROM', 'Platform <platform@example.test>');
});
afterEach(() => {
  vi.unstubAllGlobals();
  for (const [name, value] of Object.entries(saved)) {
    vi.stubEnv(name, value);
  }
});

const content = (to: string) => ({ to, subject: 'Hello', html: '<p>Hi</p>', text: 'Hi' });

const failWith = (status: number) => {
  vi.stubEnv('RESEND_API_KEY', 're_test_key');
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => new Response('{"message":"no"}', { status })),
  );
};

describe('platform mail', () => {
  it('is sent from EMAIL_FROM, answers sent with no message id and lands in the inbox', async () => {
    const to = `${newId()}@example.test`;
    const result = await sendEmail({ ...content(to), platform: true });
    expect(result).toMatchObject({ status: 'sent', messageId: null });
    expect(result.status === 'sent' && typeof result.providerId).toBe('string');
    const box = await readFakeInbox(to);
    expect(box).toHaveLength(1);
    expect(box[0]).toMatchObject({
      to,
      subject: 'Hello',
      from: 'Platform <platform@example.test>',
      replyTo: null,
      attachments: [],
      tenantId: null,
    });
  });

  it('defaults to the Resend test sender without EMAIL_FROM', async () => {
    vi.stubEnv('EMAIL_FROM', undefined);
    const to = `${newId()}@example.test`;
    await sendEmail({ ...content(to), platform: true });
    expect((await readFakeInbox(to))[0]?.from).toBe('onboarding@resend.dev');
  });

  it('keeps the reply address and the attachment names in the inbox record', async () => {
    const to = `${newId()}@example.test`;
    await sendEmail({
      ...content(to),
      platform: true,
      replyTo: 'help@example.test',
      attachments: [
        { filename: 'a.pdf', contentType: 'application/pdf', content: Uint8Array.of(1, 2) },
        { filename: 'b.txt', contentType: 'text/plain', content: Uint8Array.of(3) },
      ],
    });
    const [record] = await readFakeInbox(to);
    expect(record).toMatchObject({ replyTo: 'help@example.test', attachments: ['a.pdf', 'b.txt'] });
  });

  it('sends once for one idempotency key', async () => {
    const to = `${newId()}@example.test`;
    const idempotencyKey = newId();
    const first = await sendEmail({ ...content(to), platform: true, idempotencyKey });
    const second = await sendEmail({ ...content(to), platform: true, idempotencyKey });
    expect(second).toEqual(first);
    expect(await readFakeInbox(to)).toHaveLength(1);
  });
});

describe('platform mail through Resend', () => {
  const capture = () => {
    vi.stubEnv('RESEND_API_KEY', 're_test_key');
    const fetchSpy = vi.fn(
      async (_url: string, _init: RequestInit) => new Response('{"id":"re_1"}', { status: 200 }),
    );
    vi.stubGlobal('fetch', fetchSpy);
    const sent = () =>
      fetchSpy.mock.calls.map(([url, init]) => ({
        url,
        key: (init.headers as Record<string, string>)['Idempotency-Key'],
        body: JSON.parse(String(init.body)) as Record<string, unknown>,
      }));
    return sent;
  };

  it('goes from EMAIL_FROM with the idempotency key of the caller, no tags and no headers', async () => {
    const sent = capture();
    const to = `${newId()}@example.test`;
    const result = await sendEmail({
      ...content(to),
      platform: true,
      idempotencyKey: 'key-1',
      tenantId: 'tenant-1',
    });
    expect(result).toEqual({ status: 'sent', messageId: null, providerId: 're_1' });
    expect(sent()).toHaveLength(1);
    expect(sent()[0]).toMatchObject({ url: 'https://api.resend.com/emails', key: 'key-1' });
    expect(sent()[0]?.body).toEqual({
      from: 'Platform <platform@example.test>',
      to: [to],
      subject: 'Hello',
      html: '<p>Hi</p>',
      text: 'Hi',
    });
  });

  it('gives each send without a key its own, so a second sign-in code is not deduplicated', async () => {
    const sent = capture();
    const to = `${newId()}@example.test`;
    await sendEmail({ ...content(to), platform: true });
    await sendEmail({ ...content(to), platform: true });
    const keys = sent().map((s) => s.key);
    expect(keys).toHaveLength(2);
    for (const key of keys) expect(key).toMatch(/\S{8,}/);
    expect(keys[0]).not.toBe(keys[1]);
  });
});

describe('tenant mail through the tenant path', () => {
  // Real tenants (T09CS05a): the stand-in this block pinned sent tenant mail as platform mail.
  const today = () => new Date().toISOString().slice(0, 10);
  let a: { tenantId: string; subdomain: string };
  let b: { tenantId: string; subdomain: string };

  beforeAll(async () => {
    [a, b] = await Promise.all([tenant('ua'), tenant('ub')]);
  }, 60_000);
  afterAll(async () => {
    for (const t of [a, b]) await dropTenant(t?.tenantId);
  });

  it('leaves a log row, answers its message id and goes from the fallback with the tags', async () => {
    const to = `${newId()}@example.test`;
    const day = today();
    const usage = vi.fn(async (_batch: unknown[]) => {});
    const result = await sendEmail(
      { ...content(to), tenant: { id: a.tenantId, audience: 'member', kind: 'invitation' } },
      { usage },
    );
    expect(result.status).toBe('sent');
    const messageId = result.messageId as string;
    expect(messageId).toMatch(/^[0-9a-f-]{36}$/);
    const rows = await messageRows(a.tenantId);
    expect(rows.filter((r) => r.recipient === to)).toEqual([
      expect.objectContaining({
        id: messageId,
        status: 'sent',
        kind: 'invitation',
        audience: 'member',
        via: 'fallback',
      }),
    ]);
    const box = await readFakeInbox(to);
    expect(box).toHaveLength(1);
    expect(box[0]).toMatchObject({
      from: `"Test ${a.subdomain} via ERP" <platform@example.test>`,
      tenantId: a.tenantId,
    });
    // Counted for the tenant the mail belongs to.
    expect(usage.mock.calls).toEqual([
      [[{ tenantId: a.tenantId, day, metric: 'emails_sent', value: 1 }]],
    ]);
  });

  it("goes from the tenant's own sender on its verified domain", async () => {
    const domain = `mail-${b.subdomain}.example.test`;
    await domainOf(b.tenantId, domain, 'verified');
    await addSender(b.tenantId, {
      localPart: 'hello',
      domain,
      displayName: 'Acme',
      isDefault: true,
    });
    const to = `${newId()}@example.test`;
    const result = await sendEmail(
      { ...content(to), tenant: { id: b.tenantId, audience: 'external', kind: 'workflow' } },
      { usage: vi.fn(async () => {}) },
    );
    expect(result.status).toBe('sent');
    const [record] = await readFakeInbox(to);
    expect(record).toMatchObject({ from: `"Acme" <hello@${domain}>`, tenantId: b.tenantId });
    const row = (await messageRows(b.tenantId)).find((r) => r.id === result.messageId);
    expect(row).toMatchObject({ sender: `hello@${domain}`, via: 'own' });
  });

  it('is counted once, for `tenant.id`, when the caller sets `tenantId` as well', async () => {
    const to = `${newId()}@example.test`;
    const usage = vi.fn(async (_batch: { tenantId: string }[]) => {});
    await sendEmail(
      {
        ...content(to),
        tenant: { id: a.tenantId, audience: 'member', kind: 'invitation' },
        tenantId: a.tenantId,
      },
      { usage },
    );
    await sendEmail(
      {
        ...content(to),
        tenant: { id: a.tenantId, audience: 'external', kind: 'workflow' },
        tenantId: b.tenantId,
      },
      { usage },
    );
    expect(usage.mock.calls.map(([batch]) => batch.map((item) => item.tenantId))).toEqual([
      [a.tenantId],
      [a.tenantId],
    ]);
  });
});

describe('the fake inbox reader', () => {
  it('still reads a file written before the provider: no sender, reply address or tag', async () => {
    const to = `${newId()}@example.test`;
    const before = {
      to,
      subject: 'Old',
      html: '<p>old</p>',
      text: 'old',
      tenantId: 'tenant-1',
      id: 'old-1',
      sentAt: '2026-01-01T00:00:00.000Z',
    };
    await writeFile(
      join(process.env.FAKE_INBOX_DIR as string, '1767225600000-old-1.json'),
      JSON.stringify(before),
      'utf8',
    );
    expect(await readFakeInbox(to)).toEqual([
      {
        id: 'old-1',
        to,
        subject: 'Old',
        html: '<p>old</p>',
        text: 'old',
        sentAt: '2026-01-01T00:00:00.000Z',
        from: '',
        replyTo: null,
        attachments: [],
        // The metering member of the old file is not the tag of tenant mail.
        tenantId: null,
      },
    ]);
  });

  it('reads the tag `erp_tenant` of a message as its tenantId', async () => {
    const to = `${newId()}@example.test`;
    await emailProvider().send({
      ...content(to),
      from: 'Acme <hello@acme.example.test>',
      headers: {},
      idempotencyKey: newId(),
      tags: { erp_tenant: 'tenant-1', erp_message: 'm-1' },
    });
    const [record] = await readFakeInbox(to);
    expect(record).toMatchObject({ from: 'Acme <hello@acme.example.test>', tenantId: 'tenant-1' });
  });
});

describe('a refused send', () => {
  it('a provider 500 rejects with a transient EmailSendError naming the status', async () => {
    failWith(500);
    const error = await sendEmail({ ...content(`${newId()}@example.test`), platform: true }).catch(
      (e: unknown) => e,
    );
    expect(error).toBeInstanceOf(EmailSendError);
    expect(error).toMatchObject({ transient: true, code: 'provider_500' });
    expect((error as Error).message).toMatch(/Resend answered 500/);
  });

  it('a provider 429 is transient', async () => {
    failWith(429);
    await expect(
      sendEmail({ ...content(`${newId()}@example.test`), platform: true }),
    ).rejects.toMatchObject({ transient: true, code: 'provider_429' });
  });

  it('a provider 422 rejects with a permanent EmailSendError', async () => {
    failWith(422);
    const error = await sendEmail({ ...content(`${newId()}@example.test`), platform: true }).catch(
      (e: unknown) => e,
    );
    expect(error).toBeInstanceOf(EmailSendError);
    expect(error).toMatchObject({ transient: false, code: 'provider_422' });
    expect((error as Error).message).toMatch(/Resend answered 422/);
  });

  it('a network error is transient', async () => {
    vi.stubEnv('RESEND_API_KEY', 're_test_key');
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => {
        throw new TypeError('fetch failed');
      }),
    );
    await expect(
      sendEmail({ ...content(`${newId()}@example.test`), platform: true }),
    ).rejects.toMatchObject({ name: 'EmailSendError', transient: true, code: 'network_error' });
  });
});

describe('the type cases', () => {
  it('stay in src, with one @ts-expect-error line per refused message', () => {
    const file = readFileSync(join(here, '../../src/adapters/email.type-cases.ts'), 'utf8');
    const lines = file.split('\n').filter((l) => l.trim().startsWith('// @ts-expect-error'));
    expect(lines).toHaveLength(3);
    expect(file).toContain('return sendEmail({ ...content });');
    expect(file).toContain('return sendEmail({ ...content, platform: true, tenant: member });');
    expect(file).toContain("return sendEmail({ ...content, tenant: { id: 't', kind: 'k' } });");
  });
});

describe('a message that does not choose, at run time (T09CS13)', () => {
  it('is refused before anything is sent: neither, both, or a platform member that is not true', async () => {
    const to = `${newId()}@example.test`;
    const tenantMail = { id: newId(), audience: 'member', kind: 'invitation' };
    const unchosen: unknown[] = [
      { ...content(to) },
      { ...content(to), platform: true, tenant: tenantMail },
      { ...content(to), platform: false, tenant: tenantMail },
      { ...content(to), platform: false },
      { ...content(to), platform: 'true' },
      { ...content(to), tenant: null },
      { ...content(to), tenant: null, tenantId: newId() },
    ];
    for (const message of unchosen) {
      await expect(sendEmail(message as never), JSON.stringify(message)).rejects.toMatchObject({
        name: 'EmailSendError',
        transient: false,
        code: 'invalid_message',
      });
    }
    expect(await readFakeInbox(to)).toEqual([]);
  });
});

/** The source files of the repository that may call `sendEmail` (no tests, no packages). */
function sourceFiles(dir: string): string[] {
  const out: string[] = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    // `.vercel` holds the deploy build's bundles (tools/build/functions.mjs), not sources.
    if (['node_modules', 'dist', '.vercel', 'test', 'tests', 'e2e', '.tmp'].includes(entry.name))
      continue;
    const path = join(dir, entry.name);
    if (entry.isDirectory()) out.push(...sourceFiles(path));
    else if (/\.(ts|tsx|mjs|js)$/.test(entry.name) && !/\.test\./.test(entry.name)) out.push(path);
  }
  return out;
}

/** The text of the call that starts at `open` (the index of its opening parenthesis). */
function callText(text: string, open: number): string {
  let depth = 0;
  for (let i = open; i < text.length; i++) {
    if (text[i] === '(') depth += 1;
    else if (text[i] === ')' && --depth === 0) return text.slice(open, i + 1);
  }
  return text.slice(open);
}

describe('every caller chooses (T09CS13, design 2.23)', () => {
  // Each call of `sendEmail` outside the tests, by file, with its choice. A new caller is added
  // here with its choice; platform mail goes only with a platform message (a sign-in code, an
  // alert to the tenant's own alert address, a notice of the platform's own work to the tenant's
  // admins), never with text a tenant wrote nor to a list a tenant compiled.
  const expected: Record<string, string[]> = {
    'packages/server-admin/src/auth/instance.ts': ['platform:signInCodeMessage'],
    // T05S10: the security notice "removed by support" to the person whose authenticator staff
    // removed is platform mail like the client's own notices.
    'packages/server-admin/src/procedures/signin.ts': ['platform:securityNoticeMessage'],
    // The invitation left the request for the job `auth.invitation.email` (T02A, merged later).
    // T05S07: the code call also builds the code that sets a password (`passwordCodeMessage`),
    // and the security notice about the person's own sign-in is platform mail like the codes.
    'packages/server/src/auth/instance.ts': [
      'platform:signInCodeMessage',
      'platform:securityNoticeMessage',
    ],
    // T06BS07b's signup code of a card-less trial: the sign-in code mail, to the signing-up user.
    'packages/server/src/auth/signup-code.ts': ['platform:signInCodeMessage'],
    // T01A's notices to a tenant's admins about the platform's own work: its staff signing in as a
    // user, the custom domain it hosts (merged after T09C; decided as platform mail).
    'packages/server/src/domain-events.ts': ['platform:domainNoticeMessage'],
    'packages/server/src/staff-access.ts': ['platform:staffAccessMessage'],
    // T12HS13's notice to a tenant's admins that staff made an export of its data: the platform's
    // own words about what its own staff did, as for a sign-in of support.
    'packages/server/src/export-notice.ts': ['platform:tenantExportedMessage'],
    'packages/server/src/email/daily.ts': ['platform:domainFailedMessage'],
    'packages/server/src/email/reputation.ts': ['platform:sendingPausedMessage'],
    'packages/server/src/email/settings.ts': ['tenant:member'],
    // TINB2S16's mailbox proof: the platform's own verification message (catalog text and a
    // token) to the one address an email channel claims, sent as platform mail as the brief
    // decides (`docs/HOWTO.md` "Send email"), within three daily limits and the tenant's
    // suppression list.
    'packages/server/src/inbox/channels/store.ts': ['platform:mailboxProofMessage'],
    // T06BS09's billing reminders: the owner's billing mail to the person responsible for
    // payment or the admins (docs/HOWTO.md "Send email"), platform mail counted for the tenant.
    'packages/server/src/jobs/billing-notice.ts': ['platform:billingNoticeMessage'],
    // TOF3S07: a price staff gave one company, told to the same people: the owner's billing mail too.
    'packages/server/src/jobs/billing-price-notice.ts': ['platform:priceChangeMessage'],
    'packages/server/src/jobs/invitation-email.ts': ['tenant:member'],
    // T12ES05: the notice that a verified company sign-on domain lost its verification, to the
    // tenant's admins: the platform's own notice about the tenant's setup.
    'packages/server/src/jobs/sso-domains-recheck.ts': ['platform:ssoDomainUnverifiedMessage'],
    // T12ES07a: the code that links single sign-on to a person who already has an account, to that
    // person's own address: platform mail like the other sign-in codes.
    'packages/server/src/sso/identity.ts': ['platform:ssoLinkCodeMessage'],
    // T20AS07's portal emails: the sign-in code is platform mail (a trial tenant's portal users
    // can still sign in); the invitation is tenant mail to someone outside the workspace.
    'packages/server/src/portal/emails.ts': ['platform:portalCodeMessage', 'tenant:external'],
    // T07A's notification email and daily digest to a member of the workspace (merged after T09C;
    // tenant mail, design part 9, 2.23).
    'packages/server/src/jobs/notifications-deliver.ts': ['tenant:member'],
    'packages/server/src/jobs/notifications-digest.ts': ['tenant:member'],
    // TWS9S13's notice of a payment that needs the tenant's admins, where the tenant has no
    // notification centre: the platform's own words, as its billing reminders are.
    'packages/server/src/tenant-payments/notices.ts': ['platform:paymentNoticeMessage'],
    // TWS12S02's notice that staff stopped a website or ended that, to the company's admins: the
    // platform's own service mail in every stage of the bill, as its billing reminders are.
    'packages/server/src/sites/tell-job.ts': ['platform:platformNoticeMessage'],
    // TAS5S07r's mail of a shared screen: tenant mail to addresses a member typed; each is `member`
    // or `external` by `tenantMemberByEmail`, fixed at its first claim, so the call names no literal.
    'packages/server/src/share/send.ts': ['tenant:unknown'],
    // T08ES06's email step of a workflow: tenant mail to addresses its formulas compute (part 8,
    // 2.38), so it is external.
    'packages/server/src/workflows/steps/email.ts': ['tenant:external'],
    // T09ES05's alert to a tenant's admins that a webhook was paused (design part 9, 2.19).
    'packages/server/src/webhooks/pause-alert.ts': ['tenant:member'],
  };

  it('names platform: true or a tenant with its audience in every call', () => {
    const root = join(here, '../../../..');
    const found: Record<string, string[]> = {};
    for (const top of ['packages', 'apps', 'tools']) {
      for (const file of sourceFiles(join(root, top))) {
        const name = relative(root, file);
        if (name === 'packages/server/src/adapters/email.type-cases.ts') continue;
        const text = readFileSync(file, 'utf8');
        for (const match of text.matchAll(/\bsendEmail\(/g)) {
          const lineStart = text.lastIndexOf('\n', match.index) + 1;
          const line = text.slice(lineStart, match.index).trim();
          // Comments and the definition itself are not calls.
          if (line.startsWith('//') || line.startsWith('*') || line.endsWith('function')) continue;
          const call = callText(text, (match.index as number) + 'sendEmail'.length);
          const platform = /\bplatform:\s*true\b/.test(call);
          const tenant = /\btenant:\s*\{/.test(call);
          expect(platform !== tenant, `${name}: ${call.slice(0, 200)}`).toBe(true);
          let choice: string;
          if (platform) {
            // The message builder: inside the call, or the last one just before it.
            const near = text.slice(Math.max(0, (match.index as number) - 800), match.index) + call;
            const builder = [...near.matchAll(/\b(\w+Message)\(/g)].at(-1)?.[1] ?? 'unknown';
            choice = `platform:${builder}`;
          } else {
            const audience = call.match(/audience:\s*'(member|external)'/)?.[1] ?? 'unknown';
            choice = `tenant:${audience}`;
          }
          found[name] = [...(found[name] ?? []), choice];
        }
      }
    }
    expect(found).toEqual(expected);
  });
});
