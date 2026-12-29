# TAS5S02r · A report built from a page that is given, with a figure and a text on paper

## Outcome

A copy of a shared screen is a PDF. The server already builds one: `buildPrint` with root `report` prints a report page as one
person may see it. Two things are missing. It takes the page only by id from the person's configuration, while a copy's page
exists only in memory. And its blocks cannot print a single number or a text: `report.table` needs a grouping, `report.compare` needs two
dates, and there is no text block. This step adds both. Every existing caller behaves exactly as before.

## Start from the finished work

This step was built and verified once as TAS5S02 and then set aside by the build tool for a wrong list of protected files, not for
its code. First run `git apply --exclude=autobuild/PLAN_REVIEW.md autobuild/failed/TAS5S02.patch`, read `autobuild/reports/TAS5S02.md`, compare the result with this
brief, repair what differs, and run every check again: nothing of the old report counts for this one. The old lines `- TAS5S02: ...`
in `docs/DECISIONS.md` stay; add one `- TAS5S02r: ...`.

## Read

- `packages/server/src/print/build.ts` lines 70 to 175 (types, registries) and 335 to 559 (reports)
- `packages/print/src/report/index.ts` lines 1 to 45 (the pattern), `common.ts` lines 155 to 243, `shared.ts` lines 20 to 105, `compare.ts` lines 150 to 195 (compact numbers, money by currency), `settings/common.ts`, `settings/measure.ts`
- `packages/print/src/model.ts` lines 16 to 60 (`DocNode`), `packages/print/src/walk.ts` lines 245 to 382
- `packages/blocks/src/blocks/text/markdown.ts` (whole) and the import in `text/Component.tsx` line 5
- tests to copy: `packages/print/test/report/compare.test.ts`, `packages/print/test/blocks/fake-ctx.ts`; `packages/server/test/print/build.test.ts` lines 1 to 90; `packages/server/test/reports/support.ts` lines 185 to 245 and 362 to 390 (`exportWorkspace`, `block`)

## Owns

