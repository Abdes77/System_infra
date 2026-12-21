# Spec of track TIMPVG: reading from Google Sheets and Google Contacts

Reading a spreadsheet or an address book kept at Google, for companies whose system is a sheet.

The design is `docs/design/part-40-sources.md` (called "the design" here), part of `docs/design/part-40.md`. Step ids are
`TIMPVGS01` to `TIMPVGS06`. No migration, no online step. Branch
`claude/final-build-timpvg`. **Needs in `main`:** TIMPV1. The chain rules are
`autobuild/CHAIN.md` with the differences of `autobuild/CHAIN_D.md`.

## Where the track starts

- `packages/server/src/intake/sources/` holds the interface, the runner and the exemplar `pipedrive.ts`; `packages/server/test/intake/sources/` holds the kit. Read them first: this track adds a vendor the same way and changes none of them.
- Connectors: `docs/HOWTO.md`, "Add a connector" and "Add a connector with OAuth". Labels are in the client's catalog, not in the file point 4 names (design section 2).
- Shared files get added lines only: `connectors/types/index.ts`, `intake/sources/index.ts`, `packages/config/src/features.ts`, the two catalogs, the list in `packages/server/test/connectors/registry.test.ts`. Other vendor tracks run at the same time; a merge keeps both sides.
- The vendor's npm client may be read for the shape of answers, never used for a call (part 40, M13; builder rule 14). No n8n, no Nango. A copied type file gets its `THIRD_PARTY.md` row.
- The check `no-crm-code` refuses the words deal, contact, company and companies in code and strings of `packages/*/src` (plurals `deals` and `contacts` and names such as `deal_id` pass). Never build such a word from parts (design S9).
- If TIMPVH is in `main`, every `import_*` operation sets `sources: ['import']` (design 6.5).
- **The vendor's terms (design 7.1).** The notes name no clause against this use, but nobody read the terms for that question; the owner's line in `docs/HUMAN_TODO.md` says so.

## Requirements

