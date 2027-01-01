# TIMPSS08: review of the load

No way was found to write a record twice, lose one, write with a right that was gone, or reach another workspace. One real fault was repaired, one guard was made explicit and three tests were added. One weakness of an earlier step is open: a field can lose its default ("Open").

## Found and changed

| Found | How serious | Change |
| --- | --- | --- |
| The known limit, reproduced. A turn settles an older run's rows and dies before the load ends. The next turn hears `none`, and the load goes on with a preview decided without those rows. My two updates were not skipped as `changed_here`, as the report expects: they were written again and the load ended `done`. | Low to medium: no record twice (new rows end `outdated` anyway), but updates were written on an outdated decision. It needs an older ended run with rows still unsettled after the preview, which a preview normally settles. | Before any row is settled, the load keeps `earlier` in its cursor (it was `waited`, set only after a `wait`). Whoever settles the rows, the next turn ends as `outdated`. Test: "is `outdated` also when the turn that settled an older import stopped before the end". |
| The commit of a turn refused a decided end only when it differed from what the turn had read. The brief asks it to refuse whenever `endingOf(cursor)` is set. | Low: `workOnRun` never starts such a turn. | `lockAsRead` asks it itself. Test: "commits nothing of a turn that has read the end that was decided". |
| No test saw the comparison of `batch_import_id` missing. It alone tells two turns apart when a whole batch is handed over again. | Low: `handOver` would have thrown, so nothing was written twice. | Test only: "is overtaken by one that handed the same rows over again, where only the batch differs". |

Outside Owns: packages/server/src/intake/settle.ts, the new `hasEarlier` tells the load that older rows wait before any of them is settled; nothing else in it changed.

The step has no full run of its own, so there is no record to repeat. S09b's run covers these files. No protected file was changed.

## Tried against it

These were temporary tests in copies of the repository, now deleted. The load had new rows, updates and a second pass, 30 commits in all. Something happened before each commit in turn. Afterwards a new preview and load brought the rest, and I compared records, links and history rows for each command id.

| Before each of the 30 commits | Ended as |
| --- | --- |
| The process stops | 30 `done` |
| Two more turns and a second import job at once | 30 `done` |
| Its person cancels it | 30 `cancelled` |
| The right to create goes | 17 `plan_refused`, 13 `done` (too late to matter) |
| `records.csv` switched off | 22 `imports_off`, 8 `done` |
| The sweep ends it as `stalled` | 13 `stalled`, 17 `done` (an import was at work, or it was over) |
| The person leaves | 29 `no_access`, 1 `done` |
| The import is cancelled from outside | 17 `cancelled`, 13 `done` |
| A sweep that only asks | 30 `done` |

- **0 records twice, 0 lost, 0 command ids with two history rows.** The only difference was the default under "Open": 3 times after "leaves", once after `stalled`.
- 25 random storms of turns, import jobs, sweeps, forged events and cancels at once: 16 `done`, 9 `cancelled`, all right after the next load.
- The last three rows of the table ran before the repair and were not repeated. The other six rows and the storms ran on the final code.

Another workspace: `isolation/jobs.test.ts` passes. Events that name the runs and batches of B and C move nothing there, and every statement of the load names the tenant.

## Faults planted

One at a time against `load.test.ts`, all removed.

| Fault | Red |
| --- | --- |
| The whole guard off / the cursor not compared / the cancel not asked (the three to run again) | 4 / 1 / 1 |
| The batch not compared | 0, now 1 with the new test |
| The new question for the end off | 1 |
| `ENDING` lost in the `saveCursor` of a turn, as named | **0** |
| `ENDING` lost in the other `saveCursor` | **0** |
| `ENDING` lost and the guard off | 4, the same tests as the guard alone |
| One commit for the whole turn, as named (settled inside the commit that hands over) | 3, among them "between its two commits …" |
| `LOAD_MARK` lost | 37 |
| An open row given a new command id | 1 |
| New rows as `upsert` | 5 |
| The import's end read from the topic | 2 |
| `asked_at` kept | 1 |
| `settleEarlier` not asked | 3 |
| `earlier` not kept | 2 |
| The project's plan | 1 |
| Access read once a run | 2 |
| `imports_off` not asked | 1 |
| `beforeEnd` left out | 23, many only because the first failures upset later tests |

`ENDING` lost cannot turn a test red: both places save only after the guard has refused any cursor that holds it, so there is nothing to lose. The brief asks for red; this is the one named fault without it.

## The points the builder left

- **The reading back past half of the cursor.** A real load does not come near it. It takes about 29,000 pairs of money field and currency; a plan has at most 50 tables, and 50 tables with 5 money fields in 20 currencies are about 90 KB. By calculation, not by a large load. The load would still end `done`, without sums.
- **`imports_off` asked once a batch is ready.** Right: with nothing left to write, `done` is true. Switched off just after a hand-over, nothing wakes the load, and the sweep passes it by while its import counts as at work. It then stands for up to 7 days and blocks the project, unless the person cancels, which works at once.
- **Lost references in `issues`.** Right. I looked at rows whose problems the preview knew and rows that lost a reference only now: each is counted once.
- **settle.ts outside Owns.** Right: exports and narrower types only, no change of behaviour.

## Open: a default can be lost after some ends

- **What happens.** A row is written with the default of an empty cell. It is then settled without a hash: the person had left, the sweep ended the load, or `settleEarlier` settled it. The next preview calls that row an update, and an update empties the field. The record stays, its default goes.
- **How serious.** Medium. By reading the code, the preview counts it in `clears`, and the person has to confirm updates.
- **Where it belongs.** It follows from the rules of S03, S05 and S07 (C10, no hash), not from this step, so I left it. Someone has to decide it; one way is that an update keeps a field with a default while its link has no hash.

## What the next steps must know

**S09b**
- A cancel does not always end a load at once: it waits in steps of 10 seconds while the cancelled import may still write. The API must show `running` until then.
- The phases are `write` and `verify`; `done` and `total` count rows of the first pass.
- `totals.written` is null for every load that did not read back to its end.
- An end by `outdated`, `plan_refused` or `imports_off` keeps the rows written so far; a new preview brings the rest.

**S10b**
- `stalled` still sends no notice; the other ends do, but for a cancel.
- While in `intake-sweep.ts`, consider the load whose import waits with `records.csv` off (above).
- An empty cell of a field with a default meets the open point after `stalled`.

**S10**
- Compare defaults too, and expect the open point where a load ends as `stalled` or `no_access`. Mere stops did not show it.
- Stop also between the settling of older rows and the end.
- The commit `run.earlier` comes only when older rows wait.

**S13a:** `tools/test/count-baseline.json` gets 47 tests for `load.test.ts`, not 44. The builder's three deviations still need their lines in `docs/DECISIONS.md`.

## Checks, on the final code

- `pnpm test packages/server/test/intake packages/server/test/isolation/jobs.test.ts packages/server/test/jobs/accounts.test.ts`: 137 files, 7,712 tests, all passed. This holds `load.test.ts` with 47.
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0 each.
- `node autobuild/steps/timps-gate.mjs owns TIMPSS08`: ok.
- The full verify was not run (`_common.md`).

## Not tried

- A load of thousands of rows, the 20 seconds of a turn, more than 100 refused rows through the whole load (S10, S09b).
- A real process killed: stops are errors thrown at a commit.
- A real tenant restore during a load; its state is written with SQL.
- Rights changed while other server processes hold them in a cache. The load reads past the caches; T06C's job, which writes the rows, was not looked at for this.
- The builder's other faults were not planted again.

Copied files: none, so no row in `THIRD_PARTY.md`.
