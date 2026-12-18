# TOAUS12 · Documents: how to add an OAuth connector, what was built, how to run it

## Outcome

The documents describe what TOAU built, as added sections and lines only (what other tracks wrote
is not rewritten; `autobuild/CHAIN.md` rule 4), with one sanctioned change: the line of
`docs/HOWTO.md` "Add a connector" that says "OAuth is not supported" (`docs/design/part-37.md` M2
names this change; Q37.60).

- `docs/HOWTO.md`: in "Add a connector", replace "OAuth is not supported." with a pointer to the
  new section; add `## Add a connector with OAuth`: the `oauth` member and every field
  (`flow`, `authorizeUrl`, `tokenUrl`, `scopes`, `clientIdEnv`, `clientSecretEnv`, `extraParams`,
  `revokeUrl`, `clientAuth`), the fixed-host rule, the reserved secret names, how an operation
  sends `Bearer {{secret:oauthAccessToken}}`, the environment variables
  `OAUTH_<VENDOR>_CLIENT_ID` and `_CLIENT_SECRET` (names in `.env.example`, values never in the
  repository), the one redirect URL to register at the vendor
  (`https://<platformAppHost()>/api/connections/oauth/callback`; in production
  `app.<APP_DOMAIN>`), the rule that a connector with `oauth` is usable only when
  `connectors.oauth` and its own feature are on, that client-credentials connectors use the
  platform's app (one choosing the vendor account by a tenant setting needs its own review), and
  how to test with the fake vendor
  (`packages/server/test/connectors/oauth-fake.ts`, `defineFakeOAuthConnector`).
- `docs/ARCHITECTURE.md`: a section `## OAuth connections (track TOAU)`: the flow end to end
  (start → vendor → callback on the app host (peek) → finish on the tenant host under the
  starter's session (take, exchange) → tokens in the box → refresh before a call and on the
  schedule → revoke on remove), the tables (tenant 3740, platform 3741 and its three functions `oauth_state_put`, `oauth_state_peek`, `oauth_state_take`), where the
  tokens live and where they never go, the lease, the procedures in one table (feature, grant,
  effect, input → output), the two routes, the job, the notification kind, and the interfaces TSCH2
  and TINT2 rely on, exported from `packages/server/src/connectors/index.ts`: `ConnectorDef.oauth`,
  `oauthUsable`, `startOAuthFlow`, `readOAuthStatus`, `refreshConnection`.
- `docs/RUNBOOK.md`: `## Connections: an OAuth refresh failed` (what the administrators get, how to
  read `connections.oauth.status`, connect again with `connections.oauth.start`, the vendor app's
  client id and secret variables, the schedule `connections.oauth.refresh`), and one line that
  deleting a tenant removes its `platform.oauth_states` rows.
- `.env.example`: a commented block naming the pattern `# OAUTH_<VENDOR>_CLIENT_ID=` and
  `# OAUTH_<VENDOR>_CLIENT_SECRET=` with one line on where the values come from; no value.
- `docs/BUILD_REPORT.md`: `## Final build, track TOAU` in the shape of "Final build, track TINB":
  what was built, the readings of TOAUS11 from `autobuild/reports/TOAUS11.md` when it exists
  (else each reading written as "not measured"), what is not verified
  (no real vendor: only the fake), the reviews done on Opus with Fable owed.
- `autobuild/UI_DEFERRED.md` (this brief names it), under "Screens deferred until the owner's
  mockups", the row of "Screens for later" of `autobuild/SPEC.md`: `| TOAU | TOAUS04 | On a
  connection: "Connect with <vendor>", status, expiry, reconnect after a failure |
  connections.oauth.start, connections.oauth.status |`.
- `THIRD_PARTY.md`: complete — one row per file ported from the owner's repository in TOAUS02
  (compare with the files whose header or report says "ported"); none when the report of TOAUS02
  says they were written fresh.
- `docs/HUMAN_TODO.md`: add nothing (no vendor's OAuth app is needed by this track; TSCH2 and TINT2
  add theirs); check only that every open finding of the track has its item.

## Read

- `autobuild/SPEC.md` "Screens for later", Q37.60, Q37.67
- `autobuild/reports/TOAUS*.md` (their `Deviations:` and `Skipped:`), `autobuild/reports/TOAUS11.md` (readings, when it exists)
- `docs/HOWTO.md` "Add a connector" (lines 361–377); the headings of `docs/ARCHITECTURE.md`, `docs/RUNBOOK.md`, `docs/BUILD_REPORT.md` (`grep -n '^## '`) and `## Final build, track TINB` as the model
- `packages/server/src/connectors/registry.ts` (`ConnectorOAuth`), `packages/api-contract/src/contract/connections.ts` (`oauth`)

## Owns

- Added lines in `docs/ARCHITECTURE.md`, `docs/RUNBOOK.md`, `docs/BUILD_REPORT.md`, `autobuild/UI_DEFERRED.md`, `THIRD_PARTY.md`, `.env.example`; the new section and the one changed line of `docs/HOWTO.md`

## Do not change

- The paths under `protect` (code, tests, tools, templates, apps; every frozen file).

## Done when

- `pnpm verify` exits 0
- `docs/HOWTO.md` no longer says "OAuth is not supported" and has `## Add a connector with OAuth`
- `docs/BUILD_REPORT.md` has `## Final build, track TOAU`; `docs/ARCHITECTURE.md` has `## OAuth connections (track TOAU)`
- `autobuild/UI_DEFERRED.md` has the row starting `| TOAU | TOAUS04 |`; `docs/RUNBOOK.md` has `## Connections: an OAuth refresh failed`; `.env.example` names the `OAUTH_` pattern
- `node tools/checks/report.mjs --extras`, `node tools/checks/owner-docs.mjs`, `node tools/checks/findings.mjs --report`, `node tools/checks/env-example.mjs` and `pnpm check:licences` exit 0
- `git diff --numstat HEAD -- docs/ARCHITECTURE.md docs/RUNBOOK.md docs/HUMAN_TODO.md docs/BUILD_REPORT.md` shows 0 deleted lines

## Out of scope

- Any code; the track's pull request (the closing of the track session).

## For the reviewer

Check each document against the code (names, codes, paths, variables), that nothing another
track wrote was rewritten, that no secret value is in `.env.example` or a document, and that the
UI_DEFERRED row matches the spec. Flag as MUST any description of a duplicate of code main
already has (builder rule 15).
