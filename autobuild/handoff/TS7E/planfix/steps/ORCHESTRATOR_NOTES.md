# Notes for the orchestrator of track TS7E

**Models.** Every build step runs on opus or sonnet. `plan.models` holds the four tiers, because Fable reviews; no step is ever built on Fable. A build step that failed twice on opus is not raised to Fable: `replan` it, split or with its brief corrected. Fable reviews: autobuild/COORDINATION.md section 13; at 70 % of the week's usage or more the review runs on opus at high and gets its line in autobuild/FABLE_OWED.md.

**Before TS7ES01.** The merge of TS7B into this branch is committed, and the full `pnpm verify` exits 0 on it, also `pnpm test tools/accept/test` (the core timeouts under their cap): every gate of the plan needs that. `git rev-parse --is-shallow-repository` prints `false`, or `git fetch --unshallow origin`. `ls packages/db/migrations/platform | grep 312` prints nothing: the numbers are free.

**Side by side.** The script runs one step at a time. While one is built, agents may review, harden or write tests for another only where the files do not meet:

| Together | Why |
| --- | --- |
| TS7ES03a or 03b with TS7ES04 | tenant database and packages/db tests; packages/server regions and cron |
| TS7ES03a, 03b or 04 with TS7ES06a | provisioning and sign-in hooks touch none of their files |
| TS7ES06b with TS7ES07a | provisioning, dev stack; packages/db reads. Both change packages/db/src/index.ts, .env.example and tenancy §4.1: the second one waits with those three |
| TS7ES10a with the case list of TS7ES11 | tools only; packages/server/test/isolation/regions.test.ts only |

Never together: any two of TS7ES02a, 02b, 02c, 03c, 07a, 07b, 07c, 08c (packages/db/src/{contract,platform-api,index}.ts); TS7ES08a with 08b or 08c; TS7ES05 with 09 (routes/index.ts, the isolation file). One full `pnpm verify` and one `kpi:` command at a time on this machine.

**K1** is a gate line in TS7ES02b, 03b, 03c, 06b, 08b and 11 and in the strict run: 02b stands for 02a too, 03b for 03a. Elsewhere the isolation folder in the full verify carries it.

**What one step needs of an earlier migration** cannot be added later: migrations are protected from TS7ES03c on. A builder who misses a function reports BLOCKED; the answer is a new file 3126 to 3129 in a step of its own, not an edit.

**Acceptance time.** No suite is added and nobody is waited for. Suite `regions-guard` needs a higher timeout, because the new tests lie in its folders; TS7ES12 reads the figures of that day, applies the rule of 1.5 times the measured time, and its figures go into the "ready" message. `pnpm kpi:regions` (full: about 20 minutes) and `pnpm test:e2e:regions` are in no suite.

**TS7ES12 reports BLOCKED** (a suite red twice): `replan` two steps in its place, a repair (opus, high, reviewed) for that test and its cause, then the acceptance with the same brief. A suite that is red on main too is not repaired here.

**A repair after TS7ES11** that touches packages/db, packages/server or packages/server-admin sources gets one more Fable look at its diff before the pull request.

**The "ready" message.** `Deploy: platform migrations 3120, 3122, 3123, 3124 and tenant 3121, 3125 (and repairs up to 3129), all additive; no variable is needed to start; no feature key. The EU sends nothing while REGION_ENDPOINTS is empty. Acceptance timeouts changed: <figures of TS7ES12>. North America stays closed.` To TS6B: `withCrossRegion` is gone (one line in autobuild/specs/TS7B-JOIN.md).
