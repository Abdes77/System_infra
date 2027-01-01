# TUP2S10 · Acceptance: documents, readings, and what T12I is owed

## Gate note

This step changes **no product file**: it writes documents and takes readings on the source that TUP2S09's review left. The track session runs the whole `pnpm verify` and the browser suite on the commit of this step (GitHub's run of the draft pull request, or the local one) and writes `autobuild/reports/TUP2S10.verify.md`; the last gate reads it. That run stays good while only the documents named under "Owns" and autobuild/ change behind it: a word the review corrects there costs no second whole run. Tests of the whole run that read one of them are run by this step's gate instead, on the documents as they are then. You run neither. **The proof files of the track session (`autobuild/reports/TUP2S*.verify.md`, `autobuild/reports/TUP2S09.where.md`) are not yours: neither builder nor reviewer creates, edits or deletes one, also not to repair a red gate; `whole` compares them with GitHub or with a log kept outside the tree.** Write exactly this line into the report, and no other that starts with `Verify:`: `Verify: shared run of TUP2S10, not run yet`. A red run or a missed target is repaired in a step of its own, never here.
Machine: 4 CPUs, 15 GB; `pg_ctlcluster 16 main start` first. Measures run alone, one after another; never **start** two commands at the same moment that run `tools/db/ensure.mjs`. Wait for anything long with one background command, whose loop ends when the last line is there **or the process is gone**, and says which. No limit is raised, no test or check is loosened.
When a permission check refuses a command, do not make the same change by another tool, not even when the check looks mistaken: stop, report what was refused (`STATUS: BLOCKED` when the step cannot go on without it), and the track session decides (order 1256). Edit source files with the edit tool from the start, never with a script that writes source text.
Report `autobuild/reports/TUP2S10.md` (`autobuild/RULES.md` rule 13): first line `STATUS: DONE` or `STATUS: BLOCKED`, each "Done when" item with its command and output, `Deviations:`, `Skipped:`; at the start of a line, no bullet, no bold, content on the same line: `K1 seconds:`, `K3, K5, K7:`, `Frozen files:`, `Deleted files:`, `Deploy:`, `For the chain session:`. No private detail, account name or model name in reports or documents. You never commit or push; nothing you started runs when you finish.

## Outcome

The documents say what is built and what a company must know, the readings are taken on the source that will be merged, and the track that erases persons knows what it must call.

## Read

- docs/ARCHITECTURE.md: "## The personal layer (track TUP5; ...)" and the paragraph "A member's own layer in the export (part 47)"; docs/THREAT_MODEL.md, the section with "What remains" of part 47 (`grep -n "TUP2" docs/THREAT_MODEL.md`); docs/HOWTO.md, "Add a part of the personal layer"; docs/HUMAN_TODO.md item 12.TUP2-1
- docs/BUILD_REPORT.md, "## Final build, track TUP5" (the form); docs/DECISIONS.md, "## Final build, track TUP2"
- autobuild/specs/T12I/SPEC.md, Q12.109, Q12.110, Q12.111; autobuild/SPEC.md Q47.211
- to compare: packages/records/src/personal/{values,person}.ts, packages/server/src/personal/{fields,fields-sweep,export}.ts, packages/api-contract/src/contract/personal/fields.ts, packages/server-admin/src/procedures/personal-data.ts, packages/runtime/src/personal/values.ts

## Owns

- docs/ARCHITECTURE.md, HOWTO.md, THREAT_MODEL.md, DECISIONS.md, BUILD_REPORT.md, HUMAN_TODO.md (item 12.TUP2-1 only), KPI_LOG.md; docs/acceptance/suites.json and tools/accept/suites.json (only `minPassed` upwards, by `--floor --raise`); autobuild/kpi.json
- **autobuild/specs/T12I/SPEC.md: three lines. This is the named exception to `autobuild/RULES.md`, which keeps steps out of `autobuild/specs/`, ordered by Q47.211 of the spec.** Nothing else there.

## Work

1. **Documents**, compared sentence by sentence with the code.
   - ARCHITECTURE: a section `## Own fields (track TUP2; docs/design/part-47.md)`: the two tables; `createPersonalValues` and the order "`getMany`, then the rows"; the procedures with their refusals; `isPersonalField`; the sweep with `lost_since`, the access asked anew before a deletion, the answer `time` and the place of a user who ran out of it; the lock of a record and the order of locks; `erasePersonalOnRecord`, `personalOnRecord`, `exportUser`, `personalData.export` and its pages; the full export and how `user_id` says whose; `usePersonalValues`; what a change leaves behind; the readings of KUP6 and KUP7. The sentences of TUP5's section that are no longer true (`exportUser` "nobody yet", "is TUP2's to build", the empty part).
   - THREAT_MODEL: rows for attacks 2, 3, 6, 12, 13, 15 with their tests. **Correct "What remains", "A restore":** records a restore deletes again leave the values a member kept of them to the sweep, which notes them at its next run and deletes them 30 days after that, **not** "30 days after the member left"; nobody can read them meanwhile, because every reading asks the record store first (name the case of TUP2S07). What still remains: a value on a record that was erased and stays (T12I) until T12I calls `erasePersonalOnRecord`; the full export in the hands of whoever receives it; that several rows `staff_access.export` close together can mean an answer of several pages, or several questions (neither says whose or about whom); a write whose record goes out of reach in the same moment is taken back, and if that fails, hidden and left to the sweep.
   - HOWTO: "Add a part of the personal layer" where it changed (the export of a part, the answer `time`, the first part with a table as the example). HUMAN_TODO 12.TUP2-1: true to what is built, in the owner's plain words. BUILD_REPORT: `## Final build, track TUP2` with "Not verified". autobuild/UI_DEFERRED.md is not touched (RULES.md rule 16): its row TUP2 stands already; a false sentence in it is named under `For the chain session:`.
