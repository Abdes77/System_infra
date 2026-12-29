Model: fable

# TAB2 repairs after the merge review, commits f16dd8a2f to 3ac63eb89: independent review

Reviewer did not see the work. Reviewed: `git diff 314955bcb f16dd8a2f` (the repairs), the merges
80eb8adda (main 72a6fb265) and 21e054ca4 (main b069e2035), 314955bcb and 3ac63eb89; branch
`claude/final-build-tab2-e`, HEAD 3ac63eb89. It answers `autobuild/reports/TAB2-merge-main.review.md`.
The code was judged before the builder's report was opened. Reviewed 24 December 2026, 23:40, to
25 December, 00:15 UTC.

## Verdict

Passed. No high and no medium finding. Three low findings, none in the way of the merge.

The medium finding of the first review is repaired: the baseline answers the same before and after
the deletions, in the reviewer's case and in 200 mixed worlds I made. The time of a deleted signup is
written exactly once; I found no deadlock and no double or missing count beyond the cases the code
names. The red slow test (TAB2-F2) is a matter of the date and of main's own files.

## Findings

1. **Low. The changed case of attack 3 takes any change of the totals of a tenant's id, not only
   the rows it wrote.** `packages/server/test/isolation/experiment-figures.test.ts:574-612`.
   - The entry `platform.experiment_totals` of a fingerprint is one text of all rows whose source is
     the tenant's id, of every test. The case expects that this entry differs. The rows of its own
     test are held exactly by `totalsOf(id)` (600-604). The row of another test is not: the world's
     own row of B (`PLATFORM_TEST`, goal `paid`, `world.ts:1196-1202`) may change with them.
   - Shown by a planted change (probe, deleted again): inside the case, after the first
     fingerprints, `update platform.experiment_totals set n = n + 1 where source = <B> and
     test_id <> <id>` changed one row; the case stayed green (exit 0). The same plant on
     `platform.experiment_units` turned it red, as it should (exit 1).
   - No loosening of what was held before: until this repair the fingerprint held nothing of that
     table, and every other entry must still be equal. But "exactly its own rows" is not what it
     holds.
   - Repair: read the rows `where source in (<A>, <B>) and test_id <> <id>` before and after and
     expect them equal; or delete the rows of test `id` at the end and expect `changed` to be empty
     for both tenants.

2. **Low. A kept time names nobody by itself, but it can be joined to the company it came from, and
   the documents say more than is true.** `packages/db/migrations/platform/4314_deleted_signups.sql:8-13`,
   `packages/server-admin/src/lifecycle/delete.ts:260-265`, `docs/ARCHITECTURE.md:7352`,
   `docs/design/part-43.md:333`, `docs/RUNBOOK.md:3316`, `docs/DECISIONS.md:11321`.
   - By the transaction: the row is written in the transaction that writes the certificate, the
     staff audit row and the end of the operation, so all carry the same `xmin`. After two real
     deletions (probe, deleted again) `select d.signed_up_at, d.people, c.name, c.subdomain from
     platform.deleted_signups d join platform.deletion_certificates c on c.xmin = d.xmin` answered
     both companies by name, each with the exact time of its signup and its `people`; the same
     join on `platform.staff_audit` answered the tenant's id. `erp_admin` may read `xmin`. It holds
     until the rows are frozen, or another deletion counts up the same row.
   - By the value: only `platform.revenue_entries.signed_up_at` holds the same time (a scan of
     every `timestamptz` column of the platform database found no other). That row keeps the
     person on purpose (M15), so nothing new is learned.
   - By nearness, read and not run: `platform.trial_uses` stays with the tenant's id, the hash of
     the address and a `created_at` moments after the signup (migration `0643`, lines 70-72); the
     builder's report names `auth."user".created_at`.
   - What a join adds to rows that stay anyway: the moment a person of a named, deleted company
     signed up, and whether that person counts elsewhere (`people`). For 180 days, and for the one
     row that stays, without an end.
   - What the documents say: "names nobody" (part 43), "without a person or a company" (runbook),
     "cleared after 180 days" (part 43 and runbook; the newest of the old rows is never cleared,
     as ARCHITECTURE says). The builder's report says "not anonymous in the strict sense"; no
     document does.
   - Repair, documents at least: say that the row is data about a person for as long as it is kept,
     joinable as above, and that one row stays; record the decision in `docs/DECISIONS.md`. If it
     must be anonymous (REQUIREMENTS: GDPR from day one): keep the UTC day and the number, which
     the first review allowed, and let the daily pass write the rows again (a new `xmin`); the
     answer is then inexact by at most a day at the edges of the window.

