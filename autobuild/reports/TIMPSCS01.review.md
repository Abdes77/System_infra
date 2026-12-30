# Review of TIMPSCS01: what the plan tells and takes; the lists of codes; the attack cases first

One problem found and corrected. No frozen contract file was changed by the step or by this review.

## Found and corrected

1. **Medium, correctness. "Another try" of a table that was left out whole could not be answered.** When one save takes a table out with `open: [type_unknown]` and `checked: [{ table, column: null }]`, the table and all its columns are settled and the question stays open. A later save that names the question again took only the table's own entry out of `plan_settled`; its columns stayed. Seen in a run with the stand-in model: it was asked and gave the type, but every field went back as `settled_by_person`, so the plan had a table with `fields: []` and its columns stood in no question either.
   Changed: when a table without a type is left open for the model, the columns settled by the same save as the table are released with it. A column settled by a save of its own stays left out. The rule "settled by the same save as its table" stood in `settledOut` of the procedure; it is now `settledWithTable` in `store.ts`, used by both. `withType` answers as before.
   Test: `open.test.ts`, "another try of a table that was left out whole"; red without the change. One line was added to `docs/DECISIONS.md` and one to the comment of `open` in the contract.

## Faults planted

Each alone, on the corrected code, with `open`, `settled` and `codes` (82 tests); taken out again, the four source files byte for byte as before (sha256).

| Fault | Red | One test that saw it |
| --- | --- | --- |
| `by` in the answer (handler and contract) | 3 | settled: names table and column and nothing else |
| an item for an unchanged column accepted | 2 | open: what is true of the plan, but not changed by this save nor open any more |
| a `date_order` settled by the save | 1 | open: is open and not settled, and the model may turn it round |
| the table not back in the list to ask | 9 | open: a type given with open columns |
| the table back without `type` | 4 | open: a table taken out with its type open |
| a table left out on purpose still asked about | 3 | settled: one without a type: it is settled, and no turn asks about it |
| every column `withType: false` | 1 | settled: withType: what came with a type |
| a word out of a list (`stalled`) | 1 | codes: the refusals of a run |
| a table with a type, taken out, stays in the list | 1 | settled: one the person takes out leaves the list too |
| the correction above taken out | 1 | open: another try of a table that was left out whole |

## Read and found right

- `judgedOpen` runs inside the commit, after the owner, version and run checks; a refusal writes nothing. Unknown kinds, `constructor` among them, are refused.
- `leavesOpen` is a member of its own; `open` of `savePlan` keeps its meaning, and a job or a turn never reaches the new block.
- `settled` carries no person and no time. The audit entry still holds numbers only.
- `codes.ts` has no import; each list is held against the source the builder's report names.
- The seven attack cases make the owner's valid call first, and the switch mounts them with the contract.

## Could not be checked

- What the attack cases assert after the first valid call: `intake.plan.suggest` does not exist yet. TIMPSCS02 is the first to see it. The two comparisons for a named reference in case 6 (another project) hold two answers equal without a status of their own; TIMPSCS02 may add the expected one when it is known.
- No full verify was started, as `autobuild/steps/_common.md` says for a reviewer: the run of the step is green (exit 0), and TIMPSCS02 may change the files named below. Its full run covers them.

Changed after the full verify: packages/server/src/intake/store.ts, packages/server/src/procedures/intake/plan.ts, packages/api-contract/src/contract/intake/plan.ts, packages/server/test/intake/open.test.ts

Rerun: `pnpm test` of the step's six paths (settled, open, codes, plan, propose, packages/api-contract/test): 14 files, 404 tests passed; `pnpm test packages/server/test/isolation/intake.test.ts packages/server/test/isolation/procedures-valid.test.ts`: 275 passed; `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0 each; `node autobuild/steps/timpsc-gate.mjs red`, `untouched`, `groups`, `owns TIMPSCS01`: ok
