STATUS: DONE

Step TADHS02, "Golden tests of every sign-in and of the body limit, before any change". Tests only; no product code.

Verify: exit 0

(`pnpm verify > .tmp/verify-TADHS02.log`, run once, in full, in attempt 1: `Test Files 1385 passed | 26 skipped`,
`Tests 50616 passed | 46 skipped`, `verify: ok in 1138.2 s`, last line `exit 0`. Not repeated in attempt 2: every
file of this step was last written before that run started, no file under `packages`, `apps`, `tools` or `docs` is
newer than its log, and the sha256 of the JSON is the same.)

## Attempt 2

Attempt 1 failed at the gate because corrections to later steps' briefs were counted as this step's (the
coordinator's message). Nothing of the step changed since; only this report was written again. Run again in
attempt 2: the suites of item 2 and the three phases of item 4.

## Files

- `packages/server/test/connectors/oauth-golden.test.ts` (159 tests) and `oauth-golden.json`
  (sha256 `11e1178da9895c90f1cc625fd56c137e391a3dd40d39903da5698f0fba7c1600`)
- `packages/server/test/connectors/body-limit.test.ts` (10 tests)
- `packages/egress/test/body-limit.test.ts` (10 tests)
- `docs/DECISIONS.md`: five lines at the end, under `## Final build, track TADH`
- `.env.example`: `WRITE_GOLDEN` (see Deviations)

## Done when

1. **The golden test passes, and fails when one value of the JSON is changed by hand.**
   `pnpm test packages/server/test/connectors/oauth-golden.test.ts`: 159 passed. Tried in attempt 1 and undone
   (the sha256 above is the one from before the tries):
   - `code_challenge_method=S256` changed to `S255` in one authorize URL: `1 failed | 158 passed`
     (`tadhs02_code_basic: authorize URL, token, refresh and revoke requests`).
   - The entry `finishOAuthFlow / code and auth_code` removed: `2 failed | 157 passed`
     (`oauth-golden.json has no finishOAuthFlow / code and auth_code`, and the list of entries).
   - `WRITE_GOLDEN=1` with the file present: the run fails (`EEXIST`) and the file stays as it is.
2. **`pnpm test packages/server/test/connectors packages/server/test/adapters packages/egress` passes.**
   Exit 0 in attempt 2: `Test Files 37 passed | 1 skipped (38)`, `Tests 1020 passed | 3 skipped (1023)`. The
   skipped file is the existing `packages/egress/test/live/egress.live.test.ts`, which needs `LIVE_EGRESS`.
3. **`git status --porcelain -- packages/server/src packages/egress/src` prints nothing.** It prints nothing.
4. **`node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` exit 0.** All three exit 0 in
   attempt 2; `Verify: exit 0` is the line above.

## What is held

- `registered`: `calendly`, `http` and `slack` have no `oauth`, walked by the keys of the JSON.
- `connectors`: six fakes (code flow with `basic`, `body` twice and no `clientAuth`; client credentials with
  `basic` and `body`; with and without `extraParams`, `revoke` and scopes): authorize URL, token requests of
  the three grants, both revoke requests. A request the flow code refuses is held as `TypeError`.
- `readTokenAnswer`: 36 answers. `readOAuthQuery`: 23 queries and a text that is no URL.
- `oauthForward`, `finishOAuthFlow` and both in a row: the same 23 queries on the database, whether the state
  is left, and the request the gate saw. Besides: no host or a foreign host in the state's box, a repeated
  callback and finish, no session, another member, another tenant's host, each connector, five vendor answers.
- Body limit: the gate, the file stand-in, `callConnector` with `http`, a workflow step and a token request
  under its own policy: 262,144 bytes arrive whole, 262,145 are `body_too_large` and open no connection.
  The stand-in has no server: there the refused request leaves no call file.

## For later steps

- An `error` given directly to the finish as the vendor's own text (`access_denied`) is `oauth_vendor_error`;
  through the callback it is `oauth_access_denied`. Both are held.
- With a query of two `code`, two `state` or two `error`, `readOAuthQuery` is null; the hops hold `no query`.
- `requestShape` keeps every member of a request and a policy: a member that later steps set (not
  `undefined`) on these connectors' requests is a difference, as Q41.401 and Q41.414 ask.

Deviations:

- `.env.example` got `WRITE_GOLDEN=` with a comment, outside "Owns": the check `env-example` fails for a
  variable a test reads and that file does not name. It follows the other "tests only" switches there.
- The JSON holds the secrets' values besides their names. All are constants of the test, none is real.

Reuse (rule 14): no search; nothing generic was written. The tests use the existing helpers
(`oauth-fake.ts`, `createTestEgress`, `startTestServer`, `crmWorkspace`, `overrideFeatures`).

Skipped: none.

`autobuild/state.json` differs from the last commit; this step did not touch it.
