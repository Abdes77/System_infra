// The mailbox ownership proof (step TINB2S16; autobuild/SPEC.md QINB.36, email part; the
// "Mailbox squatting" finding of the TINBS11 review): an email channel is written `unverified` and
// holds no route until its own poll finds, in its own mailbox, the verification message the
// platform sent to the claimed address. Over the in-memory mail transport of `mail-server.ts`
// (one mailbox per IMAP host: the address's real mailbox and a squatter's server), the platform
// mail captured by the test email provider: create sends one message and claims nothing; a second
// tenant may claim the same address and neither holds the route; the poll claims for the tenant
// whose mailbox received its token; a wrong, forged, foreign or expired token proves nothing;
// nothing of the mailbox from before the proof is staged, nor the verification message; `update`
// cannot activate and `remove` releases nothing; a new IMAP host or user needs a new proof; the
// three daily send limits; a suppressed address gets nothing.
import { commitChange, platformApi, registerPreCommitCheck } from '@erp/db';
import { newId } from '@erp/db/id';
import { closeConnections, withConn } from '@erp/db/testing';
import type { JobResult } from '@erp/jobs';
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { platformFrom } from '../../../src/adapters/email.ts';
import { addressHash } from '../../../src/email/hash.ts';
import {
  type ChannelRow,
  createChannel,
  readChannel,
  removeChannel,
  updateChannel,
  VERIFY_SENDS_PER_ADDRESS,
  VERIFY_SENDS_PER_CHANNEL,
  VERIFY_SENDS_PER_TENANT,
  verifyChannel,
} from '../../../src/inbox/channels/store.ts';
import type { EmailChannelSettings } from '../../../src/inbox/email/config.ts';
import { type MailTransport, setMailTransportForTests } from '../../../src/inbox/email/mailbox.ts';
import {
  INBOX_EMAIL_POLL_JOB,
  POLL_BATCH,
  type PollOptions,
  pollEmail,
  proveMailbox,
  verifyTokenHash,
} from '../../../src/inbox/email/poll.ts';
import {
  arrivedRaw,
  deliverVerification,
  grantFeatures,
  type InboxTenant,
  inboxTenant,
  inChange,
  rows,
  unique,
  verificationMails,
} from '../support.ts';
import { customerMail, IMAP_HOST, MAIL_PASSWORD, SMTP_HOST } from './fixtures.ts';
import { createFakeMailTransport, type FakeMailTransport } from './mail-server.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  await closeConnections();
  vi.resetModules();
});

const SQUAT_HOST = 'imap.squatter.example.test';
const actor = { userId: null, staffId: null, requestId: 'inbox-ownership-test' };
const TOKEN = /\[([A-Za-z0-9_-]{22})\]/;

/** IMAP settings of the address's real mailbox (`real`) or of a squatter's server (`squat`). */
const settingsOf = (host: string, username: string): EmailChannelSettings => ({
  imap: { host, port: 993, username },
  smtp: { host: SMTP_HOST, port: 587, username },
  fromName: null,
  folder: 'INBOX',
});

let real: FakeMailTransport;
let squat: FakeMailTransport;
/** Every route a test may have left, released after the file. */
const claimed: { tenantId: string; address: string }[] = [];

beforeEach(() => {
  real = createFakeMailTransport();
  squat = createFakeMailTransport();
  const pick = (host: string) => (host === SQUAT_HOST ? squat : real);
  const router: MailTransport = {
    openMailbox: (server, credentials) => pick(server.host).openMailbox(server, credentials),
    openSmtp: (server, credentials) => pick(server.host).openSmtp(server, credentials),
    checkSmtp: (server, credentials) => pick(server.host).checkSmtp(server, credentials),
  };
  setMailTransportForTests(router);
});

afterEach(() => {
  setMailTransportForTests(null);
});

afterAll(async () => {
  for (const c of claimed) await platformApi().inbox_route_release(c.tenantId, 'email', c.address);
});

