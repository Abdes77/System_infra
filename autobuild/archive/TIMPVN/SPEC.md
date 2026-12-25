# Spec of track TIMPVN: reading from Notion

Reading the databases a person shares from Notion.

The design is `docs/design/part-40-sources.md` (called "the design" here), part of `docs/design/part-40.md`. Step ids are
`TIMPVNS01` to `TIMPVNS10` (`autobuild/plan.json`; changes against the first spec: "Changed by the plan" below). No migration, no online step. Branch
`claude/final-build-timpvn`. **Needs in `main`:** TIMPV1. The chain rules are
`autobuild/CHAIN.md` with the differences of `autobuild/CHAIN_D.md`; the gates follow `autobuild/CHAIN_C.md`, differences 5 and 8.

## Where the track starts

- `packages/server/src/intake/sources/` holds the interface, the runner and the exemplar `pipedrive.ts`; `packages/server/test/intake/sources/` holds the kit. Read them first: this track adds a vendor the same way and changes none of them.
- Connectors: `docs/HOWTO.md`, "Add a connector" and "Add a connector with OAuth". Labels are in the client's catalog, not in the file point 4 names (design section 2).
- Shared files get added lines only: `connectors/types/index.ts`, `intake/sources/index.ts`, `packages/config/src/features.ts`, the two catalogs, the lists in `packages/server/test/connectors/registry.test.ts`, `packages/server/test/intake/sources/registry.test.ts` and `packages/api-contract/test/contract.test.ts`. Other vendor tracks run at the same time; a merge keeps both sides.
- The vendor's npm client may be read for the shape of answers, never used for a call (part 40, M13; builder rule 14). No n8n, no Nango. A copied type file gets its `THIRD_PARTY.md` row.
- The check `no-crm-code` refuses the words deal, contact, company and companies in code and strings of `packages/*/src` (plurals `deals` and `contacts` and names such as `deal_id` pass). Never build such a word from parts (design S9).
- If TIMPVH is in `main`, every `import_*` operation sets `sources: ['import']` (design 6.5).
- **The vendor's terms (design 7.1).** The notes report clauses that may forbid this use to a competing product. The code is built and proved against the fake only. No app is registered at the vendor, no live check is run and the key stays off until the owner's line in `docs/HUMAN_TODO.md` ("terms read, use allowed") is ticked. The file door does not depend on this.

## Requirements

