# TAB2: repairs after the review of the merge of main

Branch `claude/final-build-tab2-e`, main 72a6fb265 merged, on top of 314955bcb. Review: `autobuild/reports/TAB2-merge-main.review.md`. Nothing is committed. No hosted database, no real Stripe, no deploy.

## Per finding

**1 (medium), who never paid stays in the baseline. Repaired, with the time only.**

- Migration `platform/4314_deleted_signups.sql`: `platform.deleted_signups (signed_up_at primary key, people)`. No id of a person or company, no address, no function. All rights taken back by the pattern of 4312; `erp_admin` has select, insert, delete and update of `people`; no other role of the app has any. No frozen contract changed.
- `packages/server-admin/src/revenue/deleted-signups.ts`: `keepDeletedSignups` (called by `deleteTenant` in its one transaction, after the entries lost the tenant's id), `clearDeletedSignups`, and `SIGNED_UP`, moved here from `baseline.ts`. Two guards keep the test engine out of the deletion and the daily reading (the check `experiments-imports` and the source guard of `tenant-access/logged.test.ts`), so the 180 days stand here a second time as `SIGNUP_DAYS`; a test holds them equal to the engine's `BASELINE_DAYS`.
- A person whom another signup or an entry still counts is not counted here. An advisory lock makes two deletions of one person's companies go one after the other; without it neither kept the person.
- `baselineOf` takes each as a 0, inside the same window, `afterHours` cut, order and limit of 5,000. The baselines of `signed_up` and `paid` come from ended tests and never read signups; a test holds that.
- The daily reading clears rows older than 180 days, 5,000 a batch (`signupsCleared` in its report).

Two choices that go a little beyond the words of the task, both because the signups per day are divided by the days since the first signup of all:

- The time of a person who is counted elsewhere is written too, with `people` 0.
- The clearing leaves the newest of the old rows, one time and never more. Without it a platform with few signups would suddenly divide by too few days.

Not exact, since no id is kept (also in the comment and ARCHITECTURE):

- A person who signs up again after the deletion counts twice until the first time is 180 days old.
- A person kept through another signup counts with that one's day, and leaves with it.
- The shown goal `signed_up` of a unit reads 0 when its unpaid company was deleted before the unit was measured (due 7 days after it was seen). `revenue_workspaces_of` asks by person, so a time alone cannot answer it.
- The time is kept to the microsecond, as decided. For a person whose account goes on through another company it lies close to `auth."user".created_at`, so it is not anonymous in the strict sense.

Tests: `revenue/deletion.test.ts` "ten signed up and one paid" (staff, and the automatic deletion: n 10, mean 300, hitShare 0.1, 10/121 a day, the whole answer equal before and after); "a deletion that is stopped before its end and done again keeps the time once"; `experiments/baseline.test.ts` "when companies are deleted" (6 cases); `revenue/daily.test.ts` "the end of a deleted signup" (2); `packages/db/test/deleted-signups.test.ts` (4). Seen red: without the lock, and without the row that stays.

**2 (low), a company as a unit. No code.** Known limit in `docs/ARCHITECTURE.md` and in the comments of `measureRevenue`, `measurePaid`, `revenueGoal` and `entriesOfUnit`.

**3 (low), the outcome of the last reading. Repaired.** `cursor.revenue.outcome`, then `revenue` in the operation's `result` and in the detail of `lifecycle.delete`: `{ complete: true }` or `{ complete: false, code, subscriptionsLeft }`. Main's contract has `result` as an open record, so no schema changed. The certificate is unchanged and still counts only what was deleted. A second deletion of a tenant that is gone has no `revenue` in its result, because it read nothing. Tests in `revenue/deletion.test.ts`: complete, a failing Stripe, `out_of_time`, `cut_off`. The runbook has the query for deletions without a whole reading.

**4 (low), the clock. Repaired.** `performance.now()`. The timeout given to Stripe's client is rounded up: it takes whole milliseconds only and would else use its own default. Test: `revenue/before-delete.test.ts` "a wall clock that steps an hour ahead / back"; the case "ahead" is red with the old line.

**5 (low). No code.** `autobuild/FINDINGS.md`, TAB2-F1.

**K1.** `platform.revenue_entries` had an entry by tenant; it now also holds the rows that name only B's owner (a deleted company). `platform.experiment_units` now also holds the unit that is the tenant's id, and `user:<owner>`. `platform.experiment_totals` is new, by `source`. No catalog finds the last two, so `fingerprint` names them as entries that must exist. No exemption was added. The world plants a row of each. Proof: `isolation/experiment-figures.test.ts` "what the comparisons of this file see", six planted changes, each red under its own table alone and none for A. One case changed: "attack 3 … no source overwrites another" writes platform totals under both tenants' ids itself; it now expects exactly `platform.experiment_totals` to differ, and nothing else.

**Test files side by side.** The daily reading clears over the whole test database, and `baseline.test.ts` plants people of the 1980s. `test/revenue/old-rows.ts` is a lock between the three files that plant or clear such rows.

## Commands

The last run of each, on the final code:

| Command | Exit |
| --- | --- |
| `pnpm db:migrate`, `--target test`, `--target split` | 0 each; 4314 applied |
| `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` | 0 each |
| `pnpm contract:record` | nothing to record |
| `pnpm test packages/db` | 0: 169 files, 4,114 tests |
| `pnpm test packages/server/test/billing packages/server/test/experiments` | 0: 35 files, 805 tests |
| `pnpm test packages/server/test/isolation` | 0: 74 files, 3,876 tests |
| `pnpm test packages/server-admin` | 0: 167 files, 2,410 tests; 3 files and 8 tests skipped (main's own) |
| `pnpm kpi:k1 --gate` | 0: 0 leaks, 3,876 cases, tenant tables 131 of 131 |
| `ERP_SLOW_TESTS=1 pnpm vitest run` of `lifecycle/{stack,delete-all}.slow.test.ts` | 1: 13 passed, 2 failed, see below |

The five folders in one run, as the task has them, gave no result: the container restarted about three minutes in (cause not known; the reviewer saw the same). They ran one after the other instead.

Red on the way, each repaired by its cause:

- `fleet/ads-rules.test.ts`, red alone too: left over from the merge of main 72a6fb265. Main's test wants `ads_wrong_account` as the last of `FLEET_RULES`; this track's rule stood behind it and now stands before it. `fleet/alert-rules.test.ts` therefore has the two in that order, and counts eight rules instead of seven.
- Check `experiments-imports`, then the source guard of `logged.test.ts`: the new file imported the test engine, then lay in its folder. It does neither now; both guards are unchanged.

Still red, not repaired: `lifecycle/stack.slow.test.ts` "drops the old month with finishArchiveRuns once C is gone", in both modes. It is about archived audit months, which this work does not touch. The test's clock runs 7 days ahead and was in January 2027 at 23:33 UTC, so the ticks copied November 2025 too, and the database refused to drop it (`too_recent`). The reviewer's run an hour earlier was green. Recorded as TAB2-F2 in `autobuild/FINDINGS.md`; the cause is read from the output, not proven by a run at another time.

The migration's comment changed twice before it was final. Only the local databases had it; its table and its ledger row were removed there by hand and it was applied again. A local database of another checkout that applied an earlier text would refuse it.

## Not verified

- The full `pnpm verify`, `pnpm test:e2e`, the other slow tests, KTB10 and the other KPIs, `rehearse:restore` and `rehearse:upgrade`.
- The real Stripe and a hosted database.
- Companies deleted before this migration are not made up for: nothing remembers them.
- This change touches the deletion of a tenant and the K1 comparison; it has had no independent review yet.

## For the reviewer

- `keepDeletedSignups`: the rule `least(at, 180 days ago)`, and that the lock is taken last.
- The two choices under finding 1 that keep a time for the first signup.
- No frozen file changed; `pnpm contract:record` has nothing to record.

## After the second review

The three low findings of `TAB2-merge-repairs.review.md`. Tests, documents and comments only; nothing committed.

1. `isolation/experiment-figures.test.ts`, attack 3: the totals of both ids in other tests are also held equal before and after. With a planted change of B's row of another test inside the case it was red (`n` 3 to 4); the plant is removed.
2. Part 43, the runbook, ARCHITECTURE and the comments in `lifecycle/delete.ts` and `db/schema/platform.ts` now say that `platform.deleted_signups` holds no id, name or address, that staff rights can join a row to the certificate and audit row by the transaction number, so it is not anonymous in the strict sense, and that the newest of the old rows stays. The limit is accepted in `docs/DECISIONS.md`. Migration 4314 is unchanged, so its comment still says the old.
3. `revenue/deletion.test.ts`: "two companies of one person of the last 180 days", both through `deleteTenant`; the person counts once and the baseline, asked as of 80 days ago, is the same throughout.

Last runs: `verify.mjs --only typecheck`, `--only lint`, `--only check` 0 each; `pnpm test` of `experiment-figures.test.ts`, `server-admin/test/revenue` and `experiments/baseline.test.ts` 0: 6 files, 109 tests.
