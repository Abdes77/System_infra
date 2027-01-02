// `me`: who is signed in, where, with what; and the one thing they may say of themselves, their name.
import { customerFeatures } from '@erp/config';
import { platformApi } from '@erp/db';
import { dormant, NULL_METHODS, signinDeps } from '../auth/index.ts';
import { platformOrigin } from '../auth/instance.ts';
import { DAY_MS, daysLeft, endFacts } from '../billing/index.ts';
import { accessVersion } from '../context.ts';
import { type TenantContext, tenantContext } from '../middleware/context.ts';
import { AlreadyNamedError, askNameNoMore, asksName, giveOwnName } from '../personal/name-ask.ts';
import { type PersonalSwitch, personalSwitch } from '../personal/switch.ts';
import { moduleSettingsFor } from '../settings-module/index.ts';
import { shellOf } from '../shell/answer.ts';
import { navigationOrDefault } from '../shell/navigation.ts';
import { openApprovalCount } from '../workflows/approvals.ts';
import { impl } from './base.ts';
import { inboxOf } from './notifications.ts';
import { mapped } from './records.ts';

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
 * How the session was signed in, and where the person manages their credentials (design part 5,
 * 4.6): `https://app.<APP_DOMAIN>/account`, built as the sign-in instance builds the platform
 * origin; null while the deployment is dormant (only the emailed code, nothing to manage). A
 * context without sign-in values (one staff code built) answers the methods of an old row and
 * the epoch, as "not fresh" reads it.
 */
export function signInOf(ctx: Pick<TenantContext, 'session' | 'auth'>) {
  const { session } = ctx;
  const off = dormant(process.env, signinDeps(ctx.auth).builtMethods);
  return {
    methods: [...(session.methods ?? NULL_METHODS)],
    authenticatedAt: iso(session.authenticatedAt ?? new Date(0)),
    accountUrl: off ? null : `${platformOrigin()}/account`,
  };
}

/** So long before the last day of a cancelled workspace everybody in it is told, not only who pays. */
const TELL_ALL_MS = 7 * DAY_MS;

/** What the shell tells of the end of a workspace that is cancelled (`subscriptionEndsAt`, `ended`). */
function endOf({ runtime, user }: Pick<TenantContext, 'runtime' | 'user'>) {
  if (!runtime.end) return {};
  const { endsAt, endedAt, keptUntil } = endFacts(runtime.end);
  const told =
    endsAt && (runtime.billingUserId === user.id || endsAt.getTime() - Date.now() <= TELL_ALL_MS);
  return {
    ...(told ? { subscriptionEndsAt: iso(endsAt) } : {}),
    // The stage shuts, never this: both come from one read of the database, but not from one moment.
    ...(runtime.billing.stage === 'shut' && endedAt && keptUntil
      ? { ended: { keptUntil: iso(keptUntil) } }
      : {}),
  };
}

/** The features of the personal layer, each with the part of the stop that switches it off. */
const PERSONAL_FEATURES: ReadonlyMap<string, keyof PersonalSwitch> = new Map([
  ['personal.layout', 'layout'],
  ['personal.fields', 'fields'],
  ['personal.pages', 'pages'],
  ['personal.share', 'share'],
]);

/**
 * The features as a browser is told them: without the keys of the personal layer that staff stopped
 * for everyone, so an open browser notices the stop at its next `me.get` (docs/design/part-47.md
 * section 8). A tenant with none of the four keys asks nothing; for the others the stop is read at
 * most once in 5 s for the whole process, and one that cannot be read stops. Which procedures exist
 * is still decided by `ctx.features`, which stays whole.
 */
async function toldFeatures(features: readonly string[]): Promise<string[]> {
  if (!features.some((key) => PERSONAL_FEATURES.has(key))) return [...features];
  const works = await personalSwitch();
  return features.filter((key) => {
    const part = PERSONAL_FEATURES.get(key);
    return part === undefined || works[part];
  });
}

/**
 * What `me.get` answers for the member of a request: who is signed in, where, with what. Shared
 * by `me.get` and `device.open`, so the `me` a warm start seeds equals `me.get`'s. It records
 * nothing (it reads the unread count of the inbox for a tenant with `notifications.inbox`, the
 * caller's open approvals, counted up to 100, for a tenant with `workflows.approvals`, the shell's
 * navigation settings for a tenant with `settings.module`, and the stop of the personal layer for a
 * tenant with one of its features; and for a member without a name whether they said "Later").
 * `shell` takes the two counts from here; it reads what the other
 * numbers of its entries count and, only for a module that could be shown locked, the public plans
 * and one setting (`../shell/locks.ts`), never Stripe.
 */
