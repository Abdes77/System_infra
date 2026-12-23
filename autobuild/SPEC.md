# Spec of track T18R: financial reports

## For the orchestrator

Read this at the start and at every check-in. T18R started before its need T18L exists. T18RS01, T18RS01a and T18RS01b need
nothing; T18RS01c and everything after it need T18L merged. Steps run one after another, in plan order.

**1. Pause in time.** When the review agent of **T18RS01b** has finished, and **before** you run its gate:
`node autobuild/ab.mjs pause "waits for T18L"`. Then run the gate. It judges as usual, commits the paused state, and `next`
answers `paused`. (A gate that passes issues the next step at once: without the pause that would be T18RS01c on a tree
without T18L, and the merge would then count as its agent's change of protected files.) If that gate asks for another
review, `resume`, let it run, and pause again before the next gate.

**2. The wait ends** when T18L is finished. At each check-in `git fetch origin main claude/final-build-t18l`, then for
`origin/main` first and `origin/claude/final-build-t18l` second:
`git show <head>:autobuild/archive/T18L/state.json | grep -q '"status": "finished"'`. The first head that passes is the one to
merge. Neither: stay paused and end the check-in. A T18L branch that is not archived yet is never merged: its own
`plan.json`, `state.json` and `SPEC.md` would meet this run's.

**3. Merge, still paused, with no step issued** (`current` in `autobuild/state.json` is `null`):
- merge that head, and `origin/main` if it is another one; keep both sides' lines of `docs/DECISIONS.md`; keep this track's
  `autobuild/plan.json`, `state.json`, `steps`, `SPEC.md`;
- `pnpm install`, `pg_ctlcluster 16 main start`, `pnpm db:setup`, `pnpm db:migrate`; then "After merging main" in
  `docs/HOWTO.md`, all six points (and `main`'s readings in `autobuild/kpi.json`);
- run the full `pnpm verify`. **Get it green before `resume`**: a repair agent on `opus` repairs what the merge broke
  (`autobuild/CHAIN.md`, step 6c), and a failure that is not this track's goes to `autobuild/FINDINGS.md` and to its owner; the
  full run is repeated until it exits 0. Commit and push.

**4. `node autobuild/ab.mjs resume`, then `next`:** T18RS01c is issued on the merged tree.

**5. After T18RS01c's gate** nothing is issued. Put every line of `Plan changes needed:` into the briefs (and into
`plan.json` where a file name changes), raise `MIN_PASSED` in `autobuild/steps/t18r-checks.mjs` to the count of its point
12, send its `For the keeper:` lines on, run `node autobuild/ab.mjs replan`, then `next`.

At the same time put this review note of T18RS01b into the brief of T18RS02: `fiscalYearsBetween` sets no limit on the length
of a range, so `ledger.reports.periods` must bound it itself (an entry with a very old day must not give hundreds of years).

**If T18RS01c was issued too early** (its state is "already issued" before the merge): start no agent for it, or let a
running one end. `pause`, merge as in 3, then `node autobuild/ab.mjs takeover`: it un-issues the step (the plain
`replan` refuses). Record the check-in again with `node autobuild/ab.mjs watchdog <id>`, then `resume` and `next`.

**KR1** (`T18R-KR1`): a miss is recorded as not met with a finding; it stops nothing and is never measured again for luck.

Part 18 of `docs/plan/BUILD_ORDER.md`, work group M5 of `docs/plan/ROADMAP.md`: the trial balance,
balance sheet, income statement, account statement and journal of a legal entity, as procedures,
blocks and template pages. The design is `docs/design/part-18.md` (D8 to D10, sections 4.4, 5, 9);
it holds the exact names and this spec points at them. Step ids are `T18RS01` to `T18RS11`. No
migration, no online step. Branch `claude/final-build-t18r`. Needs: T18L (the ledger core, which brings T14K).

Re-cut of 9 December 2026 (country packs; `docs/design/part-18.md` section "Country packs re-cut (9
December 2026)", L2): statements read the entity's pack for the labels of report lines
(`chart.reportLabels`, falling back to the labels of `REPORT_LINES`) and the layout of the income
statement (`statementLayout`: `by_nature` as before; `by_function`, the US, also shows `gross_profit`);
reports cover only accounts of the entity's pack (T18L Q18.36); an entity without a pack is refused
`no_country_pack`. A fiscal year may start in any month (T14P `fiscalYearOf`, the entity's
`fiscal_year_start_month`).

Words: the *balances engine* sums monthly balances and serves full ledger readers only; the *records
engine* sums lines through the person's own store (design D9, D10). A *fiscal year* runs twelve months
from the entity's start month.

## Where the track starts

- From T18L: `ledgerSums`, `fullLedgerReader`, `ledgerTypes`, the line copy columns (`legal_entity`,
  `entry_date`, `posted`, `balance`), the `ledger` contract file composed per track, the hook member
  `ledger`, `ledger_pages.json` and the "Accounting" section, the K1 and K2 files of part 18.
- From T18P: `trialBalance`, `balanceSheet`, `incomeStatement`, `runningBalance`, `splitRange`,
  `REPORT_LINES`.
- From part 14: `fiscalYearOf`, `getEntity`. From T15D: `tenant.period_locks` (locked months shown).
- K3's database `erp_perf` and `tools/perf/` (seed pattern, marker rows).
- The planner compares every name above with the merged code; where one differs, the merged name is
  used and the behaviour of the design stays.

## Requirements

- **Q18.60 Feature key and contract.** `ledger.reports` in `packages/config/src/features.ts`, in no
  plan; `packages/api-contract/src/contract/ledger-reports.ts` with the six procedures of design 4.4,
  joined to the `ledger` group.
- **Q18.61 Trial balance and periods.** `reports/trial-balance.ts`; `ledger.reports.periods` and
  `.trialBalance` (opening, debit, credit, closing per account; totals; `includeZero`; `engine`;
  `range_too_long`, `invalid_range`).
- **Q18.62 Statements.** `reports/statements.ts`; `ledger.reports.balanceSheet` (the two computed result
  lines of design D8, the difference, a comparison date) and `.incomeStatement` (sections, the four
  subtotals, a comparison range, cost centre and project filters that force the records engine).
- **Q18.63 Account statement and journal.** `reports/account-statement.ts`, `reports/journal.ts`;
  `.accountStatement` (opening, lines through the caller's store, running balance, cursor, closing) and
  `.journal` (entries with lines through the caller's store).
- **Q18.64 Rights.** Every report needs read of the account type with `number`, `name`, `kind` visible
  (`FORBIDDEN` `ledger_fields_hidden`); the engine follows `fullLedgerReader`.
- **Q18.65 Engines agree.** `engines.test.ts`: on 100 generated ledgers, a full reader's trial balance,
  balance sheet and income statement are equal through both engines (KR2).
- **Q18.66 Speed.** `tools/perf/ledger.ts` and the script `perf:ledger` (design 4.4): seed 2,000,000
  posted lines in one entity, time trial balance and balance sheet of a fiscal year, 50 runs each,
  p95 at most 300 ms (KR1); `--gate` exits 1 on a miss; the reading written to `autobuild/kpi.json`
  and `docs/KPI_LOG.md` the way `tools/kpi/k3.mjs` does.
- **Q18.67 Blocks.** Hook functions under `ledger` (`periods`, `trialBalance`, `balanceSheet`,
  `incomeStatement`, `accountStatement`, `journal`); feature `ledger.reports`. The blocks
  `ledger.trialBalance`, `ledger.balanceSheet`, `ledger.incomeStatement`,
  `ledger.accountStatement` (settings of design 4.4, entity and period bar, lazy, accessible
  tables, amounts aligned to the end, `docs/BLOCKS.md`) are deferred to UI_DEFERRED.md (owner, 9
  December 2026).
- **Q18.68 Template pages.** Deferred to UI_DEFERRED.md (owner, 9 December 2026); kept for the
  screens built later: Pages "Trial balance", "Balance sheet", "Income statement", "Journal
  report" in "Accounting"; `ledger.accountStatement` on the "Account" page; feature
  `ledger.reports`.
- **Q18.71 Pack labels and layout.** `reports/statements.ts` takes labels and the layout from the
  entity's pack; `ledger.reports.incomeStatement` answers `layout` and, for `by_function`, the
  `gross_profit` subtotal; tests with the fixture packs `xa` (by nature) and `xu` (by function) and a
  fiscal year from July.
- **Q18.69 Isolation and permissions.** K1 case 9 and K2 case 6 of design section 5.
- **Q18.70 Documents.** `docs/ARCHITECTURE.md` (ledger reports and the two engines), `docs/BLOCKS.md`,
  `docs/RUNBOOK.md` (`pnpm perf:ledger`), `docs/BUILD_REPORT.md`.

## KPIs of this track

| KPI | Target | How it is measured |
| --- | --- | --- |
| KR1 report speed | trial balance and balance sheet of a fiscal year at 2,000,000 lines, p95 at most 300 ms over 50 runs | `pnpm perf:ledger --gate` |
| KR2 engines agree | 100 generated ledgers, equal figures | `pnpm test packages/server/test/ledger/reports/engines.test.ts` |
| K1 isolation leaks | 0; every `ledger.reports.*` procedure covered | `pnpm kpi:k1 --gate` |
| K2 permission matrix | 100 % | `pnpm kpi:k2 --gate` |
| K6 bundle | not worse than at the start | `pnpm kpi:k6 --gate` |
| KA browser suite | 100 % pass (existing files; no new screen, owner 9 December 2026) | `pnpm test:e2e` |

## What changes for people using the app

With `ledger.reports` on and the upgrade applied: pages Trial balance, Balance sheet, Income statement
and Journal report under Accounting, each with a period choice and a comparison; an account's page
shows its statement with a running balance. A person whose role reads only some lines sees figures of
those lines only.

## Frozen clauses changed

None.

## Out of scope

- PDF and spreadsheet export (T18X). Budgets, consolidation, cash-flow statement.

## Decisions taken by default

- Report figures from `ledgerSums` only; the engine is chosen by the reader's rights (design D10).
- Result lines computed, no closing entries (design D8).
- Ranges up to ten years.

## Screens for later

Owner rule of 9 December 2026 (`docs/DECISIONS.md`, builder rule 16 of `autobuild/RULES.md`): no new UI
until the owner sends the mockups. The screens below were taken out of this track and are listed in
`autobuild/UI_DEFERRED.md`; the data, logic, procedures and jobs they call stay in the steps above.
Existing screens keep working and their tests stay as they are.

| Old step | What the screen must do | API procedures |
| --- | --- | --- |
| old T18RS08 (part), T18RS09, T18RS10 | Blocks `ledger.trialBalance` (with its period bar), `ledger.balanceSheet`, `ledger.incomeStatement`, `ledger.accountStatement`: settings of design 4.4, entity and period bar, accessible tables, `docs/BLOCKS.md` | the `ledger` hook → `ledger.reports.periods`, `ledger.trialBalance`, `ledger.reports.balanceSheet`, `ledger.incomeStatement`, `ledger.accountStatement`, journal |
| old T18RS11, T18RS12 | Template pages "Trial balance", "Balance sheet", "Income statement", "Journal report" in "Accounting", `ledger.accountStatement` on the "Account" page; `e2e/ledger-reports.spec.ts` (each page, a period change, a comparison, an account statement); accessibility scans | as above |

Step ids were renumbered when the screens were taken out (the design may still name the old ones): T18RS13 → T18RS09, T18RS14 → T18RS10, T18RS15 → T18RS11; removed: T18RS09, T18RS10, T18RS11, T18RS12.

## Step outline

Tier and effort are suggestions. No step changes isolation, sign-in or permissions (the engine rule is
T18L's); T18RS07 is reviewed at `opus` `high` because it proves restricted readers. Each step leaves
`pnpm verify` green.

| Step | Title | Kind | Produces | Build | Review | Covers |
| --- | --- | --- | --- | --- | --- | --- |
| T18RS01 | Key and contract | build | `ledger.reports`; `ledger-reports.ts`, schemas, the member. Proven by `pnpm verify` | sonnet, high | opus, medium | Q18.60 |
| T18RS02 | Trial balance | build | `trial-balance.ts`, `periods`, `trialBalance`, tests. Proven by `pnpm test packages/server/test/ledger/reports/trial-balance.test.ts` | opus, high | opus, high | Q18.61, Q18.64 |
| T18RS03 | Statements | build | `statements.ts`, `balanceSheet`, `incomeStatement` with the pack's labels and layout (Q18.71), tests. Proven by `pnpm test packages/server/test/ledger/reports/statements.test.ts` | opus, high | opus, high | Q18.62, Q18.64, Q18.71 |
| T18RS04 | Account statement and journal | build | The two files and procedures, cursor tests. Proven by `pnpm test packages/server/test/ledger/reports/account-statement.test.ts` | opus, high | opus, medium | Q18.63 |
| T18RS05 | Engines agree | test | `engines.test.ts` (KR2). Proven by the test | opus, high | opus, high | Q18.65 |
| T18RS06 | Speed | build | `tools/perf/ledger.ts`, `perf:ledger`, the reading (KR1). Proven by `pnpm perf:ledger --gate` | opus, high | opus, medium | Q18.66 |
| T18RS07 | Isolation and matrix | test | K1 case 9, K2 case 6. Proven by `pnpm kpi:k1 --gate`, `pnpm kpi:k2 --gate` | opus, high | opus, high | Q18.69 |
| T18RS08 | Hook functions | build | The hook functions, tests. Proven by `pnpm test packages/blocks/test/ledger` | opus, high | opus, medium | Q18.67 |
| T18RS09 | Integration and harden | integrate | Reports on the seed's ledger and on generated ones; repairs. Proven by `pnpm verify`, `pnpm kpi:k1 --gate`, `pnpm kpi:k2 --gate` | opus, high | opus, high | all |
| T18RS10 | Acceptance | accept | `pnpm accept:run --only verify,test:e2e,test:a11y,check:selftest,frozen:reviewed,e2e-gate:reviewed,kpi:k1,kpi:k2,kpi:k6 --strict`; KR1, KR2 in the report; `node tools/accept/run.mjs --floor` | sonnet, medium | none | all |
| T18RS11 | Documents | docs | The lines of Q18.70. Proven by `pnpm verify` | sonnet, medium | sonnet, medium | Q18.70 |

Order: T18RS01 first; T18RS02 after it; T18RS03 and T18RS04 after T18RS02; T18RS05 after T18RS03;
T18RS06 after T18RS03; T18RS07 after T18RS04; T18RS08 after T18RS03 and T18RS04; then T18RS09 to T18RS11 in order.