/** Puts a message into a mailbox, as a delivery would. */
function deliver(mailbox: FakeMailTransport, raw: string): number {
  const uid = (mailbox.folder.messages.at(-1)?.uid ?? 0) + 1;
  mailbox.folder.messages.push({ uid, raw });
  return uid;
}

async function emailTenant(): Promise<InboxTenant> {
  const t = await inboxTenant('inown');
  await grantFeatures(t.tenantId, ['inbox.email']);
  return t;
}

const newAddress = () => `${unique('desk-')}@${unique('co')}.example.test`;

async function create(
  t: InboxTenant,
  address: string,
  host = IMAP_HOST,
  username = address,
): Promise<ChannelRow> {
  claimed.push({ tenantId: t.tenantId, address });
  const summary = await createChannel(t.db, actor, {
    kind: 'email',
    name: 'Front desk',
    externalId: address,
    settings: settingsOf(host, username) as unknown as Record<string, unknown>,
    secrets: { imapPassword: MAIL_PASSWORD, smtpPassword: MAIL_PASSWORD },
  });
  return (await readChannel(t.db, summary.id)) as ChannelRow;
}

const poll = (t: InboxTenant, options: PollOptions = {}): Promise<JobResult> =>
  pollEmail(
    {
      job: INBOX_EMAIL_POLL_JOB,
      tenantId: t.tenantId,
      attempt: 1,
      lastAttempt: false,
      signal: new AbortController().signal,
      remainingMs: () => 20_000,
      db: t.db,
      actor: { userId: null, staffId: null, requestId: `job:${newId()}` },
      idempotencyKey: `${INBOX_EMAIL_POLL_JOB}:${t.tenantId}:${newId()}`,
      commit: (change) => commitChange(t.db, change),
    },
    options,
  );

const route = (address: string) => platformApi().inbox_route_find('email', address);
const current = async (t: InboxTenant, id: string) => (await readChannel(t.db, id)) as ChannelRow;
const messagesOf = (t: InboxTenant, channelId: string) =>
  rows<{ external_id: string; state: string }>(
    t,
    `select external_id, state from tenant.inbox_messages
      where tenant_id = $1::uuid and channel_id = $2::uuid order by created_at, external_id`,
    [channelId],
  );
/** Makes the channel's token expire now (as 24 hours later would). */
const expire = (t: InboxTenant, id: string) =>
  inChange(t.db, (tx) =>
    tx.query(
      `update tenant.inbox_channels set verify_expires_at = now() - interval '1 second'
        where tenant_id = $1::uuid and id = $2::uuid`,
      [tx.tenantId, id],
    ),
  );
const issueCodes = (error: unknown) =>
  ((error as { issues?: { code: string }[] }).issues ?? []).map((i) => i.code);

/** The audit rows of the tenant's channel (read as the migrator: the client role cannot). */
const auditOf = (t: InboxTenant, id: string) =>
  withConn('migrator', 'tenant', async (c) => {
    await c.query('begin');
    await c.query(`select set_config('app.tenant_id', $1, true)`, [t.tenantId]);
    const found = await c.query<{ action: string; detail: unknown }>(
      `select action, detail from tenant.audit_log where tenant_id = $1::uuid and object_id = $2
        order by at, id`,
      [t.tenantId, id],
    );
    await c.query('commit');
    return found;
  });