- `packages/print/src/report/screen.ts` (new: `screenFigure`, `screenText`, `screenDefs`, `registerScreenBlocks`), its export in `report/index.ts`; `packages/print/test/report/screen.test.ts` (new)
- `packages/config/src/markdown.ts` (new: the content of the block's `markdown.ts`, moved) and its export line in `packages/config/src/index.ts`, nothing else in `packages/config`; `packages/blocks/src/blocks/text/markdown.ts` re-exports the same names from `@erp/config`
- `packages/server/src/print/build.ts`; `packages/server/test/print/given-page.test.ts` (new)

## Do not change

- `reportDefs`, `reportBlockSettings` (the two new blocks are not offered in the builder, so they stay out of both lists), the other report blocks and their tests, every caller of `buildPrint`, `packages/blocks` beyond the one line, the block catalogue.

## Interfaces

```ts
// BuildPrintInput: exactly one of the two; `page` only with root 'report' (else a thrown Error, a caller's mistake)
pageId?: string | undefined;
/** A report page made by the server for this one build. The caller decided that the person may have it. */
page?: ResolvedPage | undefined;
```

- With `page`: no lookup in the configuration and no demand for a `report.*` block; the registry is the report definitions **plus** `screenDefs`; the walk's features are the tenant's plus `reports.pages` and `reports.export`, because the report blocks are here only the paper form of a screen and whoever calls has checked the right to export (a tenant with `records.csv` alone may make a copy, see TAS5S03r). Everything else (store, policy, scope, deadline, notices) is the same code path; no second loader and no second scope.
- With `pageId`: byte for byte as today, and the two new blocks are unknown there (left out and counted as any screen block).
- `screen.figure`, version 1, feature `reports.pages` (a literal): settings `{ typeId, filter?, measure: { fn, field? }, label?, format?: 'standard' | 'compact' }`; one totals need through `totalsBase` (so `report: true`, exact count, a hidden measure is `null`); prints one `keyValues` row, `strong`, the label or `measureHeading`, the value through `measureText` (one line for each currency), compact as `report.compare` writes it. A refused or empty total prints the empty text, never 0.
- `screen.text`, version 1, feature `reports.pages`: settings `{ text: <language map, at most 20,000 characters each>, style?: 'markdown' | 'heading' | 'muted' }`, default `markdown`. `markdown`: read with `parseMarkdown`; a heading becomes a text of style `heading`, a paragraph a text, a list one text for each item starting with `•` or its number; inline marks become their plain words, a link only its words (no address), nothing becomes an image. `heading` and `muted`: the text as it is, one node. No formula segments: `{= ... }` stands there as typed (this is why `print.text` is not used). An empty text prints nothing.
- Moving the Markdown reader keeps one reader in the repository: `@erp/server` may not import `@erp/blocks`, and a block's folder may import only the packages listed in `packages/blocks/test/standard.test.ts` (`ALLOWED_IMPORTS`), which has `@erp/config` and not `@erp/print`. That test is right and stays as it is. `@erp/config` is safe for the browser and is already a dependency of blocks and print; the reader imports nothing. **The browser gets no more than today**: build the client app before and after, put the sizes of the start and of the text block's chunk into the report; the start may grow by the reader's own bytes at most (under 2 kB), and nothing of `packages/print/src` is in the client's build because of this step.

## Done when

- `pnpm test packages/print/test/report/screen.test.ts` passes: `describe('screen.figure')`, at least 7 tests (count, sum, average; money in two currencies; hidden measure; refused total; compact; label in another language; the need has `report: true`), `describe('screen.text')`, at least 7 (heading, list, bold and link as words, `{= 1 }` as typed, HTML as text, an empty text, right to left).
- `pnpm test packages/server/test/print/given-page.test.ts` passes: `describe('a given page')`, at least 8 tests on a real workspace: a page in no configuration prints a table, a figure and a text for `admin`; the same page for a role that never sees the amount prints it empty and the document's HTML holds no amount; a tenant without `reports.pages` gets the same document; both or neither of `pageId` and `page` throws; `page` with another root throws; a past deadline throws `PrintDeadlineError`; a page **by id** that holds a `screen.figure` leaves it out and counts it; the caller's page object is not changed.
- `pnpm test packages/print/test packages/server/test/print packages/server/test/reports packages/server/test/procedures/print.test.ts packages/server/test/procedures/reports.test.ts packages/blocks/test` passes with no existing test edited; `pnpm ai:catalogue` changes nothing.
- `pnpm verify` exits 0 (last section).

## Out of scope

- Turning a screen into such a page, the right to export, rendering (TAS5S03r).

## Rules for this step

- Rules 4, 14, 15 and 16 of `autobuild/RULES.md` hold (tests, existing code first, licences, no screen and no browser test). A Markdown reader, a table and a chart on paper exist and are named above; use them, no package is needed. The report has the lines `Rule 14:`, `Reuse:` and, when a person would see something, `UI deferred:`.
- No change of a frozen file, no migration, no new outside dependency.
- **Track TAS10 (the shape of a screen, checking and cutting it) is not on this branch**: `packages/server/src/assistant/`, `packages/api-contract/src/schemas/screen.ts` and the feature `assistant.screens` do not exist here; do not import, imitate or create them. A screen is a JSON value `{ format: 1, title, root }` whose `root` is a `BlockNode` of `@erp/config`.
- TAS8 (`packages/server/src/assistant/{rules/**,decide.ts,reactions.ts}`, `middleware/gate.ts`) and TAS9 (all named `assistant-files`) are built at the same time: touch none of it. New files lie in `packages/server/{src,test}/share/` or carry `share` in their name.
- No variable is read at start-up. Never an address, a title, a note or a piece of a screen in a log line, an error text, an audit row or an event.
- Each choice this brief leaves to you: one line `- TAS5S02r: ...` in `docs/DECISIONS.md` under `## Final build, track TAS5` (do not read the rest of that file).
- PostgreSQL: `pg_ctlcluster 16 main start`; stop everything you started. Order: the step's own tests; then `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` (these three at the same time, never beside a test that uses the database or measures time); then the K commands; last one full `pnpm verify`. It takes about 30 minutes: in the background, output in a file, and do not stop it before 60. The report has the line `Verify: exit 0 in <s> s`; with another code repair the cause and run it again.
- **Reviewer:** if you change anything under `packages/`, run the step's tests and one full `pnpm verify` in the same way and write **your own** line `Verify: exit 0 in <s> s`: the gate refuses the review without it. If you changed nothing there, say so.
