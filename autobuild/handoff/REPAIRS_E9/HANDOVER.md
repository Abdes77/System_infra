# Keeper's repairs 9, E: tests out of their 5 s while the database stands still (orders 852, 873)

Branch `claude/keeper-repairs-9-e`, from main 0f415bde37. No pull request opened, nothing merged.

## What happened in GitHub's run 51758967722, job tests (2)

- One write transaction of the case, `builder.draftApply`, stood still: the job's log has
  `tx.slow` for this file's tenant, 5,424 ms, printed while the next case ran. It then committed.
- In that span every file that wrote to the database stood still, and files without a database ran
  at their normal speed. `packages/server/test/comments/kpi.test.ts` began 2.2 s before the end of
  the span and took 2.2 s more than its median of 13 runs (4,336 ms, median 2,163 ms).
- The same job had a second such span at 09:19:45 to 09:19:50:
  `security/F-05-support-billing-portal.test.ts` took 5,377 ms (median 722 ms) and
  `isolation/health-ready.test.ts` beside it 7,905 ms (median 4,926 ms).
- In 11 other GitHub runs of 25 December the case took 308 to 484 ms.

So the job's database stood still, for whichever test wrote at that moment. It is not this case.

## What it is not

- Not pull request 243: the case makes the same 11 statements for the write before it
  (b0f3c081fd) and after it (0f415bde37), 2 to 3 ms of database time together. The read of older
  versions that 243 added is not made for this operation.
- No lock of another test was found. For most of the span no other database test file ran. Here,
  under `tools/test/under-load.mjs` with every lock wait over 100 ms logged, the case passed 12 of
  12, at most 1,202 ms, median 800 ms, and no such wait was on a table a draft write shares with
  other tenants.

## The second red: run 51768814859, tests (4), `procedures/inbox-admin.test.ts`

"adds a mailbox, proves it ..." took 5,046 ms; in 13 other runs 2,640 to 3,638 ms. NOT shown to
be the same standstill: the one database file beside it ran at its normal speed until 10:21:24.8,
and after that no other database file ran until the case was over, so the log cannot say.

## The cure (order 873): the database's setup

`tools/db/throwaway.mjs` (new): `pnpm db:setup` and every test run set the local server, on GitHub
and locally the same, so that no write waits for the disk (`fsync`, `synchronous_commit` and
`full_page_writes` off). Safe only because nothing in it is worth keeping; it is done only for a
server on this machine whose databases are all named `erp_*`. The next standstill names itself:
the server's log, which GitHub prints at the end of a job, has statements of 2 s or more and lock
waits of 1 s or more, without values; and every test run ends with one line of figures.
`.github/workflows/ci.yml` is unchanged: its `pnpm db:setup` step does it, and the rules of the
workflow's test want the test command as the last step of the job.

Proven here: a server whose disk was made to stand still for 5.4 s took 5,473 ms for one write
with the settings of before and 17 ms with these; a read took 10 and 7 ms. That is the pattern of
GitHub's log (writers only). The settings are in force after `pnpm db:setup` (a test holds it).
Inferred, only later runs on GitHub can show it: that the runner's disk was the cause, and that
the time-outs end.

Note: figures of `tools/kpi` and `tools/perf` taken on this server hold no wait for a disk.

## `store-answer.test.ts` and `export-delete.test.ts` (from track TADS): not at their limit

Cases of these two ran out of 5 s (5,006 to 5,013 ms) on a build machine of track TADS. Measured
here case by case, alone, with the new setup: the slowest case of
`packages/records/test/rollup/store-answer.test.ts` takes 483 ms, of
`packages/server-admin/test/export-delete/export-delete.test.ts` 2,086 ms (median on GitHub in 14
runs 2,114 ms). A case at 5,006 ms therefore waited; it did not work. Nothing was changed in them.
That machine had `fsync` on; its log shows no checkpoint near 5 s (the longest whole one 2.0 s), and
a slow commit would not have shown. So for the builders' lost runs a wait for the disk is likely,
not proven; which cases they were is not known. With the new setup the server's log will tell.

NEXT TO LOOK AT if a run is still lost with this setup in main: nearly all checkpoints are asked
for (2,410 of 2,426 there on one day, 337 in one verify here), the kind `create database` and
`drop database` ask for; each makes its caller wait. Fewer databases made and dropped in a run, or
`strategy file_copy` against `wal_log`, counted, not timed.

## What was repaired: the follow-on

Vitest does not stop a case it gives up at the time limit. The case ran on, moved the draft all
cases share and removed the scripts of the stand-in under the next case.
`packages/server/test/ai-eval/alone.ts` (new) lets one run go at a time, for all three runners of
that folder: `runner.ts`, `intake-map-run.ts` and `ads-text/run.ts` (the last two were found by the
review; they replace process-wide hooks, settings and the console, and two runs at once left the
wrong ones in place). The builder's runner discards a draft left open before a case reads it. The
six test files whose cases run under the 5 s limit wait after each test until no run is left, outside the next test's
time, those included that a given-up test starts directly after another.

Held by new cases in `builder.test.ts` (4), `intake-map.test.ts` (1) and `ads-text-run.test.ts`
(1); five of the six were seen red with their part of the repair taken out, the first with GitHub's very
message; the sixth only starts the runs its partner waits for. The wait after each test is proven in `builder.test.ts` only. A deliberate run with the
draft's row held for 5.4 s during the rename case, against Vitest's own limit (on 0dd0b81f, before
the review's repairs): before, three cases red (the rename, and two after it with CONFLICT);
after, only the rename case.

Not covered: a given-up test that does other slow work between two runs can still start its next
run inside the following test; the two then go one after the other.

## State

One independent review by an agent that did not see the work: first reading FAIL on completeness
(the two other runners, a given-up test that starts more runs), all taken up; second reading PASS,
with wording only, taken up here. No permission, sign-in or tenant isolation code was touched, and
no product code at all.

The setup had a review of its own (an agent that did not see the work, on Opus): PASS, with two
things to repair, both done: the guard now reads every variable that leads `psql` elsewhere
(`PGHOST` lists, `PGHOSTADDR`, `PGSERVICE`, `PGPORT`), and a developer's server with other
databases does not fail the test. These last repairs had no second reading (order 874).

`pnpm verify` on d817f63a5 (main 1f09ff9b0 merged): exit 0 in 3,494 s; 2,651 test files passed and 34
skipped, 114,642 tests passed and 63 skipped (this change skips none). `frozen --reviewed` and
`e2e-gate --reviewed`: exit 0. After it only this file changed. The run is far over the 1,000 s
goal of the whole gate; that is not looked at here. Two earlier runs were stopped because the tree
changed (after 42 minutes with 1,599 test files green and none red, and after 3 minutes).

Not verified: a run on GitHub with this branch; the browser suite; main after 1f09ff9b0.
