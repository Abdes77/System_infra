# TADSS00 · The free half together

- Mark: free. It touches nothing of TADK (`@erp/ads`) or TADH (`advertising/transport/`, feature keys `advertising.*`, migrations
  4100 and 4101), copies and guesses nothing of them, and leaves `main` of 22 December 2026 green on its own.
- Requirements: Q41.1111, Q41.1117. Print them in full: `node autobuild/steps/tads-checks.mjs req Q41.1111 Q41.1117`

## Outcome

Everything that could be built without TADK and TADH works together, is proven by the isolation and permission suites, and is
written down, so that the run can pause and a new session can go on from the documents alone.

## Read

- autobuild/steps/TADS-contract.md (gate, database, rules of the track: all of it)
- the reports by one command: `grep -nE -A6 "^[-*` ]*(STATUS|Provides|Deviations|Open points|Left out):"
  autobuild/reports/TADSS*.md`
- `ls` and the head comments of packages/server/src/advertising/**; packages/db/migrations/{tenant,platform}/411*.sql
- docs/ARCHITECTURE.md: section 3 (data) and the last sections, for the form
- the Read lists and "Interfaces" of the next briefs: autobuild/steps/TADSS{01,05d,07b,09a,12b,13,14,15b,15c,22b}.md

## Owns

- packages/server/src/advertising/** and its tests, to mend a seam at its cause
- packages/server/test/advertising/free-half.test.ts
- docs/ARCHITECTURE.md: a new last section "Advertising: the server core (track TADS)": tables and who writes them, lock order,
  routes, what `figures_read_at` promises
- docs/RUNBOOK.md: `pnpm ads:switch`

## Do not change

- Briefs and plan: name what no longer fits under `Plan changes needed:`.
- What section 3 of the contract file lists; every file of another track; autobuild/ but for your report and FINDINGS.md.

## Interfaces and what is settled

- `free-half.test.ts`: one tenant, two managed accounts and a connected row, a budget row split over them, figures of 40 days stored
  from pages, the report equal to them, the archive slice, a journal row through its life, a stop of the platform seen in
  `ads_platform_state`. Two such tenants at once; neither sees the other. The file runs in a scratch database (contract section 4),
  because it commits a stop.
- One order of locks everywhere: `ads_settings`, `ads_months`, `ads_funding`, `ads_limits`, then accounts, changes and objects by
  id. Read every `for update` of the folder and write the list into the section.
- Two functions that do the same thing in two folders become one.

**From the finished steps (23 December 2026, chain C):**

- Mend here, each with a test (second look at TADSS22a): `linear.test.ts` switches parallel plans off (`set local max_parallel_workers_per_gather = 0`); in `core/keep.ts` the list of removed objects leaves out keywords (`o.kind <> 'keyword'`); `clearFigures` takes its slice of 1,000 without sorting every old row (the index `(tenant_id, day)` gives the days in order), so that the first cleaning of a very large backlog cannot run into the time limit of a transaction for ever: measure with 500,000 old rows.
- Every statement of `packages/server/src/advertising/**` that reads many rows is held to `linear.test.ts`: with the statistics of an empty table no node runs once for each row (accounts, limits, changes, owned, report).

## Done when

- `T` and `pnpm test packages/db packages/jobs` pass
- `pnpm kpi:k1 --gate` and `pnpm kpi:k2 --gate` pass
- `node autobuild/steps/tads-checks.mjs free`, `contract`, `clean` and `attacks` pass; the report says how many attack cases are run
- the report has `Plan changes needed:` (brief by brief, or none) and `Merge notes:` (which shared files TADK, TADH and TADY also
  changed, and how to join them: contract section 5, differences 1 and 2)
- `node autobuild/steps/tads-checks.mjs tests packages/server/test/advertising/free-half.test.ts packages/server/test/advertising`
  passes, and so do the other commands of the plan for this step: `node autobuild/steps/tads-checks.mjs contract`, `node
  autobuild/steps/tads-checks.mjs clean`, `node autobuild/steps/tads-checks.mjs attacks`
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` and `node autobuild/steps/tads-checks.mjs scope`, `attacks
  --step TADSS00` exit 0; last, **builder only**, `node autobuild/steps/tads-checks.mjs save TADSS00` (the full `pnpm verify`;
  contract section 1) ends with exit 0 and the report has its line `Verify: exit 0 in <s> s`; the report has the lines `Rule 14:`,
  `Provides:`, `Plan changes needed:`, `Merge notes:`

## Out of scope

- Merging `main`; anything that needs TADK or TADH.

## Review

By an agent that did not see the work, on Opus at high effort. Read the free half as one piece for tenant isolation and lock order;
it is the last look before the pause. A reviewer does not run the full `pnpm verify` (contract section 1).

**Fable owed.** The reviewer (not the builder) adds this one line at the end of autobuild/FABLE_OWED.md:

```
| TADS | TADSS00 | second look at the free half as a whole (tenant isolation, lock order) (independent review done on Opus at high) | `git log --oneline --grep '^TADSS00'` |
```
