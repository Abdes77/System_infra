// `signin`: the tenant's sign-in policy and ending a member's sessions (docs/design/part-05.md
// 4.6). The policy says which first factors open the workspace, whether a second factor is
// required and how long sessions last; those procedures need the grant `manageMembers`.
// On the platform address (scope `app`): the person's own credentials and devices (`account`,
// `devices`, `deviceEnd`, `devicesEndOthers`); no answer ever holds a token, key or secret.
// What is saved stays in force whatever the plan's feature keys say; the keys only open the editors
// (J-3). So `policyGet`, `policyLoosen` and the network allow-list (`networkGet`, `networkSet`;
// docs/design/part-12.md) name `core` and are lock-exempt: a kept rule can be read and dropped
// without its key and in a workspace that is read-only or shut. The handlers ask for the keys.
import { z } from 'zod';
import { procedure } from '../meta.ts';

/**
 * A tenant's sign-in policy as an administrator sets it. `methods` are names of
 * `SIGNIN_FIRST_FACTORS` (checked by the server, so a later method needs no contract change);
 * `rememberIdleDays` null: "Stay signed in" is not offered.
 */
export const signinPolicySchema = z.object({
  methods: z.array(z.string()),
  secondFactor: z.enum(['optional', 'required']),
  /** Minutes an unused session lasts (15 to 43200). */
  idleMinutes: z.number(),
  /** Days an unused session lasts with "Stay signed in" (1 to 90), or null. */
  rememberIdleDays: z.number().nullable(),
  /** Hours from the sign-in after which a session ends whatever its use (1 to 2160). */
  absoluteHours: z.number(),
  /**
   * The people of the workspace's verified domains sign in through the company only; the others
   * keep `methods`. Always in an answer; absent in `policySet`: false.
   */
  ssoRequired: z.boolean().optional(),
  /** The one member `ssoRequired` does not bind. Always in an answer; absent in `policySet`: null. */
  breakGlassUserId: z.string().nullable().optional(),
});
export type SigninPolicyInput = z.infer<typeof signinPolicySchema>;

/** The parts of a kept policy `signin.policyLoosen` drops. */
export const signinPolicyPartSchema = z.enum(['secondFactor', 'ssoRequired', 'methods', 'limits']);
export type SigninPolicyPart = z.infer<typeof signinPolicyPartSchema>;

const manage = { scope: 'tenant', grant: 'manageMembers' } as const;

/** A passkey of the person as `signin.account` lists it: never its public key or credential id. */
export const signinPasskeySchema = z.object({
  id: z.string(),
  name: z.string().nullable(),
  createdAt: z.string(),
  deviceType: z.string(),
  backedUp: z.boolean(),
});

/** A session of the person as `signin.devices` lists it: its id, never its token. */
export const signinDeviceSchema = z.object({
  id: z.string(),
  /** The host the session was issued on. */
  host: z.string().nullable(),
  /** The name of the workspace of the session's tenant; null on the platform address. */
  workspace: z.string().nullable(),
  userAgent: z.string().nullable(),
  createdAt: z.string(),
  lastActiveAt: z.string(),
  expiresAt: z.string(),
  methods: z.array(z.string()),
  /** The session of this request. */
  current: z.boolean(),
});

