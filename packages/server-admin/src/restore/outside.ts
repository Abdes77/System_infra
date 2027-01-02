// The rows outside schema `tenant` that name a tenant (design part 38, 2.4, 2.6 to 2.8): every
// table of the platform database (`platform`, `auth`, `staff`) and of a tenant database outside
// `tenant` (`jobs`, `meta`, `hosting`, the queue's schema `pgboss`) with a column `tenant_id`,
// `organization_id` or `reference_id`, plus `platform.tenants` and `auth.organization`, keyed
// `<schema>.<table>`, with what a tenant restore does with its rows and why.
// `packages/server-admin/test/restore/outside.test.ts` reads the catalog and fails for an
// unlisted table and for a listed table that does not exist. A track that adds such a table adds
// its entry here. Keep each entry on one line.

/**
 * - `keep`: the live rows stay as they are;
 * - `auth_restore`: membership follows the snapshot only where that narrows access (2.7);
 * - `sessions_end`: every session of the tenant is deleted, everyone signs in again (2.7);
 * - `pointers`: the queue pointers are rebuilt from the outbox after the swap (2.6).
 */
export type OutsideTreatment = 'keep' | 'auth_restore' | 'sessions_end' | 'pointers';

export interface OutsideInfo {
  treatment: OutsideTreatment;
  reason: string;
}

/** Tables listed whatever their columns: the tenant's own platform row and its organization. */
export const OUTSIDE_ALWAYS: readonly string[] = ['platform.tenants', 'auth.organization'];

/** The columns that make a table outside schema `tenant` name a tenant. */
export const OUTSIDE_TENANT_COLUMNS: readonly string[] = [
  'tenant_id',
  'organization_id',
  'reference_id',
];