- **Q40.245 The vendor facts are checked first.** Compare design sections 2 and 7 with the notes on Google Sheets and Google Contacts in `docs/design/part-40-vendors/` (written on the branches `claude/part-40-vendors-*`) and the vendor's own documentation: hosts, sign-in, paths, paging, largest page, time filters, limits, error answers. Write what was confirmed, from which page, and what was not, at the head of the connector file. To check above all: the class of the contacts scope, how dates come with `UNFORMATTED_VALUE` and formatted date strings, phone numbers that lost their leading zero. Where the documentation cannot be opened, the design's value is built, the line says "not confirmed", and the live check of Q40.252 covers it.
- **Q40.246 The connector.** `packages/server/src/connectors/types/google.ts`: two entries, `google_sheets` (host `sheets.googleapis.com`, scope `spreadsheets.readonly`) and `google_contacts` (host `people.googleapis.com`, scope `contacts.readonly`), each asking for its own scope only; both with `accounts.google.com` and `oauth2.googleapis.com`, `clientAuth: 'body'`, `access_type` `offline`, `prompt` `consent`, the revoke address, and `OAUTH_GOOGLE_CLIENT_ID` and `_SECRET` (one Google app; TSCH2, which names no variables yet, is told to use the same pair). Read operations as design section 4, "In the connector file": names `import_*`, `output: []`, every input checked, no URL taken, `timeoutMs` and `maxResponseBytes` set, a "next" address cut to its cursor. `test` reads the account. Features `intake.google_sheets`, `intake.google_contacts`, off; labels in `packages/i18n/locales/en.json`, namespace `connectors`, with `ar-XB.json` made by the house command.
- **Q40.247 The objects and fields.** In `packages/server/src/intake/sources/`, two files with `defineIntakeSource`, `google_sheets.ts` and `google_contacts.ts`. Sheets: the parameter `spreadsheets` holds 1 to 20 links or ids; each tab with a non-empty header row is an object `<id>:<tab id>`; the row id is the row number. The cursor holds a short hash of the header row and of the last row read; each range starts at that last row again, and when either differs the sheet was changed meanwhile and the answer is `cursor_expired`. A range beyond the end of the tab is never asked. An Excel file that only lies in Drive is refused with a code, and the person drops it as a file. Contacts: `contacts` (contact source only, not the other person's own profile) with the names, e-mails, phones, organisation, addresses, birthday, note and groups; `contact_groups`. The row id is the id of the `CONTACT` source, because the `resourceName` can change; step S01 checks that a deleted person's answer carries it, and if not the `resourceName` is the id and a changed one is counted. Fields with their types, options, references and the column rule S10.
- **Q40.248 Reading.** `read` gives pages as `SourcePage`: ids, `changedAt`, cells by the rules of design section 4, the same columns on every page. Stopped after any page and resumed from its cursor, the read is complete.
- **Q40.249 What changed.** Sheets: `full`. Contacts: `mark` with the sync token; an expired token, as status 400 or 410 on a call with a token, is `cursor_expired` (the note names the reason `EXPIRED_SYNC_TOKEN`; it is read once `readError` can be used, design 6.5); deleted people are listed in `deleted`.
- **Q40.250 Limits.** 60 reads a minute per person for Sheets; ranges of 1,000 rows. `waitMs` is returned before the limit is hit; a refusal gives the right `SourceErrorCode`.
- **Q40.251 The fake and the proof.** `packages/server/test/intake/sources/fakes/google.ts` with made-up data (at least three full pages of the largest object at the page size the source asks for, empty values, long text, odd characters, options, references, rows with one time stamp), written from the checked facts and before the source; it checks the sign-in, refuses unknown paths and behaves as the vendor does at its limits. The kit's standard cases and attack cases (design section 5) all pass for every entry.
- **Q40.252 Live check and documents.** `packages/server/test/live/intake-google.live.test.ts` (skipped without its variables); lines in `docs/HUMAN_TODO.md`: one Google Cloud app with both scopes, verified for sensitive scopes and published (in testing a sign-in ends after 7 days); a test sheet and address book; the screens in `autobuild/UI_DEFERRED.md`; `docs/ARCHITECTURE.md`, `docs/BUILD_REPORT.md`, `.env.example` where a variable is new.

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

- A name, path or limit that cannot be confirmed is built as the design says and marked (Q40.245).
- No Drive scope is asked for (S12). A link is reduced to its id by a pattern; any other host or shape is refused.
- A row's number is not a lasting id: a sheet changed between two reads is read whole, and the later screen says so.
- The first row with two or more filled cells is the header, as TIMPR reads files.

## Screens for later

The field for links to sheets, with help for sharing; both platforms in the picker (design section 8).

## Step outline

Tier and effort are suggestions. "Independent" means an agent that did not see the work; where the
house rule asks for Fable, the line goes to `autobuild/FABLE_OWED.md`. The gates follow
`autobuild/CHAIN_D.md`.

| Step | Title | Kind | Produces | Build | Review | Covers |
| --- | --- | --- | --- | --- | --- | --- |
| TIMPVGS01 | What exists; the vendor facts; the fakes | test | Q40.245 in the report; both fakes with their fixtures | opus, high | opus, high | Q40.245, Q40.251 |
| TIMPVGS02 | The connectors | build | The connector file with both entries, features, labels, shared lines; a case per operation | opus, high | opus, high | Q40.246, Q40.250 |
| TIMPVGS03 | Google Sheets | build | The source, KIMP20 to KIMP22 pass for it | opus, high | opus, high | Q40.247 to Q40.250 |
| TIMPVGS04 | Google Contacts | build | The source, KIMP20 to KIMP22 pass for it | opus, high | opus, high | Q40.247 to Q40.250 |
| TIMPVGS05 | Harden | harden | The review reads both as an attacker with a vendor account and with chosen links and names; repairs with a test each | opus, high | opus, high, independent | Q40.245 to Q40.251 |
| TIMPVGS06 | Acceptance and documents | accept | `pnpm accept:run --only verify,check:selftest --strict`; the KPIs; Q40.252 | sonnet, medium | sonnet, medium | all |

Order: as numbered.