- **Q40.275 The vendor facts are checked first.** Compare design sections 2 and 7 with the notes on Notion in `docs/design/part-40-vendors/` (written on the branches `claude/part-40-vendors-*`) and the vendor's own documentation: hosts, sign-in, paths, paging, largest page, time filters, limits, error answers. Write what was confirmed, from which page, and what was not, at the head of the connector file. To check above all: the version (`2026-12-01` was the newest found: it gives only the title unless the properties are named, so they always are), how many properties fit in one address, whether the limit counts per workspace, the users capability. Where the documentation cannot be opened, the design's value is built, the line says "not confirmed", and the live check of Q40.282 covers it.
- **Q40.276 The connector.** `packages/server/src/connectors/types/notion.ts`: entry `notion`, host `api.notion.com`, secret `token` (an internal integration's token) as bearer, the version header fixed in the file; POST only to the constant search and query paths. The operations come from one function so that TIMPVO can add `notion_signin`. Read operations as design section 4, "In the connector file": names `import_*`, `output: []`, every input checked, no URL taken, `timeoutMs` and `maxResponseBytes` set, a "next" address cut to its cursor. `test` reads the account. Features `intake.notion`, off; labels in `packages/i18n/locales/en.json`, namespace `connectors`, with `ar-XB.json` made by the house command.
- **Q40.277 The objects and fields.** In `packages/server/src/intake/sources/`, `notion.ts` with `defineIntakeSource`: every data source the integration can see, found by search and, since search is not complete, through the parent databases; archived rows too, marked in a column; fields from its properties (title, text, number, select, status, several choices, date with its end in a second column, people, relation, e-mail, phone, address, checkbox, formula, rollup, created and edited times); pages outside databases are left out and counted. Fields with their types, options, references and the column rule S10.
- **Q40.278 Reading.** `read` gives pages as `SourcePage`: ids, `changedAt`, cells by the rules of design section 4, the same columns on every page. Stopped after any page and resumed from its cursor, the read is complete.
- **Q40.279 What changed.** By the filter `last_edited_time` on or after, sorted by `created_time`. The vendor cuts times to the minute: the five minutes of design section 4 cover it.
- **Q40.280 Limits.** 180 calls in 60 s; 429 and 529 are waits. A query that ends at 10,000 rows with `request_status` `incomplete` goes on in a new window from the last `created_time` seen (never `last_edited_time`: rows move while people work). If more than 10,000 rows share one minute the object stops with `refused`, never as if complete. `waitMs` is returned before the limit is hit; a refusal gives the right `SourceErrorCode`.
- **Q40.281 The fake and the proof.** `packages/server/test/intake/sources/fakes/notion.ts` with made-up data (at least three full pages of the largest object at the page size the source asks for, empty values, long text, odd characters, options, references, rows with one time stamp), written from the checked facts and before the source; it checks the sign-in, refuses unknown paths and behaves as the vendor does at its limits. The kit's standard cases and attack cases (design section 5) all pass for every entry.
- **Q40.282 Live check and documents.** `packages/server/test/live/intake-notion.live.test.ts` (skipped without its variables); lines in `docs/HUMAN_TODO.md`: the terms line, first; then an internal integration in a test workspace with read capabilities only, and its token; the screens owed in the report of the documents step (not in `autobuild/UI_DEFERRED.md`); `docs/ARCHITECTURE.md`, `docs/BUILD_REPORT.md`, `.env.example` where a variable is new.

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

- A name, path or limit that cannot be confirmed is built as the design says and marked (Q40.275).
- A relation or a list of people longer than 25 is cut by the vendor: the rest is asked by property within `maxCalls` (4), and a cell still cut is counted, never passed as whole.
- A relation to a table that was not shared is missing without an error: the source compares and counts such columns where the other side shows them.
- The version is the newest the checked facts cover, and changes only with the fake.
- A page's body text is not read; the notes say so to the person through TIMPVW's notices.

## Screens for later

The platform in the picker, its sign-in and its list of objects (design section 8).

## Changed by the plan

No requirement and no KPI target is weaker. What differs, and why:

- **Q40.282, screens:** listed in the report of TIMPVNS10, since CHAIN_D difference 5 forbids new rows in `autobuild/UI_DEFERRED.md`.
- **Q40.282, terms:** the live test also stays locked until the terms line TIMPVN-1 in `docs/HUMAN_TODO.md` is ticked: clause 3.1(l) of Notion's Developer Terms (2 April 2026) forbids receiving end users' tokens, 3.1(c) and (h) competing use.
- **Q40.280, `waitMs`:** returned in two places only, with no rows: after a 503 that a smaller page may cure, and while one cut value cannot be had. Otherwise none: Notion says nothing of what is left before the limit is hit, and the runner drops what a refusal says. The pace (350 ms between calls) keeps one read under 180 calls in 60 s, so the limit is not hit by it; after a 429 or 529 the runner waits.
- **Q40.280, windows:** a new query starts at the last minute of almost every page, not only when a query ends `incomplete`, because rows of a border minute would otherwise come twice, which KIMP20 and the kit refuse. More than 10,000 rows in one minute are `refused`, as asked; exactly 10,000 with later rows behind them are refused too, since the answer cannot be told apart.
- **Q40.279:** rows in Notion's trash never come from a query, so a read of changes cannot show them; named as a known limit for TIMPVW.
- **Ten steps in place of five:** facts, fake, connector, cells, window rule and odd tables are small steps a cheaper model can build; source and hardening stay on the strong one.
- **Gates:** build steps run their own tests and the phases; full `pnpm verify` runs in TIMPVNS03, TIMPVNS07 and TIMPVNS09 and at the closing, through `autobuild/steps/gate.mjs`. The other build steps are covered by joined full runs of the track session in a clean worktree (PLAN_REVIEW.md, "Full runs"). The acceptance suite `verify` stops at 1,000 s and a full run needs more here, so the proof of a full run replaces it; no limit is raised.
- **Models:** haiku, sonnet, opus. `autobuild/CHAIN.md` step 3 names four tiers, but the retry ladder would start the fourth, which this track's rules do not allow.

## Step outline

The steps, their order, models, reviews and checks are in `autobuild/plan.json`; the briefs are in `autobuild/steps/`.
