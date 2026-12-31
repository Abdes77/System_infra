// The job `sso.domains.recheck` (docs/design/part-12.md 2.17, 4.4; step T12ES05): a schedule runs
// it daily per tenant. For each verified domain of the tenant it looks for the TXT record again.
// Found: `last_checked_at = now()` (it means "the last time the record was found"; the table has
// no other column for it). Not found, and the last time it was found (`last_checked_at`, else
// `verified_at`) is 7 days ago or more: `verified_at = null` (`sso.domain.unverify`) and one email
// to the tenant's admins. Not found for a shorter time: nothing changes. Domains that are not
// verified are not rechecked. A tenant holding neither `signin.sso` nor `signin.scim` is skipped,
// unless its saved sign-in policy relies on company sign-on (J-3): its domains then still decide who
// is let in.
// The lookups run side by side (each gives up after 3 seconds, so the run stays well within the
// job's 20 seconds); a lookup that fails counts as not found.
import { platformApi } from '@erp/db';
import { defineJob, defineSchedule, type JobContext, jobByName } from '@erp/jobs';
import { sendEmail } from '../adapters/email.ts';
import { scrubError } from '../adapters/scrub.ts';
import { reliesOnSso, savedPolicyRow } from '../auth/index.ts';
import { cleanName } from '../email/sender.ts';
import { ssoDomainUnverifiedMessage } from '../emails/index.ts';
import {
  foundChange,
  listDomains,
  NothingFound,
  NothingToUnverify,
  recordFound,
  recordName,
  unverifyChange,
} from '../sso/domains.ts';
import { holdsAnyFeature } from '../sso/features.ts';
import { tenantAdmins } from '../tenant-admins.ts';

export const SSO_DOMAINS_RECHECK_JOB = 'sso.domains.recheck';
/** A verified domain whose record has not been found for this long is no longer verified. */
export const UNVERIFY_AFTER_MS = 7 * 86_400_000;
/** The language of the mail (the catalog has English only, as `billing.notice`). */
const MAIL_LANG = 'en';

/** The idempotency key of one admin's mail about one domain. */
export const unverifiedMailKey = (runKey: string, domain: string, userId: string): string =>
  `${runKey}:${domain}:${userId}`;

/** One run of `sso.domains.recheck` at `now` (default: the current time). */
export async function ssoDomainsRecheckRun(
  ctx: JobContext,
  options: { now?: Date } = {},
): Promise<void> {
  const now = options.now ?? new Date();
  const runtime = await platformApi().tenant_runtime(ctx.tenantId);
  if (!runtime) return;
  if (!holdsAnyFeature(runtime.features) && !reliesOnSso(await savedPolicyRow(ctx.tenantId)))
    return;
  const verified = (await listDomains(ctx.db)).filter((d) => d.verifiedAt !== null);
  if (verified.length === 0) return;

  const lookups = await Promise.all(
    verified.map(async (d) => ({ d, found: await recordFound(d.domain, d.token) })),
  );
  const found = lookups.filter((l) => l.found).map((l) => l.d);
  const cutoff = new Date(now.getTime() - UNVERIFY_AFTER_MS);
  const lost = lookups.filter((l) => {
    if (l.found) return false;
    return (l.d.lastCheckedAt ?? (l.d.verifiedAt as Date)) <= cutoff;
  });

  if (found.length > 0) {
    try {
      await ctx.commit(foundChange(ctx.tenantId, ctx.actor, found));
    } catch (error) {
      // Every one of them was removed meanwhile.
      if (!(error instanceof NothingFound)) throw error;
    }
  }
  const unverified: string[] = [];
  for (const { d } of lost) {
    try {
      await ctx.commit(unverifyChange(ctx.actor, d.domain, cutoff));
      unverified.push(d.domain);
    } catch (error) {
      // An admin's check found the record meanwhile, or the domain is gone: nothing to tell.
      if (!(error instanceof NothingToUnverify)) throw error;
    }
  }
  if (unverified.length === 0) return;

  // The admins are told once per domain; a failed mail is thrown after every one was tried, so the
  // failure is reported. A retried run finds the domain unverified already and does not mail again
  // (docs/DECISIONS.md, T12ES05).
  const [admins, info] = await Promise.all([
    tenantAdmins(ctx.tenantId),
    platformApi().email_tenant_info(ctx.tenantId),
  ]);
  const tenant = cleanName(info.name, 80) || info.subdomain;
  const failures: unknown[] = [];
  for (const domain of unverified) {
    for (const admin of admins.filter((a) => a.email)) {
      ctx.signal.throwIfAborted();
      try {
        const message = await ssoDomainUnverifiedMessage(admin.email, {
          tenant,
          domain,
          record: recordName(domain),
          lang: MAIL_LANG,
        });
        // The platform's notice about the tenant's company sign-on to its admins (docs/HOWTO.md
        // "Send email"): platform mail, counted for the tenant.
        await sendEmail({
          ...message,
          platform: true,
          tenantId: ctx.tenantId,
          idempotencyKey: unverifiedMailKey(ctx.idempotencyKey, domain, admin.userId),
        });
      } catch (error) {
        console.error(`sso.domains.recheck: a mail failed ${scrubError(error)}`);
        failures.push(error);
      }
    }
  }
  if (failures.length > 0) {
    throw new Error(`${SSO_DOMAINS_RECHECK_JOB}: ${failures.length} emails failed`, {
      cause: failures[0],
    });
  }
}

/** Defines `sso.domains.recheck` and its daily schedule, unless this process knows it already. */
export function registerSsoDomainsRecheckJob(): void {
  if (jobByName(SSO_DOMAINS_RECHECK_JOB)) return;
  const job = defineJob({
    name: SSO_DOMAINS_RECHECK_JOB,
    queue: 'automation',
    feature: 'core',
    handler: (ctx) => ssoDomainsRecheckRun(ctx),
  });
  defineSchedule({ name: SSO_DOMAINS_RECHECK_JOB, job, everySeconds: 86400 });
}
