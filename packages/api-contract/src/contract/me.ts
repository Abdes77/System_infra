// `me`: who is signed in, where, with what (docs/ARCHITECTURE.md section 10).
import { z } from 'zod';
import { procedure } from '../meta.ts';
import { grantsSchema, resolvedRoleSchema } from '../schemas/config.ts';
import { billingStageSchema, billingStateNameSchema } from './billing.ts';

/** The navigation a device class shows: the side menu, the bottom bar, or both. */
export const navigationModeSchema = z.enum(['side', 'bottom', 'both']);

/** An entry of the shell the member has; the client draws it and computes no right. */
const shellEntrySchema = z.object({
  key: z.string(),
  /** A key of the catalog with its namespace: `connectors:menu`. */
  labelKey: z.string(),
  /** The address it opens; of a locked entry `/module/<key>`. */
  to: z.string(),
  /** A name of `NAV_ICON_NAMES` (`@erp/config`); a client that does not know it draws none. */
  icon: z.string().optional(),
  /** In the menu; absent: `main`. */
  group: z.enum(['main', 'admin']).optional(),
  /** The module is not open: it is not in the plan, or not in the free trial. */
  locked: z.enum(['plan', 'trial']).optional(),
  /** Of a locked entry: the page of the company's app the module opens. */
  pageId: z.string().optional(),
});

/** What the shell shows the member besides the company's own menu (`config.navigation`). */
export const shellSchema = z.object({
  /** The entries of the user menu, of Settings and of the menu, each list in order. */
  user: z.array(shellEntrySchema),
  settings: z.array(shellEntrySchema),
  menu: z.array(shellEntrySchema),
  /**
   * The small numbers: at the entry `key`, or at the company's menu items of page `pageId`. No
   * number is 0; 100 stands for 100 or more. `textKey` takes `count`, for screen readers.
   */
  numbers: z.array(
    z.object({
      key: z.string(),
      pageId: z.string().optional(),
      count: z.number().int().min(1).max(100),
      textKey: z.string(),
    }),
  ),
  /** The Ask button is there. */
  ask: z.boolean(),
});
export type MeShell = z.infer<typeof shellSchema>;

export const meSchema = z.object({
  user: z.object({ id: z.string(), email: z.string(), name: z.string() }),
  /**
   * The member has no name and is to be asked for it (`me.setName`, `me.nameLater`); absent
   * otherwise, for a preview and for a support session.
   */
  askName: z.boolean().optional(),
  tenant: z.object({ id: z.string(), name: z.string(), subdomain: z.string() }),
  /** The roles the user holds in this tenant. */
  roles: z.array(resolvedRoleSchema),
  grants: grantsSchema,
  /** The feature keys that are on for the tenant. */
  features: z.array(z.string()),
  /** Changes whenever the user's roles or the rules behind them change; the client then clears its cache. */
  permissionsVersion: z.number().int(),
  /** The published configuration version. */
  configVersion: z.number().int(),
  /**
   * The same text as long as the workspace may add to and change the same kinds of record, because its
   * offer names them; absent: all kinds. The client reads the configuration again when it changes.
   */
  kindsKey: z.string().optional(),
  /**
   * Only for the tenant's billing user, while a payment is overdue. `lockAt` is the day the
   * workspace stops accepting changes (`readOnlyAt`).
   */
  billingAlert: z
    .object({
      pastDueSince: z.string(),
      lockAt: z.string().nullable(),
      /** Whole days until the workspace becomes read-only; 0 on the last day and from then on. */
      daysLeft: z.number().int(),
    })
    .nullable(),
  /** The workspace is shut (`stage === 'shut'`): for non-payment or, with `ended`, because it was cancelled. */
  locked: z.boolean(),
  /** The non-payment stage: in `restricted` the workspace reads but changes nothing. */
  stage: billingStageSchema.optional(),
  /** When the workspace becomes read-only if nothing is paid; `null` while nothing is overdue. */
  readOnlyAt: z.string().nullable().optional(),
  /** When the workspace shuts if nothing is paid; `null` while nothing is overdue. */
  shutAt: z.string().nullable().optional(),
  /** The billing state: `trialing`, `active`, `past_due`, `restricted`, `shut` or `closed`. */
  state: billingStateNameSchema.optional(),
  /** When the trial ends (ISO date); `null` outside a trial. */
  trialEndsAt: z.string().nullable().optional(),
  /**
   * The last day (ISO date) of a cancelled workspace that is still open (`endsAt` of `billing.status`): given
   * to the billing user from the cancellation on, to everybody in the last 7 days. Else absent.
   */
  subscriptionEndsAt: z.string().optional(),
  /**
   * Access ended because the workspace was cancelled, not for a debt; its data is kept until `keptUntil`
   * (ISO date). Else absent.
   */
  ended: z.object({ keptUntil: z.string() }).optional(),
  /** Set when the session is a support sign-in by staff. */
  support: z.object({ staffId: z.string(), expiresAt: z.string() }).nullable(),
  /**
   * How this session was signed in (docs/design/part-05.md 4.6): the methods and when; the
   * address where the person manages their credentials, null while only the emailed code is
   * deployed. `me.get` and `device.open` always answer it; optional in the shape only because
   * the staff console builds a `me` of its own for a preview (no session behind it).
   */
  signIn: z
    .object({
      methods: z.array(z.string()),
      authenticatedAt: z.string(),
      accountUrl: z.string().nullable(),
    })
    .optional(),
  /** With the feature `notifications.inbox`: the caller's unread notifications, counted up to 100. */
  inbox: z.object({ unread: z.number().int() }).optional(),
  /** With the feature `workflows.approvals`: the caller's open approvals, counted up to 100. */
  approvals: z.object({ open: z.number().int() }).optional(),
  /**
   * With the feature `settings.module`: the navigation the caller sees on a desktop and on a phone
   * (the settings `shell.navigation.*`; a choice stored for the member comes first).
   */
  navigation: z.object({ desktop: navigationModeSchema, mobile: navigationModeSchema }).optional(),
  /**
   * The entries of the menu, the user menu and Settings this member may open, and the modules sold
   * apart that the workspace does not have, `locked` (`shell.module` answers more). Absent while the
   * workspace is shut for non-payment, and in a `me` a device kept from before: then it means "not
   * known yet", never "no right".
   */
  shell: shellSchema.optional(),
});

export const me = {
  // Lock-exempt: a locked workspace must still learn that it is locked.
  get: procedure({ feature: 'core', scope: 'tenant', lockExempt: true, effect: 'read' }).output(
    meSchema,
  ),
  /**
   * The signed-in member gives their account its first name, which then stands in every workspace of
   * theirs. `VALIDATION` on `name` with `required`, `too_long` (80 characters), `characters`
   * (control characters, marks that turn the direction) or `address` (an e-mail or web address);
   * `CONFLICT` with the reason `named` when the account has a name; `FORBIDDEN` for a preview, a
   * support session, and when `userId`, the person the screen asked, is not who is signed in now
   * (somebody else signed in in another tab). It names nobody else: it is only compared.
   */
  setName: procedure({ feature: 'core', scope: 'tenant', effect: 'change' })
    .input(z.object({ userId: z.uuid(), name: z.string().max(1000) }))
    .output(z.object({ ok: z.literal(true) })),
  /** "Later": the member is not asked for their name again in this workspace; `userId` as above. */
  nameLater: procedure({ feature: 'core', scope: 'tenant', effect: 'change' })
    .input(z.object({ userId: z.uuid() }))
    .output(z.object({ ok: z.literal(true) })),
};
