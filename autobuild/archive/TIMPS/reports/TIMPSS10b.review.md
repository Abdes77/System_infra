# TIMPSS10b, review

The step does what the brief asks. I repaired two holes in the coordinator's rule about ended loads and added a missing test. **One scratch file of mine is left in the tree and has to be deleted before the commit** (next section).

## To delete: a scratch file of the review

`packages/server/test/intake/zz-review.test.ts` is mine: a copy of the helpers of `load.test.ts` with four probes that print. A safety check refused my `rm` of it, and I did not go round that. It passes, and typecheck, lint and check pass with it, but it proves nothing the step needs and would raise the test count by 4. Delete it: `rm packages/server/test/intake/zz-review.test.ts`.

## Found and repaired

1. **Medium, `intake/report.ts`: a second closing could spoil a report.** A sweep looks for unclosed loads before it holds the project. If somebody closed the load meanwhile and a new preview began, `closeLoad` ran again and wrote the counts of the ledger over the full ones: skipped rows and reasons were gone. `created` and `updated` stayed right. Now a load that is over and closed is left alone.
2. **Low, but on the dangerous side, `jobs/intake-sweep.ts`: counts could be too low.** 30 days after a load ended the sweep deleted the settled rows of its ledger, also while another row was still open. If the staging was gone too, the load was later closed with too few records (2 written, 0 told). It needs a load a restore ended and an import that ends 30 days later, so it is nearly out of reach, but a set-up could then be taken back over standing records. The ledger now stays until the load is closed.
3. **Test: the guard inside `closeLoad` was proved by nothing** (see "The two guards"). It has a test now.

Three tests are new in `load.test.ts`, "the counts of a load that is over"; each turns red without its guard. One line is new in `docs/DECISIONS.md`.

## The rule of the coordinator

| Case | Result |
| --- | --- |
| Both in one update, for every table of the plan | yes, `closeLoad` |
| A table not `ready` or gone; staging of a later run | the ledger is used for all tables; planted, 4 red |
| Counts too low | point 2 above; the ledger also counts `undone` and `kept` rows as written |
| Ended by a restore | tested on a run set up as `stopIntake` leaves it, not after a real restore; the restore suite passes |
| Two sweeps at once | 8 rounds, 4 with a preview beside them: one closing each time, counts right |
| A worker dies before the write | tested by the builder, for the sweep and the next preview |

Not covered: a load that ended before this step and whose ledger is gone already would be told as 0. The feature is off by default, so none is expected.

## The points the builder left

- **The two guards: both are needed.** `closeLoad` has the truth, under the lock; the search only spares useless commits. Search guard off: 2 red. The one in `closeLoad` off: all green before my test, 1 red now. Both off: 6 red.
- **A self-reference field with a default: real, reproduced, not repaired.** A firm whose parent came from a default lost it when the same file was loaded after an end without a hash; the preview named the field in `clears`. This breaks "No hash, no lost default" for such fields. It is no small repair: pass 1 leaves the link without a hash either way, so pass 2 cannot tell "never known" from "just written". If pass 2 simply asks for the hash, pass 1 gives the link one and pass 2 then clears after all. It needs a mark on the link, across `known.ts`, `settle.ts` and `rows.ts`. **It should be a step of its own before S13**; S13a may change no code and should list it in FINDINGS as open.
- **`records.csv` off and on again: 7 to 8 days, measured.** The import fails on day 7 through its own sweep and the load ends after it. A person who cancels is free at once; tested. Left as it is: the repair is to send the import's event again, which belongs to a step that may touch `jobs/records-import*.ts`.
- **KIMP7: 3 is right.** Every changing call of the person goes through `way.as`, but for the upload, whose two calls are added by hand; the test holds the whole list of 7 calls. `projects.create` comes before the file and is not counted.

## Faults planted

One at a time, each removed; the source afterwards was the one before.

| Fault | Red |
| --- | --- |
| One reference lost without a word | `load-path`, "writes exactly the rows it showed …" |
| Workflows not quiet; webhooks not quiet | the same test, each |
| Closed guard off; ledger guard off | one new test each |
| Ledger counts without `written` | 4 of `load` |
| No notice from the sweep | `load-end` and `load` |
| No default kept | `load`, at least the test for `no_access` |

`load-path.test.ts` asserts records, links, ledger, imports and history from the database, not only answers.

## Checks

- `packages/server/test/intake`, `isolation/intake`, `isolation/jobs`, `jobs/accounts` and `server-admin/test/restore/intake`: 143 files, 7,878 tests passed, exit 0. This includes the scratch file.
- `node tools/verify.mjs --only typecheck`, `lint`, `check`: exit 0 each. `check` was red once (`env-example`), for a variable in the scratch file, which I took out.
- `timps-gate.mjs owns TIMPSS10b` named only the scratch file as missing from the list. The lines below are for that; I did not run it again after writing them.
- The full verify was not run.

No protected file and no frozen contract file was changed, and no case.

Outside Owns: packages/server/src/intake/report.ts, a closed load is not closed again; `LEDGER_TOLD`
Outside Owns: packages/server/src/jobs/intake-sweep.ts, the ledger stays until its load is closed
Outside Owns: packages/server/test/intake/load.test.ts, three tests of these guards
Outside Owns: docs/DECISIONS.md, one line on both
Outside Owns: packages/server/test/intake/zz-review.test.ts, a scratch file of the review that could not be removed; to be deleted
