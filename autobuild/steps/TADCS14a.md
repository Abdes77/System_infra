# TADCS14a · Customers in the report, exports, alarms

- Mark: **after TADI** (with TADS, TADK, TADH) in `main`, merged here. **Written before that merge**: first run `node
  autobuild/steps/tadc-checks.mjs names`: it prints what TADCS01 found to differ; the merged code wins over this brief. A
  behaviour that is missing: `STATUS: BLOCKED` with the exact text, never a stand-in.
- Requirements: Q41.1721, Q41.1724, Q41.1725. Print them: `node autobuild/steps/tadc-checks.mjs req Q41.1721 Q41.1724 Q41.1725`

## Outcome

The advertising report shows how many customers each platform, campaign and ad brought, each person once, and staff hear once a
day of what needs a person.

## Read

- the rules and types this step needs: `node autobuild/steps/tadc-checks.mjs part 1 3 4.1 4.6 4.35` (of
  `autobuild/steps/TADC-common.md`; "section" and "default" below mean its sections and the points of its section 4)
- with `req`: Q41.1721, Q41.1724, Q41.1725
- `packages/server/src/advertising/report/` (`registerOutcomeFigures`, `OutcomeFigure`, `outcomesOf`) and how TADI registers its
  provider
- `packages/server/src/advertising/{index,core/alarm}.ts`
- `packages/server/src/advertising/results/{scan,record,targets,erase,settings}.ts`

## Owns

- `packages/server/src/advertising/results/figures.ts`
- `packages/server/src/advertising/results/alarms.ts`
- `packages/server/src/advertising/results/staff.ts`
- `packages/server/src/advertising/results/{scan,people,targets,consent-job,send,record}.ts`
- `packages/server/src/advertising/index.ts`
- `packages/server/src/index.ts`
- `packages/server/test/advertising/results/figures.test.ts`
- `packages/server/test/advertising/results/exports.test.ts`
- `packages/server/test/advertising/results/alarms.test.ts`
- `docs/DECISIONS.md` (lines at its end only)

## Do not change

- `packages/server/test/advertising/results/attacks/`: frozen, written before the code; the specification of every later step
- `packages/server/test/advertising/results/oracle.ts`, `oracle/`, `planted.json`: frozen, the second opinion
- what "Never edited" in section 3 lists, unless "Owns" names it; in `autobuild/` only your report, `FINDINGS.md` and what
  "Owns" names

## Interfaces and what is settled

- `figures.ts` registers with `gives: ['customers']`: `leads` 0, `customers` from `won` rows with `counts`, by platform, day of
  `won_at` in the account's zone, campaign, ad group, ad. **A person once**: of several sales of one `person_ref` at one
  advertisement the first counts; erased rows count one each. Rows that were not allowed to leave count too.
- It throws only when the database does not answer: an unknown ad is null, no binding or no rows is an empty list, a row without
  a platform is left out. Without the feature: nothing, and `customers` is 0 as before. 25 months are read; one statement, on
  the index `(tenant_id, won_at)`.
- `customersOf(db, { from, to })`: the same sums, for TADP and TADX. No cost is computed here: `costPerCustomerMinor` is TADS's.
- `advertising/index.ts` gains `customersOf`, `eraseResults`, `setResultBinding`, `chooseResultTarget`, `resultsFor`, and
  nothing else of this folder; the test lists the exports. `staff.ts` holds the last three:
  - `setResultBinding(db, { by, expectedVersion, binding?, roleId? })`: each id is checked in **that tenant's** published
    configuration, then `bindingFits` and `roleFits`; without a binding `findSale` runs again; a stale version refuses. **A
    changed binding sets `pass_cursor` to the start, cause `binding`, in the same transaction** (default 35): sales won since
    `started_at` under the new binding are found.
  - `chooseResultTarget(db, …)`: `chooseTarget` of TADCS10b.
  - `resultsFor(db, { state?, accountId?, cursor })`: id, platform, account, campaign, `won_at`, state, reason, attempts, kinds
    of ids; **no amount, name, address, record id or hash**.
- `alarms.ts`: `results_refused` when more than 10 % of at least 50 results of a tenant in 7 days are `refused`; every alarm of
  the track at most once a day per tenant and account, by `alarmed` of our settings row; the earlier steps' alarms go through
  this one function too; ids and codes only.

- **From the review of TADCS03.** Whoever writes `alarmed` drops past days (see TADCS09d).

## Done when

- `figures.test.ts`: two sales of one person at one ad, at two ads; an erased one; a zone east and west of UTC; a row not
  allowed to leave; TADI's leads and our customers added up; the platforms' own leads not hidden; tenant B nothing
- `exports.test.ts`: exactly these names; `resultsFor` searched for a person's data; a new binding finds a sale won last week,
  and one that has its rows gets no second
- `alarms.test.ts`: 49 and 50 results, 10 and 11 %; twice in a day once
- these pass: `node autobuild/steps/tadc-checks.mjs needs tadi`, `node autobuild/steps/tadc-checks.mjs tests
  packages/server/test/advertising/results/figures.test.ts packages/server/test/advertising/results/exports.test.ts
  packages/server/test/advertising/results/alarms.test.ts`, `node autobuild/steps/tadc-checks.mjs attacks TADCS14a`, `node
  autobuild/steps/tadc-checks.mjs scope TADCS14a`
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` exit 0; the report has `Rule 14:`, `Provides:`,
  `Deviations:`, and no line `Verify:`: **the full `pnpm verify` is made after you by the track session (section 1), never by
  you**

## Out of scope

- The staff procedures (TADCS14b).

## Review

By an agent that did not see the work, on Opus at high effort. Recount a report by hand from ten rows. Can the provider fail the
report for one bad row? Does anything a procedure could reach hold an address, amount or hash? Do not run the full `pnpm verify`
(section 1).
