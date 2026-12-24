# TPO1S09b · The two measures: KPO11 and KPO15

## Outcome

Two commands measure what this track promises, against the pretended network's own list of what it was asked: KPO15, money over the ceiling; KPO11, a dead sign-in.

## Read

- autobuild/SPEC.md, "KPIs of this track"; docs/design/part-58.md section 11 (KPO11, KPO15)
- tools/kpi/posts.mjs (TPO9's runner), tools/kpi/posts/kpo3.mjs (form of `run`, `plantNames`, `writeRecord`), tools/kpi/test/posts.test.ts lines 70 to 120
- tools/kpi/experiments.mjs and experiments-child.ts (own database, child processes, SIGKILL, planted faults); tools/kpi/lib.mjs
- packages/server/src/posts/{costs,transport,jobs}.ts, channels/down.ts

## Owns

- tools/kpi/posts/{kpo11,kpo15}.mjs, kpo11-child.ts, kpo15-child.ts (new); tools/kpi/posts.mjs and tools/kpi/test/posts.test.ts (only what is said below); tools/kpi/test/posts-channels.test.ts; docs/KPI_LOG.md and autobuild/kpi.json as `--record` writes them

## Do not change

- The code measured: a finding is reported as `STATUS: BLOCKED` with its seed, not repaired here. KPO3, its files, its numbers and every other case of `posts.test.ts`.

## What to build

- **The runner, the smallest change, in this step alone.** It is synchronous and says "Plain Node, no database"; ours need Postgres and child processes. `main()` becomes `async` and does
  `await KPIS[id].run(args)` one KPI after the other in the order of the table (never at once: they share the machine); a rejected `run` is a problem that fails the gate, without a
  stack in place of the reading. `kpo3.mjs` stays synchronous, which `await` allows. One import and one line each in `KPIS`: `KPO3`, `KPO11`, `KPO15`. The head comment says that KPO3 is plain Node, that KPO11 and KPO15
  need the local Postgres, and that `--documents` is KPO3's.
- **Without `--only`** all three are then measured, and the database is needed. In `posts.test.ts` the case "measures all without a gate by default" expects `['KPO3', 'KPO11', 'KPO15']`: the table grew, the rule "all by default" stays. `--only`
  takes the ids as before. Say it in DECISIONS; TPO9's own closing may bring another line there.
- **KPO15**: 1,000 histories from a seed, in an own database: two or more processes at once, posts, posts with a link and reads (`found`, `add`, the check, looks), SIGKILL at the three points of TPO1S11, a ceiling staff
  change, a change of month, a deleted company. The reading is the pretended network's own bill over the ceiling: 0. `plantNames()`: `no-lock` (compare without the row's lock), `killed-call-books-zero` (the end of a killed call
  sets 0), `read-without-reservation`, `null-ceiling-passes`.
- **KPO11**: sign-ins die at random moments of a moved clock, by each of the three signals, with lost claims, killed runs, a new sign-in in between, companies with 0, 1 and 201 admins. The readings: everybody named is told
  within 24 hours; calls that left for a channel after its first signal: 0 (planned targets come with TPO2; calls through the door stand for them). `plantNames()`: `no-notice`, `door-ignores-status`,
  `daily-period` (24 hours in place of 12), `renewal-not-heard` (the hook of the refused renewal is missing).
- A planted fault is a switch of the measuring child (a replaced function or statement), never a variable the product reads.
- Each should end in about a minute where the result stays reliable; the histories are not made fewer for it: use several processes, and write into the report what was measured on 4 CPUs.

## Verify on this machine

- First `pg_ctlcluster 16 main start`. The gate does not run `pnpm verify` (20 to 35 minutes on 4 CPUs, over its limit of 1,000 s; `autobuild/CHAIN_C.md`, difference 8).
  You run it once, in full, when your work is complete, with the machine to itself, as a background command with a timeout of 3,600,000 ms:
  `mkdir -p .tmp; pnpm verify > .tmp/verify-TPO1S09b.log 2>&1; echo "exit $?" >> .tmp/verify-TPO1S09b.log`. Wait with foreground commands of under ten minutes until the last line
  starts with `exit`. Only when it is `exit 0`, write the line `Verify: exit 0`, alone on its line, into `autobuild/reports/TPO1S09b.md`.
- While you work, independent slow suites may run side by side when they share neither the database nor what they measure; the full run is alone. A test or script of
  yours should end in about a minute where it stays reliable.
- A failing test this step can have caused is repaired in the code. One it cannot touch, and that passes alone, is named in the report and the full run repeated. Known:
  `packages/server/test/limits/import-start.test.ts` on a fresh `erp_test` (run `pnpm test tools/seed/platform.test.ts` once before). No limit is raised, no test loosened,
  skipped, dropped or retried. Leave no process running.
- Every step may add lines to `docs/DECISIONS.md`, at the end, under `## Final build, track TPO1`: `- TPO1S09b: <choice and why>`.

## For the reviewer

- You have not seen the work. Read the diff against this brief. Does the truth come from the network's side and never from our own ledger or status? Plant a fault of your own that the measure should find. Is KPO3's reading the same as before the runner changed?
- If you changed something, run this step's commands and the tests of the packages you touched, and write one line into `autobuild/reports/TPO1S09b.review.md`: `Verify: exit 0` after a full
  run, else `Verify: not run, <the commands you ran>`. A full `pnpm verify` only when you changed `packages/egress`, `packages/db` or `packages/config`, or when the builder's log is missing and its report leaves doubt.
- List every changed frozen file by its full path, with your verdict.

## Done when

- `node tools/kpi/posts.mjs --only KPO15 --gate` and `--only KPO11 --gate` exit 0 with 1,000 histories and a reading of 0
- `--only KPO11 --plant all --gate` and `--only KPO15 --plant all --gate` find every planted fault
- `--only KPO3 --gate` still passes, with the reading it had
- the same seed gives the same histories; an unknown argument exits 2; a `run` that rejects exits 1 with `--gate`
- both readings are recorded with `--record --step TPO1S09b`

## Out of scope

- A new acceptance suite: the time of acceptance is used up (order 461); TPO1S20 reports it.
