# Review of the plan of TWS18

Three critics on Opus at high (23 December 2026): architecture (12 findings), step design (13), cost (14). All were checked against the code. `ab.mjs validate` reports no error and no warning. Every mode of `autobuild/steps/tws18-checks.mjs` was tried in a throwaway clone, a passing and a failing case each.

## Procedures for the session that runs the build

The gate prints the next action together with its result, so a change of the plan between two steps needs a pause **before** the gate. `gate` works while the run is paused.

**1. Fable or Opus for TWS18S05 and for the review of TWS18S05b.** Fable is the default.

1. While the review of TWS18S04 runs, read the usage: `get_session` without an argument gives this session's id; `list_events` with that `session_id`, `kinds: ["rate_limit_event"]`, `limit: 100`. In the newest event, `rate_limit_info.usageScopes.*.utilization` is Fable's own meter, without it `unifiedWindows.seven_day.utilization` counts.
2. **Under 0.70, or unknown** (no such event; ask the chain session once and do not wait): change nothing. The step starts on Fable.
3. **0.70 or more**: `node autobuild/ab.mjs pause "S05 on Opus"`; when the reviewer of S04 is done, `node autobuild/ab.mjs gate --wait 540`. When it passed: in `autobuild/plan.json` set `model` of TWS18S05 to `opus` and `review.model` of TWS18S05b to `opus`; add the rows below; `node autobuild/ab.mjs replan`; `node autobuild/ab.mjs resume`; `node autobuild/ab.mjs next`. When
   the gate failed: `resume`, `next`, and start again at the pause.
4. **Fable is refused when the agent starts** (its name, or its limit): start the printed prompt on `opus` at `high` instead, the one exception to "do not change the model". When that agent is done and before the gate, add the row.
5. Before TWS18S05b's review starts, read the usage again; at 0.70 or more do as in 4.

