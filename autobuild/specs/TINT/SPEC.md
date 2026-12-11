# Spec of track TINT: integrations behind one adapter (HubSpot, GoHighLevel, Housecall Pro)

Part 37 (owner, 10 December 2026, "recycle as much as possible…"). Design:
`docs/design/part-37.md` (M1 to M3, 3, 4, 5, 6, 10); port list and overlaps:
`autobuild/designs/modules-cs.md`. Step ids `TINTS01` to `TINTS14`. Migrations: tenant `3750`,
`3751` (block `3750`–`3759`). Branch `claude/final-build-tint`. Suggested priority 4.

Needs, all merged: T00, T02A (jobs, `onEvent('records.*')`), T03, T08A (connectors, the gate).
Port source (rule 15): `packages/integrations/src/{connectors/{common,hubspot,gohighlevel,
housecall-pro,registry}.ts,mapping.ts,payload.ts,http.ts,server/{deliver,plan,jobs,payload,
service}.ts,testing/*}`, commit `5e75fe36b576617e6b0c1c77781239d5c18196c1`. The source's
`webhook/*` (signed outgoing webhooks) is not ported: T09E owns outgoing webhooks and may read it.

Words: a *sync rule* says "when a record of this type is created or changed (and these conditions
hold), push these mapped fields to this connection". The *journal* is one row per planned push.

## Where the track starts

- Connectors call HTTPS hosts with secrets as placeholders; there is no OAuth (TOAU adds it; the
  vendors of this track take an API key or private token).
- Records write `records.created` and `records.updated` events (T02A, T03).

## Requirements

- **Q37.70 Adapter interface.** `packages/server/src/integrations/adapter.ts`:
  `IntegrationAdapter { key, connector, objects: { key, labelKey, fields }[], push(conn, object,
  payload, idempotencyKey) → { externalId, created } }`, with the source's `common.ts` (upsert by
  email or phone, error classes lasting or passing, rate-limit waits) behind it; registry of
  adapters by key.
- **Q37.71 Connectors and adapters.** `hubspot` (`api.hubapi.com`, private app token; contacts and
  deals upsert), `gohighlevel` (`services.leadconnectorhq.com`, private integration token;
  contacts and opportunities), `housecall_pro` (`api.housecallpro.com`, API key; customers and
  leads); connector files in `connectors/types/`, adapters in `integrations/adapters/`, ported from
  the source; vendor details checked against each vendor's documentation when reachable,
  otherwise kept with a `HUMAN_TODO` line. Note: CRM words of the vendors' own APIs (their object
  names) live only in these vendor files as API strings; `tools/checks/no-crm-code.mjs` gets an
  exception for `packages/server/src/integrations/adapters/**` and `connectors/types/{hubspot,
  gohighlevel,housecall-pro}.ts` with its reason (vendor API vocabulary, not our CRM), recorded in
  `docs/DECISIONS.md` and reviewed independently.
- **Q37.72 Mapping.** `integrations/mapping.ts` (from `mapping.ts`, `payload.ts`): a mapping is
  `{ source: <field id of the rule's type or a system value>, target: <vendor field>, transform? }`
  with the source's transforms (text, phone E.164, email, money in minor units to the vendor's
  form, date); only fields the rule's creator could read at save time and that are not hidden for
  the system role of the rule are allowed; a mapping is JSON, never code.
- **Q37.73 Tables.** Tenant `3750_integration_sync_rules.sql`, `3751_integration_events.sql` as
  design 3; protected, Drizzle, row factories, `client-role.extras.json`.
- **Q37.74 Planning.** Job `integrations.plan` on `records.created` and `records.updated`: for each
  active rule of the record's type whose conditions (JSON, the record store's condition format)
  hold, one journal row with the idempotency key `<event id>:<rule id>` (a repeat plans nothing),
  from `server/plan.ts`. Reads the record through the system store
  (`packages/server/src/integrations/records.ts`, added to `system-importers.allow.json` and
  permissions.md §6.1 with a record line and an independent review).
