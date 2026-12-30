# T17O: review of the folding (4fdb0d4f8 against 20d45393b)

Verdict: the folding itself is sound: no need, wait, check command or requirement was lost. One must stands in `ready` and the briefs: they name an older T15I than the one that is merged. Three shoulds, five notes.

Code changed: no

Read: the helper, `plan.json` compared step by step by a script, the old and new briefs, `ci.yml`, `PLAN_REVIEW.md`. Tried in a throw-away clone with a stand-in for `gh`, deleted afterwards. Line numbers are those of 4fdb0d4f8.

## Must

**M1. `ready` passes for T17OS04 to T17OS17 although their briefs were not compared with the merged T15I.**
`autobuild/steps/t17o-checks.mjs` 479 to 493 (`refreshed`) and 357; line 9 of the seven briefs; `autobuild/PLAN_REVIEW.md` 5 and 84.
- The merge just before this commit (3523e3c5b) took T15I at 5b5a65e84d with main ce3475a2dd. The briefs, the helper's comment and the plan review still say 37ba2e2da2 with main 287ac68c80, and that the names and line numbers "were compared with that merged tree". Both named commits are ancestors, so `ready` accepts them: exit 0 for T17OS04, 07a, 11, 14 and 17 as committed (08 and 10 wait only for `recalc.ts` of T17OS07a, which is right).
- Between the two commits 79 files changed in the paths these briefs lean on. Examples:
  - `packages/server/src/invoicing/post.ts`: every line T17OS08 and T17OS10 quote moved: `writePosting` 985 is 1161, `class Replay` 642 is 810, `holdEntity` 655 is 824, `moved` 729 is 899, `forPoster` 1059 is 1272, `createCreditDraft` 1198 is 1423, the fault seam 128 is 143.
  - `packages/server/src/invoicing/recalc.ts`, `calculate.ts`, `load.ts` and `packages/server/test/isolation/world.ts`, the models of T17OS07a, changed.
  - T15IS17a: a wrong version no longer tells that a document is posted. T17OS14 part 2 case 2 and T17OS11 (`document_posted`) do not say that this now holds only for the stored version.
  - T17OS04.md 33 says no field of the template has `tags`; 18 do. T17OS04.md 42 bases option 2 on "`packages/records/src` differs only by the typed tables"; the store changed since in `documents.ts`, `write.ts`, `rights.ts`, `system-fields.ts`. (`withoutSystemFields` itself did not, so option 2 stands. T17OS04 is built already.)
- `PLAN_REVIEW.md` 87 asks for exactly this look at every later merge of T15I; the merge line in `docs/DECISIONS.md` and the reports of merge 9 do not mention the briefs.
Repair: compare T17OS07a, 08, 10, 11, 14 and 17 with 5b5a65e84d, correct them, write `T15I 5b5a65e84d (main ce3475a2dd)`; correct the comment and the plan review. In `refreshed()` hold the merged commit in one constant (or read it from the last `merge of T15I at <commit>` line of `docs/DECISIONS.md`) and demand that commit, not any ancestor. Do it before T17OS07a starts.

## Should

**S1. `github` accepts a run without the job `second-factor`.** `t17o-checks.mjs` 167 (`GATE_JOBS`). `ci.yml` has it, and `e2e` waits for it. Tried: job absent: exit 0. Failed or skipped: refused. With today's `ci.yml` an absent one cannot happen, and `.github` is protected, so nothing false was accepted so far. Repair: add `'second-factor'`; better, compare the list with the jobs of `ci.yml`, so that a new job is not forgotten.

**S2. A red run of the same code can be passed over by `github`.** Lines 181 to 183 and 197.
- An older red run and a newer green run of the same commit (the pull request closed and opened again): exit 0. Only a second *attempt* is refused, for the reason that a repeated red run "is no proof".
- A local red log of the same content is overwritten with the green one: `verify` refuses that content (exit 1), then `github` writes `exit 0` over the log and `verified` passes. The rule "again only when every failed test passes alone, with a report line" is not asked.
Repair: refuse when any completed run of this commit is not green, and when a log with this tree ended with another exit, unless the word `again` is given, as in `verify`.

**S3. The count check of T17OS21 can judge old counts.** `t17o-checks.mjs` 107 to 132; `T17OS21.md` 36 and 60. Only a local `verify` fills `.tmp/verify-counts`; `github` writes none. When the last steps close by GitHub, the folder holds the counts of an earlier step: the baseline is written without the later tests, and `count.mjs --compare` passes. The brief's fallback works only when the folder is gone. Repair: `github` removes `.tmp/verify-counts` (or the tree id is kept beside the counts and checked), so that the fallback is used.

## Notes

