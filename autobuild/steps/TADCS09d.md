# TADCS09d · From a sale to a row

- Mark: **after TADI** (with TADS, TADK, TADH) in `main`, merged here. It may be built beside TADCS10b; they own no file in
  common but `docs/DECISIONS.md`. **Written before that merge**: first run `node autobuild/steps/tadc-checks.mjs names`: it
  prints what TADCS01 found to differ; the merged code wins over this brief. A behaviour that is missing: `STATUS: BLOCKED` with
  the exact text, never a stand-in.
- Requirements: Q41.1705, Q41.1706, Q41.1708, Q41.1709. Print them: `node autobuild/steps/tadc-checks.mjs req Q41.1705 Q41.1706
  Q41.1708 Q41.1709`

## Outcome

A sale that became good or won in the tenant's CRM leads to exactly one row of each kind, whatever is killed and however often
it is looked at, and a sale without a lead is looked at again and then counted.

## Read

- the rules and types this step needs: `node autobuild/steps/tadc-checks.mjs part 1 3 4.1 4.2 4.5 4.6 4.7 4.8 4.13 4.27 4.28
  4.29 4.35 4.36` (of `autobuild/steps/TADC-common.md`; "section" and "default" below mean its sections and the points of its
  section 4)
- with `req`: Q41.1705, Q41.1706, Q41.1708, Q41.1709
- `packages/server/src/advertising/results/{moment,cursor,match,people,binding,role,rules,consent}.ts`
- `packages/db/src/change-feed.ts` lines 1 to 110; `packages/server/src/advertising/{jobs,core/clock,core/alarm}.ts`;
  `leads/binding.ts` (`readLeadTarget`)
- `packages/db/migrations/tenant/{4160_ads_results,0621_imports}.sql`

## Owns

- `packages/server/src/advertising/results/scan.ts`
- `packages/server/src/advertising/results/settings.ts`
- `packages/server/src/advertising/results/looks.ts`
- `packages/server/src/advertising/jobs.ts`
- `packages/server/test/advertising/results/scan.test.ts`
- `packages/server/test/advertising/results/world.ts`
- `packages/server/test/isolation-jobs/advertising-tadc.ts`
- `docs/DECISIONS.md` (lines at its end only)

## Do not change

- `packages/server/test/advertising/results/attacks/`: frozen, written before the code; the specification of every later step
- `packages/server/test/advertising/results/oracle.ts`, `oracle/`, `planted.json`: frozen, the second opinion
- what "Never edited" in section 3 lists, unless "Owns" names it; in `autobuild/` only your report, `FINDINGS.md` and what
  "Owns" names

## Interfaces and what is settled

- Job `advertising.results-scan` (queue `automation`, feature `advertising.results`), schedule every 60 seconds with `due` for
  the kind `results_scan`; begin takes, done moves later by `nextScan` (`scan_wait_s`). At most 20 reads of the feed a run. A
  run: settings row (first run: `started_at`, epoch, cursor at the horizon), binding (`bindingFits`, else `findSale` again;
  none: alarm `results_unbound` once a day, cursor stays), role (`roleFits`, else `roleFor`; asked again between two pages),
  **`people_shape` compared (default 35)**, import windows copied when there is a page to judge (default 28, `copyImports`),
  people up to date; while `people_done` is false no sale is judged and the cursor stays.
- A page: ids of the sale type from `readChanges`, `getMany`, `resultMoments` with the whole history, `personAround` and
  `originFor`, all **before** the transaction; then one `commitChange`: the rows, links, looks, counts and the cursor together.
  A kill repeats the page and changes nothing.
- Rows: `insert … on conflict (tenant_id, type_id, record_id, kind) do nothing`; `event_key` its own `newId()`; campaign, ad
  group and ad copied from the origin; account and platform of the origin; written for **every** match, also when it may not be
  sent; `mayLeave` is asked here already: a "no" makes it `skipped`, `denied`, `denied_by`. `ready_at` by `readyAt`; a `won` row
  beside a `qualified` one that is not at an end: `waiting`, `order`. After the commit `ads_due_put(tenant, 'results',
  ready_at)`, a hint.
- Before a row is made: default 2 (a row of either kind with this sale's `sale_hash`, whatever its `won_at`: none, counted
  `restored`) and default 7 (no `qualified` row after a `won` one). **A `won` row whose sale has a `qualified` row copies that
  row's origin, platform and account**, not its own match.
