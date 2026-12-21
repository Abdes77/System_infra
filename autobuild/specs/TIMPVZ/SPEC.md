# Spec of track TIMPVZ: reading from Zoho CRM

Reading the modules of a Zoho CRM account in one of seven data centres.

The design is `docs/design/part-40-sources.md` (called "the design" here), part of `docs/design/part-40.md`. Step ids are
`TIMPVZS01` to `TIMPVZS06`. No migration, no online step. Branch
`claude/final-build-timpvz`. **Needs in `main`:** TIMPVH (and with it TIMPV1) and TIMPP, and the owner's answer on the vendor's terms (design 7.1). The chain rules are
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

- **Q40.315 The vendor facts are checked first.** Compare design sections 2 and 7 with the notes on Zoho CRM in `docs/design/part-40-vendors/` (written on the branches `claude/part-40-vendors-*`) and the vendor's own documentation: hosts, sign-in, paths, paging, largest page, time filters, limits, error answers. Write what was confirmed, from which page, and what was not, at the head of the connector file. To check above all: whether the sign-in accepts PKCE and scopes joined by commas, reading by ids with fields, whether the token endpoint answers errors with status 200 (the flow code already reads both). Where the documentation cannot be opened, the design's value is built, the line says "not confirmed", and the live check of Q40.322 covers it.
- **Q40.316 The connector.** `packages/server/src/connectors/types/zoho.ts`: entry `zoho_crm` with `hosts.account`: setting `dataCentre`, a closed list of pairs (US, EU, IN, AU, JP, CA with `accounts.zohocloud.ca`, and SA; China, the Emirates and the UK are left out until a customer needs one and its hosts are confirmed); OAuth code flow at `https://{oauth}/oauth/v2/auth`, `/token` and `/token/revoke`, `clientAuth: 'body'`, `access_type` `offline`, the read scopes of design section 7 as one text joined by commas, `OAUTH_ZOHO_CLIENT_ID` and `_SECRET`; header `Zoho-oauthtoken`. Read operations as design section 4, "In the connector file": names `import_*`, `output: []`, every input checked, no URL taken, `timeoutMs` and `maxResponseBytes` set, a "next" address cut to its cursor. `test` reads the account. Features `intake.zoho_crm`, off; labels in `packages/i18n/locales/en.json`, namespace `connectors`, with `ar-XB.json` made by the house command.
- **Q40.317 The objects and fields.** In `packages/server/src/intake/sources/`, `zoho_crm.ts` with `defineIntakeSource`: the modules the account lists as readable through the API, custom ones too, without the vendor's internal ones; fields with their pick lists and look-ups; pipelines with stages; users. Fields with their types, options, references and the column rule S10.
- **Q40.318 Reading.** `read` gives pages as `SourcePage`: ids, `changedAt`, cells by the rules of design section 4, the same columns on every page. Stopped after any page and resumed from its cursor, the read is complete.
- **Q40.319 What changed.** By the header `If-Modified-Since`; an answer without a body (204, 304) means no rows. If the check shows the list ignores the header, sorted by `Modified_Time`, newest first, until the first older row.
- **Q40.320 Limits.** 200 rows a page with `page_token`; at most 50 fields a call, the rest asked by id (`maxCalls` 4); one call at a time (the free plan allows 5 for the whole app); the read ends as `quota_spent` at half of the day's credits when the vendor shows them; `TOO_MANY_REQUESTS`. A page token lives 24 hours: after that `cursor_expired`. It ends at 100,000 rows: rows are read sorted by `Modified_Time`, oldest first, and a new window starts from the last time seen; if the check shows `If-Modified-Since` is ignored, the object stops there with `refused`, never as if complete. `waitMs` is returned before the limit is hit; a refusal gives the right `SourceErrorCode`.
- **Q40.321 The fake and the proof.** `packages/server/test/intake/sources/fakes/zoho.ts` with made-up data (at least three full pages of the largest object at the page size the source asks for, empty values, long text, odd characters, options, references, rows with one time stamp), written from the checked facts and before the source; it checks the sign-in, refuses unknown paths and behaves as the vendor does at its limits. The kit's standard cases and attack cases (design section 5) all pass for every entry.
- **Q40.322 Live check and documents.** `packages/server/test/live/intake-zoho.live.test.ts` (skipped without its variables); lines in `docs/HUMAN_TODO.md`: the terms line, first; a Zoho API console app with the seven data centres switched on and the setting "one secret for all" (by default each centre has its own; if the setting is missing, only the EU centre is offered and the case comes back to the design); test accounts in the EU and the US; the screens in `autobuild/UI_DEFERRED.md`; `docs/ARCHITECTURE.md`, `docs/BUILD_REPORT.md`, `.env.example` where a variable is new.
- **Q40.323 The profile.** The Zoho CRM profile of `templates/crm/intake/profiles/` (TIMPP) recognises the tables this source gives: the API's names added as aliases where they differ from the export's, one fixture made from the fake, and no second profile. The profile also says which objects are taken when nobody chooses.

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

- A name, path or limit that cannot be confirmed is built as the design says and marked (Q40.315).
- The person chooses the data centre before signing in; a wrong choice ends in a failed sign-in with a code, never in a call elsewhere.
- The callback's `accounts-server` and `location` are ignored: no address from a browser is used.

## Screens for later

The choice of the data centre, with help for finding it (design section 8).

## Step outline

Tier and effort are suggestions. "Independent" means an agent that did not see the work; where the
house rule asks for Fable, the line goes to `autobuild/FABLE_OWED.md`. The gates follow
`autobuild/CHAIN_D.md`.

| Step | Title | Kind | Produces | Build | Review | Covers |
| --- | --- | --- | --- | --- | --- | --- |
| TIMPVZS01 | What exists; the vendor facts; the fake | test | Q40.315 in the report; the fake with two customers on two hosts | opus, high | opus, high | Q40.315, Q40.321 |
| TIMPVZS02 | The connector | build | The connector file, features, labels, shared lines; a case per operation, refused host settings | opus, high | opus, high | Q40.316, Q40.320 |
| TIMPVZS03 | Objects and fields | build | The object list and the fields from the vendor's own description | opus, high | opus, high | Q40.317 |
| TIMPVZS04 | Reading, changes, the profile | build | KIMP20 to KIMP22 pass; Q40.323 | opus, high | opus, high | Q40.318 to Q40.320, Q40.323 |
| TIMPVZS05 | Harden | harden | The review reads the use of the account host first: which host gets which secret; then queries, names, cursors; repairs with a test each | opus, high | opus, high, independent | Q40.315 to Q40.323 |
| TIMPVZS06 | Acceptance and documents | accept | `pnpm accept:run --only verify,check:selftest,kpi:k1 --strict`; the KPIs; Q40.322 | sonnet, medium | sonnet, medium | all |

Order: as numbered.
