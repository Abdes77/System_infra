# Review of the TADG repairs (commit 95a6ffe88): approved, with two small repairs of mine

This is the independent review that `autobuild/COORDINATION.md` section 13 asks for: the change touches money limits and the isolation of advertising accounts. I did not see the work. I judged from `git diff HEAD~1 HEAD` and from real runs, and read the builder's report `TADG-repairs.md` only afterwards. My system prompt names me as Claude Fable 5.2 (`claude-fable-5-2`); I have no other way to verify it.

**Verdict: approved.** Every repaired finding holds, and each has a test that fails without it. I found no amount that is wrong in any currency, no budget or cap sent higher than asked, no good request or answer that is now refused, no `parse` that throws, and no outcome that lets a caller send again something that was made. I found two low gaps and repaired both; the rest of this report is what I tried.

Nothing is committed or pushed. No request went to Google's API; I read three public Google pages.

## Findings

### Repaired by me

**1. Low. `readFigures` took any `fieldMask`, so an answer to another question without rows read as "nothing was spent".**
- This is the second sentence of money 3 ("A `fieldMask` of another query is accepted too"). The builder repaired the first (`{}` is now `unknown`) and recorded in `docs/DECISIONS.md` that the content of the mask is not compared.
- Ran: `readFigures.parse` with `{ "fieldMask": "customer.id" }` gave `{ items: [], nextCursor: null }`.
- Changed: `rowsOf` in `src/read.ts` takes a third argument, a field the question certainly named. `readFigures` in `src/figures.ts` passes `metrics.costMicros`. A mask without it is class `unknown`. `metrics.cost_micros` counts as the same name, so a different spelling at Google does not blind the reading.
- Only `readFigures` asks this. The other reads still take any mask, as the finding's own repair said.
- Test: `test/repairs.test.ts`, `readFigures: a fieldMask that does not name the cost is of another question`. It failed before the change (1 failed of 86).
- Hand-written answers for figures in `test/figures.test.ts`, `test/attacks.test.ts` and `test/repairs.test.ts` got a mask that names the cost. All 13 answer fixtures of `readFigures` already had one.
- Documents: one line at the end of `docs/DECISIONS.md`; one sentence added to the `fieldMask` line of section 7 of `docs/research/advertising-wire-google.md`.

**2. Low. A currency that is not a text passed the digits check.**
- `digitsOf` in `src/money.ts` asked the table with `Object.hasOwn`, which reads the list `['USD']` as `USD`. So a context with `currency: ['JOD']` passed, and the rounding to Google's unit was then skipped, because that table did not find the list.
- Only a mistake of the server can make such a context. The effect would be an amount Google refuses, not a higher one.
- Changed: `digitsOf` answers null for anything that is not a text.
- Test: two rows more in `money 2: digits that are not those of the currency, or a currency nobody knows`. Both failed before.

Both repairs were taken out again one at a time: their tests fail (1 and 2 failures), and pass with them back.

### Seen and left as they are

None of these crosses an account or raises an amount.

- **Low, isolation 3.** In a single text such as a headline, the tenant's own account number followed by `%2F` or an invisible character is read as the own account by `accountOf`, and as another account by the transport (`customers/1234567890%2Fx`, ran). Both ways end the same: that tenant's own request is not sent. In a keyword, a result's key or a click id such a text is refused alone, so nothing else is held back.
- **Low, known since the first review.** A single text that begins like `customers/5` still stops its whole request in `accountOf`, which the server treats as a wrong account. A refusal `text_not_valid` would be quieter. `WIRE_NOTES` says what happens.
- **Latent, not reachable.** `accountOf` asks for the address of the account list before it tells the two hosts apart. If the two API versions were ever the same text (`v26` and `v1` today), that address on the Data Manager host would give null. No test can fail on it today, so I changed nothing.
- **Isolation 6, by design.** A `login-customer-id` of another number and a Data Manager `loginAccount` of another number still report the account. `accountOf` gets no context and cannot know our manager; the transport compares it. The builder recorded this.
- **Money 6, by design.** Ages and gender of an asset group are still not sent and not refused; the note of `googleAds.createAssetGroup` says so, and the builder recorded it.
- **Isolation 5.** A key that holds no letter and no digit is not searched for in code and field. Both must still have Google's form, so this is not a real leak.
- **The builder's report does not name three test edits,** all harmless: `test/change.test.ts` skips the new refusal fixtures in the mask test; the page of 10,000 leads in the speed test got a `resourceName` each; `DIGITS` in `test/attacks.test.ts` is named only as "4 stands for 6".

