// The job `email-daily` (design part 9, 2.28, 2.48 and 4.4 "Domains, senders, settings"). The
// every-minute route calls it for each tenant, within the route's budget:
//
// 1. The tenant's due sending domains (`email_domains_due`), whether or not the workspace still
//    has the feature `email.domains`: `sender.ts` sends from a verified domain whatever the
//    feature, so a domain that is used must stay re-checked. A pending domain is asked again
//    every hour and becomes `failed` after 7 days; a verified one is read again once a day, and
//    one that no longer verifies becomes `failed` at once (mail falls back from the next message),
//    with an `email_domain.fail` audit row and, when the settings hold an alert address, platform
//    mail to it. A provider error leaves the domain's status as it was and moves its next check
//    an hour on, so the next minute's sweep does not ask again. A `failed` domain is not asked:
//    the administrator's "Check now" brings it back.
// 2. The cleanup, once a UTC day: at most 1,000 messages older than 90 days per call in one
//    `commitChange` (`email.prune`); a call that leaves fewer than that behind writes
//    `last_daily_on` = today in the same change, so a large log takes several calls.
import { type Actor, commitChange, type EmailDomain, getTenantDb, platformApi } from '@erp/db';
import { sendEmail } from '../adapters/email.ts';
import { type EmailProvider, emailProvider } from '../adapters/email-provider.ts';
import { scrubError } from '../adapters/scrub.ts';
import type { Budget, CronJob } from '../cron.ts';
import { domainFailedMessage } from '../emails/index.ts';
import { checkDmarc, type TxtResolver } from './dmarc.ts';
import { recordsJson } from './domains.ts';
import { cleanName, plausibleAddress } from './sender.ts';

/** The system actor of the job. */
const JOB_ACTOR: Actor = { userId: null, staffId: null, requestId: 'email-daily' };

const HOUR_MS = 60 * 60 * 1000;
const DAY_MS = 24 * HOUR_MS;
/** A domain still pending after this long becomes `failed`. */
export const PENDING_MAX_MS = 7 * DAY_MS;
/** The most messages one call of the cleanup deletes. */
export const PRUNE_BATCH = 1000;
/** Messages older than this many days are deleted. */
export const LOG_KEEP_DAYS = 90;

/** What tests may replace: the provider, the DNS lookup of DMARC and the clock. */
export interface EmailDailyDeps {
  /** Default: `emailProvider()`. */
  provider?: EmailProvider;
  /** Default: the fake without RESEND_API_KEY, else `node:dns/promises`. */
  resolveTxt?: TxtResolver;
  /** Default: the real time. */
  now?: () => Date;
}

type Detail = Record<string, string | number | boolean | null>;

/** One audit row and one event of the job (`email_domain.verify` or `email_domain.fail`). */
async function audit(
  tenantId: string,
  action: 'email_domain.verify' | 'email_domain.fail',
  detail: { domain: string } & Detail,
): Promise<void> {
  await commitChange(getTenantDb(tenantId), {
    actor: JOB_ACTOR,
    action,
    object: { kind: 'email_domain', id: detail.domain },
    authorize: async () => {},
    validate: async () => {},
    apply: async () => detail,
    audit: (result) => result,
    events: (result) => [{ topic: action, payload: result }],
  });
}

/** The warning mail to the settings' alert address, when there is one; a failure is logged. */
async function alertDomainFailed(tenantId: string, domain: string): Promise<void> {
  try {
    const alertEmail = await getTenantDb(tenantId).read(async (tx) => {
      const [row] = await tx.query<{ alert_email: string | null }>(
        `select alert_email from tenant.email_settings where tenant_id = $1::uuid`,
        [tx.tenantId],
      );
      return row?.alert_email ?? null;
    });
    if (!plausibleAddress(alertEmail)) return;
    const info = await platformApi().email_tenant_info(tenantId);
    const content = await domainFailedMessage(alertEmail, {
      tenant: cleanName(info.name, 80) || info.subdomain,
      domain,
    });
    await sendEmail({ ...content, platform: true, tenantId });
  } catch (error) {
    console.error(`email: domain_alert_failed tenant=${tenantId} ${scrubError(error)}`);
  }
}

/** Moves the next check of a domain, leaving everything else as it was. */
async function postpone(tenantId: string, domain: string, at: Date): Promise<void> {
  await platformApi().email_domain_set(tenantId, domain, { nextCheckAt: at });
}

