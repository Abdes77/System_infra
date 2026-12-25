# TADF2S04e · [free] The wire's currencies: an unknown one is never an amount

## Outcome

The Meta wire refuses a wrong pair of currency and digits **and** a currency we do not know, before anything is sent, and never reads such an amount. Its table of digits
holds exactly the currencies and digits of `@erp/money`; a test on the server proves it both ways. Links with a scheme in capitals pass, as the plan's check lets them.

**The fault today, shown by a run:** for a currency the table lacks, `setBudget` and `setAccountCap` throw, but `readFigures` builds, and reads by the caller's digits: `"12.34"` becomes 1234 with 2 digits and 13 with 0: spending 100 times
too low. Cause: `checkDigits` in `src/money.ts` lets an unknown currency pass. 88 of the 176 codes of `@erp/money` are unknown to the wire; 7 the wire knows are not in it (BGN, HRK, LTL, LVL, SKK, VEF, SLL). Where both know a code, the digits agree.

## Read

- `autobuild/steps/TADF2-common.md`
- `packages/ads-wire-meta/src/`: `money.ts`, `tables.ts`, `vendor/currencies.json`, `figures.ts`; in `accounts.ts` `readCap`, in `objects.ts` `budget`, in `results.ts` lines 55 to 110, in `manager.ts` `knownCurrency`, in `media.ts` `webLink`, in `leads.ts` `safeAddress`; `notes.ts`: `grep -n -i currenc`
- `packages/money/src/currencies.ts`
- the tests named under "Existing tests" below

## Owns

- `packages/ads-wire-meta/src/{money,tables,accounts,objects,figures,results,manager,notes,media,leads}.ts`, `packages/ads-wire-meta/src/vendor/currencies.json`
- `packages/ads-wire-meta/test/{money,tables,harden,accounts,objects,figures,results,manager,media,ad,ad-group,bid,campaign,leads,change}.test.ts`
- `packages/ads-wire-meta/test/fixtures/listConversions/answer-next.json`
- `PT/currencies.test.ts`
- `docs/HUMAN_TODO.md`

## Do not change

- `packages/ads-wire-meta/package.json`: the wire gets no dependency on `@erp/money`. Its tests may read `packages/money/src`, as `tables.test.ts` does.
- Any existing fixture, and `whole` and `hundredths` in `currencies.json`: Meta's own units are a separate table and stay as Meta's page has them, withdrawn codes included.

## Settled

