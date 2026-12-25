# TPO1S09b · The measure of the ceiling: KPO15, and the runner

## Outcome

`node tools/kpi/posts.mjs --only KPO15 --gate` measures the money that got past staff's ceiling, against the pretended network's own list of what it was asked. The runner can carry measures that need the
database.

## Read

- autobuild/SPEC.md, "KPIs of this track"; docs/design/part-58.md section 11 (KPO15)
- tools/kpi/posts.mjs (TPO9's runner), tools/kpi/posts/kpo3.mjs (form of `run`, `plantNames`, `writeRecord`), tools/kpi/test/posts.test.ts lines 70 to 120
- tools/kpi/experiments.mjs and experiments-child.ts (own database, child processes, SIGKILL, planted faults); tools/kpi/lib.mjs
- packages/server/src/posts/{costs,transport,seams}.ts, the text of `post_cost_begin` in 5804 and `overMidnight` in packages/db/test/post-costs.test.ts (the month that changes in a wait)

## Owns

- tools/kpi/posts/kpo15.mjs, kpo15-child.ts, and what TPO1S09c shares with them in tools/kpi/posts/lib.mjs (new); tools/kpi/posts.mjs and tools/kpi/test/posts.test.ts (only what is said below)
- tools/kpi/test/posts-costs.test.ts; docs/KPI_LOG.md and autobuild/kpi.json as `--record` writes them

## Do not change

- The code measured: a finding is reported as `STATUS: BLOCKED` with its seed, not repaired here. KPO3, its files, its numbers and every other case of `posts.test.ts`.

## What to build

- **The runner, the smallest change.** It is synchronous and says "Plain Node, no database"; ours needs Postgres and child processes. `main()` becomes `async` and does `await KPIS[id].run(args)`, one KPI
  after the other in the order of the table, never at once; a `run` that rejects is a problem that fails the gate. `kpo3.mjs` stays synchronous, which `await` allows. One import and one line in
  `KPIS`. The head comment says that KPO3 is plain Node, that the others need the local Postgres, and that `--documents` is KPO3's.
- **Without `--only`** all are then measured, and the database is needed. In `posts.test.ts` the case "measures all without a gate by default" expects `['KPO3', 'KPO15']`: the table grew, the rule "all by default" stays (DECISIONS line).
  TPO1S09c adds its own line and nothing else to the runner.
- **KPO15**: 1,000 histories from a seed, in a database of its own: two or more processes at once, posts, posts with a link and reads (`found`, `add`, the check, looks), a 401 before a repeat and before a refused
  renewal, SIGKILL after `begin`, after the request arrived and after the answer, a ceiling staff change, a change of month **also while a caller waits for the purpose's lock** (in this database `platform.post_month` is replaced by a `volatile` one that answers December until a flag is set, and `post_cost_begin` starts again with the new month: the caller's ledger row says January, both months' `used` are right), a deleted company. The priced network comes from `setPostNetworkForTests` (`x`, `vendor: 'meta'`), with
  `setPaceScopeForTests` of its own for each history: one company gets 4 calls a second at `meta`. The reading is
  the pretended network's own bill over the ceiling: 0. **It bills as X does**: a post for each request, a read for each row it gave back, from 0 up to what the request allowed (1 or 100, set by `costRows`).
- **`plantNames()`**: `no-lock` and `null-ceiling-passes` replace `post_cost_begin` in the measure's own database by its text without the locks behind the company's (the purpose's, the id's and `for update` on the month's row and the ledger's: one that stays hides the fault), or with the plain comparison; `killed-call-books-zero` and
  `read-without-reservation` set the points `costEnd` and `costBegin` of `postSeams`, `read-as-one-row` sets `costRows` to 1 while 100 come back. The product reads no variable for this. When a point is missing, `STATUS: BLOCKED` names it.
- It should end in about a minute where the result stays reliable; the histories are not made fewer for it: use several processes, and write into the report what was measured on 4 CPUs.

## Verify on this machine

- First `pg_ctlcluster 16 main start`. The gate does not run the full verify (`autobuild/CHAIN_C.md`, difference 8). You run it once, when your work and your lines in `docs/DECISIONS.md` are complete, with the machine to itself, **in parts**: the whole takes 80 to 120 minutes here with two test workers (an estimate), and a background command lasts 120 at most.
  `mkdir -p .tmp; node autobuild/steps/tpo1-verify.mjs TPO1S09b >> .tmp/verify-TPO1S09b.log 2>&1; echo "exit $?" >> .tmp/verify-TPO1S09b.log`, as a background command with a timeout of 7,200,000 ms. It is the gate GitHub runs: typecheck, lint, check, and every test file once, in eight shards. Wait with foreground commands of under ten minutes until the last line starts with `exit`.
  **Only a run that was cut off goes on** (time limit, restart, signal): start the same command again. **A red part makes the whole run red**: repair, then all parts again, never one part until it is green. A change of a file or a package begins anew too. Only at `exit 0`, copy its last line, which begins with `Verify: exit 0, in parts`, into `autobuild/reports/TPO1S09b.md`, alone on its line.
- While you work, run independent quick suites together. A test or script of yours should end in about a minute where it stays reliable.
- A failing test this step can have caused is repaired in the code. One it cannot touch, and that passes alone, and is of a known kind (order 591), is named in the report; then the **whole** run is started again, once, by the same command with `--again "<test file>: <why>"` behind the step's name. Red once more: it is not green, and the step is not done. Known:
  `packages/server/test/limits/import-start.test.ts` on a fresh `erp_test` (run `pnpm test tools/seed/platform.test.ts` once before). No limit is raised, no test loosened,
  skipped, dropped or retried. Leave no process running.
- You may add lines to `docs/DECISIONS.md`, at the end, under `## Final build, track TPO1`: `- TPO1S09b: <choice and why>`.
- Your report has these lines, each starting its line, repeated for each item, with `none` when there is nothing: `Open points:`, `For Fable:`, `For the live check:`, `Plan changes needed:`. Later
  steps read only them.

## For the reviewer

- You have not seen the work. Read the diff against this brief. Does the truth come from the network's side and never from our own ledger? Plant a fault of your own that the measure should find. Is KPO3's reading the same as before the runner changed?
- **This brief's rule for the verify command holds, not the one in `autobuild/RULES.md`** (a full run takes 80 to 120 minutes here). If you changed something, run this step's commands and the tests of the packages you
  touched, and write one line into `autobuild/reports/TPO1S09b.review.md`: the last line of a full run in parts (`node autobuild/steps/tpo1-verify.mjs TPO1S09b.review`, by the builder's rules), else `Verify: not run, <the commands you ran>`. A full run only when you changed
  `packages/egress`, `packages/db` or `packages/config`, or when the builder's log is missing and its report leaves doubt.
- List every changed frozen file by its full path, with your verdict. Write `Open points:` and `For Fable:` lines into your report too, each starting its line.

## Done when

- `node tools/kpi/posts.mjs --only KPO15 --gate` exits 0 with 1,000 histories and a reading of 0; with `--plant all` it finds the five faults
- `--only KPO3 --gate` still passes, with the reading it had
- the same seed gives the same histories; an unknown argument exits 2; a `run` that rejects exits 1 with `--gate`
- the reading is recorded with `--record --step TPO1S09b`, and the report has its seconds

## Out of scope

- KPO11 (TPO1S09c). A new acceptance suite: the time of acceptance is used up (order 461).
