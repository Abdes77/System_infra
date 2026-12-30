# Review of TADSS25a

Four holes in the forms were closed, each with a test that a planted fault turns red. No frozen contract file changed, and `packages/server` is untouched.

Review model: Opus, as planned.
Fable owed: none

Changed after the full run: packages/api-contract/src/schemas/advertising.ts, packages/api-contract/test/advertising-schemas.test.ts

## Found and changed

1. **Serious (money shown to a customer): a fee nobody knows read as 0 in `results`.** The builder reported it first; the chain session ruled on it during this review.
   - `rows[].feeMinor` is nullable. Null: a managed account spent and nobody can say the fee. 0 stays the known answer where only connected accounts spent.
   - `total.feeMinor` is nullable, and must be null when the fee of any row is. `total.spendMinor` stays known then.
   - Null was chosen over a `feeKnown` beside it: `budget.get` and `budget.quote` already say it so, and a number that may not be shown cannot be shown by mistake.
   - Staff answers do not show this figure. The fee in `tenant.get` is `platformFeeMinor`, our cost, and was nullable already.
   - `advertisingResultsOutputSchema`, the older form that `adsReport` is tested against, keeps its plain number so that the server's test stays green until TADSS07d. Its comment now says that a fee nobody knows is 0 there and that no procedure answers it.
2. **Medium: a total of 0 from figures nobody read.** When no row has a figure (`known: false` in all), `total` must be null. With some rows read, the total is what was read; its comment says so, and `figuresThrough` says up to which day.
3. **Medium: `budget.set` could be silent about money.** `chargeMinor` null, nothing held back and no payment address passed without a line for `payment_page`: the screen would have looked settled. That line is now required.
4. **Medium: `budget.quote` could contradict itself.** `kind: 'none'` passed with an amount in `now`, with an unknown tax, or with a `chargedBy`. It now needs four zeros and `chargedBy` null, as contract section 14 and the member's comment say.

## Commands

- Seven faults planted one at a time (row fee never null; total fee never null; a sum over an unknown fee; a sum of unread rows; `none` with an amount; `none` with a caller; unknown amount without a page): each made the test file exit 1. The file was put back each time, same checksum.
- `node autobuild/steps/tads-checks.mjs tests` with the two test files: 246 tests passed, exit 0.
- `node autobuild/steps/phases.mjs`: typecheck, lint and check exit 0. `tads-checks.mjs scope`: exit 0. `only TADSS25a`: `2 files, all its own`, exit 0. `pnpm check:contract`: exit 0, 1010 procedures compared.
- `packages/server/test/advertising/report/report.test.ts`: 23 tests passed.
- The full `pnpm verify` was not run (contract section 1).

Landing alone: proven again with these changes on `origin/main` 9d38f8b31 in a worktree, now removed. The ten files of the builder's report were copied whole, and only the line `export * from './advertising.ts';` was added to `packages/api-contract/src/schemas/index.ts`. `pnpm install --prefer-offline --frozen-lockfile` finished; `--only typecheck`, `--only check`, biome over both packages, and `pnpm test packages/api-contract packages/api-contract-admin` (11 files, 387 tests): exit 0.

Decision line, to add to the builder's: `- TADSS25a (review): in results a fee nobody knows is null, in a row and in the total, and a total with one such part is null too; a total of rows that were all unread is null.`

## Plan changes needed

- **TADSS07d:** `ReportRow` becomes `schemas.AdvertisingResultsRow`. `feeBpOf` answers null, not 0, when a managed account is there and the port or its `summary` is not. A row's `feeMinor` is then null where a managed account spent, and 0 where only connected ones did. `ReportTotal.feeMinor` is `number | null`; `convertedTotal` answers null for the fee as soon as one row's is null, keeps `spendMinor`, and answers null as a whole when no row has a figure. Cases: no port with managed spending, with connected alone, with both; one unknown among known rows. `report.test.ts` checks against `advertisingResultsAnswerSchema`. This replaces "no port: 0" of TADSS25b.
- **TADSS25c:** `results` answers `advertisingResultsAnswerSchema` and passes the null on, never `?? 0`. When `total` is worked out from the rows by day for another view, the rule holds over both. A case without the money port belongs to its five states.
- **TADV (Q41.2010):** its public report writes `feeMinor: number`. It must be `number | null`, described in `docs/API.md`, and its row should also carry `known`, else a caller reads unread spending as 0.
- **TADU1:** a null fee is shown as not known, in the row and in the total.
- **TADSS12b:** `kind` `none` goes with four zeros and `chargedBy` null. `chargeMinor` null without `heldBy` needs a line for `payment_page` or an address. With connected accounts alone and no port, `feePercent` is null and so `now` is named although nothing is charged: the screen goes by `kind`.
- The builder's other plan changes stand.

## Checked and left

- **The five screens on paper**, in the states loading, nothing yet, stopped, not paid and unknown: beside the points above, no member is missing.
- **Builder's deviations 1 to 8** stand. 1 is tightened by point 3. On 6, `stopping` is a fair code for a start during a stop. On 8, `minimum` null has no word in the closed list and says why in its comment.
- **Rights and staff data:** `openCharge` needs `mayOrder`; the hosts of a need's link are a closed list without a payment page; no `platformFee…`, staff text or platform message has a place in a tenant's answer; each staff id has its name, by the same rule as `staffDisplayName`.
- **Against the code:** the kinds of `basis` and the guard's sums match `ChangeBasis` and `WorstCase` of `@erp/ads`; features, `lockExempt` and permissions match Q41.1185, Q41.1187 and contract section 8; neither root contract mounts anything.
- **Copied files:** none. `tads-checks.mjs` differs in this range by two document paths in its list for `scope`; it makes no check of this step weaker, and I did not change it.
