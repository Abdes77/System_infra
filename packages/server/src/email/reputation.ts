// A tenant's reputation is kept apart by pausing that tenant (design part 9, 2.31). After a new
// bounce or complaint the events route counts the tenant's external messages of the last 7 days
// that have a final status (only those created after staff last resumed the tenant, so a resume
// is not undone by the messages that caused the pause); with at least 100, a bounce share above 5 % or a complaint share
// above 0.1 % pauses the tenant's external mail (`email_tenant_pause`) and, only when this call
// paused it, emails the alert address of the tenant's email settings as platform mail. Mail to
// members goes on: the tenant path refuses only external mail of a paused tenant.
import { type EmailPauseReason, getTenantDb, platformApi } from '@erp/db';
import { sendEmail } from '../adapters/email.ts';
import { scrubError } from '../adapters/scrub.ts';
import { sendingPausedMessage } from '../emails/index.ts';
import { cleanName, plausibleAddress } from './sender.ts';

/** The days counted back from now. */
export const RATE_WINDOW_DAYS = 7;
/** Fewer final messages than this in the window never pause. */
export const RATE_MIN_MESSAGES = 100;
/** A bounce share above 5 % pauses: bounced * 100 > total * 5. */
const BOUNCE_PERCENT = 5;
/** A complaint share above 0.1 % pauses: complained * 1000 > total * 1. */
const COMPLAINT_PER_MILLE = 1;

/** The statuses a message keeps once the provider told its fate. */
export const FINAL_STATUSES = ['delivered', 'bounced', 'complained'] as const;

export interface FinalCounts {
  total: number;
  bounced: number;
  complained: number;
}

/** Why the counts pause the tenant (bounces before complaints), or null. */
export function rateVerdict(counts: FinalCounts): Exclude<EmailPauseReason, 'staff'> | null {
  const { total, bounced, complained } = counts;
  if (total < RATE_MIN_MESSAGES) return null;
  if (bounced * 100 > total * BOUNCE_PERCENT) return 'bounce_rate';
  if (complained * 1000 > total * COMPLAINT_PER_MILLE) return 'complaint_rate';
  return null;
}

export interface RateCheck {
  counts: FinalCounts;
  /** The reason the counts crossed a threshold, or null. */
  reason: Exclude<EmailPauseReason, 'staff'> | null;
  /** True only when this call paused the tenant. */
  paused: boolean;
  /** True when the alert was sent. */
  alerted: boolean;
}

/**
 * The rate check of 2.31 for one tenant. Reads the counts and the alert address in one tenant
 * read; pauses through `email_tenant_pause` and alerts only when that call paused the tenant. A
 * failed alert is logged, not thrown: the pause stands either way.
 */
export async function checkSendingRate(tenantId: string): Promise<RateCheck> {
  const api = platformApi();
  // The window starts 7 days ago, or at the last staff resume when that is later.
  const { resumedAt } = await api.email_tenant_info(tenantId);
  const db = getTenantDb(tenantId);
  const { counts, alertEmail } = await db.read(async (tx) => {
    const [row] = await tx.query<{ total: number; bounced: number; complained: number }>(
      `select count(*)::int as total,
              count(*) filter (where status = 'bounced')::int as bounced,
              count(*) filter (where status = 'complained')::int as complained
         from tenant.email_messages
        where tenant_id = $1::uuid and audience = 'external'
          and created_at >= now() - make_interval(days => $2::int)
          and ($4::timestamptz is null or created_at > $4::timestamptz)
          and status = any($3::text[])`,
      [tx.tenantId, RATE_WINDOW_DAYS, [...FINAL_STATUSES], resumedAt],
    );
    const [settings] = await tx.query<{ alert_email: string | null }>(
      `select alert_email from tenant.email_settings where tenant_id = $1::uuid`,
      [tx.tenantId],
    );
    return {
      counts: {
        total: Number(row?.total ?? 0),
        bounced: Number(row?.bounced ?? 0),
        complained: Number(row?.complained ?? 0),
      },
      alertEmail: settings?.alert_email ?? null,
    };
  });
  const reason = rateVerdict(counts);
  if (!reason) return { counts, reason, paused: false, alerted: false };
  const paused = await api.email_tenant_pause(tenantId, reason);
  if (!paused) return { counts, reason, paused, alerted: false };
  console.info(`email: paused tenant=${tenantId} reason=${reason}`);
  if (!plausibleAddress(alertEmail)) return { counts, reason, paused, alerted: false };
  try {
    const info = await api.email_tenant_info(tenantId);
    const content = await sendingPausedMessage(alertEmail, {
      tenant: cleanName(info.name, 80) || info.subdomain,
      reason,
    });
    await sendEmail({ ...content, platform: true, tenantId });
    return { counts, reason, paused, alerted: true };
  } catch (error) {
    console.error(`email: pause_alert_failed tenant=${tenantId} ${scrubError(error)}`);
    return { counts, reason, paused, alerted: false };
  }
}
