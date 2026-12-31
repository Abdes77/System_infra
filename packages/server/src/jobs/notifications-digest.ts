// The job `notifications.digest` (docs/design/part-07.md sections 2.11 and 4.1): a schedule runs
// it hourly per tenant, and one run mails the daily summary to each due user. A user is due when
// they have notifications in `email_state = 'digest'`, their local hour (their `time_zone`, from
// `Intl.DateTimeFormat`) is at or after their `digest_hour`, and their `last_digest_on` is before
// their local date; a run missed at the hour is caught up later that day. For each due user:
//   1. claim, through `ctx.commit`: `last_digest_on` becomes the local date only while it is
//      still before it (the user's row is inserted when there is none). Nothing claimed means
//      another run did it: never two summaries for one user and local date;
//   2. outside any transaction: the recipient's access (`recipientAccess`: a member now, their
//      record store, their language), at most 50 items rendered under it, newest first, "and n
//      more" for the rest, and `sendEmail` with the key `notifications.digest:<user>:<date>`;
//   3. record, through `ctx.commit`: the user's rows that were `digest` up to the claim become
//      `sent` (`skipped` for someone no longer a member, `failed` when the mail could not go).
// At most 50 users per run, walked by `user_id`; `again` only when more due users remain.
import type { Json } from '@erp/db';
import { defineJob, defineSchedule, type JobContext, type JobResult, jobByName } from '@erp/jobs';
import { textDir } from '@erp/print';
import { sendEmail } from '../adapters/email.ts';
import { canSendEmail } from '../adapters/email-provider.ts';
import { digestMessage } from '../emails/index.ts';
import { waitsForDatabase } from '../hosting/waits.ts';
import { recipientAccess } from '../notifications/recipient.ts';
import { type RenderRow, renderMany } from '../notifications/render.ts';
import { tenantLink } from './tenant-link.ts';

export const NOTIFICATIONS_DIGEST_JOB = 'notifications.digest';
/** The most users one run mails; more due users give `again`. */
export const DIGEST_USERS_PER_RUN = 50;
/** The most notifications one summary lists; the rest is "and n more". */
export const DIGEST_ITEMS_MAX = 50;
/** The page of the walk over the users with notifications waiting for a summary. */
const CANDIDATE_PAGE = 50;
/** The column defaults of `tenant.notification_users`. */
const DEFAULT_HOUR = 7;
const DEFAULT_ZONE = 'UTC';
/** A run stops taking users after this long and continues with `again` (the limit is 20 s). */
const RUN_BUDGET_MS = 12_000;

/** The end state of the rows of one summary. */
type DigestResult = 'sent' | 'skipped' | 'failed';

/** What a due user's summary is built from. */
interface DueUser {
  userId: string;
  /** The user's local date, `YYYY-MM-DD`. */
  localDate: string;
}

const formatters = new Map<string, Intl.DateTimeFormat>();

/** The formatter of `zone`, or of UTC when the runtime does not know the zone. */
function formatterOf(zone: string): Intl.DateTimeFormat {
  let found = formatters.get(zone);
  if (!found) {
    try {
      found = new Intl.DateTimeFormat('en-US', {
        timeZone: zone,
        year: 'numeric',
        month: '2-digit',
        day: '2-digit',
        hour: '2-digit',
        hourCycle: 'h23',
      });
    } catch {
      found = formatterOf(DEFAULT_ZONE);
    }
    formatters.set(zone, found);
  }
  return found;
}

/** The local date (`YYYY-MM-DD`) and hour (0 to 23) of `now` in the IANA time zone `zone`. */
export function localTime(now: Date, zone: string): { date: string; hour: number } {
  const parts = formatterOf(zone).formatToParts(now);
  const part = (type: Intl.DateTimeFormatPartTypes) =>
    parts.find((p) => p.type === type)?.value ?? '';
  return {
    date: `${part('year').padStart(4, '0')}-${part('month')}-${part('day')}`,
    hour: Number(part('hour')) % 24,
  };
}

type CandidateRow = {
  user_id: string;
  time_zone: string | null;
  digest_hour: number | null;
  last_digest_on: string | null;
};

/**
 * The due users of this run, by `user_id`: at most `DIGEST_USERS_PER_RUN`, and whether more are
 * due. The users with rows waiting for a summary are walked in pages (keyset on `user_id`).
 */