export const signin = {
  /**
   * The stored policy (or the default, `isDefault`), its `version` (0 without a row), whether the
   * plan lets it be edited now (`editable`: `signin.policy`) and what may be chosen. `NOT_FOUND`
   * with neither the key nor a stored policy.
   */
  policyGet: procedure({ ...manage, feature: 'core', effect: 'read', lockExempt: true }).output(
    z.object({
      policy: signinPolicySchema,
      isDefault: z.boolean(),
      version: z.number().int(),
      editable: z.boolean(),
      available: z.object({
        methods: z.array(z.string()),
        secondFactor: z.boolean(),
        /** An active connection and at least one verified domain, with `signin.sso`. */
        ssoRequired: z.boolean(),
      }),
    }),
  ),
  /**
   * Sets the policy. `SIGNIN_REQUIRED` (`reason: 'fresh'`) for a sign-in older than 15 minutes,
   * `CONFLICT` for a stale `version`, `VALIDATION` with the issue codes `no_method`,
   * `method_unavailable`, `needs_second_factor`, `second_factor_unavailable`, `limits`,
   * `sso_unavailable`, `unknown_member`, `own_session`. With `dryRun` nothing is written and `sessionsEnded` is the number of sessions
   * the policy would end.
   */
  policySet: procedure({ ...manage, feature: 'signin.policy', effect: 'change' })
    .input(
      z.object({
        policy: signinPolicySchema,
        version: z.number().int(),
        dryRun: z.boolean().optional(),
      }),
    )
    .output(
      z.object({
        version: z.number().int(),
        applied: z.boolean(),
        sessionsEnded: z.number().int(),
      }),
    ),
  /**
   * Drops parts of the stored policy, with or without the key `signin.policy`; it never makes a
   * value stricter. Where the connection served only because the rule relied on it (no `signin.sso`) and
   * the rest of the rule does not, company sign-on ends with the part, its sessions too, and the emailed
   * code is accepted instead; those people then need a second factor of their own where it stays
   * required. No other session ends. `secondFactor`: optional; `ssoRequired`: nobody has to use company
   * sign-on; `methods`: the emailed code is accepted too; `limits`: each limit becomes the longer of
   * the stored and the default one. `NOT_FOUND` without a stored policy, `SIGNIN_REQUIRED`
   * (`reason: 'fresh'`) for a sign-in older than 15 minutes, `CONFLICT` for a stale `version`. A
   * support session gives a `reason` (at most 500 characters), which the workspace's own audit log
   * shows; else `VALIDATION` (path `reason`) with `required` or `too_long`.
   */
  policyLoosen: procedure({ ...manage, feature: 'core', effect: 'change', lockExempt: true })
    .input(
      z.object({
        version: z.number().int(),
        drop: z.array(signinPolicyPartSchema).min(1),
        reason: z.string().optional(),
      }),
    )
    .output(z.object({ version: z.number().int() })),
  /**
   * The workspace's allow-list: the stored ranges, their `version` (0 without a list), `active`
   * (a list is stored, so it holds), `editable` (the tenant holds `signin.network` now) and the
   * `address` the server sees for this request. `NOT_FOUND` without the key and without a list.
   */
  networkGet: procedure({ ...manage, feature: 'core', effect: 'read', lockExempt: true }).output(
    z.object({
      cidrs: z.array(z.string()),
      version: z.number().int(),
      active: z.boolean(),
      editable: z.boolean(),
      address: z.string().nullable(),
    }),
  ),
  /**
   * Saves the allow-list, ranges `<address>/<prefix>`; an empty list removes the restriction
   * (`version` 0). `version` is the one read, absent without a list. `NOT_FOUND` as `networkGet`,
   * `SIGNIN_REQUIRED` (`reason: 'fresh'`) for a sign-in older than 15 minutes, `CONFLICT` for a stale
   * `version`, `VALIDATION` with `too_many_ranges` (more than 50), `invalid_cidr`, `would_lock_out`
   * (the caller's address is in no range) or, without the key, `editing_locked` for anything but the
   * empty list. A read-only or shut workspace takes the empty list only (`TENANT_READ_ONLY`,
   * `TENANT_LOCKED`). So does a support session (`FORBIDDEN`), which must give a `reason` as for
   * `policyLoosen`.
   */
  networkSet: procedure({ ...manage, feature: 'core', effect: 'change', lockExempt: true })
    .input(
      z.object({
        cidrs: z.array(z.string()),
        version: z.number().int().optional(),
        reason: z.string().optional(),
      }),
    )
    .output(z.object({ cidrs: z.array(z.string()), version: z.number().int() })),
  /** Signs a member out of this workspace: `NOT_FOUND` for a person who is no member of it. */
  sessionsEnd: procedure({ ...manage, feature: 'core', effect: 'change', lockExempt: true })
    .input(z.object({ userId: z.string() }))
    .output(z.object({ ended: z.number().int() })),
  /**
   * The caller's own credentials: address, the deployed methods, whether a password and an
   * authenticator are set, the linked providers, the passkeys, and `fresh` (a sign-in no older
   * than 15 minutes).
   */
  account: procedure({ feature: 'core', scope: 'app', effect: 'read' }).output(
    z.object({
      email: z.string(),
      deployed: z.array(z.string()),
      password: z.boolean(),
      authenticator: z.boolean(),
      providers: z.array(z.enum(['google', 'microsoft'])),
      passkeys: z.array(signinPasskeySchema),
      fresh: z.boolean(),
    }),
  ),
  /** The caller's unexpired sessions (support sessions left out), `current` the caller's own. */
  devices: procedure({ feature: 'core', scope: 'app', effect: 'read' }).output(
    z.object({ devices: z.array(signinDeviceSchema) }),
  ),
  /** Ends one of the caller's own sessions; `ended: false` for any other session id. */
  deviceEnd: procedure({ feature: 'core', scope: 'app', effect: 'change' })
    .input(z.object({ sessionId: z.string() }))
    .output(z.object({ ended: z.boolean() })),
  /** Ends every session of the caller but this one (support sessions are kept). */
  devicesEndOthers: procedure({ feature: 'core', scope: 'app', effect: 'change' }).output(
    z.object({ ended: z.number().int() }),
  ),
};
