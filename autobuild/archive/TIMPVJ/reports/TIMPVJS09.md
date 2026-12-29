STATUS: DONE

# TIMPVJS09 report

Added `packages/server/test/live/intake-jobber.live.test.ts`, `INTAKE_JOBBER_ACCESS_TOKEN=` in `.env.example`, four rows in `docs/KPI_LOG.md`, two `- TIMPVJS09:` lines in `docs/DECISIONS.md`. No request went to Jobber; the live check was not run.

## Terms

`https://www.getjobber.com/terms-of-service/`: the terms of service and the Developer Center's documentation (https://developer.getjobber.com/docs/) answered 403 to automated reading on 24 December 2026; the Developer Center's own terms were never asked for, because we know no address for them: look for them from that site. A person must read them in a browser; where an answer is unclear the key stays off.

- May a customer's own token be pasted: not read at the source. The notes report no rule about it; the documented way in is the OAuth sign-in of a Developer Center app, and no way in by a pasted token is built (board order 507).
- May a competing product use the API: not read at the source. The notes report that the Terms of Service bar staff, contractors, agents and affiliates of companies offering such software from using the service without Jobber's written permission (jobber.md, from an excerpt that may be about four years old; JOBBER_FACTS.md did not find the clause again).
- Is an approval or a written consent needed: not read at the source. The notes report that an unreviewed (Draft) app is blocked beyond 5 paying accounts, that the road is called open only to "specific, approved" customers and developers, and that a competing company needs written permission; one integrator reports that only an account on the Plus plan can allow a custom app.
- What limits: not read at the source. The notes report 2,500 requests in 5 minutes per app and account, a pool of query cost (10,000 points, 500 a second restored, by our reading) and 5 paying accounts for a draft app; limits on storing or moving data may stand in the Developer Center terms, which were not read.

## Readings

`.tmp/intake-sources/jobber.json`: rows 915, missing 0, repeated 0, pages 34, stops 34, requests 1633, badRequests 0, badBuilds 0, planted 2, found 0. Fake only: Jobber was not called.

K6 shell: 321.44 kB at the start, 319.83 kB now
K6 shell at the merge base: 319.8 kB

(Merge base b069e2035, `pnpm bundle:report` in a worktree outside the tree, removed after. Navigation p95 94.4 ms, target met.)

## Commands

Verify: exit 0 in 3897 s

- `env -u INTAKE_JOBBER_ACCESS_TOKEN pnpm test:live intake-jobber`: exit 0, 11 s; "live intake-jobber: skipped, INTAKE_JOBBER_ACCESS_TOKEN is not set", 1 skipped.
- `node autobuild/steps/timpvj-checks.mjs types TIMPVJS09`: exit 0, 7 s, "ok".
- `pnpm test packages/server/test/intake/sources`: exit 0, 227 s, 17 files, 1493 tests passed.
- `node autobuild/steps/timpvj-checks.mjs figures`: exit 0, under 1 s, "ok".
- `pnpm accept:run --only check:selftest,frozen:reviewed,e2e-gate:reviewed --strict`: exit 0, 23 s, three suites pass.
- `K6_STEP=TIMPVJS09 pnpm kpi:k6 --gate`: exit 0, 153 s, "target met".
- typecheck and lint phases: exit 0, 52 s. `node tools/verify.mjs --only check`: exit 0, 79 s.
- `node autobuild/steps/timpvj-checks.mjs readings` and `full TIMPVJS09`: run after this report was written (the named exception to rule 13).

### The full run, two runs

1. `pnpm verify`: exit 1 after 3044 s. typecheck, lint and check passed; 1 of 97,639 tests failed, in `packages/server/test/background/totals-plan.test.ts` (`totals.plan > plan-publish`, a rollup counted as `created` and `kept` differently). The file is outside this track (it came with TS9BS09 and touches nothing this track changed). Copy: `.tmp/jobber-verify-TIMPVJS09-run1.json`.
   Alone, `pnpm test packages/server/test/background/totals-plan.test.ts` three times: 12 of 12 passed each time. So it is taken as a failure under load; worth a line in the closing report as a flaky test outside the track.
