# Plan review, track TPO1

Two rounds, four critics, all Opus at high, none of whom had written the plan. Written by the planning agent, which checked each finding against the code before applying it. Nobody ran a test: every statement about code comes from reading.
Round 1: A = architecture, C = model, effort and cost, D = step design. Round 2: R, one critic over the corrected plan. Step names are those of the plan after round 1: S12b went into S12, S19 into S18; S08b and S09c are new.

## Round 1, architecture

| Finding | Weight | Done | Where, or why not |
| --- | --- | --- | --- |
| A1: a living sign-in that no longer covers a page leaves its channel active for ever | MUST | applied, then changed by R5 | S09: `account_missing`; S06: `test` answers for every channel of the connection; S09c: histories |
| A2: a dead token turns only the channel that met it; a notice per channel | MUST | applied | S08: `channelsDown` by connection; S09: one notice for each turn |
| A3: the moved sender has no place for a reservation per attempt; a 401 whose renewal fails would be booked as 0 | MUST | applied | S01: `beforeAttempt`, `afterAttempt`; S07: the switch in the first; S11: begin and end, and the case of the 401 |
| A4: the door does not know the operation, so it cannot price it | MUST | applied | S07: `op`, and `plan` for the price with a link |
| A5: the recording that proves advertising unchanged is not kept | MUST | applied | S01: `moved-golden.json` is committed and protected in every later step (same as D5; one name) |
| A6: the frozen test expects both roles as `grantees`, and these functions are for one | MUST | applied | S04, S04b: third answer in `grantees`, named as a changed clause; the gate looks for the five names in the test and in tenancy.md |
| A7: missing permissions are refused in the offer only | MUST | applied | S06: `permission_missing` in `add` and `test`; S07: the one list `needs` in networks.ts |
| A8: revoking before the change can kill a sign-in that is kept | MUST | applied | S08b: decided and deleted under the lock, revoked after the commit |
| A9: the old notice to over 200 admins rolls the turn back | SHOULD | applied | S09: the same cap in `markRefreshFailed` |
| A10: nothing says where posting hangs in its hook | SHOULD | applied | S08: `registerPosts()`, called by the worker's and the app's start, with a test of both |
| A11: nothing enforces `withExpiry` | SHOULD | applied | S12: `EXPIRY_TABLES` and a scan with planted writes |
| A12: the question that names how many companies a switch touches | SHOULD | applied | S10: the count in `posts.status`; S17: the question |
| A13: the event `posts.channel.lost` is missing | SHOULD | applied | S08 writes it, S18b searches it |
| A14: `sendForSignIn` has no pace key | SHOULD | applied | S07: `post:sign-in:<connection id>` |
| A15: `connections.remove` stops revoking without telling | SHOULD | applied differently | S08b: the second form (only where a posting connection is involved, the kept grant in the audit row), widened to both directions: else removing `google_business` would end `google_ads` |

## Round 1, model, effort and cost

| Finding | Weight | Done | Where, or why not |
| --- | --- | --- | --- |
| C1: the last Fable review is pointed at its own step's diff | MUST | applied | S18: the subject is the whole branch, with the command; the gate looks for the lines `Q1:` to `Q14:` |
| C2: its questions miss half of sign-in, permissions and isolation | MUST | applied | S18: fourteen questions, each with steps and files |
| C3: S06b, S07, S10, S14 change permissions, isolation or sign-in with an Opus review only | MUST | applied | the four are reviewed on Fable at high; every other review writes `For Fable:` lines |
| C4: S19b may repair code nobody reviews | MUST | applied | S19b is read-only; a wrong change is `STATUS: BLOCKED`; `autobuild/RUN.md` says who repairs it |
| C5: S13 and S02 on a cheaper model than the table allows | MUST | applied | both Opus at high (same as D12) |
| C6: S14 and S18b on a dearer model than needed | SHOULD | **not applied** | the coordinator's decision: S14 is sign-in and S18b is the proof that nothing leaks |
| C7: move `posts.costs.set` and the costs of `posts.status` to S10 | SHOULD | applied | S10, S11, S17 depends on S10 only |
| C8: Fable reads 5804 twice | SHOULD | applied | S04b is reviewed on Opus; S11's Fable review takes 5804 and its attack list over |
| C9: merge the attack step and the review step | SHOULD | applied | leak test (S18b) first, then S18: cases, repairs, review of the whole branch |
| C10: merge S12 and S12b | SHOULD | applied | S12 |
| C11: S08 holds two subjects | SHOULD | applied | S08 (going down), S08b (reuse, removing, revoking) |
| C12: "side by side" cannot happen: one builder at a time | MUST | applied | the sentences are gone; only quick suites run together inside a step |
| C13: K1, K2, KPO11, KPO15 run too often | SHOULD | applied | K2 in S13; all four in S18's gate and once in S20 |
| C14: repeated verify work; `RULES.md` says four minutes | SHOULD | applied differently | S20's gate runs one full verify and no typecheck, lint, check or licences beside it (with D1); `RULES.md` is build tooling and stays, so each brief says how long a run takes here and that its own rule for reviewers holds |
| C15: unbounded reading lists | SHOULD | applied | every report has the lines `Open points:`, `For Fable:`, `For the live check:`, `Plan changes needed:`, checked by the gate; S18, S20, S21 read them by one named `grep` |

## Round 1, step design