3. **Low. No test runs the rule for signups of the last 180 days through `deleteTenant` itself.**
   `packages/server-admin/test/revenue/deletion.test.ts:412-526`,
   `packages/server-admin/src/revenue/deleted-signups.ts:52-80`.
   - `deleteTenant` passes no clock, so `keepDeletedSignups` counts from the real day. The signups
     of these cases lie in 1992: for the writer all are older than 180 days, and it takes the other
     branch (`least(at, since)` is `at`). The rule of the window, and the lock, are tested only
     through the helper `deleted(NOW, …)` of `baseline.test.ts`, which calls `keepDeletedSignups`
     alone.
   - Seen in my first probe: four companies of one person with times of 1992, deleted at once by
     `deleteTenant`, kept `people` 0, 1, 1, 1, and a baseline asked for 1992 counted the person
     three times. That is the probe's fault and no defect: such rows are older than the days any
     later baseline reads. With times inside the real 180 days the code is right (below).
   - Repair: one case in `deletion.test.ts` with two companies of one person, signed up within the
     real 180 days, deleted at once by `deleteTenant`; it reads the rows of
     `platform.deleted_signups` by their times and expects `people` to add up to 1, and to 0 when
     one of them paid.

## Question 1: migration 4314 and `keepDeletedSignups`

Read: the migration, `deleted-signups.ts`, `delete.ts` (the transaction and the runner),
`auth/tenant-data.ts`, migrations `0002`, `0643` and `4312`, `daily.ts`, `restore/outside.ts`.

- **Exactly once.** The signups are read by `delete … returning` in the transaction that keeps
  their times, so both happen or neither. A second deletion of the tenant waits for the row locks
  and then finds no signup; a late process fails on the certificate's key and rolls back. The
  builder's case (a throw in `beforeCommit`, then the automatic deletion, then `deleteTenant`
  again: one row, `people` 1) passes. `deleteTenant` is the only code that deletes a signup.
- **Overlap.** Transactions are read committed (the database default, no role sets another). The
  second of two deletions waits for the advisory lock and reads again after the first committed.
  Probes: eight companies of one person deleted at once through the helper, five rounds: `people`
  adds up to 1 each time. Four companies of one person, signed up within the real 180 days,
  deleted at once by four real `deleteTenant`, eight rounds: all four ended, `people` added up to
  1, and to 0 in the rounds where one had paid.
- **The lock and its order.** It is taken after every row lock of the deletion and before the
  certificate, the audit row and the operation's row; after it the transaction waits for nothing
  another deletion holds, and nobody else takes this lock. The webhook's `revenue_put` waits for
  the tenant's row, which is deleted earlier. The signup takes row locks on signups and the
  advisory locks of `trial_uses`; the deletion only reads signups there. The clearing is one
  statement and takes no advisory lock. One cycle is possible and remote: a deletion that counts
  up two old rows of exactly the same microsecond as the clearing deletes them in the other order;
  PostgreSQL ends one, the tick tries the deletion again and the clearing runs the next day.
- **Rows of count 0 and `least(at, 180 days ago)`.** A signup of the window is not counted when
  another signup or entry of the window stays; an older one when a later one stays. So several
  rows of one person can hold `people` 1 only where all are older than the window, which no
  baseline reads. A row of 0 adds nothing to the sample (`generate_series(1, 0)`) and to the sum;
  it only holds the first time.
- **The clearing.** Deletes all rows older than 180 days but the newest, 5,000 a statement, and
  goes on in the next tick; one old row is enough for the divisor to be 180. The builder's two
  cases pass. An old cursor without `signupsCleared` reads 0.
- **Grants, roles, lists.** Asked of `erp_test_platform`: `erp_admin` has select, insert, delete
  and update of `people` only; `erp_client`, `erp_dispatch` and `erp_finder_import` have nothing;
  owner `erp_migrator`. No column names a tenant, so `restore/outside.ts`, `NOT_COMPARED` and the
  leftover scan of main need no entry, and their tests pass. The Drizzle definition is held equal
  to the catalog by `deleted-signups.test.ts`.
- **What names a person:** finding 2.

## Question 2: the baseline

- The sample, the order (`at desc`), the limit of 5,000 and the cut of `afterHours` take the kept
  times as the signups were taken; `signupsPerDay` counts them to `now` and keeps the first time.
  `paid` and `signed_up` read the totals of ended tests and no signup; a case holds that.
- The reviewer's case (ten signed up, one paid 3000; staff and the automatic deletion): `n` 10,
  `mean` 300, `hitShare` 0.1, 10/121 a day, the whole answer equal afterwards. Passes.
- 200 random worlds (probe, deleted again): three to eight people with one to three companies
  each, signed up 400 to 10 days ago (so outside the window, inside it, and not yet `afterHours`
  old), three in ten companies paid, deleted in a random order with every fourth left alone. I
  left out only the named case (a deleted signup of the window while a later one of the window
  stays). All 200 answers were equal before and after, compared to 11 digits.
