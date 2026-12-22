# Plan review of track TIMPV1

Three read-only critics (completeness and architecture; step design; model, effort and cost) read the plan
and the nine briefs on 21 December 2026. All ran on Opus: no agent of this track runs on Fable. Each finding
below was checked against the code before it was applied. The plan has ten steps after it.

## The answer to the validate warning

`milestone M1 has 4 steps but no "integrate" step`: S04 is that step. It runs the kit of S03 against the
runner and the real connector gate for the first time and repairs both sides, and S08 reads the whole
(interface, runner, kit, connector, source) once more. A further step would check nothing new.

## Plan and gates

| No. | Finding | Result |
| --- | --- | --- |
| P1 | Fable in `models` lets the retry ladder start it | Applied: `haiku`, `sonnet`, `opus`. This departs from step 3 of `autobuild/CHAIN.md` ("the four tiers"), because the owner wants no Fable for now (same file, "Fable reviews wait for the owner"). `ladder` in `ab.mjs` takes the strongest listed tier, so the finding is right |
| P2 | The suite `verify` stops at 1,000 s | Applied: S09 runs `check:selftest,frozen:reviewed,e2e-gate:reviewed`, the three `--only` phases and the proof of one full run. T14US08 did this from the start; T15JS07 and T16VS07 first kept `verify`, and T16V changed its gate after two runs stopped at 1,001.1 s with `check:selftest` passing (`docs/DECISIONS.md`). S09 writes the decision line |
| P3 | Acceptance must not wait for pull request 103 | Applied: S09 has the same known-failure clause; a true exit 0 is required at the track's closing. No brief says any more what the orchestrator will do about a failure |
| P4 | S09 mixes measuring and writing | Applied: S09 acceptance (review none), S10 documents (review Opus, medium). Both are kind `accept`, because `validate` wants the last step to be one |
| P5 | Full verify for S01, review of S07 | Applied: S01 needs none and says why; S07 has no review and needs one only when its `Runner changes:` is not "none" (the gate also looks whether product code changed); S08 has row A13 |
| P6 | A blocked S07 would skip hardening | Applied: S08 depends on S06, S09 on S07 and S08; the order is as numbered |
| P7 | When a reviewer runs the full verify; failures outside the track | Applied in the gate note. `oauth-fake.ts` was added to the files that need a new full run, because other tracks' tests use it |
| P8 | A run of one file passed the proof | Applied: at least 45,000 tests |
| P9 | Broken breakers could not be repaired | Applied: S04 and S06 protect only `cases.ts` of the kit; S04 to S08 compare it with S03's last commit (also `TIMPV1S03a`, the id a rescue uses). S08 adds new attacks in `cases-extra.ts`. S05 and S07 still protect the breakers and `kit.test.ts`: they have no reason to touch them |
| P10 | A hollow kit passed S03's gate | Applied: type check in S03 to S06 and S08, with the step's own test file added. A type check cannot see an empty case, so the S03 reviewer reads each one past its first runner call |
| P11 | Unclear points of the S03 brief | Applied |
| P12 | Three checks too strict or misspelled | Applied |
| P13 | Checks that add nothing | Applied: 119 checks became 107 with one step more. The remaining word checks list everything missing at once, except the one on `docs/HUMAN_TODO.md`, which also looks at the first line. S08's repeat of the case-id list went too, because `cases.ts` is compared there |

## Interface and behaviour

| No. | Finding | Result |
| --- | --- | --- |
| A1 | A stop after the last page restarts the read | Applied: `done`, `mark`, `notBefore` in `ReadState`; case and breaker |
| A2 | `repeated` could not be measured | Applied: append log per committed page, in S03 and S07; breaker with the overlap row |
| A3 | No way to ask for the lists | Applied: `askSource`; `ctx` is not in the public type and ends with its question; case `lists-complete` |
| A4 | A token could be refreshed between two pages | Applied: `callConnector` refreshes at 60 s left (`OAUTH_REFRESH_WITHIN_SECONDS`), so `within` is at least 80 s |
| A5 | Size 1 with an overlap row stands still | Applied |
| A6 | Two OAuth fakes | Applied: additions to `oauth-fake.ts` in S03, whose gate now runs the tests of `packages/server/test/connectors` |
| A7 | Two calls a page halve the timeout | Applied: `maxCalls` 1, `timeoutMs` 10,000. With 10,000 a slice can start pages for 5 s (V4 ends them by 15 s), with 12,000 only for 3 s. `ReadState.refusals.timeouts` was added to count timeouts in a row. With one call a page, the lists had to be cut too: `pipelines` reads the stages one pipeline a page, `fields` of leads takes three kinds of page, and S02's new `joinFields` makes column names unique over all pages |
| A8 | `policies` passed when values were missing | Applied |
| A9 | Marks and deletions had no case | Applied. Where a source has neither, the case checks that it declares neither |
| A10 | 403 after overuse | Applied: the vendor notes say so |
| A11 | Can a transfer be cut? | Applied, and tried: `content-length` above the body's length with `connection: close` gives `connect_failed` in 7 ms; without `connection: close` it is a `timeout`. The first plan was wrong to say that it cannot be done |
| A12 | Stable `sort` for lists read by offset | Applied: the npm package names `sort` for leads, archived leads, notes and files. Added: an order in which new rows come last, or each new row would end the read with `cursor_expired` |
| A13 | Our own faults ended a read as `bad_answer` | Applied: they are `unavailable`; only the class name is logged; a decision line. This makes V2 narrower |
| A14 | Which features `openSource` needs | Applied: for a connector without OAuth `callConnector` does not check `connectors.core`, so the check is needed here |
| A15 | The gate cleans only some forms of a secret | Applied: the case echoes the forms of the gate's `formsOf`; a split or base64 echo is a known limit in S08's report and in the threat model |

## Declined

By the coordinator: S02 on Sonnet (the interface is fixed after this track), and S03 cut in two (P9 covers
the risk). By the planner: none as a whole; the small departures are named in the rows above.

## Not proved by this review

The gate commands were run against made-up good and bad inputs, not against real steps, because the code they
judge does not exist yet.
