# TADF2S07 · [after TADR] Proof: no start at Meta before the account's first limit works

Brief to be corrected from TADF2S05a. **It builds nothing in the core.** TADS took all that stood here (25 December 2026): no managed start before a limit is applied and works, a refused start waits, an account with less than one whole unit is paused at once and nothing is written.

## Outcome

Tests over the merged core with our real binding show that at Meta no campaign we pay for starts while its account has no limit that works, and that a start which was held goes on by itself. Money path.

## Read

- `autobuild/steps/TADF2-common.md`; `docs/DECISIONS.md`, "TADF2: names that differ from the specs"; the point 9 of `Checked:` in `autobuild/reports/TADF2S05a.md`
- `node autobuild/steps/tadf2-checks.mjs req Q41.1548.8 Q41.1548.9 Q41.1519.3`
- `packages/server/src/advertising/limits/{cap,protection}.ts`, `changes/{claim,order}.ts` and their tests; `PT/{cap-steps,before-start}.test.ts`, `PT/run/*.ts`

## Owns

- `PT/cap-start.test.ts`, `PT/run/*.ts`
- `P/cap-steps.ts`, `P/before-start.ts`, `P/index.ts` (repairs only)
- `autobuild/kpi.json`, `docs/KPI_LOG.md`

## Settled

- The cases (test names with their expected state) are written first, from this brief, and run against the simulated Meta with the limit that behaves like Meta's.
- What fails in the core is `STATUS: BLOCKED` with the case; nothing of it is repaired or built here.

## Done when

- **Paper, asked for by the gate word for word.** The full verify is made with the command of `TADF2-common.md`, section 3, and no other: its log is `.tmp/tadf2-verify-TADF2S07.log` and ends `TADF2-EXIT 0`. Before you hand in, `node autobuild/steps/tadf2-checks.mjs paper TADF2S07 <a copy of the report>` says `ok`. Each of these stands at the start of a line of the report, with an answer or "none": `Verify: exit 0` (alone on its line), `For the screens:`, `Rule 14:`, `Provides:`, `For other tracks:`
- an account without a limit: the limit first, the start 15 minutes after it was applied; after a failed, a cancelled and an overtaken limit the start still waits, and goes on by itself with the next that is applied; a start that lost its answer
- a limit that is too high because the count started anew: the start is refused by `check_cap` and **waits**, a second and lower limit leaves in the same change, then the start; the same when the count starts anew after the change ended: a reading, a lower limit, the start; two workers at once
- 0.40 left, a campaign running and an old limit of 500.00: **no request that sets a limit leaves, no change that would is written**, the pause leaves at once, one alarm at most in 24 hours, no start gets through; then 50.00 are paid: the limit, then the judged start, on the same day; 50.00, 0.40, 50.00 on one day; the same with 0 left and in PKR with less than 1 rupee
- Meta's count ahead of our figures: 1,150.00 to spend, count 1,000.00, figures 950.00: the limit is 1,150.00, not 1,200.00
- a lost answer to the limit, and a new complete reading before it is read back: found as it was sent (1,150.00), nothing is sent again
- `pnpm test packages/server/test/advertising` passes; `node tools/kpi/ads-server.mjs --only KAD2 --gate` and `--only KAD3 --gate` run in full; `node autobuild/steps/tadf2-checks.mjs needs`, `untouched`, `types`, `scope TADF2S07` pass
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` exit 0; the full `pnpm verify` ended with exit 0

## Out of scope

- Any file of the core. The requests that set a limit (TADF2S10).

## Review

By an agent that did not see the work. Get a campaign running at Meta in an account without a limit, or in the 15 minutes after its first, with two workers and with an open, an old, a failed and a cancelled limit.
