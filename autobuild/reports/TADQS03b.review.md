# TADQS03b · Review

The connector itself needed no change. Two faults in its tests and its fake were mended.

## Found and changed

1. **Medium, a test that proved nothing.** "a redirect of Google is not followed" (`google-business.test.ts`) answered 302 without a `location` header, which no client follows, whatever the policy says. The fake now takes `headers` for an answer with a status, and the test names a place on the same host that would answer. With `maxRedirects: 2` put into the connector the new test turned red; that change was taken back.
2. **Low, the fake kept requests waiting.** `clear()` and `close()` of `fake-google.ts` say that they forget holds, but a hold that a request had already reached was not released: after a failed test that request would have waited for its time-out inside a later test of TADQS05 to TADQS10. They release it now, with a test in `fake-google.test.ts`.

Changed after the full run: packages/server/test/connectors/google-business.test.ts, packages/server/test/advertising/business-profile/fake-google.ts, packages/server/test/advertising/business-profile/fake-google.test.ts

No product code, no frozen case and no frozen contract file was changed.

## The review question: another method, host or path

None found. `get` is the only builder of a request: GET, no body, one of two constant hosts, a constant path. An id is `^[0-9]+$` of at most 25 characters before it reaches the path; the page token goes through `URLSearchParams`, which also encodes the braces of a secret's placeholder; any other member is refused; the gate follows no redirect, because the policy sets no `maxRedirects` and its default is 0.

## Also checked

- Hosts and their order, scope, sign-in addresses and parameters, variables, the three requests and `REQUEST_TIMEOUT_MS` against Q41.1541 and the brief. The gate's time limit covers the whole request.
- No `revokeUrl`: `revokeTokens` answers `none` before it opens the box, so a removal sends nothing. The skipped renewal is in the job alone; `callConnector` still renews.
- Errors: only one of the three reasons of a 403 leaves the connector, as a constant; a `RangeError` of `readLocation` becomes `invalid_answer`.
- The new key: last in `FEATURES` and in the key lists; both test plans leave out `advertising.*` already; no plan holds it.
- `removeAtGoogle` against support.google.com/accounts/answer/13533235, through a fetch tool that summarises: address, section and button names agree.
- Rule 14 and `THIRD_PARTY.md`: nothing was copied.

## For later steps (nothing changed here)

- TADQS05: `get_location` does not compare the id of the answer with the id asked for, and the brief of TADQS05 does not name it; the job should. A `next` over 1,000 characters is refused only when it is used.
- TADQS14: `docs/ARCHITECTURE.md` (the refresh of OAuth tokens, two places) and `docs/RUNBOOK.md` (the schedule `connections.oauth.refresh`) say that the job renews every token; `google_business` is now the exception.

## Runs

- `node autobuild/steps/tadq-checks.mjs tests TADQS03b packages/server/test/connectors packages/server/test/advertising/business-profile packages/api-contract/test/contract.test.ts`: 26 files, 879 tests passed, 28 cases, `tadq-checks tests: ok`
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: each `verify: ok`
- `node autobuild/steps/tadq-checks.mjs scope TADQS03b`: ok
- The full `pnpm verify` was not run again: only the three test files above changed, and TADQ-common 1.10 leaves them to the next step's full run.
