# TPO1S09c · The measure of a dead sign-in: KPO11

## Outcome

`node tools/kpi/posts.mjs --only KPO11 --gate` measures whether everybody hears of a dead sign-in within 24 hours and whether anything still leaves for its channels.

## Read

- docs/research/posts-sign-in.md: "Dead sign-in, lost page, missing right"
- autobuild/SPEC.md, "KPIs of this track"; docs/design/part-58.md section 11 (KPO11), case 16a
- tools/kpi/posts.mjs, tools/kpi/posts/{kpo15.mjs,kpo15-child.ts,lib.mjs}, tools/kpi/test/posts-costs.test.ts (TPO1S09b: use what is there)
- packages/server/src/posts/{jobs,seams}.ts (the job: TPO1S09d), channels/{down,check,tell}.ts; packages/server/src/connectors/down.ts

## Owns

- tools/kpi/posts/kpo11.mjs, kpo11-child.ts; one import and one line in tools/kpi/posts.mjs; the expected list in tools/kpi/test/posts.test.ts (`['KPO3', 'KPO11', 'KPO15']`); tools/kpi/test/posts-signin.test.ts
- docs/KPI_LOG.md and autobuild/kpi.json as `--record` writes them

## Do not change

- The code measured: a finding is reported as `STATUS: BLOCKED` with its seed. The rest of the runner, KPO3, KPO15.

## What to build

- **1,000 histories from a seed**, in a database of its own, over several days that pass **by taking the same hours off every stored time of a history** (channels, connection, `integration_oauth`, notices, waiting jobs and schedules), since Postgres' `now()` cannot be moved: sign-ins die at random moments, seen by each of the three signals; **a renewal is refused while the access token still lives**, with a check, a `test` or an `add` before it ends; **one network hangs for a day beside one that answers and whose sign-in dies** (answered behind the gate at once with `EgressError('timeout')`, never by waiting: a read ends after 5 s and nobody may change that; TPO1S09d's tests have the real wait); one sign-in serves Facebook and Instagram; a person loses one
  page while the sign-in lives; a new sign-in reaches only some of the pages; **the list is short for hours while the account itself still answers** (nobody may be told, the child cuts it out of the answer); a page is lost and the question for the account itself fails for up to three hours (under one hour when a claim is lost too: 22 hours, 10 minutes of a waiting chain and one more look); Meta's 190 with 492 (one channel) beside 190 with 463 (all); missing rights and throttling (nobody may be told); LinkedIn without a refresh token; a Google sign-in given for 3 days, whose renewal is then refused; a token that is refused again after our own renewal; lost claims of the schedule, killed runs, a new sign-in during a check; companies with 0, 1 and 201 admins; reused advertising connections. All on a shared database, which never sleeps: a sleeping dedicated one wakes for a schedule or a job that is due (TPO1S09d), which the tests of packages/jobs hold.
- **Two readings**: everybody who should be told is told within 24 hours of the death (0 missed, the longest time shown), **and nobody is told whose sign-in and page live** (0 false ones); calls that left for **any** channel of the connection after its first signal: 0 (`accounts` and `granted` ask for the sign-in, not for a channel, and go on: they are not counted). Planned
  targets come with TPO2, so calls through the door stand for them. When a sign-in died or a page was lost, and what the network was asked afterwards, comes from the pretended network's list.
- **`plantNames()`**, by the points of `postSeams`: `no-notice` (`tellLost`), `door-ignores-status` (`statusOf`), `daily-period` (`checkPeriod`, 24 hours in place of 10), `renewal-not-heard` (`renewalHook`). When a point is missing,
  `STATUS: BLOCKED` names it.
- A lost page whose second question is never answered is counted apart and shown, not as missed: nothing may be turned then (TPO1S09).
- About a minute where the result stays reliable, with several processes and not with fewer histories; the measured time goes into the report.

## Verify on this machine

- First `pg_ctlcluster 16 main start`. The gate does not run the full verify (`autobuild/CHAIN_C.md`, difference 8). You run it once, when your work and your lines in `docs/DECISIONS.md` are complete, with the machine to itself, **in parts**: the whole takes 80 to 120 minutes here with two test workers (an estimate), and a background command lasts 120 at most.
  `mkdir -p .tmp; node autobuild/steps/tpo1-verify.mjs TPO1S09c >> .tmp/verify-TPO1S09c.log 2>&1; echo "exit $?" >> .tmp/verify-TPO1S09c.log`, as a background command with a timeout of 7,200,000 ms. It is the gate GitHub runs: typecheck, lint, check, and every test file once, in eight shards. Wait with foreground commands of under ten minutes until the last line starts with `exit`.
  **Only a run that was cut off goes on** (time limit, restart, signal): start the same command again. **A red part makes the whole run red**: repair, then all parts again, never one part until it is green. A change of a file or a package begins anew too. Only at `exit 0`, copy its last line, which begins with `Verify: exit 0, in parts`, into `autobuild/reports/TPO1S09c.md`, alone on its line.
- While you work, run independent quick suites together. A test or script of yours should end in about a minute where it stays reliable.
- A failing test this step can have caused is repaired in the code. One it cannot touch, and that passes alone, and is of a known kind (order 591), is named in the report; then the **whole** run is started again, once, by the same command with `--again "<test file>: <why>"` behind the step's name. Red once more: it is not green, and the step is not done. Known:
  `packages/server/test/limits/import-start.test.ts` on a fresh `erp_test` (run `pnpm test tools/seed/platform.test.ts` once before). No limit is raised, no test loosened,
  skipped, dropped or retried. Leave no process running.
- You may add lines to `docs/DECISIONS.md`, at the end, under `## Final build, track TPO1`: `- TPO1S09c: <choice and why>`.
- Your report has these lines, each starting its line, repeated for each item, with `none` when there is nothing: `Open points:`, `For Fable:`, `For the live check:`, `Plan changes needed:`. Later
  steps read only them.

## For the reviewer

- You have not seen the work. Read the diff against this brief. Does the truth come from the network's side and never from the channel's status? Plant a fault of your own that the measure should find, for example a sibling channel that stays active.
- **This brief's rule for the verify command holds, not the one in `autobuild/RULES.md`** (a full run takes 80 to 120 minutes here). If you changed something, run this step's commands and the tests of the packages you
  touched, and write one line into `autobuild/reports/TPO1S09c.review.md`: the last line of a full run in parts (`node autobuild/steps/tpo1-verify.mjs TPO1S09c.review`, by the builder's rules), else `Verify: not run, <the commands you ran>`. A full run only when you changed
  `packages/egress`, `packages/db` or `packages/config`, or when the builder's log is missing and its report leaves doubt.
- List every changed frozen file by its full path, with your verdict. Write `Open points:` and `For Fable:` lines into your report too, each starting its line.

## Done when

- `node tools/kpi/posts.mjs --only KPO11 --gate` exits 0 with 1,000 histories and both readings at 0, false notices too; with `--plant all` it finds the four faults
- the same seed gives the same histories, and at least 20 of each of the two deaths printed in bold above
- KPO3 and KPO15 still pass; without `--only` all three are measured
- the reading is recorded with `--record --step TPO1S09c`, and the report has its seconds

## Out of scope

- The authors of planned posts (TPO2).
