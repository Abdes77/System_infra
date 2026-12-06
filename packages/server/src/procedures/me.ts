// `me.get`: who is signed in, where, with what.
import { GRANT_KEYS } from '@erp/permissions';
import { tenantContext } from '../middleware/context.ts';
import { impl } from './base.ts';

/** Days a payment may be overdue before the workspace locks, when the tenant has no override. */
const DEFAULT_GRACE_DAYS = 14;

const iso = (d: Date): string => d.toISOString();

export const me = {
  get: impl.me.get.handler(({ context }) => {
    const { tenant, user, session, runtime, features } = tenantContext(context);
    let billingAlert: { pastDueSince: string; lockAt: string | null } | null = null;
    if (runtime.pastDueSince && runtime.billingUserId === user.id) {
      const lockAt =
        runtime.graceUntil ??
        new Date(runtime.pastDueSince.getTime() + DEFAULT_GRACE_DAYS * 24 * 60 * 60 * 1000);
      billingAlert = { pastDueSince: iso(runtime.pastDueSince), lockAt: iso(lockAt) };
    }
    return {
      user: { id: user.id, email: user.email, name: user.name },
      tenant: { id: tenant.id, name: tenant.name, subdomain: tenant.subdomain },
      // Roles, grants and the configuration version come with the configuration (S040).
      roles: [],
      grants: Object.fromEntries(GRANT_KEYS.map((key) => [key, false])) as Record<
        (typeof GRANT_KEYS)[number],
        boolean
      >,
      features: [...features],
      permissionsVersion: 0,
      configVersion: 0,
      billingAlert,
      locked: runtime.locked,
      support: session.supportStaffId
        ? { staffId: session.supportStaffId, expiresAt: iso(session.expiresAt) }
        : null,
    };
  }),
};
