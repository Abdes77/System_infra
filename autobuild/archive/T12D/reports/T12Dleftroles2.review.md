# T12D, role writes and membership (9f3ff9484) · last independent review

APPROVED AFTER REPAIR

For roles, the code is a faithful implementation of the rule in `packages/server/src/auth/left-roles.ts`, and the rule is enough: I found no order
of up to three operations that leaves a role with somebody who should not have it, beyond what the threat model names. I reasoned this from the
code; I did not run a model. The repairs concern units and groups, which role conditions read and which the rule had left out.

## Callers and paths checked

| Path | Result |
| --- | --- |
| `members.setRoles`, the first step of `members.remove` (`assignRoles`) | member looked up under the lock, no write without one |
| refused removal (`giveBack`) | same member id and no roles held, under the lock |
| end of a removal, and `leftBehind` | always waits for the lock; clears only a non-member |
| invitation accepted: before | runs before the library marks the invitation accepted. Two calls at once, or a delayed one: a present member is never cleared, because roles are only written under the same lock |
| invitation accepted: after | runs after the library's transaction has committed; same member id and no roles held |
| other ways to accept, leave or remove | `POST /organization/accept-invitation` is the only way in; the library's leave, remove, reject and role routes are blocked in `allow-list.ts`, and no source code calls leave |
| provisioning | adds the owner, then writes `admin`, without the rule. Safe: a new workspace has no roles left over, and the library refuses to remove its only owner |
| staff and support | staff code in `packages/server-admin/src` never calls `setUserRoles`; a support session acts as its member through the same procedures |
| restore | writes memberships and roles directly. Roles that come back for somebody not restored as a member are cleared when they accept an invitation |
| seeds, KPI tool | add the member first; local tools only |

- **Error in the hook before:** the invitation stays open and can be accepted again; only roles of a non-member can be gone.
- **Error in the hook after:** a member without roles, which gives no right; an admin gives the roles by hand. This was so before the change.
- **Invitation without roles, first member:** both work (tests).
- **Deadlock and pools:** the lock's holder waits only for the sign-in store's own pool (4 connections; the tenant pool has 10). I found no transaction of
  that store that waits for the lock. The wait ends at the tenant transaction limit (5 s in an API process); a test covers a store that hangs.
- **Tests:** I undid single parts of the rule in ten ways, one at a time. Each made at least one test fail.

## Problems found

1. **Medium, fixed. Units and groups came back with a new invitation.** When the last steps of a removal failed (the sign-in store did not answer), the
   person's units and groups stayed. A later invitation cleared the roles only, so its roles applied to the old units and groups. The gap is older than
   this change, but the clearing now always asks the store, so a removal can stop there more often.
2. **Low, fixed. A removal took units and groups from somebody who had joined again** before it ended. Roles were already safe there.
3. **Low, documented. The threat model's list was not complete.** Added: a removal that ends in a store error, not a refusal, gives no roles back; units and
   groups are looked at without a lock, so a very small gap stays; what an admin is giving somebody while they are removed and join again counts for
   the new membership.
4. **Low, not changed, older than this change.** `provision` run again for a signup gives the owner `admin` again, also when an admin took it away. The
   ordinary callers run it when a signup is paid or its workspace is not ready; I did not check whether Stripe can cause a second run later.

## Changed

- `packages/server/src/auth/instance.ts`: the hook before acceptance also deletes units and groups of a non-member.
- `packages/server/src/procedures/members.ts`: a removal deletes units and groups only of a non-member (`clearOrg`).
- `packages/server/test/procedures/members-delegation.test.ts`: two new cases; each failed before its repair. No existing test changed.
- `docs/THREAT_MODEL.md` (problem 3 and the repair); one line in `docs/DECISIONS.md`.

Frozen files changed: none.

## Commands

- Vitest, 94 files (members, invitations, sign-in, signup and provisioning, restore access, isolation files that use them): 1,657 tests passed.
- `pnpm typecheck`, `pnpm lint`, `pnpm check`, `node tools/checks/frozen.mjs --reviewed`: exit 0. After them only wording in the threat model changed, and
  `pnpm check` was run again: exit 0.
- Not run, as ordered: `pnpm verify` and the browser suite.

No third-party file was copied and no dependency was added.
