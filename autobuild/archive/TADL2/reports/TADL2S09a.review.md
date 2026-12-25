# TADL2S09a: review

No fault found in the code of the wire; none of it was changed. Added: four tests and one line in `docs/DECISIONS.md`.

`W` is `packages/ads-wire-linkedin`, `TT` is `packages/server/test/advertising/transport`.

## The two questions

**Ad reads, results without values and the account operations do not look at the pair: right.**
- An ad: `readObject` gives `dailyMinor` and `lifetimeMinor` as null without reading a budget, also when the answer has one.
- A result without a value, or with a value and no currency: nothing is sent for it. A result that has both asks for the pair before the currencies are compared, so an unknown currency is no silent omission.
- `listAccounts`, `getAccount`, `manager.findAccounts`, `manager.createAccount`: the wire reads or sends a currency code and no amount, and `cap` is always null. The brief says "accounts" are refused, and also that discovery must not lose an account; only the builder's reading fits both. One correction to its reason: that LinkedIn's accounts *never* hold an amount is not proven (accounts had a `totalBudget`, which LinkedIn announced as deprecated in 2020). What holds is that the wire does not read one.
- The builder's tests used answers without any amount, so they did not show this. A new test does.

**A pause can still be read back with a wrong pair, but not by the core's default.** `setStatus` goes out and its answer is read with any pair. `readState` then reads a group or a LinkedIn campaign, and `getObject` an ad. `getObject` of a group or a LinkedIn campaign is refused. So the line in `docs/DECISIONS.md` is true, and it was incomplete (finding 1).

## Findings

1. **SHOULD, for later steps, repaired by a line in `docs/DECISIONS.md`.** The builder's line names only `set_status` to `paused` in S11 and S13. Not named:
   - `pause-job.ts` of `TADL2S08` reads a refused pause back; with `getObject` a wrong pair ends that read in a `TypeError`.
   - `set_status` to `removed` has the same need.
   - `readState` does not take an ad.
   - `readState` gives LinkedIn's word and no `status`, so the step needs its own `expect` and `keep`.

   The briefs of S08 and S11 do not say any of this; a reviewer may not edit them.
2. **SHOULD, tests added** in `W/test/currencies.test.ts`:
   - `a pause is answered and read back with any pair, by the state or as an ad`: the builder's test over the wrong pairs looked at the requests only;
   - `an amount LinkedIn adds to an ad or an account is not read, nor a value without a currency sent`.
3. **Ordered with this review, tests added; no existing line and no code of the door changed:**
   - a. `TT/accounts.test.ts`, `cannot read an upload address that names no picture, and neither can the other doors`: `www.linkedin.com/dms-uploads/x` is `unreadable` at the doors of discovery, the tenant and the manager.
   - b. `TT/reach.test.ts`, `an upload carries our credential only beside headers the wires have`: four other headers are refused, each after the two looks before let the request pass.

## What was checked

- Every way from `currencyDigits` to a number: `money()`, `minorOf()`, `readFigure()` and `worthOf()` are the only callers of the amount functions, and each gets its digits from `digitsOf`. No caller passes a fixed number.
- The table against `@erp/money`, by the server's test. SLL is right as the brief is written.
- `figures.test.ts`: the changed rows held a pair no currency has (USD with 0, 3 or 10 digits), as the report says. They still test what they did.
- Twelve faults planted one at a time, each found, the source put back after each:
  - door: the headers rule taken out (found by the new test alone in `reach.test.ts`); an address without a picture read by its first segment;
  - check taken out: `money()`, `worthOf`, the three object readings, `readFigures` in each direction, an unknown currency taken as 2 digits;
  - check where it must not be: `worthOf` before it knows of a value, the reading of an ad, `readState`;
  - the budget of an ad read (found by the new test alone).

## Not settled here

How LinkedIn writes COP, IDR and CLP is not confirmed, as the builder says. The wire takes `150000.00` for IDR; a budget with a real fraction reads as null and a cost is rounded up, so neither is too low.

## Runs

- `pnpm test packages/ads-wire-linkedin`: 32 files, 2135 tests passed.
- `pnpm test packages/server/test/advertising` (holds `platforms/linkedin` and `transport`): 26 files, 2739 tests passed.
- `tadl2-checks.mjs scope`, `free`, `fixtures TADL2S09a`, `report`, `verified`: ok.
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0 each.
- Types of the changed tests, with a config below `.tmp/` (removed again): no error in them; two in `packages/server/test/procedures/support.ts`, which this step does not touch.
- The full `pnpm verify` was not run (contract, section 1).

Changed after the full run: `packages/ads-wire-linkedin/test/currencies.test.ts`, `packages/server/test/advertising/transport/accounts.test.ts`, `packages/server/test/advertising/transport/reach.test.ts`, `docs/DECISIONS.md`.

No protected path and no frozen contract file was changed. No third-party file was copied, so `THIRD_PARTY.md` needs no row.
