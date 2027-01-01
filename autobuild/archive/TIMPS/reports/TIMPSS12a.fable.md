# TIMPSS12a, independent review on Fable

Commit reviewed: `77d23010b1` (worktree `fable-review`), the change `git diff 2efc83bb8f...77d23010b1 -- packages apps tools`.
Reviewer: an agent that did not see the work. Nothing was repaired, nothing committed, no existing file changed.
No report under `autobuild/reports` was read.

Scratch tests left in the worktree (new files only):

- `packages/server/test/intake/fable-load.test.ts`: the helpers of `load.test.ts`, copied, then `A1`, `A1b` (red, finding 1), `B2`, `B3`, `Y1`, `N1` (green trials).
- `packages/server/test/intake/fable-hidden.test.ts`: `P1` (red, finding 2).

Run: `pnpm test packages/server/test/intake/fable-load.test.ts` (2 failed, 4 passed), `pnpm test packages/server/test/intake/fable-hidden.test.ts` (1 failed).

## Examined:

Read in full: `autobuild/steps/_common.md`, `autobuild/SPEC.md`, the design sections 2 (C1 to C20), 5.3 to 5.7 and 6, `docs/REQUIREMENTS.md` section 12, `CLAUDE.md`. Of `docs/contracts/permissions.md` only the clauses on read-only fields and on the 30 seconds of a role change.
Source read in full: the contracts and procedures `intake/{load,preview,report,projects,index}.ts`; `intake/{load-start,hand-over,rows,preview,preview-read,unused,report,settle,known,load,load-end}.ts`; `jobs/{intake-load,intake-run,intake-preview}.ts`; the diffs of `intake/{store,mark,stage,jobs}.ts`, `jobs/{intake-sweep,webhooks-fanout}.ts`, `notifications/`, `assistant/rules/intake.ts`. Of main, as far as the hand-over leans on it: `imports/start.ts`, `jobs/records-import.ts`, the row functions of `procedures/csv-import.ts`, `importStart` of `procedures/csv.ts`, `store/written.ts`, `notifications/recipient.ts`.
Run at this commit, each file alone: `intake/load.test.ts` (64 passed), `intake/settle-load.test.ts` (60), `isolation/intake.test.ts` (103, every case of `ready/`), `permissions/test/matrix/part-40-load.test.ts` (220).

1. **Whose rights, and when.** A batch is an import `created_by` the project's owner, `started_by_staff` null; only the owner can start a load (`ownPlan`, `ownRun`), a support session is refused first, a configuration preview by `changing`. An API key has no `user` and reaches no `intake.*` procedure (by reading). Rights are read: fresh (own caches) at every hand-over, at every settling for the hash, in the preview and the reading back; by T06C's job at every slice through the shared caches, so up to 30 seconds old, which the permissions contract allows. Tried: `Y1` (the right to create goes in the middle of a batch: the import fails `forbidden`, the run too, the written row has its link, the rest comes once later: green); `A1`, `A1b` (a field read-only only while the import writes: finding 1).
2. **The insert against `importStart`.** Each refusal of `importStart` and where the load has it: feature `records.csv` → `load.start` (`imports_off`), every turn before a hand-over (`importsOn`), T06C's own job; account not open → the turn waits, T06C pauses; preview of a configuration → `changing`; unknown type, `mayImport`, header (a hidden field is unknown) → `judge` through `prepareImport`, as `plan_refused`, and for `upsert` the right to update on top (stricter); rows → 1,000 a batch; 5 MB → `Filling.add`, cells only (finding 4); quota `records.count` → finding 3; support session → refused at `load.start`; match field → none. Modes: `create` goes to `store.create`, `upsert` to `store.get` then `store.update` or `store.create` with the id, all with the owner's store, so the store judges each row as it judges `records.create` and `records.update`; a record the person cannot read or that is deleted ends `id_taken`, never a second record. The matrix (220) is green.
3. **Ids.** Record ids come from `newId()` in the preview or from a link of the same project; a source id is only ever a key (`i:`, `s:`, `h:`) looked up with tenant and project. Tried `B2`: the UUID of a colleague's record as source id and as reference, in two projects of two members: four new records, four links, the stored record untouched, no ledger row names it: green. Command ids are made in the hand-over and no contract answers one (grep over `api-contract`); a known one is covered by `ownWrites` and its tests in `settle-load.test.ts` (read, run).
4. **Settling without a person's rights.** It writes: ledger states, `result`/`reason`/`issues` of staged rows (codes; the field key of an import error is stored but answered nowhere: the skipped file takes codes only, examples are judged anew), links (version, hash, owner of the source), audit entries and `runChanged` with ids and numbers. `changed_during` and `record_gone` tell nothing a read of the person's own imported record would not. The sums `written` are read as the person. Nothing found.
5. **Cases 4, 5, 7, 16, 17, two people, forged events.** The isolation file is green. Tried `B3`: seven forged events (the three `records.import.*` topics for a waiting import, the import of one load under the run id of another and the reverse, unknown ids, a project id as import id) against two loads of two members at work: no commit at all, runs, ledgers and records as before: green.
6. **Empty cells, defaults, unused columns.** Read `prepareRow`, `contentHash`, `hashOf`, `outcomeOf`, `refuseUnused`, `unusedOf`. Plan, options, staging and `plan_settled` cannot change without clearing `preview_run_id`, and the commit of `load.start` asks it again under the project's lock. Tried `N1`: links without a hash, the same file again: every row is an update that keeps its default, gets its hash, and the file once more is `unchanged`: green. The hash question is finding 1.
7. **Exactly once.** Read every commit of a turn, `finishLoad`, `endLoad`, the sweep's `settleAndEnd`, `closeLoad`, `loadNotice` (dedupe key by run). A row keeps its command id and its record id through every hand-over, T06C skips a claimed id, the store refuses a taken record id, settling asks the history: I found no order of commits that writes a row twice or loses one. The existing tests of stops after each commit, two turns, turns beside sweeps and a cancel are green; `Y1` adds a right lost mid-batch. KIMP4 (slow) not run.
8. **Answers that carry a run.** `runs.get`, `runs.cancel`, `projects.get`, `projects.update`, `report.get` all leave through `runsShown`, which takes the run's own plan; the notices hold ids. `preview.get` does not go through it: finding 2.

