# Spec of track T08A: the gate for outgoing calls, and connectors

Part 8 of `docs/plan/BUILD_ORDER.md`: the gate for outgoing calls and the connectors of work
group F8 of `docs/plan/ROADMAP.md`. The design is `docs/design/part-08.md`; it holds the exact
names (tables, columns, functions, procedures, files) and this spec points at its sections.
Step ids `T08AS01` to `T08AS15`. Requirement ids `Q8.1` to `Q8.15`. Migrations: tenant `0800`,
`0801` (repairs `0802` to `0819`); no platform migration, no online step. Branch
`claude/final-build-t08a`.

Words: the *gate* is the package `@erp/egress`, the only way a tenant's configuration makes the
server call outside the platform. A *connector* is a kind of outside system approved in code;
a *connection* is one tenant's account with it. A *secret box* is secret values encrypted with
a key that belongs to one tenant.

## Where the track starts

Needs no other track; `main` holds the MVP and T00. From T00 it uses the KPI commands with
`--gate`, `pnpm accept:run`, and the frozen-contract guard (this track changes no frozen file).
Nobody calls an outside system from tenant configuration today. Outgoing calls in server code
today: the Resend email adapter, the Vercel hosting adapter, the error reporter, Stripe and the
model adapter, all at fixed vendor hosts. There is no encryption helper in the code. Tracks
running beside this one add lines to the same shared files (design section 10.6): T02A and T07B
(`tools/checks/layout.mjs`, `.dependency-cruiser.cjs`), T04 and T07A (`features.ts`, the client
router, the settings menu). T07A adds `packages/server/src/adapters/push.ts` with a direct call;
if it is on `main` when this track merges it, it goes into `tools/checks/egress-allow.json` with
the reason "moved through the gate by T08E" (rule 10 of `autobuild/CHAIN.md`).

Grant: the procedures use `config.edit.workflows` if `GRANT_KEYS` holds it when the step starts
(T04 merged), else `customize` (design 2.16).

## Requirements

- **Q8.1 The gate checks before it connects.** `@erp/egress` (design 4.1) exists, imports no
  workspace package, and refuses with its own code, before any DNS lookup: a scheme other than
  `https`, credentials in the URL, an IP literal host (decimal, octal, hex and IPv6 spellings
  included), a port outside the policy (default 443), a header of design 2.8, a body over
  256 kB, a host on `EGRESS_BLOCKED_HOSTS`, a host under the platform's own domains, a host that
  matches no pattern of the policy. `check()` answers the same without any network.
- **Q8.2 The address that was checked is the address that is called.** The gate resolves every
  address of the host, refuses when any is not public (`addressClass`, design 2.6, with mapped,
  NAT64 and 6to4 forms), and connects to the checked address with a pinned `lookup` and the
  host as TLS server name. A resolver that answers differently on its second call cannot move
  the connection. Proxy settings are ignored.
- **Q8.3 Limits and redirects.** Default 10 s, at most 15 s; response read up to 1 MB
  (`response_too_large` beyond); no redirect unless the policy allows it, then at most 5, each
  hop checked from the start. Every error is an `EgressError` with a code of design 4.1 and the
  call record.
- **Q8.4 Secrets go in only inside the gate.** Placeholders `{{secret:<name>}}` in header values
  and the URL path or query are replaced after every host check; an unknown name is
  `secret_unknown` before connecting; the returned call record keeps the placeholders; a
  secret value in the response body or headers comes back as `[secret]`.
- **Q8.5 Production cannot open the gate.** Only `@erp/egress/testing` can add a resolver or
  allowed addresses; `egressFromEnv` reads no variable that does. The check `egress-only`
  (design 4.1) fails on an outgoing call in server code outside the gate and the files of
  `tools/checks/egress-allow.json` (each with its reason), and on an import of
  `@erp/egress/testing` outside tests; it has self-test fixtures for each rule.
- **Q8.6 Tables.** Migrations `0800` and `0801` create `tenant.integration_connections` and
  `tenant.connector_calls` exactly as design 3.1; additive; `pnpm db:migrate` passes twice; both
  tables start their key with `tenant_id`, are protected, have row factories and their line in
  `client-role.extras.json`.
