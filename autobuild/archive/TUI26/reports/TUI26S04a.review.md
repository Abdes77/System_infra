# Review of TUI26S04a

Two looks: the build, and then D19 (migration 5996), which answers the open point of the first. The step does what its brief and D19 ask. Three small problems in the product or its texts and two gaps in the tests, all repaired. **Migration 5996 was edited in this review**; it is not released, but a database that holds its first text has to be made anew.

## Contract change

Changed frozen files:

- `docs/contracts/tenancy.md`: §3, row `workspace_end`. Of a closed workspace `delete_at` and `keep_until` count from the latest of `gone_at`, its last paid day and the dated day it would be open until. The end after the closing of a subscription nobody paid for gives no such day.
- `tools/contract-frozen.json`: the new sum of that file.

Reason: who was closed with paid days left could be deleted before the day he had been told (D19). I held the row against the body of 5996: they say the same, also after my edit ("the dated day it would be open until" includes the 14 days of the hold). The row and its sum are as built; the record is the CONTRACT line in `docs/DECISIONS.md`. No caller of the row relied on the old day.

## Found and repaired

1. **Small: `keep.pending` could name a day on which nothing can be deleted.** An automatic deletion never runs sooner than 7 days after its email. While the email did not go out (the mail provider refuses it, say), `tenants.get` and `overrides.get` still answered the day it was made for, also one that had passed. S06 would show it as "Deleted on <day>".
   - `packages/server-admin/src/auth/subscription-end.ts`: null while nobody was told and the day is less than 7 days away; once told, never before 7 days after the email. The comment in `packages/api-contract-admin/src/contract.ts` and a line in `docs/DECISIONS.md` follow.
   - Test in `packages/server-admin/test/tenants/subscription-end.test.ts`, "a customer with a waiting deletion". Red before: yesterday's date instead of null. The planted deletion of that case now has a sent email; its older assertions are unchanged.

2. **Small: the day of a closed workspace could move up to 14 days back by itself.** A hold without a day, a date staff gave after it, closed; then the subscription nobody paid for ends. Before that end the date counted as at least 14 days from the hold (`subscription_end`), after it only as itself. Never before 90 days from the closing.
   - `packages/db/migrations/platform/5996_closed_paid_days.sql`: the 14 days are in that branch too.
   - The model in `packages/db/test/platform/ended-workspace.test.ts` had the same gap, so it agreed with the fault. Corrected, and one more staff date in its table. On the first text of 5996: 260 differences in the table, one in the generated lives (4 days too early).
   - New case in `packages/db/test/platform/ended-closed-paid.test.ts`, "beside one that ended and was held". Red before (89 days instead of 98).
3. **Small: `docs/RUNBOOK.md`, "Open a closed tenant again", step 3** said that a workspace whose subscription ended opens in full. It stays shut once its days are over.
4. **Tests: the generated lives no longer held a closed workspace to the day answered before.** They do now: closing, time and reopening one that stays shut never bring that day forward. Green on the build. Two more cases, green before: the year is paid and a small invoice is not; paid after the closing and then ended.
5. **Tests: a case of `ended-days.test.ts` failed by chance** ("opened again, staff's date given and cleared"): it read the clock twice, and a second could pass in between. It reads it once.

## Migration 5996 and who reads the day

- **Against 5990:** I compared the two bodies. The only difference is the start of the count for a closed workspace. It is never before `gone_at`, so no day is earlier than before 5996, and never without a day where there was one. Columns, rights, `rows 1`, `security definer` and the search path stay.
- **The exception** leaves out only a day that did not count either while the subscription was left behind. Paid late by invoice, partly paid, beside a second subscription, running again after the closing: each keeps its paid day.
- **Readers:** the runner, the hourly part, the alert rules, `setRetention` and the staff answers take `delete_at` itself. Nothing in the packages, apps or tools reckons `gone_at` plus the days.
- **Safe side:** when the deletion itself ends a subscription that Stripe still called active, it can end `extended` once and come about 90 days later.
- **A debt clock that starts or stops clears dates staff gave** (`billing_clock_turned`, 5995). Of a closed workspace the day can then fall although staff took nothing back; never below 90 days from the closing and the last paid day, and never before a day that was mailed. Not changed: it is that function's rule.

## The extra: the hourly part ends a deletion whose day moved

**It should stay.** Without it a customer whose deletion was made under the 30 days could still be sent a day that is not kept. It can only put a deletion off. With `setRetention` ending such a deletion itself, it meets in practice only those made before the release.

