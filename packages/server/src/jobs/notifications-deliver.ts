// The job `notifications.deliver` (docs/design/part-07.md sections 2.11 and 4.1), queued by
// `notify()` in the transaction that creates the notification. Its email half moves in three
// steps, so a crash never loses an email (it may send one twice, 10 minutes apart):
//   1. claim: a change of its own (`commitChange`, not `ctx.commit`, which would record the event
//      done) moves `email_state` from `queued`, or from a `sending` claimed 10 minutes ago or
//      more, to `sending`. A younger `sending` belongs to a run under way or cut off: this run
//      sends nothing and comes back when the 10 minutes are over (`again`);
//   2. outside any transaction: the recipient's access (`recipientAccess`: a member now, their
//      record store as a request of theirs builds it, their language), the text built under it
//      (`renderNotification`) and `sendEmail` with the job's idempotency key;
//   3. record: the run's single `ctx.commit` writes `sent`, `skipped` or `failed` over its own
//      claim, and the push half's state and subscription changes.
// The push half has no `sending` state: a `queued` push is sent between the claim and the record,
// so after a crash a push may be sent again (it has no body: the device shows one neutral text).
// It is `skipped` when the user is no longer a member, the tenant lacks `notifications.push` or
// VAPID is not set; otherwise `sendPush` goes to every subscription of the user: `gone` deletes
// the row, `failed` adds 1 to its `failures`, `sent` sets `last_ok_at` and `failures` 0. The state
// is `sent` when one push was sent, else `failed`, and `skipped` without a subscription.
// An id that is not a uuid, or of another tenant, finds nothing and ends without a change.
import { commitChange, platformApi, type TenantWriteTx } from '@erp/db';
import { defineJob, type JobContext, type JobResult, jobByName } from '@erp/jobs';
import { textDir } from '@erp/print';
import { sendEmail } from '../adapters/email.ts';
import { canSendEmail } from '../adapters/email-provider.ts';
import { sendPush } from '../adapters/push.ts';
import { notificationMessage } from '../emails/index.ts';
import { waitsForDatabase } from '../hosting/waits.ts';
import { NOTIFICATIONS_DELIVER_JOB } from '../notifications/notify.ts';
import { listPeople } from '../notifications/people.ts';
import { CHANNEL_FEATURES } from '../notifications/prefs.ts';
import { recipientAccess } from '../notifications/recipient.ts';
import { type RenderRow, renderNotification } from '../notifications/render.ts';
import { vapidConfig } from '../notifications/vapid.ts';
import { tenantLink } from './tenant-link.ts';

export { NOTIFICATIONS_DELIVER_JOB };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** How long a claim (`sending`) is left to the run that made it before another sends again. */
export const SENDING_CLAIM_SECONDS = 600;

/**
 * The named test seam of this job: `afterClaim`, when set, is called right after the claim
 * committed and before anything is sent. A test sets it to throw to simulate a crash between the
 * claim and the send. Null outside tests.
 */
export const deliverHooks: { afterClaim: ((notificationId: string) => unknown) | null } = {
  afterClaim: null,
};

/** The end state of the email of one run. */
type EmailResult = 'sent' | 'skipped' | 'failed';

interface ClaimedRow extends RenderRow {
  userId: string;
  /** `email_at` of the claim, as the database wrote it (text, full precision). */
  claimedAt: string;
  /** The push state at the claim (for its audit row). */
  pushState: string;
}

/** What the claim found when it claimed nothing; thrown so that its change rolls back. */
class NothingClaimed extends Error {
  constructor(
    /** Seconds until a young `sending` may be claimed again; null when there is no claim to wait for. */
    readonly waitSeconds: number | null,
    /** Whether the row has a `queued` push for the final record. */
    readonly pushQueued: boolean,
    /** The recipient, when the row exists. */
    readonly userId: string | null = null,
  ) {
    super('notifications.deliver: nothing to claim');
    this.name = 'NothingClaimed';
  }
}

type LockedRow = {
  user_id: string;
  kind: string;
  actor_user_id: string | null;
  type_id: string | null;
  record_id: string | null;
  subject: unknown;
  text: unknown;
  email_state: string;
  push_state: string;
  /** Seconds since `email_at`; null without one. */
  age: number | null;
};

