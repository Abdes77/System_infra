STATUS: DONE

Verify: exit 0 in 1185 s

Built `createAccount`, `findAccounts`, `readBalance` and `moveBalance` in `packages/ads-wire-tiktok/src/manager.ts`, wired them into `src/index.ts`, and wrote their four `WIRE_NOTES` entries.

## Done when

1. Fixture check: 29 new fixtures in `test/fixtures/manager.<name>/`, each operation with build, answer and error, each file with page and day; four complete notes; the names are out of `test/open.ts` (now an empty list). The plan's fixture check and its behaviour script, both run by hand: exit 0. `wire.ts` checksum and comparison: exit 0.
2. The conformance test passes for the four operations, with 2,000 damaged answers each.
3. Doubtful transfers: another account, another Business Center or no transaction are `unknown`, in fixtures and in 18 cases of "the answer to a transfer" in `test/manager.test.ts`. 40050 is class `conflict` with outcome `unknown`.
4. `money moves once and the right way`: both signs, 0 and -0, amounts that are no whole safe number, the largest safe amount (`amount_precision`), JPY, KRW and HUF, the same `requestId` twice gives the same body, `accountOf` is the Business Center.
5. `company` stands in no code file: `node tools/checks/no-crm-code.mjs` printed `no-crm-code ok: 1432 files`, exit 0. The key comes from `src/vendor/words.json`, where it already stood.
6. "has every field of the input that is not sent named in the note" builds a request, finds which fields of the input are missing in it (`street`, `city`, `region`, `postalCode`, `identityId`) and looks for each in the note.
7. Commands, all exit 0: `pnpm --filter @erp/ads-wire-tiktok typecheck`, `pnpm exec biome check packages/ads-wire-tiktok`, `pnpm test packages/ads-wire-tiktok` (`Test Files 44 passed (44)`, `Tests 2028 passed (2028)`), `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`. After `--only check` two lines of text in `src/notes.ts` changed; typecheck and lint ran again after that. Full verify, first run: `Test Files 1512 passed | 26 skipped`, `Tests 57612 passed | 48 skipped`, `VERIFY-END exit 0 in 1185 s`. Nothing in the package changed after it started.

Not confirmed:
- `manager.createAccount`: the spending limit of a new account (TikTok's pages say monthly and none), what Business Centers of type `NORMAL` and `SELF_SERVICE` do with `qualification_info`, the code of an exhausted quota.
- `manager.findAccounts`: how the keyword matches, and how soon a new account shows.
- `manager.readBalance`: how the keyword finds an id, how soon a transfer shows, whether a `NON_SHARED` portfolio states the account's own balance (refused here), `total_page` of an empty list.
- `manager.moveBalance`: what "32-bit string" means for `request_id` (sent: a decimal number of 31 bits), what TikTok does with it without approval, whether a repeat answers 40050, the codes for too little money and for less than the minimum, how a `RECHARGE` names its two sides.
- All stand in `docs/HUMAN_TODO.md` as TADT-5 lines, in `WIRE_NOTES` and, where a fixture depends on them, in the fixture.

For the chain session:
- `accountOf` of a transfer is the Business Center, though the body names the customer's account too. So nothing in the design's transport compares the **credited** account with the tenant; whoever calls `moveBalance` must do it (TADM).
- A lost transfer is never sent again before the balance and the transaction list were read. TikTok's list does not carry our `request_id`: match by account, amount and time.
- For manager operations `ctx.currency` and `ctx.currencyDigits` must be those of the Business Center. `readBalance` is `unknown` when the account has another currency; `moveBalance` cannot see it.
- `balanceMinor` can be below zero: count it as 0 in a ceiling. Less can be taken back than it says.
- An account opened with a `billingId` whose link worked can never be read by `readBalance` (class `billing`), so pass `billingId: null` as long as the balance is the hard limit.

Rule 14: no search was made and nothing was copied: all of it is specific to TikTok's API. SHA-256 for `request_id` is the package's own `requestId32` over the installed `@noble/hashes`. `THIRD_PARTY.md` is unchanged.

Deviations:
- Stricter than the brief in what counts as a successful transfer: a transaction without `transaction_id`, or a party of a type other than `ADVERTISER`, `BC` and `PORTFOLIO`, is `unknown`; every code of class `conflict` (40202 too) leaves the outcome `unknown`.
- `moveBalance` refuses amounts that need three decimals (KWD, JOD, TND, LYD, IQD), because TikTok's page rounds `cash_amount` to two.
- The direction in the answer is not compared with the one asked: the page's only example does not say which direction it is, and the plan's own check wants that example accepted for a positive amount.
- `parseBcAccounts` now keeps a name only when the marker is not part of a longer word (`holds` of `src/find.ts`, as `findByMarker`); before, `mk1` also matched `mk12`. `checkMarker` in `src/find.ts` is exported for this step.
- `src/not-built.ts` is unused by the wire now and still there, because the brief of TADTS14 deletes it together with its tests.
- `src/vendor/words.json` needed no new line. The choices are in `docs/DECISIONS.md` (eight lines `TADTS13`).

Skipped: the live check (no TikTok account): `docs/HUMAN_TODO.md`, the four lines `TADT-5, manager.…`; command `node tools/ads/live-tiktok.mjs` (built by track TADT2).

UI: nothing deferred by this step.
