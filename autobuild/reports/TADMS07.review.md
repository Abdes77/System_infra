# Review of TADMS07 · What TikTok's wire lacks

Changes were needed. All are in the lane, with tests. The red `frozen` check of the builder's report is gone: `check` is green in this lane, `frozen` included. No migration, no frozen contract file changed.

Changed in the lane before the full run: `packages/ads-wire-tiktok/src/transactions.ts`, `packages/ads-wire-tiktok/src/notes.ts`, `packages/ads-wire-tiktok/test/transactions.test.ts`

## Found and mended

23 of the 125 tests in `transactions.test.ts` as it now stands fail on the builder's `transactions.ts`; each point below is among them unless it says otherwise.

1. **High: the list of transfers could lose entries without an error.** Only the last page was held against TikTok's count. Page 1 of 2 with 1 row instead of 50 was a success, and a test of the builder said so. A missing `total_number` counted as 0, so any short list was "whole". What the list lacks is later taken for money not moved. Now every page before the last must be full (by the page size TikTok states), the last must hold exactly the rest, and `page` and `total_number` must be there; else `answer_incomplete`. The builder's test was wrong and is replaced by one with 50 + 1 entries.
2. **High: a list that changed between two pages was read as one.** An entry that went away after page 1 moves another over the edge, unseen. The cursor now holds the count of page 1 (`transfers:<page>:<count>`); another count on a later page is `answer_incomplete`. An entry added meanwhile also gives this error: the list is then read again from the start.
3. **High: `targetOf` took our Business Center for an advertiser.** With `advertiser_id`, or `filtering.account_ids`, equal to the `bc_id` or `identity_authorized_bc_id` beside it, it answered our own Business Center. Now null.
4. **High: `targetOf` overlooked a second account.** `filtering: {account_ids: [A], advertiser_ids: [B]}`, `account_ids: [A, B]` beside `advertiser_ids: [A]`, and an `account_id` B deeper in the body all gave A. Now every id under a name for an account is read at any depth, and one that differs gives null.
5. **Medium: one transaction twice on a page was passed on twice.** `matchTransfers` takes an id once, so the amount of the second row would vanish. TikTok calls the id unique. Now `answer_ambiguous`.
6. **Medium: a long range could be refused by TikTok.** The days were widened to midnight, so an allowed range of 363 days asked for 365 days, 23:59:59, or more. TikTok takes 365 days (its example is exactly 365). Now exactly one day is added at each end; the request the research document gives stays the same.
7. **Low: an entry in the second where the range begins was dropped** when `from` had milliseconds, since TikTok cuts an entry to the second. Now kept.
8. **Medium: `closeAccount` took `disabled_advertiser_ids: [["<id>"]]` for success** (`String` of a list in the list). Now `answer_differs`, outcome unknown.
9. **Low: the list of linked accounts was "whole" without `total_number`.** Now `answer_incomplete`.
10. **Medium: tests that proved too little.** The run over damaged answers never held a good row, so for the list nothing in it could be a success. Added for all five operations, as the package does for the wire's members: a good answer first; then other codes, code 0 alone, every cut, `__proto__`, HTML, and a wrong type in every place (`valueFault` and `errorFault` of `harden/`); the same request twice, the credential only in its header, hostile inputs refused. No fault of the code came out of these.

## The deviations

- **Examples in the test, not in `test/fixtures/`: sound.** Every folder there is read as a member of the wire. What the extras missed by it is point 10.
- **`EXTRA_NOTES` beside `WIRE_NOTES`: sound.** One promise is missing: `harden/notes.test.ts` asks for a line `TADT-5` in `docs/HUMAN_TODO.md` for each note that is not confirmed, and nothing asks it for the extras. The brief names no such line, so none was added (see "For later steps").
- **`accountOf` refuses the list of trades: right for this step**, since `account-of.ts` is not its file. What has to change stands below.
- **Rounding up on the number line: sound.** It counts too much as put in and too little as come back. Read for 0, 2 and 3 decimals.
- **The limit back is `transferable_amount`, not the lower `max_transferable_amount.cash_amount`:** as Q41.1212 settles it.

## Left as it is

- `listLinkedIdentities` does not ask that a page before the last is full: whether TikTok's count is of this kind only is not confirmed, and TADT's own fixture has such a page. A lost row says "not linked" to a customer and moves no money.
- `failed_infos: []` beside a closed account is `answer_incomplete`: the form is not confirmed, and unknown is the safe side.
- A doubled entry on two different pages is not seen by the wire (it keeps nothing between calls); the count of point 2 and `matchTransfers` cover it.

## What was checked

