# TADMS18b · review

Four problems found, all repaired; none of them moves money wrongly with the rows and facts the brief describes.

1. Low, product. `leftMinor` answered 0 when `lastDepositEndedAt` was null although a deposit of the rows is `done`. The end of that
   deposit is then not known, and the brief wants the difference "also when it cannot be known for certain". Now the difference
   stands. The builder's case that expected 0 for `done` rows with a null end was wrong by that sentence: it now has the null for the
   pause only, and null for both stands on an account without rows. New case "a deposit is done and nobody says when"; the
   property has the condition too. Line in `docs/DECISIONS.md`.
2. Medium, test. Nothing failed when `amountBack` lost its lower bound of 0: `month` and `free` both above 0, or an amount below 0,
   would then have answered money **in**. The code was right; two cases added.
3. Low, test. Nothing failed when `lossRoom` counted what is seen, which would let a loss exceed our own rows. The code was right;
   case added (rows 100, seen 130, spent 60: 40).
4. Low, test. Nothing failed when the check for an unreadable instant of the reading was removed for an account without deposit and
   pause. Case added.

Changed after the full run: `/home/user/System_infra/packages/server/src/advertising/managed/deposit-loss.ts`, `/home/user/System_infra/packages/server/test/advertising/managed/deposit-loss.test.ts`, `/home/user/System_infra/docs/DECISIONS.md`

## What was checked

- The two histories the brief asks for, by reading and by hand on `lossRoom`, `lossToReverse` and `putIn`: money back in doubt that is
  written off and found later; a deposit in `silence` written off that arrives after all or is settled as failed; spending that is
  reported late; tax (`movedMinor`); money by hand; an unclear entry below 0; a loss reversed in parts. With a balance that has every
  row in it no loss stands and none is reversed too far. Both histories exist only when the caller passes an old balance or does not
  call after a change: see below.
- 18 planted faults in `deposit-loss.ts`, one at a time: 15 were found by the tests as they were after repair 1, the last 3 (points 2
  to 4) after the added cases. The machine reported a process killed for lack of memory during the first run, so a few of the 15
  may have been counted as found for that reason; they were not run again.
- `deposit-amount.ts`: only `big` and `num` are exported; no behaviour changed. Signatures are those of contract section 7. No copied
  file, no secret, no frozen contract file, nothing under `expected/` changed.

## Commands

In the main checkout through `lane.sh main`, after the last change: `tadm-checks.mjs free`, `contract`, `scope TADMS18b`: ok, exit 0.
`tadm-checks.mjs tests` with `deposit-loss.test.ts` (41 tests) and `deposit-amount.test.ts` (45 tests): ok, exit 0. `phases.sh`:
typecheck, lint and check exit 0. The full `pnpm verify` was not run (contract section 1).

For later steps:
- TADMS21 and TADMS27: `deposits.settle` changes what `lossRoom` counts. An unclear `outside` entry below 0 settled as a transfer, or a
  deposit back in doubt settled as `done`, is "a deposit back that is found": call `correctLosses` in the same transaction, else the
  loss stands until the next reading. The balance is lowered by the amount only when it was read before the money left.
- TADMS21 and TADMS27: `amountBack` answers 0 for an amount below 0; the input of `deposits.back` should refuse it.
- TADMS23b: `lastPauseAt` null means that nothing was ever paused, and `leftMinor` then asks nothing of the pause. When campaigns
  still run (`force`) or the time of a pause is not known, pass `balance: null`, so that the difference stands. `lastDepositEndedAt` is
  the latest `ended_at` of the rows that are no `loss`.
