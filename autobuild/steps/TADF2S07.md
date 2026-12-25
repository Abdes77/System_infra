# TADF2S07 · [after TADR] No start at Meta before the account's first limit works

Brief to be corrected from TADF2S05a: **only what `main` lacks is built; when TADS has all of it, this step ends as a documents step that shows it by tests.**

## Outcome

At Meta no campaign we pay for starts while its account has no limit, or in the 15 minutes after its first one, and a start that meets a limit that is not right waits instead of ending for good. Money path.

**What left this step (25 December 2026).** TADS reckons, writes, cancels and orders the limits, gives them keys, pauses an account whose money is used up and ends that pause (section 12 of its contract: `nextCaps`, `capMayLeave`, `runnerBasis`, the cause `funds`, reason `cap_full`). So there is no `system_share_used`, no `share-used.ts`, no cancelling after 24 hours and no line in `watch/resume.ts` here.

## Read

- `autobuild/steps/TADF2-common.md`; `docs/DECISIONS.md`, "TADF2: names that differ from the specs"
- `node autobuild/steps/tadf2-checks.mjs req Q41.1548.8 Q41.1548.9 Q41.1519.3 Q41.1519.4`; the point 9 of `Checked:` in `autobuild/reports/TADF2S05a.md`
- `packages/server/src/advertising/limits/{cap,protection}.ts`, `changes/{claim,order}.ts`, `plans/launch.ts` and their tests

## Owns

- `packages/server/src/advertising/changes/order.ts`, `packages/server/src/advertising/changes/claim.ts`, `packages/server/src/advertising/changes/verdict.ts` (or the file TADF2S05a names for a start whose check failed), `packages/server/src/advertising/limits/protection.ts`
- `packages/server/test/advertising/changes/order-cap.test.ts`, `packages/server/test/advertising/changes/claim-cap.test.ts`

## Settled

- **No limit is not "nothing may leave".** At Meta an account without a limit may spend without end. A managed `set_status` `active` there stays `waiting` until a limit was **applied**, none is under way, and 15 minutes have passed since the account's first (the wire's note: a limit works only then). By a member of the binding or the word of `protectionOf`, as S05a finds it, never by `platform === 'meta'` when a fact can say it.
- **A start whose `check_cap` says no is no end:** in the same transaction it goes back to `waiting`, and the reading of the account is made due; the next limit or the next look lets it go on. At most four times a day, then the alarm `cap_failed` and it waits for a person. `check_end_days` that says no still ends `failed`.
- A pause, a lower budget and a nearer end day never wait for a limit. The rows are locked in the core's order; no request while a transaction is open. The cases (test names with their expected state) are written before the code.

## Done when

- **Paper, asked for by the gate word for word.** The full verify is made with the command of `TADF2-common.md`, section 3, and no other: its log is `.tmp/tadf2-verify-TADF2S07.log` and ends `TADF2-EXIT 0`. Before you hand in, `node autobuild/steps/tadf2-checks.mjs paper TADF2S07 <a copy of the report>` says `ok`. Each of these stands at the start of a line of the report, with an answer or "none": `Verify: exit 0` (alone on its line), `For the screens:`, `Rule 14:`, `Provides:`, `Lines in files of other tracks:`
- a launch in an account without a limit: the limit first, the start 15 minutes after it was applied; after a **failed**, a cancelled and an overtaken one the start still waits, and goes on by itself with the next that is applied; Google and Microsoft as before
- a start under a limit that is too high (the count started anew): back to `waiting`, a reading, a lower limit, then the start; two workers at once; the fifth time in a day the alarm
- **over the merged core, whoever built it:** 0.40 left, a campaign running and an old limit of 500.00: no request that sets a limit leaves, the pause leaves first and is confirmed, no start gets through; then 50.00 are paid: the limit, then the judged start, on the same day; 50.00, 0.40, 50.00 on one day; the same with 0 left and in PKR with 1 rupee. What fails here is TADS's and is `STATUS: BLOCKED` with the case
- `pnpm test packages/server/test/advertising` passes; `node tools/kpi/ads-server.mjs --only KAD2 --gate` and `--only KAD3 --gate` run in full; `node autobuild/steps/tadf2-checks.mjs needs`, `untouched`, `types`, `scope TADF2S07` pass
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` exit 0; the full `pnpm verify` ended with exit 0

## Out of scope

- The requests that set a limit (TADF2S10); how much, when and with which key (TADS).

## Review

By an agent that did not see the work. Get a campaign running at Meta in an account without a limit, or in the 15 minutes after its first, with two workers and with an open, an old, a failed and a cancelled limit.