/** Step 1 inside the claim's transaction: the row, locked, and its claim when there is one. */
async function claimIn(tx: TenantWriteTx, id: string): Promise<ClaimedRow> {
  const [row] = await tx.query<LockedRow>(
    `select user_id::text as user_id, kind, actor_user_id::text as actor_user_id,
            type_id::text as type_id, record_id::text as record_id, subject, text,
            email_state, push_state,
            extract(epoch from (now() - email_at))::float8 as age
       from tenant.notifications
      where tenant_id = $1::uuid and id = $2::uuid
      for update`,
    [tx.tenantId, id],
  );
  if (!row) throw new NothingClaimed(null, false);
  const pushQueued = row.push_state === 'queued';
  if (row.email_state === 'sending') {
    const age = row.age === null ? SENDING_CLAIM_SECONDS : Number(row.age);
    if (age < SENDING_CLAIM_SECONDS) {
      throw new NothingClaimed(
        Math.max(1, Math.ceil(SENDING_CLAIM_SECONDS - age)),
        pushQueued,
        row.user_id,
      );
    }
  } else if (row.email_state !== 'queued') {
    throw new NothingClaimed(null, pushQueued, row.user_id);
  }
  const [claimed] = await tx.query<{ claimed_at: string }>(
    `update tenant.notifications set email_state = 'sending', email_at = now()
      where tenant_id = $1::uuid and id = $2::uuid
      returning email_at::text as claimed_at`,
    [tx.tenantId, id],
  );
  return {
    id,
    kind: row.kind,
    actorUserId: row.actor_user_id,
    typeId: row.type_id,
    recordId: row.record_id,
    subject: row.subject,
    text: row.text,
    userId: row.user_id,
    claimedAt: String(claimed?.claimed_at),
    pushState: row.push_state,
  };
}

/** Step 1: the claim as a change of its own, with its audit row and event. */
async function claim(ctx: JobContext, id: string): Promise<ClaimedRow | NothingClaimed> {
  try {
    return await commitChange<ClaimedRow>(ctx.db, {
      actor: ctx.actor,
      action: 'notification.email_sending',
      object: { kind: 'notification', id },
      authorize: async () => {},
      validate: async () => {},
      apply: (tx) => claimIn(tx, id),
      audit: (r) => ({ email: 'sending', push: r.pushState }),
      events: () => [{ topic: 'notification.email_sending', payload: { notificationId: id } }],
    });
  } catch (error) {
    if (error instanceof NothingClaimed) return error;
    throw error;
  }
}

/** Step 2, outside any transaction: the email of the claimed row, for its recipient. */
async function sendTo(ctx: JobContext, row: ClaimedRow): Promise<EmailResult> {
  if (!canSendEmail()) return 'skipped';
  const runtime = await platformApi().tenant_runtime(ctx.tenantId);
  if (!runtime?.features.includes(CHANNEL_FEATURES.email)) return 'skipped';
  const recipient = await recipientAccess(ctx.db, ctx.tenantId, row.userId, ctx.actor.requestId);
  if (!recipient || recipient.email === '') return 'skipped';
  const names = new Map<string, string>();
  if (row.actorUserId) {
    for (const p of await listPeople(ctx.tenantId, { ids: [row.actorUserId] })) {
      names.set(p.id, p.name);
    }
  }
  const rendered = await renderNotification(
    row,
    recipient.store,
    recipient.locale,
    names,
    ctx.tenantId,
  );
  try {
    const link = await tenantLink(ctx.tenantId, `/inbox?n=${encodeURIComponent(row.id)}`);
    const settingsLink = await tenantLink(ctx.tenantId, '/settings/notifications');
    const message = await notificationMessage(recipient.email, {
      title: rendered.title,
      body: rendered.body,
      link,
      settingsLink,
      lang: recipient.locale,
      dir: textDir(recipient.locale),
    });
    // Tenant mail to a member (design part 9, 2.23): it goes from the workspace's sender and has
    // its log row; the job's key sends it once, also when a rerun calls again. The tenant id
    // counts the message as the tenant's `emails_sent`. A suppressed address is not sent to.
    const sent = await sendEmail({
      ...message,
      tenant: {
        id: ctx.tenantId,
        audience: 'member',
        kind: 'notification',
        ref: { kind: 'notification', id: row.id },
      },
      tenantId: ctx.tenantId,
      idempotencyKey: ctx.idempotencyKey,
    });
    if (sent.status === 'sent') return 'sent';
    return sent.status === 'suppressed' ? 'skipped' : 'failed';
  } catch (error) {
    // The tenant's database refused its log row, or the look before it: the claim stays, and the run
    // that takes it over sends with the same key, so the provider has the message once.
    if (waitsForDatabase(error)) throw error;
    // No host, or the provider refused: no error text is kept with the notification.
    return 'failed';
  }
}

/** The end state of the push of one run, and what it did to the user's subscriptions. */
interface PushOutcome {
  result: 'sent' | 'skipped' | 'failed';
  sent: string[];
  failed: string[];
  gone: string[];
}

const skippedPush = (): PushOutcome => ({ result: 'skipped', sent: [], failed: [], gone: [] });

/**
 * Step 2 of the push half, outside any transaction: a push without body to every subscription of
 * the recipient, when they are a member now, the tenant has `notifications.push` and VAPID is set.
 */