What the eight miss, looked at: the quota (finding 3), the window of C11 (finding 5), the KPI tool (own database, no secret, skimmed), SQL text (no value of a request is put into a statement), the skipped file (every cell and name through `neutralise`).
Noted, no finding: `totals.written` is a sum of record values kept on the run; it is shown later only for a field visible now and a read rule equal to the one it was read with, as the design 5.4 says.

## Findings:

### 1. MUST. A link's hash says the record holds a value that the write dropped

Files: `packages/server/src/intake/known.ts:126-156` (`knownOf`, `hashOf`: the hash is made at the settling, with the owner's rights of that moment), `packages/server/src/intake/settle.ts:484` and `:514` (it goes on the link).

The hash is not of what was written but of what a create would hand over when the batch is settled. T06C's job reads the rights again when it writes (shared caches, up to 30 seconds old), and the store leaves a read-only field as it is without an error (permissions.md, "Hidden and read-only fields are left unchanged on save"). So when a field of the plan is read-only for the owner while the import writes and writable again when the batch is settled:

1. The turn hands a batch over with the cell (rights of now: writable; `checkPlan` passes).
2. The role makes the field read-only (or, the likelier way, the right was given less than 30 seconds ago and the worker's shared cache still holds the roles of before: any job of that person in the worker, a collect or the preview's own slice, put them there).
3. T06C writes the rows without that value. A create lacks it; an update keeps the old value. No error is named.
4. The field is writable again; the turn settles: `created`/`updated`, no issue, and the hash of the row **with** the value.
5. Every later import of the same file says `unchanged`. The value is never written, and nothing ever told the person.

Shown by `fable-load.test.ts` `A1` (create: the record has no `x_tel`, counts `created: 1`, `issues: {}`, next preview `unchanged`) and `A1b` (update: the record keeps `+468123456`, the source has `+468999999`, counts `updated: 1`, next preview `unchanged`). Up to 1,000 rows a batch, more when the window spans several batches.

When the field stays read-only until the settling, the hash is made with the dropped column and the next import repairs it; the run then ends `plan_refused`. Only the report of that batch is silent then.

Smallest repair: a hash is a claim about the record, so give none when the rights may have differed at the write. Keep the time of the hand-over in the cursor beside the batch; in `knownOf` answer `contentHash: null` for the batch when anything that decides the owner's rights (configuration version, role assignment, units and groups) changed between 30 seconds before the hand-over and the settling. A null hash costs one more write and repairs the record (`N1` shows that such a write is harmless). Comparing two samples of the rights is not enough: they are equal in `A1`. Better still, also name the dropped value on the row (`field_not_writable`): for a create the history row of that version must hold every field whose cell was handed over filled (field ids only, no value).

### 2. SHOULD. `intake.preview.get` reads the counts of an outdated preview by the plan of now

File: `packages/server/src/intake/preview-read.ts:425-426` (`readPreview`: `showsOf(plan, …)` with the project's present plan, where `runsShown` takes the plan only while it is the version the run judged).

After `plan.save`, `preview.get` still answers the newest preview (`outdated: true`) with its `totals` and `clears`, and decides what to name by the new plan: a key of the old plan that is also a visible field of the new plan's type is named, with the sum. `runs.get` of the same run names none ("nobody can tell which fields its keys mean"). The contract of `preview.get` says "No field the person cannot see now is named anywhere"; with one key in two types (`name`, `amount`) a sum made for a field hidden since stands under the other type's field. What leaks is small: the sums are of the person's own file and `written` is null.

Shown by `fable-hidden.test.ts` `P1`.

Smallest repair: in `readPreview` use `plan` for `showsOf` only when `newest.planVersion === project.planVersion`, else `null`.

### 3. SHOULD. No batch asks the quota of records

Files: `packages/server/src/intake/load-start.ts:132-135` (the one check), `packages/server/src/intake/hand-over.ts:228-245` (`judge` calls `prepareImport`, which works out `creates`, and drops the number). By reading only.

Smallest repair: in `judge`, for `mode: 'create'`, `checkQuota` with `creates` of the batch and the limits read for the turn; refused ends the run with a code of its own (`quota`), the rows before stay.

### 4. SHOULD (low). A batch may pass the 5 MB of `importStart` by its ids

File: `packages/server/src/intake/hand-over.ts:277` (`Filling.add` counts `bytesOfCells`, the values alone).

`importStart` holds the whole CSV text against `IMPORT_MAX_BYTES`. A batch counts neither the `id` cell (36 bytes a row) nor the header and the separators, so it can be about 1 % larger than any text `importStart` takes. By reading only. Repair: add the id and one byte a cell to the count.

### 5. SHOULD (low). An edit between hand-over and write is overwritten, though T06C can now refuse it

File: `packages/server/src/intake/hand-over.ts:385-386` (`take`: a line is `{ commandId, cells }`, never with `version`).

C11 accepts that an edit made between the hand-over and the row's write is overwritten on the fields the import carries and only counted (`changed_during`). The window is not always seconds: the queue `bulk` runs one job a workspace, so an export in between makes it minutes. Since the design was written T06C takes a `version` on a stored line and then updates at that version, which the store merges or refuses as `conflict`. For a project with `onChangedHere: 'skip'` the hand-over could send the version it compared, and Q40.137 would hold without the exception. By reading only; the design allows what is there.

### M1. SHOULD (low), in main, area: records quota. With the chain session (repairs 20, IMP-Q1).

## Not examined:

- Undo and what load and undo do to each other (TIMPS2, step S11).
- K1 and K2 as gates, the full verify, KIMP4 (`load-once.slow.test.ts`), KIMP5: not allowed here or too long. The attack cases and the matrix file were run alone and are green.
- The tests of the change as tests (about 17,000 lines): read only where a trial needed them (`load.test.ts`, `load-support.ts`, `run-hidden.test.ts`, the head of `intake-cases/preview.ts`, titles of five more). Whether each asserts what it says was not checked.
- `docs/contracts/permissions.md` and `records.md` in full; T06C's code beyond what the hand-over uses; the rest of TIMPS1 (`plan.ts`, `collect.ts`, `uploads.ts`, the model files).
- A restore inside a load, beyond case 18 as it stands. Two worker processes at once (the stale-cache way of finding 1 is argued, `A1` shows the flip).
- Projects of a connected source: `writeKeys` takes `read_id` as the key without the `i:` of `keyOfId`, so a reference by source id would not find it; no such project can be made in this track.
- `tools/kpi/intake-load.mjs` beyond its head; `THIRD_PARTY.md`; screens (there are none).

## Verdict:

One MUST open: finding 1. The isolation between tenants, between members and between projects, whose rights a batch is written with, the ids, the forged events and exactly-once held against everything I tried. The track should not merge before finding 1 is repaired with `A1` and `A1b` green; findings 2 to 5 are for the repairer to take or answer.
