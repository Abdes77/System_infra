# Spec of track TIMPVJ: reading from Jobber

Reading clients, requests, quotes, jobs and invoices from Jobber, a platform of the service trades.

The design is `docs/design/part-40-sources.md` (called "the design" here), part of `docs/design/part-40.md`. Step ids are
`TIMPVJS01` to `TIMPVJS10`, TIMPVJS07 in two parts (`a` and `b`), TIMPVJS05b added after TIMPVJS05. No migration, no online step. Branch
`claude/final-build-timpvj`. **Needs in `main`:** TIMPV1. The chain rules are
`autobuild/CHAIN.md` with the differences of `autobuild/CHAIN_D.md`.

## Where the track starts

- `packages/server/src/intake/sources/` holds the interface, the runner and the exemplar `pipedrive.ts`; `packages/server/test/intake/sources/` holds the kit. Read them first: this track adds a vendor the same way and changes none of them.
- Connectors: `docs/HOWTO.md`, "Add a connector" and "Add a connector with OAuth". Labels are in the client's catalog, not in the file point 4 names (design section 2).
- Shared files get added lines only: `connectors/types/index.ts`, `intake/sources/index.ts`, `packages/config/src/features.ts`, the two catalogs, the list in `packages/server/test/connectors/registry.test.ts`. Other vendor tracks run at the same time; a merge keeps both sides.
- The vendor's npm client may be read for the shape of answers, never used for a call (part 40, M13; builder rule 14). No n8n, no Nango. A copied type file gets its `THIRD_PARTY.md` row.
- The check `no-crm-code` refuses the words deal, contact, company and companies in code and strings of `packages/*/src` (plurals `deals` and `contacts` and names such as `deal_id` pass). Never build such a word from parts (design S9).
- If TIMPVH is in `main`, every `import_*` operation sets `sources: ['import']` (design 6.5).
- **The vendor's terms (design 7.1).** The notes report clauses that may forbid this use to a competing product. The code is built and proved against the fake only. No app is registered at the vendor, no live check is run and the key stays off until the owner's line in `docs/HUMAN_TODO.md` ("terms read, use allowed") is ticked. The file door does not depend on this.

## Requirements

- **Q40.235 The vendor facts are checked first.** Compare design sections 2 and 7 with the notes on Jobber in `docs/design/part-40-vendors/` (written on the branches `claude/part-40-vendors-*`) and the vendor's own documentation: hosts, sign-in, paths, paging, largest page, time filters, limits, error answers. Write what was confirmed, from which page, and what was not, at the head of the connector file. To check above all: the GraphQL address, the largest `first`, the time filters of each type, the status of a throttled answer. Where the documentation cannot be opened, the design's value is built, the line says "not confirmed", and the live check of Q40.242 covers it.
- **Q40.236 The connector.** `packages/server/src/connectors/types/jobber.ts`: entry `jobber`, host `api.getjobber.com`, OAuth code flow (`clientAuth: 'body'`, PKCE; `/api/oauth/authorize`, `/api/oauth/token`), GraphQL by POST with documents that are constants in the file, the version header, variables only for cursor, page size and time. Read operations as design section 4, "In the connector file": names `import_*`, `output: []`, every input checked, no URL taken, `timeoutMs` and `maxResponseBytes` set, a "next" address cut to its cursor. `test` reads the account. Features `intake.jobber`, off; labels in `packages/i18n/locales/en.json`, namespace `connectors`, with `ar-XB.json` made by the house command.
- **Q40.237 The objects and fields.** In `packages/server/src/intake/sources/`, `jobber.ts` with `defineIntakeSource`: `clients`, `properties`, `requests`, `quotes` with their lines as the object `quote_lines`, `jobs`, `visits`, `invoices`, `users`, custom fields. Nested lists are asked in small numbers; a list longer than asked is followed or counted, never cut silently. Notes and lines are kept once by id. Fields with their types, options, references and the column rule S10.
- **Q40.238 Reading.** `read` gives pages as `SourcePage`: ids, `changedAt`, cells by the rules of design section 4, the same columns on every page. Stopped after any page and resumed from its cursor, the read is complete.
- **Q40.239 What changed.** By the filter on `updatedAt` for clients, requests, quotes and invoices; jobs have none and are read newest change first until the first older row; properties, visits and users are `full`.
- **Q40.240 Limits.** The cost in `extensions.cost.throttleStatus` gives `waitMs`; `THROTTLED` inside an answer and status 429 are both `rate_limited`. An object the vendor hides for a missing scope (an error text inside a 200 answer) is `not_allowed`, never an empty list. `waitMs` is returned before the limit is hit; a refusal gives the right `SourceErrorCode`.
- **Q40.241 The fake and the proof.** `packages/server/test/intake/sources/fakes/jobber.ts` with made-up data (at least three full pages of the largest object at the page size the source asks for, empty values, long text, odd characters, options, references, rows with one time stamp), written from the checked facts and before the source; it checks the sign-in, refuses unknown paths and behaves as the vendor does at its limits. The kit's standard cases and attack cases (design section 5) all pass for every entry.
- **Q40.242 Live check and documents.** `packages/server/test/live/intake-jobber.live.test.ts` (skipped without its variables); lines in `docs/HUMAN_TODO.md`: the terms line, first (Jobber bars companies that offer such software unless it agrees in writing); then a Jobber developer app with read scopes only (unreviewed, it stops at 5 paying accounts), its redirect address, `OAUTH_JOBBER_CLIENT_ID` and `_SECRET`, a test account; the screens owed in the closing report (CHAIN_D.md, difference 5: no new rows in `autobuild/UI_DEFERRED.md`); `docs/ARCHITECTURE.md`, `docs/BUILD_REPORT.md`, `.env.example` where a variable is new.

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

