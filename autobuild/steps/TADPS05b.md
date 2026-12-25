# TADPS05b · [after TADS] The pace meets the rows: full budget, what runs, recorded sums [REVIEW ON FABLE, see PLAN_NOTES]
Mark: after TADS. It needs `largestMovableDaily` and `AdsPlatform` of `@erp/ads` with the server's line for that package, and of
TADS `changes/record.ts` and `sync/structure.ts` (one call each), the mirror and the journal's rows.

**For the reviewer: look first at Q41.1304 and Q41.1306.** The pace of 20 % in 48 hours holds for each campaign and for the sum of
the daily budgets of the account. The last corrections of the spec there (end days that are past; an account held still by a start
that can never fit) were checked by its writer only.

Requirements: Q41.1302, Q41.1303, Q41.1306. Print them: `node autobuild/steps/tadp-checks.mjs req Q41.1302 Q41.1303 Q41.1306`

## Outcome

`pace.ts` is complete, word for word the file TADP and TADA share. Each account knows when a campaign of ours first ran and what
its running daily budgets added up to over time, and one function builds the input of the pace from the rows of a transaction.

## Read

- autobuild/reports/TADPS05a.review.md, "For later steps", and the TADPS05a lines of docs/DECISIONS.md
- autobuild/steps/TADP-contract.md, all of it (gate, free and waiting steps, rules of the track)
- autobuild/SPEC.md, with `req`: Q41.1302 to Q41.1306; decision 13
- autobuild/steps/TADP-types.md section 2
- the declaration and the tests of `largestMovableDaily` in packages/ads
- packages/server/src/advertising/pace.ts, packages/server/test/advertising/pace.test.ts,
  packages/server/src/advertising/policies/{pace-state,pace-sums}.ts
- packages/server/src/advertising/changes/{record,journal}.ts, packages/server/src/advertising/sync/structure.ts,
  packages/server/src/advertising/core/clock.ts, packages/server/src/advertising/accounts/rows.ts
- the tables ads_accounts, ads_objects, ads_changes, ads_plans; docs/DECISIONS.md "TADP: names that differ from the spec"

## Owns

- packages/server/src/advertising/pace.ts, packages/server/test/advertising/pace.test.ts: `fullDaily` and its import only
- packages/server/src/advertising/policies/pace-rows.ts, packages/server/src/advertising/policies/parts.ts,
  packages/server/test/advertising/policies/pace-rows.test.ts, packages/server/test/advertising/policies/parts.test.ts
- packages/server/src/advertising/changes/record.ts, packages/server/src/advertising/sync/structure.ts: one call of `noteSum` each
  (and `first_active_at` only if TADS does not set it)
- docs/DECISIONS.md: lines at the end (contract section 4)

## Do not change

- packages/server/src/advertising/policies/{pace-state,pace-sums,pace-verdict}.ts; more than the one call in each file of TADS
- packages/server/test/advertising/policies/cases/** — the specification
- What contract section 3 lists; files of another track; autobuild/ but for your report and FINDINGS.md.

## Interfaces and what is settled

- `paceState` answers `known: false` also when something is in flight for a campaign that is not listed. Its answer type is not
  exported: `ReturnType<typeof paceState>` (TADPS13a.md, "Plan changes needed").
- `pace.ts`: the import (`@erp/ads` only) and `fullDaily` exactly as in the block of Q41.1302: the smallest of
  `largestMovableDaily({ platform, limitMinor, spentThisMonthMinor: 0, startDay, moveBy: 3 })` for the 1st of each of the 12
  months after the month of `today`. The comparison with the block in `pace.test.ts` now has no exception. If TADA's `pace.ts` is
  in `main`, delete ours and run our test against it.
- `pace-rows.ts` is a thin reader: `loadPace(tx, { accountId, now, platform }): Promise<PaceRows>` is the **only** function that
  reads; `paceOf` (rows, then `paceState`) and `noteSum(tx, accountId, at)` both use it, inside the caller's transaction, which
  already holds the lock on `ads_settings`. At most four statements, each by tenant and account. What counts, and which sum, is
  `paceState`'s word and is written nowhere a second time.
- An account connected anew: `loadPace` finds `first_active_at` null and a closed row of this tenant with the same `external_id`:
  it stores that row's two values first, before anything else reads or writes them. Never from another tenant.
- A raise is one above the mirror's budget when it was claimed; by `sent_at` (Q41.1305). An undo is a raise too and sets
  `lastRaiseAt`.
- `noteSum` writes `runningMinor` with `withSum`, only when it changed or no entry exists, and nothing when `known` is false: in
  the record of a confirmed change (a start or raise at its `sent_at`, a lowering at its confirmation), and where the structure
  read accepts somebody else's change or sees an end day pass.
- `parts.ts`: the pure functions the pipeline calls (`paceState`, `withSum`, `judgePace`, `judgeLaunch`; TADPS10a adds
  `decideDay`), read through `policyParts()`; `setPolicyPartsForTests(parts | null)` throws unless `APP_ENV=test`, as
  `setAdsClockForTests` of TADS does. Only so can the measures plant a fault in the real claim. It is not exported from
  `advertising/index.ts`.

## Done when

- the instant of a noted sum: a confirmed start, raise or end day is noted at the latest `sent_at` of all applied changes of that
  campaign, and no earlier than somebody else's change the mirror took after our start was sent; a test for each (else room opens
  too early)
- every case of `pace.json` passes: 60,000 at Google gives 1,714. For limits of 0, 1, 1,000, 60,000 and 500,000 and each of the 12
  months: at Google a campaign running with `fullDaily` since the 1st may have its end day moved on the 3rd, and with one unit
  more the guard refuses that move in at least one month; at the other platforms a start on the 1st passes, and with one unit more
  it is refused in at least one month
- through the real record on the simulated platform: start, raise, cut, pause, end; the entries and their instants equal the list
  worked out in the test
- start A of 200 confirmed while start B of 800 is unknown, then B fails: no entry above 200 ever, and 48 hours later at most 240
  may run
- a safety pause and the return leave no entry and are no raise; an end day that passes does leave one; an account without an
  entry gets one from the next structure read
- connect again, structure read, claim, in this and the other order: the old values are there before the first new entry; an equal
  `external_id` of another tenant gives nothing
- `node autobuild/steps/tadp-checks.mjs tests packages/server/test/advertising/pace.test.ts
  packages/server/test/advertising/policies/pace-rows.test.ts packages/server/test/advertising/policies/parts.test.ts
  packages/server/test/advertising/changes packages/server/test/advertising/sync` passes
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` and `node autobuild/steps/tadp-checks.mjs scope`, `needs
  files`, `frozen`, `attacks --step TADPS05b` exit 0; the report has the lines `Rule 14:`, `Provides:`
- last, **builder only**: `node autobuild/steps/tadp-checks.mjs save TADPS05b` (a full `pnpm verify` to its end; contract section
  1) prints `Verify: exit 0 in <s> s`, and the report has that line

## Out of scope

- Judging (TADPS05c). The launch (TADPS05d).

## Review

Review on Fable at high effort, by an agent that did not see the work: independent, required because this code limits money. Look
at: `fullDaily`, on which every half and every total stands; Q41.1306: which rows count as running, and where the sum is written.
Both report files and the line `Reviewed on:`: contract section 2. A reviewer does not run the full `pnpm verify` (contract
section 1).
