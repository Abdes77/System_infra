# Spec of track TIMPVM: reading from Microsoft Excel and Outlook contacts

Reading Excel workbooks in OneDrive and the Outlook address book through Microsoft Graph.

The design is `docs/design/part-40-sources.md` (called "the design" here), part of `docs/design/part-40.md`. Step ids are
`TIMPVMS01` to `TIMPVMS06`. No migration, no online step. Branch
`claude/final-build-timpvm`. **Needs in `main`:** TIMPV1. The chain rules are
`autobuild/CHAIN.md` with the differences of `autobuild/CHAIN_D.md`.

## Where the track starts

- `packages/server/src/intake/sources/` holds the interface, the runner and the exemplar `pipedrive.ts`; `packages/server/test/intake/sources/` holds the kit. Read them first: this track adds a vendor the same way and changes none of them.
- Connectors: `docs/HOWTO.md`, "Add a connector" and "Add a connector with OAuth". Labels are in the client's catalog, not in the file point 4 names (design section 2).
- Shared files get added lines only: `connectors/types/index.ts`, `intake/sources/index.ts`, `packages/config/src/features.ts`, the two catalogs, the list in `packages/server/test/connectors/registry.test.ts`. Other vendor tracks run at the same time; a merge keeps both sides.
- The vendor's npm client may be read for the shape of answers, never used for a call (part 40, M13; builder rule 14). No n8n, no Nango. A copied type file gets its `THIRD_PARTY.md` row.
- The check `no-crm-code` refuses the words deal, contact, company and companies in code and strings of `packages/*/src` (plurals `deals` and `contacts` and names such as `deal_id` pass). Never build such a word from parts (design S9).
- If TIMPVH is in `main`, every `import_*` operation sets `sources: ['import']` (design 6.5).

## Requirements

- **Q40.255 The vendor facts are checked first.** Compare design sections 2 and 7 with `docs/design/part-40-vendors/` (the notes on Microsoft Excel and Outlook contacts, if they are in `main`) and the vendor's own documentation: hosts, sign-in, paths, paging, largest page, time filters, limits, error answers. Write what was confirmed, from which page, and what was not, at the head of the connector file. To check above all: whether `Files.Read` is enough for the workbook API (Microsoft's pages disagree); whether a workbook can be downloaded without a redirect to another host, which would be the better way; the largest page and the time filter of contacts; personal accounts. Where the documentation cannot be opened, the design's value is built, the line says "not confirmed", and the live check of Q40.262 covers it.
- **Q40.256 The connector.** `packages/server/src/connectors/types/microsoft.ts`: two entries, `microsoft_excel` (scopes `Files.Read`, `offline_access`) and `microsoft_contacts` (`Contacts.Read`, `offline_access`), host `graph.microsoft.com`, OAuth at `login.microsoftonline.com/common/oauth2/v2.0`, `clientAuth: 'body'`, no revoke address, `OAUTH_MICROSOFT_CLIENT_ID` and `_SECRET`. Read operations as design section 4, "In the connector file": names `import_*`, `output: []`, every input checked, no URL taken, `timeoutMs` and `maxResponseBytes` set, a "next" address cut to its cursor. `test` reads the account. Features `intake.microsoft_excel`, `intake.microsoft_contacts`, off; labels in `packages/i18n/locales/en.json`, namespace `connectors`, with `ar-XB.json` made by the house command.
- **Q40.257 The objects and fields.** In `packages/server/src/intake/sources/`, two files with `defineIntakeSource`, `microsoft_excel.ts` and `microsoft_contacts.ts`. Excel: workbooks (`.xlsx`) found by search, each worksheet an object, read through the workbook API by ranges of at most 1,000 rows; the row id is the row number. Contacts: the default folder and every other contact folder as one object with the folder's name in a column. Fields with their types, options, references and the column rule S10.
- **Q40.258 Reading.** `read` gives pages as `SourcePage`: ids, `changedAt`, cells by the rules of design section 4, the same columns on every page. Stopped after any page and resumed from its cursor, the read is complete.
- **Q40.259 What changed.** Excel: `full`. Contacts: `mark` with the delta link, kept as its token only and put back on the constant address.
- **Q40.260 Limits.** Status 429, and the workbook API's limits per app and tenant. `waitMs` is returned before the limit is hit; a refusal gives the right `SourceErrorCode`.
- **Q40.261 The fake and the proof.** `packages/server/test/intake/sources/fakes/microsoft.ts` with made-up data (at least 250 rows in the largest object, empty values, long text, odd characters, options, references, rows with one time stamp), written from the checked facts and before the source; it checks the sign-in, refuses unknown paths and behaves as the vendor does at its limits. The kit's standard cases and attack cases (design section 5) all pass for every entry.
- **Q40.262 Live check and documents.** `packages/server/test/live/intake-microsoft.live.test.ts` (skipped without its variables); lines in `docs/HUMAN_TODO.md`: a Microsoft Entra app with the two read permissions, publisher verification; a work account and a personal account to try; the live check of `Files.Read`, which decides whether the Excel key may be switched on; the screens in `autobuild/UI_DEFERRED.md`; `docs/ARCHITECTURE.md`, `docs/BUILD_REPORT.md`, `.env.example` where a variable is new.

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

- A name, path or limit that cannot be confirmed is built as the design says and marked (Q40.255).
- `Files.ReadWrite` is never asked for, whatever the documentation says. If reading cells is refused in the live check, `microsoft_excel` stays in the code, off, with the reason in its file and in `docs/HUMAN_TODO.md`, and customers use the file door.
- The gate's hosts are not widened to storage hosts for a download.

## Screens for later

The platform in the picker, its sign-in and its list of objects (design section 8).

## Step outline

Tier and effort are suggestions. "Independent" means an agent that did not see the work; where the
house rule asks for Fable, the line goes to `autobuild/FABLE_OWED.md`. The gates follow
`autobuild/CHAIN_D.md`.

| Step | Title | Kind | Produces | Build | Review | Covers |
| --- | --- | --- | --- | --- | --- | --- |
| TIMPVMS01 | What exists; the vendor facts; the fakes | test | Q40.255 in the report; both fakes with their fixtures | opus, high | opus, high | Q40.255, Q40.261 |
| TIMPVMS02 | The connectors | build | The connector file with both entries, features, labels, shared lines; a case per operation | opus, high | opus, high | Q40.256, Q40.260 |
| TIMPVMS03 | Outlook contacts | build | The source, KIMP20 to KIMP22 pass for it | opus, high | opus, high | Q40.257 to Q40.260 |
| TIMPVMS04 | Excel workbooks | build | The source, KIMP20 to KIMP22 pass for it | opus, high | opus, high | Q40.257 to Q40.260 |
| TIMPVMS05 | Harden | harden | The review reads both as an attacker with a vendor account and with chosen links and names; repairs with a test each | opus, high | opus, high, independent | Q40.255 to Q40.263 |
| TIMPVMS06 | Acceptance and documents | accept | `pnpm accept:run --only verify,check:selftest --strict`; the KPIs; Q40.262 | sonnet, medium | sonnet, medium | all |

Order: as numbered.
