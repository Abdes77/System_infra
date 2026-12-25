# TPO1S09b · The two measures: the ceiling (KPO15) and a dead sign-in (KPO11)

## Outcome

`node tools/kpi/posts.mjs --only KPO15 --gate` measures the money that got past staff's ceiling, against the pretended network's own list of what it was asked. The runner can carry measures that need the database.
`node tools/kpi/posts.mjs --only KPO11 --gate` measures whether everybody hears of a dead sign-in within 24 hours and whether anything still leaves for its channels.

## Read

- autobuild/SPEC.md, "KPIs of this track"; docs/design/part-58.md section 11 (KPO15)
- tools/kpi/posts.mjs (TPO9's runner), tools/kpi/posts/kpo3.mjs (form of `run`, `plantNames`, `writeRecord`), tools/kpi/test/posts.test.ts lines 70 to 120
- tools/kpi/experiments.mjs and experiments-child.ts (own database, child processes, SIGKILL, planted faults); tools/kpi/lib.mjs
- packages/server/src/posts/{costs,transport,seams}.ts, the text of `post_cost_begin` in 5804 and `overMidnight` in packages/db/test/post-costs.test.ts (the month that changes in a wait)
- for KPO11: docs/research/posts-sign-in.md, "Dead sign-in, lost page, missing right"; docs/design/part-58.md section 11 (KPO11), case 16a; packages/server/src/posts/{jobs,seams}.ts (the job: TPO1S09d), channels/{down,check,tell}.ts; packages/server/src/connectors/down.ts, oauth/refresh.ts (its head: what a refusal means)

## Owns

- tools/kpi/posts/kpo15.mjs, kpo15-child.ts, kpo11.mjs, kpo11-child.ts, and what the two share in tools/kpi/posts/lib.mjs (new); tools/kpi/posts.mjs and tools/kpi/test/posts.test.ts (only what is said below)
- tools/kpi/test/posts-costs.test.ts, tools/kpi/test/posts-signin.test.ts; docs/KPI_LOG.md and autobuild/kpi.json as `--record` writes them

## Do not change

- The code measured: a finding is reported as `STATUS: BLOCKED` with its seed, not repaired here. KPO3, its files, its numbers and every other case of `posts.test.ts`.
- KPO15, once its reading stands: when KPO11 needs a change of it, or of what the two share, KPO15 is measured again.

## What to build

### 1. The runner

- **The runner, the smallest change.** It is synchronous and says "Plain Node, no database"; ours needs Postgres and child processes. `main()` becomes `async` and does `await KPIS[id].run(args)`, one KPI
  after the other in the order of the table, never at once; a `run` that rejects is a problem that fails the gate. `kpo3.mjs` stays synchronous, which `await` allows. One import and one line for each in `KPIS`. The head comment says that KPO3 is plain Node, that the others need the local Postgres, and that `--documents` is KPO3's.
- **Without `--only`** all are then measured, and the database is needed. In `posts.test.ts` the case "measures all without a gate by default" expects `['KPO3', 'KPO11', 'KPO15']`: the table grew, the rule "all by default" stays (DECISIONS line).

### 2. The ceiling: KPO15

- **KPO15**: 1,000 histories from a seed, in a database of its own: two or more processes at once, posts, posts with a link and reads (`found`, `add`, the check, looks), a 401 before a repeat and before a refused
  renewal, SIGKILL after `begin`, after the request arrived and after the answer, a ceiling staff change, a change of month **also while a caller waits for the purpose's lock** (in this database `platform.post_month` is replaced by a `volatile` one that answers December until a flag is set, and `post_cost_begin` starts again with the new month: the caller's ledger row says January, both months' `used` are right), a deleted company. The priced network comes from `setPostNetworkForTests` (`x`, `vendor: 'meta'`), with
  `setPaceScopeForTests` of its own for each history: one company gets 4 calls a second at `meta`. The reading is
  the pretended network's own bill over the ceiling: 0. **It bills as X does**: a post for each request, a read for each row it gave back, from 0 up to what the request allowed (1 or 100, set by `costRows`).
- **`plantNames()`**: `no-lock` and `null-ceiling-passes` replace `post_cost_begin` in the measure's own database by its text without the locks behind the company's (the purpose's, the id's and `for update` on the month's row and the ledger's: one that stays hides the fault), or with the plain comparison; `killed-call-books-zero` and
  `read-without-reservation` set the points `costEnd` and `costBegin` of `postSeams`, `read-as-one-row` sets `costRows` to 1 while 100 come back. The product reads no variable for this. When a point is missing, `STATUS: BLOCKED` names it.
- It should end in about a minute where the result stays reliable; the histories are not made fewer for it: use several processes, and write into the report what was measured on 4 CPUs.

### 3. A dead sign-in: KPO11

Begin it when KPO15 is measured and recorded.

- **1,000 histories from a seed**, in a database of its own, over several days that pass **by taking the same hours off every stored time of a history** (channels, connection, `integration_oauth`, notices, waiting jobs and schedules), since Postgres' `now()` cannot be moved: sign-ins die at random moments, seen by each of the three signals; **a renewal is refused while the access token still lives** (each vendor in its own words: Google `invalid_grant`, LinkedIn `invalid_request`, which only pauses), with a check, a `test` or an `add` before it ends; **one network hangs for a day beside one that answers and whose sign-in dies** (answered behind the gate at once with `EgressError('timeout')`, never by waiting: a read ends after 5 s and nobody may change that; TPO1S09d's tests have the real wait); one sign-in serves Facebook and Instagram; a person loses one
  page while the sign-in lives; a new sign-in reaches only some of the pages; **the list is short for hours while the account itself still answers** (nobody may be told, the child cuts it out of the answer); a page is lost and the question for the account itself fails for up to three hours (under one hour when a claim is lost too: 22 hours, 10 minutes of a waiting chain and one more look); Meta's 190 with 492 (one channel) beside 190 with 463 (all); missing rights and throttling (nobody may be told); LinkedIn without a refresh token; a Google sign-in given for 3 days, whose renewal is then refused; **a LinkedIn sign-in that the person takes away weeks before its end** (401, then `invalid_request`: TPO1S09) **and one that runs out by its date** (renewals from an hour before the end, all `invalid_request`: TPO1S09d turns it after 20 hours of them), the job `connections.oauth.refresh` running in the histories as it does in life; our own client refused for a day (`invalid_client`) while the tokens live: nobody at the customer is told; a token that is refused again after our own renewal; lost claims of the schedule, killed runs, a new sign-in during a check; companies with 0, 1 and 201 admins; reused advertising connections. All on a shared database, which never sleeps: a sleeping dedicated one wakes for a schedule or a job that is due (TPO1S09d), which the tests of packages/jobs hold.
