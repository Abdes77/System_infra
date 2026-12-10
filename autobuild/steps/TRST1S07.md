# TRST1S07 · Sign-in rows: narrow memberships, end sessions, no_owner_after

## Outcome

After a restore, access to tenant A follows the restore point only where that narrows it:
nobody gets back access that was taken away after `at` unless staff ask for it, erased persons
and deleted accounts never come back, everyone of A signs in again, and no sign-in row of any
other tenant changes (design 2.7, 2.10 point 4, 3.3 `access`).

- `packages/server-admin/src/auth/tenant-restore.ts` (the only new place that names `auth`
  tables): reads the members and invitations of A live and in the snapshot's platform database
  (`snapshotPlatformDb`), computes the plan, and applies it in one `authDb('admin')` transaction:
  - members added after `at` (live, not in the snapshot) removed;
  - a member whose role is lower in the snapshot gets the snapshot's role;
  - members removed after `at`, and members whose live role is lower than the snapshot's, keep
    the live state unless the run has `restoreRemovedAccess: true` (then the snapshot's
    membership is taken as it is);
  - never re-added, also with `restoreRemovedAccess`: a user whose account no longer exists
    live, and every user an excluded-users provider (`registerRestoreExcludedUsers` of
    `replay.ts`) names;
  - invitations of A created after `at` deleted; older ones stay as they are live;
  - every session with `tenant_id = A` or `active_organization_id = A` deleted;
  - `auth.organization`, `auth.subscription`, `auth.user`, `auth.account`,
    `auth.verification` untouched.
  Every statement is bound to A's organization id; a user who also belongs to tenant B keeps
  that membership and B's sessions. Role order: `owner` > `admin` > `member`; a comma-separated
  role (`admin,member`) counts as its highest part; an unknown role ranks lowest. Write this
  order in `docs/DECISIONS.md` (`- TRST1S07: ...`).
- Engine wiring (`packages/server-admin/src/restore/`): the dry run's counting adds
  `access.membersRemoved`, `membersNotRestored`, `rolesLowered`, `rolesKeptLive`,
  `invitationsRemoved`, `sessionsEnded` (user ids, from the plan, nothing written); the guard
  `no_owner_after` in `checking` refuses when the plan would leave A without a member of role
  `owner`; a real run gets the phase `auth` between `swapping` and `finishing`, which applies the
  plan; if it fails the run stays in phase `auth` and is resumed (repeatable: a second apply
  changes nothing).

Tests in `packages/server-admin/test/restore/auth.test.ts` (tenants A and B, a user in both,
a capture "two minutes ago", then changes): each rule above, one case each (added member
removed, lowered role, removed member not restored, restored with `restoreRemovedAccess`, higher
live role kept, deleted account not re-added, excluded user not re-added also with
`restoreRemovedAccess`, new invitation deleted, old one kept, A's sessions gone); the user in A
and B keeps B's membership and sessions and every `auth` row naming B is unchanged (primary key,
`xmin`, `md5(row::text)`); `no_owner_after` refuses; the report's `access` lists match what the
real run did; a repeated `auth` phase changes nothing; the `no_owner_after` case is in this file
(`guards.test.ts` belongs to TRST1S05a and is not changed). Use the helpers of `support.ts` (its
tenants have an owner); a new helper goes in a new file. At most one capture; within 60 seconds.

## Read

- `docs/design/part-38.md` sections 2.7, 2.10, 3.3, 5
- `packages/server-admin/src/auth/tenant-data.ts` (how the auth rows of a tenant are named and deleted)
- `packages/server-admin/src/restore/engine.ts`, `count.ts`, `replay.ts`, `swap.ts`;
  `packages/server-admin/test/restore/support.ts`
- `packages/db/src/snapshot.ts` (`snapshotPlatformDb`)
- `tools/checks/auth-imports.mjs` lines 1-20

## Owns

- `packages/server-admin/src/auth/tenant-restore.ts`
- the `auth` phase, the `access` report and the `no_owner_after` guard in
  `packages/server-admin/src/restore/`
- `packages/server-admin/test/restore/auth.test.ts`, `docs/DECISIONS.md` (lines appended)

## Do not change

- The test files of TRST1S01 to TRST1S06 (`guards.test.ts`, `dry-run.test.ts`, `swap.test.ts`,
  `support.ts` included); frozen files; migrations. Every existing restore test must still pass
  with the new guard.

## Interfaces

- Consumes: the engine (TRST1S05a, TRST1S05b) and the swap (TRST1S06), `registerRestoreExcludedUsers`.
- Provides: `access` in the report (TRST1S08's `access_review_required` and the screen of the
  future read it), the `auth` phase.

## Done when

- `pnpm verify` exits 0; the report gives its total time
- `pnpm test packages/server-admin/test/restore` (the whole folder) passes, `auth.test.ts` within 60 seconds
- `pnpm test:split packages/server-admin/test/restore/auth.test.ts` passes
- `pnpm check:auth-imports` passes
- after the tests no `erp_rstcap_...` or `erp_rstrun_...` database is left; the report has the
  `Fable owed:` line below

## Review (independent) and the Fable line

This step changes sign-in rows (`docs/REQUIREMENTS.md` section 12). Its review runs on opus at
high by an agent that did not see the work (Fable is not used, owner 9 December 2026); it checks
that access is only narrowed unless the options say otherwise, that erased users and deleted
accounts never come back, and that every `where` clause binds tenant A. After the review the
orchestrator adds to `autobuild/FABLE_OWED.md` the line
`| TRST1 | TRST1S07 | second look at the independent sign-in review of auth/tenant-restore.ts (memberships narrowed, sessions ended, B untouched) (done on Opus at high) | git log --oneline --grep '^TRST1S07' |`.
The builder copies that line into its report under `Fable owed:`.

## Out of scope

- Platform rows (design 2.8: never restored), procedures and the job (TRST1S08).
