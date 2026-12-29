## Independent review of `packages/ads-wire-google` (money): no high-severity defect; 2 medium and 9 low findings

I judged from the code first and read the step reports only afterwards. Nothing in the repository was changed (`git status` is empty, HEAD 70ab700f2). No request went to Google's API; I read only the public v26 discovery document (revision 20261216) and two public Google pages. Scratch scripts are in `/tmp/claude-0/s/192635253462/scratchpad/fable-b/` (`t1.mjs` to `t13.mjs`). I ran four of the package's test files (369 tests pass), not `pnpm verify`.

All paths below are under `/home/user/System_infra/packages/ads-wire-google/src/`.

### Findings, most serious first

**1. Medium. Google bills country surcharges on top of the account cap, and they are not in `cost_micros`.** `figures.ts:105-106`, `cap.ts:84-107`, `notes.ts:193-202` and `317-330`. Read, not run.
- Google Ads Help 9750227 says regulatory costs and DST fees "will also be added on top of your account budget": a budget of 100 EUR with 5 EUR Austrian fees is billed 105 EUR plus VAT. The page lists Austria 5 %, France, Italy and Spain 3 %, Turkey 2.25 %, UK 2 %.
- The v26 `Invoice` resource keeps them apart: `totalAmountMicros` = subtotal + tax + `regulatoryCostsSubtotalAmountMicros` + export charges.
- So `accountCapFor({ moreMinor: 10000 })` lets Google bill up to 10500 in Austria, and `readFigures` reports 10000. Neither `WIRE_NOTES` nor design part 41 mentions this, yet the funds check and "advertising cost exactly as the platform charged it" (design 4.11) rest on the figures.
- Repair: one line each in the notes of `readFigures`, `googleAds.accountCapFor` and `googleAds.readAccountBudget`. Outside the package, the funds check or the cap must hold back the highest rate, or a side operation reads `invoice`.
- Test: a notes test for the three lines; a kernel test where 100 received and Austrian serving does not allow a cap of 100.

**2. Medium. The wire never checks `ctx.currencyDigits` against `ctx.currency`.** `create/campaign.ts:31`, `create/bid.ts:43`, `cap.ts:85` and `142`, `figures.ts:99`, `objects/rows.ts:84`. Ran (`t11.mjs`).
- With `{ currency: 'USD', currencyDigits: 0 }` and `dailyMinor: 1234`, `createCampaign` and `setBudget` send `amountMicros: "1234000000"` (1,234 dollars a day instead of 12.34). The click ceiling of 150 becomes 150 dollars, and `accountCapFor` proposes 1,234 dollars.
- With `{ JPY, 2 }` everything is 100 times too small, and a cost of 12.34 units reads as 1234.
- No `TypeError` in any case. The Meta wire throws here (`packages/ads-wire-meta/src/money.ts:25-31`, `checkDigits`). The Google wire already holds the table (`vendor/currency-digits.json`, which I checked equals `packages/money` for all 176 codes).
- Repair: one helper that throws `TypeError` when `(table[ctx.currency] ?? 2) !== ctx.currencyDigits`, called wherever `ctx.currencyDigits` is read.
- Test: for `{USD,0}`, `{JPY,2}` and `{KWD,2}`, `build` of `createCampaign`, `setBudget`, `setBid` and `accountCapFor` throws, and `parse` of `readFigures` gives class `unknown`.

**3. Low. An empty 200 answer `{}` reads as "no campaigns", "nothing spent" and "no account budget".** `read.ts:52` (`listAt`), used at `objects.ts:126`, `182`, `229`, `figures.ts:240`, `cap.ts:235`. Ran (`t13.mjs`).
- `listObjects`, `readFigures` and `readAccountBudget` parse `{}` as `items: []`, `items: []` and `null`. A `fieldMask` of another query is accepted too.
- A stub or proxy answer of `{}` would hide every campaign from the guard, and make the caller send a `CREATE` cap.
- Google's search answer carries `fieldMask` even without rows; the package's own fixture `readFigures/answer-none.json` shows it.
- Repair: one `rowsOf(json)` that throws `Unreadable` when `fieldMask` is not a text, or does not name the cost field for figures. Confirm the shape in TADG-1.
- Test: `{}` gives class `unknown` for the three operations and for `getObject`; `{ fieldMask: … }` gives the empty answer.

