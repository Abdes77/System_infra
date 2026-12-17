// `me.get`: who is signed in, where, with what.
import { platformApi } from '@erp/db';
import { daysLeft } from '../billing/index.ts';
import { permissionsVersion } from '../context.ts';
import { type TenantContext, tenantContext } from '../middleware/context.ts';
import { openApprovalCount } from '../workflows/approvals.ts';
import { impl } from './base.ts';
import { inboxOf } from './notifications.ts';

/** Tenants whose first opening this process has already recorded (`funnel_track` records it once). */
const opened = new Set<string>();

/** Records `workspace_first_opened` the first time a tenant's `me.get` is called. */
async function trackFirstOpen(tenantId: string): Promise<void> {
  if (opened.has(tenantId)) return;
  try {
    await platformApi().funnel_track(null, tenantId, 'workspace_first_opened');
    opened.add(tenantId);
  } catch {
    // A failed funnel record must not fail the call; the next call tries again.
  }
}

const iso = (d: Date): string => d.toISOString();

/**
 * What `me.get` answers for the member of a request: who is signed in, where, with what. Shared
 * by `me.get` and `device.open`, so the `me` a warm start seeds equals `me.get`'s. It records
 * nothing (it reads the unread count of the inbox for a tenant with `notifications.inbox`, and
 * the caller's open approvals, counted up to 100, for a tenant with `workflows.approvals`).
 */
export async function buildMe(ctx: TenantContext) {
  const { tenant, user, session, runtime, features, config, configVersion, grants, db } = ctx;
  const { attributesHash } = ctx;
  const { stage, restrictedAt, shutAt, state, trialEndsAt } = runtime.billing;
  // The alert counts down to the day changes stop (the read-only stage); `locked` is the shut.
  let billingAlert: { pastDueSince: string; lockAt: string | null; daysLeft: number } | null = null;
  if (runtime.pastDueSince && restrictedAt && runtime.billingUserId === user.id) {
    billingAlert = {
      pastDueSince: iso(runtime.pastDueSince),
      lockAt: iso(restrictedAt),
      daysLeft: stage === 'restricted' || stage === 'shut' ? 0 : daysLeft(restrictedAt),
    };
  }
  return {
    user: { id: user.id, email: user.email, name: user.name },
    tenant: { id: tenant.id, name: tenant.name, subdomain: tenant.subdomain },
    roles: config.roles.filter((r) => config.heldRoleIds.includes(r.id)),
    // The published grants, also under the preview header (design part 4, 2.8).
    grants: { ...grants },
    features: [...features],
    // Changes with the roles, the configuration and the attributes (design part 12, 2.8).
    permissionsVersion: permissionsVersion(config.heldRoleIds, configVersion, attributesHash),
    configVersion,
    billingAlert,
    locked: stage === 'shut',
    stage,
    readOnlyAt: restrictedAt ? iso(restrictedAt) : null,
    shutAt: shutAt ? iso(shutAt) : null,
    state,
    trialEndsAt: trialEndsAt ? iso(trialEndsAt) : null,
    support: session.supportStaffId
      ? { staffId: session.supportStaffId, expiresAt: iso(session.expiresAt) }
      : null,
    // Only with the feature: tenants without it answer as before (2.9).
    ...(features.includes('notifications.inbox') ? { inbox: await inboxOf(db, user.id) } : {}),
    ...(features.includes('workflows.approvals')
      ? { approvals: { open: await openApprovalCount(db, user.id) } }
      : {}),
  };
}

export const me = {
  get: impl.me.get.handler(async ({ context }) => {
    const ctx = tenantContext(context);
    await trackFirstOpen(ctx.tenant.id);
    return buildMe(ctx);
  }),
};
