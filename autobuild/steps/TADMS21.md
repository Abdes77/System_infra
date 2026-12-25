# TADMS21 · Money back, losses, our own money

- Mark: after TADS, TADH. All of them must be in `origin/main`, and `main` merged into this branch, before this step starts. Read
  the lines "TADM: names that differ from the specs" in docs/DECISIONS.md first: the merged code wins over this brief.
- Requirements: Q41.1243, Q41.1244. Print them in full: `node autobuild/steps/tadm-checks.mjs req Q41.1243 Q41.1244`.

## Outcome

Money that an account does not need comes back, what cannot come back is our loss and never the customer's, a loss is undone when
its money appears, and staff learn before our Business Center runs dry.

## Read

- the parts of autobuild/steps/TADM-contract.md this step needs, by `node autobuild/steps/tadm-checks.mjs part 1 2 4 6.10 6.14 6.16
  6.20 7.deposit-amount 7.deposit-loss 8`
- with `req`: Q41.1243, Q41.1244, Q41.1240 ("What holds", I2)
- `packages/server/src/advertising/managed/{deposit-loss,deposit-job,deposit-find,deposit-store,tasks}.ts`

## Owns

- `packages/server/src/advertising/managed/deposit-back.ts`,
  `packages/server/src/advertising/managed/{deposit-job,deposit-find,deposit-store}.ts`
- `packages/server/test/advertising/managed/deposit-back.test.ts`

## Do not change

- `autobuild/` but for your report and `FINDINGS.md`; `docs/design/`, `docs/plan/`; what "Owns" does not name, unless it had to
  change and the report says so (`Also changed:`).

## Interfaces and what is settled

- `backAsk(facts)` gives `ask` for `amountBack` by the four bullets of Q41.1243; the claim is that of TADMS19b. What staff asked
  stands in `back_asked_at` and `back_asked_minor` until a deposit back for it is done.
- `writeOff(tx, …)` for staff (TADMS27) within `lossRoom`; `correctLosses(tx, …)` in the transaction of **every** reading and of
  every deposit back that is found.
- Money back works while the tenant is stopped, `deposits.on` is false and the platform is stopped for new spending; only the seal
  and a switched-off key hold it.
- After closing: read daily for 7 days, weekly until 90 days; written off by itself only under the condition of the spec.
  `center_empty` once for the platform, put with params null (its number is TADMS24's), tried hourly; `ads_need_put` in each daily
  run.

## Done when

- `deposit-back.test.ts`: each of the four reasons; 3 hours and 3 days; `deposit_stuck` after 7 days; the timelines 4 and 5; a
  closed account that cannot be read; a loss written off and reversed twice; a refund that makes `free` negative ends with I2
- `attacks --step TADMS21` passes; `T` passes
- the plan's commands for this step pass: `node autobuild/steps/tadm-checks.mjs needs tads tadh`, `node
  autobuild/steps/tadm-checks.mjs contract`, `node autobuild/steps/tadm-checks.mjs tests
  packages/server/test/advertising/managed/deposit-back.test.ts packages/server/test/advertising/managed`, `node
  autobuild/steps/tadm-checks.mjs attacks --step TADMS21`
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` and `node autobuild/steps/tadm-checks.mjs scope TADMS21`
  exit 0; last, **builder only**, `node autobuild/steps/tadm-checks.mjs save TADMS21` (the full `pnpm verify`, contract section 1)
  ends with exit 0, and the report has its line `Verify: exit 0 in <s> s` and the lines `Rule 14:`, `Provides:`

## Out of scope

- Closing (TADMS23a), deletion (TADMS23b).

## Review

By an agent that did not see the work, on Opus at high effort. Follow one euro through every path of this step. Find where it is
counted twice or not at all. A reviewer does not run the full `pnpm verify` (contract section 1).

## From steps that were built before

- TADMS18b: `balanceMinor` of `lossRoom` and `lossToReverse` is what lies there with every row of `a` in it. When a deposit back is found, pass a balance read after it left, or the older one less its amount; with the older balance the amount counts twice and the customer pays a loss of ours. A balance older than a deposit in leaves room that is too high until the next reading.
- TADMS18b (review): an unclear `outside` entry below 0 that staff settle as a transfer, or a deposit back in doubt settled as `done`, is "a deposit back that is found": call `correctLosses` in the same transaction, else the loss stands until the next reading. Lower the balance by the amount only when it was read before the money left. `amountBack` answers 0 for an amount below 0; the input of `deposits.back` refuses it.
- TADMS12a (review): put and end `center_empty` with `tenantId` null and no id in `params`; anything else throws.
- TADMS05b (review): `ads_need_put` refuses a negative need; round and cap before the call.
