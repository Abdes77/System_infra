STATUS: DONE

The package was attacked from the spec, the research document and the code; the builders' reports were not read. 36 attack
tests. 19 of them fail on the code as it was handed over and pass after the repairs; the other 17 found nothing and stay.

Verify: exit 0 in 1587 s

One full run, started after the last change. That is longer than the 1,000 to 1,400 s the brief calls normal; nothing failed
or was repeated, and no limit was raised.

## Done when

1. **`attacks.test.ts` passes, at least one test for each of the seven groups.**
   `pnpm test packages/ads-wire-google/test/attacks.test.ts`: `Tests 36 passed (36)`, `Duration 4.16s`, `attacks: seed 41628`.
   Another account 7, query text 5, money 6, answers 8, personal data and secrets 4, the notification 3, determinism 3.
   The whole package: `Test Files 35 passed (35)`, `Tests 3012 passed (3012)`.
2. **The table `Findings`:** below.
3. **No finding of medium or high is open; public exports and `src/wire.ts` unchanged.** `git diff --quiet` on `src/wire.ts` and
   `src/index.ts`: no difference. What is open is low and listed under "Open, low".
4. **`pnpm test packages/ads-wire-google/test/conformance.test.ts --reporter=default`** prints
   `KAD14 33 of 33 operations (100 %)`.
5. **`pnpm verify`** ran to its end: the line above.

How "fails before the repair" was checked: the new test file was run once against `src` of `HEAD` (19 failed, 17 passed), then
`src` was put back. A test stops at its first failure, so the further cases of a test (`customerId`, the address of a form, the
three names of a lead, the three link outcomes, the time for 10,000 leads) were run one by one on both versions: wrong
before, right after.

## Findings

| # | What | How serious | Test (`attack: …`) | Repair |
| --- | --- | --- | --- | --- |
| 1 | Status 200 with `error` in the answer: every list read as empty and `sendResults` as accepted. The spending guard would see an account with nothing in it | medium | a success status with an error inside | `operation.ts`: class and outcome `unknown`, for every operation |
| 2 | `createCampaign` and `createAdGroup` said "done" when the answers for places or exclusions were missing | medium | fewer or more results than were asked for | every sent part must be answered (`failureIn` in `links.ts`) |
| 3 | An error of Google that quotes the key of a lead form gave that key on in `message`, `code` or `field` | medium | Google says the key of the form again in its error | `leads.ts`: the key is cut out of the answer before any text is read |
| 4 | An e-mail address or phone number as `gclid`, `gbraid` or `wbraid` went out plain. Any visitor can write one into the address | medium | an e-mail address or a phone number in the address of a visitor, as a click id | `results.ts`: it counts as no click id; the next one or the hashes are used |
| 5 | "not applied" although the answer names something made: too many or too few results, or a result under another name | medium | "not applied" although the answer names something that was made | `keywords.ts`, `links.ts`: `not_applied` only when nothing is named at all |
| 6 | Holding the server up: 10,000 leads took about 1 s, 1 MiB of empty errors 0.3 to 0.6 s | medium | a huge answer holds the server up | `time.ts`: one formatter per page; `errors.ts`: empty errors read once, errors sorted by place once |
| 7 | A link (also a criterion or text) of another account in an answer counted as made (open from TADGS15a) | low | a link of another account in the answer counts as made | `failureIn`: every made name must be of the account |
| 8 | Rows naming a budget, form, ad group or ad of another account were taken for our own | low | a row that names a budget, a form or an ad of another account | `checkOwn` in `read.ts`: the page is unreadable |
| 9 | `accountOf` let through digits of other scripts, `customers//5`, a zero-width character, and `customerId` in the body | low | `accountOf` and names of another account in digits of another script or with more between | wider pattern in `ids.ts`, and the two members refused |
| 10 | `accountOf` took a Data Manager account of another type, or a `linkedAccount` beside ours, for ours | low | `accountOf` and the same number as an account of another kind at Data Manager | only the members we write, type `GOOGLE_ADS` |
| 11 | One keyword like `customers/5` kept the whole list back (open from TADGS10) | low | one keyword that names an account keeps the whole list back | refused by itself with `keyword_not_valid`; `accountOf` was not loosened |
| 12 | `createAssetGroup` dropped `targets` without a word | low | a limit of the targeting that the kind cannot have is dropped | refusal `target_not_supported` |
| 13 | A list or object as `currency` of a result was sent, so Google would refuse the whole request | low | value and currency of a result | `currency_not_valid` for that result |
| 14 | Clicks and impressions below 0 or with a fraction were given on | low | an amount of Google that is no amount is read as none | unreadable |
| 15 | Changing the error in one answer changed later answers: shared objects, so state in the module | low | whoever changes an answer changes the answers after it | each answer has its own copy |
| 16 | A control character at the end of an address was accepted, for ads (open from TADGS08) and also for lead forms | very low | an address of an ad or a form with a control character at its end | refused |
| 17 | `conversionId` and the account were read again after their check, so a getter could change them | very low | an input that says something else when it is read again | the checked value is the one sent |
| 18 | Half a character pair in a search reached the query | very low | half a character pair, control characters and 100,000 characters | `gaql.ts` refuses it |
| 19 | A number in place of a list was quoted in the error of the language (`createAssetGroup`) | very low | hostile values at every place of every input and of the context | our own error text |

