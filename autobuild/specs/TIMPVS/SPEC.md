# Spec of track TIMPVS: reading from Salesforce

Reading any readable object of a Salesforce organisation.

The design is `docs/design/part-40-sources.md` (called "the design" here), part of `docs/design/part-40.md`. Step ids are
`TIMPVSS01` to `TIMPVSS06`. No migration, no online step. Branch
`claude/final-build-timpvs`. **Needs in `main`:** TIMPVH (and with it TIMPV1) and TIMPP, and the owner's answer on the vendor's terms (design 7.1). The chain rules are
`autobuild/CHAIN.md` with the differences of `autobuild/CHAIN_D.md`.

## Where the track starts

- `packages/server/src/intake/sources/` holds the interface, the runner and the exemplar `pipedrive.ts`; `packages/server/test/intake/sources/` holds the kit. Read them first: this track adds a vendor the same way and changes none of them.
- Connectors: `docs/HOWTO.md`, "Add a connector" and "Add a connector with OAuth". Labels are in the client's catalog, not in the file point 4 names (design section 2).
- Shared files get added lines only: `connectors/types/index.ts`, `intake/sources/index.ts`, `packages/config/src/features.ts`, the two catalogs, the list in `packages/server/test/connectors/registry.test.ts`. Other vendor tracks run at the same time; a merge keeps both sides.
- The vendor's npm client may be read for the shape of answers, never used for a call (part 40, M13; builder rule 14). No n8n, no Nango. A copied type file gets its `THIRD_PARTY.md` row.
- The check `no-crm-code` refuses the words deal, contact, company and companies in code and strings of `packages/*/src` (plurals `deals` and `contacts` and names such as `deal_id` pass). Never build such a word from parts (design S9).
- If TIMPVH is in `main`, every `import_*` operation sets `sources: ['import']` (design 6.5).
- **The vendor's terms (design 7.1).** The notes report clauses that may forbid this use to a competing product. The code is built and proved against the fake only. No app is registered at the vendor, no live check is run and the key stays off until the owner's line in `docs/HUMAN_TODO.md` ("terms read, use allowed") is ticked. The file door does not depend on this.
- TIMPVH built account hosts, a client per connection and platform values for the gate (design section 6): read `connectors/account.ts` and its tests.

## Requirements

