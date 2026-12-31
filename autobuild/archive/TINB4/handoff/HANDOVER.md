# TINB4: hand-over, 30 December 2026, 17:40 UTC

Stopped by order 1206 (chain A stops until 5 January); the track is released to the chains that build on. It is **22 of 24 steps done**; S10 and S11 are open, neither is issued (`state.json`: current none), no agent works, nothing is unfinished or outside the branch. The older text of this file is in git (`git log -- autobuild/handoff/TINB4/HANDOVER.md`). The repository is public: open faults by number, area and severity only.

Branch `claude/final-build-tinb4-e-f-a`. The branches it was copied from (`...-e-f`, `...-e`) are not pushed to. There is no pull request yet.

## What is green on which commit
| Commit | What | Result |
| --- | --- | --- |
| 069ba9b5d9 | S08g, S08j, S09, S11's documents, main c504fa1d67 | **whole local verify: exit 0 in 4,867 s**, 163,378 passed, 89 skipped |
| branch after S09 (3f57376355) | the gates of S08g, S08j and S09, K1 and K2 among them | all passed |
| 117c4f3e86 | main ce3475a2dd and 44b7b2e62c merged | typecheck, lint, check, frozen; 26,676 tests, none red; review by reading: PASS (`TINB4mergemain7.review.md`) |
| 7e59dfd3f3 | the same with the list of test counts | a whole verify was stopped after 54 minutes for order 1206, no test red until then: **no result** |

After 7e59dfd3f3 only `docs/DECISIONS.md` and `autobuild/` changed. **Owed: one whole verify of the final tree**, local or GitHub's (below).

## To go on
1. New container: `pnpm install --frozen-lockfile`, `pg_ctlcluster 16 main start`, `pnpm db:setup`, `pnpm db:migrate`, `pnpm db:migrate --target test`; `git fetch --unshallow origin` where shallow; `git fetch origin main`.
2. **Now, before S10 is issued, is the moment to merge main** (no step is in progress). Then its blind review. How the last ones were joined: `autobuild/reports/TINB4mergemain5.md` to `-7.md`.
3. **Next command: `node autobuild/ab.mjs takeover`**, then what it prints; it issues **S10** (acceptance; brief `steps/TINB4S10.md`). Its verify may be GitHub's run on the draft pull request of this branch (order 1031), with the line `Verify: every job green, GitHub run <id> on <40-hex commit>`. K1 and K2 have to be read anew on the merged tree. The Fable rule and "attempt 3 on Opus": `COORDINATION.md` section 13.
4. **S11** (documents): written, reviewed and corrected already. Fill the 16 rows `TINB4S10-READING` of `docs/BUILD_REPORT.md` from S10, set `autobuild/reports/TINB4S11.md` from `STATUS: DRAFT` to `STATUS: DONE` with its `Verify:` line, gate.
5. The closing (`CHAIN.md`, step 6): `ab.mjs finish`; archive to `autobuild/archive/TINB4/` with `FABLE_OWED.TINB4.md` as `FABLE_OWED.md`, its lines also into the trunk's file; delete `autobuild/specs/TINB4/` and this folder; whole verify, `pnpm test:e2e`, `frozen.mjs --reviewed`, `e2e-gate.mjs --reviewed`; pull request "Final build, TINB4: <name>", which says that it replaces the older branches and that three screens stay open for a second run (assessment panel, possible duplicates with the merge dialog, lead qualification settings); the lane; the message to the chain session.

Deploy: tenant migrations 3630 to 3639 and 3734, additive; no variable, no start-up check. `inbox.ai.leads` starts off.

## Traps
- **Merge main only between two steps** until the repaired `ab.mjs` is in main. A gate also refuses a changed brief or plan during a step.
- `ab.mjs` deletes a step's report when it issues it: `git checkout HEAD -- autobuild/reports/<file>` where work and review exist already, then gate.
- A merge of main can move `autobuild/{plan,state}.json`, `SPEC.md` and `PLAN_REVIEW.md` into an archive of main by git's rename detection, without a conflict: compare `autobuild/archive` with main.
- `autobuild/kpi.json`: keep every reading that only main has.
- While a whole verify runs, no other vitest, `pnpm db:*` or `tools/verify.mjs` in any worktree; no heavy work beside it. This container was slow by spells: most red runs were 5 s limits. Build `erp_test` anew before it.
- Run the whole folder `packages/server/test/inbox` after a change of the inbox, not single files.
- `next/`, `TINB4-merge.bundle`, `TINB4S08i.*` in this folder are used up, history only.

## Reviews owed
A Fable second look at the rows of `autobuild/FABLE_OWED.TINB4.md` (S08j, S09 and the merges of main among them; all done on Opus at high, S08j to S09 blind). Main after the next merge: a blind review.

## Open findings of the track (`autobuild/FINDINGS.md`)
- Low: S08i-2 (its larger part, reply context), S08i-3 (notices of meetings), S09a-2, S09a-3 (merges), C-2, E-1 (list of unread leads), C-3 (AI replies), S11-1 (a small second copy), mergemain-6, mergemain-7 (merges, restore).
- Decide before a feature is switched on: S06d-4, S06d-5 (`inbox.ai.reply`), mergemain-2 (`LIMITS_ENFORCE=1`). S08d-3 (workflows, medium) is chain E's, S08f-1 (connectors, medium) chain F's.
- Older lines of the file say "open" for findings that later steps repaired: S08i-8, C-1, S09a-1, mergemain-3 and mergemain-8 are repaired. The closing goes through S06d-2, merge-2, S08d-4, S08e-1, S08e-2 and S08f-6 against the code.
- For the keeper: S08j-4, S09-2 (time limits of main's tests), S08i-7 (`snapshot.test.ts`).
- For TSI5: `inbox/leads/fields.ts` asks a model and stands in `automations/exceptions.json`.

## TEVL2 must know
Take this branch's head (S09 is in it, with main 44b7b2e62c). `extractLeadFacts`, the lead settings and `decideTurn` are unchanged. `assessLead` has new reason texts without values. `unconfirmed` of `inbox.leads.assessment.get` can be null (the caller may not read the messages). `readContext` has a new optional input `answeredBefore`; the type `ReplyContext` is unchanged, but `firstReply` can be false in a long conversation. `lastInboundAt` of `inbox.leads.list` can be null for "not told". New: tenant migration 3639 (an index).
