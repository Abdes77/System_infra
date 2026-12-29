# Independent review of merge 5a31e2e80 (main 3e7bada16, TS9C and TIMPU2, into TAS5)

The reviewer did not see the work. Reviewed: the commit 5a31e2e80 (parents 9eb371550 track, 3e7bada16 main, base 5067f0a71). During the review two test files were
changed in the working tree and not committed; they are judged apart, under M1 and M2.

Verdict: FAIL, because the commit holds two tests that the joined code turns red (M1, M2). Both are tests only: the product code is right. The uncommitted repairs of both are right; once they are committed no MUST is left.

## Findings

| # | Weight | Where | Finding |
|---|---|---|---|
| M1 | MUST | `packages/server/test/print/stays-live.test.ts:245` (main, TS9CS05d) | The case "no caller of `exportAccess` but the report export gives it a fourth argument" compares the exact list of callers. TAS5 adds three: `packages/server/src/procedures/screens-shared.ts:187`, `packages/server/src/share/copy.ts:136`, `packages/server/src/share/send.ts:254`. The commit's list lacks them, so the case is red. Shown by running the test's own search over the merged source: all three pass 3 arguments, `reports/export.ts` alone passes 4. The change in the working tree adds the three with `[3]`: right, and no weakening; it now also pins that a shared copy never asks for stored totals. |
| M2 | MUST | `packages/print/test/report/screen.test.ts:259` (TAS5) | Expects `/^As of /`; main changed the text to "Figures as of {time}" (`packages/server/src/print/locales/en.json`, `reports.asOf`). Run alone on the commit: 1 failed, 33 passed. The change in the working tree expects the whole line: right and stricter. Run alone with it: 34 passed. |
| L1 | low | `autobuild/kpi.json`, K1 | The merge keeps main's reading (155 tables, 349 procedures, 77 jobs). The track's reading was 157, 353 and 79, and the merged tree has the track's tables, procedures and jobs. K2 is main's too (24,545 cases against the track's 24,383); the track changes no file of `packages/permissions`, main adds matrix files. Read K1 again on the merged tree, as the merge of main f8100f0f8 did. |
| L2 | low, text | `docs/DECISIONS.md:15985` | The review named for the change line e843b018 is `TAS5S11r.review.md`, which speaks of clause 5.7. The renumbering to 5.8 was seen by `merge-main-c235e15c7.review.md` ("Word for word our old 5.7"). The check accepts the line; naming that second report in the reason would lead a reader to it. |
| L3 | low, text | `autobuild/FINDINGS.md:781` (F-TAS5-2) | Ends "report exports by id stay open for the keeper". Main repaired those (TS9CS09, TS9C-R1 at line 764); what is open is printed documents and e-mails. |

No SHOULD.

## 1. Is a side lost?

No side is lost.

- By script, for all files changed on either side: every file only one side changed is byte for byte that side's. 23 files were changed by both. In each, every line a side added is in the merge, except those below.
- The exceptions are all explained: K1 and K2 in `autobuild/kpi.json` (L1), the title of the feature-key case in `packages/api-contract/test/contract.test.ts:206` (now names both keys, in the order of the list), the hash of
  `docs/contracts/permissions.md` in `tools/contract-frozen.json`, and two lines of `docs/DECISIONS.md`.
- Line counts are track + main - base in ARCHITECTURE, KPI_LOG, FINDINGS, HOWTO, THREAT_MODEL, HUMAN_TODO and BUILD_REPORT; DECISIONS has 2 more (the note of this merge and the new merge line).
- Feature lists: `intake.documents`, then `assistant.share`, once each in `packages/config/src/feature-keys.ts:114` and `features.ts`, and in the contract test.
- `autobuild/kpi.json`: main's new entries (KIMP33, KIMP33I, KIMP35) and the track's K4 reading are there. The track's own readings stand in `docs/KPI_LOG.md` only, as before the merge.
- `docs/contracts/permissions.md` holds main's "Age" paragraph (5.2) and the track's clause 5.8, nothing else differs from either side. `docs/contracts/records.md` is main's.

**The line e843b018: right.** The text with that hash is the track's file before this merge, and it differs from main's 5d1f92e1 by clause 5.8 alone, so "the text is unchanged" is true. Main's merge line of 9e639797 now names 5d1f92e1 as a
parent, and `docs/HOWTO.md` ("How to change a frozen contract", 3) lets a hash be a merge parent once and makes anything else a change with its own record and review. The line has clause, reason and review, in the form of c1aac9eff. The
new merge line 41d8bd72 names the two real parents, e843b018 and 9e639797. The path of the review in the line 1adcc6e6 changed from the archive to `autobuild/reports/`; the check finds it in either place.
`node tools/checks/frozen.mjs` and the same with `--reviewed`: exit 0.

## 2. Can a shared screen now show an old or a refused figure?

**The mailed copy: no.**

- Stored totals need `rollups: true` in the store (`packages/records/src/store/index.ts:57`). `exportAccess` gives it only for its fourth argument (`packages/server/src/print/access.ts:53-63`), and `share/copy.ts:136` gives none. Nor does the store
  get a totals memory. Every figure of a copy is counted on the records under the sender's `export` rule.
- The reporting copy needs a handle made with `{ copy: 'reporting' }`. Only `procedures/csv.ts:309` and `reports/export.ts:397` make one. `share/send.ts` hands on the job's own `ctx.db`.
- So no "as of" line is due. `buildPrint` gets no `dataAsOf` from `share/copy.ts` and `build.ts:584` makes that null. If a stored total ever came in, `screen.figure` and `screen.chart` would print "Figures as of" (`packages/print/src/report/screen.ts`, through `frame`).
- `failOnReadError` is still `isGiven` (`build.ts:579`) and reaches every catch of the loader (`load.ts:616`, `650`, `751`, `831`); totals of a report need throw by themselves (`load.ts:695`). Main only exported `whyEmpty` (`load.ts:480`), its body is the same.
  TS9C's `noticing`, `trackingAsOf`, `giveUp` and `firstWhole` live in `reports/export.ts` and `reporting-as-of.ts` and are not on the path of a copy, so none of them can swallow an error there. `watchReads` covers `getMany`, `list` and `totals`, which are all the
  reads `packages/records/src/formula/load.ts` makes (lines 240, 412, 437).
- A given page skips the lookup in the configuration and nothing else (`build.ts`, `reportPage`). Its data is read with `exporting.policy` and `exporting.store`. The page itself comes from `cutForSender` with the sender's rights read anew. As before the merge.

**The opened link: nothing it may not show.**

- `share/open.ts` and `assistant/screens.ts` are the track's, unchanged. They ask the viewer's own policy and `getMany`, which never uses stored totals.
- The figures are then asked by the browser through `records.totals` with the viewer's own store. In a workspace with `totals.rollups` it may answer from stored totals, under the viewer's own rule (`store-totals.ts:103-131`), at most 120 seconds old. That is main's
  since TS9B and is what `docs/contracts/permissions.md` 5.2 allows. The request path has no reporting handle.
- The blocks show no "As of" line for such a figure on any page: `TotalsNote` is put off by the owner's rule (`autobuild/UI_DEFERRED.md:195`). Not from this merge and the same as on every other page.
- What TS9C adds for a request, two group keys, is asked by no block a screen may hold. Its new guard (`hasUnknownMembers`) only sends more queries to the live answer.

**Report exports with the track's changes to the loader:** the track's `failOn` is off for a page by id. Main's `noticing` sees the error first and gives the document up, so the two do not disturb each other.

## 3. Lists of the other side

- Main adds no tenant table, no migration, no tenant procedure, no job and no change to `tenant-tables.ts`. Its one procedure is the staff one, `reporting.status`, with its entries in main's own lists.
- The track's two tables are in `packages/db/src/tenant-tables.ts` (`keep`), `packages/server-admin/src/lifecycle/export-columns.ts:205`, the client-role extras and the isolation world. Main's change to `tools/rehearse/restore.mjs` leaves out the voice recordings only, so the shares stay compared.
- The track's four procedures have their isolation inputs (`packages/server/test/isolation-inputs/screens-shared.ts`) and rule rows (`tools/checks/assistant-actions.mjs`: 340 procedures have a row).
- Main's key `intake.documents` is in both lists of keys a test plan lacks (`packages/server/src/testing.ts`, `packages/server/test/billing/support.ts`), beside the track's `assistant.*`. Its AI task is in the callers' list and the check `ai-tasks` passes.
- The one list that was missed is M1.

## Read and run

Read: the combined diff of the merge; both sides' diffs of `packages/server/src/print`, `packages/print/src/report`, `packages/records/src`, `packages/server/src/totals/shapes.ts`, `procedures/csv.ts`, `testing.ts`, `packages/server/test/billing/support.ts`, `tools/rehearse/restore.mjs`; whole:
`print/load.ts` (from line 440), `print/access.ts`, `reporting-as-of.ts`, `reports/export.ts`, `reports/may-export.ts`, `share/copy.ts`, `share/send.ts`, `share/open.ts`, `share/cut.ts`, `share/page.ts`, `procedures/screens-shared.ts`, `packages/print/src/report/screen.ts`, `stays-live.test.ts`; in parts:
`print/build.ts`, `assistant/screens.ts` (to `trimScreen`), `context.ts`, `store-totals.ts`, `chart.ts`, `share/wired.test.ts`; `docs/HOWTO.md`, `docs/DECISIONS.md`, `docs/ARCHITECTURE.md` and `autobuild/FINDINGS.md` where the merge touches them.

| Run | Result |
|---|---|
| checks `frozen` (with and without `--reviewed`), `imports`, `layout`, `json-types`, `rollup-importers`, `ai-tasks`, `ai-catalogue`, `assistant-actions`, `feature-keys`, `env-example`, `record-tables`, `quota-sites`, `job-account`, `notify-only`, `pins`, `contract`, `markers`, `claude-md`, `owner-docs` | exit 0 each |
| `screen.test.ts` alone, on the commit and with the working tree's change | 1 failed of 34; 34 passed |
| single test files and small folders: `packages/print/test/report` (with the change), both contract tests, `packages/config/test`, `packages/i18n/test`, `model-callers`, `share/codes`, `totals/shapes`, `owner/callers` | 99 files, 2,271 passed |

Not run: `stays-live.test.ts` itself (it needs the database, where another run was going on; its search was run by script), `pnpm verify`, K1, K2, the browser suites, the share, isolation, export and replica suites. This review does not say they pass.
