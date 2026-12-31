# TINB4mergemain7: independent review of the merges e11da9ee7b and 117c4f3e86, and of the count baseline 0117f26444

**Verdict: PASS. No MUST. Three SHOULD, none in product code.** Read only; no test, check or measure was run by the reviewer.

## MUST
None.

## SHOULD
1. `docs/DECISIONS.md:19221`: untrue since 0117f26444, which put the track's tests into the baseline.
   Old: "`tools/test/count-baseline.json` is main's."
   New: "`tools/test/count-baseline.json` was main's in the merge itself; 0117f26444 then added this track's 40 test files, its new cases and eight replaced titles."
2. `docs/DECISIONS.md:19214` (the empty line before the track's first line): the track's lines of 30 December stand under main's heading "Reading of documents: which letters of a PDF are seen", as if they belonged to it.
   Old: the empty line, then "- TINB4, merge of main (c504fa1d67, 30 December 2026): both sides kept"
   New: an empty line, "## Final build, track TINB4 (30 December 2026)", an empty line, then the same line.
3. `autobuild/kpi.json`, K1 (and K2): the readings are of the track before the merge. K1 says 162 tables and 369 procedures; main alone has 163 tables, and the joined tree has main's new tables and jobs as well. Run `pnpm kpi:k1 --gate` and `pnpm kpi:k2 --gate` on the joined tree before the track goes to main. No text to replace by hand.

## 1. The merges remade
- Script over both merges against base and sides: each file changed by one side equals that side. In the 31 and 2 files changed by both, each line stands as often as base and sides say, except the joined titles, numbers and new lines below. No conflict marker is left.
- Feature keys: `personal.layout`, `.fields`, `.pages`, `.share`, then `inbox.ai.leads`, alike in feature-keys.ts, features.ts and contract.test.ts.
- `TENANT_TABLES`, counted: 68 restore, 81 keep, 9 transient, 7 guard, 2 counter = 167, no name twice; 81 less the five tables of the two cases before = 76, as the test says.
- findings.json and the lock: 131 each, 121 closed; BUILD_REPORT says the same.
- Docs: main's sections, then the track's, whole.
- kpi.json: 110 readings. Against main only K1 and K2 differ. K1 was changed by both sides, the track's stands; K2 by the track only.
- plan.json is the track's; state.json is the track's later one (S09 done); `autobuild/archive` equals main's: rename detection moved nothing.

## 2. Silent conflicts: none found
- Main changed no file under server/src/inbox, schedule, limits, records or permissions. The shared lists (jobs, exceptions.json, kinds, export columns, restore kinds, tenant rows, client role, isolation world, accounts) hold both sides.
- Migrations: 4105, 4107 to 4109 and 4700 (tenant), 4106, 4172, 4173, 4701 (platform) against 3630 to 3639 and 3734: no number twice. There is no tenant migration 4106: it is a platform one.
- runJobsUntilIdle now fetches up to 20 times a pass; no call in the track's tests that was read relies on a job left waiting. merge.test.ts:625 (`maxPasses: 20_000`) is only more generous than needed.
- TADY: tenant deletion waits for unsettled advertising money; its retained tables are ads tables only. Nothing of the track is touched.
- personal.*: a member's own arrangement of the app. It grants no right on records; no access code may import it (tools/checks/personal-tables.mjs), and its four parts read no records today. It does not bear on who reads leads, assessments or messages. Its audit rule hides `personal.changed` and rows whose detail names a `personal.*` procedure; no audit row of the inbox was found to match. Its export rule leaves out personal_users and events `personal.*` only.

## 3. Count baseline
The tests rise from 168,743 to 169,875, skipped stays 89. 40 files are new, exactly the track's new test files; no file is gone and no per-file skip count changed. Eight titles of main are gone. Each has a successor in the same file, found in the source:

| File | Main's title | Now |
|---|---|---|
| api-contract/test/contract.test.ts | has core, builder ... automations.trials and automations.replay | same case, with the personal keys and inbox.ai.leads |
| db/test/tenant-tables.test.ts | ... 76 keep in all (...) | ... 81 keep in all (... TINB4 ... TADY) |
| db/test/tenant-tables.test.ts | has 65 restore, 71 keep, ... | has 68 restore, 76 keep, ... |
| server/test/inbox/ai/reply.test.ts | after hours, silent: nothing sent, no model call, ... | ..., one model call, ... |
| same | after hours, auto reply: ..., no model call | ..., one model call each |
| same | past the daily AI limit: ..., nothing is sent | ..., only the fixed notice is sent |
| server/test/inbox/ai/takeover.test.ts | the daily AI limit notifies once a UTC day (ai_limit) | ... once an hour per conversation (inbox.unanswered) |
| same | the AI tokens of the month used up: nothing is sent, ... | ...: only the fixed notice is sent, ... |

The last five are changed behaviour of the track, not only new words: the old expectation no longer holds. Whether that behaviour is right belongs to the reviews of those steps. Main's own titles were already out of date in the first three (76/65/71 against main's code 80/66/75).

## Not covered
- Nothing was run: no verify, isolation, KPI, browser or migration run.
- The track's product code was read only where main's changes meet it. The bodies of the five replaced cases were not compared; only their new titles were found in the source.
- The merge ee3d2b5160 of the track's own branch: only its list of files.
- 328 titles of the new files are built from templates and were not checked against the source.
- Blindness: before the findings were written, a script over the merges that did not exclude autobuild printed one truncated added line of FINDINGS.md (KINB1 and runJobsUntilIdle) and K1 figures of kpi.json. A second command that would have shown the FINDINGS.md diff was refused by the permission system and not repeated until the findings were down. The builder's report was opened only afterwards. SHOULD 3 and the kpi/plan/state part were written after that; the report also names K1 and K2 as not read on the merge.

**Settled by the session (30 December):** 1 and 2 corrected as proposed; 3 is part of TINB4S10.
