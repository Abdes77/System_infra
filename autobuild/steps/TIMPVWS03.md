# TIMPVWS03 · Reading a connected project

## Outcome

`intake.collect` reads a connected project to its end: for each chosen object its fields, then its rows into staging, one read at a time per connection, as the owner of the project and only as long as that person, the keys, the connection and its sign-in are what they were. Whatever goes wrong ends in a pause with a code; the finer rules come in S04.

## Read

- autobuild/SPEC.md: Q40.337, Q40.339, cases CW1 to CW12, CW38 and CW39, "Decisions taken by default"
- packages/server/src/intake/connected/{state,ask,reader}.ts (S01); intake/sources/run.ts from `openSource` and from `readSlice` to its end; sources/cells.ts (`joinFields`, `uniqueColumns`)
- packages/server/src/jobs/{intake-collect,intake-run}.ts whole (`hasEnded`, `moving`); intake/collect.ts lines 60 to 130; intake/stage.ts from `beginObject` to the end (`beginObject` commits by itself and knows neither our place nor the signal); intake/store.ts (`saveProgress`, `saveCursor`, `moveRun`, `touchStaging`, `runAtWork`)
- packages/server/src/connectors/{store,registry}.ts (`readConnection`, `lockConnection`, `connectionPin`, `hostOf`), connectors/oauth/store.ts lines 230 to 320 (`connected_at` changes at a sign-in, not at a refresh); jobs/connections-oauth-refresh.ts line 137 (how a job reads the workspace's features); jobs/intake-sweep.ts (`STUCK`)
- packages/server/test/intake/{support.ts,collect-job.test.ts}; of test/intake/sources/kit.ts only `startSource`, `StartedSource`, `kitClock`, `faults`, `recordsOf`; fakes/sample.ts from line 867 (`sampleWith`); long.ts from `longRead`; the tests named `known gap:` in airtable-harden.test.ts (lines about 1159 and 1881) and airtable-signin-harden.test.ts (G6)

## Owns

- `intake/connected/{collector,guard,claim,object,save,index}.ts` (new); `jobs/intake-collect.ts`; one member in `CollectSlice` and one in `CollectAnswer` of `intake/collect.ts`, whose lines about line 30 and from `failSource` on are track TIMPU's: stay away from them, move and format nothing
- `test/intake/connected/{kit.ts,read.test.ts}` (new); the three `known gap:` tests that wait for a caller of `readSlice`; `collect-job.test.ts` only where it says that nobody reads the kind `connector`

## Do not change

`connected/state.ts` and `reader.ts` (frozen: a missing member is `STATUS: BLOCKED`); `sources/run.ts`, `stage.ts`, `store.ts`, `jobs/intake-run.ts`, `jobs/intake-sweep.ts`, `intake/jobs.ts`; files of S02 (`connected/projects.ts`, procedures, contract, isolation) and S05 (profiles, `propose.ts`, apps), built at the same time.

## Interfaces

- `CollectSlice` gets `owner: Recipient`; `jobs/intake-collect.ts` hands it on (it ignores `_owner` today) and imports `../intake/connected/index.ts`, which registers the collector: `registerCollector('connector', connectedCollector())`.
- `CollectAnswer` gets `{ state: 'done'; confirm?: (tx: TenantWriteTx) => Promise<boolean> }`. With it the job ends the run by its own `ctx.commit` of `moving(ctx, run, 'run.end', { state: 'done' })`, whose `apply` first locks the project's row (`for update`, the lock of `markStagingStale`), then asks `confirm`, then moves the run. False: a private error rolls it all back, the event stays open, and the job answers `again` after 0 s. Without `confirm` it is `endRun` as today. `jobs/intake-run.ts` is not changed. S04 fills it in; here a made-up collector proves it.
- `connectedCollector(options?: { clock?: SliceClock; budgetMs?: number; onRows?: OnRows }): Collector`. `budgetMs` is 15,000 (`CONNECTED_SLICE_MS`), counted from the start of the slice with everything in it; `sliceMs` of the job is not used. `onRows(tx, { object, page })` is called in the commit of a page and does nothing here (TIMPD puts its `markSeen` there).
- `readSlice(` is called in `connected/object.ts` alone.
- `kit.ts`: `connectedProject(started: StartedSource, { objects, params })` → `{ projectId, start(): runId, slice(runId): …, run(runId, { stopAt? }): …, staged(object), place(runId) }` with the clock of the source kit; S04 to S06 use it.

**A slice**, in this order:

1. `stateOf`. A read that waits (`notBefore`) answers `again` with at most `READ_MAX.waitSeconds`, without a call.
2. **The person** (`guard.ts`): `owner.access.grants['config.edit.workflows']`, else `stopped` `no_access`. The features read now for this workspace go into `openSource`; its refusal pauses the run.
3. **The place on the connection** (`claim.ts`), one commit under an advisory lock for tenant and connection. `readerOf` names another run: this one goes on only when its own claim is alive (it moved within two hours) and earlier by `claimedAt`, then run id; else it **gives its own claim back in the same commit** and answers `again` without a call: after 60 s, doubled each time (`waits`), or later, when the other's `notBefore` is over, never more than 900 s. Nobody else: `claimedAt` is set (anew when it had stood still), `waits` 0. A pause and an end give it back in their own commit.
4. **The connection**: connector and host as in `binding` (`connection_off` when not); **the account** (`askAccount`), not older than 60 s at the first page of a slice and asked anew whenever pin or `connected_at` differ from `binding`: another id, or an id where there was none, pauses with `connection_off`. The first slice writes `binding`, with `connected_at` as read **before** the account was asked, before the first page; when `source_config.account` is null it is saved there too, and when it is another account than the choice was made with, the run pauses.
5. **The next work**: at the start of a run every table that is not chosen becomes `stale`, in the first commit. Then for each object in `order`: fields page by page (`askPage`), joined by `joinFields`, a blank name made `''` before, so that the saved columns are those `beginObject` answers (a property test over names proves it), saved with `addSourceInfo(kind 'fields')`; `beginObject({ empty: true })` until `done`; `readSlice` with `limits` of the workspace; `endObject`.
6. **A page** (`save.ts`, used by every write of this folder): `stagePage`, `onRows`, `saveProgress`, `saveCursor` in one `commitInSlice`; the end of an object (`endObject` takes the caller's `tx`) with its place likewise. In it the project's row is locked first and `rev` in the database must be the one this slice read. A commit that writes rows, ends an object or saves a page of a list also asks, under `lockConnection(tx, id, 'key share')` status, connector, host, pin and `connected_at` must be those of `binding`; a pause, a claim, a count and `binding` itself are saved without that question. Another `rev`: `Overtaken`. Another connection: nothing of the page is written, `checkedAt` is forgotten, and the next page comes only after the account was asked anew.

- **After a new sign-in** (`connected_at` or pin differ, the account asked anew):
  - the same id: `binding` is written anew and the read goes on from its place; after another pin the object under way starts again from its fields (CW9);
  - no id, before and now: nobody can say whether it is the same person, so nothing read before may stay beside what comes now. In the commit that writes `binding`: every table of the project `stale`, its `intake_source_info` deleted, every object of the run `waiting` with its numbers, notices and `since` gone, `lists` empty, `found` empty, `now` null; when nobody chose, `order` too. It counts as no restart: only a person signs in.
  - For the same reason the first commit of a run whose account has no id makes **every** table `stale`, not only those not chosen.
- **Beside our commit.** Only `beginObject` commits by itself: before it the signal is looked at and `rev` read again. A table can be emptied meanwhile by a second job of this run or by an erasure. So in the commit of a page and of the end of an object, with the project locked and **before** `stagePage` or `endObject` is called, `state` and `rows` of the table are read from `tenant.intake_objects`: a state other than `staging`, or `rows` other than `staged`, is `object_stale`, and the object is read again. After `stagePage` `staged` is the number it answered; ids that came twice add nothing to it.
- **`Overtaken`** leaves the collector as `IntakeConflictError('run_ended')`, which `workOnRun` ends quietly: any other error is a failed attempt, and `again` would keep a second chain alive.
- **Lists.** With the last page of a list every stored page with a higher number is deleted, of whatever run.
- The end of a run: `done` when each object is `done`; no object chosen is `stopped` `nothing_chosen`. Every other end of `readSlice` pauses with its code. A slice that got no page, no wait and no refusal counts in `idle`; the 20th pauses as `unavailable`.
- Rows handed on against rows staged: a difference is the notice `rows_repeated` with the number. Entries, events and logs hold ids, numbers and codes only.

## Working on this machine

- 4 processors, 15 GB, one PostgreSQL for all worktrees (`pg_ctlcluster 16 main start` first). **Tests run only through the gate**, which waits until no other test run
  is at work: `node autobuild/steps/timpvw-gate.mjs tests [--slow] <files or folders, comma between> 1`; other commands that test: `node autobuild/steps/timpvw-gate.mjs locked <command>`. When it says that nothing was run,
  start it again. Never `pnpm test` by hand, never `--project`. No foreground command over ten minutes: start it detached and read its log. A script you write to measure ends within about a minute.
- Format with `pnpm exec biome check --write <paths>`. `node autobuild/steps/timpvw-gate.mjs static` runs typecheck, lint and check; it may run beside tests.
- **No whole run.** Neither builder nor reviewer starts `pnpm verify`: the track session does, on the commit that holds this step with TIMPVWS02, TIMPVWS05, TIMPVWS05c.
- Lines for `docs/DECISIONS.md` go into a section of their own, "## Final build, track TIMPVW", before the last section of the file, never at its end; each line begins with the step's id.
- A test that changes something process-wide (environment, a registry, module mocks) undoes it at its end. Never touch `tools/test/count-baseline.json`. Never weaken a test or a check.
- Only the fakes: no live account, no real address, no secret. The repository is public: comments and reports describe no attack step by step.
- The report `autobuild/reports/TIMPVWS03.md` has `Rule 14:` (what of this repository was looked for and used), `Deviations:` and `Skipped:` ("none" is an answer).
- **Reviewer:** for each refusal take its check out once, see its test fail, put it back. After a change: the tests of "Done when" and `static`; the review names every file changed.

## Done when

- `test/intake/connected/read.test.ts` passes, each of CW1 to CW12, CW38 and CW39 in the title of at least one test (`CW4: …`), on the sample source or the fake Pipedrive; CW4 also sees the second event done and the run still `running`; CW5: a wait of an hour makes at most 16 commits; CW12 also that no object is read again; CW38 with pages of the same size in both jobs; CW39 three times: another account, the same account (it goes on from its place), a source without an account id (an object finished before is read again, no row of the earlier sign-in stays)
- The three `known gap:` tests are turned round (their names lose `known gap`): they expect `intake/connected/object.ts` as the only caller of `readSlice` and prove by the collector what they ask for: the start of an object that always expires **ends in a pause** (no number of starts: S04 brings the count and owns that test then), one object of a connection at a time, a second account reads nothing
- The other tests of the gate's command pass; `collect.ts` has at most 8 added lines
- `confirm:` through the job with a made-up collector: false (nothing written, the event still open, `again` at once), then true. Tests that count calls, slices or commits use the sample source or count one operation by name: later steps add lists to the other sources
- `static` exits 0

## Out of scope

Restarts, failed pages and one object against all (S04), changes (S04a), pipelines, users and files (S05a), default objects (S05b).

## Note for the reviewer

Isolation and permissions; you have not seen the work. Look for a write outside the commit of the page, a call before the checks of the slice, `ctx.commit` before the last write, two runs that wait for each other, and a way for rows of two accounts to stand in one table.