- **Q37.75 Delivery.** Job `integrations.deliver` (from `server/deliver.ts`): one push per journal
  row through `callConnector` (source widened to `integrations`, as TINB2 widens it for `inbox`; a
  migration in this track's block if TINB2 has not merged first), the record re-read so the newest
  values go; states `pending`, `sent`, `skipped`, `failed`; passing failures retried with backoff
  up to 24 hours; lasting ones `failed` with the vendor's code; the vendor's id stored for later
  updates of the same record.
- **Q37.76 Procedures.** `integrations.rules.list`, `.create`, `.update`, `.remove`, `.test` (one
  push of a chosen record, dry or real), `integrations.events.list`, `.retry`; grant
  `config.edit.workflows`; features `integrations.core`, `integrations.hubspot`,
  `integrations.gohighlevel`, `integrations.housecall_pro` (off); contract
  `packages/api-contract/src/contract/integrations.ts`.
- **Q37.77 Isolation and permissions.** Attack cases: a rule never pushes a record of another
  tenant; a rule's mapping refuses a hidden field; a connection of tenant B cannot be named by A's
  rule; `integrations.plan` and `.deliver` of A touch nothing of B; no token in answers or logs.
- **Q37.78 No screen, no browser test; ported, recorded.**

## KPIs of this track

| KPI | Target | Command |
| --- | --- | --- |
| K1 isolation | 0 leaks; 2 tables, 7 procedures, 2 jobs | `pnpm kpi:k1 --gate` |
| K4 upgrade | passes with `3750`, `3751` | `pnpm kpi:k4 --gate` |
| KI1 delivery | fake vendors: 500 record events → each planned once, pushed once; forced failures retried; 0 duplicate vendor objects | `pnpm test packages/server/test/integrations/deliver.test.ts` |
| KI2 adapters | the source's connector cases pass for the three vendors | `pnpm test packages/server/test/integrations/adapters.test.ts` |
| Browser suite | 0 new tests | `git diff --stat origin/main -- e2e` empty |

## What changes for people using the app

Administrators push records (for example inbox leads) to HubSpot, GoHighLevel or Housecall Pro by
rules through the API, and see each push's state. No new screen.

## Frozen clauses changed

`docs/contracts/permissions.md` §6.1 gains `packages/server/src/integrations/records.ts` (record
line, independent review).

## Out of scope

Jobber and ServiceTitan (TINT2, OAuth), pulling data from vendors, outgoing webhooks (T09E), every
screen.

## Decisions taken by default

- Pushes only (ERP to vendor); the vendor's later changes are not read back.
- A rule's conditions use the record store's JSON condition format (`docs/contracts/records.md`).

## Screens for later

| Track | Step | What the screen must do | API procedures |
| --- | --- | --- | --- |
| TINT | TINTS10 | Integration rules: choose a connection, a record type, events, conditions, the field mapping; test with one record | `integrations.rules.*` |
| TINT | TINTS10 | Delivery log: pushes with state, vendor id, error; retry | `integrations.events.list`, `.retry` |

## Step outline

| Step | Title | Kind | Produces | Build | Review | Covers |
| --- | --- | --- | --- | --- | --- | --- |
| TINTS01 | Tables | build | Tenant `3750`, `3751`; Drizzle; row factories. Proven by `pnpm db:migrate`, `pnpm kpi:k1 --gate`, `pnpm kpi:k4 --gate` | opus, medium | opus, high, independent (isolation; Fable owed) | Q37.73 |
| TINTS02 | Adapter interface and common code | build | `integrations/{adapter,common}.ts`; tests. Proven by the tests | opus, high | opus, medium | Q37.70 |
| TINTS03 | Mapping | build | `integrations/mapping.ts`; tests. Proven by the tests | opus, medium | opus, medium | Q37.72 |
| TINTS04 | HubSpot | build | Connector and adapter; fake from `fake-crms.ts`; tests. Proven by the tests | opus, medium | opus, medium | Q37.71 |
| TINTS05 | GoHighLevel | build | Connector and adapter; tests. Proven by the tests | opus, medium | opus, medium | Q37.71 |
| TINTS06 | Housecall Pro | build | Connector and adapter; tests; the `no-crm-code` exception with its record line. Proven by the tests, `pnpm check` | opus, medium | opus, high, independent (check change; Fable owed) | Q37.71 |
| TINTS07 | System store and planning | build | `integrations/records.ts`, permissions.md §6.1 line; job `integrations.plan`; tests; isolation-jobs entry. Proven by the tests, `node tools/checks/frozen.mjs`, `pnpm kpi:k1 --gate` | opus, high | opus, high, independent (frozen contract; Fable owed) | Q37.74 |
| TINTS08 | Delivery | build | Job `integrations.deliver`; call source `integrations`; `deliver.test.ts` (KI1); isolation-jobs entry. Proven by the test, `pnpm kpi:k1 --gate` | opus, high | opus, medium | Q37.75 |
| TINTS09 | Procedures | build | Contract, handlers, features, `effect`, isolation inputs; tests. Proven by the test, `pnpm kpi:k1 --gate` | opus, high | opus, high, independent (permissions; Fable owed) | Q37.76 |
| TINTS10 | Screens recorded | docs | Rows into `autobuild/UI_DEFERRED.md`. Proven by `pnpm verify` | sonnet, low | — | Q37.78 |
| TINTS11 | Hardening | harden | Attack cases of Q37.77; `adapters.test.ts` (KI2). Proven by `pnpm kpi:k1 --gate`, `pnpm kpi:k2 --gate` | opus, high | opus, medium | Q37.77 |
| TINTS12 | Independent review | review | An agent on `opus` at `high` that saw none of the work: mapping limits, hidden fields, the journal's re-check, tokens; findings; `FABLE_OWED.md`. Proven by `node tools/checks/findings.mjs --closed TINTS12` | opus, high | — | Q37.77 |
| TINTS13 | Acceptance | accept | `pnpm accept:run --only verify,test:e2e,check:selftest,frozen:reviewed,e2e-gate:reviewed,kpi:k1,kpi:k2,kpi:k4 --strict`; KI1, KI2; `e2e` untouched | opus, medium | opus, medium | all |
| TINTS14 | Documents | docs | `docs/ARCHITECTURE.md`, `docs/HOWTO.md` ("Add an integration adapter"), `docs/HUMAN_TODO.md` (vendor sandboxes, live checks), `docs/BUILD_REPORT.md`, `THIRD_PARTY.md`. Proven by `pnpm verify` | sonnet, medium | opus, medium | Q37.78 |

Order: TINTS01, TINTS02, TINTS03; TINTS04 to TINTS06 after TINTS02 (may run at the same time);
TINTS07 after TINTS01 and TINTS03; TINTS08 after TINTS07 and one adapter; TINTS09; TINTS10 to
TINTS14 last.
