// The two emails of the portal (T20AS07, design part 20, 2.5, 2.6): the sign-in code is platform
// mail counted for the portal's own tenant only and leaves no log row; the invitation is tenant
// mail (external, kind `portal.invitation`, ref the portal user) whose row holds no subject, body
// or code.
import { fileURLToPath } from 'node:url';
import { newId } from '@erp/db/id';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { EmailSendError, readFakeInboxSince } from '../../src/adapters/email.ts';
import { sendPortalCode, sendPortalInvitation, withoutSecrets } from '../../src/portal/emails.ts';
import {
  address,
  dropTenant,
  freshEnv,
  messageRows,
  restoreEnv,
  setLimits,
  tenant,
  usageSpy,
} from '../email/tenant-support.ts';

// Undone after the last case, so the file can share its worker with other files.
afterAll(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

let a: { tenantId: string; subdomain: string };
let b: { tenantId: string; subdomain: string };
let since = 0;

beforeAll(async () => {
  [a, b] = await Promise.all([tenant('pa'), tenant('pb')]);
  // An invitation is external mail: the tenant must be allowed to send it (not in its trial).
  await setLimits(a.tenantId, { 'email.external': 100 });
}, 60_000);
afterAll(async () => {
  for (const t of [a, b]) await dropTenant(t?.tenantId);
});
beforeEach(async () => {
  await freshEnv();
  since = Date.now();
});
afterEach(restoreEnv);

describe('sendPortalCode', () => {
  it('sends the code in subject and body, names the portal and counts for the portal tenant only', async () => {
    const to = address('code');
    const usage = usageSpy();
    const result = await sendPortalCode(
      { tenantId: a.tenantId, to, code: '042917', portalName: 'Acme Customers' },
      { usage },
    );
    expect(result).toMatchObject({ status: 'sent', messageId: null });

    const [mail, ...more] = await readFakeInboxSince(to, since);
    expect(more).toEqual([]);
    expect(mail?.subject).toContain('042917');
    expect(mail?.subject).toContain('Acme Customers');
    expect(mail?.html).toContain('042917');
    expect(mail?.text).toContain('042917');
    expect(mail?.text).toContain('Acme Customers');
    expect(mail?.text).toContain('10 minutes');
    expect(mail?.tenantId).toBeNull();

    expect(usage).toHaveBeenCalledTimes(1);
    const [batch] = usage.mock.calls[0] ?? [];
    expect(batch).toEqual([
      expect.objectContaining({ tenantId: a.tenantId, metric: 'emails_sent', value: 1 }),
    ]);
    expect(JSON.stringify(usage.mock.calls)).not.toContain(b.tenantId);

    // Platform mail leaves no log row, for either tenant.
    expect(await messageRows(a.tenantId)).toEqual([]);
    expect(await messageRows(b.tenantId)).toEqual([]);
  });

  it('takes the minutes it is given, and is not held for a tenant in its trial', async () => {
    const to = address('code');
    await setLimits(b.tenantId, { 'email.external': 0 });
    const result = await sendPortalCode(
      { tenantId: b.tenantId, to, code: '111222', portalName: 'Trial portal', minutes: 15 },
      { usage: usageSpy() },
    );
    expect(result.status).toBe('sent');
    const [mail] = await readFakeInboxSince(to, since);
    expect(mail?.text).toContain('15 minutes');
  });

  it('logs no address and no code when the send fails', async () => {
    const lines: string[] = [];
    vi.spyOn(console, 'error').mockImplementation((...args: unknown[]) => {
      lines.push(args.join(' '));
    });
    // The inbox folder is a file, so the fake provider cannot write the message.
    vi.stubEnv('FAKE_INBOX_DIR', fileURLToPath(import.meta.url));
    const to = address('code');
    await expect(
      sendPortalCode(
        { tenantId: a.tenantId, to, code: '987654', portalName: 'P' },
        { usage: usageSpy() },
      ),
    ).rejects.toBeInstanceOf(EmailSendError);
    expect(lines.length).toBeGreaterThan(0);
    expect(lines.join('\n')).not.toContain('987654');
    expect(lines.join('\n')).not.toContain(to);
  });
});

describe('withoutSecrets', () => {
  it('removes a six-digit code, an address and its encoded form that scrubbing leaves', () => {
    const to = 'ann+x@example.test';
    const url = `https://acme.portal.example.test/signin#email=${encodeURIComponent(to)}`;
    const line = `failed for ${url} code 987654 to ${encodeURIComponent(to)} (${to})`;
    const out = withoutSecrets(line, [url, '987654', to, encodeURIComponent(to), '']);
    expect(out).toBe('failed for [redacted] code [redacted] to [redacted] ([redacted])');
    expect(withoutSecrets('nothing here', ['987654'])).toBe('nothing here');
  });
});

describe('sendPortalInvitation', () => {
  it('holds the link and the inviter and leaves one row of kind portal.invitation without content', async () => {
    const to = address('invite');
    const portalUserId = newId();
    const url = `https://acme.portal.example.test/signin#email=${encodeURIComponent(to)}`;
    const result = await sendPortalInvitation(
      {
        tenantId: a.tenantId,
        to,
        inviterName: 'Olga Inviter',
        portalName: 'Acme Customers',
        url,
        portalUserId,
      },
      { usage: usageSpy() },
    );
    expect(result.status).toBe('sent');
    if (result.status !== 'sent') return;

    const [mail, ...more] = await readFakeInboxSince(to, since);
    expect(more).toEqual([]);
    expect(mail?.subject).toContain('Olga Inviter');
    expect(mail?.subject).toContain('Acme Customers');
    expect(mail?.text).toContain(url);
    expect(mail?.html).toContain('Olga Inviter');
    expect(mail?.html).toContain('signin#email=');
    expect(mail?.tenantId).toBe(a.tenantId);

    const rows = await messageRows(a.tenantId);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      id: result.messageId,
      kind: 'portal.invitation',
      audience: 'external',
      ref_kind: 'portal_user',
      ref_id: portalUserId,
      status: 'sent',
    });
    const dump = JSON.stringify(rows[0]);
    for (const secret of ['Olga Inviter', 'Acme Customers', 'signin#email', 'You are invited']) {
      expect(dump).not.toContain(secret);
    }
  });

  it('is held, with its row, for a tenant that may not yet send external mail', async () => {
    await setLimits(b.tenantId, { 'email.external': 0 });
    const to = address('invite');
    const result = await sendPortalInvitation(
      {
        tenantId: b.tenantId,
        to,
        inviterName: 'Olga',
        portalName: 'Trial portal',
        url: 'https://x.portal.example.test/signin',
        portalUserId: newId(),
      },
      { usage: usageSpy() },
    );
    expect(result.status).toBe('held');
    expect(await readFakeInboxSince(to, since)).toEqual([]);
    expect((await messageRows(b.tenantId)).map((r) => r.kind)).toEqual(['portal.invitation']);
  });
});