describe('the mailbox ownership proof', () => {
  it('create writes the channel unverified, claims nothing and sends one message with a token whose hash alone is stored', async () => {
    const t = await emailTenant();
    const address = newAddress();
    const since = Date.now();
    const channel = await create(t, address);
    expect(channel.status).toBe('unverified');
    expect(await route(address)).toBeNull();

    const mails = await verificationMails(address, since);
    expect(mails).toHaveLength(1);
    const [mail] = mails;
    expect(mail?.from).toBe(platformFrom());
    expect(mail?.text).toContain(address);
    const token = TOKEN.exec(mail?.subject ?? '')?.[1] as string;
    expect(token).toMatch(/^[A-Za-z0-9_-]{22}$/);
    expect(Buffer.from(token, 'base64url')).toHaveLength(16);
    expect(channel.verifyHash).toBe(verifyTokenHash(token));
    expect(channel.verifyHash).not.toContain(token);
    const valid =
      (channel.verifyExpiresAt?.getTime() ?? 0) - (channel.verifySentAt?.getTime() ?? 0);
    expect(valid).toBe(24 * 3600_000);
    // No token (nor its hash) in an audit row.
    const audit = JSON.stringify(await auditOf(t, channel.id));
    expect(audit).not.toContain(token);
    expect(audit).not.toContain(channel.verifyHash as string);

    // Without the message in the mailbox the poll stages nothing and claims nothing.
    deliver(real, customerMail(1, new Date()).raw);
    expect(await poll(t)).toBeUndefined();
    expect(await route(address)).toBeNull();
    expect((await current(t, channel.id)).status).toBe('unverified');
    expect(await messagesOf(t, channel.id)).toEqual([]);
  });

  it('two tenants may claim one address; neither holds it until the poll finds the token, then only the tenant whose mailbox received it', async () => {
    const owner = await emailTenant();
    const squatter = await emailTenant();
    const address = newAddress();
    const since = Date.now();
    // The squatter types the address first, with a mail server of its own.
    const theirs = await create(squatter, address, SQUAT_HOST, 'anyone');
    const mine = await create(owner, address);
    expect(await route(address)).toBeNull();
    const sent = await verificationMails(address, since);
    expect(sent).toHaveLength(2);

    // Both messages go to the address, so both land in its real mailbox. The squatter's server
    // holds the owner's message too (a foreign token): it proves nothing there.
    for (const mail of sent) deliver(real, arrivedRaw(mail));
    const ownerMail = sent.find(
      (m) =>
        TOKEN.exec(m.subject)?.[1] !== undefined &&
        verifyTokenHash(TOKEN.exec(m.subject)?.[1] as string) === mine.verifyHash,
    );
    deliver(squat, arrivedRaw(ownerMail as (typeof sent)[number]));

    expect(await poll(squatter)).toBeUndefined();
    expect((await current(squatter, theirs.id)).status).toBe('unverified');
    expect(await route(address)).toBeNull();

    expect(await poll(owner)).toBeUndefined();
    expect(await current(owner, mine.id)).toMatchObject({
      status: 'active',
      verifyHash: null,
      verifySentAt: null,
      verifyExpiresAt: null,
      lastErrorCode: null,
    });
    expect(await route(address)).toEqual({ tenantId: owner.tenantId, channelId: mine.id });
    expect((await auditOf(owner, mine.id)).map((a) => a.action)).toContain('inbox.channels.verify');

    // The squatter's own token is in the owner's mailbox, never in its own: it stays unverified.
    expect(await poll(squatter)).toBeUndefined();
    expect((await current(squatter, theirs.id)).status).toBe('unverified');
    // Even holding its token now, the claim is refused: unverified, `inbox_route_taken`.
    const squatterMail = sent.find((m) => m !== ownerMail) as (typeof sent)[number];
    deliver(squat, arrivedRaw(squatterMail));
    const state = await verifyChannel(squatter.db, actor, await current(squatter, theirs.id));
    expect(state).toBe('taken');
    expect(await current(squatter, theirs.id)).toMatchObject({
      status: 'unverified',
      lastErrorCode: 'inbox_route_taken',
    });
    expect(await route(address)).toEqual({ tenantId: owner.tenantId, channelId: mine.id });
  });

  it('a wrong token, a forged sender or an expired token proves nothing; the right one later does', async () => {
    const t = await emailTenant();
    const address = newAddress();
    const since = Date.now();
    const channel = await create(t, address);
    const [mail] = await verificationMails(address, since);
    if (mail === undefined) throw new Error('no verification message');
    // A message of the platform's sender with another token, and the right token from someone
    // else.
    deliver(real, arrivedRaw(mail, { subject: `Confirm [${'A'.repeat(22)}]` }));
    deliver(real, arrivedRaw(mail, { from: 'Platform <no-reply@attacker.example.test>' }));
    expect(await poll(t)).toBeUndefined();
    expect((await current(t, channel.id)).status).toBe('unverified');
    expect(await route(address)).toBeNull();

    // The right message, read after the token expired: nothing.
    deliver(real, arrivedRaw(mail));
    const later = new Date(Date.now() + 25 * 3600_000);
    expect(await poll(t, { clock: () => later })).toBeUndefined();
    expect((await current(t, channel.id)).status).toBe('unverified');
    expect(await route(address)).toBeNull();
    expect(
      await verifyChannel(t.db, actor, await current(t, channel.id), { clock: () => later }),
    ).toBe('sent');
    expect(await route(address)).toBeNull();

    // The old message proves nothing against the new token; the new one does.
    expect(await poll(t)).toBeUndefined();
    expect((await current(t, channel.id)).status).toBe('unverified');
    await deliverVerification(address, since, (raw) => deliver(real, raw));
    expect(await poll(t)).toBeUndefined();
    expect((await current(t, channel.id)).status).toBe('active');
    expect(await route(address)).toEqual({ tenantId: t.tenantId, channelId: channel.id });
    expect(await messagesOf(t, channel.id)).toEqual([]);
  });

  it('stages nothing from before the proof, never the verification message, and the mail after it', async () => {
    const t = await emailTenant();
    const address = newAddress();
    deliver(real, customerMail(1, new Date(Date.now() - 3 * 86_400_000)).raw);
    deliver(real, customerMail(2, new Date()).raw);
    const since = Date.now();
    const channel = await create(t, address);
    deliver(real, customerMail(3, new Date()).raw);
    const verification = await deliverVerification(address, since, (raw) => deliver(real, raw));
    const after = customerMail(4, new Date());
    deliver(real, after.raw);

    expect(await poll(t)).toBeUndefined();
    expect((await current(t, channel.id)).status).toBe('active');
    expect(await messagesOf(t, channel.id)).toEqual([]);
    expect(await poll(t)).toBeUndefined();
    const staged = await messagesOf(t, channel.id);
    expect(staged.map((m) => [m.external_id, m.state])).toEqual([[after.messageId, 'staged']]);
    expect(staged.map((m) => m.external_id)).not.toContain(
      `<${verification.id}@platform.example.test>`,
    );
  });

  it('a route the daily reconcile releases between the claim and the activation is claimed again by the proof', async () => {
    const t = await emailTenant();
    const address = newAddress();
    const since = Date.now();
    const channel = await create(t, address);
    await deliverVerification(address, since, (raw) => deliver(real, raw));
    let released = false;
    const off = registerPreCommitCheck(async (change, tx) => {
      if (tx.tenantId !== t.tenantId || change.action !== 'inbox.channels.verify') return;
      released = await platformApi().inbox_route_release_channel(
        t.tenantId,
        'email',
        address,
        channel.id,
      );
    });
    try {
      await poll(t);
    } finally {
      off();
    }
    expect(released).toBe(true);
    expect((await current(t, channel.id)).status).toBe('active');
    expect(await route(address)).toEqual({ tenantId: t.tenantId, channelId: channel.id });
  });

  it('update cannot activate an unverified channel, and remove releases nothing', async () => {
    const t = await emailTenant();
    const address = newAddress();
    const channel = await create(t, address);
    for (const status of ['active', 'paused', 'disabled'] as const) {
      const refused = await updateChannel(t.db, actor, {
        id: channel.id,
        expectedVersion: channel.version,
        status,
      }).catch((error: unknown) => error);
      expect(issueCodes(refused), status).toEqual(['inbox_unverified']);
    }
    // A rename is fine; the channel stays unverified.
    const renamed = await updateChannel(t.db, actor, {
      id: channel.id,
      expectedVersion: channel.version,
      name: 'Renamed desk',
    });
    expect(renamed.status).toBe('unverified');
    expect(await route(address)).toBeNull();

    // A route held for it (a proof cut off between its claim and its write) stays: remove of an
    // unverified channel releases nothing (the reconcile's orphan rule does).
    await platformApi().inbox_route_claim(t.tenantId, 'email', address, channel.id);
    await removeChannel(t.db, actor, { id: channel.id, expectedVersion: renamed.version });
    expect(await route(address)).toEqual({ tenantId: t.tenantId, channelId: channel.id });
  });

  it('a verified mailbox whose IMAP host or user changes needs a new proof: unverified, route released, a new message', async () => {
    const t = await emailTenant();
    const address = newAddress();
    const since = Date.now();
    const channel = await create(t, address);
    await deliverVerification(address, since, (raw) => deliver(real, raw));
    expect(await poll(t)).toBeUndefined();
    const verified = await current(t, channel.id);
    expect(verified.status).toBe('active');

    // A rename, or a new SMTP host, keeps the proof.
    const smtpMoved = await updateChannel(t.db, actor, {
      id: channel.id,
      expectedVersion: verified.version,
      name: 'Desk',
      settings: {
        ...settingsOf(IMAP_HOST, address),
        smtp: { host: 'smtp.other.example.test', port: 587, username: address },
      },
      secrets: { smtpPassword: MAIL_PASSWORD },
    });
    expect(smtpMoved.status).toBe('active');
    /** IMAP settings on the SMTP server the channel uses now. */
    const imapOn = (host: string, username: string): Record<string, unknown> => ({
      ...settingsOf(host, username),
      smtp: { host: 'smtp.other.example.test', port: 587, username: address },
    });
    expect(await route(address)).toEqual({ tenantId: t.tenantId, channelId: channel.id });

    // Another IMAP user: unverified, no route, a new message; a status in the same call refuses.
    const statusToo = await updateChannel(t.db, actor, {
      id: channel.id,
      expectedVersion: smtpMoved.version,
      status: 'active',
      settings: imapOn(IMAP_HOST, 'someone-else'),
    }).catch((error: unknown) => error);
    expect(issueCodes(statusToo)).toEqual(['inbox_unverified']);
    const userSince = Date.now();
    const userMoved = await updateChannel(t.db, actor, {
      id: channel.id,
      expectedVersion: smtpMoved.version,
      settings: imapOn(IMAP_HOST, 'someone-else'),
    });
    expect(userMoved.status).toBe('unverified');
    expect(await route(address)).toBeNull();
    expect(await verificationMails(address, userSince)).toHaveLength(1);
    expect((await current(t, channel.id)).cursor).toEqual({});
    await deliverVerification(address, userSince, (raw) => deliver(real, raw));
    expect(await poll(t)).toBeUndefined();
    const again = await current(t, channel.id);
    expect(again.status).toBe('active');

    // Another IMAP host (with its password): the same.
    const hostSince = Date.now();
    const hostMoved = await updateChannel(t.db, actor, {
      id: channel.id,
      expectedVersion: again.version,
      settings: imapOn(SQUAT_HOST, 'someone-else'),
      secrets: { imapPassword: MAIL_PASSWORD },
    });
    expect(hostMoved.status).toBe('unverified');
    expect(await route(address)).toBeNull();
    expect(await verificationMails(address, hostSince)).toHaveLength(1);
    // The new server does not hold the message (it went to the address's real mailbox).
    await deliverVerification(address, hostSince, (raw) => deliver(real, raw));
    expect(await poll(t)).toBeUndefined();
    expect((await current(t, channel.id)).status).toBe('unverified');
    expect(await route(address)).toBeNull();
  });

  it('a proof that read the mail server of before an IMAP change activates nothing (review of TINB2S16)', async () => {
    const t = await emailTenant();
    const address = newAddress();
    const since = Date.now();
    // The proof reads this row: the address's real mailbox, which holds the token.
    const read = await create(t, address);
    await deliverVerification(address, since, (raw) => deliver(real, raw));
    // Meanwhile an administrator points the unverified channel at another IMAP server.
    const moved = await updateChannel(t.db, actor, {
      id: read.id,
      expectedVersion: read.version,
      settings: settingsOf(SQUAT_HOST, address) as unknown as Record<string, unknown>,
      secrets: { imapPassword: MAIL_PASSWORD },
    });
    expect(moved.status).toBe('unverified');
    const outcome = await proveMailbox(t.db, actor, read, {
      clock: () => new Date(),
      outOfTime: () => false,
      batch: POLL_BATCH,
    });
    expect(outcome.state).toBe('pending');
    expect(await route(address)).toBeNull();
    expect((await current(t, read.id)).status).toBe('unverified');
    // The server it reads now never received the message: nothing proves it there either.
    expect(await poll(t)).toBeUndefined();
    expect((await current(t, read.id)).status).toBe('unverified');
    expect(await route(address)).toBeNull();
  });

  it(`sends at most ${VERIFY_SENDS_PER_CHANNEL} messages a day per channel and ${VERIFY_SENDS_PER_TENANT} per tenant`, async () => {
    const t = await emailTenant();
    const sendAll = async (channel: ChannelRow) => {
      // `create` sent the first; each check after an expired token sends one more.
      for (let n = 2; n <= VERIFY_SENDS_PER_CHANNEL; n += 1) {
        await expire(t, channel.id);
        expect(await verifyChannel(t.db, actor, await current(t, channel.id)), `send ${n}`).toBe(
          'sent',
        );
      }
    };
    const first = await create(t, newAddress());
    await sendAll(first);
    await expire(t, first.id);
    const over = await verifyChannel(t.db, actor, await current(t, first.id)).catch(
      (error: unknown) => error,
    );
    expect(issueCodes(over)).toEqual(['rate_limited']);

    const perTenant = VERIFY_SENDS_PER_TENANT / VERIFY_SENDS_PER_CHANNEL;
    for (let c = 1; c < perTenant; c += 1) await sendAll(await create(t, newAddress()));
    // The tenant's 21st message: refused before anything is written.
    const address = newAddress();
    const since = Date.now();
    const refused = await create(t, address).catch((error: unknown) => error);
    expect(issueCodes(refused)).toEqual(['rate_limited']);
    expect(await verificationMails(address, since)).toHaveLength(0);
    const [count] = await rows<{ n: number }>(
      t,
      `select count(*)::int as n from tenant.inbox_channels
        where tenant_id = $1::uuid and external_id = $2`,
      [address],
    );
    expect(count?.n).toBe(0);
  });

  it(`sends at most ${VERIFY_SENDS_PER_ADDRESS} messages a day to one address across every tenant`, async () => {
    const [a, b] = await Promise.all([emailTenant(), emailTenant()]);
    const address = newAddress();
    const since = Date.now();
    const mine = await create(a, address);
    for (let n = 0; n < 2; n += 1) {
      await expire(a, mine.id);
      expect(await verifyChannel(a.db, actor, await current(a, mine.id))).toBe('sent');
    }
    const theirs = await create(b, address);
    await expire(b, theirs.id);
    expect(await verifyChannel(b.db, actor, await current(b, theirs.id))).toBe('sent');
    expect(await verificationMails(address, since)).toHaveLength(VERIFY_SENDS_PER_ADDRESS);
    // B's channel has sent 2 and the tenant 2: the address's limit refuses.
    await expire(b, theirs.id);
    const over = await verifyChannel(b.db, actor, await current(b, theirs.id)).catch(
      (error: unknown) => error,
    );
    expect(issueCodes(over)).toEqual(['rate_limited']);
    expect(await verificationMails(address, since)).toHaveLength(VERIFY_SENDS_PER_ADDRESS);
  });

  it('sends nothing to an address on the suppression list', async () => {
    const t = await emailTenant();
    const address = newAddress();
    await inChange(t.db, (tx) =>
      tx.query(
        `insert into tenant.email_suppressions (tenant_id, address_hash, reason)
         values ($1::uuid, $2, 'manual')`,
        [tx.tenantId, addressHash(t.tenantId, address)],
      ),
    );
    const since = Date.now();
    const channel = await create(t, address);
    expect(channel).toMatchObject({
      status: 'unverified',
      verifyHash: null,
      lastErrorCode: 'suppressed',
    });
    expect(await verifyChannel(t.db, actor, channel)).toBe('suppressed');
    expect(await verificationMails(address, since)).toHaveLength(0);
    expect(await route(address)).toBeNull();
  });
});
