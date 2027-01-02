// The notice of an automatic deletion (track T11F, docs/design/part-11.md 2.12; owner B4 in
// docs/REQUIREMENTS.md section 9): before a closed workspace is deleted by itself, the person
// responsible for payment (`platform.tenant_billing.billing_user_id`) hears about it once, at
// least NOTICE_LEAD_DAYS before the day. One that is only shut, because its subscription ended, has words
// of its own: its people can still buy a plan on `/billing`, where the link goes, and then everything stays.
// Whether it is still gone is asked once more right before its mail.
//
// Once per operation: a `queued` automatic deletion (`requested_by` null, `reason` `automatic`)
// without `notice_sent_at` that its switch does not hold (`switchedOffSql`) gets one email, platform mail counted for
// its tenant, with the idempotency key `lifecycle-notice:<operation id>` (a retry never sends
// twice). The mail names the day `max(not_before, now + 7 days)`; once it went, `notice_sent_at`
// is set to the time after the send and `not_before` becomes at least that day and 7 full days after
// the send, so the deletion never comes sooner than the mail says. Both times are the database's, by
// which the deletion judges them. A send around midnight UTC names the later day. A failed send changes nothing but `progress.noticeTriedAt`:
// the next hour tries again, and the day moves with it. Those never tried go first, then the one
// tried longest ago, so addresses that are always refused never fill every run and hide others.
// Right before the send the tenant's own database is asked for posted financial documents
// (`postedDocuments`): with one nobody is told, and the deletion ends `cancelled` with
// `posted_documents`, the hold of `auto.ts`. No answer: no email this hour, like a failed send, nor for the
// other tenants of a database that hangs or cannot be reached (`posted-asks.ts`).
// Only tenants of `ctx.databaseIds`, when given: the hourly part names those it claimed. A deletion made
// before its tenant was closed again is left out: another host may not have withdrawn it yet (`auto.ts`).
// When no email can leave this process (`canSendEmail`) nothing is sent or marked.
// A tenant without a billing user, or whose user has no usable address (`canBeToldSql`), gets no
// email and is not deleted by itself: the hourly part makes no operation for it (`auto.ts`), and one
// made before waits here, outside the limit, until there is an address. Then it is told and has its
// 7 full days; the mark `progress.notice` of an earlier release goes.
//
// The words come from `locales/en.json` through `catalogText`, rendered as `platformNoticeMessage`
// renders the alert email; the values are the workspace's name and subdomain, the day and the
// years the audit log is kept.
import { type AuthDb, authDb } from '@erp/db';
import { tenantDomain } from '@erp/server';
import { canSendEmail, scrubError, sendEmail } from '@erp/server/adapters';
import {
  catalogText,
  platformNoticeMessage,
  plausibleAddress,
  type TextCatalog,
} from '@erp/server/emails';
import { canBeToldSql, userEmail } from '../auth/tenant-data.ts';
import { workspaceOrigin } from '../procedures/support.ts';
import { AUTOMATIC_REASON, DEFAULT_AUDIT_KEEP_YEARS, NOTICE_LEAD_MS } from './delete.ts';
import en from './locales/en.json' with { type: 'json' };
import {
  CLOSED_OR_GONE_SQL,
  GONE_AT_SQL,
  type LifecyclePartContext,
  POSTED_DOCUMENTS,
  readDatabaseNow,
  switchedOffSql,
} from './operations.ts';
import { type PostedAsks, postedAsks } from './posted-asks.ts';

/** The time a send needs at least; with less left the rest waits for the next hour. */
const SEND_RESERVE_MS = 3_000;
/** No send takes longer: when 7 days after it could be the next day, the mail names that day. */
const SEND_MAX_MS = 5 * 60_000;
/** Notices handled per run at most. */
const NOTICE_BATCH = 100;

const catalogs: Record<string, TextCatalog> = { en };

