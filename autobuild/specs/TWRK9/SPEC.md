# Spec of track TWRK9: suppliers' catalogues and technical data

Part 54 (`docs/design/part-54.md`, sections 5.1, 6.1, 10, 11). Parts, repair times and jobs come from a supplier of the trade through an adapter; every line that came from outside says from where and when. Built with a stand-in; each real supplier waits for its contract (build report 14.01, 14.02).

Step ids are `TWRK9S01` and so on; requirement ids `Q54.<n>`. Migrations 5480 to 5489 (none planned). Feature keys `work.catalogues`. Branch `claude/final-build-twrk9`.
Needs: TWRK2 and TIP7 in `main`. This page quotes what the track needs from other documents; read besides it `CLAUDE.md`, the named sections of the design and the files a step names (`autobuild/COORDINATION.md` section 14).

## Where the track starts

- TIP7 (assumed): the registry in which a pack names the supplier for a purpose, and keeps a company's access data sealed; one more purpose, `technical_data` (A48-54-7).
- TWRK1: a line has `source_key`, `source_ref`, `source_at`; TWRK2: ready-made jobs, prices.
- Requests to the outside go through the guarded client `packages/egress`: fixed hosts, no private addresses, no redirects, time limit.
- Imports of records with matching: part 40 and `packages/server/src/import-schedules/`.

## Rules that hold for every step

- Tenant rows only through `getTenantDb(tenantId)`; writes only through `commitChange(db, { actor, action, object, authorize, validate, apply, audit, events })`; ids from `newId()`; records only through the record store; times in UTC; money in minor units with a currency. No SQL that joins platform and tenant schemas. No `eval`, no `new Function`.
- Order inside a procedure of ours: feature on; read the record with the **person's own** store (else `not_found`); `store.allows(type, action, id)`; lock; look again; write through the system store of `packages/server/src/work/system.ts` (the only file that may import `@erp/records/system`); audit row and event in the same change; read the answer with the person's own store.
- A new tenant table: primary key starting with `tenant_id`, `select tenant_fn.protect('tenant.<name>')`, its line in `TENANT_TABLES` (`packages/db/src/tenant-tables.ts`), in `packages/db/src/schema/tenant.ts`, in the row factory `packages/db/test/tenant-rows.ts` and in `client-role.extras.json`. A typed table also has its entry in `packages/records/src/model/typed-tables/work.ts`. Migrations are additive and use this track's numbers only.
- Every procedure names its feature key, has a K1 and a K2 case and a row with its class in `packages/server/src/assistant/rules/work.ts` (if part 46 is in main; else the row waits in the branch notes and the closing step says so).
- Neighbours (parts 15 to 18, 48, 50, 52) are called only through `packages/server/src/work/ports.ts`, which has a stand-in for each.
- Neutral words in code. Words of one trade only in a pack. Built-in text from the catalog; labels are language maps. No new screen: a line in `autobuild/UI_DEFERRED.md` instead.
- Events and logs carry ids and states, never text, names or prices. A job may be killed at any point and may run twice.
- A missing variable switches the feature off and says so; it never stops an app.
- Lists that several tracks add to get one line, in the order of the key.
- Gate of a build step: its own tests and `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`; the report carries `Verify: exit 0`. Closing: `pnpm verify`, `pnpm test:e2e`, the KPIs below, K1 and K2 with the current `main` merged in.

## Requirements

- **Q54.901 The adapter.** `TechnicalSource { key, purposes: (parts | times | jobs)[], hosts, search(req), detail(ref) }`. `req` holds the identifiers and class of the unit, or a text, never the customer. The answer is checked by a schema: `{ ref, kind, name, number?, unit?, minutes?, price?: money, cost?: money, updatedAt? }`, at most 100 per answer and 2 MB.
- **Q54.902 The stand-in.** `technical_data.sample`: invented parts and times, and faults on demand (silent, slow, wrong shape, too large, script in a name).
- **Q54.903 Searching.** `work.sources.search({ orderId, text?, purpose })`: the source of the pack or of the settings; 8 seconds; `source_unavailable`, `source_not_connected`, `source_limit`. Costs are left out for a person who may not see them. Nothing of the answer is stored, only counted.
- **Q54.904 Taking.** `work.sources.take({ orderId, refs, commandId })`: asks `detail` again on the server, never trusts what the screen sends back, at most 50; makes lines with source, reference and time of the latest update. A price in another currency stays empty. A matching own product (same number, one match) is linked.
- **Q54.905 Imported jobs, estimates and times.** A company that keeps jobs elsewhere brings them in through the existing import into orders and lines, with source key, reference and time; the same reference twice updates the open order; a closed one is left and reported. Imported time is minutes on a line, never an entry of a person.
- **Q54.906 Limits.** 1,000 look-ups per company and day by default, counted in the existing usage counters; a contract with a price per look-up gets its own meter.