2. **T12I (Q47.211).** If T12I is in `main` by now, its procedures call this track's functions: then this step stops and says so (`STATUS: BLOCKED`, the join is a build step with a case each). Else add to autobuild/specs/T12I/SPEC.md, each at the end of its requirement and with "(Q47.211)":
   - Q12.109: `privacy.eraseRecord` calls `erasePersonalOnRecord` (`@erp/records`) for the record, after its own change has committed, and the replay hook `privacy.erasures` calls `erasePersonalOnRecordIn`, all `forgetPersonalIn` first (by user id), then the records by type and record id; the result does not count them and the admin is not told whether there were any; case: a customer erased by an admin while a colleague holds a note on them.
   - Q12.110: `privacy.eraseMember` calls `forgetPersonal` (`@erp/server`), the replay hook `forgetPersonalIn`; case: an erased member's own fields after a restore.
   - Q12.111: both exports, of a record and of a member, carry one fixed sentence, the same in every case: members' own notes are given by the provider on request (`personalData.export` on the staff side, which answers in pages: with `cursor` until `next` is null; staff put them together); case: the sentence is the same with and without notes. A new importer of person.ts goes into the check's list and is independently reviewed.
3. **Readings**, one after another, nothing beside them: `node tools/kpi/personal.mjs --only KUP6,KUP7 --gate`; `pnpm kpi:k1 --gate`; `pnpm kpi:k2 --gate`; the canary with its row in docs/KPI_LOG.md: `| <date> | TUP2S10 | KUP2 | 0 marks, <n> ways, 4 callers | target met; pnpm test packages/server/test/personal/canary.test.ts, <s> s |`. No command writes the rows of K1 and K2 either: write them in the same form, with step TUP2S10. `pnpm rehearse:restore` once (it knows the tables of an archive). `K1 seconds: <n> of 240`. `K3, K5, K7:` why the track cannot move them.
4. `node tools/checks/frozen.mjs --reviewed` (needs the whole history: `git rev-parse --is-shallow-repository`) and `node tools/checks/e2e-gate.mjs --reviewed`. `Frozen files:` docs/contracts/records.md §6.18 and nothing else.
5. `git diff --name-status --diff-filter=D origin/main...HEAD -- . ':!autobuild/archive'` prints nothing: `Deleted files: none`.
6. `Deploy:` migrations 4720 and 4721 (with TUP2S09's, if any), additive; no new variable, start-up check or job; `personal.fields` starts off, and item 12.TUP2-1 comes before it is switched on for a customer.

## Done when

- `node autobuild/steps/tup2-checks.mjs docs` passes
- docs/KPI_LOG.md has a met reading of TUP2S10 for KUP2, KUP6, KUP7, K1 and K2; `node autobuild/steps/tup2-checks.mjs readings KUP6 KUP7` passes
- `frozen.mjs --reviewed` and `e2e-gate.mjs --reviewed` pass; `pnpm rehearse:restore` exits 0
- `node autobuild/steps/tup2-checks.mjs reviewed --control TUP2S01 TUP2S02 TUP2S03 TUP2S04 TUP2S05 TUP2S06 TUP2S07 TUP2S08 TUP2S09` and `owed` pass
- typecheck, then lint, then check pass; `pnpm test packages/server/test/personal` passes
- the tests that read a document of this step pass: `pnpm test packages/api-contract/test/contract.test.ts packages/server-admin/test/tenant-access/logged.test.ts packages/server/test/assistant/rules.test.ts tools/finder/test/workflow.test.ts tools/finder/test/key-limits.test.ts packages/ads-wire-tiktok/test/harden/notes.test.ts tools/accept/test/accept.test.ts` (ARCHITECTURE; ARCHITECTURE; HOWTO; HUMAN_TODO and HOWTO; HUMAN_TODO; HUMAN_TODO; acceptance/suites.json)
- the whole `pnpm verify` and the browser suite are proven by `node autobuild/steps/tup2-checks.mjs whole TUP2S10 TUP2S10` after the review
- the report has the lines named in the gate note

## For the reviewer

You did not see the work. **This replaces reviewer rule 4 of `autobuild/RULES.md` and point 4 of your prompt: you run no whole run and no browser suite.** Compare each new sentence of the documents with the code it speaks of; correct what is wrong. Compare every number with docs/KPI_LOG.md and autobuild/kpi.json. Read the three lines for T12I as its builder would: do the named functions exist with those arguments, and would the cases find a colleague's note that was left? Run `pnpm test packages/server/test/personal` and `node tools/verify.mjs --only check`. A fault in product code is not repaired here: name it as a must.
`autobuild/reports/TUP2S10.review.md` has the lines `Ran:`, `Planted:` (one false statement put into a copy of a document or of the T12I lines: does `tup2-checks.mjs docs` or a test notice, and what does not?), `Callers:` (the documents that point to the changed sections), `Read:`, each with its content on the line, then each finding with its severity.

## Out of scope

- Any product file, test or check; the merge of `main`; the pull request; T12I's code.
