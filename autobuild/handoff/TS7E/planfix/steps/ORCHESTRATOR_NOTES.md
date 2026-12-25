# Notes for the orchestrator of track TS7E

**Models.** Every build step runs on opus or sonnet. `plan.models` holds the four tiers, because Fable reviews; no step is ever built on Fable. A build step that failed twice on opus is not raised to Fable: `replan` it, split or with its brief corrected. Fable reviews: autobuild/COORDINATION.md section 13; at 70 % of the week's usage or more the review runs on opus at high and gets its line in autobuild/FABLE_OWED.md.

**Before TS7ES01.** The merge of TS7B into this branch is committed, and the full `pnpm verify` exits 0 on it, also `pnpm test tools/accept/test` (the core timeouts under their cap): every gate of the plan needs that. `git rev-parse --is-shallow-repository` prints `false`, or `git fetch --unshallow origin`. `ls packages/db/migrations/platform | grep 312` prints nothing: the numbers are free (since TS7ES01 it prints 3120 alone; main 8a8fd3a7b and 6dac108cf took none of 3121 to 3129).

**Before TS7ES03b.** Main 6dac108cf (track TS6C) is merged: the briefs 02a, 03b, 07a, 07c and 09 name what it brings (`touched_at` written regularly, `database_touch`, `database_tenants`, `dispatch_endpoint`, `queueDatabases`, `jobs.serves`, `jobs.sleep`; migrations 3020 to 3023). In that merge `dispatchConfigured` of packages/db/src/queue.ts keeps this branch's rule: in a regional deployment any `DISPATCH_TENANT_DATABASE_URL_<ID>` is enough. Main asks for the plain variable, and `queueDatabases` would then give a region an empty list without a word (07c:19, 07c:35 build on the `_<ID>` ones); `localDispatchIds` stays too. A case with only an `_<ID>` variable set goes with the merge.

