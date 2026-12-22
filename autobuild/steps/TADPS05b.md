# TADPS05b · [after TADS] What runs, and what ran: the recorded sums
Mark: after TADS. It needs of TADS `changes/record.ts` and `sync/structure.ts` (one call each), the mirror and the journal's rows,
from which the pace's items are read.

**For the reviewer: look first at Q41.1304 and Q41.1306.** The pace of 20 % in 48 hours holds for each campaign and for the sum of
the daily budgets of the account. The last corrections of the spec there (end days that are past; an account held still by a start
that can never fit) were checked by its writer only.

Requirements: Q41.1306. Print them: `node autobuild/steps/tadp-checks.mjs req Q41.1306`

## Outcome

Each account knows when a campaign of ours first ran and what the daily budgets of its running campaigns added up to over time.
One function builds the input of the pace from the rows of a transaction.

## Read

- autobuild/steps/TADP-contract.md, all of it (gate, free and waiting steps, rules of the track)
- autobuild/SPEC.md, with `req`: Q41.1304 to Q41.1306; decision 13
- autobuild/steps/TADP-types.md section 2
- packages/server/src/advertising/pace.ts, packages/server/src/advertising/policies/pace-sums.ts
- packages/server/src/advertising/changes/{record,journal}.ts, packages/server/src/advertising/sync/structure.ts,
  packages/server/src/advertising/core/clock.ts, packages/server/src/advertising/accounts/rows.ts
- the tables ads_accounts, ads_objects, ads_changes, ads_plans; docs/DECISIONS.md "TADP: names that differ from the spec"

## Owns

- packages/server/src/advertising/policies/pace-rows.ts, packages/server/test/advertising/policies/pace-rows.test.ts
- packages/server/src/advertising/changes/record.ts, packages/server/src/advertising/sync/structure.ts: one call of `noteSum` each
  (and `first_active_at` only if TADS does not set it)
- docs/DECISIONS.md: lines at the end (contract section 4)

## Do not change

- packages/server/src/advertising/pace.ts, packages/server/src/advertising/policies/pace-sums.ts,
  packages/server/src/advertising/policies/pace-verdict.ts; more than the one call in each file of TADS
- What contract section 3 lists; files of another track; autobuild/ but for your report and FINDINGS.md.

## Interfaces and what is settled

- `paceOf(tx, { accountId, now, platform }): Promise<{ pace: PaceInput; settled: PaceItem[]; sums: SumEntry[] }>` and `noteSum(tx,
  accountId, at)`, both inside the caller's transaction, which already holds the lock on `ads_settings`. At most four statements,
  each by tenant and account.
- What counts as running is the paragraph of Q41.1306, word for word: ours, and active, or a start or a pause in flight, or paused
  by `safety` and named by the plan version that runs; and its end day is not past in the account's zone.
- `lastRaiseAt`: raises in `sending`, `unknown` and `applied`, by `sent_at` (Q41.1305). A raise is one above the mirror's budget
  when it was claimed.
- `noteSum` writes with `withSum`, only when the sum changed or no entry exists: in the record of a confirmed change (a start or
  raise at its `sent_at`, a lowering at its confirmation), and where the structure read accepts somebody else's change or sees an
  end day pass.
- An account connected anew takes `first_active_at` and `pace_sums` from the last closed row with the same `external_id` of this
  tenant, never of another.

## Done when

- through the real record on the simulated platform: start, raise, cut, pause, end; the entries and their instants equal the list
  worked out in the test
- a change that fails or stays unknown writes no entry; its later confirmation does, at the right instant and never before the
  last entry
- a safety pause and the return leave no entry and are no raise; an end day that passes does leave one
- a reconnected account goes on with the old values; one of another tenant with the same `external_id` does not
- an account without an entry gets one from the next structure read
- `node autobuild/steps/tadp-checks.mjs tests packages/server/test/advertising/policies/pace-rows.test.ts
  packages/server/test/advertising/changes packages/server/test/advertising/sync` passes, and so do `pnpm kpi:k1 --gate`
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` and `node autobuild/steps/tadp-checks.mjs scope`,
  `needs`, `attacks --step TADPS05b` exit 0; the report has the lines `Rule 14:`, `Provides:`
- last, **builder only**: `node autobuild/steps/tadp-checks.mjs save TADPS05b` (a full `pnpm verify` to its end; contract section
  1) prints `Verify: exit 0 in <s> s`, and the report has that line

## Out of scope

- Judging (TADPS05c). The launch (TADPS05d).

## Review

Review on Fable at high effort, by an agent that did not see the work: independent, required because this code limits money. Look
at: Q41.1306: what counts as running, and where the sum is written. The review report has the line `Reviewed on:` (contract
section 2). A reviewer does not run the full `pnpm verify` (contract section 1).
