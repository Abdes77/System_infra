# Keeper's repairs 9, E: `builder.data-rename-field` ran out of its 5 s (order 852)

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

## What is inferred, not shown

That the runner's disk held up the commits. It fits (writers only, processor free, any test), but
GitHub's log holds no measurement of it. The product and the 5 s limit were left as they are, so
the same stall can turn any database test red again.

## What was repaired: the follow-on

Vitest does not stop a case it gives up at the time limit. The case ran on, moved the draft all
cases share and removed the scripts of the stand-in under the next case.
`packages/server/test/ai-eval/alone.ts` (new) lets one run go at a time, for all three runners of
that folder: `runner.ts`, `intake-map-run.ts` and `ads-text/run.ts` (the last two were found by the
review; they replace process-wide hooks, settings and the console, and two runs at once left the
wrong ones in place). The builder's runner discards a draft left open before a case reads it. The
six test files that run cases wait after each test until no run is left, outside the next test's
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

`pnpm verify` on the final tree: running; its result goes to the chain session and in here.