## 1. Does each repair hold, and does its test fail without it

I took 30 repairs out, one at a time, ran `pnpm test packages/ads-wire-google`, and put each back. Every one made tests fail. The source was compared with a copy after the run (`diff -r`, no difference).

| Repair taken out | Failed tests |
| --- | --- |
| Isolation 1: the signs of a click id | 7 |
| Isolation 1: the key of a result | 7 |
| Isolation 2: resource names of rows | 1 |
| Isolation 3: the wider form of an account name | 20 |
| Isolation 3: placeholder in a keyword | 1 |
| Isolation 3: placeholder in any other text | 6 |
| Isolation 3: placeholder in a cursor | 1 |
| Isolation 4: marker at the end of the name | 1 |
| Isolation 5: fixed message; code; field (three runs) | 6, 2, 2 |
| Isolation 6: headers; `customerId` at any depth; texts of a Data Manager body (three runs) | 7, 3, 1 |
| Money 1: the surcharges in a note | 1 |
| Money 2: digits of the currency; a currency nobody knows (two runs) | 14, 16 |
| Money 2: a result in an unknown currency | 1 |
| Money 3: `fieldMask` | 4 |
| Money 4: rounding to Google's unit; never 0; the refusal of the cap (three runs) | 22, 18, 9 |
| Money 6: exclusions on a search ad group; the age refusal there (two runs) | 7, 9 |
| Money 7: cost rounded up; budget rounded up (two runs) | 12, 1 |
| Money 8: people of unknown age | 9 |
| Money 9: status of an account budget | 1 |
| Money 11: criterion results of a campaign; of an ad group (two runs) | 3, 2 |

The tests assert real behaviour. I found none that asserts nothing or mocks away what it claims.

## 2. Did a repair break something

- **Amounts in every currency.** For all 177 codes and nine amounts each, `limitMicros` and the body of `setBudget` equal exact arithmetic worked out apart from the package: 0 differences, and never more than asked. JOD, TND and RSD are rounded down to 10,000, 10,000 and 1,000,000 micros; below one unit the harmless read is built, never 0. `toMinorUp` equals the exact ceiling for every code.
- **Google's table.** I read the CSV of "Currency codes" (147 rows). Among the codes we share, only JOD, TND and RSD have a larger unit than ours. The 15 codes the builder names are the ones missing in `packages/money`.
- **A cap.** JOD with 12,345 spent and 4 more proposes `12340000`, below what was asked. 0 spent and 9 more is refused.
- **Good requests.** Ten real forms of a click id (letters, digits, `-`, `_`, `.`, `~`, `=`, `%3D`, `+`) are used. Twenty ordinary keywords pass, among them `customers`, `customers 5`, `customers/reviews 5`, `c++ course`, `{keyword}` and `100% wool`. An account name without `customers/5` at its start builds.
- **Good answers.** A search answer without rows but with `fieldMask` is empty, not an error. All answer fixtures read as before. A lead and an account name are read.
- **Pausing.** `setStatus` and `setEndDay` build and parse with an unknown currency and with wrong digits, so the brake that needs no amount still works.
- **`parse` cannot throw.** 769,860 calls of `parse` over every operation, every fixture input, eleven contexts (wrong digits, unknown, missing and null currency, no context at all), 21 bodies (empty, not JSON, 20,000 levels deep, wrong types) and five statuses: 0 thrown. Repeated after my changes: 0.
- **Outcomes.** With wrong digits a change reads as class `unknown`, outcome `unknown`, never `not_applied`. A refused lead form keeps Google's class and outcome (400, 401, 409, 429, 500, 503 ran). A new ad group whose answer lacks a result, has one too many, or has them in another order is `unknown`.
- **The real transport.** 320 requests of `createKeywords`, `addNegativeKeywords`, `sendResults` and `createCampaign` with 40 hostile texts as keyword, key, click id and currency all pass `accountOf` and the server's own `checkRequest` and `checkAccount`. Of 238 build fixtures 236 pass; the two others are the manager-above fixtures, unchanged by this commit.
- **Another account in an answer.** With every `customers/1234567890` of an answer replaced, no search read gives success any more (before: 8 of 13 for `readFigures`, 5 of 18 for `listObjects`).

