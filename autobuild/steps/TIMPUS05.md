# TIMPUS05 · The reading

## Outcome

The job `intake.extract` reads what the person confirmed, in short runs that can stop anywhere: no row is lost, doubled or, once
saved, paid for twice, and nothing is sent that the confirmation, the settings and the allowance of this moment do not cover.

## Read

- autobuild/steps/TIMPU-common.md; autobuild/SPEC.md Q40.474; autobuild/CORRECTIONS.md 6, 9, 10; docs/design/part-40-documents.md sections 3 and 4 "Jobs"
- packages/server/src/intake/documents/{extract,bundle,types}.ts; autobuild/archive/TIMPU2: the closing report, "For TIMPU"
- packages/server/src/jobs/intake-run.ts (all), `endRun`, `askOrEndStuck`, `endUnused` in intake-sweep.ts; `beginObject`, `stagePage`, `endObject` in intake/stage.ts; `touchStaging`, `moveRun`, `cancelRun`, `RUN_JOBS` in store.ts; intake/{document-store,document-confirm,document-collect}.ts; packages/jobs/src/account.ts
- docs/HOWTO.md "Add a job"; packages/server/test/isolation-jobs/{README.md,intake.ts}

## Owns

- packages/server/src/jobs/intake-extract.ts (new), packages/server/src/intake/{document-extract.ts (new),jobs.ts,store.ts,document-store.ts}
- packages/server/src/jobs/{intake-run,intake-sweep}.ts and `endObject` in intake/stage.ts, for the end of a reading only
- packages/server/test/intake/document-extract.test.ts (new), sweep.test.ts, packages/server/test/jobs/accounts.test.ts, isolation-jobs/intake.ts; docs/ARCHITECTURE.md (the job's row)

## Do not change

- As TIMPU-common.md says; packages/jobs; what `workOnRun` and the sweep do for the other kinds of run

## Interfaces

- `defineJob`: `intake.extract`, queue `bulk`, `account: 'drops'` with `noteDropped('extract')` (it spends money, so never `records`; the sweep sends it again after the opening), `feature: 'intake.core'` (the run looks at the other keys itself and ends with a code). `RUN_JOBS.extract`, so that cancelling works.
- One run of the job is one call of `readPieces`. Before it, anew and in this order: account, cancel, the owner's access (`workOnRun` does these), the project open, `documentSends` of both settings; the rest `readPieces` asks itself. It gets the **confirmed** pages, route, page limit and the setting now in force
  (never a wider one than confirmed), all lines as stored, the heads of the found tables, the notices, `ctx.signal` and as deadline `ctx.deadline` less the time of the commit (measure it): a turn that is cut off is paid and lost. With less left than `readPieces` needs for one turn (`minTurnMs` and `reserveMs`) it is not called: `again` at once, the sixth time in a row `failed` `no_time`.
- **One commit** holds rows, places, `state` with `state_no + 1` (only `where state_no` is the one read, else nothing is written), `outcome` and the run's numbers. A run that lost this race ends quietly. `toBundle` and `placesOf` are **not** used for it: they work the tables out anew in each call,
  number names among the tables of that call only and lose `from` and `unsure`. Instead the target of an extracted table (`t1`, `t2`, ...) is settled once, with its first rows: the found table with the same set of columns (`setKey`'s rule, tried with a test against `toBundle`), else a new one; `objects` keeps `{ objectNo, columns }` for it.
  From then on cells go by the name of the column onto those columns, new columns at the end, also when `t1` no longer has the columns of the found table it joined; places come from `ExtractedRow.places` with `from` and `unsure`. `beginObject` is a commit of its own before it: found again after a cut as in TIMPUS03a. `readIds` null; columns grow at the end; rows in the order of the pieces of the run. Name and key of a new table as in TIMPUS03a.
- The document's bytes are not fetched: no picture piece exists here yet (CORRECTIONS 10; leave the place where TIMPU3 joins named in a comment).
- The tables are `staging` while the run works (`beginObject`, `empty: false`) and `ready` at its end however it ends, **in the commit that ends the run, before it moves** (`endObject` refuses a run that is over). `endRun` and `workOnRun` of `intake-run.ts` get an optional step inside that transaction, which only `extract` gives; so `cancelled`, `no_access` and `internal` have it too.
  The two places of the sweep that end a run, and `cancelRun` where it ends one itself, do the same for a run of kind `extract` by a variant of `endObject` that does not touch the project: `touched_at` stays. Tables without a row are deleted there.

| `ended` | What the job does |
| --- | --- |
| `done`, `hidden_only`, `limit` | run `done`; what is unread stands in `outcome` |
| `more` | `again` at once |
| `away` | `again` after 60 s; the fifth time in a row the run ends `failed` `ai_unavailable` |
| `unavailable` | `failed` `ai_unavailable` |
| `tokens` | `failed` `tokens`: a new estimate and `read` go on from the state |
| `daily`, `quota` | `failed` `allowance_day`, `allowance_month` |
| `feature_off`, `paused`, `setting_none`, `route_changed` | `failed` `ai_off` or `documents_off`, `billing`, `setting_none`, `route_changed` |
| rows refused by `stagePage` | `failed` `too_many_rows` or `too_many_bytes`, nothing of that run kept |
| a table is `stale` (erasure, restore) | `failed` `object_stale` |

- `sourceId` and the counts that `status` shows (pieces done, total and unread, rows, tokens) stand in the run's own `progress` and `counts`, numbers and ids only: a second reading of the same document does not change what the first one says.
- A run that failed for `internal` or a lost worker goes on under the same confirmation; new pages, another route or a wider setting need a new one. `unused` and `unread` in the document's own numbers. `hidden` is stored once, not added up; no `detail`.

## Done when

- `timpu-gate.mjs tests packages/server/test/intake/document-extract.test.ts` passes, with `intakeExtractHooks` and the queue: every row of the table above; the person leaves, loses access, or the project is closed between two runs; both settings, both keys, stage and route changed between two runs (no request after it); cancel in the middle, `ready` tables;
  two runs of the job at once (one commit); a run killed before its commit; going on after `tokens`; an export queued meanwhile ends before the next run; `t1` joined to a found table gains a column in a later run; two extracted tables of one name that take turns between runs; a cut right after `beginObject`; a run of the job with `timeLimitMs: 12_000`; `touched_at` before and after the sweep ends a run; two documents of one shape
- `timpu-gate.mjs tests packages/server/test/jobs/accounts.test.ts packages/server/test/intake/closed-account.test.ts packages/server/test/intake/sweep.test.ts packages/server/test/isolation/jobs.test.ts packages/server/test/isolation/intake.test.ts packages/server/test/ai/model-callers.test.ts` passes
- `node autobuild/steps/timpu-gate.mjs outside`, `fences` and `phases` exit 0
- The report holds `Endings:` (a code and what the person can do, a line each), `Measured:` (longest run of the job)

## Out of scope

- `status` and `page` (TIMPUS06); the 50 random stops of KIMP36 (TIMPUS07); pictures (TIMPU3).