- **Two readings**: everybody who should be told is told within 24 hours of the death (0 missed, the longest time shown), **and nobody is told whose sign-in and page live** (0 false ones); calls that left for **any** channel of the connection after its first signal: 0 (`accounts` and `granted` ask for the sign-in, not for a channel, and go on: they are not counted). Planned
  targets come with TPO2, so calls through the door stand for them. When a sign-in died or a page was lost, and what the network was asked afterwards, comes from the pretended network's list.
- **`plantNames()`**, by the points of `postSeams`: `no-notice` (`tellLost`), `door-ignores-status` (`statusOf`), `daily-period` (`checkPeriod`, 24 hours in place of 10), `renewal-not-heard` (`renewalHook`). When a point is missing,
  `STATUS: BLOCKED` names it.
- A lost page whose second question is never answered is counted apart and shown, not as missed: nothing may be turned then (TPO1S09).
- About a minute where the result stays reliable, with several processes and not with fewer histories; the measured time goes into the report.

## Verify on this machine

- First `pg_ctlcluster 16 main start`. The gate does not run the full verify (`autobuild/CHAIN_C.md`, difference 8). You run it once, when your work and your lines in `docs/DECISIONS.md` are complete, with the machine to itself, **in parts**: the whole took 111 minutes here with two test workers (6,673 s), and a background command lasts 120 at most, so **expect it to be cut off once**; that is no failure.
  `mkdir -p .tmp; node autobuild/steps/tpo1-verify.mjs TPO1S09b >> .tmp/verify-TPO1S09b.log 2>&1; echo "exit $?" >> .tmp/verify-TPO1S09b.log`, as a background command with a timeout of 7,200,000 ms. It is the gate GitHub runs: typecheck, lint, check, and every test file once, in eight shards. Wait with foreground commands of under ten minutes: `timeout 590 sh -c 'while pgrep -f "[t]po1-verify.mjs TPO1S09b" >/dev/null; do sleep 10; done'; tail -3 .tmp/verify-TPO1S09b.log`.
  **Only a run that was cut off goes on** (time limit, restart, signal): nothing runs any more and the log does not end with an `exit` line, or ends with `exit 143`. Start the same command again: it goes on with the missing parts, and repeats nothing that is green. **A red part makes the whole run red**: repair, then all parts again, never one part until it is green. A change of a file or a package begins anew too. Only at `exit 0`, copy its last line, which begins with `Verify: exit 0, in parts`, into `autobuild/reports/TPO1S09b.md`, alone on its line.
