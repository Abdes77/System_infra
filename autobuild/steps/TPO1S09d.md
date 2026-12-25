# TPO1S09d · The check every ten hours

## Outcome

Every sign-in is looked at in its turn, a network that hangs holds up nobody else, and a dead sign-in is told within a day at the latest.

## Read

- autobuild/SPEC.md Q58.107; docs/design/part-58.md 7.3 ("Token")
- packages/server/src/jobs/connections-oauth-refresh.ts (slices, budget, `again`); docs/HOWTO.md: "Add a job", "Add a schedule"; packages/jobs/src/run.ts lines 55 to 65 (20 s), 187 to 200 (`again`) and `runHandler`, registry.ts (`JobContext`, `JobResult`: what `loop` is for), drain.ts lines 70 to 75, 445 to 460 and 504 to 535, sleep.ts (its head); packages/server/src/routes/cron.ts (`DRAIN_BUDGET_MS`); packages/server/src/jobs/totals-sync.ts lines 1 to 20 (one loop a tenant)
- packages/server/src/posts/channels/{check,answer,down,tell,list}.ts, posts/seams.ts
- autobuild/reports/TPO1.proven.md, H-P2

## Owns

- **`endsAt`, one optional member, in packages/jobs/src/{registry,run}.ts**, with its case in packages/jobs/test/run.test.ts
- packages/server/src/posts/jobs.ts; one line in jobs/index.ts; three words in packages/server/test/background/schedules-may-wait.test.ts; packages/server/test/isolation-jobs/posts.ts; in posts/channels/check.ts: `wantCheck`, and the call of `tellEndsSoon` in the change of `checkConnection` that writes an answer
- the note of 5806 in posts/channels/list.ts, one point in posts/seams.ts; packages/server/test/posts/check-job.test.ts

## Do not change

