No changes needed.

No file of the package was changed. The one line the brief asks for was added to `autobuild/FABLE_OWED.md`.

## What was checked

- **TikTok's pages.** The three pages of the four operations (1739939020318721, 1739939106470913, 1739939095321601) were fetched again and are identical to the builder's copies. The builder's copies of the industry, transaction list, return code and time zone pages were read. Fields, types, limits and enumerations of all 29 fixtures were compared with them. All 147 codes of TikTok's time zone table pass the wire's test.
- **Wrong sign.** `RECHARGE` above zero, `REFUND` below, `cash_amount` always positive; 0 and -0 are refused.
- **An amount rounded up.** An amount goes out exactly or is refused: more decimals than the currency has, more than two decimals, or a number JSON cannot hold.
- **An answer that reads as "not applied" although money may have moved.** Every return code of TikTok's page was read against its class. 20001, 40050, 40202, all codes from 50000, codes that are not on the page and unreadable answers other than 401 leave the outcome `unknown`.
- **Another account credited.** Another account, another Business Center, an empty list, a null entry and a party without an id are `unknown`, also behind good entries. Ids that come as numbers keep all their digits.
- **Balance.** Exact id only; a second page, a second row or another currency is `unknown`; any portfolio is class `billing`; the total is rounded up.
- **Opening and finding.** `createAccount` accepts only names whose marker `findAccounts` finds again: both use the same `holds`. The stricter filter in `bc-accounts.ts` has no other caller that passes a keyword.
- **Honest tests.** 16 faults were put into `src/manager.ts` one at a time (sign, each comparison of the answer, conflict outcome, rounding, portfolio party, second page or row, currency, request id, old `industry` field, marker). The manager and conformance tests caught all 16. The file was restored each time.
- **Scope and rules.** No new dependency, nothing copied, `wire.ts` and the frozen tests unchanged, no new screen.

## Seen and left as it is

- The direction in a transfer's answer is not compared with the one asked (minor). The plan's own check needs TikTok's example, which follows a `REFUND` request, to be a success for a positive amount. The direction sent is right and tested; the note, the decision line and `docs/HUMAN_TODO.md` (TADT-5) say that the answer is not compared.
- 40202 (write conflict) leaves a transfer `unknown`, but `createAccount` reports it as not applied, like the package's shared error table (minor). TikTok's page advises to try again. A caller that looks with `findAccounts` before every new attempt is safe either way.

## Commands

All exit 0, run on the final code: `pnpm test packages/ads-wire-tiktok` (44 files, 2,028 tests), `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`, `node tools/checks/no-crm-code.mjs`, and from the plan the `wire.ts` checksum, the fixture check and the behaviour script. The full `pnpm verify` was not run, as the brief says.

Frozen contract files changed by the step: none.
