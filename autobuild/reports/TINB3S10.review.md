# TINB3S10 review

Scope: the step's own diff (`git diff 42c946fb 306c27a6`). It contains the F-29 repair of `handOver` in `packages/server/src/inbox/ai/reply/commit.ts` and its test in `packages/server/test/inbox/ai/takeover.test.ts`, the F-29 entries in `docs/security/findings.json` and `findings.lock.json`, the `docs/BUILD_REPORT.md` lines, and the `autobuild/FABLE_OWED.md` row. The step changed no frozen contract file (`packages/*/test/contract/**`, `docs/contracts/**`). It copied no file, so `THIRD_PARTY.md` needs no row.

This is the second review attempt. The first attempt's working tree no longer exists. `pnpm verify` failed twice, both times on KINB9 only (`packages/server/test/inbox/ai/kpi.test.ts`, p95 8033 ms and 8153 ms against the 8000 ms target).

## Problems found

1. **KINB9 measurement sat at its target on a clean tree. Severity: medium (it blocks the gate; it is not a product defect). Fixed.**
   - **Cause.** On a clean HEAD, with no review change, the test measured 7529, 7607 and 8041 ms when run alone. Earlier runs measured 7.2 s at TINB3S06 and 7.9 s at the TINB3S10 build. The step's own change (`handOver`) is not on this path.
   - **Profile.** Per-handler timing in a throw-away copy of the test showed where the time goes:
     - `inbox.ingest` takes about 118 ms per message.
     - The first run of `inbox.reply` takes about 8 ms.
     - About 140 `workflows.trigger` runs, plus the harness's pg-boss passes, come after the reply runs.
   - **What was wrong.** The reading took "first run done" as the end of `runJobsUntilIdle`. The harness runs one job at a time, so every conversation was charged with the later conversations' reply runs and the trailing `workflows.trigger` runs and passes. That is time spent outside the interval KINB9 defines ("inbound stored to reply queued", autobuild/SPEC.md).
   - **Change.**
     - The test now wraps the registered `inbox.reply` handler.
     - It records the wall time when each event's first run returns `again`, and reads that conversation's first run from there.
     - A conversation without a recorded first run counts as missing.
   - **Unchanged.** The target (8 s), the 20 and 200 conversation counts, the `again` and `done` checks, the 0-missing and 0-double checks, and the second-run and wait terms.
   - **Result.** Three runs alone measured 6509, 6516 and 6466 ms. Inside the full `pnpm verify`, it measured 7054 ms.
   - **Recorded.** One line was added at the end of `docs/DECISIONS.md`.
2. **The `handOver` doc comment no longer matched the code. Severity: low (documentation only). Fixed.** The comment said every handover writes "reason `ai`, by nobody". After F-29, a live hold of a member or of the provider's app keeps its reason and member. The comment now says so. The code is unchanged.

## Checked, no change needed

- **The F-29 repair is correct.**
  - Every SET expression reads the old row, and Postgres re-evaluates it on the latest version after a row-lock wait (READ COMMITTED). A member's hold committed while the turn waited is therefore kept.
  - A null reason with a live end is kept as it is. An expired hold or an `ai` hold becomes `ai`, by null.
  - The other callers of `handOver` run after `checkTurn`'s pause check, so they meet no live member hold.
- **The F-29 test fails without the repair.** `handOver` was put back to `ai_paused_reason = 'ai', ai_paused_by = null`, the test was run, and the file was restored. The test failed with `expected { handled: 1, seq: 2, …(4) } to match object { paused_until: 'infinity', …(2) }`. It also checks that the send job withholds the earlier AI message (`skipped`/`takeover`) and that nothing is delivered.
- **No test was weakened.** The step only added a `describe` block to `takeover.test.ts`.
- **The finding entries are honest.** The F-29 entries in `findings.json` and the lock agree, `closedBy` names the test file, and the test title carries the id. `--closed TINB3S10`, `--schema` and `--report` all exit 0.
- **The `FABLE_OWED.md` row** matches the brief's text and format.

## Commands run

- `pnpm verify`: exit 0, `Test Files 905 passed | 17 skipped (922)`, `Tests 32858 passed | 30 skipped`, `verify: ok in 921.3 s`. It ran in the background and was waited for.
- `node tools/checks/findings.mjs --closed TINB3S10`, `--schema` and `--report`: all exit 0.
- `pnpm kpi:k1 --gate`: exit 0, `K1: 0 leaks (1533 cases, 0 failed; … tenant jobs covered 33 of 33)`.
- `pnpm test packages/server/test/inbox/ai …`: covered by the full `pnpm verify` run above, all passed.

## Files changed by this review

- `packages/server/test/inbox/ai/kpi.test.ts`
- `packages/server/src/inbox/ai/reply/commit.ts` (comment only)
- `docs/DECISIONS.md` (one line)