- **Red test first:** `figures.test.ts` gets the case of the fault above (an unknown currency, 2 and 0 digits, `build` and `parse`); the report shows that it failed before the change.
- **`digits` in `currencies.json`** lists all 176 codes of `CURRENCY_CODES` with `currencyDigits(code)`, not only those that are not 2; its note says so. SLL, which has been withdrawn, goes. `digitsOf(code)` answers from this list alone, else null; it never looks at `currencyUnit`.
- **`checkDigits`** throws for an unknown currency and for a wrong pair. Its comment says so.
- **`fromMeta`** gives null when `digits` is not `digitsOf(currency)`; `inMetaUnit` keeps both its errors. `fromDecimalText` and `toPlainDecimal` know no currency: whoever calls them has checked it.
- **`readCap`** gives null when Meta does not list the currency **or** we do not know it, without an error: **one such account must not make a whole list unreadable**. The `?? 2` goes, here and in `results.ts` `moneyOf`. The rest of the account is read as before, so the core sees the currency and can refuse the account.
- `createAccount` throws for a currency that Meta lists and we do not know (BGN): a currency cannot be corrected later.
- `results.ts`: `bad_currency` for what `digitsOf` does not know. The note of `sendResults` that names GEL, KZT and MAD is wrong from now on: we know them, and the value goes out. Meta's page of server events takes any ISO 4217 code; look it up, and say it in the note as confirmed or not.
- **TADK-F4:** `webLink` takes the scheme in any case (`HTTPS://EXAMPLE.com`), `safeAddress` asks for `https` in any case; the link leaves as it was written. `HTTP://` stays refused in a lead form, and what is refused today for another reason stays refused.
- **`answer-next.json`** for `listConversions`: as `answer.json`, with `paging.next` and `nextCursor` `"Qg"`, in the form of `packages/ads-wire-meta/test/fixtures/listLeadForms/answer.json`. Without it no fixture shows a dropped page of this list (review of TADF2S04a). `confirmed` true only when a page of Meta shows `paging.next`; when it is false, `confirmed` of the note of `listConversions` changes with it (`entry.test.ts` compares them).
- **TADF2-9** goes into `docs/HUMAN_TODO.md` directly after TADF2-8, word for word:

  > - **TADF2-9** **Read one bill of Meta that has a location fee.** Meta adds a location fee to ads shown in Austria (5 %), France, Italy and Spain (3 %), Türkiye (5 %, from 1 January 2027 2.5 %) and the United Kingdom (2 %), after the ads were shown and outside the budget and the spending limit (https://www.facebook.com/business/help/1238737454289085, read on 24 December 2026). When: as soon as any account we can see has such a bill, at the latest before ads we pay for may be shown outside the United States. Compare that month's bill with the spending our screens show and answer two questions: (1) does what Meta reports as spent (`amount_spent` and the daily figures) hold the fee or not; (2) is VAT on the bill reckoned on the ads alone or on the ads and the fee. Nothing needs to be bought for it. Usual time: 30 min.

## Existing tests that hold the old rule

They change because the rule changes (board orders 477, 502 and 508), and only these; the report names each.

- `tables.test.ts`, `digitsOf`: "the table equals the one of packages/money" compared the codes that are not 2, SLL included; now all codes, both ways. "a listed currency outside the table has 2, an unknown code gives null": a listed currency we do not know gives null.
- `harden.test.ts`: `ownDigits[code] ?? 2` and the two tests over `LISTED`. The six withdrawn codes leave these loops and get a test of their own: every amount throws or is an error, a cap reads null.
- `money.test.ts`: the seeded run takes `digitsOf(code) as number` over `LISTED`: only codes with digits.
- `accounts.test.ts`, "a currency Meta does not list spoils no list": stays; beside KWD come BGN and a code nobody knows.
- `results.test.ts`, `manager.test.ts`, `change.test.ts`, `objects.test.ts`: only a case that the new rule turns.

## Done when

- `readFigures`, `listObjects`, `setBudget`, `setBid`, `createCampaign`, `createAdGroup`, `setAccountCap`: with an unknown currency, with BGN and with a wrong pair `build` throws where it holds or asks for an amount, and `parse` gives an `invalid` error, never an amount
- `PT/currencies.test.ts`: over `CURRENCY_CODES` of `@erp/money` and over the wire's list, both ways: same codes, same digits; each code through `readFigures` with its own digits and with one digit more
- `grep -rn "?? 2" packages/ads-wire-meta/src` finds nothing; both lines of KAD14 stay (31 of 31, 5 of 5)
- the addresses in capitals: an ad, a video, both addresses of a lead form
- `W`, `T` and `node autobuild/steps/tadf2-checks.mjs tests packages/server/test/advertising/platforms/meta/currencies.test.ts` pass
- `node autobuild/steps/tadf2-checks.mjs free`, `untouched`, `types`, `scope TADF2S04e` pass
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` exit 0; the full `pnpm verify` ended with exit 0
- the report has `Verify: exit 0`, `Rule 14:`, `Red before:`, `Tests changed:`, `Not confirmed:`, `Provides:`

## Out of scope

- TADK-F5 (half a character in an address): `@erp/ads`. A currency's conversion. Other wires.

## Review

By an agent that did not see the work: find an amount that is sent or read with a currency or digits that are not in the table; look at every caller of `fromDecimalText` and `toPlainDecimal`.
