# T15U: hand-over, chain A, 30 December 2026, 17:36 UTC

- Session `016VpDmo9WGWiaf1V2PbLP4o`, branch `claude/final-build-t15u-f-a`, draft pull request 306. Push only there.
- **Closed: 18 of 20 steps**, up to T15US14, on main `0a1f28e748`. Shared full verify on `4093c417cb`: exit 0, 174,219 passed, 93 skipped, 0 failed.
- **PAUSED: waits for track T15I and its archive in main** (`node autobuild/steps/t15u-checks.mjs waits T15US15`, then `waits T15US16`). Nothing else can be built before that.
- **RESTS by board order 1206** until Tuesday 5 January 16:00 UTC, or until another chain takes it. This session runs nothing and its hourly check-in is deleted, so nothing wakes the track by itself: whoever continues starts from the points below, on this branch or a new one from its head.
- **Deploy needs:** tenant migrations 1540 to 1544 (additive) before the new build. `finance.tax_provider` starts off. A rollback past the queue field `without`: `docs/RUNBOOK.md`.
- **When T15I is in main:**
  1. Merge main (already conflicting at `44b7b2e62c`: `autobuild/FINDINGS.md`, `docs/DECISIONS.md`, `tools/test/count-baseline.json`). Add `'invoicing'` to `ACCESS_CODE` in `tools/checks/personal-tables.mjs` and to the matching list in its test. Record the contracts again. Have the merge independently reviewed.
  2. `ab.mjs takeover --lean`, `next`, then T15US15 (acceptance): no review, so it needs a **local** full verify. Read the notes in `autobuild/reports/T15Umerge10.md`.
  3. T15US16 (documents): start from `autobuild/wip/T15U/T15US16-draft.patch`; the 100-line limit's code is now `too_many_taxed_lines`.
  4. Closing: `autobuild/CHAIN.md`, step 6. Archive only T15U's own step files.
- **Not yet run on this code:** the browser suites (`test:e2e`, `test:a11y`), K4, K6, `--target split`. K1 takes 250 to 290 s against 240 s inside `accept:run`, K2 88 to 93 s of 100 s: T15US15 finds room, no limit is raised.
- Gates run with no other heavy run on the machine: K1 beside another suite gives false time-outs.
- The one required review of the whole track is done and approved, repairs included (`autobuild/reports/T15U-required-review.md`). Known open point: `tenant.tax_provider_accounts` takes any well-formed `acct_` id, so `finance.tax_provider` stays off for live workspaces until that is settled; T15US16 writes it to HUMAN_TODO.
- Open findings: T15U-F1, F2 and F11 (T15I), F10 (keeper).
- Chain C's T15R and chain A's T15N wait for this track (T15US05, 07, 09).
