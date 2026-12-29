# T15K, review of merge 1 (fc2ec77d9, 8ddc210e2, 7770ea181)

**Verdict: approved.** Nothing that either side added or fixed is lost or doubled. Code, migrations, tests, the frozen
manifest and the CONTRACT lines are right, and tenant isolation and permissions are not weakened. There are four findings,
all low and all in documents. No code changes are needed.

Reviewed at commit 7770ea181 by an agent that did not see the work. During the review the working tree got uncommitted
edits by someone else in `autobuild/steps/T15KS10.md`, `autobuild/steps/t15k-checks.mjs` and `docs/DECISIONS.md`. They are
not part of the merge; finding 1 refers to them.

## Findings

1. **Low (repair already in the working tree, not committed). `docs/ARCHITECTURE.md:7867`.** T14K's text says "The list is
   empty today: part 15 adds `tax` (T15K), part 18 `chart` (T18L)". After the merge that is untrue:
   `packages/server/src/packs/appliers.ts` imports `./tax.ts`. At 7770ea181 the list `MAY_CHANGE` of
   `autobuild/steps/t15k-checks.mjs` does not allow the correction, so T15KS10 could not make it.
   Fix: commit the pattern and the line of the brief that are now in the working tree, before T15KS10 starts. The same
   untruth in `docs/THREAT_MODEL.md:682` ("none exists yet") is already given to T15KS08 (its brief, line 62).

2. **Low. `docs/RUNBOOK.md:2255`.** "Switch on the finance keys of parts 15, 17 and 18, when they exist." The key
   `finance.tax` exists on this branch. The new comment in `t15k-checks.mjs` and the new line in `T15KS10.md` say that no other
   sentence of T14KS08 is untrue; this one is out of date, and `MAY_CHANGE['docs/RUNBOOK.md']` is empty.
   Fix: change the line to "Switch on `finance.tax` (part 15), and the finance keys of parts 17 and 18 when they exist.", or
   add `/^5\. Switch on the finance keys of parts 15, 17 and 18, when they exist\.$/` to `MAY_CHANGE['docs/RUNBOOK.md']`
   and name it in the brief.

3. **Low. `docs/BUILD_REPORT.md:4563`** (section "Final build, track T14K"). "`docs/acceptance/suites.json` now holds those of the
   closing run" is true on T14K's branch only. The merge took main's file (for example `kpi:k1` 218.8 s of 2026-12-22T06:35,
   not 235.4 s), and T15KS09 will write it again.
   Fix: replace the words by "`docs/acceptance/suites.json` held those of the closing run at commit 491485be2".

4. **Low. `autobuild/FABLE_OWED.md:372-376`.** On T14K's branch its five rows continued the table of track TADF. In the merged file
   they follow main's three `- TADT` bullets and main's `part 45` row, so they stand in no table and render as text of
   the last bullet. (The `part 45` row at line 371 has that fault in main already.) No row is lost.
   Fix: insert before line 372 an empty line, `## Track T14K: country packs in a workspace`, an empty line,
   `| Track | Step | What Fable was to do | Commits / where |` and `| --- | --- | --- | --- |`.

Not a fault of the merge, for the closing: `autobuild/FABLE_OWED.md` has no rows for T15K yet, and T15KS10's build report is to point
at them.

## What was checked

- **Lines, by script.** For each merge, against its bases: every file changed on one side only equals that side, and in every
  file changed on both sides each line's count was compared with base, both parents and the result.
  - Second merge: the 11 shared files have no lost and no extra line. `autobuild/kpi.json` and `docs/acceptance/suites.json`
    are main's, as intended.
  - Third merge: no file was changed on both sides; T15KS07's review commit (3 files) is whole.
  - First merge (two merge bases): each reported difference was looked at. They are later values of this track (counts, titles,
    the hash of `tenancy.md`, `appliers.ts`, the control in `part-14.test.ts`), or T14K moving its reports to its archive.
- **Files.** The only files of main that are missing: `packages/tax/src/starter.ts`, its test, and
  `autobuild/specs/T14K/SPEC.md`, all three on purpose. `autobuild/archive/T14K` equals T14K's. Files of T14K that are missing
  were removed by main.
- **Code.** Between the finished T14K and the merged branch, no file differs that neither this track nor main changed.
  T14K's own late commits hold no product code: `packages/server/src/packs`, `src/money`, `packages/db/src`, the migrations and
  `packages/permissions` are the same from ce7eb29e5 to 491485be2. So nothing late can clash with `packs/tax.ts`
  or the finance procedures; `tax.ts` was read against the applier contract and keeps it.
- **Lists.** `finance.tax` stands after `money.packs` in `features.ts`, the key list and title of `contract.test.ts`, `testing.ts`,
  `test/billing/support.ts` and `test/billing-stage/matrix.test.ts`; `ai.builder` of main is in the same lists. The group `finance` is in the
  contract and the procedures. The table counts are 56 restore and 37 keep, title and numbers alike.
- **Migrations.** No number is used twice in either folder; `1420` and `1500` to `1502` are there once.
- **Contract.** `docs/contracts/tenancy.md` §1.4 holds both T14K's and T15K's exceptions. `frozen.mjs --reviewed` exits 0 (53 files).
  Every manifest hash equals its file, and the newest CONTRACT line of each file names that hash. 247 lines, none doubled.
- **Isolation and permissions.** `client-role.extras.json` has no `DELETE` on `country_pack_entities` and no `UPDATE` or `DELETE` on
  `tax_vat_checks`. No isolation or permission test lost a case. Main's changed isolation tests are main's text.
- **Documents.** Headings of the eleven shared documents compared with main: only T14K's and T15K's sections were added, each
  once and after main's. No conflict marker in the repository. Links and paths in the documents: the merge breaks none; the new
  dead paths are `starter.ts`, its test, and files that later steps write.
- **Lockfile.** All 42 importers of `pnpm-lock.yaml` agree with their `package.json`.
- **Runs.** 20 single checks of `tools/checks` exit clean, among them feature-keys, migrations, layout, imports, db-access,
  contract, quota-sites, record-tables, pins, report and `findings --report`. `contract.test.ts`, `tenant-tables.test.ts` and one more
  small file: 61 tests pass.

## What was not checked

- No full `pnpm verify`, typecheck, lint, browser suite or KPI run, and no isolation or permission suite was run: the task
  forbids it while other checks run. That the merged code compiles and passes as a whole is for the full run of T15KS08.
- Main's own content (the TikTok package, designs of parts 45 to 47) was not reviewed, only that it arrived whole.
- The product code of T14K and T15K was not reviewed again beyond the places where the two sides meet.

## What became of the findings (orchestrator)

1. The pattern and the line in the brief are committed with this merge. 2, 3 and 4 are corrected as proposed.
