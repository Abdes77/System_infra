# TAS1 · hand-over of 30 December 2026, 17:45 UTC (order 1206: chain A stops until 5 January, 16:00 UTC)

Branch `claude/final-build-tas1-a`, draft pull request 289. Whoever goes on works on a copy of the branch (`COORDINATION.md` section 2). The run is paused, no agent is running, nothing is left on the old machine that is not here.

## Where it stands: 25 of 31 steps closed

| Step | Built | Reviewed | Full run | Gate |
| --- | --- | --- | --- | --- |
| up to TAS1S10a | yes | yes | green, the last on c758a900f (run 52726698918) | closed |
| TAS1S10b (speed; KAS8 missed) | yes | yes, also the repair of KAS8 | **not green** | open; issued, attempt 1 |
| TAS1S11b (runner and real client) | yes | yes | **not green** | open |
| TAS1S12b (evaluation) | yes | yes | **none yet** | open |
| TAS1S13 (closing review) | begun, **not reviewed**, kept as a patch | no | none | open |
| TAS1S14, TAS1S15 | no | no | | |

Run 52784287209 on d23e7eedc (TAS1S10b, TAS1S11b, main 44b7b2e62) was red twice in one test only, `tools/checks/test/public-api.test.ts`. **The cause is ours**, see "First".

Typecheck, lint and check were green on d23e7eedc. After it came only TAS1S12b (green on its own base); the joint of both was not checked again.

## The ruling on KAS8 (chain A, 30 December)

The 50 ms for the statements of one `send` are missed after one repair plan (82 and 150 ms at p95, 164 statements; the machine swings that much). The target stays, KAS8 stays recorded as missed, never as passed. The gates of TAS1S10b and TAS1S14 are changed by `replan`: they run KAS8, judge its other parts, and ask for the miss in `docs/HUMAN_TODO.md` (46.TAS1-4). The change that would reach it (`prepare: true` in `packages/db/src/tenant-db.ts`) is the keeper's, finding TAS1-V6. Once it is in main, KAS8 has to be met in TAS1S14.

## Go on, in this order

1. **First: `tools/kpi/test/kas-speed.test.ts` starves its neighbours.** It runs several children and fills a database while other files run beside it; in both red runs `public-api.test.ts` ran in the same seconds and took 5.15 and 5.19 s of its 5 s (1.8 and 3.1 s without it). Repair our test, not the neighbour: about one CPU at any moment (one child at a time, smaller fill, no busy waiting), every proof kept, `tools/kpi/assistant/**` measuring as before; `ALONE_FILES` of `vitest.config.ts` only as the last way. Look at `kas7-run.test.ts` and `assistant/injection{,-2}.test.ts` for the same. A builder had begun to measure; nothing was changed. An independent look at the repair.
2. Typecheck, lint, check on the head; one GitHub run (`scripts/ghrun.sh`) for TAS1S10b, S11b and S12b together.
3. `node autobuild/ab.mjs takeover --lean`, `resume`, then the three gates with `scripts/regate.sh TAS1S10b TAS1S11b TAS1S12b`. **The gate of TAS1S10b measures speed: nothing else may run on the machine** (KAS10 has 0.3 s of room, the clean-up of KAS8 175 ms).
4. **TAS1S13.** `git apply autobuild/handoff/TAS1/TAS1S13-wip-not-reviewed.patch`. It holds four repairs with tests (F-TAS1-01 to -04; the second is medium: a stop during the last look before an unasked save was not seen), judged notes, and lines in DECISIONS and HUMAN_TODO. How far its tests were run is not known; there is no report, and which of the questions Q1 to Q13 were answered is not written down: read them all. `autobuild/archive/TAS1/wip/TAS1-points.md` is a draft of the table of S1 to S28 and P1 to P26 (48 met, 5 partly, 1 not sure; test bodies mostly not read): check it. Other notes: `autobuild/archive/TAS1/wip/TAS1S13-notes.md`.
5. **Its review is the one Fable review of the track** (section 13, point 1: permissions, saving unasked), high, by an agent that saw neither the work nor the build of TAS1S13.
6. TAS1S14 (acceptance, about 3 hours, quiet machine), TAS1S15 (documents), then `CHAIN.md` step 6. The body of the pull request is a draft and says that it is not ready.

## Traps

- **Merge main only between two steps** (orders 1199, 1203) until the repaired `ab.mjs` is in main and named on the board. The guard compares with the moment a step was issued; after a merge it "restores" files. Way out: `takeover --lean`, then `next`, then put the reports back (`regate.sh` does it).
- After each merge of main: `autobuild/{plan,state}.json`, `SPEC.md`, `PLAN_REVIEW.md` must be there and be TAS1's, and `git diff --stat origin/main -- autobuild/archive` must be empty. Git once took TUI08's archiving for a rename of ours.
- `next` deletes the report of the step it issues, a review gate the review: `gates.sh` keeps copies.
- Briefs and plan change only between two steps, by `replan`.
- Every push of a gate starts a whole run on the draft pull request: cancel it at once (`gates.sh` does).
- `scripts/` were used from `.tmp/tas1/`; copy them there. They name this session's branch and its worktree path.
- Red by chance or by time, not ours, all in `autobuild/FINDINGS.md`: TAS1-V1, -V2, -V5; closed: -V4.
- `docs/KPI_LOG.md` has a KAS7 row labelled `manual`: the reviewer's run of TAS1S10b without `KAS_STEP`.

## Open for others

- TAS7: `cardHash` with every confirm, texts for `card_changed`, `running`, `assistant_off`; `goOn` or `cancel` after a refusal; `confirmAll` says which failed, not why. TAS6: the output of a registered tool stands under `output`; its own test for the own fields of part 47.
- Live readings (KAS4, 5, 11, 16 and KAS6's live part) are not taken: no AI key. KAS11 is missed by design (40 of 40 free requests are asked). `assistant.autosave` stays off; so do all keys of the assistant.
- `tools/test/count-baseline.json` still lists a generated test for `billing.preview` that no longer exists.
