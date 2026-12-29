# TUI06S15b · Review

Two problems found and repaired, both small ways to lose or double data. No MUST finding is open.

## Found and repaired

1. **A direct import refused with `TENANT_BUSY` was told as a clear refusal (medium).** `mayHaveWritten` (`packages/blocks/src/blocks/list/import-model.ts`) counted only 500 and 503 as "broke off". Each row of `records.importCsv` takes its own place on the tenant's database work (`tenant-db.ts`, `takeTenantWorkPlace`), and `rowErrors` hands `TenantBusyError` on, so row 50 can be refused after 49 were written. The dialog then offered "Import" again without a question, which could create the rows twice: the fault this step repairs for other codes. Read in the code, not reproduced on a server. `TENANT_BUSY` of a direct import is now "not known whether rows were written". The start of a job stays a clear refusal, because it writes all or nothing. Tests: one more case in the list of codes, and a new one for the start of a job.
2. **"Add rate" could still erase a note nobody had seen (small).** After a note was typed and taken out, or emptied for one day, the empty text also held for the next pair or day, and for a rate that appeared meanwhile. The field stayed empty, the drawer said only that saving replaces the rate, and the stored note was erased. An emptied note now speaks only of the rate it was emptied for; another rate shows its own note (`HandRates.tsx`). A typed text still stays, and a note emptied for the shown rate is still cleared. Two tests.

Two lines `- TUI06S15b (review):` in `docs/DECISIONS.md`. No frozen contract file was changed by the step or by this review.

## Looked at and left

- **Menu entries**: `origin/main` is still `b069e2035d6d9f1ce5a3ecde15fcf144e3bffd26` (read again with `git ls-remote`), and `registerShellEntries` is neither there nor in this branch. Address, label, feature and grant match `data-in-pages.tsx`.
- **Shell size**: 323.89 kB of 324. The next change to the first load in this branch may go over. The limit of 1 kB over main is not met and is left to TUI06S15c, as the report says.
- **Browser seconds**: the four files took 42.7 s here (11.2 + 14.6 + 8.4 + 8.5), against the report's median of 57.8 and its one run of 64.1.
- `e2e/extras/csv.spec.ts:161` takes one minute, together with others and alone. The step did not touch it and it is not one of the track's tests.
- After an unclear import a change of the mode checks the file again, and that check says "nothing is saved yet". It speaks of the check, and "Import" still asks first.
- The step's own lists under `Open:` are right where I checked them: `setRate` still reads a missing note as `''` (TUI06S15c).

## Order 330

By component tests and by reading, not by hand in a browser.

1. **New**: a company sends month 1 and `UTC`, which are the server's own defaults (`entities.ts`). A new rate without a note sends none.
2. **Existing, untouched**: a company closes without a call (`legal-entities.test.tsx`). An import writes nothing (`import-editor.test.tsx`). A rate has no edit form; adding one for a day that has a rate keeps its note.
3. **Server side**: no limit or switch is read in this step's forms. The missing note is the known exception above.

## Ran

- The step's own tests before any change: 10 files, 263 passed.
- 12 planted faults, one at a time, each caught by a test: `TENANT_BUSY` left out; a refused job start as unclear; no question before the second import; focus not given back after the question; a rate not shown before it is replaced; the stored note dropped; the two halves of repair 2; saving while the usual values load; a late answer of another country; `contain` left out of `PageFrame`; a side effect in a module of `@erp/blocks`. The diff afterwards was the same as before.
- After the repairs, the plan's test list with `tools/bundle`: 28 files, 829 passed.
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0 each.
- `node tools/checks/frozen.mjs --reviewed`: exit 0, 53 frozen files match.
- `pnpm kpi:k6 --gate`: exit 0, navigation p95 58.2 ms, shell 323.89 kB. It wrote `autobuild/kpi.json` and one row of `docs/KPI_LOG.md`.
- `pnpm test:e2e` with `money-settings`, `extras/csv`, `data-from-outside` and `a11y/data-in`: 7 passed. The one-minute CSV test again alone: passed.
- Not run: the full `pnpm verify` (the brief leaves it out for the reviewer) and the whole `pnpm test:a11y`. The plan's `grep` checks on the builder's report were not run; I read those lines in it.

## Read

- The brief, the builder's report, the `Repairs:` and `Open:` lists of TUI06S15a, the step's entry in `autobuild/plan.json`, and the step's diff except `docs/KPI_LOG.md` and `ar-XB.json`.
- Client: `HandRates.tsx`, `queries.ts`, `FormDrawer.tsx`, `EntityDrawer.tsx`, `entity-form.ts`, `data-in-pages.tsx` (whole or the parts the step touches).
- Blocks and runtime: `ImportDialog.tsx`, `import-model.ts`, `format.ts`, `errors.ts`, the CSV part of `RuntimeDataProvider.tsx`, the table head of `@erp/ui`.
- Server, to follow the calls: `manual-rates.ts`, `csv.ts`, `csv-import.ts`, `mapped` in `records.ts`, `middleware/errors.ts`, `tenant-work.ts`; the error codes of the oRPC client.
- Order 143: a search of the four changed files of `e2e/` for statements on a page or locator without `await` found none.
