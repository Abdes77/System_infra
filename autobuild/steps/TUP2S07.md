# TUP2S07 · The canary, and own values through export, deletion and restore

## Gate note

You do not run `pnpm verify`, and the gate does not either: it takes 80 to 150 minutes here. One whole run is shared by the steps of a group; the track session starts it on the commit that holds them, and the last gate of a later step asks for its proof. Write exactly this line into the report, and no other line that starts with `Verify:`: `Verify: shared run of TUP2S08, not run yet`. The gate runs this step's own tests and `node tools/verify.mjs --only typecheck`, `--only lint` and `--only check`; run them yourself first. **The proof files of the track session (`autobuild/reports/TUP2S*.verify.md`, `autobuild/reports/TUP2S09.where.md`) are not yours: neither builder nor reviewer creates, edits or deletes one, also not to repair a red gate; `whole` compares them with GitHub or with a log kept outside the tree.** 
Machine: 4 CPUs, 15 GB; `pg_ctlcluster 16 main start` first. Put all named test files with a database into one `pnpm test` call. Never **start** two commands at the same moment that run `tools/db/ensure.mjs` (`pnpm db:setup`, `pnpm test`, every `tools/verify.mjs --only ...`, `tools/kpi/*`): start the next once the first prints its own output. While a whole run or a measure of the track session goes on, start nothing heavy. No limit is raised; no test or check is removed, skipped, retried or loosened. A new test makes its own tenants, grants its own feature keys, passes alone and in any order, and counts work (statements, rows, calls) rather than time.
When a permission check refuses a command, do not make the same change by another tool, not even when the check looks mistaken: stop, report what was refused (`STATUS: BLOCKED` when the step cannot go on without it), and the track session decides (order 1256). Edit source files with the edit tool from the start, never with a script that writes source text.
Report `autobuild/reports/TUP2S07.md` (`autobuild/RULES.md` rule 13): first line `STATUS: DONE` or `STATUS: BLOCKED`, each "Done when" item with its command and output, `Deviations:`, `Skipped:`. Labels stand at the start of a line, no bullet, no bold, content on the same line: `Rule 14:`, `Ways:` (how many, by caller), `Left out:` (each group of procedures the test does not run, with its reason), `Restore:`. `Rule 14:` says what was looked for and reused. No private detail, account name or model name in reports, code or documents. When you find a fault that `main` has already, write only that there is one and where; its way of attack goes into your last message, not into a file. No process you started runs when you finish; you never commit or push.

## Outcome

A test runs every way out of the product and finds nothing of a member's own fields for anybody but the member (KUP2). The company's full export, deletion and restore treat them as the owner decided, each with a case.

## Read

- autobuild/SPEC.md Q47.207, Q47.208, the KUP2 row, with their lines "Plan:"; docs/design/part-47.md section 9, rows 3, 15 and 17
- packages/server/test/isolation/registry.ts and packages/server/test/isolation-inputs/ (an input for every procedure exists already), isolation/procedure-cases.ts, world.ts; packages/server/test/api-keys/leak.test.ts
- packages/server/test/personal/support.ts, audit-quiet.test.ts, sweep-support.ts
- one existing test of each way, for how to start it: `ls packages/server/test/{csv,print,feed,workflows,totals,ai,device,comments,notifications,reports,search,webhooks}`; packages/server/test/isolation/reporting-copy.test.ts
- packages/server-admin/test/export-delete/personal-layer.test.ts; packages/server-admin/test/restore/{other-tenants,kept-again}.test.ts and swap-support.ts; packages/server-admin/src/restore/deleted.ts (`keepDeleted`)

## Owns

- packages/server/test/personal/canary.test.ts, canary-ways.ts (new); packages/server-admin/test/restore/personal-values.test.ts (new)
- docs/DECISIONS.md (`- TUP2S07:`); a repair of product code only when the canary finds a leak: name it `Also changed: <path>: <why>` with its case

## Work

**The world:** a user with an own field of each of the twelve types and values with marks found nowhere else (labels, options, texts; for number, money and dates values that occur nowhere else), on records the colleague reads and edits too, plus one removed field and one lost value. Every feature a way needs is on.

**Four kinds of caller:** a colleague of the same role; an admin with every grant; another tenant; an API key (where a procedure is `publicApi`). A fifth look: the user's own exports, reports and prints hold nothing either.

