# TOBXS02 review

## Problems found

1. **Minor: correctness, a recorded decision not met.** `clientIpOptionsFromEnv` in
   `packages/server/src/middleware/client-ip.ts` read `TRUSTED_PROXY_HOPS` with
   `Number.parseInt`. That turned `2.5` or `2abc` into 2 hops. The step's own `docs/DECISIONS.md`
   line says a value that is not a whole number counts as the default 1, so that no address the
   client chose is ever counted. With 2 hops behind a single proxy, the client picks the entry
   that is counted.
   **Fix:** only a value made of digits is read as a hop count; anything else is the default.
   I added cases to `packages/server/test/request-path/client-ip.test.ts` ("reads
   TRUSTED_PROXY_HOPS ..."): `2.5`, `2abc`, `0` and `-2` must all give the last entry. With the
   old code, `2.5` and `2abc` failed this test.

## Notes, no change

- **Low: keyByHost can be dodged by changing the hostname.** On `/api/hooks/*` the key includes
  the hostname. Under a wildcard tenant domain, a caller who sends a new subdomain with each
  request is never refused by the in-memory limit, and each new key can push an older one out of
  the 10,000-key map. The brief and the TOBX plan's DECISIONS line ask for this design. The
  endpoint's database counter (120 a minute) still bounds the real endpoints. I left it as it is.
- The port matches the source. `createMemoryRateLimiter` has the same logic as `limiter.ts`, with
  only the options renamed. `clientIp` behaves the same as `http.ts`. The two source cases of
  each test file are present.
- No duplicate implementation:
  - `tooMany` was moved to `tooManyRequests` and gives the same bytes. `hooks.ts` now calls it
    with 60.
  - No other in-process limiter or address parser exists on main. `auth/rate-limit.ts` only
    checks whether the header is there.
- Mounting:
  - The limiters run after the request id, origin, body-limit and build-check stages and before
    the open modules and the host stage.
  - They are created per `createApp`, apply to every method, and the key never contains the
    path.
  - A request without an address is not counted.
- `OPEN_ROUTE_LIMITS` is exactly the five rows of the brief.
- `THIRD_PARTY.md` has its four rows with the commit, and `.env.example` has its two lines with
  comments.
- The step changed no frozen contract file. Nothing was copied from n8n, from the projects of
  SPEC section 4, or under a licence rule 14 does not allow.
- Tests:
  - They prove each "Done when" item through `testApp`, using a stub that counts its calls.
  - The 601-call test has `{ timeout: 30_000 }`.
  - The cross-tenant behaviour has its own named test.
  - No test was weakened.

## Commands run

- `pnpm test packages/server/test/request-path/route-limiter.test.ts packages/server/test/request-path/client-ip.test.ts`: 2 files, 18 tests passed.
- Checks 2 and 3 of `autobuild/plan.json`: both exited 0.
- Check 4 (the request-path suite and the webhook, inbox test-hook and F-03 tests): 13 files, 123 tests passed.
  - The first run failed 2 tests. It ran at the same time as `pnpm verify` and shared the test
    database with it. Run alone, it passed.
- Checks 5, 6 and 7 (only owned files changed, the four THIRD_PARTY rows, the `.env.example`
  lines and `pnpm check:licences`): exit 0.
- `pnpm verify`: exit 0 (`verify: ok in 805.5 s`).