## Questions answered

- **Q54.907 Why is no catalogue stored?** Contracts forbid it as a rule, and it would be old the next day.
- **Q54.908 Who pays for look-ups?** The company has its own contract with the supplier, or the owner has one: then the price is set with the plan. HUMAN_TODO.
- **Q54.909 Which supplier first?** None is chosen. The first contract decides; its adapter is one step of its own, later.

## KPIs of this track

| KPI | Target | How it is measured |
| --- | --- | --- |
| KWRK13 | supplier silent, slow, wrong, too large or hostile: answer within 9 s, other procedures at most 10 % slower, 0 secrets and 0 customer data in requests or logs | `node tools/kpi/work.mjs --only KWRK13 --gate` |
| K1, K2 | pass, with the cases this track adds; the time of K1 before and after is written into the report | `pnpm kpi:k1 --gate`, `pnpm kpi:k2 --gate` |

## What changes for people using the app

Nothing. The feature stays off until a supplier has a contract.

## Independent review

**Opus, high**; **Fable, high** only for access data of suppliers if TIP7 does not keep them.

## Frozen clauses changed

None. If the work needs one after all, record the clause and the reason in `docs/DECISIONS.md` (the owner's standing consent) and have it independently reviewed.

## Owns

`packages/server/src/work/sources/**`.

## Out of scope

A real supplier, ordering parts from it (T17), registers and risk checks (TIP7), screens.

## Decisions taken by default

- Only the chosen lines are stored.
- The customer's name is never sent.
- No look-up runs by itself.

## Screens for later

*Supplier search* beside the lines. Procedures: `work.sources.*`.

## Early starts

S01 and S02 need nothing but TWRK2: adapter and stand-in. S03 onwards need TIP7 for access data.

## Step outline

Model and effort follow `autobuild/COORDINATION.md` section 13. "Review" is an agent that did not see the work. Every step adds the tests named here; they fail without the step's code.

| Step | Title | Produces | Tests the step adds | Build | Review | Covers |
| --- | --- | --- | --- | --- | --- | --- |
| TWRK9S01 | Adapter | interface, schema, guarded client | other host, redirect, private address, 2 MB | opus, high | opus, high | Q54.901 |
| TWRK9S02 | Stand-in | sample data and faults | each fault gives its code | sonnet, medium | opus, high | Q54.902 |
| TWRK9S03 | Source of a company | port to TIP7, settings | no source; pack names an unknown one | opus, high | opus, high | Q54.903 |
| TWRK9S04 | Searching | `.search`, counter | cost hidden; limit reached; feature stopped during a request | opus, high | opus, high | Q54.903, Q54.906 |
| TWRK9S05 | Taking | `.take` | changed price from the screen ignored; same command twice; other currency; two own products match | opus, high | opus, high | Q54.904 |
| TWRK9S06 | Imports | mapping for orders and lines with source | twice; closed order; time stays on the line | opus, high | opus, high | Q54.905 |
| TWRK9S07 | Measuring | KWRK13 in `tools/kpi/work.mjs`; K1 and K2 cases; time of K1 | the KPIs run in the gate, each with a planted fault it must find | opus, high | opus, high | all |
| TWRK9S08 | Independent review | findings repaired, written in `docs/DECISIONS.md` | a test for each finding repaired | opus, high | opus, high | all |
| TWRK9S09 | Acceptance and documents | ARCHITECTURE, UI_DEFERRED, HOWTO where a pattern is new, the "ready" message with its Deploy line | the acceptance below as API tests in `packages/server/test/work/` | sonnet, medium | opus, high | all |

## Acceptance of the track

1. With the stand-in, a part is found by unit, taken into a job with unit, cost and price, and shows source and time (14.01, 14.02).
2. A job, its estimate and minutes come in by import twice and exist once (14.02).
3. With the supplier down, orders and billing work as before.
4. All KPIs of this page pass; `pnpm verify` exits 0.

## Deploy

Deploy: nothing. No migration, no variable; `work.catalogues` stays off until a supplier's contract exists.
