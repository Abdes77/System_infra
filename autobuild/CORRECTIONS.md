# Corrections from the chain session (21 December 2026, second and last round)

They win over the design where they differ.

1. Migration 4001, intake_source_info.kind allows 'fields','pipelines','users','files','deleted'. `deleted`: per page a list of ids the source reports as gone; an id that also comes as a row in the run is a row. Only TIMPD reads them.
2. intake_projects.source_config is `{ source, params, objects, account }`; `account` is `{ id, label }` or null, set once before the first page. TIMPVW writes and compares it. No extra column.
3. Migration 4000, constraint intake_runs_kind_check: 'collect','preview','load','changes','undo','extract','people','files' (no 'document'). source_kind stays 'files','connector': a project of documents is `files`.
4. Migration 4002: intake_rows.places jsonb, null or an array in the order of `cells`, each null or `{ place, from, unsure? }`. read_id stays null for files and documents.
5. The one rule for cursor, progress and counts: a JSON object of ids, numbers, codes, a vendor's cursors and marks, names of tables and columns; never a value of a row or text of a document. cursor and progress: at most 1,048,576 bytes; no procedure answers them.
6. Migration 4000: intake_projects.plan_to_ask jsonb not null default '[]'. plan.propose takes `goOn?: boolean` and also answers `stillToAsk`. It stays in the request, one model turn a call, timeLimitMs 20,000 (hosted functions end after 30 s, tools/build/functions.mjs:61). `goOn: true` takes plan and plan_to_ask from the project, skips the rules and asks for the next tables; nothing left: changes nothing. A new collect or proposal empties plan_to_ask. So it is the next call, not a later job slice.
7. Long jobs yield: one bounded slice under 20 s, save, `again`; the queue hands out the oldest job first, so a waiting export runs before the next slice. Waits are `again` with seconds, never a sleep. TIMPS1S06 tests that an export queued during a collect ends before the collect. (Read in pg-boss 12.41.0's source, not tested: if it is not so, report it, do not bend the test.)
8. `ai.sends` is the master. TIMPU's `documents.sends` counts only when ai.sends is `examples` or `rows`; `off` and `names` act as `none`. One function, `mayLeave(…)` in intake/settings.ts.
9. SOURCE_TYPES in intake/uploads.ts names a reader per extension; intake.collect scans, then calls it. A table taking the key of one it resembles applies to the reader `tables` only. addSource(db, actor, { projectId, name, bytes }) adds a file the server holds.
10. intake_writes.pass: 1 row, 2 own references, 3 owner or person field, 4 files; for 3 and 4 import_id and line are null. settleRun settles them once their run is not active, and moves the link's record_version only when the written version is the next one.
11. intake.collect.start on a paused run sets it to `queued`, queues its topic and answers its own run id; it goes on from `progress`. Any other active run is `CONFLICT` `run_active`.
