# TADF2S07 · [after TADR] The limit of an account in the core

Brief to be corrected from TADF2S05: only what `main` lacks is built.

## Outcome

At Meta no managed campaign starts without a working limit on its account, only the newest limit counts, and an account whose count starts anew each month gets a lower limit within a day. Money path.

## Read

- `autobuild/steps/TADF2-common.md`; `docs/DECISIONS.md`, "TADF2: names that differ from the specs"
- `node autobuild/steps/tadf2-checks.mjs req Q41.1548 Q41.1519`
- `packages/server/src/advertising/changes/{claim,order}.ts`, `plans/{launch,end-days}.ts` and their tests; `packages/server/src/advertising/platforms/meta/cap.ts`

## Owns

- `packages/server/src/advertising/changes/order.ts`, `packages/server/src/advertising/changes/claim.ts`
- `packages/server/src/advertising/plans/launch.ts`, `packages/server/src/advertising/plans/end-days.ts`
- `packages/server/test/advertising/changes/order-cap.test.ts`, `packages/server/test/advertising/changes/claim-cap.test.ts`, `packages/server/test/advertising/plans/cap.test.ts`

## Settled

- Points 7, 8 and 10 of Q41.1548. An edit stands behind `platform === 'meta'`, except point 7 (only the newest open cap), which holds for every platform with a cap; a case shows that Google and Microsoft behave as before.
- The cases (test names with their expected state) are written before the code.
- A pause, a lower budget and a nearer end day never wait for a cap. A cap in `sending` or `unknown` is never cancelled.
- The rows are locked in the core's order; no request while a transaction is open.

## Done when

- a launch without an applied cap proposes one; the start waits (`parent`) while one is open and for 15 minutes after the account's first; a failed cap holds the start and nothing else
- three open caps: one is claimed, the others are cancelled; one older than 24 hours is cancelled; two workers at once
- the count starts anew on the 1st: the daily job reads the account first and sets a lower cap; the changes of a cap in 30 days with money every day are at most four a day at Meta, by count
- `pnpm test packages/server/test/advertising` passes; `node tools/kpi/ads-server.mjs --only KAD2 --gate` and `--only KAD3 --gate` run in full
- `node autobuild/steps/tadf2-checks.mjs needs`, `untouched`, `types`, `scope TADF2S07` pass
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` exit 0; the full `pnpm verify` ended with exit 0
- the report has `Verify: exit 0`, `Rule 14:`, `Provides:`, `Lines in files of other tracks:`

## Out of scope

- The requests that set a limit (S10).

## Review

By an agent that did not see the work. Start a campaign with an open, an old, a failed and a cancelled cap, in every order, with two workers.
