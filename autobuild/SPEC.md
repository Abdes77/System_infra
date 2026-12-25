# Spec of track TIMPVH: hosts and clients that belong to a customer

Some platforms give each customer an address of their own (Salesforce, Zoho CRM, Pipedrive's sign-in)
or a client id of their own (Salesforce, ServiceTitan), and two want their token requests in another form. This
track teaches the connector gate those cases. **It changes isolation and sign-in and has an
independent review of its own.**

The design is `docs/design/part-40-sources.md` (called "the design" here), part of `docs/design/part-40.md`. Step ids are
`TIMPVHS01` to `TIMPVHS09` with `S04a`, `S04b`, `S04c` and `S07b` (twelve steps; the outline below is the plan's, changed after its review). No migration, no online step. Branch
`claude/final-build-timpvh`. **Needs in `main`:** TIMPV1 and TINB2. Not TINT, which is paused (design 6.7). The chain rules are
`autobuild/CHAIN.md` with the differences of `autobuild/CHAIN_D.md`.

## Where the track starts

- The files: `packages/server/src/connectors/{registry,call,store}.ts` and `oauth/{flow,start,callback,refresh,revoke,store}.ts`. Read them all, `docs/DECISIONS.md` (TOAUS09) and the row "OAuth client credentials" of `docs/THREAT_MODEL.md` first.
- TINB2 changed `registry.ts` and `call.ts` (`readError`, `raw`); TINT's branch adds `retryAfterSeconds` to `call.ts` in one place. Added code stays away from that place.
- Hosts today are a constant or the `baseUrl` a person typed; OAuth connectors need constants. The secret box is sealed for the host and the settings (`boxOwner`).
- The design's section 6 is the contract of this track, with the changes of the next section.

## Changes to the design (plan review, round 1, 24 December 2026)

Where these lines and design section 6 differ, these win. Each is a decision line of the step that builds it.

- **The policy of an API call is the `api` host only** (6.1 said one or two hosts). A token request has a policy of its own: the one host `accountHosts().oauth`, never read
  back from the URL it is about to allow.
- **`label.seconds?: readonly string[]`** declares the listed second parts (Salesforce: `demo`, `develop`, `patch`, `sandbox`, `scratch`, `trailblaze`); `pattern` is for the first part only.
  The resulting host is checked by a fixed rule, whatever the pattern lets through. Capitals and `xn--` names are refused, never repaired; `--` inside a name passes.
- **OAuth URLs use `{oauth}`**; `{api}` only where the form names no `oauth` host of its own. No literal host with account hosts.
- **`defineConnector` also refuses:** the platform's client with a sign-in host whose name the tenant typed; `platformSecrets` with the `label` form or `fromSetting`; account hosts with `client_credentials` and the
  platform's client; a `platformSecrets` variable that is also the client's.
- **The state box** already holds the workspace's `host`. It gains `connector`, `apiHost` and `oauthHost`. `storeTokens` compares, under the row lock and before it opens the box, the connector and the `api` host of the row the
  request was built from, and refuses with an error of its own (`OAuthHostChangedError`).
- **A refresh takes client and hosts from the row read under its lease.** (6.2 relied on the lost lease alone.)
- **For a connector with `platformSecrets`, any text of a setting or an input that contains `{{` or `{secret:` is refused**, nested values and names included. The same rule holds for a vendor's cursor, which comes back as an input; its `}}` alone passes.
- **A connector with `platformSecrets` declares no secret a person types but its own client's id and secret** (added after the second review of S04b), so that nothing typed is in one map of the gate with a platform value: overlapping values are cleaned as one stretch, and
  its width would tell a guess. The platform's values are cleaned first, in a pass of their own. A value has 8 to 200 printable ASCII characters, else `oauth_not_configured`.
- **A stored row whose host no longer fits** answers with a named code: `secrets_unavailable` for a call, a refresh, a start and a revoke, `oauth_state_invalid` for a finish. A refresh
  whose connection was moved through an update has lost its lease: `oauth_refresh_busy`, as today.
- **Kept from the connector's code and the gate** (6.2) are the OAuth names without `oauthAccessToken`, and the two values of a connection's own client.
- A scope of a token answer that repeats a secret, plain or encoded, the refresh token the request sent and the connector's platform values included, is dropped before it is stored; an `error` that repeats one becomes `oauth_vendor_error`.
- With `defaultLifetimeSeconds` no token is stored without an end, and a useless `expires_in` takes the default. Connectors without it stay as they are.
- `bad_answer` from a vendor's error body chooses no code in the import runner: the status decides.

## Requirements

- **Q40.220 Account hosts.** `connectors/account.ts` and the third form of `ConnectorDef.hosts`, design 6.1: `accountHosts`, `hostOf`, `policyFor`, all refusals of `defineConnector`, exact hosts only.
- **Q40.221 OAuth on account hosts.** `{api}` and `{oauth}` in the OAuth URLs, filled at start, finish, refresh and revoke; the platform's client secret goes to no other host.
- **Q40.222 The host sealed in the state.** A connection whose host changed between start and finish is refused with `oauth_state_invalid`; no token call is made. One whose host changes during the exchange or a refresh is refused by `storeTokens` under the row lock (design 6.1); no token is stored.
- **Q40.223 A moved connection.** A changed account setting drops the tokens and asks for the secrets again, as a changed `baseUrl` does; `openTokens` compares with `hostOf`.
- **Q40.224 A client per connection.** `ConnectorOAuth.client: 'connection'`, design 6.2, with the drop of the access token when either secret changes, and of the `integration_oauth` row with its lease and its failure, also while a refresh is running; both values are kept from the gate and the connector's code like the refresh token and cleaned from answers; the job `packages/server/src/jobs/connections-oauth-refresh.ts` leaves such connectors out; allowed together with account hosts, and then the customer's client secret goes to that customer's own host only.
- **Q40.225 Platform values for the gate.** `platformSecrets`, design 6.3; never in an answer, a log, a call record or the connector's own code.
- **Q40.226 JSON token requests and lifetimes.** `tokenBody` and `defaultLifetimeSeconds`, design 6.4, also for a token that came without a refresh token.
- **Q40.227 Operations for one caller.** `ConnectorOperation.sources`, design 6.5, set to `['import']` on every `import_*` operation in `main`; `connections.types` leaves them out. In `intake/sources/run.ts` a failed call whose `readError` (TINB2) gives `{ error: SourceErrorCode }` is mapped to that code: some vendors tell "limit reached" from "not allowed" only in the body.
- **Q40.228 Nothing else moves.** Every existing connector and every existing test passes unchanged; the shape of `connections.types` and of the staff list is the same (`packages/server/src/procedures/connections.ts` and `packages/server-admin/src/procedures/connector-types.ts` learn the third form of hosts).
- **Q40.229 Attack cases.** In `packages/server/test/connectors/account.test.ts` and `account-oauth.test.ts`, and those of two tenants and of a row changed in the database in `packages/server/test/isolation/account-hosts.test.ts`, which K1 runs: labels with a dot, a slash, `@`, `#`, a port, an encoded or full-width dot, punycode, capitals, an empty and a 64-character name; a choice outside the list and `__proto__`; a row changed in the database only; two tenants with one vendor account; a swap of host or client during start, finish and refresh; the host changed between the token answer and its storing; a wrong client secret corrected within 15 minutes; a `clientSecret` echoed in an answer or named in a request as `{{secret:clientSecret}}`; a platform value with the name of a declared secret; a setting that does not move the host (`tenantId`) and keeps the tokens; a connector defined with a wildcard, a bare domain or a missing setting.
- **Q40.230 Documents.** `docs/HOWTO.md` ("Add a connector whose host belongs to the customer"), `docs/THREAT_MODEL.md`, `docs/ARCHITECTURE.md`, `docs/DECISIONS.md` (one line per member added; TOAUS09's rest closed for clients per connection, and that TINT2 finds it built).

## KPIs of this track

| KPI | Target | How it is measured |
| --- | --- | --- |
| K1 isolation leaks | 0 | `pnpm kpi:k1 --gate` |
| K2 permission matrix | 100 % | `pnpm kpi:k2 --gate` |
| Hosts reached outside a connector's constants | 0 over the cases of Q40.229 and 5,000 generated settings (seeded) | `pnpm test packages/server/test/connectors` |
| K6 bundle | not worse | `pnpm kpi:k6 --gate` |

## What changes for people using the app

Nothing. No connector uses the new members until TIMPVO, TIMPVT, TIMPVS and TIMPVZ.

## Frozen clauses changed

None.

## Out of scope

- The vendors themselves.
- A host from a vendor's answer (S8).
- The code flow with a client per customer.
- Any screen (builder rule 16).

## Decisions taken by default

- The host is chosen by a setting before the sign-in, not read from the token answer (S8).
- TINT is not waited for; it keeps both sides when it merges `main`.

## Screens for later

None of its own; the fields for the account name and the data centre belong to TIMPVS and TIMPVZ.

## Step outline

The plan is `autobuild/plan.json`; this table follows it. "Independent" means an agent that did not see the work.

| Step | Title | Kind | Build | Review | Needs | Covers |
| --- | --- | --- | --- | --- | --- | --- |
| TIMPVHS01 | What is there: today pinned, fixtures, the list of 67 cases | test | opus, high | opus, high | - | Q40.228, Q40.229 |
| TIMPVHS02 | Account hosts | build | opus, high | opus, high, independent | S01 | Q40.220, Q40.223, Q40.228, Q40.229 |
| TIMPVHS03 | OAuth on account hosts | build | opus, high | opus, high, independent | S02 | Q40.221 to Q40.223, Q40.229 |
| TIMPVHS04a | A client per connection | build | opus, high | opus, high, independent | S03 | Q40.224, Q40.229 |
| TIMPVHS04b | Platform values for the gate | build | opus, high | opus, high, independent | S04a | Q40.225, Q40.229 |
| TIMPVHS05 | JSON token requests, lifetimes | build | sonnet, medium | opus, high | S04b | Q40.226 |
| TIMPVHS04c | Repairs: the platform's value beside what a tenant types | build | opus, high | opus, high, independent | S05 | Q40.225, Q40.229 |
| TIMPVHS06 | Operations for one caller, the runner's error | build | sonnet, medium | opus, high | S04c | Q40.227, Q40.228 |
| TIMPVHS07 | Hardening: mutants, generated settings, repairs | harden | opus, high | opus, high | S02 to S06 | Q40.220 to Q40.229 |
| TIMPVHS07b | Repairs from the independent review | harden | opus, high | opus, high | S07 | Q40.220 to Q40.229 |
| TIMPVHS08 | Acceptance | accept | sonnet, medium | opus, high | S07b | Q40.228, Q40.229 |
| TIMPVHS09 | Documents | accept | sonnet, medium | opus, high | S08 | Q40.230 |

Order: as in the table (S04c after S05, because S05 was being built when its review came in), one at a time: S02 to S06 share `registry.ts`, `call.ts` and the OAuth files.

- **The attack cases are not written failing first.** No red state is committed between steps, so each case lands, green, in the step that makes it pass; S01 lists them as data and every gate asks for
  a passing test per case id.
- **The independent review of the whole (isolation and sign-in)** is not a step of the plan: the track session starts it on Fable at high as a read-only agent when S06 has closed
  (`autobuild/reviews/TIMPVH-fable-brief.md`). S07b repairs what it finds, S08 asks for its verdict.
- **Acceptance** runs the suites `check:selftest`, `frozen:reviewed`, `e2e-gate:reviewed`, `kpi:k1`, `kpi:k2` and K6, and one full `pnpm verify` in place of the suite `verify`, which stops at 1,000 s.