- **Q40.305 The vendor facts are checked first.** Compare design sections 2 and 7 with the notes on Salesforce in `docs/design/part-40-vendors/` (written on the branches `claude/part-40-vendors-*`) and the vendor's own documentation: hosts, sign-in, paths, paging, largest page, time filters, limits, error answers. Write what was confirmed, from which page, and what was not, at the head of the connector file. To check above all: that the client-credentials flow works at the account's own address for a local External Client App and what lifetime its token has (from memory; the notes only mention the flow); the forms of the account name; the present version. Where the documentation cannot be opened, the design's value is built, the line says "not confirmed", and the live check of Q40.312 covers it.
- **Q40.306 The connector.** `packages/server/src/connectors/types/salesforce.ts`: entry `salesforce` with `hosts.account`: setting `myDomain`, a name with an optional `.sandbox` or `.develop` part, suffix `.my.salesforce.com`; `client_credentials` with `client: 'connection'` (secrets `clientId`, `clientSecret` of an app the customer's administrator makes in their own organisation), token address `https://{api}/services/oauth2/token`, `clientAuth: 'body'`, no scopes sent, `defaultLifetimeSeconds: 900`; no client of the platform and no variable; GET operations only; the API version a constant. Read operations as design section 4, "In the connector file": names `import_*`, `output: []`, every input checked, no URL taken, `timeoutMs` and `maxResponseBytes` set, a "next" address cut to its cursor. `test` reads the account. Features `intake.salesforce`, off; labels in `packages/i18n/locales/en.json`, namespace `connectors`, with `ar-XB.json` made by the house command.
- **Q40.307 The objects and fields.** In `packages/server/src/intake/sources/`, `salesforce.ts` with `defineIntakeSource`: the objects the organisation itself lists that can be queried and that people see in its pages, without settings, history, share and feed objects; fields from each object's description (compound fields as their parts, picklists, references; the bytes of files never); users; the stages with their outcome. A field or object the person may not see is left out and counted. An object with more than 500 fields gives the first 500, standard ones first, and counts the rest. Fields with their types, options, references and the column rule S10.
- **Q40.308 Reading.** `read` gives pages as `SourcePage`: ids, `changedAt`, cells by the rules of design section 4, the same columns on every page. Stopped after any page and resumed from its cursor, the read is complete.
- **Q40.309 What changed.** By `SystemModstamp` at or after the time, ordered by it and the id; deleted rows are not asked for.
- **Q40.310 Limits.** 1,000 rows a page, asked with the header `Sforce-Query-Options: batchSize=1000` (the vendor gives 2,000 by itself, more than a page may hold), every query ordered by `SystemModstamp` and `Id`; on through `nextRecordsUrl`, taken only as a path below `/services/data/v` and reduced to its locator; an object is started again from the last time and id when the locator is gone. The day's calls are shared with the customer's other tools: the header `Sforce-Limit-Info` ends a read with `quota_spent` at half of them. The limit comes as status 403: `readError` tells it (`REQUEST_LIMIT_EXCEEDED`) from a missing right and from a plan without API access (`API_DISABLED_FOR_ORG`, `not_allowed`). `waitMs` is returned before the limit is hit; a refusal gives the right `SourceErrorCode`.
- **Q40.311 The fake and the proof.** `packages/server/test/intake/sources/fakes/salesforce.ts` with made-up data (at least three full pages of the largest object at the page size the source asks for, empty values, long text, odd characters, options, references, rows with one time stamp), written from the checked facts and before the source; it checks the sign-in, refuses unknown paths and behaves as the vendor does at its limits. The kit's standard cases and attack cases (design section 5) all pass for every entry.
- **Q40.312 Live check and documents.** `packages/server/test/live/intake-salesforce.live.test.ts` (skipped without its variables); lines in `docs/HUMAN_TODO.md`: the terms line, first; a developer organisation; the text for a customer's administrator: making the app, its reading-only user, the two values to hand over; the screens in `autobuild/UI_DEFERRED.md`; `docs/ARCHITECTURE.md`, `docs/BUILD_REPORT.md`, `.env.example` where a variable is new.
- **Q40.313 The profile.** The Salesforce profile of `templates/crm/intake/profiles/` (TIMPP) recognises the tables this source gives: the API's names added as aliases where they differ from the export's, one fixture made from the fake, and no second profile. The profile also says which objects are taken when nobody chooses.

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

- A name, path or limit that cannot be confirmed is built as the design says and marked (Q40.305).
- The customer's own app, not ours (design section 7): an app of ours must be installed in each organisation, with rotating tokens and a fixed outgoing address or signed requests, which the platform does not have.
- The administrator picks the user the app runs as, and that user can be given reading rights only: the one way Salesforce itself enforces it. `docs/HUMAN_TODO.md` holds the text that says so.
- A query is built only from names the organisation's description gave and that match `^[A-Za-z][A-Za-z0-9_]{0,79}$`; no text of a person enters it. A query too long for an address is split by fields and joined by id within `maxCalls`.
- Addresses of the app or of set-up pages (`lightning.force.com`) and old instance names are refused; the later screen helps to find the name. A customer without API access (small plans) uses the export files, which TIMPP reads without this track.
- No word for a record type is spelled in `packages/` (S9).

## Screens for later

The fields for the account's address name and the two values of the app, with help for finding them (design section 8).

## Step outline

Tier and effort are suggestions. "Independent" means an agent that did not see the work; where the
house rule asks for Fable, the line goes to `autobuild/FABLE_OWED.md`. The gates follow
`autobuild/CHAIN_D.md`.

| Step | Title | Kind | Produces | Build | Review | Covers |
| --- | --- | --- | --- | --- | --- | --- |
| TIMPVSS01 | What exists; the vendor facts; the fake | test | Q40.305 in the report; the fake with two customers on two hosts | opus, high | opus, high | Q40.305, Q40.311 |
| TIMPVSS02 | The connector | build | The connector file, features, labels, shared lines; a case per operation, refused host settings | opus, high | opus, high | Q40.306, Q40.310 |
| TIMPVSS03 | Objects and fields | build | The object list and the fields from the vendor's own description | opus, high | opus, high | Q40.307 |
| TIMPVSS04 | Reading, changes, the profile | build | KIMP20 to KIMP22 pass; Q40.313 | opus, high | opus, high | Q40.308 to Q40.310, Q40.313 |
| TIMPVSS05 | Harden | harden | The review reads the use of the account host first: which host gets which secret; then queries, names, cursors; repairs with a test each | opus, high | opus, high, independent | Q40.305 to Q40.313 |
| TIMPVSS06 | Acceptance and documents | accept | `pnpm accept:run --only verify,check:selftest,kpi:k1 --strict`; the KPIs; Q40.312 | sonnet, medium | sonnet, medium | all |

Order: as numbered.
