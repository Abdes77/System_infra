# TADVS09C · [needs TADS] KAD21, second half: the report and the meters at size

- Mark: needs TADS.
- Requirements: Q41.2033, 2034. Print them: `node autobuild/steps/tadv-checks.mjs req Q41.2033 Q41.2034`

## Outcome

KAD21 has its whole reading: beside the events of 5,000 tenants, the report answers fast for a large tenant, the meters of all
tenants are written in time, and pages are not slower for it. And the tool no longer ends without a reading for a reason of its own.

## Read

- autobuild/steps/TADV-contract.md; tools/kpi/ads-reach.mjs, ads-reach-worker.ts and their test; autobuild/reports/TADVS09B.md
- autobuild/FINDINGS.md: TADV-F3 and TADV-F4 (`grep -nE "TADV-F[34]" autobuild/FINDINGS.md`): both are this step's
- packages/server/src/advertising/reach/{report,meters,off}.ts; packages/server/src/procedures/advertising/public.ts
- how TADS seeds accounts and figures: packages/server/test/advertising/figures-setup.ts (built on its branch) and
  tools/kpi/ads-server.mjs with `KAD11` and `KAD12` (TADSS29a and 30; planned, not built on 25 December 2026; the report of TADVS01B
  names what is there)
- packages/server/test/advertising/reach/statements.test.ts; its counter is `countStatements` of
  packages/server/test/support/statements.ts since the merge

## Owns

- tools/kpi/ads-reach.mjs, ads-reach-worker.ts, tools/kpi/test/ads-reach.test.ts
- packages/server/test/advertising/reach/statements.test.ts (rows)
- packages/server/src/advertising/reach/{report,meters,off}.ts, only for a defect the measurement finds, with a test
- docs/KPI_LOG.md and autobuild/kpi.json, written by the tool

## Do not change

- packages/server/test/advertising/reach/cases/**, cases.ts, cases.test.ts; `reach/may-read-report.ts` and
  `procedures/advertising/public.ts` (a permission; a need there is a finding for TADVS09D). The oracle and targets of the first
  half. TADS's code: a slow `adsReport` is a finding with its query plan, the target is recorded as `MISSED`, and the step goes
  on.

## Interfaces and what is settled

- **TADV-F4 is repaired here, not in TADVS09D, and first of all**: this step changes the tool anyway and measures again, while TADVS09D
  needs a tool that ends. The fault: `deliver` gives each kill `left / (kills still to come + 5)` events. The five to spare are used up
  when kills miss late, the shares shrink with every miss, small shares leave a worker nothing to be killed in, and so more kills
  miss. The repair is in how the events are **shared out**, a pure exported function with its own tests: an even share for each kill
  that keeps enough events back for at least 100 misses, wherever they fall. A trial on paper:

  | Misses | the share as it is | at most `10,000 / 205` a kill |
  | --- | --- | --- |
  | 35 spread over the first 95 hits, then 40 | out of events after 96 hits | 1,425 events left |
  | 50 over the first 98 hits, then 50 | out of events after 98 hits | 212 left |

  Both rows are tests, red on the old sharing, as is a run without a miss: **all** 10,000 events are still sent, those left over
  after the last kill at once. You may choose another formula that passes them.
- **What does not change for it:** 100 kills that count, `hit` and `hitWindow` as they are, 10,000 events, 100 tenants, 5 % delivered
  twice, the five counts and their 0, the planted faults with their own numbers, and exit 1 without a reading when the kills do not
  come together all the same. No kill is counted that hit nothing, and a run with a count that is not 0 is never repeated.
- **TADV-F3:** `recordPart` writes into docs/KPI_LOG.md, for every target that is `MISSED`, its `cause`, as autobuild/kpi.json has it; a
  missed target without a cause fails the reading. A test with one met and one missed target.
- `--only KAD21 --part rest [--gate]`: 5,000 tenants with `advertising.core`, 100 of them with 5 accounts and 400 days of figures.
  `--gate` exits by this part alone and only on correctness (each answer equals the seeded figures, each tenant's meters are
  written once with the right numbers) and on validity (enough calls). Time targets, recorded as `met` or `MISSED` with the cause
  (contract, section 1): p95 of 300 calls of `advertising.public.report` through the app as an administrator, `by: 'platform'` and
  `by: 'day'` over 400 days and `by: 'ad'` over 92 (target at most 500 ms each); all tenants' meters written by one worker
  (target: within one hour; the reading gives the minutes); p95 of `records.list` meanwhile as in the first half (at most 1.05
  times).
- The verdict of `KAD21` is a pass only when both parts are there, of the same product code, and no target is missed; it sets no
  exit code. `proof KAD21-events` runs again, because product code changed since TADVS09B.
- `statements.test.ts` gets a tenant with the meters' feature and the report's key on: still equal.

## Done when

- `node autobuild/steps/tadv-checks.mjs proof KAD21-rest TADVS09C`, `proof KAD21-events TADVS09C` and, because the tool changed, `proof
  KAD20 TADVS09C` pass (one after the other, in the background, before `save`)
- the two sequences of misses above end with 100 kills that count in the test of the share, and the test is red on the old one
- autobuild/kpi.json has KAD21 with both parts, every target `met` or `MISSED`, and a verdict; docs/KPI_LOG.md has the row, written by
  the tool with the cause of every miss; the report has `Targets:` and `Findings closed:` (TADV-F3, TADV-F4)
- `node autobuild/steps/tadv-checks.mjs tests packages/server/test/advertising/reach tools/kpi/test/ads-reach.test.ts` passes
- `C needs`, `C scope`, the three `--only` phases pass; last `C save TADVS09C`; the report has `Verify: exit 0 in <s> s`,
  `Rule 14:`, `Provides:`
- no process and no open port is left behind

## Out of scope

- Attack cases (TADVS09D).

## Review

By an agent that did not see the work, on Opus at high effort. It does not run `pnpm verify`; this replaces rule 4 of its rules
and point 4 of its prompt. Whether the seeded figures look like real ones (rows per day and ad); whether the calls are measured
where a customer would feel them; whether the new sharing out of the events makes KAD20 easier to pass in any way.
