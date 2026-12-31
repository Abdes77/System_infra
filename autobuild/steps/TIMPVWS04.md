# TIMPVWS04 · Stopping, waiting, going on

## Outcome

A read survives what happens to long reads: crashes, waits, lost places, refusals of one object or of the whole platform. Every row is kept once, the person is told what is missing and why, and every run ends or pauses.

## Read

- autobuild/SPEC.md: Q40.338, cases CW13 to CW24 and CW40, "Decisions taken by default"
- packages/server/src/intake/connected/*.ts (S01, S03); intake/sources/run.ts (`readSlice`, `refusedWith`, `stoppedWith`); intake/sources/wait.ts
- packages/server/src/intake/collect.ts (`commitInSlice`); intake/stage.ts (`stagePage`, `endObject` answers `stale`); intake/store.ts (`IntakeConflictError`, `markStagingStale`: it makes **every** table stale, finished ones too; `moveRun`, `startCollect`: what a resume does); jobs/intake-run.ts (`workOnRun`); jobs/intake-sweep.ts (`STUCK`, the end of paused and stuck runs)
- packages/server/test/intake/connected/{kit,read.test}.ts; test/intake/sources/long.slow.test.ts whole and long.ts (`planOf`: seeded stops, counted and asserted: the pattern of KIMP20); of test/intake/sources/kit.ts only `faults` and `kitClock`

## Owns

- `intake/connected/outcome.ts` (new, pure) and `lists.ts` (new, see below); `collector.ts`, `object.ts`, `save.ts`, `guard.ts`, `claim.ts`, `ask.ts`
- `test/intake/connected/stops.test.ts` and `stops.slow.test.ts` (new), `kit.ts`; the one test of `airtable-harden.test.ts` that S03 turned round (an object that always expires): now it asks for the number of starts

## Do not change

`connected/state.ts` (frozen), `sources/**` but for the lines under "The wait of a question", `jobs/**`, `stage.ts`, `store.ts`, `collect.ts`: what they answer is given.

## Interfaces

`outcome.ts`: `type Verdict = 'pause' | 'end' | 'leave_out' | 'read_again' | 'ours'; function verdictOf(code: SliceCode, restarts: number): Verdict`.

| What happened | Verdict |
| --- | --- |
| `signed_out`, `connection_off`, `quota_spent`, `unavailable` after its 24 h | pause with the code |
| `cursor_expired`, `restarts` of the object under 3 | read again: fields first, then the object from its first page, `beginObject` empties it, the size of the stopped read kept |
| `cursor_expired`, the fourth time | pause with the code |
| `not_allowed`, `not_found`, `too_large`, `bad_answer`, `refused` | leave this object out with the code, its table `stale`; go on with the next |
| `too_many_rows`, `too_many_bytes`, from the runner or from `stagePage` | end the run with the code |

- **A run of the kind `collect` that ends**: `done` when at least one object was read (what was left out stands in `progress`); when none was, `failed` with the code of the first one left out.
- **The last commit of a run** is the job's. The answer `done` carries S03's `confirm`: with the project locked it says whether each object marked `done` still has a `ready` table; it only reads. When it says no, nothing was written and the next slice comes at once. A slice that finds nothing left to read first asks the same question in a commit of its own and puts such an object (the erasure of a person made its table `stale`) back to `waiting`, its `since` dropped, counted in its `restarts`, and reads it.
- **A failed page.** `readSlice` swallows what `onPage` throws and answers `again` with the old state, so the hook keeps the error for the caller. Told apart, in this order: the runner's signal is aborted (end the slice at once, nothing counted); `Overtaken` and `IntakeConflictError('run_ended')` (end quietly, nothing counted); the connection is not that of the binding (S03: the account asked anew, nothing counted); `TenantBusyError` (thrown on, so that the runner queues the run again); `object_stale`, also by the count of rows (read the object again; counted as a restart); a refusal of `stagePage` (above); anything else goes into a commit of its own that holds nothing of the page and, with the project locked, first reads the place again. It is exactly the one this commit tried to save (`rev` and content, compared as `stateOf` reads them): the page was saved and only the answer was lost, so the hook ends well and the read goes on. It is the one from before: `failures` goes up, and the third in a row ends the run with `internal`. Any other is `Overtaken`. The same holds for the pages of lists (`failures` of `ListPlace`) and the end of an object. A saved page sets the count to 0. 
- **Going on after a pause.** The place says `paused`; the first slice after it sets restarts, failures, idle slices and refusals to 0 and keeps the rest. Before the 24 hours count anew the vendor is asked once.
- **Waits.** `again` for at most `READ_MAX.waitSeconds`, the time itself in `notBefore`; each such slice moves the run (`run.progress`), so the sweep leaves it alone. A `Retry-After` of the vendor is already in the state of `readSlice`; for the questions see below.
- **The wait of a question.** `askSource` (`sources/run.ts`) knows the vendor's wait (`askedMs` of `question`) and drops it. The refusal of `Outcome` (`sources/define.ts`) gets an optional `waitMs`, there only when it is above 0, at most `SOURCE_LIMITS.waitMs`; at most 15 lines in both files, and nothing else of them changes. `askPage` of `ask.ts` waits the longest of our step, the pace and `waitMs`; the account question of the collector does the same. Tests `asked wait:` for a list of fields, the account question and a wait shorter than our step, which changes nothing.

**lists.ts**, the seam S05a and S05b build on; its signature is fixed here:

```ts
export interface ListPage<T> { number: number; items: readonly T[]; notices: readonly SourceNotice[]; last: boolean }
/** Runs inside the commit of the page, after its checks (rev, connection) and before the place is saved; what it writes and the new place stand or fall together. */
export type OnListPage<T> = (tx: TenantWriteTx, page: ListPage<T>) => Promise<number>; // how many of the items it kept
/** Reads on from `at` until the list or the slice ends. Each page: `askPage`, then one commit of save.ts with `onPage`, its number added to `progress.lists[what].items` (not for `fields`), and the new `ListPlace` (`seq` = the next number). More than `maxItems` (default `READ_MAX.listItems`): that page is saved and the list ends with `too_many_items`. */
export async function readList<K extends 'fields' | ListKind>(slice: ConnectedSlice, what: K, query: QueryOf<K>, at: ListPlace | ObjectPlace, onPage: OnListPage<ItemOf<K>>, options?: { maxItems?: number }):
  Promise<{ state: 'done' } | { state: 'again'; afterSeconds: number } | { state: 'stopped'; code: SourceErrorCode | 'too_many_items' }>;
