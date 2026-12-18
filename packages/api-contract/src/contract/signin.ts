// `signin`: the tenant's sign-in policy and ending a member's sessions (docs/design/part-05.md
// 4.6). The policy says which first factors open the workspace, whether a second factor is
// required and how long sessions last; every procedure needs the grant `manageMembers`.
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
});
export type SigninPolicyInput = z.infer<typeof signinPolicySchema>;

const manage = { scope: 'tenant', grant: 'manageMembers' } as const;

export const signin = {
  /** The stored policy (or the default, `isDefault`), its `version` (0 without a row) and what may be chosen. */
  policyGet: procedure({ ...manage, feature: 'signin.policy', effect: 'read' }).output(
    z.object({
      policy: signinPolicySchema,
      isDefault: z.boolean(),
      version: z.number().int(),
      available: z.object({ methods: z.array(z.string()), secondFactor: z.boolean() }),
    }),
  ),
  /**
   * Sets the policy. `SIGNIN_REQUIRED` (`reason: 'fresh'`) for a sign-in older than 15 minutes,
   * `CONFLICT` for a stale `version`, `VALIDATION` with the issue codes `no_method`,
   * `method_unavailable`, `needs_second_factor`, `second_factor_unavailable`, `limits`,
   * `own_session`. With `dryRun` nothing is written and `sessionsEnded` is the number of sessions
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
  /** Signs a member out of this workspace: `NOT_FOUND` for a person who is no member of it. */
  sessionsEnd: procedure({ ...manage, feature: 'core', effect: 'change', lockExempt: true })
    .input(z.object({ userId: z.string() }))
    .output(z.object({ ended: z.number().int() })),
};
