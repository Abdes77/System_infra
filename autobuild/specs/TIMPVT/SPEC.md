# Spec of track TIMPVT: reading from ServiceTitan

Reading customers, locations, jobs, estimates and invoices from ServiceTitan, a platform of the service trades. **This track
is not started before ServiceTitan or a lawyer has said yes in writing** (design 7.1).

The design is `docs/design/part-40-sources.md` (called "the design" here), part of `docs/design/part-40.md`. Step ids are
`TIMPVTS01` to `TIMPVTS05`. No migration, no online step. Branch
`claude/final-build-timpvt`. **Needs in `main`:** TIMPVH (and with it TIMPV1), and the owner's written yes from ServiceTitan or a lawyer, noted in `docs/HUMAN_TODO.md`. The chain rules are
`autobuild/CHAIN.md` with the differences of `autobuild/CHAIN_D.md`.

## Where the track starts

- `packages/server/src/intake/sources/` holds the interface, the runner and the exemplar `pipedrive.ts`; `packages/server/test/intake/sources/` holds the kit. Read them first: this track adds a vendor the same way and changes none of them.
- Connectors: `docs/HOWTO.md`, "Add a connector" and "Add a connector with OAuth". Labels are in the client's catalog, not in the file point 4 names (design section 2).
- Shared files get added lines only: `connectors/types/index.ts`, `intake/sources/index.ts`, `packages/config/src/features.ts`, the two catalogs, the list in `packages/server/test/connectors/registry.test.ts`. Other vendor tracks run at the same time; a merge keeps both sides.
- The vendor's npm client may be read for the shape of answers, never used for a call (part 40, M13; builder rule 14). No n8n, no Nango. A copied type file gets its `THIRD_PARTY.md` row.
- The check `no-crm-code` refuses the words deal, contact, company and companies in code and strings of `packages/*/src` (plurals `deals` and `contacts` and names such as `deal_id` pass). Never build such a word from parts (design S9).
- If TIMPVH is in `main`, every `import_*` operation sets `sources: ['import']` (design 6.5).
- **The vendor's terms (design 7.1)** forbid, by the notes, an application whose main purpose is to move customers off the platform, and want an approval for an app that serves more than one customer. Hence the need above. Registering an app accepts those terms, so nobody registers one before.
- TIMPVH built account hosts, a client per connection and platform values for the gate (design section 6): read `connectors/account.ts` and its tests.

## Requirements

- **Q40.295 The vendor facts are checked first.** Compare design sections 2 and 7 with the notes on ServiceTitan in `docs/design/part-40-vendors/` (written on the branches `claude/part-40-vendors-*`) and the vendor's own documentation: hosts, sign-in, paths, paging, largest page, time filters, limits, error answers. Write what was confirmed, from which page, and what was not, at the head of the connector file. To check above all: every path, the paging names, the largest page, the token request and its lifetime. This vendor's facts are the least certain of all: nothing is built from memory alone without a mark, and the source stays off until the live check has passed. Where the documentation cannot be opened, the design's value is built, the line says "not confirmed", and the live check of Q40.302 covers it.
- **Q40.296 The connector.** `packages/server/src/connectors/types/servicetitan.ts`: entry `servicetitan`, hosts `api.servicetitan.io` and `auth.servicetitan.io`, `client_credentials` with `client: 'connection'` (secrets `clientId`, `clientSecret`), the app key as a platform value from `OAUTH_SERVICETITAN_APP_KEY` in the header `ST-App-Key`, the setting `tenantId` (digits only) as a path part, compared with the tenant claim of the access token where the token has one (to check) and refused when it differs. Read operations as design section 4, "In the connector file": names `import_*`, `output: []`, every input checked, no URL taken, `timeoutMs` and `maxResponseBytes` set, a "next" address cut to its cursor. `test` reads the account. Features `intake.servicetitan`, off; labels in `packages/i18n/locales/en.json`, namespace `connectors`, with `ar-XB.json` made by the house command.
- **Q40.297 The objects and fields.** In `packages/server/src/intake/sources/`, `servicetitan.ts` with `defineIntakeSource`: `customers`, `customer_contacts`, `locations`, `jobs`, `estimates` with their items, `invoices` with their items, `employees`, `technicians`, tag types, custom fields. Fields with their types, options, references and the column rule S10.
- **Q40.298 Reading.** `read` gives pages as `SourcePage`: ids, `changedAt`, cells by the rules of design section 4, the same columns on every page. Stopped after any page and resumed from its cursor, the read is complete.
- **Q40.299 What changed.** The export feeds with their continue token as `mark` (customers, their phones and e-mails, locations, jobs, estimates, invoices, employees, technicians); `modifiedOnOrAfter` for lists without a feed; else `full`. A changed phone or e-mail does not move the customer's own time: it is read apart.
- **Q40.300 Limits.** 60 calls a second per app and customer. `waitMs` is returned before the limit is hit; a refusal gives the right `SourceErrorCode`.
- **Q40.301 The fake and the proof.** `packages/server/test/intake/sources/fakes/servicetitan.ts` with made-up data (at least three full pages of the largest object at the page size the source asks for, empty values, long text, odd characters, options, references, rows with one time stamp), written from the checked facts and before the source; it checks the sign-in, refuses unknown paths and behaves as the vendor does at its limits. The kit's standard cases and attack cases (design section 5) all pass for every entry.
- **Q40.302 Live check and documents.** `packages/server/test/live/intake-servicetitan.live.test.ts` (skipped without its variables); lines in `docs/HUMAN_TODO.md`: the written yes, first; then the ServiceTitan app and its key, each customer's tenant id added to the app by the owner, an integration environment with sample data, and the text that tells a customer's administrator how to make the client id and secret; the screens in `autobuild/UI_DEFERRED.md`; `docs/ARCHITECTURE.md`, `docs/BUILD_REPORT.md`, `.env.example` where a variable is new.

