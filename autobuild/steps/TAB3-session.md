# TAB3: what the track session reads at every check-in and after every compaction

Commands: `ab` = `node autobuild/ab.mjs`, `t3` = `node autobuild/steps/tab3-checks.mjs`. The gate works while the run is paused; `next` then answers `paused`.

**1. One wait: TAB1** (TAB7 is merged: 198232f0c). While the reviewer of TAB3S01 works, unless TAB1 is merged here by then: `ab pause "waits for TAB1"`. A missed pause costs TAB3S02c its only rescue.

Then the gate as usual. **Gate failed while paused**: `ab resume`, start the next attempt, pause again at once (a pause for point 3 or 4 likewise). Passed: wait for the chain session's word, merge, do point 2, `t3 needs <next step>`, `ab resume`.

**2. After a merge of `main` or of a track** (plan.json, `notes.after_merge`, has the numbers and names): `pnpm install`; `pnpm contract:record` and its merge line; migrations for dev, test, split; typecheck, lint, check; `pnpm test packages/db packages/server/test/isolation packages/server/test/experiments packages/server-admin/test/experiments packages/server-admin/test/restore packages/server-admin/test/export-delete`. What the merge broke is repaired here by one opus agent at high, before `resume`, never by the next step. After TAB1 the same agent compares the briefs from TAB3S02c on with the merged code. Commit.

That agent also reads autobuild/steps/TAB3-after-tab1.md.

**3. A sonnet step** (TAB3S03a, S10b, S15, S16): pause while its builder works, then the gate. Passed: `ab resume`. Failed: `t3 opus <step>`, commit autobuild/plan.json, `ab resume`.

**4. The two required reviews** (TAB3S07, TAB3S14; no way to the merge without them):
- pause while the **builder** works; its gate; read the week's Fable usage
- under 70 %: `t3 fable on <step> <usage>`. 70 % or more: `t3 fable skip <step> <usage>`; not readable: `t3 fable skip <step> unreadable` (Opus reviews and writes the line in FABLE_OWED.md). Commit autobuild/plan.json, `ab resume`
- a Fable call is refused for usage: `ab pause`, `t3 fable skip <step> <usage or unreadable>`, commit only autobuild/plan.json, `ab resume`; the review runs on Opus. Do not try Fable three times
- pause while the **reviewer** works; its gate; when it passed: `t3 fable off <step>`, commit, then `t3 reviewed guard` (or `whole`), `ab resume`

**5. `reviewed` refuses** (three review tries failed, so ab.mjs closed the step as not reviewed): stay paused. Add a step (`TAB3S07b` or `TAB3S14b`, kind harden, opus high, review as in point 4) whose brief is the section "For the reviewer" of the old one, put its id into `notes.required_reviews`, let the later steps depend on it, `ab replan`, `ab resume`. A rescue that replaces one of the two steps does the same.

**6. Code changed after TAB3S14** (a rescue of TAB3S15, a repair at closing): the review is due again, as in point 5 with `whole`. `t3 same-as-reviewed whole` tells. A merge of `main` at closing changes code too: when it touched only files outside this track's guard, `git diff <commit of TAB3S14's review> -- <the files under "the code to attack" in TAB3S07 and TAB3S14>` is empty and no new review is due; say so in the message "ready".

**7. TAB2 merged before the end**: connect `verdictOfTest` and `tenantVerdictOfTest` (the marked lines) before TAB3S14 if you can, else at closing with point 6, and run KTB 7 and KTB 8 with `--figures stored`.
