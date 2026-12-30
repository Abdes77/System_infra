# TADM merge of main: independent review

Reviewed: the track before the merge `4a74ed7da6`, main `5656e4d24a`, the merges `dc420089ab`,
`5c14e9269f`, `835a19de86` and the repairs up to `ee39352971`. My repairs are one commit on the
detached HEAD of lane 4, `435c45225d`; this report is the commit after it. Nothing was pushed, no
branch and no pull request was made. No frozen contract file was changed by me; those of the merge
are identical to main's. No file was copied from elsewhere.

## Found and mended

1. **Serious: a deletion that waits for money could hang with nobody being sent anything.** An
   automatic deletion that finds money at an advertising platform waits a day at a time. The only
   rule that spoke of it was `deletion_due`, an `info` alert that sends no email and whose text
   says the tenant "will be deleted"; `deletion_stuck` left it out by name. The customer was told
   a day, nothing was deleted, and staff saw it only by looking at the alerts page.
   Mended: `deletion_stuck` (a warning, sent) now leaves out only a deletion that waits for
   refunds (which has `deletion_refunds`), so it names the one that waits for `ads_money` a day
   past the day the customer was told. Its text says what `waitingFor ads_money` means; the
   runbook and the architecture paragraph say the same.
   Files: `packages/server-admin/src/lifecycle/alert-rules.ts`,
   `packages/server-admin/src/fleet/locales/en.json`, `docs/RUNBOOK.md`, `docs/ARCHITECTURE.md`, a
   comment in `packages/server-admin/src/lifecycle/delete.ts`.
   Tests: `packages/server-admin/test/lifecycle/alert-rules.test.ts` (a deletion waiting for
   `ads_money` is named a day late, not a millisecond earlier, and the text names the code);
   `packages/server-admin/test/export-delete/ads-lifecycle.test.ts` (`toldDue` now also asks for
   the `deletion_stuck` condition of the very deletion that waits).

2. **Medium: "money is asked before anything is cancelled at the payment provider" had no test.**
   My planted fault (the cancelling moved before the money question) was caught by no test of the
   tree. Mended with a test that counts the requests a stand-in for the provider gets: an
   automatic deletion of a tenant without a place and a deletion by staff of a tenant with a
   place both stop at the money with zero requests and both subscriptions still active; with the
   money gone the same deletion does reach the provider (the control).
   File: `packages/server-admin/test/export-delete/ads-lifecycle.test.ts`.