**4. Low. In JOD, TND and RSD most amounts are not on Google's minimum unit, so every budget, bid and cap change is refused, including a lowering one.** `money.ts:36-38`. Build ran (`t11.mjs`); the refusal is read from Google's table, not run.
- Google's currency table (`currency_constant.billable_unit_micros`) gives 10,000 micros for JOD and TND and 1,000,000 for RSD. Our minor units are 1,000 micros for the dinars and 10,000 for RSD.
- `setBudget` with JOD `dailyMinor: 12345` sends `"12345000"`; RSD 1234 sends `"12340000"`. Google has `NON_MULTIPLE_OF_MINIMUM_CURRENCY_UNIT` and `VALUE_NOT_MULTIPLE_OF_BILLABLE_UNIT` for these.
- The answer is honest (`invalid`, `not_applied`), but the budget brake does not work in these currencies unless the amount happens to fit. Pausing still works.
- Repair: a three-entry table; round budgets, ceilings and caps down to the unit (lower is safe), or refuse with its own code before sending.
- Test: JOD 12345 gives `"12340000"` or the refusal; 12340 is unchanged; USD, JPY and KWD are unchanged.

**5. Low. "Done" is judged from resource names only, so a setting Google ignored or changed passes.** `change.ts:83-94`, `create/campaign.ts:121-135`, `create/ad-group.ts:116-124`, `request.ts:103`. Ran for the acceptance; Google's behaviour is not run.
- An answer that only names the campaign counts as success for `setBid` without an amount (mask only, no value), and for creates whose reach settings are unconfirmed in the research document: `PRESENCE` on Performance Max and Demand Gen (OP5), `optimizedTargetingEnabled: false` (OP18).
- `WireObject` carries none of these fields, so the read-back the notes ask for cannot see them either.
- v26 offers `responseContentType: 'MUTABLE_RESOURCE'`, which returns the changed campaign, budget, ad group and criterion.
- Repair: send it on `createCampaign`, `createAdGroup`, `setBudget`, `setEndDay`, `setStatus` and `setBid`, and compare status, `endDateTime`, `campaignBudget`, `amountMicros`, `explicitlyShared`, `geoTargetTypeSetting`, `optimizedTargetingEnabled` and the strategy field. A difference is `Unreadable`, outcome `unknown`.
- Test: the right resource name with `status: 'ENABLED'`, another `amountMicros`, or `optimizedTargetingEnabled: true` gives class `unknown`.

**6. Low. Limits on a search ad group, and on an asset group, are dropped without a refusal.** `create/ad-group.ts:75-81` and `100-101`, `create/asset-group.ts:100-112`. Ran (`t9.mjs`).
- `createAdGroup` with `campaignKind: 'search'`, `ageMin: 25`, `ageMax: 44`, `gender: 'female'` builds one `adGroupOperation` and no exclusion. `ageMin: 21` is not refused there, though it is on Demand Gen.
- Places, languages, `bid` and `endDay` of the group are not read either.
- If a plan gives two ad groups of one campaign different ages, both run with the campaign's. This goes against the wire's own rule "refused and never dropped".
- Repair: send `exclusions(targeting)` on a search ad group too (Google takes age and gender exclusions there; narrowing twice is harmless) and apply the age refusal. Add a notes line that places, languages, bid and end are the campaign's.
- Test: the search input above builds seven `adGroupCriterionOperation` exclusions; `ageMin: 21` gives `age_not_supported`.

