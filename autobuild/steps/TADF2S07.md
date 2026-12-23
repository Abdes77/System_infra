# TADF2S07 · [after TADR] The limit of an account in the core

Brief to be corrected from TADF2S05a: only what `main` lacks is built.

## Outcome

At Meta no managed campaign starts without a working limit on its account, only the newest limit counts, and an account whose count starts anew each month gets a lower limit within a day. Money path.

## Read

- `autobuild/steps/TADF2-common.md`; `docs/DECISIONS.md`, "TADF2: names that differ from the specs"
- `node autobuild/steps/tadf2-checks.mjs req Q41.1548 Q41.1519.3 Q41.1519.4`
- `packages/server/src/advertising/changes/{claim,order}.ts`, `plans/{launch,end-days}.ts` and their tests; `packages/server/src/advertising/platforms/meta/cap.ts`

## Owns

- `packages/server/src/advertising/changes/order.ts`, `packages/server/src/advertising/changes/claim.ts`, `packages/server/src/advertising/changes/verdict.ts` (or the file TADF2S05a names for a start whose check failed)
- `packages/server/src/advertising/plans/launch.ts`, `packages/server/src/advertising/plans/end-days.ts`
- `packages/server/test/advertising/changes/order-cap.test.ts`, `packages/server/test/advertising/changes/claim-cap.test.ts`, `packages/server/test/advertising/plans/cap.test.ts`

## Settled

- Points 7, 8 and 10 of Q41.1548, with the three rules below, which go beyond the spec. An edit stands behind `platform === 'meta'`, except point 7 (only the newest open cap), which holds for every platform with a cap; a case shows that Google and Microsoft behave as before.
- **A cap that failed does not end a launch.** At Meta a managed `set_status` `active` stays `waiting` (`parent`) until the account has an **applied** cap and none is open, and 15 minutes after its first. The spec only waits while one is open: after a failed one the start would run into `check_cap` and end `failed` for good.
- **A limit that is too high at the start** (`check_cap` says no: money was spent or taken back since) is no end either: in the same transaction the start goes back to `waiting` (`parent`) and a new `set_account_cap` is proposed. At most two such proposals for an account and day; after that the start waits for the daily job. `check_end_days` that says no
  still ends `failed`.
- **What is cancelled.** A newer cap cancels older ones that were not sent; one older than 24 hours is cancelled, **with the alarm `cap_failed`**, because 17/1885172 (class `quota`) is only ever tried again by the core and never ends as `failed` by the binding. Never cancelled: one in `sending` or `unknown`, and one whose journal holds the step `cap`: its looks
  back, up to 15 minutes, must end. The new one waits for it.
- The cases (test names with their expected state) are written before the code. A pause, a lower budget and a nearer end day never wait for a cap.
- The rows are locked in the core's order; no request while a transaction is open.

## Done when

- a launch without an applied cap proposes one; the start waits while one is open, after a **failed** one, after a cancelled one, and for 15 minutes after the account's first; it goes on by itself when the next cap is applied
- a start under a limit that is too high: a new cap, then the start; the third time in a day it waits for the daily job; two workers at once
- three open caps: one is claimed, the others are cancelled; one with `cap` in its journal stays and the newest waits; one older than 24 hours is cancelled with its alarm
- the count starts anew on the 1st: the daily job reads the account first and sets a lower cap; over 30 days with money every day at most 8 requests that set a cap leave in a day, repeats after a lost answer apart (Meta allows 10)
- `pnpm test packages/server/test/advertising` passes; `node tools/kpi/ads-server.mjs --only KAD2 --gate` and `--only KAD3 --gate` run in full
- `node autobuild/steps/tadf2-checks.mjs needs`, `untouched`, `types`, `scope TADF2S07` pass
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` exit 0; the full `pnpm verify` ended with exit 0
- the report has `Verify: exit 0`, `Rule 14:`, `Provides:`, `Lines in files of other tracks:`

## Out of scope

- The requests that set a limit (S10).

## Review

By an agent that did not see the work. Start a campaign with an open, an old, a failed and a cancelled cap, in every order, with two workers.
