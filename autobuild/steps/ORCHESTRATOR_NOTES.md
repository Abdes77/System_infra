# Notes for the orchestrator of track TS7E

**Models.** Every build step runs on opus or sonnet. `plan.models` holds the four tiers, because Fable reviews; no step is ever built on Fable. A build step that failed twice on opus is not raised to Fable: `replan` it, split or with its brief corrected. Fable reviews: autobuild/COORDINATION.md section 13; at 70 % of the week's usage or more the review runs on opus at high and gets its line in autobuild/FABLE_OWED.md.

**Before TS7ES02a.** Main 2efc83bb8f is merged (0fb6b1ae22; autobuild/reports/TS7E-merge-main-3.md) and its review is in. The full `pnpm verify` exits 0 on it: every gate of the plan needs that. `git rev-parse --is-shallow-repository` prints `false`, or `git fetch --unshallow origin`. `ls packages/db/migrations/*/ | grep -E '^312'` prints 3120 alone: 3121 to 3129 are free in both folders, and in no other branch on the remote on 31 December 2026; look again after every merge of main. That merge brought the worker, the sleep and the time limits of the registry (TS6C) and `dispatchConfigured` with main's wider rule: a region's queue is configured by any `DISPATCH_TENANT_DATABASE_URL_<ID>` or by a key ring.