async function dueUsers(ctx: JobContext, now: Date): Promise<{ due: DueUser[]; more: boolean }> {
  const due: DueUser[] = [];
  let after: string | null = null;
  for (;;) {
    const page: CandidateRow[] = await ctx.db.read((tx) =>
      tx.query<CandidateRow>(
        `select w.user_id::text as user_id, u.time_zone, u.digest_hour,
                to_char(u.last_digest_on, 'YYYY-MM-DD') as last_digest_on
           from (select distinct n.user_id
                   from tenant.notifications n
                  where n.tenant_id = $1::uuid and n.email_state = 'digest'
                    and ($2::uuid is null or n.user_id > $2::uuid)
                  order by n.user_id
                  limit $3) w
           left join tenant.notification_users u
             on u.tenant_id = $1::uuid and u.user_id = w.user_id
          order by w.user_id`,
        [tx.tenantId, after, CANDIDATE_PAGE],
      ),
    );
    for (const row of page) {
      const local = localTime(now, row.time_zone ?? DEFAULT_ZONE);
      const hour = row.digest_hour === null ? DEFAULT_HOUR : Number(row.digest_hour);
      if (local.hour < hour) continue;
      if (row.last_digest_on !== null && row.last_digest_on >= local.date) continue;
      if (due.length === DIGEST_USERS_PER_RUN) return { due, more: true };
      due.push({ userId: row.user_id, localDate: local.date });
    }
    if (page.length < CANDIDATE_PAGE) return { due, more: false };
    after = page[page.length - 1]?.user_id ?? null;
  }
}

/** Thrown inside the claim when another run claimed the user's date: the change rolls back. */
class NotClaimed extends Error {
  constructor() {
    super('notifications.digest: claimed by another run');
    this.name = 'NotClaimed';
  }
}

/** Step 1: the user's date, claimed; the claim's time (full precision text), or null. */
async function claim(ctx: JobContext, user: DueUser): Promise<string | null> {
  try {
    return await ctx.commit<string>({
      actor: ctx.actor,
      action: 'notification.digest_claimed',
      object: { kind: 'notification', id: user.userId },
      authorize: async () => {},
      validate: async () => {},
      apply: async (tx) => {
        const [row] = await tx.query<{ claimed_at: string }>(
          `insert into tenant.notification_users as u (tenant_id, user_id, last_digest_on)
           values ($1::uuid, $2::uuid, $3::date)
           on conflict (tenant_id, user_id) do update
             set last_digest_on = excluded.last_digest_on
             where u.last_digest_on is null or u.last_digest_on < excluded.last_digest_on
           returning now()::text as claimed_at`,
          [tx.tenantId, user.userId, user.localDate],
        );
        if (!row) throw new NotClaimed();
        return String(row.claimed_at);
      },
      audit: () => ({ claimed: 1 }),
      events: () => [{ topic: 'notification.digest_claimed', payload: { userId: user.userId } }],
    });
  } catch (error) {
    if (error instanceof NotClaimed) return null;
    throw error;
  }
}

type ItemRow = {
  id: string;
  kind: string;
  actor_user_id: string | null;
  type_id: string | null;
  record_id: string | null;
  subject: unknown;
  text: unknown;
};

/** The newest `DIGEST_ITEMS_MAX` rows of the claim and how many rows it covers. */
async function itemsOf(
  ctx: JobContext,
  userId: string,
  claimedAt: string,
): Promise<{ rows: RenderRow[]; total: number }> {
  return ctx.db.read(async (tx) => {
    const rows = await tx.query<ItemRow>(
      `select id::text as id, kind, actor_user_id::text as actor_user_id,
              type_id::text as type_id, record_id::text as record_id, subject, text
         from tenant.notifications
        where tenant_id = $1::uuid and user_id = $2::uuid and email_state = 'digest'
          and created_at <= $3::timestamptz
        order by created_at desc, id desc
        limit $4`,
      [tx.tenantId, userId, claimedAt, DIGEST_ITEMS_MAX],
    );
    const [counted] = await tx.query<{ total: number }>(
      `select count(*)::int as total from tenant.notifications
        where tenant_id = $1::uuid and user_id = $2::uuid and email_state = 'digest'
          and created_at <= $3::timestamptz`,
      [tx.tenantId, userId, claimedAt],
    );
    return {
      rows: rows.map((r) => ({
        id: r.id,
        kind: r.kind,
        actorUserId: r.actor_user_id,
        typeId: r.type_id,
        recordId: r.record_id,
        subject: r.subject,
        text: r.text,
      })),
      total: Number(counted?.total ?? 0),
    };
  });
}