## KPIs of this track

| KPI | Target | How it is measured |
| --- | --- | --- |
| KIMP20 complete reading | 100 % of the fake's rows read, each kept once, with the read stopped after every page in turn | `pnpm test packages/server/test/intake/sources` |
| KIMP21 only reading | 0 requests other than GET or an allowed constant POST; 0 `import_*` operations that build another | `pnpm test packages/server/test/intake/sources` |
| KIMP22 secrets | 0 planted secrets in pages, codes, call records and audit rows | `pnpm test packages/server/test/intake/sources` |
| K6 bundle | not worse than at the start | `pnpm kpi:k6 --gate` |

## What changes for people using the app

Nothing. The keys start off, and until TIMPVW nothing in the app starts a read.

## Frozen clauses changed

None.

## Out of scope

- Understanding, staging, writing records, preferences as configuration, file bytes (TIMPK, TIMPP, TIMPS, TIMPC, TIMPF).
- Any operation that writes at the vendor.
- Any screen (builder rule 16).

## Decisions taken by default

- A name, path or limit that cannot be confirmed is built as the design says and marked (Q40.295).
- Home addresses and hourly rates of employees and technicians are dropped in the connector and never leave it.
- Production hosts only; the integration environment is used in the live check through a test-only entry, never by a setting.
- The file is written so that TINT2 adds its sending operations to it; it creates no second file. The owner's repository (builder rule 15) has a ServiceTitan connector: looked at first.
- The profile is built here if TIMPVW is already in `main`, else by TIMPVW. The profile for files exported by hand does not wait for this track (TIMPP).

## Screens for later

The platform in the picker, its sign-in and its list of objects (design section 8).

## Step outline

Tier and effort are suggestions. "Independent" means an agent that did not see the work; where the
house rule asks for Fable, the line goes to `autobuild/FABLE_OWED.md`. The gates follow
`autobuild/CHAIN_D.md`.

| Step | Title | Kind | Produces | Build | Review | Covers |
| --- | --- | --- | --- | --- | --- | --- |
| TIMPVTS01 | What exists; the vendor facts; the fake | test | Q40.295 in the report; the fake and its fixtures, failing cases for the source | opus, high | opus, high | Q40.295, Q40.301 |
| TIMPVTS02 | The connector | build | The connector file, features, labels, the lines in the shared lists; one case per operation, refusals, no secret in an answer | opus, high | opus, high | Q40.296, Q40.300 |
| TIMPVTS03 | The source | build | Objects, fields, reading, what changed; KIMP20 to KIMP22 pass | opus, high | opus, high | Q40.297 to Q40.300 |
| TIMPVTS04 | Harden | harden | The review reads connector and source as an attacker with a vendor account (hosts, paths, cursors, scopes, endless reads, secrets); repairs with a test each | opus, high | opus, high, independent | Q40.295 to Q40.301 |
| TIMPVTS05 | Acceptance and documents | accept | `pnpm accept:run --only verify,check:selftest --strict`; the KPIs in the report; Q40.302 | sonnet, medium | sonnet, medium | all |

Order: as numbered.
