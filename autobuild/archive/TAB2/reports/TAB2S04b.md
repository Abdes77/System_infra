STATUS: DONE

# TAB2S04b: Totals handed in

New: `packages/server/src/experiments/totals.ts` (`checkTotals`, `storedTotals`, `putTenantTotals`), `packages/server-admin/src/experiments/totals.ts` (`putPlatformTotals`), `packages/server-admin/test/experiments/totals.test.ts`, `packages/server/test/experiments/tenant-totals.test.ts`, and `packages/server/test/experiments/handed-totals.ts` (the good rows and the list of refusals both test files use). No migration. Tree check before the work: `node autobuild/steps/tab2-checks.mjs tree TAB1S07 TAB7` printed `TAB1S07, TAB7 in the tree`.

## Done when

1. `node autobuild/steps/tab2-checks.mjs named 'platform FS08..10: |tenant FS08..10: ' packages/server-admin/test/experiments/platform-figures.test.ts packages/server-admin/test/experiments/tenant-figures.test.ts`
   printed `tab2-checks: 20 tests passed, every asked name among them`.
2. The two test files, 48 cases on the platform and 49 in a tenant:
   - each refusal alone behind three good rows, in both homes, with the exact issue it must name; the stored rows stay, and the refused `seq` is not kept. `not_found` and `wrong_state` (ended, draft) as well.
   - ten calls at once with mixed `seq`, 5 rounds in each home: the rows of the highest are left, all of one call
   - an equal `seq`: the same message twice, then corrected figures with a row of a second stage
   - B's test through A's `TenantDb`: `not_found`, nothing written, for a tenant in the same database and one in the furthest; also both tenants with the same test id
   - one audit row and one outbox entry per change, without a figure; none for a lower `seq`
   - `pnpm test:split packages/server/test/experiments`: `Test Files 13 passed (13)`, `Tests 288 passed (288)`
   Ten faults were planted one at a time, and each made at least one case fail: no lock on the source (both homes), an equal `seq` ignored (both homes), a lower `seq` written, a large figure written with lost digits, no row kept for an empty call, no lock on the test's row (platform), all sources deleted (platform), a figure in the audit row.
3. `pnpm test packages/server-admin/test/experiments packages/server/test/experiments`: `Test Files 24 passed (24)`, `Tests 586 passed (586)`.
4. `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: each exit 0.

Verify: exit 0 in 1288 s

Rule 14: nothing generic, nothing searched outside. Reused: `badGoalKeys`, `uncutKey`, `OWN_SOURCE` (reading.ts), `isOpen` (row.ts), the test reads of both stores, `mustBeAllowed`, and the advisory lock pattern of migration 0645.

## For the reviewer: where a wrong figure could be taken without a word

- The same day twice and a day corrected with the same `seq` are safe. Two different messages with the same `seq` at the same moment: the one that gets the lock last stays, whole. The engine cannot know which was meant.
- A new stage in the middle: a call that sends only the new stage deletes the rows of the stages before. That is "set, not added", and the comment on `PutTotals` says so.
- Not refused, because the brief does not list it: an `:uncut` sum below the sum of its amount (two rows swapped), a `share` whose `sum` differs from `hits`, `squares` too small for `n` and `sum`, a version that had no share in that stage. For the third, `@erp/experiment-rules` has a check of its own that throws a `TypeError` when the figures are judged; I read that check and did not run it with handed-in rows.

Deviations:
- `checkTotals` also throws `wrong_state` for a test that is not open; the interface comment names only `invalid`. So both homes ask one function.
- Outside "Owns": `find` in both stores is now `findPlatformTest` and `findTenantTest`, exported from their files and not from the index, as is `uncutKey` (reading.ts). The list of public names in `kinds.test.ts` got the three new ones. `traces` and `NO_TRACE` moved from `tenant-measure.test.ts` to `planted-tests.ts`, because two files need them now.
- `packages/server-admin/test/experiments/measure.test.ts` (TAB2S03a), one assertion: "a connection cut between the totals and the units leaves neither" failed in 2 of my first 6 runs of the two folders. The slice sometimes hears that its connection was cut before the call that cut it has its answer, and the counter was still 0. A run that logged both moments showed this. The case now waits for the counter with `expect.poll`; what it asserts is the same. Recorded in `docs/DECISIONS.md`.

Skipped: none.

Settled details:
- An `:uncut` row without its amount is refused too: both totals always hold the same units (F7).
- `n`, `hits` and `seq` must be safe integers; a source of blanks counts as empty; the 60 characters are counted as PostgreSQL counts them.
- Above 500 rows only that is reported, not the faults of the rows. Otherwise every issue is named, as `rows[<i>].<field>` with a code: `unknown`, `number`, `range`, `whole`, `above_n`, `max`, `uncut`, `duplicate`, `count`, `length`, `reserved`, `format`.
- The figures are checked before `seq` is compared: a late message with a wrong row is refused.
- The test's row is held `for share`, as a slice does, so no test ends and no stage begins between the check and the commit.
- The outbox entry is `experiments.totals` with `{ testId, source, seq }`.

For later steps:
- An empty call leaves one row with `n` 0 (first goal, stage 1, version `a`), for an `amount` without its `:uncut` row. A reading adds nothing for it.
- `putTenantTotals` calls `commitChange` itself, as its signature in the brief has no `commit`. Inside a job it is therefore a change beside `ctx.commit`.
- `putPlatformTotals` writes no audit row: the caller owns the transaction. A caller that hands in several sources in one transaction does so in a fixed order, or two such callers can wait for each other. For the same reason do not hand in totals and then end the same test in one transaction when another caller may do that too: both hold the test's row shared.
- TAB2S09: the statements of `putTenantTotals` are five (test, lock, look at `seq`, delete, insert), each with `db.tenantId` as `$1`; a test records them.
- `tab2-types.json` does not list the new test files; their types held in a run of `tsc` by hand.
