# TIMPSS01 · What exists

## Outcome

Everybody after you knows, from one report, what of T06C, TIMPS1 and the workspace's record events the load may lean on, as `main` holds it now, and where that differs from the design.

## Read

- autobuild/steps/_common.md; the design, sections 2 (C2 to C14), 5.3 to 5.5, 6, 10
- packages/server/src/procedures/{csv,csv-import}.ts, imports/start.ts, jobs/{records-import,records-import-sweep}.ts, limits/{bulk,quota}.ts, middleware/gate.ts
- packages/server/src/intake/{store,settle,mark,plan,targets,jobs}.ts, jobs/{intake-run,intake-sweep,intake-propose}.ts
- packages/records/src/store/written.ts; packages/jobs/src/account.ts
- autobuild/archive/TIMPS1/reports/{TIMPS1S09b,TIMPS1S12}.md; autobuild/FINDINGS.md, the lines TIMPS1-F2 to F7

## Owns

- autobuild/reports/TIMPSS01.md only. No code.

## Do not change

- Everything else.

## Interfaces

The report has these eight headings, word for word, each fact with its file and line:

1. `## C3 table`: one row per row of C3's table: holds, or what is different. Known differences to confirm: `match_field_id`, `schedule_id`, `started_by_staff` on `tenant.imports`; legal-entity cells
   (`resolveEntities`, `importEntities`); document tables checked by `writeRow` with `dry`; a line may carry `version` (TIMPDW), any other member is `invalid_row`; the numbering of `errors[].row`.
2. `## Load path`: can the hand-over use `prepareImport` and `writeImport` of `imports/start.ts` as they are? They choose their own command ids and ask `rowsToCreate`; the ledger needs the ids first
   (C4, C9: a row handed over again keeps its id). Say which function is reused and what must be written beside it, line for line what `importStart` refuses that a hand-over must refuse too.
3. `## Ends of an import`: (known: the entry that ends an import stands after up to 99 errors of rows, and `rows_missing` carries a row of 2 or more) every way a row of `tenant.imports` ends (done, done with errors, failed by the job, cancelled, expired, restored, chunks missing), with `status`, the code, who may still write
   after it and for how long, and the event it sends.
4. `## Noise`: every reader of `record.*` in packages/*/src (onEvent, outboxHandlers, polls; `REACTION_NAMES` is the start), whether it is noise or bookkeeping (C6), and whether it asks `isQuiet`. Known: only
   `workflows.trigger` asks; `webhooks.fanout` does not, and T09E is closed.
5. `## Account`: what `records.import` does on a workspace that does not pay (it names no account), and what that means for a load that waits for it.
6. `## Quota`: `load.start` asks `checkQuota` alone, without `meta.quota` and without a line in `QUOTA_SITES` (SPEC, Decisions). Confirm with lines that the gate (`gate.ts`) would else refuse a full workspace before the handler, and that `checkQuota` with the rows to create needs nothing more.
7. `## Reused`: per step S03 to S09b the functions to call instead of writing new ones. No new npm package.
8. `## For the briefs`: anything in a later brief that is wrong, named by step.

## Done when

- The report holds the eight sections, each with files and lines
- `pnpm test packages/server/test/limits` and `node tools/checks/quota-sites.mjs` pass, unchanged
- `git status` shows no change outside autobuild/reports
- The reviewer checked at least the sections 2, 3 and 4 against the code itself, not against the report. A reviewer never runs the full verify (`_common.md`, Reviews).

## Out of scope

- Any repair; the webhook line (S07a).
