# Spec of track TIMPVH: hosts and clients that belong to a customer

Some platforms give each customer an address of their own (Salesforce, Zoho CRM, Pipedrive's sign-in)
or a client id of their own (Salesforce, ServiceTitan), and two want their token requests in another form. This
track teaches the connector gate those cases. **It changes isolation and sign-in and has an
independent review of its own.**

The design is `docs/design/part-40-sources.md` (called "the design" here), part of `docs/design/part-40.md`. Step ids are
`TIMPVHS01` to `TIMPVHS08`. No migration, no online step. Branch
`claude/final-build-timpvh`. **Needs in `main`:** TIMPV1 and TINB2. Not TINT, which is paused (design 6.7). The chain rules are
`autobuild/CHAIN.md` with the differences of `autobuild/CHAIN_D.md`.

## Where the track starts

- The files: `packages/server/src/connectors/{registry,call,store}.ts` and `oauth/{flow,start,callback,refresh,revoke,store}.ts`. Read them all, `docs/DECISIONS.md` (TOAUS09) and the row "OAuth client credentials" of `docs/THREAT_MODEL.md` first.
- TINB2 changed `registry.ts` and `call.ts` (`readError`, `raw`); TINT's branch adds `retryAfterSeconds` to `call.ts` in one place. Added code stays away from that place.
- Hosts today are a constant or the `baseUrl` a person typed; OAuth connectors need constants. The secret box is sealed for the host and the settings (`boxOwner`).
- The design's section 6 is the contract of this track.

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
- **Q40.229 Attack cases.** In `packages/server/test/connectors/account.test.ts` and `account-oauth.test.ts`: labels with a dot, a slash, `@`, `#`, a port, an encoded or full-width dot, punycode, capitals, an empty and a 64-character name; a choice outside the list and `__proto__`; a row changed in the database only; two tenants with one vendor account; a swap of host or client during start, finish and refresh; the host changed between the token answer and its storing; a wrong client secret corrected within 15 minutes; a `clientSecret` echoed in an answer or named in a request as `{{secret:clientSecret}}`; a platform value with the name of a declared secret; a setting that does not move the host (`tenantId`) and keeps the tokens; a connector defined with a wildcard, a bare domain or a missing setting.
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

Tier and effort are suggestions. "Independent" means an agent that did not see the work; where the
house rule asks for Fable, the line goes to `autobuild/FABLE_OWED.md`. The gates follow
`autobuild/CHAIN_D.md`.

| Step | Title | Kind | Produces | Build | Review | Covers |
| --- | --- | --- | --- | --- | --- | --- |
| TIMPVHS01 | What is there; the cases first | test | The reading of the nine files; the attack cases of Q40.229 against made-up connectors, failing | opus, high | opus, high | Q40.229 |
| TIMPVHS02 | Account hosts | build | `account.ts`, `registry.ts`, `store.ts`, `call.ts` | opus, high | opus, high, independent | Q40.220, Q40.223 |
| TIMPVHS03 | OAuth on account hosts | build | `oauth/*` with the state rule | opus, high | opus, high, independent | Q40.221, Q40.222 |
| TIMPVHS04 | A client per connection, platform values | build | `flow.ts`, `refresh.ts`, `store.ts`, `call.ts` | opus, high | opus, high, independent | Q40.224, Q40.225 |
| TIMPVHS05 | Token bodies, lifetimes, operations for one caller | build | `flow.ts`, `registry.ts`, `call.ts`, the `import_*` operations in `main` | opus, high | opus, high | Q40.226, Q40.227 |
| TIMPVHS06 | Independent review of the whole | harden | A reader of design 6.6 who saw none of the work; repairs with a test each | opus, high | fable, high, independent (isolation and sign-in) | Q40.220 to Q40.229 |
| TIMPVHS07 | Acceptance | accept | `pnpm accept:run --only verify,check:selftest,frozen:reviewed,kpi:k1,kpi:k2 --strict` | sonnet, medium | opus, medium | Q40.228, all |
| TIMPVHS08 | Documents | docs | Q40.230 | sonnet, medium | sonnet, medium | Q40.230 |

Order: as numbered.
