STATUS: DONE

# TIMPFBS05: Fetch from a fixed host

`fetchLink` is built in `packages/server/src/kept-files/fetch-link.ts`, with its tests in `packages/server/test/kept-files/fetch-link.test.ts`. No full verify was run, as the brief orders.

## Done when

1. `node autobuild/steps/timpfb-checks.mjs cases green 62 63 78 79 80` exit 0: `cases green 62 63 78 79 80 (197 tests): ok`.
   `node autobuild/steps/timpfb-checks.mjs frozen` exit 0: `frozen: ok`.
2. A test per refusal, each with the exact word, the lookups, and the requests and connections the servers saw:
   `pnpm exec vitest run packages/server/test/kept-files/fetch-link.test.ts --silent=false`: `Tests 98 passed (98)`.
   It covers the redirects to another and to the same host; private, loopback, link-local and unique-local IPv6 addresses; a name that resolves differently the second time; a body over the limit with and without a stated length; the endless fast and slow bodies; a server that never answers; name not found, refused connection, untrusted certificate; 201, 204, 206, 301, 304, 403, 404, 500; every program error of step 0.
3. Two entries of one host with different prefixes: `allows both prefixes and no third, in this order` and `… in the other order`, in the same run.
4. `%2F` in the query is `ok`: `an encoded slash, dot or backslash in the query is ok: signed storage links have it`, same run.
5. `KTIMPFB1:` over 500 generated addresses, same run. Every refused address: `not_allowed`, 0 lookups, 0 connections, and also 0 calls of the gate. The expected verdict comes from the pieces the generator put together.
   As a control, faults put into `fetch-link.ts` one at a time (then removed) each made this test fail: host compared by suffix, port not checked, encoded path allowed, backslash allowed, control characters allowed, user names allowed.
6. `node autobuild/steps/timpfb-checks.mjs tests packages/server/test/kept-files/fetch-link.test.ts title=KTIMPFB1:` exit 0: `tests (98 tests of 1 files): ok`.
7. `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: each exit 0 (`verify: ok`).
   `node autobuild/steps/timpfb-checks.mjs scope` exit 0: `scope: ok`.

Tests: `fetch-link.test.ts`, 98 tests, all pass, none skipped. It also proves the gate gets `GET` with exactly the matched host, port 443, no redirect, the two bounds and no header; that the gate's own `user-agent` is sent; one lookup a call; and that each of the 17 `EgressErrorCode`s gives its word and another error is replaced by a new one.

Generated addresses: seed 40556, allowed 158, refused 342, lookups 158, requests 158.

Rule 14: no search. The step is glue over what exists: the gate of `@erp/egress` through `egress()`, its `isHostName`, `normalizeHost` and `MAX_TIMEOUT_MS`, Node's `URL`. The test reuses `createTestEgress`, `startTestServer`, `createEgress` (untrusted certificate) and the seeded `Rng` of `packages/config/test/gen.ts`. No dependency added, no file copied.

Deviations:
- None from the brief. One line added to `docs/DECISIONS.md`: an encoded or full-width spelling of an allowed host is that host once parsed.
- Red by design and not judged here: cases 60, 61b and 77a of `isolation/kept-files.test.ts` (TIMPFBS04).

Skipped: none.
