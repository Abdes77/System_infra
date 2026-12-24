# TAB3: what the track session reads at every check-in and after every compaction

Commands: `ab` = `node autobuild/ab.mjs`, `t3` = `node autobuild/steps/tab3-checks.mjs`. The gate works while the run is paused; `next` then answers `paused`.

**Never commit, and never edit a brief or plan.json, while an action is issued**: the gate counts it as the agent's change and fails the attempt (TAB3S03b, attempt 1).
`ab pause` while the agent works, edit and commit after its gate, then `ab replan` and `ab resume`.

**1. TAB1 comes in parts** (TAB7 is merged: 198232f0c). `notes.needs_tab1` of plan.json says for each step which steps of TAB1 it uses, and `t3 needs <step>` asks the committed code for them. With 854f2429d (TAB1S01 to S12) merged every step up to S13 can start in its turn, S11 to S13 too. Then:

| Waits | For |
| --- | --- |
| S14, S15 | TAB1S12b (a fresh list that callers share; its rule goes into kept.ts at the merge: TAB3-after-tab1.md, "The part to come"). Before S14, not after it: kept.ts is code, and code that changes after S14 makes its required review due again (point 6) |
| S16 | TAB1S13 (its documents). When it brings code too, point 6 holds |

`ab next` takes the steps in the order of plan.json and knows nothing of these needs. So **before the next step is issued** ask `t3 needs <next step>`: when it fails, `ab pause "waits for <step of TAB1>"` while the reviewer or builder before it still works (for the first wait, S14: while the reviewer of S13 works). A missed pause costs the step its only rescue. The parts are merged as they are finished on TAB1's branch; do not wait for the last one when the next step needs less.

Then the gate as usual. **Gate failed while paused**: `ab resume`, start the next attempt, pause again at once (a pause for point 3 or 4 likewise). Passed: wait for the chain session's word, merge, do point 2, `t3 needs <next step>`, `ab resume`.

**2. After a merge of `main` or of a track** (plan.json, `notes.after_merge`, has the numbers and names): `pnpm install`; `pnpm contract:record` and its merge line; migrations for dev, test, split; typecheck, lint, check; `pnpm test packages/db packages/server/test/isolation packages/server/test/experiments packages/server-admin/test/experiments packages/server-admin/test/restore packages/server-admin/test/export-delete`. What the merge broke is repaired here by one opus agent at high, before `resume`, never by the next step. After each further part of TAB1 the same agent compares the briefs of the steps that waited for it with the merged code and works through "Each further part of TAB1" in autobuild/steps/TAB3-after-tab1.md. Commit.

**3. A sonnet step** (TAB3S03a, S10b, S15, S16): pause while its builder works, then the gate. Passed: `ab resume`. Failed: `t3 opus <step>`, commit autobuild/plan.json, `ab resume`.

**4. The two required reviews** (TAB3S07, TAB3S14; no way to the merge without them):
- pause while the **builder** works; its gate; read the week's Fable usage
- under 70 %: `t3 fable on <step> <usage>`. 70 % or more: `t3 fable skip <step> <usage>`; not readable: `t3 fable skip <step> unreadable` (Opus reviews and writes the line in FABLE_OWED.md). Commit autobuild/plan.json, `ab resume`
- a Fable call is refused for usage: `ab pause`, `t3 fable skip <step> <usage or unreadable>`, commit only autobuild/plan.json, `ab resume`; the review runs on Opus. Do not try Fable three times
- pause while the **reviewer** works; its gate; when it passed: `t3 fable off <step>`, commit, then `t3 reviewed guard` (or `whole`), `ab resume`

**5. `reviewed` refuses** (three review tries failed, so ab.mjs closed the step as not reviewed): stay paused. Add a step (`TAB3S07b` or `TAB3S14b`, kind harden, opus high, review as in point 4) whose brief is the section "For the reviewer" of the old one, put its id into `notes.required_reviews`, let the later steps depend on it, `ab replan`, `ab resume`. A rescue that replaces one of the two steps does the same.

**6. Code changed after TAB3S14** (a rescue of TAB3S15, a repair at closing): the review is due again, as in point 5 with `whole`. `t3 same-as-reviewed whole` tells. A merge of `main` at closing changes code too: when it touched only files outside this track's guard, `git diff <commit of TAB3S14's review> -- <the files under "the code to attack" in TAB3S07 and TAB3S14>` is empty and no new review is due; say so in the message "ready".

**7. TAB2 merged before the end**: connect `verdictOfTest` and `tenantVerdictOfTest` (the marked lines) before TAB3S14 if you can, else at closing with point 6, and run KTB 7 and KTB 8 with `--figures stored`.

**8. TAB1's run files are guests here.** `autobuild/steps/TAB1*`, `autobuild/steps/tab1-*` and `autobuild/reports/TAB1*` came with the merge and stay where they are until TAB1's own closing commit moves them to `autobuild/archive/TAB1/`.
- **TAB3's archive step moves only TAB3's files, by name**: `git mv` of `autobuild/steps/TAB3*`, `autobuild/steps/tab3-*`, `autobuild/reports/TAB3*` and TAB3's plan.json, state.json, SPEC.md, PLAN_REVIEW.md, failed/. Never the folders `steps` and `reports` as a whole. What is left of other tracks stays, also `autobuild/reports/previewmain.review.md`.
- **No check reads them as its own.** tab3-checks.mjs refuses a step or run that is not `TAB3S…`, for `verified`, `report`, `found`, `reading`, `review-f`, `added-only`. It reads TAB1's reports in one place only, `needs`, from `autobuild/reports` or `autobuild/archive/TAB1/reports`.
- **When TAB1's closing commit is merged**, git sees TAB1's `plan.json`, `state.json`, `SPEC.md` and `PLAN_REVIEW.md` move from `autobuild/` into its archive, and may move or delete TAB3's files of the same names with them. After the merge, before the commit: the four files under `autobuild/` are TAB3's, byte for byte as before (`git show HEAD:autobuild/plan.json | diff - autobuild/plan.json`, and so on), and those under `autobuild/archive/TAB1/` are TAB1's.

**A missed target in TAB3S15** (KTB 3 or KTB 4 recorded as missed, or KTB 4 not measured): the gate lets it through because the record is honest, not because it is enough. Before "ready" the session plans one repair (a step with its own review), measures again, and only then closes, with what is still missed said plainly in the pull request and in the message (CHAIN.md, step 7).
