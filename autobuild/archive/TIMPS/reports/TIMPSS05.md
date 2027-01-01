STATUS: DONE

# TIMPSS05 The preview procedures

`intake.preview.start` starts the job of S04. `intake.preview.get` answers its counts and twenty examples a page, each judged when asked with the rights of that moment.

This is attempt 2. No code changed since attempt 1; only this report is new. The commands under 1 to 5 ran in attempt 1, before main b7b7de539b was merged, and were not run one by one again. The full run below is of the tree after the merge.

## The full run of S02 to S05

Tenants: 6369 -> 221
Verify: exit 0 in 3409 s, 154361 tests

- The run wrote these two lines into the report of attempt 1, which the gate deleted. On the coordinator's word I copied them here by hand, although `_common.md` says never to. Before that I checked `autobuild/reports/TIMPSS05.verify.json`: `head` is HEAD (1d094b4ed6), exit, seconds, tests and tenants are those above, `changedDuring` and `failed` are empty. `timps-gate.mjs verify TIMPSS05` compared the hashes of the files with the tree and complained only of the missing line "Verify:".
- Told by the coordinator, not seen by me: the first full run, before main b7b7de539b was merged, was red: exit 1 in 4268 s, 147180 tests, one red, `packages/intake-docs/test/hostile.test.ts`, "2 million lines, drawn" (finding TIMPU2-F1). Alone it was green 3 of 3, and that main repaired its cause. The run above is the second, after the merge.
- Also from the coordinator: attempt 1 failed at the gate only because of that merge, in which `autobuild/SPEC.md` clashed while the step was open.

## Done when

**1. `pnpm test packages/server/test/intake/preview-procedures.test.ts`**: exit 0, `Tests 13 passed (13)`.
- Each refusal, in its order: "is refused in the order of the contract", "says nothing of a project that is not theirs …", "is refused before the first preview …"
- All four outcomes with `clears`, and the filters: "shows rows of all four outcomes as they will look …"
- The cursor: "gives twenty examples a page, and every row once over all pages"
- An unused column and table before and after they are settled: "names an unused column and an unused table until …"
- A foreign currency: "names a fixed currency that is not the one of the workspace"
- Rights taken away between run and answer: three tests under that heading
- Beside the brief: a preview outdated by a new plan, and rows cleared while the examples are made

**2. The gate**: `cases preview:7 preview:13 preview:16`: `timps-gate cases: ok`. `matrix preview`: `timps-gate matrix: ok`.

**3. `pnpm test packages/server/test/isolation/procedures.test.ts packages/server/test/assistant packages/server/test/billing-stage packages/api-contract`**: exit 0, `Test Files 50 passed (50)`, `Tests 2545 passed (2545)`. The first run was red: see `Outside Owns`.

**4. typecheck, lint, check** (`node tools/verify.mjs --only <name>`): exit 0 each. After typecheck and check one word was corrected in two comments; then lint and the tests of 1 ran again, both green. `owns TIMPSS05`: `timps-gate owns: ok`, run again in attempt 2.

**5. Faults planted**, one at a time against `preview-procedures.test.ts`, each taken out again, each red:

| Fault | Failed tests |
| --- | --- |
| Examples with a store that finds every record (the brief's system store) | 1 |
| `get` looks at its input before it asks whose the project is | 1 |
| `changing` left out of `start` | 1 |
| An unused table missing | 1 |
| `record_gone` of an unreadable record told apart | 1 |
| A hidden field left in the counts, the sums, the issues or the currencies (four faults) | 1 each |
| `checkPlan` left out of `start` | 1 |
| Dropped values shown | 1 |
| The preview not asked for again after the examples; an error of cleared rows let out (two faults) | 1 each |

`ownProject` moved after the first read of `start` was not planted.

Outside Owns: docs/ARCHITECTURE.md, one row for `intake.preview` in the table of section 10. `packages/api-contract/test/contract.test.ts` ("has exactly the procedures of ARCHITECTURE section 10") is red without it, and it is in this step's checks.

Deviations:
- That row in ARCHITECTURE, although `_common.md` keeps the file for S13a. The list `AWAITING_SECTION_10` of the test was no way out: it takes only procedures of the design tables of parts 14 and 15. S09b meets the same with `load.*` and `report.*`.
- `preview.start` also answers `project_closed` and `project_removing`, before `run_active`, as `collect.start` and `plan.propose` do. `_common.md` does not list them.
- An outdated preview answers its counts but no example, and `estimatedSeconds` null: the plan and the rows are not those of the run any more, and another preview may be clearing them.
- `docs/DECISIONS.md` has no new line: in attempt 1 the gate's `owner` said no. The choices stand under "For S13a".

Skipped: none

## `estimatedSeconds` is not measured

`LOAD_ROWS_PER_SECOND` in `preview-read.ts` is 28: the target of KIMP5 (100,000 records in 60 minutes), not a measurement. S10 puts the real number there.

## For S13a

DECISIONS, each as TIMPSS05:
- The filters `outcome` and `reason` go by what the run said of a row, the example by the rights of now. So a row found by `update` can read `record_gone`.
- `values` are what the source gives, by field, without what is not written. A reference is the source's own key, never a record id. Texts are cut after 500 characters, lists after 50.
- A table or reason that stands nowhere gives no examples and is no error.
- The currency of the workspace is that of its default entity, else USD, as `money.context` answers it.
- Sums and `clears` of a table the plan of now does not have are left out, since nobody can say whether the person sees those fields.
- `counts` holds `objects` only; `totals` and `noHome` stand beside it.

FINDINGS: `intake.runs.get` and `intake.projects.get` answer the counts of a preview as stored. After a field was hidden they still name its key in `clears` and `totals`, with the sum of the person's own file. Found by reading, not tested; `store.ts` and `projects.ts` are not this step's.

`tools/test/count-baseline.json`: a new file with 13 tests, three attack cases, the preview half of the matrix, and the tests that every procedure gets.

## Not tested

- The time of `preview.get` on a large project. A filter that few rows meet reads the staged rows of the table up to them, and `unusedOf` counts its cells at every call. S10 should measure both.

## Existing code (rule 14)

Nothing searched: the step is platform specific. Reused: `rowJudge`, `judgeRows`, `prepareRow`, `rowContext`, `unusedOf`, `checkPlan`, `needsOf`, `targetsFor`, `startIntakeRun`, `usageNow`, `quotaLimit`, `defaultEntity`. No screen: the brief names none.
