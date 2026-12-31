# Spec of track TIMPVD: reading from monday.com

Reading the boards of a monday.com account.

The design is `docs/design/part-40-sources.md` (called "the design" here), part of `docs/design/part-40.md`. Step ids are
`TIMPVDS01` to `TIMPVDS05`. No migration, no online step. Branch
`claude/final-build-timpvd`. **Needs in `main`:** TIMPV1. The chain rules are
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

- **Q40.285 The vendor facts are checked first.** Compare design sections 2 and 7 with the notes on monday.com in `docs/design/part-40-vendors/` (written on the branches `claude/part-40-vendors-*`) and the vendor's own documentation: hosts, sign-in, paths, paging, largest page, time filters, limits, error answers. Write what was confirmed, from which page, and what was not, at the head of the connector file. To check above all: one address for every region, boards with several levels (missing from the plain list unless asked for), the largest page of boards, the present version, whether archived items are given. Where the documentation cannot be opened, the design's value is built, the line says "not confirmed", and the live check of Q40.292 covers it.
- **Q40.286 The connector.** `packages/server/src/connectors/types/monday.ts`: entry `monday`, host `api.monday.com`, secret `token` (a personal token) in the `authorization` header, the version header, GraphQL by POST with constant documents. The operations come from one function so that TIMPVO can add `monday_signin`. Read operations as design section 4, "In the connector file": names `import_*`, `output: []`, every input checked, no URL taken, `timeoutMs` and `maxResponseBytes` set, a "next" address cut to its cursor. `test` reads the account. Features `intake.monday`, off; labels in `packages/i18n/locales/en.json`, namespace `connectors`, with `ar-XB.json` made by the house command.
- **Q40.287 The objects and fields.** In `packages/server/src/intake/sources/`, `monday.ts` with `defineIntakeSource`: every active board as an object, its columns as fields (status and dropdown labels as options, people, dates, numbers, linked boards; links are asked by their own fields, since the plain text of a linked column is empty), its groups as a column, subitems as an object of their own with the parent's id; users. Fields with their types, options, references and the column rule S10.
- **Q40.288 Reading.** `read` gives pages as `SourcePage`: ids, `changedAt`, cells by the rules of design section 4, the same columns on every page. Stopped after any page and resumed from its cursor, the read is complete.
- **Q40.289 What changed.** By the filter on the last update, which knows whole days only: asked one day wider, then compared by `updated_at`. If the check does not confirm it, `full`.
- **Q40.290 Limits.** 500 items a page; a cursor lives 60 minutes and an expired one is `cursor_expired`; errors inside a 200 answer; 429. The calls a day depend on the plan (from 200): when they are spent the answer is `quota_spent`. `waitMs` is returned before the limit is hit; a refusal gives the right `SourceErrorCode`.
- **Q40.291 The fake and the proof.** `packages/server/test/intake/sources/fakes/monday.ts` with made-up data (at least three full pages of the largest object at the page size the source asks for, empty values, long text, odd characters, options, references, rows with one time stamp), written from the checked facts and before the source; it checks the sign-in, refuses unknown paths and behaves as the vendor does at its limits. The kit's standard cases and attack cases (design section 5) all pass for every entry.
- **Q40.292 Live check and documents.** `packages/server/test/live/intake-monday.live.test.ts` (skipped without its variables); lines in `docs/HUMAN_TODO.md`: the terms line, first; then a monday.com test account and a personal token; the screens in `autobuild/UI_DEFERRED.md`; `docs/ARCHITECTURE.md`, `docs/BUILD_REPORT.md`, `.env.example` where a variable is new.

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

- A name, path or limit that cannot be confirmed is built as the design says and marked (Q40.285).
- monday.com needs no rule for hosts: this corrects part 40 (design section 11).
- The number of calls a read needs is worked out from the item counts and given by `objects`, so that the preview can say when a plan's daily calls are too few.

## Screens for later

The platform in the picker, its sign-in and its list of objects (design section 8).

## Step outline

Tier and effort are suggestions. "Independent" means an agent that did not see the work; where the
house rule asks for Fable, the line goes to `autobuild/FABLE_OWED.md`. The gates follow
`autobuild/CHAIN_D.md`.

| Step | Title | Kind | Produces | Build | Review | Covers |
| --- | --- | --- | --- | --- | --- | --- |
| TIMPVDS01 | What exists; the vendor facts; the fake | test | Q40.285 in the report; the fake and its fixtures, failing cases for the source | opus, high | opus, high | Q40.285, Q40.291 |
| TIMPVDS02 | The connector | build | The connector file, features, labels, the lines in the shared lists; one case per operation, refusals, no secret in an answer | opus, high | opus, high | Q40.286, Q40.290 |
| TIMPVDS03 | The source | build | Objects, fields, reading, what changed; KIMP20 to KIMP22 pass | opus, high | opus, high | Q40.287 to Q40.290 |
| TIMPVDS04 | Harden | harden | The review reads connector and source as an attacker with a vendor account (hosts, paths, cursors, scopes, endless reads, secrets); repairs with a test each | opus, high | opus, high, independent | Q40.285 to Q40.291 |
| TIMPVDS05 | Acceptance and documents | accept | `pnpm accept:run --only verify,check:selftest --strict`; the KPIs in the report; Q40.292 | sonnet, medium | sonnet, medium | all |

Order: as numbered.