- Looks: `no_address`, `no_lead`, `ambiguous`, `no_origin`, `no_time`: again once a day for 14 days, then counted in `unmatched`
  by month and reason. **Per sale** (default 36): whichever look is due, both kinds are judged and written in one transaction,
  `qualified` first. A look whose sale is no longer won or good goes.
- Gap: `onGap` of TADCS09b in one transaction (cursor, epoch, **people emptied**, `pass_cursor`), alarm `results_gap`; no sale
  is judged and the pass does not begin before `people_done`; then it goes on over many runs by `afterPass` through
  `resultLister`. A pass with the cause `binding` runs the same way; a list the store refuses, or the cut at 10,000, is said in
  the alarm.
- A sale that already has its rows is handed to `onChanged(row, sale)`, one function that TADCS13b fills: here it only keeps
  `counts` right.
- **Verify again once merged**: `readLeadTarget`, `adsAlarm`, `ads_due_begin` and `ads_due_done`, `dueLimit`.

- **What is stored as `checked_at`** (found by the review of TADCS09b). `updated_at` of a record is the start of the transaction that wrote it. A
  write still open at the last read before a gap is seen by neither the feed nor the full pass, which passes over what is older than `since`.
  So store the instant of the read less 15 minutes, and move `checked_at` only when the read had no `more`. A test: a sale won in a
  transaction that began before the last read and committed after it, then a gap; the full pass finds it.

- **From the review of TADCS03.** Past days are dropped from `alarmed` at each write: above about 850 entries the column refuses it and the scan stops; a test.

- **From the review of TADCS06.** `resultReader` trusts the binding it is given: call `bindingFits` and `roleFits` on the same published
  configuration before a reader is built, and pass the store of the bound role from `principalOf`.

- **From the review of TADCS09a.** `{ kind: 'ambiguous' }` of `personAround` gives a look with `ambiguous`, never a row (`platform` and `origin_at` are not null). A row that exists already ends as default 13 says.
- **From the review of TADCS09a.** An origin of a platform results do not go to (`amazon`): no row, a look `no_origin`, and no older origin in its place.
- **From the review of TADCS09a.** For a moment with `madeUp`, `originFor` is asked with the instant of `won`; `won_at` of the row is then `madeUpInstant(wonAt, origin.at)`.
- **From the review of TADCS09a.** `phones` of `mayLeave` are those of the sale and of every record in `noLeads`, `others` and `personRecord`, by `addressesOf`. A record that cannot be read any more between the match and this read is not one without a number: the sale is matched again.
- **From the review of TADCS09a.** The amount of the sale goes through `amountOf`.
- **From the review of TADCS09a.** `putPerson`, `dropPerson`, `putDenied` and `liftDenied` are called before **any** row of an `ads_result*` table is locked or changed, `ads_result_settings` included.
- **From the review of TADCS09a.** Read also `people-table.ts` and `value.ts`.

## Done when

- `scan.test.ts` with the CRM template: a page killed before the rows, between rows and commit, after the commit; two scans at
  once; a feature off for a week and on again; a first run over 5,000 old sales gives no row
- overflow, one huge transaction, a raised epoch, 14 days without a run, a full pass over three runs
- qualified, then won; won at once; an import; two leads of one person; a look that finds its origin on the ninth day; a look
  for `qualified` after `won`
- a lead that said no with only a phone and got an e-mail inside the gap; an import whose row is swept, the sale edited on day
  35; a sale of 120 days won in the gap; a new lead type; the person type changed, a record of the new one had said no by phone;
  a second gap while the pass runs; a sale erased, restored to before it was won and won again: no row; the look of `won` due
  first
- a scan of a tenant without changes needs at most 10 statements (counted); the job of tenant A sees nothing of tenant B
- these pass: `node autobuild/steps/tadc-checks.mjs needs tadi`, `node autobuild/steps/tadc-checks.mjs tests
  packages/server/test/advertising/results/scan.test.ts packages/server/test/isolation/jobs.test.ts`, `node
  autobuild/steps/tadc-checks.mjs attacks TADCS09d`, `node autobuild/steps/tadc-checks.mjs scope TADCS09d`
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` exit 0; the report has `Rule 14:`, `Provides:`,
  `Deviations:`, and no line `Verify:`: **the full `pnpm verify` is made after you by the track session (section 1), never by
  you**

## Out of scope

- Sending (12a, 12b), corrections (13b), erasure (13a), the shares for bidding (11).

## Review

By an agent that did not see the work, on Opus at high effort. Kill it between any two statements in your mind and look for a
sale lost or a second row. Then for one judged by a role that was widened or narrowed between two pages. Do not run the full
`pnpm verify` (section 1).
