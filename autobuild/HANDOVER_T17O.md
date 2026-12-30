# Hand-over of track T17O (30 December 2026, 07:55 UTC)

**Last state without T15I: commit 406444dfc5** (holds main 79c123d8e). By the chain session's decision of 30 December 2026, 04:35 UTC, T15I's branch `claude/final-build-t15i-f-a` is merged after it (merge commit, nothing pushed to that branch, nothing changed in its files) and T17OS04 to T17OS18 are built on it. If the full run of the three waiting steps is red only because of T15I's unfinished work, they are run on this commit plus main in a second worktree.

**Closed:** T17OS01, T17OS02a, T17OS06a. **Built and independently reviewed, not closed:** T17OS02, T17OS03, T17OS06b (code at 9197e91d9; main 79c123d8e merged). They wait for one full run at exit 0.

**Full runs so far** (none counts): 5 red of 146,054 on af9c92ed0 (`revenue/deletion`, since repaired in main; T17O-F1); stopped at a red one on 9197e91d9 (T17O-F2); a third on 9197e91d9 with `packages/ads-wire-google/test/media.test.ts`, a limit in time (order 1043, repaired in pull request 304). No failure in this track's code.

**State now (07:55 UTC):** main b7b7de539b (pull request 304, TUI08) is merged and reviewed (`autobuild/reports/T17Omerge4.md` and `.review.md`). T17OS04 is built, its permission review and the check of its repairs are closed, nothing open. Ten test repairs of chain A are picked unchanged (orders 1092 and 1096; they come again with main). T17OS07a (ee7bce852) and T17OS08 (e3897b145) are written, their tests run now, their required reviews come after that.

The whole run on fd8eccf2e2 was red after 1,455 files, nothing of T17O: T17O-F3 (chance in a test of T15I, proven; chain A is asked for the repair, pick it) and T17O-F4 (a time limit). **The next whole run covers T17OS02, 03, 06b, 04, 07a and 08 together, after the two reviews.**

**To close the steps with one whole run:**
1. The repair and the merge's tests are in and pushed, the tree is clean. At every later merge of main: since e7da8fba17 it carries TUI08's own run files, so keep our `autobuild/plan.json`, `state.json`, `SPEC.md` and `PLAN_REVIEW.md` whole and look at them even without a conflict (order 1079). Before the pull request, see whether TUI08 has archived its four files; if not, ask the chain session, because ours would replace them in main.
2. `node autobuild/steps/t17o-checks.mjs verify T17OS02`, `wait T17OS02`; locally: T17O opens no pull request, not even a draft, before T15I is in main (chain session, 30 December 2026). After that `t17o-checks.mjs github <step>` can take GitHub's run instead (orders 1031, 1038).
3. Exit 0: write `Verify: exit 0 in <n> s` in `autobuild/reports/T17OS02.md`, `verified T17OS02`, `node autobuild/ab.mjs gate --wait 540`. For the review action the independent review is done: its report is `autobuild/reviews-pending/T17OS02.review.md`; copy it to `autobuild/reports/`, then the gate.
4. The same for T17OS03, T17OS06b and then T17OS04 (after T17OS06b run `replan`, the tool refused it while T17OS02 was open): their code is on the branch, their reports and review reports lie in `autobuild/reviews-pending/` (`verify <step>` takes over the green run of the same code). Delete that folder at the end.

**T15I is merged at 37ba2e2da2** (merge commit d30908301b, report `autobuild/reports/T17Omerge3.md`). Its merge 10 deletes 52 files of TUI02 and TUI09 that main has (`autobuild/steps`, `autobuild/failed`); they are back on this branch. T15I is merged again only when it closed something this track uses or is in main; its migrations may still change, so the local databases are made anew after each such merge. No pull request of T17O before T15I is in main.

**What T15I still adds** (order 1076; nothing we use is removed or renamed, migrations 1520 and 1521 stay): T15IS16b brings the field `service_place` on `product` and `invoice_line`, warnings in the answer of `invoicing.documents.calculate`, and `invoicing.recalc` also writes a line's place while it holds the default. T15IS17 lets `calculate` name more issues (no issue date, no buyer's name, unknown currency, archived company, no number). So no test of T17O expects "no issues" on an invoice draft without those values, an exact answer without warnings, or a fixed total of fields of `product` or `invoice_line`. `invoicing.recalc` is a gated job: none is queued without `invoicing.core`.

**After the merge of main that brings T15I, look for deleted files** (review of merge 3, should 1): merge 3 took T15I's 204 run files out (`autobuild/steps`, `reports`, `side`, `handoff`), and git keeps them out without a conflict. Run `git diff --name-only --no-renames --diff-filter=D origin/main HEAD` and bring back with `git checkout origin/main -- <paths>` everything that is not T17O's to delete, before the pull request.

**K1 is measured anew before the track closes:** `autobuild/kpi.json` holds T15I's figure (157 tables); the merged tree has 164.

**What is built next:** fifteen steps are folded into seven, built in this order on top of the three waiting ones: T17OS04 (with 13 and 06), T17OS07a (with 07b), T17OS08 (with 09), T17OS10, T17OS11 (with 12 and 16), T17OS14 (with 15), T17OS17 (with 18). `autobuild/state.json` still lists the folded ids as `todo`; that is harmless. T17OS20 to T17OS22 wait for T15I in main; then their briefs are refreshed.

**Two of T15I's test files change in T17OS04** (agreed by the chain session, 30 December 2026): `packages/config/test/templates/crm-product-upgrade.test.ts` and `packages/server-admin/test/invoicing-upgrade.test.ts` leave our objects out of both versions, by exact key, if they turn red. The conditions stand in the brief. Chain A meets this at the merge.

**Open:** K1 took 271 to 331 s here against the 240 s of `ready T17OS20` (goes to main's keeper before T17OS20). K4 answered slowly (median 8.6 to 11.2 s; about 5 s before the switch too), cause unknown, 0 failed requests. Local databases that held an older `1700` to `1702` are made anew (`erp_multi_*` and `erp_moved_*` too).