- The jobs of other modules; the rest of packages/jobs (its keys, `again`, the drain); packages/server/src/connectors/**; what TPO1S09 says an answer turns.

## What to build

- **First `endsAt`** (ms) in `JobContext`: `runHandler` sets it from its `limitMs` when it starts the clock. **The limit is not always 20 s**: while no worker runs, the cron route drains the queues of all databases with 12 s in all (looking for and opening them included), and a job may start with 3 s left. A run cut off there counts as failed, loses its `again`, and after five attempts lies in the dead queue.
- **Job `posts.channels.check`**, feature `posts.core`, queue `bulk` (`automation` has one place a company and carries its workflows). **Its period is 10 hours; design 7.3 and the first spec said daily**: a schedule's next run is its claim plus the period, and a claim whose process
  dies before it sent the jobs is not made again (`claimSchedules`; proven, H-P2), so a daily one would miss 24 hours. With one lost claim the next look comes after little more than 22 h (below), which leaves almost two for second
  questions; a period of 12 hours would give 26 (DECISIONS line: the period, against the "daily" of design 7.3 and Q58.107, and this reason). A tenant without channels costs one read.
- **The schedule has no `mayWait`** (docs/HOWTO.md, "Add a schedule", step 5): a token that dies at the network is nothing somebody wrote. So a sleeping dedicated database (TS6C) wakes for it when it is due, and for a waiting `again` and a waiting `wantCheck` too (`Queue.nextWork` counts all three): sleep takes no hour off the 24. The test of the schedules that may not wait names it.
  The price: while a question is not answered, the chain comes back within 10 minutes and such a database does not fall asleep; with the answer the chain ends. Say so in the job's comment.
- **What is due.** `checked_at` is when the question was last **asked**, answered or not (the moment before it was sent). An answer sets `check_due_at` to **2 hours** later, not 9: `add`, `test` and a second question fall between two ticks, and what is not yet due at a tick waits for the one after. The longest gap with one lost claim is two periods plus this delay, 22 hours (a network with a price is an open point for TPO15); **a miss, or a second question not answered, to 1 hour later**;
  `not_configured`, `not_built`, a switch or a missing feature count as an answer here. **What is asked is a network of a connection** (TPO1S09), Facebook and Instagram of one sign-in each for itself. It is due with a channel whose `check_due_at` is null or over, **or whose connection has a `connected_at` later than `checked_at`**; ordered by `check_due_at`, nulls first. `checkConnection` (TPO1S09) writes both columns after every outcome; the job writes neither. A miss writes nothing else but the note of a page that is not listed.
- **A fair turn.** `checkConnection` gets `endsAt` as `until` (absent: 20 s after the start) and the run's `signal`, and starts a call only when its own time (5 s for a read) and 2 s are left. No transaction is open during a call. What is due stands in **one lane a vendor, the lanes at the same time**, in the order above: a vendor that hangs holds up its own only, and what was not answered stands behind the others for an hour. **An error of one stops no other**: it counts as a miss, both columns written in a change of their own, and the run fails only at its end,
  with a fixed text and the error's class, as connections-oauth-refresh.ts does; the queue's repeat then finds nothing due and goes on with the chain.
- **One chain a company**: every `again` of a scheduled run has `loop: true` (a plain one takes a new key each time, so while a vendor is down each tick would start one more chain beside the old). Without a wait while something due is left that this run did not ask; **after 60 s when it had no time to ask anything**, else the drain would call it again and again in its last seconds; else **read from the rows, not from this run**: at the earliest
  `check_due_at` that is less than 2 hours after its `checked_at` (a miss or a wanted look, also one of an earlier run), of connections that can be asked, **but never more than 10 minutes ahead**: a waiting run holds its key, and a tick whose own `again` finds it taken loses it; else none.
- **A run started by an event** (`wantCheck`) asks only what its event names, when it is due, and answers `again`, always without `loop`, only when it had no time to ask (after 60 s) or **when its network is due within the next minute** (for the rest of the wait: a queue that starts it a moment early would else lose the look). Due later than that: another look has been there, and it ends. A miss there is left to the chain, at the latest from the next tick on.
- **Nothing in this job is written with `ctx.commit`**, though docs/HOWTO.md names it for an effect on the database: it records the event as done, and the `again` or the repeat of a wanted look would end as `skipped` (packages/jobs/src/run.ts). Each change is a `commitChange(ctx.db, …)` of its own, as in connections-oauth-refresh.ts, and may be repeated.
- **Whom to tell is read once a run** (tell.ts), before the first question, and handed to each `checkConnection`, and only when a channel is `active` or `paused`: read after the last answer it could outlast the run, and nothing would be turned.
- **Before it asks**, without a request: every `active` channel whose connection is missing, disabled, without a sign-in or has `refresh_failed_at` is turned through `channelsDown`, looked at again under the locks. No request can ever report these: the sender answers `sign_in_again` before one leaves. **Their connections are not due** until a new sign-in: neither asked nor a reason for `again`, else a dead one would call the job again and again.
- It notes for each network whether it is configured (`post_network_note`), at most once an hour and process; `list` does the same.
- `tellEndsSoon` (TPO1S08c) is called with each written answer. `wantCheck` queues the job for its time (`runAt` is the very `check_due_at` its update gives back, no second clock), once for a network of a connection while one waits, when `test` or the door calls it; inside the job the chain does that.
- Seam for TPO1S09c in `postSeams`: `checkPeriod`.

## Verify on this machine

- First `pg_ctlcluster 16 main start`. The gate does not run the full verify (`autobuild/CHAIN_C.md`, difference 8). You run it once, when your work and your lines in `docs/DECISIONS.md` are complete, with the machine to itself, **in parts**: the whole takes 80 to 120 minutes here with two test workers (an estimate), and a background command lasts 120 at most.
  `mkdir -p .tmp; node autobuild/steps/tpo1-verify.mjs TPO1S09d >> .tmp/verify-TPO1S09d.log 2>&1; echo "exit $?" >> .tmp/verify-TPO1S09d.log`, as a background command with a timeout of 7,200,000 ms. It is the gate GitHub runs: typecheck, lint, check, and every test file once, in eight shards. Wait with foreground commands of under ten minutes until the last line starts with `exit`.
  **Only a run that was cut off goes on** (time limit, restart, signal): start the same command again. **A red part makes the whole run red**: repair, then all parts again, never one part until it is green. A change of a file or a package begins anew too. Only at `exit 0`, copy its last line, which begins with `Verify: exit 0, in parts`, into `autobuild/reports/TPO1S09d.md`, alone on its line.
- While you work, run independent quick suites together. A test or script of yours should end in about a minute where it stays reliable.
- A failing test this step can have caused is repaired in the code. One it cannot touch, and that passes alone, and is of a known kind (order 591), is named in the report; then the **whole** run is started again, once, by the same command with `--again "<test file>: <why>"` behind the step's name. Red once more: it is not green, and the step is not done. Known:
  `packages/server/test/limits/import-start.test.ts` on a fresh `erp_test` (run `pnpm test tools/seed/platform.test.ts` once before). No limit is raised, no test loosened,
  skipped, dropped or retried. Leave no process running.
- You may add lines to `docs/DECISIONS.md`, at the end, under `## Final build, track TPO1`: `- TPO1S09d: <choice and why>`.
- Your report has these lines, each starting its line, repeated for each item, with `none` when there is nothing: `Open points:`, `For Fable:`, `For the live check:`, `Plan changes needed:`. Later
  steps read only them.

## For the reviewer

- You have not seen the work. Read the diff against this brief. For what the whole-branch review (TPO1S18, Fable) should look at again, write one line each: `For Fable: …`. Can a connection be asked without end, or never? Kill the process at each await, let a vendor hang, and count the requests a vendor gets in a day.
- **This brief's rule for the verify command holds, not the one in `autobuild/RULES.md`** (a full run takes 80 to 120 minutes here). If you changed something, run this step's commands and the tests of the packages you
  touched, and write one line into `autobuild/reports/TPO1S09d.review.md`: the last line of a full run in parts (`node autobuild/steps/tpo1-verify.mjs TPO1S09d.review`, by the builder's rules), else `Verify: not run, <the commands you ran>`. A full run only when you changed
  `packages/egress`, `packages/db` or `packages/config`, or when the builder's log is missing and its report leaves doubt.
- List every changed frozen file by its full path, with your verdict. Write `Open points:` and `For Fable:` lines into your report too, each starting its line.

## Done when

- a sign-in dies one minute after a check and the next claim is lost: told within 24 hours (the rows' times are moved back: Postgres' `now()` cannot be moved); the same for a channel added two hours after a tick, with the claim after next lost
- 10 channels that answer after 4 s each: no run is cut off, all are checked, none twice; Meta hangs on the oldest of three connections and LinkedIn and Google answer: both are checked in the first run, Meta's first is asked once an hour and its others have their turn; 500 at once: one question an hour; a dead sign-in whose channels are all `sign_in_again` stands before nine others: asked once, and all nine have their turn; one whose `facts` throws stands first: the others are asked, the error's text is in no failure row
- **`timeLimitMs` 12,000 and a vendor that hangs: `again`, not failed**, and the miss is written; 3,000: nothing asked, one `again` after 60 s; `endsAt` in packages/jobs with and without `timeLimitMs`
- **a vendor that hangs over five ticks and three `wantCheck`: never more than two waiting jobs of the chain, one again after the next wake, and one question an hour for each network**; a chain that waits, then a tick with more due than one run can ask: the rest is begun within 10 minutes; a wanted look whose job starts one second early: asked, once; one that turns a dead channel without asking and then answers `again`, and one whose run throws after such a turn: the next run asks
- two connections of one vendor, both signed in anew an hour ago, and the vendor hangs: each is asked once an hour, and no `again` without a wait follows once both were asked; the first is missed and the second answers in the next run: the first is asked again after an hour; a new sign-in while the question is out: due at once; 3,000 members, and the last question of a run finds a dead sign-in: turned and told in that run
- a renewal refused with 50 minutes left on the access token, then the check: `sign_in_again` stays; an `active` channel written by SQL on a connection that is missing, disabled, without a sign-in, or with `refresh_failed_at`: turned and told by the next check, 0 requests, and no `again` for them
- the end of LinkedIn's sign-in without a refresh token (60 days) is warned of twice; opening the list writes the row of 5806, once an hour at most

## Out of scope

- What an answer turns (TPO1S09); unused sign-ins (TPO1S09e); the notices themselves (TPO1S08c); KPO11 (TPO1S09c).
