// The live check of the inbox's email channel (step TINBS08; docs/design/part-36.md 8): logs in to
// a real test mailbox over IMAP (port 993) and SMTP (port 587) through the mail socket, sends
// itself one message and reads it with one run of the email poll into a test tenant. Run with
// `pnpm test:live inbox-email`; skipped without INBOX_LIVE_IMAP_HOST, INBOX_LIVE_SMTP_HOST,
// INBOX_LIVE_USER and INBOX_LIVE_PASSWORD (and unless ERP_LIVE=1, which `pnpm test:live` sets).
// The message comes from the mailbox itself, so the poll keeps it as `skipped` (`internal`): the
// check proves the sign-ins, the sending, the reading and the cursor, not the classification.
import { writeSync } from 'node:fs';
import { commitChange } from '@erp/db';
import { newId } from '@erp/db/id';
import { closeConnections } from '@erp/db/testing';
import type { JobContext } from '@erp/jobs';
import { afterAll, describe, expect, it, vi } from 'vitest';
import { sealChannelSecrets } from '../../src/inbox/channels/secrets.ts';
import type { EmailChannelSettings } from '../../src/inbox/email/config.ts';
import { checkChannelMail, openChannelSmtp } from '../../src/inbox/email/mailbox.ts';
import { INBOX_EMAIL_POLL_JOB, pollEmail } from '../../src/inbox/email/poll.ts';
import { rawEmail } from '../inbox/email/fixtures.ts';
import { grantFeatures, type InboxTenant, inboxTenant, inChange, rows } from '../inbox/support.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  await closeConnections();
  vi.resetModules();
});

const imapHost = process.env.INBOX_LIVE_IMAP_HOST?.trim() ?? '';
const smtpHost = process.env.INBOX_LIVE_SMTP_HOST?.trim() ?? '';
const user = process.env.INBOX_LIVE_USER?.trim() ?? '';
const password = process.env.INBOX_LIVE_PASSWORD ?? '';
const ready =
  process.env.ERP_LIVE === '1' &&
  imapHost !== '' &&
  smtpHost !== '' &&
  user !== '' &&
  password !== '';

// Vitest drops console output of a file whose tests are all skipped, so the line goes to fd 1.
if (!ready) writeSync(1, 'live inbox-email: skipped\n');

const pollContext = (t: InboxTenant): JobContext => ({
  job: INBOX_EMAIL_POLL_JOB,
  tenantId: t.tenantId,
  attempt: 1,
  lastAttempt: false,
  signal: new AbortController().signal,
  remainingMs: () => 20_000,
  db: t.db,
  actor: { userId: null, staffId: null, requestId: `job:${newId()}` },
  idempotencyKey: `${INBOX_EMAIL_POLL_JOB}:${t.tenantId}:${new Date().toISOString()}`,
  commit: (change) => commitChange(t.db, change),
});

describe.skipIf(!ready)('live inbox-email', () => {
  it('logs in over IMAP and SMTP, sends itself one message and polls it once', async () => {
    const settings: EmailChannelSettings = {
      imap: { host: imapHost, port: 993, username: user },
      smtp: { host: smtpHost, port: 587, username: user },
      fromName: null,
      folder: 'INBOX',
    };
    const secrets = { imapPassword: password, smtpPassword: password };
    await checkChannelMail(settings, secrets);

    const t = await inboxTenant('inlive');
    await grantFeatures(t.tenantId, ['inbox.email']);
    const channelId = newId();
    const box = sealChannelSecrets(
      t.tenantId,
      { id: channelId, kind: 'email', externalId: user, settings },
      secrets,
    );
    await inChange(t.db, (tx) =>
      tx.query(
        `insert into tenant.inbox_channels
           (tenant_id, id, kind, name, external_id, settings, secret_box, secret_names)
         values ($1::uuid, $2::uuid, 'email', 'Live mailbox', $3, $4::jsonb, $5::jsonb,
                 array['imapPassword', 'smtpPassword'])`,
        [tx.tenantId, channelId, user, JSON.stringify(settings), JSON.stringify(box)],
      ),
    );
    // The first run places the cursor at the folder's next message.
    await pollEmail(pollContext(t));

    const messageId = `<live-${newId()}@${user.slice(user.indexOf('@') + 1)}>`;
    const smtp = await openChannelSmtp(settings, secrets);
    try {
      const sent = await smtp.send(
        { from: user, recipients: [user] },
        Buffer.from(
          rawEmail({
            from: user,
            to: user,
            subject: 'Inbox live check',
            messageId,
            date: new Date().toUTCString(),
            text: 'The live check of the inbox email poll.',
          }),
        ),
      );
      expect(sent.accepted.map((a) => a.toLowerCase())).toContain(user.toLowerCase());
    } finally {
      await smtp.close();
    }

    let found: { state: string }[] = [];
    for (let attempt = 0; attempt < 12 && found.length === 0; attempt += 1) {
      await new Promise((resolve) => setTimeout(resolve, 5_000));
      await pollEmail(pollContext(t));
      found = await rows<{ state: string }>(
        t,
        `select state from tenant.inbox_messages
          where tenant_id = $1::uuid and channel_id = $2::uuid and external_id = $3`,
        [channelId, messageId],
      );
    }
    expect(found).toHaveLength(1);
    const [channel] = await rows<{ status: string; last_error_code: string | null }>(
      t,
      'select status, last_error_code from tenant.inbox_channels where tenant_id = $1::uuid and id = $2::uuid',
      [channelId],
    );
    expect(channel).toEqual({ status: 'active', last_error_code: null });
  }, 120_000);
});
