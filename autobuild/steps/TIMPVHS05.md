# TIMPVHS05 · Token requests as JSON, and the lifetime a vendor does not name

## Outcome

A connector can say that its vendor wants token requests as JSON, and how long a token lives when the vendor's answer names no time. Every existing sign-in
sends the same bytes as before.

## Read

- docs/design/part-40-sources.md 6.4; autobuild/reports/TIMPVHS04a.md; packages/server/test/connectors/account-cases.ts (B01 to B07), account-support.ts
- packages/server/src/connectors/oauth/flow.ts, dialects.ts, callback.ts, refresh.ts, revoke.ts; registry.ts (`checkOAuth`); jobs/connections-oauth-refresh.ts
- the rows on token requests and lifetimes of autobuild/reviews/TIMPVH-vendor-facts.md (Notion: JSON with Basic, all three; Salesforce: no `expires_in`)

## Owns

- packages/server/src/connectors/oauth/flow.ts, callback.ts, refresh.ts; registry.ts (the two members and their checks), index.ts; revoke.ts (its header comment only: the token may travel in a JSON body)
- packages/server/test/connectors/oauth-token-body.test.ts (new); docs/DECISIONS.md: `- TIMPVHS05: ...`

## Do not change

Every existing test and `oauth-golden.json`, the test files of S01 to S04b, `oauth/dialects.ts`, advertising (managers.ts calls `tokenRequest` and `readTokenAnswer` and
must compile and behave as before).

## Interfaces

- `tokenBody?: 'form' | 'json'` on both OAuth types, default `form`; for token, refresh and revoke. JSON sends the same members as the form, as one object of texts, with
  `content-type: application/json`. With `clientAuth: 'basic'` the client stays in the header and is not in the body; with `body` it is in the body, handed over as the form
  does it today. One JSON post serves this and the TikTok dialect. The policy rule of S03 holds for both bodies.
- A connector whose dialect makes its own token request (`token: 'tiktok'`) keeps it; `tokenBody` together with one is refused.
  The table names `tiktok_ads` only, which is registered, and a repeated key is refused first (registry.ts, `duplicate key`): B07 defines it after `vi.resetModules()` with registry.ts imported alone, and asserts the message.
- `defaultLifetimeSeconds?`: a whole number from 300 to 31,536,000, else refused. Taken when the answer names no lifetime, with or without a refresh token. Without the
  member nothing changes, also where that is wrong (Q40.228): 3,600 s with a refresh token, no end without one, and a useless `expires_in` stays `oauth_bad_answer` (`oauth-golden.json` pins it); S09 writes it down.
  **With the member no token is ever stored without an end:** also for a refresh answer that names neither a lifetime nor a new refresh token (else the connection is never renewed again), and an `expires_in` that is
  there but is no lifetime (0, negative, a fraction, other text, too large) takes the default too: the vendor may have rotated the refresh token already, and refusing the answer would lose the connection. It reaches `readTokenAnswer` as one added optional argument, the fifth, after the dialect,
  **from the finish and from the refresh**. It is an object with the one member `defaultLifetimeSeconds`: the open branch `claude/chain-f-repairs-7` adds an object of its own (`TokenAnswerContext`) at the same place, and so the two become one. `tokenRequest(def, client, grant)` and `readTokenAnswer(res, now, scopes)` keep working as advertising calls them.
- **The code flow without a refresh token** (B06): such a token now has an end and nobody can renew it. Wanted: calls use it until 60 seconds before its end; the job marks the
  connection `oauth_no_refresh_token` up to an hour earlier, as it does today for a vendor that names a lifetime. So the member is not for a vendor whose tokens never end:
  write that at the member and as a decision line.

**Fixtures** (`account-support.ts`, as built): `TOKEN_PATHS.json` of the vendor (`/json/token`, `/json/revoke`) takes JSON with text members only, and `TOKEN_PATHS.form` a form only;
`startAccountVendor({ clientAuth })` accepts just the one proof. `vendor.requests` has the headers and the body as sent. `vendor.mode.expiresIn = null` leaves the lifetime out,
`vendor.mode.refreshTokens = false` the refresh token.

Each case is one or more tests whose title starts with its id and a colon, for example `H03: a name with a dot`. B01 runs one built-in connector of the code flow and, since no built-in one has `client_credentials`, one of the test's own without the new members. B05 also has a refresh with a rotated refresh token and `expires_in: 0`: both new tokens are
stored with the default (this brief wins over the case list). B06 also has the code flow whose refresh answer names neither a lifetime nor a refresh token (a token address of the test's own, answered by the vendor's `other`): it gets the default, and is asked for again after it. B06 proves with the stored `expires_at` that a `client_credentials` token is asked for again after the time, and for
the code flow that a call still works after the job marked the connection.

## Gate note

The gate runs this step's own checks and `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`.

- **One full `pnpm verify`, last and alone**, in the background (`pg_ctlcluster 16 main start` first). It took 47 minutes in S02 and S03: set the command's own time limit well above that, and wait for
  its end. Then `cp .tmp/verify/vitest.json .tmp/timpvh-verify-TIMPVHS05.json`, and only after exit 0 the line `Verify: exit 0` (exactly, alone) in
  `autobuild/reports/TIMPVHS05.md`, seconds and test counts on the next line. The gate compares times: a file under `packages` changed
  after the run began means a new run.
- If a test outside this track fails, run its file alone; if it passes, run the full verify once more and name both runs. If it fails again:
  `STATUS: BLOCKED` with the evidence. Never change or skip it.
- **Reviewer:** never a full run. With a change, the step's tests and the three `--only` phases; the full run of the acceptance step closes.
- Type check of the new tests (`pnpm typecheck` reads only `src`), from the repository root:
  ```
  printf '%s' '{"extends":"../tsconfig.base.json","compilerOptions":{"types":["node"]},"files":["../packages/server/test/connectors/oauth-token-body.test.ts"]}' > .tmp/timpvh-ts.json
  pnpm exec tsc --noEmit -p .tmp/timpvh-ts.json
  ```
  A new test never imports `procedures/support.ts`, `inbox/support.ts`, `isolation/world.ts` or a `tools/*.mjs`: they fail this check. Use
  `account-support.ts` and `src/testing.ts`. A helper that is missing there goes into your own test file.
- New test files hold no `.skip`, `.only`, `.todo`, `.fails`. No existing test file changes. Leave no process running that you started.

## Done when

- B01 to B07 have passing tests; all earlier cases still pass
- `oauth-golden.test.ts`, `oauth-tiktok.test.ts` and every other existing test pass unchanged, the advertising transport included
- the type check above exits 0
- `- TIMPVHS05:` lines: the bounds of the lifetime, a useless `expires_in` with and without the member, the dialect's precedence, the code flow without a refresh token
- the three phases and one full verify

## Review

Opus at high, by an agent that did not see the work. It compares the JSON body with the design byte by byte, and checks that no secret of a JSON body reaches a
record or a log.

## Out of scope

Any vendor; another body form; the lifetime of a refresh token.
