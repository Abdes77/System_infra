# TIMPSS05 review: The preview procedures

No fault found in the code. One gap in the tests closed. No protected path, attack case or frozen contract file was changed, and no file was copied from elsewhere.

Changed after the full verify: packages/server/test/intake/preview-procedures.test.ts
Rerun: `pnpm test packages/server/test/intake/preview-procedures.test.ts` 14 passed; `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` exit 0 each; `timps-gate.mjs owns TIMPSS05` ok

## Found and changed

1. **Low, a missing test.** Nothing tested a person who lost the whole record type after the run. `showsOf` could then name every field of that table in counts, sums and currencies with all tests green. The code does it right. New test: "names no field of a table whose type is not theirs any more". It is red with that fault.

## The points the builder left

- **The row in docs/ARCHITECTURE.md: right.** `packages/api-contract/test/contract.test.ts`, which is in this step's checks, compares the contract with section 10. The row agrees with the code. `_common.md` still tells S09b the opposite.
- **`estimatedSeconds`: acceptable.** One named constant, as the brief asks, called a target and not a measurement in the code and the report. S10 has to replace it.
- **`runs.get` and `projects.get` name fields hidden since the run: real.** I hid two fields after a preview and called both. Both still answered the keys in `counts.objects[…].clears` and `counts.totals`, and the sum of the money field. The same after the whole type was taken away.
  - Where: `runView` in `packages/server/src/intake/store.ts` answers `run.counts` as stored. `runs.get`, `runs.cancel` and `projectOut` (`projects.get`, `projects.update`) in `packages/server/src/procedures/intake/projects.ts` use it.
  - **Now: low.** Only the owner of the project gets it. The keys are those of their own plan, which `intake.plan.get` answers too, and the sum is of their own file. No value of a record is in it.
  - **From S09 on: high, unless it is repaired first.** S09 fills `totals[].written` with sums read from records. The same path would then answer the sum of stored values of a field the person may no longer see. S09 decides with the rights at the time of the run only.
  - Not repaired here: `store.ts` and `projects.ts` are not this step's. The repair is to filter `clears` and `totals` in those answers with the rights of now, as `shownObjects` and `showsOf` of `preview-read.ts` do. It belongs in S09 or S09b, before `written` is filled; S12a, where the test is planned, comes later. `report.get` of S09b answers a `RunView` too and needs the same.

## Faults planted

One at a time against `preview-procedures.test.ts`, each removed again. The brief's, all red:

| Fault | The test that saw it |
| --- | --- |
| Examples built with a store that finds every record | "says the same of a record that is gone …" |
| `ownProject` asked after a first read, in `start` (not planted by the builder) | "says nothing of a project that is not theirs …" |
| The same in `get` | "is refused before the first preview …" |
| `changing` left out | "is refused in the order of the contract" |
| An unused table missing | "names an unused column and an unused table …" |
| `record_gone` of an unreadable record told apart from a deleted one | "says the same of a record that is gone …" |

My own, red: a hidden field left in the issues, the sums, the counted `clears` or the currencies; the cursor taking its last row again; the filter `reason` ignored; a NUL let through; the errors of `checkPlan` ignored; a run that is not `done` answered; updates counted in the quota; `outdated` always false; the event of the job missing; and, with the new test, the fields of a lost type.

Two stayed green because they change nothing: the check for locked fields in `valuesOf` and the filter on the `clears` of an example. `prepareRow` already leaves such fields out; both are a second guard.

## Checked

- By reading: `preview-read.ts`, the contract and the procedures against the brief, `_common.md` and the design, and against `preview.ts`, `rows.ts`, `targets.ts`, `unused.ts`, `store.ts` and the job. Every query names the workspace and the project, and values are parameters. Whose the project is, is asked first in both procedures, and in `start` again with the project locked. The audit entry and events hold ids and numbers.
- By calling `preview.get` after rights changed: fields hidden, the type gone, only `create` left, the type a reference leads to gone. No hidden field, record id or stored value was in an answer.
- Before my change, all exit 0: the step's tests (13), `timps-gate.mjs cases preview:7 preview:13 preview:16`, `matrix preview`, `owns`, `verify`, the suites of "Done when" 3 (52 files, 2605 tests), typecheck, lint, check.

## Left as it is

- **Low, no leak.** `readPreview` reads the plan just before it reads the newest preview. If a new plan were saved and its whole preview ended between those two reads, one answer would show examples by the older plan. The next call is right. I found this by reading and did not reproduce it.

## Not checked

- `pnpm verify` as a whole: not for a reviewer. The builder's record was compared with the tree by `timps-gate.mjs verify` before my change only.
- The time of `preview.get` on a large project. `unusedOf` counts its cells on every page; S10 should measure it.

For S13a: `tools/test/count-baseline.json` has to count 14 tests for the new file, not 13.
