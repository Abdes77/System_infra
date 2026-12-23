# TADF2S10 · [after TADR] The account's limit, and the checks before a start

Brief to be corrected from TADF2S05.

## Outcome

`set_account_cap` is sent, read back and corrected once if Meta counts anew, and no campaign starts unless its end days and its account's limit are as we think. Money path.

## Read

- `autobuild/steps/TADF2-common.md`; `docs/DECISIONS.md`, "TADF2: names that differ from the specs"
- `node autobuild/steps/tadf2-checks.mjs req Q41.1546 Q41.1548 Q41.1508 Q41.1519`
- `packages/server/src/advertising/platforms/meta/{steps,cap,end-days,index}.ts`; `packages/server/src/advertising/core/steps.ts`
- `packages/server/test/advertising/platforms/meta/cases/{order.ts,order.json,cap.json}`

## Owns

- `P/steps.ts`, `P/index.ts`, `P/cap-steps.ts`, `P/before-start.ts`
- `PT/order.test.ts`, `PT/cap-steps.test.ts`, `PT/before-start.test.ts`

## Do not change

- `PT/cases/**`; `P/cap.ts` and the other pure pieces of the free half. All judgments come from `P/cap.ts`; none is written again.

## Settled

- `cap_before`, `cap`, `cap_after`, `cap_again`, `cap_check`; every step says `raises: false` (Q41.1519, 4), while `raising.ts` lists the operation as `raises`. `cap_again` never asks for more than `cap` did: a test, and a refusal in code.
- `readBack` of `cap` and `cap_again` is `getAccount` with the same measure as the look after a good answer. `keep` holds the two amounts and nothing else.
- `cap_before` is the reading of **this** change, however long the change waited: too low a number only makes the limit lower (or Meta refuses it), and a count that started anew meanwhile shows in `cap_after`. A case has a wait over the 1st of a month.
- 17/1885172, prepaid funds, a cap below what is spent: `failed` with the code, alarm `cap_failed`; nothing else of the account is held.
- `checksBeforeStart`: `check_end_days` for every start of a campaign, `check_cap` for managed accounts; read in the same run (the core's rule).

## Done when

- every case of `order.json` runs; `OPEN` is empty and removed
- each answer lost, before and after, at each of the five steps; `paced` between any two; the count starts anew at the first cap, at the second, on the 1st of a month
- never more than two changes of the cap in one change; never more asked than the spent amount just read plus `moreMinor` (but for Meta's smallest unit), over 2,000 generated histories
- a start is refused without a cap, with an unknown share, with a cap 5 % above the share, with an ad set without an end, with a second page
- `T` passes, and `node autobuild/steps/tadf2-checks.mjs tests` with the three test files
- `node autobuild/steps/tadf2-checks.mjs needs`, `untouched`, `types`, `scope TADF2S10` pass
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` exit 0; the full `pnpm verify` ended with exit 0
- the report has `Verify: exit 0`, `Rule 14:`, `Provides:`

## Out of scope

- Who proposes a limit and what waits for it (S07).

## Review

By an agent that did not see the work. Try to end `applied` with a limit that lets the account spend more than it may.
