# PR #107 merge checks (chain B): the preview repair for main, prepared by T12D

- Head 105bfba9 (revision 2, 24eb4d47, applied on main 21a6bcd4, plus main 453109cf merged in), merged as ce9e5f39 on 2026-12-22 06:25 UTC.
- Closes the HIGH finding on main: frozen configuration.md §8.3; preview role widening found by T12D's reviewer.
- a) The latest main is in the branch; the merge of main conflicted in docs/DECISIONS.md only, both sides kept.
- b) GitHub CI on the exact head:
  - verify success after one re-run; the first run failed only at KINB9, the outside inbox AI KPI;
  - e2e success, including builder-flow.spec.ts, which failed on revision 1 and passes unchanged now.
- c) merge-base --is-ancestor origin/main: ok.
- d) and e) No migration.
- f) New frozen test packages/server/test/contract/preview-rights.test.ts (20 cases, all fail without the repair). CONTRACT lines are recorded, and an independent Opus review approved it (autobuild/handoff/preview-main/previewmain.review.md). frozen.mjs --reviewed: ok.
- g) The removed expects asserted the old, wider preview rights; each is replaced by its opposite. One exploit-test assertion compares record types without the marked fields; the reviewer judged it as strong.
- h) Caps unchanged.
- The model id in the commit trailer was neutralised.
- Known low gaps, for the owner:
  - a chart grouped by a draft-only field is not exact on an empty type or above 10,000 records;
  - in a live preview, a button that sets only a draft-only field reports success and stores nothing.
