# Review of TIMPS1S11 · The independent review

No changes needed. I changed no code, no test and no document, so the builder's whole `pnpm verify` and its copy stand (`timps1-gate.mjs verify TIMPS1S11`: ok).
The step changed no frozen contract file, and no file was copied from elsewhere.

## The two repairs

- **`targetsFor`, a type a person may update but neither read nor create.** Right: the store answers such an update as not found. With the old line, 17 tests of `plan.test.ts` and
  `part-40.test.ts` fail; with a condition that is too strict (`create` alone), 37 fail. The matrix was widened, not loosened: the roles that were left out are now cases.
- **`COUNTS_OF_ALL` in `audit.ts`.** Right: by a search of every audit entry of the intake, `written`, `refused`, `writes` and `links` are the members that count records; the others count
  runs, files, pages and staged rows, or are versions. `audit.test.ts` fails without either line. The file is not the track's, but the rows are, and this is where such counts are registered.

## Noted, not changed

1. **Low: that a collect reads only the files of its own project is held by chance.** I took `s.project_id` out of `nextSource` (`packages/server/src/intake/store.ts`). One test failed, in three runs
   of three: "an export queued while a large file is read ends first" in `collect.test.ts`. It fails only because an earlier test of that file leaves an uploaded file of another project behind.
   The builder's list has this trial ("of the next source") as held. The code is right. The condition keeps one person's file out of a colleague's tables, so it deserves a test of its own: two projects of two people, each with an uploaded file, the
   other one's announced first; collect one, and the other's file is still `uploaded` and in no table. Not added now: a changed test makes the whole run void, and a new one could not have ended before 05:30 UTC.
2. **Low: the row of TIMPS1S11 in `autobuild/FABLE_OWED.md` says "the step's own commits"** where the brief asks for hashes. They did not exist yet; the first is c238cb8e3. The gate accepts the row.
3. The points under the builder's `For the chain session:` stand. I read `mayImport` in `csv-import.ts`: it has the gap described. K1's time over 240 s is the builder's figure; I did not time mine.

## Run

- `pnpm test` of `packages/server/test/intake`, `isolation/intake.test.ts`, `procedures/audit.test.ts` and `matrix/part-40.test.ts`: exit 0, 64 files, 2675 tests passed.
- `timps1-gate.mjs cases 1 3 8 9 10 11 15 16`, `owed`, `verify TIMPS1S11`, `added TIMPS1S11`: ok. `added` prints 0.0 s, which leaves out tests added to files that existed, as the builder says.
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0 each; typecheck came from the cache.
- `pnpm kpi:k1 --gate`: exit 0, 0 leaks, 4006 cases. `pnpm kpi:k2 --gate`: exit 0, 23981 of 23981.
- After `git fetch origin main`, the diff against `origin/main...HEAD` of `docs/contracts`, `test/contract`, the forbidden files of `packages/server` and `packages/records`, `packages/intake` and `packages/intake-files`: empty.
- The catalog of `erp_test`: all nine tables have row security on and forced, the one policy `tenant_isolation`, `tenant_id` first in the primary key and in every index, and no TRUNCATE for `erp_client` and `erp_admin`.

The whole `pnpm verify` was not run again, since no code changed.

## Tried by breaking the code

50 trials in a copy of the repository, each put back; in 49 a test failed.

- **Repairs:** the four above.
- **Whose it is:** owner in `projectOfOwner`; project of a run, of a source, of the next source (note 1), of a table, of its rows, of the active run; `addSource` and `savePlan` for a person in any project; the refusal from a preview.
- **Runs and jobs:** both locks of `moveRun` (the builder's new test fails, as claimed); a cancel ignored; an ended run that moves; `touchStaging` without the run's id; a member who left; a cancel of a proposal; a table out of date read by it; a type that is no target any more.
- **Files:** kind and project in `scanSource`; tables of a failed source left `ready`; kind in the sweep, for orphans and for bytes; `files.remove` during a run; `files.complete` in a closed project; a table that is not `ready` shown.
- **Settling and mark:** a row handed over again; the link of another record; a later write; `skipped` over a result; the record of an undo; version; state `open`; the project's choice ignored; the line in `workflows-trigger.ts`.
- **Sweep:** staging of a project with an active run; a removed project that still has a ledger.
- **Plan:** a hidden field in the targets; a turn that changes something settled; settled parts not put back; a turn that settles; the list of another turn; a turn without a proposal.
- **Errors and sending:** `answered` without withholding; a document at the level `names`.

**No test failed in one:** `f.deleted_at is null` in `scanSource`. It is a second guard: only a file that is `failed` or `infected` gets `deleted_at`, and the status is asked right after.

The two answers I trusted least, the lock of a run and the kind of a file in the scan and the sweep, are among these. Each new test for them fails without its condition.

## Only read

- The seven migrations' text, `store.ts`, `settle.ts`, `mark.ts`, `uploads.ts`, `collect.ts`, `targets.ts`, the sweep, the jobs and all handlers of `intake.*`; `ai-map*.ts` and most of `stage.ts` not.
- The restore hook. I ran neither its tests nor a trial on it.
- The other readers of `tenant.file_objects`, by a search of their statements: those I looked at ask their own kind or take ids they made or hold themselves.
- An answer that breaks its own contract: the reporter sends name, message and frames, never `cause`. Not provoked, by the builder or by me.

Verdict: approve.