- A name, path or limit that cannot be confirmed is built as the design says and marked (Q40.235).
- The connector file is written so that TINT2 can add its sending operations to it later; it creates no second `jobber` file. The owner's repository (builder rule 15) has a Jobber connector; this build has access to `abdes77/system_infra` only, so it could not be looked at (docs/DECISIONS.md says so).
- Read scopes are set on the vendor's app, so the live check reads the scopes granted and reports one that writes.

- Board order 507: the four questions on the vendor's terms (a pasted token, a competing product, consent, limits) stand first in this track's lines of `docs/HUMAN_TODO.md`. This track builds only the vendor's own sign-in, so there is no pasted token and no key for one. No page of the terms could be read by a machine; until a person has read them the key stays off, no screen offers it, and the export file the customer uploads stays the first way.

## Screens for later

The platform in the picker, its sign-in and its list of objects (design section 8).

## Step outline

Tier and effort are suggestions. "Independent" means an agent that did not see the work; where the
house rule asks for Fable, the line goes to `autobuild/FABLE_OWED.md`. The gates follow
`autobuild/CHAIN_D.md`.

| Step | Title | Kind | Produces | Build | Review | Covers |
| --- | --- | --- | --- | --- | --- | --- |
| TIMPVJS01 | What exists; the vendor's facts; the decisions | integrate | Q40.235 in the report, each fact with its origin; the decision lines | sonnet, medium | opus, high | Q40.235 |
| TIMPVJS02 | The documents as text; a schema that refuses a wrong name | test | The text and cost of each document, `checkDocument`, `costOf`, the development dependency `graphql` | sonnet, medium | opus, high | Q40.235, Q40.236 |
| TIMPVJS03 | The made-up Jobber | test | The fake and its data | sonnet, medium | opus, high | Q40.241 |
| TIMPVJS04 | Fields and cells | build | The columns, cells and notices of each object | sonnet, medium | opus, high | Q40.237 |
| TIMPVJS05 | The connector | build | The connector file, feature, labels, the lines in the shared lists; one case per operation, refusals, no secret in an answer | opus, high | opus, high | Q40.236, Q40.240 |
| TIMPVJS05b | Fields and cells, repairs | build | What an adversarial reading and mutations of the built module found: wrong shapes, `null` lists, two definitions of one name, whole rows typed by hand | sonnet, medium | opus, high | Q40.237 |
| TIMPVJS06 | The source, first half | build | Plain lists, users, fields, failures, waits | sonnet, medium | opus, high | Q40.237, Q40.238, Q40.240 |
| TIMPVJS07a | The source, quote lines and client notes | build | The queue of long lists, a parent too big for one answer, lines passed over | sonnet, medium | opus, high | Q40.237, Q40.238 |
| TIMPVJS07b | The source, what changed, and the kit | build | What changed, the kit; KIMP20 to KIMP22 pass; the first full `pnpm verify`, for TIMPVJS01 to TIMPVJS07b | sonnet, medium | opus, high | Q40.238, Q40.239, Q40.241 |
| TIMPVJS08 | Harden | harden | The review reads connector and source as an attacker with a vendor account (hosts, paths, cursors, scopes, endless reads, secrets); repairs with a test each; a full `pnpm verify` | opus, high | opus, high, independent | Q40.235 to Q40.241 |
| TIMPVJS09 | Acceptance | accept | The live test file; what is known of the terms (order 507); the KPIs; a full `pnpm verify` beside `pnpm accept:run --only check:selftest,frozen:reviewed,e2e-gate:reviewed --strict` (its suite `verify` stops at 1,000 s, less than the run takes here) | sonnet, medium | opus, high | Q40.242 |
| TIMPVJS10 | Documents | accept | Q40.242's documents, the paragraph in `docs/THREAT_MODEL.md`, the closing report | sonnet, medium | opus, high | Q40.242 |

Order: as numbered.