// biome-ignore format: one entry per line, so tracks adding tables merge cleanly
export const RESTORE_OUTSIDE: Record<string, OutsideInfo> = {
  'auth.member': { treatment: 'auth_restore', reason: 'membership follows the snapshot only where that narrows access; members added after the moment are removed' },
  'auth.invitation': { treatment: 'auth_restore', reason: 'invitations created after the moment are deleted so their links stop working; older ones stay live' },
  'auth.session': { treatment: 'sessions_end', reason: 'every session of the tenant ends so everyone signs in again and device copies are wiped' },
  'auth.organization': { treatment: 'keep', reason: 'the organization holds the Stripe customer; Stripe is the truth for money' },
  'auth.subscription': { treatment: 'keep', reason: 'the subscription is billing state; Stripe is the truth for money' },
  'jobs.due': { treatment: 'pointers', reason: 'pointers are rebuilt from the outbox after the swap; a pointer is only a hint' },
  'feed.ticks': { treatment: 'keep', reason: 'a tick is a pointer to a transaction that happened; transaction numbers only rise, so it is never rewound' },
  'jobs.failures': { treatment: 'keep', reason: 'failures are evidence of what happened and stay' },
  'hosting.tenants': { treatment: 'keep', reason: 'which database serves the tenant is a platform decision of the moves; a restore never rewinds where the tenant is served' },
  'platform.tenants': { treatment: 'keep', reason: 'name, subdomain, status, plan, branding and database are platform decisions a tenant moment does not change' },
  'platform.tenant_domains': { treatment: 'keep', reason: 'DNS and certificates are outside facts' },
  'platform.portal_domains': { treatment: 'keep', reason: 'portal names: DNS, certificates and the hosting project are outside facts' },
  'platform.hostname_holds': { treatment: 'keep', reason: 'who held a name last is an outside fact, as DNS is; the row outlives its tenant on purpose, without the tenant id' },
  'platform.hosting_calls': { treatment: 'keep', reason: 'calls to the hosting that are under way: an outside fact that runs out in minutes' },
  'platform.site_domains': { treatment: 'keep', reason: 'website names: DNS, certificates and the hosting project are outside facts' },
  'platform.site_states': { treatment: 'keep', reason: 'a copy for the list of staff of website rows a restore keeps too; the jobs `sites.state` and `sites.states` write the live state again' },
  'platform.site_reports': { treatment: 'keep', reason: 'what visitors reported to staff and what staff made of it: a record of the outside world' },
  'platform.site_measures': { treatment: 'keep', reason: 'how many requests the websites had: what happened outside, kept 72 hours' },
  'platform.tenant_billing': { treatment: 'keep', reason: 'billing state; Stripe is the truth for money' },
  'platform.tenant_prices': { treatment: 'keep', reason: 'which price staff gave the tenant is a decision with its own log, and it may have been told and put on the subscription at Stripe since' },
  'platform.billing_notices': { treatment: 'keep', reason: 'records the outside world: billing reminders already claimed or mailed are never mailed again' },
  'platform.revenue_entries': { treatment: 'keep', reason: 'what a tenant paid is a record of the outside world; Stripe is the truth for money' },
  'platform.meter_reports': { treatment: 'keep', reason: 'records the outside world: use already reported to Stripe, or under way, is never reported again' },
  'platform.tenant_overrides': { treatment: 'keep', reason: 'staff decisions with their own audit' },
  'platform.tenant_restore_runs': { treatment: 'keep', reason: 'the restore runs themselves: the record of what was restored' },
  'platform.tenant_operations': { treatment: 'keep', reason: 'deletions and exports already run or queued are a record of work done outside the tenant data; a restore must not rewind them' },
  'platform.tenant_retention': { treatment: 'keep', reason: 'retention settings are a staff decision on the tenant request that a tenant moment does not change' },
  'platform.retained_archives': { treatment: 'keep', reason: 'retained files exist outside the database and must be kept for their legal term whatever moment the tenant data returns to' },
  'platform.deletion_certificates': { treatment: 'keep', reason: 'a certificate is the evidence of a deletion that already happened' },
  'platform.usage_daily': { treatment: 'keep', reason: 'the meter bills and only moves forward' },
  'platform.signups': { treatment: 'keep', reason: 'records the outside world: how the tenant signed up' },
  'platform.funnel_events': { treatment: 'keep', reason: 'records the outside world: the signup funnel' },
  'platform.handoffs': { treatment: 'keep', reason: 'records the outside world: sign-in handoffs already made' },
  'platform.email_domains': { treatment: 'keep', reason: 'sending domains are DNS facts outside the database' },
  'platform.email_sends': { treatment: 'keep', reason: 'mail already sent cannot be unsent; the meter counts it' },
  'platform.email_tenant_state': { treatment: 'keep', reason: 'the platform decision on the tenant sending mail, from outside facts' },
  'platform.service_credits': { treatment: 'keep', reason: 'credits given are billing evidence' },
  'platform.trial_uses': { treatment: 'keep', reason: 'records the outside world: one card-less trial per address ever, so the abuse rule must survive a restore' },
  'platform.tenant_health': { treatment: 'keep', reason: 'a snapshot of measured facts that the next health pass rewrites' },
  'platform.inbox_routes': { treatment: 'keep', reason: 'a route maps a provider account to the tenant channel holding it; channels are kept live, so their routes stay with them' },
  'platform.record_type_moves': { treatment: 'keep', reason: 'the mirror of type moves the tenant database reports, with staff requests; generated tables are not rewound by a restore' },
  'platform.tenant_config_state': { treatment: 'keep', reason: 'a mirror of the published configuration that the tenant reports after each publish and the staff side corrects' },
  'platform.staff_tenant_tasks': { treatment: 'keep', reason: 'work staff asked for and its answer, cleared within minutes and gone after a day; a task that ran did so, whatever moment the tenant data returns to' },
  'meta.generated_migrations': { treatment: 'keep', reason: 'the ledger of the DDL run in this database; generated tables are not rewound by a restore, so neither is the record of their making' },
  'platform.scripts': { treatment: 'keep', reason: 'staff decisions and the code they approved live outside the tenant database; restoring the tenant data must not rewind them' },
  'platform.script_versions': { treatment: 'keep', reason: 'versions and their approvals are staff decisions kept outside the tenant database; a restore must not rewind them' },
  'platform.script_tenant_policy': { treatment: 'keep', reason: 'a staff block on the tenant scripts is a staff decision a tenant moment does not change' },
  'platform.script_deployments': { treatment: 'keep', reason: 'sandbox copies exist outside the database; the sweep removes them, a restore must not forget them' },
  'platform.script_operations': { treatment: 'keep', reason: 'queued and finished script work is a record of what was done outside the tenant database' },
  'platform.api_key_hours': { treatment: 'keep', reason: 'records the calls made from outside with the API keys; a restore must not rewind what happened' },
  'platform.oauth_states': { treatment: 'keep', reason: 'one-time states of OAuth flows in progress, ten minutes long; a restore must never bring a used state back' },
  'platform.schedule_hook_routes': { treatment: 'keep', reason: 'a route maps a Calendly webhook key to the tenant connection holding it; the webhook subscription at Calendly is an outside fact a restore cannot rewind' },
  'platform.experiment_touches': { treatment: 'keep', reason: 'counts of acts that a limit refused are evidence of what happened; a restore must not lower them' },
  'platform.payment_accounts': { treatment: 'keep', reason: "the provider's account is an outside fact: a restore must not bring back a disconnected account or an old state, and every closed one stays so that late refunds and disputes still find their tenant" },
  'platform.experiment_switches': { treatment: 'keep', reason: 'switching testing off is a staff decision a tenant moment does not change' },
  'platform.experiment_index': { treatment: 'keep', reason: 'a signpost to the tests of the tenant, which are kept live, so their index rows stay with them' },
  'platform.automation_switches': { treatment: 'keep', reason: 'a freeze or a return to the text of the code is a decision of staff or of the tick, outside the tenant database; restoring the tenant data must not rewind it' },
  'platform.automation_totals': { treatment: 'keep', reason: 'counts of what a version of an automation did for the tenant on a day; the work was done, and a version is judged by it, whatever moment the tenant data returns to' },
  'platform.rollout_targets': { treatment: 'keep', reason: 'what a rollout planned and applied is history a tenant restore does not rewind' },
  'platform.ads_pace_tenants': { treatment: 'keep', reason: 'counts requests already sent to an advertising platform in the last hour; a restore cannot unsend them' },
  'platform.ads_alarms': { treatment: 'keep', reason: 'counts of what happened at an advertising platform, behind the staff alarm; a restore must not silence it' },
  'platform.intake_profile_offers': { treatment: 'keep', reason: 'a withdrawal must survive a restore, and offers record what the workspace agreed to share' },
};

