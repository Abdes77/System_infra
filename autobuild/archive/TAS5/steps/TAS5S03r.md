# TAS5S03r · A screen as a PDF, and the right to export

## Outcome

`makeScreenCopy` takes a screen and a person's access and gives the bytes of a PDF: figures, charts and lists with the values
that person may see now, texts as written, everything else as a list. `mayExport` is the one place that says whether a
workspace may make such a copy. Nothing is stored and nothing is sent.

## Read

- `packages/server/src/print/build.ts` (`BuildPrintInput`: `page` came with TAS5S02r), `packages/print/src/report/screen.ts` (TAS5S02r)
- `packages/server/src/reports/export.ts` lines 85 to 172 (the pattern for limits, the deadline and the renderer), `packages/server/src/adapters/pdf.ts` lines 15 to 45 and 82 to 101
- the settings of the eight blocks, to read only (the server may not import `@erp/blocks`): `packages/blocks/src/blocks/{figure,chart,list,board,calendar,detail,text,tabs}/settings.ts`, and `form/settings.ts` lines 14 to 60 (sections, `recordId`)
- `packages/print/src/report/settings/{list,chart,export}.ts`; `packages/config/src/contract.ts` lines 587 to 594 (`ResolvedPage`)
- `packages/server/src/email/limits.ts` line 13 (`MAX_ATTACHMENT_BYTES`), `packages/server/test/reports/support.ts` lines 362 to 460 (`exportWorkspace`, `reportEnv`)

## Owns

- `packages/server/src/reports/may-export.ts`, `packages/server/src/share/page.ts`, `packages/server/src/share/copy.ts` (new)
- `packages/server/src/print/locales/en.json`: the key `reports:screen.notPart`
- `packages/server/test/share/page.test.ts`, `packages/server/test/share/copy.test.ts`, `packages/server/test/share/support.ts` (new)

## Do not change

- `packages/print/**`, `packages/server/src/print/*.ts`, `packages/server/src/reports/export.ts`, `packages/blocks/**`.

## Interfaces

```ts
export const mayExport = (ctx: { features: readonly string[] }): boolean; // 'records.csv' or 'reports.export'
/** What a copy needs of a screen; the shape a checked screen will have (`format` is not read). */
export interface ScreenTree { title: string; root: BlockNode }            // BlockNode of @erp/config
export function screenPage(screen: ScreenTree, o: { title: string; lang: string }): { page: ResolvedPage; notPart: string[] };
export interface ScreenCopyInput { db: TenantDb; tenantId: string; userId: string; access: MemberAccess; features: readonly string[];
  screen: ScreenTree; title: string; lang: string; timeZone: string; deadline: number; now?: Date; signal?: AbortSignal }
export function makeScreenCopy(input: ScreenCopyInput): Promise<{ pdf: Uint8Array; missing: number }>;
export type ScreenCopyCode = 'too_large' | 'renderer_refused' | 'renderer_missing' | 'renderer_failed' | 'renderer_timeout';
export class ScreenCopyError extends Error { readonly code: ScreenCopyCode }
```

There is no type of a checked screen on this branch yet; `ScreenTree` is structural on purpose and stays when it comes.

`screenPage` is pure. Ids by `newId()`; blocks in document order, a block before its children:

| Block | On paper |
| --- | --- |
| figure | `screen.figure` (same `typeId`, `filter`, `measure`, `label`, `format`) |
| chart | `report.chart`: `groupBy`, `measure`, `kind`, `title` = `label` |
| list | `report.list`: the first 20 columns, `filter`, `sort`; then one `screen.figure` for each column with a `total` |
| board | `report.list`: column field, title field, card fields, sum field, each once; sorted by the column field |
| calendar | its `label` as heading; for each source a `report.list`: start, end, title, colour (those set), sorted by start |
| detail | for each section a `report.list` with the filter `id = <recordId.value>` and `title` = the section's title, 20 fields a list |
| text | `screen.text` |
| tabs | for each tab its label as `screen.text` of style `heading`, then its content |
| any other type, or settings that do not fit | `screen.text`, `muted`: catalog text `reports:screen.notPart` ("A part of the screen is not in this copy: {type}"), and the type in `notPart` |