/** The next list of this run, or null. Null here for every source; the collector asks before the objects and after them. */
export function nextList(source: IntakeSource, progress: ReadProgress): Exclude<ListKind, 'objects'> | null;
/** What becomes of a page of such a list; here it throws for each kind, S05a fills it in. */
export function onListPage(kind: Exclude<ListKind, 'objects'>, at: { projectId: string; runId: string }): OnListPage<unknown>;
```

- `ConnectedSlice` (open source, tenant handle, clock, budget, run, project, state) is exported by `collector.ts`. `readList` starts a list again after `cursor_expired` from page 1 with `items` 0, three times at most; pages of the first try beyond the last one of the second are deleted with the last page (S03's rule). `object.ts` uses it for the fields; a list of fields that cannot be read is judged as its object is; the code of any other list goes into `progress.lists`, and the collector goes on.

**KIMP20** (`stops.slow.test.ts`, title `CW13: KIMP20: 100 stops …`): the sample source changed to 25 objects of 1,000 rows in pages of 100 (25,000 rows, 250 pages), read by the job with 100 stops of a fixed seed, 20 at each of the five places: before the call, after the page, in the commit, after the commit, between two objects; at most one for a page. Asserted: 25,000 rows, 0 missing, 0 repeated, 100 stops that really happened, 20 of each kind. It aims at about a minute: save time in the test's own overhead, never in rows, pages or stops. It writes `.tmp/intake-connected/KIMP20-stops.json`: `{ stops, byPlace: { "<place as above>": n }, expected, kept, repeated, seed, seconds }`.

## Working on this machine

- 4 processors, 15 GB, one PostgreSQL for all worktrees (`pg_ctlcluster 16 main start` first). **Tests run only through the gate**, which waits until no other test run
  is at work: `node autobuild/steps/timpvw-gate.mjs tests [--slow] <files or folders, comma between> 1`; other commands that test: `node autobuild/steps/timpvw-gate.mjs locked <command>`. When it says that nothing was run,
  start it again. Never `pnpm test` by hand, never `--project`. No foreground command over ten minutes: start it detached and read its log. A script you write to measure ends within about a minute.
- Format with `pnpm exec biome check --write <paths>`. `node autobuild/steps/timpvw-gate.mjs static` runs typecheck, lint and check. **While a whole run is at work** (`/tmp/timpvw-<group>-verify.log` without a last line `exit <n>`) no tests, typecheck, lint or `static` beside it: its time tests go red.
- **No whole run.** Neither builder nor reviewer starts `pnpm verify`: the track session does, on the commit that holds this step with TIMPVWS05c.
- Lines for `docs/DECISIONS.md` go into a section of their own, "## Final build, track TIMPVW", before the last section of the file, never at its end; each line begins with the step's id.
- A test that changes something process-wide (environment, a registry, module mocks) undoes it at its end. Never touch `tools/test/count-baseline.json`. Never weaken a test or a check.
- Only the fakes: no live account, no real address, no secret. The repository is public: comments and reports describe no attack step by step.
- The report `autobuild/reports/TIMPVWS04.md` has `Rule 14:` (what of this repository was looked for and used), `Deviations:` and `Skipped:` ("none" is an answer).
- **Reviewer:** for each refusal take its check out once, see its test fail, put it back. After a change: the tests of "Done when" and `static`; the review names every file changed.

## Done when

- `stops.test.ts` passes, each of CW14 to CW24 and CW40 in at least one title, CW19 three times: for the object being read, for one finished earlier, and `CW19: between the last page and the end`; `CW17: the answer of a commit is lost` beside CW17 itself; `verdict: <code>` through the job for each of the 13 codes of the table; `list hook:` a made-up list saved over two slices, one whose hook throws (neither the page nor the place is kept), and one over a small `maxItems` (`items` is the sum of what the hook answered, its last page is saved, `too_many_items`)
- `stops.slow.test.ts` passes with `ERP_SLOW_TESTS=1` (the gate's `tests --slow`), and `figures KIMP20-stops` ends well; the report has `KIMP20:` with rows, stops by place and seconds
- For CW15 and CW24 the clock is made up; no test waits really. Tests that count calls, slices or commits use the sample source or count one operation by name, since S05a adds lists to the other sources
- The tests of S01 and S03 pass unchanged but for what the table changes, named in the report
- `static` exits 0

## Out of scope

Runs of the kind `changes` (S04a); saving pipelines, users and files (S05a); the sources themselves.
