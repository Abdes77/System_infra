STATUS: DONE

# TADGS11 · The fixtures of figures, leads, results and the manager account

## Done when

1. **The fifteen folders have their fixtures with page and date, and the cases of the brief.** 187 files, counted with a script; `fixtures.test.ts` checks page and date of every file.

   | Folder | build | answer | error |
   | --- | --- | --- | --- |
   | `readFigures` | 12 | 15 | 4 |
   | `readSearchTerms` | 2 | 3 | 2 |
   | `listLeadForms` | 2 | 3 | 1 |
   | `createLeadForm` | 6 | 1 | 3 |
   | `listLeads` | 5 | 7 | 2 |
   | `leadHook` | 1 | 5 | 6 |
   | `listConversions` | 2 | 2 | 1 |
   | `createConversion` | 2 | 1 | 1 |
   | `sendResults` | 26 | 16 | 9 |
   | `setAccountCap` | 1 | 1 | 1 |
   | `manager.createAccount` | 3 | 1 | 3 |
   | `manager.findAccounts` | 4 | 5 | 1 |
   | `manager.closeAccount` | 1 | 1 | 1 |
   | `googleAds.accountCapFor` | 4 | 2 | 3 |
   | `googleAds.readAccountBudget` | 1 | 12 | 2 |

2. **`pnpm test packages/ads-wire-google`**: `Test Files 24 passed (24)`, `Tests 2237 passed (2237)`; no unknown name.
3. **Tool of the hashes and shapes marked `confirmed: false`**: the two sections below.
4. **`pnpm verify`** ran once, to its end, after the last change. Only this report was written after it.

Verify: exit 0 in 1658 s

(That is longer than the 1,000 to 1,400 s the brief calls normal. No limit was raised.) `packages/server/test/limits/import-start.test.ts`, run alone before, passed (9 tests).

## Where the hashes come from

`printf '%s' '<normalised value>' | sha256sum` (GNU coreutils) for all eight values. Python's `hashlib` gave the same eight, and `fixtures.test.ts` works them out again with `node:crypto`. The package itself will use `@noble/hashes`. Google's two examples begin `8e621e3d0368` and `78724165620b`.

## `confirmed: false`, and why

- **Every error with a `GoogleAdsFailure`**: the REST envelope is on no page and the HTTP status is a guess. `readFigures/{error-too-wide,error-page-token,error-manager}`, `readSearchTerms/error-too-old`, `createLeadForm/{error,error-headline}`, `manager.createAccount/{error,error-not-eligible}`, `googleAds.accountCapFor/{error,error-billing,error-below-spent}`, and `error` of `listLeadForms`, `listLeads`, `listConversions`, `createConversion`, `manager.findAccounts`, `googleAds.readAccountBudget`.
- **Answers without rows** (no `results`): `answer-none` of `readFigures`, `readSearchTerms`, `listLeadForms`, `listLeads`, `listConversions`, `manager.findAccounts`, `googleAds.readAccountBudget`, and `readFigures/answer-ad_group-none`.
- `readFigures/build-hundred-days`: whether one query by day may cover 100 days.
- `createLeadForm`, the five builds that are sent: what `finalUrls` does on a lead form.
- `listLeads`, all builds: the condition on `submission_date_time` (OP16). `answer-no-offset`: a time without an offset.
- `leadHook`, all but `build` and `error-no-json`: how Google writes whole numbers in the JSON.
- `sendResults`:
  - `build-limits`, `build-full-click`, `build-full-person`, and build and answer of `refused-key_too_long` and `refused-click_id_too_long`: no page gives these lengths.
  - `error-too-new`, `error-too-new-event` (C15) and `error-terms`, `answer-terms` (C16): the status and the field Google names.
  - `answer-short-path` (OP13, `events` once), `error-number-past-end`, `answer-warnings`, `answer-none-sent-status`, `error-quota-day`, `error-transient`: invented, or formed after another sample.
- `googleAds.readAccountBudget/{answer-credit,answer-credit-above-served}`: that a credit stays on top (C14). `answer-several`, `answer-ended`: the time zone of the stored times. `error-no-limit`: invented.
- `setAccountCap/error`, `manager.closeAccount/error`, `manager.createAccount/error-no-id`: invented bodies.

OP21 stays unconfirmed; no fixture says that `lead_id` and the `id` of `listLeads` are equal.

## Changes to the test tools (nothing compares less)

- `packages/ads-wire-google/test/fixtures.ts`: files of `leadHook` were only checked for page, date and note. Now their members and types are checked too, and the names in `webhook` against Google's definition. New: `leadHookFixtures()`, which gives the body as bytes. `fixturesOf('leadHook')` is now empty: `account-of.test.ts` asks for the request of every build fixture, and `leadHook/build.json` has none.
- `packages/ads-wire-google/test/fixtures.test.ts`: new tests that each new rule catches a wrong file, and that the privacy rules still work inside a notification's text. For `sendResults`: no request holds an e-mail or phone in the clear, the hashes are the expected ones, and each refused result is absent from its request.
- `fields.ts`, `extract-fields.mjs` and `v26-fields.json` are unchanged: no type was missing.

## Further check

A throwaway script (not part of the work) read the files back with the helpers in `src/`: figures, ids, amounts, times of leads, days in conditions, budget limits after C14, and values of results. It found no mistake. The errors equal what `src/errors.ts` reads today, except the four that C15 to C17 change on purpose: `sendResults/{error-too-new,error-too-new-event,error-terms}` and `manager.createAccount/error`. The same agent wrote script and fixtures, so this finds slips, not misreadings.

All 52 page addresses answered 200 today. I opened these anew: the Data Manager pages "send events" and the RPC reference with the reasons, and the Google Ads pages on account budgets, creating an account, `CreateCustomerClient`, the notification, case sensitivity, and the references of `LeadFormAsset` and `AccountBudget` (the last two only searched for the field names). For the rest I used the research document and the copies TADGS01b downloaded today.

## Deviations

- The notification fixtures of the brief say "one of each kind": `build.json` has the member `webhook` and neither `context` nor `input`.
- `sendResults/build-full-*`: the amount 9007199254740991 in `KWD` stands as `9007199254740.99`, the shortest JSON text of that number, not `….991`.
- Google's proto files on GitHub are not named as `page`, because the checker takes addresses of Google only; the reference pages with the same content are named instead.
- Choices I had to make stand in `docs/DECISIONS.md` (seven lines `TADGS11`).

## For the next steps

The fixtures fix some things the briefs leave open:

- TADGS12a: after the first stage the cursor is `asset_group` with an empty token; then no `pageToken` is sent.
- TADGS12b: `listLeadForms` also selects `asset.lead_form_asset.headline`, the name of a form without one. The headline itself is not cut.
- TADGS13: `src/errors.ts` does not know C15 and C16 yet, so `sendResults` must give those classes. `field` is `clickIds.gclid` for a long click id and `clickIds` for `no_match_key`.
- TADGS14: `src/errors.ts` does not know C17 yet. The first budget is called `Advertising budget`.
- Not covered by a fixture, for unit tests: a full page of 500 rows, whose last id becomes the cursor.

## Existing code

No package was searched for: fixtures are specific to this package. Used were `sha256sum`, Google's definition and pages. `google-ads-api` and `@google-ads/datamanager` were not opened. Nothing was copied, no dependency added.

## Skipped

No live check belongs to this step; no `docs/HUMAN_TODO.md` entry was needed.
