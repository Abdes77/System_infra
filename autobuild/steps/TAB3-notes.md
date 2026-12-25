From TAB1 (9dc03220), for the brief comparison after its merge:
- packages/db/test/experiments-functions.test.ts has EXPERIMENT_TABLE_RIGHTS: one line per new platform.experiment* table (S02a's four), with the rights of erp_client.
- arm.ts (S06a, S06b): note the visitor (drawUnit with the visitor's unit) before a version is shown; do not note that visitor again after the takeover by before + userId. Details: autobuild/reports/TAB1S07.review.md on that branch.
From S02a's report: four cases of the frozen sql-isolation.test.ts pass their 5 s limit under pnpm test:split only with a longer one; not measured without the new table. -> autobuild/FINDINGS.md
From TAB3S03a.review.md: applyRefusal does not know versions dropped by a touch; whoever applies (S08a, S08b) must refuse them; notes there for S04 and S07.
PENDING (15:20 UTC): merge TAB1 5e7165d3 (S09, S09a) BEFORE TAB3S04, at a step boundary. For the S04 brief: `experiments.start` does not ask `experiment_off`; TAB3's gate has to. setTenantShares returns `rev`. noteStaffRead before staff see a tenant's own test (S10a). Then S10's commit.
RULE (15:45 UTC, learned the hard way): never commit or edit briefs/plan while an action is issued; the gate counts it as the agent's change (S03b attempt 1 was lost to that). Do it: pause while the agent works -> gate passes -> next says paused -> edit, merge, commit -> resume.
TO DO at the next such pause: put this rule into TAB3-session.md; report of S03b must say that attempt 1 failed by the session's own commit, not by the builder.
TO DO after S05 gate: TAB3-common: before building, grep 'TAB3S<own id>' in 'For later steps' of autobuild/reports/TAB3*.md and TAB1*.md and follow; check that S05 honoured S04's note (tenant limits_rev may be older; 0, never null).
After S05 gate: S08a brief: test "a touch at once with an apply" (S05 could not, no apply yet). S07 brief: judge that a new list drops a non-winner challenger while watching but a touch only counts it.
(done: TAB3-common "For later steps" line; plan notes.rules_open)
PENDING (19:58): merge TAB1 09d8a15a6 (S10) at a step boundary, at the latest before TAB3S11. Keep own plan.json, state.json, SPEC.md, PLAN_REVIEW.md. tools/accept/suites.json: TAB1's side, then add ours; no cap raised.
DONE: 09d8a15a6 merged (3e220a520).
PENDING (21:55): merge TAB1 064940c68 (S11, reviewed on Fable) after TAB3S07's review gate, before TAB3S08a. New last platform tick step `mend-index` (order with TAB3's steps in S09a!); create redacts name/subject/key in staff_audit (S10a, S13); no change to starts/stores.
Open from TAB1: no limit on how many index rows or units a tenant's process can write -> S13 attacks: judge it; else FINDINGS.md line.
PENDING (23:00): TAB1S12b repairs `fresh` in open.ts (callers share the next read not begun yet; p95 was 24.42 ms, target 10). Promised TAB1: at its merge carry the rule into kept.ts (withinMs per caller; numbered reads), its open.test.ts cases unchanged; do not touch open.ts until its commit; after S07 check `git diff` on open.ts/kept.ts and write TAB1 if changed. The policy and switch reads then share too; re-run arm tests.
SUPERSEDES 064940c68 (23:26, chain A): after the TAB3S07 review merge TAB1 854f2429d (S11 and S12 reviewed). open.ts follows once more with TAB1S12b.
NEXT (00:42): after the merge of 854f2429d is committed, merge TAB1 936058acf (S12b, open.ts). Carry `freshList`, slot `next`, settle/begin into kept.ts; withinMs counts from the caller's call; a fresh caller may wait up to 1 s before its read begins -> check against the 1.5 s of armFor (no hang, no false `none` flood); policy/switch reads share the rule. KTB4 fresh 10.61 ms still missed (TAB1-F1). 
For S14 brief (check it says: read Deviations + points for S14 in reports S08a..S13): lockSubject and hand changes (HOWTO: a kind's writers take it); tenantArmFor gives the winner in use when feature off until closed.
S14 also: S09a: missing facts counted as refusals of a most limit; a winner stopped by a limit at the apply is reported every tick, never confirmed (alert experiment_watch_silent must fire: S10b).
NEXT (04:08): after S09b's gate merge TAB2 4d5f72dd1 (full Review F over at ed7224f45); then typecheck, lint, check, experiments + isolation tests; connect verdictOfTest / tenantVerdictOfTest (reportOf -> {state: verdict, winner, drop, leads, leadsDiffer}); conflicts in reviewed files of either side go into S14's review list; briefs S10a..S16 compared with TAB2 (untouched lists, KTB 7/8 --figures stored, tick order with figures.ts).
(04:37) main's rule staffTenantDb: TAB1 11f972ad9 shows it; log row BEFORE the tenant is opened -> S10a brief (applies.list, decide, undo) and any staff read; comes with the next merge of main. TAB2 S11b later (migration 4313, walk.ts, steps/mend-index.ts): wait for its commit; best before S14.
(06:36) TAB2 S11b = af7090a319cfc2beedc66853005dbbbde1af7ab1, reviewed. After the TAB2 merge is committed: merge it; TAB3's steps returns/recheck/watch take their share in packages/server-admin/src/experiments/pace.ts (longest platform tick 1.58 of 2 s, ~0.4 s free); then `node tools/kpi/experiments.mjs --only KTB4 --part tick --gate` alone (5.5 min). Tests that read the verdicts' cursor need ids behind other files' (pace.test.ts, figures.test.ts).
DEADLINE: account pauses ~08:30 UTC 24 Dec until 29 Dec. No new step after ~07:00. Push; hand-over when chain A writes 'pause'.

# Notes of the track session in chain E

FROM CHAIN E (24 Dec, 22:16 UTC; board orders 441 to 453), for the merge of main before TAB3S14a and for the closing:
- 441: K1 is stricter in main 60cd040ec: each table that names a tenant (TAB3's and TAB2's) goes into the fingerprint of whole.ts; never an untrue exemption.
- 447/453: a full verify red at packages/server/test/inbox/ai/kpi.test.ts line 166 ('missing outcomes'): that ONE file may be taken from 66ed8d51b (DECISIONS line; main's side at the next merge); never c54d2b19b. Red only at its p95 line: main's, report 'not met on time'.
- 448/450: do not touch packages/records/src/store; say in 'ready' whether this track pages records by a time (createdAt, updatedAt), and which file.
- 449: a procedure that answers about a DRAFT configuration judges with the draft's rights; say in 'ready' which of ours waits for draftPolicy (none known: a draft test is no draft configuration; S10a to confirm).
- For TSI2, in 'ready': P7, P8, P9 of part 44 section 8.1, each given (file and test).
FROM CHAIN E (24 Dec, 23:48 UTC; orders 470, 477):
- 470: chain F (tracks TAB4, TAB6) waits for this track. When the LAST BUILDING STEP is reviewed (before acceptance TAB3S15 and closing), tell the chain session at once with branch and head.
- 477 (pull request 216, not in main yet), at the next merge of main: keep in @erp/runtime onOtherUser, useOwnerOf, leaveTo and the lines in apps/client/src/views/shell.tsx and api.ts; a staff procedure that locks a tenant takes the tenant first (packages/server-admin/src/tenant-lock.ts): check S10a's against it; money digits come from ONE table in @erp/money, never Intl, never /100: check the amounts of this track; frozen configuration.md 7.15: rollback takes an optional expectedVersion.
- 25 Dec 00:27, chain E: S09d (order 530) accepted, on the board as order 542. main is 3ba862cac (pull request 216, order 477, is in): for the merge before S14a.
- Order 516: time-outs of packages/records/test/rollup/store-answer.test.ts and packages/records/test/owner/stored-totals.test.ts: exactly those two files may be taken from 9bd16328a (claude/keeper-repairs-2-c), with a DECISIONS line.
- order 564 (chain F's kind baseline): checked, no objection sent; main is 2e056ed73