| Finding | Weight | Done | Where, or why not |
| --- | --- | --- | --- |
| D1: the acceptance gate never runs `pnpm verify` | MUST | applied | S20's gate runs it (3,600 s, alone); its builder does not |
| D2: S20's brief asks for what its gate forbids | MUST | applied | S20 repairs nothing and writes no DECISIONS line; choices go to S21 through `Open points:` |
| D3: the browser suite may hit its time limit | MUST | applied | S15 to S17: at most 60 s each, measured and checked; S20 runs the suite directly and counts (`autobuild/steps/tpo1-e2e.mjs`); the limit in suites.json stays |
| D4: the rule for a K1/K2 time miss has no effect and invites a wrong pass | MUST | applied | the sentences are gone; 1,800 s only stops a hang; the plan's notes say what the readings are judged by; the track session's rule is in `autobuild/RUN.md` |
| D5: the recording has no file | MUST | applied | as A5; `wire-types.ts` stays word for word |
| D6: `@erp/server` may not import `@erp/posts` | MUST | applied | S07: dependency, lockfile, import rule, and who may import the stand-in |
| D7: the pretended networks cannot pass the door | MUST | applied | S07: `hostsOf`; S07c adds the fake's hosts under its three conditions; only the four networks with a connector |
| D8: no seam for priced tests and planted faults | MUST | applied, partly differently | S07: `setPostNetworkForTests`, `postSeams`; S08, S09, S11 add points by name; the faults of the lock and of the null ceiling replace the SQL function in the measure's own database, since they sit there |
| D9: the acceptance readings never reach docs/KPI_LOG.md | SHOULD | applied | S21 writes six rows, checked |
| D10: test filters leave out tests that pin the change | SHOULD | applied | checks of S03, S09, S13 |
| D11: S12b does not depend on 5804 | SHOULD | applied | S12 depends on S04 and S04b |
| D12: S13 and S02 below the table | SHOULD | applied | Opus at high; S13 not split, it keeps the size rule |
| D13: S09b is too much for one session | SHOULD | applied | S09b (runner, KPO15), S09c (KPO11) |
| D14: state files and steering function without owner | SHOULD | applied | S07c: tools/e2e/reset.mjs and `e2e/posts-networks.ts` with its functions |
| D15: S09 changes files it does not own | SHOULD | applied | S09's Owns; opening the list writes the row of 5806, once an hour |

## Round 2

| Finding | Weight | Done | Where, or why not |
| --- | --- | --- | --- |
| R1: the hooks' contract lacks the reasons posting needs, and says nothing of the read of a Page's token | MUST | applied | S01: `reason: string` in the neutral half, a refusal comes back unchanged, the read is an attempt of its own |
| R2: hosts, `asksForPageToken` and the rule for `me/accounts` stay in advertising, and S07 needs them | MUST | applied | S01: hosts become an argument, the two rules move; S07 reads them there |
| R3: a 401 after our own renewal looks like a new sign-in for ever | MUST | applied | S01: `tokenSince`; S09: compared with `connected_at` and `refreshed_at` under the row lock, with both cases |
| R4: the priced test network cannot send: `x` has no rate | MUST | applied | S07: `vendor` in the seam, with a case; S11 and S09b use it with a pace scope of their own |
| R5: one short list would stop a good channel; the period is too long for two answers | MUST | applied | S09: `blocked` at once, missing twice 10 minutes apart; the period 10 hours in place of the design's "daily" (DECISIONS line in S09); S09c; SPEC Q58.107. For a network with a price the due time of 19 hours is an open point for TPO15: none can have a channel yet |
| R6: no step turns posting on in a browser workspace | MUST | applied | S07c: overrides in the seeded workspace `gallery`, checked by the gate; S03, S15, S16 say so |
| R7: the browser figure is out of date | SHOULD | applied, the figure only | S15 to S17: 1,768 s with 196 tests; the faster ways through other tracks' files stand in `autobuild/RUN.md` as something to ask those tracks |
| R8: the count's floor is five tests too low; a split byte can lose a line | SHOULD | applied | `tpo1-e2e.mjs`: 196 (confirmed with `playwright test --list`), UTF-8; RUN.md: read it again after each merge of `main` |
| R9: leftovers in S04b, S10 and SPEC | SHOULD | applied | S04b's last line, S10 protects 5804, SPEC: 5800 to 5807 and the period |

The critic of round 2 judged that S07 and S12, the two largest build steps, can each be built whole; both stay whole.

## The suspicions about existing code, tested

Results: `autobuild/reports/TPO1.proven.md`. What lies outside this track: TPO1-F1 to F6 in `autobuild/FINDINGS.md`.

| Result | Done | Where |
| --- | --- | --- |
| H-P7: an unknown platform name silences the wrong-account alarm of every platform once 5801 opens the names | in the brief, with a test | S02: the rule changes in the same step and commit as 5801 |
| H-P1: over 200 admins a refused renewal is never marked | in the brief, with a test | S09: the notice of `markRefreshFailed` is cut at 200 |
| S-P3: a 401 can arrive while a new token is already stored | in the brief, with a test | S09: the refused token is compared under the row lock |
| S-P6, S-P7: twenty live sign-ins, unfinished connections without bound | in the brief, with tests, for posting only | S06: at most 5 a network, nothing left behind after a refused start; the limit of twenty stays |
| S-P1, S-P2: a revoke reaches further than one connection | S-P1 only where a posting connection is involved; the rest stays open | S08b says what it does not repair (TPO1-F1, F2); S18 knows the findings |
