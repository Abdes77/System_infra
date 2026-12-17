# Spec of track TINT: integrations behind one adapter (HubSpot, GoHighLevel, Housecall Pro)

Part 37 (owner, 10 December 2026, "recycle as much as possible…"). Design:
`docs/design/part-37.md` (M1 to M3, 3, 4, 5, 6, 10); port list and overlaps:
`autobuild/designs/modules-cs.md`. Step ids `TINTS01` to `TINTS15`. Migrations: tenant `3750`,
`3751`, `3752` (block `3750`–`3759`). Branch `claude/final-build-tint`. Suggested priority 4.

Needs, all merged: T00, T02A (jobs, `onEvent('record.*')`), T03, T08A (connectors, the gate).
Port source (rule 15): `packages/integrations/src/{connectors/{common,hubspot,gohighlevel,
housecall-pro,registry}.ts,mapping.ts,payload.ts,http.ts,server/{deliver,plan,jobs,payload,
service}.ts,testing/*}`, commit `5e75fe36b576617e6b0c1c77781239d5c18196c1`. The source's
`webhook/*` (signed outgoing webhooks) is not ported: T09E owns outgoing webhooks and may read it.

Words: a *sync rule* says "when a record of this type is created or changed (and these conditions
hold), push these mapped fields to this connection". The *journal* is one row per planned push.

## Where the track starts

- Connectors call HTTPS hosts with secrets as placeholders; there is no OAuth (TOAU adds it; the
  vendors of this track take an API key or private token).
- Records write `record.created` and `record.updated` events (T02A, T03).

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
- **Q37.74 Planning.** Job `integrations.plan` on `record.created` and `record.updated`: for each
  active rule of the record's type whose conditions (JSON, the record store's condition format)
  hold, one journal row with the idempotency key `<event id>:<rule id>` (a repeat plans nothing),
  from `server/plan.ts`. Reads the record as the rule's role
  (`packages/server/src/integrations/records.ts` on `principalOf` of `workflows/principal.ts`,
  `buildServicePolicy`; planning, 17 December 2026: reuse instead of a `systemPolicy()` store, so
  `system-importers.allow.json` and permissions.md §6.1 stay unchanged; independent review).
- **Q37.75 Delivery.** Job `integrations.deliver` (from `server/deliver.ts`): one push per journal
  row through `callConnector` (source widened to `integrations`, as TINB2 widens it for `inbox`; a
  migration in this track's block if TINB2 has not merged first), the record re-read so the newest
  values go; states `pending`, `sent`, `skipped`, `failed`; passing failures retried with backoff
  up to 24 hours; lasting ones `failed` with the vendor's code; the vendor's id stored for later
  updates of the same record; a sweep `integrations.sweep` leaves no row `pending` for ever; each
  push counts against the workflow call quota (`workflows.callsPerMonth`).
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
| K1 isolation | 0 leaks; 2 tables, 7 procedures, 3 jobs | `pnpm kpi:k1 --gate` |
| K4 upgrade | passes with `3750`, `3751`, `3752` | `pnpm kpi:k4 --gate` |
| KINT1 delivery | fake vendors: 500 record events → each planned once, pushed once; forced failures retried; 0 duplicate vendor objects | `INTEGRATIONS_KPI=1 pnpm test packages/server/test/integrations/deliver.test.ts` |
| KINT2 adapters | the source's connector cases pass for the three vendors | `pnpm test packages/server/test/integrations/adapters.test.ts` |
| Browser suite | 0 new tests | `git diff --stat origin/main...HEAD -- e2e` empty |

## What changes for people using the app

Administrators push records (for example inbox leads) to HubSpot, GoHighLevel or Housecall Pro by
rules through the API, and see each push's state. No new screen.

## Frozen clauses changed

None (planning, 17 December 2026): records are read as the rule's role, not through
`systemPolicy()`, so permissions.md §6.1 and `system-importers.allow.json` do not change.

## Out of scope

Jobber and ServiceTitan (TINT2, OAuth), pulling data from vendors, outgoing webhooks (T09E), every
screen.

## Decisions taken by default

- Pushes only (ERP to vendor); the vendor's later changes are not read back.
- A rule's conditions use the record store's JSON condition format (`docs/contracts/records.md`).

## Screens for later

| Track | Step | What the screen must do | API procedures |
| --- | --- | --- | --- |
| TINT | TINTS15 | Integration rules: choose a connection, a record type, events, conditions, the field mapping; test with one record | `integrations.rules.*` |
| TINT | TINTS15 | Delivery log: pushes with state, vendor id, error; retry | `integrations.events.list`, `.retry` |

## Step outline

Replanned on 17 December 2026 (reuse before port; plan review round 1). The plan is
`autobuild/plan.json`; this table follows it.

| Step | Title | Kind | Build | Review | Covers |
| --- | --- | --- | --- | --- | --- |
| TINTS01 | Tables 3750, 3751; call source 3752 | build | opus, medium | opus, high, independent (Fable owed) | Q37.73, Q37.75 |
| TINTS02 | Adapter interface, common code, registry, fake vendors | build | opus, high | opus, high | Q37.70 |
| TINTS03 | Mapping | build | sonnet, high | opus, high | Q37.72 |
| TINTS04 | The `no-crm-code` exception | build | opus, medium | opus, high, independent (Fable owed) | Q37.71 |
| TINTS05 | HubSpot (exemplar, HOWTO pattern) | build | opus, high | opus, high | Q37.71 |
| TINTS06 | GoHighLevel | build | sonnet, high | opus, high | Q37.71 |
| TINTS07 | Housecall Pro | build | sonnet, high | opus, high | Q37.71 |
| TINTS08 | Reading as the rule's role; `integrations.plan` | build | opus, high | opus, high, independent (Fable owed) | Q37.74 |
| TINTS09 | `integrations.deliver`, `integrations.sweep`; KINT1 | build | opus, high | opus, high, independent (Fable owed) | Q37.75 |
| TINTS10 | `integrations.rules.list/create/update/remove`, the save check | build | opus, high | opus, high, independent (Fable owed) | Q37.76, Q37.72 |
| TINTS11 | `integrations.rules.test`, `integrations.events.list/retry` | build | opus, high | opus, high | Q37.76 |
| TINTS12 | Hardening: attack cases | harden | opus, high | — (TINTS13 reads it) | Q37.77 |
| TINTS13 | Independent review of the whole track | harden | opus, high | opus, high (its repairs) ; Fable owed | Q37.77 |
| TINTS14 | Acceptance | accept | sonnet, high | — | all |
| TINTS15 | Documents, UI_DEFERRED rows, reuse record | accept | sonnet, medium | opus, medium | Q37.78 |
