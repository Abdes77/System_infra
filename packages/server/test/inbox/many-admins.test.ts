// A workspace with more administrators than one notification may name (`MAX_RECIPIENTS`, TINB4S08f). At
// three places the notice `inbox.channel.error` is raised in the change that marks the channel, so a
// throw would undo the mark as well: a provider that took the access away (`signals.ts`), an account
// whose route another tenant holds (`routes.ts`) and a mailbox that refuses its password (`poll.ts`).
import { randomUUID } from 'node:crypto';
import { commitChange, platformApi } from '@erp/db';
import { newId } from '@erp/db/id';
import { withConn } from '@erp/db/testing';
import type { JobContext } from '@erp/jobs';
import { afterAll, afterEach, beforeAll, expect, it } from 'vitest';
import type { EmailChannelSettings } from '../../src/inbox/email/config.ts';
import { setMailTransportForTests } from '../../src/inbox/email/mailbox.ts';
import { pollEmail } from '../../src/inbox/email/poll.ts';
import { ROUTE_TAKEN_CODE, reconcileRoutes } from '../../src/inbox/routes.ts';
import { CONNECTION_REVOKED_CODE, markConnectionRevoked } from '../../src/inbox/signals.ts';
import { MAX_RECIPIENTS } from '../../src/notifications/notify.ts';
import { tenantAdmins } from '../../src/tenant-admins.ts';
import { IMAP_HOST, INBOX, SMTP_HOST } from './email/fixtures.ts';
import { createFakeMailTransport } from './email/mail-server.ts';
import {
  addVerifiedEmailChannel,
  grantFeatures,
  type InboxTenant,
  inboxTenant,
  inChange,
  releaseFixtureRoutes,
  rows,
  unique,
} from './support.ts';

/** The CRM template's role `admin`. */
const ADMIN_ROLE = '0190f200-0000-7000-8000-000000002001';
const SETTINGS: EmailChannelSettings = {
  imap: { host: IMAP_HOST, port: 993, username: INBOX },
  smtp: { host: SMTP_HOST, port: 587, username: INBOX },
  fromName: null,
  folder: 'INBOX',
};
const ADMINS = MAX_RECIPIENTS + 1;

let t: InboxTenant;
let admins: string[];

beforeAll(async () => {
  t = await inboxTenant('inmany');
  await grantFeatures(t.tenantId, ['inbox.email', 'notifications.inbox']);
  const users = Array.from({ length: ADMINS }, () => newId());
  await withConn('migrator', 'platform', async (c) => {
    await c.query(
      `insert into auth."user" (id, name, email)
       select u, 'Admin', u || '@inbox-many.test' from unnest($1::uuid[]) u`,
      [users],
    );
    await c.query(
      `insert into auth.member (id, organization_id, user_id, role, created_at)
       select gen_random_uuid(), $2::uuid, u, 'member', now() from unnest($1::uuid[]) u`,
      [users, t.tenantId],
    );
  });
  await inChange(t.db, (tx) =>
    tx.query(
      `insert into tenant.user_roles (tenant_id, user_id, role_id)
       select $1::uuid, u, $3::uuid from unnest($2::uuid[]) u`,
      [tx.tenantId, users, ADMIN_ROLE],
    ),
  );
  admins = (await tenantAdmins(t.tenantId)).map((a) => a.userId).sort();
  expect(admins).toEqual([...users].sort());
}, 60_000);
afterEach(() => setMailTransportForTests(null));
afterAll(releaseFixtureRoutes);

/** The job context of a scheduled run. */
function scheduled(job: string): JobContext {
  const runId = randomUUID();
  return {
    job,
    tenantId: t.tenantId,
    attempt: 1,
    lastAttempt: false,
    signal: new AbortController().signal,
    db: t.db,
    actor: { userId: null, staffId: null, requestId: `job:${runId}` },
    idempotencyKey: `${job}:${t.tenantId}:${runId}`,
    commit: (change) => commitChange(t.db, change),
  };
}
/** The channel is in the error `code`, and every administrator was told of it once. */
async function expectMarkedAndTold(channelId: string, code: string) {
  const [channel] = await rows<{ status: string; code: string | null }>(
    t,
    `select status, last_error_code as code from tenant.inbox_channels
      where tenant_id = $1::uuid and id = $2::uuid`,
    [channelId],
  );
  expect(channel).toEqual({ status: 'error', code });
  const told = await rows<{ user_id: string }>(
    t,
    `select user_id::text as user_id from tenant.notifications
      where tenant_id = $1::uuid and kind = 'inbox.channel.error' and subject = $2::jsonb`,
    [JSON.stringify({ channelId, code })],
  );
  expect(told.map((n) => n.user_id).sort()).toEqual(admins);
}
async function channel(kind: string, externalId: string): Promise<string> {
  const id = newId();
  await inChange(t.db, (tx) =>
    tx.query(
      `insert into tenant.inbox_channels (tenant_id, id, kind, name, external_id, status)
       values ($1::uuid, $2::uuid, $3, 'A channel', $4, 'active')`,
      [tx.tenantId, id, kind, externalId],
    ),
  );
  return id;
}

it(`a provider that took the access away: marked, and ${ADMINS} administrators told`, async () => {
  const id = await channel('messenger', unique('many-page-'));
  expect(await markConnectionRevoked(t.db, id)).toBe(true);
  await expectMarkedAndTold(id, CONNECTION_REVOKED_CODE);
});

it('an account whose route another tenant holds: the same', async () => {
  const account = unique('many-account-');
  const elsewhere = randomUUID();
  const id = await channel('test', account);
  const other = await inboxTenant('inmanyo');
  await platformApi().inbox_route_claim(other.tenantId, 'test', account, elsewhere);
  await reconcileRoutes(scheduled('inbox.routes.reconcile'));
  await expectMarkedAndTold(id, ROUTE_TAKEN_CODE);
});

it('a mailbox that refuses its password: the same', async () => {
  const address = `${unique('many-')}@${INBOX.split('@')[1]}`;
  const id = await addVerifiedEmailChannel(t, {
    address,
    settings: SETTINGS,
    password: 'not-the-password',
  });
  setMailTransportForTests(createFakeMailTransport());
  await pollEmail(scheduled('inbox.email.poll'));
  await expectMarkedAndTold(id, 'imap_auth_failed');
});