**7. Low. Cost and budgets are read half up; design 4.2 says rounded up, and the Meta, LinkedIn and TikTok wires round spend up.** `money.ts:26-29` and `40-48`, `figures.ts:105-106`, `objects/rows.ts:84`. Ran (`t11.mjs`).
- It only bites where Google's unit is finer than our minor unit: HUF, AFN, ALL, IQD, LAK, LBP, MGA, MMK, YER.
- HUF with `currencyDigits: 0`: `costMicros` `"490000"` reads as `spendMinor: 0`, `"1490000"` as 1; a daily budget of 100.49 reads as 100.
- At most half a minor unit per row, so tiny, but it is the wrong direction for a limit.
- Repair: a `toMinorUp` for cost and for budgets read. Q41.609 says half up, so this needs a line in `docs/DECISIONS.md`.
- Test: HUF `"490000"` gives 1; USD `"12340000"` stays 1234.

**8. Low. An upper age limit alone keeps people of unknown age in, and a search campaign gets no language.** `create/criteria.ts:50` and `222`. Ran (`t2.mjs`).
- `ageMin: null` or 18 with `ageMax: 34` excludes the older groups but not `AGE_RANGE_UNDETERMINED`. For gender, correction C7 does exclude the unknown.
- `languages: ['de']` on search sends no language criterion, and an unknown tag is not refused there.
- Both follow Q41.613 as written, so this is a decision, not a slip: the audience is wider than the input says.
- Repair if wanted: exclude `AGE_RANGE_UNDETERMINED` whenever any age limit is set; test `ageMax: 34` alone expects it.

**9. Low. `readAccountBudget` trusts the query's `WHERE` and never reads the row's status.** `cap.ts:176-186` and `235-237`. Ran (`t7.mjs`).
- A row with `status: 'CANCELLED'` or `'PENDING'` is returned as the running budget, with its limit.
- Repair: skip rows whose `status` is not `APPROVED`, or make them `Unreadable`.
- Test: a `CANCELLED` row gives `null` (or class `unknown`).

**10. Low, and known to the builders (research section 8). A negative conversion value makes the whole page of spending unreadable.** `figures.ts:242-251`. Ran (`t5.mjs`).
- `conversionsValue: -5` beside `costMicros: "10000"` gives class `unknown` for every row of the page, so the guard loses the cost over a field it does not use.
- It fails closed. The live check TADG-1 already asks whether Google ever sends one. If it does, the cost must still come through.

**11. Low. `createCampaign` accepts criterion results that belong to another campaign or collection.** `create/campaign.ts:121-135`, `create/links.ts:164-181`. Ran (`t3.mjs`).
- An answer whose third entry is `campaignCriteria/999~2840`, or `campaigns/5` under `campaignCriterionResult`, still gives `{ id: '222~111~S' }`. Only the account prefix is checked.
- With Google's all-or-nothing this cannot happen today. A check that each criterion result is `campaignCriteria/<new campaign>~…` costs one line.
- Test: those two answers give class `unknown`.

### What I tried that held

- **Amounts:** 0, 2 and 3 digits through `BigInt`; edges, fractions, text, negatives and 2^53 all throw or are exact.
- **New campaign:** always `PAUSED`, own unshared daily budget, both dates, `PRESENCE`, at least one place; a missing end, zero budget, zero bid, stray bid amount, bad age, radius off search and Local Services are all thrown or refused.
- **Changes:** each names only its fields; `setBudget` re-ties the campaign in the same all-or-nothing request; a wrong, missing, extra, swapped or foreign result is `unknown`, never done.
- **Errors:** 4xx is `not_applied`; 5xx, 408, 3xx, a cut body and `internalError` are `unknown`; an error inside a 200 is never success.
- **Figures and structure:** a missing, null, negative, fractional or oversized cost is never 0; days outside the range, foreign ids, rows out of order and repeated ids are errors; no status filter on figures; all campaign kinds are listed; unknown status reads as active; an unreadable budget reads as null.
- **Cap:** the credit arithmetic of C14 including credit above served; `INFINITE`; `spentMinor` must be 0 for a first budget; the `UPDATE` mask; a foreign proposal.