**The ways** (`canary-ways.ts`: `{ name, run(world, caller) → everything it answered or wrote }`), at least 24 names: list, get, labels, totals, history, search, CSV export, report export (PDF text and XLSX), print and PDF, change feed, outbox rows as a webhook sends them, audit list and its export with every filter, comments, notices and their mails, device copy, offline answer, import preview and result, a workflow started by the colleague **and by the owner of the field**, its script, the reporting copy and the data sources, the AI chat's context and each tool's answer, `config.resolved`, `me.get`, the member page, `personal.fields.list` and `personal.values.get` of others, a shared screen, error reports and log lines of the whole run. PDFs and XLSX files are read as text, not as bytes. A way that found no mark must prove that it looked: each finds an ordinary value of the same record (its **control**), else the case fails.

**Complete by the router:** every procedure of the tenant and portal contract (`eachProcedure`) stands in a way or in `LEFT_OUT`, a map from a path or a group with `.*` to a reason ("answers no record data: …"). A procedure in neither fails; so does an entry that names nothing. Besides, every procedure with `effect: 'read'` is run by the colleague and the admin with its input from isolation-inputs in their own tenant, and its whole answer is searched, whatever the map says. That part may share the world of the isolation suite.

**No row for the admin** (attack 17): after changes by the user, a sweep that notes and deletes, and an erasure by person and by record: the audit list and its export, with each filter and none, show no row more than before, and paging shows no gap. The case "changed by the assistant" is TAS6's or this track's, whichever is second in `main`: when `packages/server/src/assistant/` can confirm an action by then (look for TAS6 on the board), it is added here, else name it under `Left out:`.

**Q47.208**, one case each, **all seven in packages/server-admin/test/restore/personal-values.test.ts**, with the titles `own values and the workspace 1: ...` to `own values and the workspace 7: ...` in this order (personal-layer.test.ts of TUP2S02 stays as it is and runs beside it): (1) the full export holds both tables with label, value and `user_id`; (2) the purge empties both; (3) a restore brings back a field and a value of the point and takes away those made since; (4) the restore's row as the tenant reads it names no table `personal_*`; (5) **a value on a record the restore deletes again:** the row is back, `values.get` answers nothing, the next sweep sets `lost_since`, a sweep 31 days later deletes it (this is the proof for the sentence of docs/THREAT_MODEL.md that TUP2S10 corrects); (6) the values of a member erased since the point are back and `forgetPersonalIn` in a registered replay hook takes them away again (a test hook, as T12I will register one); (7) the same with `erasePersonalOnRecordIn`.

The canary runs under 120 s alone; measure it. Titles: `canary way <n>: ...`, `canary complete: ...`, `canary log: ...`, `canary own: ...`.

## Done when

- `node autobuild/steps/tup2-checks.mjs cases packages/server/test/personal/canary.test.ts 'canary way=24' 'canary complete:=3' 'canary log:=3' 'canary own:=2'` passes
- `node autobuild/steps/tup2-checks.mjs cases packages/server-admin/test/restore/personal-values.test.ts 'own values and the workspace=7' packages/server-admin/test/export-delete/personal-layer.test.ts 'full export=5'` passes
- `node autobuild/steps/tup2-checks.mjs whole TUP2S06 TUP2S07` passes after the review
- typecheck, then lint, then check pass
- the report has the lines named in the gate note

## What must not change

A product file without a leak that needs it; a frozen test; another test's cases.

## For the reviewer

You did not see the work. **This replaces reviewer rule 4 of `autobuild/RULES.md` and point 4 of your prompt: you run no whole run.** A review that ran nothing is done again. (1) Run the step's named tests. (2) Plant the faults below and one of your own in the code, one at a time; a named test or check must go red for each; one that stays green is a finding: add the missing case. Put the code back after each; at the end `git diff --stat` is what it was. (3) Follow each new or changed export to all its callers. (4) Repair what is small, with a case that was red before; a larger one goes back with its case. Run typecheck, lint, check only when you changed a file they cover: the gate runs them after you. (5) `autobuild/reports/TUP2S07.review.md` has these lines, each with its content on the same line: `Ran:`, `Planted:`, `Callers:`, `Read:`; then each finding with its severity and what you changed, or what must change first.
Faults: own values added to the answer of `records.get` for everybody; an own label in the audit detail of `personal.changed`; a value in a log line of `values.set`; `store.getMany` replaced by nothing in `values.get`; a new contract procedure without a line; a control that is always true.
For this step `Planted:` is the proof: a planted leak in each of at least five different ways must turn that way's case red. Judge `LEFT_OUT` entry by entry: does any of them answer, or send, record data after all?

## Out of scope

- The assistant's own behaviour (TAS6), T12I, KUP6, a screen.