## 3. Tests, fixtures and expectations

I read every changed fixture and every changed old expectation. None is weakened; each new value follows its finding.

- `createAdGroup/build.json` and `answer.json`: six exclusions and six results more; `confirmed` is now false, which is honest (OP9).
- `createCampaign/build-age-to.json`: `AGE_RANGE_UNDETERMINED` more (C19).
- `readFigures/answer-fraction.json`: 12,345 micros are 2 cents (C20).
- `createLeadForm/error.json` and `error-headline.json`: the fixed message.
- `sendResults/answer-refused-currency_not_valid.json`: the message. `answer-second-failed.json`: `XCG` for `XXX`, which is now refused before sending.
- Old expectations turned round by a finding: `customers/5 stars` throws; `Old [<marker>], closed` is not found; click ids with other signs count as none; rounding up; people of unknown age; `UYW` with 4 digits for the 6 no currency has.
- The measured largest body of `sendResults` is the same as before: 246,369 of 262,144 bytes.

All of these are named in the builder's report, except the three small edits listed above.

No frozen contract file changed (`packages/*/test/contract/**`, `docs/contracts/**`). No file was copied from elsewhere, so `THIRD_PARTY.md` needs no row.

## 4. `accountOf`, the table, imports, the contract

- **`accountOf` is stricter and nowhere looser.** The old one (from `HEAD~1`) and the new one ran on 103,993 requests: 515 built requests with other addresses, methods, bodies, headers, and 29 texts at five places. Where the old one threw, the new one throws. Where they differ (17,975 times), the new one throws.
- **The currency table** equals `packages/money` both ways: 177 codes on each side, none missing, none extra, no digit different. The test compares the whole object.
- **Imports.** `src/` imports only its own files, `@noble/hashes` and `libphonenumber-js`. Nothing outside the package uses it yet.
- **`src/wire.ts`** has the hash of the spec, `c8a2010c…64b3`. `src/index.ts` and `package.json` are unchanged.

## 5. The caller notes and section 9

- **Surcharge rates,** compared with <https://support.google.com/google-ads/answer/9750227> on 2026-12-25:

  | Country | The page | Notes and C22 |
  | --- | --- | --- |
  | Austria | 5 % | 5 % |
  | United Kingdom | 2 % | 2 % |
  | Spain | 3 % | 3 % |
  | France | 3 % from 2027-01-01, 2 % before | the same |
  | Italy | 3 % from 2027-01-01, 2.5 % before | the same |
  | Turkey | 2.25 % from 2027-01-01, 4.5 % before | the same |
  | India | none since 2024-09-01 | the same |
  | Canada | none since 2025-07-01 | the same |

- The other sentences of the note are on the page too: once at the end of every month, on top of the account budget, the 100 and 5 EUR example, taxes on top, and the prepayment sentence.
- The tax page <https://support.google.com/google-ads/answer/2375370> says what the note says: by the billing address, at the end of every month, Washington from 2026-01-01.
- The notes do not contradict the code. I checked each new sentence against a run or the source: the refusals and their codes, rounding, what a search ad group sends, the marker at the end of a name, the fixed message of a lead form.
- Section 9 is true to the code: `GOOGLE_TABLES` exists in `reach.ts` and does not list `user_location_view`; the wire checks places for their form only and refuses a campaign without one. `largestMovableDaily` is in the design of part 41, not in code on this branch, as the builder says.

## Commands

| Command | Result |
| --- | --- |
| `pnpm test packages/ads-wire-google` on the commit | 3131 passed |
| the same after my changes | 3134 passed |
| `node tools/verify.mjs --only typecheck` | exit 0, before and after |
| `node tools/verify.mjs --only lint` | exit 0, before and after |
| `node tools/verify.mjs --only check` | exit 0, before and after |
| `pnpm verify` | not run, as the task says |

Scratch scripts are in `/tmp/claude-0/s/192635253462/scratchpad/rev/` (`p1.mts` to `p10.mts`, `mut.py`).

## Files changed by this review

- `packages/ads-wire-google/src/read.ts`, `src/figures.ts`, `src/money.ts`
- `packages/ads-wire-google/test/repairs.test.ts`, `test/figures.test.ts`, `test/attacks.test.ts`
- `docs/DECISIONS.md` (one line at the end)
- `docs/research/advertising-wire-google.md` (one sentence in section 7)