- **Beside the runner and staff:** the row's lock decides. Two new cases in `ended-days.test.ts` hold the row while the runner takes it, or staff take it over, and the hourly part waits on that lock: both leave the deletion alone. They were green on the builder's code.
- **Begun work:** only phase `check` or none, where no retained file has been opened. A later phase is ended by the runner, which looks at the day itself and cleans up. Past the line nothing asks for the day any more.
- **Staff's deletions and `acceptLostFiles`:** the word is only written together with `requested_by`, so such a deletion is never touched.
- **Waiting for refunds or money:** one still in `check` ends too (new case, green before), as it would at the runner's next look. Nothing at Stripe was cancelled by then. Advertising money that was already on its way back stays so, as at the runner's own ending.
- **Announced again:** `extended` is no hold. The new deletion is made 7 days before the right day, with its own email. Creating and ending compare with the same time, so they do not alternate. Who had the old email is not told that the day moved; he is only deleted later than it said.

## Looked at, nothing to change

- **Ways into a closed workspace:** closed by staff; closed by the sweep (a trial); ended; opened and closed again; a stored 30, 60, 85 or 400; a deletion waiting, begun or past its line. `mayDelete` compares the day in `check`, `retain` and `documents` and at the line, under the lock. A customer cannot close his workspace himself.
- **30 days** only for a trial that never subscribed. The years alone never write the days.
- **`setRetention`:** refused inside the transaction, so nothing of it stays.
- **The floor of `tenants.reopen`:** the row of overrides is made first, and the trigger of 5990 keeps the higher value.
- **The email of the deletion** names a day that is never before the workspace's own, also for a stored number of 83 to 89 days. Only the alert `deletion_due` and `lifecycle.retention.pending.notBefore` can then name a day up to 7 days too early, for a deletion made before the release.
- **Old and new servers together:** the new fields are optional, and an old server's answer parses. An old server that runs the hour once more can make a deletion for day 30; the next hour of a new one ends it.
- **The changed older tests:** I read each change. The closings lie 60 days further back, the chosen days are 60 higher, and the distance between the two is the same everywhere. No assertion was loosened or taken out. The crowds of `auto-switch.test.ts` were closed 900 days ago and are still due.
- **Tenant boundary, audit, packages:** every query names the one workspace or the restriction of the run. One audit row for each change; its previous days are now those that counted. Staff-only code stays in its packages. No text is built into the code.

## True only with a later step

- **S04b:** the comment of `payments.refunds` in the contract says "closed or shut because its subscription ended"; the code answers `not_closed` for a shut one. A shut workspace has a `deleteAt`, but nothing makes its deletion.
- **S04b:** a closed workspace whose subscription runs on at Stripe is charged and never due. Until S04b ends it, staff cancel at Stripe, as the RUNBOOK says.
- **S06:** `keep`, `openUntil`, `held` and `shut` are answered and shown nowhere yet. `reopen.kept` is right now ("at least"), but names a field of the API to staff; S06 replaces it.
- The comment in `packages/server/src/experiments/goals/revenue.ts:78` says 30 days; the path is protected here.

## Not of this step

`packages/server-admin/test/lifecycle/archive.test.ts` fails (3 cases) when it runs after 22:00 UTC on the last day of a month: it sets the clock two hours ahead, and then one more month is due. It did so in this review. With its clock three hours back all 18 pass. The file is as it was.

## Commands

The shared test databases hold the first text of 5996 and refuse the edited one. So the new text ran on databases that the tests make from empty (the way of `packages/db/test/dated/scratch.ts` without the global setup), and the wide runs were made with the first text put back for their time.

- Edited 5996: `ended-closed-paid` and `ended-workspace`: 64 of 64. The other five `ended-*` files of `packages/db/test/platform` that make their own database: 125 of 125.
- First text: `pnpm test packages/db/test/platform packages/db/test/contract`: 2,199 of 2,202; the three are the cases above that are red before the repair.
- First text: `pnpm test packages/server-admin/test/lifecycle packages/server-admin/test/tenants packages/server-admin/test/overrides packages/server-admin/test/trials packages/server-admin/test/revenue packages/api-contract-admin`: 943 of 946; the three are those of `archive.test.ts` above. In the run an hour before, archive passed and only the case of point 5 failed; it passes now.
- Edited 5996: `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0 each.
- `node tools/checks/frozen.mjs --reviewed`: exit 0.

**Still to run, once the databases are made anew: the two `pnpm test` commands above.** Not run: the slow suites, `pnpm verify`. Nothing was copied from elsewhere, so `THIRD_PARTY.md` needs no row.

## Protected files changed in this review

Written by the gate: the plan protects these paths, and they differ from the build that was reviewed.

- `tools/contract-frozen.json`
