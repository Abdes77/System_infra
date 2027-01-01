VERDICT: CHANGES NEEDED

Independent review of track TS6D at c2f01ddd71: the merge of main ac70546eec (a26a5edab6), the commit
c2f01ddd71, and the earlier merge of main e7da8fba1 (6024badd3a). Read only, in the detached worktree;
no test, typecheck, lint, server or database command was run. One MUST, three SHOULD. Everything else
that was read was found right.

## MUST

### M1. `pnpm portal:end-links` writes into a workspace in the window of a move, and the write is lost at the switch

Place: `tools/portal/end-links.mjs:79-98` (`endOf`), `:160` (the list of workspaces), `:181`
(`tenantDbFor(id, 'migrator', vars)`), and its head comment `:17` ("One that is closed or being moved
has its links ended too"). It meets `packages/db/src/tenant-db.ts:1079` (`enters = role !== 'migrator'`:
the migrator skips `hosting.enter` and the hosting lock) and `packages/db/src/copy/window.ts:212-242`
(`closeWindow`: final round `:227`, verification `:231`, then `switching` `:242`, nothing is copied after
the verification).

This is main's tool (finding T20D-F10) and this track's engine. Each is right alone; merged they do not
fit, and nothing conflicted. `packages/db/src/move-guard.ts:1-5` states the rule of this track: the
migrator passes `hosting.enter`, so "each tool asks here before it writes". `pnpm feed:reset`,
`db:logs switch` and `db:storage revert` do (`withToolLocks`); the new tool does not.

The failure: a tenant database went back to an earlier moment, the operator runs the tool for it. A
workspace of that database whose move is `read_only`, `verifying` or `switching` is still listed (the
platform names the source until the switch). The tool revokes its links, writes its audit row and its
event in the source, and prints "ended". When that happens after the verification of
`tenant.portal_links`, the target keeps the links open and the switch makes the target the workspace's
database: links that were revoked (the leaked address the tool exists for) open again, and the output
said they ended. A later count for the source no longer lists the workspace, so step 4 of the runbook
("Go on only when … step 2 counts 0 links") passes. The audit row and the event are lost the same way.
Before the verification the write is found and copied; during `copying` and `ready` the rounds take it
(`revoked_at`, the ids of the audit row and the event). So only the window is open to it: seconds to
minutes per move, but the move's runner opens it by itself at the announced time.

What exists against it: `docs/RUNBOOK.md:4632` tells the operator to finish or undo a move first. Nothing
enforces it, and the tool neither refuses nor warns.

Repair (as `tools/db/feed-reset.mjs:96-113` does it): run each workspace's `endOf` inside
`withToolLocks(vars, { refusing: WINDOW_STATES }, …)` of `packages/db/src/move-guard.ts`, with the
platform address the tool already holds. A refused workspace is named with `refused.reason`, counts as
failed, and the run exits 1 ("their links may still open; run this again when the move has ended"). The
count without `--confirm` only reads and needs no lock. Correct the head comment (`:17`) and add the
sentence to `docs/RUNBOOK.md` step 3. The existing case "ends the links of a workspace that takes no
writes now too" (`tools/portal/test/end-links.test.ts:251`) stays as it is: it sets the hosting state
without a move, and the guard asks `platform.tenant_moves`.

To be proven (not run):
1. `tools/portal/test/end-links.test.ts`, new case "a workspace in the window of a move is refused, and
   its links stay": workspace `second` has open links; insert a row into `platform.tenant_moves` for it
   (`from_database_id` `main`, `to_database_id` a registered database, `state` `read_only`); run
   `main(real())`. Expected after the repair: exit code 1, an error line
   `workspace <second>: refused: its move <id> is in state read_only; …`, `links(second)` unchanged,
   `audit(second)` empty, the other workspaces ended. Repeat with `verifying` and `switching`. With
   `state` `ready`: exit 0 and the links ended. Expected today: exit 0 and the links revoked in the
   source for all four states.
2. `packages/db/test/copy` (beside the cases that stop a run at a `MovePoint`), new case "a write of the
   migrator after the verification is not on the target": stop `runMove` at `'hooks beforeSwitch'`; on
   the source run `commitChange(tenantDbFor(tenant, 'migrator', env), …)` with `revokeOpenLinks`; let the
   move switch. Expected today: `tenantSums` of source and target differ for `tenant.portal_links` and
   the audit and outbox tables, and the target's `revoked_at` is null. This case documents why the tool
   must ask; it needs no change of the engine.

## SHOULD

### S1. The webhook's 503 is silent for every refusal, also one that never ends

Place: `packages/server/src/auth/instance.ts:751-753`.

