# Review of TAB4S03c: what earlier tests taught, and whether a test is worth starting

Two problems found and repaired. No frozen contract file changed, no path of point 5 changed, nothing copied, no duplicate implementation found.

## Found and changed

1. **Medium: a lead could be shown that is made from fewer than 50 units or payers.** A lead compares two versions only in the stages in which both have a share (`sumsOf`, packages/experiment-rules/src/lead.ts), and a version may get its first share in a later stage (`newlyDropped`, packages/server/src/experiments/moves.ts). `haveEnoughResults` counted the results over all stages. So with 100 payers of `a` in stage 1 and one in stage 2, the lead of a `c` that began in stage 2 passed, though it rests on that one payer of `a`. The same held for units of a share goal. packages/server-admin/src/experiments/propose/taught.ts, now `mayShowLeads`: each lead needs 50 of both versions it compares (results that are not 0 for an amount, units otherwise) in the stages in which both had a share; one that has too few hides the leads of all, as before. It only hides more than the brief's rule, never less. New case for both homes in taught.test.ts, "show no lead that is made from fewer, when a version got its share later": it fails on the code as it was. One line added to docs/DECISIONS.md.
2. **Low: a test claimed more than it proved.** "of a tenant holds its own earlier results and none of another tenant or the platform" planted no test of the platform (the builder's report says so). It now plants one of the same kind and subject and looks for its words and its figure in the requests. The code passed it unchanged.

## Read and found right

- **`worthStarting`** (propose/worth.ts): `go` only for a number of days at most `kind.maxDays`; null, a throw (also of `goals` itself) and 5 seconds of silence are `no_forecast`. No `fallback` is handed on. The usual figures are read in one function. Failures are reported by a code.
- **`afterWritten`** (propose/runner.ts): reads the row again, moves by its `rev`, holds no transaction while the figures are read.
- **What the model reads**: content by letter, outcome, units and leads; no id, name, source, staff id or date. Of a winner that came into use the figures that decided, with payers of the stages before `watch_from` only.
- **The tenant border**: `endedTests` goes through `ReadRows`, which adds `tenant_id`; the report and the baseline go through the tenant's own `db`.
- **Changed tests**: `pass` in runner.test.ts and tenants.test.ts hands in an `afterWritten` that does nothing, through the seam that was there; no assertion changed. The real one is proven through `runProposalTick` in worth.test.ts.

## Left as it is

- With 50 or more past values that are all 0 no forecast can be made, and the model still reads "not to be expected". `StoredForecast` does not tell that apart from "longer than ten years". It affects only the words of the question; the proposal is `too_few` either way.
- A row that may go stays `written` and is entered again every pass until TAB4S04b, as the builder's report tells that step.

## Run after the change

- `tab4-checks.mjs needs TAB2`, `names docs/DECISIONS.md ...`: pass
- `tab4-checks.mjs tests --attacks '10,16' ...`: 1402 tests passed
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0 each
- The full `pnpm verify` was not run, as TAB4-common.md says for reviewers. `verified TAB4S03c` and `report TAB4S03c` were not run: autobuild/reports/TAB4S03c.verify.json is of the tree before this repair.