/** The words of the notice, from the catalog; `ended`: of a workspace that is not closed, only shut. */
export function noticeText(
  values: { name: string; subdomain: string; day: string; years: number },
  lang = 'en',
  ended = false,
): { title: string; body: string; linkLabel: string; reason: string } {
  const text = (key: string): string => {
    const path = `${ended ? 'noticeEnded' : 'notice'}.${key}`;
    const found = catalogText(catalogs, path, lang, values);
    if (found === null) throw new Error(`lifecycle notice: no text for "${path}"`);
    return found;
  };
  return {
    title: text('title'),
    body: text('body'),
    linkLabel: text('linkLabel'),
    reason: text('reason'),
  };
}

export interface NoticeDeps {
  /** Default `sendEmail`; tests pass one that fails. */
  send?: typeof sendEmail;
  /** The connection of the platform rows; default `authDb('admin')`. */
  db?: AuthDb;
}

export interface NoticeReport {
  sent: number;
  failed: number;
  /** Left alone because the address went away between the query and the send. */
  noBillingUser: number;
  /** Deletions ended because the tenant has a posted financial document. */
  withheld: number;
  /** Notices left for the next hour because the budget ended. */
  stopped: boolean;
}

type Pending = {
  id: string;
  tenant_id: string;
  database_id: string;
  not_before: string;
  name: string;
  subdomain: string;
  billing_user_id: string | null;
  years: number;
  ended: boolean;
};

/** The day of a time, `YYYY-MM-DD` in UTC. */
const dayOf = (t: Date): string => t.toISOString().slice(0, 10);

/** The time a mail sent at `now` can name: 7 full days after it, however long the send takes. */
function deletionDay(notBefore: Date, now: Date): Date {
  const earliest = now.getTime() + NOTICE_LEAD_MS;
  const latest = new Date(earliest + SEND_MAX_MS);
  // Past midnight during the send: the day after, from its start.
  const safe = dayOf(latest) === dayOf(new Date(earliest)) ? earliest : Date.parse(dayOf(latest));
  return new Date(Math.max(notBefore.getTime(), safe));
}