Found right for what was asked: the signature is verified before anything can refuse
(`billing/webhook.ts`, `verifiedEvent` throws `WebhookError` only and touches no database), so no
unsigned request reaches the new line; `hostingRefusal` matches the three hosting errors only, at most
four causes deep; a `BillingEventBusy` stays 409, a lost connection stays 500; `onBillingEvent` still
notes the failure of a claimed event and frees its claim before the error arrives here. Stripe is told
"not done" as before.

What is lost is the only trace. The line answers `TENANT_MOVING` without a log line or a report for
`TenantNotHostedError` too (the platform routes a tenant to a database that does not hold it: a fault,
not a window) and for a tenant whose database a deletion closed for good. Before this commit the library
logged each of them. Jobs write `job.waits` once a minute per tenant for the same refusal
(`packages/jobs/src/run.ts:171-183`).

Repair: one line per tenant and minute here, ids only (for example
`billing.webhook_waits {"tenantId","databaseId"}`), taken from the refusal found in the cause chain.
Test: in `packages/server/test/advertising/funds/moving.test.ts`, the two deliveries write the line
once.

### S2. A unit of an automation loses its count in a window

Place: `packages/server/src/automations/with-version.ts:219-228`. The builder's report names it as left.

`#store` tries `commitChange` three times without a pause and then gives up; `settle` logs
`unit_not_stored`. In a window all three are refused within milliseconds, so a failure, a touch or a
"most" of that run is never counted: a version in a trial looks better than it was. It is small, and it
is the only write of main's new code that is dropped in a window instead of being refused to somebody
who tries again.

Repair: throw a hosting refusal on from `#store` at the first try (no retry), and say in the log line
that it was a move (`unit_waits`), or queue the count as an event of the tenant after the window.
Test: `packages/server/test/automations`, hosting state `read_only`, one failed run: one log line that
names the move, and the builder's decision recorded in `docs/DECISIONS.md`.

### S3. Comments that no longer say what the code does

- `packages/server-admin/src/procedures/reopen.ts:69`: "(for a move of the tenant to another database, or
  for refunds)"; the lease is also given to one that waits for advertising money (`pastCheckSql`).
- `tools/portal/end-links.mjs:17` after M1.
No behaviour hangs on them.

## A fault that is also in main today (area, severity and place only)

- Owner tool beside a deletion: SHOULD, low, not proven. `tools/portal/end-links.mjs:160-185` with
  `packages/server-admin/src/lifecycle/delete.ts` (the tail of the audit log past the line).

## Read and found right

The merge a26a5edab6:
- All 14 conflict resolutions (`git show --remerge-diff`). Code: `api-contract-admin/src/roles.ts` and its
  contract test (comment and title only; `STAFF_PERMISSIONS` holds all four new names, `support` none of
  them), `i18n/src/init.ts` and its test, `lifecycle/alert-rules.ts` and `delete.ts` (comments only),
  `alert-rules.test.ts` (`units` 30), `sso/membership.ts` (both imports).
- Every code file changed on both sides (49 in this merge, 22 in 6024badd3a; the two catalogs apart) holds every
  added line of both sides; checked by script, the only lines missing are the resolved conflict lines.
- `autobuild/archive` equals main; `pnpm-lock.yaml` equals main; frozen contract files: the two commits
  change none. Against the track's parent the tree differs in
  `docs/contracts/configuration.md`, `docs/contracts/permissions.md` and
  `packages/config/test/contract/helpers.ts`, which are main's, with main's record lines; against main it
  differs in `docs/contracts/tenancy.md`, the track's own from before.
- `sso/membership.ts`: `giveRoles` writes the tenant first, with main's `alongside: revokeLinksOf` in the
  same transaction; `addMembership` asks the tenant's database before the library adds the member. A
  window that opens between the two leaves roles without a membership, which the next sign-on repeats.
- `procedures/members.ts`: `remove` takes the roles first (refused in a window, nothing done). If the
  window opens before `clearRoles`, the links of the removed member stay unrevoked but closed: a link is
  judged by its creator's roles at each request, and those are gone; asking again ends them.
- `auth/instance.ts`: main's change (no rate limit on the signed route, `sayRefused`) and the track's
  (`requireRecordable`, `noted`, the leave path) are on different paths; `auth/unavailable.ts` notes a
  hosting refusal only where nothing was changed yet.
- Public links: `portal/link.ts` reads the link, the creator's roles and the portal's switch in one
  statement at each request; `hosting.enter` refuses also a read in `moved`, `incoming` and `restored`
  (`migrations/tenant/3001_hosting.sql`), so no process answers a link from the old copy;
  `portal/app.ts`, `portal/state.ts` and `portal/rpc.ts` answer the refusal.
- `restore/swap.ts`, `links.ts`, `outside.ts`, `replay.ts`, `engine.ts`: main's step that ends links and
  the track's `refuseBesideMove` (before the snapshot and again in the swap's transaction) both stand;
  every caller of `snapshotTenantDb` has the three-argument form; `RESTORE_OUTSIDE` has the entries of
  both sides.
