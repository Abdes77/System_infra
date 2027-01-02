# TWS3S12 · Procedures: the figures, and forgetting a person

## Outcome

An admin reads in one call how a website is used, in figures that tell nothing about one person, and has a person's visits forgotten.

## Read

- autobuild/SPEC.md, Q45.312, Q45.316
- packages/api-contract/src/contract/ sites.ts, site-domains.ts, index.ts; packages/server/src/procedures/ sites.ts (`siteAnswer`, `onlyThePerson`), site-domains.ts, index.ts, comments.ts (a record read with the caller's store before anything is done)
- packages/server/src/sites/ consent/forget.ts, visits/keep.ts, visits/days.ts; migrations 4521, 4523, 4524
- docs/HOWTO.md: "Set `effect` on a new procedure", "Tell the assistant about a new procedure"; packages/server/src/assistant/rules/sites.ts
- packages/server/test/ procedures/sites.test.ts, isolation-inputs/sites.ts, isolation/world.ts (the lines of the websites), billing-stage/matrix.test.ts (the list of reads); docs/ARCHITECTURE.md section 10 (the rows of `sites`)

## Owns

- packages/api-contract/src/contract/site-visitors.ts (new) and index.ts; what `pnpm contract:export` and `pnpm api:openapi` write
- packages/server/src/procedures/site-visitors.ts (new) and index.ts; packages/server/src/sites/visits/figures.ts (new); packages/server/src/assistant/rules/siteVisitors.ts (new) and index.ts, with its card texts in packages/server/src/assistant/locales/en.json and packages/i18n/locales/en.json, and what `pnpm i18n:test-language` writes
- packages/server/test/procedures/site-visitors.test.ts, isolation-inputs/site-visitors.ts (new), world.ts (lines of the websites only); the pinned lists in packages/server/test/billing-stage, packages/server/test/assistant and packages/api-contract/test; docs/ARCHITECTURE.md section 10 (one row); docs/DECISIONS.md (end)

## Interfaces

From the steps before: from TWS12 (in main since 1 January 2027; the orchestrator merges main before this step): the staff pages have a list of figures for each website, `addSiteMeasures` (packages/server/src/sites/measures.ts), whose `visits` this track fills: sums only, no person, for the whole list of a page of websites in one question and not one for each. Look up its contract there, register it in the place TWS12 names, and measure it with 10,000 websites.

`{ feature: 'sites.tracking', scope: 'tenant', grant: 'customize' }`; none is `publicApi`, none `lockExempt`.

| Procedure | Input → output | `effect` | assistant |
| --- | --- | --- | --- |
| `siteVisitors.figures` | `{ siteId, from, to }` (UTC days, at most 366, not in the future) → `{ totals: { visits, views, arrivals: { channel, n }[], outcomes: { via, n }[], forms: { begun, sent, givenUp } }, answers: { yes, no, notAsked }, tooFew: boolean, pages: { pageKey, title, versionId, versionNumber, visits, views, read: { 25, 50, 75, 100 }, partsSeen, clicks, formsBegun, formsSent }[], more: boolean }` | read | read |
| `siteVisitors.forget` | `{ typeId, recordId }` → `{ visitors: number }` | change | always (it deletes) |

1. **figures** reads `site_days`, the consents by basis (a yes in spite of the signal is a yes), and of the versions only what names a page (`title` a language map; one that is gone: null). A site of another company: `NOT_FOUND`. At most 200 rows of pages, the most seen first, `more` beyond. **Under 5 visits in the chosen time: `tooFew: true`, only the totals of visits and views, everything else empty.** No visitor, no visit, no hour in any answer. One statement a table, by index; the tenant's cap holds. It is the minimum, and TWS13 extends this procedure instead of adding a second: figures.ts is written so that a member can be added.
2. **forget** reads the record with the caller's own store first: not readable, hidden or gone is one `NOT_FOUND`. Then one `commitChange` with `forgetVisitorsOf`; the audit row holds the record's ids and the number. 0 is an answer, not an error. A support session or a preview may not forget (`FORBIDDEN`), as with a yes in `sites`.

## Done when

- `pnpm test packages/server/test/procedures/site-visitors.test.ts packages/server/test/billing-stage packages/api-contract/test packages/server/test/assistant packages/i18n` and `pnpm test packages/server/test/isolation/procedures` pass: figures against rows counted by hand; 0, 4 and 5 visits; two calls whose times differ by a day that would tell one person apart; B's ids swapped in one at a time; forget by a viewer, a role that cannot read the record or the field, a support session, a preview, for a lead with outcomes of two sites.
- `pnpm contract:export` and `pnpm api:openapi` ran and `pnpm check` accepts what they wrote; `node tools/checks/assistant-actions.mjs` exits 0; `pnpm kpi:k2 --gate` exits 0.
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` pass.

## Lines for docs/DECISIONS.md

- the figures say how many answered yes, no, or were not asked: they are of the tracked visitors alone. Under 5 visits only the totals are told.
- `siteVisitors.figures` is the one procedure for how a site is used; TWS13 extends it.
- `siteVisitors.forget` is closed to a company that does not pay; the visitor can still refuse on the site itself.

## For the reviewer

You did not see the work and try to break it. Learn something about one visitor from the figures, also by two calls and a difference. Learn from `forget` whether a record exists that you may not read. Reach another company or a site you may not see. Is every new row of every pinned list there because of these two procedures?

## Out of scope

The screen and the words for the refusals (S13); what the site brought (TWS13).

## Do not change

packages/server/src/images/**, packages/server/src/knowledge/**, packages/server/src/auth/**, packages/server/src/middleware/stage.ts, packages/server/src/sites/door/** (but what "Owns" names), tools/kpi/sites.mjs, tools/build/site-script.mjs, packages/site/**, docs/contracts/**: other tracks own them. A test that is wrong there is reported under `For the chain session:`, never worked round. TWS1 (steps S11 to S13) and TWS8 (forms) are built at the same time: into a list several tracks share goes one line, in the order of the key; everything else goes into files of our own.

## Proving it

- **Never start `pnpm verify`, as builder or as reviewer.** "Keep `pnpm verify` passing" in your instructions means: break nothing it checks. The orchestrator runs it once, after the review.
- `pg_ctlcluster 16 main start` before any database command. Made-up people and companies under `.example.test`. A new test file that changes process-wide things (environment, modules, clocks) needs the undo block (docs/HOWTO.md, "Write a test that runs beside the whole suite"). Name no vitest project: `--project node` alone leaves out most isolation files. Own experiments use the database `erp_test`, never `erp_dev`.
- Red now and then without a reason of this step (order 1278, the keeper repairs both in main): brand-pictures.test.ts with `picture_broken`, after a file that left `--expose-gc` on; one case at its 5 s limit while door-marks.test.ts holds connections. Run such a file alone and name both results. Never loosen, skip or raise a test, a check or a limit.
- Existing code first (builder rule 14): the table **Used:** of autobuild/reports/TWS3S01.md names what is there; add what you found. Everything here is this product's own; search outside only when a generic piece turns up.
- docs/DECISIONS.md: only new lines at its end, each beginning `- TWS3S12: ` (a `CONTRACT` line as the command prints it). The report has `Used:`, `Deviations:`, `Skipped:` and `For the chain session:`.
- The reviewer runs the step's tests, follows each new function to all its callers, and lists what was run and what was only read. If anything outside autobuild/ and docs/ was changed, the first line of the review report says so.

## After the review

Run once by the orchestrator after the review ended, on the final code (autobuild/SPEC.md, "Gates"): **From 2 January 2027, order 1574:** a whole green run of GitHub on the commit that closes TWS3S12 stands for `pnpm verify` and the package tests; the gate of TWS3S13 asks GitHub for it (autobuild/handoff/TWS3/github-green.sh) and does not close before. Here runs only `KPIS=1 bash autobuild/handoff/TWS3/after-review.sh TWS3S14 TWS3S15 TWS3S12`, the KPI commands of these steps. Instead of: `bash autobuild/handoff/TWS3/after-review.sh TWS3S14 TWS3S15 TWS3S12`, one shared run of these steps when the last of them is reviewed (order 1214), always with the whole `pnpm verify` in place of the package tests below. **Neither builder nor reviewer runs these or writes their line `Package tests: …`**; of the tests of other packages they run what their change can reach.

  - `pnpm kpi:k2 --gate`
  - `pnpm test packages/i18n packages/ui packages/blocks packages/builder packages/runtime packages/api-contract packages/site packages/server packages/server-admin apps/admin apps/client apps/portal apps/site apps/worker apps/workspace tools`