- **When your prompt says that the full verify is shared** (with TPO1S15 and TPO1S18b; `autobuild/RUN.md`, "One full verify for a group"), do not run it. Run the commands this step's gate has, and the tests of every package you touched, and write in the place of its line `Verify: shared, not run by the builder`. The track session runs it once on the commit that holds the whole group, after the reviews, and puts the line in. The reviewer then starts none either. Without that sentence in your prompt you run it yourself, as above.
- While you work, run independent quick suites together. A test or script of yours should end in about a minute where it stays reliable.
- A failing test this step can have caused is repaired in the code. One it cannot touch, and that passes alone, and is of a known kind (order 591), is named in the report; then the **whole** run is started again, once, by the same command with `--again "<test file>: <why>"` behind the step's name. Red once more: it is not green, and the step is not done. Known:
  `packages/server/test/limits/import-start.test.ts` on a fresh `erp_test` (run `pnpm test tools/seed/platform.test.ts` once before). No limit is raised, no test loosened,
  skipped, dropped or retried. Leave no process running.
- You may add lines to `docs/DECISIONS.md`, at the end, under `## Final build, track TPO1`: `- TPO1S09b: <choice and why>`.
- Your report has these lines, each starting its line, repeated for each item, with `none` when there is nothing: `Open points:`, `For Fable:`, `For the live check:`, `Plan changes needed:`. Later
  steps read only them.

## For the reviewer

- You have not seen the work. Read the diff against this brief. Does the truth come from the network's side and never from our own ledger? Plant a fault of your own that the measure should find. Is KPO3's reading the same as before the runner changed?
- **The same for KPO11, with a verdict of its own**: does the truth come from the network's side and never from the channel's status? Plant a fault of your own that the measure should find, for example a sibling channel that stays active.
- **This brief's rule for the verify command holds, not the one in `autobuild/RULES.md`** (a full run takes about 111 minutes here). If you changed something, run this step's commands and the tests of the packages you
  touched, and write one line into `autobuild/reports/TPO1S09b.review.md`: the last line of a full run in parts (`node autobuild/steps/tpo1-verify.mjs TPO1S09b.review`, by the builder's rules), else `Verify: not run, <the commands you ran>`. A full run only when you changed
  `packages/egress`, `packages/db` or `packages/config`, or when the builder's log is missing and its report leaves doubt.
- List every changed frozen file by its full path, with your verdict. Write `Open points:` and `For Fable:` lines into your report too, each starting its line.

## Done when

The runner and KPO15:

- `node tools/kpi/posts.mjs --only KPO15 --gate` exits 0 with 1,000 histories and a reading of 0; with `--plant all` it finds the five faults
- `--only KPO3 --gate` still passes, with the reading it had
- the same seed gives the same histories; an unknown argument exits 2; a `run` that rejects exits 1 with `--gate`
- the reading is recorded with `--record --step TPO1S09b`, and the report has its seconds

KPO11:

- `node tools/kpi/posts.mjs --only KPO11 --gate` exits 0 with 1,000 histories and both readings at 0, false notices too; with `--plant all` it finds the four faults
- the same seed gives the same histories, and at least 20 of each of the four deaths printed in bold above
- KPO3 and KPO15 still pass; without `--only` all three are measured
- the reading is recorded with `--record --step TPO1S09b`, and the report has its seconds

## Out of scope

- The authors of planned posts (TPO2). A new acceptance suite: the time of acceptance is used up (order 461).
