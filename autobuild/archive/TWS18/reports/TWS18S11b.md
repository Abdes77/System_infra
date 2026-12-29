STATUS: DONE

The saved work of TWS18S11 is back in the working tree and proven. Nothing was built again and nothing was repaired. What was built, the old cases that changed (each one) and the admitted limits are in `autobuild/reports/TWS18S11.md`.

Verify: exit 0 in 1202 s

That line is TWS18S11's run (`autobuild/reports/TWS18S11.verify.json`: 63885 passed, 0 failed, tree `d652a09adead77a0bed37e89ba8ee7fd79e2dec0`). No full verify was run in this step; `verified TWS18S11` shows that the files outside `autobuild/` and `docs/` are the ones it ran on.

## Done when

1. `node autobuild/steps/tws18-checks.mjs verified TWS18S11`: `tws18-checks verified: ok` (after applying the patch, and again after all commands below).
2. `node autobuild/steps/tws18-checks.mjs tests packages/server/test/sites/door ticket.test.ts door.test.ts browser.test.ts proof.test.ts rules.test.ts review.test.ts`: exit 0, `Test Files 10 passed (10)`, `Tests 175 passed (175)`, `tws18-checks tests: ok`.
3. `pnpm test packages/server/test/isolation/sites-door.test.ts`: exit 0, `Tests 9 passed (9)` (Vitest also printed `close timed out after 10000ms` for its own servers; the exit code stayed 0). `node autobuild/steps/tws18-checks.mjs kept`: ok.
4. `KWS_STEP=TWS18S11 node tools/kpi/sites.mjs --only KWS9 --gate`: exit 0, "(a) 0 stored; (b) 95 stored and not suspect; people refused 0, suspect 1, same words twice 0; target met". It wrote `autobuild/kpi.json` and added a row to `docs/KPI_LOG.md`.
5. `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: each exit 0, `verify: ok`.
6. `docs/DECISIONS.md` has seven lines `- TWS18S11: ...` (already in the tree at the base commit).

Also run, as checks of the gate: the sha256 of `autobuild/steps/tws18-checks.mjs` is OK, `tws18-checks.mjs scope`: ok, `tws18-checks.mjs kpi KWS9`: ok.

Deviations:

- The patch was applied with `--exclude` for `docs/DECISIONS.md`, `autobuild/reports/TWS18S11.md` and `autobuild/reports/TWS18S11.verify.json`: the base commit (`986f31d96`, "autobuild: replan") already holds all three with the patch's content (compared, identical), so a plain `git apply` stopped on them.
- In `autobuild/reports/TWS18S11.md` only the first line became `STATUS: DONE`, with the sentence on `ticket` below it, as the brief says. Its "What blocks" section still reads as written then.
- The check `ticket` was not run: it moved to TWS18S13b.

Skipped: none.

UI deferred: none.
