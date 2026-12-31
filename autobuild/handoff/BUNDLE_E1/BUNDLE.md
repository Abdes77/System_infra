# Bundle E1: nine ready tracks of chain E on one branch, 25 December 2026

For whoever brings this bundle to main. Branch `claude/chain-e-bundle-1`, started from main 9d38f8b31.
The bundle replaces the nine pull requests below; close them when it has landed.

## The parts, in the order of their merges

| Part | Pull request | Head | Merge commit |
|---|---|---|---|
| TADG follow-up (Google binding, repairs) | 228 | cde8e2cbeb | 1d1f0efb7 |
| TADB follow-up (Microsoft binding, repairs) | 231 | 2a1ee35c07 | 305a59f39 |
| TPO9 (`@erp/posts`) | 235 | 31a198e212 | 0cc7fba9d |
| TAS3 (the assistant hears and speaks) | 236 | d04805d6e2 | 4cae28b8a |
| TLFK (`@erp/finder`) | 242 | 12c6342e6f | ca9147693 |
| TWS5 (the workspace's knowledge) | 240 | 387e258d89 | e3becf001 |
| TAB2 (experiments measured in money) | 239 | e4b56738ca | 49cc5ce54 |
| TADL follow-up part 1 (LinkedIn wire) | 241 | eba2270238, then 2d3355c6b5 (step S09b) | 5c3dbf448, 107c326b1 |
| T06D (AI use beyond the allowance, billed) | 212 | 7611582a68 | 7b972ea96 |

No part was left out. Commits of the bundle's own beside the merges: b9f39ef92, a853612d2, b16596432 (below).

## Conflicts

Records, documents, lists and texts: both sides kept, main's first. `autobuild/kpi.json` and
`docs/acceptance/suites.json`: main's readings, plus the readings only the part has. `docs/SETTINGS.md` and the
security line of `docs/BUILD_REPORT.md`: written again by their tools. Lock file: written again by `pnpm install`.

| File with a decision | How it was joined |
|---|---|
| `packages/server/src/settings-module/modules.ts` | the settings of the shell, the assistant and the knowledge |
| `packages/db/test/tenant-tables.test.ts` | the counts added up: 60 restore, 67 keep |
| `packages/server/test/isolation/experiments.test.ts`, `experiment-tools.ts` | TAB2's shared helper, with main's stricter rule put into it: a missing table is skipped only when its schema is a scratch one |
| `packages/server-admin/src/lifecycle/delete.ts` | both sides' statements in their order; none was moved |
| `packages/server-admin/src/tenant-lock.ts` | a comment only: the order of the shelf's lock and the meter's lock |
| `tools/stripe-mock/server.mjs` | the stand-in keeps the planted objects of TAB2 and the meters of T06D |
| `tools/contract-frozen.json` | one merge line for `packages/db/test/contract/platform-api.test.ts`; T06D's own merge line became a change record, because one hash can be a merge parent once |
| `tools/accept/suites.json` | the floor of the browser run: 209, the larger number; raised to 213 after the run below |

Joins that were broken without a conflict, all repaired here (`docs/DECISIONS.md`, "Bundle E1"):

1. Main's restore gives every setting and fact a new version. The expected numbers of TAS3's and TWS5's restore
   tests follow; TWS5's `knowledge_profile` and `knowledge_images` are in the restore's list of versioned tables.
2. TWS5's restore hook `knowledge.audience` did not follow KR3-11. It now reads what was in force from the live
   rows before they are replaced (b9f39ef92). Closes TWS11-S05d-1.
3. Main's `refuseAiCall` did not know T06D's rule, so four background callers of a model refused a tenant whose
   use beyond the allowance is billed. Repaired, one test per caller (b16596432).
4. `limits.status` lists TAS3's quota too (`packages/server/test/limits/beyond.test.ts`).

## Reviews, each by an agent that did not see the work

| What | Model tier | Verdict |
|---|---|---|
| Join of TAS3 (4cae28b8a) | strongest | sound, nothing to repair |
| TLFK's late repair of the stop links (12c6342e6) | standard | sound |
| Join of TWS5 (e3becf001) | strongest | one `must` (point 2 above), repaired |
| TWS5's step S14a | strongest, twice | sound; TWS5-TWS5S14a-3 is a low finding |
| The repair b9f39ef92, second read | strongest | sound; it asked for two more cases of the setting, added |
| Join of TAB2 (49cc5ce54): deletion, isolation | strongest | sound; two `should`, recorded as E1-F1 and E1-F2, not built |
| Join of T06D (7b972ea96): money | strongest | one `must` (point 3 above), repaired |
| The repair b16596432 | strongest | sound; one `should` older than the bundle (E1-F4) and small points of the tests |
| TADB's last commit 2a1ee35c0 (the address of an ad) | standard | sound |

Open from the review of T06D's join: no test sends an invoice with a metered line through the reading of
revenue (`should`, E1-F3).

## Deploy

- Tenant migrations 4311, 4540, 4541, 4542, 4543, 4620.
- Platform migrations 0670, 4310, 4312, 4313 (an index built concurrently, outside a transaction), 4314.
- All additive; no number is used twice and none collides with main's 4030 to 4034 and 1500 to 1502.
- No new variable is needed to start and there is no start-up check. Without `AZURE_SPEECH_KEY` and
  `AZURE_SPEECH_REGION` speech answers "not available". With `STRIPE_SECRET_KEY` the staff worker reads
  Stripe's events once a day.
- The client app's headers change (microphone for the app itself).
- Workers before the web apps. Before a rollback behind this bundle, switch off `knowledge.core` and
  `knowledge.crawl` for tenants with an internal fact or `ai.sends` other than public (TWS5's note).
- `assistant.voice`, `knowledge.core` and `knowledge.crawl` start off; advertising stays off; nothing is billed
  beyond an allowance until staff set `ai.overage` to 1.
- For the owner, later: `docs/HUMAN_TODO.md` 43-2, 12.TAS3-2, 5.3, 39-1, TADG-1, TADB-3, TADB-4.

## What was run on the joined tree

| Check | Head | Result |
|---|---|---|
| typecheck, lint, `pnpm check` (43 checks) | after every join, last on 7f0bb9b15 | 0 |
| frozen `--reviewed`, e2e-gate `--reviewed` | b16596432 | 0 |
| All tests of the 16 touched packages and apps, and `tools` | b16596432 | 59,476 passed, 3 failed, 3,381 s; the three were tests the join left behind, repaired in 7f0bb9b15 (34 of 34 in their two files) |
| K1 `--gate` | 7f0bb9b15 | 0 leaks, 4,062 cases, 137 of 137 tables, 322 of 322 procedures, 70 of 70 jobs; 254 s |
| `pnpm verify`, whole | a6b6c073c (the code of 7f0bb9b15 plus records) | exit 0 in 4,483 s; 127,724 passed, 77 skipped, 2,791 test files. An earlier start was cut off after 1,004 s by a restart of the machine and is no result |
| `pnpm test:e2e`, whole | a6b6c073c | exit 0 in 2,326 s; 213 passed, none failed, none flaky. The acceptance floor for this suite is now 213 (main has 199) |

T06D's own full runs, on 7611582a68 (its tree with main d4c2ca2bc), as its session reports them: `pnpm verify`
exit 0 in 2,769 s (111,150 passed, 63 skipped); `pnpm test:e2e` exit 0 in 2,187 s; K1 0 leaks of 3,901 cases in
333 s; K4 0 failed of 5,114; KB1 to KB3 at target; KM1-T06D 0/0/0 in 70.3 s. K2: 23,854 of 23,854 right, not met on
time (stopped at 100 s, 103 s alone). Not run there: K3, K5, K6, K7, and nothing against live Stripe.

The restore hook and overlapping changes (board order 821): `knowledge-order.test.ts` proves changes that commit in
reverse order, and one begun before the restore point and committed after it, in whole restore runs.

## Known gaps, taken from the parts' own texts

- **231:** `packages/ads-wire-microsoft/src/request.ts` still has one older `URL.canParse`; chain F repairs it.
- **228, 231:** nothing was run against Google or Microsoft; 15 currency codes of Google's table are refused;
  Microsoft has no account spending cap (`capAvailable` is false).
- **235:** no network was called; four facts need a live account before a track that sends posts relies on them.
- **236:** nothing was tried against Azure; recordings of a closed workspace stay past 30 days; two thin time
  margins on a slow machine.
- **242:** the lawyer's approval of the law table is open; Finnish, Norwegian, Swedish and French texts are
  unread by native readers; Canadian and Irish holidays come from a rule from late 2027 on.
- **240:** no live model and no real website; three screens are not built; a restore keeps no stricter side for
  three settings of the inbox and of roles (for the keeper).
- **239:** real Stripe, KTB7, KTB8 and the restore rehearsal are not verified; KTB4-tick is near its target
  (1,749 ms, once 2,229 ms, of 2,000); TAB2-F1 and TAB2-F3 are open.
- **241:** the head with step S09b had no whole verify and no browser run of its own; the run on this bundle is its
  proof. Nothing was sent to LinkedIn; the second half comes later.
- **212:** no live Stripe call; `kpi:meter` is not in the acceptance run yet; low points of its reviews stay open.

## The last merge, at the head of the lane

Main 1a94b9df1 (pull request 247 and all before it) was merged once. Its content was joined and tested first as
6d93e2130, with 247's head 1df9a8585; main's own content is the same. 25 files conflicted: records and texts (both
sides, main's first), and these with a decision:

- `limits/quota.ts`: main's one rule for a reached limit, and before it the question whether use beyond
  `ai.tokens_month` is billed. No other quota asks it.
- `limits.status`: the two ceilings of the portal are never billed beyond. They came without the field.
- `docs/contracts/tenancy.md`: both sides' clauses unchanged. T06D's merge line became a change record, because one
  hash can be a merge parent once.
- The floor of the browser run is 216, the larger of the two; that of the accessibility run is main's 31.

An agent that did not see the work read the merge (deletion, quotas, isolation, sign-in and permissions,
migrations): no protection of the product is lost. It found three test files that still asserted one side's old
behaviour (`must`); they follow both sides now, no case was dropped: `revenue/deletion.test.ts` (the automatic
deletion needs its key, a payer and a notice), `portal/quota.test.ts` and `isolation/portal.test.ts`. One low
finding is recorded, E1-F5.

| Check | Tree | Result |
|---|---|---|
| All tests of the packages and apps both sides touch, `packages/runtime` and `tools` | 6d93e2130 | 39,747 passed, 66 skipped, 1 failed in 4,078 s; the one is `portal/quota.test.ts` above |
| K1 `--gate` | 6cf4e637d | 0 leaks, 4,101 cases, 137 of 137 tables, 322 of 322 procedures, 70 of 70 jobs; 292 s |
| The three repaired test files, and the tests pull request 251 touches | with 251 | 114 of 114, and 704 of 704 |

Pull request 251 (test tools and records) went to main first and is joined too, without a conflict.

## After the first run on GitHub

Run 51790037962 on 55b4bd86f was red in two cases, both from the bundle; both are repaired by their cause:

| Case | Cause | Repair | Before, after (here) |
|---|---|---|---|
| `packages/db/test/ads-pace.test.ts`, the seed of 5,000 workspaces | the meter's trigger looked each row up in a table without statistics, in one transaction | the seed alone uses the index; every assertion and the 5,000 rows stay | seed 8.9 s; whole case 2.1 s |
| `packages/server/test/voice/harden-sound.test.ts`, the MP3 that looks like frames everywhere | the library tries each place where nothing can stop it | such a file is refused before the library reads it; tests first | 700 ms of processor time; a few ms |

The repair of the MP3 was reviewed by an agent that did not see the work: changes needed. It counted the places inside
frames and tags too, so it refused real recordings of some encoders (one `must`), and another kind behind a tag with a
footer went around it. Both are repaired, tests first; 22 encoder files, up to 1.44 MB, are read as before the bundle's
repair. A file with more than 50,000 bytes `ff` behind its sound is now refused. The same reviewer read the repair: sound, one low point (E1-F6).

A third fault was found here, in a test of T06D: two locks taken in the other order than `meter_open` takes them
(3 deadlocks in 10 runs under load, 0 in 9 after the repair). The product is not affected.

One new workspace costs the same on a large table: median 1.0 to 1.8 ms on 5,000 rows, 1.3 to 1.5 ms on 50,000.

## The pushed tree

Main moved while the repairs were made: pull requests 251, 244, 254 and 245 are joined, each without a conflict in code.

| Check | Tree | Result |
|---|---|---|
| typecheck, lint, `pnpm check`, both `--reviewed` checks | 056b4c682 (with 245), and again on the head | 0 |
| Tests of what 254 and the repairs touch (client app, runtime, blocks, contracts, voice, limits, billing, isolation, platform database, tools) | 9e1d90637, before 245 | 16,455 passed, 1 skipped, 1,154 s |
| Tests of `packages/ads*`, the contracts, ad texts, advertising | 651bf5b2b, with 244 | 29,634 passed |
| Tests of what 245 and the bundle share (staff side, permissions matrix, platform database) | 056b4c682 | 18,237 passed, 283 s |
| K1 `--gate` | 056b4c682 | 0 leaks, 4,113 cases, 137 of 137 tables, 322 of 322 procedures, 70 of 70 jobs; 236 s |

The browser suite had 217 passed tests on GitHub (run 51790037962, on 55b4bd86f); the floor is 216.

## Not verified here

- K2 to K7, `kpi:meter`, `rehearse:tenant-restore` and everything against a live vendor were not run on the joined tree.
- K1 has 0 leaks but took 254 s, and 236 s on the pushed tree; the acceptance runner stops it at 240 s: not met on time. No limit was raised.
- The browser suite took 2,326 s; its limit in the acceptance runner is 2,400 s, so the margin is thin.
- Of the four callers repaired in b16596432, the test of the ad text was not cleanly seen red before the repair.
- The whole `pnpm verify` and the browser run were made before the last merge; they were not repeated on it here.
