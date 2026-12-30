# Review of TIMPSS08b: How a load ends

No error found in the code of the step; no source file was changed. Five test cases were added to `packages/server/test/intake/load-end.test.ts`, for guards no test saw. No frozen contract file and no protected file changed.

## Found

| What | How serious | What I did |
| --- | --- | --- |
| `endInternal` takes the end that was decided before (`ENDING`) and reads the run anew. Removing either left all 78 tests green, so an end `no_access` or `outdated` could have become `internal` unseen. | Missing test | Two cases: "its end fails on the last attempt …", "the turn decides on an end and fails after it …". The first also proves what the builder had only read: when `finishLoad` itself fails on the last attempt, the run stays active and unsettled, and the next turn ends it. |
| The sweep asks once more, with the project locked, whether the run is still due before it ends it. Removing that left all tests green, so a load a person cancels meanwhile could have ended `stalled`. | Missing test | Case "a load somebody cancels while the sweep settles it …" |
| No test ran the ends against each other. | Missing test | Case "turns, sweeps and a cancel at once …": three turns, two sweeps and a cancel together, five rounds. No error, 1 row written and 2 refused by the settling entries, 1 link, one `intake.run.end`. |
| The codes of a failed import were written with SQL, but for `expired`. | Weak proof | Case "an import T06C itself ended …": T06C's real job ends with `no_access` and `rows_missing`. `forbidden`, `not_found`, `restored`, an unknown code and none are still written with SQL. |

## Faults planted

One at a time, each removed again. Named by the test that saw it.

| Fault | Seen by |
| --- | --- |
| Brief: the end not settled | "a person who cancels a load that is ending …" and many more |
| Brief: the import left at work after a cancel | "cancelled by its person while the import writes …" |
| Brief: `beforeEnd` not called for `internal` | "the last attempt failed …" (both), "is not lost by a wait …" |
| Brief: ended while `settleRun` says `done: false` | "cancelled by its person …" |
| Brief: F7's question left out, at the end of the run | sweep.test.ts "a paused load is left …", "a run somebody asked to end …" |
| Brief: F7's question left out, at the staging | sweep.test.ts "nor goes the staging …" |
| Brief: asked again while its import runs | "an import its own sweep ended …", "while their import is at work …" |
| The sweep ends without settling; takes a wait for settled; does not mark the end | "ends one as `stalled` only when …", "a turn that comes while the sweep waits …" |
| `beforeEnd` not called for a cancel, for `no_access` | "cancelled …", "the person is no member any more …" |
| A run not found by its import, or by the wrong kind | "the import failed with …", closed-account.test.ts "a load whose import ended just before …" |
| A paused load ends on the spot at a cancel | "cancelled while paused …" |
| The decided end not kept, or not followed by the next turn | "the last attempt failed and the import is at work …" |
| The three guards of the table above | green before; red with the new cases |

## The points the builder left

- **The helper outside its Owns** (`load-support.ts`): right. Three files need it; it uses `handOver` and T06C's real job.
- **The end in the cursor (`ENDING`)**: needed. Without it the import we cancelled ourselves turns `internal` or `no_access` into `cancelled`. It is written under the locks of the project and the run, in the commit that cancels the import.
- **Ends without a notice**: true, and not this step's work; see S08 and S09 below.
- **The lost membership is a stand-in**: still so. It answers null, as `recipientAccess` does for somebody who left; removing a real member was not tried.
- **The wait on the last attempt**: holds, shown through the real runner.

## Read and found right

- **Races.** Every writer locks the project first, then the run. The import is cancelled by the id read under that lock. A slice the runner cut off can commit neither the mark nor the end. A row is settled only while it is `open` or `handed`, so two settlers at once change nothing twice.
- **Rights and isolation.** `loadOfImport` names the tenant and the kind; an ordinary import, another workspace or a forged id finds nothing. A cancel still asks whose project it is. Audit entries hold ids, codes and numbers.
- **Other jobs.** Without `beforeEnd`, collect, propose and preview end as before.

## What S08 must know

- `finishLoad` answers only `'end'`, not which end holds. The sweep or an earlier turn may have decided on another. Before the job ends the run itself, read the run anew and take `endingOf(cursor)` when it is not null. `workOnRun` does this at the start of a slice, not for the ends inside `work`.
- The commit that hands a batch over must refuse when `endingOf(cursor)` is not null, asked with the run locked. Nothing does this yet. Without it a slice that was cut off can hand over rows after the settling.
- `saveCursor` replaces the whole cursor: carry `ENDING` along, as `LOAD_MARK`.
- Leave room in the cursor. Near its 1 MB neither `finishLoad` nor the sweep could add `ENDING`; the load could not end, and the error would stop the workspace's sweep each day.
- `settleRun` says `done: true` while an import is at work, and does not count rows without an import while the run is active. Always end through `finishLoad`. The passes 3 and 4, once built, need their own answer for such rows.
- A paused load that is cancelled goes back to `queued` and waits for the job. Until `intake.load` is registered only the sweep ends it.

## What S08 and S09 must know of the notice

- For a cancel, `no_access` and `internal` S08 can end the run inside its `beforeEnd`, with the notice in that commit, and answer `'end'`.
- `stalled` is ended by the sweep and `restored` by the restore: neither has a place for a notice. Q40.141 asks for one notice a run, so S09 or S08 has to decide on these two. `intake-sweep.ts` is in neither's Owns.

## Checks

- `pnpm test packages/server/test/intake packages/server-admin/test/restore/intake.test.ts packages/server/test/isolation/jobs.test.ts packages/server/test/jobs/accounts.test.ts`: 134 files, 7,628 tests, all passed.
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0 each.
- `node autobuild/steps/timps-gate.mjs owns TIMPSS08b` and `report TIMPSS08b "F7:"`: ok.
- The full verify was not run (`_common.md`).

## Not checked

- The real turn of `intake.load`: it does not exist yet, the tests use a stand-in.
- A real tenant restore with a load at work: the state it leaves is written with SQL.
- How long the new question of the staging sweep (`ALL_SETTLED`) takes on a large ledger. It has no index of its own and reads the ledger of the project's runs at each commit.

Copied files: none, so no row in `THIRD_PARTY.md`.