- The page's title is `o.title` (the title typed when sharing); the screen's own `title` is never printed. A `report.export` node with `orientation: 'landscape'` is added when a list has more than 6 columns.
- A list on paper shows at most 1,000 rows and says so (`report.list` does it). Columns above 20 count as one part not in the copy.
- `makeScreenCopy`: `buildPrint({ root: 'report', page, deadline, ... })` through `access.store`, then `renderPdf` for the time left, no transaction open meanwhile. `PrintDeadlineError`, `PrintLimitError` and a PDF above `MAX_ATTACHMENT_BYTES` are `too_large`. `missing` is `notPart.length` plus the counts of the notices `leftOut`, `tooSlow`, `refused`, `print:notice.error` and `print:notice.migrate`: a number, said in the mail, never which ones. It does not ask `mayExport`; its caller does.

## Done when

- `pnpm test packages/server/test/share/page.test.ts` passes: `describe('screen to page')`, at least 16 tests: every row of the table; nested tabs and children in order; 21 and 30 columns; a column total; a detail with two sections; `recordId.var` (not part); an unknown type; settings of the wrong form never throw; the input unchanged (deep-frozen); no filter lost or changed (compared as JSON).
- `pnpm test packages/server/test/share/copy.test.ts` passes: `describe('mayExport')`, at least 4; `describe('the copy')`, at least 9 on a real workspace, reading what the stand-in renderer kept (`readFakePdfs`): the values of `admin`; for `limited`, who never sees an amount, no amount in the HTML and in no attribute; a condition on `user.id` uses the given person; the sender's texts as text, not as HTML; a deadline that has passed; no renderer; a renderer that refuses; `missing` counted; the workspace has `records.csv` alone.
- `pnpm verify` exits 0 (last section).

## Out of scope

- Checking or cutting a screen for a person, mail, jobs. A 12-block timing (TAS5S13r).

## Rules for this step

- Rules 4, 14, 15 and 16 of `autobuild/RULES.md` hold (tests, existing code first, licences, no screen and no browser test). The PDF renderer, the report blocks and the limits exist and are named above; use them, no package is needed. The report has the lines `Rule 14:`, `Reuse:` and, when a person would see something, `UI deferred:`.
- No change of a frozen file, no migration, no new dependency.
- **Track TAS10 (the shape of a screen, checking and cutting it) is not on this branch**: `packages/server/src/assistant/`, `packages/api-contract/src/schemas/screen.ts` and the feature `assistant.screens` do not exist here; do not import, imitate or create them. A screen is a JSON value `{ format: 1, title, root }` whose `root` is a `BlockNode` of `@erp/config`.
- TAS8 (`packages/server/src/assistant/{rules/**,decide.ts,reactions.ts}`, `middleware/gate.ts`) and TAS9 (all named `assistant-files`) are built at the same time: touch none of it. New files lie in `packages/server/{src,test}/share/` or carry `share` in their name.
- No variable is read at start-up. Never an address, a title, a note or a piece of a screen in a log line, an error text, an audit row or an event.
- Each choice this brief leaves to you: one line `- TAS5S03r: ...` in `docs/DECISIONS.md` under `## Final build, track TAS5` (do not read the rest of that file).
- PostgreSQL: `pg_ctlcluster 16 main start`; stop everything you started. Order: the step's own tests; then `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` (these three at the same time, never beside a test that uses the database or measures time); then the K commands; last one full `pnpm verify`. It takes about 30 minutes: in the background, output in a file, and do not stop it before 60. The report has the line `Verify: exit 0 in <s> s`; with another code repair the cause and run it again.
- **Reviewer:** if you change anything under `packages/`, run the step's tests and one full `pnpm verify` in the same way and write **your own** line `Verify: exit 0 in <s> s`: the gate refuses the review without it. If you changed nothing there, say so.