/** A table of the catalog outside schema `tenant`; `namesTenant` when it has one of the columns. */
export interface OutsideTable {
  name: string;
  namesTenant: boolean;
}

const TREATMENTS: readonly OutsideTreatment[] = [
  'keep',
  'auth_restore',
  'sessions_end',
  'pointers',
];

/**
 * One message per found table that must be listed and is not (one of the columns, or
 * `OUTSIDE_ALWAYS`), per listed table that was not found, and per entry with an unknown
 * treatment or without a reason. Empty when the list matches the catalog.
 */
export function outsideIssues(
  found: Iterable<OutsideTable>,
  listed: Record<string, OutsideInfo>,
): string[] {
  const tables = new Map<string, boolean>();
  for (const t of found) tables.set(t.name, (tables.get(t.name) ?? false) || t.namesTenant);
  const issues: string[] = [];
  const mustList = [...OUTSIDE_ALWAYS, ...[...tables].filter(([, n]) => n).map(([name]) => name)];
  for (const name of [...new Set(mustList)].sort()) {
    if (!Object.hasOwn(listed, name)) {
      issues.push(`${name}: names a tenant and has no entry in RESTORE_OUTSIDE`);
    }
  }
  for (const [name, info] of Object.entries(listed).sort(([x], [y]) => x.localeCompare(y))) {
    if (!tables.has(name)) issues.push(`${name}: entry in RESTORE_OUTSIDE without a table`);
    if (!TREATMENTS.includes(info.treatment)) {
      issues.push(`${name}: unknown treatment "${String(info.treatment)}"`);
    }
    if (typeof info.reason !== 'string' || info.reason.trim() === '') {
      issues.push(`${name}: no reason`);
    }
  }
  return issues;
}