**Proofs** (the owner's order 1263): "a step's gate runs its own checks, typecheck, lint, check and all tests of the packages it touches and of the packages that use them (every vitest project of those packages, not node alone); the whole verify runs after every third step of a track, at its acceptance step, at its closing". It stands in place of the ruling of 25 December 2026 (four steps, chosen test folders).

| Whole verify | Steps | Made by |
| --- | --- | --- |
| done | TS7ES01 | itself |
| B | TS7ES02a, 02b, 02c | TS7ESVB |
| C | TS7ES03a, 03b, 03c | TS7ESVC |
| D | TS7ES04, 05, 06a | TS7ESVD |
| E | TS7ES06b, 07a, 07d | TS7ESVE |
| F | TS7ES07b, 07c, 08a | TS7ESVF |
| G | TS7ES08b, 08c, 09 | TS7ESVG |
| H | TS7ES10a, 10b, 11 | TS7ESVH |
| acceptance | TS7ES12 | itself |
| closing | after TS7ES13 and the last merge of main | you: autobuild/CHAIN.md, "Close", 6c |

- **What a step's gate runs** stands in `STEPS` of autobuild/steps/ts7e-batch.mjs: what it touches, and its measures. The users come from the package.json files at each run, with all that use those in turn; then every package with a file that imports or reads one of them by a path (a relative path in quotes, in a test also one from the root), whose own users are not followed; and a package a builder changed without being named is added; `node autobuild/steps/ts7e-batch.mjs plan <step>` prints the list.

| Touched | Run | Share of the time of all tests |
| --- | --- | --- |
| packages/db: 02a, 02b, 02c, 03a, 03b, 03c, 06b, 07a, 07b, 07c, 08c, 11 | by package.json packages/{db,ai-evals,api-contract,api-contract-admin,blocks,blocks-staff,builder,config,jobs,module-registry,permissions,print,records,regions,runtime,server,server-admin,site,ui}, apps/{admin,client,portal,worker,workspace}; by a path packages/{formula,inbox-widget-chat,industry-packs,intake-docs,script-sandbox,script-sdk}; tools | 94 % |
| packages/server, no packages/db: 04, 05, 06a, 07d, 08a, 08b, 09 (04 also packages/server-admin, 07d packages/jobs) | by package.json packages/{server,server-admin}, apps/{admin,client,portal,worker,workspace}; by a path packages/{ai-evals,blocks,blocks-staff,builder,config,db,inbox-widget-chat,jobs,permissions,print,records,runtime,script-sandbox}; tools. Named besides, whatever the paths say: test/contract of packages/{db,records,permissions,config,blocks}, and packages/jobs for 09 | 91 % |
| tools alone: 10a, 10b | tools, and any package that reads one of the files the step changed | 6 % |

  Both first rows are **practically the whole repository**: only packages that know neither the database nor the server (advertising, posts, market, finder) stay out, so every step but 10a and 10b costs nearly a whole verify. `tools` has no package.json, but two thirds of its test files load the packages, so it counts as one of their users. The shares are by tools/test/shard-durations.json; the run of TS7ES01 took 3,582 s for everything.
- **What may be skipped** stands by name in autobuild/steps/ts7e-tests.json, taken by you from the last whole green run: `node autobuild/steps/ts7e-batch.mjs baseline [report]` (default .tmp/verify/vitest.json; any `verify.mjs --only` empties that folder, so take it at once). It prints each file with skipped tests and each file vitest never collected: look at each before you commit it. Without it the script refuses to work; a run with another skipped test, or with a file that did not run, proves nothing. With `baseline --rerun <report> [--run <report>]`: The list of tests that may be skipped (`ts7e-batch.mjs baseline`), which proves no step, may also be taken from a whole run with red files, when each of them ran again whole and green in a later report on the same files (order 1297); the list names the run, the red files and the rerun, and every proof of a step or batch stays at exit 0 only. Take it before TS7ES02a, and again only after a merge of main, from the whole run of that merge, never from a run of a step.
- **One run, two gates.** The builder makes the run as its last act (`run`, `wait`). `gate` takes its record when it ended with exit 0 and every file is as it was, .env and .env.local among them (by hash), but the step's report, its review and autobuild/state.json, and makes the run itself otherwise; `pnpm check`, which reads the report and the review, runs at both gates. So a review that corrects nothing costs no second run. **Between the two gates write no other file**, also none in autobuild/ or docs/: a line for FABLE_OWED.md or a log waits until the step is done, and main is merged between steps only.
- Typecheck, lint and check run in one lane beside the tests (tools/verify-run.mjs, as `pnpm verify`). Measures and browser runs have ports and databases of their own to themselves, so each runs alone, before.
- **No step of a batch is finished, or reported to anyone as done, before its batch is proven.** `ab.mjs` marks it done, commits and pushes it after its own gate, so its count, and `coord.mjs progress`, can be up to three ahead: say "built, full verify owed by batch X". The next batch depends on the proof, so nothing is built on an unproven one. The ids have no hyphen, because a record of a frozen contract names its review by letters and digits only.
- **While a run of the script goes on, nothing else heavy runs**: no builder, no reviewer that runs tests, no `kpi:` command, no second track. The script refuses to start beside one; nothing stops you from starting one later.
- **A proof is exit 0 and nothing else.** Reds that are only time prove nothing: fresh `erp_test`, nothing beside the run, the cause repaired where it is ours. If it still does not end green, TS7ESV<X> reports BLOCKED: ask the chain session for another machine, then `replan` the step under a new id (`TS7ESV<X>2`, the same checks and brief, the next batch's `depends_on` and `Read` lines moved to it; the script finds the id in the plan). Not `retry`: that would run on Fable.
- **When TS7ESV<X> repaired code** (its report has no line `Repaired: none`): before you run its gate, start one reviewer, opus at high, with the brief's "For the reviewer". `REVIEW: PASS` lets the gate go on. After `REVIEW: CHANGES` run the gate all the same: it fails, and the next attempt has the review as its list; it needs a new full run and a new review. A run that repaired nothing is not reviewed.
- A new step (a migration 3126 to 3129, a split) joins the batch it is built in when that has fewer than three, else it gets a batch of its own: `BATCHES`, `STEPS` and the plan together, by `replan`.

**Side by side.** The script runs one step at a time. While one is built, agents may review, harden or write tests for another only where the files do not meet; what they write is brought in after the gate of the step being built, whose record it would undo:

| Together | Why |
| --- | --- |
| TS7ES03a or 03b with TS7ES04 | tenant database and packages/db tests; packages/server regions and cron |
| TS7ES03a, 03b or 04 with TS7ES06a | provisioning and sign-in hooks touch none of their files |
| TS7ES06b with TS7ES07a, before the two run | provisioning, dev stack; packages/db reads. Both change packages/db/src/index.ts, .env.example and tenancy §4.1: the second one waits with those three |
| TS7ES10a with the case list of TS7ES11 | tools only; packages/server/test/isolation/regions.test.ts only |

Never together: any two of TS7ES02a, 02b, 02c, 03c, 07a, 07b, 07c, 08c (packages/db/src/{contract,platform-api,index}.ts); TS7ES07d with 07c (packages/jobs/src); TS7ES08a with 08b or 08c; TS7ES05 with 09 (routes/index.ts, the isolation file). One `kpi:` command at a time on this machine, and nothing at all beside a full `pnpm verify`: while a step TS7ESV… runs, no other agent does more than read and write.

**K1** is a measure in the runs of TS7ES02b, 03b, 03c, 06b, 08b and 11 and in the strict run: 02b stands for 02a too, 03b for 03a. Elsewhere the isolation folder carries it, which every run but those of 10a and 10b holds, and the full verify of the batch.

**What one step needs of an earlier migration** cannot be added later: migrations are protected from TS7ES03c on. A builder who misses a function reports BLOCKED; the answer is a new file 3126 to 3129 in a step of its own, not an edit. The same for TS7ES11 and every TS7ESV<X>: they make no migration, a red that needs one is BLOCKED.

**Acceptance time.** No suite is added and nobody is waited for. A limit is 1.5 times the slowest recorded run, in any version of docs/acceptance/suites.json, the keeper's table (autobuild/reports/keeper-budget-table.md) and docs/DECISIONS.md; the caps stay. `regions-guard` (88 s, in the core list, slowest run 58.4 s) grows, because the new tests lie in its folders; after the merge of main 2efc83bb8f the core list has 6 s left, all suites 351 s. What does not fit stands outside the core list with its own command and reading, said openly in the report and the "ready" message; never an isolation suite while another fits. `check:selftest` is a core suite again. TS7ES12 reads the figures of that day. At a later merge of `main` take `main`'s limits for its suites, never the lower side. `pnpm kpi:regions` (full: about 20 minutes) and `pnpm test:e2e:regions` are in no suite.

**K1 or K2 cut off by its limit alone** (`timedOut` in docs/acceptance/suites.json; `kpi:k1` has 240 s since main's last change, took 236.8 s on 31 December and up to 392 s on another machine): no fault of the product and no limit to raise. The owner has answered CACC-1 (docs/DECISIONS.md, 26 December 2026): a faster machine, once he approves a price. Until it is there it is run to its end (`pnpm kpi:k1 --gate`, exit 0, 0 leaks) and reported "not met on time". The gate of TS7ES12 asks for `pass`: `replan` that one line, as TS7BS18's gate had it.

**TS7ES12 reports BLOCKED** (a suite red twice): `replan` two steps in its place, a repair (opus, high, reviewed) for that test and its cause, then the acceptance with the same brief. A suite that is red on main too is not repaired here.

**A repair after TS7ES11** (one of TS7ESVH among them) that touches packages/db, packages/server or packages/server-admin sources gets one more Fable look at its diff before the pull request.

**The "ready" message.** `Deploy: platform migrations 3120, 3122, 3123, 3124 and tenant 3121, 3125 (and repairs up to 3129), all additive; no variable is needed to start; no feature key. The EU sends nothing while REGION_ENDPOINTS is empty. Acceptance timeouts changed: <figures of TS7ES12>. Outside the core list: <those of TS7ES12, or none>. North America stays closed.` To TS6B: `withCrossRegion` is gone (one line in autobuild/specs/TS7B-JOIN.md).

## For docs/DECISIONS.md

The old line there ("TS7E: one full `pnpm verify` may prove up to four steps") stays as it is; put this one after it, once:

- TS7E: order 1263 stands in place of the ruling of 25 December 2026 above (one full `pnpm verify` for up to four steps, chosen test folders in between). A step's gate runs its own checks, typecheck, lint, check and all tests, of every vitest project, of the packages it touches and of the packages that use them: by the package.json files, with their users in turn, and by a path in a file that imports or reads them; and of `tools`, whose tests load them. The whole verify runs after every third step (batches B: TS7ES02a, 02b, 02c; C: 03a, 03b, 03c; D: 04, 05, 06a; E: 06b, 07a, 07d; F: 07b, 07c, 08a; G: 08b, 08c, 09; H: 10a, 10b, 11, each closed by TS7ESVB to TS7ESVH), at the acceptance (TS7ES12) and at the closing. For every step but TS7ES10a and 10b that is practically the whole repository (91 to 94 % of the time of all tests). The gate runs before and after a review; the second takes the record of the first run only when it ended with exit 0 and no file changed but the step's report, its review and autobuild/state.json, which `autobuild/steps/ts7e-batch.mjs gate` compares by the hash of the whole tree and of .env and .env.local; else the run is made again. A run with a test skipped that the last whole green run did not skip, or with a test file that did not run, proves nothing (autobuild/steps/ts7e-tests.json, by name). The list of tests that may be skipped (`ts7e-batch.mjs baseline`), which proves no step, may also be taken from a whole run with red files, when each of them ran again whole and green in a later report on the same files (order 1297); the list names the run, the red files and the rerun, and every proof of a step or batch stays at exit 0 only. No limit is raised and no test is left out.
