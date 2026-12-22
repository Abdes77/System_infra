# TADHS02 · Golden tests of every sign-in and of the body limit, before any change

## Outcome

What the sign-in code and the body limit do today is pinned, byte for byte, on unchanged code. Every
later step runs these tests; the JSON never changes after this step.

## Read

- packages/server/src/connectors/oauth/flow.ts, callback.ts, start.ts (all), pkce.ts, state.ts, redirect.ts
- packages/server/src/connectors/registry.ts: `ConnectorOAuth`, `checkOAuth`
- packages/server/test/connectors/oauth-fake.ts (all); oauth.test.ts lines 1 to 335 (world, grants,
  callback and finish helpers); oauth-flow.test.ts lines 1 to 110; support.ts
- packages/egress/src/request.ts: `MAX_BODY_BYTES` and `request`; packages/egress/test/request.test.ts
  lines 198 to 214 (today's body test); packages/server/src/adapters/egress.ts (`MAX_BODY`)
- packages/server/test/workflows/connector-step.test.ts: its helpers (a workflow step that calls out)
- docs/HOWTO.md, "Write a test that runs beside the whole suite"

## Owns

- packages/server/test/connectors/oauth-golden.test.ts, oauth-golden.json, body-limit.test.ts (new)
- packages/egress/test/body-limit.test.ts (new)
- docs/DECISIONS.md: one line per choice, `- TADHS02: <choice and why>`, at the very end under `## Final build, track TADH`
  (add the heading if missing); older lines are not touched

## Do not change

- packages/server/src/**, packages/egress/src/**: the point of the step is that they are untouched.
- Every existing test and `oauth-fake.ts`.

## The contract (autobuild/SPEC.md, word for word)

> **Q41.401 Existing connectors stay byte for byte the same.** A golden test, written and committed
> **before** any edit of `flow.ts` or `callback.ts`, records for every connector registered on
> `main` with an `oauth` member, and for the fake vendors of `oauth-fake.ts` (code flow with
> `clientAuth` `basic` and `body`, client credentials): the authorize URL as text; the token,
> refresh and revoke requests (method, URL, headers, body bytes, names of the secrets, policy); the
> read token answer; and the result of `readOAuthQuery`, `oauthForward` and `finishOAuthFlow` for
> valid, wrong and repeated parameters. That includes a callback with an extra `auth_code`, which
> is ignored today and stays ignored. File `packages/server/test/connectors/oauth-golden.test.ts`,
> values in `oauth-golden.json`, with fixed clock, state and verifier. The JSON never changes after
> that step. Every later step of this track runs the test.

From Q41.414: "Without the member everything is as today, proven by a test written first: 262,144 bytes
pass, 262,145 are `body_too_large`, for the gate, the stand-in, a connector call, a workflow request and
an OAuth request."

Settled here:

- **No connector on `main` has an `oauth` member** (`http`, `slack`, `calendly` have none), so the
  golden connectors are fakes of `defineFakeOAuthConnector` with keys of this file only: code flow with
  `clientAuth` `basic`, code flow with `body`, client credentials; with and without `extraParams`, with
  and without `revoke`. Also record that `http`, `slack` and `calendly` have no `oauth`, by key: the
  test walks the keys in the JSON, never `connectorTypes()`, because TADHS05 adds five connectors.
- `readOAuthQuery` is recorded as `null` or as its members `state`, `code` and `error` only, picked by
  name: Q41.403 may add a member for `auth_code` later without a difference here.
- Fixed clock, verifier and states. `oauthForward` and `finishOAuthFlow` run against the database with
  the state rows of this file (delete them by hash before and after; tenant ids and hosts are replaced
  by placeholders before comparing). The finish's outcome is recorded, and the token request that the
  gate saw.
- Cases of the query and of both hops, at least: valid; no code; two codes; two states; no state; a
  state of another shape; an unknown state; `error`; two errors; code and error; a code of 2,049
  characters; a code with a control character; the finish repeated; and with an extra `auth_code` beside
  `code`, two `auth_code`, `auth_code` alone.
- `readTokenAnswer`: valid with and without refresh token, `expires_in` as text, missing and bad;
  `scope` with commas; an `error` body with status 200 and 400; a body that is not JSON; the shape
  `{ "code": 0, "data": { "access_token": "x" } }`, which is `oauth_bad_answer` today and stays so for
  these connectors.
- `oauth-golden.json` is written once by the test under an explicit environment switch
  (`WRITE_GOLDEN=1`), sorted and formatted by biome; without the switch the test only compares, and a
  missing entry fails. No real secret in it: the fakes' values are constants of the test.
- `body-limit.test.ts`: both sides of the limit, as string and as bytes and with a two-byte character
  at the border; egress: the gate; server: the file stand-in (`FAKE_EGRESS_DIR` in a temporary folder),
  `callConnector` with the `http` connector, a workflow connector step, and the request `tokenRequest`
  builds with an oversized code sent under its own policy. A refused request reaches no server.

## Verify on this machine

`pg_ctlcluster 16 main start` first. The gate does not run `pnpm verify` (about 20 minutes on these 4
CPUs, over its 1,000 s limit; `autobuild/CHAIN_C.md`, difference 8). **You run it once, in full, when your
work is complete**, as a background command with a timeout of 3,600,000 ms:
`mkdir -p .tmp; pnpm verify > .tmp/verify-TADHS02.log 2>&1; echo "exit $?" >> .tmp/verify-TADHS02.log`.
Wait with foreground commands under ten minutes until the log's last line starts with `exit`. Only when it
is `exit 0`, write the line `Verify: exit 0` (alone on its line) into your report; the gate reads both.
A failing test this step can have caused is repaired in the code. One in a file this step cannot
touch, which passes when run alone, is named in the report and the full run is repeated.
Known cause: `packages/server/test/limits/import-start.test.ts` fails on a fresh `erp_test` (the plan row
`records.csv` is missing). After a rebuild run `pnpm test tools/seed/platform.test.ts` once before any other test; when that file fails
for this reason, seed and repeat the run. No limit raised, no test loosened, no skip, no retry. Leave no
process of yours running.

**For the reviewer** (a fresh agent, Opus at high). Read the step's diff against this brief. If you changed something, run
every command of "Done when" and `pnpm test` for the packages you touched, and write
`Verify: not run, <the commands you ran>` into `autobuild/reports/TADHS02.review.md`. **If you changed
`packages/egress`, `packages/db` or `packages/config`**, or `.tmp/verify-TADHS02.log` does not end with
`exit 0` (a replaced machine), run the full `pnpm verify` as above into the same log and write
`Verify: exit 0`. If you changed nothing: `Verify: not run, nothing changed`. The golden JSON never changes.
List each changed file under `packages/*/test/contract/` or `docs/contracts/` by full path.

## Done when

- the golden test passes, and fails when one value of the
  JSON is changed by hand (try it, undo it, say so in the report)
- `pnpm test packages/server/test/connectors packages/server/test/adapters packages/egress` passes
- `git status --porcelain -- packages/server/src packages/egress/src` prints nothing
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` exit 0; `Verify: exit 0` in the report

## Out of scope

- Any change of product code (TADHS03 on). This is a tests-first step whose tests are green at once, so
  the full verify applies to it.
