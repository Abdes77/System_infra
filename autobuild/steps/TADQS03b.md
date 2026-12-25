# TADQS03b · [free] The connector and its sign-in

- Requirements: Q41.1541, Q41.2302. Needs TADQS02 and TADQS03a.

## Outcome

A tenant whose key is on can connect its Google Business Profile with a sign-in of its own, and code of ours can list accounts and locations and read one location as facts. Nothing of it can write at
Google, no workflow reaches it, and removing it never touches the same person's Google Ads.

## Read

- `autobuild/steps/TADQ-common.md`, sections 1 to 3 (in 3: Names, Lists, line C4, Time of a run); `autobuild/SPEC.md`, Q41.1541, Q41.2302
- `packages/server/src/connectors/types/{google-calendar,google-ads,calendar-inputs}.ts`; `packages/server/src/jobs/connections-oauth-refresh.ts`; `readError` in `connectors/registry.ts`
- `packages/server/test/connectors/{oauth-fake,ads-fake}.ts`, `ads-connectors.test.ts` (sign-in through both hops, revocation), `registry.test.ts`, `oauth-job.test.ts`
- `docs/HOWTO.md`, "Add a connector", "Add a connector with OAuth", "Add a feature key", "Write a test that runs beside the whole suite"; the case files in `T`

## Owns

- `packages/server/src/connectors/types/{google-business,index}.ts`, `packages/server/src/connectors/index.ts`
- `packages/server/src/jobs/connections-oauth-refresh.ts`
- `packages/config/src/features.ts`, `.env.example`, `packages/i18n/locales/{en,ar-XB}.json`
- `packages/server/test/connectors/{google-business,registry,ads-connectors,oauth-job}.test.ts`
- `packages/server/test/advertising/business-profile/{fake-google,fake-google.test}.ts`
- `packages/api-contract/test/contract.test.ts`

## Do not change

- `packages/server/test/advertising/business-profile/cases/**`; `facts.ts` (a fault in it: name it under `Also changed:`)

## Interfaces and what is settled

- `google-business.ts` as the spec's table: hosts in that order, three operations, all GET, all `internal: true`, `output: []`, none with `rows` (else a data source is answered `invalid_input` and could tell a closed operation from a missing one, `operation_not_allowed`; a test looks at all three), `test: { operation: 'list_accounts', input: {} }`, no `revokeUrl` with one comment that says why. Each request has
  `policy: { timeoutMs: REQUEST_TIMEOUT_MS }`, 5,000, exported: TADQS05 proves with it that a run stays under its limit. Inputs `account`, `location` (`^[0-9]{1,25}$`), `pageToken` (at most 1,000); any other member is refused. `list_accounts` answers
  ids only: a personal account's name is a person's name.
- `get_location` answers what `readLocation` gives; the lists follow "Lists" of TADQ-common. `readError` gives `{ reason }` of a 403 when it is one of the three of line C4, else null: no other text of an error leaves the connector.
- The new key goes last in `FEATURES` and in every list of keys: `contract.test.ts` (list and title), `FEATURES_OF_PART_41` in `ads-connectors.test.ts` (eight become nine). It starts off.
- The skipped renewal is one line in `refreshOAuthConnections`, with its reason. `callConnector` still renews.
- Texts, in `packages/i18n/locales/en.json` (namespace `connectors`, `google_business`), then `pnpm i18n:test-language`: name "Google Business Profile", the labels, and `removeAtGoogle`: how to remove the app in the person's Google account, and that this
  also ends the other connections of that person with us. `connectors/locales/en.json`, which the spec names, holds the server's own texts and is not the place.
- `.env.example`: `OAUTH_GOOGLE_BUSINESS_ID=` and `OAUTH_GOOGLE_BUSINESS_SECRET=` with the comments their neighbours have.
- `fake-google.ts`: `startFakeGoogle()` on `startFakeVendor` for the four hosts: accounts, locations and their facts per access token, pages, a status or a cut answer on demand, a counter per operation, a hook called at each request (a test moves its clock
  there), and an answer held back **by a promise the test releases, never by a timer**. TADQS05, 06, 08 and 10 use it; its bodies come from `answers.json`. That a time-out is transient `call.test.ts` proves already: no test here waits for one.

## Done when

- `google-business.test.ts`: the sign-in through both hops with PKCE and the exact scope; without either variable `oauth_not_configured`; the three requests byte for byte as the spec's table, on the right host; every case of step `TADQS03b` with its id; removing
  the connection sends no request at all; the renewal job makes none for it and one for another connector; `google_ads` is unchanged (`oauth-golden.test.ts` passes)
- `node autobuild/steps/tadq-checks.mjs tests TADQS03b packages/server/test/connectors packages/server/test/advertising/business-profile packages/api-contract/test/contract.test.ts` exits 0
- `node autobuild/steps/tadq-checks.mjs scope TADQS03b` exits 0; the report has `Rule 14:` and `Provides:`
- typecheck, lint and check pass; the full run ends with exit 0 and its line is in the report

## Out of scope

- The table, the job, procedures. No screen: a text without a screen is right here.

## Review

The scope could write: is there a way to a request that is not GET, or to another host or path, through an id or a page token? Fable looks at the file again in TADQS12.