- Not to the last digit: in 2 of the first 40 worlds `spread` differed in its 16th digit, because
  the zeros now stand at the end of the sample and `figuresOfSample` adds in that order. `n`,
  `mean`, the caps and the shares were the same to the last digit. A note, no finding.
- A payer and a refund to 0 are remembered by their entries and not counted a second time; a
  signup outside the window changes nothing but the first time; a company deleted before
  `afterHours` has passed stays out of the sample until then, as before the deletion.
- Beyond the cases the code names I found no double and no missing count. The named ones are
  real: a person whose earlier signup of the window is deleted while a later one stays is out of
  the sample until that later one is `afterHours` old.

## Question 3: the outcome of the last reading, the clock

- The outcome is `{ complete: true }` or `{ complete: false, code, subscriptionsLeft }`. The code
  is `out_of_time`, `cut_off`, `not_asked`, or what `fleetErrorCode` gives: the `code` or `name` of
  an error when it matches `^[A-Za-z][A-Za-z0-9_.-]{0,59}$`, else `error`. No text of a message,
  no id. Read back after two real deletions: `result.revenue` and `detail.revenue` of the audit
  row both `{ complete: true }`; the certificate is as before and counts only what was deleted.
- Main's contract has `result` as an open record (`api-contract-admin/src/contract.ts:1627`), the
  audit detail is free JSON, and nothing in `apps/admin` or `blocks-staff` reads the result of a
  deletion. `api-contract-admin/test/contract` and the lifecycle tests pass.
- A cursor written before this change has no outcome: the result then has no `revenue`. A deletion
  of a tenant that is gone has none either, and a case holds that.
- The clock: `end` and `left()` use `performance.now()`, the timer of the race is Node's own, the
  slices count what they were given. The case "ahead" must be red with the old line (the reading
  ended after the first invoice); "back" was green before too.

## Question 4: K1

- The new entries catch a planted change: the six cases of "what the comparisons of this file
  see" each change one row of B and find exactly its table changed, and nothing of A; each needs
  the change to hit one row. They pass. My plant on `experiment_units` inside attack 3 was caught.