async function pushTo(ctx: JobContext, userId: string): Promise<PushOutcome> {
  if (!vapidConfig()) return skippedPush();
  const runtime = await platformApi().tenant_runtime(ctx.tenantId);
  if (!runtime?.features.includes(CHANNEL_FEATURES.push)) return skippedPush();
  if (!(await recipientAccess(ctx.db, ctx.tenantId, userId, ctx.actor.requestId))) {
    return skippedPush();
  }
  const subscriptions = await ctx.db.read((tx) =>
    tx.query<{ id: string; endpoint: string }>(
      `select id::text as id, endpoint from tenant.push_subscriptions
        where tenant_id = $1::uuid and user_id = $2::uuid
        order by created_at, id`,
      [tx.tenantId, userId],
    ),
  );
  const outcome = skippedPush();
  if (subscriptions.length === 0) return outcome;
  for (const s of subscriptions) {
    // `sendPush` answers `failed` for a push service's errors; an error of this process (a fake
    // push folder it cannot write) counts the same, so the email sent before it is still recorded
    // and not sent again when the claim runs out.
    const answer = await sendPush(s.endpoint).catch((): 'failed' => 'failed');
    outcome[answer].push(s.id);
  }
  outcome.result = outcome.sent.length > 0 ? 'sent' : 'failed';
  return outcome;
}

interface Delivered {
  email: string;
  push: string;
}

/** The handler of `notifications.deliver`. */
export async function deliverNotification(ctx: JobContext): Promise<JobResult> {
  const id = (ctx.event?.payload as { notificationId?: unknown } | null | undefined)
    ?.notificationId;
  if (typeof id !== 'string' || !UUID.test(id)) return;

  const claimed = await claim(ctx, id);
  let email: { result: EmailResult; claimedAt: string } | null = null;
  let push: PushOutcome | null = null;
  if (claimed instanceof NothingClaimed) {
    if (claimed.waitSeconds !== null) return { again: { afterSeconds: claimed.waitSeconds } };
    // No email to claim and no push to record: nothing changes (no audit row, no event).
    if (!claimed.pushQueued || claimed.userId === null) return;
    push = await pushTo(ctx, claimed.userId);
  } else {
    await deliverHooks.afterClaim?.(id);
    email = { result: await sendTo(ctx, claimed), claimedAt: claimed.claimedAt };
    if (claimed.pushState === 'queued') push = await pushTo(ctx, claimed.userId);
  }
  const userId = claimed.userId;

  // Step 3: the email over this run's own claim only (a claim taken over meanwhile by another
  // run is that run's to record), a queued push's state, and the subscriptions the pushes
  // changed (each still the recipient's: a row moved to another user meanwhile stays as it is).
  await ctx.commit<Delivered | null>({
    actor: ctx.actor,
    action: 'notification.delivered',
    object: { kind: 'notification', id },
    authorize: async () => {},
    validate: async () => {},
    apply: async (tx) => {
      const [row] = await tx.query<{ email_state: string; push_state: string }>(
        `update tenant.notifications
            set email_state = case when $3::text is not null and email_state = 'sending'
                                    and email_at = $4::timestamptz then $3 else email_state end,
                email_at = case when $3::text is not null and email_state = 'sending'
                                 and email_at = $4::timestamptz then now() else email_at end,
                push_state = case when push_state = 'queued' then $5::text else push_state end
          where tenant_id = $1::uuid and id = $2::uuid
          returning email_state, push_state`,
        [
          tx.tenantId,
          id,
          email?.result ?? null,
          email?.claimedAt ?? null,
          push?.result ?? 'skipped',
        ],
      );
      if (push && userId && push.result !== 'skipped') {
        const own = 'tenant_id = $1::uuid and user_id = $2::uuid and id = any($3::uuid[])';
        if (push.gone.length > 0) {
          await tx.query(`delete from tenant.push_subscriptions where ${own}`, [
            tx.tenantId,
            userId,
            push.gone,
          ]);
        }
        if (push.failed.length > 0) {
          await tx.query(
            `update tenant.push_subscriptions set failures = failures + 1 where ${own}`,
            [tx.tenantId, userId, push.failed],
          );
        }
        if (push.sent.length > 0) {
          await tx.query(
            `update tenant.push_subscriptions set last_ok_at = now(), failures = 0 where ${own}`,
            [tx.tenantId, userId, push.sent],
          );
        }
      }
      return row ? { email: row.email_state, push: row.push_state } : null;
    },
    audit: (r) => ({ email: r?.email ?? null, push: r?.push ?? null }),
    events: () => [{ topic: 'notification.delivered', payload: { notificationId: id } }],
  });
}

/** Defines `notifications.deliver`, unless this process knows it already. */
export function registerNotificationsDeliverJob(): void {
  if (jobByName(NOTIFICATIONS_DELIVER_JOB)) return;
  defineJob({
    name: NOTIFICATIONS_DELIVER_JOB,
    queue: 'interactive',
    feature: 'notifications.inbox',
    handler: (ctx) => deliverNotification(ctx),
  });
}