- `targetOf` over every `build` fixture of the package and every request of the extras, and 20 requests that must give null.
- Signs, tax, contradictions of type and sign, zones from -05:00 to +12:00 with +05:45, both ends of the range, unknown types, another account, center and currency.
- `identities.ts`: the reader was moved out unchanged; `listIdentities` answers as before by its own tests, untouched.
- Callers: `managedExtras`, `TransferEntry` and `EXTRA_NOTES` have none outside the package; `readIdentityRow` has two, both read. The server's `TransferEntry` (`managed/deposit-match.ts`) has the same six members, and its `millis` takes the form of `at`.
- TikTok's pages for the list and for closing, read again on 24 December 2026: 365 days, page size 1 to 50, `transaction_id` unique, `failed_infos` a map.

Not checked: anything against TikTok; a full `pnpm verify` (the orchestrator's); the pages for the balance, the trades and the identities, which were taken from the research document.

## For later steps:

- TADMS07b: `packages/ads-wire-tiktok/src/account-of.ts`: add `/bc/industry/get/` to `NO_ACCOUNT` and correct the two comments that say "two paths"; `accountOf` then answers null for the list of trades and still throws when an account or a Business Center stands in it. Own by name `test/account-of.test.ts` (one case each way) and `test/transactions.test.ts`, where the test `the requests` expects `no account` for `listTrades` and must expect null.
- TADMS07b: at the door (read at `origin/claude/final-build-tadh-c`, 05f0172f7) `checkManager` already lets `accountOf` null pass, but `isManagerCall` in `transport/managed.ts` refuses it twice: `accountOf` must equal our manager, and the request must name our manager unless `mayNameNobody` says otherwise. Both need the exception for `GET /open_api/v1.3/bc/industry/get/` alone.
- TADMS07b: at the same commit `MEMBERS.tiktok` of `transport/accounts.ts` does not know `account_ids`; it has to count as an account, else the list of transfers names no target.
- TADMS07b: compare `targetOf` with the target too: it is null for our Business Center in an advertiser's place, while `checkManager` drops every id equal to our manager before it looks for the target.
- TADT2 (its live check, TADT-5): look at what `EXTRA_NOTES` calls not confirmed as well, and whether TikTok's pages before the last are always full; if not, the list of transfers ends in `answer_incomplete`, the safe side.
- The step that reads the list (deposits): `answer_incomplete` or `answer_ambiguous` on any page makes the whole reading incomplete; throw away the pages before it and begin at `cursor: null`. Never count such a reading as complete.

## Lines for docs/DECISIONS.md:

- TADMS07 (review): a page of TikTok's list of transactions is taken only when it is as full as TikTok's count says and the count is still that of page 1 (it stands in the cursor); one id twice on a page is an error. A list that lacks an entry would free money to be sent again.
- TADMS07 (review): `targetOf` is null when the account it finds is a Business Center named in the same request, and when another account stands anywhere in it.

## Lines for autobuild/FINDINGS.md:

- none

## Ran:

All through `lane.sh run 6`.

- 45 planted faults, one at a time, each against `transactions.test.ts` (44 in `transactions.ts`, 1 in `identities.ts`): target 6, list 24, room 5, closing 5, trades 1, linked accounts 3, row reader 1. 44 caught. The missed one (no count on a full page before the last; the answer was still an error, by a throw) got a test and is now caught. Both files compared with their copies afterwards: restored.
- `transactions.test.ts` on the builder's `transactions.ts`: 23 failed, 102 passed, as meant; then restored.
- `node autobuild/steps/tadm-checks.mjs tests packages/ads-wire-tiktok`: exit 0, 52 files, 3286 tests.
- `bash autobuild/steps/phases.sh`: typecheck, lint and check exit 0; `check ok` names `frozen`.
- `node autobuild/steps/tadm-checks.mjs needs tadt`, `contract`, `scope TADMS07`: exit 0 each.
- `pnpm exec biome check --write packages/ads-wire-tiktok`: exit 0.
- Not counted: one early lint run, red because my test file was not formatted yet, and one biome and test run that overlapped with a planted fault. Both were done again, as above.

## Read:

- `autobuild/steps/TADMS07.md`, `TADMS07b.md`, the parts of `TADM-contract.md` the brief names, Q41.1206, Q41.1212, Q41.1233, `autobuild/reports/TADMS07.md`, `docs/research/advertising-managed-tiktok.md`
- `packages/ads-wire-tiktok/src/`: `transactions`, `identities`, `index`, `notes` (the diff), `account-of`, `manager`, `bc-accounts`, `answer`, `request`, `paging`, `cursor`, `amount`, `days`, `ids`, `refuse`, `errors`, `operation`
- `packages/ads-wire-tiktok/test/`: `transactions.test.ts`, `members.test.ts` (the diff), `account-of.test.ts`, `support.ts`, `refusal.ts`, `conformance.test.ts` (in part), `harden/{common,answers.test,purity.test,notes.test}.ts`, `harden/requests.test.ts`, `fixtures/listIdentities/answer-center.json`
- `packages/server/src/advertising/managed/deposit-match.ts`, `look-times.ts` (in part); at `origin/claude/final-build-tadh-c`, in part: `transport/accounts.ts`, `managed.ts`, `reach.ts`
- TikTok's documentation pages 1792849810925569 and 1752349244331009