**N1. `main <commit>` is not checked to be of `main`.** `t17o-checks.mjs` 490 and 491. Passed for T17OS04: `main 37ba2e2da2` (T15I's), `main 20d45393b` (our own, before the merge), and the two commits swapped. For T17OS21: an own commit that has `autobuild/archive/T15I` and the heading in the build report. The old check looked at the form alone, so nothing got weaker, but the header (line 13) promises "a main that holds T15I archived". Repair: also ask `merge-base --is-ancestor <commit> origin/main` for the `main` part.

**N2. Protected paths that no longer hold for a member.** `PLAN_REVIEW.md` 31 says no requirement, check or report line was dropped, and is silent on protection. A group can protect only what none of its members writes. Lost for the member named:

| Group | Lost | Reason |
| --- | --- | --- |
| T17OS04 | `packages/server/src` as a whole (04, 13); `templates`, `tools/seed` (06); `packages/permissions` as a whole (04) | part 3 writes `context.ts`, parts 1 and 2 the template, seed and oracle. Only `assistant`, `finance`, `invoicing`, `jobs`, `procedures`, `rules.ts`, `stock-hooks.ts` stay protected in `packages/server/src`; the brief forbids the rest |
| T17OS07a | `docs/contracts/permissions.md`, `tools/contract-frozen.json`, `packages/permissions/test` outside `matrix` (07a); `docs/ARCHITECTURE.md`, `packages/i18n` (locales), `packages/api-contract`, `orders.ts` (07b) | the allow list and the new procedure |
| T17OS08 | `docs/contracts/permissions.md`, `tools/contract-frozen.json`, `packages/permissions/test/contract` (09) | the allow list for `orders.ts` |
| T17OS11 | `packages/runtime`, `packages/blocks/src` but `standard.ts` (11, 16); `packages/server` (12); `packages/server/src` (16); `packages/records` but its contract tests (12, 16) | hook member and repairs of part 1 |
| T17OS14 | `packages/permissions/test` but the contract tests, the oracle and `part-15-invoicing` (14); `packages/server/test/isolation` but the named files (15) | the two new test files |
| T17OS17 | all frozen contracts and their tests, `tools/contract-frozen.json`, `docs/THREAT_MODEL.md`, tenant migrations (17); `autobuild/UI_DEFERRED.md` (18) | part 2 may repair a frozen clause with its record line |

All of it is explained by the other member's work, and the briefs forbid the rest in words. Repair: one sentence in `PLAN_REVIEW.md`; the reviewers of T17OS04, 11 and 17 look at the diff outside "Owns".

**N3. What else is asked less often, explained:** a full run and an independent review per former step (15 became 7); the KP2 timing in four gates instead of six; one `- T17OSnn:` line in the gate instead of one per member (the briefs of 04, 07a, 08, 10 and 11 name the lines wanted, 14 and 17 do not). The hardening no longer collects the review of the whole flow; the brief says that review's findings are repaired in the step.

**N4. Raised time limits:** the joined `beside` checks have 2,700 s instead of 1,800 s. They run the work of two or three checks. No loosening.

**N5. `findings.mjs --closed T17OS17`** passes on nothing: `docs/security/findings.json` has no finding of T17O. The same was true of T17OS18.

## The four questions

1. **Gates weaker?** No for needs, waits, checks, "Done when" and `covers`: every member's need is in the group's `WAITS` and `waits_for`, and post, credit, hook, upgrade, `gated: true` and the reaction are asked in addition. Every check command is there, joined where equal; every path of the old `beside` lines is in the new ones. Protection: N2.
2. **`ready`?** A missing need always fails (six needs taken away one by one: exit 1 each). It can pass with a T15I state that is not the merged one: M1, N1. Refused: an unmerged or unknown commit, `not yet`, the old form, T15I alone, text after the line, T15I's form for T17OS03 and T17OS21, a `main` without the archive.
3. **`github`?** Refused: red, running, no run, second attempt, a newer red run, a cancelled job, a missing `tests` or `browser` part, a failed or skipped `second-factor`, a failed `migrate`, not all jobs read, another commit tested, no merge line, a main that is not merged here, a changed or an untracked file. Accepted wrongly: S1, S2. Changes under `docs/` and `autobuild/` pass, as in `verify`.
4. **`verified`, `verify`, `wait`?** Their functions and `codeTree`, `detach`, `beside` are the same text in both commits. `verified` refused: pending, wrong seconds, changed code, red log, no log. One thing follows from the new command: a log written by `github` counts as a run for `verify` and `verified` of any step with that content, which is meant; with S2 it also covers a red one.

## Not checked

- No vitest, database, `pnpm check` or verify, by order; whether the joined `beside` checks fit into 2,700 s.
- `github` against the real service: the shapes of its answers and the merge line in the job log are those of the stand-in.
- `replan` with the folded ids still in `autobuild/state.json`.
- The content of the briefs against the design beyond comparing old and new; T17OS04 as built.

Open: M1 before T17OS07a starts; S1 and S2 before the next `github`; S3 before T17OS21; N1 before T17OS20.