2. `taskset -c 0-2 pnpm verify`: exit 0 after 3897 s. Its `.tmp/verify/vitest.json` is the copy `.tmp/jobber-verify-TIMPVJS09.json`. Before each run: `prune-test-tenants --all` and `vacuum analyze` on erp_test.

## The body on the fake

A throwaway `packages/server/test/connectors/jobber-throwaway.test.ts` (deleted before the full run) ran the live file unchanged against `jobberWorld()`: `egressFromEnv` replaced by `createTestEgress` to a local TLS server, a made-up token whose payload has three read scopes. The live test passed. It wrapped the server so that every request body went through `checkDocument`: all 57 documents of the connector were sent, and the only texts that did not pass are the introspection and the counts with a filter (the fake refused them and the test survived).

A search of the printed lines for the token and for every text of the made-up data of 4 characters or more (2,869 texts, gathered from the fake's answers to all 57 documents) found nothing.

Also tried the same way: notes hidden (`world.hide('Note','nulls')`: each list with a count of notes was asked again without it and said "hidden: notes"; `client_notes` itself stayed `not_allowed`), a token with a writing scope (failed with "the app may write: tick read only"), and the introspection answered from the fake's schema with one added status filter (names and members printed, the count `archived` asked and printed as refused).

Lines printed (the `THROWAWAY` lines are the throwaway's own):

```
live intake-jobber: scopes: 3 granted, 0 that write
live intake-jobber: account: status 200, ok, cost ours 3 requested 3 actual 3, 283 bytes of 4194304
live intake-jobber: page of clients (first 50): status 200, ok, rows 50, cost ours 3350 requested 3350 actual 1851, 45233 bytes of 4194304
live intake-jobber: order of clients: by updatedAt ascending, by createdAt all equal, by the number in the id ascending
live intake-jobber: page of properties (first 50): status 200, ok, rows 50, cost ours 1450 requested 1450 actual 951, 22488 bytes of 4194304
live intake-jobber: order of properties: by updatedAt none, by createdAt none, by the number in the id ascending
live intake-jobber: page of requests (first 50): status 200, ok, rows 50, cost ours 800 requested 800 actual 751, 20812 bytes of 4194304
live intake-jobber: order of requests: by updatedAt ascending, by createdAt all equal, by the number in the id ascending
live intake-jobber: page of quotes (first 50): status 200, ok, rows 45, cost ours 2050 requested 2050 actual 1306, 28906 bytes of 4194304
live intake-jobber: order of quotes: by updatedAt ascending, by createdAt all equal, by the number in the id ascending
live intake-jobber: page of jobs (first 50): status 200, ok, rows 50, cost ours 2000 requested 2000 actual 1346, 34422 bytes of 4194304
live intake-jobber: order of jobs: by updatedAt ascending, by createdAt all equal, by the number in the id ascending
live intake-jobber: page of visits (first 50): status 200, ok, rows 50, cost ours 1550 requested 1550 actual 1000, 29464 bytes of 4194304
live intake-jobber: order of visits: by updatedAt none, by createdAt all equal, by the number in the id ascending
live intake-jobber: page of invoices (first 50): status 200, ok, rows 50, cost ours 2500 requested 2500 actual 1411, 38406 bytes of 4194304
live intake-jobber: order of invoices: by updatedAt ascending, by createdAt all equal, by the number in the id ascending
live intake-jobber: page of users_activated (first 50): status 200, ok, rows 50, cost ours 650 requested 650 actual 601, 12335 bytes of 4194304
live intake-jobber: order of users_activated: by updatedAt none, by createdAt none, by the number in the id ascending
live intake-jobber: page of users_deactivated (first 50): status 200, ok, rows 20, cost ours 650 requested 650 actual 241, 5161 bytes of 4194304
live intake-jobber: order of users_deactivated: by updatedAt none, by createdAt none, by the number in the id ascending
live intake-jobber: page of quote_lines (first 20): status 200, ok, rows 20, cost ours 4840 requested 4840 actual 844, 19426 bytes of 4194304
live intake-jobber: order of quote_lines: by updatedAt none, by createdAt none, by the number in the id ascending
live intake-jobber: page of client_notes (first 50): status 200, ok, rows 50, cost ours 2100 requested 2100 actual 194, 10299 bytes of 4194304
live intake-jobber: order of client_notes: by updatedAt none, by createdAt none, by the number in the id ascending
live intake-jobber: page of clients since a time: status 200, ok, rows 50, cost ours 3350 requested 3350 actual 1851, 45233 bytes of 4194304
live intake-jobber: page of requests since a time: status 200, ok, rows 50, cost ours 800 requested 800 actual 751, 20812 bytes of 4194304
live intake-jobber: page of quotes since a time: status 200, ok, rows 45, cost ours 2050 requested 2050 actual 1306, 28906 bytes of 4194304
live intake-jobber: page of invoices since a time: status 200, ok, rows 50, cost ours 2500 requested 2500 actual 1411, 38406 bytes of 4194304
live intake-jobber: page of jobs, newest first: status 200, ok, rows 50, cost ours 2000 requested 2000 actual 1262, 31560 bytes of 4194304
live intake-jobber: jobs newest first: in that order yes
live intake-jobber: page of clients (first 100): status 200, ok, rows 100, cost ours 6700 requested 6700 actual 3732, 133996 bytes of 4194304
live intake-jobber: page of bare parents of quote_lines: status 200, ok, rows 45, cost ours 100 requested 100 actual 46, 2016 bytes of 4194304
live intake-jobber: rest of quote_lines: status 200, ok, rows 4, cost ours 602 requested 602 actual 47, 1256 bytes of 4194304
live intake-jobber: page of bare parents of client_notes: status 200, ok, rows 50, cost ours 100 requested 100 actual 51, 2371 bytes of 4194304
live intake-jobber: rest of client_notes: status 200, ok, rows 1, cost ours 202 requested 202 actual 6, 462 bytes of 4194304
live intake-jobber: definitions of clients TEXT: status 200, ok, rows 5, cost ours 250 requested 250 actual 21, 883 bytes of 4194304
live intake-jobber: definitions of clients NUMERIC: status 200, ok, rows 2, cost ours 250 requested 250 actual 9, 546 bytes of 4194304
live intake-jobber: definitions of clients TRUE_FALSE: status 200, ok, rows 1, cost ours 250 requested 250 actual 5, 436 bytes of 4194304
live intake-jobber: definitions of clients AREA: status 200, ok, rows 1, cost ours 250 requested 250 actual 5, 431 bytes of 4194304
live intake-jobber: definitions of clients DROPDOWN: status 200, ok, rows 1, cost ours 250 requested 250 actual 5, 454 bytes of 4194304
live intake-jobber: definitions of clients LINK: status 200, ok, rows 1, cost ours 250 requested 250 actual 5, 437 bytes of 4194304
live intake-jobber: definitions of properties TEXT: status 200, ok, rows 1, cost ours 250 requested 250 actual 5, 437 bytes of 4194304
live intake-jobber: definitions of properties NUMERIC: status 200, ok, rows 0, cost ours 250 requested 250 actual 1, 311 bytes of 4194304
live intake-jobber: definitions of properties TRUE_FALSE: status 200, ok, rows 0, cost ours 250 requested 250 actual 1, 311 bytes of 4194304
live intake-jobber: definitions of properties AREA: status 200, ok, rows 0, cost ours 250 requested 250 actual 1, 311 bytes of 4194304
live intake-jobber: definitions of properties DROPDOWN: status 200, ok, rows 1, cost ours 250 requested 250 actual 5, 447 bytes of 4194304
live intake-jobber: definitions of properties LINK: status 200, ok, rows 0, cost ours 250 requested 250 actual 1, 311 bytes of 4194304
live intake-jobber: definitions of quotes TEXT: status 200, ok, rows 0, cost ours 250 requested 250 actual 1, 311 bytes of 4194304
live intake-jobber: definitions of quotes NUMERIC: status 200, ok, rows 1, cost ours 250 requested 250 actual 5, 436 bytes of 4194304
live intake-jobber: definitions of quotes TRUE_FALSE: status 200, ok, rows 0, cost ours 250 requested 250 actual 1, 311 bytes of 4194304
live intake-jobber: definitions of quotes AREA: status 200, ok, rows 0, cost ours 250 requested 250 actual 1, 311 bytes of 4194304
live intake-jobber: definitions of quotes DROPDOWN: status 200, ok, rows 0, cost ours 250 requested 250 actual 1, 311 bytes of 4194304
live intake-jobber: definitions of quotes LINK: status 200, ok, rows 0, cost ours 250 requested 250 actual 1, 311 bytes of 4194304
live intake-jobber: definitions of jobs TEXT: status 200, ok, rows 1, cost ours 250 requested 250 actual 5, 435 bytes of 4194304
live intake-jobber: definitions of jobs NUMERIC: status 200, ok, rows 0, cost ours 250 requested 250 actual 1, 311 bytes of 4194304
live intake-jobber: definitions of jobs TRUE_FALSE: status 200, ok, rows 0, cost ours 250 requested 250 actual 1, 311 bytes of 4194304
live intake-jobber: definitions of jobs AREA: status 200, ok, rows 0, cost ours 250 requested 250 actual 1, 311 bytes of 4194304
live intake-jobber: definitions of jobs DROPDOWN: status 200, ok, rows 0, cost ours 250 requested 250 actual 1, 311 bytes of 4194304
live intake-jobber: definitions of jobs LINK: status 200, ok, rows 0, cost ours 250 requested 250 actual 1, 311 bytes of 4194304
live intake-jobber: definitions of invoices TEXT: status 200, ok, rows 1, cost ours 250 requested 250 actual 5, 440 bytes of 4194304
live intake-jobber: definitions of invoices NUMERIC: status 200, ok, rows 0, cost ours 250 requested 250 actual 1, 311 bytes of 4194304
live intake-jobber: definitions of invoices TRUE_FALSE: status 200, ok, rows 0, cost ours 250 requested 250 actual 1, 311 bytes of 4194304
live intake-jobber: definitions of invoices AREA: status 200, ok, rows 0, cost ours 250 requested 250 actual 1, 311 bytes of 4194304
live intake-jobber: definitions of invoices DROPDOWN: status 200, ok, rows 0, cost ours 250 requested 250 actual 1, 311 bytes of 4194304
live intake-jobber: definitions of invoices LINK: status 200, ok, rows 0, cost ours 250 requested 250 actual 1, 311 bytes of 4194304
live intake-jobber: definitions of team TEXT: status 200, ok, rows 1, cost ours 250 requested 250 actual 5, 441 bytes of 4194304
live intake-jobber: definitions of team NUMERIC: status 200, ok, rows 1, cost ours 250 requested 250 actual 5, 436 bytes of 4194304
live intake-jobber: definitions of team TRUE_FALSE: status 200, ok, rows 0, cost ours 250 requested 250 actual 1, 311 bytes of 4194304
live intake-jobber: definitions of team AREA: status 200, ok, rows 0, cost ours 250 requested 250 actual 1, 311 bytes of 4194304
live intake-jobber: definitions of team DROPDOWN: status 200, ok, rows 0, cost ours 250 requested 250 actual 1, 311 bytes of 4194304
live intake-jobber: definitions of team LINK: status 200, ok, rows 0, cost ours 250 requested 250 actual 1, 311 bytes of 4194304
live intake-jobber: visits: 50, naming nobody 12; activated users 55; no visit names anybody while users answers: no
live intake-jobber: introspection: status 200, refused
live intake-jobber: count of clients without a filter: 163
live intake-jobber: count of clients with isArchived true: refused
live intake-jobber: count of clients with isArchived false: refused
live intake-jobber: clients by isArchived: without a filter 163, both states not told
live intake-jobber: count of clients with isLead true: refused
live intake-jobber: count of clients with isLead false: refused
live intake-jobber: clients by isLead: without a filter 163, both states not told
live intake-jobber: count of requests without a filter: 80
live intake-jobber: count of requests archived: not asked, no member of the filter is told
live intake-jobber: count of quotes without a filter: 45
live intake-jobber: count of quotes archived: not asked, no member of the filter is told
live intake-jobber: count of jobs without a filter: 120
live intake-jobber: count of jobs archived: not asked, no member of the filter is told
live intake-jobber: count of users without a filter: 75
live intake-jobber: users: without a filter 75, both states 75
live intake-jobber: cursor: neither
live intake-jobber: page of clients after the cursor: status 200, ok, rows 50, cost ours 3350 requested 3350 actual 1882, 89070 bytes of 4194304
live intake-jobber: used cursor changed by one character: status 200, refused, cost ours 3350 requested 3350 actual 0, 238 bytes of 4194304
live intake-jobber: used cursor changed by one character: refused
live intake-jobber: filter at the time of a row: that row does not come
live intake-jobber: version: 2026-09-25, warns no
live intake-jobber: failures: 0
THROWAWAY sent 74, distinct 67
THROWAWAY not passed: introspection: __type :: query { __type(name: "Query") { name kind fields(includeDeprecated: true) { name
THROWAWAY not passed: Field "isArchived" is not defined by type "ClientFilterAttri :: query { clients(first: 1, filter: { isArchived: true }) { totalCount } }
THROWAWAY not passed: Field "isArchived" is not defined by type "ClientFilterAttri :: query { clients(first: 1, filter: { isArchived: false }) { totalCount } }
THROWAWAY not passed: Field "isLead" is not defined by type "ClientFilterAttribute :: query { clients(first: 1, filter: { isLead: true }) { totalCount } }
THROWAWAY not passed: Field "isLead" is not defined by type "ClientFilterAttribute :: query { clients(first: 1, filter: { isLead: false }) { totalCount } }
THROWAWAY connector documents not sent: 0 of 57
```

## Done when

- Live test without its variable: the first command above. Documents and `checkDocument`, and the lines of the body on the fake: the section above.
- `docs/KPI_LOG.md`: `git diff --numstat` gave 3 rows added by hand and 1 by the K6 command, 0 removed (KIMP20, KIMP21, KIMP22, K6).
- All commands exit 0 (the first full run is told above); `## Terms`, `K6 shell:` and `Verify:` are above.

## For TIMPVJS10

- The `docs/HUMAN_TODO.md` entry of the skipped live check: needs the terms answered first, then a Jobber test account, an access token made by hand (about an hour), variable `INTAKE_JOBBER_ACCESS_TOKEN`, command `pnpm test:live intake-jobber`. The four `## Terms` lines come first.
- What the live test does not settle even when run: fault codes of the server, the answer to a stale cursor, the token answer.

Deviations: the page of clients is asked at 50 and once more at 100, other lists at 50 and quote parents at 20. "The test says which of the two was hidden" is told from the type or member name in the first answer's errors (else "not told which of the two"), after one retry without both counts. The counts `archived` are asked only when the introspection names the filter member. The test needs no database. A rate-limited answer is asked again up to twice after the refill time.

Skipped: the live check (`pnpm test:live intake-jobber` with a token): waits for Jobber's terms; its `docs/HUMAN_TODO.md` entry is TIMPVJS10's (brief).

Existing code: none searched for; the step is the connector's own live check, built on the connector's operations, the gate and the test schema.