/** Step 2, outside any transaction: the summary of `rows` for its recipient. */
async function sendDigest(
  ctx: JobContext,
  user: DueUser,
  rows: RenderRow[],
  total: number,
): Promise<DigestResult> {
  const recipient = await recipientAccess(ctx.db, ctx.tenantId, user.userId, ctx.actor.requestId);
  if (!recipient || recipient.email === '' || !canSendEmail()) return 'skipped';
  const rendered = await renderMany(rows, recipient.store, recipient.locale, ctx.tenantId);
  try {
    const inboxLink = await tenantLink(ctx.tenantId, '/inbox');
    const settingsLink = await tenantLink(ctx.tenantId, '/settings/notifications');
    const message = await digestMessage(recipient.email, {
      items: rows.map((row, i) => ({
        title: rendered[i]?.title ?? '',
        link: `${inboxLink}?n=${encodeURIComponent(row.id)}`,
      })),
      more: Math.max(0, total - rows.length),
      inboxLink,
      settingsLink,
      lang: recipient.locale,
      dir: textDir(recipient.locale),
    });
    // Tenant mail to a member (design part 9, 2.23), with its log row; the key sends one summary
    // per user and local day. The tenant id counts the message as the tenant's `emails_sent`.
    // A suppressed address is not sent to.
    const sent = await sendEmail({
      ...message,
      tenant: { id: ctx.tenantId, audience: 'member', kind: 'notification.digest' },
      tenantId: ctx.tenantId,
      idempotencyKey: `${NOTIFICATIONS_DIGEST_JOB}:${user.userId}:${user.localDate}`,
    });
    if (sent.status === 'sent') return 'sent';
    return sent.status === 'suppressed' ? 'skipped' : 'failed';
  } catch (error) {
    // The tenant's database refused: nothing is marked, so the items are in the summary of tomorrow
    // (the day is claimed), and the users that are left are still due in the next run.
    if (waitsForDatabase(error)) throw error;
    // No host, or the provider refused: no error text is kept with the notifications.
    return 'failed';
  }
}

/** Step 3: the rows of the claim take the summary's result. */
async function record(
  ctx: JobContext,
  user: DueUser,
  claimedAt: string,
  result: DigestResult,
  listed: number,
): Promise<void> {
  await ctx.commit<number>({
    actor: ctx.actor,
    action: 'notification.digest_sent',
    object: { kind: 'notification', id: user.userId },
    authorize: async () => {},
    validate: async () => {},
    apply: async (tx) => {
      const changed = await tx.query(
        `update tenant.notifications set email_state = $3, email_at = now()
          where tenant_id = $1::uuid and user_id = $2::uuid and email_state = 'digest'
            and created_at <= $4::timestamptz
          returning 1`,
        [tx.tenantId, user.userId, result, claimedAt],
      );
      return changed.length;
    },
    audit: (count): Json => ({ [result]: count, listed }),
    events: () => [{ topic: 'notification.digest_sent', payload: { userId: user.userId } }],
  });
}

/** One summary: claim, send, record. */
async function digestOne(ctx: JobContext, user: DueUser): Promise<void> {
  const claimedAt = await claim(ctx, user);
  if (claimedAt === null) return;
  const { rows, total } = await itemsOf(ctx, user.userId, claimedAt);
  if (total === 0) return;
  const result = await sendDigest(ctx, user, rows, total);
  await record(ctx, user, claimedAt, result, result === 'sent' ? rows.length : 0);
}

/**
 * One run of `notifications.digest` at `now` (default: the current time; the tests' clock): the
 * summaries of at most 50 due users, `again` when more are due.
 */
export async function digestRun(ctx: JobContext, options: { now?: Date } = {}): Promise<JobResult> {
  const now = options.now ?? new Date();
  const started = Date.now();
  const { due, more } = await dueUsers(ctx, now);
  for (const user of due) {
    // A run near its limit stops; the users left are still due and the next run takes them.
    if (ctx.signal.aborted || Date.now() - started > RUN_BUDGET_MS) {
      return { again: { afterSeconds: 1 } };
    }
    await digestOne(ctx, user);
  }
  return more ? { again: { afterSeconds: 1 } } : undefined;
}

/** Defines `notifications.digest` and its hourly schedule, unless this process knows it already. */
export function registerNotificationsDigestJob(): void {
  if (jobByName(NOTIFICATIONS_DIGEST_JOB)) return;
  const job = defineJob({
    name: NOTIFICATIONS_DIGEST_JOB,
    queue: 'interactive',
    feature: 'notifications.email',
    handler: (ctx) => digestRun(ctx),
  });
  defineSchedule({ name: NOTIFICATIONS_DIGEST_JOB, job, everySeconds: 3600 });
}
