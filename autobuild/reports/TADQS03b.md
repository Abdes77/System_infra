STATUS: DONE

# TADQS03b · The connector and its sign-in

`packages/server/src/connectors/types/google-business.ts` is the connector `google_business`, behind the new key `advertising.business_profile`, which starts off. No call to Google was made: everything ran against the fake of its four hosts, behind the real gate.

## Done when

1. `google-business.test.ts` and the rest of the step's tests:
   `node autobuild/steps/tadq-checks.mjs tests TADQS03b packages/server/test/connectors packages/server/test/advertising/business-profile packages/api-contract/test/contract.test.ts`
   `Test Files  26 passed (26)`, `Tests  878 passed (878)`, `cases asked for: 28`, `tadq-checks tests: ok`. In it:
   - the sign-in through both hops with PKCE and exactly the one scope; without either variable `oauth_not_configured`, and nothing is sent;
   - the three requests byte for byte, on the right host, with and without a page token;
   - all 28 cases of the step with their ids;
   - removing the connection sends nothing, and the same person's `google_ads` connection stays as it was; removing that one then does send its revocation, so the fake would have seen one;
   - the renewal job sends one renewal, for `google_ads`, and none for this connector; `callConnector` still renews it;
   - `oauth-golden.test.ts` passes (159 tests).
2. The tests bite. With the skipped renewal taken out, with a `revokeUrl` set, and with `readError` answering every status, tests of `google-business.test.ts` turned red each time. All three changes were taken back.
3. `node autobuild/steps/tadq-checks.mjs scope TADQS03b`: `scope: 15 changed files looked at`, `tadq-checks scope: ok`.
4. Typecheck, lint and check: `node tools/verify.mjs --only typecheck|lint|check`, each `verify: ok` (lint has 92 warnings and no error, none in the connector, its tests or the fake). The full run, `node autobuild/steps/tadq-checks.mjs full TADQS03b`, was green at the first try:

Verify: exit 0 in 3011 s (2494 test files, 106373 tests)

   In it 34 test files and 63 tests are skipped by the suite itself; none is of this step.

For the review question (a request that is not a GET, or another host or path): eight hostile page tokens (`&readMask=*`, `#`, `../`, `//host`, `%2e`, a line break with a header, a secret's placeholder, half a character) each stay one value of the query on the same host and path; ten wrong inputs for a location are refused before anything is sent; a redirect is not followed.

Provides: the connector `googleBusiness` with `REQUEST_TIMEOUT_MS`, and the fake of Google `startFakeGoogle()`; in detail:
- `packages/server/src/connectors/types/google-business.ts` exports `googleBusiness` (also from `connectors/index.ts`) and `REQUEST_TIMEOUT_MS` (5,000; only from this file). Outputs: `list_accounts` `{ accounts: string[], next }`, `list_locations` `{ locations: { id, title, city, verified }[], next }`, `get_location` `{ id, verified, closed, facts }`. A 403 of line C4 has `detail: { reason }`; every other error has no `detail`.
- `packages/server/test/advertising/business-profile/fake-google.ts` exports `startFakeGoogle()`, `connectBusinessProfile(db, actor, google, { person, expiresInMs })`, `harbourBikes()` and `BUSINESS_FEATURES`. The fake has `person` and `people` (by access token), `counts`, `strays`, `onRequest`, `next`, `hold`, `signIn`, `clear`, `close`. The test itself calls `setEgressForTests(google.vendor.gate)` and `google.vendor.stubClientEnv(googleBusiness)`.

For TADQS05:
- `get_location` does not see its own input when it reads the answer, so it does not compare the id in the answer with the one asked for; the job can.
- `next` is passed on as Google sent it. A page token over 1,000 characters is refused as `invalid_input` when it is used, not when it is read, so its length matters for the stored cursor.
- After a renewal the access token is a new one: the fake then answers with `person`, unless the test gives the new token an entry in `people`.

Rule 14: reused `defineConnector`, `callConnector`, `calendar-inputs.ts` (`AUTH`, `textOf`, `optionalText`, `bodyOf`, `answerOf`, `calendarFields`), `cleanText` and `readLocation` of TADQS03a, `zod`, and `startFakeVendor` for the fake. No registry search: three GET requests through our own gate leave no place for an SDK, which would bring its own transport.

Deviations:
- `accounts: []` is refused like missing `accounts` (line in `docs/DECISIONS.md`). TADQ-common names only the missing list.
- The spec's table writes `/v1/accounts?pageSize=20&pageToken=`. The first page is asked for without `pageToken`; with one the parameter stands last, also for `list_locations`, where the table does not show it (same line).
- `oauth-job.test.ts` is under "Owns" and unchanged: the test of the renewal job is in `google-business.test.ts`, as "Done when" says, because only there does the fake answer Google's token address.
- The path to remove the app in `removeAtGoogle` is that of support.google.com/accounts/answer/13533235, read on 25 December 2026 through a fetch tool that summarises pages, so its button names are not checked against the page itself.

Skipped: a sign-in at the real Google. It needs `OAUTH_GOOGLE_BUSINESS_ID` and `OAUTH_GOOGLE_BUSINESS_SECRET` and Google's grant of access to the interface. This brief names no line for `docs/HUMAN_TODO.md`, so none was added.