3. **Medium: the isolation case of `ads_watch_next` fails on a second run within about two hours.**
   The setup of the test database closes the tenants an earlier run left. A closed tenant's
   advertising account is watched until it has ended (migration 4126), and closed test tenants are
   deleted only 60 to 120 minutes later. One run of the isolation suite leaves 180 such accounts
   (91 files, two tenants each; main's newer files brought it to that number); the case reads
   every watched account, 15 to 30 ms each, inside 5 seconds. It failed three times in a row in
   this lane, also alone and against the committed tree.
   Mended in the tool that causes it, not in the test or its limit: `pruneTestTenants` ends the
   accounts of the old tenants it closes and of old closed ones in the same statement
   (`tools/db/prune-test-tenants.mjs`), with a test (`tools/db/prune-test-tenants.test.ts`: the
   accounts of a tenant it closes and of an old closed one are ended and no longer watched; those
   of a tenant a test just closed and of a living one stay as they were). After it the isolation
   file passes (983 of 983).

4. **Low: the exemption in the staff-access guard bound only the opening expression.** The entry
   in `packages/server-admin/test/tenant-access/logged.test.ts` matched
   `getTenantDb(tenantId, 'admin').read(adsMoney)` once, but nothing kept `adsMoney` to its one
   question. Mended with a test in the same file that pins both functions: `adsMoney` answers a
   boolean from one query that names `tenant.ads_deposits` and `tenant.ads_balances` only;
   `adsMoneyOf` names `platform.ads_slots` beside it; neither is exported; no other source file
   names them; they are called in exactly the two places of the deletion.

5. **Low: a comment of main moved onto our tables.** In
   `packages/server/test/isolation/world.ts` the merge left main's comment "No column names the
   tenant ... these two" above `platform.ads_slots`, whose rows do have the column. It stands
   above main's two tables again, and ours have their own line.

## Found, not mended (lines for the findings below)

- The admin app has no words for a deletion refused with `ads_money`: it shows the text for "not
  sure whether it was deleted". The `lifecycle_failed` text does not explain the code either; the
  runbook does.
- A deletion by staff of a tenant that has no place any more asks about money only at the line,
  after its subscriptions were cancelled. No money is lost and nothing is deleted (the closing is
  undone, the operation ends `failed` `ads_money`, `lifecycle_failed` is sent), but the
  subscriptions stay cancelled. Recorded by the builder; TADMS23b replaces the hold.
- `deletion_stuck` sees only a queued operation, so it can close and open again when the hourly
  evaluation falls into the minute the daily look runs. Main's behaviour for every wait.
- Nothing in the product writes deposits or balances yet, so the wait cannot happen today.
- `packages/server-admin/test/coverage.test.ts` does not notice a writing procedure listed as
  read-only; `test/advertising/managed.test.ts` does.
- `tools/test/count-baseline.json` does not hold the three tests added here (it is measured by a
  full run, which I was told not to make). Nothing of it is lower or gone.
- The trailer of my commits names the model the harness gave, not the one of the task text.

## Answers

**1. Money and deletion.**
- Can money be lost? No. Staff: a tenant with a place is refused in `check` before anything; any
  tenant is asked again in the transaction that ends its writes, and a yes undoes the closing.
  Automatic: every tenant is asked in `check`, before the provider, and again at the line.
  No answer from the database throws; it is never read as "no money".
- Can a deletion hang without anybody being told? It could (finding 1); now `deletion_stuck` is
  sent a day past the told day, and a deletion by staff ends `failed` with `lifecycle_failed`.
- Can a deletion pass over an account that holds money? No: the question in the closing
  transaction is the last word, and a planted fault there was caught by five tests.
- Can the exemption be used for anything else? Not without a red test (finding 4).

**2. Tenant isolation.** Migrations 4120 to 4123 and 4126 are unchanged by the merge and create
only objects with `ads_` names; no name of theirs is in a migration of main, and no function of
main is created again. Each definer function has `security definer`, a search path that ends in
`pg_temp`, the revoke from public and its grants (`ads_closed_accounts` for staff only), and its
entries in the isolation inputs and the client-role list. The four tenant tables are in
`TENANT_TABLES` (restore kind `keep`), the export columns (`confirmed_by` and the staff note are
left out), the lists for deletion, restore outside the tenant schema, and retention; the three
platform tables are in K1's fingerprint. The remerge diffs of the isolation files are "both
sides", nothing dropped.

**3. Permissions.** The staff procedures use main's `advertising.read`, `.manage` and `.money`;
no new feature key; `packages/config` and `packages/api-contract` do not differ from what the two
sides give. Audit lists and staff accesses are complete; nothing is open by default.

**4. The merge.** Every conflicted file read in three sides (`git show --remerge-diff` of the
three merges). `git diff --diff-filter=D --name-only 5656e4d24a HEAD` is empty. The run files
under `autobuild/` are the track's, the archive is main's.

**5. Checks.** The `trades.json` entry in `tools/checks/neutral-words-allow.json` follows the
rule of the check and of `docs/HOWTO.md` (a list's content, exact counts, a file that stood
before the check). The count baseline went from 3,417 to 3,497 files; no file, name or count is
lower than main's, skipped is 89 as before. `tools/contract-frozen.json` and the frozen files
equal main's. No changed test of main asserts less.

## Planted faults

| Fault | Caught by |
| --- | --- |
| Money not asked in the closing transaction | five cases of `export-delete/ads-lifecycle.test.ts` |
| Provider asked before the money question | only the new case of finding 2 |
| An automatic deletion asks only tenants with a place | two cases of `ads-lifecycle.test.ts` |
| `confirmed_by` exported | `lifecycle/export.test.ts` |
| `platform.ads_tasks` out of the restore list | `restore/outside.test.ts` |
| A write listed as read-only, a setting's value not redacted | ten cases of `advertising/managed.test.ts` |
| The prune ends no account | the new case of finding 3 |

All are out: each file was put back from its clean copy and compared; the committed diff of
`packages/server-admin/src` is `alert-rules.ts`, `en.json` and one comment line of `delete.ts`.

## Lines for docs/DECISIONS.md

- TADM merge review: `deletion_stuck` names an automatic deletion that waits for `ads_money`, a day past the day the customer was told; it leaves out only one that waits for refunds. This replaces "and `deletion_stuck` leaves out both" of the line "TADM merge of main: `deletion_due` goes on naming ...": `deletion_due` sends nothing, so no rule that is sent spoke of a deletion the customer was told and that does not happen.
- TADM merge review: `pruneTestTenants` ends the advertising accounts of closed test tenants older than its limit. A closed tenant's account is watched until it has ended, and test tenants are deleted an hour or two after they are closed, so a second run of the isolation suite found 180 watched accounts and `ads_watch_next` ran out of its 5 seconds. The limit and the case are unchanged.
- TADM merge review: the exempt read of tenant rows by the deletion (`adsMoney`, `adsMoneyOf`) is pinned by a source test in `packages/server-admin/test/tenant-access/logged.test.ts`; who changes the question changes that test and has it reviewed.

## Lines for autobuild/FINDINGS.md

- TADM merge review: the admin app shows "not sure whether it was deleted" for `tenants.delete` refused with `ads_money` (`apps/admin/src/views/tenants/overview.tsx`, no text `delete.refused.ads_money`), and the `lifecycle_failed` text does not explain the code. For TADMS23b or the screen step.
- TADM merge review: a deletion by staff of a tenant without a place finds money only after its subscriptions were cancelled; nothing is deleted, the subscriptions stay cancelled. Ends with TADMS23b.
- TADM merge review: `deletion_stuck` counts only queued operations and can close and open again around the minute a waiting deletion looks; so for every wait since main's T15D.
- TADM merge review: `tools/test/count-baseline.json` lacks the three tests this review added; the next full run measures them.
- TADM merge review: `coverage.test.ts` of server-admin passes with a writing procedure listed in `READ_ONLY_PROCEDURES`; only the procedure's own test notices.

Ran: the changed and proving test files on the final tree, all green:
`packages/server-admin/test/export-delete/ads-lifecycle.test.ts`, `test/lifecycle/alert-rules.test.ts`,
`test/tenant-access/logged.test.ts`, `test/lifecycle/delete.test.ts`, `test/lifecycle/export.test.ts`,
`test/restore/outside.test.ts`, `test/advertising/managed.test.ts`, `test/coverage.test.ts`,
`test/fleet` (27 files, 447 tests); `tools/db/prune-test-tenants.test.ts`,
`packages/server/test/isolation/platform-api.test.ts` and `client-functions.test.ts` (1,065 tests);
three runs with planted faults, red as meant; `autobuild/steps/phases.sh` (typecheck, lint, check:
0, 0, 0; one earlier run of the linter was killed from outside with 137 and no finding). No full
`pnpm verify`.

Read: `autobuild/reports/TADM-merge-main.md` (last); the remerge diffs of the three merges;
`packages/server-admin/src/lifecycle/delete.ts`, `alert-rules.ts`, `auto.ts`, `export-columns.ts`,
`src/restore/versions.ts`, `outside.ts`, `src/procedures/delete.ts`; `packages/db/src/purge.ts`,
`tenant-tables.ts`; migrations `tenant/4120`, `platform/4121` to `4123` and `4126`;
`packages/server/test/isolation/world.ts`, `client-functions.test.ts`, `platform-api.test.ts`,
`isolation-inputs/definer-functions.ts`; `tools/db/prune-test-tenants.mjs`, `global-setup.mjs`;
`tools/checks/neutral-words.mjs`, `tools/test/count.mjs` and both baselines;
`autobuild/steps/TADMS05e.md`, `TADMS23b.md`; `apps/admin/src/views/tenants/overview.tsx`.