- An entry cannot be dropped silently: `fingerprint` names `platform.experiment_units` and
  `platform.experiment_totals` as entries that must be there, and `whole` throws without them
  (`whole.ts:93-95`; main's `whole.test.ts` passes against this `fingerprint`).
- `NOT_COMPARED` is main's and unchanged; no exemption was added. `platform.revenue_entries` has a
  tenant column and its entry; `platform.deleted_signups` has no column that names a tenant.
- The changed case of attack 3: finding 1.

## Question 5: tests that changed, and TAB2-F2

- `before-delete.test.ts`: two answers now also hold `code` and `subscriptionsLeft`, exactly
  (`toEqual`); they follow from `unfinished(why, open)`.
- `daily.test.ts`: `signupsCleared: 0` in an exact detail.
- `deletion.test.ts`: `toMatchObject({ done, spentMs })` became `toEqual` with `cut` and
  `outcome`; the cut-off case adds its outcome. Both stricter. The staff case was moved into
  `byStaff` with the same assertions.
- `fleet/alert-rules.test.ts`: `units` 7 became 8 and two rules changed places. `FLEET_RULES` has
  eight rules, and main's `fleet/ads-rules.test.ts:68` wants `ads_wrong_account` last. The 7 was a
  leftover of merge 80eb8adda. `lifecycle/alert-rules.test.ts` 12 became 13 (314955bcb): those
  eight and five of T11F.
- `experiment-figures.test.ts`: finding 1; nothing else changed there.
- Nothing loosened.

**`lifecycle/stack.slow.test.ts` (TAB2-F2): confirmed, not this branch's.**

- Run at 23:55 UTC on 24 December: 12 passed, 2 failed, both the case "drops the old month with
  finishArchiveRuns once C is gone". The only difference is one more answer:
  `{ part: 'tenant_time.audit_log_v2_y2025m11', outcome: 'refused', code: 'too_recent' }`. The
  deletion of C, its certificate and the scan for leftovers pass in both modes.
- The cause in numbers: C is closed 23 days before the start, so its deletion is due 7 days after
  it, and the test moves the ticks to an hour past that (`stack.slow.test.ts:269`, `:422-424`,
  `:455`). `archiveDue` (`lifecycle/archive.ts:134-139`) takes a month 13 months after its end:
  November 2025 from 1 January 2027, 00:00. A start before 22:00 on 24 December stays in December,
  one after 23:00 does not. The first review's run at 22:30 was green; 23:33 and 23:55 are red.
  The drop goes by the database's time and refuses that month. So it is red in the last seven days
  of a month.
- Not this branch: `git diff --quiet b069e2035 HEAD` is empty (exit 0) for the test file,
  `lifecycle/archive.ts`, `parts-tick.ts`, `tick.ts`, `retained.ts` and
  `packages/db/src/dated-parts.ts`. In `src/lifecycle` this branch differs from main in
  `delete.ts` alone, which has no part in the archive runs.

## The merges and the two small commits

- 80eb8adda (main 72a6fb265): conflicts in `fleet/alert-rules.ts`, `fleet/locales/en.json` and
  three tests, each joined as the lists of both sides. The order of the two rules and the count
  were set right in f16dd8a2f, see above.
- 21e054ca4 (main b069e2035): no conflict and no line of its own under `packages`. In
  `autobuild/FINDINGS.md` and `docs/DECISIONS.md` both sides' lines stand; no line of main is
  missing and no marker is left.
- 3ac63eb89: the third connection of `tools/kpi/experiments.mjs` takes `JSON_TYPES`, which main's
  check `json-types` asks of every connection beyond the two it allows in that file. It sends ids
  and counts. `node tools/verify.mjs --only check` passes.

## The builder's report (read afterwards)

It agrees with the code on the table, the rule, the lock, the two choices that keep a first time,
the outcome, the clock and the K1 entries, and it names the inexact cases as the code does. It says
of itself that the time is "not anonymous in the strict sense"; the documents do not (finding 2).
It does not name findings 1 and 3. Its account of the red slow test is right, and is now traced.

## Commands (from the repository root; `pg_ctlcluster 16 main start` first, one run at a time)

| Command | Exit |
| --- | --- |
| `pnpm vitest run packages/server-admin/test/revenue packages/db/test/deleted-signups.test.ts` (5 files, 62 tests) | 0 |
| `pnpm vitest run packages/server-admin/test/experiments` with `fleet/{alert-rules,text,ads-rules}` and `lifecycle/alert-rules` (25 files, 533 tests) | 0 |
| `pnpm vitest run packages/server/test/isolation/{experiment-figures,whole}.test.ts` (44 tests) | 0 |
| `pnpm vitest run` of `db/test/{tenant-tables,revenue-entries,experiment-totals}`, `db/test/registry/grants`, `db/test/platform/finder-import-role`, `server-admin/test/{lifecycle,export-delete}`, `restore/outside`, `tenant-access/logged`, `server/test/isolation/client-functions`, `api-contract-admin/test/contract` (25 files, 424 tests) | 0 |
| `ERP_SLOW_TESTS=1 pnpm vitest run packages/server-admin/test/lifecycle/stack.slow.test.ts` (12 passed, 2 failed: the date) | 1 |
| probe `test/experiments/zz-review-probe.test.ts`: 40 worlds compared to the last digit (2 differ in `spread` alone), eight at once | 1 |
| the same with 200 worlds, compared to 11 digits, and eight at once | 0 |
| probe `test/revenue/zz-review-probe.test.ts`: what a kept time joins to; result, audit row and cursor read back | 0 |
| the same file: four `deleteTenant` at once, times of 1992 (the probe's fault, finding 3), then times within the real 180 days, eight rounds | 0, 0 |
| probe `test/isolation/zz-review-probe.test.ts`, attack 3 with a plant on `experiment_totals` of another test | 0 (finding 1) |
| the same with a plant on `experiment_units` | 1 (caught) |
| `pnpm vitest run` of `revenue/daily`, `experiments/baseline`, `revenue/deletion` alone (15 s, 19 s, 30 s: far under the 120 s their lock waits) | 0 each |
| `node tools/verify.mjs --only check` (41 checks and their selftest) | 0 |
| `node tools/verify.mjs --only typecheck` (0.5 s: from the cache), `--only lint` | 0, 0 |
| `node tools/checks/frozen.mjs --reviewed` | 0 |
| `psql` as `postgres`: the rights of every role on `platform.deleted_signups`, the isolation level | 0 |
| `git diff --quiet b069e2035 HEAD --` the six files of the archive | 0 |

The probe files are deleted; the working tree holds this report only.

## Not looked at

- The full `pnpm verify`, `pnpm test`, `pnpm test:split`, `pnpm test:e2e`, `pnpm kpi:k1` and the
  other KPIs, `delete-all.slow.test.ts` and the other slow tests, the real Stripe, a hosted
  database, `rehearse:restore` and `rehearse:upgrade`.
- What the first review covered and the repairs did not touch: the reading before a deletion beyond
  its outcome and its clock, `revenue_put`, the arithmetic of M1 to M13, staff access.
- What main b069e2035 brought, beyond where it meets this branch's lists and tests.
- `tools/kpi/experiments.mjs` beyond the one changed call; it was not run.
- The join by nearness to `platform.trial_uses` and `auth."user"`: read from the migration, not
  run, because the test companies are not made by the product's signup.
- How long an `xmin` stays readable on the hosted database (when its rows are frozen).
- Documents beyond the passages named.