export async function buildMe(ctx: TenantContext) {
  const { tenant, user, session, runtime, features, config, configVersion, grants, db } = ctx;
  const { stage, restrictedAt, shutAt, state, trialEndsAt } = runtime.billing;
  // The alert counts down to the day changes stop (the read-only stage); `locked` is the shut. An ended
  // workspace has no such day (`restrictedAt` is null), so a debt from after the end counts to none.
  let billingAlert: { pastDueSince: string; lockAt: string | null; daysLeft: number } | null = null;
  if (runtime.pastDueSince && restrictedAt && runtime.billingUserId === user.id) {
    billingAlert = {
      pastDueSince: iso(runtime.pastDueSince),
      lockAt: iso(restrictedAt),
      daysLeft: stage === 'restricted' || stage === 'shut' ? 0 : daysLeft(restrictedAt),
    };
  }
  // Only with the feature: tenants without it answer as before (2.9).
  const inbox = features.includes('notifications.inbox') ? await inboxOf(db, user.id) : null;
  const approvals = features.includes('workflows.approvals')
    ? { open: await openApprovalCount(db, user.id) }
    : null;
  // Without the platform's own switches (`STAFF_ONLY_FEATURES`) and without what staff stopped. The
  // shell is judged by the same list, so a stopped part leaves no entry behind; `ctx` stays whole.
  const told = customerFeatures(await toldFeatures(features));
  const shell = await shellOf(
    ctx,
    {
      ...(inbox ? { inboxUnread: inbox.unread } : {}),
      ...(approvals ? { approvalsOpen: approvals.open } : {}),
    },
    undefined,
    told,
  );
  return {
    user: { id: user.id, email: user.email, name: user.name },
    ...((await asksName(ctx)) ? { askName: true } : {}),
    tenant: { id: tenant.id, name: tenant.name, subdomain: tenant.subdomain },
    roles: config.roles.filter((r) => config.heldRoleIds.includes(r.id)),
    // The published grants, also under the preview header (design part 4, 2.8).
    grants: { ...grants },
    features: told,
    // Changes with the roles, the configuration and the attributes (design part 12, 2.8).
    permissionsVersion: accessVersion(ctx),
    configVersion,
    // Of the very policy of this request, without another reading.
    ...(ctx.kindsKey === undefined ? {} : { kindsKey: ctx.kindsKey }),
    billingAlert,
    locked: stage === 'shut',
    stage,
    readOnlyAt: restrictedAt ? iso(restrictedAt) : null,
    shutAt: shutAt ? iso(shutAt) : null,
    state,
    trialEndsAt: trialEndsAt ? iso(trialEndsAt) : null,
    ...endOf(ctx),
    support: session.supportStaffId
      ? { staffId: session.supportStaffId, expiresAt: iso(session.expiresAt) }
      : null,
    signIn: signInOf(ctx),
    ...(inbox ? { inbox } : {}),
    ...(approvals ? { approvals } : {}),
    // The navigation in force for the member, for a tenant with the module settings. A failed
    // read answers the side menu: the shell's look never keeps `me.get` from answering.
    ...(features.includes('settings.module')
      ? { navigation: await navigationOrDefault(moduleSettingsFor(ctx), user.id, tenant.id) }
      : {}),
    // Which entries the member has; absent while the workspace is shut for non-payment.
    ...(shell ? { shell } : {}),
  };
}

export const me = {
  get: impl.me.get.handler(async ({ context }) => {
    const ctx = tenantContext(context);
    await trackFirstOpen(ctx.tenant.id);
    return buildMe(ctx);
  }),

  setName: impl.me.setName.handler(({ input, context, errors }) =>
    mapped(errors, async () => {
      try {
        await giveOwnName(tenantContext(context), input.userId, input.name);
      } catch (error) {
        if (error instanceof AlreadyNamedError)
          throw errors.CONFLICT({ data: { reason: 'named' } });
        throw error;
      }
      return { ok: true as const };
    }),
  ),

  nameLater: impl.me.nameLater.handler(({ input, context, errors }) =>
    mapped(errors, async () => {
      await askNameNoMore(tenantContext(context), input.userId);
      return { ok: true as const };
    }),
  ),
};
