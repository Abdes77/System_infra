# TIMPVHS01 · What is there: today pinned, the fixtures and the list of attack cases

## Outcome

The later steps know what exists, have fixtures that can prove every attack of Q40.229, and a test that holds today's behaviour of the
connectors of `main`. You write tests and helpers only. **A red state is never committed**, and a case is never skipped, weakened or marked
as expected to fail: each case lands, green, in the step that makes it pass. Here the cases are written down as data.

## Read

- autobuild/SPEC.md; docs/design/part-40-sources.md section 6
- packages/server/src/connectors/registry.ts, call.ts, store.ts; oauth/flow.ts, refresh.ts, store.ts; the start and the finish only as far as the
  fixtures need them
- packages/server/test/connectors/oauth-fake.ts, support.ts; packages/server/src/testing.ts (`seedTenant`, `signInAs`, `testApp`)
- of oauth-golden, oauth-store and oauth-refresh.test.ts only the titles: `grep -nE "^\s*(it|describe)(\.each)?\(" <file>`
- the table "Existing tests that already cover a case" of autobuild/reviews/TIMPVH-security-reading.md

## Owns

- packages/server/test/connectors/account-cases.ts, account-support.ts, account-today.test.ts, account-today.json (new)
- autobuild/reports/TIMPVHS01.md; docs/DECISIONS.md: the new section `## Final build, track TIMPVH` at its end, with lines `- TIMPVHS01: ...` (the
  choice above; `fable` is not in the plan's models, the review it owes runs beside S07; a sonnet step that failed once runs on sonnet at high)

## Do not change

All of `packages/*/src`, every existing test and helper. What `oauth-fake.ts` lacks is wrapped in `account-support.ts`.

## Interfaces

`account-cases.ts` exports `ACCOUNT_CASES: readonly { id: string; step: string; text: string }[]`, plain data, all 67 ids:

- **S02.** H01 each choice gives its listed hosts; the policy is the `api` host only, port 443. H02 a good name gives name plus ending; the fixed
  `oauth` host; none means `api`. H03 a dot in a name, except a listed second part. H04 slash, backslash. H05 `@`, `#`, `?`. H06 a port, a trailing dot.
  H07 `%2e`, U+FF0E, U+3002, U+00AD. H08 punycode, letters outside ASCII. H09 capitals, white space, tab, line break, control characters, `_`,
  `{{secret:`, a hyphen first or last. H10 empty and 64 characters refused, 63 accepted, a host over 253 refused. H11 a choice outside the list,
  `__proto__`, `constructor`, `toString`. H12 refused definitions: a wildcard, a bare domain, a missing setting, one not required. H13 both or neither
  of `choices` and `label`, options that differ from the keys, equal `api` hosts, a host that is no full name, a pattern that is too wide. H14
  (isolation) a row changed only in the database, also to a name that is none, with and without a secret box: `secrets_unavailable`, nothing sent. H15
  a changed account setting asks for the secrets again. H16 `tenantId` keeps them. H17 a host of the platform itself refused for `api` and `oauth`
  under `settings.<setting>`. H18 `connections.types` and the staff list show `{ fixed }`. H19 5,000 generated settings (seeded), pattern `.*`: 0 hosts
  outside. H20 a blocked host refused at create. H21 an API call to the `oauth` host, or a redirect to it: not sent.
- **S03.** O01 `{oauth}` is the whole host or the definition is refused. O02 start and finish go to the connection's hosts, the platform's client secret
  to no other. O03 so do refresh and revoke. O04 the host changed between start and finish: `oauth_state_invalid`, no token call. O05 between the token
  answer and its storing: the same, nothing stored. O06 during a refresh: nothing stored, the lease given back, the job does not throw. O07
  (isolation) a row changed only in the database after the sign-in: `secrets_unavailable`. O08 (isolation) two tenants, one vendor account: neither
  reaches the other's token, state or lease. O09 a moved connection loses tokens and OAuth row, `tenantId` keeps them. O10 5,000 generated settings
  over the four requests: 0 hosts outside. O11 refused definitions: the platform's client at a host the tenant named; `client_credentials` on account
  hosts with it. O12 a connection removed and made again under its id with another connector between start and finish: the second vendor gets nothing.
- **S04a.** K01 refused mixes. K02 each connection signs in with its own client. K03 the customer's secret reaches that customer's host only, `label` and
  `choices`. K04 a missing or blank value: `oauth_not_configured`, no call, no lease, no audit or outbox row. K05 giving or clearing a value drops token
  and OAuth row. K06 a wrong secret corrected within 15 minutes. K07 a client changed while a refresh runs, and between its read and its claim. K08
  either value echoed in an answer. K09 `{{secret:clientSecret}}` and `{{secret:clientId}}` in a request. K10 the connector's code never sees a kept
  value. K11 the job leaves them out. K12 (isolation) two tenants, one account name, two clients and then one: no shared token or lease. K13 a token
  answer that repeats a secret in `scope`.
- **S04b.** V01 a platform value reaches the gate and no answer, log, record or list. V02 missing: `oauth_not_configured` before a refresh; the
  connector's code never sees it. V03 refused definitions. V04 a setting that holds `{{secret:`. V05 an input that holds it, nested and in names. V06
  a connector without platform values is as today.
- **S05.** B01 without the members nothing changes. B02 a JSON token request. B03 with `basic`. B04 refresh and revoke. B05 the default lifetime with a
  refresh token; a named one wins. B06 without one, both flows. B07 bad values refused.
- **S06.** P01 a caller not listed: `invalid_input`, nothing sent, no refresh. P02 a listed one. P03 every `import_*` lists exactly `['import']`. P04
  `connections.types` leaves them out, the staff list shows them. P05 refused definitions. P06 the runner takes `{ error }` of `readError`. P07 anything
  else: today's code. P08 the rows of data sources, which also call with `import`, open none of them.

`account-support.ts`, each used once in `account-today.test.ts`:

1. a fake vendor on `startFakeVendor` for several hosts, `oauth` host other than `api` host, recording every host, path and the names of secrets that came;
2. a hold on the token answer (`hold()`, `release()`), no sleeps;
3. a stop between a caller's first read and its claim of the lease (a wrapper of `TenantDb` that waits before its first write);
4. several clients on one vendor, each token remembered with the client it was given to;
5. a token and revoke address that takes JSON (`oauth-fake.ts` answers 400 to it);
6. a type-clean workspace on `src/testing.ts` with the connector features on, a signed-in owner, `connections.*` calls, `connections.types` included, and a
   change of a row as the migrator; two workspaces at once;
7. the hostile names, and `settingsFrom(seed, n)` mixing good, hostile and random values, naming its seed at a failure.

`account-today.test.ts` with its JSON: per connector hosts, policy, the entries of `connections.types` and of the staff list; what an update keeps or
drops. **It walks the keys of its JSON, never `connectorTypes()`** (as oauth-golden.test.ts does): a new connector or an added operation needs no
entry and does not fail it; one that is gone does. Leave out the `import_*` operations in `connections.types`: S06 hides them. The file is protected later.

The report has the lines `Existing code used:` (per need the function that exists, with its file), `Already there:`, `Differences from the design:` and
`Today already covered by:`. Open branches are known: TIMPVG (`cleanOf`, `cleanData` in call.ts), TIMPVM, TINT (one place in call.ts); do not search.

## Gate note

The gate runs this step's own checks and `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`.

- No product code changes, so no full `pnpm verify`, neither by the builder nor by the reviewer.
- Type check of the new tests (`pnpm typecheck` reads only `src`), from the repository root:
  ```
  printf '%s' '{"extends":"../tsconfig.base.json","compilerOptions":{"types":["node"]},"files":["../packages/server/test/connectors/account-today.test.ts","../packages/server/test/connectors/account-support.ts","../packages/server/test/connectors/account-cases.ts"]}' > .tmp/timpvh-ts.json
  pnpm exec tsc --noEmit -p .tmp/timpvh-ts.json
  ```
  A new test never imports `procedures/support.ts`, `inbox/support.ts`, `isolation/world.ts` or a `tools/*.mjs`: they fail this check. Use
  `account-support.ts` and `src/testing.ts`. A helper that is missing there goes into your own test file.
- New test files hold no `.skip`, `.only`, `.todo`, `.fails`. No existing test file changes. Leave no process running that you started.

## Done when

- `pnpm test packages/server/test/connectors` passes; `account-cases.ts` has all 67 ids
- all seven fixtures exist and are used once
- the type check above and the three phases exit 0; no `src` file and no existing test changed
- the report has its four lines, DECISIONS the section

## Out of scope

The attack tests themselves, any product code.
