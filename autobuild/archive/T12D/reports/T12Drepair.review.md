# Independent review of the T12D repair (commit 1217e8f9e)

Reviewer: Claude (Fable), 23 December 2026. I did not see the work; I judged `git diff 5786cf00a..1217e8f9e`
against my own findings 1, 2, 3 and 6 of the merge review. Verdict: **approved**.

## Frozen contracts changed

- `docs/contracts/configuration.md` §7.14: a changed or removed role is judged in its published body too;
  a role with a condition over a field whose value the write changes needs the action without a condition.
- `docs/contracts/permissions.md` §7.3 (`setUserRoles` option `alongside`; invitations whose inviter lost
  their roles) and §3.11 (`renderEmailTemplate` is built under `export`).
- `docs/contracts/tenancy.md` §7.3: an invitation the product cancels has the audit row and event of a
  cancelled one, with `reason: exceeds_own_rights`.

Each text says what the code does; each has its record line in `docs/DECISIONS.md`. No file under a
`test/contract` folder changed.

## What I checked

- **Finding 1 (formula under a condition): closed.** `changedFieldValues` counts a field that becomes
  computed or plain, another formula, another field under a key, numbering, link target, and every field
  that reads one, to a fixpoint; an unreadable formula counts once anything changed.
  `coversChangedConditions` asks the action without `when` and `via`, for the four actions, `export` and
  named actions, and for a link to a type whose read condition names such a field; holding the role does
  not count. My probe of the first review (plain `region` made `"north"`) is now refused.
- **Finding 2 (strip or remove): closed.** Every role live before or after is looked at; the published
  body is judged against the publisher's roles as published.
- **Finding 3 (stale invitation): closed at the acceptance**, which is the point that matters: before it,
  and again under the lock of role assignments with the published version checked, the inviter must be a
  member and cover the roles; otherwise no role is written. The cancelling on a lost role and on removal
  is tidiness on top of that.
- **Finding 6: closed.** `renderEmailTemplate` uses `exportAccess`; the previews stay reads (on screen).
- **Nothing new opens.** `writeAuditEntry` is one fixed insert in a transaction the caller holds;
  `moveInvitation` moves only by id and state, the ids come from the tenant's own list;
  `members.remove` of a non-member cancels only invitations nobody could accept any more.
- **What must keep working.** The staff API (no user) and `commitVersion` (template upgrade,
  provisioning) do not reach the check. A sole admin with unconditional rules passes all three rules.
  A builder who narrows a role they hold passes (holding covers the published body).
  Stricter on purpose: a role nobody in the workspace covers can no longer be narrowed or removed by the
  workspace (staff can), and a new condition on a field added in the same publish needs the action
  without a condition.
- **The invitation cases named as not fully closed are safe.** A failed role write reopens an
  invitation whose inviter then still holds the role. A crash can leave an invitation cancelled without
  an audit row: fail closed, an audit gap only. A removal cancels after the membership ended: until then
  the acceptance refuses, because the inviter is no member. Joining without roles gives no right.
- **Changed existing tests, each stricter, none loosened.** `publish-delegation.test.ts`: "a removed role
  is not checked" now expects the refusal, and the oracle judges both sides; the publisher of
  `members-delegation.test.ts` holds `x_lesser` because taking its `manageMembers` now needs it, the
  `last_admin` cases prove the same; `packages/db/test/write-path/exports.test.ts` lists the new export
  and proves it adds one insert and opens nothing.

## Run

On 1217e8f9e, single files against the local database, all passed: `packages/config/test/publish-delegation.test.ts`,
`packages/db/test/write-path/exports.test.ts`, `packages/permissions/test/delegation.test.ts` (78 tests);
`packages/server/test/procedures/members-delegation.test.ts` (38); `publish-delegation.test.ts` and
`print/export-action.test.ts` of the server (17); `access-t12d-flow`, `publish-delegation-rows`,
`workflows/permissions`, `permissions/harden-t12d` (62). `pnpm verify`, K1 and K2 were not run by me.

## Not verified

- Which user id an invitation made in a support session carries as its inviter. If it were not the
  member, such an invitation would be refused at acceptance: fail closed.
- The cost of `changedFieldValues` on a large configuration (it plans both schemas when a role has a condition).

Added by the chain session, 23 December 2026: the open point on support sessions is settled in the code. `packages/server/src/middleware/session.ts` gives a support session the member's own user id (`session.userId`) and keeps the staff id apart (`supportStaffId`), so the inviter of an invitation made there is that member.
