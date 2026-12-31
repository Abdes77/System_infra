STATUS: DONE

Verify: exit 0 in 1275 s

The job `advertising.funds` runs every 15 minutes per tenant: it syncs what is unfinished, makes due tries, gives up a first charge unpaid for 14 days, makes and tries the renewal, and reads paid charges again once a day.

## Done when

The gate's own command, `verify-proof.mjs tests TADYS10 '<all 14 titles>' <the 7 paths of the plan>`: exit 0, `Test Files 8 passed (8)`, `Tests 330 passed (330)`.

- **`renewal.test.ts`**: all seven titles pass. `renewal: amounts` runs every case three times (no port, a port that answers 0 and 0, the key `finder.core` without a port). `renewal: the share of lead finding` has both examples of contract 17.4 (593.60, 400.00) and that of 17.5 (1,000.00, and 793.56 without the port).
- **`job.test.ts`**: all eight titles pass. Two workers and the kill are tried at each of the ten points of a renewal (`void_marked` to `paid`).
- **`months.test.ts`**: `fourteen months`, 15 cases on one tenant, the slowest 0.8 s alone. They follow one another, so a single one cannot be run by its name.
- **`packages/server/test/isolation/jobs.test.ts`**: passes with `tenant job advertising.funds: ...`.
- **`node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`**: exit 0 each, run after the last source change.
- **`verify-proof.mjs check TADYS10 .../job.test.ts`**: passes.

The full verify ran twice. The first run ended with exit 1: `packages/server/test/workflows/harden.test.ts` finds the callers of the workflow function `startRun` by name, and a function in `job.ts` had that name too. It is now `beginRun`; the test is unchanged. The second run had no failure.

The slowest case, `30 to sync and a slow Stripe`, takes about 1 s alone, so it also ran under load: `under-load.mjs --runs 20` gave 20/20 passed, max 3,171 ms.

I broke the code on purpose in eight places. Seven were caught at once. The eighth, spending booked of the new month's own days, was not, so I added a case for it; I did not repeat that break against the new case.

## For the review: four renewals by hand

| Case | Left | Needed | Carried | Charged |
| --- | --- | --- | --- | --- |
| 930.00, 25 days of January at 30.00 booked, 27 January | 210 | 6 × 30 = 180 | 30 | 900 |
| two accounts, A to 24 and B to 22 September, 26 September | 230 | 8 × 31 − 40 = 208 | 22 | 908 |
| share of lead finding, contract 17.5 | 400 | 6 × 19.36 + 300 = 416.16 | 0 | 1,000 |
| late, 10 December, nothing left | 0 | 30 | 0 | 22 × 30 = 660 |

A month charged twice across the turn: one month alone can be due at any moment (`renewalMonth`), it is decided under the lock, and the unique index on renewals that are not void stands behind it.

## For the next steps

- **S11b:** the fourth phase goes into `PHASES` of `job.ts`, between `renew` and `syncPaid`. `bookedDays` in `renewal.ts` is private and reads the last 35 days by account; `lastDays` can take its form.
- **S11a:** phase 1 finds open refunds (`sending`, `waiting`) through `synced_at` of their charge, not of the refund. If a refund without an invoice reading is ever needed, that query has to change.
- **S13a:** `renewIn(tx, { month, feeBp }, now)` answers `{ charge, events, voided }` or null. It does not tell a renewal of 0: call `tellFundsIn` in the same change, as `makeRenewal` does. `funds.list` can meet an `adjusted` row of 0 with the key `fee_missing:<month>`, which is a mark, not a correction.
- **Tests:** `finishCharges` in `support.ts` is now the real job with its continuations, so it renews too; `jobContext(db)` gives the context of one run.

Deviations:

- A renewal of 0 is told inside its own transaction (`tellFundsIn`), not by `tellFunds` afterwards: a kill in between would lose the message.
- A renewal of the present month counts only the days left also when collection began in that month, not only after the second day. Else a first charge of the 2nd that was replaced and paid would be followed by a charge for one day more.
- Only one month can be due at a time. By the contract's words alone, January left uncovered by the renewal of February would be renewed again, and the two would void each other at every run.
- `fee_missing` once a month is remembered by a ledger row of 0, since there is no column for it and the app role cannot read the audit log.
- `synced_at` is also stamped after a reading that failed or led to no tenant, so that such an invoice does not hold up the others.
- Files outside "Owns", each a small wiring change: `charges.ts` (`everyCharge`), `coverage.ts` (`covers` exported, `dayOf` moved to `amounts.ts`), `port.ts` (the five days now come from `amounts.ts`), `set-budget.ts` (`settleOne` taken out of `settleVoids`).
- `support.ts` also got `jobContext`, which `finishCharges` needs.

Skipped: none. Everything at Stripe was tested against the stand-in only, not against a live account.

Rule 14: no search; the renewal rules are the product's own, and contract section 1 names the code to use. Used: `defineJob`, `defineSchedule` and `jobByName` of `@erp/jobs`, the form of `jobs/connections-oauth-refresh.ts`, `stripe` (error classes), and the functions of this folder. Nothing was copied, so `THIRD_PARTY.md` is unchanged. No screen was left out.

The choices are the ten `- TADYS10:` lines in `docs/DECISIONS.md`.