Rows at the end of `autobuild/FABLE_OWED.md` (the gate looks for the step's id; a row belongs only to a review that ran on Opus):

```
| TWS18 | TWS18S05 | independent review of the public door (tickets, counters, sum, key), done on Opus at high | commits of TWS18S01, S02, S04 |
| TWS18 | TWS18S05b | review of the repairs to the public door, done on Opus at high | commit of TWS18S05b |
```

**2. No MUST and no SHOULD from TWS18S05: take TWS18S05b out.** While the agent of S05 works: `node autobuild/ab.mjs pause "S05b needed?"`. When it is done: `gate --wait 540`, then `grep -E '^### TWS18-F[0-9]+ (MUST|SHOULD)' autobuild/reports/TWS18S05.md`. Nothing found: delete the step TWS18S05b from `autobuild/plan.json`, set `depends_on` of TWS18S06 to TWS18S03b, TWS18S03c and
TWS18S05, and `node autobuild/ab.mjs replan`. In every case then `resume` and `next`. Forgetting this costs a step, never a repair.

**3. Fable nowhere else.** In a rescue never `node autobuild/ab.mjs retry` (it takes the strongest tier); use `replan` with a corrected step on `opus` at `high`. A third review try printed on `fable` for a step other than TWS18S05b is started on `opus` at `high`.

**4. A red acceptance (TWS18S07 reports BLOCKED).** `replan`: TWS18S07a repairs on `opus` at `high` (review `opus`, for the door `fable` as in procedure 1), TWS18S07b is the acceptance again, its brief and its checks `verified` and `says` with the new id.

**5. The closing message** carries the two lines for TWS1's spec and the hand-over of `ticket.ts` from autobuild/reports/TWS18S07.md. After merging `main`, when packages/site exists, do that hand-over with a builder on `opus` and run what the line names.

## Findings: architecture

| # | | What was done |
| --- | --- | --- |
| 1 | applied | Two lanes, each capped at `perAddress.max` with trusted sendings included; `proofAfter` over `perAddress.max` is a `TypeError`; no address counts under one fixed word; the factor of two is in the decisions, the HOWTO and the tests |
| 2 | applied | `Ticket.digest`, claimed as `site.sending`; other words give `key_reused`, answered by the new `askAgain`; cases in sites-door.test.ts |
| 3 | applied | "512 MB" means added by one picture; absolute peak reported; 1 GB instance in the decisions, HOWTO, ARCHITECTURE and the closing message |
| 4 | applied | 8 s waiting (`waitMs`, up to 60 s for jobs) and 10 s work, so an answer within 20 s; only `picture_busy` is worth another try |
| 5 | applied | Limit admitted in the decisions; KWS9 reports an office behind a robot's address, ungated |
| 6 | applied | On `confirm` the client fetches a new `script` ticket, the `plain` one only when that fails |
| 7 | applied | `proofAfter` 0 to `perAddress.max`; 0 means trust is always lost |
| 8 | applied differently | `autobuild/specs/**` is closed to steps (RULES.md), so the two lines for TWS1 are in the acceptance report and the closing message, and in the head comment TWS1 has to read; BUILD_REPORT keeps Q45.1805 open until TWS1 |
| 9 | applied, the sweep not | A counter over its limit is remembered in the process and not written again, bounded map; many addresses stay an admitted limit. No sweep from the door: it scans the whole table, which does not belong in a public process with a 2 s limit, and the sign-in codes run it. A challenge still costs 1 ms a request |
| 10 | applied | PNG rebuilt from its five needed chunks before the decoder |
| 11 | applied | Transparent pixels must not colour the edges, with a test; the method is a hint |
| 12 | applied | 10 s to read a body |

## Findings: step design

| # | | What was done |
| --- | --- | --- |
| 1, 2 | applied | `verify` writes a committed record with a hash of the content outside autobuild/ and docs/; `verified` is in the gate of every step that changes code, compares the hash and the report's seconds. A record can still be typed by hand; more than that was not built |
| 3 | applied | The helper's SHA-256 is the first check of every step, in both phases, and the file is under `protect` |
| 4 | applied | S05's gate demands a passing case in `review.test.ts`; S05b's gate compares the file with S05's commit in both phases. One file only, as pictures left that review |
| 5 | applied | `docs/HUMAN_TODO.md` allowed |
| 6 | applied | `under-load.mjs` readings in S03 and S03b, `ALONE_FILES` entries allowed and nothing else in vitest.config.ts; shorter test times demanded |
| 7 | applied | Answers and findings must name each other; case does not matter |
| 8 | applied | Mode `probes` compares what S05 changed with the last commit |
| 9 | applied | Cheap checks first |
| 10 | applied | Mode `ticket` in S02 and S05b; the hand-over names importers and commands |
| 11 | applied | TWS18S03c |
| 12 | applied | `ImageData` in the hints of S03 |
| 13 | applied differently | S03b is built on Opus, so what it finds is repaired in the step; BLOCKED would have parked the test and cost a second step |

## Findings: cost

| # | | What was done |
| --- | --- | --- |
| 1, 2 | applied | Procedure 1, markers in the titles, unknown usage means Fable |
| 3 | applied | S05b is reviewed on Fable, door repairs only |
| 4 | applied | S05 covers the door, `ticket.ts` and KWS9; pictures get attack questions for the Opus reviewers of S03 and S03b; SPEC.md corrected, line in docs/DECISIONS.md |
| 5 | applied | `max_attempts` 2. A list `models` without `fable` is not possible: `validate` refuses a step or review on a tier outside it. Two ways to Fable remain in `ab.mjs`, see procedure 3. The conflict with CHAIN.md (4) goes to the chain session |
| 6, 7 | applied | S06 documents, S07 acceptance without a review; e2e, K1, K2 and KWS9 run once, in the gate; red goes to BLOCKED and procedure 4 |
| 8 | applied | "For the reviewer" in TWS18-verify.md: no full verify without a change outside autobuild/ and docs/, else again |
| 9 | applied differently | see step design 13 |
| 10 | applied | Procedure 2 |
| 11 | applied | The wrong run is small and writes nothing; 4 minutes aimed at |
| 12 | applied | `findings` and `repaired` demand the row when the review ran on Opus |
| 13 | applied | `check:licences`, `pins`, `egress-only`, `no-eval` left out: `--only check` runs them |
| 14 | applied in part | Measurements and technique are hints apart from the contract; decision lines keep choices only; the verify text is in one file. TWS18S01 stayed as long as it was: findings 1, 2, 7, 9 and 12 of the first list added to its contract |
