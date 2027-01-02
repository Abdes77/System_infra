# TWS8S07n · The independent review, and what it finds

## Outcome

Somebody who built none of it has attacked the whole track, each hole is closed at its cause with a case that failed before, and the one required review (COORDINATION section 13; on Opus, Fable owed) has read the whole range.

## Needs

S01a to S06, and main merged in by the track session if it could be.

## Read

- autobuild/SPEC.md, "Independent review" and every requirement; autobuild/handoff/TWS8/DIFFERENCES.md; docs/THREAT_MODEL.md, the parts on websites; the reports and reviews of S01a to S06
- the range: `git diff --stat <merge base with TWS1's head>...HEAD -- apps packages tools e2e`

## Owns

- repairs in the files S01a to S06 own; packages/server/test/sites/entries/attacks.test.ts and packages/db/test/site-entries-attacks.test.ts (new); packages/db/migrations/tenant/4511_* to 4514_* for a repair that needs one, additive
- docs/THREAT_MODEL.md (the form's rows), docs/DECISIONS.md (end), autobuild/FINDINGS.md (new rows of this track only)

## Do not change

Files of the other tracks, beyond the lines named under "Owns": TWS1 (packages/server/src/sites/*.ts and its tests, apps/site/server/*.ts, packages/api-contract/src/contract/sites.ts, packages/server/src/procedures/sites.ts), TWS7 (packages/site/**, tools/build/site-script.mjs, tools/kpi/sites.mjs, tools/kpi/sites/lib.mjs), TWS18 (packages/server/src/sites/door/**, packages/server/src/images/**). A fault there, or a name that is missing, goes into the report under `For the chain session:` with a way to repeat it; it is never copied and never worked round. Also apps/client, packages/egress, packages/knowledge, packages/server/src/middleware/stage.ts, tools/checks/**, autobuild/plan.json, the briefs and reports of TWS1, TUI02 and TUI09. Nobody changes a check of its own step.

## What to attack

Answer each question **by trying, with a case**; keep the cases that hold.

1. **Another tenant, another site**: the place in the form, the host, a ticket of another site, a command id seen elsewhere, an entry id in a job's payload, a cursor of `resume`, `forRecord` with another type.
2. **What the answers and their time tell**: a known and an unknown address, a suspect and a trusted sender, a version nobody agreed to, a section that is gone; bytes, headers, statements, the time over 1,000 sendings each.
3. **Writing into an existing lead**: any way from the form, the job, accept, a changed binding, a type with formulas or workflows on `records.created`, to a changed field; a workflow or webhook that a stranger can start as often as he likes.
4. **The binding**: a type of the workspace's own, a hidden field, a stale one, a type somebody else's module owns, a change between two parts of the job.
5. **The store with every right**: everything that can be reached through `entryRecords`; the frozen contract's wording against what the file does.
6. **What a member sees** of an entry whose lead they may not read: list, get, forRecord, the notice, the assistant's answers, the export, the change feed.
7. **Personal data**: a marked value in every place a stranger can fill; audit, outbox, logs, errors of PostgreSQL, notices and what is mailed of them, the staff's figures, the command log, after an erasure and after a restore. Name, e-mail and phone may be in the lead and in the record store's own copies (T12I's), nowhere else.
8. **Order and locks**: withdrawal, erasure, deletion, release, close, accept, discard and the job on one person at once; the person's lock before all others; two leads of one person by e-mail and by phone.
9. **The page**: hostile words in the confirm page, the errors and the thanks; a form on a foreign page; a frame; the cache of the network; a preview and the mode `pages` (both bodies of the refusal).
10. **Flood**: the door's lanes, the day's limit, the notices, the size of the table, 200 fields, 64 kB, a sender who keeps the connection open.
11. **The assistant**: words in a form that ask it to do something.

## Done when

- `pnpm test packages/server/test/sites/entries packages/db/test/site-entries-attacks.test.ts packages/server/test/isolation/site-entries.test.ts` passes, with a case for each question.
- `pnpm kpi:k1 --gate` and `pnpm kpi:k2 --gate` exit 0; `KWS_STEP=TWS8S07n node tools/kpi/sites.mjs --only KWS8 --gate` exits 0.
- The report has the table: question, tried, found, repaired where, left open and why. A way past a limit that stays open is not in it.

## For the reviewer

You did not see the work and try to break it. **You are the required review, on Opus at high (the Fable review is owed), over the WHOLE range of the track, not over this step's change.** Read at least: packages/server/src/sites/entries/**, apps/site/server/routes/form.ts, packages/site/src/parts/form/**, packages/db/migrations/tenant/451*, packages/api-contract/src/contract/site-entries.ts, packages/server/src/procedures/site-entries.ts, the lines in register.ts, settings.ts, the change in serve.ts, notifications/kinds.ts and procedures/notifications.ts, fleet/site-rules.ts, door/rules.ts, assistant/rules/siteEntries.ts, export-columns.ts, tenant-tables.ts, and the frozen files docs/contracts/permissions.md and packages/permissions/test/contract/system-importers.*. Take questions 2, 3, 5 and 6 before you read the builder's table; then compare. **List every changed frozen file by its full path** with the word whether you agree. Run the step's tests, follow each new function to ALL its callers, and list what you ran and what you only read. You never run a whole verify (order 1007). If you change anything outside autobuild/ and docs/, say so in the first lines of your review report.

## Proving it

- **A refused command.** When a permission check refuses a command, stop: do not make the same change with another tool, in smaller parts or by a script. Report what was refused in your report under 'Refused:' and end; the track session decides. Edit source files with the edit tool from the start.
- `pg_ctlcluster 16 main start` before any database command. Your own experiments use the database `erp_test`, never `erp_dev`. Fixtures are made-up people and companies under `.example.test`; nothing is sent to a real address, nothing goes online, nothing is bought, nobody is asked anything. A new test file that changes process-wide things needs the undo block (docs/HOWTO.md, "Write a test that runs beside the whole suite"). Name no vitest project: `--project node` alone leaves out most isolation and permission files.
- **Side by side** (4 CPUs, at most two heavy things at once): typecheck or lint beside a small group of server tests. A timed run, a browser run and the package tests run alone.
- **The package tests are in the gate** (order 1263), in 11 parts of about 8 minutes: `pnpm test packages/ apps/ tools/ --shard <n>/11`. You do not run them all yourself: run every test you wrote, every test that names a file you changed (`git grep -l <name> -- '*.test.ts*'`), and the parts in which something of yours is likely to be red. Never wait longer than ten minutes for one command: start it detached (`setsid nohup … > .tmp/TWS8S07n-<n>.out 2>&1 &`) and read the file.
- Red now and then and not yours: hosting.test.ts case 1, request-path 'a locked tenant answers 402', ai-eval/builder, schedule/calendly-sync, auth/signin-pending, tools/kpi/test/kpi.test.ts 'runSuite', schedule.test.ts 'TSCH attack 10', assistant/permit.test.ts F-91, adapters/fake-inbox.test.ts, the row-version test of server-admin, prune-test-tenants.test.ts at 120 s, packages/market/test/hostile.test.ts, packages/posts/test/text.test.ts and signs.test.ts, packages/intake/test/plan-size.test.ts "50 tables of 500 columns", inbox/ai/kpi.test.ts KINB9 (name the line: 215 is time, 166 a missing answer). Run such a file alone on a pruned database and write both results. Never loosen, skip or raise a test, a check or a limit.
- docs/DECISIONS.md: only new lines at its end, each beginning `- TWS8S07n: `. The report (autobuild/reports/TWS8S07n.md) begins with `STATUS: DONE` or `STATUS: BLOCKED` and has `Used:` (which existing code or installed package each thing rests on), `Deviations:`, `Refused:` ("none" when nothing was), `Other tracks' files:` (each line you added in a file of TWS1, TWS7 or TWS18) and `For the chain session:`.
- **The repository is public.** A way past a limit that is still open never goes into a file, a test name or a commit message, the report included: write `One point for the track session, told in the final message` and tell it there.
- Do not commit or push; the gate does that. Stop every server you started. Take every mutation out again.

## Out of scope

New functions; the documents (S08); files of other tracks.

## Besides (1 January 2027)

- The reviewer is told of: the frozen clause (docs/contracts/permissions.md 6.1, 6.2, records.ts), the check entry of clean-job.ts (b4f3424fcb), and the tests of TWS7 and TWS1 that were changed by ruling (the list at the end of autobuild/handoff/TWS8/NOTES-B.md).
- The list of questions a form may not ask (packages/site/src/parts/form/forbidden.ts) is widened: bank account numbers and IBAN, passphrases, codes of a sign-in, tax and licence numbers, pictures of documents. It also reads title, intro, button and thanks. Harmless wordings near to them stay allowed, in every language of the sites; the tests have both sides.
- **No Fable on this account** (chain session, 1 January 2027, 13:00 UTC): the review over the whole range runs on Opus, by somebody who saw nothing of the work, and the track session writes the owed Fable review as a row into autobuild/FABLE_OWED.md.

## Changed on 2 January 2027 (order 1574)

- A green GitHub run on exactly the code that closes this step stands in place of the 11 parts of the package tests: the closing gate asks `autobuild/handoff/TWS8/run-check.sh`. What this brief says above of those parts no longer holds. The track session pushes, starts and names the run; nobody else does.
- S07t (one waiting run of `sites.entries.tell`) goes before this step; attack it like the rest.
- Also to be tried: what a flood costs while the database is silent and no page of a refusal is kept yet; what the search for a lead costs when very many leads hold one address, and that the entry then waits for a person; `packages/site/src/parts/form/forbidden.ts` with other wordings and ways of spelling, harmless sentences beside them, in both languages.