- `lifecycle/export.ts`, all 1,039 lines. Main's parts are filters on rows (`ABOUT_PERSONAL` on both
  audit and both outbox tables, `UNEXPORTED_PERSONAL_TABLES`, four billing columns left out); the track's
  are flow (database id compared at each slice and before the manifest, `beginAgain`, the wait after a
  switch in `liveSource.open`). They do not touch each other. `hiddenFromTenant` is never null, so no
  audit row vanishes from the archive by a null. The page and file queries name no tenant and rest on the
  handle (`getTenantDb(…, 'admin')`, or `snapshotTenantDb` as `erp_admin` with the tenant set); that is
  as before both merges. The cleanup removes the keyset position from a failed or cancelled operation.
- `lifecycle/delete.ts` and `procedures/delete.ts`: `check` asks move, export, refunds, advertising
  money, then Stripe; the advertising money is settled (a write of the tenant, and calls to Stripe) only
  after the look for a move in the same slice; the platform rows of both sides are removed
  (`tenant_moves`, `automation_totals`, `automation_switches`, `ads_alarms`).
- Staff roles: no migration gives an existing `owner` row the new permissions (the seed never changes a
  row), so `moves.*` is closed to everybody until staff give the permission: closed, not open.
- The isolation lists: `MOVE_POLICIES` against the catalog (`policies.test.ts`), the platform functions
  from the catalog (`isolation/platform-api.test.ts`, entries for both sides present), the copy and
  `hosting-move` suites take their tables from `MOVE_POLICIES`.
- Main's new migrations (platform 4106, 4172, 4173, 4400, 4401, 4701, 5980-5989; tenant 2001, 4105, 4107,
  4108, 4109, 4402, 4700): none names a database id; none defines a function that writes a tenant table.
- Main's new code opens no tenant database outside `getTenantDb` except the tool of M1.

The commit c2f01ddd71:
- The seven policies, against every statement that writes the tables (searched in `packages/*/src` and
  `tools`). `portal_links`: one insert (default `created_at`), three revocations, each sets `revoked_at`
  to `now()` or later; never deleted, `keep` at a restore. `ads_funds`: one insert, id from `newId()` at
  the insert; no update or delete by an app role. `ads_charges`, `ads_refunds`: one insert each without
  `updated_at`, one update each that sets it; the code never gives `updated_at`. `automation_units`:
  three writers, each sets `updated_at`; the deletion after 180 days is missed by a round and found by
  the pass before the window and by the verification. `ads_funding`, `personal_users`: `whole`, one row
  per tenant and per user. The columns named exist, each table has a primary key, none has a sequence.
  The partial and plain unique indexes are served by `writeRows` (`copy/bulk.ts`).
  A policy decides speed, not truth: `verifyAndRepair` compares every row of every copied table in the
  window (`copy/verify.ts`), so a wrong `since` would lengthen the window, not lose a row. What can lose
  a row is a write that passes the write stop, which is M1.
- `keyLostSql` (`lifecycle/operations.ts:384-392`): the change can only hold a deletion back more often,
  never let one go on; the key is asked again before the line (`mayDelete`, `beginRemoval`).
- The three job files: only a hosting refusal (and what was thrown on before) leaves the `catch`; every
  other write of these jobs outside a `try` throws by itself; the other `catch` blocks of
  `advertising/funds` keep Stripe's own errors only.
- The new tests assert what they claim (`advertising/funds/moving.test.ts`,
  `hosting/jobs-moving.test.ts`, the case in `lifecycle/advertising.test.ts`); none mocks the thing it
  proves.

The merge 6024badd3a: conflicts in documents and run files only; main brought billing, signup, the closed
workspace and `tenants.reopen`, screens and the builder. Its server code opens no tenant database in a new
way; `tenants.reopen` reads the track's `pastCheckSql` and `removalBegunSql`; nothing found that does not
fit.

## Not checked

- Nothing was run: every statement above is from reading. M1 and S1, S2 carry their tests.
- `lifecycle/delete.ts` was read in the parts both sides changed (the waits, `check`, the platform rows),
  not all 2,004 lines; `retained.ts` and `beside-move.test.ts` only in outline.
- Main's screens, the builder, the workspace app, the industry packs and the text of main's documents.
- `packages/db/src/records-split.ts` writes as the migrator and does not ask `move-guard.ts`; it is from
  before both merges and was not followed.
- Whether main's tests that set no hosting state hold beside this track's suites: only running tells.
- `docs/HOWTO.md`: the commit rewrote one line another track wrote (the line said that `MOVE_POLICIES` is
  not in main yet). It is right in content; whether the rule for shared documents allows it is the
  session's call.