**The notification: none.** Tried: 1,000 generated bodies compared with `JSON.parse`; the key inside a visitor's text, doubled,
with escapes, in UTF-16 and with a byte order mark; `__proto__`; secrets that are no text and bodies that are no bytes.

What else was tried in the other groups and found nothing:

- **Another account:** 19 hostile values at every place of one build input per operation and of its context.
- **Query text:** quotes, backslashes, brackets, `%`, keywords, and changed cursors in every input that reaches a query;
  Google's page token stands only in `pageToken`.
- **Money:** 1, 99, 5,000 and 2^53 − 1 with 0, 2, 3 and 6 digits in four operations; nine values that are no amount; all 48
  combinations of a bid; leap days, 31 December, the hour that comes twice and the one left out.
- **Answers:** every member of every answer and error fixture replaced in turn by seven values; `__proto__` and
  `constructor` in every object; 5,000 levels deep; twelve error statuses with a success inside.
- **Personal data:** e-mail and phone searched for plain, URL-encoded, in base64 and in hex; ten forms of a token.
- **Determinism:** all fixtures in another order, frozen, with clock, chance, timers and network replaced by functions that throw.

### Open, low

- **Answers over 200 ms.** 8 MiB of empty objects take about 0.8 s, nearly all of it in `JSON.parse` itself, and 51,000 leads in 8 MiB
  about 0.9 s. Google gives at most 10,000 rows on a page, which now takes about 0.1 s. The test holds 200 ms for 10,000 leads
  and for four 1 MiB answers full of errors, not for these two.
- **No check sum in the cursor** (asked by TADGS05), decided against. It would stop accidents, not a person who changes the text. A
  cut number is always smaller, so a list of objects gives rows again and loses none. A cut list of accounts can still lose
  accounts without an error; it reaches only accounts the signed-in person reaches anyway. The form is also fixed in the fixtures.

## Other tests

- `test/vendor-words.test.ts` (new): runs the real check `no-crm-code.mjs` on each entry of `words.json`, and each is used once in `src`.
- `test/imports.test.ts`, only stricter: 23 new sources are refused, among them `['constr' + 'uctor']`, `formatter.format.call(…)`,
  `[undefined].map(formatter.format)`, `new Image` under another name, `caches`, `location`, `WeakRef`, `Atomics`, `WebAssembly` and
  the time zone of the machine. A name put together by a function and kept in a variable still gets past it; the determinism test,
  which runs the code with these things replaced, is the second net.

Fixture corrections: none.

Deviations:

- `test/create-campaign.test.ts`, which "Owns" does not name, was changed. Its made-up answer had two results for a request with
  three or more operations and expected success, which is finding 2. It now has a result for every operation, as the fixture
  `createCampaign/answer.json` has. No expectation was changed or taken out.
- Q41.613 names only the two resource names for the answer of `createCampaign`. Finding 2 asks for more, never for less.
- `src/notes.ts` says what callers now see differently: keywords, click ids, targets of an asset group.
- Seven lines in `docs/DECISIONS.md`.

Existing code: nothing generic was needed, so there was no search and no new dependency; no page of Google was opened. The new time
reader was compared with the old one on 260,400 times in all time zones, without a difference.

For the chain session:

- A negative conversion value makes a whole page of `readFigures` unreadable. Whether Google ever gives one was not checked;
  if it does, the spending of that page is missing until somebody looks.
- An amount near 2^53 − 1 gives more millionths than a 64-bit number holds. It is sent as it is, and existing tests fix that; the wire
  relies on Google to refuse it.

Skipped: none. The step has no live check.
