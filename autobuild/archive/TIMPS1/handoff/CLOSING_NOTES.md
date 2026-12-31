# TIMPS1 · Notes for the closing report

**Deploy:** migrations 4000 to 4006 (4005 with S08a, 4006 with S08b), additive; the two optional variables of S10c with their defaults; about 1 GB of free memory for the import job's process (measured: peak 820 MB of the whole test process, 711 MB of it there
before the read; a read adds 160 to 260 MB), else 500,000 cells and 100,000 rows. Nothing is visible while `intake.core` is off. Never say that a migration or deployment was done on the strength of GitHub's jobs.

**For later tracks**
- TIMPS (load): `savePlan` checks no plan and does not check tables and rights again: run `checkPlan` at the load. `intake.load` must clear `asked_at` when it moves a run without `moveRun` or `saveCursor` (review of S10a).
  Notes in the reports of S09b: `knownOf` cut over 254 signs, the preview must check `ledgerOf`, clear `result`, a link to another type. A foreign fixed currency must reach the import mark unconverted.
- TIMPS, empty cells (order 349, answered 24 December): design C10. A new row's empty cell of a field with a default must be left out of the batch's header; an update's empty cell clears the field, and the preview should count
  those; preview and load hand over the same cells. No test exists yet: S03, S04, S06 of TIMPS owe them. Open in C10: a value dropped for an issue on a row that creates.
- TIMPS2: attack cases for the weak spot of the undo id in `importMarkOf`.
- TINT (`integrations.plan`) and T09E (`webhooks.fanout`): the exact line that calls `isQuiet` is in `autobuild/reports/TIMPS1S09a.md`.
- TIMPC: must not reveal a hidden field or type when a new key collides with it. TIMPP: the lines marked `// TIMPP:`.
- Screens: when a file fails after its table was emptied, the old rows are gone and the person must be told (`replaced`, `rowsAfter` 0); a plan's currency that is not the workspace's is shown (FINDINGS TIMPS1-F2).

**Known limits, not repaired**
- Limits of one file below the design's (FINDINGS TIMPS1-F1, for the owner). Cells are counted while the file is read, not before.
- Open projects of a member who left still count to the workspace's limit. The staff archive export still holds the bytes of source files not yet dropped. Raw files may be swept sooner than 30 days after a restore to an old point.
- The swap time of a restore with very many staged tables was not measured. That `packages/api-contract` uses `@erp/intake` for types only is held by no check. `addSourceInfo` replaces pages but removes none (readers go by `run_id`).
- `load.start` in the review of S03. K1's suite is close to its limit of 240 s.

**To write in the report:** Q40.101 half done (see HANDOVER.md); every full verify with its seconds; my merge 981ae1a4e left `uses.test.ts` U-16 red until S07; whether `fingerprint` was changed (no, fixtures only).
- Verifies of S08: 3,194.3 s, 3,178.8 s (second run; the first had one red outside this track, `packages/records/test/rollup/store-answer.test.ts`, 5 s timeout, passes alone, cause not found), review 3,065.8 s.
- S08's review repaired one fault: the 8 MB limit of a turn was an estimate, 38.5 MB were read in a skewed case. Left: a later turn may turn round a day/month order a person agreed to; it is then in `taken` and a screen should show it.
- S08's attempts 1 and 2 failed on our own wrong `fences` check, not on the code.
- Verify on merge 72e8e203a (main 41cc376f6): exit 0 in 3,085.3 s, 94,050 passed, 63 skipped.
- Order 448 (two faults of the shared record store: a list paged by createdAt/updatedAt loses or repeats rows of one instant; a filtered list is slow on a table without statistics): no source file of this track pages through records by a time.
- Next merge of main (60cd040ec or later, PR 184): every new table of ours that names a tenant needs its line in the stricter K1 (`readFingerprint`, or a reason in `NOT_COMPARED`); say it for `plan_settled` in its table's line.
- Verifies of S08b: 3,214 s (95,215 passed), review 3,043 s (95,219 passed).
- S08b, left: a table taken out and put in again with another type in a later save, and a reference that has to go because the type it leads to was corrected, still count as "left out by the person"; the person can map
  such columns, the model does not. A freed column is only asked about while its table is in `stillToAsk`; `issues` names it (`column_not_used`), `open` does not. Both are for the mapping screen to handle.
- K1 of PR 184: all tables of this track are in schema `tenant`, which `readFingerprint` reads from the catalog as whole rows, so `plan_settled` is in it without a change of ours.
- **Condition of the chain session (24 December, 23:50 UTC), to go into S12's brief at the next pause:** the two cases S08b leaves (table taken out and put in again with another type; reference gone because its type was corrected) may stay if
  (1) the mapping screen shows such columns as waiting for the person, one plain sentence each on why, catalog text in both locales (owed screen; this track builds none; the source is `issues`, code `column_not_used`);
  (2) a test shows that the start of an import with such a column asks or names it in what the person confirms (owed by TIMPS, whose are preview and load; here a test that `plan.get` and `plan.save` name it in `issues` in both cases).
  Both go into the open list of the pull request.
- S10c: verify 3,480 s (97,577 passed). Attempt 1 failed on the form of three report labels only. Repaired as a precaution: the error object of a failed `files.start` or `plan.save` was handed
  to `reportError` whole. **No leak was seen**: the test looks at the argument, with an error the test itself made; the default reporter sends only name, message (`messageText`) and frames. What stays possible outside `intake.*` is a
  PostgreSQL message that quotes a value; no statement of the product was shown to do so (told the chain session, 25 December, 02:25 UTC). Word it so in BUILD_REPORT.
- Deploy: the two limits and the 1 GB of memory concern the client API's cron too, for it runs the collect job while no worker is alive (review of S10c).
- S11: verify 3,164 s (97,621 passed). For the chain session: `kpi:k1 --gate` takes 319.7 s here, its suite may take 240 s (limit not touched); the CSV import has the gap of point 12 (`mayImport` in `procedures/csv-import.ts`: a type
  that may be updated but not read is offered; another part's file); an answer that breaks its own contract carries itself in the error's `cause`, for every procedure (read only; today's reporter does not send `cause`).
- S11 passed on its second attempt; the first was refused for tidying two doubled lines (`T('intake')`, `T('site')`) in the protected `.dependency-cruiser.cjs`. The review of S11: 50 trials, no code changed; left one test for S12 (`nextSource`).
- Verify on merge 7676213a1 (main 8bd90d915): exit 0 in 3,209 s, 113,418 passed, 63 skipped.
- Merge ccb6f115d (main 3709b473e): red on `intake_writes.version` (MERGE_226.md); K1 0 leaks in 4,128 cases, 238 s.
- S11b: `written_version`; links follow a restore; its review found and repaired a race (the history was read before the commit, a restore in between could make a person's change pass for the import's). K1 256 s, 0 leaks in 4,128 cases.
- For TIMPS2 (from S11b): never pass `written_version` as `expectedVersion`; a link equal to the record's version means untouched; settle older runs of a project before a newer load.
