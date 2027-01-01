# TIMPVWS04a · What changed

## Outcome

The collector can read only what changed since the last complete read of the same account, and says which ids the vendor called deleted, never more than it knows. Nobody starts such a run yet (TIMPD will); a test calls the collector with one.

## Read

- autobuild/SPEC.md: Q40.340, cases CW25 to CW30 and CW41, the rows of TIMPVM and TIMPD under "Handed to this track"
- docs/design/part-40-changes.md: the end of 4.3 ("What TIMPVW's collector gets from TIMPD"), D12, D14
- packages/server/src/intake/connected/*.ts; intake/sources/define.ts (`ReadQuery.since`, `SourcePage.deleted`, `SourceObject.changes`); intake/stage.ts (`addSourceInfo`, `stagePage`, `SIZE`, `rowBytes`); jobs/intake-sweep.ts (`marksOf`)
- The heads of intake/sources/{google_contacts,microsoft_contacts}.ts; autobuild/handoff/TIMPVM/NOTICES.md ("changes_not_kept", "too_many_folders", "default_folder_unknown")
- packages/server/test/intake/connected/{kit.ts,read.test.ts}; the exported fakes of Google and Microsoft contacts, Pipedrive and Jobber

## Owns

- `intake/connected/{from,gone}.ts` (new); `collector.ts`, `object.ts`, `save.ts`, `outcome.ts`; `test/intake/connected/changes.test.ts` (new), `kit.ts`

- One assertion of `test/intake/connected/stops.test.ts` (the track session, 1 January 2027, after the first attempt): "CW19: a `since` that was kept goes with the table" asked for no `since` at all, which held only
  while nothing kept one. It now asks for what its title says: the planted one is gone and what stands is that of the second read. Assert the account **and** a time that is not the planted one. At most 10 lines, no other test of the file. The
  work of the first attempt is in the working tree and was reported as done but for this: read autobuild/reports/TIMPVWS04a.md, go on from it, do not build it again.

## Do not change

`connected/lists.ts` and `state.ts` (S05a works in the first at the same time); `RUN_JOBS`, `runAtWork`, the jobs and the procedures: no way to start a run of changes is built here.

## Interfaces

```ts
// from.ts: the one place TIMPD replaces
export type Mode = 'whole' | 'changed';
export async function readFrom(db: TenantDb, project: IntakeProject, run: IntakeRun): Promise<ReadonlyMap<string, { mode: Mode; since: Since | null }>>;
// gone.ts, the first two in the commit of the page
export async function noteGone(tx: TenantWriteTx, at: { projectId: string; runId: string; object: string; seq: number }, ids: readonly string[]): Promise<{ kept: number; full: boolean }>;
export async function notGone(tx: TenantWriteTx, at: { projectId: string; runId: string; object: string }, ids: readonly string[]): Promise<number>;
export async function goneOf(tx: TenantTx, runId: string, object: string): Promise<ReadonlySet<string> | null>;
```

- **From where.** A run of the kind `collect` reads everything. One of the kind `changes` takes for each object `since` of the newest run of the project that is `done` and kept one for it, read with `sinceOf` (the sweep cuts a run down to its marks after 30 days, and those must still be found), only when its account has an id and equals the one of now. No `since`: whole. The place keeps `from` for the whole read of the object; it is not looked up again.
- **What is kept for the next time**, at the end of each object that is `done`, in both kinds of run: `at` = the start of **this** read of the object, whole or of changes (its first page, not the run's) less five minutes, the mark of the last page, the account. Not kept, so that the next read is whole: when the account has no id (another person may have signed in since), with the notice `changes_not_kept`, with `too_many_folders`, when `keepSince` refuses it (notice `mark_not_kept`), and for a read without a row that has both `default_folder_unknown` and `changes_not_kept`.
- **Staging in a read of changes** begins every object empty. `since` and `mark`: what comes is staged. `full` with a `since`: a row whose `changedAt` is before `since.at` is not staged and counts as read; one without a time is staged. `onRows` gets all rows of the page, the unstaged too.
- **Restart as a whole read.** In a read of changes `cursor_expired` and the notice `changes_not_kept` start the object again with `from` null, counted with the restarts of S04.
- **Gone.** Kept as pages of the kind `deleted` with this run's id, an id once. The later one counts: a row takes the id out of the list, a deletion takes a staged row out of the table with its rows and bytes (`intake_objects`; `staged` of the place goes down with it). In one page the row counts. More than `READ_MAX.gone`: no more are kept, the notice `deleted_not_kept`, and none of this object may be believed. Numbers in `ObjectProgress.gone`.
- **Every new start of an object**, for whatever reason, removes its pages `deleted` of this run in the commit that starts it, and sets `gone` to 0.
- **Believed only after `done`.** `goneOf` answers null unless that object is `done` in that run and has none of `too_many_folders`, `deleted_not_kept` or `list_may_be_short`. TIMPD uses it. Nothing here deletes a record.

## Working on this machine

- 4 processors, 15 GB, one PostgreSQL for all worktrees (`pg_ctlcluster 16 main start` first). **Tests run only through the gate**, which waits until no other test run
  is at work: `node autobuild/steps/timpvw-gate.mjs tests [--slow] <files or folders, comma between> 1`; other commands that test: `node autobuild/steps/timpvw-gate.mjs locked <command>`. When it says that nothing was run,
  start it again. Never `pnpm test` by hand, never `--project`. No foreground command over ten minutes: start it detached and read its log. A script you write to measure ends within about a minute.
- Format with `pnpm exec biome check --write <paths>`. `node autobuild/steps/timpvw-gate.mjs static` runs typecheck, lint and check. **While a whole run is at work** (`/tmp/timpvw-<group>-verify.log` without a last line `exit <n>`) no tests, typecheck, lint or `static` beside it: its time tests go red.
- **No whole run.** Neither builder nor reviewer starts `pnpm verify`: the track session does, on the commit that holds this step with TIMPVWS05a.
- Lines for `docs/DECISIONS.md` go into a section of their own, "## Final build, track TIMPVW", before the last section of the file, never at its end; each line begins with the step's id.
- A test that changes something process-wide (environment, a registry, module mocks) undoes it at its end. Never touch `tools/test/count-baseline.json`. Never weaken a test or a check.
- Only the fakes: no live account, no real address, no secret. The repository is public: comments and reports describe no attack step by step.
- The report `autobuild/reports/TIMPVWS04a.md` has `Rule 14:` (what of this repository was looked for and used), `Deviations:` and `Skipped:` ("none" is an answer).
- **Reviewer:** for each refusal take its check out once, see its test fail, put it back. After a change: the tests of "Done when" and `static`; the review names every file changed.

## Done when

- `changes.test.ts` passes, each of CW25 to CW30 and CW41 in a title; CW25 to CW27 over at least one source for each way of telling changes, with `since:`, `mark:` and `full:` in the titles; `twice in a row:` two reads of changes, the second from the start of the first; `swept:` a read of changes after `marksOf` cut the run before it
- `said nothing:` (the case of Microsoft above); `kind changes:` (the exported collector is called with a run row of that kind and saves as for `collect`)
- A person moved between two folders of the Outlook fake comes as a row; one deleted during the read does not
- `20 stops:` seeded, in a read of changes, give the same rows and the same deleted ids as none
- `static` exits 0

## Out of scope

Starting runs of changes, the watch, the gate for many deletions, comparing a whole read with the records here (TIMPD).

## Note for the reviewer

Try to make `goneOf` name a living person: a stop between the deletion and the later row; a restart as a whole read that leaves old `deleted` pages behind; another account; the limit of 250,000 reached on the last page; a notice that arrives after `done`; two runs at once. Then try to make a change be missed: the time kept is too late, or that of another run.
