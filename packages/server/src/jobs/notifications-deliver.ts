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
//      claim. The push half marks a `queued` push `skipped` there (T07AS18 sends it).
// An id that is not a uuid, or of another tenant, finds nothing and ends without a change.
import { commitChange, platformApi, type TenantWriteTx } from '@erp/db';
import { defineJob, type JobContext, type JobResult, jobByName } from '@erp/jobs';
import { textDir } from '@erp/print';
import { sendEmail } from '../adapters/email.ts';
import { notificationMessage } from '../emails/index.ts';
import { NOTIFICATIONS_DELIVER_JOB } from '../notifications/notify.ts';
import { listPeople } from '../notifications/people.ts';
import { CHANNEL_FEATURES } from '../notifications/prefs.ts';
import { recipientAccess } from '../notifications/recipient.ts';
import { type RenderRow, renderNotification } from '../notifications/render.ts';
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
      throw new NothingClaimed(Math.max(1, Math.ceil(SENDING_CLAIM_SECONDS - age)), pushQueued);
    }
  } else if (row.email_state !== 'queued') {
    throw new NothingClaimed(null, pushQueued);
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

/** Whether an email can leave this process: a Resend key or a fake inbox. */
const canSend = (): boolean => Boolean(process.env.RESEND_API_KEY || process.env.FAKE_INBOX_DIR);

/** Step 2, outside any transaction: the email of the claimed row, for its recipient. */
async function sendTo(ctx: JobContext, row: ClaimedRow): Promise<EmailResult> {
  if (!canSend()) return 'skipped';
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
  const rendered = await renderNotification(row, recipient.store, recipient.locale, names);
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
    // The tenant id counts the message as the tenant's `emails_sent`.
    await sendEmail({ ...message, tenantId: ctx.tenantId }, { idempotencyKey: ctx.idempotencyKey });
    return 'sent';
  } catch {
    // No host, or the provider refused: no error text is kept with the notification.
    return 'failed';
  }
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
  if (claimed instanceof NothingClaimed) {
    if (claimed.waitSeconds !== null) return { again: { afterSeconds: claimed.waitSeconds } };
    // No email to claim and no push to record: nothing changes (no audit row, no event).
    if (!claimed.pushQueued) return;
  } else {
    await deliverHooks.afterClaim?.(id);
    email = { result: await sendTo(ctx, claimed), claimedAt: claimed.claimedAt };
  }

  // Step 3: the email over this run's own claim only (a claim taken over meanwhile by another
  // run is that run's to record), and a queued push `skipped`.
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
                push_state = case when push_state = 'queued' then 'skipped' else push_state end
          where tenant_id = $1::uuid and id = $2::uuid
          returning email_state, push_state`,
        [tx.tenantId, id, email?.result ?? null, email?.claimedAt ?? null],
      );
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
