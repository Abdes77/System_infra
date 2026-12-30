# Spec of track TIMPVM: reading from Outlook contacts

Reading the Outlook address book through Microsoft Graph. Excel workbooks are not read here: see the
decisions below.

The design is `docs/design/part-40-sources.md` (called "the design" here), part of `docs/design/part-40.md`. Step ids are
`TIMPVMS01` to `TIMPVMS09`. No migration, no online step. Branch
`claude/final-build-timpvm`. **Needs in `main`:** TIMPV1. The chain rules are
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

- **Q40.255 The vendor facts are checked first.** Compare design sections 2 and 7 with the notes on Outlook contacts in `docs/design/part-40-vendors/` (written on the branches `claude/part-40-vendors-*`) and the vendor's own documentation: hosts, sign-in, paths, paging, largest page, time filters, limits, error answers. Write what was confirmed, from which page, and what was not, at the head of the connector file. To check above all: the largest page, whether the folder list names the default folder, how a birthday without a year comes, personal accounts. Where the documentation cannot be opened, the design's value is built, the line says "not confirmed", and the live check of Q40.262 covers it.
- **Q40.256 The connector.** `packages/server/src/connectors/types/microsoft.ts`: entry `microsoft_contacts`, host `graph.microsoft.com`, OAuth at `login.microsoftonline.com/common/oauth2/v2.0` with the scopes `Contacts.Read`, `User.Read` and `offline_access`, `clientAuth: 'body'`, no revoke address, `OAUTH_MICROSOFT_CLIENT_ID` and `_SECRET`; every request asks for ids that stay the same when a contact is moved. Read operations as design section 4, "In the connector file": names `import_*`, `output: []`, every input checked, no URL taken, `timeoutMs` and `maxResponseBytes` set, a "next" address cut to its cursor. `test` reads the account. Features `intake.microsoft_contacts`, off; labels in `packages/i18n/locales/en.json`, namespace `connectors`, with `ar-XB.json` made by the house command.
- **Q40.257 The objects and fields.** In `packages/server/src/intake/sources/`, `microsoft_contacts.ts` with `defineIntakeSource`: the default folder and every other contact folder, with their subfolders, as one object with the folder's name in a column, the default folder read once; contact groups as an object of their own, left out with a count when the account does not give them. Fields with their types, options, references and the column rule S10.
- **Q40.258 Reading.** `read` gives pages as `SourcePage`: ids, `changedAt`, cells by the rules of design section 4, the same columns on every page. Stopped after any page and resumed from its cursor, the read is complete.
- **Q40.259 What changed.** `mark`: one delta link per folder, kept as its token only and put back on the constant address; all folders' tokens travel in the one cursor and the one mark (review line V7); a contact moved between folders comes as removed and as a row, and the row wins (TIMPVW, Q40.340); 410 or a lost state is `cursor_expired`.
- **Q40.260 Limits.** Status 429 and 503; at most 4 calls at once per mailbox, so one at a time here. `waitMs` is returned before the limit is hit; a refusal gives the right `SourceErrorCode`.
- **Q40.261 The fake and the proof.** `packages/server/test/intake/sources/fakes/microsoft.ts` with made-up data (at least three full pages of the largest object at the page size the source asks for, empty values, long text, odd characters, options, references, rows with one time stamp), written from the checked facts and before the source; it checks the sign-in, refuses unknown paths and behaves as the vendor does at its limits. The kit's standard cases and attack cases (design section 5) all pass for every entry.
- **Q40.262 Live check and documents.** `packages/server/test/live/intake-microsoft.live.test.ts` (skipped without its variables); lines in `docs/HUMAN_TODO.md`: a Microsoft Entra app (work account, platform "Web") with these permissions and publisher verification, without which other companies' users cannot allow it; a work account and a personal account to try; the screens in `autobuild/UI_DEFERRED.md`; `docs/ARCHITECTURE.md`, `docs/BUILD_REPORT.md`, `.env.example` where a variable is new.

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
- No wider scope is asked for (category colours, shared folders): in a new customer tenant a person may not allow those, and the whole sign-in would stop.
- **Someone reported as removed is looked up before it is believed**, so a person who moved to another folder comes as a row, not as a deletion. Of a row and a deletion of one id in one run the later one is right; Q40.259 and Q40.340 say that the row wins, which would keep a person deleted during a read. The line for TIMPVW stands in docs/DECISIONS.md.
- **A cursor and a mark hold ids, numbers, codes and Microsoft's tokens only**, never a folder name or another text of the customer.
- **Excel through Graph is not built** (design section 7): Microsoft's permission tables ask for a write scope to read cells, and a download leads to a host per customer. The customer drops the workbook as a file. No Excel entry, key or scope is prepared.

## Screens for later

The platform in the picker, its sign-in and its list of objects (design section 8).

## Step outline

Tier and effort are suggestions. "Independent" means an agent that did not see the work; where the
house rule asks for Fable, the line goes to `autobuild/FABLE_OWED.md`. The gates follow
`autobuild/CHAIN_D.md`.

| Step | Title | Kind | Produces | Build | Review | Covers |
| --- | --- | --- | --- | --- | --- | --- |
| TIMPVMS01 | What exists already, and the vendor facts | integrate | Q40.255 in the report, each fact with its origin; corrections of the briefs | sonnet, medium | opus, high | Q40.255 |
| TIMPVMS02 | The made-up Outlook contacts | test | The fake, its fixtures and what a read must give, by hand | sonnet, medium | opus, high | Q40.261 |
| TIMPVMS03 | The connector, its feature key and labels | build | The connector file with its sign-in, the lines in the shared lists; one case per operation, refusals, no secret in an answer | opus, high | opus, high | Q40.256, Q40.260 |
| TIMPVMS04 | The source, pure part | build | Columns, cells, the walk of folders, cursor and mark with their bounds | sonnet, medium | opus, high | Q40.257 to Q40.259 |
| TIMPVMS05 | The source: the first, whole read | build | Objects, account, the read of all folders and of the groups; every case of the kit but the three on changes | sonnet, medium | opus, high | Q40.257, Q40.258, Q40.260, Q40.261 |
| TIMPVMS06 | The source: what changed, lookups | build | Reading from a mark, everyone reported as removed looked up first; KIMP20 to KIMP22 pass | sonnet, medium | opus, high | Q40.259 to Q40.261 |
| TIMPVMS07 | Harden | harden | Connector and source read as an attacker with a vendor account would (links, ids, cursors, endless reads, sign-in, secrets); repairs with a test each | opus, high | opus, high, independent | Q40.255 to Q40.261 |
| TIMPVMS08 | Acceptance | accept | The live test file (skipped), the KPIs, the acceptance commands | sonnet, medium | opus, high | Q40.262 |
| TIMPVMS09 | Documents | accept | Q40.262: architecture, owner work, screens for later, build report | sonnet, medium | opus, high | Q40.262 |

Order: as numbered, one after the other. The full `pnpm verify` runs in TIMPVMS03, 06, 07 and 08; the suite `verify`
of `pnpm accept:run` is not used (docs/DECISIONS.md).