/** Checks one due domain (module comment, 1); a `failed` domain is left alone. */
async function sweepDomain(
  tenantId: string,
  d: EmailDomain,
  provider: EmailProvider,
  deps: EmailDailyDeps,
  now: Date,
): Promise<void> {
  if (d.status === 'failed') return;
  const api = platformApi();
  const later = (ms: number) => new Date(now.getTime() + ms);

  if (d.status === 'pending' && now.getTime() - d.createdAt.getTime() > PENDING_MAX_MS) {
    await api.email_domain_set(tenantId, d.domain, {
      status: 'failed',
      failedSince: now,
      checkedAt: now,
      nextCheckAt: later(DAY_MS),
    });
    await audit(tenantId, 'email_domain.fail', { domain: d.domain, reason: 'pending_expired' });
    return;
  }

  let answer: Awaited<ReturnType<EmailProvider['getDomain']>>;
  try {
    if (!d.providerId) throw new Error('email: the domain has no provider id');
    // A verified domain is only read; a pending one is asked to verify first.
    if (d.status === 'pending') await provider.verifyDomain(d.providerId);
    answer = await provider.getDomain(d.providerId);
  } catch (error) {
    console.error(
      `email: daily check of a domain failed for tenant ${tenantId}`,
      scrubError(error),
    );
    await postpone(tenantId, d.domain, later(HOUR_MS));
    return;
  }

  if (d.status === 'verified' && answer.status !== 'verified') {
    // The records broke: from here on `sender.ts` no longer uses the domain.
    await api.email_domain_set(tenantId, d.domain, {
      status: 'failed',
      records: recordsJson(answer.records),
      failedSince: now,
      checkedAt: now,
      nextCheckAt: later(DAY_MS),
    });
    await audit(tenantId, 'email_domain.fail', {
      domain: d.domain,
      reason: 'verification_lost',
      provider: answer.status,
    });
    await alertDomainFailed(tenantId, d.domain);
    return;
  }

  const verified = answer.status === 'verified';
  const failed = answer.status === 'failed';
  const dmarc = verified
    ? await checkDmarc(d.domain, deps.resolveTxt ? { resolveTxt: deps.resolveTxt } : {})
    : null;
  await api.email_domain_set(tenantId, d.domain, {
    status: answer.status,
    records: recordsJson(answer.records),
    checkedAt: now,
    nextCheckAt: later(verified ? DAY_MS : HOUR_MS),
    ...(dmarc ? { dmarc } : {}),
    ...(verified && !d.verifiedAt ? { verifiedAt: now } : {}),
    ...(failed ? { failedSince: d.failedSince ?? now } : {}),
  });
  if (d.status === 'pending' && verified) {
    await audit(tenantId, 'email_domain.verify', { domain: d.domain, result: 'verified', dmarc });
  } else if (failed) {
    await audit(tenantId, 'email_domain.fail', { domain: d.domain, reason: 'provider_failed' });
  }
}

/**
 * The cleanup of the log (module comment, 2): nothing when `last_daily_on` is today (UTC), else
 * one batch of old messages, and `last_daily_on` when the batch was not full. Answers the number
 * of messages deleted.
 */
async function cleanLog(tenantId: string): Promise<number> {
  const db = getTenantDb(tenantId);
  const due = await db.read(async (tx) => {
    const [row] = await tx.query<{ due: boolean }>(
      `select coalesce(
                (select last_daily_on < (now() at time zone 'utc')::date
                   from tenant.email_settings where tenant_id = $1::uuid), true) as due`,
      [tx.tenantId],
    );
    return row?.due ?? true;
  });
  if (!due) return 0;
  const result = await commitChange(db, {
    actor: JOB_ACTOR,
    action: 'email.prune',
    object: { kind: 'email_messages', id: tenantId },
    authorize: async () => {},
    validate: async () => {},
    apply: async (tx) => {
      const [row] = await tx.query<{ n: number }>(
        `with gone as (
           delete from tenant.email_messages m
            using (select id from tenant.email_messages
                    where tenant_id = $1::uuid
                      and created_at < now() - make_interval(days => $2::int)
                    limit $3::int) old
            where m.tenant_id = $1::uuid and m.id = old.id
            returning 1)
         select count(*)::int as n from gone`,
        [tx.tenantId, LOG_KEEP_DAYS, PRUNE_BATCH],
      );
      const deleted = Number(row?.n ?? 0);
      const finished = deleted < PRUNE_BATCH;
      if (finished) {
        await tx.query(
          `insert into tenant.email_settings (tenant_id, last_daily_on)
           values ($1::uuid, (now() at time zone 'utc')::date)
           on conflict (tenant_id) do update set last_daily_on = excluded.last_daily_on`,
          [tx.tenantId],
        );
      }
      return { deleted, finished };
    },
    audit: (r) => r,
    events: (r) => [{ topic: 'email.prune', payload: r }],
  });
  return result.deleted;
}

/** What one run did: the domains asked and the messages deleted. */
export interface EmailDailyResult {
  checked: number;
  deleted: number;
}

/** The work of the job for one tenant. */
export async function runEmailDaily(
  tenantId: string,
  budget: Budget,
  deps: EmailDailyDeps = {},
): Promise<EmailDailyResult> {
  const result: EmailDailyResult = { checked: 0, deleted: 0 };
  const now = (deps.now ?? (() => new Date()))();
  const due = await platformApi().email_domains_due(tenantId);
  if (due.length > 0) {
    const provider = deps.provider ?? emailProvider();
    for (const d of due) {
      if (budget.expired()) return result;
      try {
        await sweepDomain(tenantId, d, provider, deps, now);
        result.checked += 1;
      } catch (error) {
        console.error(
          `email: daily sweep of a domain failed for tenant ${tenantId}`,
          scrubError(error),
        );
      }
    }
  }
  if (budget.expired()) return result;
  result.deleted = await cleanLog(tenantId);
  return result;
}

/** The job of the scheduled route: the route walks the tenants, the job works for one of them. */
export function emailDailyJob(deps: EmailDailyDeps = {}): CronJob {
  return {
    name: 'email-daily',
    async run(tenantId, budget) {
      await runEmailDaily(tenantId, budget, deps);
    },
  };
}