/** Sends the owed notices of the automatic deletions (see the top of this file); never throws for a send. */
export async function sendDeletionNotices(
  ctx: Pick<
    LifecyclePartContext,
    'now' | 'left' | 'tenantIds' | 'databaseIds' | 'databaseNow' | 'leftOut'
  >,
  deps: NoticeDeps = {},
  asks: PostedAsks = postedAsks(ctx.leftOut),
): Promise<NoticeReport> {
  const db = deps.db ?? authDb('admin');
  const send = deps.send ?? sendEmail;
  const databaseNow = ctx.databaseNow ?? (() => readDatabaseNow(db));
  const report: NoticeReport = {
    sent: 0,
    failed: 0,
    noBillingUser: 0,
    withheld: 0,
    stopped: false,
  };
  if (!canSendEmail()) return report;
  const pending = await db.query<Pending>(
    `select o.id::text as id, o.tenant_id::text as tenant_id, t.database_id,
            to_char(o.not_before at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') as not_before,
            t.name, t.subdomain, b.billing_user_id::text as billing_user_id,
            coalesce(r.audit_keep_years, $3)::int as years, t.status <> 'closed' as ended
       from platform.tenant_operations o
       join platform.tenants t on t.id = o.tenant_id
       left join platform.tenant_billing b on b.tenant_id = o.tenant_id
       left join platform.tenant_retention r on r.tenant_id = o.tenant_id
      where o.kind = 'delete' and o.state = 'queued'
        and o.requested_by is null and o.reason = $2
        and o.notice_sent_at is null and not ${switchedOffSql('o')}
        and (case when o.state = 'queued' then coalesce(${GONE_AT_SQL} <= o.created_at, false)
                  else false end)
        and ${canBeToldSql('o.tenant_id')}
        and ($1::uuid[] is null or o.tenant_id = any($1::uuid[]))
        and ($4::text[] is null or t.database_id = any($4::text[]))
      order by o.progress->>'noticeTriedAt' nulls first, o.created_at, o.id
      limit ${NOTICE_BATCH}`,
    [
      ctx.tenantIds ? [...ctx.tenantIds] : null,
      AUTOMATIC_REASON,
      DEFAULT_AUDIT_KEEP_YEARS,
      ctx.databaseIds ? [...ctx.databaseIds] : null,
    ],
  );
  // Tried in vain: it goes behind the others, and the next hour tries again.
  const later = async (id: string): Promise<void> => {
    report.failed += 1;
    await db.query(
      `update platform.tenant_operations
          set progress = progress || jsonb_build_object('noticeTriedAt', $2::text)
        where id = $1::uuid and notice_sent_at is null`,
      [id, ctx.now.toISOString()],
    );
  };
  for (const op of pending) {
    if (ctx.left() < SEND_RESERVE_MS) {
      report.stopped = true;
      break;
    }
    const email = op.billing_user_id ? await userEmail(db, op.billing_user_id) : null;
    if (!plausibleAddress(email)) {
      report.noBillingUser += 1;
      continue;
    }
    // Behind the others too, so that they never fill every run.
    if (asks.failed(op.database_id)) {
      await later(op.id);
      continue;
    }
    let posted: boolean;
    try {
      posted = await asks.ask(op.tenant_id, op.database_id, ctx.left());
    } catch (error) {
      console.error(
        `lifecycle: posted_documents.unreadable tenant ${op.tenant_id} ${scrubError(error)}`,
      );
      await later(op.id);
      continue;
    }
    if (posted) {
      // Not one that staff took over meanwhile.
      const ended = await db.query(
        `update platform.tenant_operations
            set state = 'cancelled', error_code = $2, finished_at = now()
          where id = $1::uuid and state = 'queued' and requested_by is null and reason = $3
            and notice_sent_at is null
        returning id`,
        [op.id, POSTED_DOCUMENTS, AUTOMATIC_REASON],
      );
      report.withheld += ended.length;
      continue;
    }
    // It bought a plan a moment ago: nobody reads then that it will be deleted. The next hour withdraws it.
    if (op.ended) {
      const [still] = await db.query<{ gone: boolean }>(
        `select ${CLOSED_OR_GONE_SQL} as gone from platform.tenants t where t.id = $1::uuid`,
        [op.tenant_id],
      );
      if (still?.gone !== true) continue;
    }
    // The day the mail names; the deletion is moved to it when the mail went.
    const deleteAt = deletionDay(new Date(op.not_before), await databaseNow());
    try {
      const words = noticeText(
        { name: op.name, subdomain: op.subdomain, day: dayOf(deleteAt), years: op.years },
        'en',
        op.ended,
      );
      const content = await platformNoticeMessage(email, {
        ...words,
        link: `${workspaceOrigin(`${op.subdomain}.${tenantDomain()}`)}${op.ended ? '/billing' : ''}`,
      });
      await send({
        ...content,
        platform: true,
        tenantId: op.tenant_id,
        idempotencyKey: `lifecycle-notice:${op.id}`,
      });
    } catch (error) {
      console.error(`lifecycle: notice.send_failed operation ${op.id} ${scrubError(error)}`);
      await later(op.id);
      continue;
    }
    // Read after the send: the 7 days begin when the mail has gone.
    const sentAt = await databaseNow();
    const kept = Math.max(deleteAt.getTime(), sentAt.getTime() + NOTICE_LEAD_MS);
    await db.query(
      `update platform.tenant_operations
          set notice_sent_at = $2::timestamptz, progress = progress - 'notice' - 'noticeTriedAt',
              not_before = greatest(not_before, $3::timestamptz)
        where id = $1::uuid and notice_sent_at is null and state in ('queued', 'running')`,
      [op.id, sentAt.toISOString(), new Date(kept).toISOString()],
    );
    report.sent += 1;
  }
  return report;
}
