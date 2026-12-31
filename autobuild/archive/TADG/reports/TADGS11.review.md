# TADGS11 · Review

One small problem found and corrected. No fixture was changed.

## Found and changed

1. **Low (honest tests).** `packages/ads-wire-google/test/fixtures.test.ts`, test "refuse in each way" of `sendResults`, only counted at least 8 pairs of files. A refusal of Q41.624 could have been missing or stood twice without a failure. It now names the seven codes (`click_id_too_long`, `currency_not_valid`, `in_future`, `key_too_long`, `no_match_key`, `not_supported`, `too_old`) and asks for the pair in which nothing is left to send. It compares more than before.

## Checked, nothing to change

- **Google's definitions.** With a throwaway script I compared every request body, and every 200 body, of the fifteen folders with the discovery documents of Google Ads v26 and Data Manager v1, fetched today: names, enum values, whole numbers as text. The only differences are wanted: `conversions` and `conversionsValue` as text in three answers (OP20), and the harmless read in `createLeadForm/error-field_not_supported`. Every Google Ads error code exists in v26, with Google's own words as message.
- **Google's pages, opened anew.** Notification (members, types, whole numbers of 8 bytes), Data Manager errors (envelope, `events.events[n]`, quota answer), "send events", formatting of e-mail and phone, account budgets, creating an account, and the list of Data Manager reasons. The fixtures agree with them. For the other pages I relied on the research document.
- **Hashes.** All eight worked out again with `openssl`; all are the ones in the fixtures, and Google's two examples are Google's values.
- **Personal data.** No `request` of `sendResults` holds a plain e-mail or phone. Every refused result is absent from its request.
- **Limits.** Key 100 and 101, click id 200 and 201, exactly 90 days and one second more, now and one second later. No fixture or note states a number of results per request.
- **Errors.** Run through `src/errors.ts`, all error fixtures with a status from 400 up agree, except those that C15 to C17 change on purpose (`sendResults/{error-terms,error-too-new,error-too-new-event}`, `manager.createAccount/error`) and the two refusals `setAccountCap/error` and `manager.closeAccount/error`.
- **Money and time, by hand.** Micros with 0, 2 and 3 digits, half-up rounding, the formula of C14 with its four cases, the UTC times of the leads in summer and winter, 60 and 100 days back.
- **The brief.** Every case it lists is there. The files marked `confirmed: false` are those the report names. The fixtures do not contradict the briefs of TADGS12a, 12b, 13 and 14.
- **Test tools.** The change to `test/fixtures.ts` checks more than before. `fixturesOf('leadHook')` is empty on purpose: TADGS12b must use `leadHookFixtures()`, although its brief names only `fixturesOf`.
- **Scope.** Nothing under `src/` changed, no dependency, no copied file, no frozen contract file.

## Commands

- `pnpm test packages/ads-wire-google`: 24 files, 2237 tests passed.
- `pnpm exec biome check packages/ads-wire-google`: clean.
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: each exit 0.
- The full `pnpm verify` was not run, as the brief says.