**Batches** (the chain session's ruling of 25 December 2026, below). One full `pnpm verify` proves up to four steps:

| Batch | Steps | Proven by |
| --- | --- | --- |
| B | TS7ES02a, 02b, 02c, 03a | TS7ESVB |
| C | TS7ES03b, 03c, 04, 05 | TS7ESVC |
| D | TS7ES06a, 06b, 07a, 07b | TS7ESVD |
| E | TS7ES07c, 08a, 08b, 08c | TS7ESVE |
| F | TS7ES09, 10a, 10b, 11 | TS7ESVF |

- TS7ES01 and TS7ES12 have a full run of their own. The ids have no hyphen, because a record of a frozen contract names its review by letters and digits only.
- **No step of a batch is finished, or reported to anyone as done, before its batch is proven.** `ab.mjs` marks it done, commits and pushes it after its own gate, so its count, and `coord.mjs progress`, can be up to four ahead: say "built, full verify owed by batch X". The next batch depends on the proof, so nothing is built on an unproven one.
- In between, each step has its own tests, the test folders of what it changes, the isolation suite (K1 runs the same files, so a step with `kpi:k1` runs it once), the contract tests, typecheck, lint, check and its independent review. For packages/server the folders are those of the code it changes: the whole of packages/server/test is 60 % of a full run, and a gate runs twice. `pnpm test:contract` without a path is a whole run too (no contract test is pending), so the folders `test/contract` are named. A folder that turns out to be missing goes into the brief and the plan by `replan`.
- **While a full verify runs, nothing else heavy runs**: no builder, no reviewer that runs tests, no `kpi:` command, no second track. autobuild/steps/ts7e-batch.mjs refuses to start beside one; nothing stops you from starting one later.
- **A proof is exit 0 and nothing else.** Reds that are only time prove nothing: fresh `erp_test`, nothing beside the run, the cause repaired where it is ours. If it still does not end green, TS7ESV<X> reports BLOCKED: ask the chain session for another machine, then `replan` the step under a new id (`TS7ESV<X>2`, the same checks and brief, the next batch's `depends_on` and `Read` lines moved to it; the script finds the id in the plan). Not `retry`: that would run on Fable.
- **When TS7ESV<X> repaired code** (its report has no line `Repaired: none`): before you run its gate, start one reviewer, opus at high, with the brief's "For the reviewer". `REVIEW: PASS` lets the gate go on. After `REVIEW: CHANGES` run the gate all the same: it fails, and the next attempt has the review as its list; it needs a new full run and a new review. A run that repaired nothing is not reviewed.

**Side by side.** The script runs one step at a time. While one is built, agents may review, harden or write tests for another only where the files do not meet:

| Together | Why |
| --- | --- |
| TS7ES03a or 03b with TS7ES04 | tenant database and packages/db tests; packages/server regions and cron |
| TS7ES03a, 03b or 04 with TS7ES06a | provisioning and sign-in hooks touch none of their files |
| TS7ES06b with TS7ES07a | provisioning, dev stack; packages/db reads. Both change packages/db/src/index.ts, .env.example and tenancy §4.1: the second one waits with those three |
| TS7ES10a with the case list of TS7ES11 | tools only; packages/server/test/isolation/regions.test.ts only |

Never together: any two of TS7ES02a, 02b, 02c, 03c, 07a, 07b, 07c, 08c (packages/db/src/{contract,platform-api,index}.ts); TS7ES08a with 08b or 08c; TS7ES05 with 09 (routes/index.ts, the isolation file). One `kpi:` command at a time on this machine, and nothing at all beside a full `pnpm verify`: while a step TS7ESV… runs, no other agent does more than read and write.

**K1** is a gate line in TS7ES02b, 03b, 03c, 06b, 08b and 11 and in the strict run: 02b stands for 02a too, 03b for 03a. Elsewhere the isolation folder in the step's own gate carries it, and the full verify of the batch.

**What one step needs of an earlier migration** cannot be added later: migrations are protected from TS7ES03c on. A builder who misses a function reports BLOCKED; the answer is a new file 3126 to 3129 in a step of its own, not an edit. The same for TS7ES11 and every TS7ESV<X>: they make no migration, a red that needs one is BLOCKED.

**Acceptance time.** No suite is added and nobody is waited for. A limit is 1.5 times the slowest recorded run, in any version of docs/acceptance/suites.json, the keeper's table (autobuild/reports/keeper-budget-table.md) and docs/DECISIONS.md; the caps stay. `regions-guard` (90 s, in the core list) grows, because the new tests lie in its folders; after the merge of main 8a8fd3a7b the core list has 10 s left, all suites 285 s. What does not fit stands outside the core list with its own command and reading, said openly in the report and the "ready" message, as `check:selftest` does since that merge; never an isolation suite while another fits. TS7ES12 reads the figures of that day. At a later merge of `main` take `main`'s limits for its suites, never the lower side. `pnpm kpi:regions` (full: about 20 minutes) and `pnpm test:e2e:regions` are in no suite.

**K1 or K2 cut off by its limit alone** (`timedOut` in docs/acceptance/suites.json; `kpi:k1` has 360 s and took up to 392 s on another machine): no fault of the product and no limit to raise. By the default of CACC-1 (docs/OPEN_QUESTIONS.md) it is run to its end (`pnpm kpi:k1 --gate`, exit 0, 0 leaks) and reported "not met on time". The gate of TS7ES12 asks for `pass`: `replan` that one line, as TS7BS18's gate had it.

**TS7ES12 reports BLOCKED** (a suite red twice): `replan` two steps in its place, a repair (opus, high, reviewed) for that test and its cause, then the acceptance with the same brief. A suite that is red on main too is not repaired here.

**A repair after TS7ES11** (one of TS7ESVF among them) that touches packages/db, packages/server or packages/server-admin sources gets one more Fable look at its diff before the pull request.

**The "ready" message.** `Deploy: platform migrations 3120, 3122, 3123, 3124 and tenant 3121, 3125 (and repairs up to 3129), all additive; no variable is needed to start; no feature key. The EU sends nothing while REGION_ENDPOINTS is empty. Acceptance timeouts changed: <figures of TS7ES12>. Outside the core list: check:selftest, <others of TS7ES12>. North America stays closed.` To TS6B: `withCrossRegion` is gone (one line in autobuild/specs/TS7B-JOIN.md).

## For docs/DECISIONS.md

Put in at the step boundary, one line:

- TS7E: one full `pnpm verify` may prove up to four steps (ruling of chain F's chain session, 25 December 2026, 09:56 UTC, corrected 09:56:18 UTC). Reason: a full run takes 70 to 100 minutes on this machine. In its words: "each step is reported and gated on that one run once it is exit 0. In between each step has its own tests, the test folders of the packages it changes, isolation, contract, typecheck, lint, check, and its independent review. [...] While a full verify runs nothing else heavy runs." Correction: the sentence left out here, by which reds that are only time could be judged by their files alone, does not hold; a step is reported only on a full run that ended with exit 0. Built in as the batches B (TS7ES02a, 02b, 02c, 03a), C (03b, 03c, 04, 05), D (06a, 06b, 07a, 07b), E (07c, 08a, 08b, 08c) and F (09, 10a, 10b, 11), each closed by a step TS7ESVB to TS7ESVF whose gate accepts only exit 0, no failed test and the same files as the run; TS7ES01 and TS7ES12 keep a full run of their own. For packages/server "the test folders" are those of the code a step changes, not the whole of packages/server/test (60 % of a full run).