- **Q8.7 One key per tenant.** `sealSecrets` and `openSecrets` (design 2.14): AES-256-GCM, key by
  HKDF from `TENANT_SECRETS_KEYS` and the tenant id, additional data `<tenant id>:<owner id>`,
  a fresh iv for every seal, `kid` chosen by the first key and any listed key opens. A box moved
  to another tenant or owner does not open. Without the variable, sealing throws
  `SecretsUnavailableError` and nothing is stored. `pnpm secrets:key` prints a new key.
  `.env.example` names the variable (client API and worker only).
- **Q8.8 The connector registry.** `defineConnector`, `connectorTypes`, `getConnector` (design
  4.2) with the connectors `http` and `slack` exactly as design 4.2 describes, each behind its
  feature key; the `http` base URL bounds host, port and path prefix of every call; a path with
  `..`, `//` or a scheme is refused.
- **Q8.9 One call function.** `callConnector` refuses `connection_missing`,
  `connection_disabled`, `connector_off`; calls the gate with the connection's host as the only
  allowed host (or the connector's fixed hosts) and no transaction open; writes one
  `connector_calls` row through `commitChange` with no body and no query; marks timeouts,
  connect and DNS failures, 429 and 5xx as `transient`; sends `idempotency-key` when given.
  `packages/server/src/adapters/egress.ts` gives the gate, or the fake when `FAKE_EGRESS_DIR`
  is set.
- **Q8.10 Procedures.** `connections.types`, `list`, `create`, `update`, `remove`, `test`,
  `calls` with the inputs, outputs, codes, audit actions and events of design 4.2, feature
  `connectors.core`, the grant of design 2.16. No output ever holds a secret value; updates set,
  clear or keep each secret; `test` is limited to 10 per connection per hour.
- **Q8.11 Isolation.** K1 counts both tables and the seven procedures; K1 cases 1, 2, 3 and 10
  of design section 5 pass.
- **Q8.12 Connections page.** `/settings/connections` (design 4.2): list, add with a form drawn
  from the type, secret inputs that show only "Set" or "Not set", test with its result, recent
  calls. Built-in text from the namespace `connectors`; `start`/`end` layout; the page passes
  the accessibility scan; it is a lazy route (K6 not worse).
- **Q8.13 Staff registry page.** Admin procedure `connectorTypes.list` and the page "Connectors"
  in `apps/admin` (design 4.2), in the staff packages only; staff see types, keys, hosts and
  operations, and no tenant's connection.
- **Q8.14 Live checks.** `pnpm test:live egress` and `pnpm test:live slack` exist in the
  pattern of the existing live checks and skip with a message when their settings are absent.
- **Q8.15 Documents and owner work.** Added lines only: `docs/ARCHITECTURE.md` (the gate, the
  registry, the secret box), `docs/HOWTO.md` ("Add a connector"; "Call an outside system":
  only through `@erp/egress`), `docs/RUNBOOK.md` (setting and rotating `TENANT_SECRETS_KEYS`,
  `EGRESS_BLOCKED_HOSTS` as a kill switch), `docs/THREAT_MODEL.md` (forged server-side
  requests, stolen connector secrets), `docs/HUMAN_TODO.md` (the lines of design section 8),
  `THIRD_PARTY.md` if anything was copied (nothing is planned).

## KPIs of this track

| KPI | Target | How it is measured |
| --- | --- | --- |
| K1 isolation leaks | 0; two more tenant tables and seven more procedures, all covered; cases 1, 2, 3, 10 of design section 5 | `pnpm kpi:k1 --gate` |
| K2 permission matrix | 100 % (no case added) | `pnpm kpi:k2 --gate` |
| K4 failed requests during an upgrade | 0 of at least 5,000 | `pnpm kpi:k4 --gate` |
| K3, K5, K6, K7 | not worse than at the start | `pnpm kpi:k3`, `pnpm kpi:k5`, `pnpm kpi:k6`, `pnpm kpi:k7` |
| KW1 gate attacks refused | 100 %; 0 connections reach the test server | `pnpm test packages/egress/test/attacks.test.ts` |
| KW2 secret leakage | 0 occurrences of the planted secret outside the gate | `pnpm test packages/server/test/connectors/leak.test.ts` |
| KA browser suite | 100 % pass, none skipped, the new files included | `pnpm test:e2e` |
| KB accessibility | 0 serious or critical findings | `pnpm test:a11y` |

## What changes for people using the app

Nothing until staff switch on `connectors.core` and a connector's key for a tenant. Then the
tenant's administrators see Settings, Connections. The connections do nothing on their own
until workflows (T08E) use them. Staff see a "Connectors" page in the admin app.

## Frozen clauses changed

None. `client-role.extras.json`, `tenant-rows.ts` and the isolation registry are not frozen. If a
step finds a frozen test failing, it stops and reports.

## Out of scope

- Workflows and the connector step (T08C, T08E); outgoing webhooks of F6 (T09A); data sources
  (T09B); scripts (T19).
- Moving `sendPush` through the gate (T08E).
- Deleting old call records (a job of T08E).
- OAuth connectors; more packaged connectors; a fixed outbound address.
- A staff view of a tenant's connections.

## Decisions taken by default

Each is decided in the design with its reason.

- The gate is its own package, server-only, Node built-ins only (2.5).
- DNS is resolved by the gate and the connection is pinned to the checked address (2.6).
- IP literals are always refused; ports other than 443 only by policy (2.7).
- Redirects are not followed unless the policy allows; none of the two connectors does (2.8).
- Secrets are replaced inside the gate and redacted from responses (2.9).
- Proxy variables are ignored (2.10).
- Tests reach a local server only through `@erp/egress/testing`; the browser suites use a file
  fake (2.11).
- Connectors are code; connections are tenant data, not configuration (2.12).
- Two connectors: `http` and `slack` (2.13).
- A per-tenant key derived by HKDF from a master key list; no key table (2.14).
- Secrets are write-only (2.15). The workflow grant manages connections (2.16).
- Call records hold no body and no query (2.17).

## Step outline

Tier and effort are suggestions. "Review" is the step's independent review by an agent that did
not see the work. No step builds on Fable. Each step leaves `pnpm verify` green.

| Step | Title | Kind | Produces | Build | Review | Covers |
| --- | --- | --- | --- | --- | --- | --- |
| T08AS01 | The package and the URL check | build | `packages/egress` (package, `src/ranges.ts`, `src/check.ts`, `src/hosts.ts`), `addressClass`, `isPublicAddress`, `hostMatches`, `check()`; entries in `tools/checks/layout.mjs` and `.dependency-cruiser.cjs`; `test/ranges.test.ts`, `test/check.test.ts`. The ranges are checked against the IANA registries if reachable (else the `docs/HUMAN_TODO.md` line). Proven by `pnpm test packages/egress`, `pnpm check` | opus, high | opus, high | Q8.1 |
| T08AS02 | The pinned request | build | `src/request.ts` (`egressFromEnv`, `request` with DNS, pinned `lookup`, limits, redirects, secret injection and redaction), `src/testing.ts` (`createTestEgress`, `startTestServer` with a self-signed certificate); `test/request.test.ts`, `redirects.test.ts`, `secrets.test.ts`. Proven by those tests | opus, high | fable, high | Q8.2, Q8.3, Q8.4 |
| T08AS03 | Attack suite and the `egress-only` check | build | `test/attacks.test.ts` (every case of design section 5, gate list); `tools/checks/egress-only.mjs`, `tools/checks/egress-allow.json` (each existing vendor call with its reason), entry in `tools/checks/index.json`, fixtures under `tools/checks/fixtures/egress-only/`. Proven by `pnpm test packages/egress/test/attacks.test.ts`, `pnpm check`, `pnpm check:selftest` | opus, high | opus, high | Q8.1 to Q8.5 |
| T08AS04 | Tables | build | Migrations `0800_integration_connections.sql`, `0801_connector_calls.sql`; Drizzle descriptions; row factories; `client-role.extras.json` lines; `packages/db/test/connections-tables.test.ts`. Proven by `pnpm db:migrate` twice, `pnpm check:migrations`, `pnpm test packages/db/test`, `pnpm kpi:k1 --gate`, `pnpm kpi:k4 --gate` | opus, medium | fable, high | Q8.6 |
| T08AS05 | The secret box | build | `packages/server/src/connectors/secret-box.ts`; `tools/secrets/key.mjs` and `pnpm secrets:key`; `.env.example` line; `packages/server/test/connectors/secret-box.test.ts` (wrong tenant, wrong owner, tampered tag, unknown kid, two keys, missing variable). Proven by that test, `pnpm check` | opus, high | fable, high | Q8.7 |
| T08AS06 | Registry, the two connectors, the server adapter | build | `connectors/registry.ts`, `types/http.ts`, `types/slack.ts`, `types/index.ts`; `adapters/egress.ts` with the file fake and `readFakeEgress`; feature keys `connectors.core`, `connectors.http`, `connectors.slack`; catalog keys of the connectors; `test/connectors/registry.test.ts`, `http.test.ts`, `slack.test.ts` against `startTestServer`. Slack's request is checked against its documentation if reachable. Proven by those tests | opus, high | opus, high | Q8.8 |
| T08AS07 | One call function | build | `connectors/store.ts` (`readConnection`), `connectors/call.ts` (`callConnector`); `test/connectors/call.test.ts` (refusals, transient codes, call row without body or query, no transaction open during the call, idempotency header). Proven by that test | opus, high | opus, high | Q8.9 |
| T08AS08 | Procedures | build | `packages/api-contract/src/contract/connections.ts`, `packages/server/src/procedures/connections.ts`, index lines, `packages/server/test/isolation-inputs/connections.ts`; `test/procedures/connections.test.ts`; K1 cases 1, 2, 3, 10; `test/connectors/leak.test.ts` (KW2). Proven by those tests, `pnpm kpi:k1 --gate` | opus, high | fable, high | Q8.10, Q8.11 |
| T08AS09 | Connections page | build | `apps/client/src/views/settings/connections.tsx`, route, settings menu line, namespace `connectors` in every locale folder. Proven by `pnpm test apps/client`, `pnpm kpi:k6` | sonnet, high | opus, medium | Q8.12 |
| T08AS10 | Staff registry page | build | In the staff packages only: `connectorTypes.list` in `packages/api-contract-admin/src/contract.ts` and `packages/server-admin/src/procedures/connector-types.ts`; `apps/admin/src/routes/connectors.tsx` and its link. Proven by `pnpm test packages/server-admin`, `pnpm check` | sonnet, medium | opus, medium | Q8.13 |
| T08AS11 | Browser and accessibility suites | test | `e2e/connections.spec.ts` (add an `http` connection with a token, see "Set", test it against the fake, see the call), `e2e/a11y/connections.spec.ts`, `e2e/admin/connectors.spec.ts`. Proven by `pnpm test:e2e`, `pnpm test:a11y` | sonnet, high | opus, medium | Q8.12, Q8.13 |
| T08AS12 | Live checks | build | `test:live` entries `egress` and `slack` (skipped without settings). Proven by `pnpm test:live egress` printing its skip line, `pnpm check` | sonnet, medium | opus, medium | Q8.14 |
| T08AS13 | Harden | harden | Every case of design section 5 for this track present and passing; `effect` set on the procedures if `ProcedureMeta` has it after merging `main`; repairs of what earlier reviews left open. The review reads the gate, the box and the procedures end to end. Proven by `pnpm kpi:k1 --gate`, KW1, KW2 | opus, high | fable, high | Q8.1 to Q8.11 |
| T08AS14 | Acceptance: run and record | accept | The commands of "A track is finished when" (`autobuild/CHAIN.md`) through `pnpm accept:run --only verify,test:e2e,test:a11y,frozen:reviewed,e2e-gate:reviewed,kpi:k1,kpi:k2,kpi:k4,kpi:k6 --strict`, with this track's suites (KW1, KW2) added to `tools/accept/suites.json`; K3, K5, K7 read once | sonnet, medium | none | all |
| T08AS15 | Documents | docs | The added lines of Q8.15 | sonnet, medium | sonnet, medium | Q8.15 |

Order: S01, S02, S03 in that order. S04 and S05 do not depend on S01 to S03 and may come
before them. S06 after S02 and S05; S07 after S04 and S06; S08 after S07. S09 and S10 after S08
(S10 needs only S06). S11 after S09 and S10. S12 after S06. S13 after S08 and S11. Then S14,
S15.
